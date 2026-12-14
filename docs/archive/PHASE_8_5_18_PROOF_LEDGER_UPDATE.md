# Phase 8.5.18 — Proof Ledger Update (R-23 Pause-Drain, D1 + D2-P)

- **Audited commit (baseline):** `a5e60b0`
- **Branch:** `phase-8.5.18`
- **Date:** 2026-12-08

## Headline — read this first

- **Before this phase (8.5.17 headline): 169 ids — PROVEN 58 / CONDITIONAL 50 / NOT PROVEN 13 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 18.**
- **After this phase: 187 ids — PROVEN 71 / CONDITIONAL 52 / NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 20.**
- **Delta: +18 new rows** (13 P, 2 C, 1 NP, 2 D). **No letter moves on any pre-existing row.** R-23 stays **OPEN (Critical)** — its pause half is closed by measurement, its cancel/revoke halves remain open; the phase verdict is PARTIALLY MITIGATED, not FIXED.
- Recount script: `/tmp/recount8518.py` (arithmetic only — takes the verified 8.5.17 headline as base and applies the delta table below; it does not re-parse the 8.5.9 base, whose chain the 8.5.17 coordinator already reproduced exactly with two independent scripts).

```
BASE 8.5.17: 169 ids  P58 / C50 / NP13 / R17 / S13 / D18
+18 rows:    P+13 / C+2 / NP+1 / R+0 / S+0 / D+2
FINAL 8.5.18: 187 ids  P71 / C52 / NP14 / R17 / S13 / D20
RECOUNT EXACT: 187 ids — P71/C52/NP14/R17/S13/D20
```

## 1. New rows added this phase

Convention (as in prior closers): a new row enters as P when the finding is proven by execution/measurement; C when it holds only under stated conditions; NP when it is asserted but unproven; D when it is discharged (fixed/closed) in this phase.

### 1.1 Sergeant 1 findings (S1 report §4) — all proven by execution on the real EntryPoint v0.7.0

| ID | Status | Finding (one line) |
|---|---|---|
| N1 | P | Out-of-band pause is the cheapest, lowest-threshold R-23 path (V3 single-op drain; V9b profitable above ~1.22× fee asymmetry). |
| N2 | P | `rebaselineDeposit()` alone CANNOT recover from a halt trip (V8): it re-anchors only gaps inside [−δ, H_halt]; the post-trip gap is above H_halt by construction, so it reverts; a funded top-up does not close the gap; recovery needs an unfunded direct EntryPoint deposit first, then rebaseline. Corrects the 8.5.12 "paused rebaseline to resume" claim as a standalone step. |
| N3 | P | Execution-order precision (V7b): the trigger must precede the victim in execution order; drainable = validated-before-trigger AND executed-after-trigger. |
| N4 | P | Reservation stranding (V11): a drained op's reservation stays Pending with quota committed, permanently unusable; manual release is the only recovery. **Pause instance CLOSED by D1+D2-P in this phase** (reservation now Settles — `test_V11_reservationSettlesAfterPause`); **cancel/revoke instances remain open** pending D2-C/D2-R. |
| N5 | P | Any user is drainable (V14): the operator drains other users' ops, not only its own. **Pause instance CLOSED by D1+D2-P** (`test_V14_operatorCannotDrainAnotherUsersOp`); **cancel/revoke instances remain open.** |
| N6 | P | Victim execution rolls back (V1–V3, V7a, V14, V15a): `target.value == 0` after every drain — pure sponsor money + user liveness loss, no "user got served" offset. **Pause instance CLOSED by D1+D2-P** (execution preserved — `test_V2/V3/P1` assert `target.value() > 0`); **cancel/revoke instances remain open.** |
| N7 | P | Spender-revoke is a third trigger (V15a): in-bundle `setSpender(paymaster, false)` drains like pause/cancel. Independently confirmed by S2 as D2d (395,111 gas, repeatable). **NOT fixed by D1+D2-P** (D2-R held for an owner decision). |

### 1.2 Sergeant 2 finding (S2 report §2)

| ID | Status | Finding (one line) |
|---|---|---|
| P1 | P | Multi-victim amortization (measured): "griefing loses money at equal fees" is **refuted for N≥4** — one in-bundle pause op + N victims: N=3 → −7,676 gwei; N=5 → **+140,584 gwei profit at equal fees**; N=10 → +510,981 gwei. Mechanism (confirmed from canonical v0.7.0 source): `_postExecution` charges a 10% penalty on unused execution gas in ALL modes including `postOpReverted`. **Pause instance CLOSED by D1+D2-P** (`test_P1_onePauseOpFiveVictims_allSettle` — all 5 settle, no profit); **the same amortization applies to the cancel half**, which remains open. |

### 1.3 Sergeant 3 (S3b) residuals

| ID | Status | Finding (one line) |
|---|---|---|
| N-S3-2 | D | Stale D2-P code comment (doc defect) — **corrected in this phase**: shipped comments state D2-P-only scope and name D2-C/D2-R as held for owner decisions. |
| N-S3-3 | P | Cancelled-read failure + in-bundle cancel still drains (S3R13, EXECUTED) — the cancel half, open pending a D2-C owner decision. |
| N-S3-4 | P | Selector-exactness gap: a burning `spendFromStream` (empty returndata) still drains (S3R14, EXECUTED) — the cancel half, open pending D2-C. |
| N-S3-5 | P | The fallback trusts the controller's revert reason (S3R8, S3R15, EXECUTED): a misbehaving controller can redirect all stream spend onto base. Bounded by the base budget + P6 race; key separation is the only mitigation. **Accepted residual.** |
| N-S3-6 | P | D2 extends the P6 race to stream ops (S3R1d, EXECUTED): 2 fallback victims settle 0.07100625 ether vs 0.05 ether budget (1.42× overshoot). Bounded by one `maxSpendPerTx` per in-flight op (the accepted race bound). **Accepted residual.** |
| N-S3-7 | P | P7 flips: the defender is no longer blind under D2 (spend rate moves). Noted; no code change in this phase. |
| N-S3-9 | D | C1 unmeasured (S2 condition) — **resolved by direct measurement in this phase**: burning-defender + paused fallback postOp = 624,635 gas (opReverted, binding case), 25,365 headroom under the 650k floor. The feared ~684k does not materialize (the fallback replaces stream-debit work rather than adding to it). |
| N-S3-10 | C | D3 (pause/cancel timelock) is conditional on an unenforced config invariant, leaves revoke open, costs emergency response. Analytic only; D3 not shipped. |
| N-S3-11 | C | D4 (operational controls) fails as a fix, required as a control. Key separation, detector (now including `StreamPausedFallbackToBase`), redeploy runbook remain mandatory alongside any design. |

### 1.4 B2-9r scope caveat (new row, not a letter move on B2-9r itself)

| ID | Status | Finding (one line) |
|---|---|---|
| B2-9r-D2 | NP | B2-9r re-enumeration over the D1+D2-P tree: **NOT DONE**. B2-9r stays P for the baseline tree it was proven over, but its proof does not automatically extend to the changed code. Re-enumeration is required before any ship claim. |

## 2. Rows explicitly NOT moved (with reasons)

| ID | Status | Reason it stays |
|---|---|---|
| R-23 | OPEN (Critical) | Pause half CLOSED by D1+D2-P (measured: V2/V3/P1/D2-loop all settle; C1 passes at 624,635). **Cancel half OPEN** (V1/V7a/V7b/V9a drain pins; profitable above ~1.35× fee asymmetry; P1 amortization applies) and **revoke half OPEN** (V15a drain pin; 395,111 gas, repeatable). Phase verdict PARTIALLY MITIGATED. Needs owner decisions on D2-C (overturn R-1?) and D2-R (overturn Defect-1 part (2)?). |
| D-13 | C | Degraded δ/2 bound still unproven; tail residue e still unproven in general. Unchanged by this phase. |
| N-CFG-3 | NP | Governing precondition P13-01 as stated still false; restated P13-01' missing. Unchanged. |
| F-S1-1 | P, flagged ACCEPTED (a) | Brick remains possible by construction. **Update:** the acceptance is now an EXPLICIT owner choice (2026-12-08 ~18:31 Dhaka), not the "Sob pass kor" default — recorded in `docs/F_S1_1_ACCEPTANCE.md` §4, commit `a5e60b0`. All 6 conditions intact in this phase (no owner recovery mechanism introduced; no surplus adoption; no unbrick path; detector + runbook still mandatory; not classified as fixed). |
| B2-9r | P | Proven for the baseline tree (2 of 2 clean re-enumerations, Closer 14 + 15). Does NOT extend to the D2 tree — see new row B2-9r-D2 (NP). |
| CH-49 / CH-50 / CH-51 | D (via C14-01/02/03) | Unchanged; re-verified CLOSED by Closer 15 on a third fixture. |
| CHG-13, C12-05, C14-01/02/03 | P / D / D | Unchanged. |
| N-U7-5, N-U7-6 | S | Unchanged; specified falsifications still untested. |

## 3. R-1 pins — status after D2-P (no D2-C shipped)

- **6 of 7 R-1 pins break BY DESIGN if D2-C were shipped; none break under D1+D2-P.** The 7th (`test_r1_streamCancelledBeforeValidation`) still passes (that ordering was already base-only). The "15 cancel" blast radius in S2 §6.5 is 6 R-1 pins + 9 related pins; under D1+D2-P **zero** of them break — the full suite is green (841/0/2), and the cancel drain behaviour is pinned as residual evidence by V1/V7a/V7b/V9a/V15a in the new regression file.
- The OE1 halt test (`test_oe1_crossBundleHaltAndRecovery`) now drives the halt with cancel drains (16 victims, 0.0616 ether) — the halt mechanism is preserved as a cancel-path property.

## 4. What this phase proves, and what it does not

**Proven (measured, not asserted):**
- The pause half of R-23 is closed: pre-validation pause → base-only (D1); in-bundle pause → recorded base settlement with fallback event (D2-P); multi-victim pause amortization → no profit; reservations settle; innocent victims settle; 10 consecutive fallback episodes accumulate no residue beyond pre-existing EP overhead (~445 gas/episode).
- C1 (burning-defender worst-case postOp + fallback) = 624,635 gas < 650k floor. C2 (M2 validation with D1) = 281,465 gas < 300k floor. Paymaster +0 B (14 B EIP-170 margin preserved).
- The full suite is green with zero pre-existing failures; the 8 flipped tests fail on pre-fix code (fail-before verified).

**NOT proven:**
- R-23 as a whole (cancel + revoke halves open).
- B2-9r over the changed tree (B2-9r-D2, NP).
- D2-C / D2-R (held for owner decisions; their reversals of R-1 / Defect-1 part (2) are not authorized).
- Any deployment claim: nothing is deployed, no PHRS spent, no mainnet. The detector update (C4: add `StreamPausedFallbackToBase` to the detector) is still to do before any deployment.
