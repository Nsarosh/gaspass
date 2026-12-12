"""Risk Predictor core — deterministic statistical/rule-based engine.

NO LLM, no network, no signer, no write path. Input is already-observed
evidence (detector/monitor records adapted via contracts, adapter/SDK
quota reads); output is an advisory IntelligenceReport. An unusual
pattern is reported as an ANOMALY with its baseline and evidence —
an address is NEVER labelled malicious on unusual activity alone.

Rules (each score is a documented deterministic mapping, not a
probability and not measured accuracy):
  R1 frequency   recent-window count vs preceding baseline window
  R2 gas         robust median/MAD outlier on gas_cost_wei
  R3 failures    failed+rejected share with a minimum count
  R4 quota       utilization + burn-rate exhaustion projection
  R5 spend       recent spend vs baseline spend (baseline deviation)
  R6 cluster     many distinct users, same target/selector, tight
                 window — HYPOTHESIS only, needs target evidence
Bounded: at most config.max_events events are analysed; truncation is
reported in data_quality, never silent. Pure function of its inputs
(same inputs + same `now` => byte-identical report dict).
"""

from __future__ import annotations

import math
import statistics
from dataclasses import dataclass, replace

from .contracts import (
    BaselineComparison, Category, ClaimType, ConfidenceDerivation,
    EventKind, Finding, IntelligenceReport, Provenance, QuotaSnapshot,
    RecommendedAction, ReportStatus, ScoreContribution, SourceKind,
    SponsorshipEvent, sanitize_untrusted_text,
)


@dataclass(frozen=True)
class RiskConfig:
    window_seconds: int = 3600          # recent window
    baseline_seconds: int = 6 * 3600    # preceding baseline window
    max_events: int = 10_000
    min_baseline_events: int = 5        # below this: no ratio claims
    frequency_ratio_warn: float = 3.0
    frequency_min_recent: int = 10
    gas_mad_k: float = 6.0              # robust-z threshold
    gas_ratio_warn: float = 3.0
    gas_min_samples: int = 8
    failure_min_count: int = 5
    failure_rate_warn: float = 0.5
    quota_warn_utilization: float = 0.8
    quota_critical_utilization: float = 0.95
    cluster_min_users: int = 5
    cluster_window_seconds: int = 600

    def validate(self) -> None:
        # R7: every field is validated. A NaN/inf/negative threshold
        # previously passed and then silently disabled its rule
        # (comparisons against NaN are False) — a fail-open config
        # that reports no findings on any input.
        int_fields = {
            "window_seconds": 1, "baseline_seconds": 1,
            "max_events": 1, "min_baseline_events": 1,
            "frequency_min_recent": 1, "gas_min_samples": 1,
            "failure_min_count": 1, "cluster_min_users": 2,
            "cluster_window_seconds": 1,
        }
        for name, minimum in int_fields.items():
            v = getattr(self, name)
            if not isinstance(v, int) or isinstance(v, bool) \
                    or v < minimum:
                raise ValueError(f"{name} must be an int >= {minimum}")
        float_fields = {
            "frequency_ratio_warn": (0.0, None),
            "gas_mad_k": (0.0, None),
            "gas_ratio_warn": (0.0, None),
            "failure_rate_warn": (0.0, 1.0),
            "quota_warn_utilization": (0.0, 1.0),
            "quota_critical_utilization": (0.0, 1.0),
        }
        for name, (lo, hi) in float_fields.items():
            v = getattr(self, name)
            if isinstance(v, bool) or not isinstance(v, (int, float)) \
                    or not math.isfinite(v) or v <= lo \
                    or (hi is not None and v > hi):
                raise ValueError(
                    f"{name} must be finite and in ({lo}, {hi}]")
        if not (self.quota_warn_utilization
                <= self.quota_critical_utilization):
            raise ValueError("quota utilization thresholds out of order")


def _clamp_score(x: float) -> int:
    return max(0, min(100, int(round(x))))


def _refs(events, limit=5):
    # R7: sorted + deduped so the report is a pure function of the
    # event *set* — input order previously changed which evidence
    # refs (and finding ids) a finding carried.
    refs = {e.evidence.identity(): e.evidence for e in events
            if e.evidence is not None}
    return tuple(refs[k] for k in sorted(refs))[:limit]


def _evidence_key(event):
    """Strong on-chain identity of one log, or None. The same
    (blockHash|txHash, logIndex) cannot be two distinct events, so
    exact replays are duplicates, not activity (R7). Events without
    strong identity are never deduped — repeats may be legitimate."""
    ev = event.evidence
    if ev is None or ev.log_index is None:
        return None
    anchor = ev.block_hash or ev.tx_hash
    if not anchor:
        return None
    return (anchor.lower(), ev.log_index)


def _normalized(event):
    """Case-canonical copy: the same address/policy/target/selector
    in checksum vs lowercase form is one entity. Grouping on the raw
    string let an actor split frequency/cluster counts across case
    variants of their own address (R7)."""
    return replace(
        event,
        user=event.user.lower() if event.user else None,
        target=event.target.lower() if event.target else None,
        policy_id=event.policy_id.lower() if event.policy_id else None,
        selector=event.selector.lower() if event.selector else None)


def _confidence(n: int, complete: bool = True) -> float:
    """Evidence-quantity confidence only: saturates with sample size,
    discounted when part of the input was unusable."""
    base = n / (n + 10.0)
    return round(base if complete else base * 0.7, 3)


def _conf(n, complete, *, window_seconds=None, baseline_sample_size=None,
          data_completeness=None):
    """(confidence value, ConfidenceDerivation) — same value as
    _confidence, with the formula and every input exposed."""
    factor = 1.0 if complete else 0.7
    return _confidence(n, complete), ConfidenceDerivation(
        formula="evidenceCount/(evidenceCount+10) * completenessFactor",
        evidence_count=n, window_seconds=window_seconds,
        baseline_sample_size=baseline_sample_size,
        data_completeness=data_completeness,
        completeness_factor=factor,
        note=("input complete" if complete else
              "discounted x0.7: part of the input was malformed, "
              "untimed, or truncated"))


def _fixed_conf(n, note, *, window_seconds=None):
    return 1.0, ConfidenceDerivation(
        formula="fixed 1.0 (directly counted input fact, not an "
                "estimate)", evidence_count=n,
        window_seconds=window_seconds, data_completeness=None,
        completeness_factor=None, note=note)


def _breakdown(score, contributions):
    """Append an explicit clamp/rounding adjustment when the raw
    rule terms do not already sum to the displayed 0-100 score, so
    the breakdown always derives the score exactly."""
    out = list(contributions)
    total = sum(c.points for c in out)
    if abs(total - score) > 1e-9:
        out.append(ScoreContribution(
            "clamp_rounding_adjustment", round(total, 4), "0-100",
            score - total, 1.0,
            "score = clamp(round(raw rule output), 0, 100); this "
            "entry is the exact difference"))
    return tuple(out)


def _bucket_median_mad(values):
    if not values:
        return None, None
    med = statistics.median(values)
    mad = statistics.median([abs(v - med) for v in values])
    return float(med), float(mad)


class RiskPredictor:
    def __init__(self, config: RiskConfig | None = None):
        self.config = config or RiskConfig()
        self.config.validate()

    # -- public API ----------------------------------------------------
    def analyze(self, events, *, quota: QuotaSnapshot | None = None,
                now: int | None = None,
                provenance: Provenance | None = None) -> IntelligenceReport:
        cfg = self.config
        prov = provenance or Provenance()
        # R7: consume lazily up to max_events+1. Materialising the
        # whole iterable first made max_events no bound at all against
        # an unbounded generator (memory DoS before truncation).
        raw, truncated = [], False
        if events is not None:
            try:
                iterator = iter(events)
            except TypeError:
                iterator = iter([events])
            for item in iterator:
                if len(raw) >= cfg.max_events:
                    truncated = True
                    break
                raw.append(item)

        valid, malformed, duplicates = [], 0, 0
        seen_keys = set()
        for e in raw:
            if isinstance(e, SponsorshipEvent) and e.validate() is None:
                key = _evidence_key(e)
                if key is not None and key in seen_keys:
                    duplicates += 1
                    continue
                if key is not None:
                    seen_keys.add(key)
                valid.append(_normalized(e))
            else:
                malformed += 1
        timed_all = [e for e in valid if e.timestamp is not None]
        untimed = len(valid) - len(timed_all)
        now_derived = now is None
        if now is None:
            now = max((e.timestamp for e in timed_all), default=None)
        elif not isinstance(now, int) or isinstance(now, bool) or now < 0:
            raise ValueError("now must be a non-negative int or None")
        # R7: future-dated events (timestamp > now) cannot be in any
        # window ending at now. They previously counted as fully
        # usable (completeness 1.0, overall score 0 on an all-future
        # input) and still fed the gas rule. Exclude + report them.
        future = [e for e in timed_all
                  if now is not None and e.timestamp > now]
        future_ids = {id(e) for e in future}
        timed = [e for e in timed_all if id(e) not in future_ids]
        # R7 calibration honesty: with a derived `now`, one isolated
        # future-dated event anchors every window past all real
        # activity and suppresses findings silently. That cannot be
        # distinguished from legitimately resumed activity, so it is
        # flagged as a data-quality fact instead of assumed either way.
        isolated_anchor = False
        if now_derived and len(timed) >= 2:
            stamps = sorted(e.timestamp for e in timed)
            isolated_anchor = stamps[-1] - stamps[-2] \
                > cfg.window_seconds + cfg.baseline_seconds
        usable = [e for e in valid
                  if e.timestamp is None
                  or now is None or e.timestamp <= now]

        dq = {"eventsReceived": len(raw), "eventsValid": len(valid),
              "eventsMalformed": malformed, "eventsWithoutTimestamp": untimed,
              "eventsInFuture": len(future),
              "duplicateEventsExcluded": duplicates,
              "nowDerivedFromLatestEvent": now_derived,
              "isolatedDerivedAnchor": isolated_anchor,
              "truncated": truncated, "maxEvents": cfg.max_events}
        if not valid and quota is None:
            return IntelligenceReport(
                ReportStatus.UNAVAILABLE, (), now, prov, dq,
                {"reason": "no usable events and no quota snapshot supplied"})

        findings: list[Finding] = []
        complete = malformed == 0 and untimed == 0 and not truncated \
            and not future and duplicates == 0 and not isolated_anchor
        # Fraction of received events usable in time-window rules.
        completeness = (len(timed) / len(raw)) if raw else None
        dq["dataCompleteness"] = (round(completeness, 4)
                                  if completeness is not None else None)
        if malformed or truncated or untimed or future or duplicates \
                or isolated_anchor:
            reasons = []
            if malformed:
                reasons.append(f"{malformed} malformed event(s) excluded")
            if duplicates:
                reasons.append(
                    f"{duplicates} duplicate event(s) with identical "
                    "on-chain evidence identity excluded (replays are "
                    "not activity)")
            if untimed:
                reasons.append(
                    f"{untimed} event(s) without timestamps excluded "
                    "from time-window rules")
            if future:
                reasons.append(
                    f"{len(future)} future-dated event(s) after `now` "
                    "excluded")
            if truncated:
                reasons.append("input truncated at max_events")
            if isolated_anchor:
                reasons.append(
                    "`now` was derived from a latest event isolated "
                    "by more than the window+baseline from all other "
                    "activity; earlier activity falls outside every "
                    "window and was not assessed (supply an explicit "
                    "`now` to rule out a future-dated event)")
            conf, conf_d = _fixed_conf(
                len(raw), "data-quality counts are counted directly "
                          "from the input")
            findings.append(Finding(
                Category.DATA_QUALITY, ClaimType.FACT, 20,
                "Input data incomplete",
                "; ".join(reasons)
                + ". Conclusions cover only the usable evidence; an "
                  "absence of other findings is not evidence of "
                  "absence.",
                RecommendedAction.CHECK_DATA_SOURCE, conf, now,
                metrics=dict(dq), source_kind=prov.source_kind,
                score_breakdown=_breakdown(20, [ScoreContribution(
                    "incomplete_input",
                    malformed + duplicates + untimed + len(future), 0,
                    20, 1.0,
                    "fixed 20 points when any input was malformed, "
                    "duplicated, untimed, future-dated, or truncated")]),
                confidence_derivation=conf_d,
                baseline_comparison=BaselineComparison(
                    "not_applicable", malformed,
                    note="data-quality fact; no historical baseline")))

        if now is not None and timed:
            recent = [e for e in timed
                      if now - cfg.window_seconds < e.timestamp <= now]
            baseline = [e for e in timed
                        if now - cfg.window_seconds - cfg.baseline_seconds
                        < e.timestamp <= now - cfg.window_seconds]
            findings += self._frequency(recent, baseline, now, prov,
                                        complete, completeness)
            findings += self._failures(recent, baseline, now, prov,
                                       complete, completeness)
            findings += self._spend_deviation(recent, baseline, now, prov,
                                              complete, completeness)
            findings += self._cluster(recent, now, prov, complete,
                                      completeness)
        findings += self._gas(usable, now, prov, complete, completeness)
        if quota is not None:
            findings += self._quota(quota, timed, now, prov, complete,
                                    completeness)
        elif valid:
            dq["quota"] = "UNAVAILABLE: no quota snapshot supplied"

        findings.sort(key=lambda f: (-f.score, f.category.value,
                                     str(f.subject)))
        summary = {
            "eventsAnalysed": len(usable),
            "distinctUsers": len({e.user for e in usable if e.user}),
            "settled": sum(e.kind is EventKind.SETTLED for e in usable),
            "failed": sum(e.kind is EventKind.FAILED for e in usable),
            "rejected": sum(e.kind is EventKind.REJECTED for e in usable),
            "fallback": sum(e.kind is EventKind.FALLBACK for e in usable),
            "findingsByCategory": {
                c.value: sum(f.category is c for f in findings)
                for c in Category if any(f.category is c for f in findings)},
        }
        return IntelligenceReport(ReportStatus.OK, tuple(findings), now,
                                  prov, dq, summary)

    def analyze_or_unknown(self, fetch, **kw) -> IntelligenceReport:
        """RPC-failure boundary: `fetch()` returns (events, quota) or
        raises. Any failure => UNKNOWN report (never healthy, never a
        fabricated score), error text sanitized/redacted."""
        prov = kw.get("provenance") or Provenance()
        try:
            events, quota = fetch()
            # R7: the analysis itself is inside the boundary too — an
            # adversarial payload that crashes analyze() must fail
            # closed to UNKNOWN, not propagate as an exception a
            # caller might render as "no findings".
            return self.analyze(events, quota=quota, **kw)
        except Exception as exc:  # fail closed, like the detector
            return IntelligenceReport(
                ReportStatus.UNKNOWN, (), kw.get("now"), prov,
                {"error": sanitize_untrusted_text(
                    f"{type(exc).__name__}: {exc}")},
                {"reason": "data source or analysis failed; risk is "
                           "UNKNOWN, not low"})

    # -- rules -----------------------------------------------------------
    def _baseline_buckets(self, baseline, now, value_fn):
        """Per-recent-window-sized bucket values over the baseline
        window, for median/MAD comparison. Bucket count is
        baseline_seconds/window_seconds (6 by default)."""
        cfg = self.config
        n_buckets = max(1, cfg.baseline_seconds // cfg.window_seconds)
        buckets = []
        for i in range(n_buckets):
            hi = now - cfg.window_seconds - i * cfg.window_seconds
            lo = hi - cfg.window_seconds
            buckets.append(value_fn(
                [e for e in baseline if lo < e.timestamp <= hi]))
        return buckets

    def _frequency(self, recent, baseline, now, prov, complete,
                   completeness=None):
        cfg, out = self.config, []
        # R7: one-pass grouping. Per-user rescans were O(users x
        # events) — 10k distinct users at max_events is an
        # adversarial CPU sink inside a bounded input.
        recent_by_user: dict = {}
        for e in recent:
            if e.user:
                recent_by_user.setdefault(e.user, []).append(e)
        baseline_by_user: dict = {}
        for e in baseline:
            if e.user:
                baseline_by_user.setdefault(e.user, []).append(e)
        for user in sorted(recent_by_user):
            r = recent_by_user[user]
            b = baseline_by_user.get(user, [])
            if len(r) < cfg.frequency_min_recent:
                continue
            expected = len(b) * cfg.window_seconds / cfg.baseline_seconds
            if len(b) < cfg.min_baseline_events:
                # No trustworthy baseline: report the fact, no ratio claim.
                conf, conf_d = _conf(
                    len(r), complete, window_seconds=cfg.window_seconds,
                    baseline_sample_size=len(b),
                    data_completeness=completeness)
                out.append(Finding(
                    Category.FREQUENCY, ClaimType.FACT, 25,
                    "High recent activity, no baseline",
                    f"{len(r)} events in the last {cfg.window_seconds}s; "
                    f"only {len(b)} baseline events, so no deviation "
                    "ratio is claimed. Unusual activity alone does not "
                    "imply misuse.",
                    RecommendedAction.MONITOR, conf,
                    now, user, {"recentCount": len(r),
                                "baselineCount": len(b),
                                "windowSeconds": cfg.window_seconds},
                    _refs(r), prov.source_kind,
                    score_breakdown=_breakdown(25, [ScoreContribution(
                        "recent_count", len(r),
                        cfg.frequency_min_recent, 25, 1.0,
                        "fixed 25 points: recent count at/above the "
                        "minimum with insufficient baseline; no ratio "
                        "term is added without a baseline")]),
                    confidence_derivation=conf_d,
                    baseline_comparison=BaselineComparison(
                        "insufficient_baseline", len(r),
                        baseline_sample_size=len(b),
                        recent_sample_size=len(r),
                        minimum_baseline_sample_size=
                        cfg.min_baseline_events,
                        unit="events per window",
                        note="insufficient baseline: median/MAD and "
                             "deviation ratio are not claimed")))
                continue
            ratio = len(r) / expected if expected > 0 else float("inf")
            if ratio < cfg.frequency_ratio_warn:
                continue
            score = _clamp_score(40 + 15 * (ratio - cfg.frequency_ratio_warn))
            conf, conf_d = _conf(
                len(r) + len(b), complete,
                window_seconds=cfg.window_seconds,
                baseline_sample_size=len(b),
                data_completeness=completeness)
            med, mad = _bucket_median_mad(
                self._baseline_buckets(b, now, len))
            out.append(Finding(
                Category.FREQUENCY, ClaimType.ANOMALY, score,
                "Unusual sponsorship frequency",
                f"{len(r)} events in {cfg.window_seconds}s vs "
                f"{expected:.1f} expected from the preceding "
                f"{cfg.baseline_seconds}s baseline ({ratio:.1f}x). "
                "This is a deviation from the address's own baseline, "
                "not evidence of malicious intent.",
                RecommendedAction.REVIEW_POLICY,
                conf, now, user,
                {"recentCount": len(r), "baselineCount": len(b),
                 "expectedRecent": round(expected, 2),
                 "ratio": round(ratio, 2)}, _refs(r), prov.source_kind,
                score_breakdown=_breakdown(score, [
                    ScoreContribution(
                        "ratio_at_threshold", round(ratio, 4),
                        cfg.frequency_ratio_warn, 40, 1.0,
                        "40 base points at the warn ratio"),
                    ScoreContribution(
                        "ratio_excess", round(ratio, 4),
                        cfg.frequency_ratio_warn,
                        15 * (ratio - cfg.frequency_ratio_warn), 15.0,
                        "15 points per 1.0x ratio above the warn "
                        "threshold")]),
                confidence_derivation=conf_d,
                baseline_comparison=BaselineComparison(
                    "sufficient_baseline", len(r), med, mad,
                    baseline_sample_size=len(b),
                    recent_sample_size=len(r),
                    minimum_baseline_sample_size=cfg.min_baseline_events,
                    unit="events per window",
                    note="median/MAD over baseline window-sized "
                         "buckets for this user")))
        return out

    def _failures(self, recent, baseline, now, prov, complete,
                  completeness=None):
        cfg, out = self.config, []
        # R7: one-pass grouping (see _frequency).
        recent_by_subject: dict = {}
        for e in recent:
            if e.user:
                recent_by_subject.setdefault(e.user, []).append(e)
            if e.policy_id and e.policy_id != e.user:
                recent_by_subject.setdefault(e.policy_id, []).append(e)
        baseline_by_subject: dict = {}
        for e in baseline:
            if e.user:
                baseline_by_subject.setdefault(e.user, []).append(e)
            if e.policy_id and e.policy_id != e.user:
                baseline_by_subject.setdefault(
                    e.policy_id, []).append(e)
        subjects = sorted(recent_by_subject)
        emitted_sets: dict = {}
        for subject in subjects:
            evs = recent_by_subject[subject]
            bad = [e for e in evs if e.kind in (EventKind.FAILED,
                                                EventKind.REJECTED)
                   or e.success is False]
            if len(bad) < cfg.failure_min_count or not evs:
                continue
            rate = len(bad) / len(evs)
            if rate < cfg.failure_rate_warn:
                continue
            # R7: the same events under both their user and their
            # policy subject produced two identical findings (double
            # alert, double-counted evidence). Emit once; record the
            # other subject in metrics.
            ev_key = frozenset(id(e) for e in evs)
            if ev_key in emitted_sets:
                kept = emitted_sets[ev_key]
                kept.metrics.setdefault("alsoMatchesSubjects",
                                        []).append(subject)
                continue
            score = _clamp_score(30 + 60 * rate)
            conf, conf_d = _conf(
                len(evs), complete, window_seconds=cfg.window_seconds,
                baseline_sample_size=len(
                    baseline_by_subject.get(subject, [])),
                data_completeness=completeness)
            b_evs = baseline_by_subject.get(subject, [])
            if len(b_evs) >= cfg.min_baseline_events:
                def bucket_rate(bucket):
                    if not bucket:
                        return None
                    return (sum(e.kind in (EventKind.FAILED,
                                           EventKind.REJECTED)
                                or e.success is False
                                for e in bucket) / len(bucket))
                rates = [x for x in self._baseline_buckets(
                    b_evs, now, bucket_rate) if x is not None]
                med, mad = _bucket_median_mad(rates)
                baseline_cmp = BaselineComparison(
                    "sufficient_baseline", round(rate, 4), med, mad,
                    baseline_sample_size=len(b_evs),
                    recent_sample_size=len(evs),
                    minimum_baseline_sample_size=cfg.min_baseline_events,
                    unit="failure rate per window",
                    note="median/MAD of per-bucket baseline failure "
                         "rates for this subject")
            else:
                baseline_cmp = BaselineComparison(
                    "insufficient_baseline", round(rate, 4),
                    baseline_sample_size=len(b_evs),
                    recent_sample_size=len(evs),
                    minimum_baseline_sample_size=cfg.min_baseline_events,
                    unit="failure rate per window",
                    note="insufficient baseline: score rests on the "
                         "recent rate vs its fixed threshold only")
            out.append(Finding(
                Category.FAILURES, ClaimType.ANOMALY, score,
                "Repeated sponsorship failures",
                f"{len(bad)} of {len(evs)} recent events failed or were "
                f"rejected ({rate:.0%}). Causes may include policy "
                "limits, quota, or target reverts — see evidence.",
                RecommendedAction.INVESTIGATE_EVIDENCE,
                conf, now, subject,
                {"failedOrRejected": len(bad), "total": len(evs),
                 "failureRate": round(rate, 3)}, _refs(bad),
                prov.source_kind,
                score_breakdown=_breakdown(score, [
                    ScoreContribution(
                        "failure_rule_base", round(rate, 4),
                        cfg.failure_rate_warn, 30, 1.0,
                        "30 base points when the failure rule fires"),
                    ScoreContribution(
                        "failure_rate", round(rate, 4),
                        cfg.failure_rate_warn, 60 * rate, 60.0,
                        "60 points x observed failure rate")]),
                confidence_derivation=conf_d,
                baseline_comparison=baseline_cmp))
            emitted_sets[ev_key] = out[-1]
        return out

    def _gas(self, valid, now, prov, complete, completeness=None):
        cfg = self.config
        costs = [(e.gas_cost_wei, e) for e in valid
                 if e.gas_cost_wei is not None]
        if len(costs) < cfg.gas_min_samples:
            return []
        values = [c for c, _ in costs]
        median = statistics.median(values)
        mad = statistics.median([abs(v - median) for v in values])
        if median <= 0:
            return []
        outliers = []
        for cost, e in costs:
            ratio = cost / median
            robust_z = (0.6745 * (cost - median) / mad) if mad > 0 else None
            if ratio >= cfg.gas_ratio_warn and (
                    robust_z is None or robust_z >= cfg.gas_mad_k):
                outliers.append((cost, ratio, robust_z, e))
        if not outliers:
            return []
        worst = max(outliers, key=lambda t: t[0])
        score = _clamp_score(35 + 12 * (worst[1] - cfg.gas_ratio_warn)
                             + 5 * min(len(outliers), 5))
        conf, conf_d = _conf(
            len(costs), complete, window_seconds=cfg.window_seconds,
            baseline_sample_size=len(costs),
            data_completeness=completeness)
        return [Finding(
            Category.GAS, ClaimType.ANOMALY, score,
            "Abnormal gas cost outliers",
            f"{len(outliers)} event(s) cost >= {cfg.gas_ratio_warn}x the "
            f"median ({int(median)} wei); worst {worst[0]} wei "
            f"({worst[1]:.1f}x median). High gas can be legitimate "
            "(complex target call, fee spike) — review the evidence.",
            RecommendedAction.INVESTIGATE_EVIDENCE,
            conf, now,
            worst[3].user,
            {"sampleCount": len(costs), "medianWei": int(median),
             "madWei": int(mad), "outlierCount": len(outliers),
             "worstWei": worst[0], "worstRatio": round(worst[1], 2)},
            _refs([o[3] for o in outliers]), prov.source_kind,
            score_breakdown=_breakdown(score, [
                ScoreContribution(
                    "gas_rule_base", round(worst[1], 4),
                    cfg.gas_ratio_warn, 35, 1.0,
                    "35 base points when a gas outlier fires"),
                ScoreContribution(
                    "worst_ratio_excess", round(worst[1], 4),
                    cfg.gas_ratio_warn,
                    12 * (worst[1] - cfg.gas_ratio_warn), 12.0,
                    "12 points per 1.0x worst/median ratio above "
                    "the warn threshold"),
                ScoreContribution(
                    "outlier_count", len(outliers), 5,
                    5 * min(len(outliers), 5), 5.0,
                    "5 points per outlier, capped at 5 outliers")]),
            confidence_derivation=conf_d,
            baseline_comparison=BaselineComparison(
                "sufficient_baseline", worst[0], float(median),
                float(mad), baseline_sample_size=len(costs),
                recent_sample_size=len(outliers),
                minimum_baseline_sample_size=cfg.gas_min_samples,
                unit="wei",
                note="median/MAD over all analysed gas costs; "
                     "observed is the worst outlier"))]

    def _spend_deviation(self, recent, baseline, now, prov, complete,
                         completeness=None):
        cfg = self.config
        def spend(evs):
            return sum(e.gas_cost_wei or 0 for e in evs)
        r_spend, b_spend = spend(recent), spend(baseline)
        if b_spend <= 0 or len(baseline) < cfg.min_baseline_events:
            return []
        expected = b_spend * cfg.window_seconds / cfg.baseline_seconds
        ratio = r_spend / expected if expected > 0 else 0
        if ratio < cfg.frequency_ratio_warn:
            return []
        score = _clamp_score(40 + 15 * (ratio - cfg.frequency_ratio_warn))
        conf, conf_d = _conf(
            len(recent) + len(baseline), complete,
            window_seconds=cfg.window_seconds,
            baseline_sample_size=len(baseline),
            data_completeness=completeness)
        med, mad = _bucket_median_mad(
            self._baseline_buckets(baseline, now, spend))
        return [Finding(
            Category.BASELINE_DEVIATION, ClaimType.ANOMALY, score,
            "Spend rate above baseline",
            f"Recent spend {r_spend} wei in {cfg.window_seconds}s vs "
            f"{expected:.0f} wei expected from baseline ({ratio:.1f}x).",
            RecommendedAction.REVIEW_QUOTA,
            conf, now, None,
            {"recentSpendWei": r_spend, "baselineSpendWei": b_spend,
             "expectedRecentWei": int(expected), "ratio": round(ratio, 2)},
            _refs(recent), prov.source_kind,
            score_breakdown=_breakdown(score, [
                ScoreContribution(
                    "ratio_at_threshold", round(ratio, 4),
                    cfg.frequency_ratio_warn, 40, 1.0,
                    "40 base points at the warn ratio"),
                ScoreContribution(
                    "ratio_excess", round(ratio, 4),
                    cfg.frequency_ratio_warn,
                    15 * (ratio - cfg.frequency_ratio_warn), 15.0,
                    "15 points per 1.0x spend ratio above the warn "
                    "threshold")]),
            confidence_derivation=conf_d,
            baseline_comparison=BaselineComparison(
                "sufficient_baseline", r_spend, med, mad,
                baseline_sample_size=len(baseline),
                recent_sample_size=len(recent),
                minimum_baseline_sample_size=cfg.min_baseline_events,
                unit="wei per window",
                note="median/MAD over baseline window-sized spend "
                     "buckets"))]

    def _quota(self, quota: QuotaSnapshot, timed, now, prov, complete,
               completeness=None):
        cfg = self.config
        # R7: wrong-type or internally inconsistent snapshots are
        # UNKNOWN, never a crash and never a fabricated tier.
        invalid = None
        if not isinstance(quota, QuotaSnapshot):
            invalid = "quota snapshot is not a QuotaSnapshot"
            subject = None
        else:
            invalid = quota.validate()
            subject = (quota.user.lower() if quota.user else None) \
                or (quota.policy_id.lower() if quota.policy_id else None)
        remaining = None if invalid else quota.remaining()
        total = None if invalid else quota.quota_total_wei
        if remaining is None:
            conf, conf_d = _fixed_conf(
                0, "quota snapshot fields were read directly and are "
                   "absent; UNKNOWN is a counted fact, not an estimate",
                window_seconds=cfg.window_seconds)
            return [Finding(
                Category.QUOTA, ClaimType.FACT, 15,
                "Quota state UNKNOWN",
                (f"Quota snapshot is invalid ({invalid}), so "
                 if invalid else
                 "Quota snapshot lacks total/used/remaining, so ")
                + "exhaustion risk cannot be assessed — not assumed low.",
                RecommendedAction.CHECK_DATA_SOURCE, conf, now, subject,
                {"quota": "UNKNOWN",
                 **({"invalidReason": invalid} if invalid else {})},
                (), prov.source_kind,
                score_breakdown=_breakdown(15, [ScoreContribution(
                    "quota_unknown", None, "quota fields present", 15,
                    1.0, "fixed 15 points for an unassessable quota "
                         "state (UNKNOWN, never assumed low)")]),
                confidence_derivation=conf_d,
                baseline_comparison=BaselineComparison(
                    "not_applicable", None,
                    note="quota state unknown; no baseline exists"))]
        # Burn rate from observed settled spend in the recent window.
        # R7: only SETTLED events burn quota (failed/rejected spend
        # previously inflated the projection), and the user match is
        # case-canonical like every other grouping.
        burn_per_sec = None
        if now is not None:
            quota_user = quota.user.lower() if quota.user else None
            recent_spend = sum(
                e.gas_cost_wei or 0 for e in timed
                if e.kind is EventKind.SETTLED
                and now - cfg.window_seconds < e.timestamp <= now
                and (quota_user is None or e.user == quota_user))
            if recent_spend > 0:
                burn_per_sec = recent_spend / cfg.window_seconds
        eta = (remaining / burn_per_sec) if burn_per_sec else None
        utilization = (1 - remaining / total) if total else None
        metrics = {"remainingWei": remaining, "totalWei": total,
                   "utilization": (round(utilization, 4)
                                   if utilization is not None else None),
                   "burnWeiPerSecond": (round(burn_per_sec, 2)
                                        if burn_per_sec else None),
                   "projectedExhaustionSeconds": (int(eta)
                                                  if eta is not None
                                                  else None),
                   "projectionBasis": "recent-window burn rate; "
                                      "assumes rate continues"}
        if remaining == 0:
            score, title = 90, "Quota exhausted"
            tier_signal, tier_observed, tier_threshold = (
                "remaining_wei", remaining, 0)
        elif utilization is not None and \
                utilization >= cfg.quota_critical_utilization:
            score, title = 80, "Quota near exhaustion"
            tier_signal, tier_observed, tier_threshold = (
                "utilization", round(utilization, 4),
                cfg.quota_critical_utilization)
        elif eta is not None and eta <= cfg.window_seconds:
            score, title = 75, "Quota projected to exhaust within window"
            tier_signal, tier_observed, tier_threshold = (
                "projected_exhaustion_seconds", int(eta),
                cfg.window_seconds)
        elif utilization is not None and \
                utilization >= cfg.quota_warn_utilization:
            score, title = 55, "Quota utilization high"
            tier_signal, tier_observed, tier_threshold = (
                "utilization", round(utilization, 4),
                cfg.quota_warn_utilization)
        elif eta is not None and eta <= 24 * 3600:
            score, title = 45, "Quota projected to exhaust within a day"
            tier_signal, tier_observed, tier_threshold = (
                "projected_exhaustion_seconds", int(eta), 24 * 3600)
        else:
            return []
        conf, conf_d = _conf(
            len(timed), complete, window_seconds=cfg.window_seconds,
            baseline_sample_size=None,
            data_completeness=completeness)
        return [Finding(
            Category.QUOTA, ClaimType.INFERENCE, score, title,
            f"Remaining {remaining} wei"
            + (f" of {total} wei ({utilization:.0%} used)"
               if utilization is not None else "")
            + (f"; at the recent burn rate exhaustion is projected in "
               f"~{int(eta)}s if the rate continues (projection, not "
               "a measurement)." if eta is not None else
               "; no recent burn observed, so no exhaustion time is "
               "projected."),
            RecommendedAction.REVIEW_QUOTA,
            conf, now, subject, metrics,
            (), prov.source_kind,
            score_breakdown=_breakdown(score, [ScoreContribution(
                tier_signal, tier_observed, tier_threshold, score, 1.0,
                "fixed tier score: exhausted 90, utilization>=0.95 "
                "80, ETA<=window 75, utilization>=0.80 55, "
                "ETA<=24h 45; first matching tier wins (tiers are "
                "selected, not summed)")]),
            confidence_derivation=conf_d,
            baseline_comparison=BaselineComparison(
                "not_applicable",
                round(utilization, 4) if utilization is not None
                else remaining,
                recent_sample_size=len(timed), unit="utilization",
                note="quota tier rule vs fixed thresholds; no "
                     "historical baseline is used"))]

    def _cluster(self, recent, now, prov, complete, completeness=None):
        cfg, out = self.config, []
        groups: dict = {}
        for e in recent:
            if e.target and e.user:
                groups.setdefault((e.target, e.selector), []).append(e)
        for (target, selector), group in sorted(groups.items(),
                                                key=lambda kv: str(kv[0])):
            # R7 sliding window: the densest cluster_window_seconds
            # subset decides. Using the whole group's span let one
            # old same-target event stretch the span past the window
            # and hide a genuine tight burst (evasion by padding).
            group = sorted(group, key=lambda e: e.timestamp)
            best, best_users, left, counts = [], 0, 0, {}
            for right, e in enumerate(group):
                counts[e.user] = counts.get(e.user, 0) + 1
                while e.timestamp - group[left].timestamp \
                        > cfg.cluster_window_seconds:
                    counts[group[left].user] -= 1
                    if counts[group[left].user] == 0:
                        del counts[group[left].user]
                    left += 1
                if len(counts) > best_users:
                    best_users = len(counts)
                    best = group[left:right + 1]
            evs = best
            users = {e.user for e in evs}
            if len(users) < cfg.cluster_min_users:
                continue
            span = max(e.timestamp for e in evs) - min(
                e.timestamp for e in evs)
            score = _clamp_score(35 + 5 * len(users))
            conf, conf_d = _conf(
                len(evs), complete,
                window_seconds=cfg.cluster_window_seconds,
                baseline_sample_size=None,
                data_completeness=completeness)
            out.append(Finding(
                Category.CLUSTER, ClaimType.HYPOTHESIS, score,
                "Coordinated-looking activity cluster",
                f"{len(users)} distinct users called the same target"
                + (f"/selector {sanitize_untrusted_text(selector, max_len=12)}"
                   if selector else "")
                + f" within {span}s. This MAY indicate coordination, a "
                "popular campaign, or a shared relayer — the evidence "
                "does not distinguish these, and no address is "
                "labelled malicious.",
                RecommendedAction.INVESTIGATE_EVIDENCE,
                conf, now, target,
                {"distinctUsers": len(users), "events": len(evs),
                 "spanSeconds": span}, _refs(evs), prov.source_kind,
                score_breakdown=_breakdown(score, [
                    ScoreContribution(
                        "cluster_rule_base", len(users),
                        cfg.cluster_min_users, 35, 1.0,
                        "35 base points when the cluster rule fires"),
                    ScoreContribution(
                        "distinct_users", len(users),
                        cfg.cluster_min_users, 5 * len(users), 5.0,
                        "5 points per distinct user in the cluster")]),
                confidence_derivation=conf_d,
                baseline_comparison=BaselineComparison(
                    "not_applicable", len(users),
                    recent_sample_size=len(evs), unit="distinct users",
                    note="tight-window threshold rule; no historical "
                         "baseline is used, and coordination remains "
                         "a hypothesis")))
        return out
