"""GasPass AI Sponsorship Intelligence (deterministic core).

S1-owned contracts + Risk Predictor. S2/S3 import from here; see
reports/AI_SUITE_PHASE0_AUDIT.md for the interface contract.
No LLM is connected anywhere in this package.
"""
from .contracts import (  # noqa: F401
    CONFIDENCE_BASIS_LABEL, SCHEMA_VERSION, SCORE_BASIS_LABEL,
    BaselineComparison, Category, ClaimType, ConfidenceDerivation,
    EventKind, EvidenceRef, Finding, IntelligenceReport, Provenance,
    QuotaSnapshot, RecommendedAction, ReportStatus, ScoreContribution,
    Severity, SourceKind, SponsorshipEvent, sanitize_untrusted_text,
    severity_for_score,
)
from .risk_predictor import RiskConfig, RiskPredictor  # noqa: F401
from .attack_patterns import (  # noqa: F401
    CorrelationEngine, analyze_events, analyze_safely,
    events_from_detector_report, events_from_pipeline_alerts,
    summarize_findings, to_contract_finding, to_contract_report,
)
from .attack_patterns import Finding as AttackFinding  # noqa: F401
