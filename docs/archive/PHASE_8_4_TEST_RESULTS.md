# Phase 8.4 Test Results

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689) — all tests local (anvil / Foundry), no live network calls except the two live-gate tests that are skipped by design.
- **Base commit:** `c961182` (Phase 8.3). Final runs by the coordinator on the quiesced tree.
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked — used per section below.

## 1. Final full regression (Locally verified)

### 1.1 Foundry — `forge test --fuzz-runs 1000`

```
export PATH="$HOME/.foundry/bin:$PATH"
forge test --fuzz-runs 1000
```

**Result: 536 passed, 0 failed, 2 skipped (538 total), 29 suites, ~184 s.**

Baseline (Phase 8.3): 478 passed, 0 failed, 2 skipped, 26 suites. Delta +58 tests (19 mandatory-reservation + 18 checkpoint + 11 T4-ext + 10 P84 gas).

**The 2 skipped tests (NOT hidden, NOT a pass-by-exclusion):** live-gate tests in `tests/security/NetworkSafetyGateRpc.t.sol` — `test_liveFullGatePassesAgainstAtlantic` and the second live-gate test — skipped by design unless `GASPASS_LIVE_GATE_TEST=1` is set. They call the live Atlantic RPC and must not run in a local-only phase. Same 2 tests were skipped at the Phase 8.3 baseline.

**Run history (honest record — the tree was edited concurrently by 3 sergeants):**
- Sergeant 2 baseline (before checkpoint change, tree already containing parallel P1 work): 487 passed / 1 failed / 2 skipped, 27 suites — the 1 failure was the pre-existing F-GAS-1 evidence test.
- Sergeant 2 mid-point (new contract + old test files): 39 failures, all "stream contributed 0 instead of live accrual" — the expected blast radius of the checkpoint change.
- Sergeant 3 first run: 478 passed / 39 failed — 13 in `GasStreamControllerTest` + ~25 stream-dependent, all F-STREAM-1, plus the 1 F-GAS-1 evidence test.
- Coordinator baseline (quiesced tree, before floor raise): 535 passed / 1 failed / 2 skipped — the single failure `tests/gas/GasProfilesPhase84.t.sol::test_p84_worstCase_validPath` (505,761 ≥ 500,000).
- Coordinator first run after the floor raise: 513 passed / 23 failed — all 23 traced to the raise (15 T4/T4-ext ops built with 500k postOp gas; 7 settled-amount assertions re-derived; 1 checkpoint formula) and fixed test-side with re-derived values, never by weakening an assertion. See §4.
- Coordinator final run (after all fixes): **536 passed / 0 failed / 2 skipped.**

### 1.2 SDK — Vitest + typecheck

```
cd sdk && npx tsc -p tsconfig.json --noEmit   # exit 0
cd sdk && npx vitest run                       # 127 passed, 0 failed, 9 files
```

Baseline (Phase 8.3): 120/120. Delta +7 (new `sdk/test/mandatory-reservation.test.ts`). Mid-phase the suite showed 3 failures (reservation tests + 2 anvil suites) after the floor raise — the local-deploy fixture declared `paymasterPostOpGasLimit: 500_000n`, below the new 600k floor; fixed by updating the fixture to 600_000n. Final: **127/127**.

### 1.3 Dashboard — typecheck + production build

```
cd app && npm run typecheck   # exit 0
cd app && npm run build       # exit 0 (chunk-size warning only, pre-existing)
```

### 1.4 Build

```
forge build   # exit 0 (pre-existing vm.warp lint warnings only)
```

## 2. New test suites (Locally verified)

### 2.1 Mandatory reservation — `tests/regression/MandatoryReservation.t.sol` (19 tests, 19 pass)

Covers: zero reservation address; `reserve:false` (direct-op equivalent); SDK-disabled equivalent (contract path; SDK file covers the flag); unauthorized relayer; duplicate signature (see note below); replay attempt; wrong policy/user binding; expired authorization (expired reservation); concurrent reservation attempts; reservation cancellation (released/failed) and settlement; direct UserOp without reservation; non-mandatory pass (positive control); valid-reservation pass; enabling-is-tightening / disabling-needs-pause; under-reserved incl. 1 wei; `hasValidReservation` unit.

**Fail-on-old-code proof (Sergeant 1):** with ONLY the enforcement call in `validatePaymasterUserOp` disabled (all other Phase 8.4 code present), **12 of 19 tests fail** ("next call did not revert as expected") and 6 pass (positive controls and checks not depending on enforcement). Enforcement restored immediately after (grep-verified). On unmodified Phase 8.3 code the tests cannot even compile (no `requiresReservation` field exists) — the mechanism itself is the fix.

**"Duplicate signature" note:** GasPass `paymasterData` is registry-only by design — there is NO paymaster signature to duplicate. The replay/duplicate surface is the `userOpHash` (hash-once-ever reservation + EntryPoint account nonce), which is what the tests prove. No signature-duplication test is possible, and none was faked.

### 2.2 Mandatory reservation (SDK) — `sdk/test/mandatory-reservation.test.ts` (7 tests, 7 pass)

`execute({reserve:false})` → `ReservationRequiredError`, no submission, no quota moved; `reservation.enabled:false` → same; no layer wired → same (and re-wire restores the default path — F-8.4-2 regression); default `execute()` under a mandatory policy succeeds end to end via the fake bundler and the reservation settles; duplicate reserve → `ReservationAlreadyExistsError`; replay of the same signed op → EntryPoint nonce rejection, target executed exactly once; unauthorized relayer (reserver role revoked) → `ReservationCallerNotAuthorizedError`.

### 2.3 Stream checkpoint — `tests/regression/StreamCheckpoint.t.sol` (18 tests, 18 pass)

| Test | Property pinned |
|---|---|
| `test_checkpoint_neverCheckpointedReadsZero` | Fail-closed staleness: live accrual invisible until first checkpoint |
| `test_checkpoint_normalAccrualBeforeAndAfter` | Checkpoint materialises exactly `rate × elapsed`; second checkpoint adds exactly `rate × Δt`; event emitted |
| `test_checkpoint_multipleCheckpoints` | 5 checkpoints exact; `spent` subtracted from latest checkpoint |
| `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` | Stale checkpoint refuses an op live accrual would admit (`InsufficientDailySpend`); one checkpoint admits it; under-admission gap pinned |
| `test_checkpoint_validationWarpIndependentWithStream` | T1-extension: validation identical before/after +1 day warp with a linked, checkpointed stream |
| `test_checkpoint_streamCancellation` | Cancel materialises first (forfeited = true remainder 0.13, checkpoint event = total 0.15); checkpoint on cancelled reverts; base-only validation after cancel |
| `test_checkpoint_streamEnd` | Accrual frozen at `endTime` across checkpoints; `validUntil` still clamps to stream end |
| `test_checkpoint_rateChanges` | Distinct rates checkpoint exactly per-rate; pause = effective rate 0, resume restarts exactly (no on-chain rate setter exists) |
| `test_checkpoint_concurrentUserOps` | T8 mirror through the checkpoint: 2 ops, same snapshot, stream never over-drawn, base absorbs remainder, overshoot ≤ 1 × `maxSpendPerTx` |
| `test_checkpoint_maximumQuotaBoundary` | Cap boundary: spend exactly cap succeeds, cap+1 reverts (Invariant IV) |
| `test_checkpoint_replay` | Same-block replay no-op; backwards time-travel no-op; forward advance exact |
| `test_checkpoint_unauthorizedCheckpoint` | Attacker CAN checkpoint (permissionless by design) but value == true live accrual only; unknown/cancelled revert |
| `test_checkpoint_postOpSettlementUsesCheckpoint` | Uncheckpointed accrual is NEVER spent (stream `spent` capped at checkpoint total despite far larger live accrual); spendable after a later checkpoint |
| `test_checkpoint_spendRequiresCheckpoint` | `spendFromStream` reverts on uncheckpointed accrual; succeeds after checkpoint |
| `testFuzz_checkpointMonotoneExact` | Fuzz (256 runs; 1000 in the full run): checkpoint never decreases, never exceeds cap, equals `min(cap, rate × elapsed)` exactly |
| `testFuzz_checkpointSpendNeverExceedsAvailable` | Fuzz: spend never exceeds checkpointed available (Invariant IV) |
| `testFuzz_checkpointOverflowRevertsAndPreserves` | Fuzz: overflowing checkpoint reverts (Panic 0x11), stored checkpoint preserved, no quota credited |
| `testFuzz_checkpointPauseNeverAccrues` | Fuzz: no accrual while paused; exact after resume; checkpoint never decreases |

**Fail-on-old-code proof (Sergeant 2):** a 3-test probe file using ONLY pre-8.4 APIs was run against a pristine Phase 8.3 checkout (`git worktree` of `c961182`): all 3 FAILED there, while the equivalent assertions pass in the new suite (`test_probe_neverCheckpointedReadsZero` — FAIL `1000 != 0`; `test_probe_staleRefusesLiveAdmittableOp` — FAIL "next call did not revert as expected"; `test_probe_validationWarpIndependentWithStream` — FAIL). The probe worktree was removed afterwards; the probe file itself is not committed (it duplicates the new suite and cannot compile against the new contract).

**Updated existing tests (same property, new mechanism — NO assertion weakened):** 38 tests across 8 files, each gained a `stream.checkpointStream(streamId)` call after the warp/creation that used to feed live accrual. Asserted values identical to before: `tests/unit/GasStreamController.t.sol` (14), `tests/regression/ERC7562Remediation.t.sol` (3), `tests/regression/Remediation.t.sol` (7), `tests/regression/RemediationR1.t.sol` (7), `tests/regression/RemediationPostOpGas.t.sol` (2), `tests/integration/GasPassIntegration.t.sol` (4), `tests/attacks/RemediationAdversarial.t.sol` (3), `tests/attacks/AttackArena.t.sol` (1).

### 2.4 T4 inclusion extensions — `tests/integration/EntryPointInclusion.t.sol` (17 tests, 17 pass)

6 pre-existing T4 tests untouched and passing; 11 new `test_t4ext_*`. Full per-case results in the implementation report §3. Every case driven through the real canonical EntryPoint v0.7.0 bytecode (etched fixture, codehash pinned), except 6b (the `postOp` guard, tested directly at `postOp` level, NOT via `handleOps` — labelled as such).

### 2.5 Gas profiles — `tests/gas/GasProfilesPhase84.t.sol` (10 tests, 10 pass)

Method A (`gasleft()` deltas), reservation layer wired. Final measured values in `PHASE_8_4_GAS_REPORT.md`. The worst-case test now checkpoints the stream after the warp so it measures the TRUE worst case (540,810 gas postOp) instead of the degraded no-checkpoint path (505,761).

## 3. Targeted re-runs (Locally verified)

| Command | Result |
|---|---|
| `forge test --match-path "tests/gas/*"` | 22 passed, 0 failed (P84 10 + GasProfiles + ReservationGas) |
| `forge test --match-contract GasProfilesPhase84Test -vv` | 10 passed; per-path logs recorded (§5) |
| `forge test --match-contract GasStreamControllerTest` | 24 passed, 0 failed |
| `forge test --match-test "stream\|Stream"` | 61 passed, 0 failed |
| `forge test --match-test "test_t4"` | 17 passed, 0 failed |
| `forge test --match-test test_t9_validationAndPostOpGasBelowFloors -vv` | Pass; validation 207,742 / postOp 381,550 reproduced exactly |
| `forge test --match-path tests/regression/MandatoryReservation.t.sol` | 19 passed, 0 failed |
| `forge test --match-path tests/regression/StreamCheckpoint.t.sol` | 18 passed, 0 failed |
| `forge test --match-path tests/integration/EntryPointInclusion.t.sol` | 17 passed, 0 failed |
| 9 affected Foundry suites (unit stream, ERC7562 remediation, Remediation, R1, PostOpGas, adversarial, integration, AttackArena, new checkpoint suite) | 150 passed, 0 failed |
| `python3 scripts/erc7562_timestamp_scan.py` | Exit 0 — 35 occurrences, all classified, bytecode counts match |
| ABI determinism (all four generators, run twice) | `md5sum -c` OK ×4 |

## 4. Failures found during this phase and how they were closed (all test-side)

| Failure | Cause | Fix (no assertion weakened) |
|---|---|---|
| 39 stream-test failures mid-phase | Checkpoint change: uncheckpointed streams read 0 | Tests updated to checkpoint first (same properties) |
| `test_p84_worstCase_validPath` 505,761 ≥ 500,000 (F-GAS-1) | Worst-case postOp above the old floor | Floor RAISED to 600,000 (coordinator decision, §2 of implementation report); worst-case test now checkpoints to measure the true worst case (540,810 < 600,000) |
| 15 T4/T4-ext failures after the floor raise: `PmPostOpGasTooLow(500000, 600000)` | Test ops declared 500k postOp gas, below the new floor | `_buildOp` now declares 600,000 (one helper, all 15 tests) |
| 5 T4 expiry tests surfacing as `FailedOpWithRevert(AA33)` instead of `FailedOp(AA32)` | Floor check runs before the expiry check in validation | Same `_buildOp` fix — the ops now reach the expiry check |
| 7 settled-amount assertions off by exactly 0.0001 ether per op | Reserve grew 0.0005 → 0.0006 ether | Values re-derived from the new reserve (0.00164→0.00184 ×2; 0.00182→0.00202; attack-9 0.0005→0.0006 / 0.006→0.0062; split 0.1505/0.2505→0.1506/0.2506; 4-op sum `4 * 500_000 gwei`→`4 * 600_000 gwei`; checkpoint op-2 `SETTLED_PER_OP − 0.00028`→`− 0.00018`) |
| 3 SDK reservation tests + 2 anvil suites: `ConfigurationError: paymasterPostOpGasLimit 500000 is below the enforced floor 600000` | Local-deploy fixture declared 500k | Fixture `paymasterPostOpGasLimit: 600_000n` (`sdk/examples/local-deploy.ts:458`) |

## 5. Gas measurement log (final run, `forge test --match-path "tests/gas/GasProfilesPhase84.t.sol" -vv`)

```
P84 validate normal (base-only): 186448
P84 validate stream (1h accrued): 225750
P84 validate NFT entitlement: 203329
P84 validate reservation (base-only): 191440
P84 validate reservation (with-stream): 230742
P84 validate revoked policy (gas-to-revert): 36035
P84 validate expired entitlement: 200845
P84 postOp success (base-only): 386251
P84 postOp revert (cancelled stream, opSucceeded): 95233
P84 postOp revert (cancelled stream, postOpReverted retry): 86248
P84 validate worst-case valid path: 252511
P84 postOp worst-case valid path: 540810
```

## 6. Not tested / externally blocked

- **Live safe-mode bundler acceptance (T13):** Not tested — no safe-mode bundler exists for Atlantic; needs a Debug-API endpoint, testnet wallet, PHRS. Static + construction evidence only (T2 scan exit 0).
- **Live Atlantic deployment / inclusion:** Not tested — no deployment in this phase. The 2 live-gate tests are skipped by design.
- **Per-transaction gas limit:** Not tested — unmeasured; needs Atlantic measurement.
- **End-to-end stream-backed op through the SDK flow (F-STREAM-1):** Not tested — no production checkpoint caller exists yet; the test-level proof (hand-placed checkpoints) does not substitute for it. Required follow-up.
- **Relayer flow (options A–D):** Not tested — no relayer code exists; threat model only.
