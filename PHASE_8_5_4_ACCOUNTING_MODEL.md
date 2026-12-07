# Phase 8.5.4 — Accounting Model (Exact State Variables & Equations)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2.1–2.5, 3.1–3.6),
Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md`, `/tmp/854-drafts/S2_CONFIGURE_PART1.md`),
Sergeant 3 (`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md` §§1–5,
`/tmp/854-drafts/S3_THEOREM_B2.md` §§3–5).
**Notation.** All money quantities are in wei (1 ether = 10¹⁸ wei) unless a gas
quantity is named. `p` indexes a policy (one paymaster `pm_p`, one deposit `D_p`,
one float `F_p`). `feeCeiling_p` is the per-policy fee ceiling (default 1 gwei).

---

## 1. The float invariant (D-1, restated in exact form)

**D-1 (exact).** For every policy `p` at every time:

```
F_p = D_p − E_p ≥ 0
```

where `D_p = entryPoint.balanceOf(pm_p)` (the EntryPoint's deposit ledger for the
paymaster) and `E_p` is the paymaster's escrow ledger (the amount the paymaster
believes it owes to the EntryPoint for settled ops). D-1 is the single money
invariant every mechanism in this package protects. It is a *solvency* invariant:
the paymaster never owes more than it holds. It says nothing about liveness.

**Why the exact form matters.** The 8.5.1-D audit found the design's D-1 false in
its loose form: a reverted `postOp` charges the deposit with zero escrow debit
(so `E_p` undercounts the deposit's outflow), and a 10% unused-gas penalty is
charged to the deposit without any escrow record. The exact form is maintained by
B-DRAIN v2 (§2), which reconstructs the true charge in `postOp` and records it in
`X_p` — the deposit's outflow is then accounted even when the escrow ledger is not
debited. **D-1 in exact form is: `F_p = D_p − E_p − SHORT_p ≥ 0` where `SHORT_p`
is the recorded reverted-`postOp` charge since last reset** — i.e. the float the
design protects is the float AFTER accounting for reverted charges. The loose form
(`D_p − E_p ≥ 0`) is a consequence, not the invariant.

---

## 2. State variables

### 2.1 Per-policy configuration (B-CONFIGURE v2 — exact field-level schema)

| Field | Type / unit | Bounds | Source |
|---|---|---|---|
| `policy.maxSpendPerTx` (`WORST_p`) | uint256, wei | **> 0** (funding requires it; `updatePolicy` cannot set 0 while funded) | Proven from validation check 8 (`GasPassPaymaster.sol:1618-1619`) |
| `policy.feeCeiling` | uint256, wei/gas | > 0, default 1 gwei | NEW per-policy field (B-CONFIGURE v2) — **storage location NOT PROVEN**: no field in `SponsorshipPolicy` (or any contract) stores a per-policy fee ceiling (verified by re-reading `SponsorshipPolicy.sol:60-90`); it is specified as a new parameter recorded in the deployment record and snapshotted in `D_ref`, with its storage location (new registry/policy-adjacent field, or a Configure-side record the funding gate reads) left as an implementation decision |
| `policy.maxUsers` (`U_p`) | uint256, count | ≥ 1 | Policy struct |
| `policy.window` (`W_p`) | uint256, seconds | 600 ≤ W ≤ 86400, W % 60 == 0 | Y-10 setter bounds |
| `policy.cap` (`C_p`) | uint256, wei | `C_p ≥ W′_p` (degenerate floor, wei-denominated); `C_p = D0_p − H_p` (minus `δ_race` when B-CAP-RESERVE absent) | B-CONFIGURE v2 §5 |
| `policy.threshold` (`T_p`) | uint256, wei | `T_p = ⌊4C_p/(5W_p)⌋` | B-CONFIGURE v2 §5 |
| `policy.sponsor` | address | Non-zero; changeable only while `D_p == 0` | P-FREEZE-B gate |
| `policy.paymaster` | address | Non-zero; changeable only while `D_p == 0` | P-FREEZE-B gate |
| `policy.requiresReservation` | bool | true→false forbidden while funded; false→true permitted | P-FREEZE-B gate (the flag lives in the policy struct via `updatePolicy` — there is NO `setRequiresReservation` setter) |
| `policy.allowedPolicies` | mapping | Default DENY (8.5.1 fix) | Paymaster allowlist |

**Derived quantities (recomputed from measured FRAME — GAS_METHODOLOGY.md §3):**

```
W′_p      = WORST_p + ADDON_GAS × feeCeiling_p        (ADDON_GAS = 90,600, PROVISIONAL)
H_p       = (10·U_p + 1) · W′_p                       (R1: 0.0406286 ether ≈ 0.04063)
H_MIN     = 0.013106 ether                            (absolute admission floor — one role only)
H_halt_p  = H_p − maxSpendPerTx_p                     (R1: 0.03941 ether)
C_p       = D0_p − H_p                                (minus δ_race when B-CAP-RESERVE absent)
T_p       = ⌊4·C_p / (5·W_p)⌋
```

**Rounding and overflow.** All divisions are floor divisions on uint256. `H_p`
is computed as `(10·U_p + 1)·W′_p` in uint256 with an overflow check (N-OVF-1/2:
`U_p` and `W′_p` are bounded so the product cannot overflow uint256 at any
realistic funding; the check is explicit, not assumed). `T_p` uses floor division;
the floor loses at most 1 wei per computation, which is absorbed by the 0.8 factor
in the trip threshold (the threshold is `4/5` of the cap rate, so a 1-wei rounding
error is 18 orders of magnitude below the margin).

### 2.2 Per-policy money state (B-DRAIN v2 + GATE-HOT + B-FUND v2)

| Variable | Meaning | Updated by |
|---|---|---|
| `D_p` | EntryPoint deposit (`entryPoint.balanceOf(pm_p)`) — the live quantity | EntryPoint (deposits, charges, withdrawals); read live, never cached |
| `E_p` | Paymaster escrow ledger: `D0_p + N_p − X_p` | `N_p`: paymaster-mediated deposits; `X_p`: paymaster-mediated settled charges |
| `D0_p` | Deposit at funding (baseline) | Funding flow; `rebaselineDeposit()` (B-FUND v2, timelock, after `R_p == 0`) |
| `N_p` | Cumulative paymaster-mediated deposits | Funding flow only (direct `depositTo` does NOT increment `N_p` — Y-3) |
| `X_p` | Cumulative paymaster-mediated settled charges | `postOp` (exact-charge reconstruction, §2.3) |
| `SHORT_p` | Cumulative reverted-`postOp` charge since last reset | `postOp` (exact-charge reconstruction, §2.3); cleared by `resetCap()` (timelock, monitor-visible) |
| `F_p` | Float: `D_p − E_p` (live, derived) | Never stored; always computed from live `D_p` and stored `E_p` |
| `R_p` | Live reservations (sum of `reservedAmount` over live reservations) | `reserve()` / `release()` / `markFailed()` / `releaseExpired()` (single-release, Y-5) |
| `St_p` | EntryPoint stake (`entryPoint.getDepositInfo(pm_p).stake`) | EntryPoint staking; `withdrawStake` (gated) |
| `B_p` | Native balance held by the paymaster | `receive()`; `withdrawNative` (gated) |
| `maskedAtMost_p` | Cumulative direct-deposit amount absorbed by re-baselining | `rebaselineDeposit()` (B-FUND v2) |

**Y-3 (IN/OUT definitions, fixed).** IN counts only paymaster-mediated deposits;
OUT counts only paymaster-mediated debits; `creditEscrowFromFloat` moves neither
(it is an internal reclassification); `withdrawStake`/`withdrawNative` move neither
(they move stake/native, not deposit/escrow). Any accounting that counts a direct
`depositTo` as IN, or a stake withdrawal as OUT, is wrong and will produce a
vacuous or false invariant — this is exactly how B-DRAIN v1 became vacuous.

### 2.3 B-DRAIN v2 — exact-charge reconstruction

**The two independently measured quantities.** `E_p` is computed from paymaster
counters (`D0_p + N_p − X_p`); `A_p` is the live `entryPoint.balanceOf(pm_p)`. They
are measured by DIFFERENT mechanisms (paymaster storage vs EntryPoint storage), so
their difference is a real measurement, not an identity. The 8.5.3-B vacuity
(`SHORT_p ≡ max(0, X − X) ≡ 0`) arose because v1 computed both sides from the same
counter. v2 cannot be vacuous in that way: `A_p` is read from the EntryPoint, which
the paymaster cannot rewrite.

**Validation-time observation (view, read-only).**

```
SHORT_obs = E_p − A_p − prefund_current
```

`prefund_current` is the current op's prefund (subtracted so the check is exact —
the prefund was already debited from `A_p` before validation, so without the
subtraction the check would count it as drain). The validation check is:

```
SHORT_obs > H_halt_p   →  revert DrainHalt
```

**PostOp exact-charge reconstruction (non-view, writes).** In `postOp`, the true
charge is reconstructed as:

```
charge_true = preCost + F_preamble + T + penalty
```

where `preCost` is the pre-`postOp` gas cost, `F_preamble` = 1,261 gas (measured
1,257–1,261 — the `_postExecution` entry overhead before the try), `T` is the
`postOp` execution gas, and `penalty` is the 10% unused-gas penalty
(`penalty = (unused_execution_gas × 10%)`, validated by the penalty identity
GAS_METHODOLOGY.md §4 — the identity closes exactly 0 on all 7 variants when
`F_preamble` is used). The reconstructed charge is recorded in `X_p` (settled) or
`SHORT_p` (reverted). Per-op error ≤ ~11,000 gas, all toward masking (never creep):
`CALL_OVERHEAD` ≈ 1,000 ± 500 (ESTIMATED), `EP_OVERHEAD` ≤ 5,000 (ESTIMATED).

**Why the `postOp` parameter cannot be used.** The `postOp` parameter is
PRE-penalty: using it raw as the settled-charge counter undercounts by ~381k
gas/op (control: parameter 344,431 vs true charge 725,345). Any design that records
the `postOp` parameter as the charge is wrong by ~381k gas per op.

### 2.4 B-DRAIN v2 — proof sketch (unit level)

**Claim.** `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p`, where `SHORT*` is the true
cumulative reverted-`postOp` charge since last reset.

**Proof.** (1) At every validation, the check enforces `X_rev + P_i − ε_i ≤
H_halt`, where `X_rev` is the recorded reverted charge, `P_i` is the sum of
outstanding prefunds of earlier ops in the bundle, and `ε_i` is the masking error
(≤ ~11,000 gas per settled op, bounded by `μ·C_p` over the whole cap — see §2.5).
(2) The last validation in a bundle therefore bounds `X_rev + P_N ≤ H_halt +
μ·C_p`. (3) The executions after that validation add at most one further prefund
(`prefund_N ≤ maxSpendPerTx`), because every execution's charge is bounded by its
prefund (EntryPoint: charge ≤ prefund). (4) The prefunds that fund the blind window
are the SAME prefunds the check already counted — there is no second, uncounted
source of drain. ∎

**No-false-halt.** The margin between `H_halt` and the float target is 0.00403
ether (R1). A false halt requires the masking error to exceed the margin; the
masking error is bounded by `μ·C_p` with `μ` ≈ 0.020 worst-case (≈ 0.001 refined)
— at R1 (`C_p` ≈ 0.0122 ether), `μ·C_p` ≈ 0.00024 ether, 17× below the margin.
The no-false-halt property therefore holds with a 17× margin at R1, conditional on
P-DRAIN-1/2/4 (§2.5).

### 2.5 B-DRAIN v2 — preconditions and degradation

| Precondition | Content | If dropped |
|---|---|---|
| P-DRAIN-1 | D-1 in exact form (§1) | The bound survives; the no-false-halt property degrades (the margin computation assumes exact D-1) |
| P-DRAIN-2 | On-chain `#authorised(p) ≤ U_p` in `authorizeUser` (NEW code) | The bound survives (the check counts prefunds, not users); the no-false-halt margin degrades (more users → more outstanding prefunds → larger `P_i`) |
| P-DRAIN-3 | `maxSpendPerTx ≠ 0` and `updatePolicy` cannot raise it while funded | The bound FAILS (a zero cap makes `H_halt = H_p` and the per-op bound vacuous; a raised cap makes `H_p` stale) |
| P-DRAIN-4 | `H_p > 10·U_p·maxSpendPerTx` at funding | The bound survives; the no-false-halt property degrades |
| P-DRAIN-5 | Context always non-empty | The check cannot read `X_p`/`SHORT_p` from an empty context; validation must revert (fail-closed) if the context is empty |

### 2.6 B-STALE v2 — liveness state

| Variable | Meaning | Updated by |
|---|---|---|
| `lastHeartbeatAt_pm` | Block number of the last accepted heartbeat, mirrored to the paymaster | `noteHeartbeat` (MONITOR_ROLE only, via defender) |
| `observedBlockNumber` | Block number the monitor claims to have observed | Heartbeat submission (must satisfy `block.number − observed ≤ 10`) |
| `T_stale_p` | Timeout: `κ·W_p`, κ = 1/8 default | Configuration (frozen while funded) |

**Validation check (view).** `block.number − lastHeartbeatAt_pm > T_stale_p →
revert StaleMonitor`. **Separation.** `evaluateAndTrip()` is permissionless and
evaluates the live spend rate; it writes NOTHING to `lastHeartbeatAt_pm`. The
heartbeat is the ONLY writer. **Self-healing.** A fresh heartbeat clears the halt
with no timelock. **Bound.** Slow-drain loss before the halt `< 0.8·κ·C_p`
(κ = 1/8 → ≈ 0.10·`C_p`). Maximum loss during ANY monitor outage =
`C_p + H_p + μ·C_p`, independent of `T_stale`.

### 2.7 Defender state (caps, trip, heartbeat mirror)

| Variable | Meaning |
|---|---|
| `S_p` | Cumulative spend recorded for `p` (via `recordSpend`, paymaster-gated) |
| `A_p` (defender) | Cumulative attempts (via `recordAttempt`) — distinct from the EntryPoint balance `A_p` in §2.2; the collision is a naming hazard in the shipped code and must be resolved by renaming in the implementation |
| `C_p` | Hard cap (see §2.1) |
| `T_p` | Trip threshold (see §2.1) |
| `tripped_p` | Circuit-breaker state (set by `evaluateAndTrip`, cleared by admin `resetCircuitBreaker`) |
| `lastHeartbeatAt_def` | Defender-side heartbeat (source of truth for the mirror) |

**Note on naming.** The shipped code uses `A_p` for the defender's attempt counter
and this document uses `A_p` for the EntryPoint balance. The implementation must
rename one of them; the design does not prescribe which, but the rename must be
applied consistently across all seven mechanisms' specifications before
implementation.

---

## 3. B-CONFIGURE v2 — funding and configuration equations

### 3.1 Funding gate (the `D_ref` snapshot)

At funding, the funding function records a snapshot `D_ref_p = D_p` (the deposit
at funding) and enforces parameter equality: the defender parameters supplied by
the Configure script (env cap, env threshold) must equal the derived `C_p` and
`T_p` computed from the policy's own `maxSpendPerTx`, `U_p`, `W_p`, and
`feeCeiling_p`. If they differ, funding reverts. This closes the B-CONFIGURE
finding that funding never checked defender params (a script-level error could
fund a unit with a cap of `D0` or a threshold of `cap/window`).

**Bootstrap mode.** A policy that is inactive AND unallowlisted is in bootstrap
mode: it may be configured freely (no freeze applies — there is no money to
protect). The transition out of bootstrap (activation + allowlisting + funding) is
the point at which the freeze engages and the funding gate runs. There is no path
from funded back to bootstrap except the drain procedure (GATE-HOT §4.5), which
requires the timelock, a pause, and `R_p == 0`.

### 3.2 Reset semantics (resetCap)

- **First reset** (`D_ref == 0`): still requires `R_p == 0`. The exemption is for
  the deposit baseline only, not for live reservations.
- **Later resets:** pause → wait `R_p == 0` → `resetCap()` → unpause. The pause
  prevents new reservations while the reset is in flight.
- **Y-4.** A reset forgives accumulated `SHORT_p` (the reverted-charge counter is
  zeroed). This is monitor-visible: the reset emits an event recording the forgiven
  amount, and the monitor must alert on it. A reset is not a silent erasure of
  drain history.

### 3.3 The B-CAP-RESERVE dependency (simple cap form)

The simple cap form `C_p = D0_p − H_p` is CONDITIONAL on four conditions:
(a) a complete decrement set (every path that reduces the cap is enumerated);
(b) a reserve-time cap admission check (a reservation that would exceed the cap
reverts at `reserve()` time, not at settlement);
(c) the D-1 form in §1 (exact, not loose);
(d) the own-`w_i` double-count resolution (a reservation's own weight must not be
counted twice in the cap check).
If any condition fails, the `δ_race` fallback applies: `C_p = D0_p − H_p − δ_race`,
where `δ_race_p := (10·U_p − 1) × W′_p` (the reconstruction's §2.2 form — strictly
more conservative than the 8.5.3 Defender §8 form `(10·U_p − 1) × WORST_p`, since
`W′_p > WORST_p` by construction; the change is flagged, not hidden — see
SETTER_INVENTORY.md §9, D-C3). The fallback is conservative and always safe; the simple
form is an optimisation that requires proof of (a)–(d).

### 3.4 Ownership transfer (T1–T5)

1. Current owner proposes a new owner (`transferOwnership`).
2. The new owner accepts (`acceptOwnership`) — acceptance must be by the timelock
   (the timelock is the only acceptable owner of a funded unit).
3. While funded (`D_p > 0 OR R_p > 0`), both steps revert (P-FREEZE-B).
4. `renounceOwnership` reverts while funded (it would brick the unit — no owner
   could ever unpause or drain it).
5. The timelock address itself is immutable once set (no setter exists for it in
   the shipped code; none may be added without a freeze analysis).

---

## 4. GATE-HOT — the one consistent withdrawal gate

### 4.1 The gate

**Precondition (0).** `F_p − R_p ≥ H_p` (the float, net of live reservations, must
cover the target before ANY value-out move).

**Float-reducing moves** (withdrawFromEntryPoint, creditEscrowFromFloat,
withdrawNative — any move that reduces `F_p`):
```
(1)  amount ≤ F_p − R_p − H_p
```
Post-move, `F′_p − R_p ≥ H_p` by (1) directly.

**Escrow-reducing moves** (withdrawEscrow — any move that reduces `E_p`):
```
(2)  amount ≤ E_p − R_p   AND   amount ≤ D_p − R_p − H_p
```
The second conjunct is the deposit-side invariant the 8.5.3 gate omitted: it
preserves `D′_p − R_p ≥ H_p` (the deposit, net of reservations, still covers the
target after the move).

**Why one floor.** The 8.5.3 design had two floors (`H_p` and `H_MIN`) and a gate
`min(F−R, D−R−H)` that preserved the wrong quantity. GATE-HOT has one floor `H_p`
for all float-reducing moves. `H_MIN` retains exactly one role: absolute admission
floor (a unit whose `D0_p < H_MIN` cannot be funded at all — it could never hold a
meaningful float). The `H_MIN` gate is discarded (BX-12/Y-2 resolved: below-target
credit is never useful and breaks the T-16 bound).

### 4.2 Invariants I-W1–I-W8

| # | Invariant |
|---|---|
| I-W1 | `F_p − R_p ≥ H_p` is preserved by every value-out move (gate (0)+(1)) |
| I-W2 | `D_p − R_p ≥ H_p` is preserved by every escrow-reducing move (gate (2)) |
| I-W3 | `F_p ≥ 0` at all times (D-1, §1) |
| I-W4 | `E_p ≤ D_p` at all times (escrow never exceeds deposit) |
| I-W5 | **Custody:** every value-out recipient is `sponsor(p)` (derived live from `registry.getPolicy(p).sponsor`); NO `to` parameter exists on any value-out function |
| I-W6 | `R_p ≤ E_p ≤ D_p` (reservations are bounded by escrow, escrow by deposit) |
| I-W7 | A reverted `postOp` releases NOTHING in its own transaction (Y-5, first half) |
| I-W8 | `markFailed` / `release` / `releaseExpired` releases the FULL `reservedAmount` exactly once (Y-5, second half) |

### 4.3 The six gated value-out functions

| Function | Gate | Custody |
|---|---|---|
| `withdrawFromEntryPoint(p, amount)` | (0)+(1) | `sponsor(p)` |
| `withdrawEscrow(p, amount)` | (0)+(2) | `sponsor(p)` |
| `withdrawStake(p, amount)` | (0)+(1) on the stake-adjusted float; stake withdrawal must not reduce `F_p` below `H_p` | `sponsor(p)` |
| `withdrawNative(p, amount)` | (0)+(1) on the native-adjusted float | `sponsor(p)` |
| `creditEscrowFromFloat(p, amount)` | (0)+(1) (internal reclassification, moves neither IN nor OUT per Y-3) | N/A (internal) |
| `drainToSponsor(p)` | Strictly stronger preconditions (§4.5) — the ONLY bypass of GATE-HOT | `sponsor(p)` |

**Shipped-signature change required.** The shipped `withdrawFromEntryPoint` (and
siblings) take a `to` parameter. That parameter must be REMOVED: the recipient is
derived live from the registry at execution time. A `to` parameter is a theft
primitive (any caller who can pass an arbitrary `to` can drain to themselves) and
cannot be gated around — it must not exist.

### 4.4 Composition of gated moves

Chaining two gated moves cannot exceed what either gate allows. After a
`creditEscrowFromFloat`, `F′ − R ≥ H` (by (1)); a subsequent escrow withdrawal
then requires `amount ≤ E′ − R` and preserves `D′ − R ≥ H` (by (2)). Composition
preserves I-W1–I-W8. (Bypass case B-12 in ATTACK_TRACES.md §3.)

### 4.5 The drain procedure (the only GATE-HOT bypass)

`drainToSponsor(p)` — preconditions, ALL required:
1. Caller is the timelock.
2. The unit is paused.
3. `R_p == 0` (no live reservations).
4. The drain is atomic: `E_p := 0` in the same transaction (B-DRAIN re-baseline to
   zero — the escrow ledger is zeroed so no stale `SHORT_p` survives the drain).
5. The recipient is `sponsor(p)` (custody, I-W5).

The drain is not a bypass of the gate in the sense of an attacker path — it is a
different, narrower door, accessible only to the timelock, only on a paused unit
with no live reservations. A live unit cannot satisfy its preconditions.

### 4.6 What GATE-HOT depends on (companion gates)

- `updatePolicy` D==0 gates: sponsor change, paymaster change, gas-cap increase,
  entitlement re-pointing, and `requiresReservation` true→false all revert while
  `D_p > 0` (P-FREEZE-B, SETTER_INVENTORY.md §5).
- Ownership freeze while funded (P-FREEZE-B §6).
- Validation-time wiring checks: validation reverts if the defender is zero, the
  owner is not the timelock, or the policy is not allowlisted (B-FUND v2, §5.3).
- Y-5 single-release (I-W7/I-W8).

If any companion gate does not ship, the corresponding bypass case (B-8/B-9/B-10/
B-14 in ATTACK_TRACES.md §3) survives as stated. GATE-HOT's bypass proof is void
without them.

---

## 5. B-FUND v2 — direct-deposit accounting

### 5.1 Why rejection and quarantine are impossible

- **Rejection impossible.** EntryPoint v0.7.0 is immutable canonical code.
  `depositTo` is permissionless (`StakeManager.sol:63`). `receive()`:42 forwards
  plain transfers to `depositTo(msg.sender)`. No paymaster-side code can prevent a
  deposit from landing.
- **Quarantine impossible.** A deposit is a single uint256 with no callback, no
  sender tag, and no sub-account. The paymaster cannot distinguish "a direct
  deposit from an attacker" from "a direct deposit from the sponsor" on-chain, and
  cannot hold it in a separate bucket — it lands in `D_p` and is indistinguishable
  from funded money.

### 5.2 Detect + reconcile (adopted)

1. **Detect.** The monitor watches `Deposited` events on the EntryPoint for
   `pm_p`. Any `Deposited` event not from the funding flow (i.e. not emitted by a
   paymaster-mediated deposit) raises an alert.
2. **Pause.** The guardian pauses the unit above a dust threshold (`H_p`/100).
   Below the threshold, the deposit is recorded but the unit is not paused (dust
   deposits cannot mask a meaningful drain — the masking bound is 1:1, §5.4).
3. **Reconcile.** The timelock calls `rebaselineDeposit()` after `R_p == 0`. It
   absorbs the surplus into `D0_p` (so `E_p` is recomputed from the new baseline)
   and records the absorbed amount in `maskedAtMost_p`.
4. **Unpause.** The unit resumes with a clean baseline.

### 5.3 B-FUND as a sponsoring property (restated)

B-FUND is NOT "no miswired unit can be funded" (that is unachievable — anyone can
fund any unit via `depositTo`). B-FUND is: **no miswired unit can SPEND**. The
validation-time fail-closed checks enforce it: validation reverts if the defender
is zero, the owner is not the timelock, the policy is not allowlisted, or the
escrow ledger is inconsistent with the deposit. A direct deposit to a miswired unit
sits in `D_p` unspendable (demonstrated by F-8, TEST_MATRIX.md §5).

### 5.4 Masking bound

Direct-deposit masking is bounded 1:1 and self-funded: to mask `X` of drain, the
masker must deposit `X` of their own funds. Worst case, the early-halt guarantee
degrades to deposit exhaustion (the drain continues until `D_p` is empty, rather
than halting at `H_halt`). The masker cannot recover their `X` (withdrawals go
only to `sponsor(p)` through GATE-HOT). If the masker IS the sponsor, they drained
their own funds. Full closure via a count-based (unmaskable) detector is specified
as P1, blocked on BX-15 + test 16B.

### 5.5 Open question

Whether reverted ops consume attacker quota (i.e. whether a reverted op's prefund
counts against the attacker's reservation/lock). The design does not decide this;
it is recorded as an open question for the implementation phase (it affects the
lock-exhaustion bound, not the money bound).

---

## 6. Reservation accounting (lock-exhaustion bound)

`R_p` is the sum of `reservedAmount` over live reservations. The 8.5.2 final review
showed lock-exhaustion is constructible: 9 worst-case reservations block others'
`reserve()` for up to 1h. The bound in this design: a reservation's lifetime is
bounded by the policy window `W_p`, and `reserve()` reverts when `R_p + amount >
E_p` (the reservation cannot exceed the escrow). The 9-reservation construction is
therefore a bounded availability effect (at most `W_p` of delay for other users),
not a money effect. The complete decrement set (condition (a) of §3.3) must include
every path that reduces `R_p`: `release()`, `markFailed()`, `releaseExpired()`,
settlement debit, and the drain procedure's atomic zeroing.

---

## 7. Cross-policy accounting (Theorem B-2′ §4)

Per-policy money state is independent by construction (one `D_p`, one `E_p`, one
`F_p` per policy). The shared quantities are:

| Shared quantity | Policies affected | Bound |
|---|---|---|
| Registry global total `getTotalSpent()` | All (via `checkGlobalCaps`) | CONDITIONAL on the M-A rewire (CH-1) |
| EntryPoint `deposits` mapping | All (one entry per paymaster) | CLOSED by `msg.sender` keying (CH-5) |
| Stake (per-paymaster, no shared pool) | None shared | PROVEN — no shared stake pool exists |
| Daily spend (rollover) | All (simultaneous reset) | ACKNOWLEDGED, bounded by per-policy daily cap (CH-2) |
| Gas price | All | ACKNOWLEDGED, bounded by `maxSpendPerTx` per op (CH-10) |

**No shared stake pool exists (PROVEN).** Each paymaster stakes independently via
`entryPoint.depositTo` + `addStake`; `withdrawStake` keys on `msg.sender`; there is
no contract in the system that holds stake on behalf of multiple policies. The
8.5.3-B finding "isolation FAIL for stake" refers to the SHIPPED code's missing
custody/gate on `withdrawStake` (a per-policy function that any owner could call
to an arbitrary address), not to a shared pool. GATE-HOT §4.3 closes it.

---

## 8. Equations quick reference

```
D-1 (exact):     F_p = D_p − E_p − SHORT_p ≥ 0
W′_p:            WORST_p + ADDON_GAS × feeCeiling_p          (ADDON_GAS = 90,600, PROVISIONAL)
H_p:             (10·U_p + 1) · W′_p                          (R1: 0.04063 ether)
H_halt_p:        H_p − maxSpendPerTx_p                        (R1: 0.03941 ether)
C_p:             D0_p − H_p  (minus δ_race if B-CAP-RESERVE absent)
T_p:             ⌊4·C_p / (5·W_p)⌋
SHORT_obs:       E_p − A_p − prefund_current
charge_true:     preCost + F_preamble + T + penalty           (F_preamble = 1,261)
DRAIN-BOUND:     SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p     (μ ≈ 0.020 worst, ≈ 0.001 refined)
STALE-BOUND:     loss < 0.8·κ·C_p  (κ = 1/8 → ≈ 0.10·C_p)
GATE-HOT (0):    F_p − R_p ≥ H_p
GATE-HOT (1):    amount ≤ F_p − R_p − H_p                     (float-reducing)
GATE-HOT (2):    amount ≤ E_p − R_p  AND  amount ≤ D_p − R_p − H_p   (escrow-reducing)
B-FUND masking:  masked ≤ deposited (1:1, self-funded)
```
