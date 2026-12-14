# Phase 8.5.1 — Fix Report (Phase 8.5 Remediation)

**Project:** Pharos GasPass (Pharos Atlantic Testnet only, chain ID 688689)
**Date:** 2026-12-07
**Parent audit:** Phase 8.5 independent security review, verdict **FAIL** (2 Critical, 1 High, 3 Medium, 12 Low, 8 Informational)
**Base commit:** `f630834` (Phase 8.5 audit)
**This commit:** (filled in after commit — see footer)
**Mode:** strictly local implementation, testing and code review. No deployment, no broadcast, no wallet, no private key, no PHRS, no Mainnet, no unsafe bundler mode. The Phase 8.5 audit reports were NOT modified (they are evidence).

## Executive summary

All Phase 8.5 findings are addressed. **Both Criticals and the High are FIXED AND VERIFIED** with regression tests driven through the real canonical EntryPoint v0.7.0 bytecode. The three Mediums are FIXED AND VERIFIED. Of the twelve Lows, eight are fixed and four are explicitly accepted with recorded reasons. All eight Informationals are fixed or accepted. Full regression run by the coordinator on the final quiesced tree: **forge 601 passed, 0 failed, 2 skipped (fuzz 1000); SDK 142/142; dashboard typecheck + build clean**.

**Ready for the fresh independent re-audit.** A fix pass by the implementation team alone is not sufficient — the Criticals must be re-proven closed by an independent audit, per the verdict's condition 6. This report does not claim a PASS verdict.

---

## 1. Critical findings

### 8.5-CRIT-1 — `validUntil = 0` bypasses EVERY expiry clamp — FIXED AND VERIFIED

- **Root cause (audit):** the clamps in `_packValidationData` only move `validUntil` downward, so `callerValidUntil = 0` defeats every expiry comparison and the EntryPoint treats 0 as "no expiry".
- **Fix:** `contracts/GasPassPaymaster.sol:1448`, in `_parseUserOp` (`:1405`), non-legacy (116-byte) branch after `abi.decode`:
  ```solidity
  if (parsed.callerValidUntil == 0) revert InvalidPaymasterData();
  ```
  Comment documents the bypass and why 0-as-`now + window` is forbidden (would reintroduce TIMESTAMP on the new path). NatSpec updated. **Legacy 84-byte path unaffected** — `callerValidUntil` is 0 by construction and unused there; anchor is `block.timestamp + validityWindow` (proven by the control test).
- **Regression tests:** `tests/integration/EntryPointInclusion.t.sol`, 7 tests, all through the real etched EntryPoint v0.7.0 `handleOps`, each expecting `FailedOpWithRevert(0, "AA33 reverted", InvalidPaymasterData())`:
  - `test_crit1_validUntilZero_policyExpiry_rejectedAA33` (:732)
  - `test_crit1_validUntilZero_authExpiry_rejectedAA33` (:745)
  - `test_crit1_validUntilZero_tokenExpiry_rejectedAA33` (:758)
  - `test_crit1_validUntilZero_streamEnd_rejectedAA33` (:774)
  - `test_crit1_validUntilZero_reservationExpiry_rejectedAA33` (:794)
  - `test_crit1_validUntilZero_noExpiry_rejectedAA33` (:822, unconditional rejection control)
  - `test_crit1_legacyPath_unaffected_executes` (:837, new `_buildOpLegacy` helper :849)
  - **Fail-on-old-code proven:** with only the fix line commented out, all 6 rejection tests failed (zero-anchor ops executed); restored byte-identical (`cmp` verified).
- **Coordinator verification:** `forge test --match-test "test_crit1"` → **7 passed, 0 failed** (run by coordinator on the final tree).

### 8.5-CRIT-2 — Anyone can self-create a policy and drain the shared deposit — FIXED AND VERIFIED

- **Root cause (audit):** `createPolicy` permitted `msg.sender == policy.sponsor` with no admin gate, no funding/escrow, and no paymaster consent check; the paymaster accepted any ACTIVE policy bound to it.
- **Fix — defence in depth (all three verdict options except escrow, see below):**
  - **(a) `createPolicy` → `DEFAULT_ADMIN_ROLE` only — IMPLEMENTED.** `contracts/GasPassRegistry.sol:342–344`: the `msg.sender == policy.sponsor` branch is gone; a non-admin reverts `NotAdmin`. Chose `DEFAULT_ADMIN_ROLE` over a new allowlisted-sponsor role because it fits the existing role architecture (the registry header explicitly states there is intentionally no separate `SPONSOR_ROLE`). Trade-off: sponsors can't self-onboard; creation is an admin action. Sponsors still manage their own policies afterwards (activate/pause/revoke/update/authorize unchanged, sponsor-or-admin).
  - **(b) Per-policy escrow — DOCUMENTED AS FOLLOW-UP, NOT IMPLEMENTED.** It would require inventing a new funding model (the EntryPoint deposit is per-paymaster, not per-policy; a per-policy escrow is a second collateral pool needing new debit/reconcile logic at validation + settlement). Design options A (escrow contract), B (one paymaster per policy), C (implemented defence is sufficient) are recorded in `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b).
  - **(c) Paymaster-side policy allowlist, default DENY — IMPLEMENTED.** `contracts/GasPassPaymaster.sol`: `allowedPolicies` mapping `:575`; `PolicyAllowlistUpdated` event `:659`; `PolicyNotAllowlisted` error `:687`; owner-only `setPolicyAllowed` `:873` (allowlisting requires the policy to exist AND be bound to this paymaster — fail-closed against typos; removal needs no check); enforcement in `_checkPolicyAndAuthorization` `:1491`; advisory mirror in `evaluateSponsorship` `:1141`; header decision 13 `:353`. Either gate alone closes the attack chain; both together are defence in depth (holds even if an admin is tricked into creating an attacker-sponsored policy, and for pre-existing policies — DENIED until explicitly allowlisted).
  - **Defender backstop — enabled via deployment-time configuration, NOT constructor defaults** (documented choice: values must derive from the deployment's own funding — cap = funded deposit, window = 3600 s, threshold = cap/window; a hard-coded default would be meaningless or bricking). `scripts/ConfigureGasPass.s.sol`: new `GASPASS_SPEND_RATE_WINDOW` support (previously the rate trip was unwirable — no window meant `evaluateAndTrip()` could never fire), loud warnings for each unset value, and a `GASPASS_ALLOWLIST_POLICY=1` step with post-check. Runbook Step 2 + Appendix C and `ARCHITECTURE.md` §3.1/§3.4/§5-row-11 document all of this as required deployment steps, including the monitor's `evaluateAndTrip()` duty.
  - **Also:** harness helpers now allowlist (with a binding guard — a first unconditional version broke `ReservationGasTest.setUp`, which creates a policy bound to a second paymaster; fixed with the guard + `paymaster2.setPolicyAllowed` in that setUp); `sdk/src/errors.ts` gains a `PolicyNotAllowlisted` → `POLICY_INACTIVE` entry; ABIs regenerated (4 generators ×2, md5 OK ×4).
- **Regression tests:** new `tests/regression/PolicyAllowlist.t.sol`, **10 tests**, all through the REAL etched EntryPoint v0.7.0 bytecode, deposit read from the real EntryPoint:
  1. `test_crit2_nonAdminCannotCreatePolicy` — attacker self-create reverts `NotAdmin`
  2. `test_crit2_sponsorCannotSelfCreatePolicy` — non-admin sponsor also cannot self-create
  3. `test_crit2_adminCanCreatePolicyForAnySponsor` — positive control
  4. `test_crit2_attackerSponsorActivateAuthorizeCannotSpend` — attacker-sponsored policy, activated + self-authorized, still cannot spend (`PolicyNotAllowlisted`, real `handleOps` rejects, deposit unchanged)
  5. `test_crit2_nonAdminCannotActivateOrAuthorizeVictimPolicy`
  6. `test_crit2_allowlistedPolicyWorksEndToEnd` — real `handleOps`: target called, spend recorded, deposit charged
  7. `test_crit2_nonAllowlistedActivePolicyRejected` — ACTIVE policy rejected at validation + inclusion; `evaluateSponsorship` agrees; removal takes effect
  8. `test_crit2_setPolicyAllowedIsOwnerOnlyAndBindingChecked` — owner-only, unknown-id and wrong-paymaster reverts, safe removal
  9. `test_crit2_globalSpendCapBindsCumulatively` — cap binds against the registry's cumulative total
  10. `test_crit2_spendRateThresholdTripsBreaker` — one settled op → `evaluateAndTrip()` latches the breaker → next validation reverts `DefenderHalted`
  - One pre-existing test was replaced as an intended behaviour change (same precedent as F-GUARD-1): `test_createPolicy_sponsorMayCreateOwnPolicy` → `test_createPolicy_sponsorMayNotCreateOwnPolicy` + admin positive control.
  - Fail-on-old-code established by construction: on old code the tests can't pass — creation accepted a self-named sponsor, and the test file doesn't even compile against the old paymaster (no `allowedPolicies`/`setPolicyAllowed`/`PolicyNotAllowlisted`).
- **Coordinator verification:** `forge test --match-contract PolicyAllowlistTest` → **10 passed, 0 failed** (run by coordinator on the final tree).
- **Open follow-up (not a blocker for re-audit, recorded):** dashboard mapping for `PolicyNotAllowlisted` — currently renders as `UNKNOWN_ERROR` with the revert name preserved (verified by coordinator: present in `sdk/src/errors.ts:486` and `app/src/abis.generated.ts:3311`, absent from `app/src/rejections.ts`). Needs a dashboard mapping in a follow-up.

---

## 2. High finding

### 8.5-HIGH-1 — PostOp gas floor headroom inadequate (4.9%) — FIXED AND VERIFIED

- **Fix:** `POST_OP_GAS_FLOOR` raised **600,000 → 650,000** in ONE coordinated change. `contracts/GasPassPaymaster.sol:471`; `tests/helpers/GasPassHarness.sol:303`; `sdk/src/config.ts:74` (`PAYMASTER_POST_OP_GAS_FLOOR = 650_000n`, plus `config.ts:338` stale line ref corrected to `:471`); `sdk/examples/local-deploy.ts:458`; `sdk/test/userop.test.ts` (floor expectations → 650,000n); `sdk/README.md:91,295`; `app/src/rejections.ts:164`; `app/src/policyOptimizer/engine.ts:39,371`; `docs/ARCHITECTURE.md:674`; `docs/GAS_REPORT.md` §§1, 6, 11, 12 + new §12.5. **No floor ever lowered.**
- **New coverage:** `tests/gas/GasProfilesPhase84.t.sol` (13 tests, all pass): (11) `test_p84_postOp_worstCase_revokeTripwire_opReverted` (:288) — **565,984 gas**; (12) `test_p84_postOp_worstCase_settleRevert` (:326) — **477,488 gas**.
- **Gas re-measurement (coordinator-verified on the final tree, `forge test --match-contract GasProfilesPhase84Test -vv`):**

  | Profile | Gas | Headroom vs 650,000 |
  |---|---|---|
  | Validate worst-case valid | 263,370 | floor 300,000, 1.14× |
  | PostOp success base | 383,950 | — |
  | PostOp worst-case valid | 560,325 | 89,675 (16.0%) |
  | **PostOp worst-case `opReverted` (binding)** | **590,104** | **59,896 (10.1%)** |
  | PostOp tripwire + `opReverted` | 565,984 | 84,016 (14.8%) |
  | PostOp settle-revert | 477,488 | 172,512 (36.1%) |

  Worst case grew +19,387 during the pass from the other sergeants' work (LOW-4/LOW-6 bookkeeping in `settle()`, LOW-10 call in `postOp`, CRIT-2 allowlist read) — not from the floor change itself.
- **Margin note (coordinator decision recorded):** 10.1% clears the ≥10% bar only just. A 700,000 floor would restore ~18.6% headroom. The verdict specified 650,000, so 650,000 was kept; the 700k option is recorded here for the re-audit to weigh. The floor was never lowered.
- **Fallout fixes (all re-derivations from 650k, no assertion weakened):** 3-op tests re-sized 0.003 → 0.0035 cap/budget with 0.00059 remaining (`AttackArena` attack1/attack8, `GasPassPaymaster` quotaDrains); stream-split 0.1506/0.2506 → 0.15065/0.25065; `GasPassIntegration` 0.00184 → 0.00194 (×2); `RemediationPostOpGas` boundary op now declares 649,999; `WrongPaymasterBound` test rewritten with raw registry calls (CRIT-2 harness fallout, per the harness's own documented pattern).

---

## 3. Medium findings — all FIXED AND VERIFIED

### 8.5-MED-1 — ERC-7562 safe-mode compliance NOT established — FIXED AND VERIFIED (code + runbook)
- `contracts/GasPassPaymaster.sol:481,486` — `addStake` enforces on-chain floors `MIN_STAKE_WEI = 0.1 ether`, `MIN_UNSTAKE_DELAY_SEC = 3600`, new errors `StakeBelowMinimum` / `UnstakeDelayBelowMinimum`.
- `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` §8.1/§8.2 — recommended values (≥1 PHRS / ≥24 h), `getDepositInfo` verification before first UserOp, and the legacy-flag flip plan (dedicated owner tx `setLegacyPaymasterDataAllowed(false)` after the 116-byte migration is confirmed; verify `false` + legacy op reverts `InvalidPaymasterData`).
- **Residual (not claimed as done):** the floor is necessary, not sufficient — **T13 live tracer verdict is still BLOCKED** (needs Debug-API endpoint + testnet wallet + PHRS) before safe-mode compliance can be claimed.
- Tests (`Phase85Sergeant3Test`, 3/3): below-minimum value reverts `StakeBelowMinimum(0.05 ether, 0.1 ether)`; below-minimum delay reverts `UnstakeDelayBelowMinimum(3599, 3600)`; at-floor stake succeeds, visible via `getDepositInfo`.

### 8.5-MED-2 — Defender/registry liveness single point of failure — FIXED AND VERIFIED
- `contracts/GasPassPaymaster.sol` — defender reads on the validation path are fail-closed try/catch matching the advisory pattern: check 1 (`isPaused`/`isCircuitBreakerTripped` → `DefenderHalted`), `_checkSpending` (`checkQuota` → `DefenderQuotaCheckFailed`, `checkGlobalCaps` → `GlobalCapExceeded`), `_withinRateLimits` (failure → `false`). Each has a preceding `address(defender).code.length == 0` guard (a high-level call to a codeless address is NOT caught by try/catch — solc emits the extcodesize check outside the try region; header decision 9).
- Registry reads deliberately NOT wrapped (a reverting registry already fails validation closed); residual SPOF documented in new header decision 14 + runbook §8.3 (pin defender/registry addresses + codehashes in the deployment record, verify in VerifyDeployment, dry-run probe before rotation).
- Tests (`Phase85Sergeant3Test`, 6/6): reverting defender → `DefenderHalted`; codeless defender `0xE0A` → `DefenderHalted`; selective mock quota/caps/rate reverts → `DefenderQuotaCheckFailed` / `GlobalCapExceeded(WORST)` / `RateLimited`; healthy-mock control validates.

### 8.5-MED-3 — Rotated-out registry keeps spender rights — FIXED AND VERIFIED
- `contracts/GasStreamController.sol` — `setRegistry` now revokes the old registry's `authorizedSpenders` entry in the same transaction (emits `SpenderUpdated(old, false)`), unless old is zero or equals the new registry. NatSpec updated.
- Tests (`Phase85Sergeant3Test`, 2/2): rotation revokes old registry — old `spendFromStream` reverts `CallerNotRegistry`, new registry spends; re-setting the same registry keeps authorization.

---

## 4. Low findings — 8 fixed, 4 accepted with recorded reasons

All in `tests/regression/Phase85Sergeant3.t.sol` (23 tests total, 23/23 pass — coordinator-verified) and `sdk/test/phase85-sergeant3.test.ts` (6 tests).

| ID | Status | Fix (files) | Tests |
|---|---|---|---|
| LOW-1 receipt-timeout wrong code | FIXED AND VERIFIED | `sdk/src/bundler.ts` — `waitForUserOperationReceipt` now throws `UserOpTimeoutError` (`USEROP_RECEIPT_TIMEOUT`) instead of `BundlerError`; message preserved verbatim; `execute()` does not mark the reservation failed on timeout. | 2/2 (fake bundler returning `null` receipt → `UserOpTimeoutError`; `decodeSponsorshipError` passes it through unchanged) |
| LOW-2 `getQuota` stream-read failure suppressed | FIXED AND VERIFIED | `sdk/src/types.ts` — `Quota` gains required field `streamReadFailed: boolean`; `sdk/src/inspection.ts` — `getQuota` sets it `true` on stream-inspect failure (amount still fail-closed 0, flags stay false = unknown). Dashboard `liveAdapter.getQuota` already throws (no swallow). | 2/2 + assertion added to existing `getQuota` test |
| LOW-3 reservation client cache never re-validates | FIXED AND VERIFIED | `sdk/src/client.ts` — cached client stored with resolved address; `getReservationClient()` re-reads `paymaster.reservation()` on EVERY call, returns cached client only when it still matches live wiring (rebuild on re-wire, `null` on unwire; null results still deliberately not cached). New public `invalidateReservationClient()`. | 1/1 (re-wire → fresh instance; unwire → `null`; invalidate → fresh resolve) |
| LOW-4 F-RES-GRIEF-1 bound per-reservation, victim's full quota lockable | FIXED AND VERIFIED | `contracts/SponsorshipReservation.sol:284` — new constant `MAX_LIVE_RESERVATIONS_PER_USER = 10`; new state `_reservedByPolicy` + `_liveReservationCount`; new views `reservedByPolicy` / `liveReservationCount`; new `releaseAll(bytes32[])` (victim frees all live reservations in one tx; foreign/unknown hash reverts the whole call). New errors `TooManyLiveReservations`, `InsufficientBudgetForReservation`, `InsufficientDailySpendForReservation`, `ReservationStreamMismatch`. Aggregates maintained on all terminal transitions. Contract header TRUST MODEL corrected; runbook §8.7 records the corrected bound. **Side effect:** cold first `reserve()` rose 276,391 → 365,409 gas; `tests/gas/ReservationGas.t.sol` bound raised 300k → 400k with a comment recording the cause — a "stays reasonable" guard, not a security floor. | 3/3 (11th live reservation reverts `TooManyLiveReservations(policyId, user, 10)`; `releaseAll` frees 3 locks in one victim tx; foreign/unknown hash rejected) |
| LOW-5 `reserve()` arbitrary `streamId` | FIXED AND VERIFIED | `contracts/SponsorshipReservation.sol` — `reserve()` calls `_checkStreamOwnership`: named stream must equal the paymaster's `streamOf(policyId, user)` link; skipped only if paymaster is zero/codeless; unreadable wired paymaster fails closed (`ReservationStreamNotConfigured`). | 2/2 (foreign live stream → `ReservationStreamMismatch`; base-only reserve while stream linked → `ReservationStreamMismatch(0, linked)`). Existing `test_reserve_unknownStreamReverts` updated to expect `ReservationStreamMismatch` (ownership check runs first, more specific). |
| LOW-6 `reserve()` no budget/daily check | FIXED AND VERIFIED | `contracts/SponsorshipReservation.sol` — `reserve()` calls `_checkBudgetAndDaily`: budget check subtracts `_reservedByPolicy`; daily check subtracts the user's own committed reservations. | 3/3 (budget, cross-user budget aggregate, daily). `CrossFeature.t.sol` S3/S5 rewritten for the intended behaviour change (reserve above daily limit now reverts at reserve time; the old "bucket rollover rescues the op" rationale is superseded — buckets are stored epochs advanced only by explicit `rollover()`). |
| LOW-7 `_reservationExpiry` fail-open degradation | FIXED AND VERIFIED | `contracts/GasPassPaymaster.sol:752,1784` — `_reservationExpiry(bytes32 userOpHash)` now reverts `ReservationExpiryReadFailed(userOpHash)` on a failed/unimplemented read instead of returning 0. Only ever called for mandatory-reservation policies (non-mandatory ops pass literal 0). | 2/2 (mandatory policy + partial reservation mock lacking `reservationExpiry` → `ReservationExpiryReadFailed(hash)`; non-mandatory control still validates) |
| LOW-8 split postOp settlement | ACCEPTED as residual, documented | No on-chain repair path for an unrecorded base portion (re-recording would double-count tx counts). Documented in paymaster header decision 11(c) + runbook §8.4: monitoring must reconcile the deposit against `SpendSettled` + `SpendRecordFailed` + `StreamDailySpendRecordFailed` + `PostOpReverted`; loud event + off-chain reconciliation. Stream **pause** between validation and inclusion documented as a second trigger for the double-revert unrecorded-spend residual alongside cancellation (pause is owner-only, not attacker-reachable). | n/a (accepted residual; loud-event path covered by existing settlement tests) |
| LOW-9 cross-product allowlist | ACCEPTED as documented design choice | Cross-product allowlist stays (any allowed selector usable on any allowed target); per-(target,selector) pairs would be a breaking policy-struct change. Sponsor warning added in `docs/ARCHITECTURE.md` (the "paired" wording there was wrong — corrected to cross-product), runbook §8.5, and paymaster `_isAllowed` NatSpec. | n/a (documentation; no behaviour change) |
| LOW-10 stream spend outside daily ledger | FIXED AND VERIFIED | `contracts/GasPassRegistry.sol:95,794` — new `recordStreamDailySpend(policyId, user, amount)` on `IGasPassRegistry` + implementation (paymaster-only gate, increments only the stored-day `_dailySpent` bucket; new event `StreamDailySpendRecorded`). Paymaster `postOp` calls it (best-effort try/catch) when `streamPortion > 0`, with new loud event `StreamDailySpendRecordFailed` on failure. `_availableDailySpend` now returns `registry.getRemainingDailySpend` alone (no longer adds stream accrued — adding it would double-count now that settlement consumes the daily ledger). Header decision 5 updated. SDK mirrors fixed: `sdk/src/inspection.ts:1396` `dailyAvailable` is now `quota.dailySpendRemaining` alone; `sdk/src/types.ts` Quota doc updated. **Gas note:** one extra external call per stream-settled op — postOp worst-case is now 590,104 gas, still under the 650k floor; the floor dependency is noted in the code comment. | 2/2 (stream-settled op records full `SETTLED` in daily ledger while base records 0; second stream op blocked by daily limit). Consequential test updates (intended behaviour changes, not weakenings): `StreamCheckpoint.t.sol` stale test rewritten (daily ledger now bounds TOTAL spend, so a checkpoint no longer rescues a daily-limit shortfall — that was the bypass); `test_checkpoint_postOpSettlementUsesCheckpoint` expected base remainder corrected `0.00018 → 0.00013 ether`; `EntryPointInclusion.t.sol` T4ext test moved from the daily axis to the per-user-cap axis. All pass. |
| LOW-11 legacy context fallback | ACCEPTED / documented, closes with the flip | Legacy `_decodeContext` fallback (96-byte contexts settle against current `streamOf`, 128-byte fallback substitutes the floor) is bounded to pre-upgrade ops within the validity window (≤15 min) and closes with the legacy-flag flip — documented in runbook §8.2 flip plan. | n/a (accepted; flip is a deployment-time step) |
| LOW-12 entitlement-token admin surface | ACCEPTED with reason | `setEntitlementToken` keeps accepting `address(0)` (deliberate fail-closed unwire escape hatch) and arbitrary token code — the read path fails closed and is pinned by existing tests; adding a code check would break pinned behaviour and remove the unwire path. `setTokenExpiry` keeps accepting any timestamp — a past expiry is a deliberate immediate expiry, pinned by existing expired-token tests. Instead, a deployment checklist step is in runbook §8.6: verify the token is the deployed GasPassNFT address + codehash before wiring; never wire an unverified token. | n/a (accepted; existing pinned tests unchanged and green) |

---

## 5. Informational findings — all fixed or accepted

| ID | Status | Change |
|---|---|---|
| INFO-1 README missing `RESERVATION_ERROR` row | FIXED | `sdk/README.md` — added the row (default code of `ReservationError`, revert name in `revertName`, args in `details`). `sdk/src/errors.ts` — ERROR_MAP entries for the 7 new contract errors (`ReservationStreamMismatch` → `RESERVATION_ERROR`; `InsufficientBudgetForReservation` → `SPONSOR_BUDGET_EXHAUSTED`; `InsufficientDailySpendForReservation` → `DAILY_SPEND_EXCEEDED`; `TooManyLiveReservations` / `ReservationExpiryReadFailed` → `RESERVATION_ERROR`; `StakeBelowMinimum` / `UnstakeDelayBelowMinimum` → `CONFIGURATION_ERROR`). Existing `errors.test.ts` (22 tests) green within the 142/142 suite. |
| INFO-2 dashboard missing `ZeroAddress` mapping | FIXED | `app/src/rejections-reconciliation.ts` — `VALIDATION_ERROR: ['ZeroUser']` → `['ZeroUser', 'ZeroAddress']`; reconciliation note updated ("42 names" → "43 names"; "13 SDK-mapped names the dashboard does not list" → "12"). `test:rejections` 7/7 pass. |
| INFO-3 README stale `FailedOp` claim | FIXED | `sdk/README.md` — corrected: `FailedOp`/`FailedOpWithRevert` ARE in viem's `entryPoint07Abi` and in the generated ABIs; `errors.ts` composes `sponsorshipErrorAbi` from generated ABIs + viem EntryPoint errors — no hardcoded fragment. |
| INFO-4 dashboard `available` per-user view | FIXED | `app/src/adapter.ts` — `Budget.available` doc now states per-user only; `app/src/screens/Overview.tsx:117` — label "Available budget" → "Available to queried user" with clarifying sub-text. |
| INFO-5 checkpoint ordering inefficiency | FIXED (partial; remainder documented) | `sdk/src/client.ts` `execute()` — reservation client resolution + `assertReservationOptOutAllowed()` now run **before** `checkpointStream()` (a doomed op under a mandatory policy used to pay for a checkpoint tx first, then throw). Pre-sign cap check stays after checkpointing (moving it would break checkpoint-before-reservation ordering) — documented as accepted inefficiency in the code comment. New SDK test: mandatory policy + linked stream + `execute({ reserve: false })` throws `ReservationRequiredError` with the user EOA nonce unchanged. 1/1 pass. |
| INFO-6 `_reservationExpiry` 0-return | CLOSED by the LOW-7 fix | The pre-fix 0-on-failed-read degradation is gone on every reachable path. Covered by the LOW-7 regression tests. |
| INFO-7 stream-pause residual | Documented | Stream pause between validation and inclusion documented as a second trigger for the double-revert unrecorded-spend residual (paymaster header decision 11(c) + runbook §8.4). |
| INFO-8 accepted prior findings | ACCEPTED | Prior findings (F-CTX-1, F-BATCH-1, AccessControl immediate grants) stand; no change. |

---

## 6. Full regression — run by the coordinator on the final quiesced tree

All commands run in `~/workspace/pharos-gaspass` (forge 1.10.1, `PATH="$HOME/.foundry/bin:$PATH"`). No test was skipped, weakened, deleted, or excluded to pass.

| Check | Command | Result |
|---|---|---|
| Forge build | `forge build` | **exit 0** (pre-existing `vm.warp` lint warnings only) |
| Full Foundry suite, fuzz 1000 | `forge test --fuzz-runs 1000` | **601 passed, 0 failed, 2 skipped (603 total), 34 suites, exit 0** (baseline 558/0/2; +43 tests) |
| Targeted: CRIT-1 | `forge test --match-test "test_crit1"` | **7 passed, 0 failed** |
| Targeted: CRIT-2 allowlist | `forge test --match-contract PolicyAllowlistTest` | **10 passed, 0 failed** |
| Targeted: Sergeant 3 regressions | `forge test --match-contract Phase85Sergeant3Test` | **23 passed, 0 failed** |
| Gas profiles | `forge test --match-contract GasProfilesPhase84Test -vv` | 13/13 pass; worst opReverted **590,104** (see §2) |
| Invariants / Attack Arena / Adversarial | included in the 601 | 9/9 invariants, 10/10 Attack Arena, 17/17 adversarial (per sergeant runs; full suite green) |
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | **exit 0** |
| SDK Vitest | `cd sdk && npx vitest run` | **142 passed, 0 failed, 11 files, exit 0** (baseline 136; +6) |
| Dashboard typecheck | `cd app && npm run typecheck` | **exit 0** |
| Dashboard production build | `cd app && npm run build` | **exit 0** (chunk-size warning only, pre-existing) |
| Dashboard tests | `npm run test:rejections` / `npm run test:optimizer` | **7/7 / 19/19** |
| ABI reconciliation | 4 generators run twice + `md5sum -c` | **OK ×4, byte-identical** (coordinator re-ran on the final tree; paymaster was last modified after the sergeants' regen) |
| TIMESTAMP bytecode scan | `python3 scripts/erc7562_timestamp_scan.py` | **exit 0** — 35 occurrences, all classified; validation-path residue only legacy R1 (`GasPassPaymaster.sol:1715`) |
| Secret scan | grep key/mnemonic patterns + `.env` search | **clean** — only anvil's public well-known test keys (documented local-only in `sdk/examples/local-deploy.ts`); no `.env` file |
| Git working-tree audit | `git status` | 52 modified files + 5 new files, HEAD `f630834`, no remote; committed in this pass (see footer) |

**Concurrent-edit caveat (recorded honestly):** the three sergeants worked in one shared tree; two earlier full-suite runs showed failures that were artifacts of concurrent mid-edit state (12 SDK allowlist failures before Sergeant 3's integration fix landed; 2 forge failures — `ReservationGas` reserve-bound and T4ext daily-axis — both owned and fixed by Sergeant 3's LOW-4/LOW-10 work). The final numbers above are on the quiesced tree after all three sergeants finished, re-run by the coordinator.

**New files in this pass:** `tests/regression/PolicyAllowlist.t.sol` (10 tests), `tests/regression/Phase85Sergeant3.t.sol` (23 tests), `sdk/test/phase85-sergeant3.test.ts` (6 tests), `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md`, `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md`, this report.

---

## 7. What remains — open follow-ups and external blockers

**Open follow-ups (recorded, not blockers for a re-audit verdict by themselves):**
- Per-policy escrow (CRIT-2 option b) — documented design options A/B/C, not implemented (would invent a new funding model).
- Dashboard mapping for `PolicyNotAllowlisted` — renders as `UNKNOWN_ERROR` with the revert name preserved; needs a dashboard mapping.
- PostOp floor headroom 10.1% (59,896 gas) — thin; 700,000 floor would restore ~18.6%. Verdict specified 650,000, kept as specified; recorded for the re-audit to weigh.
- `reserve()` cold gas rose 276,391 → 365,409 (LOW-4 aggregates); `ReservationGas` bound raised 300k → 400k (a "stays reasonable" guard, not a security floor).

**Externally blocked (unchanged — need the user or live infrastructure):**
- T13 live safe-mode verdict — BLOCKED (needs a Debug-API endpoint + testnet wallet + PHRS).
- Legacy 84-byte flag flip — requires an on-chain owner tx after deployment.
- B1 competition link/source, B2 testnet deployer wallet, B3 PHRS funding, B14 git remote — need the user.
- Per-transaction gas limit — still UNMEASURED (needs live verification).
- Relayer option B (EIP-712) — only after T3/T11 decisions.
- CRIT-2 escrow design decision — recorded above.

---

## 8. Re-audit readiness statement

All Phase 8.5 re-audit conditions 1–5 are met by this fix pass (CRIT-1 zero-anchor reject + 7 regression tests; CRIT-2 admin-gate + allowlist + defender backstop + 10 regression tests; HIGH-1 floor 650,000 + tripwire/settle-revert gas coverage; three Mediums addressed; twelve Lows and eight Informationals addressed or explicitly accepted with recorded decisions). Condition 6 (full regression) was re-run by the coordinator with the results in §6. **What is still required is a fresh independent verdict by different auditors** — this fix pass by the implementation team alone is not sufficient, per the verdict. This report claims no PASS verdict and proves no live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration.

---

*Commit: `2a424dc` — "Phase 8.5.1: fix all Phase 8.5 audit findings (CRIT-1 zero-anchor reject, CRIT-2 admin-gate + allowlist, HIGH-1 floor 650k, 3 Mediums, 12 Lows, 8 Informationals)". Working tree clean after commit; no remote exists, nothing pushed.*
