# Phase 8.5.19 — Size and Gas Report (Coordinator)

**Phase:** 8.5.19 (R-23 D2-C / D2-R Design Authorization).
**Baseline:** commit `46de9a1` (Phase 8.5.18). All sizes by
`forge build --sizes`; all gas by etched real EntryPoint v0.7.0
harnesses unless stated otherwise.
**Coordinator verification:** every size in §1–§2 re-measured by the
coordinator on the stated tree; every gas number in §3 either re-run by
the coordinator (marked C) or cited from S1/S2/S3 with the tree named.

## 1. Bytecode sizes — baseline and per-design deltas

Baseline at `46de9a1` (8.5.18 coordinator-measured):

| Contract | Runtime size | EIP-170 headroom |
|---|---|---|
| GasPassPaymaster | 24,562 B | **14 B** (limit 24,576 B) |
| GasPassPaymasterLib | 21,188 B | 3,388 B (lib is itself a deployed contract) |
| GasPassRegistry | 16,937 B | 7,639 B |
| GasStreamController | 5,947 B | 18,629 B |
| SponsorshipReservation | 11,154 B | 13,422 B |
| SelfDefendingController | 10,893 B | 13,683 B |

D2-C only (S1 worktree, commit `c2cc9bc`):

| Contract | Size | Delta |
|---|---|---|
| GasPassPaymaster | 24,562 B | **+0 B** |
| GasPassPaymasterLib | 21,317 B | +129 B |
| SponsorshipReservation | 10,876 B | −278 B |

D2-R only (S2 worktree, coordinator-measured):

| Contract | Size | Delta |
|---|---|---|
| GasPassPaymaster | 24,562 B | **+0 B** |
| GasPassPaymasterLib | 21,263 B | +75 B |

Combined D2-C+D2-R (S3 combined tree, coordinator-measured):

| Contract | Size | Delta vs baseline |
|---|---|---|
| GasPassPaymaster | 24,562 B | **+0 B — 14 B margin preserved** |
| GasPassPaymasterLib | 21,369 B | +181 B |
| SponsorshipReservation | 10,876 B | −278 B |
| GasStreamController | 5,947 B | +0 B |

The combined lib (+181 B) is **cheaper than the sum of the parts**
(+129 + 75 = +204 B) because both designs share the catch-branch
scaffolding and the D2-C reservation deletion offsets part of the lib
growth. No structural alternative was needed: the +0 B paymaster
delta is achieved by construction (all new logic lives in the lib;
the paymaster only calls it), and the lib itself stays 3,207 B under
its own EIP-170 limit.

## 2. Bytecode-size strategy (as required before proposing changes)

The strategy that makes both designs shippable inside 14 B of paymaster
headroom, stated before any contract change is proposed:

1. **Paymaster stays a thin dispatcher (+0 B rule).** Every new branch,
   event, constant and check goes in `GasPassPaymasterLib` (or the
   reservation/controller), never in `GasPassPaymaster.sol`. Both
   designs comply: D2-C adds 2 files' worth of logic with +0 B
   paymaster; D2-R is lib-only with +0 B paymaster. Any future change
   that adds paymaster bytes must state its exact byte delta BEFORE
   implementation and must fit inside the remaining margin — there is
   no margin left to borrow against.
2. **Lib budget: +181 B used, 3,207 B remain.** The lib is the pressure
   valve: it absorbs new logic at ~75–129 B per fallback branch. At
   that rate the lib can absorb ~25 more such branches before its own
   EIP-170 limit binds. This is not a blank cheque — the lib also
   carries deployment-gas cost — but it is not the binding constraint.
3. **Deletion offsets count.** D2-C's reservation change *removes* 278 B
   (a revert block + its error path). Future changes should look for
   the same shape: a defence-in-depth revert that a new fallback makes
   redundant is a deletion candidate, not just dead code.
4. **Structural alternatives evaluated and NOT needed:**
   - *Further library extraction* — already the pattern; the paymaster
     is already a thin dispatcher and there is nothing left in it
     worth extracting (the remaining paymaster code is the
     validation/postOp skeleton itself).
   - *Optimizer 200 → 1000* — tested in Closer 13: paymaster got
     WORSE (26,909 B). Do not retry.
   - *Error-string shortening* — unmeasured, saves tens of bytes at
     most, and touches every error site; not needed now, keep as a
     last-resort lever with an estimated saving of <100 B.
   - *Deleting dead code* — S1/S2 found none bankable; the
     `actualGasCost` parameter in `debitStream` is now unused on the
     cancelled path (S1 ship-time hygiene note) but removing a
     parameter is an interface change, not a saving.
5. **Forward rule.** The size test is a cliff test (pass/fail at
   24,576 B) with no tripwire: the margin went 66 → 19 → 14 B across
   8.5.9 → 8.5.10 → 8.5.15 with no early warning. Recommendation
   (process, not code): add a CI tripwire at 24,400 B (176 B early
   warning) before any future change lands. The 14 B margin is
   adequate as a hard gate but inadequate as early warning — exactly
   as Closer 14 recorded.

## 3. Gas — C1/C2 worst cases on every tree

Floors (unchanged, never lowered): postOp floor **650,000 gas**;
validation floor **300,000 gas**.

| Case | D2-C tree | D2-R tree | Combined tree | Floor | Headroom (binding) |
|---|---|---|---|---|---|
| C1-cancel, opReverted (binding) | 600,002 (S1) / 599,990 (S3) | — (no D2-C) | ~599,990 | 650,000 | 50,010 |
| C1-revoke, opSucceeded | — | 586,543 (S3) | 581,735 (S3 + C) | 650,000 | 68,265 |
| C1-revoke, opReverted (binding) | — | 624,399 (S3) | 619,591 (S3 + C) | 650,000 | 30,409 |
| C1-pause, opReverted | 624,635 (8.5.18) | — | 619,806 (S3) | 650,000 | 30,194 |
| C1-cancel+pause combined | — | — | < 650,000 (S3 matrix) | 650,000 | — |
| C2 validation M2 (worst) | 281,465 (S1, +0) | 281,465 (baseline) | 289,426 (S3) | 300,000 | 10,574 |

(C) = re-measured by the coordinator on the stated tree. All other
numbers are cited from the named sergeant's measured run.

Notes on the numbers:

- **C1-revoke tree difference is real and explained.** S3 measured
  586,543 / 624,399 on the D2-R-only tree; the coordinator re-measured
  581,735 / 619,591 on the combined tree (4,808 cheaper on both
  modes). The combined lib layout differs (21,369 B vs 21,263 B) and
  the reservation `settle` no longer calls the cancelled-stream path.
  Both trees pass; the binding worst case across ALL trees is the
  D2-R-tree opReverted at 624,399 (25,601 headroom).
- **Worst overall on the combined tree is C1-pause at 619,806**
  (30,194 headroom) — the combined tree is slightly cheaper than
  8.5.18's 624,635 (−4,829 gas, because reservation `settle` no longer
  calls the cancelled-stream check on the fallback path).
- **700k floor: NOT REQUIRED (4th ruling).** The window failure that
  motivated the question was stipend-bound, not floor-bound; every C1
  variant on every tree fits 650k with ≥25,601 headroom. 700k remains
  optional defense-in-depth, not a requirement.
- **Validation M2 on the combined tree is 289,426** (S3) vs 281,465
  baseline — the +7,961 comes from the combined tree's heavier
  fixture, not from either design (D2-C adds +0 validation gas by
  measurement; D2-R touches no validation code). Headroom 10,574 gas
  (3.5%) — thinner than the 18,535 on the D2-C tree, still passing.
- **Direct postOp (pranked, standard fixture):** cancelled fallback
  486,278 / 515,861 (both modes); revoke-fallback postOp 466,358
  (S2/S3b, 8.5.18). The C1 numbers above are the binding ones (they
  use the burning-defender rig, not the standard fixture).
- **Forge-direct window+burning-defender postOp 688,393** (Closer 14)
  remains a cold-access artifact: it measures failed settlements in a
  cold frame, not production `handleOps` (W1 window postOp 447,473 in
  production). It is not a C1 case and does not change the floor
  verdict — but any validation-path change must still re-run the
  real-EP window tests, because the warming dependency is structural
  and unpinned.

## 4. What the numbers do NOT show

- The **14 B paymaster margin** is preserved, not increased. Any
  future paymaster-byte change — including a detector hook, a new
  event in the paymaster, or a validation check — must budget against
  14 B. The next change that needs paymaster bytes will force a
  structural decision (lib extraction of a paymaster-resident check).
- The **C1-revoke opReverted margin (25,601 gas on the D2-R tree)**
  is the tightest C1 margin in the system. It is adequate (the
  burning-defender rig is the adversarial worst case), but a future
  stipend or defender change must re-measure it first.
- The **stipend-burn hole (S3F1)** has no gas number that closes it:
  a controller that burns the 48,000-gas stipend reverts postOp
  regardless of floor, and the per-op drain lower bound is the
  reverted-postOp gas itself (measured 141,060).
