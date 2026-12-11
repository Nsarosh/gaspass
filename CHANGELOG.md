# CHANGELOG — GasPass Phase 8.5.78 (Phase 1: Feature Development)

**Base:** `91998ce` (Phase 8.5.66) · **Branch:** `phase-8578-feature-expansion` · **Date:** 2026-12-11
**Scope:** Feature 1 (Hierarchical Quota Engine), Feature 2 (One-Time Activation & Reusable Integration Platform), Feature 3 (EIP-712 Scoped Sponsorship Authorization), Feature 4 (Sponsor Intelligence Dashboard), Feature 5 (Public Quota Proof & Adversarial Simulation Suite). No live deployment, no funds moved, no main-repo HEAD change.

## Added

### Contracts
- `contracts/QuotaEngine.sol` (new, 1,336 lines, 22,872 B) — hierarchical quota engine: sponsor-global → app → policy → user → max-spend/op → daily/weekly/monthly windows (user + sponsor) → concurrency caps → per-target/selector caps → freeze (global/sponsor/policy). Reservations (`reserve`/`release`/`releaseExpired`/`consumeReservation`), registry-derived + engine-owned accounting, strict policy isolation, saturating arithmetic, no unbounded loops.
- `contracts/ScopedAuthorization.sol` (new, 365 lines, 7,716 B) — EIP-712 scoped sponsorship authorization (OZ `EIP712` + `ECDSA`); domain `"GasPass Scoped Authorization"`; struct binds sponsor, user, policyId, target, selector, maxCost, nonce, expiry, entryPoint, paymaster; nonce-before-external-call; malleability-safe recovery; subset rule (grants can only narrow a policy); revocation; quota consistency by derivation.

### Tests
- `tests/unit/QuotaEngine.t.sol` (47 tests), `tests/unit/ScopedAuthorization.t.sol` (30 tests).
- `tests/integration/QuotaEngineIntegration.t.sol` (7), `tests/integration/ScopedAuthorizationIntegration.t.sol` (7).
- `tests/invariants/QuotaEngineInvariants.t.sol` (4 invariants, 256 runs, 128,000 calls, ghost-model).
- `tests/attacks/QuotaEngineAdversarial.t.sol` (16 tests).
- `tests/quota-proof/` (4 files, 53 tests): 26 scenario tests (16 scenarios), 13 adversarial, 13 gas, 1 fully-configured deadlock pin. Anvil simulation `scripts/QuotaProofSim.s.sol` + `scripts/run_quota_proof_anvil.sh`.

### SDK
- `sdk/src/activation.ts` — policy templates (`demo`/`conservative`/`daily-allowance`), `activateSponsorshipOnce` (read-first/idempotent, fail-closed, cost split), `registerApplication`, `discoverEligiblePolicies`, `requestSponsorship` (evaluate-first, typed rejection).
- `sdk/src/errors.ts` — `ACTIVATION_ERROR` + `ActivationError`; `sdk/src/index.ts` — exports.
- `sdk/templates/` — `sponsor-activation.ts`, `user-sponsored-call.ts`, `policy-config.ts`, `README.md`.
- `sdk/examples/gasless-dapp/` — `demo.ts` (full workflow on local Anvil), `README.md`, `web/index.html` (read-only status UI).
- `sdk/test/activation.test.ts` (12 tests), `sdk/test/gasless-dapp.test.ts` (1 test).

### Dashboard
- `app/src/sponsorIntelligence.ts` — pure derivations (`computeI1Status`, `computeBudgetUtilization`, `summarizeStreamStatus`, quota-violation codes) + `app/src/sponsorIntelligence.test.ts` (49 checks).
- `app/src/screens/SponsorIntelligence.tsx` — route `#/intelligence` (budget hero, I1 panel, stream, defender, history, rejected attempts, quota violations, D2 fallback events, detector alerts); wired in `App.tsx` + `Layout.tsx` (nav item "Sponsor Intelligence").
- `app/src/adapter.ts` — `SponsorIntelligence` type + `getSponsorIntelligence` on the adapter seam; `app/src/adapters/liveAdapter.ts` — on-chain implementation; `app/src/adapters/demoAdapter.ts` — labelled DEMO data.

### Docs / reports
- `contracts/QUOTA_ENGINE_SPEC.md`, `contracts/AUTHORIZATION_SPEC.md`, `sdk/INTEGRATION_GUIDE.md`, `app/DASHBOARD_GUIDE.md`.
- `reports/QUOTA_PROOF_REPORT.md`, `reports/ADVERSARIAL_TEST_REPORT.md`, `reports/GAS_BENCHMARK_REPORT.md`, `reports/S3_Report.md`.
- `FEATURE_EXPANSION_REPORT.md`, `CHANGELOG.md` (this file), `PHASE_1_COMPLETION_REPORT.md`.

## Changed

- `contracts/GasPassRegistry.sol` (+~200 lines) — optional `scopedAuthorization` pointer (grant consult + `getRemainingQuota` min) and optional `quotaEngine` pointer (`recordSpend` forwards settled spend best-effort, 150k stipend, `QuotaEngineConsumeFailed` on failure).
- `contracts/SelfDefendingController.sol` (+115 lines) — optional `quotaEngine` pointer; `checkQuota` consults `engine.check(...)` fail-closed (60k stipend); `recordSpend` does NOT forward (feed lives in the registry).
- `contracts/GasPassPaymasterLib.sol` (2 constants + NatSpec only, 0 logic change) — `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196k → 400k; `POSTOP_REGISTRY_GET_AUTH_CALL_GAS` 6k → 10k (R9 fix).
- `sdk/package.json`, `sdk/tsconfig.examples.json`, `app/package.json` (`test:intelligence` script), `app/src/App.tsx`, `app/src/adapter.ts`, `app/src/adapters/demoAdapter.ts`, `app/src/adapters/liveAdapter.ts`, `app/src/components/Layout.tsx` (dashboard wiring).
- `tests/quota-proof/QuotaProofScenarios.t.sol` (coordinator) — QP03 Part B rewired from the deprecated defender feed to the final registry feed; added `test_QP03_fullyConfiguredFeedDeadlock` pinning the known fully-configured feeding limitation.

## Unchanged (explicitly)

- `contracts/GasPassPaymaster.sol` — 0 bytes (23,520 B local; live 24,562 B untouched).
- Live Atlantic deployment (singleton + unit, both funded and live) — no wiring, no transactions, no record changes. Verified read-only by the final battery.
- Main repo HEAD (`91998ce`), Simular Box, MEMORY.md, checklist (updated separately by the coordinator).

## Known limitations carried forward

- Fully-configured QuotaEngine is never fed / never passes validation (S1 §7.1–7.2) — needs an owner gas-budget decision; pinned by test.
- Per-target/selector caps are reservation-path only on validation; base portion only in the settlement feed; windows need rollovers; (N−1)×maxSpendPerOp concurrent bound on opt-in policies; defender first-write `recordSpend` exceeds its 60k stipend (pre-existing).
- Dashboard live-adapter path not exercised against Atlantic; no detector feed / no indexer (honest empty states); no bundler locally.
- `typecheck:examples` 30 pre-existing errors (unchanged).
