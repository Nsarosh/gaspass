# Adversarial tests — GasPass Phase 8.5.25, Sergeant 2

Attacks the detector in `~/workspace/8525-detector/` (read as-is, never
modified). All files in this directory are Sergeant 2's own work.

## Status — RUN (Phase 8.5.81, 2026-12-11)

Authored 2026-12-09 (originally NOT RUN — copy/run was blocked by an
execution-risk safeguard; that record is history). Re-run in the
8.5.81 FINAL A-Z pass from the worktree root
(`python3 -m unittest discover -s detector/tests_adversarial`):
**85 tests, 83 passing, 2 failing** (Candidate B, 2026-12-11) — the
2 failures are exactly the remaining `TestExpectedFail*` findings:
F3 (2 of 3 fallback events unshipped on-chain) and F7 (mid-plan
floor/trunc divergence when δ>H), both honest pins. F2 (fallback
storm now exits 4 by default), F4 (SpendSettledAfterRevoke watched)
and F6 (foreign-policy events filtered) were fixed in Candidate B
and their tests now pass. Findings 8 and 9 were fixed in 8.5.81.
The detector suite (`detector/tests`, 394 tests) and monitor suite
(`detector/monitor/tests`, 57 tests) pass in full. (Counts at that
2026-12-11 HEAD: detector 419, intelligence 40, monitor 59, all passing;
adversarial baseline unchanged at 83/85. CI now enforces this
baseline via `scripts/check_adversarial_gate.py`.)

## Layout

| File | What it is |
|---|---|
| `test_adversarial.py` | Fake-transport + fake-HTTP adversarial suite (no node needed). 78 tests: boundaries, stale RPC, wrong addresses, malformed/RPC failure, state changes, surplus/halt transitions, FP/FN, recovery mismatch, read-only guarantee, design-choice attacks. |
| `DetectorVerifyAdversarial.t.sol` | Forge cross-checks for Finding 7 (Python floor vs Solidity trunc in the mid-window plan; RecoveryPlan revert when δ>H). |
| `mocks/MockEntryPoint.sol` | Adversarial EntryPoint double for the REAL paymaster (normal / gas-burn / gasleft-discriminated balanceOf). |
| `DeployRealPaymaster.s.sol` | Deploys the REAL GasPassPaymaster on anvil with the mock EntryPoint. |
| `test_real_paymaster.py` | Anvil tests: detector CLI vs the REAL paymaster (healthy/bricked edges, gas-cap asymmetry, gasleft inconsistency, no-funds-moved). |

## How to run (after the user go-ahead)

0. Complete the detector copy into this worktree (the first attempt was
   partial — only `detector/` landed). From the worktree root:
   ```
   cp -r ~/workspace/8525-detector/tests/detector tests/
   cp -r ~/workspace/8525-detector/tests/test_detector.py tests/
   cp -r ~/workspace/8525-detector/scripts/DetectorVerify.sol \
         ~/workspace/8525-detector/scripts/RecoveryPlan.sol \
         ~/workspace/8525-detector/scripts/DeployDetectorMocks.s.sol scripts/
   cp -r ~/workspace/8525-detector/DETECTOR_REPORT.md .
   ```
   Verify the copy against the original with `sha256sum` before running.
   (The partial `detector/` copy already present was NOT checksum-verified;
   re-copy it too, with `cp -r`, not `cp -a`, which failed on ownership.)

1. Baselines first (confirm the detector works at all):
   ```
   export PATH="$HOME/.foundry/bin:$PATH"
   python3 tests/test_detector.py -v
   forge test --match-contract DetectorVerifyTest -vv
   ```

2. This suite (fake transport, no node):
   ```
   python3 tests_adversarial/test_adversarial.py -v
   ```
   Expected outcome on the CURRENT detector: every `TestPassing*` test
   passes; every `TestExpectedFail*` test FAILS or ERRORS (each maps to a
   Finding in `ADVERSARIAL_RESULTS.md`). Any other failure is either a
   regression or a Sergeant-2 static-analysis error — investigate it.

3. Forge cross-checks:
   ```
   forge test --match-contract DetectorVerifyAdversarialTest -vv
   ```

4. Real-paymaster anvil tests:
   ```
   python3 tests_adversarial/test_real_paymaster.py -v
   ```
   (Starts its own anvil on a free port; needs forge/cast/anvil on PATH.)

## Expected-fail map (Finding -> test)

| Finding | Severity | Tests |
|---|---|---|
| 1 — uncaught exceptions on malformed payloads | MEDIUM | `TestExpectedFailCrashes::test_f1_*`, `test_f1b_*` |
| 2 — fallback storm exits 0 | MEDIUM | `test_f2_fallback_storm_exits_nonzero` |
| 3 — 2 of 3 fallback events unshipped | MEDIUM | `test_f3_unshipped_events_have_no_onchain_definition` |
| 4 — SpendSettledAfterRevoke not watched | LOW-MED | `test_f4_revocation_settlement_is_watched` |
| 6 — foreign-policy events counted | LOW | `test_f6_foreign_policy_events_not_counted` |
| 7 — mid-plan floor/trunc divergence (δ>H) | LOW | `test_f7_mid_diverges_when_delta_gt_halt_odd` (+ forge file) |
| 8 — registry/streamController never code-checked | LOW | `test_f8_*` |
| 9 — future block timestamps accepted | LOW | `test_f9_future_block_timestamp_rejected` |

Findings 5 (zero-stream noise), 10 (reorg), 11 (paused+healthy) are
pinned by PASSING tests that document the current behaviour — they are
design/policy decisions, not code bugs, and need an owner decision rather
than a code fix. Finding 12 (real-paymaster gas-cap asymmetry) is covered
by `test_real_paymaster.py` (tests 5–6), which assert the detector fails
closed on the real contract.
