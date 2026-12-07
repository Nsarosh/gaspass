# Phase 8.5.6 — Reproducible Test Results

**Phase:** 8.5.6 Root-Cause Remediation & Security Architecture Closure.
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `f776954` (Phase 8.5.7, DESIGN FAIL).
**Mode:** DESIGN ONLY. No production-contract or SDK changes. No deployment, no live transactions, no Mainnet, no PHRS, no paid services/APIs. Budget $0. Foundry 1.10.1, solc 0.8.24, Cancun.
**Labelling:** a test is listed as RUN only if it was executed in this phase (or in a cited phase, with that phase named). A test specification is NOT a test result. A passing unit test is NOT an integration proof.

## 0. Measurement basis — read this first

1. **Pinned contracts.** All 8.5.6 measurements are against contracts byte-identical to the 425d262 / e6c549d state (the 8.5.4 design / 8.5.4 re-audit state). The live working tree's `contracts/` were modified mid-phase by another agent (Phase 8.5.8, currently **non-compiling at `GasPassPaymaster.sol:1331`**); no 8.5.6 measurement depends on that working tree. The 8.5.5 suite re-runs initially failed only because their remappings point at the live repo — repointing them to the pinned contracts restored 13/13 and 10/10 (S1).
2. **VM restart wiped `/tmp` mid-phase (R-38, demonstrated live).** `/tmp/s856-s2/`, `/tmp/s856-s3/`, `/tmp/855-oe1/`, `/tmp/u7-harness/` and `/tmp/s854-reaudit/` no longer exist as live directories. Durable copies survive at `~/workspace/854-reaudit-backup/`, `~/workspace/855-backup/` (52M, 1,750 files) and `~/workspace/856-s1-work/` (S1's test file + trace script). **Consequence for this document:** S2's and S3's test logs (`/tmp/s856-s2/test-run.log`, `/tmp/s856-s3/run4.log`, `/tmp/s856-s3/full.log`) are LOST to the wipe. Their results are reported here as recorded in their deliverables (which were written and verified by read-back before the wipe); the logs themselves cannot be re-read. S1's harness was rebuilt after the wipe and its test file survives durably.
3. **Canonical EntryPoint.** S2's TN10 tests run against the canonical EntryPoint v0.7.0 etched live (codehash-pinned). S1's tests run against the pinned harness contracts + the canonical EntryPoint fixture (`tests/fixtures/entrypoint-v07-runtime.hex`).
4. **Gas price 1 gwei** throughout, unless stated.

## 1. Sergeant 1 — float / B-DRAIN / FRAME (RUN)

Harness: disposable `/tmp/s856-s1/` (rebuilt from `~/workspace/854-reaudit-backup/harness/` after the wipe; durable backup `~/workspace/856-s1-work/S856S1Float.t.sol`, `analyze_traces.py`). Commands from `/tmp/s856-s1/` with `export PATH="$HOME/.foundry/bin:$PATH"`.

| Command | Result | What it proves |
|---|---|---|
| `forge test --match-test "test_s856_" -vv` | **9 passed, 0 failed** (F1, F1-protected, F2, F3, F4, F4b, F6, F8, F9) | Float rule, revert boundary, false-halt, masking, cold/warm, evaluateAndTrip loop cost, pause-drain economics — all measured |
| `forge test --match-contract "^G8Test19B$" -vv` | **11 passed, 0 failed** (values exact vs GAS_METHODOLOGY §1.1) | 19B independently reproduced in this phase (8.5.5 did NOT re-run it) |
| `forge test --match-contract "GasProfilesPhase84Test" -vv` | **13 passed, 0 failed** (validation worst 263,370; postOp opReverted 590,104; tripwire 565,984; settle-revert 477,488; valid path 560,325) | P84 worst cases reproduced |
| `forge test --match-contract "^S1Oe1Probe$" -vv` | O-E1 probe **2/2 PASS** (op2 actualGasCost 418,674,000,000,000 wei == deposit delta; SpendSettled 0; PostOpRevertReason 1) | Trigger class re-demonstrated; owner-gated boundary unchanged |
| `cd /tmp/855-oe1-pinned && forge test` | **13 passed, 0 failed** (8.5.5 OE1 prototype, pinned contracts) | §9b redesign engages (second independent prototype) |
| `cd /tmp/u7-pinned && forge test` | **10 passed, 0 failed** (8.5.5 U7 harness, pinned contracts) | U-7 falsification harness reproduces |

**Key measured values (S1):** trip at 241 poisoned bundles, 39,542,064 wei unaccounted, inside `(H_halt, H_halt + one per-op charge]`; unprotected drain linear, 256 bundles, 40.6M+ wei and growing, no ceiling (§9b halt ≈ 244× reduction in per-epoch exposure at R1); F2 reconstruction residual 9,714 gas (masking direction, within the 11,000 epsilon); preOpGas 63,422 (nonce 0) vs 46,322 (nonce 1), Δ exactly 17,100; F3 delivered-formula false-halt on a legitimate 0.05 ether withdrawal (+48,830,000,000,000,000 wei > H_halt); F9 pause-drain: victim charge 418,674 gwei, beneficiary receipt 557,872 gwei, tx gas 550,349, operator net −131,675 gas; F6 FRAME 6,569 cold = 6,569 warm; F8 `evaluateAndTrip` W=86400 = 3,485,829 gas.

**Known harness artifact (not a finding):** the 6 inherited 19B tests in the S1Oe1Probe file FAIL with `FailedOpWithRevert(0, "AA33 reverted", …)` — the file's setUp re-points the rig's stream controller. The probe's own 2 tests PASS.

## 2. Sergeant 2 — channels / theorem / B-FUND (RUN)

Harness: disposable `/tmp/s856-s2/` (**log lost to the /tmp wipe — see §0.2**; results as recorded in the deliverables, verified by read-back before the wipe). Canonical EntryPoint fixture sha256-verified against the pinned hash.

| Command | Result | What it proves |
|---|---|---|
| `cd /tmp/s856-s2 && ~/.foundry/bin/forge test` (re-run at close to confirm) | **36 passed, 0 failed, 0 skipped** (33 in `tests/S856S2.t.sol` + 3 in `tests/TN10.t.sol`) | Channel inventory cross-checks, B-FUND falsification, value-out paths, withdrawStake reentrancy |

**Key measured values (S2):** CH-32 PROVEN by test (`recordSpend` unconstrained `amount` → shared `_totalSpent` inflation halts every policy via `checkGlobalCaps`); T-N5b PROVEN by execution (`setTokenPolicy` is a no-op on-chain — validation outcome bit-identical across rebinds); T-N10 settles N10 (3 tests): `withdrawStake` reentrancy NOT EXPLOITABLE by a non-owner attacker — re-entrant second withdrawal fails (canonical EntryPoint zeroes stake before transfer; `onlyOwner` independently blocks it); legitimate withdrawal completes exactly once; missing `nonReentrant` is defence-in-depth only. Pause-drain (OUT-8): 406,483 / 406,679 gwei per paused-stream op in real `handleOps`, zero ledger recording, bypassing GATE-HOT custody entirely.

## 3. Sergeant 3 — config / ledger / architecture (RUN)

Harness: disposable `/tmp/s856-s3/harness/` (**logs lost to the /tmp wipe — see §0.2**; results as recorded in the deliverables, verified by read-back before the wipe). Repo `contracts/` unmodified by S3.

| Command | Result | What it proves |
|---|---|---|
| `cd /tmp/s856-s3/harness && forge test --match-contract "S856" --fuzz-runs 1000` | **45 passed, 0 failed** (34 unit + 11 fuzz × 1,000 runs) | Config boundary tests (zero caps, zero windows, `maxSpendPerTx == 0`, funding-time vs update-time validation), fuzz/invariant |
| `cd /tmp/s856-s3/harness && forge test --fuzz-runs 256` (full baseline incl. all pre-existing suites) | **646 passed, 0 failed, 2 skipped (648 total)**, 36 suites, 148.94 s | Full baseline regression with the S856 tests included |

**Key measured values (S3):** a 100-ether worst-case op validates against a zero-cap policy (S856-CFG-01 — `maxSpendPerTx == 0` = unlimited, PROVEN live); S3-N6 demonstrated live (closer 6): a FUNDED (10-ether) policy can be paused → `maxSpendPerTx` lowered to 0 → reactivated, and a 2-ether op (above the old 1-ether cap) then validates; FZ-2 decomposition measured (103 mutating / 151 implemented / 197 S2-method / 242 ABI — ABI confirms 103 mutating exactly).

**Two test failures during S3's development were S3's own test bugs**, fixed by correcting the tests (zero-cap "raise to 1" is tightening, not loosening; the 100-ether S3-N6 op hit the quota check before check 8) — both corrections sharpen the findings and are recorded in CONFIG_SCHEMA §11. The 2 skipped tests in the full run are pre-existing skips, not new.

## 4. Adopted results (other phases — cited, not re-run here)

| Source | Result | Adopted for |
|---|---|---|
| Phase 8.5.5 regression tests (`7275456`) | **38 test executions, 0 failures** (several "passing" tests are falsification tests — they pass by demonstrating a violation) | U-7 falsification (tests 3–9), OE1 prototype (13/13, also re-run by S1 §1), channel inventory cross-check |
| Phase 8.5.7 T-N10 (`f776954`, `phase-8.5.7/T_N10_EVIDENCE.md`) | **6/6 PASS** against the real canonical EntryPoint v0.7.0 (live runtime bytecode etched, codehash pinned); harness `/tmp/857-tn10/tests/attacks/TN10WithdrawStakeReentrancy.t.sol` | N10 exploitability REFUTED; N-B29-1 DISCHARGED; B-2″ clause (3) reentrancy half PASS for the `withdrawStake` deviation |
| Phase 8.5.7 T-N5b (`f776954`, `phase-8.5.7/T_N5B_EVIDENCE.md`) | **4/4 PASS** against shipped code; harness `/tmp/857-tn5b/tests/regression/TN5b.t.sol` | CH-3 DELETED as vacuous; N-B29-2 DISCHARGED; B-2″ clause (1) loses the CH-3 exception |
| 8.5.4 re-audit S1 gas reproduction (`e6c549d`) | 19B 11/11 PASS, values exact | Gas baseline (reproduced again by S1 §1) |

**Note on 8.5.7's harnesses:** `/tmp/857-tn10/` and `/tmp/857-tn5b/` were ephemeral; whether they survive the same VM restart that wiped `/tmp/s856-s2/` and `/tmp/s856-s3/` was not verified in this phase. Their evidence lives in the committed 8.5.7 reports (`phase-8.5.7/T_N10_EVIDENCE.md`, `T_N5B_EVIDENCE.md`, commit `f776954`).

## 5. Specified, not run (not coverage)

| Item | Status | What would close it |
|---|---|---|
| F-U7-1…7 (falsification tests for the §7 treatment) | SPECIFIED, not run | Needs the §7 treatment implemented in a disposable harness; design-only phase |
| T-N1 (two full Option B units; N1/N2 demonstrated by execution) | SPECIFIED, not run | Needs the per-policy deployment procedure written first (ARCHITECTURE §5 specifies it; 8.5.7's recommended next phase) |
| 15B/16B/17B (binding-path gas + validation-worst incl. the lower-side check) | SPECIFIED, not run | Measurement program on the shipping binary; 16B sets δ and the validation-floor margin |
| 14B–22B gas program as a whole | SPECIFIED, not run (except 19B reproduced 11/11 and F8 partial 21B) | Execute the program (8.5.7 ranks it last among design candidates — measurement execution, not design — but it is the only route to D-10 coefficients) |
| Full 21B (evaluateAndTrip trip path + setter interactions) | SPECIFIED; **partially measured** by F8 (loop cost only, 3,485,829 gas at W=86400) | Full test incl. the trip decision and threshold/window setters |
| F-B29-10 (full shared-operator adversarial test) | SPECIFIED; **partially measured** by F9 (real-paymaster pause-drain economics, equal prices) | Full version needs a live fee spread + self-hosted bundler + operator-as-bundler end-to-end |
| F-B29-11/12 | SPECIFIED, not run | Out of this phase's scope |
| R-OE1-11 (B-DRAIN closing test) | SPECIFIED, not run | Needs B code that does not exist |
| T-N1 deployment procedure execution | SPECIFIED, not run | Procedure specified (ARCHITECTURE §5); not deployment-tested |

## 6. Totals (executed in this phase, by sergeant)

| Sergeant | Command(s) | Passed | Failed | Skipped |
|---|---|---|---|---|
| S1 (float/gas) | `test_s856_` (9) + 19B (11) + GasProfiles (13) + S1Oe1Probe (2) + OE1 pinned re-run (13) + U7 pinned re-run (10) | **58** | 0 (+6 inherited 19B fails in the probe file — known harness artifact, §1) | 0 |
| S2 (channels/B-FUND) | `forge test` in `/tmp/s856-s2/` | **36** | 0 | 0 |
| S3 (config/ledger/arch) | `S856` fuzz (45) + full baseline (646) | **691** | 0 | 2 (pre-existing) |
| **This phase, new + re-run executions** | | **785** | **0** | **2** |
| Adopted (8.5.5 regression) | 38 executions | 38 | 0 | — |
| Adopted (8.5.7 T-N10 + T-N5b) | 6 + 4 | 10 | 0 | — |

**Reading the totals honestly.** The 785 counts executions, not distinct properties: S3's 646 is a full-baseline regression (mostly pre-existing suites), and S1's 23 pinned re-runs repeat 8.5.5 suites. What is NEW evidence in this phase: S1's 35 new tests (9 S856 + 11 19B reproduction + 13 GasProfiles + 2 probe), S2's 36, S3's 45 S856 tests. The falsification tests (U-7 tests 3–9, F3, CH-32) "pass" by demonstrating a violation — their passing is evidence of the defect, not of the system's health.

## 7. What the tests do NOT establish

- No test establishes that B-DRAIN v2 as delivered works — it is REFUTED as unimplementable (S1-N2/S1-N3); the §9b redesign's engagement is measured in disposable prototypes only.
- No test establishes U-7 closure — full closure within the current architecture is REFUTED; only the masking bound is PROVEN, under a SPECIFIED (unbuilt) treatment.
- No test establishes B2-9 completeness — the inventory is NOT PROVEN; 41 channels are enumerated, and no independent re-enumeration has yet found nothing further.
- No test was run against the live 8.5.8 working tree (non-compiling); all measurements are against pinned contracts.
- The S2/S3 test logs are lost to the /tmp wipe (§0.2); their results rest on the deliverables' records, not on re-readable logs.

*End of test results. No repo file modified except this deliverable; no transaction, key, or PHRS used; $0.*
