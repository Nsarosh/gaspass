# Phase 8.5.19 — Accounting Proofs (Coordinator)

**Phase:** 8.5.19 (R-23 D2-C / D2-R Design Authorization).
**Baseline:** commit `46de9a1` (Phase 8.5.18, PARTIALLY MITIGATED).
**Status:** DESIGN ONLY. No production contract modified; prototypes live in
`~/workspace/8519-d2c/` (D2-C, commit `c2cc9bc`), `~/workspace/8519-d2r/`
(D2-R, uncommitted) and `~/workspace/8519-combined/` (both, uncommitted).
**Coordinator verification:** D2-C 17/17 new tests re-run PASS; D2-R 27/27 new
tests re-run PASS, full suite 866/2/2 (the 2 failures are the expected
Defect-1 part (2) pins); S3 adversarial 26/26 re-run PASS on the combined
tree (the 4 inherited drain-pin failures in that file are the proof the
drains are closed — the victims now succeed and settle).

This document derives the accounting invariants for D2-C and D2-R from the
shipped code paths and the three sergeant reports. It does not repeat the
sergeants' proofs; it states the invariants once, in one place, with the
exact conditions under which each holds, and names what is NOT proven.

## 0. Notation

- `settledCost` — the EntryPoint's actual charge for one op
  (`actualGasCost`), debited from the paymaster's deposit.
- `streamPortion` — the part of `settledCost` debited from the stream
  (`min(settledCost, available)` on the normal path).
- `basePortion` — the part absorbed by the sponsor base budget.
- `settledSpent` — the funding ledger's cumulative recorded spend.
- `SHORT_obs = E_p − D_live` — observed shortfall, where `E_p` is the
  expected deposit (code form) and `D_live` the live EntryPoint deposit.
- Two-sided validation check (F-S1-1 §7, unchanged by either design):
  `−δ ≤ SHORT_obs − prefund ≤ H_halt`, with `δ = 0.001 ether`,
  `H_halt = 0.06 ether`.
- `SpendSettled` — the settlement event, carrying
  `(streamPortion, basePortion)`.

## 1. The base identity (holds on every tree, unchanged by D2-C/D2-R)

**I-0 (split conservation).** For every op that reaches settlement:

```
streamPortion + basePortion = settledCost    (exact, by construction)
```

`settlePostOpLedgers` computes `basePortion = settledCost − streamPortion`.
On the normal path `streamPortion = min(settledCost, available)`; on any
fallback path `streamPortion = 0`, so `basePortion = settledCost`. The
identity is arithmetic, not empirical — it cannot fail without a code
change to `settlePostOpLedgers`, which neither design touches.

**I-1 (recorded settlement).** For every op that reaches settlement, the
funding ledger moves by exactly `settledCost` (`_finishPostOp` adds to
`settledSpent`), the registry records `settledCost` (`recordSpend`), and
`SpendSettled(streamPortion, basePortion)` is emitted. Evidence: V1
(D2-C) settles with deposit delta exactly the victim charge (627,252
gwei), `SHORT_obs` −463 gwei (inside the ±δ band); R-tests assert the
same shape for revoke.

**I-2 (no silent loss).** A settlement is observable in three independent
places: `SpendSettled` (exact split), the fallback event
(`StreamPausedFallbackToBase` / `StreamCancelledFallbackToBase` /
`StreamSpenderRevokedFallbackToBase`, each carrying `settledCost`), and
the `settled[userOpHash]` mark. A retry after a successful postOp is an
idempotent no-op (ledgers move exactly once) — proven by
`test_D2Cgas_cancelledFallback_retryIsIdempotentNoOp` for D2-C and by
the R-loop tests for D2-R.

## 2. D2-C accounting (cancel half)

Mechanism (S1 design §2): `debitStream` primary branch — the postOp
`isStreamCancelled` read returning true returns 0 (emit
`StreamCancelledFallbackToBase(streamId, settledCost)`) instead of
reverting `StreamDebitFailed`; secondary branch — a `spendFromStream`
revert carrying the `StreamIsCancelled` selector (`0xa209a345`) returns 0
the same way; `SponsorshipReservation.settle` no longer reverts
`ReservationStreamCancelled`.

**I-C1 (cancel cannot create unaccounted loss).** For every op validated
while its pinned stream was live and cancelled before its postOp, the
EntryPoint charge is recorded in full (I-1), and `SHORT_obs` stays inside
`[−δ, H_halt]`. Proven by execution: V1 (single victim), V7a (3
victims), P1-cancel (5 victims, `SHORT_obs` −22,404 gwei total), V9a
(2:1 fee asymmetry — the charge is recorded; the operator's +460,974
gwei net is now ordinary, recorded bundler economics, budget-bounded).
The drain's signature — 0 `SpendSettled`, `settledSpent` unmoved,
`SHORT_obs` +charge — is absent in every prototype test.

**I-C2 (reservation conservation).** `reserve` adds `reservedAmount` to
the hold; `settle` subtracts exactly `reservedAmount` and records
`settledAmount`/`released`/`shortfall`. The D2-C companion change only
removes a revert; the `CallerNotPaymaster` gate is unchanged, `settle`
never debits the stream, and the hold accounting is symmetric — so no
quota is created or destroyed. V11-cancel asserts the reservation is
Settled and `reservedFor == 0` after settlement. The reserve-time
cancelled check in `reserve()` is kept (reserving against a cancelled
stream still reverts).

**I-C3 (stream conservation).** The cancelled stream's `spent` stays 0
and its `accruedQuota` stays 0 in every prototype test — the stream is
never debited and its forfeited quota never returns. No double-spend is
possible: the same quota cannot be spent twice because it is never
spent once.

**I-C4 (loop bound).** Three sequential fresh-stream cancel episodes:
`SHORT_obs` −463 → −908 → −1,353 gwei (−445/episode steady state).
At −446/episode the −δ boundary (−1,000,000 gwei) is reached only after
~2,240 episodes, and the sponsor budget binds far earlier. No loop
brick. The budget, not the halt, is now the binding constraint — because
recorded spend consumes budget, episodes cannot repeat unboundedly
across rebaselines (this is what the drain violated).

**I-C5 (R-1 replacement).** R-1's *decision* ("cancelled mid-flight must
fail loud") is overturned; its *protections* are preserved or replaced
(R-1-C1..C7 in S1 design §5(e)): no stream debit, no quota restoration,
no double settlement (settle-once + idempotent retry replaces
revert-always), no rerouting (pinned-stream logic untouched), no silent
quota creation. What is genuinely given up: the loud-revert signal
itself. That is the owner decision recorded in the final recommendation.

## 3. D2-R accounting (revoke half)

Mechanism (S2 design §2): one branch in the `debitStream` catch — a
`spendFromStream` revert carrying the `CallerNotPolicyPaymaster`
selector (`0x74ce0695`) returns 0 (emit
`StreamSpenderRevokedFallbackToBase(streamId, settledCost)`) instead of
reverting `StreamDebitFailed`. Nothing else in `debitStream` changes:
the R-1 cancelled revert stays, the `accruedQuota` read stays, the
`streamPortion > 0` guard stays.

**I-R1 (revoke cannot create unaccounted loss).** For the honest
controller, every validated op whose postOp runs reaches a recorded
settlement (I-1): either the stream is debited, or the base ledger
absorbs the full `settledCost` with `SpendSettled` emitted. Proven by
execution: V15a (in-bundle revoke settles, charge recorded), R1
(pause+revoke settles via the revoke fallback), R4 (1 revoke + 5
victims all settle), R5 (10-episode loop, no residue accumulation).
The narrowness proof (§4 of the D2-R design): `spendFromStream` checks
`onlyPolicyPaymaster` *before* the paused/cancelled checks, so the
revoke selector surfaces first — the branch fires exactly when the
spender was authorized at validation and revoked before postOp. A
never-authorized spender cannot reach postOp at all (validation denies
it, T10); a revoke before validation reverts the whole bundle (T1).

**I-R2 (authorization/settlement consistency).** The fallback only
redirects an already-admitted cost from the stream leg to the base leg;
it creates no new spending authority (validation admits the full
`worstCaseCost` against the sponsor base budget regardless of stream —
check 9). Per-user quota / daily-spend overrun from the fallback is
bounded by one `maxSpendPerTx` per in-flight op (the accepted
validation-vs-inclusion race bound, identical to D2-P). Stream quota
survives a revoke-fallback (`spent` unmoved) and remains spendable
after re-authorization (R2: v2 debits the stream after re-authorization).

**I-R3 (no cross-policy drain).** The fallback is per-op, per-stream,
inside the existing `debitStream` path: the streamId is pinned in the
validation context, and the fallback settles that op's cost against
that op's policy base budget, recorded per `(policyId, user)`. A revoke
on policy A's stream is never read for policy B's ops. `authorizedSpenders`
is keyed by spender address, so one `setSpender(paymaster, false)`
disables the paymaster's debit on every stream of that controller —
but that is a controller-wide availability event, not a cross-policy
drain: each affected op still settles against its own policy's budget.

**I-R4 (no privileged mechanism).** D2-R adds one `bytes4` constant, one
event, one branch in an existing `catch` block. No function, no role, no
modifier, no state variable. It does not touch `_checkFundingLedger`,
`rebaselineDeposit`, or any withdrawal path. It cannot adopt surplus
(the stream's quota is untouched) and cannot unbrick anything (the
fallback is reachable only by the EntryPoint during postOp of an
already-validated op — it cannot be invoked standalone by anyone,
owner included). All six F-S1-1 conditions hold (S2 design §4(d);
independently confirmed by S3 finding (g)).

**I-R5 (transition coverage).** All twelve revoke-relevant transitions
T1–T12 are covered (S2 design §3): revoke before validation (T1,
unchanged), in-bundle revoke (T2, fallback), revoke after victim in
execution order (T3, unchanged), pause+revoke (T4, fallback via D2-R),
cancel+revoke (T5, STILL DRAINS with D2-R alone — closed only by the
combined tree, see §5), revoke after postOp (T6, unchanged), revoke →
re-authorize loops (T7, budget-bounded), zero accrued quota (T8,
unchanged), mandatory reservation (T9, settles + quota freed),
never-authorized (T10, unchanged), interleave (T11, fallback does not
poison later ops), multi-policy controller (T12, per-policy budgets).

## 4. Combined D2-C+D2-R accounting

On the combined tree the two fallback branches compose: `debitStream`
returns 0 on cancelled-read-true, on the `StreamIsCancelled` selector,
on the `StreamIsPaused` selector (D2-P, shipped), and on the
`CallerNotPolicyPaymaster` selector (D2-R); every other failure still
reverts `StreamDebitFailed`.

**I-X1 (R-23 closes when both ship together).** Every validated op
reaches a recorded settlement (I-1) for all three trigger classes
(pause, cancel, revoke) and their combinations — proven by S3's 26-test
adversarial matrix on the combined tree (all pass, re-run by the
coordinator) and by the combined full suite (900 pass / 32 fail / 2
skip, all 32 failures accounted for: 21 D2-C reversed pins + 2 D2-R
reversed pins + 8 inherited duplicates + 1 R6 pin that fails *because*
the drain is closed). In particular R6 (revoke+cancel) closes: with
D2-C the cancelled check fires first and the op settles base-only, so
the revoke never gets to drain it.

**I-X2 (loop, combined).** S3A6 10-episode mixed loop on the combined
tree: `SHORT_obs` −447.4 gwei/episode, in band, no accumulation.
Consistent with the single-half loops (−445/−446 per episode).

**I-X3 (budget is the binding constraint).** Recorded spend consumes
the sponsor budget, so the P1 amortization (which made the drain
profitable at equal fees for N≥4) is closed for all three triggers:
the operator's "profit" would have to come from recorded spend, which
the budget bounds. The per-episode residue (~−446 gwei) is a
reconstruction residue, not a loss — it is bounded by the same
mechanism on every tree and the budget binds after ~2,240 episodes at
that rate, far beyond any single bundle.

## 5. What is NOT proven (stated plainly)

1. **Stipend-burn drain (S3F1, HIGH, residual, pre-existing).** A
   misbehaving controller that burns the 48,000-gas stipend (empty
   returndata, no selector) still drains: the reverted postOp's charge
   is unrecorded. Measured reverted-postOp gas 141,060 (per-op drain
   lower bound). Neither design claims to fix it; it requires a
   malicious controller, and key separation is the only mitigation.
   This is the one remaining R-23-shaped hole after both halves ship.
2. **Silent zero-accrued settle (S3F2, MEDIUM, detection gap).** When
   the cancelled-read is false AND accrued is 0, the op settles
   base-only with no fallback event on any tree. The settlement is
   recorded (I-1 holds) but unobservable via events. The detector
   should also key on `SpendSettled` with `streamPortion == 0` (S1
   residual F2).
3. **Misbehaving-controller redirection (S3F3, MEDIUM, bounded).** A
   controller that lies on the cancelled read can redirect stream
   spend onto base. Real, but visible via fallback events and
   budget-bounded (`InsufficientBudget` on a 0.002-ether budget).
4. **D-13 stays C, N-CFG-3 stays NP.** The degraded δ/2 bound is still
   not proven (tail residue `e` unproven in general; max tail at
   `e = 0.06` is 0.0193714 ether). Neither design attempted to prove
   it, and neither may be cited as proving it.
5. **B2-9r does NOT extend to the D2 trees.** The D2-C tree adds new
   transitions (B2-9r-D2C, NP) and the D2-R tree adds T1–T12; a fresh
   re-enumeration over the shipped D2 tree is required before any ship
   claim. S3 enumerated the scope (5 new transitions) in the
   adversarial report.
6. **Cumulative loss across rebaselines** is bounded only through the
   sponsor budget (I-X3), not through the halt: the halt bound
   (`H_halt` + one op charge) is per-episode. This was already true
   before this phase and is unchanged by it.
