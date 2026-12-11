# Attack Pattern Intelligence (S2)

Deterministic cross-event correlation over events the existing
detector / Candidate B cursor pipeline already ingested. No RPC, no
second monitor, no signer, no LLM (none is connected; the optional
`explainer` hook only rephrases, under validation, and its failure
falls back to the deterministic explanation).

## Reuse, not duplication

| Existing infra | How this module uses it |
|---|---|
| `detector/gaspass_detector.py` decoded events | `events_from_detector_report(report)` pulls `events` + stream cancellations + postOp revert buckets from a `run()` report |
| `detector/monitor/gaspass_pipeline.py` alerts | `events_from_pipeline_alerts(alerts)` takes `SPONSORSHIP_EVENT` alerts (decoded + provenance) and `ALERT_RETRACTED` keys for evidence removal; dedupe key is the pipeline's own `blockHash:logIndex` |
| Attack Replay Center (`app/src/data/attackScenarios.ts`) | Local simulations — deliberately NOT ingested as evidence; if ever fed in, `source_kind="simulated"` prevents confirmed-fact claims |
| Sponsor Intelligence / Security Center (app) | Read-side dashboards; this module is the detector-side correlation they lack (dashboard feed remains unwired — S3/coordinator) |
| S1 `contracts.py` | `to_contract_finding` / `to_contract_report` map findings onto the shared schema (claimType fact/anomaly/hypothesis/inference, severity thresholds mirrored, pattern detail in `metrics`) |

## Patterns

- `confirmed_event_occurrence` — fact: SpendSettledAfterRevoke /
  CircuitBreakerTripped / PolicyRevoked logs exist (intent unproven).
- `repeated_sponsorship_attempts` — anomaly: ≥8 attempts/wallet/window.
- `quota_exhaustion_pattern` — anomaly: ≥3 quota events per wallet/policy.
- `repeated_policy_bypass_attempts` — hypothesis: ≥3 fallback-to-base /
  after-revoke events per wallet/policy/stream.
- `failure_correlation` — anomaly/inference: ≥5 failures in window,
  ratio vs prior equal window when a baseline exists.
- `potential_coordinated_wallet_activity` — hypothesis only: ≥3
  wallets, same policy, abuse-shaped categories only (successful
  spends excluded — popular-policy false-positive guard), tight
  50-block sub-window, interleaving measured.
- `linked_entity_cluster` — inference: union-find over shared
  wallet/policy/stream/tx/userOpHash; multi-wallet + abuse-shaped only.

Every finding: score 0–100 labelled "rule-based risk score, not a
probability; no labelled attack corpus, accuracy unmeasured"
(`score_basis`), with emitted `score_components` plus a per-signal
`score_breakdown` (observed value, baseline/threshold, points,
weight, derivation) summing exactly to the score, a
`confidence_derivation` (pattern base confidence, missing-field
discount, evidence count, window, baseline sample size, data
completeness), a `baseline_comparison` (prior-window comparison for
failure correlation, `insufficient_baseline` when no prior window
exists, `not_applicable` for threshold rules), severity,
category, epistemic status, confidence (reduced by missing data),
window, entities, inspectable evidence refs (capped, count exact),
explanation naming benign alternatives, advisory-only recommended
action. Demo/simulated/unknown sources can never ground a confirmed
fact. Missing batch → UNKNOWN; source/RPC failure → UNAVAILABLE;
intelligence failure → UNKNOWN via `analyze_safely` (pipeline keeps
running). Untrusted `reason` text is sanitized/redacted and surfaced
only as labelled `untrusted_text` in the timeline.

## Incremental use

```python
from detector.intelligence.attack_patterns import (
    CorrelationEngine, events_from_pipeline_alerts, analyze_safely)

engine = CorrelationEngine()          # bounded retention (10k events)
events, retracted = events_from_pipeline_alerts(poll_alerts)
result = analyze_safely(events, source_kind="live", engine=engine)
# result["new_findings"] = new/changed only; result["timeline"] =
# chronological investigation timeline; engine.version keys caching.
```

## Tests

```bash
python3 -m unittest discover -s detector/intelligence/tests
# 34 tests: coordination, false positives, malformed/missing data,
# RPC failure, prompt injection, explainer validation/fallback,
# provenance, secret leakage, dedupe/retraction, contract mapping
```

## Limitations

- Thresholds are deterministic heuristics, not measured accuracy; no
  labelled attack corpus exists, so no precision/recall is claimed.
- Coordination evidence is timing + shared policy + category only;
  funding-source/client-fingerprint linkage is outside this data set.
- Block-window correlation when timestamps are absent (detector
  events carry no block timestamp); time windows apply when supplied.
- Dashboard feed unwired (existing gap); S3 consumes
  `to_contract_report(...).to_dict()` + `timeline()`.
