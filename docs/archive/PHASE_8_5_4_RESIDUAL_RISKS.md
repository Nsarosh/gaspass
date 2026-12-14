# Phase 8.5.4 — Residual-Risk Register

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2.8, 3.9, `/tmp/854-drafts/S1_GAS.md` §11),
Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md`, `/tmp/854-drafts/S2_SETTER_INVENTORY.md`),
Sergeant 3 (`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md` §§6–8, `/tmp/854-drafts/S3_THEOREM_B2.md` §7).
**Severity scale.** P0 = blocks implementation; P1 = must be addressed before
deployment; P2 = must be documented and monitored; P3 = accepted / informational.
A risk is not closed by a design existing — only by the evidence named in its row.

---

## 1. P0 risks (block implementation)

| ID | Risk | Detail | Mitigation in this design | Status |
|---|---|---|---|---|
| O-E1 | No reachable real-`handleOps` `postOp`-revert trigger demonstrated | B-DRAIN v2's integration proof is conditional. The unit-level proof is complete; the event it defends against has no demonstrated trigger (stream-spender revocation is caught at validation, not `postOp`; deposit delta 0). If no trigger exists in practice, B-DRAIN v2 never fires in production. | B-DRAIN v2 is defence-in-depth; the float rule must be restated without claiming a demonstrated loss if no trigger is found | OPEN — P0 |
| O-E2 | B gas floors unmeasured on the SHIPPING binary | All floor verdicts rest on current-paymaster measurements + probe debits + estimates, NOT on the shipping B binary. Tests 15B/16B/17B must measure on the shipping binary. | 700k floor retained (passes on every basis); 300k validation floor CONDITIONAL (16B decides); 310k + cascade fallback specified | OPEN — P0 |
| B-07 | FRAME FAIL stands | FRAME 6,545–6,644 fails the ≤5,000 bound. `W′`/`H_p` recomputed in this document — the recompute is done here, but every downstream consumer (B-CONFIGURE, float rule, B-DRAIN `H_halt`) must adopt the recomputed constants as one change. | Recompute done (GAS_METHODOLOGY §3); cascade rule stated | OPEN — P0 (until adopted everywhere) |
| B-15 | PostOp-revert charge NOT PROVEN | Same underlying item as O-E1 (the reverted-`postOp` loss case has no demonstrated trigger) | See O-E1 | OPEN — P0 |
| U-7 | B-FUND full closure NOT PROVEN | Direct `depositTo` bypass is bounded (detect + reconcile, masking 1:1), not closed. Full closure via a count-based detector is P1, blocked on BX-15 + test 16B. | Detect + reconcile adopted; worst case degrades the early-halt guarantee to deposit exhaustion | OPEN — P0 (as closure); CONDITIONAL PASS (as bounded mitigation) |
| B2-9 | Channel enumeration completeness NOT PROVEN | CH-1–CH-11 is the best enumeration the design team could produce. An independent re-enumeration is required; any channel found that is not in the table is a finding against the design. | Re-enumeration assigned to the independent re-audit | OPEN — P0 |

## 2. P1 risks (must be addressed before deployment)

| ID | Risk | Detail | Mitigation in this design | Status |
|---|---|---|---|---|
| B-17 | Validation floor CONDITIONAL PASS | B-LEDGER projected worst ≈ 268,977 (ESTIMATED) — the 300k floor clears ≥10% by ~1,000 gas, WITHIN the estimation error. Test 16B decides; if higher, floor → 310k + full WORST/`W′` cascade. | 310k + cascade specified (GAS_METHODOLOGY §7) | OPEN — P1 |
| B-18 | Ledger shape inconsistency | Three-counter vs single-balance unresolved. Binding path given for BOTH shapes; the shipping binary's shape decides (O-F2). Design's single-balance first debit 22,000 REFUTED (measured 10,350–13,100). | Both shapes carried; no figure assumes one without stating which | OPEN — P1 |
| T6 | Monitor key compromise defeats B-STALE v2 | A compromised monitor key can heartbeat forever, defeating the liveness switch. Defence is key hygiene, rotation, and cadence-based anomaly detection — operational, not on-chain. | Stated assumption (S-7); operational mitigations must be runbooked | ACCEPTED (stated assumption) — P1 |
| T7 | Censorship of heartbeats | Censorship is out of scope for the on-chain design. | Stated assumption (S-8) | ACCEPTED (stated assumption) — P1 |
| C-8 | B-CAP-RESERVE dependency | Simple cap form conditional on (a) complete decrement set, (b) reserve-time cap admission check, (c) D-1 exact form, (d) own-`w_i` double-count resolution. Else the `δ_race` fallback applies. | Fallback specified; always safe | OPEN — P1 |
| W-9 | GATE-HOT depends on companion gates | If any companion gate (`updatePolicy` D==0 gates, ownership freeze, validation-time wiring checks) does not ship, B-8/B-9/B-10/B-14 survive as stated. | Dependency stated explicitly; VERDICT.md verdict is about the PACKAGE | OPEN — P1 |
| D-10 | Estimated B-DRAIN coefficients | `CALL_OVERHEAD` ≈ 1,000 ± 500; `EP_OVERHEAD` ≤ 5,000; account validation gas unprofiled. The BOUND holds for any error within the stated worst case, but `μ` is only as tight as these measurements. | Tests 15B/16B must measure; `μ` = 0.020 governs until then | OPEN — P1 |
| F_PREAMBLE pins v0.7.0 | `F_PREAMBLE` (1,261 max) and the penalty formula are load-bearing for B-DRAIN v2's exact-charge reconstruction. Any EntryPoint change requires re-measurement. | Re-measurement method specified (GAS_METHODOLOGY §4, minutes to run) | OPEN — P1 (documentation + process) |
| T-49 | Stream controller re-point mid-flight + colliding id | Contrived edge (owner-only re-point in the validation-to-`postOp` window AND a colliding stream id) — NOT PROVEN, documented, unfixed (R-1 caveat survives). | Documented; requires two simultaneous conditions | OPEN — P1 |
| S-10 | `evaluateAndTrip` gas at large `W_p` | ~3M gas at `W_p` = 86400 (ESTIMATED) may price the monitor out of evaluating frequently. If the cadence cannot be afforded, the early trip degrades — the hard cap + B-DRAIN v2 still bound the loss. | Test 21B must measure | OPEN — P1 |

## 3. P2 risks (documented and monitored)

| ID | Risk | Detail | Mitigation | Status |
|---|---|---|---|---|
| B-13 | Binding figures refuted as measurements | Design's 612,104/624,104 refuted as measurements (true 441,556–465,906); valid as conservative bounds. The 650k verdict is reversed on the frame basis. | Corrected in GAS_METHODOLOGY §5–§6; no design figure may cite a Method A delta as a true cost | CLOSED (as a documentation correction) — P2 |
| B-14 | Penalty gap G ≈ 54,000 | RESOLVED (comparison artefact; identity closes exactly 0 on all 7 variants with `F_preamble`). Remains open only as a documentation correction (apply the penalty formula with `F_preamble`, not `F`). | GAS_METHODOLOGY §4 | CLOSED (as an anomaly) — P2 |
| U-8 | Whether reverted ops consume attacker quota | Open question (affects the lock-exhaustion bound, not the money bound). | Recorded as open; must be decided at implementation | OPEN — P2 |
| Lock-exhaustion | 9 worst-case reservations block others' `reserve()` for up to 1h | Bounded availability effect (at most `W_p` of delay), not a money effect. | Reservation lifetime bounded by `W_p`; `R_p ≤ E_p` | ACCEPTED (bounded) — P2 |
| `F_epilogue` bundler-paid gas | ~5.3k gas/op is bundler-paid, deposit-unrefunded. The penalty over-covers it on every measured variant. | No action; recorded for the bundler work | ACCEPTED — P2 |
| Naming collision (`A_p`) | Shipped code uses `A_p` for the defender's attempt counter; this document uses `A_p` for the EntryPoint balance. | Implementation must rename one consistently before implementation. | OPEN — P2 (documentation) |
| 650k floor | Passes on the frame basis but NOT recommended (shipping binary unmeasured). | Retained 700k; 650k may be revisited ONLY on a frame-basis measurement of the shipping binary (15B/17B), never on a subtraction. | ACCEPTED — P2 |
| Heartbeat proves evaluation | The heartbeat proves key liveness + a recent chain read, NOT spend evaluation or alert delivery. | Off-chain watchdog must page a human if heartbeats or evaluations stop. | ACCEPTED (stated limitation) — P2 |
| Funding-time ordering | Heartbeat before funding is a procedure, not yet an on-chain check. A unit funded without a fresh heartbeat is born halted (fail-closed, but confusing). | B-FUND should enforce it at implementation. | OPEN — P2 |

## 4. Risks inherited unchanged from earlier phases (not re-litigated here)

| ID | Risk | Status |
|---|---|---|
| 8.5.1-MED-1 | Without per-policy escrow, a single allowlisted (compromised or mistakenly approved) sponsor can drain the entire shared deposit; defender caps default to OFF. | **This phase IS the fix attempt** (Option B per-policy escrow). The verdict on whether it is fixed is in VERDICT.md. |
| Deployment blockers (8.6) | No JS-tracer Debug API endpoint; no public bundler; faucet amount unverified; no testnet deployer wallet; no competition link; no git remote. | UNCHANGED — not addressed by this phase. |
| Shared operator (A5) | Timelock/admin is a single point of control failure. No control isolation is claimed. | ACCEPTED (stated) — operational mitigations (multi-sig, timelock delay, alerting) are out of scope for this design. |
| Shared code (A4) | No claim vs shared-code faults (registry, EntryPoint, OZ). | ACCEPTED (stated exclusion). |
| ERC-7562 residue | Stream accrual (bounded drift ≤ rate × window) is the irreducible residue of moving money-protecting checks out of validation. | ACCEPTED (bounded) — from 8.2. |
| Controller-repoint edge | Owner-only `setStreamController` re-point mid-flight + colliding id (T-49). | OPEN — P1 (see §2). |

## 5. Risk acceptance statement

The following are ACCEPTED (not closed, not mitigated on-chain) and must be carried
into the implementation decision as explicit acceptances by the owner:

1. **T6/T7** — monitor key compromise and censorship defeat B-STALE v2; mitigations
   are operational.
2. **A5** — no control isolation vs the shared operator; the operator's power is
   real and expected by the tests.
3. **A4** — no claim vs shared-code faults.
4. **B-FUND masking** — direct-deposit masking is bounded 1:1 (self-funded), not
   eliminated; worst case degrades the early-halt guarantee to deposit exhaustion.
5. **Lock-exhaustion** — bounded availability effect (≤ `W_p` delay), not a money
   effect.
6. **Heartbeat scope** — proves key liveness + recent chain read only, not
   evaluation or alert delivery.

An acceptance is not a closure. Each accepted risk must be recorded in the
implementation decision and re-examined at deployment. If the owner does not accept
any item on this list, the verdict in VERDICT.md must be revisited.
