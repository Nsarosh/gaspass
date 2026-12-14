# Phase 8.5.2 — Escrow Design (Revised Option A-P)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY. No contract, SDK, script, test or deployment configuration was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Baseline:** `PHASE_8_5_1_ESCROW_DESIGN.md` (commit `2217b3a`, Option A-P) and the 8.5.1-D audit (commit `c30b463`, verdict REJECT — 6 blocking findings). This document revises the design to resolve all six.
- **Companion documents:** `PHASE_8_5_2_ACCOUNTING_MODEL.md` (exact equations, I-E2-R, master proof); `PHASE_8_5_2_ATTACK_ANALYSIS.md` (18 findings RD-1–RD-18 + F-B-1/F-B-2/F-GAS-2); `PHASE_8_5_2_ARCHITECTURE_COMPARISON.md` (A-R vs B vs C); `PHASE_8_5_2_GAS_BUDGET.md` (floors, G-8); `PHASE_8_5_2_OPEN_RISKS.md` (unresolved items, decision gates).
- **Sources:** Sergeant 1 draft (accounting model M0–M8, RD-1–RD-17); Sergeant 2 draft (D-1, pointers, defender); Sergeant 3 draft (seven closures C-1–C-7, gas, architecture). Coordinator reconciliations are marked D-C1–D-C10 (§7).

---

## 0. Revised design overview (A-R)

**Architecture:** one paymaster, one EntryPoint deposit (working float), paymaster-local escrow ledger (three monotonic counters per policy + `totalEscrowOutstanding`), validation check 9b + float gate, reverting `_debitEscrow` in `postOp` (order: `_debitStream` → `_debitEscrow` → registry record → reservation settle → defender reporting), `reserve()` escrow conjunct + float gate, persistent D-1 (C-1), D-7 cap (C-2), cancelled-stream rejection (C-3), call-gas bound (C-4), pointer gates (C-5), float gate (C-6), system-target exclusion (C-7).

**What changed relative to commit `2217b3a`.** The 8.5.1-D audit is accepted in full and not re-litigated. Its six blocking findings are each closed below by an **on-chain** mechanism — not by monitoring, promises, documentation, or a lowered bar:

| Audit blocking finding | Closure in this revision | Where |
|---|---|---|
| I-E2 refuted as stated (revert drift + 10% penalty) | I-E2 replaced by I-E2-R (Accounting Model §4) + revised debit `S'` (§2, M6) + float-lock gate (§2, M3) + persistent D-1 (§3) + validation rejects cancelled streams (§6, C-3) + per-op penalty bound (§2, M6/C-4); residual drift covered by the on-chain float admission gate (M3) | Accounting Model §3–§6; §2–§3, §6 |
| No v0.7 `postOp` retry (v0.6 premise) | Retry premise removed everywhere in the revised design; `settled` guard re-justified as harmless dead defence; test re-specified to assert single `postOp` call via real `handleOps`; monitor signal renamed to `PostOpRevertReason` + `UserOperationEvent(success=false)` | §2 (M1 note); Attack Analysis RD-12, RD-17 |
| Revert-drain loop | Withdrawal variant shown unreachable under persistent D-1 (same-tx inclusion revalidation); the reachable core — the stream-cancel variant — closed by C-3; a new intra-bundle variant found in this pass and closed by C-7 | §6; Attack Analysis RD-1, RD-7, RD-18 |
| D-1 not enforceable as specified | Persistent D-1: checks added to `creditEscrowFromFloat` and `setPolicyAllowed`, `updatePolicy` forbidden from flipping `requiresReservation` off while escrow is outstanding (§3), plus validation-time gate E8 (load-bearing) and D-7 `maxSpendPerTx` cap | §3 |
| Withdrawal gate bypassable via pointer re-pointing | Pointer gates: all paymaster/reservation/defender/stream pointer setters revert while `totalEscrowOutstanding > 0`; `fundPolicy` gains the paymaster-binding check (§4) | §4 |
| Invariant (h) mis-specified (revocation) | (h) inverted: revocation **stops** in-flight settlement at inclusion validation; `postOp` no-status-recheck tested via direct call only; live reservations after revocation are releasable/expirable only (§6) | Attack Analysis RD-17 |

**The design is a package.** The seven closures (§2) + the mechanism package M0–M8 (Accounting Model §5) ship together. **If any one is dropped, the design reverts to the REJECTED 2217b3a design and the recommendation flips to B.** Dropping M7 (stream pause/cancel lock) is the sole exception: it may be dropped only as a **recorded** accepted residual (owner-triggered float consumption up to `W'_i` per live reservation, bounded by `R*`), because M3 already bounds it.

---

## 1. Revised invariant I-E2-R (summary; full proof in the Accounting Model)

> **For all times `t` (every block boundary and every intra-block state after each transaction): `D(t) ≥ E(t)`, i.e. `F(t) ≥ 0`.**

Where `D(t) = entryPoint.balanceOf(paymaster)`, `E(t) = totalEscrowOutstanding = Σ_p E_p(t)`, `F(t) = D(t) − E(t)` is the unattributed float. The statement is the same inequality as I-E2; what changes is the **mechanism that enforces it** (§2) and the **proof** (Accounting Model §6, induction over transactions on the master potential `Ψ(t) = F(t) − R*(t)`).

**What I-E2-R does not claim.** It does not claim liveness (Q's ops can always be admitted): after P's reverts consume float, `F − R` can fall below `W'_i` for Q's next reservation, and `reserve()` will revert until float is topped up or locks expire (≤ 1 h). It does not claim fairness without a write-off (D-C3: no on-chain write-off is adopted; P's revert cost stays socialised in the shared float until expiry/top-up). I-E2-R is a **solvency** invariant, not a liveness or fairness invariant. Strict per-policy isolation **including liveness** is impossible under Option A-P (Accounting Model Theorem 2); if the deployment requires it, the answer is Option B — see Open Risks U-6 for the requirement decision.

Auxiliary invariants (all required by the proof): I-E1 per-policy solvency (`E_p ≥ 0`); I-E4′ reservation coverage (`R_p ≤ E_p`); I-S′ settlement exactness (every settled op debits exactly `S'_i` from exactly one policy, `S'_i ≥ A_i`); I-L float-lock admissibility (every live reservation was created when `F − R ≥ reservedAmount` held); I-Ψ* master lemma (`Ψ(t) ≥ 0`, proof-only); I-NR no replay. Enforcement for each is in Accounting Model §4.

---

## 2. The seven on-chain closures (C-1–C-7)

Each closure below is stated in the required form (attack sequence; root cause; mitigation; formal argument; falsifying test; residual risk) in the Attack Analysis. This section is the design specification; the Attack Analysis is the proof.

### C-1 — Persistent D-1 (mandatory reservation that cannot be defeated)

- **Attack sequence (audit F-3, Gaps 1–2):** Gap 1 — allowlist a policy at escrow 0 ("harmless" per the design's own words), then fund via `creditEscrowFromFloat`, which has no `requiresReservation` check: the policy now holds funded escrow with `requiresReservation == false` and is already allowlisted. Gap 2 — sponsor pauses their own policy (`GasPassRegistry.sol:380` permits sponsor pause), `updatePolicy` flips `requiresReservation` true→false (loosening per `SponsorshipPolicyLib.isLoosening` `:208`, so a pause suffices), reactivates. In both cases the exact-closure proof for invariant (e) collapses and concurrent overshoot is bounded only by `maxGasPerTx × maxFeePerGas` per op.
- **Root cause:** D-1 was specified as a funding-time/allowlist-time check, i.e. a configuration-time invariant, not a persistent one; no mechanism re-checked it on the paths that change the configuration afterwards.
- **Proposed mitigation (three enforcement points, all on-chain, plus E8):** (i) `fundPolicy` reverts unless `policy.requiresReservation == true` (as specified); (ii) **`creditEscrowFromFloat` gains the identical check** (the missing point — Gap 1); (iii) **`setPolicyAllowed` reverts when allowlisting a funded-escrow policy whose `requiresReservation == false`** (as specified) **and `updatePolicy` reverts any flip of `requiresReservation` true→false while the old paymaster reports `escrowOutstanding(policyId) > 0`** — the registry reads a new paymaster view `escrowOutstanding(policyId)` (execution-phase function, permissible; the registry already reads the paymaster for `recordSpend` gating). Flipping the flag with zero outstanding escrow remains permitted (nothing to protect). The `activatePolicy` escrow gate (options comparison §2.2, unowned — audit X17) is **dropped as load-bearing** (activation without funding is harmless — validation reverts `InsufficientEscrow` at escrow 0) and adopted as **recommended defence-in-depth** (E6, Sergeant 2 §1.1). (iv) **E8 — validation-time gate (load-bearing, D-C5):** in `_checkSpending`, before check 9b, `if (escrowBalance(policyId) > 0 && (!policy.requiresReservation || policy.maxSpendPerTx == 0)) revert EscrowRequiresReservation(policyId);` — see §3 for the full entry-point table.
- **Formal accounting argument:** with (i)–(iv), the predicate "`escrowOutstanding(p) > 0 ⇒ requiresReservation(p)`" (I-D1, §3) is an inductive invariant: it holds initially (no escrow), and every state transition that could falsify it (fund, float-credit, allowlist, policy update) is guarded by one of (i)–(iv), and every spend attempt re-checks it (E8). Therefore every op validated against funded escrow holds a reservation, and the reservation argument of §7.1.5 (Architecture Comparison) applies at all times.
- **Test scenario that would falsify the mitigation:** `test_D1_persistent_gap1`: allowlist at escrow 0 → `creditEscrowFromFloat` reverts. `test_D1_persistent_gap2`: fund with reservation on → pause → `updatePolicy` flipping the flag reverts; withdraw all escrow → flip succeeds. `test_D1_persistent_gap2b`: flip with 1 wei outstanding reverts (boundary). `test_D1_validationGateBlocksFlippedPolicy` (E8): simulated guard bypass → validation reverts `EscrowRequiresReservation` (assert selector, not `InsufficientEscrow`).
- **Residual risk:** none on the D-1 predicate itself. The reservation layer's own R6 staleness is handled in Attack Analysis RD-11.

### C-2 — D-7: a validation-enforced `maxSpendPerTx` cap for escrowed policies

- **Attack sequence:** with D-1 defeated or absent, concurrent overshoot is (N−1) × `maxSpendPerTx`; `maxSpendPerTx` is sponsor-loosenable to 0 (unlimited) via pause→loosen→reactivate, so the bound is unbounded in the worst case (options comparison §2.5 named this second closer; the 8.5.1 design never adopted it — audit §2.4 Gap 3).
- **Root cause:** the race bound is only as good as a sponsor-set number the sponsor can loosen, and no on-chain check bounds it for escrowed policies.
- **Proposed mitigation (new decision D-7, mandatory — D-C6):** D-7a: `maxSpendPerTx ≠ 0` for any policy with `E_p > 0`, enforced at funding (M5), at `updatePolicy` (§3), and at validation (E8). D-7b: additionally `maxSpendPerTx ≤ MAX_ESCROWED_MAX_SPEND`, an immutable deployment constant set to **1 × `WORST` (0.00122 ether at the 700k floor)**, enforced at funding and validation (new error `MaxSpendPerTxNotBoundedForEscrow`). A 0 (unlimited) or above-cap value reverts admission. The check reads the live policy struct validation already fetches — ~0 added gas. The cap is enforced at admission, not only at `updatePolicy` (the registry cannot read escrow), so a sponsor may *set* a larger cap while paused, but no op validates under it while escrow is funded.
- **Formal accounting argument:** with D-7, the conservative concurrent-overshoot residual is ≤ 1 × `MAX_ESCROWED_MAX_SPEND` per (policy, user, epoch) (Architecture Comparison §7.1.5), a constant the float gate (M3) is sized against. Without D-7 the residual is unbounded and no finite float can cover it.
- **Falsifying test:** policy with `maxSpendPerTx = 0` and funded escrow → first op reverts `MaxSpendPerTxNotBoundedForEscrow` (assert the selector, not `InsufficientEscrow`); `maxSpendPerTx = 2 × WORST` → same; `maxSpendPerTx = 1 × WORST` → validates.
- **Residual risk:** legitimate policies wanting a per-op spend above 1 × `WORST` cannot use escrowed sponsorship under this cap. That is a deliberate capacity limit; such policies use Option B (their own paymaster/deposit, where the per-op size is bounded by their own deposit instead). The coordinator may set `MAX_ESCROWED_MAX_SPEND` higher (e.g. 5 × `WORST`) — the float sizing scales with it, so the choice is recorded, not silent.

### C-3 — Validation rejects cancelled streams (the stream-cancel revert loop, closed)

- **Attack sequence (audit §2.3, cleaner variant — reachable with no withdrawal at all):** the stream controller owner cancels the stream linked to (policy, user) (`cancelStream`, `GasStreamController.sol:359`, `onlyOwner` — so the actor is the stream-controller owner, not the sponsor; owner-triggerable and benign-reachable, e.g. routine cancellation). Every subsequent op under that policy: validation passes — `_requireStreamWiring` explicitly *returns* on `StreamWiringStatus.Cancelled` — the target call executes, `postOp` reverts in `_debitStream` (`StreamDebitFailed`), the deposit is charged the full final cost, zero escrow is debited. Repeatable indefinitely: validation never blocks it (escrow is untouched, so the escrow check passes), the stream is terminally cancelled (no re-link by the user — only the paymaster owner can re-link via `setStream`), and the drain is bounded only by the deposit itself. This is a complete MED-1 bypass under the 2217b3a design, through a path the design's own R-1 remediation created (fail-loud in `postOp` instead of fail-closed in validation).
- **Root cause:** the fail-closed point for a cancelled stream was placed in `postOp` (after the EntryPoint has charged the deposit) instead of in validation (before any charge). A check that exists only in `postOp` can at most refuse to *record* a spend — the money is already gone.
- **Proposed mitigation:** `_requireStreamWiring` **reverts on `StreamWiringStatus.Cancelled`** (new error `StreamCancelled`, or reuse `StreamDebitFailed` — new error preferred, the failure mode is different). The `postOp` `_debitStream` cancelled check stays as defence-in-depth (unreachable via real `handleOps` after this change, reachable via direct `postOp` calls in tests). Recovery: the paymaster owner clears the link (`clearStream`, `:941`) and the policy continues base-only, or re-links a live stream (`setStream`, `:927`).
- **Formal accounting argument:** after C-3, a cancelled stream can never reach `postOp` via real `handleOps`: inclusion-time validation re-runs in the same transaction as execution, so a stream cancelled at any time before inclusion is seen by validation and the op is rejected before execution or charge. The cancelled-stream term in the drift equation (Accounting Model §4) becomes identically zero.
- **Test scenario that would falsify the mitigation:** `test_streamCancelled_rejectedAtValidation`: link stream, cancel it, submit op via real `handleOps` → validation reverts `StreamCancelled`; deposit unchanged to the wei; `escrowSpent` unchanged. `test_streamCancelled_midFlight`: cancel between simulation and inclusion (separate transactions) → inclusion validation reverts; no `PostOpRevertReason`; no deposit charge. The existing T4 inclusion test (`test_t4ext_policyPausedBetweenSimulationAndInclusion` pattern) and any test driving a cancelled stream through `postOp` must be **re-specified** to the new expectation — a test change, not a contract bug.
- **Residual risk:** a policy whose user's stream is cancelled cannot sponsor until the owner clears/re-links the stream — an availability loss (fail-closed direction) for that (policy, user) pair, visible as `StreamCancelled` reverts. The paymaster owner is the only actor who can clear it; if the owner is unavailable, the pair stays unsponsored. Accepted: availability loss is strictly better than silent deposit drain.

### C-4 — Per-op penalty bound (the 10% unused-gas penalty)

- **Attack sequence (audit §2.1, counterexample 2):** a successful op on a policy with large `maxGasPerTx` declares a large `callGasLimit`, uses little of it, and the EntryPoint charges a penalty of 10% of unused execution gas. `settledCost − final ≈ (0.9·postOpSlack − 0.1·callSlack − overhead) × fee` — negative when `callSlack > 9 × postOpSlack`. `maxGasPerTx` has no on-chain upper bound (only `> 0`), so the per-op drift is unbounded in the design as specified; the audit's worked counterexample is ~444k gas of excess charge over the escrow debit on one op.
- **Root cause:** no bound relates the op's declared call gas to the postOp over-record that offsets the penalty.
- **Proposed mitigation (D-C2):** the **primary** fix is M6 (Accounting Model §2 eq. 6): the revised debit `S' = actualGasCost_pre + (pmPostOpGasLimit + PEN_MAX + OVH) × fee` provably satisfies `S' ≥ A` on every successful `postOp`, regardless of usage — no call-gas cap is needed for the proof. **Additionally**, validation enforces, for escrowed policies, **`userOp.callGasLimit ≤ MAX_ESCROWED_CALL_GAS`**, recommended at **500,000 gas** (new error `CallGasLimitExceedsEscrowedBound`), as a complementary planning bound: it bounds `PEN_MAX_i` (hence the per-op over-debit), keeps `S'` enumerable, and limits the per-op drift. Justification by the drift inequality: the postOp over-record on the binding path is at least `700,000 − 613,104 = 86,896` gas units (floor minus measured worst postOp *including* the debit), of which the EntryPoint credits ~0.9× as offset, i.e. ~78,200 gas units of penalty headroom before overhead; a 500,000 call-gas cap bounds the penalty at 0.1 × 500,000 = 50,000 gas units, leaving ~28,000 gas units of margin for the (unmeasured) overhead term. The cap reads `userOp.callGasLimit`, already in memory — ~0 added gas. The fixture's call gas is 100,000, so 500,000 is 5× the measured need.
- **Formal accounting argument:** per successful op, `δ = final − settledCost ≤ 0.1·callGasLimit − 0.9·postOpSlack + overhead ≤ 50,000 − 78,200 + overhead < 0` provided `overhead < 28,200` gas units. The overhead term (EntryPoint fixed costs in the `actualGasCost` accounting) must be measured in implementation (G-8 test 19); if it exceeds 28,200, the cap must be lowered (to 400,000 → 40,000 penalty bound → 38,200 margin) rather than the bound being waived. The inequality is stated in the design so the implementer can re-derive the cap from the measurement instead of trusting it. **The cap is NOT load-bearing for solvency given M6** — if the cap were dropped, `S' ≥ A` still holds (given OVH); the cap's value is in bounding `PEN_MAX` and the over-debit.
- **Test scenario that would falsify the mitigation:** `test_penaltyBound_holds`: op with `callGasLimit = 500,000` that uses ~0 call gas (target immediately returns), on the worst-case postOp setup → assert `depositCharged ≤ escrowDebited` (i.e. `δ ≤ 0`) from the `UserOperationEvent.actualGasCost` vs `SpendSettled` settled cost. `test_penaltyBound_rejects`: `callGasLimit = 500,001` → validation reverts `CallGasLimitExceedsEscrowedBound`. G-8 test 19 measures the overhead term and re-derives the cap.
- **Residual risk:** the overhead term is unmeasured until G-8 test 19 runs. If the measured overhead forces the cap below the fixture's legitimate needs (it will not — the fixture needs 100,000), the cap, not the inequality, moves. Policies needing > 500,000 call gas use Option B.

### C-5 — Pointer gates (audit F-4) + `fundPolicy` binding check

- **Attack sequence (audit §2.5):** G-1 `setRegistry` (`GasPassPaymaster.sol:818`, owner-only, ungated): re-point the registry; `fundPolicy`/`withdrawEscrow` read the sponsor from the *new* registry — an attacker named sponsor there withdraws the full unreserved escrow. G-2 `setReservation` (`:847`): zero the reservation pointer, withdraw reserved escrow, swap back; old reservations re-arm and later ops settle into double-revert. G-3 `setPaymaster` on the reservation contract (`SponsorshipReservation.sol:451`): a different paymaster settles and frees reservations early. The design gated only the owner's *direct* deposit withdrawal and claimed (g) universally — refuted.
- **Root cause:** pointer-swap functions are owner-only but unconditional, while the escrow guarantees depend on the pointers staying put. Owner is inside the MED-1 threat model ("a single admin/owner error").
- **Proposed mitigation:** every pointer setter reverts while `totalEscrowOutstanding > 0` (new error `PointersLockedWhileEscrowOutstanding`): paymaster `setRegistry`, `setReservation`, `setStreamController`, `setDefender`; reservation-contract `setPaymaster`, `setRegistry`, `setStreamController`; defender `setRegistry`; stream-controller `setRegistry`. For setters on contracts other than the paymaster, the gate reads `paymaster.totalEscrowOutstanding()` via the stored paymaster pointer, fail-closed (unreadable/codeless paymaster → revert). Pointer changes with zero outstanding escrow remain permitted (deployment-time wiring). Additionally, **`fundPolicy` gains the paymaster-binding check** `policy.paymaster == address(this)` (audit P1; mirrors `setPolicyAllowed`): without it, escrow can be funded on a paymaster the policy is not bound to, creating a claim that can never be spent (availability) or, after a re-point, spent in the wrong place. **Implementability fix (D-C7):** the defender and stream controller store **no** paymaster pointer, so the freeze as stated cannot be written for their setters — add `address public immutable escrowPaymaster` to both contracts, set at construction (single-paymaster topology). If the deployment shares one defender across paymasters (where this is inapplicable): timelock-only changes + monitor alert, recorded as residual R5.
- **Formal accounting argument:** with the gates, the triple (registry, reservation, stream controller) that the escrow accounting reads is immutable for the entire lifetime of any outstanding escrow. The only transitions that change a pointer require `O = 0`, i.e. no claim exists that the change could misdirect. The sponsor-identity read in `fundPolicy`/`withdrawEscrow` therefore always resolves against the registry the escrow was funded under. The pointer-agreement requirement (paymaster's `reservation` pointer vs the reservation contract's `paymaster` pointer) is stated explicitly: the two must agree, and either side's setter is gated by the same `O > 0` condition, so they cannot diverge while escrow is outstanding. New paymaster view `pointerAgreement() returns (bool)`: computes (i)+(ii)+(iii) via try/catch on each pointer read; returns false (never reverts) on any unreadable/codeless pointer (§4).
- **Test scenario that would falsify the mitigation:** fund 1 wei of escrow → each of the eight setters reverts `PointersLockedWhileEscrowOutstanding`; withdraw all escrow → each setter succeeds. `test_fundPolicy_wrongPaymaster`: policy bound to paymaster 2, `fundPolicy` on paymaster 1 reverts.
- **Residual risk:** pointer changes are impossible while *any* escrow is outstanding, including 1 wei of dust — an operator who needs to re-point must drain all escrows first (withdraw to sponsors), which is a deliberate, visible migration, not a silent one. The runbook must record this as the migration procedure. Owner compromise *while escrow is zero* is out of scope (nothing to steal); owner compromise with escrow outstanding cannot re-point, but the owner can still withdraw the deposit directly — that path is closed only by the §0.3-rule-2 gate (`withdrawFromEntryPoint` ≤ deposit − `totalEscrowOutstanding`), which is retained unchanged.

### C-6 — Minimum-float rule, enforced as an on-chain admission gate

- **Attack sequence / root cause (audit F-1):** the float is the shock absorber for every residual in the drift table (Architecture Comparison §1.2), but the 2217b3a design never sized it, never enforced it, and treated unattributed float as "inert". A float of zero plus one residual revert breaks I-E2\*.
- **Proposed mitigation (revised — D-C4):** (i) define the float `F = entryPoint.balanceOf(paymaster) − totalEscrowOutstanding`, readable on-chain at any time; (ii) **the load-bearing float gate lives in `reserve()`** (Accounting Model eq. 11, M3): `amount ≤ F − R` (float-lock conjunct) alongside `amount ≤ E_p − R_p` (escrow conjunct). (iii) `H_MIN_FLOAT` (deployment constant, `10 × WORST` = 0.0122 ether at the 700k floor) is the **monitor/runbook liveness target** (alert when `F < H_MIN_FLOAT`), NOT an on-chain validation gate — the Sergeant 3 validation-time float gate (C-6 as originally drafted) is **not adopted**: it is redundant given M3 + the withdrawal gates (every `F`-decreasing event is already bounded by them), and it costs ~7k validation gas, pushing the worst validation to 276,770 (7.74% at 300k) and forcing a validation-floor raise. (iv) Float top-up is a single owner transaction, `depositToEntryPoint` (unattributed — it raises `D` without raising `O`, so `ΔF = +amount`); the deployment sequence is fund escrow → top up float → allowlist/activate. `fundPolicy` does not change `F` and therefore cannot satisfy the gate by itself — the runbook must state this explicitly (a policy can be fully funded yet unsponsorable until the float is topped up; the SDK surfaces "insufficient float" distinctly from "unfunded").
- **Formal accounting argument:** see Accounting Model §6 (per-op lemmas) and §8 (float rule). The reserve gate is evaluated at reserve time (chain-ordered transactions), so it observes the latest `F`, including reverts from earlier ops. The gate is the on-chain enforcement that the float never falls below what live reservations require; the `H_MIN_FLOAT` target is the operator's planning number for how much float to hold.
- **Test scenario that would falsify the mitigation:** `test_floatGate_haltsAdmission`: fund escrow, set float to `H_MIN_FLOAT − 1` wei (deposit exactly `O + H_MIN_FLOAT − 1`) → new `reserve()` reverts `InsufficientFloatForReservation`; top up 1 wei → `reserve()` succeeds. `test_floatGate_survivesRevert`: force one residual revert (R6 path) → `F` decreases by exactly the revert's final charge, stays ≥ 0, next op still validates. (The Sergeant 3 validation-gate tests are not adopted; the reserve-gate tests above replace them.)
- **Residual risk:** the float is shared across policies (one number), so one policy's residual reverts consume float that protects all policies — a liveness coupling (admissions halt for everyone when the float is low), not a funds coupling (no policy can spend another's escrow). The owner must top up the float as an operational duty; if the owner does not, the system halts fail-closed rather than violating I-E2-R. That duty is the price of A-R's single-paymaster model, and it is the exact condition under which Architecture Comparison §7 switches to B.

### C-7 (new in this pass) — System contracts excluded from allowed targets

- **Attack sequence (found in this pass; intra-bundle variant of the revert-drain loop):** a compromised sponsor (MED-1 actor) who is also an authorised user of their own policy pauses the policy, `updatePolicy`s to add the paymaster and the reservation contract to `allowedTargets` (a loosening, so the pause suffices; the change is on-chain visible but needs no admin), reactivates. They then submit a two-op bundle: op 1's target call is `reservation.release(op2hash)` (the account is the reservation's user, so the `onlyReserverOrSelf` check passes) followed by op 1's second target call `paymaster.withdrawEscrow(policyId, amount, attacker)` — the sponsor is the account owner, so the sponsor check passes. Op 1 executes (releasing op 2's reservation, then withdrawing the now-unreserved escrow); op 2's `postOp` then reverts `InsufficientEscrow` (its reservation is gone, its escrow is gone), the deposit is charged op 2's full final cost, zero escrow is debited. Validation cannot stop it: both ops validated *before* either executed (two-loop `handleOps`), when the reservation and escrow were still in place. Repeatable per bundle.
- **Root cause:** the validation-vs-execution ordering inside one `handleOps` transaction means any state change caused by an earlier op's *target call* is invisible to a later op's validation. The 2217b3a design's withdrawal gate (§3(f)) subtracts live reservations, but a reservation released by an earlier op in the same bundle is no longer live when the withdrawal executes. No admission-time check can close an intra-bundle state change; only removing the *capability* (the target call) closes it.
- **Proposed mitigation:** the registry enforces at `createPolicy` and `updatePolicy` that `allowedTargets` contains **none** of the system contracts: the paymaster(s), the registry, the reservation contract, the defender, the stream controller (new error `SystemContractAsTarget`). The check is a fixed set-membership test against the deployment's system addresses (read from the registry's stored pointers or a deployment constant — registry-side, execution-phase, cheap). User target calls to their own application contracts are unaffected. (The entitlement token is *not* in the excluded set: it is an NFT contract whose calls (e.g. transfers) are legitimate user actions and cannot touch escrow accounting.)
- **Formal accounting argument:** with C-7, no UserOp target call can invoke `release`, `withdrawEscrow`, `setRegistry`, `setReservation`, `updatePolicy`, `cancelStream` or any other accounting-relevant function, because every such function lives on an excluded contract. The only state changes reachable from target calls are those on user contracts, which cannot read or write escrow, reservation, registry or stream state (they hold no pointers to them and no privileges on them). The intra-bundle attack surface for accounting state is therefore empty.
- **Test scenario that would falsify the mitigation:** `test_systemTarget_excluded`: `createPolicy` with the paymaster (or reservation, registry, defender, stream controller) in `allowedTargets` reverts `SystemContractAsTarget`; `updatePolicy` adding one reverts likewise. `test_intraBundle_withdrawal_blocked`: attempt the C-7 bundle with the reservation contract as a target → validation reverts (target not allowlisted) before any execution.
- **Residual risk:** a policy that legitimately needs to call a system contract as a target (no known use case in the repo — the SDK never constructs such a call) cannot do so. If a future feature needs it, that feature must re-prove the intra-bundle argument for the specific function exposed. The exclusion is enforced at policy-write time, so existing policies created before the fix must be migrated (re-created or updated) — an implementation-phase migration step.

---

## 3. Persistent D-1 — full entry-point analysis (Sergeant 2 §1)

**Predicate I-D1:** for every policy `p`, `E_p > 0 ⟹ (requiresReservation(p) ∧ maxSpendPerTx(p) ≠ 0)`. This is a *persistent* predicate: it must hold at every state, not merely at funding time. I-D1 is the precondition of the reservation argument in §7.1.5 (Architecture Comparison): if a policy's escrow is funded, every validated op holds a reservation, so the reservation accounting (§7.1.2) bounds concurrent overshoot.

**What the 2217b3a design already had (and is retained):** `fundPolicy` reverts when `requiresReservation == false`; `setPolicyAllowed` reverts when allowlisting a funded-escrow policy with `requiresReservation == false`; `updatePolicy` cannot set `maxGasPerTx` below `maxSpendPerTx` (SponsorshipPolicyLib `:192–195`).

**What it lacked (audit §2.4 Gaps 1–2):** `creditEscrowFromFloat` had no `requiresReservation` check; `updatePolicy` could flip the flag while escrow was outstanding; the validation path had no D-1 check at all.

**Entry-point enumeration** — every path that can make a policy spendable, and the gate on each:

| # | Entry point | Gate (revised) | What it blocks |
|---|---|---|---|
| E1 | `fundPolicy` | unchanged: `requiresReservation == true` required; + **new**: `policy.paymaster == address(this)` (C-5, audit P1) | funding a non-reservation policy; funding on the wrong paymaster |
| E2 | `creditEscrowFromFloat` | **new**: `requiresReservation == true` required (same check as E1); + policy must be allowlisted (already); `EscrowRequiresReservation` if not | Gap 1 — float-credit funding a non-reservation policy |
| E3 | `updatePolicy` | **new**: flipping `requiresReservation` true→false reverts while `escrowOutstanding(policyId) > 0` (new view, see below); + D-7a/b checks on `maxSpendPerTx` (C-2) | Gap 2 — sponsor pause→loosen→reactivate |
| E4 | `setPolicyAllowed` | unchanged (allowlist check) + **new**: a funded-escrow policy with `requiresReservation == false` cannot be allowlisted (already specified; retained and tested) | allowlisting a funded non-reservation policy |
| E5 | policy creation (`createPolicy`) | **new (C-7)**: `allowedTargets` must not contain any system contract (`SystemContractAsTarget`); + paymaster must be non-zero and allowlisted at creation or before first funding | system-contract target capability at birth |
| E6 | policy activation / reactivation | **recommended** (defence-in-depth, not load-bearing): reactivation requires `requiresReservation == true` if `escrowOutstanding > 0`; activation without funding is harmless (validation reverts `InsufficientEscrow` at escrow 0) | a reactivated policy spending without reservation |
| E7 | reservation configuration (`setRequiresReservation` / `updateReservationConfig` on the reservation contract, if any) | **new**: the reservation contract's `requiresReservation` flag cannot be turned off while live reservations exist for the policy (`totalReserved(policyId) > 0`); the paymaster's `requiresReservation` is the authoritative flag and the reservation contract must mirror it (read the registry, not a local copy) | configuration drift between paymaster and reservation contract |
| E8 | **direct UserOperation validation** (`_checkSpending`) | **new, load-bearing (D-C5)**: `if (escrowBalance(policyId) > 0 && (!policy.requiresReservation \|\| policy.maxSpendPerTx == 0)) revert EscrowRequiresReservation(policyId);` placed before check 9b | any guard bypass above — the spend path itself re-checks the predicate |
| E9 | `setPolicyMaxSpendPerTx` / `updatePolicy` loosening `maxSpendPerTx` | **new (C-2/D-7)**: for an escrowed policy, `maxSpendPerTx` may not be set to 0 or above `MAX_ESCROWED_MAX_SPEND`; enforced at validation (E8) as well as at funding | unbounded concurrent overshoot |
| E10 | `withdrawEscrow` / `cancelEscrow` | unchanged (withdrawal gates, §3(f) of the design) — withdrawing to zero escrow *legitimately* ends the predicate's antecedent, so flipping the flag afterwards is permitted | — |

**New paymaster view (required by E3):** `escrowOutstanding(policyId) returns (uint256)` — reads the per-policy `escrowBalance` mapping (execution-phase, no storage issue). The registry calls it in `updatePolicy` via try/catch, fail-closed (unreadable paymaster → revert). The registry's own `updatePolicy` is the only place that needs it; the paymaster does not call the registry for this.

**Why E8 is load-bearing and the others are not sufficient alone.** E1–E7 are configuration-time checks; each can be bypassed by a future code path or a forgotten setter (the audit's Gap 1 is exactly a forgotten setter). E8 is the only check on the **spend** path: it runs inside `_checkSpending`, which runs inside `validateUserOp`, which the EntryPoint runs for every op before execution. If every other gate failed, E8 still prevents an op from validating against funded escrow without reservation. E8 is therefore the guarantee; E1–E7 are the usability layer that makes E8 unreachable in normal operation (so the system fails at configuration time, with a clear error, rather than at validation time).

**Falsifying tests (Sergeant 2 §1.3):** `test_D1_persistent_gap1` (E2); `test_D1_persistent_gap2` (E3 flip with funded escrow reverts; with 1 wei reverts; after full withdrawal succeeds); `test_D1_validationGateBlocksFlippedPolicy` (E8, simulated guard bypass); `test_D1_maxSpendPerTxZeroBlocks` (E9/D-7a); `test_D1_systemTargetExcluded` (E5/C-7). Each asserts the error selector, not a generic revert.

**Residual risk:** E3's check reads `escrowOutstanding` from the paymaster via the registry — a cross-contract read that can revert if the paymaster is re-pointed (C-5 gates that) or if the paymaster is upgraded (not supported in this design — no upgradeability). If the read fails, `updatePolicy` fails closed (reverts), which is safe but blocks legitimate policy updates until the wiring is repaired.

---

## 4. Pointer gates (Sergeant 2 §2) — full specification

**Rule P-FREEZE:** every wiring pointer is immutable while `totalEscrowOutstanding > 0`. Enforced in the setter: `if (totalEscrowOutstanding() > 0) revert PointersLockedWhileEscrowOutstanding();`.

**Setters gated (all eight + two):**

| Contract | Setter | Gate reads |
|---|---|---|
| Paymaster | `setRegistry`, `setReservation`, `setStreamController`, `setDefender` | local `totalEscrowOutstanding` |
| Reservation contract | `setPaymaster`, `setRegistry`, `setStreamController` | `paymaster.totalEscrowOutstanding()` via stored pointer, fail-closed |
| Defender | `setRegistry` | `escrowPaymaster.totalEscrowOutstanding()` via new immutable field (see below) |
| Stream controller | `setRegistry` | `escrowPaymaster.totalEscrowOutstanding()` via new immutable field (see below) |

**New immutable field (D-C7, Sergeant 2 C2):** the defender and the stream controller each gain `address public immutable escrowPaymaster`, set once at construction. This is required because neither contract currently stores a paymaster pointer, so the freeze as specified in the 2217b3a design could not be written for them (audit P3/P4 — the design's pointer-freeze claim was not implementable as written for these two setters). The single-paymaster topology is assumed: one paymaster per deployment. If a deployment shares one defender across multiple paymasters, this field cannot be set — the fallback is timelock-only changes plus a monitor alert, recorded as residual R5 in Open Risks.

**Pointer-agreement view:** new paymaster view `pointerAgreement() returns (bool)`: (i) the reservation contract's `paymaster()` pointer equals `address(this)`; (ii) the paymaster's `reservation` pointer equals the reservation contract whose `paymaster()` was read; (iii) the registry's paymaster binding for every policy with `E_p > 0` equals `address(this)`. Each read via try/catch; any failure returns `false` (never reverts). The runbook calls this view before any pointer change and after any migration.

**Migration procedure M-P (Sergeant 2 §2.4):** (1) drain all escrow (withdraw to sponsors) so `totalEscrowOutstanding == 0`; (2) propose the new pointer via a timelocked transaction (timelock ≥ 3600 s, recommended 24 h; proposer ≠ executor; guardian can cancel); (3) at execution, the setter re-checks `totalEscrowOutstanding == 0` (a second gate — if escrow was funded in the timelock window, the migration aborts); (4) after the change, `pointerAgreement()` must return true before any new funding. Steps (2)–(3) are the migration safety; step (1) is the precondition that makes the freeze satisfiable.

**Role separation:** pointer setters are owner-only (unchanged); the timelock proposer and executor are distinct roles; the guardian (a separate address) can cancel a pending migration. No new role is introduced for the freeze itself — the freeze is a state condition, not a role.

**Residual risk:** the freeze makes pointer changes impossible while any escrow (even 1 wei of dust) is outstanding. An operator who needs to re-point must drain all escrows first. That is deliberate and visible. The runbook records it as the migration procedure; the SDK surfaces `PointersLockedWhileEscrowOutstanding` distinctly.

---

## 5. Defender accounting — one authoritative basis (Sergeant 2 §3)

**The bug (audit §2.6, P0):** the registry counts the **base portion** only (`registry.totalSpent` accumulates `basePortion`), while the defender counts the **full settled cost** (`defender._totalSpent` accumulates `settledCost`). The rate backstop reads the defender's counter but the *policy* cap reads the registry's. A base-only drain (many ops with tiny base portions and large postOp portions, or reverted postOps that settle nothing in the registry but charge the deposit) never trips the rate threshold, because the registry's counter barely moves while the deposit drains.

**Decision D-B1 (adopted):** **one basis — SETTLED, the full `settledCost`.** The defender's `_totalSpent` is the authoritative spend counter for the rate backstop. The registry's `totalSpent` is retained for per-policy accounting (it is the per-policy ledger the paymaster reads), but it is **not** the backstop's input. The backstop's cap and threshold are expressed in SETTLED terms, so a base-only drain and a postOp-heavy drain both trip it.

**Mechanism M-A (adopted):** the defender's cap check reads the defender's **own** `_totalSpent` (not a registry read): `if (defender._totalSpent + settledCost > cap) revert DefenderCapExceeded();` — placed in the defender's `recordSpend` path, which the paymaster calls from `postOp` after settlement. The cap is `D0 − H_MIN_FLOAT` where `D0` is the deposit at deployment (or at the last cap reset) and `H_MIN_FLOAT` is the minimum float (0.0122 ether). The window is configurable in [600, 86400] seconds, multiple of 60.

**Threshold theorem T-B1 (Sergeant 2 §3.2):** the rate threshold must be `threshold = ⌊4·cap / (5·window)⌋` (α = 4/5). Proof sketch: a threshold of `cap/window` can never trip for sequential spend (spending exactly `cap/window` per second reaches the cap exactly at the window end, when the window resets); α = 4/5 trips at 80% of the cap, leaving 20% headroom for the window to close and the alert to fire. The corrected backstop test (Sergeant 2 §3.4) trips at ~80% of the cap under a steady drain, and trips earlier under a bursty drain.

**What the defender must see:** the defender must receive the **full settled cost** on every settled op, including ops whose postOp portion is large and whose base portion is small. The paymaster's `postOp` calls `defender.recordSpend(policyId, settledCost)` (already the interface — the fix is that the *cap* now reads the defender's own counter, and the *threshold* is computed in SETTLED terms). Reverted postOps (R6) settle nothing in the registry but still charge the deposit — the defender cannot see them via `recordSpend` (postOp reverted, so it never ran). They are visible only via the float (M3's `F` decreases) and via the EntryPoint's `UserOperationEvent(success=false)` + `PostOpRevertReason` monitor signal. The backstop therefore has two inputs: the SETTLED counter (for settled spend) and the float level (for revert-drain detection — alert when `F < H_MIN_FLOAT`, halt admissions via M3 when `F − R < W'_i`).

**Falsifying tests:** `test_backstop_trips_baseOnlyDrain`: N ops with base portion ≈ 0 and postOp portion ≈ `WORST` each, at a rate that would drain the deposit in less than the window → backstop trips before 80% of the cap is spent (assert the trip block number / cumulative spent at trip). `test_backstop_trips_postOpHeavyDrain`: same with postOp-heavy ops. `test_backstop_doesNotTrip_legitimate`: legitimate spend at ≤ 50% of the threshold rate for a full window → no trip. `test_defenderCap_readsOwnCounter`: the registry's `totalSpent` is artificially desynchronised (direct call) → the defender's cap still trips on its own counter.

**Residual risk:** the defender's cap is a *rate* backstop, not a per-op guarantee: a single op can never exceed `maxSpendPerTx` (D-7, ≤ 1 × `WORST`), so the per-op loss is bounded; the backstop bounds the *cumulative* loss over a window. If the defender is not wired (deployment misconfiguration), the backstop is absent — the deployment checklist must verify the defender is set and `pointerAgreement()` is true before funding (deployment-time check, not a runtime guarantee).

---

## 6. Stream-cancel, system-target exclusion, and the M7 lock

**C-3 (stream-cancel) — §2 above.** The mitigation is a one-line change in `_requireStreamWiring` (revert on `StreamWiringStatus.Cancelled`) plus the defence-in-depth retention of the `postOp` check. The design decision here is *where* the fail-closed point lives: **validation, not postOp**. Any check that lives only in `postOp` is a recording check, not a money check — the EntryPoint has already charged the deposit by the time `postOp` runs. This principle generalises: every money-protecting check must be in validation (or in a pre-execution gate such as `reserve()`), never only in `postOp`.

**M7 — stream pause/cancel lock (adopted, D-C9).** `cancelStream` and `pauseStream` on the stream controller revert while the stream has a live linked reservation (`reservation.totalReserved(policyId, user) > 0` for the linked (policy, user) pair). This is the *recommended* layer on top of C-3: C-3 makes a cancelled stream fail-closed at validation (no money lost, but the pair is unsponsored until the owner clears/re-links); M7 prevents the cancellation from happening at all while a reservation is live, so the pair keeps sponsoring. M7 is droppable only as a recorded residual (the owner-triggered float consumption is then bounded by `R*` via M3). M7's failure mode (D-C9): if the stream controller cannot read the reservation state (unreadable pointer), `cancelStream` reverts (fail-closed); if the reservation is unset (no live reservation), the cancel proceeds.

**C-7 — system-target exclusion (§2 above).** Enforced at `createPolicy` and `updatePolicy` in the registry. The excluded set is the deployment's system addresses: paymaster(s), registry, reservation contract, defender, stream controller. The entitlement token is explicitly *not* excluded.

**Interaction of C-3, C-7 and M7.** C-7 removes the *capability* for a target call to change accounting state; C-3 removes the *reachability* of a cancelled stream to `postOp`; M7 removes the *trigger* (cancellation while a reservation is live). All three are needed: C-7 alone does not stop the owner from cancelling a stream (an owner call, not a target call); C-3 alone does not stop the intra-bundle withdrawal (a target call, not a stream cancel); M7 alone does not stop a cancellation that happens between `reserve()` and validation (the reservation is live, so M7 blocks it — actually M7 does block that case; the three are defence-in-depth for each other, and each is independently testable).

---

## 7. Coordinator decisions D-C1–D-C10

These decisions reconcile the three sergeant drafts where they differed, and govern the implementation. Each is stated with its rationale so the independent re-audit can challenge it.

| # | Decision | Rationale |
|---|---|---|
| D-C1 | Canonical invariant is S1's I-E2-R (`D ≥ E` always); S3's I-E2\* is its drift dynamics, not a separate invariant. | One invariant, one proof. I-E2\* (bounded drift) is a lemma about the *rate* at which `F` can fall; I-E2-R is the *state* the system must maintain. Conflating them hides the float's role. |
| D-C2 | M6 (`S'` debit, `S' ≥ A`) is the PRIMARY penalty mechanism; S3's C-4 call-gas cap (500k) is a complementary planning bound, NOT load-bearing for solvency given M6; test 19 measures OVH and re-derives the cap. | M6 is a proof (it holds for any call-gas limit); the cap is a bound on the *over-debit* and on `PEN_MAX`. If the cap were load-bearing, a single op with a larger call-gas limit could break solvency — an unacceptable fragility. |
| D-C3 | M4 (trusted-reconciler write-off) is **REJECTED**. Recovery is expiry (≤ 1 h) + float top-up only. No `RECONCILER_ROLE`, no `writeOff`. | M4 is not load-bearing for solvency (S1's own statement); it introduces a trusted role with power to haircut sponsors' claims; the alternative (expiry + top-up) is sufficient and introduces no new trust. The master proof holds without M4. S1's M4 is preserved in the Sergeant 1 draft for the re-audit to examine. |
| D-C4 | Validation-time float gate (S3 C-6) is **NOT adopted**. Load-bearing float gate is S1's reserve-time gate (M3, eq. 11) + withdrawal gates (eq. 9–10). `H_MIN_FLOAT` remains a monitor/runbook liveness target, not an on-chain validation gate. | The validation gate is redundant given M3 + the withdrawal gates (every `F`-decreasing event is already bounded by them) and costs ~7k validation gas, pushing worst validation to 276,770 (7.74% at 300k) and forcing a validation-floor raise. Consequence: validation budget is 269,770 (10.08% at 300k), 300k floor likely stays per G-2b. |
| D-C5 | E8 validation-time D-1 gate is **MANDATORY**; S3's config-only D-1 is insufficient. E6 activatePolicy gate adopted as recommended defence-in-depth (not load-bearing). | A configuration-time predicate cannot be the guarantee for a spend path. E8 is the only check that runs on every op. E6 is harmless and useful but a policy can be activated without funding and still be safe (validation reverts at escrow 0). |
| D-C6 | D-7a (`maxSpendPerTx ≠ 0`) MANDATORY; D-7b (`≤ 1×WORST`) MANDATORY, enforced at funding (M5) and validation (C-2). Constant `MAX_ESCROWED_MAX_SPEND = 1×WORST` = 0.00122 ether (at 700k/300k). Policies needing > 1×WORST per op use Option B. | S2's "recommended" position on D-7b is overruled: without a mandatory cap the concurrent-overshoot residual is unbounded and no finite float can cover it. The float sizing (M3) is computed against this cap, so the cap must be a constant, not a recommendation. |
| D-C7 | `escrowPaymaster` immutable field (S2 C2) MANDATORY for defender + stream controller. P-FREEZE adopted for all setters. `pointerAgreement()` view adopted. Migration procedure M-P adopted. | The 2217b3a freeze was not implementable as written for the defender/stream-controller setters (neither stores a paymaster pointer). The immutable field makes it implementable. The single-paymaster topology is an explicit assumption. |
| D-C8 | Defender M-A + α=4/5 + cap `= D0 − H` + window [600, 86400] adopted (S2 C3). S3's §7.8 backstop note is superseded by S2's corrected test. | S2's corrected test (trips at ~80% of cap) is the falsifiable specification; S3's note used the uncorrected threshold (`cap/window`) which can never trip for sequential spend. |
| D-C9 | C-3 (validation rejects cancelled streams) MANDATORY; M7 (stream pause/cancel lock) ADOPTED (recommended, droppable only as recorded residual). C-7 (system-target exclusion) MANDATORY. | C-3 is the fail-closed point for the reachable stream-cancel variant; M7 is defence-in-depth that preserves availability; C-7 closes a newly found intra-bundle variant that no admission-time check can close. |
| D-C10 | PostOp floor **700,000 ADOPTED** (G-2 decided). Validation floor 300,000 retained conditional on G-2b measurement ≤ 270,000 (predicted ~269,770). `WORST` = 0.00122 ether; `H_MIN_FLOAT` = 10×WORST = 0.0122 ether (liveness target). `ESCROW_MAX_GAS_PER_TX` = 1,220,000 gas; `ESCROW_MAX_SPEND_PER_TX` = 0.00122 ether. | 650k fails under every estimate (5.68% at +23k debit); 700k clears every path (12.41% binding). The validation floor is conditional on measurement, not assumed. See Gas Budget for the full derivation and G-8. |

---

## 8. Consolidated implementation specification (Sergeant 2 §4, updated by D-C1–D-C10)

**Contract changes (paymaster `GasPassPaymaster.sol`):**
1. Add `escrowBalance` per-policy mapping (already present) + `totalEscrowOutstanding` (already present) + new view `escrowOutstanding(policyId)`.
2. Add `_debitEscrow` (M6, eq. 6) — reverting, `postOp` order: `_debitStream` → `_debitEscrow` → registry record → reservation settle → defender reporting. `S'` computed from `actualGasCost_pre` + `(pmPostOpGasLimit + PEN_MAX + OVH) × fee`.
3. Add E8 D-1 gate + D-7 checks + C-4 call-gas cap + C-3 cancelled-stream rejection in `_checkSpending` / `_requireStreamWiring`.
4. Add `reserve()` escrow conjunct + float-lock conjunct (M3, eq. 11) + release/`markFailed` forbidden for `Reserved` (M1).
5. Add pointer gates (P-FREEZE) to `setRegistry`, `setReservation`, `setStreamController`, `setDefender`.
6. Add `fundPolicy` paymaster-binding check (`policy.paymaster == address(this)`).
7. Add `creditEscrowFromFloat` D-1 check (E2).
8. Add `pointerAgreement()` view.
9. Add `PostOpRevertReason` + `UserOperationEvent(success=false)` monitor signal (renamed from the v0.6-era `PostOpReverted` event — `PostOpReverted` is an **error**, not an event, in v0.7).
10. Raise `POST_OP_GAS_FLOOR` to 700,000 (D-C10). Validation floor stays 300,000 conditional on G-2b.

**Contract changes (registry `GasPassRegistry.sol`):**
1. `updatePolicy` — flip of `requiresReservation` true→false reverts while `escrowOutstanding(policyId) > 0` (E3, reads paymaster view via try/catch, fail-closed).
2. `createPolicy` / `updatePolicy` — `allowedTargets` must not contain any system contract (C-7, `SystemContractAsTarget`).
3. `setPolicyAllowed` — retained allowlist check (E4).
4. `updatePolicy` — D-7 checks on `maxSpendPerTx` (E9).

**Contract changes (reservation contract `SponsorshipReservation.sol`):**
1. Pointer gates (P-FREEZE) on `setPaymaster`, `setRegistry`, `setStreamController`.
2. Reservation-config flag mirrors the registry's `requiresReservation` (E7); cannot be turned off while live reservations exist for the policy.

**Contract changes (defender, stream controller):**
1. Add `address public immutable escrowPaymaster` (D-C7).
2. Pointer gates (P-FREEZE) on their `setRegistry` setters.
3. Defender: cap reads own `_totalSpent` (M-A); threshold `⌊4·cap/(5·window)⌋`; cap `= D0 − H_MIN_FLOAT`; window [600, 86400] multiple of 60.
4. Stream controller: M7 pause/cancel lock (cancel/pause revert while a live linked reservation exists).

**SDK changes:**
1. `execute()` checkpoints the linked stream first (already in 8.4.1 — retained).
2. `reserve()` surfaces `InsufficientFloatForReservation` distinctly from `InsufficientEscrow`.
3. `assertReservationOptOutAllowed()` — retained; extended to check D-7 (a policy with `maxSpendPerTx == 0` or `> MAX_ESCROWED_MAX_SPEND` cannot opt out of reservation while escrow is funded).
4. Dashboard maps `PointersLockedWhileEscrowOutstanding`, `EscrowRequiresReservation`, `MaxSpendPerTxNotBoundedForEscrow`, `CallGasLimitExceedsEscrowedBound`, `StreamCancelled`, `SystemContractAsTarget`, `InsufficientFloatForReservation` to distinct user-facing errors (not `UNKNOWN_ERROR`).

**Deployment / runbook changes:**
1. Deployment sequence: fund escrow → top up float to ≥ `H_MIN_FLOAT` → allowlist/activate. `fundPolicy` alone does not satisfy the float gate.
2. Before funding: verify `pointerAgreement() == true` and the defender is set.
3. Migration procedure M-P (§4) for any pointer change.
4. Monitor: `F < H_MIN_FLOAT` alert; `PostOpRevertReason` + `UserOperationEvent(success=false)` alert; defender trip alert.
5. Legacy 84-byte flag flip remains a verified on-chain step after deploy (unchanged from 8.3).

**Tests (G-8, Gas Budget §5):** 19 tests in `GasProfilesPhase84.t.sol` (tests 14–19 new): binding-path debit measurement (absolute ceiling 630,000), combined path, validation + float gate, escrow-revert gas, test 19 penalty-overhead (OVH) measurement. Plus the falsifying tests listed in §2–§5 above (D-1 gaps, pointer gates, backstop trips, stream-cancel, system-target, penalty bound, float gate).

---

## 9. What this design does NOT guarantee

- **Liveness isolation.** A policy's reverts consume shared float and can delay/block another policy's reservations (Theorem 2, Accounting Model). The design guarantees **solvency** (no policy can spend another's escrow, and the deposit cannot go negative on escrow claims); it does not guarantee that Q's ops are always admittable. If the deployment requires strict liveness isolation, the answer is Option B (Architecture Comparison §7).
- **Fairness without a write-off.** P's revert cost stays socialised in the shared float until expiry (≤ 1 h) or top-up (D-C3). There is no on-chain mechanism to charge P for a reverted `postOp` after the fact — the EntryPoint has already charged the deposit, and the escrow debit never ran. The float absorbs it; the owner tops it up.
- **Protection against owner compromise of the deposit itself.** The owner can withdraw the deposit directly (gated only by `withdrawFromEntryPoint` ≤ deposit − `totalEscrowOutstanding`). The escrow design protects *policies from each other* and *the deposit from sponsor-driven drains*; it does not protect the deposit from the owner. That is out of scope (the owner is the deployer; a multisig/timelock on ownership is a deployment choice, not an escrow property).
- **ERC-7562 safe-mode compliance.** The design does not re-prove safe-mode compliance; the T13 live verdict remains BLOCKED (no JS-tracer Debug API endpoint). The design is compatible with the 8.3 ERC-7562 remediation (116-byte `paymasterData`, caller `validUntil`, stored-epoch bucketing) but does not extend it.
- **Gas numbers as measured.** Every gas figure in this design is a *budget* (a ceiling the implementation must measure against) or a *prediction* (from the 8.4/8.5 measurements). The G-8 test suite (Gas Budget §5) is the measurement that closes U-1 (OVH) and U-3 (mechanism gas). Until G-8 passes, the design is conditional.

---

## 10. Decision gates for implementation

Implementation is **not** authorised by this design. Before any code is written, the following gates must close (Open Risks §2):

- **G-1 (architecture):** policy-count forecast — if P ≤ 5, Option B is recommended outright (Architecture Comparison §7); if P is large and the float duty is accepted, A-R.
- **G-2 (floor):** 700,000 postOp floor — coordinator-decided (D-C10), user confirmation required before implementation.
- **G-2b (validation floor):** G-8 measurement ≤ 270,000 → keep 300k; else raise to `ceil(measured/0.9)` rounded to 10k (predicted 310,000).
- **U-1 (OVH):** G-8 test 19 measures the EntryPoint overhead term; the C-4 cap is re-derived from it.
- **U-6 (requirement scope):** user decision — solvency isolation only (A-R suffices) vs strict liveness isolation (answer is B).
- **Re-audit:** a separate independent adversarial reviewer (different agent, not part of the 8.5.2 team) must try to disprove I-E2-R, revert-drain protection, mandatory reservation, withdrawal isolation, pointer immutability, defender accounting and gas headroom. A design is not accepted if any of these relies only on off-chain monitoring, owner promises, documentation, try/catch without persistent accounting guarantees, assumptions that `postOp` is retried, unbounded trusted relayers, or unmeasured gas estimates.

---

## Appendix A — Error inventory (new errors introduced by this revision)

| Error | Where | Trigger |
|---|---|---|
| `EscrowRequiresReservation(policyId)` | paymaster `_checkSpending` (E8); `creditEscrowFromFloat` (E2) | funded escrow on a policy with `requiresReservation == false` or `maxSpendPerTx == 0` |
| `MaxSpendPerTxNotBoundedForEscrow` | paymaster `_checkSpending` (C-2); `fundPolicy` (M5) | escrowed policy with `maxSpendPerTx == 0` or `> MAX_ESCROWED_MAX_SPEND` |
| `CallGasLimitExceedsEscrowedBound` | paymaster `_checkSpending` (C-4) | escrowed policy op with `callGasLimit > 500,000` |
| `StreamCancelled` | paymaster `_requireStreamWiring` (C-3) | op under a policy whose linked stream is cancelled |
| `SystemContractAsTarget` | registry `createPolicy` / `updatePolicy` (C-7) | `allowedTargets` contains a system contract |
| `PointersLockedWhileEscrowOutstanding` | all pointer setters (C-5) | pointer change while `totalEscrowOutstanding > 0` |
| `InsufficientFloatForReservation` | paymaster `reserve()` (M3) | `amount > F − R` |
| `InsufficientEscrow` | paymaster `_checkSpending` (9b, retained) | `amount > E_p − R_p` (escrow conjunct) |

## Appendix B — Constants (D-C10)

| Constant | Value | Basis |
|---|---|---|
| `POST_OP_GAS_FLOOR` | 700,000 | Gas Budget §3 (12.41% binding) |
| `VALIDATION_GAS_FLOOR` | 300,000 (conditional on G-2b) | Gas Budget §4 (10.08% predicted) |
| `WORST` (worst-case postOp gas) | 613,104 gas → 0.00122 ether at 1 gwei + 23k debit | Gas Budget §2–§3 |
| `H_MIN_FLOAT` | 10 × `WORST` = 0.0122 ether | Accounting Model §8 (liveness target) |
| `ESCROW_MAX_GAS_PER_TX` | 1,220,000 gas | 700k postOp + 300k validation + 220k execution/call margin (Gas Budget §4) |
| `ESCROW_MAX_SPEND_PER_TX` (`MAX_ESCROWED_MAX_SPEND`) | 0.00122 ether | 1 × `WORST` (D-C6) |
| `MAX_ESCROWED_CALL_GAS` | 500,000 gas | C-4 (D-C2) |
| Defender window | [600, 86400] s, multiple of 60 | S2 §3 |
| Defender α | 4/5 | T-B1 |
| Reservation lock | ≤ 1 h (3600 s) | Accounting Model §5 (M0/M3) |
| Migration timelock | ≥ 3600 s, recommended 24 h | M-P (§4) |
