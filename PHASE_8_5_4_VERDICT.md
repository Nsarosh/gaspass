# Phase 8.5.4 — Verdict (PROVISIONAL)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**This verdict is PROVISIONAL.** It is the design team's own assessment. A SEPARATE
independent adversarial reviewer (different agent, not part of this team) will
afterwards re-audit the revised design. This document does NOT self-certify final
acceptance. No implementation or deployment is authorized by this verdict.

---

## Verdict

# DESIGN FAIL — IMPLEMENTATION PROHIBITED

---

## 1. Why FAIL (the stop condition, applied as written)

The task's stop condition is: **"If any P0 invariant remains unproven, report FAIL
and do NOT recommend implementation."** Three P0 items remain unproven in this design.
Each is a proof gap *within the design itself* — not merely a measurement awaiting
implementation:

| # | Unproven P0 item | What is unproven | Why it cannot be closed by this design |
|---|---|---|---|
| 1 | **O-E1** (P0-1, B-DRAIN v2 integration) | No reachable real-`handleOps` `postOp`-revert trigger has been demonstrated. The unit-level bound proof is complete (ACCOUNTING_MODEL §2.4); the integration proof — that the mechanism engages in a real bundle — is NOT PROVEN. The stream-spender revocation is caught at validation, not `postOp`; deposit delta 0. | The design cannot demonstrate a trigger by reasoning alone. It needs an empirical demonstration (a trigger found in the EntryPoint/paymaster interaction, or a restatement of the float rule that does not claim a demonstrated loss). |
| 2 | **U-7** (P0-6, B-FUND full closure) | Direct `depositTo` bypass is bounded (detect + reconcile, masking 1:1), NOT closed. Full closure via a count-based (unmaskable) detector is specified as P1, blocked on BX-15 + test 16B. | The design explicitly adopts mitigation instead of closure. Rejection is impossible (immutable EntryPoint) and quarantine is impossible (single-uint deposit, no callback) — but "impossible to close on-chain" is a property of the problem, not a proof of the invariant. The invariant "unaccounted funds cannot invalidate solvency/isolation" is bounded, not proven. |
| 3 | **B2-9** (P0-7, enumeration completeness) | The CH-1–CH-11 channel enumeration is the best the design team could produce. Its completeness is NOT PROVEN. | A design team cannot prove its own enumeration complete. It inherently requires an independent re-enumeration — which is exactly what the separate adversarial reviewer is for. |

Two further items are stated assumptions rather than proofs, and are recorded here
so the reviewer can weigh them: **T6/T7** (monitor key compromise and censorship
defeat B-STALE v2; mitigations are operational, not on-chain) and **U-8** (whether
reverted ops consume attacker quota — an open question).

**The stop condition triggers on any one of these. Three trigger it.** The verdict
is therefore FAIL, not CONDITIONAL PASS. This is the stop condition operating as
written — not a judgement that the design work is without value (see §2).

## 2. What improved vs 8.5.3-B (why this FAIL is narrower than the last one)

The 8.5.3-B re-audit gave FAIL with a DISPROVEN transition table (B-C14: 61/70
transitions outside §2), a vacuous drain identity, a defeatable staleness switch, an
unimplementable configuration schema, a non-reproducing setter count, a false
withdrawal gate, and an unproven fund bypass. This phase closes the *design* of every
one of those:

| P0 | 8.5.3-B finding | 8.5.4 state |
|---|---|---|
| P0-1 | B-DRAIN identity vacuous (`SHORT_p ≡ 0`) | **Fixed as designed.** B-DRAIN v2 uses two independently measured quantities (`E_p` from paymaster counters, `A_p` from live `entryPoint.balanceOf`); exact-charge reconstruction in `postOp`; bound PROVEN at unit level (D-3). Remaining gap: O-E1 (integration). |
| P0-2 | B-STALE defeatable (permissionless refresh); `2W_p` unjustified | **Fixed as designed.** B-STALE v2 separates heartbeat submission (`MONITOR_ROLE`) from permissionless evaluation; `T_stale = κ·W_p`, κ = 1/8; `2W_p` REFUTED; 48h concern answered (max loss independent of `T_stale`). Remaining gap: T6/T7 stated assumptions. |
| P0-3 | B-CONFIGURE unimplementable (nonexistent fields; zero values fundable) | **Fixed as designed.** Exact field-level schema; `WORST_p := maxSpendPerTx` (proven from validation check 8); funding gate enforces parameter equality vs `D_ref`; degenerate floor; resetCap semantics. Remaining gap: B-CAP-RESERVE dependency (a)–(d); ADDON_GAS provisional. |
| P0-4 | P-FREEZE-B "15" does not reproduce | **Fixed as designed.** Reproducible inventory: 105 externally callable (103 strictly state-mutating: 79 + 24; + 2 view/pure entry points); 48 numbered rows; freeze key corrected to `D_p > 0 OR R_p > 0`. Remaining gap: freeze checks do not exist in code today (100% new code). |
| P0-5 | Withdrawal gate false (wrong quantity; omits stake/native) | **Fixed as designed.** GATE-HOT preserves `F_p − R_p ≥ H_p` and the deposit-side invariant; all six value-out functions gated + custody-bound; 18-case bypass proof (B-1–B-18). Remaining gap: depends on companion gates + Y-5. |
| P0-6 | B-FUND bypassable via direct `depositTo` | **Bounded, not closed.** Detect + reconcile adopted; IN/OUT definitions fixed (Y-3); masking bounded 1:1. Remaining gap: U-7 (full closure NOT PROVEN). |
| P0-7 | Theorem B-2 unqualified; isolation FAIL for stake | **Restated as designed.** Theorem B-2′ with six adversary classes; clause (a) PASS conditional; (b) NO claim vs A4; (c) NO control isolation vs A5 (C-F1/C-F2); (d) solvency isolated vs A6, liveness NOT. Remaining gap: B2-9 (enumeration completeness NOT PROVEN). |
| Gas | FRAME fails ≤5,000; binding postOp wrong; penalty gap G ≈ 54,000 open | **Measured and resolved.** 19B reproduced 11/11; FRAME 6,545–6,644 (bound refuted, `W′`/`H_p` recomputed); binding postOp corrected to 431,206 (+ debit); penalty gap G RESOLVED (comparison artefact); 700k floor passes on every basis. Remaining gap: validation floor CONDITIONAL (16B decides); B-unit binding paths unmeasured. |

**The 8.5.4 FAIL is narrower than the 8.5.3-B FAIL in a specific, checkable way:**
8.5.3-B failed on design errors (wrong tables, vacuous identities, false gates). 8.5.4
fails on three proof gaps that the design itself identifies and bounds (a missing
empirical trigger, a closure the problem may not admit on-chain, and a completeness
property that requires an independent party). That is progress — but progress is not
a pass under the stop condition.

## 3. Per-P0 verdict table

| P0 | Mechanism | Design verdict | Blocking condition |
|---|---|---|---|
| P0-1 | B-DRAIN v2 | CONDITIONAL PASS (unit) / **NOT PROVEN (integration)** | O-E1 — no demonstrated trigger |
| P0-2 | B-STALE v2 | CONDITIONAL PASS | T6/T7 stated assumptions; `evaluateAndTrip` gas unmeasured (21B) |
| P0-3 | B-CONFIGURE v2 | CONDITIONAL PASS | B-CAP-RESERVE dependency (a)–(d); ADDON_GAS provisional (19B on B binary) |
| P0-4 | P-FREEZE-B v2 | CONDITIONAL PASS | Inventory reproducible; freeze checks do not exist in code today |
| P0-5 | GATE-HOT | CONDITIONAL PASS | Depends on §5 companion gates + Y-5 single-release |
| P0-6 | B-FUND v2 | **NOT PROVEN as closure** / CONDITIONAL PASS as bounded mitigation | U-7 — full closure via count-based detector is P1 (BX-15 + 16B) |
| P0-7 | Theorem B-2′ | CONDITIONAL PASS | B2-9 — enumeration completeness NOT PROVEN |
| Gas | Gas model + floors | CONDITIONAL PASS | Validation floor CONDITIONAL (16B decides); B-unit binding paths unmeasured (15B/17B) |

## 4. What would change the verdict

The verdict changes only when the three triggering items are closed. Each has a
named closer:

1. **O-E1 → closed** by EITHER (a) a demonstrated reachable real-`handleOps`
   `postOp`-revert trigger (with a trace and a deposit delta), OR (b) a restatement
   of the float rule that does not claim a demonstrated loss, with B-DRAIN v2
   explicitly framed as defence-in-depth and the float sized without relying on the
   halt firing. (a) is empirical work; (b) is a design decision the owner must take.
2. **U-7 → closed** by EITHER (a) the count-based (unmaskable) detector specified
   as P1, proven and measured (blocked on BX-15 + test 16B), OR (b) an owner decision
   accepting bounded mitigation (detect + reconcile, masking 1:1, worst case degrades
   the early-halt guarantee to deposit exhaustion) as the final B-FUND posture, with
   the acceptance recorded. (a) is design + measurement work; (b) is an owner
   acceptance, not a proof — it would change the verdict to CONDITIONAL PASS only if
   the owner explicitly accepts it as the final posture.
3. **B2-9 → closed** by an independent re-enumeration of the shared channels that
   finds no channel outside CH-1–CH-11, or finds additional channels and the design
   is revised to close/acknowledge them. This is the separate adversarial reviewer's
   job — it cannot be closed by this team.

In addition, the measurement program (tests 14B–22B, GAS_METHODOLOGY §10) must be
executed on the shipping binary before any implementation decision: 15B/16B/17B
(B-unit binding paths + validation worst), 19B (FRAME/OVH on the B unit), 21B
(`evaluateAndTrip` gas). The 650k floor question, the B-LEDGER/B-SLIM shape (O-F2),
and the `createStream` branch (§8.3 of the setter inventory) must also be decided.

## 5. Precedent note (why not CONDITIONAL PASS)

The 8.5.3 design received a provisional CONDITIONAL PASS from its design team with
B-C14 NOT PROVEN — and the independent re-audit overturned it to FAIL. The design
team's verdicts in this lineage have consistently been one notch too generous (8.5.2:
provisional DESIGN PASS → FAIL on final review; 8.5.3: provisional CONDITIONAL PASS
→ FAIL on re-audit). This verdict does not repeat that pattern: where the stop
condition triggers, the verdict is FAIL, and the three triggering items are named so
the independent reviewer can attack exactly them. If the reviewer closes them, the
verdict can be revisited — by the reviewer, not by this team.

## 6. Handoff to the independent adversarial reviewer

Attack, in order:
1. **O-E1** — find a reachable real-`handleOps` `postOp`-revert trigger, or confirm
   none exists and the float rule must be restated.
2. **U-7** — find a direct-deposit path that breaks the 1:1 masking bound or the
   sponsoring property, or confirm bounded mitigation is the best achievable.
3. **B2-9** — re-enumerate the shared channels independently; any channel outside
   CH-1–CH-11 is a finding against the design.
4. **The conditional items** — P-DRAIN-2 (on-chain `#authorised ≤ U_p`), the
   B-CAP-RESERVE conditions (a)–(d), the GATE-HOT companion gates, Y-5
   single-release, the `createStream` branch, the count-cap counters, the M7
   enforcement site, and the `feeCeiling_p` storage location (D-C4: no field exists
   today).
5. **The measurements** — verify the 19B re-run values independently (the harness
   backup is `~/workspace/853b-measure-backup/G8Test19B.t.sol`; run logs are in
   `~/workspace/854-runs-19b-rerun/` and `/tmp/854-drafts/traces/`); verify the
   penalty-identity closure (GAS_METHODOLOGY §4) and the FRAME recompute
   (GAS_METHODOLOGY §3).
6. **The corrections** — verify the 103/105 count correction (SETTER_INVENTORY §9,
   D-S1), the `δ_race` form change (D-C3), and the B-14 resolution (D-C1) by re-running
   the greps and the arithmetic.

**Deliverables (10, repo root `~/workspace/pharos-gaspass/`):**
1. `PHASE_8_5_4_ARCHITECTURE_AND_THREAT_MODEL.md`
2. `PHASE_8_5_4_ACCOUNTING_MODEL.md`
3. `PHASE_8_5_4_TRANSITION_TABLE.md`
4. `PHASE_8_5_4_SETTER_INVENTORY.md`
5. `PHASE_8_5_4_ATTACK_TRACES.md`
6. `PHASE_8_5_4_PROOF_OBLIGATIONS.md`
7. `PHASE_8_5_4_GAS_METHODOLOGY.md`
8. `PHASE_8_5_4_TEST_MATRIX.md`
9. `PHASE_8_5_4_RESIDUAL_RISKS.md`
10. `PHASE_8_5_4_VERDICT.md` (this document)

**Nothing was implemented, deployed, or transacted. No contract, SDK, script, test,
or deployment file was modified. No private key, secret, or PHRS was used. Budget
$0. Repo has no remote — local commit only, never pushed.**
