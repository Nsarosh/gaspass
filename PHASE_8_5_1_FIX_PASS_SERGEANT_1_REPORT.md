# Phase 8.5.1 Fix Pass — Sergeant 1 Report

**Sergeant:** 1 (findings 8.5-CRIT-1 + 8.5-HIGH-1)
**Date:** 2026-12-07
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `f630834` ("Phase 8.5: independent security review — verdict FAIL")
**Scope:** strictly local implementation / testing / code review. No deployment, no broadcast, no wallet, no private key, no PHRS, no mainnet. No commit by this sergeant (coordinator commits). Phase 8.5 audit reports untouched (evidence).

## 1. 8.5-CRIT-1 (Critical): `validUntil = 0` bypasses every expiry clamp

### Root cause
The clamps in `_packValidationData` only move `validUntil` **downward**, so `callerValidUntil = 0` defeats every expiry comparison and the EntryPoint treats 0 as "no expiry".

### Fix — `contracts/GasPassPaymaster.sol:1448`
In `_parseUserOp` (`:1405`), in the non-legacy (116-byte) `else` branch, after `abi.decode`:

```solidity
if (parsed.callerValidUntil == 0) revert InvalidPaymasterData();
```

Plus a comment explaining the bypass, why 0-as-`now + window` is forbidden (would reintroduce TIMESTAMP on the new path), and that the legacy path is unaffected. `_parseUserOp` NatSpec documents the zero-anchor rejection (8.5-CRIT-1).

**Legacy 84-byte path explicitly unaffected:** `callerValidUntil` is 0 by construction and unused there; the anchor is `block.timestamp + validityWindow`. Proven by the legacy control test below (it executes).

### Regression tests — `tests/integration/EntryPointInclusion.t.sol` (real etched EntryPoint v0.7.0 bytecode, `handleOps`)
All 7 pass. Six rejection tests expect `FailedOpWithRevert(0, "AA33 reverted", InvalidPaymasterData())` via `_handleOpsExpectRejection`, one per expiry source, each driving a `validUntil = 0` op through real `handleOps`:

| Test | Line | Expiry source |
|---|---|---|
| `test_crit1_validUntilZero_policyExpiry_rejectedAA33` | 732 | policy expired (now+100), warp now+1000 |
| `test_crit1_validUntilZero_authExpiry_rejectedAA33` | 745 | auth expired (now+50), warp now+1000 |
| `test_crit1_validUntilZero_tokenExpiry_rejectedAA33` | 758 | NFT token expired (now+100), account still holds it, warp now+1000 |
| `test_crit1_validUntilZero_streamEnd_rejectedAA33` | 774 | linked stream ended (now+100), warp now+1000 |
| `test_crit1_validUntilZero_reservationExpiry_rejectedAA33` | 794 | mandatory policy, reservation expired (now+600), stale hour epoch, NO rolloverHour — F-EPOCH-1 residue; view still reads true |
| `test_crit1_validUntilZero_noExpiry_rejectedAA33` | 822 | control: no expiry set anywhere — rejection is unconditional |
| `test_crit1_legacyPath_unaffected_executes` | 837 | legacy 84-byte op still executes; new `_buildOpLegacy` helper (`:849`, pmPostOp 650k) |

Supporting edits in that file: `_buildOp` pmPostOpGas 600,000 → 650,000; `T4_WORST` 1,120,000 → 1,170,000 gwei (HIGH-1 re-derivation, §2).

**Fail-on-old-code PROVEN (2026-12-07):** temporarily commented out only the fix line (backup at `/tmp/GasPassPaymaster.bak`, ephemeral), ran the 6 rejection tests — all 6 failed with "next call did not revert as expected" (zero-anchor ops executed through `handleOps`). Restored from backup; `cmp` verified byte-identical; fix line present (count 1).

## 2. 8.5-HIGH-1 (High): postOp gas floor headroom inadequate (4.9%)

Worst-case `opReverted` postOp measured 570,717 vs 600,000 floor (29,283 gas, 4.9%); revoke-tripwire and settle-revert variants unmeasured.

### Fix — raise `POST_OP_GAS_FLOOR` 600,000 → **650,000**, one coordinated change
- Contract: `contracts/GasPassPaymaster.sol:471` `POST_OP_GAS_FLOOR = 650_000`. NatSpec updated with a Phase 8.5.1 paragraph (650,000 gives 59,896 gas / 10.1% over the 590,104 binding worst case). Comments updated to 650k at paymaster lines ~97, ~105, ~242, ~1729.
- Harness: `tests/helpers/GasPassHarness.sol:303` `HARNESS_PM_POST_OP_GAS` 600,000 → 650,000, comment updated (300k/650k).
- SDK: `sdk/src/config.ts:74` `PAYMASTER_POST_OP_GAS_FLOOR` 600,000n → 650,000n, plus 8.5.1 history paragraph in its floor comment; fallback comments 600,000 → 650,000 (`config.ts:146,225`); comments in `sdk/src/errors.ts` (2) and `sdk/src/userOp.ts` (2); `sdk/examples/local-deploy.ts:458` → 650,000n; stale line reference in the `config.ts:338` error string corrected to `contracts/GasPassPaymaster.sol:471`.
- SDK tests (`sdk/test/userop.test.ts`): floor-clamped expectations 600,000n → 650,000n (tests 1, 2, 3, 5), regex `/600000/` → `/650000/` (test 6), at/above-floor pairs → 650,000n (test 7), guard test 9 → 650,000n, explicit-config test → 650,000n with comment "650k + 500k + 100k = 1.25M". Test 4's 650,000n above-floor estimate unchanged.
- Docs/strings: `sdk/README.md:91` (stale 500,000n → 650,000n) and `:295` (600,000 → 650,000); `app/src/rejections.ts:164`; `app/src/policyOptimizer/engine.ts:39,371`; `docs/ARCHITECTURE.md:674`.
- `docs/GAS_REPORT.md`: §1 (300,000/650,000, note that §3/§10/§11 tables are historical 600,000-floor measurements); §6 (worst-case 1,170,000 gwei / 0.00117 ether; reserve 0.00065 ether; settled 0.00097 ether); §11 (SDK floor 650,000n, T9 bound note); §12 table fully re-measured with floor 650,000; §12.4 (13 tests); new §12.5 documenting the raise, new coverage, the thin 10.1% margin, and that a 700,000 floor would restore ~18.6% headroom (coordinator's decision, not this pass's — task specified 650,000).

### New gas-profile coverage — `tests/gas/GasProfilesPhase84.t.sol` (now 13 tests, all pass)
- (11) `test_p84_postOp_worstCase_revokeTripwire_opReverted` (`:288`): worst-case setup + policy revoked between validation and inclusion + mode `opReverted`. **565,984 gas.** `SpendSettledAfterRevoke` asserted via `expectEmit`; spend recorded in full; failure feed records the op.
- (12) `test_p84_postOp_worstCase_settleRevert` (`:326`): worst-case setup + reservation released between validation and inclusion (`hasReservation` still true for terminal status, `settle` reverts `InvalidReservationStatus`, caught → `ReservationSettleFailed`). **477,488 gas.** Spend recorded in full (stream 0.01 ether, base 0.04065 ether); reservation stays Released, aggregate freed.
- Test (10) `test_p84_postOp_worstCase_opReverted` (`:255`) was accidentally replaced by my first edit and then RESTORED (verified present in later runs).
- `SponsorshipReservation` import added to the gas file; header comments updated (floor 650k, tests 11–12 described).

### Gas re-measurement table (latest run, combined tree, Method A) — 13/13 pass
| Profile | Gas | vs 650,000 floor |
|---|---|---|
| Validate: normal | 193,691 | — |
| Validate: stream | 236,571 | — |
| Validate: NFT | 208,094 | — |
| Validate: reservation base | 196,183 | — |
| Validate: reservation stream | 241,563 | — |
| Validate: revoked (to revert) | 36,399 | — |
| Validate: expired entitlement | 205,610 | — |
| Validate: worst-case valid | 263,370 | floor 300,000, 1.14× |
| PostOp: success base | 383,950 | — |
| PostOp: revert cancelled-stream | 92,764 / 86,279 (to revert) | — |
| PostOp: worst-case valid | 560,325 | 89,675 headroom, 16.0% |
| **PostOp: worst-case `opReverted` (binding)** | **590,104** | **59,896 headroom = 10.1%** |
| PostOp: tripwire + `opReverted` | 565,984 | 84,016, 14.8% |
| PostOp: settle-revert | 477,488 | 172,512, 36.1% |

All under the 650,000 floor. Why tripwire (565,984) is cheaper than plain opReverted (590,104): the tripwire early-returns on the first failing check (policy inactive), skipping the authorization + entitlement re-reads (incl. NFT `balanceOf`/`tokenExpiry`) that the no-change path performs; the event costs less than the reads it replaces. Why the worst case grew +19,387 (570,717 → 590,104) during this pass: concurrent fix-pass work on the same tree (LOW-4 live-count + LOW-6 policy-aggregate bookkeeping in `settle()`, LOW-10 daily-ledger call in `postOp`, CRIT-2 allowlist read in validation) — NOT from this finding's own change (the floor constant does not execute). **Margin is thin: 10.1% clears the ≥10% bar only just.**

### Mechanical derived-value updates across tests
Every test value derived from the harness default postOp gas was re-derived from 650,000: `RESERVE_COST` 600,000 → 650,000 gwei (0.00065 ether); `SETTLED` 0.00092 → 0.00097 ether (COST 0.00032); `WORST` 1,120,000 → 1,170,000 gwei (0.00117 ether); `SETTLED_PER_OP` 0.00082 → 0.00087 ether (actual 0.00022 + 0.00065); quota remainders 0.00024 → 0.00009, 0.00276 → 0.00291, 0.0106 → 0.01065, 0.0206 → 0.02065, 0.0056 → 0.00565, 0.0062 → 0.0063, 0.0096 → 0.00965, 0.00038 → 0.00033, 0.00058 → 0.00053; `RemediationPostOpGas` floor boundary 599,999/600,000 → 649,999/650,000, passing declarations → 650,000. Files touched include `tests/unit/GasPassPaymaster.t.sol`, `SponsorshipReservation.t.sol`, `DepositInfo.t.sol`, `tests/integration/CrossFeature.t.sol`, `GasPassIntegration.t.sol`, `tests/invariants/GasPassInvariants.t.sol`, `tests/attacks/ReservationRace.t.sol`, `AttackArena.t.sol`, `RemediationAdversarial.t.sol`, `tests/regression/Remediation.t.sol`, `RemediationPostOpGas.t.sol`, `RemediationR1.t.sol`, `ERC7562Remediation.t.sol`, `StreamCheckpoint.t.sol`, `Phase84FollowUpFixes.t.sol`, `MandatoryReservation.t.sol`, `ReservationGriefing.t.sol`, `tests/gas/GasProfiles.t.sol`, `ReservationGas.t.sol`. Two deliberate exceptions left unchanged: `tests/unit/GasPassPaymaster.t.sol:611` (600,000 is a callGasLimit arg to `evaluateSponsorship`, not floor-derived) and `tests/regression/ContextDecodeFallthrough.t.sol:43` (`uint256(600000)` arbitrary decode-test data).

### Fallout fixes found by the full-suite runs (all re-derivations from the 650k floor, no assertion weakened)
The floor raise changed settled-per-op 0.00092 → 0.00097, so three 3-op tests could no longer fit 3 validations in a 0.003 cap/budget (after 2 ops, remaining 0.00106 < worst-case 0.00117). Re-sized the cap/budget to 0.0035 ether so 3 ops settle (0.00291) with 0.00059 left — still below one more worst case — preserving each test's intent ("3 settle, 4th fails"):
- `tests/attacks/AttackArena.t.sol` `test_attack1_quotaExhaustion` (perUserCap 0.003 → 0.0035, remaining 0.00009 → 0.00059) and `test_attack8_sponsorBudgetExhaustion` (sponsorBudget 0.003 → 0.0035, remaining 0.00009 → 0.00059).
- `tests/unit/GasPassPaymaster.t.sol` `test_validate_quotaDrainsAfterSpends` (perUserCap 0.003 → 0.0035, remaining 0.00009 → 0.00059).
- `tests/attacks/RemediationAdversarial.t.sol` `test_adv_stream_splitAccountingExact`: settled 0.25 + 0.00065 = 0.25065 (was 0.2506); base 0.15065, total 0.25065 (comment corrected too).
- `tests/integration/GasPassIntegration.t.sol:63,116`: two ops × 0.00097 = 0.00194 (was 0.00184).
- `tests/regression/RemediationPostOpGas.t.sol` `test_f1_validationRejectsPmPostOpGasBelowFloor`: the boundary op now declares 649,999 (was 599,999) so the expected `PmPostOpGasTooLow(649999, 650000)` matches; comment "649,999 reverts, 650,000 passes".
- `tests/unit/GasPassPaymaster.t.sol` `test_validate_revertsWhenPolicyBoundToAnotherPaymaster`: CRIT-2 fallout, not floor fallout — Sergeant 2's harness change auto-allowlists in `createActivePolicyFrom`, and allowlisting a policy bound to ANOTHER paymaster reverts before the test's `expectRevert`. Rewrote the setup with raw registry calls (`createPolicy` + `authorizeUser` + `activatePolicy`, no allowlist) per the harness's own documented pattern; the test still proves validation reverts `WrongPaymasterBound` for a foreign-bound policy. No assertion weakened.

## 3. Verification commands + exit codes

- `forge build` — exit 0, no errors (final check).
- `forge test --fuzz-runs 1000` — **601 passed, 0 failed, 2 skipped (603 total), 34 suites, exit 0** (final run 2026-12-07 ~22:34 Dhaka). Baseline was 558/0/2; now +9 tests (7 CRIT-1 + 2 gas) plus other sergeants' added tests (PolicyAllowlist, Phase85Sergeant3) = 601.
- `forge test --match-test "test_attack1_quotaExhaustion|test_attack8_sponsorBudgetExhaustion|test_adv_stream_splitAccountingExact|test_f1_validationRejectsPmPostOpGasBelowFloor|test_fullFlow_opRevertedStillCharged|test_fullFlow_pauseBlocksValidationButSpendIsStillRecorded|test_validate_quotaDrainsAfterSpends|test_validate_revertsWhenPolicyBoundToAnotherPaymaster|test_checkpoint_postOpSettlementUsesCheckpoint"` — 9/9 pass, exit 0.
- `forge test --match-contract "EntryPointInclusionTest|StreamCheckpointTest"` — 42/43 pass; only `test_t4ext_streamCancelledBetweenSimulationAndInclusion` failing at that time (LOW-10, Sergeant 3's scope — see §4).
- `cd sdk && npx vitest run` — 124/136 pass, 12 failed (all AA33 reverts whose inner selector decodes to `PolicyNotAllowlisted(bytes32)` from Sergeant 2's allowlist; SDK anvil setup never allowlists policies — Sergeant 2's scope). My SDK changes verified separately: `tsc --noEmit` exit 0; `npx vitest run test/userop.test.ts test/errors.test.ts` 52/52 pass (incl. floor guard test expecting 650,000n).
- `cd app && npm run typecheck` — exit 0. `npm run build` — exit 0 (chunk-size warning pre-existing).
- `python3 scripts/erc7562_timestamp_scan.py` — exit 0. Paymaster has 2 TIMESTAMP opcodes: `evaluateSponsorship` (ADVISORY) and `_packValidationData` (VALIDATION-LEGACY-R1, legacy path only). **My CRIT-1 fix adds no TIMESTAMP.**

## 4. Known items NOT in my scope (do not fix — report only)

1. **SDK vitest 12 failures** — `PolicyNotAllowlisted` from Sergeant 2's allowlist (SDK anvil setup never allowlists). Sergeant 2's scope.
2. **`test_t4ext_streamCancelledBetweenSimulationAndInclusion` + `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits`** — failed during verification with `InsufficientDailySpend` from Sergeant 3's LOW-10 change (`_availableDailySpend` no longer adds stream accrued). Sergeant 3's scope. NOTE: both passed in a later targeted run after other sergeants landed further edits — the tree was being edited concurrently throughout verification (see below).
3. **`test_gas_reserveMarkValidatedReleaseSettle`** — failed once in a full run, passes on rerun; gas-bound assertions sensitive to other sergeants' in-flight `reserve()`/`settle()` changes.

**Concurrent-edit caveat:** other sergeants edited the same tree throughout this pass. Two full-suite runs during verification showed failures that did not reproduce in targeted runs (including a phantom `setUp()` `WrongPaymasterBound` failure and the StreamCheckpoint failures), and one run's 3 failures all passed on immediate `--rerun` — the tree changed underneath the runs. The final run above (601/0/2) is on the current tree; re-run the suite on a quiesced tree before committing if further edits land.

## 5. Stop conditions — none triggered
No fix weakened budget enforcement; no checkpoint creates unauthorized quota; no reservation bypass left open; ERC-7562 compliance preserved (scan exit 0, no new TIMESTAMP on the 116-byte path); no required test exposed an unresolved CRITICAL/HIGH; no operation risked broadcasting a transaction; no security assertion was weakened to pass. No floor was ever lowered — only raised (600,000 → 650,000).

## 6. Coordinator decisions needed
- **650k vs 700k floor:** worst-case headroom is 10.1% — clears the ≥10% bar only just. A 700,000 floor would restore ~18.6% headroom. Task specified 650,000; raising to 700,000 is the coordinator's call.
- Nothing else from Sergeant 1. No commit made (coordinator commits).
