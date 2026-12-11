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

import statistics
from dataclasses import dataclass

from .contracts import (
    Category, ClaimType, EventKind, Finding, IntelligenceReport,
    Provenance, QuotaSnapshot, RecommendedAction, ReportStatus,
    SourceKind, SponsorshipEvent, sanitize_untrusted_text,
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
        if self.window_seconds <= 0 or self.baseline_seconds <= 0:
            raise ValueError("windows must be positive")
        if self.max_events <= 0:
            raise ValueError("max_events must be positive")
        if not (0 < self.quota_warn_utilization
                <= self.quota_critical_utilization <= 1):
            raise ValueError("quota utilization thresholds out of order")


def _clamp_score(x: float) -> int:
    return max(0, min(100, int(round(x))))


def _refs(events, limit=5):
    return tuple(e.evidence for e in events if e.evidence is not None)[:limit]


def _confidence(n: int, complete: bool = True) -> float:
    """Evidence-quantity confidence only: saturates with sample size,
    discounted when part of the input was unusable."""
    base = n / (n + 10.0)
    return round(base if complete else base * 0.7, 3)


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
        raw = list(events) if events is not None else []
        truncated = len(raw) > cfg.max_events
        raw = raw[: cfg.max_events]

        valid, malformed = [], 0
        for e in raw:
            if isinstance(e, SponsorshipEvent) and e.validate() is None:
                valid.append(e)
            else:
                malformed += 1
        timed = [e for e in valid if e.timestamp is not None]
        untimed = len(valid) - len(timed)
        if now is None:
            now = max((e.timestamp for e in timed), default=None)

        dq = {"eventsReceived": len(raw), "eventsValid": len(valid),
              "eventsMalformed": malformed, "eventsWithoutTimestamp": untimed,
              "truncated": truncated, "maxEvents": cfg.max_events}
        if not valid and quota is None:
            return IntelligenceReport(
                ReportStatus.UNAVAILABLE, (), now, prov, dq,
                {"reason": "no usable events and no quota snapshot supplied"})

        findings: list[Finding] = []
        complete = malformed == 0 and untimed == 0 and not truncated
        if malformed or truncated:
            findings.append(Finding(
                Category.DATA_QUALITY, ClaimType.FACT, 20,
                "Input data incomplete",
                f"{malformed} malformed event(s) excluded"
                + ("; input truncated at max_events" if truncated else "")
                + ". Conclusions cover only the usable evidence.",
                RecommendedAction.CHECK_DATA_SOURCE, 1.0, now,
                metrics=dict(dq), source_kind=prov.source_kind))

        if now is not None and timed:
            recent = [e for e in timed
                      if now - cfg.window_seconds < e.timestamp <= now]
            baseline = [e for e in timed
                        if now - cfg.window_seconds - cfg.baseline_seconds
                        < e.timestamp <= now - cfg.window_seconds]
            findings += self._frequency(recent, baseline, now, prov, complete)
            findings += self._failures(recent, now, prov, complete)
            findings += self._spend_deviation(recent, baseline, now, prov,
                                              complete)
            findings += self._cluster(recent, now, prov, complete)
        findings += self._gas(valid, now, prov, complete)
        if quota is not None:
            findings += self._quota(quota, timed, now, prov, complete)
        elif valid:
            dq["quota"] = "UNAVAILABLE: no quota snapshot supplied"

        findings.sort(key=lambda f: (-f.score, f.category.value,
                                     str(f.subject)))
        summary = {
            "eventsAnalysed": len(valid),
            "distinctUsers": len({e.user for e in valid if e.user}),
            "settled": sum(e.kind is EventKind.SETTLED for e in valid),
            "failed": sum(e.kind is EventKind.FAILED for e in valid),
            "rejected": sum(e.kind is EventKind.REJECTED for e in valid),
            "fallback": sum(e.kind is EventKind.FALLBACK for e in valid),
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
        except Exception as exc:  # fail closed, like the detector
            return IntelligenceReport(
                ReportStatus.UNKNOWN, (), kw.get("now"), prov,
                {"error": sanitize_untrusted_text(
                    f"{type(exc).__name__}: {exc}")},
                {"reason": "data source failed; risk is UNKNOWN, "
                           "not low"})
        return self.analyze(events, quota=quota, **kw)

    # -- rules -----------------------------------------------------------
    def _frequency(self, recent, baseline, now, prov, complete):
        cfg, out = self.config, []
        users = {e.user for e in recent if e.user}
        for user in sorted(users):
            r = [e for e in recent if e.user == user]
            b = [e for e in baseline if e.user == user]
            if len(r) < cfg.frequency_min_recent:
                continue
            expected = len(b) * cfg.window_seconds / cfg.baseline_seconds
            if len(b) < cfg.min_baseline_events:
                # No trustworthy baseline: report the fact, no ratio claim.
                out.append(Finding(
                    Category.FREQUENCY, ClaimType.FACT, 25,
                    "High recent activity, no baseline",
                    f"{len(r)} events in the last {cfg.window_seconds}s; "
                    f"only {len(b)} baseline events, so no deviation "
                    "ratio is claimed. Unusual activity alone does not "
                    "imply misuse.",
                    RecommendedAction.MONITOR, _confidence(len(r), complete),
                    now, user, {"recentCount": len(r),
                                "baselineCount": len(b),
                                "windowSeconds": cfg.window_seconds},
                    _refs(r), prov.source_kind))
                continue
            ratio = len(r) / expected if expected > 0 else float("inf")
            if ratio < cfg.frequency_ratio_warn:
                continue
            score = _clamp_score(40 + 15 * (ratio - cfg.frequency_ratio_warn))
            out.append(Finding(
                Category.FREQUENCY, ClaimType.ANOMALY, score,
                "Unusual sponsorship frequency",
                f"{len(r)} events in {cfg.window_seconds}s vs "
                f"{expected:.1f} expected from the preceding "
                f"{cfg.baseline_seconds}s baseline ({ratio:.1f}x). "
                "This is a deviation from the address's own baseline, "
                "not evidence of malicious intent.",
                RecommendedAction.REVIEW_POLICY,
                _confidence(len(r) + len(b), complete), now, user,
                {"recentCount": len(r), "baselineCount": len(b),
                 "expectedRecent": round(expected, 2),
                 "ratio": round(ratio, 2)}, _refs(r), prov.source_kind))
        return out

    def _failures(self, recent, now, prov, complete):
        cfg, out = self.config, []
        subjects = sorted({e.user for e in recent if e.user}
                          | {e.policy_id for e in recent if e.policy_id})
        for subject in subjects:
            evs = [e for e in recent
                   if e.user == subject or e.policy_id == subject]
            bad = [e for e in evs if e.kind in (EventKind.FAILED,
                                                EventKind.REJECTED)
                   or e.success is False]
            if len(bad) < cfg.failure_min_count or not evs:
                continue
            rate = len(bad) / len(evs)
            if rate < cfg.failure_rate_warn:
                continue
            score = _clamp_score(30 + 60 * rate)
            out.append(Finding(
                Category.FAILURES, ClaimType.ANOMALY, score,
                "Repeated sponsorship failures",
                f"{len(bad)} of {len(evs)} recent events failed or were "
                f"rejected ({rate:.0%}). Causes may include policy "
                "limits, quota, or target reverts — see evidence.",
                RecommendedAction.INVESTIGATE_EVIDENCE,
                _confidence(len(evs), complete), now, subject,
                {"failedOrRejected": len(bad), "total": len(evs),
                 "failureRate": round(rate, 3)}, _refs(bad),
                prov.source_kind))
        return out

    def _gas(self, valid, now, prov, complete):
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
        return [Finding(
            Category.GAS, ClaimType.ANOMALY, score,
            "Abnormal gas cost outliers",
            f"{len(outliers)} event(s) cost >= {cfg.gas_ratio_warn}x the "
            f"median ({int(median)} wei); worst {worst[0]} wei "
            f"({worst[1]:.1f}x median). High gas can be legitimate "
            "(complex target call, fee spike) — review the evidence.",
            RecommendedAction.INVESTIGATE_EVIDENCE,
            _confidence(len(costs), complete), now,
            worst[3].user,
            {"sampleCount": len(costs), "medianWei": int(median),
             "madWei": int(mad), "outlierCount": len(outliers),
             "worstWei": worst[0], "worstRatio": round(worst[1], 2)},
            _refs([o[3] for o in outliers]), prov.source_kind)]

    def _spend_deviation(self, recent, baseline, now, prov, complete):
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
        return [Finding(
            Category.BASELINE_DEVIATION, ClaimType.ANOMALY, score,
            "Spend rate above baseline",
            f"Recent spend {r_spend} wei in {cfg.window_seconds}s vs "
            f"{expected:.0f} wei expected from baseline ({ratio:.1f}x).",
            RecommendedAction.REVIEW_QUOTA,
            _confidence(len(recent) + len(baseline), complete), now, None,
            {"recentSpendWei": r_spend, "baselineSpendWei": b_spend,
             "expectedRecentWei": int(expected), "ratio": round(ratio, 2)},
            _refs(recent), prov.source_kind)]

    def _quota(self, quota: QuotaSnapshot, timed, now, prov, complete):
        cfg = self.config
        remaining, total = quota.remaining(), quota.quota_total_wei
        subject = quota.user or quota.policy_id
        if remaining is None:
            return [Finding(
                Category.QUOTA, ClaimType.FACT, 15,
                "Quota state UNKNOWN",
                "Quota snapshot lacks total/used/remaining, so "
                "exhaustion risk cannot be assessed — not assumed low.",
                RecommendedAction.CHECK_DATA_SOURCE, 1.0, now, subject,
                {"quota": "UNKNOWN"}, (), prov.source_kind)]
        # Burn rate from observed settled spend in the recent window.
        burn_per_sec = None
        if now is not None:
            recent_spend = sum(
                e.gas_cost_wei or 0 for e in timed
                if now - cfg.window_seconds < e.timestamp <= now
                and (quota.user is None or e.user == quota.user))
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
        elif utilization is not None and \
                utilization >= cfg.quota_critical_utilization:
            score, title = 80, "Quota near exhaustion"
        elif eta is not None and eta <= cfg.window_seconds:
            score, title = 75, "Quota projected to exhaust within window"
        elif utilization is not None and \
                utilization >= cfg.quota_warn_utilization:
            score, title = 55, "Quota utilization high"
        elif eta is not None and eta <= 24 * 3600:
            score, title = 45, "Quota projected to exhaust within a day"
        else:
            return []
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
            _confidence(len(timed), complete), now, subject, metrics,
            (), prov.source_kind)]

    def _cluster(self, recent, now, prov, complete):
        cfg, out = self.config, []
        groups: dict = {}
        for e in recent:
            if e.target and e.user:
                groups.setdefault((e.target, e.selector), []).append(e)
        for (target, selector), evs in sorted(groups.items(),
                                              key=lambda kv: str(kv[0])):
            users = {e.user for e in evs}
            if len(users) < cfg.cluster_min_users:
                continue
            span = max(e.timestamp for e in evs) - min(
                e.timestamp for e in evs)
            if span > cfg.cluster_window_seconds:
                continue
            score = _clamp_score(35 + 5 * len(users))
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
                _confidence(len(evs), complete), now, target,
                {"distinctUsers": len(users), "events": len(evs),
                 "spanSeconds": span}, _refs(evs), prov.source_kind))
        return out
