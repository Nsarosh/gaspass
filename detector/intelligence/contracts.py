"""AI Sponsorship Intelligence — shared data/evidence contracts (S1).

This module is THE interface for S2 (attack-pattern correlation) and
S3 (Copilot/UI): import these types, do not redefine parallel shapes.

Design rules (see docs/AI_SAFETY_BOUNDARIES.md):
- Deterministic, standard-library only. No LLM, no network, no signer,
  no write path of any kind exists in this package.
- Every claim is classified: FACT (directly observed), ANOMALY
  (statistical deviation from a stated baseline), HYPOTHESIS (a
  possible explanation that evidence does not prove), INFERENCE
  (derived projection, e.g. quota-exhaustion timing). The four are
  never conflated in one field.
- Missing data is UNKNOWN/UNAVAILABLE, never a fabricated zero.
- Source kind (live/historical/demo/simulated) travels with every
  report and finding; demo/simulated input can never be relabelled.
- Untrusted text (event labels, RPC error strings, policy names) is
  data, never instruction: it is sanitized, length-capped, and
  secret-redacted before it can appear in any output.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from enum import Enum

SCHEMA_VERSION = "ai-intelligence/1"

# Mandatory labelling wherever a 0-100 score appears (Python output,
# app UI, docs). The score is a deterministic rule mapping; there is
# NO labelled attack corpus, so no probability/accuracy is claimed.
SCORE_BASIS_LABEL = ("rule-based risk score, not a probability; "
                     "no labelled attack corpus, accuracy unmeasured")
CONFIDENCE_BASIS_LABEL = ("confidence reflects evidence quantity/"
                          "completeness only, not measured accuracy")


class SourceKind(str, Enum):
    LIVE = "live"                # read from chain in this run
    HISTORICAL = "historical"    # recorded chain data / evidence pack
    DEMO = "demo"                # sample data, not observed on any chain
    SIMULATED = "simulated"      # local simulation output
    UNKNOWN = "unknown"          # provenance not established


class ClaimType(str, Enum):
    FACT = "fact"
    ANOMALY = "anomaly"
    HYPOTHESIS = "hypothesis"
    INFERENCE = "inference"


class Severity(str, Enum):
    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class Category(str, Enum):
    FREQUENCY = "frequency"
    GAS = "gas"
    FAILURES = "failures"
    QUOTA = "quota"
    BASELINE_DEVIATION = "baseline_deviation"
    CLUSTER = "cluster"
    DATA_QUALITY = "data_quality"
    # Reserved for S2 attack-pattern correlation; S1 never emits these.
    ATTACK_PATTERN = "attack_pattern"


class RecommendedAction(str, Enum):
    """Advisory only. There is deliberately NO action here that signs,
    transfers, changes quota, freezes, pauses, or overrides anything.
    A human operator decides and acts through existing governed paths."""
    MONITOR = "monitor"
    REVIEW_POLICY = "review_policy"
    REVIEW_QUOTA = "review_quota"
    INVESTIGATE_EVIDENCE = "investigate_evidence"
    CHECK_DATA_SOURCE = "check_data_source"
    NO_ACTION = "no_action"


class ReportStatus(str, Enum):
    OK = "ok"
    UNKNOWN = "unknown"          # analysis could not be completed
    UNAVAILABLE = "unavailable"  # no input data source at all


def severity_for_score(score: int) -> Severity:
    if score >= 85:
        return Severity.CRITICAL
    if score >= 65:
        return Severity.HIGH
    if score >= 40:
        return Severity.MEDIUM
    if score >= 15:
        return Severity.LOW
    return Severity.INFO


# --- untrusted-text handling -------------------------------------------------

_SECRET_PATTERNS = (
    re.compile(r"(?i)\b(api[_-]?key|secret|password|passwd|token|authorization)\b\s*[:=]?\s*(bearer\s+)?\S+"),
    re.compile(r"(?i)\bbearer\s+\S+"),
    re.compile(r"(?i)\b(private[_-]?key|mnemonic|seed phrase)\b\s*[:=]?\s*\S+"),
    # URL credentials / query strings (RPC URLs routinely carry keys).
    re.compile(r"://[^/\s@]+@"),
    re.compile(r"\?[^\s\"']*"),
)
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")


def sanitize_untrusted_text(value, *, max_len: int = 200) -> str:
    """Make untrusted text safe to DISPLAY. It is never interpreted,
    never executed, and never treated as an instruction (prompt-
    injection defence): control/bidi characters are stripped, secrets
    and URL credentials/query strings are redacted, length is capped."""
    if not isinstance(value, str):
        return ""
    text = _CONTROL.sub(" ", value)
    for pat in _SECRET_PATTERNS:
        text = pat.sub("[redacted]", text)
    text = " ".join(text.split())
    if len(text) > max_len:
        text = text[: max_len - 1] + "…"
    return text


_ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
_HASH_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")


def is_address(value) -> bool:
    return isinstance(value, str) and bool(_ADDRESS_RE.match(value))


def is_hash(value) -> bool:
    return isinstance(value, str) and bool(_HASH_RE.match(value))


# --- evidence ----------------------------------------------------------------

@dataclass(frozen=True)
class EvidenceRef:
    """Pointer to the exact observed record a claim rests on.
    Fields that were not observed stay None — never invented."""
    kind: str                      # e.g. "SpendSettled", "UserOperationEvent"
    tx_hash: str | None = None
    block_number: int | None = None
    block_hash: str | None = None
    log_index: int | None = None
    user_op_hash: str | None = None

    def identity(self) -> str:
        return "|".join(str(x) for x in (
            self.kind, self.tx_hash, self.block_number,
            self.block_hash, self.log_index, self.user_op_hash))

    def to_dict(self) -> dict:
        return {"kind": self.kind, "txHash": self.tx_hash,
                "blockNumber": self.block_number,
                "blockHash": self.block_hash, "logIndex": self.log_index,
                "userOpHash": self.user_op_hash}


@dataclass(frozen=True)
class Provenance:
    source_kind: SourceKind = SourceKind.UNKNOWN
    chain_id: int | None = None
    from_block: int | None = None
    to_block: int | None = None
    rpc_host: str | None = None    # host only; never credentials/path/query
    captured_at: int | None = None  # unix seconds

    def to_dict(self) -> dict:
        return {"sourceKind": self.source_kind.value,
                "chainId": self.chain_id, "fromBlock": self.from_block,
                "toBlock": self.to_block, "rpcHost": self.rpc_host,
                "capturedAt": self.captured_at}


# --- inputs ------------------------------------------------------------------

class EventKind(str, Enum):
    SETTLED = "settled"      # sponsorship settled (SpendSettled)
    FAILED = "failed"        # UserOp executed but success=false
    REJECTED = "rejected"    # validation/policy rejection observed
    FALLBACK = "fallback"    # D2 fallback / drain signal observed
    OTHER = "other"


@dataclass(frozen=True)
class SponsorshipEvent:
    """One observed sponsorship-related event. Construct via
    `from_detector_record` for detector/monitor dicts, or directly in
    fixtures. `timestamp` may be None (block-only evidence); such
    events are excluded from time-window rules and counted in
    data-quality, never assigned an invented time."""
    kind: EventKind
    user: str | None = None
    policy_id: str | None = None
    timestamp: int | None = None
    block_number: int | None = None
    gas_cost_wei: int | None = None
    gas_used: int | None = None
    success: bool | None = None
    target: str | None = None
    selector: str | None = None
    label: str | None = None       # UNTRUSTED display text
    evidence: EvidenceRef | None = None

    def validate(self) -> str | None:
        """Return a rejection reason, or None if usable."""
        if not isinstance(self.kind, EventKind):
            return "kind is not an EventKind"
        if self.user is not None and not is_address(self.user):
            return "user is not a valid address"
        if self.target is not None and not is_address(self.target):
            return "target is not a valid address"
        for name in ("timestamp", "block_number", "gas_cost_wei", "gas_used"):
            v = getattr(self, name)
            if v is not None and (not isinstance(v, int)
                                  or isinstance(v, bool) or v < 0):
                return f"{name} is not a non-negative integer"
        if self.success is not None and not isinstance(self.success, bool):
            return "success is not a boolean"
        return None

    @classmethod
    def from_detector_record(cls, name: str, rec: dict,
                             timestamp: int | None = None):
        """Adapt one decoded detector record (scan_events / scan_uoe /
        observable scans) without re-decoding chain data. Returns None
        for records this layer does not model — the caller counts them,
        they are never silently treated as sponsorship activity."""
        if not isinstance(rec, dict):
            return None
        ev = EvidenceRef(
            kind=name,
            tx_hash=rec.get("txHash") or rec.get("transactionHash"),
            block_number=rec.get("blockNumber")
            if isinstance(rec.get("blockNumber"), int) else None,
            block_hash=rec.get("blockHash"),
            log_index=rec.get("logIndex")
            if isinstance(rec.get("logIndex"), int) else None,
            user_op_hash=rec.get("userOpHash"))
        if name == "SpendSettled":
            return cls(EventKind.SETTLED, user=rec.get("user"),
                       policy_id=rec.get("policyId"), timestamp=timestamp,
                       block_number=ev.block_number,
                       gas_cost_wei=rec.get("actualGasCost"),
                       success=True, evidence=ev)
        if name == "UserOperationEvent":
            ok = rec.get("success")
            return cls(EventKind.SETTLED if ok else EventKind.FAILED,
                       user=rec.get("sender"), timestamp=timestamp,
                       block_number=ev.block_number,
                       gas_cost_wei=rec.get("actualGasCost"),
                       gas_used=rec.get("actualGasUsed"),
                       success=ok if isinstance(ok, bool) else None,
                       evidence=ev)
        if name in ("StreamDebitFailed", "StreamNotFound",
                    "SpendRecordFailed", "QuotaEngineConsumeFailed",
                    "ReservationSettleFailed", "DefenderReportFailed"):
            return cls(EventKind.FALLBACK, policy_id=rec.get("policyId"),
                       timestamp=timestamp, block_number=ev.block_number,
                       success=False, evidence=ev)
        return None


@dataclass(frozen=True)
class QuotaSnapshot:
    """Quota/budget state as read by the caller (adapter/SDK/detector).
    Any field may be None = not read = UNKNOWN downstream."""
    policy_id: str | None = None
    user: str | None = None
    quota_total_wei: int | None = None
    quota_used_wei: int | None = None
    quota_remaining_wei: int | None = None
    captured_at: int | None = None

    def remaining(self) -> int | None:
        if self.quota_remaining_wei is not None:
            return self.quota_remaining_wei
        if self.quota_total_wei is not None and self.quota_used_wei is not None:
            return max(0, self.quota_total_wei - self.quota_used_wei)
        return None


# --- outputs -----------------------------------------------------------------
# Additive schema extension (still ai-intelligence/1): scoreBreakdown,
# confidenceDerivation and baselineComparison are NEW optional fields;
# existing consumers ignoring them are unaffected, and producers that
# do not supply a breakdown emit an explicit not-provided status
# rather than a fabricated decomposition.

@dataclass(frozen=True)
class ScoreContribution:
    """One signal's contribution to a finding's 0-100 score.
    `points` across a finding's breakdown sum EXACTLY to `score`
    (a clamp/rounding adjustment entry is emitted when the raw rule
    output is clamped to 0-100 or rounded, so the arithmetic a
    reviewer recomputes always lands on the displayed score)."""
    signal: str
    observed_value: object = None        # int/float/str/None, JSON-safe
    baseline_or_threshold: object = None
    points: float = 0.0
    weight: float = 1.0                  # points per unit of signal
    derivation: str = ""                 # human-readable formula

    def to_dict(self) -> dict:
        return {"signal": self.signal,
                "observedValue": self.observed_value,
                "baselineOrThreshold": self.baseline_or_threshold,
                "points": round(self.points, 4),
                "weight": self.weight,
                "derivation": self.derivation}


@dataclass(frozen=True)
class ConfidenceDerivation:
    """Explicit confidence formula + inputs. Confidence measures how
    much usable evidence backs the finding, never how likely an
    attack is."""
    formula: str
    evidence_count: int
    window_seconds: int | None = None
    baseline_sample_size: int | None = None
    data_completeness: float | None = None   # 0-1 fraction usable
    completeness_factor: float | None = None
    note: str = ""

    def to_dict(self) -> dict:
        return {"formula": self.formula,
                "evidenceCount": self.evidence_count,
                "windowSeconds": self.window_seconds,
                "baselineSampleSize": self.baseline_sample_size,
                "dataCompleteness": (round(self.data_completeness, 4)
                                     if self.data_completeness is not None
                                     else None),
                "completenessFactor": self.completeness_factor,
                "basis": CONFIDENCE_BASIS_LABEL,
                "note": self.note}


@dataclass(frozen=True)
class BaselineComparison:
    """Observed value vs historical baseline (median/MAD) where real
    baseline data exists. `status` is one of:
      sufficient_baseline | insufficient_baseline | not_applicable
    With insufficient baseline, median/MAD stay None — no deviation
    ratio is claimed from too little history."""
    status: str
    observed_value: object = None
    baseline_median: float | None = None
    baseline_mad: float | None = None
    baseline_sample_size: int | None = None
    recent_sample_size: int | None = None
    minimum_baseline_sample_size: int | None = None
    unit: str = ""
    note: str = ""

    def to_dict(self) -> dict:
        return {"status": self.status,
                "observedValue": self.observed_value,
                "baselineMedian": self.baseline_median,
                "baselineMad": self.baseline_mad,
                "baselineSampleSize": self.baseline_sample_size,
                "recentSampleSize": self.recent_sample_size,
                "minimumBaselineSampleSize":
                    self.minimum_baseline_sample_size,
                "unit": self.unit, "note": self.note}


@dataclass(frozen=True)
class Finding:
    """One explainable finding. `score` 0–100 is a deterministic
    rule output (documented per rule), NOT a measured probability and
    NOT model accuracy. `confidence` 0–1 reflects evidence quantity/
    completeness only."""
    category: Category
    claim_type: ClaimType
    score: int
    title: str
    explanation: str
    recommended_action: RecommendedAction
    confidence: float
    timestamp: int | None
    subject: str | None = None     # address / policyId the finding is about
    metrics: dict = field(default_factory=dict)
    evidence_refs: tuple = ()
    source_kind: SourceKind = SourceKind.UNKNOWN
    # Score-transparency fields (additive, ai-intelligence/1).
    score_breakdown: tuple = ()          # tuple[ScoreContribution]
    confidence_derivation: ConfidenceDerivation | None = None
    baseline_comparison: BaselineComparison | None = None

    def __post_init__(self):
        if self.score_breakdown:
            total = sum(c.points for c in self.score_breakdown)
            if abs(total - self.score) > 1e-6:
                raise ValueError(
                    f"score breakdown sums to {total}, not score "
                    f"{self.score}; breakdown must derive the score")

    @property
    def severity(self) -> Severity:
        return severity_for_score(self.score)

    @property
    def finding_id(self) -> str:
        seed = "|".join([self.category.value, str(self.subject),
                         str(self.timestamp), self.title]
                        + [e.identity() for e in self.evidence_refs])
        return "f_" + hashlib.sha256(seed.encode()).hexdigest()[:16]

    def to_dict(self) -> dict:
        return {
            "id": self.finding_id, "category": self.category.value,
            "claimType": self.claim_type.value, "score": self.score,
            "severity": self.severity.value, "title": self.title,
            "explanation": self.explanation,
            "recommendedAction": self.recommended_action.value,
            "confidence": round(self.confidence, 3),
            "timestamp": self.timestamp, "subject": self.subject,
            "metrics": self.metrics,
            "evidenceRefs": [e.to_dict() for e in self.evidence_refs],
            "sourceKind": self.source_kind.value,
            # Score transparency: basis label + per-signal breakdown
            # summing exactly to `score` (or explicit not-provided).
            "scoreBasis": SCORE_BASIS_LABEL,
            "scoreBreakdown": [c.to_dict()
                               for c in self.score_breakdown],
            "scoreBreakdownStatus": (
                "provided" if self.score_breakdown
                else "not_provided_by_producer"),
            "confidenceDerivation": (
                self.confidence_derivation.to_dict()
                if self.confidence_derivation else None),
            "baselineComparison": (
                self.baseline_comparison.to_dict()
                if self.baseline_comparison else None),
            # Explicit, machine-readable: this finding authorizes nothing.
            "advisoryOnly": True,
        }


@dataclass(frozen=True)
class IntelligenceReport:
    status: ReportStatus
    findings: tuple = ()
    generated_at: int | None = None
    provenance: Provenance = Provenance()
    data_quality: dict = field(default_factory=dict)
    summary: dict = field(default_factory=dict)
    schema_version: str = SCHEMA_VERSION

    @property
    def overall_score(self) -> int | None:
        """None when UNKNOWN/UNAVAILABLE — an absent score, never 0."""
        if self.status is not ReportStatus.OK:
            return None
        return max((f.score for f in self.findings), default=0)

    def to_dict(self) -> dict:
        return {
            "schemaVersion": self.schema_version,
            "status": self.status.value,
            "overallScore": self.overall_score,
            "overallScoreBasis": (
                "maximum finding score; " + SCORE_BASIS_LABEL),
            "scoreBasis": SCORE_BASIS_LABEL,
            "generatedAt": self.generated_at,
            "provenance": self.provenance.to_dict(),
            "dataQuality": self.data_quality, "summary": self.summary,
            "findings": [f.to_dict() for f in self.findings],
            "advisoryOnly": True,
            "engine": "deterministic-rules",  # no LLM is connected
        }
