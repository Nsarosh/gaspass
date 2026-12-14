# Phase 8.5.2 — G-8 Measurement (independent reproduction of G-8 test 19)

- **Reviewer:** Sergeant 3, independent; not part of the 8.5.2 design team.
- **Repo:** `~/workspace/pharos-gaspass/`, HEAD `c1184b9` (verified; `git status` clean — repo untouched by this review).
- **Date:** 2026-12-08 (Dhaka). Chain: Pharos Atlantic Testnet only (chain 688689) for any live claim; all measurements below are local Foundry runs (Foundry 1.10.1, solc 0.8.24, Cancun, `block_base_fee_per_gas = 0`, fee 1 gwei where stated).
- **Harness:** disposable, lives ONLY in the `/tmp` copy at `/tmp/852f-measure/tests/gas/G8Test19.t.sol` (plus `MiniProbe*.t.sol` diagnostics). No file in the repo was created, modified, or deleted. No deploy, broadcast, wallet, key, or PHRS was used.
- **Docs read completely:** all six Phase 8.5.2 design docs, all four 8.5.1-D audit docs, `tests/gas/GasProfilesPhase84.t.sol` (13 tests), `tests/gas/ReservationGas.t.sol`, the canonical EntryPoint v0.7.0 at `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (package version 0.7.0 confirmed), and `contracts/GasPassPaymaster.sol` (2,514 lines).

## A.0 G-8 tests 14–19 do not exist

`tests/gas/GasProfilesPhase84.t.sol` contains exactly **13** tests (`grep -c "function test"` = 13; `test_p84_*` at lines 127, 134, 143, 151, 159, 170, 183, 195, 206, 226, 255, 288, 326). No file in `tests/gas/` implements G-8 tests 14–19. They are specified only in `PHASE_8_5_2_GAS_BUDGET.md` §5. Test 19 therefore had to be constructed from scratch (see A.1). Consequences:

- The design's acceptance gate for property 7 (G-8) is **unrun**. Every G-8 claim below (test-14 ceiling 630,000; test-16 validation ≤ 270,000; test-17 reserve ≤ 400,000; test-19 OVH) is a specification, not a measurement, until implemented.
- Test 19 as specified is **unconstructible on an escrowed policy** (see A.6). Any future implementation must state which policy configuration it runs under.

## A.1 Independent reproduction of G-8 test 19 (OVH measurement)

### Method

Harness: `/tmp/852f-measure/tests/gas/G8Test19.t.sol` (functions `test_g8t19_primary_revert_500k`, `test_g8t19_secondary_success_500k`, `test_g8t19_control_100k`, `test_g8t19_control_uncapped_2M`, `test_g8t19_control_batch_100k`, `test_g8t19_debitProbe`, `test_g8t19_d7b_cap`, `test_g8t19_postop_revert_charge`).

- Canonical EntryPoint v0.7.0 etched from `tests/fixtures/entrypoint-v07-runtime.hex`, codehash-pinned (`0x8db5ff69…fc58`) at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`.
- Worst-case rig mirroring `GasProfilesPhase84.t.sol` test 10 (`test_p84_postOp_worstCase_opReverted`, line 255): entitlement policy (tokenId 1), stream 0.001 ether/s, warp +10 s, checkpoint → 0.01 ether accrued, reservation 0.0016 ether.
- `Mock4337Account2` with `execute`/`executeBatch` + ERC-1155 receiver hooks; `NoopTarget` (empty `noop()`), `RevertTarget` (`boom()` reverts).
- Per variant: (1) measure `callUsed` first (cold account, direct `account.execute`); (2) real `handleOps` with `vm.recordLogs()`, parse `UserOperationEvent.actualGasCost` (A) and `SpendSettled` (S = streamPortion + basePortion = actualGasCost_pre + postOpGasReserveCost), cross-check A against the paymaster deposit delta (`getDeposit()`, `GasPassPaymaster.sol:1030`, before/after); (3) fresh identical setup #2, validate via prank, direct Method A postOp with the observed `actualGasCost_pre`; OVH = δ − 0.1·callSlack + 0.9·postOpSlack (gas units, 1 gwei), where δ = (A − S)/fee, callSlack = callGasLimit − callUsed, postOpSlack = pmPostOpGasLimit − postOpUsed.
- Policy caps set wide (maxGasPerTx 3,000,000, maxCallGasLimit 2,500,000, maxSpendPerTx 1 ether) — a **non-escrowed** configuration, forced by the C-4/D-7b contradiction (A.6). OVH is an EntryPoint-side term, independent of the policy's escrow state, so the measurement remains valid for OVH; the spec never states this.
- `pmPostOpGasLimit` = 650,000 (the current floor in code), **not** the design's 700,000 — the 700k floor does not exist in code (design-only). postOpSlack is therefore measured against 650,000; the design's 86,896 slack figure (700k − 613,104) is a projection.

### Spec gaps found in test 19 as written

1. **It never says how to obtain callGasUsed.** Neither `UserOperationEvent` nor `SpendSettled` reports it. Without a direct measurement step, OVH is uncomputable from the events. This harness measures it directly (step 1).
2. **It never states the policy configuration.** As specified (500k callGasLimit), the op cannot validate under the design's own escrowed caps (A.6).

### Baseline reproduction (original repo, `GasProfilesPhase84.t.sol`, forge run 2026-12-08)

Reproduced exactly:

| Quantity | Measured | Source |
|---|---|---|
| Validation worst case | **263,370** (tests 9/10/11/12 all print this) | `GasProfilesPhase84.t.sol` (confirms the audit's correction of 246,683) |
| postOp worst, opReverted | **590,104** (test 10) | `GasProfilesPhase84.t.sol:255` — binding path, confirmed |
| postOp, tripwire variant | **565,984** (test 11) | `GasProfilesPhase84.t.sol:288` — LESS than 590,104, contradicting the test file's comment calling test 11 "the new binding postOp worst case"; the 8.5.2 design correctly uses 590,104 |
| postOp, settle-revert | **477,488** (test 12) | `GasProfilesPhase84.t.sol:326` |
| postOp, worst valid path | **560,325** (test 9) | `GasProfilesPhase84.t.sol:226` |
| postOp, base-only success | **383,950** | `GasProfilesPhase84.t.sol:195` |
| Reserve gas (cold) | **365,409** | `tests/gas/ReservationGas.t.sol` (matches Accounting Model §9) |

590,104 is the binding measured path: it exceeds the worst valid path (560,325), the tripwire (565,984), and the settle-revert (477,488).

### Test-19 runs — raw gasleft()-delta numbers (KNOWN polluted; see A.2)

| Variant | δ = (A−S)/fee | postOpUsed (direct) | callUsed (direct) | OVH (design formula) |
|---|---|---|---|---|
| Primary, revert 500k | −198,153 | 500,436 | 26,804 | −110,865 |
| Secondary, success 500k | −224,506 | 470,645 | 26,380 | −110,449 |
| Control 100k | −264,506 | 470,645 | 26,380 | −110,449 |
| Control uncapped 2M | −74,506 | 470,657 | 26,380 | −110,460 |
| Batch control 100k | δ = −267,291; finalGas = 741,684; settledPreWei = 358,975 gwei | — | — | — |

OVH is strikingly INVARIANT across variants (−110,449 to −110,865), which validates the identity's structure — but the value is impossible for a true overhead term (must be small positive). The raw inputs are polluted (A.2). The reliable numbers come from the trace (below).

### Trace ground truth (`forge -vvvv`) — the measurement that decides OVH

**100k control** (`test_g8t19_control_100k`): handleOps frame [746342]; `validateUserOp` [390]; `validatePaymasterUserOp` [263655] (≈ 263,370 Method A ✓); `innerHandleOp` [354558]; account `execute` frame **[3,498]** (TRUE callUsed, vs 26,380 raw); postOp try frame **[344,160]** (TRUE postOp gas inside real handleOps, vs 470,645 raw direct). `preOpGas = 323,587`; `actualGasCost_pre = 327,416` gwei; check: 323,587 + 3,498 + 331 (inner overhead) = 327,416 exact. A = 712,910; S = 977,416; δ = −264,506.

- OVH (design formula) = δ − 0.1·callSlack + 0.9·postOpSlack = −264,506 − 0.1×(100,000−3,498) + 0.9×(650,000−344,160) = −264,506 − 9,650 + 275,256 = **≈ 1,100 gas**.
- Exact-arithmetic cross-check: with entry ≈ 5,267 gas (derived: A − pre − try − penalty, penalty = 36,067 from unused 360,677) and inner overhead 331, the exact δ formula (1/11, 10/11 coefficients — the design's 0.1/0.9 approximation understates true overhead by ~3,658 gas) reproduces measured δ = −264,506 to within 1 gas. The identity is validated end-to-end against the canonical EntryPoint.

**500k primary, opReverted** (`test_g8t19_primary_revert_500k`): `innerHandleOp` [388655]; account `execute` frame **[3,832]**; postOp try frame **[373,927]**; `preOpGas = 323,937`; S = 982,120 (332,120 + 650,000); A = 783,967; δ = −198,153. OVH = −198,153 − 0.1×(500,000−3,832) + 0.9×(650,000−373,927) = −198,153 − 49,617 + 248,466 = **≈ 696 gas**. Cross-check: pre 323,937 + call 3,832 + postOp attempt 373,927 = 701,696; A − 701,696 = 82,271 = penalty (77,224, from unused 772,241 × 10%) + entry overhead ≈ 5,047 — consistent with the 100k control's ≈ 5,267.

**2M control** (`test_g8t19_control_uncapped_2M`): δ = −74,506. Difference from the 100k control: exactly +190,000 = 0.1 × 1,900,000 (the callSlack difference) — confirming OVH ≈ **1,100** there too, with identical postOp gas.

**OVH verdict: CONFIRMED, OVH < 28,200 with ~27,000 gas of margin (design formula; true `_postExecution` entry overhead ≈ 5,000–5,267 gas, margin ~23,000).** OVH is path-independent in structure (entry ≈ 5k regardless of opReverted/opSucceeded and of callGasLimit). Worst-case δ at the design's parameters: 50,000 − 78,206 + 1,100 = −27,106 < 0 (design formula); exact formula gives −28,783. Both pass. The design FAILS on C-4 only if OVH > ~62,600 (at the fixture's 100k cap with corrected slack — see A.6); measured OVH is ~1,100.

### Caveat: the 100k control run is a base=0 degenerate case

In the trace, `SpendSettled` shows actualGasCost 327,416 gwei, streamPortion 977,416 gwei, basePortion **0**, postOpGasReserveCost 650,000 gwei — the stream (0.01 ether accrued) absorbs everything, so the base-split path is not exercised. The GasProfiles worst case (basePortion = 0.04065 ether, first-time registry writes) is the binding path for a reason. This does not affect OVH (an EntryPoint-side term), but it means the trace-true worst-case postOp gas on a split path was not re-measured here; the reliable worst-case postOp number remains GasProfiles' 590,104 (Method A, fresh setUp, cold).

## A.2 The ~21k per-call measurement artifact (metrology note)

A bare `probe.noop()` external call measured from a test contract costs **21,636** gas (trace frame [21251]); a call to an EOA with no code costs **23,751**; pure arithmetic costs 45 (`gasleft()` itself is fine); a `read3` staticcall costs 7,374 first (cold SLOADs 3×2,100 = 6,300 — CORRECT). Via a non-Test helper contract, the inner call costs ~3,667. `MiniProbe3` (`BareNoop`/`BareNoop2` — trivial contracts with only `noop()`/`setX`): bare noop **21,546**; `setX` 0→1 **43,916**; 1→2 **26,816** (difference exactly 17,100 = 20,000 − 2,900, confirming zero→non-zero SSTORE 20,000 vs update 2,900).

So **every external call made BY the test contract frame carries ~+21,000–24,000 gas** in this environment (Foundry 1.10.1, this `foundry.toml`: `gas_limit = 1073741824`, `block_base_fee_per_gas = 0`, Cancun, optimizer 200 runs). The exact mechanism was not identified from inside the environment; the artifact is calibrated, not explained. Consequences, stated precisely:

- It inflates every `gasleft()`-delta measurement of a direct external call from a test contract — including GasProfiles' Method A numbers (each `_measure*` does one pranked external call) and my postOpUsed/callUsed/debit numbers.
- It does **not** affect the EntryPoint's own accounting (events, deposit deltas) or internal frame gases — so δ = A − S is real, and the trace-derived OVH (§A.1) is unaffected.
- The direct postOp measurement (setup #2) is additionally polluted by shared-state effects: setup #1's writes change cold/warm and zero/non-zero profiles for setup #2 (defender `recordSpend` [54134] in setup #1 vs [21934] in setup #2, −32,200 ≈ two 20k→2.9k conversions; registry `recordSpend` [60695] vs [114695], +54,000, not fully decomposed). The direct measurement is NOT a faithful reproduction of the in-try postOp gas. The reliable worst-case postOp number remains GasProfiles' 590,104.
- The phantom alone does NOT explain the raw OVH = −110k: correcting postOpUsed/callUsed by −21,000 each shifts OVH by only +16,800. The remaining ~95k is the shared-state difference between the direct postOp and the in-try postOp (see the sub-frame diffs above). The trace ground truth (§A.1) bypasses both problems.
- One-sided uncertainty on the binding path: if the +21k artifact applies to GasProfiles' Method A 590,104, the true binding path is ≈ 569,000 — which would only INCREASE headroom. I do **not** subtract it (mechanism unproven); the floor verdict below uses 590,104 as measured, i.e. the conservative direction.

## A.3 Headroom recomputation — the debit correction

### The design's debit figure is refuted as "worst case"

F-GAS-2 (Attack Analysis) prices the escrow debit at +19k warm to +23k cold, claiming the audit omitted "four cold SLOADs". Counting the actual storage accesses in the debit path (three-counter ledger as specified in Escrow Design §0.2 — `escrowFunded`, `escrowSpent`, `escrowWithdrawn` — plus `totalEscrowOutstanding`):

- **The "four cold SLOADs" are wrong.** The three per-policy counters are read by validation check 9b in the SAME handleOps transaction, so they are WARM (100 gas) in postOp under EIP-2929, not cold 2,100. The design counts the same SLOADs as cold in both validation (+6,400 ≈ 3×2,100, consistent with three-counter) and postOp — impossible in one transaction. Only `totalEscrowOutstanding` is cold in postOp (it is not read in validation): 1 cold SLOAD (2,100), not 4.
- **The policy-struct maxSpendPerTx check is a validation check (E8), not part of postOp's `_debitEscrow`** (M6 spec has no such check) — it does not belong in the postOp debit price.
- **The reservation-state read belongs to `settle()`**, already inside the 590,104 baseline — double-counting.
- **SSTORE pricing is wrong in both directions.** F-GAS-2 prices `escrowSpent`'s SSTORE as non-zero→non-zero (5,000, pre-Berlin `SSTORE_CLEAN_GAS`; the true Cancun warm update cost is 2,900) and entirely misses the FIRST-debit zero→non-zero SSTORE (20,000). The binding-path op is a first debit on a fresh policy. Confirmed empirically: `DebitProbe` first debit 55,884 (58,462 in MiniProbe) vs second 38,784 (38,862) — difference exactly **17,100 = 20,000 − 2,900**; `setX` 0→1 vs 1→2 differs by the same 17,100.

### Corrected debit (Method A, first debit, three-counter ledger)

Analytic (EIP-2200, validation having warmed the 3 counters): funded SLOAD 100 + spent SLOAD 100 + withdrawn SLOAD 100 + `totalEscrowOutstanding` SLOAD cold 2,100 + spent SSTORE 0→S′ 20,000 + total SSTORE non-zero→non-zero 2,900 + event ~1,100–1,400 + dispatch/arithmetic ~400–500 ≈ **27,200 gas**. Subsequent debit ≈ **10,100 gas** (spent update 2,900 instead of 20,000). Trace-frame cross-check: first-debit frame 55,541 minus the ~21k calibrated artifact ≈ 34,000 (upper bound, given the artifact's ±5k uncertainty by call shape); second-debit frame 38,441 minus artifact ≈ 8,000–17,000 vs model 10,100 — consistent.

So the design's +23k sits **between** the two real cases: too high for a subsequent debit (+10k) and too low for the worst case, the first debit (+27k analytic / +34k trace-upper). It undercounts the worst case by ~4,200 (analytic) to ~11,000 (trace-upper). F-GAS-2's subtotal (18,600 = 8,400 SLOADs + 5,000 + 5,000 SSTOREs) vs the correct 25,300 (before event) — under by 6,700; its two errors (4 cold SLOADs instead of 1; 5,000 SSTORE instead of 20,000 first / 2,900 subsequent) partially cancel.

### The ledger-shape inconsistency (concrete consequence)

Escrow Design §0.2 specifies **three monotonic counters** (`escrowFunded`, `escrowSpent`, `escrowWithdrawn`); §8 specifies a **single `escrowBalance` mapping**. The debit cost depends on which is implemented: three-counter first debit ≈ 27,200; single-balance first debit ≈ 22,000 (one warm SLOAD 100 + one 0→X SSTORE 20,000 + event ~1,400 + dispatch ~500). The design's +23k matches the **single-balance** shape, not the three-counter shape it specifies as the implementation. The design must pick one ledger shape; the binding path differs by ~5,200 gas. Separately, Escrow Design §8 item 1 claims `escrowBalance` and `totalEscrowOutstanding` are "already present" in the paymaster — `grep` finds **no occurrences** in `GasPassPaymaster.sol`. The escrow ledger does not exist in code at all (expected: design-only phase — but the claim that it is "already present" is FALSE).

### Corrected binding path, headroom, floor

| Quantity | Design's figure | Corrected (central) | Corrected (upper bound) |
|---|---|---|---|
| Binding postOp (opReverted) | 613,104 (= 590,104 + 23,000) | **617,304** (= 590,104 + 27,200) | **624,104** (= 590,104 + 34,000) |
| Headroom at 700,000 floor: (floor − gas)/floor | 12.41% | **11.81%** | **10.84%** |
| Exact minimum floor: gas / 0.9 | 681,227 | **686,005** | **693,449** |
| Test-14 ceiling 630,000: margin | 16,896 | **12,696** | **5,896** |
| Headroom at 650,000 floor | 5.68% (design's own binding) | **5.03%** | 3.99% |

**The 700k floor clears the 10% bar under every corrected value (10.84–11.81%). The 650k floor FAILS the 10% bar under every corrected value (and under the design's own binding, 5.68%) — the raise to 700k is required, not optional.** Test-14's 630,000 ceiling passes but with only ~6–13k of slack — tight against implementation variance (ledger shape alone moves it ~5k). Exact minimum floor 681,227 (design) → 686,005–693,449 (corrected). 690k would clear at 11.14% (design binding) / 10.55% (corrected central); 750k at 18.25% / 17.69%.

## A.4 WORST and H_MIN_FLOAT

- **WORST = 1,220,000 gas × 1 gwei = 0.00122 ether — arithmetic CONFIRMED.** (1,220,000 = 100,000 call + 100,000 verification + 20,000 preVerification + 300,000 pmVerification + 700,000 pmPostOp — the fixture op at the 700k floor.)
- **H_MIN_FLOAT = 10 × WORST = 0.0122 ether — arithmetic CONFIRMED.**
- **The 10× multiplier is ARBITRARY as a system-wide target.** Accounting Model §8 justifies it as "covers the simultaneous residual-revert exposure of 10 worst-case ops". 10 = `MAX_LIVE_RESERVATIONS_PER_USER` (`SponsorshipReservation.sol:284`) — per (policy, user). There is **no system-wide cap** on live reservations, so with U concurrent users the simultaneous exposure is 10×U×WORST. As a system-wide liveness target the multiplier is unjustified; it covers exactly **one user's** maximum reservation load. Solvency is unaffected (the M3 reserve-time gate is the real bound), but the float target should scale with expected concurrent users, and the design never states the assumed concurrency. Note also: WORST is denominated at 1 gwei; at higher base fees W′ scales linearly (Accounting Model §8 is honest about this fee-level dependence).
- **W′ (per-op reservation bound) ≈ 0.0013011–0.0013053 ether** at the fixture op: fullCost 1,220,000 + (PEN_MAX 80,000 + OVH ~1,100–5,267) × 1 gwei. Used in Part B.

## A.5 Validation floor 300,000

- Validation worst case **263,370 reproduced exactly** (A.1). Predicted with the escrow check: 263,370 + 6,400 = **269,770**. (300,000 − 269,770)/300,000 = **10.08%** — arithmetic CONFIRMED. (300,000 − 263,370)/300,000 = 12.21%; with a float gate of 276,770 → 7.74% (fails) — so the float gate must stay out of validation, as designed.
- The +6,400 is arithmetically consistent with 3 cold SLOADs (6,300) + comparisons — and those same slots are then WARM in postOp, contradicting F-GAS-2's cold postOp SLOADs (A.3). The C-3 cancelled-stream check costs ~0 incremental (stream wiring status already read by `_requireStreamWiring` in current validation); C-4 callGasLimit is calldata (~0); D-7 maxSpendPerTx comes from the already-fetched policy struct (~0).
- **Verdict: CONDITIONAL.** The 10.08% holds **if and only if** G-2b / G-8 test 16 measures ≤ 270,000. Test 16 does not exist (A.0). Until it is implemented and run, the validation floor is a prediction, not a measurement. The reserve() float-gate + liveByStream increment against the 400k bound (365,409 measured + ~6–8k analytic → ~371–373k < 400k) is likewise analytic only (no escrow code exists to measure against).

## A.6 The C-4 cap vs D-7b contradiction (major finding)

A 500,000-callGasLimit op has fullCost = (500k + 100k + 20k + 300k + 650k) × 1 gwei = 0.00157 ether (with the 700k floor: 0.00162 ether), which exceeds D-7b's `MAX_ESCROWED_MAX_SPEND` = 1 × WORST = 0.00122 ether. Validation check 8 (`GasPassPaymaster.sol:1622–1624`, `if (policy.maxSpendPerTx != 0 && worstCaseCost > policy.maxSpendPerTx) revert MaxSpendPerTxExceeded(...)`, strict `>`) therefore reverts it. **The C-4 500k cap is unreachable for escrowed policies; the effective max callGasLimit is ~100,000 (the fixture value), not 500,000.** The design never addresses the inconsistency.

**Proven empirically** (`test_g8t19_d7b_cap`, harness): policy with maxSpendPerTx = 0.00122 ether (D-7b's cap) and maxGasPerTx = 3,000,000 (wide, so only check 8 can reject):

- 500k-callGas op: handleOps reverts `FailedOpWithRevert` (selector `0x65c8fd4d`) with inner `MaxSpendPerTxExceeded` (selector `0x70efcaf7` = `keccak256("MaxSpendPerTxExceeded(uint256,uint256)")`).
- 100k-callGas op on the SAME policy: validates and executes, actualGasCost 712,910 gwei (matches the 100k control's A = 712,910 ✓).

(The reservation contract independently enforces the same cap: `reserve()` with 0.0016 ether against a 0.00122 ether maxSpendPerTx reverts `ReservationExceedsMaxSpend(1.6e15, 1.22e15)` — the caps are enforced at multiple layers.)

Consequences:

1. **Test 19 as specified (500k callGasLimit) is UNCONSTRUCTIBLE on an escrowed policy.** It can only run on a non-escrowed policy (OVH is EntryPoint-side, so the measurement remains valid for OVH — but the spec never states this).
2. **The C-4 fallback is VACUOUS for escrowed ops.** "If OVH ≥ 28,200, lower the cap to 400,000" changes nothing for escrowed policies — they cannot exceed ~100k anyway. The fallback that would matter is lowering `MAX_ESCROWED_MAX_SPEND` or the floors. (Conversely this makes the OVH bound much looser for escrowed ops in practice: the real penalty bound is D-7b's ~0.1×100k = 10,000, not 50,000. At the fixture's 100k cap with corrected slack, the inequality clears by ~62,600 gas — see A.1.)
3. **The C-4 derivation is simultaneously too pessimistic and incoherent:** it budgets a 500k penalty that cannot occur, while its test cannot run under its own caps. This does not fail property 7 (the reachable case is safer than claimed), but it fails the design's internal consistency: the C-4 cap, the D-7b cap, and the test-19 spec contradict each other.
4. C-4's arithmetic itself checks out: δ = 0.1·callSlack − 0.9·postOpSlack + OVH; worst case 50,000 − 78,206 + OVH < 0 iff OVH < 28,206 ≈ 28,200 ✓. With corrected slack (81,896): 50,000 − 73,706 + OVH < 0 iff OVH < 23,706 — still far above measured ~1,100.

## A.7 v0.7 postOp revert behaviour (verified against the actual EntryPoint)

From `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (v0.7.0):

- **No postOp retry.** `_postExecution` (lines 685–748) runs `try postOp` only when `mode != postOpReverted` (lines 704–712); on revert it reverts `PostOpReverted(reason)` (line 711), and `_executeUserOp` (lines ~128–151) then runs cleanup `_postExecution(postOpReverted, …)` which SKIPS postOp, charges `min(actualGasCost, prefund)`, and emits `PostOpRevertReason` + `UserOperationEvent(success=false)`. **Single postOp call per op.** `PostOpReverted` is an error, not an event (`IEntryPoint.sol:238` per the 8.5.1-D audit).
- **Penalty:** single term on combined unused execution gas, `PENALTY_PERCENT = 10` (line 46), `executionGasLimit = callGasLimit + paymasterPostOpGasLimit`, `unusedGasPenalty = (unusedGas × 10)/100` (lines 720–728).
- **`INNER_GAS_OVERHEAD = 10000` (line 39) is only a threshold** in `innerHandleOp`'s gas check, never actually consumed — the design's claim that OVH "includes INNER_GAS_OVERHEAD" overstates OVH by 10,000 (conservative direction for the S′ proof, but it eats C-4 margin).
- **`actualGasCost_pre` is measured in `innerHandleOp` before `_postExecution`** (line ~672); `S_i = actualGasCost_pre + pmPostOpGasLimit × fee` confirmed in the paymaster (`GasPassPaymaster.sol:1855–1857`, `postOpGasReserve` pinned from `parsed.pmPostOpGasLimit`, lines ~1355–1365).
- **Deposit charge on postOp revert:** the paymaster's deposit is charged `min(actualGasCost, prefund)` — the full failed-op cost (pre + call + postOp attempt + penalty + entry overhead), unattributed to any stream or escrow. This is the float-consuming event in Part B.
- **State rollback:** a reverting postOp rolls back its own frame's storage writes (including any partial `_debitStream`/`_debitEscrow` writes and the `settled` guard write); the reservation is NOT settled or released by the revert (settle never runs) — it stays locked (see B.1/B.2 and the empirical probe below).
- **Stale v0.6-era claims still in repo code.** The paymaster `_debitStream` docstring (`GasPassPaymaster.sol:2017`, lines ~2033–2035) says "the EntryPoint's one retry with mode `postOpReverted` re-attempts the debit" — **false under v0.7**. Test 8 `test_p84_postOp_revertAndRetry_cancelledStream` (`GasProfilesPhase84.t.sol:206`) tests a "retry" only via direct pranked calls, never through the real EntryPoint. The design's claim that the retry premise is "removed everywhere" is FALSE for the repo's code and tests (design-only phase, so the code was not changed — but the claim must be scoped to the design docs, not "everywhere").

## A.8 Property 7 verdict: NOT PROVEN (as specified)

**What is confirmed:** OVH < 28,200 (measured ~700–1,100 gas); the 700k floor clears the 10% bar under the corrected binding (11.81% central, 10.84% upper bound); WORST/H_MIN_FLOAT arithmetic; v0.7 postOp behaviour; the 650k→700k raise is required (650k fails at 5.03% corrected).

**What blocks a PASS:**

1. The design's debit figure (+23k) is refuted as "worst case" — it undercounts the first debit by ~4,200 (analytic) to ~11,000 (trace-upper) under the ledger shape the design itself specifies (§0.2 three-counter).
2. The ledger shape is internally inconsistent (§0.2 three-counter vs §8 single-balance; binding differs by ~5,200 gas), and §8's claim that the ledger is "already present" in the paymaster is false (grep: zero occurrences).
3. The C-4 500k cap is unreachable for escrowed policies (D-7b contradiction, proven empirically in A.6); the C-4 fallback (lower to 400k) is vacuous; test 19 as specified is unconstructible on an escrowed policy.
4. The design's own acceptance gate (G-8 tests 14–19) does not exist. In particular test 14 (ceiling 630,000 — passes with only ~6–13k slack under the corrected binding) and test 16 (validation ≤ 270,000) are unmeasured.

**This is not a FAIL of the floor** — the floor survives adversarial correction with 10.8–11.8% headroom. It is a NOT PROVEN of the property as specified. Conditions that would convert this to PASS: (i) pick ONE ledger shape (§0.2 or §8) and re-derive the debit + binding + floor from it; (ii) reconcile the C-4 cap with D-7b (state the effective ~100k ceiling for escrowed policies and restate test 19's configuration); (iii) implement and run G-8 tests 14–19, in particular 14 (ceiling) and 16 (validation bound), against the corrected figures; (iv) correct the stale retry claims in the paymaster docstring and test 8 when the code is next touched.

---

# (B) Liveness vs solvency — testing the stated limitation

The design states A-P provides **solvency isolation, NOT strict liveness isolation** (Theorem 2, Accounting Model §3; Escrow Design §1, §9; Architecture Comparison §1; Open Risks U-6). Theorem 2's proof is by construction: a shared float admits a state where one policy's activity consumes the float or its reservation capacity, blocking others, while solvency (I-E2-R: F ≥ 0, D ≥ E) still holds. I test it with two scenarios.

## B.1 Scenario 1 — reservation-lock exhaustion (CONSTRUCTIBLE, no malice, no revert needed)

**Setup.** Float F = H_MIN_FLOAT = 0.0122 ether. Per-op reservation bound W′ ≈ 0.001305 ether (A.4: fullCost 0.00122 + penalty/OVH margin ~0.000085). `MAX_LIVE_RESERVATIONS_PER_USER = 10` (`SponsorshipReservation.sol:284`); `MAX_RESERVATION_TTL = 3600` s (1 h, `SponsorshipReservation.sol:273`); `reserve()` is `onlyReserverOrSelf(user)` (`SponsorshipReservation.sol:490`, modifier lines 406–407) — **any authorized user can reserve for themself**, no reserver role needed; `reserve()` checks the amount against the policy's available quota, not the user's funds.

**Attack (zero cost).** User U, authorized on policy P, calls `reserve()` 9 times for worst-case ops (0.001305 ether each) and does not submit them (or submits them slowly). Cost to U: 9 × `reserve()` gas only — no funds are spent, no op is executed, no revert occurs. R = 9 × 0.001305 = 0.011745 ether locked. F − R = 0.0122 − 0.011745 = **0.000455 ether < W′ = 0.001305 ether**.

**Effect.** User Q (any policy, fully solvent, untouched escrow E_Q intact) calls `reserve()` → the M3 float gate (F − R ≥ W′) fails → `reserve()` reverts (`InsufficientFloatForReservation`). Q cannot submit any worst-case op. Q stays blocked until U's reservations settle, are released, or expire (≤ 1 h). U can sustain the block indefinitely by releasing and re-reserving, or by re-reserving after expiry. (The 10th reservation fails even for U: 10 × 0.001305 = 0.01305 > 0.0122 — the float target is exhausted by a single user at 9 reservations.)

**Solvency throughout.** F ≥ 0 (no reverts, nothing charged); D ≥ E (no escrow touched); I-E2-R holds at every step. **The theorem is intact and the scenario is real: Q's liveness is destroyed by P's user's activity while solvency is untouched.** Code grounding for the stuck lock: `_reservedByUser` "moves ONLY on reserve (+amount) and on settle/release/markFailed/releaseExpired (−reserved)" (`SponsorshipReservation.sol:310`); a reservation that is never submitted stays live until its TTL. Empirically confirmed that a failed op's reservation stays locked: in the revocation probe (B.2) the reservation remained `Pending` (status 1) after the failure.

**Why this matters quantitatively.** H_MIN_FLOAT = 10×WORST is exactly one user's maximum reservation load (A.4). The float target is sized for ONE user, not for the system's concurrent users. Any second concurrent user holding worst-case reservations is a liveness casualty by construction. In normal operation this is a transient delay (ops settle in seconds–minutes); as a deliberate grief it is a ≤1 h block per cycle, renewable at zero cost. The design never quantifies this attack cost (zero) or the block duration (≤1 h per cycle).

## B.2 Scenario 2 — float exhaustion via postOp reverts (HYPOTHETICAL — no reachable trigger demonstrated)

For the float itself to be consumed, postOp must revert: the EntryPoint charges the paymaster's deposit `min(actualGasCost, prefund)` for a failed op (A.7), unattributed to any stream or escrow. The design sizes H_MIN_FLOAT for 10 full-W′ reverts (10 × 0.001305 = 0.01305 > 0.0122 — one user's 10 reverts would exhaust it). I attempted to construct such a revert via handleOps and **could not**:

1. **Spender revocation (owner-only) — caught at validation, not postOp. PROVEN.** Harness `test_g8t19_postop_revert_charge`: stream linked, op reserved, then `stream.setSpender(paymaster, false)` (`GasStreamController.sol:203`, `onlyOwner`), then real `handleOps`. Result: handleOps reverts `FailedOpWithRevert` (`0x65c8fd4d`) with inner `StreamSpenderNotAuthorized` (selector `0x3fb83d6a` = `keccak256("StreamSpenderNotAuthorized(bytes32,address)")`, `GasPassPaymaster.sol:727`); **deposit delta = 0** (validation failures are not charged); reservation stays `Pending` (locked). Validation re-runs inside the SAME handleOps tx as postOp, so a revocation that lands before handleOps is caught at validation (AA33), and a revocation cannot land between validation and postOp inside one tx. **The window is zero.** (The same holds for stream cancellation: C-3 catches it at validation; the cancel tx cannot land between validation and postOp in one handleOps call.)
2. **Self-release during execute — blocked by a hash fixed-point.** `release(bytes32 userOpHash)` is callable by the reservation's user (`SponsorshipReservation.sol:578–583`: `if (!reservers[msg.sender] && msg.sender != r.user) revert CallerNotReserver`). But the account cannot know its own op's hash in advance: the hash is computed over the op's callData, and the callData would have to contain the hash — h = H(op(callData(h))) is infeasible for a cryptographic hash. Releasing another user's reservation is blocked by the `msg.sender == r.user` check. `markFailed`/`releaseExpired` take the same hash (same problem; `markFailed` is reservers-only anyway, `SponsorshipReservation.sol:634–635`).
3. **Garbage paymasterData context — closed.** `_decodeContext` is called ONLY at postOp (`GasPassPaymaster.sol:1833`; defined line 2465), never in validation — but the context is **constructed by the paymaster in validation**, not supplied by the user (validation parses `paymasterAndData[52:]`, lines 1433/1437). The user cannot inject a malformed context.
4. **Account's execute phase** can only touch allowlisted targets (validation checks E6/E7); a well-configured sponsor's allowlist cannot break postOp's preconditions (stream/registry/paymaster admin functions are owner/admin-only). A sponsor who allowlists a dangerous target (e.g. the reservation contract itself) creates the hole — but that is a misconfiguration, not a reachable attack under the design's assumptions.

**The remaining postOp-revert causes are:** (i) postOp out-of-gas — i.e. the floor being wrong, which is property 7 itself (measured: it is not wrong, A.1/A.3); (ii) a paymaster/reservation implementation bug (e.g. `_debitEscrow` arithmetic) — an implementation defect, not a design property; (iii) a settle() revert — needs a status/amount mismatch, i.e. a bug (settle accepts Pending or Reserved, so a missing `markValidated` does not revert it).

**Cost arithmetic (why even the hypothetical is weaker than the naive reading).** The earliest reachable revert (at `_debitStream`, before the expensive settle) costs only ≈ **0.000471 ether**: preOpGas 323,587 + call ~3,498 + postOp attempt ~71,764 (test-8's 92,764 direct measurement, `GasProfilesPhase84.t.sol:206`, minus the ~21k artifact, A.2) + penalty ~67,474 (unused 674,738 × 10%) + entry ~5,000 ≈ 471,323 gas. Ten such reverts = 0.00471 ether **< F = 0.0122** — one user CANNOT exhaust the float via early reverts (the 10-live cap binds first). Exhaustion needs LATE reverts (A_i ≈ W′ = 0.001305): 10 × 0.001305 = 0.01305 > 0.0122. Late reverts need postOp OOG (floor failure) or a settle bug. So the design's H_MIN_FLOAT sizing (10 full-W′ reverts) is the most pessimistic case, and it has **no demonstrated trigger** under the revised design.

**Honest statement, both directions:** (a) this is reassuring for the design — the float-exhaustion attack is harder than the naive reading of "10 reverts exhaust the float"; (b) it is also a gap — the design never justifies WHY 10 full-W′ reverts is the right sizing. If reverts are (near-)unreachable, H_MIN_FLOAT is oversized; if they ARE reachable via some vector the design does not name, the trigger must be named and the sizing re-derived from it.

## B.3 Recovery asymmetry (the part the design does not specify)

- **Locks are recoverable:** `markFailed` by the SDK monitor/reserver (`SponsorshipReservation.sol:634`), `releaseExpired` after TTL ≤ 1 h, or the user's own `release()` (`SponsorshipReservation.sol:578`). Scenario 1 is therefore **transient and self-healing** (bounded by op settlement time or the 1 h TTL).
- **Float is NOT recoverable except by owner top-up.** `markFailed`/expiry release the lock (R decreases) but do not restore F — the revert charge is gone. If scenario 2 ever occurred, Q would stay blocked even AFTER all locks released (F′ ≈ 0.0005 < W′ = 0.001305) until the owner tops up the float. **The design specifies no top-up procedure: no owner, no funding source, no response time, no monitoring/alerting.** The liveness recovery of A-P therefore depends on an unstaffed, unspecified operational duty. This is the concrete form of U-6 for the owner: it is not only "do you accept solvency-only isolation?" but "who is on call to top up the float, with what funds, how fast?"

## B.4 U-6 assessment — honestly recorded, PENDING, and mis-framed as binary

- **Honestly recorded: YES.** The narrowing is stated in Escrow Design §1 ("What I-E2-R does not claim") and §9, Accounting Model §3 (Theorem 2) and §10, Architecture Comparison §1, and Open Risks U-6 (listed OPEN — user decision required). It is not hidden. No owner decision is recorded anywhere in the repo (and none was supplied to this review) — **U-6 is PENDING; I do not assume it approved.**
- **But the decision question is mis-framed as binary.** "Strict vs solvency isolation" is not the question the owner must answer. The real questions are quantitative: Is a ≤1 h block of all users by one user's 9 zero-cost reservations acceptable for the deployment? Is the float top-up duty staffed (who, with what funds, how fast)? What concurrent-user count is the float sized for (10× covers one user; what covers five)? None of these is posed in the docs.
- **The narrowing is legitimate as a design choice** — Theorem 2 is sound for a SHARED float (the B.1 construction is its witness). But Theorem 2 proves impossibility only for the shared float. A **partitioned float** (per-policy float sub-ledger inside the shared paymaster) is a different architecture that the design never evaluates — see C.3. The design presents "shared float → solvency only" as if it were the only option; it is not.
- **If B is chosen (my recommendation, C.3), U-6 is moot** — there is no shared float and no shared liveness coupling at all. The owner decision then reduces to "accept per-policy isolation by construction", which needs no U-6.

---

# (C) Architecture comparison: A-P vs B

A-P = shared Paymaster with per-policy escrow (the 8.5.2 design: M0–M8 + closures C-1…C-7, D-1…D-9). B = independent Paymaster and EntryPoint deposit per policy (Architecture Comparison §3).

## C.1 Separate comparison

| Dimension | A-P (shared paymaster + per-policy escrow) | B (independent paymaster + deposit per policy) |
|---|---|---|
| **Security properties** | Solvency isolation (I-E2-R) PROVEN conditional on M0–M8 + all closures holding; strict liveness isolation PROVEN IMPOSSIBLE (Theorem 2). Isolation is SOFTWARE: the escrow ledger + 15 mechanisms stand between a policy and the shared deposit. | Solvency AND liveness isolation BY CONSTRUCTION per policy: each policy's ops can only consume its own EntryPoint deposit. A policy's failure cannot touch another policy's funds or liveness. Isolation is STRUCTURAL: the EntryPoint's own accounting (already audited, in production) enforces it. |
| **Failure modes** | Any one of M0–M8 or the closures failing re-opens MED-1 for ALL policies (the design's own §0: "If any one is dropped, the design reverts to the REJECTED design"). A postOp bug (e.g. `_debitEscrow` under-debiting) lets one policy's ops consume the shared deposit beyond its escrow. A float miscalculation blocks ALL policies. A pointer bug re-introduces the 8.5.1 CRIT-2 shape (shared deposit, one gate). | A D-1 failure (reservation bypass) drains only that policy (bounded, local). A defender failure affects one policy. A stream failure affects one policy. A postOp bug can only drain that policy's deposit. No shared failure mode exists by construction. B still needs D-1 within a policy (Architecture Comparison §3.1) and the defender per policy — the per-policy mechanisms are the same, but their blast radius is one policy. |
| **Accounting equations** | The design's M0–M8 + closures: ~15 mechanisms, each with its own invariant (escrow ledger, float gate, over-debit, pointer freeze, reservation split, defender caps, …). Each is a potential implementation bug; the proof is conditional on all of them. The 700k floor + 10% bar + C-4 cap + D-7b cap must all be mutually consistent (they are not — see A.3/A.6). | The EntryPoint's own equations (prefund = maxCost; actualGasCost charged; deposit −= actualGasCost) + the reservation split (stream vs base) + D-1 within a policy. No escrow ledger, no float gate, no M6 over-debit, no pointer freeze. Each removed equation is a removed failure mode. |
| **Gas implications** | Binding postOp 617,304 (corrected, A.3) → 700k floor REQUIRED (11.81%; 650k fails at 5.03%). Validation 269,770 → 300k floor (10.08%, conditional). Reserve 365,409 + float-gate increment → ~371–373k vs 400k bound (analytic). | Binding postOp ≈ 590,104 − 27,200 ≈ **562,904** (projection: drops the escrow debit) → the 650k floor clears at ~13.4%; the 700k floor question disappears. Validation ≈ 263,370 − 6,400 ≈ **256,970** → 300k clears at ~14.3%. **But these are PROJECTIONS, not measurements** (the design admits this, Open Risks S3-R2; no B gas profile exists). B's floors must be measured before implementation, same as A-P's. |
| **Operational complexity** | ONE paymaster, ONE deposit, ONE float (H_MIN_FLOAT = 0.0122 ether) to fund and monitor. BUT: the float top-up duty is unstaffed and unspecified (B.3); the SDK routes all policies through one paymaster; the defender caps are global + per-policy; the pointer freeze + migration procedure (M0) is an extra operational path. | P paymasters, P deposits, P stakes, P floats to fund and monitor. SDK routes per policy (registry → paymaster mapping). Deployment is P× (deploy + stake + deposit + float). On a faucet-constrained testnet this scales linearly in P (see C.2). No float top-up duty shared across policies (each policy's float is its own; a policy's own float exhaustion blocks only that policy). |
| **Recovery mechanism** | Lock exhaustion: markFailed / releaseExpired / user release (transient, ≤1 h). Float exhaustion: owner top-up ONLY (persistent until then; no procedure specified, B.3). A MED-1 recurrence (escrow bug) requires a code fix + redeploy of the SHARED paymaster (all policies down during the fix). | Lock exhaustion within a policy: same per-policy mechanisms, but only that policy is affected. Float/deposit exhaustion within a policy: top up THAT policy's deposit (local, no cross-policy effect). A bug in one paymaster instance: fix + redeploy THAT instance (other policies unaffected). Recovery is local in every case. |
| **Remaining trust assumptions** | The escrow ledger + M0–M8 are all correctly implemented (15 mechanisms, zero defects — the 8.5.1-D audit found 6 blocking defects in the analogous design, so this assumption is strong); the float duty is staffed; the ledger shape is fixed (it is not — A.3); the C-4/D-7b caps are consistent (they are not — A.6). | Each paymaster instance is the same audited code (deployment, not logic, scales); the per-policy stake/deposit/float are funded; the registry → paymaster mapping is correct; B's floors are measured (S3-R2). No assumption about a shared ledger, a shared float, or 15 interacting mechanisms. |

## C.2 Is the P ≤ 5 threshold justified? No — as a number. The direction is right.

The design (Architecture Comparison §7, selection rule G-1) recommends **B outright for P ≤ 5**, A-R for large P with solvency-only, B for large P with strict isolation. The ONLY justification given for the number 5 is "at this scale the per-policy deployment cost is trivial". Testing that:

- **No costing is given.** No deployment gas per paymaster (a ~2,514-line contract; a few M gas, ~0.003–0.005 ether at 1 gwei — unmeasured), no stake total (each needs its own stake ≥ 0.1 ether and unstake delay ≥ 3600 s, per §3.2; the tests stake 1 ether), no deposit/float total (each policy needs its own H_MIN_FLOAT-equivalent ≈ 0.0122 ether against its own reverts — total float across P policies = P × 0.0122, vs 0.0122 shared under A-R; for P = 5 that is 0.061 ether total float vs 0.0122).
- **No crossover analysis.** Where does B stop being cheaper than A-P? The threshold's sharpness (P = 5 → B, P = 6 → A-R?) is arbitrary — there is no analysis of where the crossover actually lies (P = 10? P = 50?). The cost that grows with P under B is deployment + funding (linear, small per unit on testnet); the cost that grows with P under A-P is the shared-float liveness coupling (B.1: the float covers one user, not P policies' users) and the blast radius of a shared-paymaster bug. These are not the same kind of cost and were never compared on a common scale.
- **Faucet economics are ignored.** The 8.6 report documents the testnet faucet at ~0.2 PHRS/day (unverified) vs ~0.01 PHRS/12h. B's funding scales linearly in P (P stakes + P deposits + P floats); A-P's is constant (1 stake + 1 deposit + 1 float). At P = 5 with 1-ether stakes + 10-ether deposits (the test values), B needs 5× the funding of A-P — on faucet alone that is weeks of collection. The design's "P ≤ 5 → B outright" never prices this. (For the likely demo, P = 1–3, B is affordable; at P = 5+ it needs a funding plan, not a slogan.)
- **The direction is right anyway.** For small P, B's linear deployment cost is small and its structural isolation dominates A-P's 15-mechanism fragility + unstaffed float duty + shared liveness coupling. The threshold is unjustified as a NUMBER, but B is the right default for the likely deployment for reasons the design does not fully articulate (see C.3).

## C.3 Recommendation: B

**I would choose B (independent Paymaster + EntryPoint deposit per policy) for the likely deployment.**

Why, in order of weight:

1. **Structural isolation beats software isolation.** A-P's isolation rests on ~15 mechanisms that must ALL be correct (the design's own §0 concedes that dropping any one re-opens MED-1). The 8.5.1-D audit found 6 blocking defects in the analogous design — the base rate for "one of N mechanisms is mis-implemented" is high. B's isolation rests on the EntryPoint's own accounting, which is already audited and in production. The largest change set (A-R, per the design's own admission) is also the largest implementation risk, and the design never weighs implementation risk against B's operational cost. I do not select A-P merely because it requires fewer code changes — and the design's own framing ("A-R is the largest change set") cuts against A-P once implementation risk is counted.
2. **U-6 disappears.** B has no shared float, so there is no shared liveness coupling, no Theorem 2 narrowing to decide, and no unstaffed float top-up duty. The B.1 grief (one user blocking all users for ≤1 h at zero cost) is impossible across policies under B.
3. **The property-7 debate disappears.** B's binding postOp is ~563k (projection), so the 650k floor clears comfortably and the 700k floor, the C-4/D-7b contradiction, and the +23k debit correction all become moot. The floor question that consumed this entire review is an artefact of the shared-paymaster design, not of the underlying sponsorship problem.
4. **Recovery is local.** Every failure mode under B is bounded to one policy; under A-P every failure mode is global (shared deposit, shared float, shared paymaster).

**Conditions and caveats (stated plainly, not buried):**

- B's gas floors are **unmeasured** (S3-R2). Measure B's binding postOp and validation before implementation; my ~563k/~257k figures are projections from A-P's measurements minus the escrow debit/check, not measurements.
- B's funding scales linearly in P (P stakes + P deposits + P floats). For the likely demo (P = 1–3) this is affordable; at P = 5+ it needs an explicit funding plan on a faucet-constrained testnet. Do not adopt the "P ≤ 5 → B" threshold as a rule — adopt B because P is small and the isolation is structural, and re-evaluate if P grows to tens.
- B still needs D-1 within each policy, the defender per policy, and the per-policy reservation split. Those are the same mechanisms, with one-policy blast radius.
- **When A-P would be right:** if P turns out large (tens of policies) AND the float duty is explicitly staffed (named owner, funding source, response time, monitoring) AND the G-8 suite passes on the corrected figures AND the implementation is independently re-audited. None of those conditions holds today.
- **Unexamined fourth architecture (raised, not evaluated):** A-P with **per-policy float partitions** — a per-policy float sub-ledger inside the shared paymaster (a per-policy float balance F_p with a reserve-time gate amount ≤ F_p − R_p, topped up per policy). Theorem 2 proves strict isolation impossible for a SHARED float; a PARTITIONED float is a different design that bounds liveness isolation (P's reverts consume P's partition; Q is unaffected until P's partition is exhausted — or never, with hard partitions). The cost is float fragmentation (total float = Σ per-policy floats > shared float for the same coverage — the classic pooling-vs-partitioning tradeoff). The design dismisses it as "not specified" (Architecture Comparison §8) rather than proving it impossible or pricing the tradeoff. If A-P is ever revisited, this option must be evaluated before accepting solvency-only isolation.

---

# Appendix

## A. Measurement artifact — full calibration data

| Probe | Measured |
|---|---|
| Bare `noop()` external call (test-contract frame) | 21,546 gas (MiniProbe3 `BareNoop`); 21,636 (MiniProbe `probe.noop()`, frame [21251]) |
| Call to EOA (no code) | 23,751 |
| Pure arithmetic | 45 |
| `read3` staticcall, first (cold SLOADs 3×2,100) | 7,374 (correct) |
| `setX` 0→1 / 1→2 | 43,916 / 26,816 (diff 17,100 = 20,000 − 2,900) |
| DebitProbe first (3-counter, with event) | 55,884 (MiniProbe: 58,462); frame 55,541 |
| DebitProbe second | 38,784 (MiniProbe: 38,862); frame 38,441 |
| DebitProbe first no-event | 54,447 (54,492) |
| DebitProbe single-balance first / second | 34,400 / 34,400 (34,334 / 34,334) |

The artifact attaches specifically to external CALLs made BY the test contract frame (roughly the 21,000 intrinsic tx cost, varying ±~3k by call shape/calldata). Its mechanism was not identified; it is calibrated, not explained. It does not affect EntryPoint-internal accounting (events, deposit deltas, trace frame gases of internal calls).

## B. Harness inventory (all under `/tmp/852f-measure/`, never in the repo)

- `tests/gas/G8Test19.t.sol` — `test_g8t19_primary_revert_500k`, `test_g8t19_secondary_success_500k`, `test_g8t19_control_100k`, `test_g8t19_control_uncapped_2M`, `test_g8t19_control_batch_100k`, `test_g8t19_debitProbe`, `test_g8t19_d7b_cap`, `test_g8t19_postop_revert_charge`; helpers `Mock4337Account2`, `NoopTarget`, `RevertTarget`, `DebitProbe`.
- `tests/gas/MiniProbe.t.sol`, `MiniProbe2.t.sol`, `MiniProbe3.t.sol` — artifact calibration.
- Repo copy: `/tmp/852f-measure/` (full copy of `~/workspace/pharos-gaspass/` at HEAD c1184b9; the repo itself was never modified — `git status` clean).

## C. Key source / line index for every claim

- G-8 tests absent: `tests/gas/` contains only `GasProfiles.t.sol`, `GasProfilesPhase84.t.sol` (13 tests, lines 127–326), `ReservationGas.t.sol`; G-8 specified only in `PHASE_8_5_2_GAS_BUDGET.md` §5.
- GasProfiles: test 8 `test_p84_postOp_revertAndRetry_cancelledStream` line 206; test 9 `test_p84_worstCase_validPath` line 226 (560,325); test 10 `test_p84_postOp_worstCase_opReverted` line 255 (590,104); test 11 `test_p84_postOp_worstCase_revokeTripwire_opReverted` line 288 (565,984); test 12 `test_p84_postOp_worstCase_settleRevert` line 326 (477,488).
- EntryPoint v0.7.0: `INNER_GAS_OVERHEAD = 10000` line 39; `PENALTY_PERCENT = 10` line 46; `_executeUserOp` line 76; `innerHandleOp` line 314 (gas check line 330); `_postExecution` lines 685–748; `try postOp` lines 705, `PostOpReverted` line 711; penalty lines 720–728. `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol`.
- Paymaster: `validatePaymasterUserOp` line 1261; `_parseUserOp` policyId lines 1433/1437; `_checkGasBoundAndCost` lines 1549–1602; `_checkSpending` line 1604, check 8 lines 1622–1624; `postOp` line 1824; `_decodeContext` called only line 1833, defined line 2465; `_debitStream` line 2017, stale retry docstring lines ~2033–2035; `getDeposit` line 1030; `postOpGasReserve` lines 1855–1857, pinned lines ~1355–1365. `contracts/GasPassPaymaster.sol`.
- Reservation: `ReservationStatus` lines 213–220; `Reservation` struct lines 229–262; `MAX_RESERVATION_TTL = 3600` ~line 272; `MAX_LIVE_RESERVATIONS_PER_USER = 10` line 284; `_reservedByUser` moves-only-on comment ~line 311; `onlyReserverOrSelf` modifier lines 406–407; `reserve()` line 490; `release()` line 578 (user-callable, lines 582–583); `markFailed` line 634 (reservers only, line 635); `getReservation` line 696. `contracts/SponsorshipReservation.sol`.
- Stream: `setSpender` `onlyOwner` line 203. `contracts/GasStreamController.sol`.
- Design docs: Escrow Design §0.2 (three counters) vs §8 (single balance; "already present" claim) vs §1/§9 (liveness limitation); Accounting Model §1 (W′), §3 (Theorem 2), §8 (H_MIN_FLOAT), §10; Attack Analysis F-GAS-2, RD-1/RD-7/RD-18, F-B-1/F-B-2; Architecture Comparison §1, §3, §7 (G-1 selection rule), §8; Gas Budget §2–§5 (test-14 ceiling 630,000; test-16 ≤ 270,000; test-19 spec); Open Risks U-6 (OPEN), S3-R2 (B gas unmeasured).
