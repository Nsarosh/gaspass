# Phase 8.5.2 — Architecture Comparison

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY. No contract, SDK, script, test or deployment configuration was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Baseline:** `PHASE_8_5_1_ESCROW_DESIGN.md` (commit `2217b3a`, Option A-P) and the 8.5.1-D audit (commit `c30b463`, verdict REJECT — 6 blocking findings). This document compares the revised paymaster-local escrow ledger (A-R) against the alternatives, and states the conditions under which each is the right choice.
- **Companion documents:** `PHASE_8_5_2_ESCROW_DESIGN.md` (the revised design); `PHASE_8_5_2_ACCOUNTING_MODEL.md` (exact equations, I-E2-R, master proof, Theorems 1–2); `PHASE_8_5_2_ATTACK_ANALYSIS.md` (18 findings RD-1–RD-18 + F-B-1/F-B-2/F-GAS-2); `PHASE_8_5_2_GAS_BUDGET.md` (floors, G-8); `PHASE_8_5_2_OPEN_RISKS.md` (unresolved items, decision gates).
- **Sources:** Sergeant 3 draft (architecture comparison §6–§7, closures C-1–C-7); Sergeant 1 draft (accounting model, Theorems 1–2); Sergeant 2 draft (D-1, pointers, defender).
- **Decision rule (from the task):** do NOT select A merely because it requires fewer code changes. A-R is in fact the *largest* change set of the three options (§6). The selection below is on security properties alone.

---

## 1. The requirement, stated precisely

The 8.5.1-MED-1 finding is: without per-policy escrow, a single allowlisted (compromised or mistakenly approved) sponsor can drain the entire shared deposit. The fix must close that drain. The requirement has two possible scopes, and the architecture choice turns on which scope the deployment requires:

- **Solvency isolation (narrow scope):** no policy can spend another policy's escrow, and the deposit cannot go negative on escrow claims. Formally, I-E2-R: `D(t) ≥ E(t)` always (Accounting Model §4). A policy's reverts may consume shared float and delay another policy's admissions, but they cannot make another policy's escrow claims insolvent.
- **Strict isolation (broad scope):** solvency isolation **plus liveness isolation** — no policy's behaviour (reverts, reservations, cancellations) can delay, block or degrade another policy's sponsorship. Formally, Q's admissions and settlements are independent of P's state and history.

**Theorem 2 (Accounting Model §7) proves strict isolation is impossible under Option A-P.** Any single-paymaster, single-deposit design shares the float `F = D − E`, and a reverting `postOp` on P charges the shared deposit without debiting P's escrow, so P's reverts reduce the float available to Q. The only ways to remove the coupling are to remove the sharing (separate deposits — Option B) or to remove the revert's charge (impossible — the EntryPoint charges the deposit by protocol). **Therefore: if the deployment requires strict isolation, the answer is Option B, full stop.** A-R is the answer only under the narrow (solvency) scope. The scope decision is U-6 (Open Risks §2) and belongs to the user, not to this design.

---

## 2. Option A-R — revised paymaster-local escrow ledger (recommended under the narrow scope)

**Description.** One paymaster, one EntryPoint deposit (working float `F`), a paymaster-local escrow ledger (three monotonic counters per policy: `escrowFunded`, `escrowSpent`, `escrowWithdrawn`; `E_p = funded − spent − withdrawn`; `totalEscrowOutstanding = Σ_p E_p`), validation check 9b + float gate, reverting `_debitEscrow` in `postOp` (order: `_debitStream` → `_debitEscrow` → registry record → reservation settle → defender reporting), `reserve()` escrow conjunct + float gate, persistent D-1 (C-1), D-7 cap (C-2), cancelled-stream rejection (C-3), call-gas bound (C-4), pointer gates (C-5), float gate (C-6), system-target exclusion (C-7). Full specification in the Escrow Design document.

### 2.1 Security properties

| Property | Status under A-R | Basis |
|---|---|---|
| Per-policy solvency (I-E2-R: `D ≥ E` always) | **Proven** (conditional on U-1 OVH measurement) | Accounting Model §6, master proof `Ψ(t) = F(t) − R*(t) ≥ 0` by induction over transactions; 11-scenario table all hold |
| Per-policy spend bound (no policy spends another's escrow) | **Proven** | `_debitEscrow` debits exactly `S'_i` from exactly the op's policy (I-S′); validation check 9b admits only `amount ≤ E_p − R_p` |
| Mandatory reservation cannot be defeated | **Proven** | Persistent D-1 (I-D1) + E8 validation gate (Escrow Design §3); every entry point enumerated E1–E10 |
| Withdrawal isolation | **Proven** | Withdrawal gates (eq. 9–10) + pointer freeze (P-FREEZE) + `fundPolicy` binding check; withdrawal variant of the revert-drain loop unreachable under persistent D-1 |
| Pointer immutability while escrow outstanding | **Proven** (single-paymaster topology) | P-FREEZE on all eight setters + `escrowPaymaster` immutable field (D-C7); `pointerAgreement()` view |
| Defender backstop detects real drain | **Proven** (settled basis) | One basis SETTLED (D-B1) + M-A + α=4/5 threshold (T-B1); base-only and postOp-heavy drains both trip |
| Revert-drain loop | **Closed** | Withdrawal variant unreachable (same-tx revalidation); stream-cancel variant closed by C-3; intra-bundle variant closed by C-7; residual drift bounded by M6 + M3 (Accounting Model §4) |
| Liveness isolation | **NOT provided** (Theorem 2) | P's reverts consume shared float; Q's admissions can halt until top-up/expiry |
| Fairness (P pays for P's reverts) | **NOT provided** (D-C3) | Revert cost socialised in shared float until expiry (≤ 1 h) or top-up; no on-chain write-off |

### 2.2 Failure modes

- **Float exhaustion (liveness, fail-closed):** if the float falls below `H_MIN_FLOAT`, `reserve()` reverts for *all* policies (not just the reverting one) until the owner tops up or locks expire. The system halts rather than violating I-E2-R. This is the correct failure direction (fail-closed) but it is a system-wide availability loss from one policy's behaviour.
- **Owner-triggered stream cancel (availability, fail-closed):** C-3 makes a cancelled stream fail-closed at validation; the affected (policy, user) pair is unsponsored until the owner clears/re-links. M7 reduces the frequency (cancel blocked while a reservation is live).
- **Owner compromise of the deposit:** the owner can withdraw the deposit directly (gated only by `withdrawFromEntryPoint` ≤ deposit − `totalEscrowOutstanding`). A-R does not protect the deposit from the owner. Out of scope (the owner is the deployer); a multisig/timelock on ownership is a deployment choice.
- **Defender unwired (deployment misconfiguration):** if the defender is not set, the rate backstop is absent. The deployment checklist must verify the defender is set and `pointerAgreement() == true` before funding. This is a deployment-time check, not a runtime guarantee.
- **Dust lock on pointers:** 1 wei of outstanding escrow blocks all pointer changes. Migration requires draining all escrows first (M-P).

### 2.3 Accounting equations

See Accounting Model §2–§4 (eq. 1–12). The binding equations for A-R: successful `postOp` `S' ≥ A` (eq. 6, M6); reverted `postOp` `S = 0, C = A` (eq. 7, R6); float gate `amount ≤ F − R` (eq. 11, M3); withdrawal gates `w ≤ F` and `w ≤ E_p − R_p` (eq. 9–10); master potential `Ψ(t) = F(t) − R*(t) ≥ 0`.

### 2.4 Gas implications

PostOp floor **700,000** (12.41% binding headroom at +23k debit — Gas Budget §3). Validation floor **300,000** retained conditional on G-2b (predicted 269,770, 10.08%). `reserve()` fits the 400k bound (~371–378k). The escrow debit costs **+19k (no event) to +23k (with event), cold** (F-GAS-2 — the audit's +14–18k undercounted four cold SLOADs). See Gas Budget for the full derivation.

### 2.5 Operational complexity

**Highest of the three options in code, moderate in operations.** New code: `_debitEscrow`, E8 gate, D-7 checks, C-3/C-4/C-7 checks, pointer gates, `escrowOutstanding` view, `pointerAgreement()` view, defender M-A, stream-controller M7, `reserve()` gates, SDK `execute()` checkpoint + error mappings, dashboard error mappings. New operational duties: float top-up (monitor `F < H_MIN_FLOAT`, top up); migration procedure M-P (drain escrow → timelock → re-check → `pointerAgreement()`); defender cap/window configuration; reservation-lock expiry awareness (≤ 1 h). One deployment, one paymaster, one deposit to manage.

### 2.6 Recovery mechanism

- **Revert drift:** expiry (locks ≤ 1 h) + float top-up. No write-off (D-C3).
- **Stream cancel:** owner clears/re-links the stream; the pair resumes.
- **Float exhaustion:** owner tops up the float (single `depositToEntryPoint` transaction).
- **Defender trip:** owner investigates, resets the cap/window, or pauses the offending policy.
- **Pointer migration:** M-P (drain → timelock → re-check → verify).

### 2.7 Remaining trust assumptions

- The **owner** is trusted not to withdraw the deposit directly and not to cancel streams maliciously (owner is inside the MED-1 threat model for *errors*, not for theft — the design bounds the damage of an owner error, but an owner who deliberately drains the deposit can do so; that is out of scope).
- The **float top-up duty** is performed by the owner (if not, the system halts fail-closed).
- The **defender** is wired at deployment (checklist, not runtime).
- The **single-paymaster topology** holds (one paymaster per deployment; the `escrowPaymaster` immutable field depends on it).
- The **OVH measurement** (G-8 test 19) confirms the overhead term is < 28,200 gas units (else the C-4 cap is lowered).

---

## 3. Option B — one independent paymaster and EntryPoint deposit per policy

**Description.** Each policy gets its own paymaster contract instance and its own EntryPoint deposit. There is no shared float, no shared escrow ledger, no cross-policy accounting. A policy's deposit is its own money; a policy's reverts charge only its own deposit. The registry still holds policy metadata, but the money is partitioned by construction.

### 3.1 Security properties

| Property | Status under B | Basis |
|---|---|---|
| Per-policy solvency | **Proven by construction** | Each policy's deposit is its own; `D_p ≥ E_p` is a per-policy statement with no cross-policy term. There is no shared `F` to drain. |
| Per-policy spend bound | **Proven by construction** | A policy's ops can only charge its own deposit (the EntryPoint charges the paymaster that validated the op). |
| Mandatory reservation | **Still required, but the failure mode is local** | D-1 is still needed *within* a policy (to bound concurrent overshoot against that policy's own deposit), but a D-1 failure drains only that policy's deposit, never another's. |
| Withdrawal isolation | **Proven by construction** | A policy's withdrawal can only touch its own deposit. Pointer re-pointing cannot move money between policies (there is no shared pool to re-point into). |
| Pointer immutability | **Simplified** | Each paymaster's pointers are its own; a re-point affects only that policy. The cross-policy pointer-agreement problem disappears. |
| Defender backstop | **Per-policy** | Each policy gets its own defender/cap (or a shared defender reading per-policy counters — the accounting basis problem is per-policy, so the base-vs-settled mismatch cannot hide a cross-policy drain). |
| Revert-drain loop | **Impossible across policies; bounded within a policy** | A reverting `postOp` charges only the reverting policy's own deposit. The loop "drain the shared deposit" has no shared deposit to drain. Within a policy, repeated reverts drain that policy's own deposit — the sponsor's own money, bounded by the policy's own deposit and its own `maxSpendPerTx`. |
| Liveness isolation | **Provided** | P's reverts cannot affect Q's admissions (Q has its own deposit and its own float). This is the property A-R cannot provide (Theorem 2). |
| Fairness | **Provided by construction** | P pays for P's reverts out of P's own deposit. No socialisation, no write-off needed. |

### 3.2 Failure modes

- **Per-policy deposit exhaustion (local, fail-closed):** a policy whose deposit runs out (through reverts or legitimate spend) stops sponsoring until its sponsor tops it up. The failure is confined to that policy; all other policies continue.
- **Deployment error (per-policy):** each paymaster must be deployed, funded, staked (ERC-7562 stake requirement applies per paymaster — each needs its own stake ≥ 0.1 ether and unstake delay ≥ 3600 s, per the 8.5.1 MED-1 fix), and wired correctly. A wiring error affects one policy, not the system.
- **No shared-float shock absorber:** each policy must hold its own float (its own `H_MIN_FLOAT` equivalent) against its own revert drift. A policy with a small deposit is more fragile to its own reverts than the same policy would be under A-R's shared float. The per-policy float must be sized per policy, not once globally.

### 3.3 Accounting equations

Per policy `p`: `D_p(t) ≥ E_p(t)` where `E_p` is that policy's outstanding escrow (if escrow is retained within the policy) — or, in the purest form of B, **no escrow ledger at all**: the policy's deposit *is* the escrow, and the per-op bound is `maxSpendPerTx` enforced at validation. The accounting collapses to the EntryPoint's own accounting (`entryPoint.balanceOf(paymaster_p)`), which is already proven by the EntryPoint. The drift equation (Accounting Model §4) applies per policy with `F_p = D_p − E_p`; the cross-policy terms vanish.

### 3.4 Gas implications

**Per-op gas is lower than A-R** (no escrow debit, no float gate, no pointer-agreement reads — the per-policy paymaster is simpler). **Deployment gas is higher** (one paymaster deployment per policy; each paymaster is ~the same size as the single A-R paymaster, so deployment cost scales linearly with P). The 700k postOp floor is likely *not* needed per policy (the escrow debit's +19–23k disappears), but the floor must be re-measured per policy paymaster (the stream debit, reservation settlement and defender reporting remain). The validation floor is likely lower (no E8 gate, no float gate) but must be re-measured. **No gas figure for B is measured in this phase** — B was not implemented, and its numbers are predictions, not measurements. A B implementation must run its own G-8-equivalent measurement before setting floors.

### 3.5 Operational complexity

**Highest in operations, lowest in per-policy code.** P paymasters to deploy, fund, stake, monitor and upgrade. P deposits to top up (each policy's sponsor tops up their own — this is arguably *better* aligned: the sponsor who benefits from the policy funds it). P defender caps/windows to configure (or one defender with per-policy counters). The registry must map each policy to its paymaster, and `setPolicyAllowed` must check the *right* paymaster. The SDK must route each op to the correct paymaster (the paymaster address becomes per-policy configuration, not global). **For P ≤ 5, this is clearly manageable and B is recommended outright (§7).** For P in the hundreds, the operational burden (deployments, stakes, monitoring) is the dominant cost, and A-R's single deployment is the reason to prefer A-R — provided the narrow (solvency) scope is accepted.

### 3.6 Recovery mechanism

- **Per-policy deposit exhaustion:** the policy's sponsor tops up their own deposit. No cross-policy coordination.
- **Per-policy revert drain:** the sponsor's own money; the sponsor bears it. No write-off, no shared-float top-up.
- **Wiring error:** redeploy/re-point that policy's paymaster only; other policies unaffected.

### 3.7 Remaining trust assumptions

- The **owner/deployer** is trusted to wire each policy to the correct paymaster (a wiring error affects one policy, not the system — the blast radius is bounded).
- Each policy's **sponsor** funds their own deposit (if they do not, their policy stops sponsoring — a local failure).
- The **registry** correctly maps policies to paymasters (a mapping error misdirects one policy's ops, not the system's money).
- **No shared-float assumption** — each policy's float is its own responsibility.

---

## 4. Option C — alternatives considered (and why none qualifies)

The task requires comparing at least one further architecture **only if** it provides a stronger, provable isolation guarantee. Three candidates were examined (Sergeant 3 §6); none qualifies as a third option, for the reasons below. They are recorded here so the re-audit does not have to re-derive the rejections.

### 4.1 C1 — Standalone escrow contract (separate from the paymaster)

**Description.** A dedicated `Escrow` contract holds per-policy balances; the paymaster calls into it on `validateUserOp` (check) and `postOp` (debit). The money is still in one place (the escrow contract's balance or the EntryPoint deposit), but the accounting lives in a separate contract.

**Why it does not qualify.** It provides **no stronger isolation** than A-R: the same shared deposit, the same shared float, the same revert-drift problem (a reverting `postOp` still charges the deposit while the escrow contract's debit never runs — the cross-contract call does not change the EntryPoint's charge). It is **weaker** on gas (+25–40k per op for the cross-contract call, vs +19–23k for the local debit — the standalone debit may breach the 700k floor and force 750k) and on trust (a new contract with its own pointer wiring, its own re-pointing surface, and a new failure mode: the escrow contract being unreachable from `postOp`). It adds a contract boundary without adding an isolation boundary. **Rejected.**

### 4.2 C2 — Vault / reimbursement model (paymaster spends, vault reimburses)

**Description.** The paymaster spends from its own deposit; a vault contract reimburses the paymaster per policy after settlement, from per-policy vault balances. The idea is to separate the *spending* (paymaster) from the *accounting* (vault).

**Why it does not qualify.** It is **timing-impossible** as a solvency guarantee: the reimbursement happens *after* the spend, so between the `postOp` charge and the reimbursement the paymaster's deposit is reduced by the full cost, and a reverting `postOp` (which never triggers reimbursement) leaves the deposit permanently reduced with no escrow debit. The vault cannot reimburse a revert it never sees. The model converts a solvency invariant into a *reconciliation* process, and reconciliation after the fact cannot restore a deposit that was charged by protocol. It also introduces a new trusted actor (the vault's reimbursement logic, and whoever triggers it). **Rejected.**

### 4.3 C3 — B+A hybrid (shared paymaster for small policies, dedicated paymasters for large ones)

**Description.** Small policies share one paymaster (A-R); large policies (or policies with high `maxSpendPerTx`) get their own paymaster (B). The hybrid is presented as "the best of both".

**Why it does not qualify as a third architecture.** It is not a distinct architecture — it is a **deployment policy** over A and B. Its security properties are the *union* of A-R's and B's weaknesses: the shared-paymaster cohort still has A-R's liveness coupling and shared-float duty, and the dedicated cohort still has B's per-policy operational burden. It does not provide a stronger isolation guarantee than B (the shared cohort is still coupled) nor a simpler operation than A-R (two topologies to operate). It is **dominated by B** on security (B provides strict isolation for all policies; the hybrid provides it only for the dedicated cohort) and **dominated by A-R** on simplicity (A-R has one topology; the hybrid has two). The hybrid is a reasonable *migration* path (start with A-R, move the largest policies to B as they grow) but it is not a competing architecture. **Recorded as a migration path, not selected.**

### 4.4 C4 — EntryPoint sub-accounts (not examined as an option)

EntryPoint v0.7 has no sub-account concept; a paymaster's deposit is a single balance keyed by the paymaster address. There is no protocol-level mechanism to partition a single paymaster's deposit. This was verified against the canonical EntryPoint (Sergeant 3 §6) and is not a viable architecture. **Not an option.**

---

## 5. Side-by-side comparison

| Dimension | A-R (revised local ledger) | B (per-policy paymaster) | C1 (standalone escrow) | C2 (vault/reimburse) | C3 (B+A hybrid) |
|---|---|---|---|---|---|
| Solvency isolation (I-E2-R) | Proven (conditional on OVH) | Proven by construction | Same as A-R (no stronger) | Not provable (timing) | A-R for shared cohort |
| Liveness isolation | **No** (Theorem 2) | **Yes** | No | No | Partial (dedicated cohort only) |
| Fairness (P pays for P's reverts) | No (socialised) | Yes | No | No | Partial |
| Revert-drain across policies | Closed (C-3/C-7/M3/M6) | Impossible by construction | Same as A-R | Not closed | Closed only for dedicated cohort |
| Per-op gas (postOp) | 700k floor (12.41%) | Lower (no escrow debit; unmeasured) | Higher (+25–40k; may need 750k) | Higher (reimbursement call) | Mixed |
| Deployment gas | 1 paymaster | P paymasters (linear in P) | 1 paymaster + 1 escrow | 1 paymaster + 1 vault | 1 + k paymasters |
| Operational burden | 1 deployment; float duty; M-P migrations | P deployments; P stakes; P top-ups | 1 deployment + escrow wiring | 1 deployment + vault ops | Two topologies |
| Code changes vs 2217b3a | **Largest** (7 closures + M0–M8) | New deployment topology; simpler per-policy paymaster | New contract + wiring | New contract + reimbursement | Both |
| New trust assumptions | Owner tops up float; defender wired; single-paymaster topology | Sponsor funds own deposit; registry maps correctly | Escrow contract reachable; extra wiring | Vault reimburses; trigger actor | Both sets |
| Recovery | Expiry + top-up | Sponsor tops up own deposit | Same as A-R | Reconciliation (after the fact) | Per cohort |
| When to choose | P large, narrow scope accepted, float duty accepted | P ≤ 5, or strict scope required, or float duty refused | Never (dominated by A-R) | Never (timing-impossible) | As a migration path only |

---

## 6. Why A-R is not selected for fewer code changes

The task explicitly forbids selecting A for fewer code changes. The record is: **A-R requires more code changes than the rejected 2217b3a design and more per-policy code than B.** The seven closures (C-1–C-7) plus the mechanism package (M0–M8) plus the defender rework (M-A, T-B1) plus the SDK/dashboard mappings constitute the largest change set of any option considered. B's per-policy paymaster is *simpler code* (the escrow ledger, the float gate, the pointer freeze and the defender rework largely disappear — the EntryPoint's own accounting does the work). A-R is recommended under the narrow scope **despite** its larger code surface, because for large P its single deployment and single float are operationally tractable where B's P deployments and P stakes are not — and because its solvency proof (Accounting Model §6) is complete under the narrow scope. If the code-change count were the criterion, B would win. It is not the criterion; the security properties and the operational scaling are.

---

## 7. Selection rule (G-1)

**The architecture decision is a function of two inputs: the policy count P and the requirement scope (U-6).**

| Policy count P | Requirement scope | Selection |
|---|---|---|
| P ≤ 5 | Either scope | **B — recommended outright.** At this scale the per-policy deployment cost is trivial, B's strict isolation is strictly stronger, and there is no reason to accept A-R's liveness coupling or float duty. |
| P large (tens to hundreds) | Solvency only (narrow) | **A-R**, provided: all seven closures + 700k floor + full G-8 pass + fresh independent re-audit hold; the float top-up duty is accepted as an operational obligation; the liveness coupling is accepted as a recorded residual. |
| P large | Strict (solvency + liveness) | **B.** A-R cannot provide liveness isolation (Theorem 2). The operational cost of P deployments is the price of the requirement. If that cost is unacceptable, the requirement must be narrowed (user decision U-6) — the requirement cannot be met by A-R. |
| Any P | Float duty refused | **B.** A-R's solvency proof depends on the float being maintained (M3). If no one will own the top-up duty, A-R's proof has an unowned precondition and the design must not be implemented. |
| Any P | Any closure dropped | **B.** The seven closures are a package (Escrow Design §0). Dropping any one reverts A-R to the REJECTED 2217b3a design. |
| Any P | G-8 test 14 ≥ 630,000 | **B (or re-decide the floor).** If the binding-path debit measurement exceeds the 630,000 absolute ceiling, the 700k floor does not clear the ≥10% bar and the floor must rise (750k) or the architecture must change. |
| Any P | Re-audit refutes §6–§7 (of the Sergeant 3 draft) | **B or reject.** If the independent re-audit refutes the accounting or the architecture comparison, the design is not accepted. |

**The decision is not final in this document.** G-1 (policy-count forecast) and U-6 (requirement scope) are user decisions (Open Risks §2). This document states the rule; the user supplies the inputs.

---

## 8. What would change the selection

- **If the EntryPoint gains a sub-account or deposit-partitioning feature** (it does not in v0.7), the comparison changes fundamentally — a single paymaster could then provide strict isolation, and A-R's liveness objection disappears.
- **If a per-policy float can be enforced on-chain inside a shared paymaster** (e.g. a per-policy float sub-ledger with its own admission gate), A-R's liveness coupling could be bounded. No such mechanism is specified in this design; the float is a single shared number by construction.
- **If P grows beyond the operational capacity for B** (hundreds of policies, each needing a stake and a deployment), the cost argument for A-R strengthens — but only under the narrow scope.
- **If the re-audit finds a flaw in A-R's proof** (Accounting Model §6), the selection flips to B regardless of P.
