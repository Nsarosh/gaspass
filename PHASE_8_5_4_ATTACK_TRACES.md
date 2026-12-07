# Phase 8.5.4 — Attack Traces for Every P0 Issue

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2.6, 3.7), Sergeant 3
(`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md` §6; `/tmp/854-drafts/S3_THEOREM_B2.md` §6),
Sergeant 2 (`/tmp/854-drafts/S2_SETTER_INVENTORY.md` §§4–7).
**Convention:** For every proposed fix this document gives the attack sequence, the
invariant, the formal reasoning, the falsification test, and the residual risk.
A trace marked **FAILS (attack)** means the attack does not succeed against the
revised design; a trace marked **SUCCEEDS** means the attack breaks the design and
the finding is open. Nothing here authorises implementation.

## 0. Ground truth the traces rest on

- EntryPoint v0.7.0 `handleOps` validates ALL ops first (loop 1), then executes ALL
  ops (loop 2) (`EntryPoint.sol:174–208`). A failed validation aborts the whole bundle.
- Prefund is debited BEFORE paymaster validation (`_validatePaymasterPrepayment`
  :520–556). Per-op charge ≤ prefund (settled ops charge `actualGasCost`; if
  `actualGasCost > prefund` the inner call reverts `INNER_REVERT_LOW_PREFUND` and the
  charge is exactly `prefund`; `postOp`-reverted ops charge `min(actualGas, prefund)`).
- `validatePaymasterUserOp` is `view` — it cannot write storage. All B-DRAIN v2 /
  B-STALE v2 validation checks are read-only; all maintenance lives in `postOp`
  (non-view) or in funding/withdrawal/reset functions.
- The `postOp` parameter is PRE-penalty: using it raw as the settled-charge counter
  undercounts by ~381k gas/op (control: parameter 344,431 vs true charge 725,345).
- Notation: `H_p` = 0.04063 ether (FRAME-corrected, U=3); `H_halt_p = H_p −
  maxSpendPerTx_p` = 0.03941 ether (R1); `maxSpendPerTx_p` = 0.00122 ether (R1);
  `W′` = 1,310,600 gas; `μ` ≈ 0.020 worst-case masking coefficient (≈ 0.001 refined);
  `C_p` = defender hard cap; `R_p` = live reservations; `F_p` = float
  (`D_p − E_p`); `D_p` = EntryPoint deposit.

---

## 1. P0-1 — B-DRAIN v2 attack traces (BX-1/BX-2/BX-3)

**Invariant (DRAIN-BOUND v2).** At all times, the true cumulative reverted-`postOp`
charge since the last reset satisfies `SHORT* ≤ H_halt_p + maxSpendPerTx_p + μ·C_p`.
With `H_halt_p = H_p − maxSpendPerTx_p`, the bound equals the float target (up to the
masking term): `SHORT* ≤ H_p + μ·C_p`. **Formal reasoning:** the validation check
enforces `X_rev + P_i − ε_i ≤ H_halt_p` at every validation, where `P_i` is the sum
of outstanding prefunds of earlier ops in the bundle; the last validation in a
bundle therefore bounds `X_rev + P_N`, and the post-bundle drain adds at most one
further prefund (`prefund_N`). The prefunds that fund the blind window are the SAME
prefunds the check already counted. Full proof: ACCOUNTING_MODEL.md §2.4.
**Falsification tests:** F-DRAIN-1–F-DRAIN-9 (TEST_MATRIX.md §2).

### A1 — Same-bundle multi-revert (BX-3, the case that killed v1)
- **Attack sequence.** `SHORT* = H_halt` exactly (halt rule is strict `>`, so
  validation still passes). Attacker (authorised user with 10 live reservations)
  submits one bundle with 30 validated ops for `p` (3 users × 10), every `postOp`
  reverting.
- **Trace under v2.** Op 1 validates (`SHORT_obs = X_rev = H_halt`, passes). Op 2
  validates: `SHORT_obs = H_halt + prefund_1 − ε > H_halt` → **validation reverts,
  the ENTIRE bundle aborts, zero executions, zero drain**.
- **Edge case.** If `prefund_1` were tiny, the check passes op 2, op 3, …, but each
  passing validation adds its prefund to `P_i`, and the LAST passing validation still
  bounds `X_rev + P_N ≤ H_halt`; the executions then add at most `prefund_N` more.
  Total ≤ `H_halt + maxSpendPerTx + μ·C_p`.
- **Verdict: FAILS (attack). Bound holds.**

### A2 — Single-op bundles (the adversary's best case for the bound)
- **Attack sequence.** Attacker submits 1-op bundles repeatedly, each reverting.
- **Trace under v2.** Each bundle's validation reads `SHORT_obs = X_rev` exactly
  (bundle start). The halt fires at the first bundle with `X_rev > H_halt`; the
  last completed bundle added at most `maxSpendPerTx`. Total ≤ `H_halt +
  maxSpendPerTx + μ·C_p`.
- **Verdict: FAILS (attack). Bound holds (tight).**

### A3 — Masking alternation (BX-2, worst case)
- **Attack sequence.** Attacker alternates one reverted op (charge ≤ `maxSpendPerTx`)
  with settled ops to mask it.
- **Trace under v2.** Each settled op masks at most ~11,000 gas (§2.2 error budget)
  — NOT ~40% of WORST: the old 40% figure measured the over-record of `settledCost`
  vs the true charge, which v2 does not use. To mask one `W′` revert takes ≥ 119
  settled ops (1,309,000 / 11,000), each consuming ≥ ~560,000 gas of the hard cap
  `C_p` — i.e. masking a single revert costs the attacker ≥ 119 × 560k gas ≈ 0.067
  ether of capped spend. Once `C_p` is exhausted no further masking op can validate,
  `SHORT_obs` becomes exact, and the halt fires. Total loss ≤ `C_p + H_halt +
  maxSpendPerTx + μ·C_p`.
- **Verdict: masking is a bounded DELAY, not a bypass.**

### A4 — Direct-deposit masking (BX-1 §1.2 / B-09)
- **Attack sequence.** Attacker deposits `X` directly via `entryPoint.depositTo(pm_p)`
  (permissionless), then drains `X` via reverted `postOp`s.
- **Trace under v2.** `A_p` rises by `X` (masking `X` of drain), `SHORT_obs` stays
  flat. **Net effect on the policy: ZERO** — the deposit is unchanged (the attacker
  paid `X` of their own funds into the policy's deposit to mask `X` of drain). The
  attacker cannot recover their `X`: withdrawals go only to `sponsor(p)` (B-CUSTODY)
  through the combined gate. If the attacker IS the sponsor, they drained their own
  funds (not theft; the sponsor is trusted for funding). If the attacker colludes
  with the sponsor, the sponsor is compromised — a shared-operator trust assumption
  (ARCHITECTURE_AND_THREAT_MODEL.md §4), not a B-DRAIN hole. `syncDeposits()` /
  `resetCap()` clear the baseline masking at the next observation.
- **Verdict: economically inert; NOT a bypass.**

### A5 — Low-prefund ops (charge == prefund, no `postOp`)
- **Attack sequence.** An op whose `actualGasCost > prefund` reverts
  `INNER_REVERT_LOW_PREFUND` and is charged exactly `prefund`, with no `postOp` call.
- **Trace under v2.** Its prefund stays in the overstatement pool `P_i` for the rest
  of the bundle (no `postOp` runs to record anything) — but the check at the NEXT
  validation already counts that prefund in `P_i`, and the charge equals the prefund,
  so the net contribution to the bound is exactly accounted (`c_j ≤ prefund_j` with
  equality here).
- **Verdict: No hole.**

### A6 — `handleAggregatedOps`
- **Attack sequence.** Same attack as A1 but through `handleAggregatedOps`.
- **Trace under v2.** Same two-loop shape; the proof applies unchanged (validations
  precede executions; a failed validation aborts the whole aggregated call).
- **Verdict: Covered.**

### A7 — Validation gas grief
- **Attack sequence.** Attacker inflates the B-DRAIN check's validation cost.
- **Trace under v2.** The check adds ~5.7k gas to validation (ESTIMATE). An attacker
  cannot inflate it: the check reads fixed slots + one view call; its cost does not
  depend on attacker-controlled inputs (the context size is bounded by the
  paymasterData format check). If `pmVerificationGasLimit` is set below the
  validation cost, the op fails validation (fail-closed, attacker's op rejected).
- **Verdict: No vector.**

### P0-1 residual risks
1. **O-E1 (P0, inherited):** no reachable real-`handleOps` `postOp`-revert trigger
   demonstrated. The unit-level proof is complete; the integration proof is
   conditional. If no trigger exists in practice, B-DRAIN v2 never fires in
   production — it is defence-in-depth for an unproven event.
2. **Estimated coefficients** (`CALL_OVERHEAD` ≈ 1,000 ± 500; `EP_OVERHEAD` ≤ 5,000;
   account validation gas unprofiled): the BOUND holds for any error within the
   stated worst case, but `μ` is only as tight as these measurements. Tests 15B/16B
   must measure them; until then `μ` = 0.020 governs.
3. **Preconditions P-DRAIN-1–4 are NEW code / configuration.** If any is dropped,
   the corresponding proof degrades EXACTLY as stated (ACCOUNTING_MODEL.md §2.5) —
   the loss bound survives without P-DRAIN-1/2/4, but the no-false-halt property
   does not.
4. **`F_PREAMBLE` pins EntryPoint v0.7.0.** A different EntryPoint version needs
   re-measurement (GAS_METHODOLOGY.md §4 method reproduces it in minutes).
5. **B-FUND bypass via direct deposit (B-09)** is not closed by this design (§2.8 of
   the S1 draft; see §4 below).

---

## 2. P0-2 — B-STALE v2 attack traces (BX-11)

**Invariant (STALE-BOUND v2).** Slow-drain loss before the staleness halt is
`< 0.8·κ·C_p` (κ = 1/8 default → ≈ 0.10·`C_p`); maximum loss during ANY monitor
outage is `C_p + H_p + μ·C_p` independent of `T_stale` (hard cap + B-DRAIN v2 bound).
**Formal reasoning:** at rate `r < T_p` (trip threshold), spend over the timeout is
`r × T_stale`; with `T_p ≈ 0.8·C_p/W_p` and `T_stale = κ·W_p`, loss `< 0.8·κ·C_p`.
At κ = 2 the "bound" permits 1.6×`C_p` — but the hard cap binds at `C_p` (reached at
`t ≈ 1.25·W_p < 2·W_p`), so `2W_p` contributes nothing beyond the hard cap for
near-threshold drains; it is vacuous as a loss bound. **Falsification tests:**
F-STALE-1–F-STALE-9 (TEST_MATRIX.md §3).

### S-A1 — Drainer refreshes liveness (BX-11, the case that killed v1)
- **Attack sequence.** Monitor stopped. Drainer calls `evaluateAndTrip()` every block
  (permissionless, ~free).
- **Trace under v2.** `evaluateAndTrip()` evaluates the live rate and (if below
  threshold) returns `false` WITHOUT touching `lastHeartbeatAt_pm`. After `T_stale`,
  the next validation reverts `StaleMonitor`.
- **Verdict: Evasion FAILS.**

### S-A2 — Drainer calls `heartbeat()` directly
- **Attack sequence.** Drainer calls the defender's `heartbeat()` with a fresh
  `observedBlockNumber`.
- **Trace under v2.** Reverts: `msg.sender` lacks `MONITOR_ROLE` (AccessControl).
- **Verdict: Fails.**

### S-A3 — Drainer replays an old heartbeat
- **Attack sequence.** Drainer re-submits a previously valid heartbeat transaction
  (or its `observedBlockNumber`).
- **Trace under v2.** Replaying an old transaction is impossible (nonce), and
  re-submitting an old `observedBlockNumber` fails the recency check
  (`block.number − observed > 10`).
- **Verdict: Fails.**

### S-A4 — Slow drain during monitor outage
- **Attack sequence.** Monitor down at `t = 0`; drainer drains at `r = 0.79·C_p/W_p`
  (just under the trip threshold).
- **Trace under v2.** At `t = T_stale` (κ = 1/8) validation starts reverting; loss =
  `r × T_stale ≈ 0.099·C_p`.
- **Verdict: Bound holds (10% of cap).**

### S-A5 — Burst drain during monitor outage
- **Attack sequence.** Drainer drains at max rate while the monitor is down.
- **Trace under v2.** The policy reaches the hard cap in minutes, long before
  `T_stale`. Loss = `C_p` (cap) — B-STALE v2 contributes nothing; the hard cap +
  B-DRAIN v2 bound the loss.
- **Verdict: Stated limitation, not a failure of the mechanism's stated scope.**

### S-A6 — Monitor key compromised (T6)
- **Attack sequence.** Attacker holds the monitor key and heartbeats forever.
- **Trace under v2.** **B-STALE v2 is defeated.** Stated assumption: defence is key
  hygiene, rotation, and off-chain detection (alert when heartbeats arrive from an
  unexpected pattern — e.g. cadence change — is a monitor-watchdog duty, not an
  on-chain property).
- **Verdict: SUCCEEDS (attack) — accepted as a stated assumption, not a defended property.**

### P0-2 residual risks
1. **T6 (monitor key compromise) defeats the switch.** Mitigations are operational
   (hardware key storage, rotation procedure, 1-of-2 keys so one compromise is
   detectable by cadence/behaviour change) and must be runbooked.
2. **Heartbeat proves key liveness + recent chain read, NOT spend evaluation or alert
   delivery.** The monitor's evaluation cadence and off-chain alerting are operational
   duties verified by an off-chain watchdog (which pages a human if heartbeats or
   evaluations stop). The watchdog itself is out of scope and must be specified by
   the operator.
3. **`evaluateAndTrip` gas at large `W_p`** (~3M gas at `W_p` = 86400, ESTIMATE) may
   price the monitor out of evaluating frequently. If the evaluation cadence cannot
   be afforded, the early trip degrades — the hard cap + B-DRAIN v2 still bound the
   loss. Test 21B must measure it.
4. **Funding-time ordering** (heartbeat before funding) is a procedure, not yet an
   on-chain check. Until B-FUND enforces it, a unit funded without a fresh heartbeat
   is born halted (fail-closed, but confusing).

---

## 3. P0-5 — GATE-HOT bypass proof (18 cases)

**Claim.** Any transfer of value out of `U_p` (deposit, stake, escrow, native) passes
through the gated functions (§2.1/§2.4/§2.5/§2.6 of the withdrawal design) or the
drain procedure (§3), each of which enforces custody (I-W5) and its gate.
**Invariant (GATE-HOT).** Precondition (0): `F_p − R_p ≥ H_p`; for a float-reducing
move of `amount`: (1) `amount ≤ F_p − R_p − H_p`; for an escrow-reducing move: (2)
`amount ≤ E_p − R_p` AND `amount ≤ D_p − R_p − H_p`. Post-move, `F′_p − R_p ≥ H_p`
by (1) directly. **Formal reasoning:** full gate algebra in ACCOUNTING_MODEL.md §4.
**Falsification tests:** F-1–F-11 (TEST_MATRIX.md §5).

| # | Bypass attempt | Why it fails |
|---|---|---|
| B-1 | Call `entryPoint.withdrawTo` directly (not via the paymaster) to move `D_p` | `withdrawTo` reads `deposits[msg.sender]` (`StakeManager.sol:138–140`) — it moves the CALLER's own deposit only. No caller except `pm_p` itself can move `D_p`. The only paymaster function calling it is the gated withdrawal (§2.1) and the drain (§3). No other contract holds `pm_p`'s key. |
| B-2 | Call `entryPoint.withdrawStake` directly to move `St_p` | Same `msg.sender` keying (`StakeManager.sol:112–113`). Only `pm_p` can move its stake; only via §2.5. |
| B-3 | Another contract calls `pm_p.withdrawFromEntryPoint` (cross-contract) | `onlyOwner`; owner is the timelock. Registry/defender/reservation/stream/NFT hold no ownership of `pm_p` and contain no call to it. The only caller path is timelock → gated function. |
| B-4 | Re-enter during a withdrawal (callback from recipient) | §2.1/§2.4/§2.6 are `nonReentrant`; §2.5 MUST add it (shipped code lacks it — the EntryPoint clears stake state before the call, so double-withdrawal is already impossible, but the paymaster must not rely on callee behaviour). Even a successful re-entry would go to `sponsor(p)` (custody) — the theft primitive does not exist. |
| B-5 | Sponsor is a contract whose fallback re-enters to change the sponsor mid-withdrawal | Sponsor change requires registry admin (`updatePolicy`, admin-only) — a sponsor contract cannot call it unless it is also the admin (shared-operator assumption, companion B-2 draft). The recipient is read live ONCE at execution; the transfer then goes to that address. A re-entrant sponsor change after the read cannot redirect the in-flight transfer (EVM atomicity: the `withdrawTo` call already fixed its argument). |
| B-6 | Same-bundle: a withdrawal tx + a UserOp bundle in one block, ordered to defeat the gate | Transactions execute sequentially and atomically; the gate reads LIVE `D/E/R` at the withdrawal tx's execution. If the bundle executes first, the withdrawal reads post-bundle state. If the withdrawal executes first, the bundle's validations read post-withdrawal `D` (AA31 fails if insufficient). No interleaving mid-transaction exists — a withdrawal tx cannot execute "inside" a `handleOps` call, and the T-13 prefund debit is transient within `handleOps` only. |
| B-7 | Create a reservation between the gate check and the transfer (TOCTOU) | Gate check and transfer are in the SAME transaction (same function call). No other transaction can interleave. Across transactions, the gate re-reads live state each time. |
| B-8 | Change the sponsor, THEN withdraw (the §3.2 attack moved) | Closed by the `updatePolicy` sponsor-change gate: sponsor change reverts while `D_p > 0`. Sequence "drain to Alice, then change sponsor to Mallory" leaves Mallory with an empty unit. |
| B-9 | Change the paymaster binding, THEN spend `D_p` through the new paymaster | Closed by the `updatePolicy` paymaster-change gate: paymaster change reverts while `D_p > 0`. The new paymaster cannot touch the old deposit; migration requires drain-first (§3). |
| B-10 | Raise `maxGasPerTx`, THEN withdraw against a stale (too-small) `H_p` | Closed by the `updatePolicy` gas-cap gate: gas-cap increases require `D_p == 0` or re-derivation + re-funding. `H_p` cannot go stale while funded. |
| B-11 | Use `updatePolicy` to change the sponsor while `D_p == 0` but `R_p > 0` (the §3.2 edge case) | Impossible: `R_p ≤ E_p ≤ D_p`, so `D_p == 0 ⟹ R_p == 0`. The edge case cannot occur. (This also answers the §3.2 falsification test's extra condition — it is subsumed.) |
| B-12 | Bypass via `creditEscrowFromFloat` (internal move, then withdraw the inflated escrow) | The credit is gated by (0)+(1); the subsequent escrow withdrawal is gated by (2). Chaining two gated moves cannot exceed what either gate allows: after the credit, `F′ − R ≥ H`; the escrow withdrawal then requires `amount ≤ E′ − R` and preserves `D′ − R ≥ H`. Composition preserves I-W1–I-W4. |
| B-13 | Bypass via `setDefender(0)` / `setReservation(0)` (unwire the backstop, then withdraw) | Unwiring does not affect GATE-HOT (the gate reads `D/E/R` from the EntryPoint and the reservation contract directly, not through the defender). It DOES affect B-DRAIN/B-STALE visibility — which is why the P-FREEZE-B fix must freeze these setters while funded (companion, B-06). The withdrawal gate itself has no defender dependency by design. |
| B-14 | Bypass via `transferOwnership` to an EOA, then withdraw ungated | Closed by the ownership freeze (ownership frozen while funded). Without the freeze, this is the one bypass that survives — stated explicitly as a dependency, not hidden. |
| B-15 | Bypass via direct `depositTo` (add funds, then withdraw them) | Adding funds increases `D`/`F` and can only INCREASE the gated allowance (`F − R − H` grows). The withdrawal still goes to `sponsor(p)` (custody) and still preserves `F′ − R ≥ H`. Direct deposits cannot create an ungated out-path; they can only fund the gated one. (Their masking effect on B-DRAIN is §4.5 of the withdrawal draft, not a withdrawal-gate bypass.) |
| B-16 | Bypass via `receive()` + `withdrawNative` (native store) | `B`'s only out-path is §2.6 (timelock + custody). `B` cannot be converted into `D` except via `depositToEntryPoint` (money-in), and cannot leave except to the sponsor. |
| B-17 | Bypass via the drain procedure itself (call `drainToSponsor` while live) | Preconditions (paused + `R == 0` + timelock) are strictly stronger than GATE-HOT; a live unit cannot satisfy them. The drain is not a bypass of the gate — it is a different, narrower door. |
| B-18 | Bypass via EntryPoint settlement charges (postOp debits) | Protocol charges are not discretionary value-out. They are bounded by `W′`/op and by admission gates. A malicious operator cannot USE a settlement charge to move funds to themselves: charges pay the bundler (`_compensate`) or burn gas — never the operator. |

**What this proof does NOT cover (explicit).** (i) The shared operator
(timelock/admin) itself — it can withdraw every policy's funds TO THE
RESPECTIVE SPONSORS (availability attack, not theft) and pause everything.
See ARCHITECTURE_AND_THREAT_MODEL.md §4. (ii) EntryPoint/registry code bugs
(R-B-SHARED). (iii) The `R_p` single-release property (Y-5) — assumed,
tested by F-9. (iv) The companion gates of §5 of the withdrawal draft — if they
do not ship, B-8/B-9/B-10/B-14 survive as stated.

### P0-5 companion attacks (updatePolicy gas-cap raise)
- **Attack sequence (pre-fix).** Fund to exactly `H_MIN_FLOAT_p` under gas limits
  `G`; pause; `updatePolicy` raising `maxGasPerTx` (loosening, allowed while
  paused); re-activate; reserve/settle a reverting op at the new limits → `Ψ_p`
  can go negative (float sized for `W′_old`).
- **Post-fix.** The raise reverts while funded (the pause alone no longer suffices
  — the unit must be drained first). **Invariant (I-UPDATE).** While `FROZEN_p`
  holds, no `updatePolicy` call can increase `WORST_p`, `W′_p`, `H_p`, the spendable
  set (targets/selectors/users), the policy's lifetime, or the set of addresses
  that can receive the deposit. Every loosening direction reverts; every tightening
  direction is permitted.
- **Falsification tests:** F-UPD-1–F-UPD-6 (TEST_MATRIX.md §4).

---

## 4. P0-3 / P0-4 — B-CONFIGURE and P-FREEZE-B attack traces

### Defender.setRegistry re-pointing (X-17, re-verified)
- **Attack sequence.** Admin (or compromised admin key) calls
  `defender.setRegistry(attackerRegistry)` while funded.
- **Trace (pre-fix).** The defender reads TWO things from `registry`: (1)
  `checkGlobalCaps` reads `registry.getTotalSpent()` (`:470-474`) — the GLOBAL
  total. Re-pointing to an attacker contract whose `getTotalSpent()` returns 0
  makes the cap never bind. (2) `_requirePolicyPaymasterOrAdmin` reads
  `registry.getPolicyPaymaster(policyId)` (`:714-722`) — the caller gate for
  `recordSpend` / `recordAttempt` / `recordFailure`. An attacker registry returns
  an attacker paymaster, so an arbitrary caller passes the gate and can fabricate
  `recordSpend` entries (inflating `S_p` to trip the breaker — availability grief —
  or, combined with a cap that never binds, hiding real spend).
- **Post-fix.** `defender.setRegistry` is FROZEN while funded (freeze key
  `D_p > 0 OR R_p > 0`). **Falsification test:** F-DEF-REG-1.
- **Related setter, same shape.** `stream.setRegistry` (`GasStreamController.sol:187-201`)
  — same omission class, plus the spender side effect (flips `authorizedSpenders`
  for the registry). FROZEN as well. `reservation.setRegistry` and
  `paymaster.setRegistry` were named in the old table but their different blast
  radii were never distinguished (reservation setter re-points quota/budget reads;
  paymaster setter re-points policy/quota truth) — the corrected inventory treats
  each pointer setter in its own row with its own blast radius.

### Ownership / role attacks
- **Attack sequence.** Timelock (or compromised owner) calls `transferOwnership(EOA)`
  while funded, then the EOA withdraws ungated (B-14 in §3).
- **Post-fix.** Ownership transfer is FROZEN while funded; `renounceOwnership` is NOT
  overridden by `Ownable2Step` (verified live in OZ v5.7.0) and can brick a unit —
  it is FROZEN as well. **Falsification tests:** F-FREEZE-6 and the §7.1 freeze
  tests (every FROZEN setter must revert while funded, including when called by the
  timelock itself — the timelock's power is the DELAY, not an exemption).
- **Invariant.** While funded, no ownership/role change can move control of a unit
  away from the timelock, and no role grant can create a new writer to unit state.

### Configure-script attacks (B-CONFIGURE)
- **Attack sequence (old derivation).** Run Configure with env cap = `D0` (the OLD
  derivation) or threshold = `cap / window` (the OLD formula), or with cap/threshold/
  window env vars unset (warn-and-continue).
- **Post-fix.** Env vars are REQUIRED (no warn-and-continue); the script reverts
  unless env cap == `C_p` and env threshold == `T_p` (N-CFG-2/3/4); the funding gate
  enforces parameter equality against the `D_ref` snapshot at every top-up (§5.2
  clause 10), so a script-level error cannot survive to a funded unit. **Falsification
  tests:** N-CFG-1–N-CFG-9, N-SET-1–N-SET-5 (TEST_MATRIX.md §4).

---

## 5. P0-6 — B-FUND attack traces (direct depositTo bypass)

### F-2/F-3 — Direct deposit to a miswired unit
- **Attack sequence.** From an arbitrary EOA, `entryPoint.depositTo(pm_p)` with 1 wei
  on a never-funded miswired unit (EOA owner, zero defender) → `D_p` increases
  (bypass demonstrated, not denied).
- **Trace.** Validation of a UserOp on that unit → reverts (defender-zero check /
  owner-timelock check). The deposit exists but CANNOT be spent: B-FUND as a
  sponsoring property (validation-time checks) closes the "miswired unit can spend"
  hole. **Falsification test:** F-8 (TEST_MATRIX.md §5).
- **Residual risk.** The bypass itself cannot be closed on-chain (EntryPoint is
  immutable canonical code; single-uint deposit; no callback). The design bounds it:
  detect + pause + re-baseline; worst case degrades the early-halt guarantee to
  deposit exhaustion. Full closure via a count-based (unmaskable) detector is P1,
  blocked on BX-15 + test 16B.

### Direct deposit + revert drain (masking demonstration)
- **Attack sequence.** Direct deposit + reverted-`postOp` drain of equal size →
  `SHORT_p == 0` pre-rebaseline (masking demonstrated).
- **Trace.** Guardian pause → timelock `rebaselineDeposit()` → unpause → subsequent
  drain tracks in `SHORT_p` (reconciliation demonstrated). Monitor alert fires on
  the direct `Deposited` event (off-chain assertion on emitted events).
- **Invariant.** Masking is self-funded 1:1 (the masker paid the masked amount);
  worst case degrades the early-halt guarantee to deposit exhaustion. **Formal
  reasoning:** ACCOUNTING_MODEL.md §5.

---

## 6. P0-7 — Cross-policy isolation traces (T-B2)

### T-B2-1 — Clause (a), end-to-end
- **Attack sequence.** Two B units `U_p`, `U_q`. Drive `U_p` through: B.1 grief (9
  worst-case reservations), a reverted-`postOp` drain (paused stream), a defender
  trip, and a `withdrawFromEntryPoint`.
- **Expected.** Throughout: `U_q`'s `reserve()`, validation, and settlement all
  succeed, and `V_q` is unchanged except by `U_q`'s own transitions. (Scoped to
  A1/A2/A3 actors.)

### T-B2-2 — Clause (c), operator funds-flow
- **Attack sequence.** As the timelock: withdraw `p`'s deposit → assert it lands in
  `sponsor(p)` only. Attempt `updatePolicy` re-pointing row `q`'s paymaster to
  `pm_p` while `D_q > 0` → reverts. As the shared reserver: `markFailed` live
  reservations on `p` AND `q` → assert BOTH succeed (the exclusion is real — the
  test expects the cross-policy effect). As the registry admin: `updatePolicy(q, …)`
  changing a cap → succeeds (operator power is real — the test expects it).

### T-B2-3 — Stake
- **Attack sequence.** Stake two units. `withdrawStake` on `p` → assert `St_q`
  unchanged and `q`'s ops still validate. As the shared owner, attempt
  `withdrawStake` on `q` to an arbitrary address → reverts after P0-5 (custody),
  succeeds before it (pre-fix FAIL demonstration).

### T-B2-4 — Clause (d), correlated halt
- **Attack sequence.** Stop the monitor; advance time past `2W_p`; assert validation
  reverts on EVERY policy (correlated halt demonstrated). Separately: have an
  arbitrary EOA call `evaluateAndTrip()` every `W_p` while the monitor is down →
  assert validation still succeeds (BX-11 evasion demonstrated — the switch measures
  "has anyone called it").
- **Note.** T-B2-4's second half tests the OLD B-STALE behaviour (permissionless
  refresh defeats the switch). Under B-STALE v2 the assertion inverts: the
  `evaluateAndTrip()` calls must NOT prevent the staleness halt — see F-STALE-1
  (§2 above). The test must be updated to the v2 semantics when implemented.

### T-B2-5 — Clause (b) boundary
- **Attack sequence.** Corrupt `pm_p`'s instance storage via a test double → assert
  `q` unaffected (A3, per-policy). Corrupt the registry global total → assert `q`'s
  `checkGlobalCaps` decision changes under shipped code (CH-1 open) and does NOT
  change after the M-A rewire (CH-1 closed).

### T-B2-6 — CH-2 rollover
- **Attack sequence.** Exhaust a user's daily spend on `p`; call permissionless
  `rollover()`; assert the daily remaining is restored on `p` AND on `q`
  (acknowledged shared channel — the test expects the simultaneous effect, proving
  it is acknowledged rather than missed).

### T-B2-7 — CH-3 NFT
- **Attack sequence.** While funded, attempt `setTokenPolicy(tokenId, otherPolicy)` →
  reverts after the freeze ships; succeeds before it (pre-fix gap demonstration).

---

## 7. Composition — the two halts and the three halts

Validation reverts if EITHER condition holds (independent checks, same call):

```
SHORT_obs > H_halt_p                     → DrainHalt          (needs timelocked resetCap() to clear)
now − lastHeartbeatAt > T_stale_p        → StaleMonitor       (self-heals on next heartbeat)
```

The drain halt is about MONEY (reverted charges); the staleness halt is about the
MONITOR (liveness). They compose without interference: a staleness halt never
clears a drain halt (different state), and a `resetCap()` never clears a staleness
halt (different state). The defender's circuit breaker (`evaluateAndTrip` trip) is
a THIRD, independent halt (spend-rate), unchanged. All three are fail-closed;
recovery authorities differ (timelock / monitor-itself / admin `resetCircuitBreaker`)
and must not be conflated in the runbook.

**Overall for the attack traces: no attack in §§1–6 succeeds against the revised
design as specified, except S-A6 (monitor key compromise, stated assumption) and
the P0-6 direct-deposit bypass (bounded, not closed).** Every other trace FAILS
(the attack) or is a stated limitation with a named bound. The traces are
specifications for the falsification tests in TEST_MATRIX.md; they are not evidence
from a shipped implementation — every test currently FAILS against the shipped
contracts, which is itself the falsification of any claim that these mechanisms
already exist.
