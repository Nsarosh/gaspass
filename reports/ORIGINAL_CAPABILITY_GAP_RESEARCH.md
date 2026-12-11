# Original Capability Gap Research

Date: 2026-12-11 (Asia/Dhaka) · Baseline HEAD `4783f00` · Repo https://github.com/Nsarosh/gaspass · Hosted https://nsarosh.github.io/gaspass/
Deadline: 19 Dec 2026 21:59 Asia/Dhaka; submit plan 18 Dec. Research first; no implementation until this report's recommendation. Direction supplied by owner; research and work originated by agents. No deploy/publish/transfer/submit/email/tx/signing/spending in this mission. A stopped prior session's uncommitted SDK WIP was preserved in git stash `stopped-72h-day1-hostile-sdk-wip-2026-12-11`, not merged.

## 1. Verified existing-feature inventory

Verified from source/tests at HEAD, not prior reports. Status: Real / Partial (advisory, demo, snapshot, or not deployed) with evidence paths.

| Feature | Status | Evidence |
|---|---|---|
| Policy Simulator | Real, pure local dry-run; stale snapshot downgrades accept→limited | `sdk/src/simulate.ts`, `app/src/policySimulation.ts`, `app/src/components/PolicySimulator.tsx`; tests 19+21 |
| Decision Explainer | Real | `sdk/src/explain.ts`, `app/src/quotaExplainability.ts`; tests 37 |
| Policy Optimizer | Partial/advisory-only; Apply = localStorage draft, no write path | `app/src/policyOptimizer/engine.ts`, `app/src/screens/PolicyOptimizer.tsx`; tests 21 |
| Hierarchical Quota Engine | Real contract, **not deployed on Atlantic**; maximal config advisory-only (QP03) | `contracts/QuotaEngine.sol`, `contracts/QUOTA_ENGINE_SPEC.md`, defender `checkQuota` 60k stipend, registry feed; tests 47+7+16+invariants |
| Sponsorship Reservations | Real contract+SDK; app screen demo rows/live UNKNOWN | `contracts/SponsorshipReservation.sol`, `sdk/src/reservation.ts`; tests 34+9+23+18 |
| Sponsor Intelligence | Partial; live budget/I1 real, history/detector unavailable live | `app/src/sponsorIntelligence.ts`, `app/src/screens/SponsorIntelligence.tsx` |
| Receipt Reconciliation | Real, offline-first; bundler success alone never reconciles | `sdk/src/reconcile.ts`; tests 25 |
| Attack Replay Center | Demo/simulation only, labelled | `app/src/screens/AttackReplay.tsx`, `app/src/data/attackScenarios.ts` |
| Developer Hub | Real read-only UI | `app/src/screens/DeveloperHub.tsx` |
| Proof & Verification | Real evidence explorer incl. uncomfortable rows | `app/src/screens/ProofVerification.tsx`, `app/src/data/liveEvidence.ts` |
| SDK templates | Real | `sdk/templates/`, `sdk/examples/gasless-dapp/` |
| One-time activation | Real, anvil-verified | `sdk/src/activation.ts`; tests 12 |
| EIP-712 Scoped Authorization | Real contract, **not deployed, no SDK helper** | `contracts/ScopedAuthorization.sol`, `contracts/AUTHORIZATION_SPEC.md`; tests 31+7 |
| Analytics | Partial; 14-day series demo, live empty state | `app/src/screens/Analytics.tsx` |
| Security Center | Partial; posture real, monitor dated snapshot, no live detector feed | `app/src/screens/SecurityCenter.tsx`, `docs/LIMITATIONS.md` §7 |
| Preflight CLI / judge-repro / kata evidence | Real | `sdk/examples/preflight-cli.ts`, `judge-repro.sh`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| Native willPay adapter | Partial; deployed own-funded policy ledger, parity 6/6, holds no funds/pays no gas, ABI differs from ChallengeSponsor preview, no `willPay` | `contracts/native/GasPassWillPayPolicy.sol`, `docs/NATIVE_WILLPAY_ADAPTER.md`, `evidence/native-willpay-adapter/`; tests 35 |
| Live target-call op4 | Real; direct `handleOps`, success=true, I1 wei-exact; bundler unproven | `evidence/live-target-call/`, tx `0x78f75f25…d168` block 34,421,761 |

No agent-specific code exists anywhere (grep: only "agent/model audits"); `FEATURE_EXPANSION_REPORT.md` states Agent-Scoped Sponsorship NOT implemented. Candidate A is genuinely new surface.

## 2. Genuinely missing capabilities

1. **Agent-facing layer** over existing scoped authorization: SDK helpers, identity convention, provisioning template, budget display, revoke workflow, agent example. Enforcement core exists; contracts undeployed.
2. **Live event pipeline** for existing detector/monitor: block cursor, cross-run dedupe, reorg handling, backoff, configurable log span, provenance, dashboard feed.
3. **R-23 cancel/revoke halves** shipped safely: code prototype exists; shipping needs owner decision reversal + redeployment + evidence rebuild. Streams OFF, so live exposure is not armed.
4. **Actual native type-0x53 sponsorship**: ABI-compatible `ISponsor.willPay` payer, per-sender writes, registry forwarding, organizer-gated funding (~200 PROS at 10 gwei cap; ≥~40 PROS realistic). Current adapter has no `willPay`.
5. Dashboard consumption of any live detector feed; hosted/uptime monitoring claim.

## 3. Evidence from source files and tests

Key evidence is in §1 table plus candidate sections below. Suite gates at baseline: Foundry 1,562/0/0, SDK 315/315, app 350/350, detector 377/377, monitor 38/38, adversarial 80/85 (cited from docs/CI; detector/monitor re-run during implementation, §10).

### Candidate A — Agent-Scoped Sponsorship
Buildable with zero new contracts **only** under dedicated-policy-per-agent pattern. Security conditions: subset enforced at registration but grant target/selector narrowing **not re-checked per op** on shared policy (`isAuthorizedScoped(policyId,user)` receives no target/selector; paymaster enforces policy allowlists only) — dedicated policy allowlist == agent scope closes it. Distinct identity = distinct smart-account sender; no registry/metadata, sponsor can grant itself. Cumulative per-agent spend **met**: registry `_userSpent[policyId][user]` monotonic, grant remaining derived, re-registration does not reset; caveat `maxCost ≤ maxSpendPerTx` registration rule makes cumulative budget semantics awkward (use `perUserCap` or large per-tx cap, surface honestly). Concurrency **partial**: opt-in overshoot ≤(N−1)×maxSpendPerTx; mandatory-reservation policies close it exactly. Revocation/expiry **met on-chain**, no workflow; OR-source trap: revoking grant while registry authorization exists does not stop agent and removes quota-min. Binding **met**: EIP-712 domain chainId+verifyingContract, 10-field struct incl. entryPoint/paymaster/policyId/nonce/expiry; not bound: value/calldata/op-count/session key.
QP03: fully-configured QuotaEngine first-write `consume` 243,636 > 150k feed stipend (ledgers never bootstrap), `check` 105,686 > 60k stipend (fail-closed halt); realistic check 57,087/60,000. Per-agent registry caps do not depend on engine feed; engine-owned dimensions at maximal config would silently not accumulate / halt. Safe design: registry caps + grant core, engine realistic config only.
Missing: SDK agent module, identity convention, dedicated-policy template (`requiresReservation=true`), display/revoke workflow, anvil agent example, docs; deployment/wiring of `ScopedAuthorization` is owner-authorized txs. Estimate 18–27h core, low regression risk if additive. Risks: overclaiming shared-policy narrowing, typed-data phishing, key compromise bounded by caps, unlimited defaults (`expiry=0`/`maxCost=0`) must be rejected by helper.

### Candidate B — Live Sponsorship Event Monitor
Detector (`detector/gaspass_detector.py`, 2,867 lines, snapshot, chunked logs span≤999, fail-closed) and monitor (`detector/monitor/gaspass_monitor.py`, polling wrapper, alerts.jsonl/webhook/atomic state) are strong; missing is pipeline: no cursor (rescans 1,000-block window, re-emits alerts, misses events), no backoff/429 handling, no reorg/confirmation handling, hardcoded span 999 (Alchemy Free cap 10 blocks/query → fail-closed UNKNOWN there), dashboard snapshot only (`NO_DETECTOR_FEED`). Observable events inventoried from paymaster/registry/defender/stream/EntryPoint signatures; unobservable: bundler/mempool rejection, off-chain validation revert, never-submitted ops, preflight declines — monitor must never claim these. Design: cursor+hash+alerted-ring persistence, confirmations, gap=UNKNOWN never skip, dedupe `(blockHash,logIndex)`, reorg rewind+`ALERT_RETRACTED`, exponential backoff+Retry-After, configurable/adaptive span, provenance per alert, transition-only funding alerts. Daemon primary; browser session-tail optional later. Estimate daemon 1.5–2.5 days, low regression risk.

### Candidate C — R-23 / HIGH remediation
R-23: stream pause/cancel/revoke + operator-bundler bundle → postOp debit revert, EntryPoint still charges deposit, zero ledger recording; measured net −139,805 gwei equal fees, profitable only fee asymmetry >~35%, per-episode bound then halt; insider-role only. Pause half closed (D2-P shipped); cancel/revoke fallback prototype in tree, mechanism-safe only, shipping reverses R-1 + Defect-1(2), needs new deployment (non-upgradeable; live evidence/I1/VerifyDeployment invalid for new bytecode), re-enumeration, detector wiring, size/postOp re-verification. Streams OFF, live impact zero. All five 8.5.84 HIGHs already fixed; remaining HIGH is R-23 only. Detector expected-fails F2/F4/F6 are off-chain fixable; F3 mirrors unshipped fallback events. MED-1/QuotaEngine owner decisions stand. Verdict: C as 3-day build **NO-GO** (security theatre + evidence destruction); documented residual + streams OFF is correct state.

### Candidate D — Native Pharos Sponsorship
Protocol interface is `ISponsor.willPay(PaymentContext) returns (bool)` selector `0x1e0cf379`; `checkPayment` is ChallengeSponsor preview only. Our adapter has no `willPay`, operator-only consume (node calls as sender — no operator), global-slot writes would serialize sponsored txs under parallel execution. Requirements: ABI-compatible payer (permissionless), per-sender-only writes/determinism/multi-call/value/payerData (us), SponsorRegistry payer account + forwarding (permissionless interface), locked balance > water level (organizer funding, wallet ~0.022 PHRS cannot self-fund), sender activation (done, proven via ChallengeSponsor). Permissionless partial: new additive `GasPassNativeSponsor` with `willPay` + preview parity + registry forwarding + tests + registration-ready package; still not live sponsorship without organizer funding. Stale docs claiming "willPay is not a Pharos mechanism" need correction. Estimate 2–2.5 days for adapter package; live 0x53 through GasPass **NO-GO** in window (organizer-gated).

## 4. Comparison of the four candidates

Ecosystem: scoped/session authorization is industry direction (ERC-7715 draft, ZeroDev Kernel policies, MetaMask Advanced Permissions); paymaster policy at Pimlico/Alchemy is off-chain dashboard-evaluated, GasPass differentiator is on-chain wei-exact policy; monitoring is established practice (OpenZeppelin Monitor) and entered track is Preflight Guard/Monitor yet monitor is snapshot; Pharos Agent Native roadmap favours A/D narrative but D is gated; R-23 postOp-charge pattern is known P0 class in other paymaster audits, disclosure is credibility if streams stay OFF.

| Criterion (1–5, risk 5=low) | A Agent | B Monitor | C R-23 | D Native |
|---|---|---|---|---|
| Originality | 4 | 3 | 2 | 3 |
| Practical usefulness | 5 | 4 | 2 | 3 |
| Pharos relevance | 5 | 4 | 2 | 5 |
| Security improvement | 4 | 4 | 1 effective | 2 |
| Developer adoption | 4 | 4 | 1 | 3 |
| 3-day feasibility | 3 | 5 | 1 | 1 |
| Regression risk (5=low) | 3 | 5 | 1 | 2 |
| Evidence quality achievable | 3 | 5 | 2 | 2 |
| **Total /40** | **31** | **34** | **16–20** | **21** |

## 5. Highest-value recommendation

**Candidate B — Live Event Monitor pipeline** (+ detector F2/F4/F6 fixes). It closes the entered track's largest disclosed gap (LIMITATIONS #7), touches no contract/authorization/deployment, yields live read-only evidence within the window, and strengthens R-23 mitigation via fallback-event detection. A is the best next feature after submission; C ship and D live claims are no-go.

## 6. Architecture proposal

Existing detector + monitor, additive pipeline: Atlantic RPC → chunked log scan (configurable span, adaptive halving) → strict event decode → cursor/checkpoint state (block+hash+alerted ring, atomic, corrupt fail-closed) → dedupe/reorg-retract → alert derivation (transition-only funding, storm transitions, attention-only observables) → alerts.jsonl/webhook with full provenance. Fail-closed UNKNOWN on gap/RPC failure/staleness; never fake HEALTHY. Dashboard feed consumption is a later slice, not claimed here.

## 7. Exact implementation scope

Implemented this mission (see §10): `detector/monitor/gaspass_pipeline.py` new; monitor `--cursor` opt-in mode (legacy default unchanged except storm alerting default ON per F2); detector `max_log_span` param + F2/F4/F6; new observable events attention-only; tests `detector/tests/test_detector_candidate_b.py`, `detector/monitor/tests/test_cursor_pipeline.py`; docs LIMITATIONS #7/#8/#10, detector/monitor READMEs, count sweep, bundle re-sync. Out of scope: app/dashboard wiring, browser tail, contract changes, deployment.

## 8. Required tests

Fake-transport unit: cursor advance/confirmations/capped catch-up, failure-rescan, dedupe across runs, reorg rewind/retract/beyond-bound, removed-flag, backoff curve + Retry-After floor, span halving + persisted learned span + Alchemy profile, funding/storm transitions, observable + foreign-policy filtering, ring bound, corrupt-state resume, provenance. Regression: detector + monitor suites green, adversarial F2/F4/F6 flip with F3/F7 honest pins. Live read-only soak on Atlantic: cursor advances contiguously, 0 duplicates, RPC count measured.

## 9. Security risks

Read-only pipeline; main risk false-HEALTHY — mitigated by staleness/UNKNOWN defaults, provenance stamps, gap-never-skip, corrupt-state fail-closed. RPC trust: single RPC documented, host-only provenance (no credentials). Rate limits: chunking/backoff/Retry-After. Alert-semantics change (transition-only, storm default ON) documented with opt-out. Malformed log blocks cursor advance by design until clean rescan/operator action. No keys/signing/funds. Overclaim risk controlled: dashboard feed still unwired, no hosted/uptime claim, fallback events streams-OFF live caveat retained.

## 10. Three-day implementation estimate — and what was actually done

Estimate was daemon pipeline 1.5–2.5 days. Actual implementation completed in this mission session, independently tested:

| Suite | Before | After | Command | Exit |
|---|---|---|---|---|
| Detector | 377/377 | **394/394** (+17) | `python3 -m unittest discover -s detector/tests` | 0 |
| Monitor | 38/38 | **57/57** (+19) | `python3 -m unittest discover -s detector/monitor/tests` | 0 |
| Adversarial | 80/85 | **83/85** (F3, F7 honest pins) | `python3 -m unittest discover -s detector/tests_adversarial` | 1 (2 expected fails) |

Live soak (Atlantic public RPC, singleton paymaster, no keys): 3 polls HEALTHY exit 0, cursor 34,425,701 → 34,425,750 → 34,425,796 contiguous, 0 alerts, 0 duplicate keys, 4–5 pipeline RPC/poll; ~50s/poll latency noted honestly. Secret scan of diff clean. Bundle manifest regenerated 104 listed = 104 on disk. **Commit/push/CI pending owner plain-words go-ahead** after an execution-risk notice on git fetch; 45 paths uncommitted in worktree at report time. This report file itself is also uncommitted pending that approval.

Remaining limitations: dashboard does not consume pipeline; poll latency ~50s public RPC; hash tracking bounded by rewind bound; F3/F7 open pins; fallback events carry no policyId so F6 filtering applies only to policy-carrying events.

## 11. Explicit go/no-go recommendation

- **B: GO — implemented** as scoped above; commit/push after owner approval, then CI verification.
- **A: GO as next feature** post-submission (SDK module + dedicated-policy template + anvil example); NO-GO for live-wiring claims in this window (undeployed contracts, owner txs).
- **C: NO-GO** to ship R-23 fallback / enable streams / redeploy paymaster before submission; keep streams OFF + disclosure.
- **D: NO-GO** for live native sponsorship claim; ABI-compatible registration-ready adapter is a valid future slice, organizer funding decides.
- Do not reverse MED-1/QuotaEngine owner decisions; do not claim fixes that are actually deployments; do not duplicate existing features listed in §1.

Remaining owner actions: approve commit+push of Candidate B + this report; registration/track confirmation; team/contact/social details; Dec 15 email decision (cutoff Dec 16 21:59 Dhaka); final go + live-form screenshot; submit Dec 18, deadline Dec 19 21:59 Dhaka.
