# Phase 8.3 — Test Results

- **Date:** 2026-12-07
- **Run by:** Phase 8.3 coordinator (all commands below were executed by the coordinator unless marked "sergeant-reported")
- **Environment:** local only — Foundry 1.10.1, Node, anvil. No deployment, no transactions, no live network.
- **Baseline (Phase 8.2):** forge 434 passed / 0 failed / 2 skipped, 23 suites; SDK vitest 83 passed / 0 failed, 7 files.

---

## 1. Contracts — `forge build`

| Command | Exit code | Result |
|---|---|---|
| `forge build` | 0 | Build succeeds. Lint warnings only — pre-existing `environment-read-across-mutation` warnings on `vm.warp(block.timestamp + …)` in test files (e.g. `tests/unit/SponsorshipReservation.t.sol:397`). No errors. |

## 2. Contracts — full Foundry suite

| Command | Exit code | Result |
|---|---|---|
| `forge test --fuzz-runs 1000` | 0 | **478 tests passed, 0 failed, 2 skipped (480 total), 26 suites, 173.28 s** (265.16 s CPU time) |

Baseline was 434/0/2 in 23 suites. The +44 are the new Phase 8.3 tests (28 ERC-7562 remediation + 10 DepositInfo + 6 EntryPoint inclusion), all passing. No existing test was skipped, deleted, or had an assertion weakened; 14 existing tests were rewritten to the design-mandated R2/R3/R5/R6 mechanism, each still asserting the same security property through the new enforcement point.

### 2.1 Invariants

| Command | Exit code | Result |
|---|---|---|
| `forge test --match-path "tests/invariants/*"` | 0 | **2 suites, 2 test functions passed, 0 failed, 0 skipped** (153.39 s) |

14 invariant assertions across the 2 suites, all passing (counted by the coordinator from the test sources):

- Core (`GasPassInvariants`): `invariant_spendPerTxBounded`, `invariant_sponsorBudgetBounded`, `invariant_settledOpsAreValidatedOps`, `invariant_settledSpendWithinWorstCasePerOp`, `invariant_replayNeverDoubleCounts`, `invariant_streamNeverExceedsCap`, `invariant_perUserCapBounded`, `invariant_pausedPolicySpendIsFrozen`, `invariant_failedOpsStillCounted` (9)
- Trust (`TrustInvariants`): `invariant_denylistedIsAlwaysDenied`, `invariant_triggeredImpliesNotTrusted`, `invariant_trustedImpliesNoTriggerAndListed`, `invariant_unknownNeverTrustedUnlessExplicitlyAllowed`, `invariant_verifiedEvidenceRequiresVerifiedOutcome` (5)

The TrustInvariants run alone shows runs: 256, calls: 128,000, reverts: 0.

### 2.2 Attack Arena + adversarial

| Command | Exit code | Result |
|---|---|---|
| `forge test --match-path "tests/attacks/*"` | 0 | **3 suites, 36 tests passed, 0 failed, 0 skipped** |

Breakdown by file (counted by the coordinator): `AttackArena.t.sol` 10 tests, `RemediationAdversarial.t.sol` 17 tests, `ReservationRace.t.sol` 9 tests.

### 2.3 New Phase 8.3 contract tests

| File | Tests | Result |
|---|---|---|
| `tests/regression/ERC7562Remediation.t.sol` | 28 | All pass. T1 (×2), T3 (×6), T5 (×5), T6 (×3), T7 (×2), T8 (×3), T9 (×1), T11 (×2), T12 (×1), R9 (×3). |
| `tests/unit/DepositInfo.t.sol` | 10 | All pass. Deposit/stake/unstaked/insufficient/zero/not-configured/reverting/truncated/selector. |
| `tests/integration/EntryPointInclusion.t.sol` | 6 | All pass, against etched canonical EntryPoint v0.7.0 bytecode (fixture codehash pinned). T4: executes within `validUntil`, rejects past `validUntil`, past policy-expiry clamp, past auth-expiry clamp, succeeds at exactly `validUntil`, real `getDepositInfo` read. |

### 2.4 T2 timestamp scan

| Command | Exit code | Result |
|---|---|---|
| `python3 scripts/erc7562_timestamp_scan.py` | 0 | **33 `block.timestamp` tokens across 7 contracts, all classified; bytecode TIMESTAMP counts match source counts exactly.** Validation-path residue is exactly two items: `GasPassPaymaster.sol:1345` `_packValidationData` (legacy-84-byte path only) and `GasStreamController.sol:383` `_accruedTotal` (R4 irreducible residue). |

### 2.5 T9 gas (measured)

| Measurement | Value | Floor |
|---|---|---|
| Validation gas | 207,742 | < 300,000 ✓ |
| postOp gas | 381,550 | < 500,000 ✓ |

Measured via single-test run with `-vv` (auditor + Sergeant 2, identical). Note: the GAS_REPORT §10 worst paths (218,488 / 436,706) were **not** re-measured post-redesign and remain the standing worst-path figures; postOp floor headroom on the worst path is 17%.

### 2.6 Flakiness

Sergeant 1's first forge run showed 3 flaky time/warp-sensitive failures that passed on rerun (tests around authorization/policy expiry and CrossFeature S9, since rewritten to clamp assertions by Sergeant 2). The auditor ran three consecutive full `--fuzz-runs 1000` runs: **478/0/2 every time**. The coordinator's independent run: **478/0/2**. No rerun variance. **No flakiness found.**

---

## 3. SDK — typecheck + Vitest

| Command | Exit code | Result |
|---|---|---|
| `npx tsc -p tsconfig.json --noEmit` (in `sdk/`) | 0 | **0 errors** |
| `npx vitest run` (in `sdk/`) | 0 | **120 tests passed, 0 failed, 8 files** (16.05 s) |

Per file: inspection 18, reservation 18, sponsored-call 7, postop-accounting 14, userop 24, errors 22, validation 13, spend-settled 4. Baseline was 83 in 7 files. The +37 are: 10 P0 gas regression tests + 18 reservation-client tests + 9 116-byte migration tests. Run twice back-to-back at 111/111 (pre-migration) and re-run by the coordinator at 120/120 (post-migration). **0 weakened, 0 skipped.**

Notable anvil integration results inside the suite (real contracts + real `handleOps`, no bundler):
- `reservation.test.ts` — "reserves before submission and settles after inclusion": reservation settles under the final hash; new 116-byte assertions on the submitted op. PASS.
- `sponsored-call.test.ts` — full round-trips (foo/bar execute, settle, exact reserve-inclusive accounting). PASS.
- `postop-accounting.test.ts` — a real sponsored op settles with the reserve-inclusive invariant (no undercounting). Measured on the run: actual=506907215942382, reserve=500000213000000, stream=0, base=1006907428942382, mode=opSucceeded. PASS.

## 4. Dashboard — typecheck + build

| Command | Exit code | Result |
|---|---|---|
| `npm run typecheck` (in `app/`) | 0 | **0 errors** |
| `npm run build` (in `app/`) | 0 | **Build succeeds** (5.34 s). Chunk-size warning only (index chunk 779.37 kB > 500 kB; pre-existing, unchanged). |

## 5. ABI reconciliation

| Check | Result |
|---|---|
| `SpendSettled` inputs (inspection ABI + app ABI) | **8 inputs**: `policyId`, `user`, `userOpHash`, `mode`, `actualGasCost`, `streamPortion`, `basePortion`, `postOpGasReserveCost` — verified by the coordinator in both `sdk/src/inspection-abis.generated.ts` and `app/src/abis.generated.ts` |
| `getDepositInfo` | Present in inspection + app ABIs (2 occurrences each: function + selector reference) |
| `expiresEpoch` | Present in `sdk/src/reservation-abi.generated.ts` |
| `legacyPaymasterDataAllowed`, `SpendSettledAfterRevoke`, `checkEntitlementWithExpiry`, `streamEndTime`, `rollover`/`currentHour`/`isPolicyActiveStored` | Present in the generated files (auditor-verified) |
| Regeneration determinism | **PASS** — fresh `forge build`, then all four generators (`sdk generate:abis`, `generate:inspection-abis`, `generate:reservation-abi`, `app generate:abis`); second regeneration byte-identical (md5 OK ×4, verified by the auditor and re-verified by the coordinator) |
| `sdk/src/abis.generated.ts` scope | Registry full ABI + paymaster/registry error fragments only, by design (header documents this) — the paymaster's events live in the inspection ABI, which is why `postOpGasReserveCost` count is 0 in that file and 1 in each of the other two |

## 6. 116-byte encoding — byte-for-byte verification (coordinator, independent)

| Check | Result |
|---|---|
| `cast abi-encode "f(bytes32,uint48)" 0x0000…0001 1800000000` | `0x0000…0001` + `0x0000…6b49d200` (64 bytes) |
| viem `encodeAbiParameters` (what the SDK uses) | **Identical 64-byte hex** |
| SDK test assertion | `encodePaymasterData` output == viem `encodeAbiParameters` output (asserted in `sdk/test/userop.test.ts`) |
| Contract parser | `_parseUserOp` (`GasPassPaymaster.sol:1097-1113`) `abi.decode`s `[52:84]` as `policyId`, `[84:116]` as `uint48`; layout 20+16+16+64 = 116 confirmed |
| Anvil integration | 116-byte data accepted by the real contract parser via real `handleOps` (reservation + sponsored-call tests) |

## 7. SDK ↔ contract integration tests

Covered by the Vitest suite (§3): reservation client against real contracts on anvil + in-process fake bundler (18 tests), sponsored-call round-trips via real `handleOps` (7 tests), postOp accounting on real settlement (14 tests). All pass. No live-network integration exists or is claimed.

## 8. Failures

**None.** Every suite above passed with 0 failures on the coordinator's runs. The only failures observed anywhere in Phase 8.3 were:
- Sergeant 1's first forge run: 3 flaky time/warp-sensitive failures in the parallel sergeant's in-flight contract work — all green on rerun, did not reproduce in 3 subsequent full runs by the auditor or the coordinator's independent run (see §2.6).
- Sergeant 1's ABI-sync incident: first ABI generation ran against a stale `out/` after the parallel contract edits added `expiresEpoch`; the suite failed 10/18 with struct fields shifted by one slot. Fixed by rebuilding from current source and regenerating all three ABI files; suite went green (111/111 twice). Process lesson recorded: re-run all four generators after any contract change.

## 9. Before / after summary

| Suite | Before (Phase 8.2) | After (Phase 8.3) |
|---|---|---|
| `forge test` | 434 passed, 0 failed, 2 skipped, 23 suites | **478 passed, 0 failed, 2 skipped, 26 suites** |
| `forge test --fuzz-runs 1000` | 434 passed, 0 failed | **478 passed, 0 failed** |
| Invariant assertions | 9 core + 5 trust | 14 total (9 + 5), all passing |
| Attack Arena / adversarial | 10/10, 17/17 | 10/10, 17/17 (+ ReservationRace 9/9) |
| SDK `vitest run` | 83 passed, 0 failed, 7 files | **120 passed, 0 failed, 8 files** |
| SDK `tsc --noEmit` | exit 0 | exit 0 |
| Dashboard `typecheck` / `build` | exit 0 / exit 0 | exit 0 / exit 0 |
| T2 timestamp scan | did not exist | **exit 0, 33 tokens classified** |
| T9 gas | validation/postOp below floors (Phase 7) | **207,742 / 381,550, both below floors** |

No test was removed, skipped, downgraded, loosened, or replaced with an easier test to obtain these results.
