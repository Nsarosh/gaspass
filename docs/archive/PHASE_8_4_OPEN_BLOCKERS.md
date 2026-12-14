# Phase 8.4 Open Blockers

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Status:** Phase 8.4 is complete locally. The project remains **NOT READY FOR DEPLOYMENT**. Nothing in this file is a hidden failure — every item below is a documented decision, external input, or follow-up that this phase deliberately did not close.
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## 1. Remaining HIGH — F-STREAM-1 (checkpoint accrual has no production caller)

- **Status:** OPEN (HIGH, functional, fail-closed — not an exploit).
- **What:** `checkpointStream` is implemented and proven, but nothing in the production flow calls it: zero references in `sdk/src/*.ts`, `app/src/*.ts`, `sdk/examples/*.ts`, `contracts/GasPassPaymaster.sol`, `tests/helpers/GasPassHarness.sol`. The SDK does not checkpoint before stream-backed UserOps, the dashboard does not, and the paymaster cannot (validation is `view`-only). Stream-linked sponsorship therefore sees 0 stream quota in the default flow.
- **Why it was not closed in this phase:** it needs a completion-path decision, not a hack — a checkpoint inside the same UserOp cannot help validation (validation runs before execution). The three candidate completions: (a) SDK/monitor calls `checkpointStream` (and waits for confirmation) before submitting stream-backed UserOps and before displaying live accrual (the design's own stated requirement); (b) restore live accrual in `accruedQuota` and accept the TIMESTAMP-in-validation trade-off (NOT recommended — contradicts the design); (c) the paymaster's `postOp` materialises the checkpoint for the op's stream at settlement (execution phase, TIMESTAMP allowed).
- **Acceptance test required:** an end-to-end test proving a stream-linked op validates AND settles with stream quota through the SDK flow (not just with a hand-placed checkpoint in the test).
- **Decision needed from:** coordinator/user (choose a/b/c).

## 2. Remaining MEDIUM findings

- **F-8.4-1 — Defender `checkQuota` is stream-blind.** `SelfDefendingController.checkQuota` re-checks ONLY base remaining quota; stream quota never changes the validation outcome through the quota check. Not fixed (would alter a security enforcement). Decision needed: defender reads the linked stream's accrued quota, or a deliberate decision that stream policies run without a defender. Proven by test failure; the T4 stream test was re-scoped to the daily-spend axis instead of weakening the check.
- **F-EPOCH-1 — Stored-epoch staleness now gates mandatory reservation too.** `hasValidReservation` judges expiry by the stored hour epoch; a wall-clock-expired reservation whose epoch has not advanced can still read valid — bounded ≤ 1 × `maxSpendPerTx`. Remediation options: call `rollover()` before `hasValidReservation` in the mandatory path, or judge expiry by `block.timestamp` against the stored expiry timestamp in addition to the epoch. A test (expire a reservation, delay rollover, assert `hasValidReservation` returns false) is still to be written.

## 3. Remaining LOW findings (all documented, bounded)

- **F-SDK-RES-1 (dashboard side only — SDK side CLOSED).** Dashboard rejection mapping has no `ReservationRequired` entry (surfaces as `UNKNOWN_ERROR` with `revertName` preserved). Map the revert name.
- **F-DEF-1 — `recordFailure` never called in production; failure-rate metric blind.** Do not wire an auto-trip to `getFailureRate` until a failure feed exists.
- **F-GUARD-1 — Guardian can unpause the paymaster.** Make `unpause()` owner-only; keep `pause()` guardian-callable.
- **F-OWN-1 — One-step `Ownable` on paymaster/stream/reservation.** Migrate to `Ownable2Step` (or add a transfer guard).
- **F-RES-GRIEF-1 — Reserver griefing, bounded.** Reserver can lock a user's quota ≤ 1 h; user self-release + sweep exist. No fix proposed beyond those.

## 4. Relayer decisions (options A–D)

- **Recommendation: A now** (funded project relayer via existing `reserver` role, zero new code). **B only after T3/T11 decisions** (signer-authority source of truth; relayer economic model). C/D are policy fallbacks. No implementation beyond A without the coordinator's explicit sign-off on B's preconditions. Full analysis: `PHASE_8_4_RESERVATION_THREAT_MODEL.md` / `RELAYER_THREAT_MODEL.md`.

## 5. External blockers (unchanged from Phase 8.3 — needed from the user)

| ID | Blocker | Needed |
|---|---|---|
| B1 | Official competition link/source not verified | Official link from the user |
| B2 | Testnet-only deployer wallet not provided | Testnet-only wallet via a secure channel, never chat |
| B3 | PHRS funding not provided | ~0.0165 PHRS for 7 contracts (deployment) |
| B4 | No public bundler for Atlantic | Safe-mode bundling NOT feasible on any currently known endpoint (Rundler/Alto need a JS tracer via `debug_traceCall`); unsafe/private-mempool mode feasible for trusted-app UserOps only |
| B5 | Public RPC lacks `debug_traceCall` (−32012, re-proven) | Alternate Atlantic RPC account key with Debug API (also fixes the `forge script` block-hash-object `PARAM_VERIFY_ERROR`) |
| B6 | PUSH0 | VERIFIED COMPATIBLE in simulation (Atlantic EVM is AntChainBase) |
| B7 | ERC-1155 | PARTIALLY RESOLVED (no technical blocker found; live mint/transfer/burn unproven) |
| B8 | EntryPoint round-trip | PARTIALLY RESOLVED (interface-ready, 11/11 v0.7 selectors) |
| B9 | ERC-7562 | PARTIALLY RESOLVED — TIMESTAMP residue now only the legacy 84-byte path; T13 live verdict still BLOCKED |
| B10 | Deployment procedure | FIXED (5 scripts + runbook, anvil rehearsal passed) |
| B14 | Git safety | FIXED (initial commit `cfcede1`; NO remote — backup needs owner to provide one) |
| T13 | Live safe-mode verdict | BLOCKED — needs Debug-API endpoint (B5) + testnet wallet (B2) + PHRS (B3) + a staked paymaster |

## 6. Items this phase deliberately did not do

- **No deployment, no broadcast, no wallet import, no private key, no PHRS transfer, no Mainnet, no unsafe bundler mode, no Phase 9.**
- **Legacy 84-byte path flag flip** (`legacyPaymasterDataAllowed`) — on-chain owner transaction after deploy; prohibited in this phase. It is the only remaining validation-reachable TIMESTAMP.
- **`evaluateSponsorship` advisory gap** — mandatory reservation is not reflected in the advisory eligibility read (it has no `userOpHash`). Documentation only; confirm whether an advisory signal is wanted.
- **Per-transaction gas limit** — still UNMEASURED; needs Atlantic measurement.
- **F-STREAM-1 / F-8.4-1 / F-EPOCH-1 design decisions** — recorded above; none was guessed at.

## 7. What is needed to call the project deployment-ready (checklist)

1. F-STREAM-1 completion path chosen + end-to-end SDK-flow test passing.
2. F-8.4-1 and F-EPOCH-1 decisions made and implemented.
3. T13 live safe-mode verdict obtained (needs B2, B3, B5).
4. Legacy-flag flip plan agreed (on-chain owner tx after deploy).
5. Relayer option chosen (A recommended now).
6. B1 (competition link), B2 (wallet), B3 (PHRS), B14 (git remote) supplied by the user.
7. Per-transaction gas limit measured on Atlantic.
8. Fresh full regression on the deployment tree + deployment rehearsal (scripts exist, anvil rehearsal passed in Phase 8.3).
