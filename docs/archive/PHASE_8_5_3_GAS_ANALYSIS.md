# Phase 8.5.3 — Gas Analysis for Option B

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S1 (Accounting + Gas) draft, S3 §E.7 and §F.1; 8.5.2 review §§3–4, 8.5.2
G8 measurement doc (`PHASE_8_5_2_G8_MEASUREMENT.md`); 8.5.1 fix report.
**Method note.** The G-8 test-19 harness (`/tmp/852f-measure/`, 438 MB) was deleted when
`/tmp` filled to 100% during the 8.5.3 drafting; its results survive in the G8
measurement doc, but a future re-run must rebuild the harness from that doc's method
section. No B gas profile exists yet — the G-8-B suite (§6) must be built from scratch.

## 0. Fixture

All figures at 1 gwei base fee (Atlantic measured base fee, Phase 8) unless stated.
`WORST` = 0.00122 ether = 1,220,000 gas. `W′` = 0.001309 ether = 1,309,000 gas (R1
fixture). `FRAME` = 5,000 gas provisional; `OVH` = 6,000 gas. First escrow debit:
22,000 (single-balance, B-L1) / 27,200–34,000 (three-counter). Floors are never lowered.

## 1. Binding postOp paths (B-LEDGER)

| Path | Gas (central / upper) | Basis |
|---|---|---|
| Binding postOp, opReverted (B-L1) | **612,104 / 624,104** | 590,104 measured baseline + 22,000 single-balance first debit (central) / 34,000 three-counter first debit (upper). The B-LEDGER debit is the single-balance 22,000; the upper uses the three-counter figure as the conservative bound. |
| Binding postOp, opReverted (A-P, corrected) | 617,304 / 624,104 | Same baseline + 27,200 analytic / 34,000 trace-upper first debit (8.5.2 review §A.3). |
| Settle-revert path | 477,488 | Measured (8.5.1 fix report). |
| Revoke-tripwire path | 565,984 | Measured (8.5.1 fix report). |
| Combined settle-revert + tripwire + opReverted (test 13) | 489,646 expected | 8.5.1 design step 5 — NOT the binding path; G-8 must measure the 590,104 path, not this variant. |

**Why 612,104 and not 590,104.** The 590,104 baseline is the measured A-P path in which
the escrow debit was already absent/zero-cost in that trace. The B-LEDGER binding path
adds the first escrow debit, which is a real SSTORE (+ event) in `postOp`: +22,000 for
the single-balance ledger (B-L1), up to +34,000 for the three-counter shape. The 8.5.2
design's "+23k" is superseded — the review proved the first debit is ≈ 27,200 analytic
to ≈ 34,000 trace-upper, because the "four cold SLOADs" reasoning was wrong (three are
warm in `postOp`).

## 2. Floors — 700k retained, 650k fails

| Floor | Headroom vs 612,104 (central) | Headroom vs 624,104 (upper) | Verdict |
|---|---|---|---|
| **700,000 (retained)** | **12.56%** | **10.84%** | **CLEARS the ≥10% bar** |
| 650,000 | 5.83% | 3.98% | FAILS (and 5.03% on the A-P corrected path — the 8.5.1 "10.1%" was floor-relative mis-stated; the re-audit corrected it to 9.21%) |
| Exact minimum floor | 680,116 | 693,449 | The floor that exactly clears 10% on each path |

**Attack sequence (floor too low).** A `postOp` whose true cost exceeds the floor
reverts with `PmPostOpGasTooLow` at inclusion — or worse, is admitted and then runs out
of gas inside `postOp`, reverting the settlement and stranding the reservation. The
floor must clear the binding path by ≥10% (the project's bar, set after the 8.5.1
re-audit corrected the headroom convention to floor-relative).

**Why 700k is retained for uniformity.** B-SLIM's binding path is unmeasured. Retaining
700k for both B-LEDGER and B-SLIM avoids a floor that depends on the ledger shape; if
the B-SLIM measurement (§6, test 18B) proves a lower binding path with ≥10% headroom
at 650k, the floor question may be revisited — but the 650k floor must be CONFIRMED by
measurement, never assumed from a subtraction.

**Refutation (S3's B-SLIM projection).** S3 projected B-SLIM's binding postOp at
≈ 562,904 / 568,104 by subtracting the escrow debit (27,200 / 22,000) from the 590,104
baseline, concluding 650k would clear at ~13.4% / 12.6%. The subtraction is **unsound
and is refuted** (S2): the 590,104 baseline contains no escrow debit to subtract — it
is the measured path in which the debit was already absent. Subtracting a cost that is
not in the baseline fabricates headroom. The projection is recorded here as refuted;
no floor in this package rests on it. (For B0 the debit is genuinely absent — but the
binding path must still be measured, because the B0 `postOp` frame differs from the
A-P frame in more than the debit: the flag branch, the dead code, and the changed
storage layout all move the frame. O-E2.)

**B0 gas (S1 §10.6, for the record).** Even under B0, 650k fails at 9.21% on the
corrected arithmetic; the B0 minimum floor is 660,000. The 700k floor is retained for
uniformity (15.70% floor-relative under B0). This does not rescue the 650k floor — it
confirms 700k is the right floor for every variant in this package.

## 3. Validation floor — 300k retained (conditional)

| Quantity | Gas | Basis |
|---|---|---|
| Validation worst, reproduced | 263,370 | Measured (8.5.2 review) |
| Validation worst, predicted | 269,770 | 263,370 + B-DRAIN reads (~3–5k) + B-STALE read (~2.6k) + live-balance conjunct (~2.6k warm) |
| **Validation floor** | **300,000** | **10.08% headroom on the predicted worst** |

**Status: CONDITIONAL.** The 300k floor clears the bar only if test 16B measures the
B-unit validation worst at ≤ 270,000. If 16B measures higher, the floor must rise
(floors never fall) and the defender/Configure derivations that depend on the
validation gas must be recomputed. The B-unit validation is projected at ≈ 262,000–
265,000 (263,370 measured minus the 6,400 escrow check that B-SLIM deletes, plus the
new B-DRAIN/B-STALE/live-balance reads) — a projection, not a measurement (O-E2).

## 4. C-4 vs D-7b — resolved (the call-gas ceiling)

**The contradiction (proven empirically by the 8.5.2 review).** The 8.5.2 design claimed
both (C-4) `MAX_ESCROWED_CALL_GAS = 500,000` and (D-7b) `maxSpendPerTx ≤ 1 × WORST =
0.00122` ether. A 500k-callGas operation reverts `MaxSpendPerTxExceeded` (0x70efcaf7)
in practice: its total cost exceeds WORST, so the two caps cannot both bind. The
review proved the effective call-gas ceiling is **~100,000 gas**, derived as
1,220,000 − 1,120,000 (WORST minus the non-call fixed costs: verification +
pre-verification + paymaster verification + paymaster postOp + frame).

**Resolution (adopted).** The 500,000 cap is **deleted as an independent cap**. The
binding constraint is `maxSpendPerTx ≤ WORST` (D-7b survives; C-4 does not). The
effective call-gas ceiling is ~100,000 gas for the R1 fixture — it is a derived
quantity, not a configured one, and it moves with the fixture's gas limits.

**R2 per-policy opt-in (500k call gas).** A policy that needs 500k call gas may opt in
per policy by recomputing its own `W′`: with 500k call gas, `W′ = 0.001749` ether and
its float target becomes `H_p = (10U+1) × 0.001749 ≈ 0.01749 × (10U+1)/31` — for
`U = 3`, `H_p ≈ 0.0542` ether. The opt-in is per-policy (it raises that policy's
`W′`, float, and cap derivation) and never changes another policy's constants. The
Configure script computes `WORST_p` from the policy's own gas limits (Defender §9,
step 2) — the fixture values in this document are defaults, not hardcodes.

**Falsification test.** Submit a 500k-callGas operation against a default policy →
must revert `MaxSpendPerTxExceeded`. Submit it against an R2 opt-in policy with the
recomputed `W′` and float → must validate and settle. Submit a 100k-callGas operation
against a default policy → must validate (demonstrating the ceiling is ~100k, not
500k).

## 5. `reserve()` gas

| Quantity | Gas | Basis |
|---|---|---|
| `reserve()` analytic | 365,409 | S1/S3 analytic |
| `reserve()` with float-gate reads | ~371–378k | + live `D_p` + local `R_p` reads (warm, ~2.6k each) + gate branches |
| **`reserve()` bound** | **400,000** | Retained |
| Test 14B ceiling | 630,000 | Slack 17,896 (central) / 5,896 (upper) vs the binding path |

Test 14B (G-8-B suite) must measure `reserve()` on the B unit; if it exceeds 400,000,
the bound — not the design — is revised upward and the validation floor recomputed.

## 6. G-8-B — the measurement suite that must be built (tests 14B–22B)

The G-8-B suite does not exist. It must be built from scratch (disposable Foundry
harness, same method family as G-8: `gasleft()` deltas, real `handleOps`, anvil +
live-Atlantic read-only probes where applicable). Each test states its pass criterion
here; the suite's passing is a P0 blocker for implementation (O-E2).

| Test | What it measures | Pass criterion |
|---|---|---|
| 14B | `reserve()` gas on the B unit (incl. float gate) | ≤ 400,000 (ceiling 630,000) |
| 15B | Binding `postOp` (opReverted) on the B-LEDGER unit | ≤ 624,104 upper; 700k floor clears ≥10% |
| 16B | Validation worst on the B unit (incl. B-DRAIN/B-STALE reads) | ≤ 270,000 (300k floor clears ≥10%) |
| 17B | Binding `postOp` on the B-SLIM unit (if B-SLIM is the shipping binary) | Measured (not derived by subtraction); floor re-evaluated on the measurement |
| 18B | Settle-revert + tripwire + opReverted combined path (test 13 analogue) | Recorded; must not exceed the 15B binding path |
| 19B | FRAME and OVH on the B unit (EntryPoint frame overhead, `_postExecution` entry overhead) | FRAME ≤ 5,000; OVH ≤ 6,000; else recompute `W′` and every derived constant |
| 20B | `withdrawFromEntryPoint` + `creditEscrowFromFloat` gas (gate reads) | Recorded; gates must read live state (no caching) |
| 21B | Defender `recordSpend` / `evaluateAndTrip` gas on the B unit | Recorded; `evaluateAndTrip` cost bounds the monitor cadence |
| 22B | Deployment gas per B unit (re-measure of S3 §F.1 on the shipping code) | Recorded; feeds the funding model (Architecture Decision §3) |

**Method constraints (from the G8 experience).** The §A.2 call artifact (~21k per
test-contract external CALL) attaches to calls from the test frame, not to creation gas
or to `handleOps` internal calls — the suite must use the same method family as G-8
and state its artifact handling explicitly. The harness lives ONLY in `/tmp` (disposable);
its method and results must be written into the repo (the 852f harness was lost this
way — do not repeat it).

## 7. Deployment gas (measured, S3 §F.1)

Disposable Foundry copy `/tmp/853-measure/`, test `tests/gas/S3DeployCost.t.sol`
(3 tests, PASS), Foundry 1.10.1, optimizer 200 runs, Cancun, `block_base_fee_per_gas = 0`.
`gasleft()` deltas around each `new` (creation gas is not subject to the §A.2 call
artifact).

| Contract | Deploy gas | Code size |
|---|---|---|
| `GasPassRegistry` (shared) | 4,003,458 | — |
| `SelfDefendingController` | 2,282,676 | 9,703 B |
| `GasStreamController` | 1,442,626 | — |
| `GasPassNFT` (shared) | 1,956,322 | 7,921 B |
| `GasPassPaymaster` | 5,503,714 | 24,151 B |
| `SponsorshipReservation` | 2,518,809 | 10,768 B |
| Shared base, B (registry + NFT) | 5,959,780 | |
| Shared base, A-P (registry + defender + stream + NFT) | 9,685,082 | |
| **B per-policy unit (pm + res + def + stream)** | **11,747,825** | |
| B per-policy unit (pm + res + def; shared stream) | 10,305,199 | — (shared stream rejected, §1.1) |
| B per-policy unit (pm + res only; shared def + stream) | 8,022,523 | — (shared defender rejected, C5) |
| A-P full system (shared base + 1× pm+res) | 17,707,605 | |

At 1 gwei: B per-policy deployment gas ≈ **0.01175 PHRS** (full unit); A-P full system
≈ 0.01771 PHRS. At P=1 the totals are IDENTICAL (one of everything). At P=5, B
deployment gas = 5,959,780 + 5×11,747,825 = 64,698,905 ≈ 0.0647 PHRS vs A-P 0.0177
PHRS: a difference of 0.047 PHRS (~0.24 days of faucet at 0.2/day). **Deployment gas
is NOT the crossover driver** — stake and float are (Architecture Decision §3).

## 8. Open items (gas)

- **O-E2 (P0):** B gas floors unmeasured (projections only). Blocks implementation.
- **O-B-1 (P0):** G-8-B suite (14B–22B) does not exist — build from scratch.
- **O-B-2 (P1):** FRAME ≤ 5,000 provisional (test 19B).
- **O-B-4 (P2):** B-SLIM binding postOp unmeasured; measure on the shipping binary.
- **O-F2 (P1):** B-SLIM vs B-LEDGER binary undecided for measurement purposes — the
  floors must be measured on the binary that ships.
- **O-E1 (P1):** No reachable real-`handleOps` `postOp`-revert trigger demonstrated;
  B-DRAIN integration test conditional (Defender §4).
