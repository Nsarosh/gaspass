# FEATURE_EXPANSION_REPORT.md — GasPass Phase 8.5.78 (Phase 1: Feature Development)

> **8.5.81 status update (2026-12-11):** this report records the
> Phase 1 expansion as completed. Since then: the Nemotron audit
> fixes landed (QuotaEngine 22,872 → 23,499 B, ScopedAuthorization
> 7,716 → 7,834 B; settled Foundry baseline 1,437/56/2), MED-1 was
> resolved by owner decision (B-1:1 bound accepted), the
> fully-configured QuotaEngine deadlock is a documented
> advisory-only limitation (owner decision), the live paymaster is
> 23,520 B (the 24,562 B figure below was stale and is retired),
> and `typecheck:examples` is now clean (30 → 0 errors). Current
> status: `SUBMISSION_README.md`.


**Phase:** 8.5.78 · **Date:** 2026-12-11 · **Base HEAD:** `91998ce18955f1b12cdc593f8668a50d95ae4fbc`
**Branch (isolated worktree):** `phase-8578-feature-expansion` · **Worktree:** `~/workspace/8578-feature-expansion/worktree`
**Status:** COMPLETE (implementation + integration + testing + documentation) with two honest open limitations (see §7).
**Live deployment:** UNTOUCHED — singleton + unit remain live on Atlantic at HEAD `91998ce`; no Phase 8.5.78 wiring exists on-chain (verified read-only, battery §6).

## 1. What was built (all five features)

### Feature 1 — Hierarchical Sponsorship Quota Engine (S1)
`contracts/QuotaEngine.sol` (1,336 lines). Standalone contract, consulted by the defender on validation and fed by the registry on settlement. Hierarchy (every level is `spent + committed + worstCaseCost <= cap`, cap 0 = unset, unregistered policy = not governed):
sponsor-global budget → application budget (`appId`) → per-policy budget → per-user cap → max spend per op → daily/weekly/monthly windows (per user AND per sponsor; daily = UTC day, weekly = rolling 7-day epoch, monthly = calendar month via Hinnant civil-from-days) → concurrent-reservation caps (per user and per sponsor) → per-target / per-selector spend caps → emergency freeze (global / sponsor / policy).
Accounting semantics (normative, `contracts/QUOTA_ENGINE_SPEC.md`): policy/user/daily-user spent are DERIVED from the registry ledgers (single source of truth, I1); sponsor/app/window/target/selector spent and all committed counters are engine-owned; validation counts committed reservations as spent; `consume` is bookkeeping-only and auto-releases committed up to the settled amount; `consumeReservation` is the exact path; saturating arithmetic; strict isolation (proven by invariants); no unbounded loops. Windows use stored epochs + permissionless monotone rollovers (monitor/SDK must call them; stale buckets fail closed). Reservations: `reserve` (scoped check first, so committed totals can never exceed caps by construction), `release`, `releaseExpired` (permissionless sweep), `consumeReservation`. Concurrent bound documented, not hidden: (N−1)×maxSpendPerOp on opt-in policies, EXACT closure on the reservation path (both proven in adversarial tests).

### Feature 3 — EIP-712 Scoped Sponsorship Authorization (S1)
`contracts/ScopedAuthorization.sol` (365 lines). Verified first: NO EIP-712 existed anywhere in the production contracts. OZ `EIP712` + `ECDSA`; domain `"GasPass Scoped Authorization"` (28 bytes — the longer name failed deployment, OZ `ShortStrings` 31-byte limit). Struct `ScopedSponsorship` binds all ten required fields (sponsor, user, policyId, target, selector, maxCost, nonce, expiry, entryPoint, paymaster). `registerAuthorization` (permissionless relay) checks expiry → nonce (marked before any external call) → signature (OZ recover, malleability-safe) → sponsor == policy sponsor → EntryPoint (immutable) → paymaster == policy paymaster → target/selector ⊂ policy allowlists → maxCost ≤ policy maxSpendPerTx. One active grant per (policyId, user); re-registration with a fresh nonce replaces it; revoked nonces stay consumed. Revocation by sponsor or admin. Quota consistency by DERIVATION (`getRemainingQuota` = min(policy remaining, `maxCost − _userSpent`)); expiry enforced via the paymaster's existing `validUntil` clamp; no new `paymasterData` format (sign → register → submit).

### Feature 2 — One-Time Activation & Reusable Integration Platform (S2)
`sdk/src/activation.ts`: policy templates (`demo` / `conservative` / `daily-allowance`), `activateSponsorshipOnce` (mirrors `DeployPerPolicyUnit.s.sol` steps 6–11, read-first/idempotent, fail-closed; `ActivationReport` separates one-time activation gas fees vs funded deposit (NOT a cost) vs per-tx costs), `registerApplication`, `discoverEligiblePolicies`, `requestSponsorship` (evaluate-first, typed rejection, no submit when ineligible). `sdk/templates/` (3 templates + README), `sdk/examples/gasless-dapp/` (full demo + read-only web UI), `sdk/INTEGRATION_GUIDE.md`. Verified end-to-end on Anvil, exit 0: activation fees ~0.00133 ETH; 2 ETH funded; 3 sponsored `foo()` calls, `value()=3`; total quota debited ~0.00328 ETH; smart account paid 0 gas. Reserver-gas finding: the three `reserve()` txs are paid by the reserver role-holder (≈0.00104 ETH in the fixture; in production the sponsor/operator) — documented in the guide, not hidden. FG-8: gated `fundPolicy` requires `requiresReservation == true`; the `demo` template fails closed on the gated path with a clear error.

### Feature 4 — Sponsor Intelligence Dashboard (S2)
`app/src/sponsorIntelligence.ts` (pure derivations: `computeI1Status` vs FUNDING_DELTA 0.001 ether / FUNDING_HALT_BOUND 0.06 ether, `computeBudgetUtilization`, `summarizeStreamStatus`, quota-violation codes) + 49-check test; `SponsorIntelligence` on the adapter seam; live adapter reads budget/quota/deposit/`expectedDeposit`/defender/stream on-chain; new screen at `#/intelligence` (budget hero, I1 panel, stream, defender, history, rejected attempts, quota violations, D2 fallback events, detector alerts); `app/DASHBOARD_GUIDE.md`. Honest empty states: D2 fallback events and detector alerts are UNAVAILABLE in live mode (no detector feed wired; no dedicated fallback event exists in the contracts) — reason shown, never invented rows. Demo mode shows labelled DEMO rows; demo I1 residue mirrors the live proof's +2,517 gwei.

### Feature 5 — Public Quota Proof & Adversarial Simulation Suite (S3)
`tests/quota-proof/` (4 files, 53 tests), `scripts/QuotaProofSim.s.sol` + `scripts/run_quota_proof_anvil.sh` (Anvil real-tx evidence for scenarios 1, 2, 4, 5, 6, 11, 14, 16). All 16 scenarios execute; 16/16 PASS after the coordinator's QP03 rewire (see §5). Anvil runner fixes: Anvil #0 key typo, runner path, one defender+paymaster per policy (registry F-U7-3), dedicated sweep policy for QP14. Reports: `reports/QUOTA_PROOF_REPORT.md`, `reports/ADVERSARIAL_TEST_REPORT.md`, `reports/GAS_BENCHMARK_REPORT.md`.

### Optional future — Agent-Scoped Sponsorship (S3, evaluation only)
NOT implemented. Evaluation (S3 report §7): buildable with zero paymaster bytes on S1's grant design — an "agent" is a distinct `user`; per-agent budget (per-user cap + grant `maxCost`), allowed contracts/selectors (grant scope, subset of allowlists), max cost/op, expiry (`validUntil` clamp), revocation (`revokeGrant` + policy pause), quota isolation (per-user ledgers, proven QP13/QP03) all already have mechanisms. Verdict: moderately-strong submission improvement; cheapest next step is documentation + an SDK helper wrapping sign → register → submit for an agent key; no contract changes needed beyond what S1 landed. Blocked in practice by the same QP03 feed limitation for engine-tracked agent spend.

## 2. Integration (minimal, zero paymaster bytes)

- `SelfDefendingController`: optional `quotaEngine` pointer (admin-set); `checkQuota` consults `engine.check(...)` fail-closed (60k stipend); `recordSpend` does NOT forward (feed lives in the registry).
- `GasPassRegistry`: optional `scopedAuthorization` pointer (admin-set); `isAuthorized`/`getAuthorization` consult it (either source grants); `getRemainingQuota` min'd with the grant remaining. Optional `quotaEngine` pointer (admin-set); `recordSpend` forwards settled spend to the engine best-effort (150k stipend, `QuotaEngineConsumeFailed` event on failure).
- `GasPassPaymasterLib`: TWO constants changed, nothing else — `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196k → 400k, `POSTOP_REGISTRY_GET_AUTH_CALL_GAS` 6k → 10k (R9 fix). `VALIDATION_DEFENDER_CALL_GAS` (100k) and `POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS` (60k) UNCHANGED.
- `GasPassPaymaster.sol`: 0 bytes changed. Deployment wiring (owner/admin, NOT performed): `defender.setQuotaEngine(engine)` per unit, `registry.setQuotaEngine(engine)` once, `engine.setConsumer(address(registry), true)`; engine caps set by each sponsor/admin.

## 3. Files changed / created (worktree)

Modified (13): `app/package.json`, `app/src/App.tsx`, `app/src/adapter.ts`, `app/src/adapters/demoAdapter.ts`, `app/src/adapters/liveAdapter.ts`, `app/src/components/Layout.tsx`, `contracts/GasPassPaymasterLib.sol`, `contracts/GasPassRegistry.sol`, `contracts/SelfDefendingController.sol`, `sdk/package.json`, `sdk/src/errors.ts`, `sdk/src/index.ts`, `sdk/tsconfig.examples.json` (676 insertions, 15 deletions).
Created: `contracts/QuotaEngine.sol`, `contracts/ScopedAuthorization.sol`, `contracts/QUOTA_ENGINE_SPEC.md`, `contracts/AUTHORIZATION_SPEC.md`, `tests/unit/QuotaEngine.t.sol`, `tests/unit/ScopedAuthorization.t.sol`, `tests/integration/QuotaEngineIntegration.t.sol`, `tests/integration/ScopedAuthorizationIntegration.t.sol`, `tests/invariants/QuotaEngineInvariants.t.sol`, `tests/attacks/QuotaEngineAdversarial.t.sol`, `tests/quota-proof/` (4 files), `scripts/QuotaProofSim.s.sol`, `scripts/run_quota_proof_anvil.sh`, `sdk/src/activation.ts`, `sdk/templates/` (4 files), `sdk/test/activation.test.ts`, `sdk/test/gasless-dapp.test.ts`, `sdk/examples/gasless-dapp/` (demo + README + web UI), `sdk/INTEGRATION_GUIDE.md`, `app/src/sponsorIntelligence.ts`, `app/src/sponsorIntelligence.test.ts`, `app/src/screens/SponsorIntelligence.tsx`, `app/DASHBOARD_GUIDE.md`, `reports/` (QUOTA_PROOF_REPORT.md, ADVERSARIAL_TEST_REPORT.md, GAS_BENCHMARK_REPORT.md, S3_Report.md), `FEATURE_EXPANSION_REPORT.md`, `CHANGELOG.md`, `PHASE_1_COMPLETION_REPORT.md` (this phase's coordinator deliverables).

## 4. Test results (actual, battery-verified)

- **Full Foundry suite:** 1,430 passed / 56 failed / 2 skipped (1,488 total) — coordinator final re-run after the QP03 rewire. Baseline 8.5.66: 1,269/56/2. Delta: +161 passed (S1's 108 new tests + S3's 53 quota-proof tests), 0 new failures, 0 fixed; the failing set is identical to baseline.
- **New tests:** S1 108/108 (47 unit QuotaEngine + 30 unit ScopedAuthorization + 7 + 7 integration + 16 adversarial + 4 invariants, 256 runs, 128,000 calls, ghost-model). S3 quota-proof 53/53 (26 scenarios + 13 adversarial + 13 gas + 1 fully-configured deadlock pin).
- **Quota-proof scenarios:** 16/16 PASS (QP03 Part B rewired to the final registry feed by the coordinator; the fully-configured deadlock is pinned by an explicit test, see §7).
- **SDK:** vitest 155/155 (13 files; baseline 142 + activation 12 + gasless-dapp 1); build exit 0; tsc exit 0; `typecheck:examples` exactly 30 pre-existing errors (unchanged count/distribution); gasless-dapp example exit 0.
- **App:** typecheck exit 0; build exit 0; optimizer 19/19; rejections 7/7; intelligence 49/49.
- **Sizes (`forge build --sizes`, solc 0.8.24, optimizer 200):** paymaster 23,520 B, lib 22,545 B, registry 18,461 B, defender 11,363 B, QuotaEngine 22,872 B, ScopedAuthorization 7,716 B — all under the 24,576 B EIP-170 limit. Live paymaster 23,520 B (1,056 B margin; corrected 8.5.81 — the 24,562 B figure originally recorded here was stale), unchanged — nothing redeployed.

## 5. Gas benchmarks (measured, S3 + battery-confirmed)

Full op (reserve + validate + postOp) 1,118,202 gas (reserve 354,810 / validate 226,866 / postOp 536,526); release 76,050; `releaseAll`(10) 419,036; reserve (warm) 294,986; validate (no reservation) 230,588; postOp (no reservation) 459,369; `markValidated` 30,949; settle (direct) 112,613; quota views ~12–16k. Engine: `check()` fully configured 107,855 (does NOT fit the 60k stipend), realistic (sponsor budget + daily window) 59,234 (fits, 766 margin), sponsor-only 46,494; `consume()` fully configured 243,164 first-write / 123,464 steady, realistic 88,010 / 64,514 (fits the 150k forward stipend); `registry.recordSpend` engine-wired realistic 288,941 / 169,244, fully configured 376,729 / 278,129 (fits the 400k lib stipend). Full table in `reports/GAS_BENCHMARK_REPORT.md` and `contracts/QUOTA_ENGINE_SPEC.md` §9.

## 6. Security considerations

- Fail-closed everywhere: engine check false/revert/codeless → deny; registry grant-read failure → 0 for grant-dependent users; forward failure → loud event, settlement survives; freeze is deny-only.
- No paymaster/lib logic change except two stipend constants; the paymaster's validation/postOp paths are untouched.
- Grants can only NARROW a policy (subset rule at registration); the paymaster's own allowlist/quota/defender checks still apply to every op.
- Nonces consumed before any external call; OZ ECDSA rejects malleable signatures; domain binds chainId + verifyingContract; EntryPoint is immutable.
- The engine holds no funds and can only DENY (check) or record (consume); it can never admit an op the defender's own checks reject.
- The registry forward is best-effort inside `recordSpend`; its OOG is contained by its own stipend, so it can never lose the registry's own spend recording (pinned by test).
- `recordSpend` forwards the BASE portion only (stream portion excluded), keeping the engine's spent consistent with the registry's base-only ledgers. Per-target/selector spent is not updated from postOp (no callData on that path) — those caps bind at reservation time.
- Dashboard is read-only (no wallet, no transactions); a dashboard/indexer failure never affects on-chain security. No invented data: sections without a live source render explicit empty states.
- No key material, no secrets, no new dependencies (OZ EIP712/ECDSA only, already in the tree). No unbounded loops. Saturating arithmetic.
- QP15 (new, S3): on a `recordSpend` failure the reservation still settles and the hold is freed; only registry accounting is lost via `SpendRecordFailed`; the paymaster's `settled` idempotency mark is NOT set on that path — a retry re-enters but moves the funding ledger by exactly 0 (measured). The monitor MUST reconcile `SpendRecordFailed`.
- Hour-epoch lag (QP14b, pre-existing R6 residue): an expired reservation still counts in aggregates until the stored hour epoch rolls over; admission stays closed only via the `validUntil` clamp. The monitor must call `rolloverHour()` (and the engine's `rolloverDay/Week/Month`).

## 7. Remaining limitations (honest)

1. **Fully-configured QuotaEngine is never fed and never passes validation (FAIL, open owner decision).** Its first-write `consume` needs ~243k gas vs the 150k forward stipend, so every forward OOGs and the engine's ledgers stay zero; its `check()` needs 107,855 vs the 60k validation stipend. Realistic configurations (sponsor/app budget, a window or two) are fed from the first op and enforced end to end. Fixing the extreme needs an owner decision on gas budgets (postOp above 650k, or a stipend redesign) — deliberately NOT forced by weakening tests or breaking CH-48. Pinned by `test_QP03_fullyConfiguredFeedDeadlock` (asserts the current behaviour with an explicit comment; must be updated when the decision lands).
2. **QP03's original defender-feed wiring was deprecated by the final design** (S1 §4a): the feed moved from the defender to the registry because the defender's 60k stipend could not carry `engine.consume` (64.5k steady-state) and raising the defender stipends broke the CH-48 burning-defender bound (postOp 730,821 > 650,000). The coordinator rewired QP03 Part B to the registry feed (battery-probe-proven); the test now passes. The defender keeps ONLY the validation consult.
3. **Per-target/selector caps are reservation-path only** on validation (the defender's `checkQuota` has no target/selector); the paymaster's allowlist still restricts what an op may call.
4. **Base portion only** in the feed (stream ops' stream portion is not forwarded). Streams are OFF live, so currently moot.
5. **Windows need rollovers** (monitor/SDK must call them; stale buckets fail closed).
6. **(N−1)×maxSpendPerOp concurrent bound** on opt-in policies (exact only with mandatory reservations).
7. **Defender's own first-write `recordSpend`** (91,882) exceeds its 60k lib stipend — PRE-EXISTING, predates this phase.
8. **Dashboard live-adapter path not exercised against Atlantic** (local only); no detector feed / no indexer wired (honest empty states). No bundler locally (direct `handleOps` demo path).
9. **`typecheck:examples` has 30 pre-existing errors** (unchanged count/distribution) — out of scope.
10. **Grant spend is shared, not per-grant** (S1 spec §6): registry-authorized spend depletes a grant's `maxCost` headroom. Conservative and exact, but sponsors must understand a grant does not create a separate allowance.

## 8. Deliverables (this phase)

1. `FEATURE_EXPANSION_REPORT.md` (this file) — implemented features, files, test results, gas, security, limitations.
2. `contracts/QUOTA_ENGINE_SPEC.md` — quota dimensions, accounting semantics, enforcement points, storage/gas design.
3. `contracts/AUTHORIZATION_SPEC.md` — EIP-712 domain, struct, replay/expiry/revocation, quota consistency.
4. `sdk/INTEGRATION_GUIDE.md` — activation workflow, SDK integration, eligibility discovery, quota-aware requests, templates, example DApp.
5. `app/DASHBOARD_GUIDE.md` — dashboard views, data sources, per-metric derivation, failure modes.
6. `reports/QUOTA_PROOF_REPORT.md` — all 16 scenarios with setup/command/expected/actual/tx-hash/events/before-after/gas.
7. `reports/ADVERSARIAL_TEST_REPORT.md` — adversarial/fuzz/invariant results, attack paths, what held/failed.
8. `reports/GAS_BENCHMARK_REPORT.md` — gas comparisons and per-operation costs.
9. `CHANGELOG.md` — change log for the phase.
10. `PHASE_1_COMPLETION_REPORT.md` — phase completion record, verdict, open items, next steps.
