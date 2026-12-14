# Phase 8.5.3 — Reservation Security for Option B

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S2 (Reservation + Withdrawal) draft, S1 §11, S3 §D; 8.5.2 review §§5–6;
8.5.2 design §7; `SponsorshipReservation.sol`, `GasPassPaymaster.sol` (as at HEAD `d1a56ee`).

## 0. Scope

Reservations bound the validation→inclusion race: a user pre-reserves the worst-case cost
of an operation so that concurrent validations cannot overshoot the policy's funds. Under
B every reservation is per-policy: `res_p` serves only `pm_p`, reads only `D_p`/`E_p`/
`R_p`, and its failure domain is one policy. This document validates every reservation
target, closes the release/inclusion races, bounds lock exhaustion, and preserves recovery
from expired and failed operations.

Notation: `R_p` = outstanding reservations; `W′` = 0.001309 ether (worst-case cost per
operation, Accounting Proof §1); `H_p = (10U+1)·W′` float target; `H_MIN_FLOAT_p =
10 × W′ = 0.01309` ether minimum float. `D_p`, `E_p`, `F_p = D_p − E_p` as in the
Accounting Proof.

## 1. B-TOP — a shared reservation contract cannot serve P paymasters (PROVEN)

**Attack sequence (shared-`settle()` confusion).** Suppose one `SponsorshipReservation`
served `pm_p` and `pm_q`. `settle()` is `onlyPaymaster` with a single stored paymaster
address. Either the stored paymaster is `pm_p` (then `pm_q`'s settlements revert and
`pm_q`'s reservations can never settle — a permanent liveness failure for Q), or the
stored paymaster is mutable (then whoever controls the pointer chooses which policy's
settlements execute — a cross-policy control coupling). There is no third shape: a
single `onlyPaymaster` slot cannot authorise two paymasters.

**Invariant (I-TOP).** Every `settle()` call executes against exactly one paymaster, and
that paymaster is the unit the reservation was created against.

**Formal reasoning.** `settle()` reads one stored address and requires `msg.sender` to
equal it. With P paymasters, at most one can satisfy the check at a time. Per-policy
`res_p` makes the stored paymaster `pm_p` by construction; the invariant holds
trivially. Any "shared reservation with a paymaster set" design replaces the single
slot with a set — which is a new contract, not the shipped one, and its set-maintenance
is itself a pointer-protection problem (Withdrawal §5).

**Falsification test.** Deploy one reservation contract, two paymasters; attempt
`settle()` from the second paymaster → must revert. Deploy per-policy `res_p`/`res_q`;
settle from each → both succeed against their own units only.

**Residual risk.** None for the topology. The per-policy deployment must be wired
correctly (funding-time `pointerAgreement_p()` check, Withdrawal §4).

## 2. Every reservation target validated — including the reservation contract itself

### 2.1 B-11: `_isAllowedTarget` hard-excludes the reservation contract AND the defender

**Attack sequence (intra-bundle release + withdrawal, pre-C-7 gap).** Under A-P the
reservation contract was not in `_isAllowedTarget`'s exclusion set. A user operation
could target `res_p` itself inside a UserOp: in bundle `n`, op 1 releases a reservation
(freeing float), op 2 — validated against the pre-release state — withdraws or spends
against the freed amount, and op 1's release is then... the ordering inside
`handleOps` (two-loop: all validations, then all executions) means op 2's validation
read state that op 1's execution later changed. The reservation's accounting and the
paymaster's validation disagreed within one bundle.

**Invariant (I-ALLOW).** No UserOp validated by `pm_p` may target `res_p`, `def_p`,
`stream_p`, the registry's fund-moving functions, or `pm_p` itself. Validation reads
only state that the operation itself cannot change before inclusion.

**Formal reasoning.** `_isAllowedTarget(target)` is evaluated in validation (view-only,
no state change) against a hard exclusion list. The exclusion is checked before any
other validation logic, so a disallowed target fails closed at validation regardless of
any other state. The list is per-policy (it names `res_p`, `def_p`, `stream_p` of unit
`U_p`), so a policy's exclusion set cannot be confused with another policy's contracts.

**Falsification test.** Submit a UserOp targeting `res_p` (call `release()` directly),
one targeting `def_p` (`setGlobalSpendCap`), one targeting `stream_p`, one targeting
`pm_p` — each must revert at validation (`AA` validation failure, no inclusion). Submit
a UserOp targeting an allowed contract — must validate normally. Regression: the same
test against the legacy shared paymaster (all policies incl. legacy) — the exclusion
applies there too (B-11 is a code fix, not a topology fix).

**Residual risk.** The exclusion list is code; a future allowed-target addition must be
reviewed against I-ALLOW. The list is frozen while funded (P-FREEZE-B, Withdrawal §6).

### 2.2 B-R1b: registry paymaster-set check

**Attack sequence.** The registry maps policy `p` → paymaster. If the registry's
paymaster set for `p` ever contained an address other than `pm_p` (misconfiguration or
a stale row), `res_p.settle()` (which checks the caller against the registry's set)
could be invoked by a foreign paymaster, settling `p`'s reservations against another
unit's accounting.

**Invariant (I-R1b).** `res_p` settles only for `pm_p`; the registry's paymaster set for
row `p` is exactly `{ pm_p }`.

**Formal reasoning.** `res_p` stores `paymaster = pm_p` immutably at deployment and
`settle()` requires `msg.sender == paymaster`. The registry check is defence in depth:
the registry's `authorizedSpenders`/paymaster-set for row `p` is asserted equal to
`{ pm_p }` at funding (B-FUND) and re-asserted by the monitor. Either check alone closes
the attack; both are specified so that a bug in one does not reopen it.

**Falsification test.** Attempt `settle()` on `res_p` from any address other than `pm_p`
→ must revert. Corrupt the registry row (test double) to add a second paymaster →
funding-time check must revert; validation must fail closed.

**Residual risk.** The registry row is admin-writable; the freeze (Withdrawal §6) and
the timelock (Withdrawal §4) bound who can change it and when.

### 2.3 B-R1c: funding-time `_isAllowedTarget` check

**Attack sequence.** A unit is funded before its exclusion list is verified; the first
UserOp targets `res_p` and exploits the §2.1 gap before anyone notices the list is
wrong.

**Invariant (I-R1c).** No unit can be funded (`depositToEntryPoint` succeeds) unless
`_isAllowedTarget` excludes `res_p`, `def_p`, and `stream_p` — verified by calling the
paymaster's view (or by asserting the deployed bytecode's exclusion set) at funding time.

**Formal reasoning.** Funding is the last manual gate before money is at risk. A
funding-time revert is fail-closed and costs nothing; a post-funding discovery costs a
timelocked drain. The check is a view call plus a constant comparison — no gas or
liveness cost to operations.

**Falsification test.** Deploy a unit with a tampered exclusion list (test double) →
`depositToEntryPoint` must revert. Deploy a correct unit → funding succeeds.

**Residual risk.** A view-call check verifies the current code, not future upgrades;
upgrades are out of scope (no upgradeable proxies in this design).

## 3. Release / inclusion races

### 3.1 M1 — `Reserved`-only validation

**Attack sequence.** A UserOp is validated without a live reservation. Between validation
and inclusion, other operations settle and consume the float; the unreserved operation
is included against a float that no longer covers it, and its `postOp` reverts (or worse,
settles against another policy's float under A-P).

**Invariant (I-M1).** Every UserOp validated by `pm_p` holds a live `Reserved`
reservation for its worst-case cost `w_i ≤ W′` at validation time, and the reservation
remains live until settlement, release, or expiry.

**Formal reasoning.** Validation requires `reservationStatus == Reserved` for the
operation's reservation id (check 10b, `_requireReservationIfMandatory`). The
reservation is created by `reserve()` in a prior transaction (chain-ordered), so
admissions serialise through `reserve()`: two operations cannot both claim the same
float, because the second `reserve()` reads the first's updated `R_p`. The
validation→inclusion window is bounded by the reservation TTL; expiry inside the window
is handled by §4 (recovery).

**Falsification test.** Submit a UserOp with no reservation, with a `Released`
reservation, with an `Expired` reservation, and with a reservation for a smaller amount
than `w_i` — each must fail validation. Submit with a live `Reserved` reservation for
`≥ w_i` — must validate.

**Residual risk.** The TTL bounds the window but does not eliminate it: a reservation
expiring between validation and inclusion causes the operation to fail at inclusion
(availability, not solvency — the operation simply does not execute).

### 3.2 Intra-bundle release + withdrawal (closed for B)

**Attack sequence (the 8.5.2 review's finding 2, second half).** In one bundle: op A
releases reservation `r` (freeing `amount` of float); op B, validated before A's
execution, withdraws `amount` from the float via `withdrawFromEntryPoint` (or spends
it). Under A-P this was closed only for post-C-7 policies; pre-C-7 policies had the
legacy intra-bundle gap.

**Invariant (I-BUNDLE).** Within a bundle, no operation can withdraw or spend float
freed by another operation's release in the same bundle.

**Formal reasoning (three independent closures, any one suffices; all three are
specified).** (i) B-11 (§2.1): no UserOp can target `res_p`, so no UserOp can release
a reservation inside a bundle at all — releases happen only in separate transactions.
(ii) The combined withdrawal gate (Accounting §5) reads `F_p − R_p` live at execution
time; a release in the same bundle has not yet executed when op B's withdrawal is
validated, and at execution time the withdrawal gate re-reads `R_p` — if A's release
has executed, `R_p` is lower, but the withdrawal is itself a UserOp whose target is
`pm_p`, excluded by B-11. Withdrawals go through the owner/timelock path, not through
UserOps. (iii) Per-policy blast radius: even if a release/withdrawal race were
constructed, it moves only `U_p`'s funds.

**Falsification test.** Attempt a bundle containing a release-targeting UserOp and a
withdrawal-targeting UserOp → both must fail validation (B-11). Attempt a
`withdrawFromEntryPoint` from a non-owner address → must revert. Attempt the same race
across two policies (`res_p` release + `pm_q` withdrawal) → `q`'s state must be
unchanged (Theorem B-2).

**Residual risk.** The closure depends on B-11 being in the shipped code and on
withdrawals never being reachable from a UserOp. The re-audit must verify both
(call-graph check).

## 4. Recovery from expired and failed operations

| Case | Behaviour | Invariant |
|---|---|---|
| Reservation expires (TTL) before inclusion | `reserve()` amount returns to the free float: `R_p` decreases on expiry (lazy expiry at next interaction, or `markFailed()`); the UserOp fails at inclusion (availability) | `Ψ_p` increases on expiry (Accounting §2 table) |
| Operation fails at inclusion (AA revert) | Reservation is `markFailed()`: `R_p` decreases, no deposit charge beyond the failed-op gas already accounted in the prefund | `R_p` never strands a failed operation's reservation |
| Operation settles successfully | `settle(w)`: `R_p -= w`, escrow debited `w` | `F_p − R_p` preserved (Accounting §2) |
| Operation's `postOp` reverts | Reservation is released by the revert path (`markFailed()` on the reverted frame); the deposit charge `≤ W′` lands on `F_p` (visible via B-DRAIN, Defender §4) | Revert charge bounded by `W′` and attributed to `p` (Theorem B-3) |
| Reservation released by user | `release()`: `R_p -= amount`; only the reservation owner (or the paymaster) may release | No third party can free another user's reservation to grief them (release is not a grief vector: freeing float helps others) |

**Falsification test.** For each row: drive the case through real `handleOps` and assert
the stated `R_p`/`F_p`/`E_p` transition. In particular: expire a reservation and assert
a subsequent `reserve()` for the same amount succeeds (no stranded `R_p`).

**Residual risk.** Lazy expiry means `R_p` can overstate live reservations between
expiry and the next interaction — a transient, conservative overstatement (it blocks
admissions, it never over-admits). The monitor alerts on aged `R_p` if it persists.

## 5. `reserve()` gas

Measured (S1/S3, A-P): `reserve()` ≈ 365,409 gas analytic, ~371–378k with the float-gate
reads, vs the 400,000 bound. The B float gate reads live `D_p` + local `R_p` (warm
reads, ~2.6k). The bound is retained at 400,000. Full analysis: Gas Analysis §5.
Test 14B (G-8-B suite) must measure `reserve()` on the B unit; if it exceeds 400,000,
the bound — not the design — must be revised upward and the validation floor
recomputed.

## 6. Lock exhaustion — bounded per-user and per-policy limits

### 6.1 The attack (B.1 grief, restated for B)

**Attack sequence.** One user creates 9 worst-case reservations (`9 × W′ ≈ 0.0118`
ether) against `U_p`. Under A-P this locked the shared float and blocked ALL users of
ALL policies for up to 1 hour at zero cost to the attacker. Under B the attacker's
reservations lock only `U_p`'s float.

### 6.2 Theorem B-12 — the grief cannot block at target float

**Statement.** At target float `H_p = (10U+1)·W′`, after any one user's 9 worst-case
reservations, any other user can still `reserve()` a worst-case operation.

**Proof.** After 9 reservations, `R_p = 9W′` (worst case). Remaining float:
`F_p − R_p = (10U+1)W′ − 9W′ = (10U−8)W′`. For `U = 3`: `22W′ ≈ 0.0287` ether.
A new worst-case reservation requires `W′`. `22W′ ≥ W′`. ∎ The general form: the
float covers `U` users' 10-reservation loads plus one more worst-case operation.

**Invariant (I-LOCK).** `F_p − R_p ≥ W′` whenever the policy is at or above its float
target and at most `U` users hold reservations.

### 6.3 The limits (B-LOCK)

| Limit | Value | Enforcement |
|---|---|---|
| Per (policy, user) live reservations | ≤ 10 | `reserve()` reverts on the 11th live reservation for that user |
| Per-policy concurrent users `U` | Recorded per policy (default 3) | Funding parameter; monitor alerts when live reservations imply `u > u_p` |
| Float target | `H_p = (10U+1)·W′` | Funding gate (B-FUND); monitor gauge |
| Reservation TTL | ≤ 1 h (existing) | Expiry clears the lock without action |

### 6.4 Below target float (the residual grief)

At `H_MIN_FLOAT_p = 10 × W′` (the minimum floor), one user with 10 worst-case
reservations CAN block same-policy users (S1 §11.1: `F_p − R_p = 0.01309 − 0.01309
= 0 < W′`). This is **accepted as a bounded, priced, monitor-visible intra-policy
event**, not a design failure: (i) it affects one policy only (Theorem B-2);
(ii) it clears on expiry (≤ 1 h) or release; (iii) the monitor alerts on float
below target before the block occurs; (iv) the attacker's reservations are themselves
bounded (10 per user) and each reservation is a real commitment of float, not a free
grief — the attacker locks their own policy's float, not anyone else's.

**Falsification test.** Fund `U_p` to exactly `H_MIN_FLOAT_p`; one user reserves 10 ×
`W′`; a second user's `reserve(W′)` must revert (demonstrating the bound is tight).
Fund `U_p` to `H_p = (10U+1)·W′`; repeat; the second user's `reserve(W′)` must
succeed (Theorem B-12). Cross-policy control: `U_q`'s `reserve()` must succeed in
both cases.

**Residual risk.** A policy funded below target but above minimum is vulnerable to the
intra-policy block. The funding gate (B-FUND) rejects funding below the minimum; the
target is a monitor alert, not a gate — a deployment that funds to the minimum and
never tops up accepts this residual explicitly (record it in the deployment record).
