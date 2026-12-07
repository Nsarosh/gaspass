# Phase 8.5.3 — Withdrawal and Migration Security for Option B

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S2 (Reservation + Withdrawal) draft, S3 §D; 8.5.2 review §§7–8; 8.5.1-D
audit findings 4–5; `GasPassPaymaster.sol`, `GasPassRegistry.sol` (as at HEAD `d1a56ee`).

## 0. Scope

Withdrawals move money out of a unit; migration moves a unit's relationships. Both were
FAIL properties in the 8.5.2 review. Under B both are per-policy: a withdrawal touches
one deposit `D_p`, and a migration touches one unit `U_p`. This document gates every
EntryPoint withdrawal, binds withdrawals to the correct policy and recipient, and defines
a migration mechanism that does not defeat isolation.

Notation: `D_p`, `E_p`, `F_p = D_p − E_p`, `R_p`, `H_p = (10U+1)·W′`,
`H_MIN_FLOAT_p = 10 × W′ = 0.01309` ether, `W′` = 0.001309 ether (Accounting Proof §1).

## 1. The 8.5.2 failures (what is being fixed)

1. **§8 omitted the `withdrawFromEntryPoint` gate entirely** — the live function at
   `GasPassPaymaster.sol:974–980` was ungated in the design (a live hole, not a
   theoretical one).
2. **F-only vs F−R inconsistency** — the design gated some withdrawals on `F_p` alone
   (ignoring live reservations `R_p`) and others on `F_p − R_p`.
3. **Unrestricted withdrawal destination** — nothing bound the recipient to the policy's
   sponsor.
4. **Migration bypass** — the A-P "immutable `escrowPaymaster`" workaround was defeated
   by paymaster migration: migrating the paymaster left the escrow pointer stale, and
   the design had no on-chain mechanism to keep it consistent.
5. **Policy enumeration impossible on-chain** — any design requiring a loop over all
   policies is unimplementable.
6. **No on-chain timelock anchor** — timelocks were a deployment checklist item, not an
   enforced invariant.
7. **Unfrozen Defender setters** — the 8.5.2 freeze inventory missed setters (S3 found
   `setMaxAttemptsPerWindow` and `setPaymasterCaller`).

## 2. The combined withdrawal gate (B-WITHDRAW)

### 2.1 Gate

Every value-out path from `U_p` — `withdrawFromEntryPoint(amount)` and
`creditEscrowFromFloat(amount)` — requires:

```
amount ≤ F_p − R_p        (solvency conjunct)
amount ≤ D_p − R_p − H_p  (float-preservation conjunct)
```

i.e. `amount ≤ min(F_p − R_p, D_p − R_p − H_p)`. Both conjuncts are evaluated on **live**
state at execution time (not cached values).

### 2.2 Attack sequence (F-only gate)

**Attack.** Policy `p` has `F_p = 0.01` ether and live reservations `R_p = 0.009` ether.
An F-only gate permits withdrawing `0.01` ether. The withdrawal executes; `F_p = 0`.
The reserved operations are then validated and included — their `postOp` reverts for
insufficient deposit, or the EntryPoint charges a deposit that no longer exists and the
operations fail. The reservations were honoured by the ledger and dishonoured by the
money. Under A-P the same withdrawal could additionally consume another policy's float.

**Invariant (I-WITHDRAW).** After any withdrawal, `Ψ_p = F_p − R*_p ≥ 0` (Theorem B-1)
AND `F_p − R_p ≥ H_p` (the float target is preserved).

**Formal reasoning.** The first conjunct is exactly the induction step for withdrawals
in the Theorem B-1 proof (Accounting §2): `Ψ_p` falls by `amount` and the gate keeps it
`≥ 0`. The second conjunct preserves the float target: after withdrawal,
`F_p′ − R_p = F_p − R_p − amount ≥ H_p`. A withdrawal that would breach the target
must use the timelocked drain procedure (§3.3), not the hot path. The two conjuncts
are independent: the first is about solvency, the second about liveness. Neither alone
suffices — S1/S2's `F_p − R_p` alone permits draining the float to zero (solvent but
halted); S3's `D_p − R_p − H_p` alone is not solvency-sound under B-LEDGER (it does not
bound `E_p − R_p`). The combined gate is the conjunction; under B-SLIM the two coincide
up to the `H_p` margin (Accounting §8).

**Falsification test.** Fund `U_p` with `R_p > 0` live; attempt withdrawal of
`F_p − R_p + 1 wei` → must revert. Attempt withdrawal of `D_p − R_p − H_p + 1 wei` →
must revert. Withdraw exactly `min(F_p − R_p, D_p − R_p − H_p)` → must succeed and
`F_p − R_p ≥ H_p` must hold after. Attempt the same withdrawal from a non-owner
address → must revert (see §3).

**Residual risk.** The gate reads live `R_p`; a reservation created between the gate
check and execution inside the same transaction cannot exist (single-transaction
atomicity — the gate and the transfer execute atomically). Across transactions, the
gate re-reads live state each time. No TOCTOU window exists inside one transaction.

## 3. Withdrawal destination binding (B-CUSTODY)

### 3.1 `to == sponsor` rule

**Attack sequence (arbitrary-destination theft).** The paymaster owner (or a compromised
owner key) calls `withdrawFromEntryPoint` with `to` set to an attacker address. The
deposit — the policy's sponsor funds — leaves to an arbitrary destination. Under A-P
this could drain the shared deposit (the CRIT-2 impact, narrowed by the allowlist to
"any allowlisted sponsor").

**Invariant (I-CUSTODY).** Every value-out function of `U_p` requires
`to == sponsor(p)`, where `sponsor(p)` is read **live** from the registry at execution
time (not cached at deployment, not passed as a parameter).

**Formal reasoning.** The recipient is not a parameter the caller chooses; it is a
property of the policy, read from the registry row. The withdrawal function takes only
`amount`; the destination is derived. A compromised owner key can still withdraw — but
only to the sponsor, which is the party whose funds they are. The theft primitive
(withdraw to an arbitrary address) does not exist in the interface.

**Falsification test.** Call `withdrawFromEntryPoint(amount)` and assert the funds land
in `sponsor(p)` (read live from the registry), regardless of any `to` parameter (there
is none to pass). Attempt a withdrawal function variant that accepts a `to` parameter
(test double) → must not exist in the shipped interface.

**Residual risk.** The sponsor address itself is registry state; a registry compromise
could re-point the sponsor. That is bounded by the sponsor-change gate (§3.2) and the
timelock (§4).

### 3.2 Sponsor-change gate

**Attack sequence.** `updatePolicy` changes `sponsor(p)` from Alice to Mallory while
`D_p > 0`. Mallory then withdraws `D_p` to herself via the (now legitimate) custody
rule. The custody rule is satisfied and the theft succeeds — the attack moved to the
sponsor field.

**Invariant (I-SPONSOR).** `updatePolicy` changing `sponsor(p)` reverts while `D_p > 0`.
A sponsor change requires the unit to be drained first (through the timelocked drain
procedure, §3.3), so the change can never capture live funds.

**Formal reasoning.** The gate reads live `D_p` at the time of the update. `D_p > 0` is
a single SLOAD; the check is atomic with the update. Draining first reduces `D_p` to
zero, at which point the sponsor change is safe (there is nothing to capture). The
timelocked drain procedure itself sends funds only to the current sponsor (§3.3), so
the sequence "drain to Alice, then change sponsor to Mallory" leaves Mallory with an
empty unit.

**Falsification test.** Fund `U_p`; attempt `updatePolicy` changing the sponsor →
must revert. Drain `U_p` to zero via the timelocked procedure; attempt the sponsor
change → must succeed. Attempt the change while `R_p > 0` but `D_p == 0` (edge: no
funds, live reservations) → must revert (reservations are claims on future funding;
changing the sponsor under live reservations re-points the claims).

**Residual risk.** The gate depends on the registry enforcing it; the registry is
admin-writable. The timelock (§4) bounds who can change registry code, and the monitor
alerts on any sponsor-change event.

### 3.3 Timelocked drain procedure (safe recovery + emergency pause)

**Procedure (B-DRAIN-PROC).** To drain a unit (migration, sponsor change, or
decommission):
1. Pause `U_p` (emergency pause, §3.4) — new validations halt; in-flight operations
   settle or expire.
2. Wait for `R_p == 0` (all reservations settled, released, or expired; TTL ≤ 1 h
   bounds the wait).
3. Queue a timelock operation: `withdrawFromEntryPoint(D_p)` to `sponsor(p)` (the
   custody rule applies; the timelock is the caller, the sponsor is the recipient).
4. After the 24 h delay, execute; assert `D_p == 0` after.

**Emergency pause (B-PAUSE).** The paymaster owner (timelock) or a designated guardian
may pause `U_p`. Pause halts validation (`validateUserOp` reverts) and new reservations
(`reserve()` reverts) but does NOT halt settlement of already-validated operations or
the release/expiry of live reservations — a pause must never strand funds. Unpause is
timelock-only (a guardian can pause, only the timelock can unpause — the asymmetry
prevents a compromised guardian from being a liveness weapon in reverse... precisely:
a guardian pause is a fail-closed halt; unpause requires the timelock's delay, so a
malicious pause costs at most the delay to restore, and the pause itself is the safe
direction).

**Falsification test.** Pause `U_p` mid-flight: in-flight operations must settle or
fail cleanly; new validations must revert; `reserve()` must revert; `release()` and
expiry must still work. Run the drain procedure: assert funds land in `sponsor(p)`
and `D_p == 0`; attempt a sponsor change after → must succeed.

**Residual risk.** A pause is a liveness halt by design. The guardian role is a trusted
role; its compromise halts one policy (fail-closed), never drains it. The guardian is
per-policy, so a guardian compromise affects one unit.

## 4. Funding gate (B-FUND) — no miswired unit can be funded

`depositToEntryPoint` (the funding entry point for `U_p`) requires, atomically:
1. `pointerAgreement_p() == true` — all six clauses (§5.1), evaluated live.
2. `pm_p.owner() == timelock` (and `res_p`/`stream_p` owners, `def_p`/registry admin
   == timelock). An EOA-owned unit cannot be funded.
3. `address(def_p) != address(0)` AND `address(def_p).code.length > 0` (B-R4 — a
   deployment with no defender cannot be funded; closes the "defender unwired"
   failure mode at deployment, not as a checklist item).
4. `D_p` after funding `> H_p` (deposit above the float target; the minimum
   `H_MIN_FLOAT_p` is the absolute floor — funding below it reverts).
5. `_isAllowedTarget` excludes `res_p`, `def_p`, `stream_p` (B-R1c).

**Falsification test.** Deploy a unit violating each condition in turn (EOA owner,
zero defender, codeless defender, `pointerAgreement_p() == false`, funding below
`H_MIN_FLOAT_p`, tampered exclusion list) → `depositToEntryPoint` must revert in each
case. Deploy a correct unit → funding succeeds.

**Residual risk.** The funding gate verifies the unit at funding time. Subsequent
mutation is bounded by the freeze (§6) and the timelock (§4.1).

### 4.1 Timelock anchoring (on-chain, not a checklist item)

The owner of every contract in `U_p` (and the admin of `def_p` and the registry) MUST
be an OpenZeppelin `TimelockController` with a 24 h `minDelay`, proposer ≠ executor,
and a guardian canceller. The Configure script asserts `pm_p.owner() == timelock`
(Defender §9) and reverts otherwise — an EOA-owned unit is unfundable, not merely
"non-compliant". The single-EOA proposer+executor shape collapses the separation and
is recorded as residual risk O-D3: the deployment record must name distinct proposer
and executor, or record the accepted residual explicitly.

## 5. Migration

### 5.1 `pointerAgreement_p()` — the six clauses

The per-policy agreement predicate (no enumeration — it names only `U_p`'s contracts):

| Clause | Statement |
|---|---|
| (i) | `pm_p.policyId == p` (B-POLICY-ID immutable binding) |
| (ii) | `res_p.paymaster == pm_p` |
| (iii) | `def_p.paymaster == pm_p` (defender's paymaster caller binding) |
| (iv) | `stream_p.registry == registry` and `stream_p.paymaster == pm_p` |
| (v) | `registry.paymaster(p) == pm_p` and `registry.policy(p).sponsor == sponsor(p)` |
| (vi) | `pm_p`'s `authorizedSpenders`/`allowedPolicies` contain exactly `p` (spender authorisation — if no on-chain view exists for (vi), the clause fails closed at validation; O-D2) |

`pointerAgreement_p()` is a view; it is enforced at funding (B-FUND) and re-asserted by
the monitor on a cadence. It is implementable per policy precisely because it never
enumerates policies.

### 5.2 Redeploy-on-migration (B-FULL, preferred)

**Mechanism.** Migration of a policy = deploy a fresh unit `U_p'` (new paymaster,
reservation, defender, stream controller), fund it, then drain `U_p` through the
timelocked procedure (§3.3) and update the registry row to point at `pm_p'`. The old
unit is never re-pointed; it is drained and abandoned. There is no stored pointer that
can go stale, because the pointer lives in the registry row and is updated atomically
with the drain.

**Attack sequence (the A-P bypass, closed).** Under A-P, migrating the paymaster left
the immutable `escrowPaymaster` pointer stale: the escrow ledger still pointed at the
old paymaster, so the new paymaster's operations debited an escrow that no longer
received its deposits. Under B there is no cross-contract escrow pointer: the escrow
ledger lives inside `pm_p` itself, and the registry row is the single pointer. The
migration updates the row only after the new unit passes B-FUND and the old unit is
drained to zero — there is no instant at which the row points at a unit whose deposit
is not the policy's money.

**Invariant (I-MIGRATE).** At every instant, `registry.paymaster(p)` is a unit whose
`pointerAgreement_p()` holds and whose deposit is exactly the policy's funds; during
migration, at most one of the old/new units holds funds (the other is drained to zero
before the row moves).

**Falsification test.** Migrate a funded policy: assert the row points at the new unit
only after the old unit's `D_p == 0`; assert `pointerAgreement_p()` holds for the new
unit before funding; assert operations validated against the old unit after migration
revert (the old unit is drained and paused).

**Residual risk.** The migration is a multi-step manual procedure (deploy → fund →
drain → re-point). A partial migration (row moved before the old unit is drained)
violates I-MIGRATE. The procedure is enforced by the Configure script's migration
mode (which asserts the drain before re-pointing), not by operator discipline alone —
but the assertion lives in the script, not on-chain. A fully on-chain migration would
require the registry to hold the migration state machine; that is recorded as an open
improvement (O-D5), not a blocker, because the script assertion plus the timelock
delay bound the window.

### 5.3 Mutable-but-pinned pointer (fallback, S1)

If redeploy-on-migration is operationally infeasible for a policy, the fallback is a
mutable pointer with pinning gates: the pointer may change only (a) while the unit is
paused, (b) while `D_p == 0` and `R_p == 0`, (c) via a timelock operation, and (d) the
new target must pass `pointerAgreement_p()` before the row moves. The pinning gates
are the same conditions as the redeploy procedure, applied to the pointer instead of
the unit. This fallback is recorded, not recommended: it reintroduces a mutable pointer
whose correctness depends on four gates instead of on the absence of a pointer.

## 6. P-FREEZE-B — the corrected 15-setter freeze table

While `E_p > 0` (the unit is funded), the following setters are FROZEN (revert on call).
The 8.5.2 inventory listed 9 setters; S3 found 2 more (`setMaxAttemptsPerWindow`,
`setPaymasterCaller`) and the corrected inventory is 15. The freeze is per-policy:
freezing `U_p`'s setters does not affect `U_q`.

| # | Setter | Contract | Freeze direction |
|---|---|---|---|
| 1 | `setRegistry` | paymaster | frozen |
| 2 | `setReservation` | paymaster | frozen |
| 3 | `setPaymaster` (any pointer setter) | paymaster / reservation / stream | frozen |
| 4 | `setStreamController` | paymaster | frozen |
| 5 | `setPolicyAllowed(p, …)` | paymaster | frozen for `p != POLICY_ID`; for `p == POLICY_ID`, frozen while `E_p > 0` |
| 6 | `setSpender` | stream controller | frozen BOTH directions while `E_p > 0` (R-SPENDER — S2/S3; S1 dissent: not frozen, validation catches revocation; freeze adopted as strictly more conservative) |
| 7 | `setGlobalSpendCap` | defender | frozen |
| 8 | `setSpendRateThreshold` | defender | frozen |
| 9 | `setSpendRateWindow` | defender | frozen |
| 10 | `setMaxAttemptsPerWindow` | defender | frozen (S3-NEW — missing from the 8.5.2 inventory) |
| 11 | `setPaymasterCaller` | defender | frozen (S3-NEW — missing from the 8.5.2 inventory) |
| 12 | `setLegacyPaymasterDataAllowed(true)` | paymaster | frozen in the `false → true` direction (direction-sensitive freeze; `true → false` is the safe direction and is permitted) |
| 13 | `setDefender` / `setDefenderAddress` | paymaster | frozen |
| 14 | `updatePolicy` (sponsor field) | registry | gated by §3.2 (`D_p == 0`), not blanket-frozen |
| 15 | `setRequiresReservation` (false direction) | paymaster/policy | frozen in the `true → false` direction while funded (D-1 persistence) |

**Unfreeze condition.** A setter unfreezes only when the unit is drained (`E_p == 0`,
`D_p == 0`, `R_p == 0`) AND paused — i.e. the unit is being decommissioned or migrated,
not operated. Unfreezing is itself a timelock operation.

**Falsification test.** Fund `U_p`; call each frozen setter → must revert. Drain and
pause `U_p`; call each setter → must succeed (or revert only for a non-freeze reason).
Call `setLegacyPaymasterDataAllowed(false)` while funded → must succeed (safe direction).
Call `setPolicyAllowed(q, true)` for `q != p` → must revert always (B-POLICY-ID).

**Residual risk.** The freeze is enforced in the contracts; a contract bug that omits a
setter from the freeze check reopens X-23 per policy. The re-audit must enumerate the
shipped setters against this table (15 rows, not 9).
