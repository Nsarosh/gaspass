# Phase 8.5.18 — Regression Results

- **Phase:** 8.5.18 (R-23 Pause-Drain, D1 + D2-P)
- **Baseline commit:** `a5e60b0`
- **Branch:** `phase-8.5.18`
- **Date:** 2026-12-08

## 1. Headline

| Suite | Result |
|---|---|
| Forge (full) | **841 passed / 0 failed / 2 skipped (843 total, 61 suites)** |
| Forge baseline (`a5e60b0`) | 816 passed / 0 failed / 2 skipped (818 total, 59 suites) |
| Delta | **+25 tests, +2 suites, 0 new failures** |
| SDK vitest | **142/142 pass (11 files)** |
| SDK typecheck (`tsc --noEmit`) | **clean** |

The +25 tests are exactly the 21 new `Phase8518R23PauseFix` tests and the 4 new `Phase8518C1Measurement` tests. No pre-existing test fails on the final tree.

## 2. New regression file: `tests/regression/Phase8518R23PauseFix.t.sol` (21 tests, 21 pass)

Rig copied from the Sergeant-1 exploit harness (etched real EntryPoint v0.7.0, pinned codehash `0x8db5ff69…`). Every test runs through real `handleOps`.

| Test | Result | Meaning |
|---|---|---|
| `test_V2_pauseInBundle_nowSettlesBaseOnly` | PASS | In-bundle pause → settles, 1 `StreamPausedFallbackToBase`, stream untouched |
| `test_V3_pauseBeforeHandleOps_singleOpSettles` | PASS | Out-of-band pause, single-op → settles base-only, 0 fallback events (D1) |
| `test_V8_repeatedPauseEpisodes_allSettle_noHalt` | PASS | 4 pause episodes at 100 gwei → all settle, SHORT_obs in band, no halt |
| `test_V9b_feeFlip_outOfBandPause_noLongerProfitable` | PASS | Pause fee flip at 2:1 → victim settles, no arbitrage |
| `test_V11_reservationSettlesAfterPause` | PASS | Reservation `Settled` (not stranded), quota freed |
| `test_V14_operatorCannotDrainAnotherUsersOp` | PASS | Innocent victim settles, action happens |
| `test_P1_onePauseOpFiveVictims_allSettle` | PASS | 1 pause op + 5 victims → all settle, 5 fallback events, no profit |
| `test_D2loop_tenPauseSettlements_noResidueAccumulation` | PASS | 10 fallback episodes → SHORT_obs in band; settled-vs-charged gap bounded to pre-existing EP overhead (~445 gas/episode) |
| `test_V1_cancelInBundle_drainReproduced` | PASS | **DRAIN PIN (residual):** cancel still drains — R-23 cancel half OPEN |
| `test_V7a_multiOpBundle_oneCancelDrainsThreeVictims` | PASS | **DRAIN PIN (residual):** cancel multi-victim still drains |
| `test_V7b_triggerInMiddle_masksLaterVictim` | PASS | **DRAIN PIN (residual):** cancel trigger position still masks |
| `test_V9a_feeFlip_cancelBundle_profitableAt2to1` | PASS | **DRAIN PIN (residual):** cancel fee flip still profitable at 2:1 |
| `test_V15a_spenderRevokeInBundle_drainReproduced` | PASS | **DRAIN PIN (residual):** revoke still drains — R-23 revoke half OPEN |
| `test_V4_cancelBeforeHandleOps_baseOnlySettle_noDrain` | PASS | Negative control unchanged |
| `test_V5_paymasterPause_blocksValidation_noCharge` | PASS | Negative control unchanged |
| `test_V6_privilegeMatrix_triggerRequiresStreamOwner` | PASS | Negative control unchanged |
| `test_V10_honestOp_settlesNormally` | PASS | Negative control unchanged |
| `test_V12a_zeroAccruedQuota_settlesBaseOnly_noDrain` | PASS | Negative control unchanged |
| `test_V12b_expiredStream_rejectedAtValidation_noCharge` | PASS | Negative control unchanged |
| `test_V13_policyRevocation_blocksValidation_noCharge` | PASS | Negative control unchanged |
| `test_V15b_spenderRevokeBeforeHandleOps_blocksValidation` | PASS | Negative control unchanged |

**Fail-before verified:** on pre-fix code (`git stash` of the contract edits, test files kept) exactly the 8 flipped tests fail (V2, V3, V8, V9b, V11, V14, P1, D2-loop) and the other 13 pass. Stash restored afterwards; the final tree re-verified green.

## 3. New measurement file: `tests/regression/Phase8518C1Measurement.t.sol` (4 tests, 4 pass)

Direct C1/C2 measurements on the CH-48 rig (worst-case unit: entitlement + stream split + reservation + 2-call batch; burning-defender wrapper copied from the CH-48 file).

| Test | Measured | Floor | Headroom | Verdict |
|---|---|---|---|---|
| `test_C1a_burningDefender_pausedStreamFallback_opSucceeded` | 586,779 gas | 650,000 | 63,221 | PASS |
| `test_C1b_burningDefender_pausedStreamFallback_opReverted` | 624,635 gas | 650,000 | 25,365 | **C1 PASS** |
| `test_C1c_honestDefender_pausedStreamFallback_opReverted` | 599,587 gas | 650,000 | 50,413 | PASS |
| `test_C2_validateM2AfterD1` | 281,465 gas | 300,000 | 18,535 | **C2 PASS** |

Notes:
- C1b is the binding case (opReverted mode). An earlier run measured 624,667 (32 gas higher); the value is stable within ~32 gas across runs. The S3b N-S3-9 fear (~684k) does not materialize: the fallback path *replaces* the stream-debit work, so burning-defender + fallback (624,635) is cheaper than burning-defender honest (649,123).
- C1 M2 (289,426) includes the burning-wrapper forwarding overhead (CH-48 note: +5k–21k artifact); the honest worst-case M2 is 281,465 (C2 / CH-48 test 1 on the fixed code).
- In all three C1 tests the spend is recorded in full (`registry.getUserSpent > 0`) and the paused stream takes nothing (`stream.spent == 0` — base absorbs all).

## 4. Updated pre-existing tests (2 files)

### 4.1 `tests/regression/Remediation.t.sol`

- `test_regression_stream_pausedMidFlightPostOpReverts` → renamed **`test_regression_stream_pausedMidFlightFallsBackToBase`**. The in-bundle pause now settles base-only with exactly one `StreamPausedFallbackToBase` event; base absorbs the settled cost; stream untouched. (S2 §6.5 / S3b §5 reference the old name — the rename is recorded here and in the implementation report.)

### 4.2 `tests/regression/Phase858Sergeant1.t.sol`

- `test_oe1_crossBundleHaltAndRecovery`: was the **only** pre-existing failure on the branch (1 failing test in the first full-suite run). The halt + recovery cycle was driven by pause drains; pause no longer drains. Re-driven with **cancel** drains (the still-open half): 16 victims at 10 gwei, 0.0616 ether total unrecorded charge, halt trips, `_assertHaltedBundle` and `_recoverAfterHalt` pass unchanged. Cancel is one-shot per stream, so a fresh stream is re-linked after each drain (allowed while live because the linked stream is cancelled — `setStream` bypasses the CH-44 freeze for a cancelled link). New `_cancelOp` helper mirroring `_pauseOp`. Now passes.

## 5. Floors — all held, none lowered

| Floor | Value | Worst measured | Headroom | Status |
|---|---|---|---|---|
| Validation (M2) | 300,000 | 281,465 | 18,535 (6.2%) | HELD |
| postOp | 650,000 | 649,123 (burning defender, honest) | 877 | HELD |
| postOp + D2-P fallback | 650,000 | 624,635 (burning defender + fallback) | 25,365 | HELD |
| EIP-170 paymaster size | 24,576 B | 24,562 B | 14 B | HELD |

## 6. Bytecode sizes (`forge build --sizes`)

| Contract | Baseline | After | Delta |
|---|---|---|---|
| GasPassPaymaster | 24,562 B | 24,562 B | **+0 B** |
| GasPassPaymasterLib | 20,846 B | 21,188 B | +342 B |
| GasStreamController | 5,694 B | 5,947 B | +253 B |
| GasPassRegistry | 16,937 B | 16,937 B | 0 |
| SelfDefendingController | 10,893 B | 10,893 B | 0 |
| TrustRegistry | 6,253 B | 6,253 B | 0 |
| SponsorshipReservation | 11,154 B | 11,154 B | 0 |

## 7. What was NOT re-run, and why

- **Fuzz / invariant suites:** the existing Forge fuzz and invariant suites run as part of `forge test` (included in the 841 passing tests above). No new fuzz targets were added: the D2-P fallback is selector-exact on a single revert reason, and its behaviour is pinned deterministically by the 21-test regression file (including the 10-episode D2-loop residue check).
- **B2-9r re-enumeration over the D2 tree:** NOT done in this phase. B2-9r's proof stands for the baseline tree; the tree changed (D1+D2-P), so re-enumeration is required before any ship claim. Flagged as a condition in the final verdict; recorded as new ledger row B2-9r-D2 (NP).

## 8. Reproduction commands

```bash
cd ~/workspace/pharos-gaspass
export PATH="$HOME/.foundry/bin:$PATH"
forge test                                        # full suite: 841 passed, 0 failed, 2 skipped
forge test --match-contract Phase8518R23PauseFixTest -vv   # 21 new regression tests
forge test --match-contract Phase8518C1MeasurementTest -vv # C1a/b/c + C2 measurements
forge test --match-test test_oe1_crossBundleHaltAndRecovery -vv
forge build --sizes                               # bytecode sizes
cd sdk && npm run typecheck && npm test           # SDK: typecheck clean, 142/142
```
