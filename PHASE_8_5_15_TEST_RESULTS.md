# Phase 8.5.15 — Test Results

**Base:** `a6f0741`. **Merged tree:** S1 `fcaf1c8` + S2 `f608452` + S3
`58ef174`/`37c64fb`/`0dff7e1`, merged cleanly (no conflicts), plus two
coordinator changes (S3 sliver-test conversion; coordinator probe file).
**Local only. $0.**

## 1. Full suite — merged tree (coordinator-run)

- **Forge: 816 passed / 0 failed / 2 skipped, 59 suites** (exit 0).
  Base was 794/0/2, 52 suites. +22 new tests:
  - Sergeant 1: 5 (`Phase8515Sergeant1CH49CH51Test` 3 + `Phase8515Sergeant1RealEPTest` 2)
  - Sergeant 2: 8 (`Phase8515Sergeant2Test`)
  - Sergeant 3: 2 (`Phase8515Sergeant3Test`) + 3 (`Phase8515Sergeant3FixedTest`)
  - Coordinator probe: 4 (`Phase8515CoordinatorProbeTest` — 2 new probe
    tests + 2 inherited W1/W2 re-runs)
  - 794 + 22 = 816. Arithmetic exact.
- **SDK vitest (coordinator-run, `sdk/`): 142 passed / 142, 11 files.**
- **Size-guard suite** `Phase859SizeLimitTest`: 4/4 PASS (in the full run).

### First merged run (before the coordinator conversion) — recorded honestly
- 811 passed / **1 failed** / 2 skipped (814 total). The single failure
  was S3's `test_8515_D13_CH50_sliverReachableOnBase` failing with
  `CapRemovedWhileFunded` — the PREDICTED signal (the test's original
  form passes only while the hole is open; S2's fix closes it). Not a
  regression. The test was converted by the coordinator to assert the
  closure (see the fix report §4); the final run is 816/0/2.

## 2. Sergeant worktree suites (each sergeant-run, superseded by the merged run)

| Sergeant | Worktree suite | SDK |
|---|---|---|
| S1 (CH-49/CH-51) | 799/0/2, 54 suites (794 + 5) | 142/142 |
| S2 (CH-50/C12-05) | 802/0/2, 54 suites (794 + 8) | 142/142 (`npm ci` + `npm test`) |
| S3 (D-13/N-CFG-3) | 796/0/2, 53 suites (794 + 2) | 142/142 (via symlinked `node_modules`) |

## 3. Fail-on-old / pass-on-fixed evidence (per fix)

### CH-49 (S1) — measured on pristine `a6f0741` contracts first
| Test | Old code | Fixed code |
|---|---|---|
| `test_8515_ch49_burnBoundedByStipend` | M2 413,986 @60k burn → 554,109 @200k burn; delta **140,123** FAIL | 382,459 → 382,468; delta **9** PASS |
| `test_8515_plain_validateM2UnderFloor` (control) | 294,973 PASS | 278,846 PASS |
| `test_8515_window_validateM2UnderFloor` | 304,564 FAIL vs 300k | 284,416 PASS |

### CH-51 (S1)
| Test | Old code | Fixed code |
|---|---|---|
| `test_8515_realEP_windowFirstOp_postOpIsolated` (W1, real EP, 650k declared) | PASS (guard — records land; shipped stipends already suffice in production) | PASS |
| `test_8515_realEP_windowFirstOp_validationFloor300k` (W2, real EP, 300k declared) | FAIL — `FailedOp(0, "AA36 over paymasterVerificationGasLimit")` | PASS |
| Coordinator probe `test_probe_streamDailySpendLandsViaHandleOps` | (not run on old code — new coverage; W1 passing on old code shows the production path already worked) | PASS (`getDailySpent > 0`) |
| Coordinator probe `test_probe_streamDailySpendLandsAt300kValidation` | (not run on old code) | PASS (`getDailySpent > 0`, userTxCount 1) |

### CH-50 / C12-05 (S2) — proven via `git stash` (old tree vs fixed tree)
| Test | Old tree | Fixed tree |
|---|---|---|
| `test_8515_CH50_prefundedDraftCapZeroingReverts` | FAIL (update succeeded) | PASS |
| `test_8515_CH50_unfundedDraftZeroingThenLegacyFundReverts` | FAIL (deposit succeeded) | PASS |
| `test_8515_CH50_zeroCapBoundPolicyCannotGainLedgerBackingViaRebaseline` | FAIL (rebaseline succeeded, `E_p` became 0.0005 ether) | PASS |
| `test_8515_CH50_sliverEndToEndNowReverts` | FAIL ("DRAFT cap-zeroing over live funds must revert") | PASS |
| `test_8515_CH50_draftCapZeroingOverZeroDepositStillAllowed` | PASS | PASS |
| `test_8515_CH50_otherCapDraftZeroingStillExempt` | PASS | PASS |
| `test_8515_CH50_nonzeroCapLegacyFundStillUngated` | PASS | PASS |
| `test_8515_CH50_checkFundingGateReportsZeroCap` | PASS | PASS |

Exact 0.307-ether reproduction (S2, scratch test on old tree, deleted
before committing): op settled, deposit 10 → 9.6929695 ether,
`settledSpent` 0.3061845 ether, `target.value() == 1` — matches Closer 13
S2's 0.307068 ether within warm/cold-state noise. On the fixed tree the
same sequence reverts at `updatePolicy` before any op runs.

### D-13 / N-CFG-3 (S3) — base evidence + fixed-code re-derivation
| Test | Base `a6f0741` | Fixed code (`f608452` / merged) |
|---|---|---|
| `test_8515_D13_CH50_sliverReachableOnBase` (original form) | PASS (sliver reachable) | FAIL with `CapRemovedWhileFunded` — predicted signal; converted by the coordinator to assert closure (PASS on merged tree) |
| `test_8515_D13_FG7_stillBlocksNonDraftZeroing` (control) | PASS | PASS |
| `Phase8515Sergeant3FixedTest` (3 tests: e = 0 probe + control) | 3/3 PASS | 3/3 PASS (block is pre-existing check 10c, not S2's fix) |
| S2's 8 tests re-run by S3 | 4 pass / 4 fail | 8/8 PASS |

## 4. Sizes and gas (coordinator-measured on the merged tree)

- `forge build --sizes`: paymaster **24,562 B** (14 B margin under
  24,576); lib 20,846 B; registry 16,937 B. (Base: 24,557 / 20,563 /
  19,976.)
- Validation M2 (coordinator re-ran on merged tree): window **284,416**,
  plain **278,846**; CH-49 burn delta **9** (382,459 → 382,468).
- PostOp (CH-48 suite, green on merged tree): burning-registry 647,172,
  burning-defender 649,123, burning-all 585,081, honest 626,543 —
  unchanged from 8.5.13/Closer 13.

## 5. What was NOT re-run / limitations

- S2's full-suite (802/0/2) and SDK (142/142) numbers were NOT
  independently re-run by Sergeant 3 (only the targeted S2 contracts
  were re-run: 8/8 on fixed, 4/8 on base). The coordinator's merged-tree
  full run (816/0/2) and SDK run (142/142) supersede all worktree
  numbers.
- The forge-direct window postOp (671k, `SpendRecordFailed=1`) was NOT
  turned into a passing test — it is a cold-access-list measurement
  artifact; the production proof is the real-EP W1 test + coordinator
  probe. See the fix report §1/§5.
- No live-network, deployment, or Mainnet test was run (out of scope;
  local only).
