# AI Sponsorship Intelligence Suite — Phase 0 Audit (Sergeant S1)

Date: 2026-12-11. Baseline verified independently: HEAD `e8082d6`,
worktree clean at start. Detector+monitor re-run by S1 before changes:
detector 394, monitor 57 (see test results in S1 report; after S1
changes detector 409 = 394 + 15 new, monitor 57, all passing).
Brief direction was supplied by the user; this audit and all
implementation/evidence below are agent-originated.

## Architecture as found

| Layer | What exists | Notes |
|---|---|---|
| Contracts | `contracts/*.sol`: paymaster (23,520 B), registry, QuotaEngine, SponsorshipPolicy/Reservation, SelfDefendingController, TrustRegistry, native willPay adapter | On-chain enforcement; AI suite must add zero contract surface |
| Detector | `detector/gaspass_detector.py` (3,280 lines): funding verdict, `scan_events` (SpendSettled + fallback), `scan_uoe`, observable events, spend-rate watch, UOE reconciliation, strict malformed-log handling, fail-closed UNKNOWN | Read-only RPC only; the richest reusable evidence source |
| Monitor | `detector/monitor/gaspass_monitor.py` (snapshot) + `gaspass_pipeline.py` (Candidate B cursor pipeline: dedupe, reorg rewind/retraction, backoff, adaptive log span, provenance on every alert) | Real daemon core; **not wired into the dashboard** (no feed/webhook endpoint in app) |
| SDK | `sdk/src/`: client, inspection, simulate, explain, reconcile, status, reservation, stream, activation, bundler | Pure/offline where it matters; typed errors |
| App | `app/src/`: adapter seam (`demoAdapter`/`liveAdapter`), 18 screens, policyOptimizer engine, policySimulation mirror, quotaExplainability, liveEvidence (4 measured ops) | Live-default read-only; history/utilization unavailable live (no indexer) — rendered as explicit unavailable, never invented |

## Classification of existing features (from implementation + tests)

| Feature | Class | Evidence |
|---|---|---|
| Sponsor Intelligence | **Partial (real reads, partial history)** | `screens/SponsorIntelligence.tsx` + adapter `getSponsorIntelligence`: budget/I1/stream from live reads; history lists unavailable live (no indexer); detector alerts/D2 events demo-only, labelled |
| Policy Simulator | **Simulation-only (honest)** | SDK `simulate.ts` + app mirror `policySimulation.ts` + `PolicySimulator.tsx`: pure local dry-run vs supplied snapshot, stale ⇒ limited, never an on-chain verdict |
| Policy Optimizer | **Advisory (real engine, estimate-labelled)** | `policyOptimizer/engine.ts` (512 lines, tested incl. fuzz): tighten-only recommendations, measured vs estimate basis on every value, no write path; live run-rate inputs unavailable without indexer |
| Decision Explainer | **Real (offline)** | SDK `explain.ts` (1,242 lines) + app `quotaExplainability.ts`: structured accept/reject/limited/inconclusive, unknown codes never given invented semantics |
| Attack Replay Center | **Simulation-only / demo** | `screens/AttackReplay.tsx` + `data/attackScenarios.ts`: local step-through of documented validation rules, labelled SIMULATION, no on-chain proof claimed |
| Security Center | **Partial** | `screens/SecurityCenter.tsx`: real rejection reference (35 codes), live-op activity; monitor panel is a pinned point-in-time snapshot, detector/D2 sections unavailable live |
| Receipt Reconciliation | **Real (offline verifier)** | SDK `reconcile.ts` (1,243 lines): bundler claim alone never reconciles; missing evidence ⇒ inconclusive. Also detector `reconcile_uoe` |
| Live Monitor | **Real (backend), unwired (UI)** | Cursor pipeline above, 57 monitor tests, Atlantic soak per Candidate B report; dashboard shows snapshot only |
| QuotaEngine | **Real (on-chain)** | `contracts/QuotaEngine.sol`: hierarchical caps/windows/freeze, opt-in per policy, registry is single writer for derived ledgers; fully-configured case advisory-only per owner decision (documented limitation) |
| Analytics | **Partial / demo series** | `screens/Analytics.tsx`: 14-day series demo-only; live = explicit empty state + measured live-evidence section (op1–op4) |

Nothing above is fake: every partial/demo surface labels itself.
The gap is not honesty — it is that **no layer turns observed
sponsorship events into explainable risk findings**, and the monitor's
alerts never reach the dashboard.

## Gaps the AI suite should fill (and not duplicate)

1. **No risk/anomaly layer** over detector/monitor events: frequency,
   gas, failure, quota-burn and cluster signals are uncomputed.
   → S1 Risk Predictor (this change).
2. **No shared finding/evidence schema**: detector alerts, optimizer
   risks, explainer outputs and Security Center rows each have ad-hoc
   shapes. → S1 contracts (`detector/intelligence/contracts.py`).
3. **No attack-pattern correlation** across events (S2).
4. **No Copilot / unified intelligence UI**, and monitor feed unwired
   in app (S3; S3's `app/src/aiIntelligence.ts` seam appeared in
   parallel — its `RiskSignal`/`Anomaly` shapes should map from S1
   `Finding.to_dict()`, not redefine semantics).
5. Duplication to avoid: app `policySimulation.ts` mirrors SDK
   `simulate.ts`; quota explanation exists in both SDK and app.
   The AI suite must not add a third copy of either — it consumes
   events/quota, it does not re-simulate policy or re-explain codes.

## Reusable data/services for the suite

- Detector decoded records (`SpendSettled`, `UserOperationEvent`,
  fallback/observable family) with provenance (`txHash`, `blockHash`,
  `logIndex`) — adapted by `SponsorshipEvent.from_detector_record`.
- Pipeline alerts + cursor state (dedupe/reorg semantics already solved).
- Adapter `SponsorIntelligence`/`Quota`/`UtilizationPoint` reads for
  quota snapshots; SDK `explain`/`reconcile` outputs as evidence.
- Honesty conventions already in repo: UNKNOWN over fabricated zero,
  provenance labels, measured-vs-estimate basis. Contracts adopt them.

## Placement decision

Risk Predictor lives in **`detector/intelligence/`** (Python,
stdlib-only, beside the pipeline that produces its input), not the
SDK: its input is detector/monitor evidence, its runtime is the
monitor host, and it must never ship in a browser bundle or need a
key. S3 maps `Finding.to_dict()` (schema `ai-intelligence/1`) into
the UI seam; S2 emits the same `Finding` type with
`Category.ATTACK_PATTERN`.

## Limitations

- No indexer ⇒ live historical baselines are bounded by scan windows;
  the predictor reports "no baseline" as FACT instead of inventing ratios.
- Event timestamps are caller-supplied (detector records are
  block-stamped); untimed events are excluded from time rules and counted.
- Scores are deterministic rule mappings, not probabilities or measured
  accuracy; no labelled attack dataset exists to calibrate against.
