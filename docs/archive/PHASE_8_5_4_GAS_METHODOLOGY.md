# Phase 8.5.4 — Gas Measurement Methodology (Reproducible, Frame Basis)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Source:** Sergeant 1 gas remeasurement (`/tmp/854-drafts/S1_GAS.md`), which independently
reproduced the Phase 8.5.3-B G-8 test-19 harness this session (11/11 tests + RealSplit +
GasProfiles baseline, all values exact). This document is the coordinator synthesis: the
method, the measurements, the floor decisions, and what remains unmeasured.
**Prior docs:** `PHASE_8_5_3B_G8_TEST_19B.md` (test 19B, commit `d7129ac`),
`PHASE_8_5_3_GAS_ANALYSIS.md` (design gas figures, commit `6580af5`),
`PHASE_8_5_2_G8_MEASUREMENT.md` (G-8 test 19, commit `d1a56ee`).

## 0. Method: frame basis governs, Method A is a comparison artefact

**Frame basis** = gas read from Foundry `-vvvv` trace frames (`innerHandleOp`,
`validatePaymasterUserOp`, `postOp` try frames). **Method A** = `gasleft()`-delta on a
directly-called `postOp`. Method A overstates the real `postOp` cost by **~148k gas
(frame) / ~159k (delta)**, proven by traces: Foundry resets the warm/cold access list
at each top-level call boundary (e.g. `isStreamCancelled` [26,073] cold on first call
vs [2,073] warm inside `handleOps`), plus a ~21,100 direct-call frame surcharge.
**Every figure in this document is on the frame basis unless explicitly labelled
"delta basis (inflated, for comparison)". No design figure in the 8.5.4 package may
cite a Method A delta as a true cost** (B-13).

**Harness:** disposable copy `/tmp/853b-measure/` (survived from 8.5.3-B; backup
`~/workspace/853b-measure-backup/G8Test19B.t.sol` — NOTE: the backup is the earlier flat
version; the `/tmp` copy is the refactored `G8Test19BBase` version. Both produce the
values below; this session re-ran the `/tmp` copy).
**Environment:** Foundry 1.10.1 (commit `7c15a1dd`), solc 0.8.24, optimizer 200 runs,
Cancun, `block.basefee = 0`, fee 1 gwei (`maxFeePerGas = maxPriorityFeePerGas` =
1,000,000,000) — so gas units = wei / 1e9 exactly. Local Foundry EVM only (no RPC,
no fork, no broadcast, no PHRS).
**Commands (run from `/tmp/853b-measure`, all PASS this session):**

```bash
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract "^G8Test19B$" -vv
forge test --match-contract "^RealSplitProbe$" --match-test "test_real_split_reverted" -vv
forge test --match-contract "GasProfilesPhase84Test" -vv
forge test --match-contract "^G8Test19B$" --match-test "test_19b_control_100k_pm700k|test_19b_control_batch_100k|test_19b_control_uncapped_2M|test_19b_primary_revert_500k|test_19b_secondary_success_500k" -vvvv
forge test --match-contract "^RealSplitProbe$" -vvvv
forge test --match-contract "GasProfilesPhase84Test" --match-test "test_p84_postOp_worstCase_opReverted" -vvvv
```

**Run logs (this session):** `/tmp/854-drafts/traces/` (`variants-854.txt`,
`realsplit-854.txt`, `gp10-854.txt`); copies in `~/workspace/854-runs-19b-rerun/`
(the `/tmp` copy is ephemeral — the workspace copies are the durable record).
**Repo state:** `git status` clean (no repo file modified by the measurement work).

## 1. Independent reproduction of 19B (all values exact)

### 1.1 Harness suite — 11/11 PASS

`forge test --match-contract "^G8Test19B$" -vv` — **11 passed, 0 failed** (identical
to the 19B doc §5.1). Event values reproduced exactly (spot table; full log in
`variants-854.txt`):

| Variant | A (actualGasCost) | S (settled) | preCost | δ |
|---|---|---|---|---|
| control 100k | 725,345 | 994,431 | 344,431 | −269,086 |
| control 100k pm700k | 730,345 | 1,044,431 | 344,431 | −314,086 |
| control batch 100k | 733,167 | 1,002,651 | 352,651 | −269,484 |
| control uncapped 2M | 915,345 | 994,431 | 344,431 | −79,086 |
| primary revert 500k | 775,052 | 975,393 | 325,393 | −200,341 |
| secondary success 500k | 773,167 | 1,002,651 | 352,651 | −229,484 |
| real split reverted | 818,283 | 1,007,715 | 357,715 | −189,432 |

All `A == depositDelta` assertions PASS. Debit probe RAW deltas reproduced exactly:
debit3 first (event) 58,760; debit3 second 41,660; debit3 first (no event) 56,879;
debit1 first (event) 37,120; debit1 first (no event) 35,283 (19B §5.6).

### 1.2 Real split through real `handleOps` — PASS

`test_real_split_reverted` **PASS**: A = 818,283; S = 1,007,715; preCost = 357,715;
`streamPortion` = 500,000 (0.0005 ether, full accrued — stream drained);
`basePortion` = 507,715; `depositDelta` = A. PostOp try frame **[431,206]**
(reproduced in the fresh `-vvvv` trace, `realsplit-854.txt`, 2 occurrences).

### 1.3 GasProfiles baseline — exact

`forge test --match-contract "GasProfilesPhase84Test" -vv` — all PASS; worst-case values
reproduce exactly: validation **263,370**; postOp opReverted **590,104**; tripwire
**565,984**; settle-revert **477,488**; valid path 560,325 (19B §5.2). Trace frames from
the fresh GasProfiles test-10 `-vvvv` run (`gp10-854.txt`): `validatePaymasterUserOp`
**[256,877]** (exact — the 263,370 Method A delta carries ~6,500 of caller-side noise,
19B §5.9); `postOp` opReverted **[579,479]** (12 gas above the 19B §5.2 figure 579,467
— reservation amount difference, immaterial).

## 2. OVH — reproduced independently (PASS)

Formula (8.5.2 review §4): `OVH = δ − 0.1 × callSlack + 0.9 × postOpSlack`,
`callSlack = callGasLimit − callUsed`, `postOpSlack = pmPostOpGasLimit − postOpUsed`.
Inputs are the reproduced event values (§1.1) and trace frames (§3). Computed
independently this session (Python, from the reproduced values):

| Variant | δ | callSlack | postOpSlack | OVH |
|---|---|---|---|---|
| control 100k | −269,086 | 72,582 | 308,271 | **1,100** |
| control 100k pm700k | −314,086 | 72,582 | 358,271 | **1,100** |
| control batch 100k | −269,484 | 68,587 | 308,271 | **1,101** |
| control uncapped 2M | −79,086 | 1,972,582 | 308,271 | **1,100** |
| primary revert 500k | −200,341 | 496,168 | 278,504 | **696** |
| secondary success 500k | −229,484 | 468,587 | 308,271 | **1,101** |
| real split reverted | −189,432 | 67,870 | 218,794 | **696** |

**OVH = 696–1,101 on all 7 variants** (success ≈ 1,100–1,101; revert ≈ 696) —
identical to 19B §6 (the revert path at 696 sits 4 below the 8.5.2 review's 700
floor — a rig difference, immaterial). **PASS** vs < 28,200 (headroom ~27,100) and
vs ≤ 6,000 (headroom ~4,900). The design's OVH bound (6,000) is conservative by
~5×; it is retained in `W′` as margin (see §9 — the design-formula OVH is a
derived residual, not a cost; the TRUE entry overhead is FRAME, §3).

## 3. FRAME — re-measured (FAIL vs ≤ 5,000; recompute required)

`F = innerHandleOp − K − callUsed − postOpTry`, all four inputs from the FRESH
`-vvvv` traces this session (`variants-854.txt`, `realsplit-854.txt`):

| Variant | innerHandleOp | K | callUsed | postOpTry | **F** |
|---|---|---|---|---|---|
| control 100k | 376,047 * | 331 | 27,418 | 341,729 | **6,569** |
| control 100k pm700k | 376,047 | 331 | 27,418 | 341,729 | **6,569** |
| control batch 100k | 380,117 | 331 | 31,413 | 341,729 | **6,644** |
| control uncapped 2M | 376,047 | 331 | 27,418 | 341,729 | **6,569** |
| primary revert 500k | 386,224 | 4,351 | 3,832 | 371,496 | **6,545** |
| secondary success 500k | 380,117 | 331 | 31,413 | 341,729 | **6,644** |
| real split reverted | 474,300 | 4,352 | 32,130 | 431,206 | **6,612** |

\* Control 100k's trace was excluded from this session's variants run by the
`--match-test …$` anchor quirk (19B §1); its frames are inferred identical to
pm700k/uncapped (same `preOpGas`, same execute, same `postOp` — both traced at
376,047 / 341,729). The inference is stated, not hidden.

**Result: F = 6,545–6,644 (central ~6,600) on every variant — FAILS FRAME ≤ 5,000
by 1,545–1,644 gas.** B-07 stands. The 8.5.2 "~5,000–5,267" figure was computed
with the design's penalty formula, which over-counts the penalty (§4) — the
frame-direct value is the ground truth (no formula involved).

**Recomputed constants (FRAME-corrected, R1 fixture, 1 gwei).** `W′` is additive in
FRAME, so the measured FRAME (~6,600 vs 5,000) raises `W′` by ~1,600 gas. OVH
needs no correction (measured 696–1,101 ≪ design's 6,000). The debit needs no
correction here (the design's 27–34k range already covers the measured
three-counter first debit 27,700–34,700).

| Constant | Design value | Recomputed (FRAME ≈ 6,600; max 6,644) | Change |
|---|---|---|---|
| `W′` | 1,309,000 gas (0.001309 ether) | **~1,310,600 gas (0.0013106 ether)**; max-basis 1,310,644 | +1,600 (+0.12%) |
| `H_p` = (10U+1)·`W′`, U=3 | ≈ 0.0405 ether (31 × 0.001309 = 0.040579) | **≈ 0.04063 ether** (31 × 0.0013106 = 0.0406286) | +0.00005 (+0.12%) |
| `H_MIN_FLOAT_p` = 10 × `W′` | 0.01309 ether | **0.013106 ether** | +0.000016 (+0.12%) |
| R2 opt-in `W′` (500k call gas) | 0.001749 ether | **0.0017506 ether** | +0.0000016 |
| R2 opt-in `H_p` (U=3) | ≈ 0.0542 ether | **≈ 0.05427 ether** | +0.00007 |
| B-DRAIN v2 `H_halt` = `H_p − maxSpendPerTx` (U=3, `maxSpendPerTx` = 0.00122) | — (new, B-DRAIN v2) | **0.03941 ether** | — |

`WORST` (1,220,000 gas) is unchanged (gas-limits sum, not FRAME-dependent). The
floor verdict is unchanged (the floor bounds the `postOp` try, not F — §6).

## 4. Penalty identity — gap G ≈ 54,000 RESOLVED (19B §7.4 overturned)

### 4.1 The resolution

19B §7.4 reported an open anomaly: the penalty formula implied
`executionGasUsed ≈ 423,840` for the control while the frame decomposition gave
`K + callUsed + postOpTry ≈ 369,478`, a gap of **≈ 54,000 gas, constant across
variants, "NOT PROVEN — not attributable to any measured frame"**. That gap is an
**artefact of the comparison**, not an unmodelled EntryPoint cost. The error: 19B
recovered the penalty as `penalty_doc = A − preCost − T − F`, subtracting the FULL
`_postExecution` overhead `F` — but only the PREAMBLE part of `F` (before the
penalty point) belongs in that identity. Splitting `F = F_preamble + F_epilogue`:

```
A = preCost + F_preamble + T + penalty          (exact — EntryPoint code order)
penalty = ⌊0.1 × ((callGasLimit + pmPostOpGasLimit) − (K + callUsed + T + F_preamble))⌋
```

Solving for `F_preamble` from the reproduced values on ALL SEVEN variants
(independently computed this session):

| Variant | F | `F_preamble` | penalty | `F_epilogue` | Closure (`preCost + F_pre + T + penalty − A`) |
|---|---|---|---|---|---|
| control 100k | 6,569 | **1,259** | 37,926 | 5,310 | **0** |
| control pm700k | 6,569 | **1,259** | 42,926 | 5,310 | **0** |
| batch 100k | 6,644 | **1,261** | 37,526 | 5,383 | **0** |
| uncapped 2M | 6,569 | **1,259** | 227,926 | 5,310 | **0** |
| primary revert 500k | 6,545 | **1,257** | 76,906 | 5,288 | **0** |
| secondary 500k | 6,644 | **1,261** | 77,526 | 5,383 | **0** |
| real split reverted | 6,612 | **1,257** | 28,105 | 5,355 | **0** |

**`F_preamble` = 1,257–1,261 gas on all 7 variants** (the 4-gas spread is the 10%
integer-division rounding). The identity closes EXACTLY (0) on every variant.
**G is resolved: `G = 10 × F_epilogue + F_preamble ≈ 54,362` for the control** —
the factor 10 is the penalty formula's leverage (feeding an understated penalty
back into `executionGasUsed` inflates it 10×), and the remainder is the preamble
itself. There is NO unaccounted EntryPoint gas: the frame decomposition
(`innerHandleOp = K + callUsed + T + F`, verified numerically on all variants)
closes exactly, and the penalty formula is VALIDATED as correct given the true
`executionGasUsed`. 19B §7.4's "NOT PROVEN" is overturned with evidence; B-14 is
closed as an anomaly (it remains open only as a documentation correction — the
design's penalty formula must be applied with `F_preamble`, not `F`).

### 4.2 Consequences

- **The penalty is now a MEASURED, reproducible quantity** (table above), not an
  unmodelled term. It is the largest variable term in the true charge
  (28,105–227,926 gas across variants — it scales with unused execution gas).
- **`F_epilogue` ≈ 5,288–5,383 gas** is gas consumed AFTER `actualGas` is finalised:
  it is paid by the bundler (part of the `handleOps` transaction gas) but NOT
  charged to the paymaster's deposit. The penalty over-covers it on every variant
  (e.g. control: penalty 37,926 vs epilogue 5,310 — net bundler compensation ≈
  32,616 gas/op, which is the penalty's purpose in ERC-4337: compensating the
  bundler for EntryPoint-frame gas). No bundler-economics problem; recorded for
  the bundler-feasibility work (8.6).
- **B-DRAIN v2 depends on this result:** the exact-charge reconstruction
  (ACCOUNTING_MODEL.md §2) uses `F_PREAMBLE = 1,261` (the maximum measured) and the
  validated penalty formula. If EITHER constant were wrong, the reconstruction
  would misstate `X_p` — the closure on 7 variants is the evidence it is right.
  The constant pins EntryPoint v0.7.0; a different EntryPoint version requires
  re-measurement by the method of this section (a 10-minute re-run).

## 5. Binding postOp — frame basis (design figures refuted as measurements)

| Basis | Binding postOp (split + opReverted, cold first failure) |
|---|---|
| Real `handleOps` try frame, current paymaster (no escrow ledger, no B-DRAIN) | **431,206** (reproduced §1.2) |
| + single-balance first debit (probe, corrected §5.6-analogue) | 441,556–444,306 |
| + three-counter first debit (probe, corrected) | 458,906–465,906 |
| + B-DRAIN v2 `X_p` update in `postOp` (1 SSTORE + SLOAD, ESTIMATED) | **446,556–470,906** (worst case) |
| Method A delta (inflated, comparison only) | 590,104 |
| Method A frame (inflated, comparison only) | 579,467 / 579,479 |
| Design's claim (612,104 / 624,104) | 590,104 + 22,000 / +34,000 — **REFUTED as a measurement** (baseline inflated by ~159k, §1.3; single-balance debit 22,000 refuted, §1.1 debit probe) — **valid as a conservative upper bound** (exceeds the true cost by ~141–178k) |

**Caveats (carried from 19B §9.1, re-confirmed).** The probe debit values are cold
(direct-call) measurements — a conservative upper bound for the in-`postOp`
increment, because validation warms the escrow slots in real `handleOps` (saving
~2,000 per slot validation touches: ~2,000 single-balance, ~6,000 three-counter);
the true in-`postOp` binding cost is therefore likely ~2–6k BELOW the ranges above.
The split path with a FULL stream (accrued 0.01 ether) is unreachable on the R1
fixture (requires settledCost > 0.01 ether, i.e. ~9.8M call gas, above
`maxGasPerTx` 3M); the low-accrual split (431,206) is the worst reachable case. A
second failure in the same defender bucket is cheaper (warm bucket); 431,206 is the
first-failure (cold) worst case.

## 6. Floors — 700k RETAINED, 650k passes on the frame basis but NOT recommended

Headroom is floor-relative: `(floor − binding) / floor` (the convention the 8.5.1
re-audit established).

**Frame basis (governs — true costs), including the B-DRAIN v2 postOp addition:**

| Floor | vs 446,556 (single-balance lower) | vs 470,906 (three-counter upper) | Verdict |
|---|---|---|---|
| **700,000 (retained)** | **36.2%** | **32.7%** | **PASS** |
| 650,000 (code floor) | 31.3% | 27.6% | **PASS** |

**Delta basis (inflated Method A, comparison only):**

| Floor | vs 600,454 (single-balance lower) | vs 624,804 (three-counter upper) | Verdict |
|---|---|---|---|
| **700,000 (retained)** | 14.22% | 10.74% | **PASS** |
| 650,000 (code floor) | 7.62% | 3.88% | FAIL |

Exact minimum floor (`binding / 0.9`): frame basis — single-balance 496,173–499,229,
three-counter 509,896–523,229; delta basis — single-balance 667,171–670,227,
three-counter 686,449–694,227.

**Verdict: the 700k floor is RETAINED.** It passes on EVERY basis (10.74–36.2%
headroom), including the worst inflated delta basis and the worst frame basis with
the B-DRAIN v2 addition. The 650k floor PASSES on the true (frame) basis — reversing
the design §2 verdict ("650k fails"), which rested on the inflated Method A delta —
but it is **NOT recommended**: the floors in this draft are measured on the CURRENT
paymaster (no escrow ledger, no B-DRAIN) plus probe debits, NOT on the shipping B
binary. The 650k question may be revisited ONLY on a frame-basis measurement of the
shipping binary (tests 15B/17B), never on a subtraction. Retaining 700k costs
nothing (it is a gas LIMIT, not a charge — the actual postOp cost is what is
charged) and preserves uniformity across B-LEDGER/B-SLIM.

## 7. Validation floor — CONDITIONAL PASS (B-LEDGER marginal, B-SLIM clear)

**Measured (frame basis, reproduced §1.3).** True validation cost =
`validatePaymasterUserOp` frame **256,877** (GasProfiles-exact rig) / 256,750
(extended rig, single) / 260,756 (batch) — NOT the Method A delta 263,370 (which
carries ~6,500 of caller-side noise).

**Projected B-unit validation worst (analytic estimate, NOT a measurement).**
Additions to the measured frame:

| Addition | Gas | Basis |
|---|---|---|
| Escrow check (B-LEDGER only) | +6,400 | Design estimate (Gas Analysis §3) — ESTIMATED |
| B-DRAIN v2 + B-STALE v2 checks (packed-slot reads + `balanceOf` view call + comparisons; ACCOUNTING_MODEL.md §2 / ATTACK_TRACES.md §3.2) | +5,700 | Analytic estimate (2–3 cold SLOADs ≈ 4,200–6,300 + warm `balanceOf` ≈ 1,000 + arithmetic ≈ 500; the B-STALE read shares the packed slot, ~0 incremental) — ESTIMATED |
| **B-LEDGER projected worst** | **≈ 268,977** | 256,877 + 6,400 + 5,700 |
| **B-SLIM projected worst** | **≈ 262,577** | 256,877 + 5,700 (no escrow check) |

**Verdict.** At the 300k floor: B-LEDGER headroom (300,000−268,977)/300,000 =
**10.3%** (passes the ≥10% bar by ~1,000 gas — WITHIN the estimation error, so
this is a CONDITIONAL PASS, not a comfortable one); B-SLIM headroom 12.5% (PASS).
**Test 16B decides:** if it measures the B-unit validation worst at ≤ 270,000, the
300k floor stands. If it measures higher, the floor MUST rise (floors never fall)
— to 310,000 (headroom 12.6% at 268,977; 13.3% at 262,577) — AND the cascade
must be applied: `pmVerificationGasLimit` 300k → 310k raises WORST 1,220,000 →
1,230,000 gas, hence `W′` → 1,320,600, `H_p` → 0.04094 ether, `H_MIN_FLOAT` →
0.013206 ether, and every downstream constant (caps, B-DRAIN `H_halt`, floors'
headroom) recomputed. The cascade is stated here so the coordinator can decide it
as one change, not discover it piecemeal. **Do NOT raise the floor without the
cascade, and do NOT apply the cascade without the 16B measurement.**

## 8. D-7b / C-4 and the postOp-revert charge (reproduced)

- **D-7b / C-4 — PASS (reproduced).** `test_19b_d7b_cap` PASS (re-run §1.1): a
  500k-callGas op against an escrowed-cap policy (`maxSpendPerTx` = 0.00122 ether)
  reverts `FailedOpWithRevert` (outer selector `0x65c8fd4d`) with inner
  `MaxSpendPerTxExceeded`; a 100k op on the same policy validates and executes
  (A = 725,345). The effective call-gas ceiling is ~100k for the R1 fixture; the
  500k cap is deleted as an independent cap (8.5.3 Gas Analysis §4 resolution stands).
- **PostOp-revert charge — NOT PROVEN (reproduced).** `test_19b_postop_revert_charge`
  PASS (re-run §1.1): a stream-spender revocation is caught at validation, not
  `postOp`; deposit delta = 0. No reachable real-`handleOps` `postOp`-revert trigger
  was demonstrated — consistent with 8.5.2 §B.2 and 19B §10.2. The reverted-`postOp`
  loss case that motivates B-DRAIN v2 has no demonstrated trigger (O-E1); B-DRAIN
  v2 is defence-in-depth for an unproven event until a trigger is found or the
  float rule is restated without claiming a demonstrated loss.

## 9. Revised implementation-independent gas model

The design's `W′ = WORST + FRAME + OVH + debit + penalty` mixes a measured term
(FRAME), a derived residual (OVH), a probe term (debit), and a now-measured term
(penalty) — and double-counts conceptually (FRAME is the true entry overhead; OVH
is the design-formula residual over the same territory). The revised model separates
what is BOUND from what is MEASURED:

| Quantity | Value (R1 fixture, 1 gwei) | Status | Role |
|---|---|---|---|
| Max deposit charge per op, `ΔD ≤ prefund ≤ maxSpendPerTx` | ≤ 1,220,000 gas (0.00122 ether) | **PROVEN** from EntryPoint code (§1.1: charge ≤ prefund; validation check 8) — conditional on `maxSpendPerTx ≠ 0` | The implementation-independent BOUND: no op can ever cost the deposit more than this, on ANY binary |
| FRAME (true `_postExecution` entry overhead) | 6,545–6,644 gas (adopt 6,644 max) | **MEASURED** (§3) | `W′` recompute; B-DRAIN v2 `F_PREAMBLE` is a different quantity (1,257–1,261 — the PRE-try part only; do not confuse them) |
| OVH (design formula) | 696–1,101 | **MEASURED** (§2) | Retained as 6,000 in `W′` as explicit conservatism (the formula residual is not a cost) |
| `F_preamble` / `F_epilogue` | 1,257–1,261 / 5,288–5,383 gas | **MEASURED** (§4) | B-DRAIN v2 exact-charge reconstruction; bundler compensation note |
| Penalty | 28,105–227,926 gas (per variant, §4) | **MEASURED** (§4); formula validated | True-charge reconstruction; scales with unused execution gas |
| Binding postOp (frame) | 431,206 + debit → 441,556–465,906 (+ B-DRAIN ≈ 446,556–470,906) | **MEASURED** (§5) + debit probe + ESTIMATED B-DRAIN addition | 700k floor headroom |
| First escrow debit | Three-counter 27,700–34,700; single-balance 10,350–13,100 | **MEASURED** (probe, corrected — 19B §5.6, reproduced §1.1) | Binding path; design's single-balance 22,000 REFUTED |
| Validation worst (current paymaster) | Frame 256,877; delta 263,370 | **MEASURED** (§1.3, §7) | 300k floor (conditional, §7) |
| Validation worst (B unit) | ≈ 268,977 (B-LEDGER) / ≈ 262,577 (B-SLIM) | **ESTIMATED** (§7) — test 16B must measure | Floor decision |
| Binding postOp (B unit) | NOT MEASURED | **NOT PROVEN** — tests 15B/17B must measure on the shipping binary | Floor re-verification |
| `W′` (sizing bound) | 1,310,600 gas (0.0013106 ether) | **RECOMPUTED from measured FRAME** (§3) — conservative: exceeds the prefund bound (1,220,000) by 90,600 gas of explicit conservatism, NOT a measured cost | Float/cap sizing (`H_p`, `H_MIN_FLOAT`, B-DRAIN `H_halt`) |
| `H_p` / `H_MIN_FLOAT` | 0.04063 / 0.013106 ether | **RECOMPUTED** (§3) | Funding rule |

**What "implementation-independent" means here.** The prefund bound (`ΔD ≤
maxSpendPerTx`) holds for ANY paymaster binary on EntryPoint v0.7.0 — it depends
only on the EntryPoint and on validation check 8, not on the paymaster's
internals. The frame measurements (FRAME, binding postOp, validation) are
binary-specific and MUST be re-measured on the shipping binary (15B/16B/17B). The
700k floor is retained because it clears the bar on BOTH the measured frame basis
AND the inflated delta basis AND the worst-case B-DRAIN addition — i.e. it survives
every basis this document can construct, including ones known to overstate the cost.

## 10. What tests 14B–22B must measure (acceptance criteria for the shipping binary)

| Test | What | Pass criterion (this document's numbers) |
|---|---|---|
| 14B | `reserve()` gas on the B unit (incl. float gate) | ≤ 400,000 (ceiling 630,000) — unchanged from Gas Analysis §6 |
| 15B | Binding `postOp` (opReverted) on the B-LEDGER unit, frame basis | ≤ 470,906 (frame + three-counter debit + B-DRAIN `X_p` update); 700k floor clears ≥10% |
| 16B | Validation worst on the B unit (incl. B-DRAIN/B-STALE reads) | ≤ 270,000 (300k floor clears ≥10%); if higher, floor → 310,000 + §7 cascade |
| 17B | Binding `postOp` on the B-SLIM unit (if B-SLIM ships) | Measured (not derived by subtraction); floor re-evaluated on the measurement |
| 18B | Settle-revert + tripwire + opReverted combined path | Recorded; must not exceed the 15B binding path |
| 19B | FRAME and OVH on the B unit | FRAME ≤ the newly adopted bound (6,644 max measured on the current paymaster — the B-unit FRAME must be re-measured, not assumed equal); OVH ≤ 6,000 |
| 20B | `withdrawFromEntryPoint` + `creditEscrowFromFloat` gas (gate reads) | Recorded; gates must read live state (no caching) |
| 21B | Defender `recordSpend` / `evaluateAndTrip` gas on the B unit, per `W_p` | Recorded; `evaluateAndTrip` cost bounds the monitor cadence (B-STALE v2 §3.6: ~128k gas at `W_p` = 3600, ~3M at 86400 — ESTIMATED, to be measured) |
| 22B | Deployment gas per B unit | Recorded; feeds the funding model |

**Method constraints (re-affirmed).** Frame basis governs (trace frames, not
`gasleft()` deltas — §1.3). The harness lives ONLY in `/tmp` (disposable); its
method and results must be written into the repo deliverables (the 852f harness
was lost this way — the 853b harness survives only via
`~/workspace/853b-measure-backup/` + `~/workspace/854-runs-19b-rerun/` + the
`/tmp/854-drafts/traces/` logs from this session).

## 11. Open items (gas)

- **O-E2 (P0, unchanged):** B gas floors unmeasured on the SHIPPING binary
  (projections + current-paymaster measurements only). Blocks implementation.
- **B-07 (P0):** FRAME FAIL stands; `W′`/`H_p` recomputed in §3 — the recompute is
  done in this document; the coordinator adopts the recomputed constants
  everywhere (they propagate to B-CONFIGURE, the float rule, and B-DRAIN v2's
  `H_halt`).
- **B-13 (P0):** binding figures refuted as measurements — corrected in §5; the
  650k verdict is reversed on the frame basis (§6). No design figure in the
  8.5.4 package may cite a Method A delta as a true cost.
- **B-14 (P0):** penalty gap G ≈ 54,000 — **RESOLVED** (§4). Closed as an anomaly;
  remains open only as a documentation correction (apply the penalty formula with
  `F_preamble`, not `F`).
- **B-15 (P0):** postOp-revert charge NOT PROVEN (§8) — unchanged; O-E1.
- **B-17 (P1):** validation floor CONDITIONAL PASS (§7) — test 16B decides; the
  310k + cascade fallback is specified, not assumed.
- **B-18 (P2):** ledger shape inconsistency (three-counter vs single-balance) is
  NOT resolved by this document — the binding path is given for BOTH shapes (§5);
  the shipping binary's shape decides (O-F2). The single-balance first debit
  22,000 is refuted (measured 10,350–13,100).
- **NEW (P1):** `F_PREAMBLE` (1,261 max) and the penalty formula are now load-bearing
  for B-DRAIN v2's exact-charge reconstruction — they pin EntryPoint v0.7.0. Any
  EntryPoint change requires re-measurement by §4's method.
- **NEW (P2):** `F_epilogue` (~5.3k gas/op) is bundler-paid, deposit-unrefunded gas.
  The penalty over-covers it on every measured variant; no action, recorded for
  the bundler work.

## 12. Per-item verdict table (with source references)

| # | Item | Verdict | Evidence (this session) |
|---|---|---|---|
| 1 | 19B harness reproduces (11/11) | **PASS** | `forge test --match-contract "^G8Test19B$" -vv`, this session; values §1.1 |
| 2 | Real split reverted (431,206 frame) | **PASS** | `test_real_split_reverted` + `realsplit-854.txt` |
| 3 | GasProfiles baseline exact | **PASS** | `GasProfilesPhase84Test -vv`: 263,370 / 590,104 / 565,984 / 477,488 |
| 4 | OVH < 28,200 and ≤ 6,000 | **PASS** | §2: 696–1,101, computed from reproduced values |
| 5 | FRAME ≤ 5,000 | **FAIL** (6,545–6,644) | §3, fresh `-vvvv` traces |
| 6 | Binding postOp = 612,104 / 624,104 | **REFUTED** as measurement (true 441,556–465,906); valid as conservative bound | §5 |
| 7 | 700k floor clears ≥10% | **PASS** | §6: 32.7–36.2% (frame) / 10.74% (delta worst) |
| 8 | 650k floor clears ≥10% | **PASS** (frame basis); NOT RECOMMENDED | §6: 27.6–31.3% (frame) |
| 9 | D-7b / C-4 reproduced | **PASS** | §8: `test_19b_d7b_cap` PASS, 500k → `MaxSpendPerTxExceeded`, 100k A=725,345 |
| 10 | PostOp-revert charge reachable | **NOT PROVEN** | §8: deposit delta 0 |
| 11 | Validation floor 300k clears ≥10% | **CONDITIONAL PASS** | §7: B-LEDGER ≈ 268,977 (ESTIMATED), B-SLIM ≈ 262,577 (ESTIMATED) |
| 12 | First escrow debit figures | **PASS** (three-counter 27,700–34,700); **FAIL** (single-balance 22,000 → 10,350–13,100) | §1.1 debit probe RAW deltas reproduced exactly |
| 13 | `W′` / `H_p` recompute (FRAME correction) | **RECOMPUTE DONE** (§3) | `W′` → 1,310,600; `H_p` → 0.04063 |
| 14 | Penalty identity closes from frames | **PROVEN** (G RESOLVED) | §4: `F_preamble` 1,257–1,261, closure 0 on all 7 variants |
| 15 | G-8-B tests 14B–18B, 20B–22B | **NOT BUILT** | Out of scope (19B re-measurement only); criteria in §10 |

**Overall for the gas part: CONDITIONAL PASS** — the 700k floor and the recomputed
constants stand on measured values; the validation-floor verdict and the B-unit
binding paths (15B/16B/17B) remain unmeasured on the shipping binary. Nothing here
authorises implementation.
