# Phase 8.5.9 — Test Results (FINAL)

**Sergeant:** S3 (Stage C — re-verification; verification only).
**Date:** 2026-12-08, ~08:30 Dhaka.
**Tree:** HEAD `718885b`, working tree dirty with the uncommitted 8.5.9 work (Sergeants 1+2 + coordinator
integration). S3 modified NO contract, test, SDK, or script file — only the two deliverable files in the
repo root.
**Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, $0 spent.
**Toolchain:** Foundry at `~/.foundry/bin/` (`export PATH="$HOME/.foundry/bin:$PATH"`), solc 0.8.24,
optimizer 200, Cancun. All measurements below are S3's own runs on the landed tree unless stated otherwise.

**Headline: forge 718 passed / 0 failed / 2 skipped (720 total), 44 suites. SDK vitest 142 passed /
0 failed, 11 files. SDK src + app typechecks clean. Paymaster 24,510 B — under EIP-170 by 66 bytes.
Gas floors hold with thin headroom (validate 1.28%, postOp 3.64%).**

## 1. Full forge suite — GREEN

| Item | Result |
|---|---|
| Command | `forge test --fuzz-runs 256` |
| Result | **718 passed, 0 failed, 2 skipped (720 total), 44 suites, exit 0** |
| Duration | 132.59 s (204.19 s CPU time) |
| Log | `~/workspace/859-s3-work/forge-full-859-final.log` |
| Expected | 718 / 0 / 2, 44 suites (coordinator-measured) — **MATCHES EXACTLY** |

Reconciliation: 708 (8.5.8 baseline) + 9 (S2: 8 new `Phase859Sergeant2` tests + 1 new defender unit
test, `test_constructor_rejectsZeroPolicyId`) + 2 (S1: `Phase859SizeLimit` tests) − 1 (deleted
`test_regression_stream_controllerRemovedPostOpReverts` — see §7) = **718**. ✓ Suites: 42 → 44 (the
two new test files). ✓

The 2 skipped tests are the baseline live-gate skips in `tests/security/NetworkSafetyGateRpc.t.sol`
(`test_liveFullGatePassesAgainstAtlantic`, `test_livePaymasterWithoutCodeRejected` — both skip unless
`GASPASS_LIVE_GATE_TEST=1`; live tests are prohibited in this phase).

### 1.1 Per-suite counts (all suites `ok`, 0 failed)

| Test file | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|
| tests/unit/GasPassPaymaster.t.sol | 56 | 56 | 0 | 0 |
| tests/unit/GasPassRegistry.t.sol | 46 | 46 | 0 | 0 |
| tests/unit/TrustRegistry.t.sol | 44 | 44 | 0 | 0 |
| tests/unit/SelfDefendingController.t.sol | 35 | 35 | 0 | 0 |
| tests/regression/Phase858ConfigGate.t.sol | 34 | 34 | 0 | 0 |
| tests/unit/SponsorshipReservation.t.sol | 34 | 34 | 0 | 0 |
| tests/regression/ERC7562Remediation.t.sol | 28 | 28 | 0 | 0 |
| tests/integration/EntryPointInclusion.t.sol | 25 | 25 | 0 | 0 |
| tests/unit/SponsorshipPolicy.t.sol | 25 | 25 | 0 | 0 |
| tests/unit/GasStreamController.t.sol | 24 | 24 | 0 | 0 |
| tests/regression/MandatoryReservation.t.sol | 23 | 23 | 0 | 0 |
| tests/regression/Phase85Sergeant3.t.sol | 23 | 23 | 0 | 0 |
| tests/security/U7FundingLedger.t.sol | 22 | 22 | 0 | 0 |
| tests/security/NetworkSafetyGateRpc.t.sol | 20 | 18 | 0 | 2 |
| tests/security/NetworkSafetyGate.t.sol | 19 | 19 | 0 | 0 |
| tests/regression/StreamCheckpoint.t.sol | 18 | 18 | 0 | 0 |
| tests/attacks/RemediationAdversarial.t.sol | 17 | 17 | 0 | 0 |
| tests/unit/GasPassNFT.t.sol | 17 | 17 | 0 | 0 |
| tests/regression/Phase858Channels.t.sol | 16 | 16 | 0 | 0 |
| tests/regression/Remediation.t.sol | 16 | 16 | 0 | 0 |
| tests/integration/GasPassIntegration.t.sol | 15 | 15 | 0 | 0 |
| tests/regression/RemediationPostOpGas.t.sol | 14 | 14 | 0 | 0 |
| tests/gas/GasProfilesPhase84.t.sol | 13 | 13 | 0 | 0 |
| tests/attacks/AttackArena.t.sol | 10 | 10 | 0 | 0 |
| tests/regression/Phase858Sergeant1.t.sol | 10 | 10 | 0 | 0 |
| tests/regression/PolicyAllowlist.t.sol | 10 | 10 | 0 | 0 |
| tests/regression/RemediationEntitlement.t.sol | 10 | 10 | 0 | 0 |
| tests/unit/DepositInfo.t.sol | 10 | 10 | 0 | 0 |
| tests/attacks/ReservationRace.t.sol | 9 | 9 | 0 | 0 |
| tests/regression/Phase858TN1.t.sol | 9 | 9 | 0 | 0 |
| tests/gas/GasProfiles.t.sol | 8 | 8 | 0 | 0 |
| tests/integration/CrossFeature.t.sol | 8 | 8 | 0 | 0 |
| tests/regression/Phase84FollowUpFixes.t.sol | 8 | 8 | 0 | 0 |
| tests/regression/Phase859Sergeant2.t.sol | 8 | 8 | 0 | 0 |
| tests/regression/RemediationR1.t.sol | 7 | 7 | 0 | 0 |
| tests/regression/Phase858TN10.t.sol | 6 | 6 | 0 | 0 |
| tests/integration/U7RealEntryPoint.t.sol | 5 | 5 | 0 | 0 |
| tests/gas/ReservationGas.t.sol | 4 | 4 | 0 | 0 |
| tests/regression/Phase858TN5b.t.sol | 4 | 4 | 0 | 0 |
| tests/regression/ReservationGriefing.t.sol | 4 | 4 | 0 | 0 |
| tests/regression/ContextDecodeFallthrough.t.sol | 2 | 2 | 0 | 0 |
| tests/regression/Phase859SizeLimit.t.sol | 2 | 2 | 0 | 0 |
| tests/invariants/GasPassInvariants.t.sol | 1 | 1 | 0 | 0 |
| tests/invariants/TrustInvariants.t.sol | 1 | 1 | 0 | 0 |
| **TOTAL** | **720** | **718** | **0** | **2** |

### 1.2 Key 8.5.9 tests — all PASS in the final log (verified by S3, not taken on trust)

- S2 (8 new, `Phase859Sergeant2.t.sol`): `test_CH1_CH20_checkGlobalCapsReadsBoundPolicyOnly`,
  `test_CH26_repointRevertsOnDraftPolicy`, `test_CH29_capRemovalGuardMatrix`,
  `test_CH34_entitlementTokenOneTime`, `test_FG7_deadlockEvidence_fullWithdrawalRevertsAndCapStays`,
  `test_CH27_sharedDeploymentResidual_oneReservationServesTwoUnits`,
  `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`,
  `test_previewNextPolicyId_matchesCreationAndGoesStale`.
- S2 (flipped/rewritten, `Phase858Channels.t.sol`): `test_CH32_recordSpendInflationHaltsOnlyItsOwnPolicy`,
  `test_CH26_paymasterRepointWhilePausedReverts`, `test_CH29_defenderRegistryIsConstructorFixed`,
  `test_CH36_onlyPolicyPaymasterCanDebitStream`, `test_CH25_registryCannotDebitStream`,
  `test_CH27_reservationPaymasterIsConstructorFixed`,
  `test_CH28_paymasterPointersFreezeWhileBoundAndFunded` (the Change 8 freeze proof — all four setters
  revert `PointersFrozenWhileFunded(policyId, 10 ether)`).
- S2 (flipped, `Phase858TN1.t.sol`): `test_TN1_CH1_residual_globalTotalCoupling`.
- S1 (2 new, `Phase859SizeLimit.t.sol`): `test_859_paymasterRuntimeFitsEIP170`,
  `test_859_libraryRuntimeFitsEIP170`.
- Unchanged-by-design tests still passing: `test_CH30_guardianPausesButCannotUnpause`,
  `test_CH33_sponsorPausesAndAuthorizesAtWill`, `test_CH17_sharedReserverServesTwoPolicies`.

## 2. Test-count correction (use these numbers, NOT the 8.5.8 report's)

The 8.5.8 test-results file states "105 new tests" and "U7FundingLedger 21/21". Both are off by one
(S3 Stage A verification, `S3_BASELINE.md` §3.2; re-confirmed in Stage C by the per-suite counts above):

| Item | 8.5.8 report claimed | **Measured** |
|---|---|---|
| New tests in the 8 new 8.5.8 files | 105 | **106** |
| `U7FundingLedger.t.sol` | 21/21 | **22/22** |
| S2's U-7 evidence (22 + 5) | 26/26 | **27/27** |
| New tests in 8.5.9 (S2 8 + defender unit 1 + S1 size 2) | — | **11** (suite 708 → 718 after the −1 deletion; see §1) |

The 8.5.8 "105" / "21/21" / "26/26" figures must not be quoted in 8.5.9.

## 3. Contract sizes — paymaster UNDER the EIP-170 limit

| Item | Result |
|---|---|
| Command | `forge build --sizes` |
| Exit code | **0** (contrast: the 8.5.8 baseline exited 1 because a contract exceeded the limit) |
| Log | `~/workspace/859-s3-work/contract-sizes-859-final.txt` |

| Contract | Runtime (B) | Init (B) | Margin vs 24,576 |
|---|---|---|---|
| **GasPassPaymaster** | **24,510** | 25,511 | **+66 (UNDER — FLAG the thin margin)** |
| GasPassPaymasterLib | 19,507 | 19,560 | +5,069 |
| GasPassRegistry | 19,311 | 19,533 | +5,265 |
| GasPassNFT | 7,716 | 8,745 | +16,860 |
| SponsorshipReservation | 11,154 | 11,804 | +13,422 |
| GasStreamController | 5,694 | 6,176 | +18,882 |
| SelfDefendingController | 10,594 | 11,215 | +13,982 |
| TrustRegistry | 6,253 | 6,467 | +18,323 |

All eight values match the coordinator's measurements exactly. **Two notes:**
1. **S1 reported 24,336 B (margin 240 B) in their scratch copy.** The landed tree is **24,510 B
   (margin 66 B)** — 174 B larger, because the coordinator's integrated Change 8 freeze
   (`_requirePointersNotFrozen` + four setter call sites + error) was added after S1's measurement.
   The 66-byte margin is the Stage C record, not 240.
2. `forge build --sizes` emits a large number of non-blocking **lint warnings** (unsafe-typecast,
   uninitialized-local, reentrancy-events, environment-read-across-mutation) — warnings, not errors;
   the build succeeds and the sizes table is complete.

## 4. Gas measurements — Method A (`GasProfilesPhase84Test`), re-measured by S3

| Item | Result |
|---|---|
| Command | `forge test --match-contract GasProfilesPhase84Test --fuzz-runs 256 -vv` |
| Result | 13 tests pass; Method A values below are the `log_named_uint` emissions |
| Log | `~/workspace/859-s3-work/gas-phase84-859-final-vv.log` |

| Path | 8.5.8 | S1 scratch (8.5.9, no S2 rewire) | **Landed 8.5.9 (S3)** | Floor | Headroom (landed) |
|---|---|---|---|---|---|
| Validate worst-case valid path | 295,431 | 298,783 | **296,146** | 300,000 | **3,854 (1.28%) — FLAG, thinner than it looks** |
| Validate worst-case (opReverted) | — | — | 296,146 | 300,000 | 3,854 (1.28%) |
| Validate worst-case (tripwire) | — | — | 296,146 | 300,000 | 3,854 (1.28%) |
| Validate worst-case (settle-revert) | — | — | 296,146 | 300,000 | 3,854 (1.28%) |
| Validate normal base-only | 227,774 | 231,870 | 231,276 | 300,000 | 68,724 |
| Validate NFT entitlement | 237,755 | 241,799 | 241,205 | 300,000 | 58,795 |
| Validate expired entitlement | — | — | 241,221 | 300,000 | 58,779 |
| Validate reservation (base-only) | — | — | 231,621 | 300,000 | 68,379 |
| Validate reservation (with-stream) | 275,590 | 278,964 | 276,327 | 300,000 | 23,673 |
| Validate stream (1h accrued) | — | 273,972 | 273,482 | 300,000 | 26,518 |
| Validate revoked policy (gas-to-revert) | — | — | 36,486 | — | — |
| PostOp worst-case opReverted | 626,208 | 633,984 | **626,371** | 650,000 | **23,629 (3.64%)** |
| PostOp worst-case valid path | 596,363 | 604,209 | 596,818 | 650,000 | 53,182 |
| PostOp revoke-tripwire opReverted | 603,786 | 611,788 | **604,219** | 650,000 | 45,781 |
| PostOp settle-revert | 511,966 | 519,822 | 516,715 | 650,000 | 133,285 |
| PostOp success base-only | 418,509 | 429,029 | 426,213 | 650,000 | 223,787 |
| PostOp revert (cancelled stream, opSucceeded) | — | — | 107,093 | — | — |
| PostOp revert (cancelled stream, postOpReverted retry) | — | — | 100,592 | — | — |
| **700k floor** | retained | retained | **retained — 626,371 < 700,000 ✓ (headroom 73,629 = 10.52%)** | 700,000 | — |

**Headline numbers vs the coordinator: validate worst-case 296,146 ✓ EXACT; postOp worst-case
opReverted 626,371 ✓ EXACT; revoke-tripwire 604,219 ✓ EXACT.**

**Why the landed numbers are lower than S1's scratch numbers:** S1's scratch copy had S2's four
contract files reverted to HEAD (no M-A rewire, no freeze). The landed tree has S2's rewire, which
changed the validation/postOp read paths (e.g. `checkGlobalCaps` now reads the per-policy spent
instead of the shared total). Landed validate worst-case is 2,637 gas lower and postOp opReverted
7,613 gas lower than S1's scratch. The direction is consistent with the rewire; the three headline
numbers match the coordinator exactly.

**OE1 drift (re-measured by S3 on the landed tree, `test_oe1_drift_*`, both PASS):** per-op
reconstruction errors match S1 exactly — first-op 2,722 gas, steady-state 1,030 gas/op, 300k-call op
2,722, stream op 3,030 — all within the 11,000-gas budget (DRIFT_BUDGET_GAS). The cumulative
SHORT_obs bound (≤ 11,000 gwei after 5 ops) is asserted by the passing test; S1's reported
cumulative value (6,842 gwei) was not independently re-printed by S3. `OE1_POST_OP_TAIL_GAS` is
16,800 (recalibrated from 16,000 in 8.5.9, explicitly authorised).

## 5. SDK vitest — fully green again (142/142)

| Item | Result |
|---|---|
| Command | `cd sdk && npx vitest run` (anvil via global-setup) |
| Result | **Test Files 11 passed (11); Tests 142 passed (142)** |
| Duration | 14.29 s |
| Log | `~/workspace/859-s3-work/sdk-vitest-859-final.log` |
| Expected | 142/142, 11 files — **MATCHES EXACTLY** |

Per-file: `userop.test.ts` 30, `errors.test.ts` 22, `inspection.test.ts` 18, `reservation.test.ts` 18,
`postop-accounting.test.ts` 14, `validation.test.ts` 13, `mandatory-reservation.test.ts` 7,
`sponsored-call.test.ts` 7, `phase85-sergeant3.test.ts` 6, `spend-settled.test.ts` 4,
`stream-checkpoint.test.ts` 3. Total 142. ✓

Contrast with the 8.5.8 baseline (S3 Stage A): 82 passed, 60 skipped, **7 files failed with
`CreateContractSizeLimit`**. The size-limit failures are GONE — every contract deploys. The
`PaymasterAlreadyBound` failures S1 reported in their scratch run (128 passed / 1 failed / 13
skipped, 3 files) are also gone on the landed tree — the coordinator's integration resolved the
one-policy-per-paymaster test setup.

## 6. Typechecks

| Check | Command | Result | Log |
|---|---|---|---|
| SDK src | `cd sdk && npm run typecheck` (`tsc -p tsconfig.json --noEmit`) | **Clean, exit 0** | `~/workspace/859-s3-work/sdk-typecheck-859-final.log` |
| App/dashboard | `cd app && npm run typecheck` (`tsc -p tsconfig.json --noEmit`) | **Clean, exit 0** | `~/workspace/859-s3-work/dashboard-typecheck-859-final.log` |
| SDK examples | `cd sdk && npm run typecheck:examples` (`tsc -p tsconfig.examples.json --noEmit`) | **30 errors, exit 2 — see honesty note below** | `~/workspace/859-s3-work/sdk-examples-typecheck-859-final.log` |

### 6.1 SDK examples typecheck — honesty note (read this, do not claim it clean)

`npm run typecheck:examples` reports **30 errors, exit 2**. S3 verified the pre-existing status
against the pristine baseline worktree at HEAD `718885b` (`~/workspace/859-s3-work/baseline-tree/`):
the baseline also reports **exactly 30 errors, same files, same per-file counts**
(`userop.test.ts` 25, `mandatory-reservation.test.ts` 2, `reservation.test.ts` 1,
`spend-settled.test.ts` 1, `stream-checkpoint.test.ts` 1). The error sets are identical modulo line
numbers, except one message's text: the TS2740 error in `userop.test.ts` lists "18 more" properties
in the final tree vs "17 more" at baseline — because S1's regenerated ABI added the
`entitlementToken` field to the policy tuple type. Same error, same site, not a new error.

Note the config's name is misleading: `tsconfig.examples.json` typechecks the **test** files
(`test/*.test.ts`), not `examples/*.ts` — no error is in an `examples/` file. Error breakdown:
TS2345 ×22, TS2379 ×3, TS2322 ×2, TS2554 ×1, TS2719 ×1, TS2740 ×1 (mostly
`exactOptionalPropertyTypes` / viem client-type mismatches).

**The examples typecheck was never green and is NOT part of the 8.5.9 gate.** The one 8.5.9-introduced
error (the `readArtifact` linkReferences error under `exactOptionalPropertyTypes`, from S1's
`local-deploy.ts` linking work) was fixed by the coordinator. The remaining 30 are pre-existing.

## 7. Deleted test + why

**Deleted:** `test_regression_stream_controllerRemovedPostOpReverts` (was in
`tests/regression/Remediation.t.sol`).

**Why:** its scenario — remove the stream controller AFTER validation, then expect postOp to revert
`StreamControllerNotConfigured` — is now **UNIMPLEMENTABLE BY CONSTRUCTION**: `setStreamController`
reverts `PointersFrozenWhileFunded` once a policy is bound and the unit is funded, so the controller
can never disappear mid-flight. The deletion is documented in a NOTE at `Remediation.t.sol:211-219`,
which states the freeze itself is proven by `test_CH28_paymasterPointersFreezeWhileBoundAndFunded`
(`Phase859Sergeant2`, S2) and that the postOp guard the test exercised remains in code but is
unreachable via the setter. S3 verified: the test name appears nowhere else in the tree except that
NOTE. Reconciliation: 708 + 9 + 2 − 1 = 718 (see §1).

## 8. Freeze-migration test inventory (Change 8 freeze)

The coordinator's integrated freeze (`_requirePointersNotFrozen`, bound + (deposit > 0 OR live
reservations)) required migrating tests that re-pointed pointers on funded units. New harness
helpers: `freshPaymasterWith(...)` (constructor-supplied pointers on a fresh paymaster),
`createActivePolicyOnPaymaster(pm, who)`, `createActivePolicyOnPaymasterWith(...)`
(`tests/helpers/GasPassHarness.sol:383,410,421`); `MockForwardingRevertingRegistry`
(`tests/helpers/GasPassHarness.sol:136`) for the N8 test.

**S3's measured inventory (final tree):**
- **15 test functions** directly call the new harness helpers, **32 call sites**, across 6 test files
  (`RemediationAdversarial.t.sol` 1, `MandatoryReservation.t.sol` 2, `Phase858Channels.t.sol` 1,
  `Phase85Sergeant3.t.sol` 7, `Remediation.t.sol` 3, `U7FundingLedger.t.sol` 1):
  `test_adv_stream_lyingControllerPostOpReverts`,
  `test_mandatory_zeroReservationAddress_reverts`,
  `test_mandatory_codelessReservationAddress_reverts`,
  `test_N8_postOpSwallowEmitsSpendRecordFailed` (uses `MockForwardingRevertingRegistry`),
  `test_med2_revertingDefenderCheck1FailsClosed`, `test_med2_codelessDefenderCheck1FailsClosed`,
  `test_med2_revertingDefenderQuotaCheckFailsClosed`,
  `test_med2_revertingDefenderGlobalCapsFailsClosed`,
  `test_med2_revertingDefenderRateLimitFailsClosed`, `test_med2_healthyDefenderStillValidates`,
  `test_low7_nonMandatoryPolicyPartialLayerStillValidates`,
  `test_regression_stream_zeroControllerValidationReverts`,
  `test_regression_stream_eoaControllerValidationReverts`,
  `test_regression_stream_wrongContractControllerValidationReverts`,
  `test_u7_rebaselineNotBlockedByReservations`.
- **25 test functions** touch any freeze-migration marker when the 10 pre-existing direct
  `new GasPassPaymaster(` constructions are included (5 of them in `GasPassPaymaster.t.sol` unit
  tests that predate the freeze).
- **Coordinator's "23-test freeze migration" was NOT reproduced** by S3 under either definition
  (15 direct / 25 with pre-existing constructions). Minor inventory note only — the freeze itself is
  proven by the CH-28 test and the full suite is green (718/0/2).
- **Deviation from S2's draft (recorded):** S2's draft froze on deposit alone; the landed freeze
  engages only once a policy is BOUND and (deposit > 0 OR live reservations). Pre-binding re-pointing
  is configuration, not an attack — 21 call sites run before any policy is bound (the harness/deploy
  flow funds in setUp and wires the reservation afterwards). The reservation leg requires both the
  reservation and registry pointers to be live contracts (`code.length > 0`); a codeless pointer skips
  that leg (documented in the `_requirePointersNotFrozen` NatSpec).

## 9. R-23 pause-drain measurement (landed tree, S3 re-run)

`test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney` — **PASS** on the landed tree
(targeted `-vv` run, log `~/workspace/859-s3-work/r23-859-final.log`):

| Quantity | S2 (pre-integration) | **S3, landed tree** |
|---|---|---|
| Victim charge (gas) | 387,961 | **398,685** |
| Bundle tx gas | 527,272 | **538,489** |
| Operator net at 1 gwei (gwei) | −139,311 | **−139,804** |

The landed tree costs ~11k gas more (library DELEGATECALL overhead from S1's extraction). The
**economics conclusion is UNCHANGED**: the operator loses money (net negative at 1 gwei), so the
grief is net-negative at any gas price where the tx fee ≥ the op fee. R-23 stays OPEN (Critical) —
no on-chain fix exists; mitigations are the §9b halt + key separation.

## 10. Raw logs (all under `~/workspace/859-s3-work/`)

- `forge-full-859-final.log` — full forge suite (718/0/2, 44 suites)
- `contract-sizes-859-final.txt` — `forge build --sizes` (landed tree)
- `gas-phase84-859-final-vv.log` — Method A gas measurements (`-vv`)
- `sdk-vitest-859-final.log` — SDK vitest (142/142, 11 files)
- `sdk-typecheck-859-final.log` — SDK src typecheck (clean)
- `dashboard-typecheck-859-final.log` — app typecheck (clean)
- `sdk-examples-typecheck-859-final.log` — SDK examples typecheck (30 errors, pre-existing)
- `sdk-examples-typecheck-859-baseline.log` — examples typecheck on the pristine HEAD `718885b`
  worktree (also 30 — pre-existing proof)
- `drift-859-final.log` — OE1 drift targeted run (both tests PASS)
- `r23-859-final.log` — R-23 measurement targeted run (PASS)
- `forge-full-859-baseline.log`, `contract-sizes-859-baseline.txt`,
  `sdk-vitest-anvil-859-baseline.log`, `sdk-typecheck-859-baseline.log`,
  `dashboard-typecheck-859-baseline.log` — Stage A baseline records (unchanged)
- `baseline-tree/` — pristine worktree at `718885b` (measurement scaffold; removed after Stage C
  per housekeeping — see the Stage C report to the coordinator)

*End of test results. Verdict stays FAIL until closer 12 passes. No deployment or submission claim
follows from these results.*
