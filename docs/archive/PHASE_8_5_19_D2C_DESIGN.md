# Phase 8.5.19 — D2-C Cancellation-Half Remediation Design (Sergeant 1)

| Field | Value |
|---|---|
| Phase | 8.5.19 (R-23 Cancel-Drain) — Sergeant 1: D2-C design + isolated prototype |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `46de9a1` (Phase 8.5.18, verdict PARTIALLY MITIGATED) |
| Worktree | `~/workspace/8519-d2c`, branch `phase-8.5.19-d2c` (isolated; production contracts on master untouched) |
| Scope | DESIGN + isolated prototype + verification ONLY. No merge, no ship, no deployment, no mainnet, no PHRS, no keys |
| Status | **Design complete. Verdict: SAFE TO IMPLEMENT — conditional on the explicit owner decision overturning R-1 (see §10).** |

## 0. Executive summary

R-23's cancel half is the in-bundle cancel drain: a stream owner who also runs the bundler cancels a stream between a victim op's validation and its `postOp`; `postOp` reverts `StreamDebitFailed`; the EntryPoint charges the paymaster deposit and pays the bundler-beneficiary, with the charge recorded nowhere (`settledSpent` unmoved, no `SpendSettled`, `SHORT_obs` rising by exactly the charge). Measured by S1: victim charge **382,607 gas** in-bundle; two episodes **0.161688 ether** total; profitable above ~1.35× fee asymmetry; S2's P1 shows the multi-victim form profitable at equal fees (N≥4–5).

**D2-C closes it.** It mirrors the shipped D2-P pause fallback, in the same function (`GasPassPaymasterLib.debitStream`), with one addition S2's design did not include: a **secondary selector branch** that closes S3's S3R13 (cancelled-read failure). And it required a second change S2's design did not anticipate: removing the **R-1 defence-in-depth in `SponsorshipReservation.settle`**, without which D2-C fixes the money but still strands reservations (new finding N-D2C-1, §7).

**Measured results (this phase, real EntryPoint v0.7.0, CH-48 rig):**

- All 17 new prototype tests **fail before** the fix (cancel drain reproduces, `StreamDebitFailed` / `success=false`) and **pass after** it (victims settle base-only, recorded, with a `StreamCancelledFallbackToBase` event).
- C1-cancel (the S3b N-S3-9 condition, measured directly for the first time for cancel): burning-defender worst-case postOp + cancelled fallback = **600,002 gas** (opReverted, binding case), **49,998 headroom** under the 650k floor — PASS. The ~684k fear is refuted; cancel is 24,633 gas cheaper than pause (624,635) in the worst case.
- Sizes: paymaster **24,562 B (+0 B, 14 B margin preserved)**; lib 21,188 → **21,317 B (+129 B)**; reservation 11,154 → **10,876 B (−278 B)**. Everything else unchanged.
- Full suite with prototype: **837 passed / 21 failed / 2 skipped (860 total)**. The 21 failures are exactly the pre-existing R-1 / cancel / reservation pins that D2-C reverses by design (§8) — no other test fails.
- SDK vitest **142/142** (main repo, untouched by this work).

**What D2-C reverses (owner decision required):** the Phase 3.1 **R-1 fail-closed decision** (a stream cancelled between validation and settlement reverts postOp, neither ledger moves) — in the lib's `debitStream` AND in the reservation's `settle` defence-in-depth. §5 states the replacement invariants R-1-C1..C7 that take R-1's place; §10 states the exact decision the owner must record.

**What D2-C does NOT fix:** the revoke half (D2-R, Sergeant 2's half, still needs its own owner decision); the stipend-burn drain (S3R14, by design — Defect-1 fail-closed); the misbehaving-controller residuals (key separation remains the only mitigation); cumulative loss for any *remaining* residual primitive.

## 1. Grounding — verified facts, not assumptions

All facts re-verified by reading the code at `46de9a1` and by running probes; nothing assumed from prior reports.

### 1.1 The vulnerability (S1, reproduced by my fail-before harness)

- EntryPoint v0.7.0 validates ALL ops first, then executes ALL (`handleOps`). A cancel op in the same bundle executes after a later victim op's validation and before its `postOp`.
- `spendFromStream` (`GasStreamController.sol:510`) reverts `StreamIsCancelled` for a cancelled stream; `debitStream` (`GasPassPaymasterLib.sol:920`) converts that into `StreamDebitFailed`, which reverts `postOp`. A reverted `postOp` rolls back every SSTORE in its frame — only the deposit debit, `PostOpRevertReason`, and `UserOperationEvent(success=false)` survive.
- Cancel-before-validation is already safe (D1 pins `bytes32(0)` → base-only settle; R-1 test (a) still passes under D2-C). Cancel **only** drains in-bundle (S1 V4 negative control).
- The victim's execution rolls back (`target.value == 0`); the nonce is consumed; the reservation strands Pending (S1 N4).
- Per-episode bound (sound): net drain ≤ `H_halt` (0.06 ether) + one op charge. Cumulative loss across rebaselines: NOT bounded (0.161688 ether over two episodes).

### 1.2 R-1, as it stands at baseline

R-1 (Phase 3.1, `SECURITY_REMEDIATION.md`, suite `tests/regression/RemediationR1.t.sol`, 7 tests): validation pins the stream it authorized into the opaque postOp context; `postOp` settles against EXACTLY that stream. If the pinned stream was cancelled between validation and inclusion, `postOp` reverts `StreamDebitFailed(streamId, actualGasCost)` — distinguished from a live stream drained to 0 by a concurrent op (the accepted validation-vs-inclusion race, which settles normally) by the explicit `isStreamCancelled` read. The revert rolls back the whole `postOp`, INCLUDING the `settled[userOpHash]` mark, so a retry re-attempts (and reverts again). `stream.spent` never moves; accrued stays 0 (forfeited, never restored); the sponsor budget moves by exactly 0 on the revert path.

R-1 has a **second** defence-in-depth, in `SponsorshipReservation.settle`: if the reservation's stream is cancelled, `settle` reverts `ReservationStreamCancelled` — "the paymaster's _debitStream already reverted first in postOp, so reaching here with a cancelled stream means a direct caller or a future paymaster change; fail loud either way."

### 1.3 The D2-P precedent (shipped 8.5.18, the pattern D2-C mirrors)

`debitStream`'s `spendFromStream` catch matches ONLY the exact `StreamIsPaused()` selector (`0xe7d84919`) and falls back to base (return streamPortion 0) with a `StreamPausedFallbackToBase` event. Every other failure still reverts `StreamDebitFailed`. The fallback lives entirely in the lib, so the paymaster is +0 B. C1 measured for pause in 8.5.18: burning-defender worst-case postOp + paused fallback = **624,635 gas** (opReverted), 25,365 headroom.

### 1.4 Baseline measurements (re-measured by me in the worktree, `46de9a1`)

- Sizes (`forge build --sizes`): GasPassPaymaster **24,562 B (14 B margin)**, GasPassPaymasterLib **21,188 B**, GasStreamController 5,947 B, GasPassRegistry 16,937 B, SelfDefendingController 10,893 B, SponsorshipReservation 11,154 B.
- Full suite: **841 passed / 0 failed / 2 skipped (843 total, 61 suites)**. SDK vitest 142/142.
- Selectors (cast-keccak verified 2026-12-08): `StreamIsCancelled()` = **`0xa209a345`**; `StreamCancelledFallbackToBase(bytes32,uint256)` topic = **`0x38e50b68fd37be27d22a7f762122656527468c1abb3f1166aab3bb7e065cd6d3`** (matches S2 Appendix C).

## 2. Design D2-C — exact code-level mechanism

D2-C changes **two** contract files, both in the worktree only. The code diff (excluding comments) is 15 lines:

### 2.1 `contracts/GasPassPaymasterLib.sol` — `debitStream` (the whole mechanism)

**New declarations** (next to the D2-P ones):

```solidity
event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

bytes4 internal constant STREAM_IS_CANCELLED_SELECTOR = 0xa209a345;
```

**Primary branch** — replaces the R-1 revert on the postOp `isStreamCancelled` read:

```solidity
// BEFORE (R-1):
if (cancelled) revert StreamDebitFailed(streamId, actualGasCost);

// AFTER (D2-C, prototype):
if (cancelled) {
    // forge-lint: disable-next-line(reentrancy-events)
    emit StreamCancelledFallbackToBase(streamId, settledCost);
    return 0;
}
```

**Secondary branch** — in the `spendFromStream` catch, after the D2-P pause branch (closes S3R13, §3.3):

```solidity
if (reason.length >= 4 && bytes4(reason) == STREAM_IS_CANCELLED_SELECTOR) {
    // forge-lint: disable-next-line(reentrancy-events)
    emit StreamCancelledFallbackToBase(streamId, settledCost);
    return 0;
}
revert StreamDebitFailed(streamId, streamPortion);
```

**Unchanged:** the `streamId == bytes32(0)` early return; the `StreamControllerNotConfigured` revert; the `accruedQuota` read (failure still reverts `StreamNotFound`); the `streamPortion = min(settledCost, available)` computation; the D2-P pause branch; the final `StreamDebitFailed` revert for every other failure (misconfigured spender, insufficient quota, controller burn / empty reason). `actualGasCost` is retained in the signature (it fed the R-1 revert this branch replaces) and is now unused on the cancelled path — no compiler warning; ship-time hygiene note in §9.

**Settlement flow after the fallback** (`settlePostOpLedgers`, unchanged): `debitStream` returns streamPortion 0 → `basePortion = settledCost - 0 = settledCost` → `recordSpend(policyId, user, settledCost)` records the full charge in the registry → the paymaster's `_finishPostOp` records it in the funding ledger (`settledSpent`) → `SpendSettled(..., streamPortion: 0, basePortion: settledCost)` is emitted → the `settled[userOpHash]` mark is set → the reservation reconciles (§2.2) → the defender records the spend. The stream daily bucket is skipped (streamPortion 0) — correct, since nothing came from the stream.

### 2.2 `contracts/SponsorshipReservation.sol` — `settle` (required companion change)

**Removed:** the R-1 defence-in-depth block that reverted `ReservationStreamCancelled` when the reservation's stream was cancelled. (10 lines deleted; the comment records the removal and the reasoning.)

**Kept:** the `CallerNotPaymaster` gate above it; the `Pending`/`Reserved` status gate; the reserve-time cancelled check in `reserve()` (line ~953 — reserving against a cancelled stream still reverts, correctly); the `ReservationStreamCancelled` error declaration (still used by `reserve()`).

**Why removal is safe (the proof, in brief; full proof in §5):** (1) the `CallerNotPaymaster` gate already restricts `settle` callers to the policy's paymaster (read live from the registry) or the stored paymaster — the cancelled check never guarded against a direct caller, because a direct caller cannot reach it; it only ever fired on the legitimate postOp path. (2) `settle` never debits the stream — it only releases the reservation's hold (`reservedAmount`) and records the settled amount; the hold accounting is symmetric (reserve +amount, settle −reserved), so no quota is created: the stream was never debited (D2-C returns 0), the base was debited exactly `settledAmount`, and the unused hold returns to the user exactly as on the non-cancel path.

### 2.3 Events (detection signals)

| Event | Signature | Topic | When it fires |
|---|---|---|---|
| `StreamCancelledFallbackToBase` | `(bytes32 indexed streamId, uint256 amount)` | `0x38e50b68…` | Primary branch (cancelled read true) OR secondary branch (spend reverts `StreamIsCancelled`); `amount` = `settledCost`, the cost the base ledger absorbed |
| `SpendSettled` (existing) | `(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)` | — | Every settled op, with `streamPortion: 0, basePortion: settledCost` on the fallback path |

Monitor keys on `StreamCancelledFallbackToBase`, never on `SHORT_obs` (which does not move on a recorded settlement). The event must be added to the detector before deployment (ship condition C4, §10). The SDK's generated ABIs do not currently contain even the D2-P event — ABI regen is a ship-time follow-up (§9).

### 2.4 State transitions

New postOp transitions (added to the transition table; B2-9r does not cover them — see §9):

| Validation-time state | PostOp-time state | Old transition (R-1) | New transition (D2-C) |
|---|---|---|---|
| Stream live, id pinned (non-zero) | Stream cancelled | `postOp` reverts `StreamDebitFailed`; no ledger moves; `settled` mark rolled back; retry reverts again | `postOp` settles base-only; `SpendSettled(streamPortion 0, basePortion settledCost)`; `StreamCancelledFallbackToBase` emitted; `settled` mark set; retry is an idempotent no-op |
| Stream live, id pinned | Cancelled-read fails / lies AND accrued > 0 AND spend reverts `StreamIsCancelled` | `postOp` reverts `StreamDebitFailed` (S3R13 drain, 383,442 gwei) | Same as above, via the secondary branch |
| Stream live, id pinned | Cancelled-read false AND accrued = 0 | Base-only settle, silently (pre-existing zero-accrued path, no event) | **Unchanged** — recorded, but no fallback event (detection gap only, §7) |
| Stream cancelled BEFORE validation | (any) | Validation pins `bytes32(0)`; base-only settle | **Unchanged** |
| Stream live, id pinned | Stream live | Stream debited normally | **Unchanged** |
| Stream live, id pinned | Stream paused | D2-P fallback (shipped 8.5.18) | **Unchanged** |

Reservation transitions (with a reservation on the op):

| Reservation state | Stream state at settle | Old transition | New transition (D2-C) |
|---|---|---|---|
| Pending / Reserved | Cancelled | `settle` reverts `ReservationStreamCancelled`; reservation stays Pending/Reserved; quota committed until expiry sweep | `settle` succeeds; reservation → Settled; hold released (`reservedAmount` freed, shortfall recorded); quota freed immediately |
| Pending / Reserved | Live / paused | Settles normally | **Unchanged** |

No new state machine is introduced anywhere. Cancel remains terminal (`cancelStream` still reverts `StreamIsCancelled` on a second call; accrued stays 0 forever; no quota restoration). Pause remains reversible. No owner-only function is added; no function signature changes; no validation change (D2-C adds **zero** validation gas).

## 3. Why the design is exactly this shape

### 3.1 Why mirror D2-P instead of inventing a new mechanism

The pause fallback is shipped, measured (C1 624,635 gas, PASS), and reviewed (S3b: "No kill on the mechanism" for D2-C). The cancel case is structurally identical: a stream-state change between validation and postOp that makes the debit revert. The same selector-exact, return-0, emit-event shape applies — with one difference (the primary branch is a state read, not a revert reason, because the cancelled check precedes the spend call). Reusing the proven shape minimizes new attack surface and lets the D2-P evidence (loop safety, budget bounding, gas) transfer with re-measurement rather than re-argument.

### 3.2 Why the primary branch is a state read (and why that is safe)

The cancelled check runs before `accruedQuota`/`spendFromStream` because a cancelled stream reports 0 accrued — the check exists to distinguish "cancelled" (fail-closed) from "live but drained to 0" (accepted race, settles normally). Under D2-C the distinction is preserved in the *event*: a cancelled stream emits `StreamCancelledFallbackToBase`; a live-but-drained stream settles with no fallback event. The information is not lost; it moves from a revert into an event + a `streamPortion: 0` settlement.

### 3.3 Why the secondary branch exists (S3R13 closure)

S3 proved (executed, mock controller): D2-C fires only when the postOp `isStreamCancelled` read **succeeds**. If that read fails (revert, or stipend exhaustion — capped at 28,000 gas), `debitStream` treats the stream as not-cancelled (`catch { cancelled = false; }`), `spendFromStream` then reverts `StreamIsCancelled` — a selector no fallback matches — and the victim drains (383,442 gwei). The secondary branch closes it: the `StreamIsCancelled` selector can only fire at postOp for a stream cancelled after validation, because validation pins `bytes32(0)` for a stream cancelled *before* validation (D1), so a pinned non-zero id was live at validation. Falling back on it is therefore exactly as narrow as the primary branch. The honest controller's read is a cheap SLOAD and never fails, so the secondary branch is defence-in-depth for a misbehaving controller — the same class of defence D2-P provides for D1's catch fail-open (S3R5).

**Coverage table (all controller behaviours at postOp, cancelled stream):**

| Cancelled-read result | `accruedQuota` result | Path taken | Outcome |
|---|---|---|---|
| `true` | (not read) | Primary branch | Fallback + event |
| `false` (lied) / revert | `0` | `streamPortion = 0`, no spend call | Base-only settle, recorded, **no event** (detection gap, §7) |
| `false` (lied) / revert | `> 0` (stale) | Spend call → reverts `StreamIsCancelled` | Secondary branch: fallback + event |
| `true` | (not read) | — | — |
| Any | Any | Spend burns stipend (empty reason) | Reverts `StreamDebitFailed` — **drain persists** (S3R14, by design, §7) |

### 3.4 Why the reservation `settle` check had to go (new finding N-D2C-1)

S3's review claimed "S1 N4 fixed for all three triggers" (reservation settles under D2). That claim was verified for **revoke** (S3R4b) and holds for **pause** (the stream is not cancelled, so the settle check passes) — but it was **never probed for cancel**. My V11-cancel test proved it false for cancel: with the lib-only D2-C, the victim settles base-only but `settle` reverts `ReservationStreamCancelled` (caught best-effort, `ReservationSettleFailed` emitted), and the reservation stays **Pending** with quota committed — the exact S1 N4 liveness loss D2-C exists to fix. The money is fixed; the reservation is not. The check's own comment states its premise ("the paymaster's _debitStream already reverted first in postOp") — D2-C inverts that premise, so the check must go with it. §2.2 gives the safety proof. This expands D2-C's blast radius by 2 tests (§8) and makes the owner decision cover two reversals, not one (§10).

### 3.5 Considered and rejected (for D2-C specifically)

| Idea | Why rejected |
|---|---|
| Lib-only D2-C (S2's shape, no reservation change) | Leaves reservations stranded on cancelled streams (N-D2C-1, proven). Half a fix. |
| Blanket fallback on any `spendFromStream` failure | Reopens Phase 3.1 Defect 1: a never-debitable stream would grant infinite quota. The selector-exact fallback is the whole point. |
| Matching `StreamIsCancelled` only in the catch (no primary branch) | The primary branch is cheaper (returns before the accrued/spend calls — 486,278 vs 506,075 gas direct) and state-exact for the honest controller; the catch branch alone would also miss the accrued-0 silent path's event (same as now) while costing a wasted spend call. Both branches together give the coverage table in §3.3. |
| Re-checking stream state after a failed debit (state-exact fallback) | Would need a third controller read inside the catch with its own stipend and its own fail-open; the selector-exact approach is proven by D2-P and the S3R13 secondary branch closes the read-failure case without it. |
| Timelocking cancel instead (D3) | Preserves R-1 but costs emergency-response speed (cancel delayed ≥ validityWindow) and leaves revoke open; the owner already accepted D2-P's fallback shape for pause, and cancel's one-shot nature makes the fallback cheaper than the timelock's governance surface. D3 remains the fallback if the owner refuses D2-C. |
| Lowering the gas floors | Forbidden. The design fits under them as measured (§6). |

## 4. Evaluation (the 8.5.18 criteria, applied to D2-C)

| # | Criterion | Assessment |
|---|---|---|
| E1 | On-chain enforceability | **Probed and passing.** All 17 prototype tests run through the real etched EntryPoint v0.7.0 (in-bundle cancel, multi-victim, fee flip, reservation, pause-then-cancel, read-failure mock) plus direct pranked postOp and the CH-48 burning-defender rig. |
| E2 | Authorization | None new. No key changes; no new roles. The fallback is a settlement-time branch inside the existing `debitStream` frame. |
| E3 | State-transition safety | No new state machine. Cancel stays terminal; pause stays reversible; unpause restores normal validation. The fallback cannot be bypassed by ordering: it fires on the postOp state read (primary) or on the spend revert (secondary), whichever the controller's behaviour reaches. A victim earlier in the bundle than the trigger still settles normally (V7b). |
| E4 | PostOp non-reversion | **Guaranteed for the cancelled state** (primary branch) **and for the `StreamIsCancelled` revert** (secondary branch). All other failures still revert — the fallback is selector-exact / state-exact, not blanket. |
| E5 | Accounting conservation | **Conserved (proven §5a).** Every settled charge lands in the funding ledger and the registry; `SHORT_obs` stays in band (−463 gwei first episode, −445/episode steady-state). |
| E6 | Reservation consistency | **Improved for cancel.** Validation admits exactly what settles for pre-validation-cancelled streams (unchanged, base-only). For post-validation cancels, the fallback overrun is bounded by one `maxSpendPerTx` per in-flight op (the accepted race bound); the reservation now reconciles instead of stranding (§3.4). |
| E7 | Reentrancy | No new external calls. The primary branch replaces a revert with a return + event; the secondary branch replaces a revert with a return + event inside the existing catch. The events are emitted before the return (forge-lint `reentrancy-events` suppression, same pattern as D2-P). No new reentrancy surface: the fallback does not call out. |
| E8 | Cancel behaviour | Cancel semantics unchanged (terminal, forfeits quota, no restoration). What changes is only the *settlement consequence* for an already-validated op: base absorbs it instead of the op failing loud. A cancelled stream's quota is forfeited either way — the fallback cannot resurrect it (`accruedQuota` stays 0, `spent` stays 0). |
| E9 | Cross-policy isolation | Unchanged: the fallback is per-op, per-stream, inside the existing `debitStream` path. |
| E10 | Gas | Measured §6: direct postOp cancelled-fallback 486,278 (opSucceeded) / 515,861 (opReverted); C1-cancel worst case 600,002 — all under the 650k floor. Validation **+0 gas** (no validation change). |
| E11 | Size | Measured §6: paymaster **+0 B** (24,562 B, margin 14 B preserved); lib **+129 B**; reservation **−278 B**. |
| E12 | ERC-4337 v0.7.0 | Fully compatible: works *with* v0.7.0's no-retry postOp (that is the point — the fallback removes the need for a retry). No EntryPoint or UserOperation-shape change. |
| Q1 | **Can the design GUARANTEE that a cancel cannot create an unaccounted sponsor loss?** | **Yes, for the honest controller and for a misbehaving controller except the stipend-burn case (S3R14).** The charge is recorded in the funding ledger and the op settles, in every row of the §3.3 coverage table except the burn row. |
| Q2 | F-S1-1 compliance | **Compliant.** No owner function, no adopt-surplus/unbrick path, no change to `_checkFundingLedger`, `rebaselineDeposit`, or withdrawal; `SHORT_obs` unchanged in the sense that matters (recorded, in band); no fixed/discharged claim made here (R-23 stays OPEN until D2-R ships); no switch to (b). D2-C reverses **R-1**, a *design decision*, distinct from F-S1-1 — it needs an owner decision (§10), but it is not an F-S1-1 violation. |

## 5. Proofs for (a)–(e)

### (a) Cancellation cannot create unaccounted sponsor loss

**Claim.** For every op validated while its pinned stream was live and cancelled before its `postOp`, the EntryPoint charge is recorded in full in the funding ledger and the registry, and `SHORT_obs` stays inside [−δ, H_halt].

**Proof sketch (executed, not just argued).**

1. *Honest controller.* The postOp `isStreamCancelled` read returns `true` → primary branch → `debitStream` returns 0 → `basePortion = settledCost` → `recordSpend` records `settledCost` → `_finishPostOp` records it in `settledSpent`. Measured: V1 settles with `SpendSettled` emitted, `settledSpent` moved, `SHORT_obs` −463 gwei (inside the ±0.001 ether band), deposit delta exactly the victim charge (627,252 gwei). The drain's signature — 0 `SpendSettled`, `settledSpent` unmoved, `SHORT_obs` +charge — is absent in every prototype test.
2. *Misbehaving controller (read fails or lies).* Three sub-cases (§3.3 table): accrued 0 → silent base-only settle, recorded (the zero-accrued path predates R-1 and is itself fully recorded); accrued > 0 → spend reverts `StreamIsCancelled` → secondary branch → same recorded settlement (S3R13 test: victim charge 630,201 gwei, settled, `SHORT_obs` in band). The only uncovered sub-case is the stipend burn (empty reason), which reverts by design (§7).
3. *Multi-victim.* P1-cancel: 1 cancel op + 5 victims all settle, 5 `SpendSettled`, 5 fallback events, `SHORT_obs` −22,404 gwei total. The amortization that made the drain profitable at equal fees (S2 P1, +140,584 gwei at N=5) is closed because every victim's charge is now recorded against the sponsor budget — the operator's "profit" would have to come from recorded spend, which the budget bounds (see (b)).
4. *Fee asymmetry.* V9a at 2:1 fees: the victim's charge (627,252 gas × 2 gwei) is recorded; operator net +460,974 gwei is now ordinary, recorded bundler economics — the victim executed, the sponsor's ledger shows the cost, and the sponsor budget (not the halt) bounds how many such ops can land. The *unaccounted* leg is gone; what remains is a priced, visible cost.

### (b) Reservation accounting remains conserved

**Claim.** For every settled op, `streamPortion + basePortion = settledCost` exactly; no quota is created or destroyed; the per-op overrun is bounded; the loop does not accumulate.

**Proof sketch (executed).**

1. *Split conservation.* `settlePostOpLedgers` computes `basePortion = settledCost - streamPortion` with `streamPortion = 0` on the fallback path — exact by construction, and asserted in the gas tests (`registry.getUserSpent == COST + 650,000 gwei`, the full settled cost, base-only).
2. *Stream conservation.* The cancelled stream's `spent` is asserted 0 and its `accruedQuota` 0 in every prototype test — the stream is never debited, and its forfeited quota never returns. No double-spend is possible: the same quota cannot be spent twice because it is never spent once.
3. *Reservation hold conservation.* `reserve` adds `reservedAmount` to `_reservedByUser`/`_reservedByPolicy`; `settle` subtracts exactly `reservedAmount` and records `settledAmount`/`released`/`shortfall`. V11-cancel asserts the reservation is Settled and `reservedFor == 0` after settlement — the hold is consumed exactly once, and the unused part returns to the user exactly as on the non-cancel path (§2.2).
4. *Budget bound.* Check 9 admits the full `worstCaseCost` against the sponsor budget per op regardless of stream, so a fallback can never exceed the global budget; the per-op overrun of per-user quota / daily spend is bounded by one `maxSpendPerTx` per in-flight op (the accepted validation-vs-inclusion race bound), and over-spend fails closed afterwards (`InsufficientQuota` on future ops). Recorded spend consumes budget, so — unlike the drain — episodes cannot repeat unboundedly across rebaselines: the budget, not the halt, is now the binding constraint.
5. *Loop.* Three sequential fresh-stream cancel episodes: `SHORT_obs` −463 → −908 → −1,353 gwei (−445/episode steady-state after the −463 first-episode value; the same shape as S3's pause loop, −464 then −446/episode). At −446/episode the −δ boundary (−1,000,000 gwei) is reached only after ~2,240 episodes, and the sponsor budget binds far earlier. No loop brick.

### (c) postOp does not silently lose settlement information

**Claim.** Every fallback settlement is observable in three independent places, and a retry cannot lose or duplicate it.

1. *`SpendSettled`* is emitted with `streamPortion: 0, basePortion: settledCost` — the settlement is visible with its exact split (asserted 1/3/5 times in the V1/V7a/P1 tests).
2. *`StreamCancelledFallbackToBase(streamId, settledCost)`* is emitted on both branches — the fallback itself is visible and monitorable (asserted 1/3/5 times; 0 pause-fallback events in the pause-then-cancel test, proving branch attribution is exact).
3. *`settled[userOpHash]`* is set on the first (successful) postOp — asserted in V1, V7b, and the loop test. The idempotency test proves the replacement for R-1's replay behaviour: under R-1 a replay reverted again; under D2-C the first postOp settles and replays in both modes are no-ops with the ledgers moving exactly once. Nothing is lost (the op settled) and nothing is duplicated (the retry records nothing).
4. *Reservation.* The reservation moves Pending/Reserved → Settled with `settledAmount`/`released`/`shortfall` recorded and a `ReservationSettled` event (V11-cancel) — the S1 N4 stranding is gone.

### (d) No withdrawal bypass is introduced

**Claim.** D2-C adds no withdrawal channel and weakens no withdrawal check.

1. D2-C touches no withdrawal path: `withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative` are untouched by the diff (verified: the diff touches only `debitStream` in the lib and `settle` in the reservation).
2. Fallback spend is recorded (see (a)), so it reduces the withdrawable float consistently — the funding ledger and the registry agree on what was spent, and the two-sided funding check still gates withdrawals on the same values.
3. The reservation `settle` change only removes a revert; it adds no new caller (the `CallerNotPaymaster` gate is unchanged) and no new state transition except Pending/Reserved → Settled for cancelled-stream reservations, which the paymaster could already reach for live streams.
4. `rebaselineDeposit`, `_checkFundingLedger`, and the F-S1-1 two-sided check are untouched. The N2 recovery gap (rebaseline alone cannot recover from a halt trip) is unchanged by D2-C — and is now unreachable via cancel, since cancel episodes no longer trip the halt.

### (e) R-1 invariants are formally replaced (not silently dropped)

R-1's protection was: *a pinned stream cancelled mid-flight must not silently land on base.* Its mechanism was the revert. D2-C replaces the mechanism with a recorded fallback, and each R-1 invariant maps to a replacement:

| # | R-1 invariant (old) | Replacement invariant (D2-C) | Evidence |
|---|---|---|---|
| R-1-C1 | PostOp reverts on a cancelled pinned stream; neither ledger moves | PostOp settles base-only; BOTH ledgers move by exactly `settledCost` (funding `settledSpent` + registry `recordSpend`); `SHORT_obs` in band | V1/V7a/P1 + gas tests assert exact ledger moves |
| R-1-C2 | `stream.spent` never moves for a cancelled stream | **Preserved unchanged** — `spent` stays 0, asserted in every prototype test | V1, V7a, V7b, P1, gas tests |
| R-1-C3 | Accrued quota stays 0 (forfeited, never restored) | **Preserved unchanged** — `accruedQuota` stays 0, asserted in every prototype test; warping forward restores nothing (R-1 test (g)'s time leg is unaffected: the stream stays cancelled) | V1 + gas tests |
| R-1-C4 | The revert rolls back the `settled` mark, so a retry re-attempts (and reverts again) | The first postOp settles and SETS the mark; a retry is an idempotent no-op (ledgers move exactly once). The replay-protection property (no double settlement) is preserved; the mechanism inverts (settle-once instead of revert-always) | `test_D2Cgas_cancelledFallback_retryIsIdempotentNoOp` |
| R-1-C5 | A stream cancelled BEFORE validation binds `bytes32(0)` and settles base-only | **Preserved unchanged** — R-1 test (a) still passes under D2-C; the CrossFeature s4b path now additionally reconciles its reservation (see §8) | R-1 (a) passes in the full suite |
| R-1-C6 | Unlinking/re-linking mid-flight cannot reroute an in-flight op (settlement follows the pinned stream) | **Preserved unchanged** — D2-C does not touch `_boundStreamId`, `decodeContext`, or the pinned-stream logic; S3's S3R7b (cancel-then-clear-then-fresh-op settles base-only) is unaffected | No test in that area fails except the listed cancel pins |
| R-1-C7 | A cancelled stream's reservation never settles (settle reverts `ReservationStreamCancelled`; quota stays committed until expiry) | **Replaced:** the reservation settles (hold released, `Settled` status) because the op settled — the quota is freed immediately instead of at expiry. The safety property behind C7 (no silent quota release) is preserved by the `CallerNotPaymaster` gate + symmetric hold accounting (§2.2) | V11-cancel; `test_settle_cancelledStreamReverts` + `test_xf_s4b` fail by design (§8) |

The R-1 *decision* — "cancelled mid-flight must fail loud" — is overturned. The R-1 *protections* — no stream debit, no quota restoration, no double settlement, no rerouting, no silent quota creation — are preserved or strengthened. What is genuinely given up: the loud-revert signal itself (an op that would have failed now succeeds and charges base). That is the owner decision in §10.

## 6. Gas and size measurements

### 6.1 Sizes (`forge build --sizes`, worktree)

| Contract | Baseline (`46de9a1`) | With D2-C prototype | Delta | Margin |
|---|---|---|---|---|
| GasPassPaymaster | 24,562 B | **24,562 B** | **+0 B** | **14 B** |
| GasPassPaymasterLib | 21,188 B | **21,317 B** | **+129 B** | 3,259 B |
| GasStreamController | 5,947 B | 5,947 B | +0 B | 18,629 B |
| GasPassRegistry | 16,937 B | 16,937 B | +0 B | 7,639 B |
| SelfDefendingController | 10,893 B | 10,893 B | +0 B | 13,683 B |
| SponsorshipReservation | 11,154 B | **10,876 B** | **−278 B** | 13,700 B |
| TrustRegistry | 6,253 B | 6,253 B | +0 B | 18,323 B |

**Byte budget:** the paymaster margin is the binding constraint and D2-C costs **0 bytes** of it — the fallback lives entirely in the lib (as S2 predicted for D2 generally) and the reservation change *shrinks* its contract. No library extraction or structural alternative is needed. For reference: S2 estimated D2-P+C together at +250 B in the lib; the measured C-only delta is +129 B (P-only was already shipped in 8.5.18). If D2-R is later added, S2's measured +75 B for the R branch still applies on top.

### 6.2 Direct postOp gas (pranked `postOp`, standard fixture, incl. ~2.6k call overhead)

| Path | Gas | vs normal | Floor | Headroom |
|---|---|---|---|---|
| Normal (stream live, debits) | 470,819 | — | 650,000 | 179,181 |
| Paused fallback (D2-P, shipped) | 506,075 | +35,256 | 650,000 | 143,925 |
| **Cancelled fallback, opSucceeded** | **486,278** | +15,459 | 650,000 | 163,722 |
| **Cancelled fallback, opReverted** | **515,861** | +45,042 | 650,000 | 134,139 |

The cancelled fallback is **cheaper than the paused fallback** (as designed — it returns before the `accruedQuota` + `spendFromStream` calls). No gas floor is lowered; none needs to be.

### 6.3 C1-cancel: burning-defender worst case (CH-48 rig, first-spend victim)

Worst-case unit (entitlement + stream split + reservation + 2-call batch) with a burning defender (200,000 gas burn on postOp selectors), stream cancelled between validation and postOp:

| Test | PostOp gas | Floor | Headroom | Verdict |
|---|---|---|---|---|
| C1a: burning defender + cancelled fallback, opSucceeded | 562,134 | 650,000 | 87,866 | PASS |
| C1b: burning defender + cancelled fallback, **opReverted** (binding case) | **600,002** | 650,000 | **49,998** | **PASS** |
| C1c: honest defender + cancelled fallback, opReverted (control) | 574,910 | 650,000 | 75,090 | PASS |

**This closes S2's condition C1 for cancel and refutes S3b's N-S3-9 fear** (that the true worst case could be ~684k: CH-48 worst case 649,123 + ~35k fallback delta). The measured worst case is 600,002 — **24,633 gas cheaper than the pause C1 (624,635)** — because the cancelled branch skips the accrued/spend calls that the pause fallback still pays. The N-S3-9 assumption (that the +35k paused-fallback delta is a cold-slot artifact present in the worst case) does not transfer to cancel: the cancelled branch never touches those slots.

M2 validation (worst-case unit): **281,465 gas** (clean rig, matches 8.5.18's C2 exactly — D2-C adds zero validation gas) and 289,426 in the burning-defender rig (the +7,961 is the wrapper's extra CALL frame per defender read, a rig artifact, not a D2-C cost). Both under the 300k floor.

### 6.4 Bundle-level economics (etched EntryPoint, 1 gwei)

| Scenario | Victim charge (settled) | Note |
|---|---|---|
| V1 single victim, in-bundle cancel | 627,252 gas (= S2's D2b measurement, exact) | Drain charge was 382,607 gas; the settled op costs more because it executes + settles — the difference is the victim's action happening and being recorded |
| V7a 3 victims | 1,181,066 gwei total | All settle, recorded |
| P1 5 victims | 1,734,925 gwei total; `SHORT_obs` −22,404 gwei | All settle, recorded; P1 amortization closed |
| V9a fee flip (2:1) | 627,252 gas; operator net **+460,974 gwei, recorded** | Was +246,504 gwei *unrecorded* profit; now recorded bundler economics, budget-bounded |
| V7b v1 (normal) / v2 (fallback) | 618,927 / 330,554 gas | Both settle; v2 warm |
| S3R13 (read-failure mock) | 630,201 gas | Settled via the secondary branch |
| V11 reservation | 736,386 gas | Settled; reservation Settled, quota freed |

## 7. Failure modes and residuals

| # | Failure mode / residual | Severity | Status |
|---|---|---|---|
| F1 | **Stipend burn (S3R14):** `spendFromStream` burning its whole 48,000-gas stipend reverts with empty returndata, matching no selector → postOp reverts → drain persists | Residual (same as D2-P) | **By design** (Defect-1 fail-closed). The honest controller never burns its stipend (its spend path is a few SSTOREs + checks). Only a misbehaving controller can trigger it. Key separation is the only mitigation. |
| F2 | **Silent zero-accrued path (detection gap, not accounting gap):** cancelled-read false + accrued 0 → base-only settle with no fallback event. Accounting is correct (recorded); the event is missing. | Low | Honest controller cannot hit it (its cancelled read returns true). Misbehaving-controller-only. Detector should ALSO key on `SpendSettled` with `streamPortion == 0` for ops whose pinned stream was cancelled — cheap, no contract change. |
| F3 | **Misbehaving controller redirects stream spend onto base (N-S3-5 analogue for cancel):** a controller whose `spendFromStream` always reverts `StreamIsCancelled` makes every op settle base-only with a fallback event, stream quota never touched. | Residual (same as D2-P) | Bounded by the sponsor budget + the P6 race (S3R1d/N-S3-6 extends to cancel ops: the budget and per-user cap must be sized as if every stream op could land on base). Key separation is the only mitigation. The fallback events make it *visible* — unlike the drain, which was silent. |
| F4 | **Per-op quota overrun:** a fallback op can exceed its per-user quota / daily spend by up to one `maxSpendPerTx` (the accepted validation-vs-inclusion race bound, now reachable by stream ops too). | Accepted bound | Recorded and fail-closed afterwards (`InsufficientQuota` on future ops). The sponsor budget is never exceeded (check 9). |
| F5 | **Fee-asymmetry "profit":** at 2:1 fees the operator still nets +460,974 gwei on a cancelled victim. | Not a drain | The charge is now recorded, the victim executed, and the sponsor budget bounds repetition. This is ordinary fee economics (a 2-gwei op in a 1-gwei bundle), not an unaccounted loss. If the sponsor does not want 2-gwei ops sponsored, that is a policy/fee question, not a D2-C question. |
| F6 | **Cumulative loss across rebaselines for the cancel half** | **Closed** | Recorded spend consumes budget; validation reverts `InsufficientBudget` when exhausted. The unbounded-cumulative leg that S1 proved for the drain does not survive D2-C — for cancel. (It survives for revoke until D2-R ships.) |
| F7 | **B2-9r does not extend to the D2-C tree** | Open (process) | D2-C adds new postOp transitions (§2.4) not in the Closer-15 transition table. New ledger row B2-9r-D2C (NP) — re-enumeration required before any ship claim (coordinator / S3). |
| F8 | **Detector gap:** `StreamCancelledFallbackToBase` is not yet in the detector or the SDK ABIs (neither is the D2-P event). | Ship condition | C4 (§10): add both fallback events to the detector + regen SDK ABIs before deployment. A fallback nobody monitors is silent in practice. |
| F9 | **Paymaster header comments still describe R-1** (`GasPassPaymaster.sol` header decision 5 ~185–212, postOp doc ~2890–2925, `_boundStreamId` doc ~3230–3245) and the R-1 test file header pins the old behaviour. | Ship condition | Update at ship time alongside the 21 test updates (§8). Comments do not affect bytecode; the paymaster file itself needs no code change. |
| F10 | **Revoke half still open** | Out of scope (Sergeant 2) | D2-R needs its own owner decision (Defect-1 part (2)). Until it ships, in-bundle spender-revoke still drains (V15a pin, 395,111 gas, repeatable). R-23 as a whole stays OPEN until D2-C **and** D2-R ship. |

## 8. Prototype test evidence

### 8.1 Harness

- `tests/regression/Phase8519D2C.t.sol` — 9 tests, etched real EntryPoint v0.7.0 (same pinned codehash as S1/S2/S3), rig copied from `Phase8518R23PauseFix.t.sol`.
- `tests/regression/Phase8519D2CGas.t.sol` — 8 tests: direct pranked-postOp gas table + C1-cancel on the CH-48 burning-defender rig (copied from `Phase8518C1Measurement.t.sol`).
- Reproduction:
  ```bash
  cd ~/workspace/8519-d2c
  export PATH="$HOME/.foundry/bin:$PATH"
  forge test --match-contract "Phase8519D2CTest|Phase8519D2CGasTest" -vv
  forge test   # full suite
  forge build --sizes
  ```

### 8.2 Fail-before (current code, `46de9a1` — before the prototype)

| Suite | Result |
|---|---|
| `Phase8519D2CTest` (9 tests) | **0 passed / 9 failed** — every victim reports `success=false` (the cancel drain reproduces) |
| `Phase8519D2CGasTest` (8 tests) | **2 passed / 6 failed** — the 6 cancelled-fallback tests fail with `StreamDebitFailed(streamId, actualGasCost)` (the R-1 revert, verbatim); the 2 controls (normal postOp, paused fallback) pass |

### 8.3 Pass-after (with the D2-C prototype)

| Suite | Result |
|---|---|
| `Phase8519D2CTest` (9 tests) | **9 passed / 0 failed** |
| `Phase8519D2CGasTest` (8 tests) | **8 passed / 0 failed** |

Tests: D2C-V1 (single-victim cancel settles, 1 fallback event, stream `spent` 0, accrued 0); D2C-V7a (3 victims); D2C-V7b (trigger in the middle, both settle); D2C-V9a (fee flip now recorded); D2C-P1 (1 cancel + 5 victims); D2C-V11 (reservation settles, quota freed); D2C-pauseThenCancel (cancel branch fires, pause branch does not); D2C-S3R13 (cancelled-read failure still settles via the secondary branch); D2C-loop (3 sequential fresh-stream episodes, `SHORT_obs` −463/−908/−1,353 gwei); D2Cgas direct table (normal / paused / cancelled ×2 modes / idempotent retry); D2C-C1a/b/c (burning-defender worst case).

### 8.4 Full suite

| State | Passed | Failed | Skipped | Total |
|---|---|---|---|---|
| Baseline (`46de9a1`, worktree) | 841 | 0 | 2 | 843 |
| **With D2-C prototype** | **837** | **21** | **2** | **860** (843 + 17 new, all passing) |

The 21 failures are **exactly** the pre-existing pins D2-C reverses by design — no other test fails:

| Group | Count | Tests |
|---|---|---|
| R-1 pins (6 of 7; (a) cancel-before-validation still passes) | 6 | `test_r1_streamCancelledAfterValidationBeforeInclusion`, `test_r1_streamCancelledImmediatelyBeforeExecution`, `test_r1_streamCancelledWithConcurrentRequests`, `test_r1_streamReconfiguredDuringWindow`, `test_r1_baseFallbackAttemptAfterCancellation`, `test_r1_repeatedCancellationAndReplay` |
| Related cancel pins | 9 | `test_adv_stream_cancelledMidFlightPostOpReverts`, `test_race_cancelBetweenReserveAndSettleRevertsPostOp`, `test_p84_postOp_revertAndRetry_cancelledStream`, `test_t8_cancelledStreamPostOpReverts`, `test_t4ext_streamCancelledPostOpRevertsDirectly`, `test_f1_revertedPostOpLeavesNoPartialSettlement`, `test_oe1_revertedPostOp_gapIsExactlyTheCharge`, `test_oe1_crossBundleHaltAndRecovery`, `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney` |
| 8.5.18 cancel drain pins (the fix working) | 4 | `test_V1_cancelInBundle_drainReproduced`, `test_V7a_multiOpBundle_oneCancelDrainsThreeVictims`, `test_V7b_triggerInMiddle_masksLaterVictim`, `test_V9a_feeFlip_cancelBundle_profitableAt2to1` |
| Reservation settle pins (N-D2C-1) | 2 | `test_settle_cancelledStreamReverts`, `test_xf_s4b_cancelBeforeValidationSettlesBaseOnlyReservationStaysReserved` |

Reconciliation with S2's predicted blast radius (16 = 15 cancel + 1 pause): the 15 cancel pins match exactly (6 R-1 + 9 related); the 1 pause pin does **not** fail here because D2-P already shipped in 8.5.18 and that test was updated then; the +4 are the 8.5.18 drain pins (new tests, failing because the drain is fixed); the +2 are the reservation settle pins (new — S2's lib-only design did not include the `settle` change). 15 + 4 + 2 = 21. ✓

**Ship-time test work (C3):** all 21 must be updated to assert the new fallback behaviour (with comments recording the owner decision from §10), not merely deleted — they pin decisions, and the update is the record of the owner overturning them. In particular `test_settle_cancelledStreamReverts` must become "settle succeeds on a cancelled stream for the paymaster caller" (and keep a leg asserting non-paymaster callers still revert `CallerNotPaymaster`), and `test_xf_s4b` must become "reservation settles after a base-only settlement".

### 8.5 SDK

`npx vitest run` in `sdk/` (main repo, untouched by this work): **142 passed / 142**. The SDK's generated ABIs do not contain the fallback events (not even D2-P's) — ABI regen is a ship-time follow-up (§9, F8).

## 9. Open items and ship-time notes

1. **`actualGasCost` parameter** in `debitStream` is now unused on the cancelled path (it fed the R-1 revert). Retained for signature stability; no compiler warning. Ship-time choice: keep it (minimal diff) or remove it with the `settlePostOpLedgers` call-site update.
2. **Lint warnings:** no new warnings from the prototype. The 6 `reentrancy-events` warnings are pre-existing; both new emits carry the `forge-lint: disable-next-line(reentrancy-events)` suppression (same pattern as D2-P), verified by line number (emits at lib :994/:1021/:1039 are not among the warned lines).
3. **B2-9r-D2C (NP):** re-enumeration over the changed transition table before any ship claim.
4. **Detector + SDK ABIs (C4):** add `StreamCancelledFallbackToBase` (and `StreamPausedFallbackToBase`, still missing) to the detector and regen the SDK ABIs.
5. **Paymaster header comments** (§7 F9) and the R-1 test file header need updating at ship time.
6. **D2-R (revoke) is a separate half** — Sergeant 2's design; its owner decision (Defect-1 part (2)) is independent of D2-C's.
7. **D3 (timelock) remains the fallback** if the owner refuses D2-C — with its known costs (delayed emergency response, configuration invariant, revoke still open).

## 10. Verdict and required owner decision

### Verdict: SAFE TO IMPLEMENT (conditional)

D2-C is **safe to implement** as designed and prototyped here: the mechanism is proven on the real EntryPoint (17/17 new tests, fail-before and pass-after), the gas fits with margin (worst case 600,002 gas, 49,998 headroom — the N-S3-9 condition measured PASS for cancel), the sizes fit (paymaster +0 B, 14 B margin preserved), the accounting is conserved (proofs (a)–(e)), no withdrawal bypass is introduced, and no F-S1-1 condition is violated. The one genuine price is the policy reversal below — which is why the verdict is conditional, not unconditional.

### Owner decision required (before the implementation phase ships D2-C)

The owner must explicitly record, with the same prominence as the R-1 closure:

1. **D2-C overturns R-1:** "A stream cancelled between validation and settlement NO LONGER reverts postOp with `StreamDebitFailed`. It settles base-only, recorded, with a `StreamCancelledFallbackToBase` event." This retires 6 of the 7 R-1 regression pins (test (a) survives unchanged) plus the 9 related cancel pins and the 4 8.5.18 drain pins (§8.4).
2. **D2-C overturns the reservation `settle` R-1 defence-in-depth:** "A reservation whose stream was cancelled NO LONGER refuses to settle. It settles (hold released, `Settled` status) when the paymaster calls `settle` after a base-only settlement." This retires 2 more pins (`test_settle_cancelledStreamReverts`, `test_xf_s4b`).
3. **Acceptance of the per-op quota overrun bound** (one `maxSpendPerTx` per in-flight op) for the fallback path, and of the residual F1 (stipend burn still drains by design) with key separation as its only mitigation.

### Ship conditions (implementation phase must satisfy)

- **C1 — measured PASS in this phase** (600,002 gas, §6.3). No re-measurement needed unless the code changes.
- **C2 — validation gas: +0** (no validation change; M2 re-measured 281,465, §6.3).
- **C3 — test updates:** update the 21 failing tests in §8.4 to assert the new fallback behaviour (with comments recording the §10 decision), not merely delete them.
- **C4 — detector keys:** add `StreamCancelledFallbackToBase` (and `StreamPausedFallbackToBase`) to the detector; regen SDK ABIs.
- **C5 — B2-9r re-enumeration** over the D2-C transition table (§2.4).
- **C6 — comment updates:** paymaster header R-1 descriptions + R-1 test file header (§7 F9).

### What happens if the owner refuses

Without D2-C, the cancel half still drains in-bundle (V1/V7a/V7b/V9a pins, profitable at N≥4 per P1 and above ~1.35× fee asymmetry), one-shot per stream but repeatable through the halt + recovery cycle, and R-23 stays OPEN. The fallback is D1 + D3 (timelock pause/cancel, timelock revoke too) + D4 — priced in emergency-response speed and a configuration invariant. The revoke half needs D2-R regardless.

---

*Sergeant 1, Phase 8.5.19. Design + isolated prototype only — no contracts, SDK, scripts, or existing reports were modified in the main tree; all prototype work is in the worktree `~/workspace/8519-d2c` (branch `phase-8.5.19-d2c`, HEAD `46de9a1` + uncommitted prototype). No commit made (coordinator commits at the end).*
