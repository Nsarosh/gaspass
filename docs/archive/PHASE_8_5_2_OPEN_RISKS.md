# Phase 8.5.2 — Open Risks

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY. No contract, SDK, script, test or deployment configuration was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Baseline:** `PHASE_8_5_1_ESCROW_DESIGN.md` (commit `2217b3a`, Option A-P) and the 8.5.1-D audit (commit `c30b463`, verdict REJECT — 6 blocking findings). This document records everything this design does **not** close, every decision that belongs to the user, and every gate that must close before implementation.
- **Companion documents:** `PHASE_8_5_2_ESCROW_DESIGN.md` (the revised design); `PHASE_8_5_2_ACCOUNTING_MODEL.md` (exact equations, I-E2-R, master proof, Theorems 1–2); `PHASE_8_5_2_ATTACK_ANALYSIS.md` (18 findings RD-1–RD-18 + F-B-1/F-B-2/F-GAS-2); `PHASE_8_5_2_ARCHITECTURE_COMPARISON.md` (A-R vs B vs C, selection rule G-1); `PHASE_8_5_2_GAS_BUDGET.md` (floors, G-8).
- **Sources:** Sergeant 1 draft (residuals U-1–U-8, Part C); Sergeant 2 draft (residuals R1–R7); Sergeant 3 draft (closures C-1–C-7, G-8).

---

## 1. Deployment blockers (unchanged from Phase 8.6 — these gate deployment, not design)

These are not closed by this design and are not re-litigated here. They are listed so the design is not mistaken for a deployment authorisation.

1. **8.5.1-MED-1 MUST-FIX before final submission (user order 2026-12-07 ~23:02 Dhaka).** This design is the fix *design*; implementation, re-audit and user confirmation are still required.
2. Official competition link/source not verified (needs user, or standalone-build confirmation).
3. Testnet-only deployer wallet not provided (secure channel, never chat).
4. PHRS funding not provided (deploy ≈0.0165 PHRS + deposit + ≥1 PHRS stake + builder float).
5. No JS-tracer Debug API endpoint (safe-mode bundling BLOCKED; ZAN probed 2026-12-07 — JS tracer rejected with `PARAM_VERIFY_ERROR: invalid tracer type`, last free lead closed).
6. Public RPC lacks `debug_traceCall` (-32012) and rejects `forge script` (block-hash objects, -32602 `PARAM_VERIFY_ERROR`). ZAN also rejects block-hash objects.
7. T13 live safe-mode verdict BLOCKED. Legacy 84-byte flag flip needs an on-chain owner transaction after deploy.
8. Git remote URL not provided (local commits only). ERC-1155 live mint/transfer/burn unproven. No live EntryPoint round-trip.

---

## 2. Unresolved items from this phase (U-1–U-8, Sergeant 1 Part C)

| # | Item | Status after this design | What closes it |
|---|---|---|---|
| U-1 | **OVH unmeasured** (the EntryPoint overhead term in the drift inequality) — verdict-blocking for the full proof | **OPEN.** The proof (Accounting Model §6) is conditional on OVH < 28,200 gas units. The C-4 cap (500,000) is derived from that bound. | G-8 test 19 (Gas Budget §5) measures OVH. If OVH ≥ 28,200, the cap is lowered and `WORST` re-derived; if no cap above the fixture's 100,000 need clears the inequality, the design fails. |
| U-2 | Floor G-2 (postOp floor) | **DECIDED by the coordinator (D-C10): 700,000.** User confirmation still required before implementation (gate G-2). | User confirms 700k (or the floor is re-decided to 750k if G-8 test 14 ≥ 630,000). |
| U-3 | Gas of the new mechanisms unmeasured | **OPEN.** The escrow debit (+19–23k, F-GAS-2), the E8 gate (~6,400), the pointer gates and the defender rework are all *predictions* from prior measurements, not measurements of the revised code. | G-8 tests 14–18 (Gas Budget §5). Each has a falsifying ceiling. |
| U-4 | M5 failure mode (funding-time cap enforcement) | **DECIDED fail-closed (D-C5/M5).** `fundPolicy` reverts if `maxSpendPerTx` is 0 or above `MAX_ESCROWED_MAX_SPEND`; validation (E8) re-checks. | Implementation + the falsifying tests in Escrow Design §2 (C-2). |
| U-5 | M7 failure mode (stream pause/cancel lock) | **DECIDED (D-C9):** skip-when-unset + revert-when-unreadable; M7 adopted. | Implementation + `test_streamCancel_blockedWhileReserved` / `test_streamCancel_allowedWhenUnset` (Attack Analysis RD-16). |
| U-6 | **Strict liveness isolation impossible under A-P (Theorem 2)** — requirement decision, not closable by more design | **OPEN — USER DECISION REQUIRED.** The design narrows the requirement to **solvency isolation** (I-E2-R) and names Option B for strict isolation. If the user requires strict isolation (solvency + liveness), the answer is Option B, not A-R. | User decides: solvency only (A-R suffices) or strict (choose B). This decision must be recorded before implementation. |
| U-7 | M0 deployment procedure (pause-and-drain before first funding) | **Specified** (Escrow Design §8, runbook). Must be executed before first funding. | Deployment-phase execution; the runbook step is verified by `pointerAgreement() == true` + `totalEscrowOutstanding == 0` before funding. |
| U-8 | Cap values (`MAX_ESCROWED_MAX_SPEND`, `MAX_ESCROWED_CALL_GAS`, `H_MIN_FLOAT`) | **DECIDED by the coordinator (D-C10):** 0.00122 ether / 500,000 gas / 0.0122 ether. | User confirmation (with G-2) + G-8 test 19 (re-derives the call-gas cap from the measured OVH). |

---

## 3. Residuals from Sergeant 2 (R1–R7)

| # | Residual | Status | What closes it / notes |
|---|---|---|---|
| R1 | The registry's `updatePolicy` reads `escrowOutstanding` from the paymaster via try/catch — a cross-contract read that can revert if the paymaster is re-pointed or upgraded. | **Accepted, fail-closed.** If the read fails, `updatePolicy` reverts (safe, but blocks legitimate updates until wiring is repaired). | No closure needed — the failure direction is safe. The runbook notes it. |
| R2 | `escrowPaymaster` immutable field assumes a single-paymaster topology. A deployment sharing one defender across multiple paymasters cannot set it. | **OPEN — deployment topology decision.** Fallback: timelock-only changes + monitor alert, recorded as a residual. | User/deployment decision: confirm the single-paymaster topology, or accept the timelock-only fallback for the shared-defender case. |
| R3 | The defender's cap is a *rate* backstop, not a per-op guarantee. A single op can never exceed `maxSpendPerTx` (≤ 1 × `WORST`), so the per-op loss is bounded — but the backstop only bounds cumulative loss over a window. | **Accepted by design.** The per-op bound (D-7) and the rate backstop (M-A) are complementary; neither alone suffices and neither is claimed to suffice alone. | No closure needed — the two mechanisms are specified together. |
| R4 | If the defender is not wired (deployment misconfiguration), the backstop is absent. | **OPEN — deployment checklist item.** | Deployment checklist must verify the defender is set and `pointerAgreement() == true` before funding. A runtime check (paymaster reverts if no defender is set at funding time) is recommended as defence-in-depth but is not specified in this design — the re-audit may require it. |
| R5 | Pointer changes are impossible while *any* escrow (even 1 wei of dust) is outstanding. Migration requires draining all escrows first. | **Accepted, deliberate.** The freeze is the guarantee; the migration procedure M-P is the way to change pointers. | No closure needed — the runbook records M-P as the migration procedure. |
| R6 | The `activatePolicy` escrow gate (E6) is recommended defence-in-depth, not load-bearing. A policy can be activated without funding and still be safe (validation reverts at escrow 0) — but the gate's absence means activation does not *prove* funding. | **Accepted.** E6 is not load-bearing; E8 is. | No closure needed. |
| R7 | The reservation layer's R6 staleness (a reservation created before a policy update may reference stale parameters) is handled in Attack Analysis RD-11 (release-on-update + re-reserve), but the *implementation* of that handling (which contract performs the release, and in which transaction) is not specified in this design. | **OPEN — implementation detail.** | The implementation must specify the release-on-update mechanism and its test. The re-audit should verify it. |

---

## 4. Residuals from Sergeant 3 (architecture and gas)

| # | Residual | Status |
|---|---|---|
| S3-R1 | No third architecture qualifies (C1 standalone escrow is weaker and gassier; C2 vault is timing-impossible; C3 hybrid is dominated by B; C4 EntryPoint sub-accounts do not exist in v0.7). The comparison is A-R vs B. | **Closed by the comparison** (Architecture Comparison §4). The re-audit may propose a fourth architecture; if it does, the comparison must be re-run. |
| S3-R2 | B's gas figures are predictions, not measurements (B was not implemented). If B is selected, its floors must be measured by a B-equivalent G-8 suite before they are set. | **OPEN if B is selected.** |
| S3-R3 | The 700k floor's margin (12.41%) depends on the +23k debit (F-GAS-2) being the worst case. If the implementation measures a debit above +39,896, the floor must be re-decided to 750,000. | **OPEN until G-8 test 14 passes.** |
| S3-R4 | The Atlantic EVM is AntChainBase, not stock Cancun. SLOAD/SSTORE pricing was verified consistent with Cancun in the 8.1 probe series, but a live Atlantic gas measurement is a deployment-phase step. G-8 runs on anvil. | **OPEN — deployment-phase measurement.** |
| S3-R5 | The C-4 call-gas cap (500,000) is a complementary bound, not load-bearing (D-C2). If the re-audit disagrees with D-C2 (i.e. argues the cap *is* load-bearing), the M6 proof must be re-examined. | **OPEN — for the re-audit to challenge.** D-C2's rationale is recorded in Escrow Design §7. |

---

## 5. What the independent re-audit must try to disprove

A separate independent adversarial reviewer (different agent, not part of the 8.5.2 team) will afterwards try to disprove the following. This design is **not** accepted if any of these relies only on off-chain monitoring, owner promises, documentation, try/catch without persistent accounting guarantees, assumptions that `postOp` is retried, unbounded trusted relayers, or unmeasured gas estimates.

1. **I-E2-R conservation** (`D ≥ E` always) — the master proof (Accounting Model §6) and its 11-scenario table. The reviewer must attempt to construct a transaction sequence (including reverted `postOp`, concurrent ops, reservation expiry, stream cancel, policy update, pointer re-point, withdrawal) that violates `D ≥ E`.
2. **Revert-drain protection** — the withdrawal variant (shown unreachable under persistent D-1), the stream-cancel variant (closed by C-3), and the intra-bundle variant (closed by C-7). The reviewer must attempt to construct a bundle or sequence that drains the deposit without a corresponding escrow debit.
3. **Mandatory reservation** — persistent D-1 (I-D1) across all ten entry points E1–E10 (Escrow Design §3). The reviewer must attempt to fund or spend escrow on a policy with `requiresReservation == false`.
4. **Withdrawal isolation** — the withdrawal gates (eq. 9–10) plus the pointer freeze (P-FREEZE). The reviewer must attempt to withdraw escrow that is reserved, or to withdraw via a re-pointed pointer.
5. **Pointer immutability** — P-FREEZE on all eight setters + the `escrowPaymaster` immutable field. The reviewer must attempt a pointer change while `totalEscrowOutstanding > 0`, including via the defender/stream-controller setters (which previously stored no paymaster pointer).
6. **Defender accounting** — one basis SETTLED (D-B1), M-A, α=4/5 threshold (T-B1). The reviewer must attempt a base-only drain and a postOp-heavy drain that do not trip the backstop before 80% of the cap.
7. **Gas headroom** — the 700k floor (12.41% binding) and the 300k validation floor (10.08% predicted), and the G-8 ceilings (especially test 14's 630,000 absolute ceiling and test 19's OVH < 28,200). The reviewer must attempt to construct a path whose measured gas exceeds the floor's 10% bar.
8. **Coordinator decisions D-C1–D-C10** — each decision's rationale is recorded in Escrow Design §7 for the reviewer to challenge. In particular: D-C2 (M6 primary, cap complementary), D-C3 (M4 rejected), D-C4 (validation float gate not adopted), D-C6 (D-7b mandatory, overruling S2's "recommended"), D-C10 (700k adopted).

**Re-audit inputs.** The reviewer receives: the six 8.5.2 deliverables, the three sergeant drafts in `/tmp/852-drafts/` (S1 653 lines, S2 204 lines, S3 360 lines — including S1's M4, which the coordinator rejected in D-C3 and which the reviewer should examine independently), the 8.5.1 design docs (commit `2217b3a`) and the 8.5.1-D audit docs (commit `c30b463`).

---

## 6. Decision gates for implementation (summary)

Implementation is **not** authorised by this design. Before any code is written:

| Gate | Input needed | Closes when |
|---|---|---|
| **G-1** (architecture) | Policy-count forecast P | P known; selection rule (Architecture Comparison §7) applied; if P ≤ 5, B is recommended outright |
| **G-2** (postOp floor) | User confirmation of 700,000 | User confirms 700k (or 750k if G-8 test 14 ≥ 630,000) |
| **G-2b** (validation floor) | G-8 test 16 measurement | Measurement ≤ 270,000 → keep 300k; else raise to `ceil(measured/0.9)` rounded to 10k |
| **U-1** (OVH) | G-8 test 19 measurement | OVH < 28,200 confirmed; C-4 cap re-derived or confirmed |
| **U-3** (mechanism gas) | G-8 tests 14–18 | All ceilings pass |
| **U-6** (requirement scope) | **User decision** | Solvency only (A-R) vs strict (B) — recorded explicitly |
| **Re-audit** | Independent adversarial review | Reviewer fails to disprove §5 items 1–8, or the design is revised and re-reviewed |
| **R2** (topology) | Deployment topology | Single-paymaster confirmed, or shared-defender fallback accepted |
| **R4** (defender wiring) | Deployment checklist | Defender set + `pointerAgreement() == true` verified before funding (deployment phase) |
| **R7** (reservation staleness) | Implementation specification | Release-on-update mechanism specified and tested |

---

## 7. Accepted residuals (recorded, not closed)

These are known limitations that are **accepted** by this design (not oversights). Each is bounded and its bound is stated.

1. **Liveness coupling (Theorem 2).** P's reverts can delay/block Q's admissions until top-up/expiry (≤ 1 h). Bounded by `R*` (live reservations) and by the float top-up duty. Accepted under the narrow (solvency) scope; the strict scope requires B.
2. **Fairness (D-C3).** P's revert cost is socialised in the shared float until expiry or top-up. No write-off. Bounded by the float and by D-7 (per-op cap 1 × `WORST`). Accepted because the alternative (a trusted reconciler with haircut power) introduces a worse trust assumption.
3. **Owner can withdraw the deposit directly.** Gated only by `withdrawFromEntryPoint` ≤ deposit − `totalEscrowOutstanding`. Out of scope (owner is the deployer). Accepted; a multisig/timelock on ownership is a deployment choice.
4. **M7 droppable.** The stream pause/cancel lock may be dropped as a recorded residual (owner-triggered float consumption bounded by `R*` via M3). C-3 remains mandatory.
5. **Dust lock on pointers (R5).** 1 wei of outstanding escrow blocks all pointer changes. Accepted; migration procedure M-P is the remedy.
6. **Defender is a rate backstop, not a per-op guarantee (R3).** The per-op bound is D-7; the backstop bounds cumulative loss. Accepted; the two are specified together.
7. **Gas figures are budgets/predictions until G-8 passes.** The floors are adopted as design decisions, not verified facts. Accepted as a design-phase limitation; G-8 is the measurement that closes it.
8. **No live Atlantic measurement.** G-8 runs on anvil; the Atlantic EVM is AntChainBase. Accepted as a design-phase limitation; a live Atlantic gas measurement is a deployment-phase step.
