# Phase 8.5.2 — Gas Budget

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY. No contract, SDK, script, test or deployment configuration was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Baseline:** `PHASE_8_5_1_ESCROW_DESIGN.md` (commit `2217b3a`, Option A-P) and the 8.5.1-D audit (commit `c30b463`, verdict REJECT — 6 blocking findings). This document re-derives the gas budget from the corrected measurements and states the floors.
- **Companion documents:** `PHASE_8_5_2_ESCROW_DESIGN.md` (the revised design); `PHASE_8_5_2_ACCOUNTING_MODEL.md` (exact equations, I-E2-R, master proof); `PHASE_8_5_2_ATTACK_ANALYSIS.md` (18 findings RD-1–RD-18 + F-B-1/F-B-2/F-GAS-2); `PHASE_8_5_2_ARCHITECTURE_COMPARISON.md` (A-R vs B vs C); `PHASE_8_5_2_OPEN_RISKS.md` (unresolved items, decision gates).
- **Sources:** Sergeant 3 draft (gas budget §1–§5, closures C-1–C-7); Sergeant 1 draft (accounting model, M6 debit); Sergeant 2 draft (D-1, pointers, defender).
- **Conventions (floor-relative headroom, the only convention used):** headroom = `(floor − measuredGas) / floor`. The bar is **≥ 10% floor-relative**. "Measured-relative" figures (measured / floor) are not used — the re-audit (8.5.1-MED-1 follow-up) corrected the 8.5.1 fix report's "10.1%" to **9.21% floor-relative** (NEW-LOW-1), and that correction is adopted here. A floor that clears the bar under the measured-relative convention but not the floor-relative convention **fails**.
- **Fee assumption:** 1 gwei base fee (measured live on Atlantic, Phase 8). All ether conversions use 1 gwei. If the base fee rises, the ether values scale linearly; the gas figures do not change.

---

## 1. Corrected baseline measurements (what changed since 8.5.1)

| Figure | 8.5.1 design / fix report | Corrected (this phase) | Source |
|---|---|---|---|
| Worst-case `postOp` (opReverted) | 570,717 (8.4.1) → 590,104 (8.5.1) | **590,104** (retained — re-measured in 8.5.1, not re-measured here) | Phase 8.5.1 fix report; re-audit NEW-LOW-1 |
| Escrow debit cost (postOp) | +14–18k (audit's correction of the design's unmeasured debit) | **+19k (no event) to +23k (with event), cold** — **F-GAS-2** | Sergeant 3 §2 (Attack Analysis F-GAS-2) |
| Validation worst case | 246,683 (design) | **263,370** (audit correction) | 8.5.1-D audit §2.1 |
| Validation worst case with escrow check + float gate | — | **269,770** (escrow check alone, +6,400 over 263,370); **276,770** (with float gate, +13,400) | Sergeant 3 §3 (see §4) |
| 650k floor headroom | 9.21% baseline; 6.45% corrected (+18k) | **5.68% at +23k** (590,104 + 23,000 = 613,104; (650,000 − 613,104)/650,000) | This document §3 |
| 700k floor headroom | 13.13% with +18k debit (audit) | **12.41%** (613,104 → (700,000 − 613,104)/700,000) | This document §3 |
| 700k floor, exact minimum | — | **681,227** (613,104 / 0.9); 690k would clear at 11.14% | This document §3 |
| 700k debit tolerance | — | tolerates a debit up to **+39,896**; above that re-decide to 750,000 | This document §3 |

**F-GAS-2 (the audit's debit correction undercounts).** The audit's corrected debit (+14–18k) omits four cold SLOADs in the debit path: the per-policy `escrowBalance` read, the `totalEscrowOutstanding` read, the policy-struct read for the `maxSpendPerTx` check, and the reservation-state read for the `reserve()` conjunct. Each cold SLOAD is 2,100 gas (Cancun pricing; the Atlantic EVM is AntChainBase but SLOAD pricing was verified consistent with Cancun in the 8.1 PUSH0 probe series — the re-audit must re-verify this on the implementation). Four cold SLOADs add ~8,400 gas over the audit's figure in the worst case; the corrected range is **+19k (warm, no event) to +23k (cold, with event)**. The floor verdict in §3 uses **+23k** (the cold, with-event worst case). If the implementation measures a debit above +23k, the floor must be re-derived (see §3 tolerance).

**What was not re-measured in this phase.** This is a design phase; no contract was modified and no gas measurement was run. Every figure in this document is either (a) a measurement from a prior phase, carried forward and cited, or (b) a *budget* (a ceiling the implementation must measure against) or a *prediction* (derived arithmetically from (a)). The G-8 test suite (§5) is the measurement that closes the gap. Until G-8 passes, the floors below are **adopted as design decisions, not verified facts**.

---

## 2. Path-by-path recalculation (postOp)

All figures are worst-case per path, at 1 gwei, with the +23k escrow debit (cold, with event) included where the path debits escrow. The binding path is the one with the largest total; the floor must clear it at ≥ 10% floor-relative.

| Path | Composition | Measured / predicted gas | Notes |
|---|---|---|---|
| Normal `postOp` (successful, base-only, no stream, no reservation) | validate 213,796 (Phase 7.2 measured worst) + `postOp` base ~380,000 + escrow debit 23,000 | ~**590,000–613,104** | The 590,104 figure is the measured opReverted worst case (below); the normal path is bounded by it. |
| **opReverted (binding path)** | Measured worst 590,104 (8.5.1) + escrow debit 23,000 | **613,104** | Binding. Includes the revoke-tripwire and settle-revert coverage from 8.5.1. The debit runs before the revert path in the revised order (`_debitStream` → `_debitEscrow` → …), so the debit cost is present even on paths that later revert in settlement. |
| Stream debit (`_debitStream`) | Included in the 590,104 measurement (stream debit was present in 8.4/8.5) | included | The stream debit is a cold SLOAD + SSTORE on the stream state; its cost is inside the measured worst case. |
| NFT entitlement (`checkEntitlement` + entitlement debit) | Included in the 590,104 measurement (entitlement paths were measured in 8.4) | included | The entitlement check is a view on the token contract; its cost is inside the measured worst case. |
| Reservation settlement (`settleReservation`) | Included in the 590,104 measurement (reservation settlement was present in 8.3/8.4) | included | The settlement is a cross-contract call; its cost is inside the measured worst case. |
| Escrow debit (`_debitEscrow`, M6) | +19k (warm, no event) to **+23k (cold, with event)** | **+23,000** (used) | F-GAS-2. The debit is a per-policy `escrowBalance` SSTORE (5,000 warm / 20,000 cold for a zero-to-non-zero slot, 2,900 for a non-zero-to-non-zero update) + `totalEscrowOutstanding` SSTORE + event emission (~1,500–3,750 depending on topics/data). |
| Combined settlement + revert path | opReverted worst (590,104) + debit (23,000) + settlement-revert cleanup | **613,104** (bounded by the binding path) | The settlement-revert path (settle reverts after the debit) adds only the revert-cleanup cost, which is inside the 590,104 measurement's settle-revert coverage (477,488 in 8.5.1). |
| Worst-case failure path (reverted `postOp`, R6) | `postOp` reverts in `_debitStream` or `_debitEscrow` → EntryPoint cleanup (no retry, v0.7) → deposit charged the full final cost | **Charged, not debited** — the gas is charged to the deposit (eq. 7) and the escrow debit is zero | This path is not a floor question (the floor bounds the *gas limit*, not the charge); it is a drift question (Accounting Model §4, R6). The floor must be high enough that the *declared* `pmPostOpGasLimit` covers the revert path's gas, so the EntryPoint does not run out of gas mid-cleanup. The 700k floor covers it (613,104 < 700,000). |

**The binding path is opReverted at 613,104.** Every other path is bounded by it (the normal path is strictly cheaper — it does not pay the revert-cleanup cost). The floor decision in §3 is therefore a decision about one number: 613,104.

---

## 3. Floor decision G-2 — postOp floor 700,000 (adopted, D-C10)

| Floor | Binding path (613,104) headroom (floor-relative) | Verdict |
|---|---|---|
| 650,000 | (650,000 − 613,104) / 650,000 = **5.68%** | **FAILS** under every estimate (9.21% baseline without the debit, 6.45% at +18k, 5.68% at +23k). The 650k floor does not clear the ≥10% bar under any debit assumption. |
| 690,000 | (690,000 − 613,104) / 690,000 = **11.14%** | Clears, but with only 1.14 points of margin above the bar. Not adopted — too thin for an unmeasured debit. |
| **700,000** | (700,000 − 613,104) / 700,000 = **12.41%** | **ADOPTED (D-C10).** Clears with 2.41 points of margin. |
| 750,000 | (750,000 − 613,104) / 750,000 = **18.25%** | Clears comfortably. The fallback if the debit measures above +39,896 or if the re-audit requires a larger margin. |

**Exact minimum floor:** 613,104 / 0.9 = **681,227** gas (the smallest floor that gives exactly 10% headroom on the binding path). 700,000 is the smallest round 10k-multiple above 681,227 that also leaves margin for debit-measurement error. **Debit tolerance:** 700,000 tolerates a debit up to 700,000 × 0.9 − 590,104 = **39,896** gas; if the implementation measures a debit above +39,896, the floor must be re-decided to 750,000 (which tolerates a debit up to 84,896). **The floor is never lowered** (standing rule from Phase 7.2 — floors are raised only). If a future measurement shows the binding path is cheaper than 613,104, the floor stays at 700,000.

**What 700k does not cover.** The floor bounds the *declared* `pmPostOpGasLimit` and the *measured* `postOp` execution. It does not bound the EntryPoint's 10% unused-execution-gas penalty (that is bounded by M6's `S'` debit and the C-4 call-gas cap, not by the floor) and it does not bound the deposit charge on a reverted `postOp` (that is bounded by the float, M3, not by the floor). The floor is a gas-limit guarantee, not a money guarantee.

---

## 4. Validation floor and `reserve()` bound (G-2b)

**Validation floor — 300,000 retained, conditional on G-2b measurement.**

| Validation composition | Gas | Headroom at 300k (floor-relative) |
|---|---|---|
| Worst case measured (8.5.1-D audit correction) | 263,370 | (300,000 − 263,370)/300,000 = **12.21%** |
| + escrow check (E8 D-1 gate + D-7 checks + C-4 cap) | **269,770** (+6,400) | (300,000 − 269,770)/300,000 = **10.08%** |
| + float gate (S3 C-6 as originally drafted) | 276,770 (+13,400) | (300,000 − 276,770)/300,000 = **7.74%** — **fails** |

**Decision (D-C4):** the validation-time float gate is **not adopted** (redundant given M3 + the withdrawal gates, and it costs ~7k validation gas). The load-bearing float gate is the reserve-time gate (M3). The validation budget is therefore **269,770** (10.08% at 300k) — the 300k floor likely stays. **G-2b rule:** if the G-8 measurement of the worst validation (with the escrow check) is ≤ 270,000, keep 300,000. If it exceeds 270,000, raise the validation floor to `ceil(measured / 0.9)` rounded up to the next 10k multiple (predicted **310,000** → (310,000 − 276,770)/310,000 = 10.72% if the float gate were ever adopted; without it the predicted measurement is ~269,770 and no raise is needed). The validation floor is never lowered.

**Why the escrow check costs only ~6,400.** The E8 gate reads the policy struct (already fetched by validation — warm SLOAD), the per-policy `escrowBalance` (one cold SLOAD, 2,100, in the worst case where the policy was not touched earlier in the transaction), and performs two comparisons plus a conditional revert. The D-7 checks read `maxSpendPerTx` from the already-fetched policy struct (~0 added gas). The C-4 cap reads `userOp.callGasLimit` from calldata (~0 added gas). The C-3 cancelled-stream check reads the stream-wiring status (one SLOAD, warm in the normal path where the wiring was already read). Total: ~6,400 worst case, dominated by the single cold SLOAD.

**`reserve()` bound — 400,000.** `reserve()` fits the 400k bound in all cases (~371–378k predicted): the escrow conjunct (one cold SLOAD + one SSTORE for the reservation record), the float-lock conjunct (one SLOAD of `totalEscrowOutstanding` + one of the EntryPoint balance via `balanceOf` — a cold external call, ~2,600), and the reservation-record SSTORE. The 400k bound is a *ceiling for the test*, not a floor: `reserve()` is called by the relayer/SDK off the critical path (it is not inside `validateUserOp`/`postOp`), so its gas does not affect the 300k/700k floors. If `reserve()` measures above 400k, the implementation must optimise it (e.g. cache the EntryPoint balance read) rather than raising a floor.

**`ESCROW_MAX_GAS_PER_TX` = 1,220,000 gas.** This is the per-op gas budget used by the D-7 cap derivation: 700,000 (postOp) + 300,000 (validation) + 220,000 (execution/call margin, covering the target call itself up to the 500,000 C-4 cap's *used* portion — the cap bounds the *declared* call gas at 500,000, but the *used* call gas on the binding path is bounded by the fixture's 100,000 + the target's actual consumption; the 220,000 margin is the allowance for the target call's used gas on the worst measured path). At 1 gwei this is 0.00122 ether, which is `WORST` and therefore `MAX_ESCROWED_MAX_SPEND` (D-C6). If the C-4 cap is lowered (because G-8 test 19 measures a larger overhead), `ESCROW_MAX_GAS_PER_TX` and `WORST` must be re-derived consistently — the three numbers are one quantity, not three independent choices.

---

## 5. Measurement plan G-8 (revised)

The G-8 suite runs in `GasProfilesPhase84.t.sol` (the existing gas-profile test file). Tests 1–13 exist (Phase 8.4); **tests 14–19 are new in this phase** and are the measurement that closes U-1 (OVH) and U-3 (mechanism gas). Each test asserts a **ceiling** (the measured gas must be ≤ the stated ceiling) — a test that measures above its ceiling **fails the design**, it does not "pass with a note".

| # | Test | What it measures | Ceiling | Falsifies |
|---|---|---|---|---|
| 14 | Binding-path debit measurement | Worst-case `postOp` gas on the opReverted path **including** the escrow debit (cold, with event) | **630,000** (absolute ceiling — if the measurement exceeds this, the 700k floor does not clear 10%: (700,000 − 630,000)/700,000 = 10.00% exactly, so ≥ 630,000 is the boundary) | The 700k floor. If test 14 ≥ 630,000, re-decide to 750,000 or switch to B (Architecture Comparison §7). |
| 15 | Combined path | `postOp` gas on the combined settlement + revert path (settle reverts after the debit) | 630,000 (same ceiling — the combined path must be bounded by the binding path) | The claim that the binding path bounds all paths. |
| 16 | Validation + escrow check | Worst-case validation gas with the E8 gate + D-7 checks + C-4 cap + C-3 check | **270,000** (G-2b threshold — if exceeded, raise the validation floor per G-2b) | The 300k validation floor. |
| 17 | Escrow-revert gas | Gas consumed by a `postOp` that reverts in `_debitEscrow` (`InsufficientEscrow` on a crafted state) and by a `postOp` that reverts in `_debitStream` | ≤ 613,104 (bounded by the binding path — the revert path must not exceed the successful path's gas, else the floor does not cover the cleanup) | The claim that the revert path is bounded by the binding path. |
| 18 | `reserve()` gas | `reserve()` gas on the worst path (escrow conjunct + float gate + reservation record, cold) | **400,000** | The `reserve()` bound. |
| 19 | **Penalty-overhead (OVH) measurement** | The EntryPoint overhead term in the drift inequality: run an op with `callGasLimit = 500,000` that uses ~0 call gas on the worst-case postOp setup; measure `final − settledCost` (from `UserOperationEvent.actualGasCost` vs `SpendSettled` settled cost) and the overhead term `OVH = final − settledCost − 0.1·callSlack + 0.9·postOpSlack` | **OVH < 28,200 gas units** (the margin in the C-4 inequality, §2 of the Escrow Design) | The C-4 cap (500,000). If OVH ≥ 28,200, the cap must be lowered (to 400,000 → 40,000 penalty bound → 38,200 margin) and `ESCROW_MAX_GAS_PER_TX`/`WORST` re-derived. If OVH is so large that no cap above the fixture's 100,000 need clears the inequality, the design fails and the selection flips to B. |

**How test 19 is run.** The test uses a target contract whose fallback immediately returns (uses ~0 call gas) and sets `callGasLimit = 500,000` (the cap) on the UserOp. The `postOp` setup is the worst case (stream debit + escrow debit + reservation settlement + defender reporting). After `handleOps`, the test reads `UserOperationEvent.actualGasCost` (the deposit charge) and the `SpendSettled` event's settled cost (the escrow debit), computes `δ = final − settledCost`, and asserts `δ ≤ 0` (the M6 guarantee) and separately computes OVH from the identity above. The test is run **twice**: once with the C-4 cap enforced (the op validates) and once with the cap bypassed in a test-only harness (to measure the unbounded penalty — this second run is a measurement, not a passing test; it exists to confirm the cap is doing work).

**What G-8 does not measure.** G-8 does not measure Atlantic live gas (the tests run on anvil with the Cancun EVM; the Atlantic EVM is AntChainBase and its gas pricing for MCOPY/TSTORE/TLOAD was verified consistent in the 8.1 probe series, but a live Atlantic gas measurement is a deployment-phase step, not a design-phase step). G-8 does not measure the faucet, the bundler, or the EntryPoint's live behaviour. Those are deployment blockers (Open Risks §1), not gas-budget items.

---

## 6. Floor inventory (all floors, all decisions)

| Floor / bound | Value | Decision | Basis |
|---|---|---|---|
| `POST_OP_GAS_FLOOR` | **700,000** | Adopted (D-C10, G-2) | §3 — 12.41% binding headroom |
| `VALIDATION_GAS_FLOOR` | **300,000** (conditional on G-2b) | Retained, conditional | §4 — 10.08% predicted; raise to `ceil(measured/0.9)` if G-8 test 16 > 270,000 |
| `reserve()` bound | 400,000 | Ceiling for the test, not a floor | §4 — predicted ~371–378k |
| `ESCROW_MAX_GAS_PER_TX` | 1,220,000 gas | Derived | §4 — 700k + 300k + 220k margin |
| `ESCROW_MAX_SPEND_PER_TX` (`MAX_ESCROWED_MAX_SPEND`) | 0.00122 ether (1 × `WORST` at 1 gwei) | Mandatory cap (D-C6) | §4 — 1,220,000 gas × 1 gwei |
| `WORST` | 0.00122 ether | Derived | §4 — same quantity as above |
| `H_MIN_FLOAT` | 0.0122 ether (10 × `WORST`) | Liveness target (D-C4) | Accounting Model §8 |
| `MAX_ESCROWED_CALL_GAS` | 500,000 gas | Complementary bound (D-C2) | Escrow Design C-4 — re-derived from G-8 test 19 |
| Test 14 absolute ceiling | 630,000 gas | Falsifying ceiling | §5 — the 700k floor's 10% boundary |

**Standing rule (unchanged):** gas floors are never lowered to make tests pass. If a measurement exceeds a ceiling, the floor is raised (or the architecture changes), the test is not weakened.
