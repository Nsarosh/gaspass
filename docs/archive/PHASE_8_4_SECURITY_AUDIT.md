# Phase 8.4 Security Audit

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local code and security audit ONLY. No deployment, no broadcast, no wallet, no private keys, no PHRS, no Mainnet.
- **Auditor:** Sergeant 3 (code + security audit), consolidated by the coordinator. Findings marked "coordinator" were verified or re-verified by the coordinator against the final tree.
- **Scope audited in full or in the relevant sections:** `GasPassPaymaster.sol` (2,068 lines), `GasPassRegistry.sol` (821), `GasStreamController.sol` (418), `SponsorshipReservation.sol` (694), `SelfDefendingController.sol` (627), `SponsorshipPolicy.sol` (244), `GasPassNFT.sol` (283), `TrustRegistry.sol` (462). SDK: `client.ts`, `config.ts`, `userOp.ts`, `reservation.ts`, `errors.ts`, `inspection.ts` (incl. protected-target logic), `local-deploy.ts`.
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## Addendum — 2026-12-07 (Phase 8.4 fix pass, coordinator)

The §0 verdict below is the Phase 8.4 snapshot and is preserved unchanged. Its open items were all closed by the fix pass; see `PHASE_8_4_1_FIX_REPORT.md` for the evidence:

- **F-STREAM-1 (HIGH) — FIXED AND VERIFIED.** SDK `execute()` now checkpoints the linked stream first (`sdk/src/stream.ts`, `sdk/src/client.ts:325,374`); 3/3 new SDK tests pass.
- **F-8.4-1 (MEDIUM) — FIXED AND VERIFIED.** Defender `checkQuota` now reads the linked stream's accrued quota (`contracts/SelfDefendingController.sol:386–435`); 3 regression tests, fail-on-old-code proven.
- **F-EPOCH-1 (MEDIUM) — FIXED AND VERIFIED.** `validUntil` is clamped to the reservation's stored `expiresAt` (`contracts/GasPassPaymaster.sol:1423,1441,1481,1133`); 5 regression tests. Documented residue: the `hasValidReservation` view still reads true with a stale epoch — enforcement is at admission level via the clamp, not in the view.
- **LOW — all five FIXED AND VERIFIED:** F-DEF-1 (postOp records `opReverted` failures), F-GUARD-1 (`unpause()` owner-only), F-OWN-1 (`Ownable2Step` on all three contracts), F-SDK-RES-1 (dashboard rejection mapping for mandatory reservation), F-RES-GRIEF-1 (regression proof; no contract change needed).
- **INFORMATIONAL — all four addressed:** F-CTX-1 accepted with reason (pinned by `tests/regression/ContextDecodeFallthrough.t.sol`), F-BATCH-1 accepted with reason (note corrected), F-SDK-EST-1 FIXED AND VERIFIED (`assertWithinPolicyCaps` in `sdk/src/userOp.ts:367`), F-T2-1 accepted with reason (legacy R1 residue, closes only on the owner flag flip).
- Full regression on the final tree: forge test 558 passed, 0 failed, 2 skipped (fuzz 1000); SDK vitest 136/136; dashboard typecheck + build clean.

## 0. Verdict

**No unresolved CRITICAL. No unresolved HIGH exploit.** One HIGH (F-STREAM-1) remains OPEN — it is a functional, fail-closed gap (stream quota invisible in the default production flow), not an exploit: it cannot overspend sponsor funds. One HIGH (F-GAS-1) was FIXED this phase by the coordinator's floor raise. Two MEDIUM findings remain open (bounded, documented). Five LOW findings remain open (bounded, documented). Four INFORMATIONAL items documented.

## 1. Confirmed PASS areas (verified, not assumed)

- Access control on all admin/config functions (owner/admin/sponsor-or-admin gates).
- `validatePaymasterUserOp` is `view` (no state writes).
- `postOp` is `nonReentrant`, `settled` mark set before debit, revert rollback.
- Replay protection via EntryPoint nonce + `settled[userOpHash]` idempotency + hash-once-ever reservations.
- `_parseUserOp` packing (call = low 128 bits, verification = high 128 bits).
- Gas-bound worst-case uses `max(maxCost, fullCost)` with checked math.
- Stream wiring fail-closed (Defect 1 / R-1).
- `recordSpend` only by the policy's bound paymaster.
- Reservation `settle` only by paymaster with terminal-status guard.
- `spendFromStream` only by registry or authorized spenders.
- Zero-address checks on constructors/setters (with documented intentional `address(0)` = disabled cases).
- Solidity 0.8.24 checked arithmetic except `streamCounter += 1` unchecked (unreachable overflow).
- NFT `_update` enforces transfer/expiry/pause on every balance change including direct `safeTransferFrom`.
- Policy loosening requires PAUSED (or DRAFT), including turning `requiresReservation` OFF.
- `checkGlobalCaps` uses the registry's authoritative total.
- `computeWorstCaseCost` matches the EntryPoint `maxCost` formula exactly.
- SDK `executeSponsoredCall` reserves before signing, marks failed on submit failure, and does NOT mark failed on receipt timeout (op may still be included); bundler hash mismatch is refused.
- `evaluateSponsorship` protected-target check covers paymaster / registry / EntryPoint / stream controller.
- Mandatory reservation: 8/8 bypasses closed at contract level (see implementation report §1.1); fail-on-old-code 12/19.
- Checkpoint accrual: over-admission bound exactly 0; under-admission bounded and fail-closed (see implementation report §1.2).

## 2. Findings

### 2.1 F-GAS-1 — HIGH — FIXED (coordinator)

- **File/line:** `contracts/GasPassPaymaster.sol:366` (`POST_OP_GAS_FLOOR`); `sdk/src/config.ts` (`PAYMASTER_POST_OP_GAS_FLOOR`).
- **Finding:** worst-case postOp (entitlement + stream split + reservation settle + defender reporting) measured 536,308 (live accrual) / 540,810 (checkpointed) / 505,761 (no checkpoint) — all above the old 500,000 floor.
- **Exploit preconditions / attack scenario:** an op on this path declaring `pmPostOpGasLimit = 500,000` (the old floor, and the SDK's old fallback) runs OUT OF GAS inside `postOp` at inclusion. The EntryPoint retries once (`postOpReverted`); the retry runs out of gas the same way. The spend is charged to the paymaster deposit but recorded in NEITHER quota ledger (the Finding 1 residual: a reverting postOp cannot write state), the reservation is never settled (stays Reserved until expiry + sweep, locking that quota for up to 1 h), and the only on-chain trace is the EntryPoint's `PostOpReverted` event. Validation does NOT catch it: the same op validates at 252,511 gas (< 300k) and its worst-case cost fits quota/budget, so the failure appears only at inclusion.
- **Impact:** HIGH, not CRITICAL — the floor is a MINIMUM, not a maximum: an above-floor bundler estimate passes validation verbatim (SDK clamps UP only), so an op whose bundler correctly measures ~541k+ postOp gas declares ~541k+, reserves that amount at validation, and settles. The failure needs a bundler that estimates ≤ 500k for this path, or a caller declaring exactly the floor. No sponsor funds can be overspent beyond the declared worst case by this path alone.
- **Reproducible test:** `tests/gas/GasProfilesPhase84.t.sol::test_p84_worstCase_validPath` (failed `505761 >= 500000` before the fix).
- **Remediation (applied):** floor raised 500,000 → 600,000 in one coordinated change (contract + SDK + harness + tests + docs); re-measured. 600,000 gives 59,190 gas (10.9%) headroom over the 540,810 checkpointed worst path. Floors never lowered.
- **Verification evidence:** `forge test --match-contract GasProfilesPhase84Test` — 10 passed, 0 failed; worst-case postOp log 540,810 < 600,000; full suite 536/0/2.

### 2.2 F-STREAM-1 — HIGH — OPEN (production gap; fail-closed)

- **File/line:** `contracts/GasStreamController.sol:400` (`accruedQuota` reads ONLY the stored `accruedCheckpoint`); `:333` (`checkpointStream`).
- **Finding:** the checkpoint-accrual redesign has no caller in the production flow. `checkpointStream` is permissionless — but nothing in the repo calls it: zero references in `sdk/src/*.ts`, `app/src/*.ts`, `sdk/examples/*.ts`, `contracts/GasPassPaymaster.sol`, `tests/helpers/GasPassHarness.sol` (re-verified by Sergeant 3 2026-12-07 ~20:00 Dhaka). The SDK does not checkpoint before stream-backed UserOps, the dashboard does not, and the paymaster cannot (validation is `view`-only).
- **Exploit preconditions / attack scenario:** no attacker needed — this is a functional regression, not an exploit. Any stream-linked op whose cost exceeds the base daily quota is rejected at validation (`_availableDailySpend` sees 0 stream quota); `spendFromStream` reverts `InsufficientAccruedQuota(0, amount)` for any amount; stream quota is silently invisible until a checkpoint lands.
- **Impact:** HIGH as a functional gap: the stream feature is non-functional in the default production flow (fail-closed: no overspend, no sponsor loss — the design's own staleness argument holds — but the feature does not work without a manual checkpoint step that no shipped code performs).
- **Reproducible test:** `forge test --match-test "stream|Stream"` — 61 passed / 0 failed AFTER the test-level repair (tests checkpoint explicitly); the remaining proof (a production caller) is missing.
- **Remediation (coordinator decision, NOT applied — it touches the design's completion path):** either (a) the SDK / monitor MUST call `checkpointStream` (and wait for confirmation) before submitting stream-backed UserOps and before displaying live accrual; or (b) restore live accrual in the `accruedQuota` view and accept the TIMESTAMP-in-validation trade-off the design was built to avoid (NOT recommended); or (c) have the paymaster's `postOp` materialise the checkpoint for the op's stream at settlement (execution phase, TIMESTAMP allowed) so settlement never depends on an external checkpoint. Whichever is chosen, an end-to-end test must prove a stream-linked op validates AND settles with stream quota through the SDK flow (not just with a hand-placed checkpoint in the test).
- **Verification evidence:** `tests/regression/StreamCheckpoint.t.sol` 18/18 pass; `GasStreamControllerTest` 24/24 pass; the mechanism works WHEN checkpointed. The gap is the missing caller, not the mechanism.

### 2.3 F-8.4-1 — MEDIUM — OPEN

- **File/line:** `contracts/SelfDefendingController.sol:323-332` (`checkQuota`).
- **Finding:** the defender's `checkQuota` re-checks ONLY the registry base remaining quota (`registry.getRemainingQuota(policyId, user) >= worstCaseCost`). It does not count stream accrued quota.
- **Exploit preconditions / attack scenario:** a stream-load-bearing op (base remaining < worst-case cost, stream accrued covering the gap) FAILS validation with `DefenderQuotaCheckFailed` while a defender is configured — even though the paymaster's own quota check (base + stream) passes. Proven by test failure, not inferred. Since the defender is configured in every deployment path in this repo, stream quota is effectively unusable for admission whenever base remaining alone is below the worst-case cost; the stream then only affects the settlement split. The T4 stream-cancellation test uses the daily-spend axis (no defender re-check there) to isolate the paymaster's own behaviour.
- **Impact:** MEDIUM — admission denial (liveness), not overspend. Stream-backed admission is blocked in the common case until decided.
- **Remediation (not applied):** changing the defender check would alter a security enforcement; the correct fix (defender reads the linked stream's accrued quota, or a deliberate decision that stream policies run without a defender) is a coordinator/user design decision. No check was weakened to make the tests pass — the test was re-scoped to the daily axis instead.
- **Verification evidence:** T4 test 6 (`test_t4ext_streamCancelledBetweenSimulationAndInclusion`) passes on the daily axis; the per-user-cap axis failure is documented in Sergeant 1's report §5.

### 2.4 F-EPOCH-1 — MEDIUM — OPEN (known R6 residual, now gates more)

- **File/line:** `contracts/SponsorshipReservation.sol:635-645` (`hasValidReservation`); `:588` (`reservedForExcluding`).
- **Finding:** mandatory-reservation expiry is judged by the stored hour epoch (`registry.currentHour() <= expiresEpoch`). If rollover lags, an expired reservation is still treated as valid / still excluded from free quota — bounded fail-open ≤ 1 × `maxSpendPerTx` per reservation until the `releaseExpired` sweep lands. This is the documented Phase 8.3 R6 residual; it now also gates the new mandatory-reservation mode (`_requireReservationIfMandatory` calls `hasValidReservation`), so a stale epoch can admit an op whose reservation has actually expired.
- **Preconditions:** rollover not yet landed for the current hour (anyone may call `rollover()`; it is permissionless) AND an expired reservation for the same (policy, user).
- **Impact:** MEDIUM, bounded by `maxSpendPerTx` per reservation and by the sweep.
- **Remediation:** call `rollover()` before `hasValidReservation` in the mandatory path, or judge expiry by `block.timestamp` against the reservation's stored expiry timestamp in addition to the epoch.
- **Verification evidence:** none yet — a test that expires a reservation, delays rollover, and asserts `hasValidReservation` returns false is still to be written (required for the follow-up).

### 2.5 F-8.4-2 — LOW — FIXED

- **File/line:** `sdk/src/client.ts` (`getReservationClient` null cache).
- **Finding:** the SDK cached a `null` (no-layer) reservation-client result forever, so after an owner re-wired the reservation layer (`setReservation`), an existing `GasPass` instance kept refusing pre-reservation.
- **Remediation (applied):** only a resolved client is cached; a null result is re-read on the next call.
- **Verification evidence:** regression-covered by the unwire → rewire → execute SDK test in `sdk/test/mandatory-reservation.test.ts` (7/7 pass).

### 2.6 F-SDK-SYNC — LOW — FIXED

- **File/line:** `sdk/examples/local-deploy.ts` (fixture); `contracts/SponsorshipPolicy.sol` (struct change).
- **Finding:** the new `requiresReservation` struct field broke the SDK: the local-deploy fixture built a policy object without the new bool, so viem threw `Invalid boolean value: "undefined"` when encoding `createPolicy` args, failing all 4 anvil suites (76 passed / 44 skipped at the time).
- **Remediation (applied):** `requiresReservation: false` added to the fixture (local deployment does not use mandatory reservation). One-field fixture addition, not a contract change.
- **Verification evidence:** SDK vitest 127/127 (9 files) at final count; `tsc --noEmit` clean.

### 2.7 F-SDK-RES-1 — LOW — PARTIALLY CLOSED (coordinator correction of Sergeant 3's snapshot)

- **Finding (Sergeant 3, written before Sergeant 1's SDK work landed):** "SDK / dashboard unaware of mandatory reservation — zero references to `ReservationRequired` or `requiresReservation` in `sdk/src/*.ts` or `app/src/*.ts` outside generated ABIs."
- **Coordinator verification against the final tree:** the SDK side is CLOSED — `sdk/src/client.ts` (`assertReservationOptOutAllowed`, `ReservationRequiredError`), `sdk/src/errors.ts` (`RESERVATION_REQUIRED` code, decode mapping), `sdk/src/types.ts` (`Policy.requiresReservation`), `sdk/src/inspection.ts` (`toPolicy` mapping), `sdk/src/index.ts` (export). `GasPass.execute()` pre-checks and throws before building/submitting; `evaluateSponsorship` remains advisory-only by design (it has no `userOpHash`).
- **Still OPEN (dashboard side):** the dashboard rejection mapping (`app/src/rejections.ts`) has no `ReservationRequired` entry — it surfaces as `UNKNOWN_ERROR` with `revertName` preserved, the same pattern as other unmapped errors. Contract enforces correctly, so this is UX/advisory only.
- **Remediation:** dashboard should map the revert name; SDK `execute()` already pre-checks (done).

### 2.8 F-DEF-1 — LOW — OPEN

- **File/line:** `contracts/SelfDefendingController.sol:325` (`recordFailure`); `:303` (`recordAttempt`).
- **Finding:** `recordFailure` is never called in the production flow; the defender's failure-rate metric is blind. `recordAttempt` is called only from `postOp`, so the attempt ledger counts executed ops, not validation attempts. The defender header previously instructed the paymaster to call both on EVERY validation — unimplementable because validation is `view`-only and a failed validation rolls back all state changes. The header and both NatSpecs were corrected in this phase (comment-only) to state the truth; the paymaster header decision 6 already documented it honestly. `getFailureRate` therefore always reads 0 in production unless an admin records failures manually.
- **Impact:** LOW — any monitor or auto-trip wired to failure rate sees nothing; simulation floods are visible only off-chain in bundler logs.
- **Remediation:** do not wire an auto-trip to `getFailureRate` until a failure feed exists (off-chain bundler-log monitor, or a postOp-recorded failure ledger for included-but-reverted ops).

### 2.9 F-GUARD-1 — LOW — OPEN

- **File/line:** `contracts/GasPassPaymaster.sol:735,740` (`pause` / `unpause`).
- **Finding:** both are `onlyOwnerOrGuardian`, so a compromised guardian can undo an owner-placed pause. Inconsistent with the defender, where `unpauseAll` and breaker reset are admin-only ("a guardian cannot unpause its own trip"). Owner can re-pause and revoke the guardian via `setGuardian` (owner-only), so impact is bounded by owner reaction time.
- **Remediation:** make `unpause()` owner-only (`onlyOwner`), keep `pause()` guardian-callable.

### 2.10 F-OWN-1 — LOW — OPEN

- **File/line:** `contracts/GasPassPaymaster.sol`, `contracts/GasStreamController.sol`, `contracts/SponsorshipReservation.sol` (OpenZeppelin `Ownable`).
- **Finding:** one-step ownership transfer (1-step `transferOwnership`, no `Ownable2Step`); a typo'd transfer bricks admin control with no accept step. Registry/NFT/defender/trust use AccessControl instead.
- **Remediation:** migrate the three `Ownable` contracts to `Ownable2Step` (accept step), or at minimum add a `transferOwnership` guard requiring the new owner to be a known address. No test change needed beyond the accept flow.

### 2.11 F-RES-GRIEF-1 — LOW — OPEN, bounded

- **File/line:** `contracts/SponsorshipReservation.sol` (`reserve` / `release`).
- **Finding:** a granted reserver can reserve against a user's free quota, locking it ≤ 1 h, but the user can self-release via `release()` (reserver-or-own-user) and the sweep exists; quota is per-(policy,user) so one user cannot lock another's quota. Bounded by `maxSpendPerTx` per reservation and 1 h.
- **Remediation:** none proposed beyond the existing self-release + sweep.

### 2.12 INFORMATIONAL

- **F-CTX-1 — `_decodeContext` fallthrough — ACCEPTED (2026-12-07 follow-up).** Any context length other than 160/128 falls through to the 96-byte decode. The open question is now CLOSED empirically: a scratch Foundry test (run 2026-12-07, then kept permanently as `tests/regression/ContextDecodeFallthrough.t.sol`, 2/2 pass) proves `abi.decode` IGNORES trailing bytes on over-long input (a 200-byte input decodes its first 96 bytes correctly) and REVERTS on too-short input (< 96 bytes, fail-closed). The fallthrough is therefore deterministic, not undefined: a longer-than-known context yields the correct (policyId, user, userOpHash) — prefix-identical across all three formats — the stream comes from the `streamOf` mapping, and the R-1 cancelled-stream guard + `settled` mark still apply, so no new spending authority is created. Reachability stays as before: the EntryPoint is the only `postOp` caller and echoes validation's exact 160-byte return, so a foreign length implies a context this paymaster's validation did not produce. No code change.
- **F-BATCH-1 — unbounded batch in `_extractCalls` — ACCEPTED (2026-12-07 follow-up).** Batch length is attacker-controlled (the user sponsoring their own op); validation gas grows linearly per call with fail-fast revert on the first empty inner call. The bound is the op's DECLARED verification gas limit, not `maxGasPerTx` (correction to the original note: `_extractCalls` runs at check 6, before the check-7 gas bound): exceeding the declared verification limit reverts AA36 before execution, and sponsor exposure per op is capped by the declared limits check 7 enforces regardless of batch length. A malicious batch can therefore only burn its own prefund / fail its own validation, never inflate sponsor exposure beyond the declared limits. No code change.
- **F-SDK-EST-1 — no client-side cap check before signing — FIXED (2026-12-07 follow-up).** `buildUnsignedUserOp` (`sdk/src/userOp.ts`, step 4b, new `assertWithinPolicyCaps`) now reads the stored policy via `getPolicy` and rejects BEFORE the hash is computed — so before signing and before any pre-reservation commits quota — when total declared gas exceeds `maxGasPerTx` (`GasBoundExceededError`) or worst-case cost exceeds `maxSpendPerTx` (`MaxSpendPerTxExceededError`, 0 = unlimited, mirroring the paymaster's `_checkSpending` and the advisory `evaluateSponsorship` checks). A policy-read failure throws (fail-closed). Per-component caps are still enforced only at validation (out of scope for this finding). The contract remains the enforcement point; this is defence-in-depth that surfaces the failure early instead of after a wasted reservation. Regression tests: `sdk/test/userop.test.ts` "pre-sign policy-cap check (F-SDK-EST-1)", 6 new tests (over-cap gas, over-cap spend, exact-boundary pass, explicit limits without bundler, read-failure fail-closed, direct helper unit test), all passing; full SDK suite 133/133.
- **F-T2-1 — validation-path TIMESTAMP residue — ACCEPTED (2026-12-07 follow-up).** The only TIMESTAMP validation can execute is the legacy R1 `validUntil` computation (`GasPassPaymaster.sol:1400`, `validUntil = block.timestamp + validityWindow`) — classified, expected, covered by the T2 scan (35 occurrences, all classified, bytecode counts match). It disappears only when the owner flips `legacyPaymasterDataAllowed` (on-chain transaction, prohibited in this phase) and the SDK never emits 84-byte data, so no new 84-byte op can be created from this codebase. No code change in this pass; the flag flip remains an owner decision after deploy (see OPEN_BLOCKERS §6).

## 3. Audit method

Static review of the 8 contracts and the SDK surface listed in the header, plus dynamic evidence from the test suites (mandatory-reservation fail-on-old-code 12/19; checkpoint fail-on-old-code 3-probe; T4 inclusion tests through canonical EntryPoint bytecode; gas re-measurement; T2 scan; ABI determinism). No fuzzing beyond the Foundry fuzz suites (1000 runs in the full regression; 256-run checkpoint fuzz suites). No live-network testing. No formal verification.

## 4. What this audit does NOT claim

- ERC-7562 safe-mode compliance is NOT claimed (T13 live tracer verdict BLOCKED).
- No claim that the legacy 84-byte path is safe-mode compliant (it executes TIMESTAMP in validation while the flag is true).
- No claim that stream-backed sponsorship works end to end in production (F-STREAM-1 — no production checkpoint caller).
- No claim about live Atlantic behaviour — all evidence is local.
