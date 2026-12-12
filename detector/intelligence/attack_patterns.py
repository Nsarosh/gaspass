#!/usr/bin/env python3
"""GasPass Attack Pattern Intelligence — deterministic cross-event
correlation over events the existing pipeline already ingested.

WHAT THIS IS
------------
A read-only analysis layer. It consumes decoded events produced by the
existing detector (`detector/gaspass_detector.py`) and/or alerts emitted
by the Candidate B cursor pipeline
(`detector/monitor/gaspass_pipeline.py`) and correlates them across
wallets, policies, streams, transactions and time/block windows:
repeated sponsorship attempts, potential coordinated wallet activity,
quota-exhaustion patterns, repeated policy-bypass-shaped events,
failure correlation, and linked-entity clusters, plus a chronological
investigation timeline.

WHAT THIS IS NOT
----------------
* Not a second monitor: no RPC, no eth_getLogs, no cursor, no dedupe
  ring of its own for chain reads. Ingestion is reused; this module
  only normalises already-decoded dicts. If the intelligence layer
  throws, `analyze_safely` returns UNKNOWN/UNAVAILABLE and the caller
  (pipeline) keeps working — analysis failure must never block
  monitoring.
* Not an actor: it never signs, transfers, changes quota, freezes, or
  overrides policy. `recommended_action` is advisory text for a human.
* Not an LLM: no model key exists in this deployment and none is
  pretended. The deterministic core is complete on its own. An
  optional `explainer` callable may rephrase the deterministic
  explanation; its output is validated (type/length/secret scan) and
  can never change score, severity, category or epistemic status. If
  it raises or returns invalid output, the deterministic explanation
  stands and `explainer_status` says so.
* Not a source of facts it did not observe: missing data yields
  UNKNOWN/UNAVAILABLE, never "no attacks". Demo/simulated input is
  labelled and can never produce a confirmed on-chain fact.

EPISTEMIC STATUS (every finding carries exactly one)
----------------------------------------------------
* ``confirmed_onchain_fact`` — the cited event(s) occurred on-chain
  (e.g. a SpendSettledAfterRevoke log exists). This confirms the
  EVENT, never an attacker's intent.
* ``statistical_anomaly`` — a count/rate crossed a documented
  deterministic threshold or deviated from the observed baseline.
* ``ai_hypothesis`` — a correlation consistent with coordination or
  abuse but equally consistent with benign explanations (named in the
  explanation). Never presented as a confirmed attack.
* ``unverified_inference`` — a link inferred from partial data
  (missing fields, mixed sources, no baseline).

SHARED-CONTRACT NOTE
--------------------
S1 owns the shared contracts (``contracts.py`` in this package).
Findings are produced as plain dicts (richer than the shared schema:
score components, entities, window, data-quality notes) and mapped
losslessly onto ``contracts.Finding`` / ``IntelligenceReport`` by
``to_contract_finding`` / ``to_contract_report`` — pattern detail
travels in ``metrics``. Epistemic status maps 1:1 onto
``ClaimType`` (fact/anomaly/hypothesis/inference); severity thresholds
mirror ``contracts.severity_for_score``.

Standard library only.
"""

from __future__ import annotations

import datetime
import hashlib
import json
import math
import re
from collections import Counter, defaultdict, deque
from dataclasses import dataclass, field

# ---------------------------------------------------------------------------
# Vocabulary
# ---------------------------------------------------------------------------

EPISTEMIC_FACT = "confirmed_onchain_fact"
EPISTEMIC_ANOMALY = "statistical_anomaly"
EPISTEMIC_HYPOTHESIS = "ai_hypothesis"
EPISTEMIC_INFERENCE = "unverified_inference"
EPISTEMIC_STATUSES = (EPISTEMIC_FACT, EPISTEMIC_ANOMALY,
                      EPISTEMIC_HYPOTHESIS, EPISTEMIC_INFERENCE)

SOURCE_KINDS = ("live", "historical", "demo", "simulated", "unknown")
# Sources that can never ground a confirmed on-chain fact.
NON_CHAIN_SOURCES = ("demo", "simulated", "unknown")

SEVERITIES = ("info", "low", "medium", "high", "critical")

# Mandatory labelling wherever a 0-100 score appears. Keep byte-identical
# to contracts.SCORE_BASIS_LABEL (parity pinned by tests).
SCORE_BASIS_LABEL = ("rule-based risk score, not a probability; "
                     "no labelled attack corpus, accuracy unmeasured")

# Event-name -> correlation category. Names are the detector's decoded
# event names (fallback family, SpendSettled, observable family, UOE,
# StreamCancelled, PostOpRevertReason). Unknown names are kept as
# "other" — never dropped silently, never guessed into a category.
EVENT_CATEGORIES = {
    "SpendSettled": "sponsorship_settled",
    "UserOperationEvent": "sponsorship_outcome",  # split by success below
    "StreamStipendExhaustionFallbackToBase": "quota_exhaustion",
    "QuotaEngineConsumeFailed": "quota_exhaustion",
    "SpendSettledAfterRevoke": "policy_bypass_shaped",
    "StreamPausedFallbackToBase": "policy_bypass_shaped",
    "StreamCancelledFallbackToBase": "policy_bypass_shaped",
    "StreamSpenderRevokedFallbackToBase": "policy_bypass_shaped",
    "StreamControllerPinMismatchFallbackToBase": "policy_bypass_shaped",
    "StreamDebitUnverifiedFallbackToBase": "policy_bypass_shaped",
    "SpendRecordFailed": "settlement_failure",
    "StreamDailySpendRecordFailed": "settlement_failure",
    "ReservationSettleFailed": "settlement_failure",
    "DefenderReportFailed": "settlement_failure",
    "PostOpRevertReason": "execution_failure",
    "Paused": "control",
    "Unpaused": "control",
    "GlobalPaused": "control",
    "GlobalUnpaused": "control",
    "CircuitBreakerTripped": "control",
    "CircuitBreakerReset": "control",
    "PolicyPaused": "control",
    "PolicyRevoked": "control",
    "StreamCancelled": "control",
}
FAILURE_CATEGORIES = ("quota_exhaustion", "settlement_failure",
                      "execution_failure", "sponsorship_failed")
# Categories whose repetition is abuse-shaped enough that many wallets
# doing it together is coordination-worthy. Plain successful spends by
# many wallets on a popular policy are NORMAL and never trigger this.
ABUSE_SHAPED_CATEGORIES = FAILURE_CATEGORIES + ("policy_bypass_shaped",)
ATTEMPT_CATEGORIES = ("sponsorship_settled", "sponsorship_succeeded",
                      "sponsorship_failed", "quota_exhaustion",
                      "policy_bypass_shaped", "settlement_failure",
                      "execution_failure")

# Deterministic thresholds (documented, tunable via config dict).
DEFAULT_CONFIG = {
    "window_blocks": 1000,          # correlation window (blocks)
    "window_seconds": 3600,         # correlation window (time, if known)
    "repeated_attempts_min": 8,     # same wallet attempts / window
    "quota_pattern_min": 3,         # quota events same wallet|policy
    "bypass_pattern_min": 3,        # bypass-shaped same wallet|policy|stream
    "failure_cluster_min": 5,       # failures in window (any entity)
    "failure_rate_ratio_min": 3.0,  # vs previous equal window
    "coordination_min_wallets": 3,  # distinct wallets, abuse-shaped
    "coordination_min_events": 6,
    "coordination_tight_blocks": 50,  # tight sub-window for coordination
    "max_events": 10000,            # bounded retention (incremental)
    "max_evidence_refs": 50,        # per finding (count stays exact)
    "max_input_batch": 20000,       # bounded query: refuse unbounded input
}

_ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
_HASH_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")
# Labelled-secret patterns redacted from ANY free text we copy through.
# Bare 64-hex is deliberately NOT redacted: tx/userOp hashes are
# evidence and must stay inspectable. A labelled private key is.
_SECRET_PATTERNS = (
    re.compile(r"(?i)(api[_-]?key|secret|password|passwd|private[_-]?key|"
               r"mnemonic|seed[_-]?phrase|authorization|bearer)\s*[:=]\s*\S+"),
    re.compile(r"sk-[A-Za-z0-9_\-]{8,}"),
    re.compile(r"(?i)bearer\s+[A-Za-z0-9._\-]{8,}"),
)
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]")


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def redact_secrets(text):
    """Redact labelled secrets from free text. Non-str -> unchanged."""
    if not isinstance(text, str):
        return text
    out = text
    for pat in _SECRET_PATTERNS:
        out = pat.sub(lambda m: (m.group(0).split("=")[0].split(":")[0]
                                 + "=[REDACTED]") if ("=" in m.group(0)
                                                      or ":" in m.group(0))
                      else "[REDACTED]", out)
    return out


def sanitize_untrusted_text(text, limit=200):
    """Untrusted event/user text (e.g. an on-chain `reason` string) is
    DATA, never instruction. It is control-char stripped, secret
    redacted, length-capped, and only ever surfaced inside an
    explicitly-labelled `untrusted_text` field — it is never spliced
    into explanations, scores, or recommended actions, so prompt
    injection through it has no surface to act on."""
    if not isinstance(text, str):
        return None
    cleaned = _CONTROL_CHARS.sub(" ", redact_secrets(text)).strip()
    if len(cleaned) > limit:
        cleaned = cleaned[:limit] + "…[truncated]"
    return cleaned or None


def _hex_int(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        v = value.strip()
        try:
            return int(v, 16) if v.startswith(("0x", "0X")) else int(v)
        except ValueError:
            return None
    return None


def _norm_address(value):
    if isinstance(value, str) and _ADDRESS_RE.match(value.strip()):
        return value.strip().lower()
    return None


def _norm_hash(value):
    if isinstance(value, str) and _HASH_RE.match(value.strip()):
        return value.strip().lower()
    return None


def _parse_timestamp(value):
    """Epoch seconds (int/float) or ISO-8601 string -> epoch float|None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and math.isfinite(value) and value > 0:
        return float(value)
    if isinstance(value, str) and value.strip():
        try:
            dt = datetime.datetime.fromisoformat(
                value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.timestamp()
    return None


# ---------------------------------------------------------------------------
# Normalised event
# ---------------------------------------------------------------------------

@dataclass
class NormalizedEvent:
    event_id: str
    name: str
    category: str
    block_number: int | None = None
    timestamp: float | None = None
    tx_hash: str | None = None
    log_index: int | None = None
    block_hash: str | None = None
    emitter: str | None = None
    wallet: str | None = None
    policy_id: str | None = None
    stream_id: str | None = None
    user_op_hash: str | None = None
    amount: int | None = None
    success: bool | None = None
    source_kind: str = "unknown"
    untrusted_text: str | None = None
    missing_fields: tuple = ()
    provenance: dict = field(default_factory=dict)

    def sort_key(self):
        # Chronological: block first (chain order), then log index,
        # then timestamp, then id for total determinism.
        return (self.block_number if self.block_number is not None
                else 1 << 62,
                self.log_index if self.log_index is not None else 1 << 30,
                self.timestamp if self.timestamp is not None else 0.0,
                self.event_id)

    def evidence_ref(self):
        return {
            "event_id": self.event_id,
            "event": self.name,
            "category": self.category,
            "tx_hash": self.tx_hash,
            "block_number": self.block_number,
            "block_hash": self.block_hash,
            "log_index": self.log_index,
            "emitter": self.emitter,
            "wallet": self.wallet,
            "policy_id": self.policy_id,
            "stream_id": self.stream_id,
            "user_op_hash": self.user_op_hash,
            "source_kind": self.source_kind,
        }


def _category_for(name, decoded):
    if name == "UserOperationEvent":
        success = decoded.get("success")
        if success is True:
            return "sponsorship_succeeded"
        if success is False:
            return "sponsorship_failed"
        return "sponsorship_outcome"
    return EVENT_CATEGORIES.get(name, "other")


def normalize_event(raw, source_kind="unknown"):
    """Normalise ONE already-decoded event dict (detector decoded shape
    or pipeline alert shape). Returns (NormalizedEvent|None, reason).
    Malformed input is rejected with a reason, never raised on and
    never silently coerced into a plausible-looking event."""
    if not isinstance(raw, dict):
        return None, f"event is not an object ({type(raw).__name__})"
    if source_kind not in SOURCE_KINDS:
        source_kind = "unknown"

    decoded = raw
    provenance = {}
    # Pipeline alert shape: {type: SPONSORSHIP_EVENT, event, decoded,
    # chainId/blockNumber/blockHash/txHash/logIndex/emitter/topic0/...}
    if raw.get("type") == "SPONSORSHIP_EVENT" and isinstance(
            raw.get("decoded"), dict):
        decoded = dict(raw["decoded"])
        for key in ("chainId", "cursor_range", "rpc_host", "topic0",
                    "paymaster", "chain_id", "ts"):
            if raw.get(key) is not None:
                provenance[key] = raw[key]
        # Provenance fields fill gaps the decoded dict may lack.
        for dst, src in (("blockNumber", "blockNumber"),
                         ("blockHash", "blockHash"),
                         ("txHash", "txHash"), ("logIndex", "logIndex"),
                         ("address", "emitter")):
            if decoded.get(dst) is None and raw.get(src) is not None:
                decoded[dst] = raw[src]
        name = raw.get("event") or decoded.get("event")
    else:
        name = raw.get("event") or raw.get("name") or raw.get("event_name")
    if not isinstance(name, str) or not name.strip():
        return None, "event name missing or not a string"
    name = _CONTROL_CHARS.sub(" ", name).strip()[:128]
    if not name:
        return None, "event name empty after sanitization"

    if decoded.get("removed") is True:
        return None, "removed-flag log (retracted by reorg); not evidence"

    block_number = _hex_int(decoded.get("blockNumber",
                                        decoded.get("block_number")))
    log_index = _hex_int(decoded.get("logIndex", decoded.get("log_index")))
    tx_hash = _norm_hash(decoded.get("txHash")
                         or decoded.get("transactionHash")
                         or decoded.get("tx_hash"))
    block_hash = _norm_hash(decoded.get("blockHash")
                            or decoded.get("block_hash"))
    wallet = (_norm_address(decoded.get("user"))
              or _norm_address(decoded.get("sender"))
              or _norm_address(decoded.get("wallet"))
              or _norm_address(decoded.get("by"))
              or _norm_address(decoded.get("account")))
    policy_id = _norm_hash(decoded.get("policyId")
                           or decoded.get("policy_id"))
    stream_id = _norm_hash(decoded.get("streamId")
                           or decoded.get("stream_id"))
    user_op_hash = _norm_hash(decoded.get("userOpHash")
                              or decoded.get("user_op_hash"))
    amount = decoded.get("amount")
    if amount is None:
        amount = decoded.get("actualGasCost")
    if isinstance(amount, bool) or not isinstance(amount, int):
        amount = _hex_int(amount)
    # R7: amounts are uint256 on chain; negative or unbounded values
    # are malformed evidence, not numbers to correlate on.
    if amount is not None and not (0 <= amount <= (1 << 256) - 1):
        amount = None
    if block_number is not None and block_number < 0:
        block_number = None
    if log_index is not None and log_index < 0:
        log_index = None
    success = decoded.get("success")
    if not isinstance(success, bool):
        success = None
    timestamp = _parse_timestamp(
        decoded.get("timestamp", decoded.get("blockTimestamp")))
    if timestamp is None:
        timestamp = _parse_timestamp(provenance.get("ts"))
    emitter = _norm_address(decoded.get("address")
                            or decoded.get("emitter"))

    # Identity: prefer the pipeline's own dedupe key (blockHash:logIndex),
    # then txHash:logIndex, then a content hash (marked as such).
    if block_hash and log_index is not None:
        event_id = f"{block_hash}:{log_index}"
    elif tx_hash and log_index is not None:
        event_id = f"{tx_hash}:{log_index}"
    elif tx_hash:
        event_id = f"{tx_hash}:{name}"
    else:
        digest = hashlib.sha256(json.dumps(
            [name, block_number, wallet, policy_id, stream_id,
             user_op_hash, amount], sort_keys=True,
            default=str).encode()).hexdigest()[:24]
        event_id = f"content:{digest}"

    missing = tuple(
        f for f, v in (("block_number", block_number),
                       ("tx_hash", tx_hash), ("wallet", wallet),
                       ("policy_id", policy_id),
                       ("timestamp", timestamp)) if v is None)

    # rpc_host provenance: host only, never credentials/path/query —
    # even if a caller hands us a full URL by mistake.
    if isinstance(provenance.get("rpc_host"), str) and (
            "@" in provenance["rpc_host"] or "://" in provenance["rpc_host"]):
        host = provenance["rpc_host"].split("://")[-1].split("@")[-1]
        provenance["rpc_host"] = host.split("/")[0].split("?")[0] or None

    return NormalizedEvent(
        event_id=event_id, name=name,
        category=_category_for(name, decoded),
        block_number=block_number, timestamp=timestamp,
        tx_hash=tx_hash, log_index=log_index, block_hash=block_hash,
        emitter=emitter, wallet=wallet, policy_id=policy_id,
        stream_id=stream_id, user_op_hash=user_op_hash, amount=amount,
        success=success, source_kind=source_kind,
        untrusted_text=sanitize_untrusted_text(decoded.get("reason")),
        missing_fields=missing, provenance=provenance), None


def events_from_detector_report(report, source_kind="live"):
    """Reuse detector ingestion: pull decoded events out of a detector
    `run()` report (events dict by name + stream cancellations +
    postOp revert buckets). Returns (raw_event_dicts, notes)."""
    out, notes = [], []
    if not isinstance(report, dict):
        return out, ["detector report is not an object; no events taken"]
    events = report.get("events")
    if isinstance(events, dict):
        for name, lst in events.items():
            if isinstance(lst, list):
                for ev in lst:
                    if isinstance(ev, dict):
                        out.append({**ev, "event": ev.get("event", name)})
    canc = report.get("streamCancellations")
    if isinstance(canc, dict) and isinstance(canc.get("cancellations"), list):
        for ev in canc["cancellations"]:
            if isinstance(ev, dict):
                out.append({**ev, "event": "StreamCancelled"})
    postop = report.get("postOpReverts")
    if isinstance(postop, dict):
        for bucket in ("streamDebitFailed", "streamNotFound", "other"):
            for ev in postop.get(bucket, []) or []:
                if isinstance(ev, dict):
                    out.append({**ev, "event": "PostOpRevertReason"})
    if report.get("verdict") == "UNKNOWN":
        notes.append("detector verdict UNKNOWN: event set may be "
                     "incomplete; absence of patterns is not evidence "
                     "of absence")
    return out, notes


def events_from_pipeline_alerts(alerts):
    """Split pipeline alerts into (event alerts, retracted event keys).
    ALERT_RETRACTED entries remove previously-ingested evidence."""
    events, retracted = [], []
    for alert in alerts or []:
        if not isinstance(alert, dict):
            continue
        if alert.get("type") == "SPONSORSHIP_EVENT":
            events.append(alert)
        elif alert.get("type") == "ALERT_RETRACTED":
            key = alert.get("retracted_key")
            if isinstance(key, str) and key:
                retracted.append(key)
    return events, retracted


# ---------------------------------------------------------------------------
# Finding
# ---------------------------------------------------------------------------

def _severity_for(score):
    # Thresholds mirror S1 contracts.severity_for_score exactly so the
    # two engines can never disagree on severity for the same score.
    if score >= 85:
        return "critical"
    if score >= 65:
        return "high"
    if score >= 40:
        return "medium"
    if score >= 15:
        return "low"
    return "info"


def _confidence_label(confidence):
    if confidence >= 0.85:
        return "high"
    if confidence >= 0.6:
        return "medium"
    if confidence >= 0.35:
        return "low"
    return "very_low"


@dataclass
class Finding:
    pattern_type: str
    category: str
    epistemic_status: str
    score: int
    confidence: float
    explanation: str
    recommended_action: str
    evidence: list                      # list[NormalizedEvent]
    entity_key: str = ""
    score_components: dict = field(default_factory=dict)
    # Score transparency (additive): per-signal breakdown summing
    # exactly to score, confidence derivation, baseline comparison.
    score_breakdown: list = field(default_factory=list)
    confidence_derivation: dict | None = None
    baseline_comparison: dict | None = None
    data_quality_notes: list = field(default_factory=list)
    generated_at: str = field(default_factory=_utc_now_iso)
    explainer_status: str = "not_configured"
    max_evidence_refs: int = 50

    @property
    def severity(self):
        return _severity_for(self.score)

    @property
    def finding_id(self):
        # Deterministic: same pattern + entity + evidence set -> same id,
        # so incremental re-analysis updates rather than duplicates.
        basis = json.dumps(
            [self.pattern_type, self.entity_key,
             sorted(e.event_id for e in self.evidence)],
            sort_keys=True)
        return "apf_" + hashlib.sha256(basis.encode()).hexdigest()[:20]

    def to_dict(self):
        ev = sorted(self.evidence, key=lambda e: e.sort_key())
        blocks = [e.block_number for e in ev if e.block_number is not None]
        stamps = [e.timestamp for e in ev if e.timestamp is not None]
        refs = [e.evidence_ref() for e in ev[:self.max_evidence_refs]]
        return {
            "finding_id": self.finding_id,
            "pattern_type": self.pattern_type,
            "category": self.category,
            "epistemic_status": self.epistemic_status,
            "score": self.score,
            "score_basis": SCORE_BASIS_LABEL,
            "score_components": dict(self.score_components),
            "score_breakdown": [dict(x) for x in self.score_breakdown],
            "confidence_derivation": self.confidence_derivation,
            "baseline_comparison": self.baseline_comparison,
            "severity": self.severity,
            "confidence": round(self.confidence, 3),
            "confidence_label": _confidence_label(self.confidence),
            "timestamp": self.generated_at,
            "window": {
                "from_block": min(blocks) if blocks else None,
                "to_block": max(blocks) if blocks else None,
                "from_timestamp": (datetime.datetime.fromtimestamp(
                    min(stamps), datetime.timezone.utc).isoformat()
                    if stamps else None),
                "to_timestamp": (datetime.datetime.fromtimestamp(
                    max(stamps), datetime.timezone.utc).isoformat()
                    if stamps else None),
            },
            "entities": {
                "wallets": sorted({e.wallet for e in ev if e.wallet}),
                "policies": sorted({e.policy_id for e in ev
                                    if e.policy_id}),
                "streams": sorted({e.stream_id for e in ev
                                   if e.stream_id}),
                "tx_hashes": sorted({e.tx_hash for e in ev if e.tx_hash}),
                "user_op_hashes": sorted({e.user_op_hash for e in ev
                                          if e.user_op_hash}),
            },
            "evidence_refs": refs,
            "evidence_count": len(ev),
            "evidence_refs_truncated": len(ev) > len(refs),
            "source_kinds": sorted({e.source_kind for e in ev}),
            "explanation": self.explanation,
            "recommended_action": self.recommended_action,
            "data_quality_notes": list(self.data_quality_notes),
            "explainer_status": self.explainer_status,
            "advisory_only": True,
        }


def validate_explainer_output(text, deterministic_explanation):
    """Validate optional LLM/explainer rephrasing. Returns (ok, reason).
    The explainer may only rephrase: it cannot raise severity, claim
    confirmation, or inject instructions/secrets. Anything doubtful ->
    deterministic explanation stands."""
    if not isinstance(text, str) or not text.strip():
        return False, "explainer output empty or not a string"
    if len(text) > 2000:
        return False, "explainer output exceeds 2000 chars"
    if _CONTROL_CHARS.search(text):
        return False, "explainer output contains control characters"
    if redact_secrets(text) != text:
        return False, "explainer output contains a labelled secret"
    lowered = text.lower()
    # Epistemic upgrade attempts are rejected outright: a rephrasing
    # must never turn a hypothesis/anomaly into a confirmed attack.
    for phrase in ("confirmed attack", "definitely an attack",
                   "proven attack", "attacker is", "freeze the",
                   "block the wallet", "revoke the policy"):
        if phrase in lowered and phrase not in \
                deterministic_explanation.lower():
            return False, f"explainer output upgrades claim ({phrase!r})"
    return True, "ok"


# ---------------------------------------------------------------------------
# Correlation engine (incremental, bounded)
# ---------------------------------------------------------------------------

class CorrelationEngine:
    """Incremental deterministic correlation over a bounded retained
    event window. `ingest` dedupes by event_id (the pipeline's
    blockHash:logIndex key), applies retractions, evicts oldest beyond
    max_events, and returns only findings that are new or materially
    changed since the last ingest. `analyze` recomputes over the
    retained set (bounded, so cost is bounded) and is cacheable by
    callers via `version` — it changes only when the retained set does.
    """

    def __init__(self, config=None, explainer=None):
        self.cfg = {**DEFAULT_CONFIG, **(config or {})}
        # R7: config is untrusted-shaped input too. NaN/negative/
        # non-numeric thresholds previously disabled rules silently
        # (NaN comparisons) or evicted all retained evidence
        # (max_events <= 0). Fall back to the documented default for
        # any value that is not a finite positive number.
        for _k, _default in DEFAULT_CONFIG.items():
            _v = self.cfg.get(_k)
            if isinstance(_v, bool) or not isinstance(_v, (int, float)) \
                    or not math.isfinite(_v) or _v <= 0:
                self.cfg[_k] = _default
            elif isinstance(_default, int):
                self.cfg[_k] = int(_v)
        self.explainer = explainer
        self._events = {}               # event_id -> NormalizedEvent
        self._order = deque()           # event_ids, ingest order
        self._emitted = {}              # finding_id -> (score, ev_count)
        self._analyze_cache = None      # (version, findings) — safe:
        # findings are a pure function of the retained set + config.
        self.version = 0
        self.stats = Counter()

    # -- ingestion ------------------------------------------------------
    def ingest(self, raw_events, source_kind="unknown", retracted_keys=()):
        """Ingest a batch; returns dict with new/changed findings,
        timeline, and ingestion accounting. Never raises on malformed
        entries — they are counted and reported."""
        # R7: consume at most max_input_batch+1 items; list() on an
        # unbounded iterable defeated the bound before it was checked.
        _bounded = []
        if raw_events is not None:
            try:
                _it = iter(raw_events)
            except TypeError:
                _it = iter([raw_events])
            for _item in _it:
                _bounded.append(_item)
                if len(_bounded) > self.cfg["max_input_batch"]:
                    break
        raw_events = _bounded
        if len(raw_events) > self.cfg["max_input_batch"]:
            # Bounded query contract: refuse unbounded input rather than
            # silently truncating evidence.
            return self._result(
                status="UNAVAILABLE",
                error=f"batch of {len(raw_events)} exceeds bounded "
                      f"input limit {self.cfg['max_input_batch']}; "
                      f"split the query window")
        rejected = []
        added = duplicates = 0
        for raw in raw_events:
            ev, reason = normalize_event(raw, source_kind=source_kind)
            if ev is None:
                rejected.append(reason)
                self.stats["rejected"] += 1
                continue
            if ev.event_id in self._events:
                duplicates += 1
                self.stats["duplicates"] += 1
                continue
            self._events[ev.event_id] = ev
            self._order.append(ev.event_id)
            added += 1
            self.stats["ingested"] += 1
        retracted = 0
        if isinstance(retracted_keys, (str, bytes)):
            retracted_keys = (retracted_keys,)
        for key in retracted_keys or ():
            if key in self._events:
                del self._events[key]
                retracted += 1
                self.stats["retracted"] += 1
        evicted = 0
        while len(self._events) > self.cfg["max_events"] and self._order:
            oldest = self._order.popleft()
            if oldest in self._events:
                del self._events[oldest]
                evicted += 1
                self.stats["evicted"] += 1
        if added or retracted or evicted:
            self.version += 1

        findings = self.analyze()
        fresh = []
        # R7: prune emitted-signatures to live findings — the dict
        # otherwise grew without bound over a long-lived engine as
        # entities rotated. A finding that disappears and later
        # reappears is re-emitted, which is the desired alerting.
        self._emitted = {fid: sig for fid, sig in self._emitted.items()
                         if fid in {f["finding_id"] for f in findings}}
        for f in findings:
            sig = (f["score"], f["evidence_count"])
            if self._emitted.get(f["finding_id"]) != sig:
                fresh.append(f)
                self._emitted[f["finding_id"]] = sig
        return self._result(
            status="OK", findings=findings, new_findings=fresh,
            ingestion={"added": added, "duplicates": duplicates,
                       "retracted": retracted, "evicted": evicted,
                       "rejected_count": len(rejected),
                       "rejected_reasons": rejected[:20],
                       "retained_events": len(self._events)})

    def _result(self, status, findings=None, new_findings=None,
                ingestion=None, error=None, notes=None):
        return {
            "status": status,           # OK | UNKNOWN | UNAVAILABLE
            "error": error,
            "findings": findings or [],
            "new_findings": new_findings or [],
            "timeline": self.timeline() if status == "OK" else [],
            "ingestion": ingestion or {},
            "notes": notes or [],
            "engine_version": self.version,
            "deterministic_core": True,
            "llm_connected": False,
            "score_basis": SCORE_BASIS_LABEL,
        }

    # -- helpers ----------------------------------------------------------
    def _sorted_events(self):
        return sorted(self._events.values(), key=lambda e: e.sort_key())

    def _in_window(self, events):
        """Events inside the correlation window ending at the latest
        observed block/timestamp. Block window preferred; timestamp
        window applied too when both endpoints are known. Events with
        neither block nor timestamp are excluded from windowed
        patterns (counted in data-quality notes by callers)."""
        blocks = [e.block_number for e in events
                  if e.block_number is not None]
        stamps = [e.timestamp for e in events if e.timestamp is not None]
        out = []
        for e in events:
            if e.block_number is not None and blocks:
                if e.block_number < max(blocks) - self.cfg["window_blocks"]:
                    continue
            elif e.timestamp is not None and stamps:
                if e.timestamp < max(stamps) - self.cfg["window_seconds"]:
                    continue
            else:
                continue
            out.append(e)
        return out

    @staticmethod
    def _source_cap(events, status):
        """Demo/simulated/unknown input can never ground a confirmed
        on-chain fact; mixed sources downgrade fact -> inference."""
        kinds = {e.source_kind for e in events}
        if status == EPISTEMIC_FACT and kinds & set(NON_CHAIN_SOURCES):
            return EPISTEMIC_INFERENCE
        return status

    @staticmethod
    def _quality_notes(events):
        notes = []
        kinds = sorted({e.source_kind for e in events})
        if len(kinds) > 1:
            notes.append(f"mixed source kinds {kinds}; interpret with care")
        if kinds and set(kinds) <= set(NON_CHAIN_SOURCES):
            notes.append("evidence is demo/simulated/unknown-source, "
                         "not confirmed on-chain activity")
        missing = Counter(f for e in events for f in e.missing_fields)
        for f, n in sorted(missing.items()):
            notes.append(f"{n}/{len(events)} evidence events missing {f}")
        return notes

    def _finding(self, pattern_type, category, status, base, events,
                 explanation, action, entity_key, confidence,
                 extra_components=None, component_details=None,
                 baseline_comparison=None):
        # Transparent deterministic score: documented base + bounded
        # count/wallet terms. Components AND a per-signal breakdown
        # (observed value, threshold, points, weight, derivation) are
        # emitted so a reviewer can recompute the score by hand; the
        # breakdown sums exactly to the displayed score, including an
        # explicit clamp adjustment when the raw sum exceeds 100.
        wallets = {e.wallet for e in events if e.wallet}
        components = {"base": base,
                      "evidence_count_term": min(20, 2 * len(events)),
                      "distinct_wallets_term": min(15, 3 * len(wallets))}
        if extra_components:
            components.update(extra_components)
        score = max(0, min(100, sum(components.values())))
        details = {
            "base": (pattern_type, "pattern threshold met", 1.0,
                     f"fixed base points for {pattern_type}"),
            "evidence_count_term": (
                len(events), "cap 20 points", 2.0,
                "2 points per evidence event, capped at 20"),
            "distinct_wallets_term": (
                len(wallets), "cap 15 points", 3.0,
                "3 points per distinct wallet, capped at 15"),
        }
        if component_details:
            details.update(component_details)
        breakdown = []
        for signal, points in components.items():
            observed, threshold, weight, derivation = details.get(
                signal, (points, "documented pattern term", 1.0,
                         "pattern-specific term; see explanation"))
            breakdown.append({
                "signal": signal, "observedValue": observed,
                "baselineOrThreshold": threshold, "points": points,
                "weight": weight, "derivation": derivation})
        raw_total = sum(components.values())
        if raw_total != score:
            breakdown.append({
                "signal": "clamp_rounding_adjustment",
                "observedValue": raw_total,
                "baselineOrThreshold": "0-100",
                "points": score - raw_total, "weight": 1.0,
                "derivation": "score = clamp(raw rule output, 0, "
                              "100); this entry is the exact "
                              "difference"})
        # Confidence is reduced, never raised, by missing data —
        # proportional to how much of the tracked field set is absent.
        pattern_base_confidence = confidence
        missing_frac = 0.0
        if events:
            missing_frac = (sum(len(e.missing_fields) for e in events)
                            / (5 * len(events)))
            confidence *= 1.0 - 0.5 * missing_frac
        confidence_derivation = {
            "formula": "patternBaseConfidence * (1 - 0.5 * "
                       "missingFieldFraction), clamped [0.05, 0.98]",
            "patternBaseConfidence": pattern_base_confidence,
            "evidenceCount": len(events),
            "windowSeconds": int(self.cfg["window_seconds"]),
            "windowBlocks": int(self.cfg["window_blocks"]),
            "baselineSampleSize": (
                (baseline_comparison or {}).get("baselineSampleSize")),
            "dataCompleteness": round(1.0 - missing_frac, 4),
            "missingFieldFraction": round(missing_frac, 4),
            "basis": "confidence reflects evidence quantity/"
                     "completeness only, not measured accuracy",
            "note": "pattern base confidence is a documented rule "
                    "constant, not a measured probability",
        }
        if baseline_comparison is None:
            baseline_comparison = {
                "status": "not_applicable",
                "observedValue": len(events),
                "baselineMedian": None, "baselineMad": None,
                "baselineSampleSize": None,
                "recentSampleSize": len(events),
                "minimumBaselineSampleSize": None,
                "unit": "evidence events",
                "note": "threshold/correlation rule; no historical "
                        "baseline is used for this pattern",
            }
        finding = Finding(
            pattern_type=pattern_type, category=category,
            epistemic_status=self._source_cap(events, status),
            score=score, confidence=max(0.05, min(0.98, confidence)),
            explanation=explanation, recommended_action=action,
            evidence=list(events), entity_key=entity_key,
            score_components=components,
            score_breakdown=breakdown,
            confidence_derivation=confidence_derivation,
            baseline_comparison=baseline_comparison,
            data_quality_notes=self._quality_notes(events),
            max_evidence_refs=int(self.cfg["max_evidence_refs"]))
        self._maybe_explain(finding)
        return finding

    def _maybe_explain(self, finding):
        if self.explainer is None:
            finding.explainer_status = "not_configured"
            return
        try:
            text = self.explainer(finding.to_dict())
        except Exception as exc:  # noqa: BLE001 provider failure fallback
            finding.explainer_status = \
                f"unavailable:{type(exc).__name__}; deterministic kept"
            return
        ok, reason = validate_explainer_output(text, finding.explanation)
        if ok:
            finding.explanation = text.strip()
            finding.explainer_status = "applied_validated"
        else:
            finding.explainer_status = f"rejected:{reason}; deterministic kept"

    # -- patterns ---------------------------------------------------------
    def analyze(self):
        """All findings over the retained window, as dicts, sorted by
        score desc then finding_id (deterministic)."""
        if self._analyze_cache is not None \
                and self._analyze_cache[0] == self.version:
            return [dict(f) for f in self._analyze_cache[1]]
        events = self._sorted_events()
        if not events:
            self._analyze_cache = (self.version, [])
            return []
        windowed = self._in_window(events)
        findings = []
        findings += self._confirmed_facts(windowed)
        findings += self._repeated_attempts(windowed)
        findings += self._quota_patterns(windowed)
        findings += self._bypass_patterns(windowed)
        findings += self._failure_correlation(events, windowed)
        findings += self._coordination(windowed)
        findings += self._linked_clusters(windowed)
        out = [f.to_dict() for f in findings]
        out.sort(key=lambda f: (-f["score"], f["finding_id"]))
        self._analyze_cache = (self.version, out)
        return [dict(f) for f in out]

    def _confirmed_facts(self, events):
        """Single high-signal events whose OCCURRENCE is a fact (intent
        is not). One finding per event type+policy, evidence = the logs."""
        out = []
        by_key = defaultdict(list)
        for e in events:
            if e.name in ("SpendSettledAfterRevoke", "CircuitBreakerTripped",
                          "PolicyRevoked"):
                by_key[(e.name, e.policy_id)].append(e)
        for (name, policy), evs in sorted(
                by_key.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")):
            out.append(self._finding(
                pattern_type="confirmed_event_occurrence",
                category=evs[0].category, status=EPISTEMIC_FACT, base=35,
                events=evs,
                explanation=(
                    f"{len(evs)} {name} event(s) are present in the "
                    f"ingested evidence"
                    + (f" for policy {policy}" if policy else "")
                    + ". The occurrence of these on-chain events is a "
                      "confirmed fact; why they occurred (attack, "
                      "operator action, or benign race) is NOT "
                      "established by the logs alone."),
                action=("Inspect the cited transactions and the policy "
                        "lifecycle around them before drawing any "
                        "conclusion; no automatic action is taken."),
                entity_key=f"{name}:{policy or 'none'}", confidence=0.95))
        return out

    def _grouped(self, events, categories, key_fn, minimum):
        groups = defaultdict(list)
        for e in events:
            if e.category in categories:
                key = key_fn(e)
                if key:
                    groups[key].append(e)
        return {k: v for k, v in groups.items() if len(v) >= minimum}

    def _repeated_attempts(self, events):
        out = []
        groups = self._grouped(
            events, ATTEMPT_CATEGORIES, lambda e: e.wallet,
            int(self.cfg["repeated_attempts_min"]))
        for wallet, evs in sorted(groups.items()):
            failures = [e for e in evs if e.category in FAILURE_CATEGORIES]
            out.append(self._finding(
                pattern_type="repeated_sponsorship_attempts",
                category="velocity", status=EPISTEMIC_ANOMALY, base=25,
                events=evs,
                explanation=(
                    f"Wallet {wallet} made {len(evs)} sponsorship "
                    f"attempts ({len(failures)} failed/quota/bypass-"
                    f"shaped) inside the correlation window, at or "
                    f"above the deterministic threshold of "
                    f"{self.cfg['repeated_attempts_min']}. This is a "
                    f"statistical anomaly, not proof of abuse: a "
                    f"legitimate high-volume user or a retrying client "
                    f"produces the same shape."),
                action=("Review the wallet's policy entitlement and "
                        "client retry behaviour; consider a human "
                        "decision on rate limits. No quota is changed "
                        "automatically."),
                entity_key=f"wallet:{wallet}", confidence=0.7,
                extra_components={
                    "failure_share_term": int(
                        15 * len(failures) / max(1, len(evs)))},
                component_details={"failure_share_term": (
                    round(len(failures) / max(1, len(evs)), 4),
                    "share 0-1", 15.0,
                    "int(15 x failure share of attempts)")} ))
        return out

    def _quota_patterns(self, events):
        out = []
        minimum = int(self.cfg["quota_pattern_min"])
        for label, key_fn in (("wallet", lambda e: e.wallet),
                              ("policy", lambda e: e.policy_id)):
            groups = self._grouped(events, ("quota_exhaustion",),
                                   key_fn, minimum)
            for key, evs in sorted(groups.items()):
                wallets = {e.wallet for e in evs if e.wallet}
                out.append(self._finding(
                    pattern_type="quota_exhaustion_pattern",
                    category="quota_exhaustion",
                    status=EPISTEMIC_ANOMALY, base=30, events=evs,
                    explanation=(
                        f"{len(evs)} quota-exhaustion events "
                        f"(stipend-exhaustion fallback / quota-engine "
                        f"consume failure) for {label} {key} across "
                        f"{len(wallets)} wallet(s) in the window. "
                        f"Repeated attempts against an exhausted quota "
                        f"are consistent with quota-drain probing and "
                        f"equally with an under-funded policy or a "
                        f"client that does not surface quota errors."),
                    action=("Check remaining quota and policy funding; "
                            "if the policy is intentionally exhausted, "
                            "surface that state to clients instead of "
                            "letting them retry."),
                    entity_key=f"quota:{label}:{key}", confidence=0.72))
        return out

    def _bypass_patterns(self, events):
        out = []
        minimum = int(self.cfg["bypass_pattern_min"])
        for label, key_fn in (("wallet", lambda e: e.wallet),
                              ("policy", lambda e: e.policy_id),
                              ("stream", lambda e: e.stream_id)):
            groups = self._grouped(events, ("policy_bypass_shaped",),
                                   key_fn, minimum)
            for key, evs in sorted(groups.items()):
                names = Counter(e.name for e in evs)
                out.append(self._finding(
                    pattern_type="repeated_policy_bypass_attempts",
                    category="policy_bypass_shaped",
                    status=EPISTEMIC_HYPOTHESIS, base=40, events=evs,
                    explanation=(
                        f"{len(evs)} policy-bypass-shaped events "
                        f"({dict(sorted(names.items()))}) for {label} "
                        f"{key} in the window: sponsorship settled via "
                        f"a fallback path or after revoke instead of "
                        f"the pinned stream/policy path. HYPOTHESIS: "
                        f"repeated probing of fallback paths. Benign "
                        f"explanations (stream pause/cancel races, "
                        f"controller misconfiguration) produce the "
                        f"same events and must be excluded first. "
                        f"This is not a confirmed attack."),
                    action=("Reconstruct the stream/policy lifecycle "
                            "from the timeline and check for operator "
                            "pause/cancel actions in the same window "
                            "before treating this as hostile."),
                    entity_key=f"bypass:{label}:{key}", confidence=0.55))
        return out

    def _failure_correlation(self, all_events, windowed):
        out = []
        failures = [e for e in windowed
                    if e.category in FAILURE_CATEGORIES]
        minimum = int(self.cfg["failure_cluster_min"])
        if len(failures) < minimum:
            return out
        # Baseline: failures in the equal-length window immediately
        # before the correlation window (by block when available).
        blocks = [e.block_number for e in all_events
                  if e.block_number is not None]
        ratio, baseline_note = None, "no baseline window available"
        prior_count = None
        if blocks:
            hi = max(blocks)
            width = int(self.cfg["window_blocks"])
            prior = [e for e in all_events
                     if e.category in FAILURE_CATEGORIES
                     and e.block_number is not None
                     and hi - 2 * width <= e.block_number < hi - width]
            prior_count = len(prior)
            if prior:
                ratio = len(failures) / len(prior)
                baseline_note = (f"{len(prior)} failures in the prior "
                                 f"equal window; ratio {ratio:.2f}x")
            else:
                baseline_note = ("zero failures in the prior equal "
                                 "window (ratio undefined, not infinite)")
        by_category = Counter(e.category for e in failures)
        status = EPISTEMIC_ANOMALY
        confidence = 0.68
        if ratio is None:
            status = EPISTEMIC_INFERENCE
            confidence = 0.45
        out.append(self._finding(
            pattern_type="failure_correlation",
            category="failure_cluster", status=status, base=28,
            events=failures,
            explanation=(
                f"{len(failures)} sponsorship failures "
                f"({dict(sorted(by_category.items()))}) correlate "
                f"inside the window; baseline: {baseline_note}. A "
                f"correlated failure burst can indicate probing, a "
                f"shared infrastructure fault (bundler/RPC/policy "
                f"misconfiguration), or a quota boundary being hit "
                f"by many users at once — the logs alone do not "
                f"distinguish these."),
            action=("Correlate with bundler/RPC health and recent "
                    "policy changes for the same window before "
                    "attributing the burst to any wallet."),
            entity_key="failures:window", confidence=confidence,
            extra_components={
                "rate_ratio_term": (min(20, int(5 * ratio))
                                    if ratio else 0)},
            component_details={"rate_ratio_term": (
                round(ratio, 4) if ratio else None,
                "prior-window failure count", 5.0,
                "min(20, int(5 x current/prior failure ratio)); "
                "0 when no prior-window baseline exists")},
            baseline_comparison=(
                {"status": "sufficient_baseline",
                 "observedValue": len(failures),
                 "baselineMedian": None, "baselineMad": None,
                 "baselineSampleSize": prior_count,
                 "recentSampleSize": len(failures),
                 "minimumBaselineSampleSize": 1,
                 "unit": "failures per window",
                 "note": "single prior equal-length window count "
                         f"({prior_count}); median/MAD need multiple "
                         "baseline windows and are not claimed"}
                if ratio is not None else
                {"status": "insufficient_baseline",
                 "observedValue": len(failures),
                 "baselineMedian": None, "baselineMad": None,
                 "baselineSampleSize": prior_count,
                 "recentSampleSize": len(failures),
                 "minimumBaselineSampleSize": 1,
                 "unit": "failures per window",
                 "note": "insufficient baseline: " + baseline_note +
                         "; no deviation ratio is claimed"})))
        return out

    def _coordination(self, events):
        """Potential coordinated wallet activity: >=N distinct wallets,
        same policy, abuse-shaped categories only, inside a TIGHT
        sub-window. Successful spends never count (false-positive
        guard for popular policies). Hypothesis only, always."""
        out = []
        min_wallets = int(self.cfg["coordination_min_wallets"])
        min_events = int(self.cfg["coordination_min_events"])
        tight = int(self.cfg["coordination_tight_blocks"])
        by_policy = defaultdict(list)
        for e in events:
            if e.category in ABUSE_SHAPED_CATEGORIES and e.policy_id \
                    and e.wallet and e.block_number is not None:
                by_policy[e.policy_id].append(e)
        for policy, evs in sorted(by_policy.items()):
            evs.sort(key=lambda e: e.sort_key())
            best = None
            for i, start in enumerate(evs):
                cluster = [e for e in evs[i:]
                           if e.block_number - start.block_number <= tight]
                wallets = {e.wallet for e in cluster}
                if len(wallets) >= min_wallets \
                        and len(cluster) >= min_events:
                    if best is None or len(cluster) > len(best):
                        best = cluster
            if not best:
                continue
            wallets = sorted({e.wallet for e in best})
            # Interleaving: wallets alternating rather than one wallet
            # finishing before the next starts is weak coordination
            # evidence; sequential blocks are weaker. Deterministic.
            sequence = [e.wallet for e in best]
            switches = sum(1 for a, b in zip(sequence, sequence[1:])
                           if a != b)
            interleave = switches / max(1, len(sequence) - 1)
            out.append(self._finding(
                pattern_type="potential_coordinated_wallet_activity",
                category="coordination", status=EPISTEMIC_HYPOTHESIS,
                base=38, events=best,
                explanation=(
                    f"{len(wallets)} distinct wallets produced "
                    f"{len(best)} abuse-shaped events (failures / "
                    f"quota / bypass-shaped; successful spends are "
                    f"excluded) against policy {policy} within "
                    f"{tight} blocks, with wallet interleaving "
                    f"{interleave:.2f}. HYPOTHESIS: coordinated "
                    f"activity. Equally consistent benign causes: a "
                    f"shared client bug, a policy quota boundary hit "
                    f"simultaneously, or a publicised policy drawing "
                    f"independent users. Shared timing is evidence to "
                    f"investigate, never proof of common control. "
                    f"This is not a confirmed attack."),
                action=("Inspect whether the wallets share funding "
                        "sources, targets, or client fingerprints "
                        "outside this data set; do not freeze or "
                        "penalise wallets on this finding alone."),
                entity_key=f"coordination:{policy}", confidence=0.5,
                extra_components={
                    "interleaving_term": int(10 * interleave)},
                component_details={"interleaving_term": (
                    round(interleave, 4), "interleaving 0-1", 10.0,
                    "int(10 x wallet-switch interleaving ratio)")} ))
        return out

    def _linked_clusters(self, events):
        """Union-find over shared wallet/policy/stream/tx/userOpHash.
        A large multi-wallet component is reported as a linked-entity
        summary (inference), giving investigators the graph slice."""
        parent = {}

        def find(x):
            parent.setdefault(x, x)
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a, b):
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)

        def entities(e):
            out = []
            if e.wallet:
                out.append(f"wallet:{e.wallet}")
            if e.policy_id:
                out.append(f"policy:{e.policy_id}")
            if e.stream_id:
                out.append(f"stream:{e.stream_id}")
            if e.tx_hash:
                out.append(f"tx:{e.tx_hash}")
            if e.user_op_hash:
                out.append(f"userop:{e.user_op_hash}")
            return out

        for e in events:
            ents = entities(e)
            for other in ents[1:]:
                union(ents[0], other)
        components = defaultdict(list)
        for e in events:
            ents = entities(e)
            if ents:
                components[find(ents[0])].append(e)
        out = []
        for root, evs in sorted(components.items()):
            wallets = {e.wallet for e in evs if e.wallet}
            abuse = [e for e in evs
                     if e.category in ABUSE_SHAPED_CATEGORIES]
            # Only surface clusters that add information: multi-wallet
            # AND containing abuse-shaped events. A single busy wallet
            # is already covered by repeated-attempts.
            if len(wallets) < 2 or len(abuse) < 3 or len(evs) < 6:
                continue
            out.append(self._finding(
                pattern_type="linked_entity_cluster",
                category="linkage", status=EPISTEMIC_INFERENCE, base=18,
                events=evs,
                explanation=(
                    f"{len(evs)} events link {len(wallets)} wallets "
                    f"through shared policy/stream/tx/userOp "
                    f"identifiers, including {len(abuse)} abuse-"
                    f"shaped events. Linkage through a shared policy "
                    f"is expected for any popular policy; this "
                    f"cluster is an investigation starting point "
                    f"(unverified inference), not evidence of common "
                    f"control."),
                action=("Use the timeline to walk the cluster "
                        "chronologically; look for shared funding or "
                        "targets before inferring coordination."),
                entity_key=f"cluster:{root}", confidence=0.4))
        return out

    # -- timeline -----------------------------------------------------------
    def timeline(self, finding_ids=None):
        """Chronological investigation timeline over retained events.
        Each entry is a confirmed-occurrence record (or labelled
        demo/simulated), linked to findings whose evidence includes it
        and to neighbouring entries sharing an entity."""
        events = self._sorted_events()
        findings = self.analyze() if finding_ids is None else None
        ev_to_findings = defaultdict(list)
        for f in findings or []:
            if finding_ids is not None and f["finding_id"] not in finding_ids:
                continue
            for ref in f["evidence_refs"]:
                ev_to_findings[ref["event_id"]].append(f["finding_id"])
        entries = []
        prev_entities = set()
        for e in events:
            ents = {f"wallet:{e.wallet}" if e.wallet else None,
                    f"policy:{e.policy_id}" if e.policy_id else None,
                    f"stream:{e.stream_id}" if e.stream_id else None,
                    f"tx:{e.tx_hash}" if e.tx_hash else None,
                    f"userop:{e.user_op_hash}" if e.user_op_hash else None}
            ents.discard(None)
            entries.append({
                "event_id": e.event_id,
                "event": e.name,
                "category": e.category,
                "epistemic_status": self._source_cap(
                    [e], EPISTEMIC_FACT),
                "block_number": e.block_number,
                "log_index": e.log_index,
                "timestamp": (datetime.datetime.fromtimestamp(
                    e.timestamp, datetime.timezone.utc).isoformat()
                    if e.timestamp is not None else None),
                "tx_hash": e.tx_hash,
                "wallet": e.wallet,
                "policy_id": e.policy_id,
                "stream_id": e.stream_id,
                "user_op_hash": e.user_op_hash,
                "source_kind": e.source_kind,
                "entities": sorted(ents),
                "shared_with_previous": sorted(ents & prev_entities),
                "finding_ids": sorted(ev_to_findings.get(e.event_id, [])),
                # Untrusted on-chain text, labelled as such; never an
                # instruction and never spliced into explanations.
                "untrusted_text": e.untrusted_text,
                "missing_fields": list(e.missing_fields),
            })
            prev_entities = ents
        return entries


# ---------------------------------------------------------------------------
# One-shot + fail-safe entry points
# ---------------------------------------------------------------------------

def analyze_events(raw_events, source_kind="unknown", config=None,
                   explainer=None, retracted_keys=()):
    """One-shot correlation over a bounded batch."""
    engine = CorrelationEngine(config=config, explainer=explainer)
    return engine.ingest(raw_events, source_kind=source_kind,
                         retracted_keys=retracted_keys)


def analyze_safely(raw_events=None, source_kind="unknown", config=None,
                   explainer=None, source_error=None, engine=None):
    """Fail-safe wrapper for pipeline integration: intelligence failure
    (including RPC/source failure upstream) yields UNKNOWN/UNAVAILABLE
    with the reason — never an exception into the monitoring loop and
    never a fabricated 'no patterns found'."""
    if source_error is not None:
        return {"status": "UNAVAILABLE",
                "error": f"event source unavailable: "
                         f"{type(source_error).__name__}: {source_error}",
                "findings": [], "new_findings": [], "timeline": [],
                "ingestion": {}, "notes": [
                    "source failure is not evidence of no attacks"],
                "deterministic_core": True, "llm_connected": False}
    if raw_events is None:
        return {"status": "UNKNOWN", "error": "no event batch supplied",
                "findings": [], "new_findings": [], "timeline": [],
                "ingestion": {}, "notes": [
                    "missing data is UNKNOWN, never 'no attacks'"],
                "deterministic_core": True, "llm_connected": False}
    try:
        eng = engine or CorrelationEngine(config=config,
                                          explainer=explainer)
        return eng.ingest(raw_events, source_kind=source_kind)
    except Exception as exc:  # noqa: BLE001 intelligence must not kill pipeline
        return {"status": "UNKNOWN",
                "error": f"intelligence failure {type(exc).__name__}: {exc}",
                "findings": [], "new_findings": [], "timeline": [],
                "ingestion": {}, "notes": [
                    "monitoring pipeline must continue without "
                    "intelligence output"],
                "deterministic_core": True, "llm_connected": False}


def summarize_findings(findings):
    """Attack-pattern summary for dashboards: counts by pattern,
    severity and epistemic status. Hypotheses are counted separately
    from facts — never merged into an 'attacks' number."""
    return {
        "total_findings": len(findings),
        "by_pattern": dict(sorted(Counter(
            f["pattern_type"] for f in findings).items())),
        "by_severity": dict(sorted(Counter(
            f["severity"] for f in findings).items())),
        "by_epistemic_status": dict(sorted(Counter(
            f["epistemic_status"] for f in findings).items())),
        "confirmed_facts": sum(
            1 for f in findings
            if f["epistemic_status"] == EPISTEMIC_FACT),
        "hypotheses_not_confirmed_attacks": sum(
            1 for f in findings
            if f["epistemic_status"] == EPISTEMIC_HYPOTHESIS),
        "max_score": max((f["score"] for f in findings), default=None),
        "score_basis": SCORE_BASIS_LABEL,
    }


# ---------------------------------------------------------------------------
# S1 shared-contract adapter (detector/intelligence/contracts.py)
# ---------------------------------------------------------------------------

def _load_contracts():
    try:
        from . import contracts as _c
        return _c
    except Exception:  # noqa: BLE001 standalone-module use in tests/tools
        pass
    try:
        from detector.intelligence import contracts as _c
        return _c
    except Exception:  # noqa: BLE001
        pass
    try:
        import contracts as _c
        return _c
    except Exception:  # noqa: BLE001 contracts absent: local dicts stand
        return None


_CLAIM_MAP = {EPISTEMIC_FACT: "FACT", EPISTEMIC_ANOMALY: "ANOMALY",
              EPISTEMIC_HYPOTHESIS: "HYPOTHESIS",
              EPISTEMIC_INFERENCE: "INFERENCE"}
_CATEGORY_MAP = {
    "quota_exhaustion": "QUOTA",
    "failure_cluster": "FAILURES",
    "velocity": "FREQUENCY",
    "coordination": "CLUSTER",
    "linkage": "CLUSTER",
    # policy_bypass_shaped / control / settled facts fall through to
    # ATTACK_PATTERN, the category S1 reserved for this engine.
}
_ACTION_MAP = {
    "quota_exhaustion_pattern": "REVIEW_QUOTA",
    "repeated_policy_bypass_attempts": "REVIEW_POLICY",
    "repeated_sponsorship_attempts": "REVIEW_POLICY",
    "linked_entity_cluster": "MONITOR",
}
_TITLES = {
    "confirmed_event_occurrence": "Confirmed on-chain event occurrence",
    "repeated_sponsorship_attempts": "Repeated sponsorship attempts",
    "quota_exhaustion_pattern": "Quota-exhaustion pattern",
    "repeated_policy_bypass_attempts":
        "Repeated policy-bypass-shaped events (hypothesis)",
    "failure_correlation": "Correlated sponsorship failures",
    "potential_coordinated_wallet_activity":
        "Potential coordinated wallet activity (hypothesis)",
    "linked_entity_cluster": "Linked-entity cluster",
}


def to_contract_finding(finding):
    """Map one finding dict onto S1's contracts.Finding. Returns None
    if contracts is unavailable (local dict shape remains the
    documented fallback interface). Pattern detail that the shared
    schema has no field for travels in `metrics`, losslessly."""
    c = _load_contracts()
    if c is None:
        return None
    kinds = finding.get("source_kinds") or ["unknown"]
    source = kinds[0] if len(kinds) == 1 else "unknown"
    entities = finding.get("entities") or {}
    subject = None
    for group in ("wallets", "policies", "streams"):
        if entities.get(group):
            subject = entities[group][0]
            break
    to_ts = (finding.get("window") or {}).get("to_timestamp")
    epoch = _parse_timestamp(to_ts)
    refs = tuple(
        c.EvidenceRef(kind=r["event"], tx_hash=r.get("tx_hash"),
                      block_number=r.get("block_number"),
                      block_hash=r.get("block_hash"),
                      log_index=r.get("log_index"),
                      user_op_hash=r.get("user_op_hash"))
        for r in finding.get("evidence_refs") or [])
    breakdown = tuple(
        c.ScoreContribution(
            signal=x.get("signal", ""), observed_value=x.get("observedValue"),
            baseline_or_threshold=x.get("baselineOrThreshold"),
            points=x.get("points", 0), weight=x.get("weight", 1.0),
            derivation=x.get("derivation", ""))
        for x in finding.get("score_breakdown") or [])
    cd = finding.get("confidence_derivation") or {}
    conf_derivation = c.ConfidenceDerivation(
        formula=cd.get("formula", ""), evidence_count=cd.get(
            "evidenceCount", finding.get("evidence_count") or 0),
        window_seconds=cd.get("windowSeconds"),
        baseline_sample_size=cd.get("baselineSampleSize"),
        data_completeness=cd.get("dataCompleteness"),
        note=cd.get("note", "")) if cd else None
    bc = finding.get("baseline_comparison") or {}
    baseline_cmp = c.BaselineComparison(
        status=bc.get("status", "not_applicable"),
        observed_value=bc.get("observedValue"),
        baseline_median=bc.get("baselineMedian"),
        baseline_mad=bc.get("baselineMad"),
        baseline_sample_size=bc.get("baselineSampleSize"),
        recent_sample_size=bc.get("recentSampleSize"),
        minimum_baseline_sample_size=bc.get("minimumBaselineSampleSize"),
        unit=bc.get("unit", ""), note=bc.get("note", "")) if bc else None
    return c.Finding(
        category=getattr(c.Category, _CATEGORY_MAP.get(
            finding["category"], "ATTACK_PATTERN")),
        claim_type=getattr(c.ClaimType,
                           _CLAIM_MAP[finding["epistemic_status"]]),
        score=int(finding["score"]),
        title=_TITLES.get(finding["pattern_type"],
                          finding["pattern_type"]),
        explanation=finding["explanation"],
        recommended_action=getattr(
            c.RecommendedAction,
            _ACTION_MAP.get(finding["pattern_type"],
                            "INVESTIGATE_EVIDENCE")),
        confidence=float(finding["confidence"]),
        timestamp=int(epoch) if epoch is not None else None,
        subject=subject,
        metrics={
            "patternType": finding["pattern_type"],
            "localFindingId": finding["finding_id"],
            "scoreComponents": finding.get("score_components"),
            "evidenceCount": finding.get("evidence_count"),
            "evidenceRefsTruncated":
                finding.get("evidence_refs_truncated"),
            "entities": entities,
            "window": finding.get("window"),
            "sourceKinds": kinds,
            "dataQualityNotes": finding.get("data_quality_notes"),
            "recommendedActionDetail": finding.get("recommended_action"),
            "explainerStatus": finding.get("explainer_status"),
        },
        evidence_refs=refs,
        source_kind=c.SourceKind(source),
        score_breakdown=breakdown,
        confidence_derivation=conf_derivation,
        baseline_comparison=baseline_cmp)


def to_contract_report(result, provenance=None):
    """Map an analyze/ingest result dict onto contracts
    .IntelligenceReport (status ok/unknown/unavailable preserved;
    UNKNOWN never becomes a zero score)."""
    c = _load_contracts()
    if c is None:
        return None
    status = {"OK": c.ReportStatus.OK,
              "UNKNOWN": c.ReportStatus.UNKNOWN,
              "UNAVAILABLE": c.ReportStatus.UNAVAILABLE}.get(
                  result.get("status"), c.ReportStatus.UNKNOWN)
    findings = tuple(f for f in (to_contract_finding(x)
                                 for x in result.get("findings") or [])
                     if f is not None)
    return c.IntelligenceReport(
        status=status, findings=findings,
        generated_at=int(datetime.datetime.now(
            datetime.timezone.utc).timestamp()),
        provenance=provenance or c.Provenance(),
        data_quality={"ingestion": result.get("ingestion") or {},
                      "error": result.get("error"),
                      "notes": result.get("notes") or []},
        summary=summarize_findings(result.get("findings") or []))
