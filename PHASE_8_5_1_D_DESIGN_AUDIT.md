# Phase 8.5.1-D — Escrow Design Consistency Audit (Coordinator Synthesis)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY, read-only verification. No contract, SDK, script or test was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Design under audit:** Option A-P, paymaster-local collateral ledger, commit `2217b3a` — `PHASE_8_5_1_ESCROW_DESIGN.md`, `PHASE_8_5_1_OPTIONS_COMPARISON.md`, `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md`, `PHASE_8_5_1_IMPLEMENTATION_PLAN.md`, `PHASE_8_5_1_OPEN_BLOCKERS.md` (all repo root).
- **Method:** Coordinator + 3 sergeants, each with a separate part. Sergeant 1 read the canonical EntryPoint v0.7.0 source (`eth-infinitism/account-abstraction`, tag `v0.7.0`) — not summaries — plus the project's actual `postOp`. Sergeant 2 proved/refuted funding/float/reservation claims against the actual contracts. Sergeant 3 recomputed every gas figure with the canonical floor-relative formula and cross-checked all 5 design docs.
- **Sergeant deliverables (this commit):**
  - `PHASE_8_5_1_D_ENTRYPOINT_LIFECYCLE.md` — Sergeant 1 (P0 invariant + EntryPoint lifecycle)
  - `PHASE_8_5_1_D_ACCOUNTING_PROOF.md` — Sergeant 2 (P0 funding/float + reservation/concurrency)
  - `PHASE_8_5_1_D_OPEN_ISSUES.md` — Sergeant 3 (P1 gas/backstop + cross-document consistency)
  - `PHASE_8_5_1_D_DESIGN_AUDIT.md` — this file (coordinator synthesis + recommendation)

## 0. Recommendation: **REJECT**

**The design as specified must NOT be implemented.** This is not a judgment on the escrow approach itself — Option A-P's core accounting is sound (see §3) — it is a judgment on the design document as written: it rests on a false premise about EntryPoint v0.7 behaviour, states a conservation invariant that is refuted by two independent reachable counterexamples, claims exact closure through an enforcement mechanism the sponsor can defeat, gates a withdrawal path that is bypassable through pointer re-pointing, and specifies a backstop test that is unpassable as written.

The task's stop rule applies: *if a critical accounting contradiction remains unresolved, stop — do not recommend implementation.* Six blocking findings remain unresolved (§2.1–§2.6, §2.8). No condition short of a design revision can clear them, because the fixes require changing the design's own claims, premises and specified tests — not merely adding care in implementation.

**What REJECT means here, precisely:**
- Do NOT implement Option A-P as specified in commit `2217b3a`.
- Return the design for revision (checklist in §5), then **re-audit the revised design** before any implementation begins. The revision must re-prove I-E2 in its corrected conditional form (§6) against the canonical EntryPoint v0.7 semantics, and must close or explicitly accept each blocking finding with a named residual.
- The MED-1 remediation remains open. The user order (8.5.1-MED-1 MUST be fixed before final submission) still stands; this audit does not change it, and does not authorise any deployment or submission.

## 1. Sergeant verdicts

| Sergeant | Scope | Verdict |
|---|---|---|
| 1 — EntryPoint lifecycle | P0 conservation invariant I-E2 + 11 lifecycles, canonical EntryPoint v0.7.0 | **I-E2 REFUTED as stated (unconditional).** Conditional form holds only under C1–C5 (§6); load-bearing condition C1 (no `postOp` ever reverts) is not enforceable. |
| 2 — Funding/float + reservation | P0 funding/float items (a)–(g), reservation/concurrency, overspend paths | **Core accounting sound; 4 design claims fail.** F-1 CRITICAL (I-E2 refuted, missing minimum-float rule); F-2 invariant (h) mis-specified; F-3 D-1 not enforceable as specified; F-4 claim (g) refuted (pointer bypasses). Reservation exact closure is CONDITIONAL on D-1 holding persistently — it does not. |
| 3 — Gas/backstop + consistency | P1 floor reconciliation, LOW-1 backstop, cross-document consistency | **700k is the only floor clearing ≥10% with the escrow debit; 650k fails under every estimate.** 21 contradictions (X1–X21); 24 open issues — 1 P0, 9 P1, 14 P2. Backstop R1–R8 implementable but §2 overstates what the derived values achieve. |

All three sergeants independently converged on the same central result (I-E2 as stated is false) from different directions — canonical EntryPoint semantics (S1), the design's own internal admissions (S2), and the backstop/invariant-test specifications (S3). That convergence is itself evidence: the refutation is not an artifact of one reading.

## 2. Critical findings (consolidated)

### 2.1 I-E2 refuted as stated — the conservation invariant does not hold at every block

**Claim:** `totalEscrowOutstanding <= entryPoint.balanceOf(paymaster)` "at every block" (`PHASE_8_5_1_ESCROW_DESIGN.md` §0.3 rule 3, §4).

**Refutation (two independent counterexamples, both reachable):**
1. **Reverted `postOp` drift** (Lifecycle §4 scenarios 3, 4, 5, 6, 10; Accounting §3.1, F-1): every `postOp` that reverts charges the deposit by its full final `actualGasCost` while debiting **zero** escrow. With zero float, a single reverted `postOp` breaks I-E2. The design's own §3(g)(3) admits this ("`totalEscrowOutstanding` overstates the remaining collateral relative to the deposit by that op's cost") and its own §3(e) test admits the deposit can be charged beyond the escrow by up to `1 × maxSpendPerTx` — direct self-contradictions with §4.
2. **10% unused-execution-gas penalty** (Lifecycle §2.4): canonical EntryPoint v0.7.0 charges a penalty of 10% of unused execution gas (`EntryPoint.sol:1376–1396`, `PENALTY_PERCENT = 10`). The design's proof sketch never mentions it (repo-wide grep for "penalty" returns zero hits). `settledCost − final ≈ (0.9·postOpSlack − 0.1·callSlack − overhead) × fee` — negative when `callSlack > 9 × postOpSlack`. `maxGasPerTx` has no on-chain upper bound (`SponsorshipPolicy.sol:135` requires only `> 0`), so a successful op on a large-`maxGasPerTx` policy can charge the deposit ~444k gas worth more than it debits escrow (worked counterexample in Lifecycle §2.4).

**Missing load-bearing rule:** the float is the shock absorber for both residuals, but the design never sizes it. Required minimum (Accounting §3.2): `F ≥ 1 × maxSpendPerTx` per active escrowed policy at minimum — and realistically more, since N concurrent ops can overshoot by (N−1)·`maxSpendPerTx`, with N bounded only by bundle/block gas limits.

**11-scenario table (Lifecycle §4, condensed):** I-E2 holds unconditionally in exactly one scenario — (11) whole-tx rollback, because nothing happens. Conditionally in (1), (2), (7), (8) (penalty inequality + non-negative float). **Violated in (3), (4), (5), (6), (10)** whenever reverted charges exceed the float. Preserved-but-not-healed in (9) (withdrawal moves both sides equally and can never repair a broken gap).

### 2.2 There is no `postOp` retry in EntryPoint v0.7 — the design's central premise is v0.6 behaviour

Canonical `IPaymaster.sol:28–30,94`: `postOpReverted` is "never passed in a call to `postOp()`". Canonical `EntryPoint.sol:1349–1367`: the `try postOp` runs only when `mode != postOpReverted`; a reverting `postOp` triggers a cleanup `_postExecution` that **skips** `postOp` entirely (`:252–281`). A reverted `postOp` = deposit charged in full, zero escrow debited, no second chance. The `settled` idempotency guard's justification is dead (code harmless). The specified `test_escrow_postOpRevertIsIdempotent` ("second attempt reverts identically") is **unexecutable** against the real EntryPoint, and existing "retry" tests only call `postOp` directly via `vm.prank` (`tests/helpers/GasPassHarness.sol:497–500`) — no test drives a reverting `postOp` through the real etched EntryPoint.

This false premise appears in at least nine places: `IEntryPointV07.sol:56`, `GasPassPaymaster.sol:157, :233, :280, :578, :1838, :2011, :2034, :1958`, `docs/ARCHITECTURE.md:173`, and Escrow Design §3(g)(2)(3)(6) + tests (Lifecycle §2.5 table).

**Related:** `PostOpReverted` is an **error**, not an event (`IEntryPoint.sol:238`). The observable signal is the `PostOpRevertReason` **event** (`:140–150`). A monitor watching for a `PostOpReverted` event will never fire. Every monitoring rule naming it (Escrow Design §3(g)(3), paymaster header decision 11) must be renamed.

### 2.3 The revert-drain loop — reachable inside the MED-1 threat model

(Lifecycle §5.2.) The MED-1 attacker is a compromised (or mistakenly approved) allowlisted sponsor — the same actor escrow is meant to bound. The loop uses only actions the design explicitly permits: (1) attacker-user self-reserves (`SponsorshipReservation.sol:406–407, :490`); (2) the user releases their own reservation (`:578–590`); (3) the compromised sponsor withdraws the freed escrow (permitted by design §3(f)); (4) the already-validated op is included, `postOp` reverts `InsufficientEscrow`, deposit charged `final`, escrow debited zero, repeatable. Per cycle the gap `G = O − D` **grows by `final`**; the bound on total drain is the deposit itself, not the escrow. A cleaner variant needs no withdrawal at all: any `postOp` revert (stream pause by the owner, 8.5-INFO-7; out-of-gas `postOp`) produces the same drift with zero change to `O` — owner-triggerable, benign-reachable.

This refutes invariant (e)'s exact form under D-1: the deposit bound is `settled escrow debits + Σ(final over reverted ops)`, and the reverted term is unbounded in revert cycles. The design's "reduce headroom off-chain" remedy is unenforceable — validation reads only on-chain `escrowAvailable`, and no on-chain write-off exists by design. **No accounting lock can un-charge an included op**; reservation is a lock on accounting, the deposit charge is a fact of inclusion.

### 2.4 D-1 is not enforceable as specified — exact closure is conditional on a configuration the sponsor can change

(Accounting F-3, §4.7.) Two paths defeat D-1 ("an escrowed policy MUST have `requiresReservation == true`"):
- **Gap 1:** `creditEscrowFromFloat` has no `requiresReservation` check, and the `setPolicyAllowed` check is order-dependent — allowlist at escrow 0 ("harmless", per the design's own words), then fund via float: the policy now has funded escrow with `requiresReservation == false` and is already allowlisted.
- **Gap 2:** `updatePolicy` can flip `requiresReservation` true→false via the sponsor-executable pause→loosen→reactivate path (`SponsorshipPolicy.sol:208` treats the flip as loosening, so a pause is required — but the sponsor can pause their own policy, `GasPassRegistry.sol:380`). The design's invariant (d) analyses the pause path for caps, paymaster and sponsor — but **never mentions the `requiresReservation` flip**.
- **Gap 3:** the `maxSpendPerTx` cap that `OPTIONS_COMPARISON.md` §2.5 names as the required second closer was **never adopted** as a decision (D-1–D-6). With (1) defeatable and (2) unadopted, concurrent overshoot for a flipped policy is bounded only by `maxGasPerTx × maxFeePerGas` per op times the ops per bundle — unbounded in practice up to the deposit.

D-1 as specified is a *configuration-time* invariant, not a persistent one. Its only backstop is a monitor alert.

### 2.5 The withdrawal gate is bypassable via pointer re-pointing

(Accounting F-4, §1.7; §5 paths 4–5.) Claim (g) — "no owner or admin function can bypass the accounting rules" — is **refuted as a universal claim**:
- **G-1 `setRegistry`** (`GasPassPaymaster.sol:818`): re-point the registry; `fundPolicy`/`withdrawEscrow` read the sponsor from the new registry — an attacker named sponsor there can `withdrawEscrow` the full unreserved balance.
- **G-2 `setReservation`** (`:847`): swap-back path — zero the reservation read, withdraw reserved escrow, swap back, old reservations re-arm, ops settle into double-revert (Accounting §1.4 residual D-1; §5 path 4).
- **G-3 `setPaymaster` on the reservation contract** (`SponsorshipReservation.sol:451`): a different paymaster can `settle()` and free reservations early. The pointer-agreement requirement between the paymaster's `reservation` pointer and the reservation contract's `paymaster` pointer is never stated.

The design gates the owner's *direct* deposit withdrawal but leaves the *indirect* paths ungated. Because MED-1's threat model explicitly includes "a single admin/owner error", these must be gated (refuse pointer changes while `totalEscrowOutstanding > 0`) or recorded as accepted residuals — not left under a universal claim that is false.

### 2.6 Invariant (h) is mis-specified — revocation stops in-flight settlement, the reverse of the design's claim

(Accounting F-2, §4.6.) The design claims a revoked policy's in-flight op "settles via real `handleOps`". Real `handleOps` re-validates on-chain and rejects it at validation (`PolicyNotActive`, `GasPassPaymaster.sol:1471`), proven by the repo's own `test_t4ext_policyPausedBetweenSimulationAndInclusion` (`tests/integration/EntryPointInclusion.t.sol:389`). `postOp` never runs; `escrowSpent` stays 0; no `SpendSettledAfterRevoke` is emitted. The design's reasoning is true of `postOp` in isolation but unreachable via real `handleOps`, because validation and execution are in the same transaction. **The correct statement is the reverse, and it is good for escrow:** revocation *does* stop in-flight settlement. Corollaries: the (h) test as specified cannot pass; "existing live reservations remain settleable" (§3(h)(3)) is false for real flows — after revocation they are releasable/expirable only (escrow locked until expiry/release, ≤ 1 h).

### 2.7 Backstop P0 — the derived-threshold test is unpassable as specified

(Open Issues O-2, X7, §2.2.) Under `threshold = cap/window`, the rate trip requires trailing-window spend strictly above cap, which the cap forbids for base-only spend — because the registry total counts **base portions only** (`GasPassRegistry.sol:755–761`; `recordStreamDailySpend` does not touch `_totalSpent`) while defender buckets count **full settled cost** (`SelfDefendingController.sol:484–488`). For base-only spend, window-spend ≤ registry total < cap, so rate ≤ threshold and the strict `>` in `evaluateAndTrip` (`:565–572`) **never fires**. The trip is reachable only via stream-backed spend or the concurrency race — which the test spec does not state. The proposed test `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` (asserting the trip fires while `totalSpent < cap`) is **unpassable for a base-only drain as specified**. The same split falsifies backstop §3.3's "total lifetime spend can never exceed `globalSpendCap`": the cap bounds base-portion spend only; a fully stream-backed drain has `basePortion ≈ 0`, so the cap never binds while settled spend grows with stream accrual.

### 2.8 Gas and floor — 650k fails, 700k clears (with the escrow debit)

(Open Issues §1.2, §1.7 — all recomputed with the canonical floor-relative formula `(floor − measured) / floor`.)
- **650k fails under every estimate:** 9.21% baseline (no debit), 8.14% (+7k), 7.37% (+12k), 6.45% (corrected +18k). It already fails before the escrow debit is added.
- **700k clears for Option A-P:** 14.70% (+7k), 13.99% (+12k), 13.13% (corrected +18k). The quoted "15.70%" is **pre-debit only**; post-debit it is 13.99–14.70%.
- **The +7–12k debit estimate undercounts the specified writes** (X4): `_debitEscrow` writes two slots (`escrowSpent` + `totalEscrowOutstanding`) but is priced as one; corrected +14–18k (cold, as measured) / +12–16k (live). Verdict is robust to the correction, but G-8 must measure the real debit.
- **G-8 must measure the 590,104 binding path, not the 489,646 combined variant** (X3): the combined variant is 100,458 gas cheaper (tripwire early-returns). The escrow design §0.4/§3(g)(6) directs measurement at the wrong path; the implementation plan's G-8 correctly names the 590,104 path.
- **Validation worst case is 263,370, not 246,683** (X1): corrected escrow-check budget 268,370 gas, 31,630 headroom (10.54%) — still fits the 300k floor, margin overstated by ~16.7k.
- **365,409 reserve gas vs the 300k floor is a category error** (X6): `reserve()` is a standalone tx bounded at 400k (`ReservationGas.t.sol:87–91`), not the validation floor. 365,409 is a documented passing measurement, not a live assertion failure.
- Gate G-2 (700k vs 650k) remains undecided; the only honest ways to keep 650k are to formally retire/lower the ≥10% bar with a recorded decision — never keep 650k while claiming the bar is cleared.

### 2.9 What was proven sound (so the revision has a solid base)

(Accounting §1, §7; Lifecycle §2.6, S2; Open Issues §3 "checked and found consistent".)
- **(a) `fundPolicy` atomicity** — revert anywhere rolls back both halves; `depositTo` makes no external call back into the paymaster. (Minor gap: no paymaster-binding check — add it, mirroring `setPolicyAllowed`.)
- **(b) Legacy deposits create only unattributed float** — with the qualification that the float is the shock absorber for the §2.1 residuals, not strictly inert.
- **(c) `creditEscrowFromFloat` cannot over-credit** — same-transaction check + credit, gate reads the live deposit.
- **(e) `withdrawFromEntryPoint` gate** — sound as specified (not yet implemented; ungated today).
- **(f) Direct native transfers create no spend authority** — `receive()` changes neither the escrow ledger nor the deposit.
- **Invariant (a): no cross-policy escrow debit** — every escrow access is keyed by the validated/pinned `policyId`; no transfer function exists.
- **Invariant (c): escrow as a separate conjunct** — the single most important property, correctly specified; zero-caps return `type(uint256).max` and the escrow check does not read them.
- **D-5 structural separation** — escrow lives in the paymaster; `updatePolicy` cannot create escrow.
- **D-3/D-4: reverting debit, full-`settledCost` debit, ordering** `_debitStream` → `_debitEscrow` → registry record — the only order that keeps a failed escrow debit from silently un-recording a spend.
- **The two-loop race model** — confirmed against canonical EntryPoint v0.7.0: validate-all, then execute-all. The reservation-as-closer mechanism is sound *given* D-1 holds persistently and `reserve()` gains the escrow conjunct.
- **Over-record direction on success** — `settledCost ≥ actual charge`; the ledger depletes faster than the deposit on the success path.
- **Backstop framing** — "bounds blast radius; does NOT isolate collateral" is stated consistently and correctly; R1–R8 are implementable and correctly targeted at the confirmed gap.

## 3. Complete overspend paths (Accounting §5, consolidated with Lifecycle §5)

Paths where a policy can spend more than its collateral (deposit charged attributable to P exceeds P's funded escrow):

| # | Path | Bound | Loud/silent | Requires |
|---|---|---|---|---|
| 1 | Concurrent overshoot, unreserved policy (two-loop `handleOps`) | (N−1)·`maxSpendPerTx`; unbounded if `maxSpendPerTx` loosened to 0 in the same pause cycle | Loud (`PostOpReverted` + `InsufficientEscrow`) | D-1 defeated (Gap 1 or 2) or legacy non-reservation policy |
| 2 | Double-reverted `postOp` — deposit charged, escrow not debited | 1× actual charge per occurrence; accumulates | Loud, unrecorded in both ledgers, no on-chain repair | Any settlement-time escrow shortfall |
| 3 | `markFailed` + `withdrawEscrow` stranding a settling op | 1× settled cost | Loud (double-revert) | Reserver + sponsor action/error — **not addressed in the design** |
| 4 | Reservation-pointer swap-back | Up to total reserved amount at swap time | Loud (double-revert) | Owner ×2 + sponsor withdrawal — **not addressed** (§3(f)(2) covers codeless addresses only) |
| 5 | Registry re-pointing (`setRegistry`) | Up to full unreserved escrow | Silent on-chain (legitimate-looking withdrawal) | Owner action — **not addressed** |
| 6 | Owner `withdrawFromEntryPoint` (current code, ungated) | Up to whole deposit | Silent | Owner action — **closed by the proposed gate, if implemented** |
| 7 | R6 stored-epoch staleness | ≤ 1×`maxSpendPerTx` | Admission closed by `validUntil` clamp (AA32) | Stale stored epoch + wall-clock expiry — acknowledged, bounded |
| 8 | Stream-cancelled/drained between validation and settlement | 1× actual charge per occurrence | Loud (`PostOpReverted` + `StreamDebitFailed`) | Stream cancelled/drained mid-flight — accepted residual (header decision 11) |

Verified non-paths: cross-policy escrow debit; `updatePolicy` creating escrow; zero-caps bypassing escrow; duplicate-op double debit (§4.3 — `ReservationAlreadyExists`, account nonce, `settled` guard).

## 4. The conditional form of I-E2 (Lifecycle §6 — the only form that holds)

I-E2 holds **iff all five** hold; if any fails, I-E2 can break as shown in §2.1:
- **C1 — No reverting settlement.** No `postOp` ever reverts while charging the deposit. *Not enforceable by the system* — revert triggers include owner actions (stream pause/cancel) and attacker actions inside the MED-1 threat model. A conditional invariant whose condition is "the attacker never triggers the revert path" is not a security invariant; it is a restatement of the residual risk.
- **C2 — Penalty bound on every successful op.** `0.9 × postOpSlack − 0.1 × callSlack − epOverhead ≥ −F_entry` — i.e. an effective bound on unused `callGasLimit` relative to postOp headroom. The design states no such bound; `maxGasPerTx` is unbounded above.
- **C3 — Atomic, gated funding/withdrawal only.** All deposit movement through `fundPolicy` / `creditEscrowFromFloat` / `withdrawEscrow` / gated `withdrawFromEntryPoint`. The current ungated `depositToEntryPoint` (`GasPassPaymaster.sol:966–971`) and `withdrawFromEntryPoint` (`:974–980`) must be disabled or gated.
- **C4 — No low-prefund settlement.** No op's final `actualGasCost` ever exceeds its `prefund`.
- **C5 — The design ships as specified.** `_debitEscrow` reverting (D-3), placed after `_debitStream` and before `recordSpend`; validation escrow check as a separate conjunct; D-1 mandatory reservation holds for escrowed policies.

## 5. Revision checklist — what a revised design (D-revision) must contain before re-audit

### P0 — must be resolved before any implementation can be recommended
- **R-1 (I-E2):** Rewrite §0.3 rule 3's proof sketch to list the double-revert and race-overshoot branches as I-E2 violations; downgrade §4 to the conditional form (§4 above); add a **minimum-float rule** (`F ≥ 1 × maxSpendPerTx` per active escrowed policy minimum, with runbook trigger and owner obligation). Adopt one of Lifecycle §5.3 (a)–(d): infallible-by-construction debit, on-chain write-off, monitor-driven per-policy headroom control, or the minimum-float rule with the invariant stated as "always, up to k reverts".
- **R-2 (retry):** Remove the v0.6 retry premise everywhere — Escrow Design §3(g)(2)(3)(6), `IEntryPointV07.sol:56`, paymaster header (`:157, :233, :280, :1838, :2011, :2034, :1958`), `ARCHITECTURE.md:173`. Rewrite `test_escrow_postOpRevertIsIdempotent` to assert real behaviour via real `handleOps` (etched EntryPoint): `postOp` called exactly once; no `SpendSettled`; `PostOpRevertReason` emitted; `UserOperationEvent(success=false)`; `settled[userOpHash] == false`; deposit decreased by exactly `final`; escrow unchanged. Rename every `PostOpReverted` monitor signal to `PostOpRevertReason` + `UserOperationEvent(success=false)`.
- **R-3 (D-1 persistence):** Make D-1 persistent — either (a) add a `requiresReservation == true` check to `creditEscrowFromFloat` **and** forbid flipping `requiresReservation` off while escrow is outstanding (contract check in `updatePolicy` via a paymaster `escrowOutstanding(policyId)` view), or (b) adopt the `maxSpendPerTx` cap for escrowed policies, or (c) downgrade invariant (e)'s exact form and record the residual explicitly. Do not ship D-1 as a funding-time-only check.
- **R-4 (pointer gates):** Gate `setRegistry`, `setReservation` and the reservation contract's `setPaymaster` while `totalEscrowOutstanding > 0` (or pin the pointers once the first escrow is funded), or record G-1/G-2/G-3 as accepted residuals under a stated owner-trust assumption. Correct claim (g) accordingly.
- **R-5 (backstop test):** Re-specify `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow` with a stream-backed drain (or the race) — or downgrade the §2 derivation claims. Correct backstop §2 and §3.3: the cap bounds **base-portion** spend only; restate the monitor-down worst case as a drain up to total stream accrual, not up to the cap.
- **R-6 (floor):** Decide gate G-2 — raise the postOp floor to **700k** with the MED-1 fix pass (recommended; clears ≥10% at 13.13–14.70% with the corrected debit), or formally retire/lower the ≥10% bar with a recorded decision. Do not keep 650k while claiming the bar is cleared.

### P1 — must be resolved before implementation starts
- Rewrite invariant (h) and its test: real-`handleOps` test asserts **rejection** at validation after revocation; the no-status-recheck property is tested via direct `postOp` only. Correct "live reservations remain settleable" — after revocation they are releasable/expirable only.
- Downgrade invariant (e)'s exact form to "exact up to the R6 staleness residual (≤ 1 × `maxSpendPerTx`)" or close the staleness first.
- Correct the I-E2 invariant-test specification (§4): assert I-E2 modulo reconciled `PostOpReverted` costs, or the test will fail after any double-reverted settlement.
- Correct worst validation gas to 263,370 (escrow-check budget 268,370, 31,630 headroom); correct the debit estimate to +14–18k (two writes); direct G-8 measurement at the **590,104** binding path (both paths measured; floor verdict uses 590,104).
- Record the `markFailed` residual as accepted (bounded by 1× settled cost; no on-chain fix exists — header decision 6) with the reserver role's trust stated.
- Make the "funded deployment" definition enforceable: add the `GASPASS_FUND_AMOUNT_WEI` read and the live-deposit read to Configure's `_preChecks` (backstop Gap 1); hoist the backstop validation into `_preChecks` so "reverts before any broadcast" is true (Gap 2); record the R6 Configure-before-Fund workflow change in the runbook (Gap 3).
- Add the `fundPolicy` paymaster-binding check (`policy.paymaster == address(this)`), mirroring `setPolicyAllowed`.

### P2 — doc/rule corrections for the implementation pass
- Fix "18.6% floor-relative" surviving in `PHASE_8_5_REAUDIT_FINDINGS.md:66` and `PHASE_8_5_REAUDIT_VERDICT.md:36` (extend implementation plan §5b to annotate them, plus the unlabeled "32.7%" probe figures); fix "~13–14% after a +30k debit" to 11.41% floor-relative; correct the "both funding paths enforce the same headroom check" wording; add the 489,646 provenance qualifier (disposable-copy probe, not committed-tree measurement).
- Correct stale line references: defender setters `:540–559` → `:646–670`; `_defenderSettings` `:337–339, 356–391` → function starts `:352`.
- R3 window lower bound: raise to 600 s or tie to cadence (60 s is below the monitor cadence); R7+R2 unsatisfiable for tiny caps — add a `cap` floor or state the degenerate case.
- Tier 2 heartbeat: specify the write precedes the `evaluateAndTrip` early return, or treat "breaker tripped" as a distinct live state; state who holds `GUARDIAN_ROLE` for the manual halt and treat "already halted" as success; record explicitly that the dead-man's switch **pages only** and its response latency (up to 1 h after a full 3,600 s staleness window) exceeds the burst-drain timescale.
- Escrow test funding figures (`WORST = 0.00117 ether`) must re-derive to 0.00122 ether if G-2 raises the floor; decide the unowned `activatePolicy` escrow gate (add to I-7 or drop); prefer the paymaster's `defender()` view over a new `GASPASS_DEFENDER_ADDRESS` env; record the `reserve()` escrow-conjunct cost against the 400k bound (34,591 headroom today), not the 300k validation floor.

## 6. Open-issue counts (Sergeant 3, §4)

24 open issues: **1 P0** (O-2 backstop test spec), **9 P1** (O-1 floor decision, O-3 cap scope, O-4 G-8 scope, O-5 dead-man's switch latency, O-6 invariant (e), O-7 I-E2 carve-out, O-8 validation gas, O-9 funded-deployment enforceability, plus the P0's design-claim half), **14 P2**. Plus 21 cross-document contradictions (X1–X21), 8 design-vs-code contradictions (Accounting C-1–C-8), and 9 required corrections (Lifecycle §7). The P0 and all P1 items must be resolved before implementation starts; the P2 items are doc/rule corrections for the implementation pass.

## 7. Traceability

| Finding in this audit | Source deliverable | Design location |
|---|---|---|
| I-E2 refuted (revert drift + penalty) | Lifecycle §0, §2.4, §4, §5; Accounting §3, F-1 | Escrow Design §0.3 rule 3, §4 |
| No v0.7 `postOp` retry | Lifecycle §2.2, §2.5 | Escrow Design §3(g); `IEntryPointV07.sol:56`; paymaster header; `ARCHITECTURE.md:173` |
| `PostOpReverted` is an error, not an event | Lifecycle §2.3 | Escrow Design §3(g)(3); paymaster header decision 11 |
| Revert-drain loop | Lifecycle §5.2 | Escrow Design §3(e) invariant (e) |
| D-1 not persistent | Accounting F-3, §4.7 | Escrow Design §2 D-1, §3(d) |
| Pointer bypasses | Accounting F-4, §1.7; §5 paths 4–5 | Escrow Design §0.3, §3(f)(2) |
| Invariant (h) inverted | Accounting F-2, §4.6 | Escrow Design §3(h) |
| Backstop trip unpassable | Open Issues O-2, X7, §2.2 | Backstop Design §2, §3.3; Implementation Plan Phase III-5 |
| 650k fails / 700k clears | Open Issues §1.2, §1.7 | Escrow Design §0.4; Options §2.8; Implementation Plan §0 G-2, §5b |
| 21 cross-doc contradictions | Open Issues §3 (X1–X21) | All 5 design docs |
| 8 design-vs-code contradictions | Accounting §6 (C-1–C-8) | Escrow Design §§0.2, 0.3, 2, 3, 4 |

## 8. Sources

- Canonical EntryPoint v0.7.0: `eth-infinitism/account-abstraction`, tag `v0.7.0` — `contracts/core/EntryPoint.sol` (1,537 lines), `contracts/core/StakeManager.sol`, `contracts/interfaces/IPaymaster.sol`, `contracts/interfaces/IEntryPoint.sol`. Key lines: `EntryPoint.sol:1349–1367` (no retry), `:1376–1396` (10% penalty), `:1015–1021` (prefund decrement), `:1427–1429` (refund), `:252–281` (cleanup path), `:328–386` (`handleOps` two loops); `IPaymaster.sol:28–30,94` (`postOpReverted` never passed); `IEntryPoint.sol:140–150` (`PostOpRevertReason` event), `:238` (`PostOpReverted` error).
- Project code at HEAD `2217b3a`: `contracts/GasPassPaymaster.sol` (2,514 lines), `contracts/GasPassRegistry.sol`, `contracts/SponsorshipReservation.sol`, `contracts/SelfDefendingController.sol`, `contracts/SponsorshipPolicy.sol`, `contracts/IEntryPointV07.sol`, `scripts/ConfigureGasPass.s.sol`, `scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`, `tests/gas/GasProfilesPhase84.t.sol`, `tests/gas/ReservationGas.t.sol`, `tests/integration/EntryPointInclusion.t.sol`, `tests/attacks/ReservationRace.t.sol`, `docs/GAS_REPORT.md` §12.
- Design docs under audit (commit `2217b3a`): the 5 Phase 8.5.1 design documents listed in the header.
- Sergeant deliverables: `PHASE_8_5_1_D_ENTRYPOINT_LIFECYCLE.md`, `PHASE_8_5_1_D_ACCOUNTING_PROOF.md`, `PHASE_8_5_1_D_OPEN_ISSUES.md` (same commit as this file).

---

*End of Phase 8.5.1-D design audit — DESIGN ONLY, read-only verification. No contract, SDK, script or test was modified; no transaction was broadcast; no PHRS was spent; no private key was used. Recommendation: REJECT the design as specified; revise per §5 and re-audit before any implementation.*
