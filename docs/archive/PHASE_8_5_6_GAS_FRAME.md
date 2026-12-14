# Phase 8.5.6 — FRAME and Gas Measurement Report (Sergeant 1: part C)

- **Repo:** `~/workspace/pharos-gaspass/`, base HEAD `7275456` (Phase 8.5.5, DESIGN FAIL).
- **Mode:** DESIGN ONLY / measurement. No production-contract or SDK changes. No deployment, no live transactions, no Mainnet, no PHRS, no paid services/APIs. Budget $0.
- **Harness:** disposable, `/tmp/s856-s1/` (rebuilt from `~/workspace/854-reaudit-backup/harness/` after a VM restart wiped `/tmp`; durable backup of my test file + trace script at `~/workspace/856-s1-work/`). All measurements are against the **pinned contracts** (byte-identical to the 425d262 / e6c549d state). The live working tree's `contracts/` were modified mid-phase by another agent (Phase 8.5.8 work, currently non-compiling at `GasPassPaymaster.sol:1331`); none of my measurements depend on that working tree.
- **Labelling:** every value below is labelled **MEASURED** (executed in this phase), **REPRODUCED** (executed by an earlier phase and re-executed here), **ESTIMATED** (derived by arithmetic from measured values with stated assumptions), **CONDITIONAL** (holds only under a stated condition), or **UNVERIFIED** (no execution exists). A test specification is NOT a test result.
- **Units:** gas, 1 gwei gas price unless stated. R1 fixture values.
- **Trace tool:** `/tmp/s856-s1/analyze_traces.py` (backup at `~/workspace/856-s1-work/analyze_traces.py`) — parses `-vvvv` traces (innerHandleOp / validatePaymasterUserOp / postOp try frames, preOpGas from innerHandleOp args, preCost from the postOp call args) and recomputes K, FRAME, OVH, F_preamble, penalty, F_epilogue against GAS_METHODOLOGY §§1–4.

## 0. Executive verdicts

| Item | Verdict |
|---|---|
| 19B reproduction | **REPRODUCED 11/11** — values exact vs GAS_METHODOLOGY §1.1 (see §2) |
| FRAME failure (6,545–6,644 vs the ≤5,000 bound) | **Reconciled: the ≤5,000 bound is REFUTED as a bound.** FRAME is a constant ~6.6k regardless of state; the first-op cold premium lives in preOpGas / call / postOp, not in FRAME (§4, §5) |
| 700k `pmPostOpGasLimit` floor | **RETAINED** — passes on every basis including the worst case (486,006 with the S1-N7 correction, headroom ≥30.6%); 650k passes the frame basis but fails the delta basis — **do NOT recommend lowering** (§9) |
| 650k floor | **CONDITIONAL** — passes on the true-frame basis (31.30%/27.55% headroom), fails on the delta basis (7.62%/3.88%) |
| Measurement basis | **Frame basis governs; Method A is a comparison artefact** that overstates the real postOp by ~148k gas (frame) / ~159k (delta) (§1) |
| 14B–22B program | **Not executed** (except 19B reproduced and F8 partial 21B) — remains SPECIFIED (§12) |

## 1. Measurement basis (read this first — everything else depends on it)

1. **Frame basis governs.** FRAME is the true `_postExecution` entry overhead, measured from the postOp try frame inside a real `handleOps` call: FRAME = (gas at `_postExecution` entry) − (gas at the postOp try frame) − (other accounted terms), per GAS_METHODOLOGY §§1–4. The binding postOp on this basis is **431,206 gas** (real handleOps try frame).
2. **Method A is a comparison artefact, not a measurement of the binding path.** Method A (the delta between two whole-`handleOps` runs) overstates the real postOp by **~148k gas (frame) / ~159k (delta)** (§6). The design's 612,104/624,104 are REFUTED as measurements; they remain valid only as conservative upper bounds (8.5.3-B).
3. **Foundry resets the warm/cold access list at each top-level call boundary.** A value measured in a standalone `forge test` call is therefore a **cold** measurement for the first access in that call; within one `handleOps`, the second op sees the first op's warm state. Single-op and multi-op numbers are not directly comparable without stating the rig (§5).
4. **Penalty identity.** `actualGasCost` passed to postOp = `preOpGas + K + callUsed + postOpTry + F_preamble + penalty + F_epilogue` (with the sign conventions of GAS_METHODOLOGY §3). The identity closes exactly (gap G = 0) on all 7 variants below — this is the internal consistency check on every recompute.
5. **Gas price 1 gwei** throughout; all wei figures are gas × 1 gwei.

## 2. 19B reproduction — 11/11 PASS (REPRODUCED)

Command: `forge test --match-contract "^G8Test19B$" -vv` → **11 passed, 0 failed.** Values exact vs GAS_METHODOLOGY §1.1:

| Variant | A (actualGas) | Status |
|---|---|---|
| control 100k | 725,345 | MATCH |
| control 100k pm700k | 730,345 | MATCH |
| control batch 100k | 733,167 | MATCH |
| control uncapped 2M | 915,345 | MATCH |
| primary revert 500k | 775,052 | MATCH |
| secondary success 500k | 773,167 | MATCH |
| real split (reverted) | 818,283 | MATCH (postOp try frame 431,206) |

(11 tests = 7 variants + 4 harness/control tests in the contract. The 8.5.5 phase did NOT re-run 19B; this is the current independent reproduction.)

## 3. The 6-variant recompute — ALL MATCH the 8.5.4 methodology exactly

Fresh `-vvvv` traces regenerated in `/tmp/s856-s1/traces/` and recomputed by `analyze_traces.py`. Every column matches GAS_METHODOLOGY §§1–4 (FRAME, OVH rounded, F_preamble, penalty, F_epilogue, K, callUsed, postOpTry, preOpGas). The penalty identity closes exactly on all 6 (gap G = 0).

| Variant | FRAME | OVH | F_pre | Penalty | F_epi | K | callUsed | postOpTry | preOpGas | validateFrame |
|---|---|---|---|---|---|---|---|---|---|---|
| control 100k | 6,569 | 1,100 | 1,259 | 37,926 | 5,310 | 331 | 27,418 | 341,729 | 316,682 | 256,750 |
| control 100k pm700k | 6,569 | 1,100 | 1,259 | 42,926 | 5,310 | 331 | 27,418 | 341,729 | 316,682 | 256,750 |
| control batch 100k | 6,644 | 1,101 | 1,261 | 37,526 | 5,383 | 331 | 31,413 (executeBatch) | 341,729 | 320,907 | 260,756 |
| control uncapped 2M | 6,569 | 1,100 | 1,259 | 227,926 | 5,310 | 331 | 27,418 | 341,729 | 316,682 | 256,750 |
| primary revert 500k | 6,545 | 696 | 1,257 | 76,906 | 5,288 | 4,351 | 3,832 (RevertTarget, call reverts immediately) | 371,496 | 317,210 | 257,278 |
| secondary success 500k | 6,644 | 1,101 | 1,261 | 77,526 | 5,383 | 331 | 31,413 | 341,729 | 320,907 | 260,756 |

Notes (MEASURED):
- FRAME spans **6,545–6,644** across variants — the range the 8.5.4 re-audit reported. The variation is in the epilogue path (5,288–5,383), not in any cold-access term.
- The pm700k variant differs from control 100k **only** in the penalty (+5,000 = 10% of the 50,000 unused-gas difference) — a clean confirmation of the penalty formula.
- The uncapped 2M variant differs from control 100k **only** in the penalty (+190,000 = 10% of 1,900,000 unused) — same confirmation at the other extreme.
- The primary-revert variant's K = 4,351 (vs 331) is the revert-path constant, and its callUsed = 3,832 reflects the immediate revert — both accounted, both closing the identity.
- The batch variant's callUsed = 31,413 is `executeBatch` vs `execute` (27,418) — a +4,000-ish execution-path difference, measured, not assumed.

## 4. FRAME reconciliation — the ≤5,000 bound is REFUTED; FRAME is constant

The 8.5.4 re-audit reported FRAME 6,545–6,644 against a design assumption `EP_OVERHEAD ≤ 5,000` (S1-N6). This phase investigated the failure independently and the reconciliation is:

1. **FRAME is constant across cold/warm state.** F6 (§5) measures FRAME = **6,569 for both the cold first op and the warm second op** in the same bundle. The EntryPoint frame overhead does not depend on state warmth.
2. **The first-op cold premium (~8,200 gas by opcode accounting, S1-N6) lives in preOpGas, call, and postOp — not in FRAME.** F6 decomposes the 341,912-gas cold-vs-warm delta into: preOpGas Δ 158,222 (validation cold access: paymaster validate Δ 126,500 + account validate ~31,722), account execution cold access Δ 24,400, postOp ledger first-writes Δ 179,700, offset by the penalty Δ −20,410 (§5). None of it is FRAME.
3. **Therefore the ≤5,000 bound is REFUTED as a bound on the true overhead.** The design's error was attributing the cold premium to `EP_OVERHEAD`. The corrected model: FRAME ≈ 6,545–6,644 (MEASURED, variant-dependent within a 99-gas band) **plus** separately-accounted cold-access terms in preOpGas/call/postOp. D-10's "all toward masking (never creep)" claim is false for this term (S1-N6) — the cold premium is a real cost that must be carried in the coefficient, not absorbed into a masking allowance.
4. **What this changes:** nothing in the floor verdict (§9) — the floor passes with the corrected model. What it changes is the accounting: any future coefficient work (15B/16B) must model cold access as a preOpGas/call/postOp term, not as FRAME.

## 5. F6 cold-vs-warm decomposition — both identities close exactly (MEASURED)

Test: `test_s856_f6_cold_vs_warm_first_op` (PASS). Two-op bundle, non-extended rig, same bundle, same policy:

| Quantity | op1 (cold) | op2 (warm) | Δ (op1 − op2) |
|---|---|---|---|
| A (actualGas) | 716,784 | 374,872 | **341,912** |
| preCost | 338,055 | 155,433 | 182,622 |
| preOpGas | 310,306 | 152,084 | 158,222 |
| innerHandleOp | 373,619 | 169,519 | 204,100 |
| K | 331 | 331 | 0 |
| callUsed | 27,418 | 3,018 | 24,400 |
| postOpTry | 339,301 | 159,601 | 179,700 |
| FRAME | 6,569 | 6,569 | 0 |
| F_preamble | 1,259 | 1,259 | 0 |
| penalty | 38,169 | 58,579 | −20,410 |
| validateFrame | 250,371 | 123,871 | 126,500 |

**Both identities close exactly:**
- ΔA = ΔpreCost + ΔpostOpTry + Δpenalty = 182,622 + 179,700 − 20,410 = **341,912** ✓
- ΔpreCost = ΔpreOpGas + ΔK + ΔcallUsed = 158,222 + 0 + 24,400 = **182,622** ✓

**FRAME invariance (PROVEN, measured):** F(op1) == F(op2) == 6,569. The EntryPoint frame overhead is constant across cold/warm; the cold premium is in validation cold access (paymaster validate Δ 126,500 + account validate ~31,722), account execution cold access (24,400), and postOp ledger first-writes (179,700), offset by the penalty (−20,410).

### 5.1 Finding S856-WARM — the loop-1-warming explanation is REFUTED (MEASURED)

The pre-wipe session hypothesised that op1's gap vs the single-op control was "loop-1 validation warming". Controlled comparison refutes it:

- Same-rig single-op control (`G8Test19BBaseline`, non-extended rig): A = **716,781**.
- F6 op1 (same rig, first op of a 2-op bundle): A = **716,784**.
- **Loop-1 warming effect = −3 gas (≈ 0).** REFUTED.
- The 8,561-gas op1-vs-control gap seen with the extended rig (op1 = 725,348 ≈ single-op control 725,345) is the **allowlist-size effect** (extended: 2 targets / 3 selectors; non-extended: 1 target / 2 selectors), not warming. **Measured: allowlist effect 8,564 gas; warming −3 gas.**
- The real cold-vs-warm signal is ΔA = 341,912 **within** the bundle (same rig) — the decomposition above.

## 6. P84 worst cases (MEASURED)

Test: `test_p84_postOp_worstCase_opReverted` (`GasProfilesPhase84Test`, 13/13 PASS in that suite):

| Quantity | Measured | Reference |
|---|---|---|
| validatePaymasterUserOp frame | [256,877] | GAS_METHODOLOGY §1.3 exact ✓ |
| postOp opReverted frame | [579,479] | 19B §5.2: 579,467 — 12-gas difference from the reservation amount, immaterial ✓ |
| Method A delta (postOp opReverted) | 590,104 | — |
| Method A overstatement vs the real binding try frame 431,206 | frame 148,273; delta 158,898 | GAS_METHODOLOGY §0: ~148k / ~159k ✓ |

The Method A overstatement is confirmed on current traces: **~148k (frame) / ~159k (delta)**. Any floor or bound derived from Method A alone inherits that overstatement — which is why the frame basis (§1) governs.

GasProfiles suite values (REPRODUCED, 13/13): validation worst 263,370; postOp opReverted 590,104; tripwire 565,984; settle-revert 477,488; valid path 560,325.

## 7. F2 settled-op charge decomposition (MEASURED, from traces/f2.txt + EntryPoint source)

Test: `test_s856_f2_revert_boundary_halt_flag_rolls_back` (PASS). Settled op:

| Quantity | Measured |
|---|---|
| actualGasCost passed to postOp | 74,077 |
| Deposit delta | 175,454 |
| Difference (F_preamble + T) + penalty | 101,377 |
| Penalty cross-check | ≈ 68,972 vs implied 68,848 — **Δ 124 gas (≈ 0.07%)**, within F_preamble path variance |

Poisoned op (first op): postOp-received actualGasCost 91,177; deposit delta 175,745 — the reverted-postOp charge includes the failed try's gas + re-run overhead + penalty, capped at prefund. The 124-gas residual is a **measured** calibration residual for the exact-charge reconstruction (float document §5.2), not a gap in the identity: the penalty identity closes exactly on the 19B variants (§3); the F2 residual is the reconstruction's `tGas` timing sensitivity, bounded by the 11,000 design epsilon (my F2 calibration: 9,714 gas; 8.5.5 prototype: 6,776 gas/op).

## 8. F8 — evaluateAndTrip loop cost (MEASURED; partial 21B)

Test: `test_s856_f8_evaluate_and_trip_loop_cost` (PASS):

| Call | W | Gas (MEASURED) |
|---|---|---|
| `evaluateAndTrip` | 86,400 (1 day) | **3,485,829** |
| `evaluateAndTrip` | 600 | 55,259 |
| `getSpendRate` | 86,400 | 3,458,183 |

This confirms S3-N10's ~3M estimate empirically (measured, not estimated). It is a **partial** measurement of 21B (the loop cost), not the full 21B test: the full test must also cover the trip decision path and the threshold/window setter interactions. Requirements measured: `vm.warp(1_700_000_000)` must precede `_deployRig` (at the default timestamp the loop runs once), and the threshold must be nonzero (threshold 0 early-returns before the loop — `evaluateAndTrip` L565–573). Practical consequence: a 1-day `evaluateAndTrip` call costs ~3.49M gas — it cannot be called inside a UserOp validation path and must be an off-chain/bot call; the on-chain trip input must be a cheaper signal (this is a design constraint for B-DRAIN's trigger, not a verdict on the mechanism).

## 9. 700k floor verdict — RETAINED (MEASURED on every basis)

| Basis | Binding postOp | 700k headroom | 650k headroom | Verdict |
|---|---|---|---|---|
| Frame basis (real handleOps try frame) | 431,206 | 36.21% / 32.73% | 31.30% / 27.55% | 700k PASS; 650k PASS |
| Delta basis (Method A) | 590,104 | 14.22% / 10.74% | 7.62% / 3.88% | 700k PASS; 650k FAIL |
| Worst case incl. S1-N7 correction (B-DRAIN v2 X_p update, three-counter first debit) | 486,006 | ≥30.6% | — | 700k PASS |
| 8.5.5 prototype heaviest postOp (test 12) | actualGas 707,291 fits the 650k floor declaration | — | — | Floor declaration vs actualGas is a different question from the try-frame fit; the 600k declaration was correctly rejected (`PmPostOpGasTooLow`, test 13) |

**Verdict: RETAIN the 700k floor.** It passes on every basis, including the 486,006 worst case with the S1-N7 correction (headroom ≥30.6%). **Do NOT recommend lowering to 650k:** 650k passes the frame basis but fails the delta basis, and the delta basis is the conservative bound a floor should respect (a floor that fails its conservative basis is not a floor). The design's 612,104/624,104 remain valid as conservative upper bounds, not as measurements.

**S1-N7 note (carried):** the delivered B-DRAIN +5,000 assumes warm SSTORE; first write is 20,100 if counters are separate; worst-case binding 486,006 vs the 15B criterion 470,906. The floor passes either way (≥30.6% headroom).

## 10. Validation floor (CONDITIONAL PASS, carried)

The 300k validation floor is CONDITIONAL PASS (B-LEDGER 10.34%, ~1,031 gas margin; B-SLIM 12.47%). The margin (~1,031 gas) is thin (R-27, Medium, OPEN) and the lower-side check (§4.3 of the float document) adds validation-path cost that 16B must measure. Nothing in this phase changes the floor; 16B is the test that would.

## 11. Measured / estimated / conditional / unverified table

| Value | Figure | Label |
|---|---|---|
| 19B 11/11 A values (§2) | exact vs methodology | **REPRODUCED** |
| FRAME 6,545–6,644; F_preamble 1,257–1,261; F_epilogue 5,288–5,383; OVH 696–1,101 | §3 table | **MEASURED** |
| Binding postOp (real handleOps try frame) 431,206 | §3, §6 | **MEASURED** |
| Penalty identity closes (gap G = 0) on all 6 variants | §3 | **MEASURED** |
| FRAME invariance cold vs warm (6,569 = 6,569) | §5 | **MEASURED** |
| Loop-1 warming −3 gas; allowlist effect 8,564 gas | §5.1 | **MEASURED** |
| Method A overstatement ~148k frame / ~159k delta | §6 | **MEASURED** |
| P84 frames (validate 256,877; postOp opReverted 579,479) | §6 | **MEASURED** |
| F2 settled-op penalty residual 124 gas (0.07%) | §7 | **MEASURED** |
| F8 evaluateAndTrip 3,485,829 gas (W=86400) | §8 | **MEASURED** |
| 700k floor headroom (frame 36.21%/32.73%; delta 14.22%/10.74%) | §9 | **MEASURED** (on stated bases) |
| 650k floor (frame PASS / delta FAIL) | §9 | **CONDITIONAL** (passes frame, fails delta) |
| 300k validation floor (B-LEDGER 10.34%, ~1,031 gas margin) | §10 | **CONDITIONAL PASS** |
| ADDON_GAS = 90,600 | carried from 8.5.4 | **PROVISIONAL** (carried, not re-measured) |
| `EP_OVERHEAD` / `CALL_OVERHEAD` coefficients | — | **ESTIMATED** (S1-N6: cold-first-op correction ~8,200 vs the ≤5,000 assumption; F6 shows the cold premium lives in preOpGas/postOp, not FRAME) |
| Reconstruction-error coefficients μ (≈ 0.020 worst-case / ≈ 0.001 refined) | — | **ESTIMATED** (two independent calibrations: F2 9,714 gas; prototype 6,776 gas/op; a bound needs 15B/16B) |
| preOpGasEst single-value calibration | 26,322 (= 46,322 − 20,000 preVerificationGas) | **CONDITIONAL** (calibrates the steady state only; first op of an account mis-estimates by +17,100 — float document S856-NEW-1) |
| 15B/16B/17B/21B (full) / 14B–22B program | — | **UNVERIFIED** (specified, not executed) |

## 12. Unmeasured items (carried honestly)

| Item | Status | What would close it |
|---|---|---|
| 15B (B-unit binding path, single-balance first debit 441,556–444,306) | SPECIFIED, not run | Execute against the shipping paymaster with a B-DRAIN ledger write in postOp |
| 16B (validation worst, incl. the lower-side check) | SPECIFIED, not run | Measure `validatePaymasterUserOp` with the two-sided check on the shipping paymaster; sets δ and the validation-floor margin |
| 17B (B-unit binding path, three-counter first debit 458,906–465,906) | SPECIFIED, not run | As 15B, with three-counter accounting |
| 21B (full: evaluateAndTrip trip path + setter interactions) | SPECIFIED; **partially measured** by F8 (loop cost only) | Full test incl. the trip decision and threshold/window setters |
| 14B–22B program as a whole | SPECIFIED, not run (except 19B reproduced 11/11) | Execute the program (8.5.7 ranks it last among design candidates — measurement execution, not design — but it is the only route to D-10 coefficients) |
| μ coefficients (D-10) | ESTIMATED | 15B/16B measurement |
| `EP_OVERHEAD` / `CALL_OVERHEAD` coefficients | ESTIMATED | Cold-access decomposition across more paths (F6 covers one bundle shape) |

## 13. Test commands and outputs

All from `/tmp/s856-s1/` with `export PATH="$HOME/.foundry/bin:$PATH"` (Foundry 1.10.1, solc 0.8.24, cancun). Full suite for this phase:

```
forge test --match-test "test_s856_" -vv          # 9 passed, 0 failed (F1, F1-protected, F2, F3, F4, F4b, F6, F8, F9)
forge test --match-contract "^G8Test19B$" -vv     # 11 passed, 0 failed
forge test --match-contract "GasProfilesPhase84Test" -vv  # 13 passed, 0 failed
forge test --match-contract "^S1Oe1Probe$" -vv    # O-E1 probe 2/2 PASS (6 inherited 19B fail — known harness artifact)
```

Trace generation for the recompute (§3, §5–§7):

```
forge test --match-contract "^G8Test19B$" --match-test "<variant>" -vvvv
forge test --match-contract "GasProfilesPhase84Test" --match-test "test_p84_postOp_worstCase_opReverted" -vvvv
forge test --match-contract "^S856S1FloatTest$" --match-test "test_s856_f6_cold_vs_warm_first_op" -vvvv
forge test --match-contract "^S856S1FloatTest$" --match-test "test_s856_f2_revert_boundary_halt_flag_rolls_back" -vvvv
```

Traces in `/tmp/s856-s1/traces/`; recompute script `/tmp/s856-s1/analyze_traces.py` (durable backup `~/workspace/856-s1-work/analyze_traces.py`).

Note: `--match-test "…$"` anchors match ZERO tests in this Foundry version; `--match-test` alone also matches the baseline contract's copies — always pin the contract with `--match-contract`.

**Cross-references.** Float/solvency proof, B-DRAIN v2 defence-in-depth, actor model, revert-boundary analysis and the F9 economics: `PHASE_8_5_6_FLOAT_PROOF.md`. 8.5.5 evidence: `PHASE_8_5_5_OE1_EVIDENCE.md`, `PHASE_8_5_5_U7_CLOSURE.md`, `PHASE_8_5_5_PROOF_LEDGER.md`. 8.5.7 updates (T-N10 6/6, T-N5b 4/4, ledger recount 85 rows): `phase-8.5.7/FINAL_REPORT.md`, `phase-8.5.7/PROOF_LEDGER_UPDATE.md`.
