# Phase 8.5.2 — Accounting Model (Revised Escrow Design)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY. No contract, SDK, script, test or deployment configuration was modified. No transaction was broadcast, no PHRS was spent, no private key was used.
- **Baseline:** `PHASE_8_5_1_ESCROW_DESIGN.md` (commit `2217b3a`, Option A-P) and the 8.5.1-D audit (commit `c30b463`, verdict REJECT). This document revises the accounting model to resolve audit findings F-1 (I-E2 refuted) and F-2 (no v0.7 `postOp` retry).
- **Sources:** Sergeant 1 draft (`/tmp/852-drafts/S1_ACCOUNTING_AND_DRAIN.md` Part A, §A.0–§A.9); Sergeant 3 draft (`/tmp/852-drafts/S3_GAS_AND_ARCHITECTURE.md` §6.1, drift equation). Canonical ground truth: EntryPoint v0.7.0 (`eth-infinitism/account-abstraction`, tag `v0.7.0`).
- **Coordinator decisions applied here:** D-C1 (I-E2-R is canonical; I-E2\* is its drift dynamics); D-C2 (M6 `S'` debit is primary; C-4 call-gas cap is a complementary planning bound, not load-bearing); D-C3 (M4 reconciler write-off REJECTED — recovery is expiry + float top-up only; the master proof holds without it); D-C4 (validation-time float gate NOT adopted — the reserve-time gate M3 is load-bearing; `H_MIN_FLOAT` is a monitor/runbook liveness target); D-C10 (postOp floor 700,000; `WORST` = 0.00122 ether).
- **Convention:** gas figures are gas units; money figures are wei (PHRS) unless stated. "Fee" means the op's actual gas price (`actualUserOpFeePerGas`). Floor-relative headroom is `(floor − measured) / floor` (canonical, per 8.5.1-D).

---

## 1. Definitions — every term in the revised invariant, defined exactly

| Symbol | Exact definition | Where it lives / how it is read |
|---|---|---|
| `D(t)` | `entryPoint.balanceOf(paymaster)` at time `t`. `D(t) ≥ 0` trivially. | `GasPassPaymaster.sol:1030` `getDeposit()`; `StakeManager.sol:68–72` |
| `E_p(t)` | Outstanding escrow claim of policy `p`: `escrowFunded[p] − escrowSpent[p] − escrowWithdrawn[p]`. All three counters monotonic (never decremented). | Proposed paymaster-local mappings (Escrow Design §0.2) |
| `E(t)` | `totalEscrowOutstanding` = `Σ_p E_p(t)`, maintained O(1), never by enumeration. | Proposed paymaster state |
| `F(t)` | Unattributed float: `F(t) = D(t) − E(t)`. The deposit headroom not claimed by any policy. | Derived, never stored |
| `G(t)` | Insolvency gap: `G(t) = E(t) − D(t) = −F(t)` when positive. `G(t) > 0` means escrow claims exceed the backing deposit. | Derived |
| `R_p(t)` | Live reservation commitment of policy `p`: `reservedByPolicy(p)` = Σ of `reservedAmount` over all Pending/Reserved reservations of `p`. | `SponsorshipReservation.sol:712–714` |
| `R(t)` | `Σ_p R_p(t)` — total live reservation commitment. | Derived from the reservation contract |
| `R*(t)` | **Proof-only** subset of `R(t)`: Σ of `reservedAmount` over live reservations whose UserOp has **not yet been charged** (neither settled nor reverted) by the EntryPoint. `R*(t) ≤ R(t)`. Not readable on-chain (a reverted op leaves no paymaster state — see Theorem 2). Used only in the proof (§6). | Proof device, no storage |
| `U_p(t)` | Unreserved escrow of `p`: `U_p(t) = E_p(t) − R_p(t)`. The amount `withdrawEscrow` may remove (§2, eq. 9). | Derived |
| `W_i` | Worst-case cost of op `i` as computed today: `max(maxCost, (totalGasLimit + pmVerificationGasLimit + pmPostOpGasLimit) × maxFeePerGas)`, `totalGasLimit = callGasLimit + verificationGasLimit + preVerificationGas` (`GasPassPaymaster.sol:1549–1602`, `_checkGasBoundAndCost`). | Validation-time, pinned per op |
| `W'_i` | **Revised** worst-case cost: `W'_i = max(maxCost, fullCost + (PEN_MAX_i + OVH) × maxFeePerGas)`, where `fullCost` is the `W_i` gas sum × `maxFeePerGas`, `PEN_MAX_i` defined below, `OVH = OVERHEAD_BOUND`. `W'` is the amount a reservation must commit and the amount validation admits against escrow. `W'_i ≥ W_i`. | Proposed; validation + `reserve()` |
| `PEN_MAX_i` | Penalty upper bound for op `i`, in gas units: `PEN_MAX_i = ⌈0.1 × (callGasLimit_i + pmPostOpGasLimit_i)⌉`. A rigorous upper bound on the EntryPoint 10% penalty (see §2, eq. 4). Computed from limits **pinned at validation** (see M6). | Proposed; `postOp` context |
| `OVH` | `OVERHEAD_BOUND`: a constant (gas units) ≥ the true EntryPoint `_postExecution` gas consumed after the pre-`postOp` measurement point, excluding `postOp` execution gas itself and excluding the penalty (refund, event emission, `preGas − gasleft()` accounting, cleanup-frame overhead; includes `INNER_GAS_OVERHEAD = 10000`). **Currently UNMEASURED — see §9 and Open Risks U-1.** | Proposed constant, to be measured by G-8 |
| `S_i` | Settled cost as computed today: `S_i = actualGasCost_pre,i + postOpGasReserveCost_i`, `postOpGasReserveCost_i = pmPostOpGasLimit_i × actualUserOpFeePerGas` (`GasPassPaymaster.sol:1855–1857`). `actualGasCost_pre` is measured **before** `postOp` runs (`innerHandleOp:672`). | `postOp` |
| `S'_i` | **Revised** settled cost: `S'_i = actualGasCost_pre,i + (pmPostOpGasLimit_i + PEN_MAX_i + OVH) × actualUserOpFeePerGas`. The escrow debit. Proven `S'_i ≥ A_i` in §2, eq. 6. | Proposed; `_debitEscrow` |
| `A_i` | Final deposit charge for op `i`: the net decrease of `D` caused by executing op `i` in `handleOps`. `A_i = min(finalActualGasCost_i, prefund_i)` (eq. 3). Always `A_i ≥ 0`; `A_i ≤ prefund_i ≤ W_i ≤ W'_i`. | EntryPoint `_postExecution` |
| `prefund_i` | Required prefund: `(verificationGasLimit + callGasLimit + pmVerificationGasLimit + pmPostOpGasLimit + preVerificationGas) × maxFeePerGas` (`EntryPoint.sol:760–783`, `_getRequiredPrefund`). Identical gas sum to `fullCost`; hence `prefund_i = fullCost_i ≤ W_i ≤ W'_i`. Decremented from `D` during the validation loop (`EntryPoint.sol:1021`), refunded in part at settlement (`:1427–1429`). | EntryPoint |
| `Ψ(t)` | **Master proof potential:** `Ψ(t) = F(t) − R*(t)`. The invariant proved in §6. `Ψ(t) ≥ 0` implies `F(t) ≥ 0` (since `R*(t) ≥ 0`). | Proof device |
| `settled[i]` | Paymaster `settled[userOpHash]` mark (`GasPassPaymaster.sol:1840–1841`). Set **before** any debit; a `postOp` revert rolls it back with everything else. Its stated justification (guarding an EntryPoint `postOpReverted` retry) is dead in v0.7 — no retry exists — but the mark is harmless. It is **not** a replay-protection mechanism for the EntryPoint path (see Attack Analysis RD-12). | Paymaster state |

**Two facts that shape every equation below (8.5.1-D, not re-argued):**

- **F1 (no retry).** A reverting `postOp` is called at most once per UserOp, with mode `opSucceeded` or `opReverted` only. The revert propagates out of `innerHandleOp`, `_executeUserOp` (`EntryPoint.sol:252–281`) runs the cleanup `_postExecution(postOpReverted)`, which **skips** `postOp` (`:1349`), refunds `prefund − actualGasCost`, and emits `PostOpRevertReason` + `UserOperationEvent(success=false)`. All `postOp`-frame storage writes roll back — including `settled[userOpHash] = true`, any stream debit, any escrow debit, any registry record, any reservation settle.
- **F2 (nonce consumed).** The account nonce is consumed in the validation phase (`EntryPoint.sol:1245`), which runs in the outer `handleOps` frame and survives the `innerHandleOp` revert. A UserOp whose `postOp` reverted **can never be re-executed**. Its charge is permanent and unattributed, and its reservation (if any) can never settle.

---

## 2. Exact accounting equations

### Eq. 1 — Successful `postOp` (modes `opSucceeded` and `opReverted`, identical debit path)

```
ΔD = −A_i
ΔE_p = −S'_i            (revised debit; today S_i — see eq. 6 for why S_i is insufficient)
ΔE = −S'_i
ΔF = S'_i − A_i ≥ 0     (proven in eq. 6; the float GROWS on success)
ΔR_p = −reservedAmount_i   (settle() releases the full committed amount; §2, eq. 8)
ΔR* = −W'_i             (op leaves the not-yet-charged set)
ΔΨ = (S'_i − A_i) + W'_i ≥ 0
```

`postOp` order (unchanged, D-3/D-4): `_debitStream` (reverting) → `_debitEscrow(S'_i)` (reverting, proposed) → `registry.recordSpend` (try/catch) → `recordStreamDailySpend` (try/catch) → reservation `settle()` (try/catch) → defender reporting (try/catch) → `_detectRevocation` (detection-only) → `SpendSettled` last. Only the first two steps can revert `postOp`; everything after is best-effort by design and cannot un-debit escrow.

### Eq. 2 — Reverted `postOp` (any revert cause: `InsufficientEscrow`, `StreamDebitFailed`, out-of-gas, `_decodeContext` revert)

```
ΔD = −A_i               (failed-attempt gas + cleanup _postExecution gas + penalty, all inside A_i)
ΔE_p = 0
ΔE = 0
ΔF = −A_i               (the float absorbs the ENTIRE charge)
ΔR_p = 0                (reservation stays Pending/Reserved; settle() never reached)
ΔR = 0                  (the lock is STUCK until release/expiry — this is the brake, §B.1)
ΔR* = −W'_i             (the op was charged and can never charge again — F2; it leaves R*)
ΔΨ = −A_i + W'_i ≥ 0    (because A_i ≤ W'_i, eq. 3)
```

No `SpendSettled`, no `EscrowDebited`, no `SpendRecordFailed` (the try/catch record never runs — the whole frame reverted), `settled[userOpHash]` stays `false`. The **only** on-chain records are EntryPoint logs: `PostOpRevertReason(userOpHash, sender, nonce, revertReason)` and `UserOperationEvent(success=false, actualGasCost=A_i, actualGas)`. Neither is readable as contract state.

### Eq. 3 — Actual gas charge `A_i` (EntryPoint v0.7 `_postExecution`)

```
finalActualGasCost_i = (gasUsed_total,i) × fee_i
gasUsed_total,i = preOpGas_i + callGasUsed_i + postOpGasUsed_i + epOverhead_i + penaltyGas_i
A_i = min(finalActualGasCost_i, prefund_i)
```

- Normal branch (`prefund_i ≥ finalActualGasCost_i`): `D` is refunded `prefund_i − finalActualGasCost_i` (`EntryPoint.sol:1427–1429`); net `ΔD = −finalActualGasCost_i`.
- Low-prefund branch (`prefund_i < finalActualGasCost_i`): the inner call reverts with `INNER_REVERT_LOW_PREFUND` (`:1415–1421`); `_executeUserOp` charges the **entire** `prefund_i` (`:238–251`), refunds nothing, emits `UserOperationPrefundTooLow`. Net `ΔD = −prefund_i`, `ΔE = 0`. This is the worst revert charge in value terms and is still `≤ W'_i`.
- In both branches `A_i ≤ prefund_i = fullCost_i ≤ W_i ≤ W'_i`. This single inequality is what makes the float-lock (§5, M3) sound: **every possible charge for op `i` is bounded by the amount its reservation locked.**

### Eq. 4 — Unused-execution-gas penalty (the term the 8.5.1 design never mentioned)

```
executionGasLimit_i = callGasLimit_i + pmPostOpGasLimit_i
executionGasUsed_i  = actualGas_i − preOpGas_i        (EntryPoint.sol:1376–1396)
unused_i            = max(0, executionGasLimit_i − executionGasUsed_i)
penaltyGas_i        = ⌊unused_i × 10 / 100⌋            (PENALTY_PERCENT = 10, EntryPoint.sol:79)
penaltyCost_i       = penaltyGas_i × fee_i
```

- The penalty is charged on **every** op (success or revert), is priced at the op's fee, and is included in `finalActualGasCost_i` (hence in `A_i`).
- **There is no separate "unused postOp-gas penalty".** The EntryPoint has exactly one penalty term, on **combined** unused execution gas (`callGasLimit + pmPostOpGasLimit`). Unused `postOp` gas (`postOpSlack_i = pmPostOpGasLimit_i − postOpGasUsed_i`) affects the charge in two opposite directions at once: (a) it **reduces** `penaltyGas_i` (more execution gas used → less unused); (b) it is **over-recorded** by the reserve (`S_i` prices the full declared `pmPostOpGasLimit_i`), which heals `F` by `postOpSlack_i × fee_i` on success. Any accounting that prices a "postOp penalty" as a separate term double-counts.
- Rigorous upper bound (used in eq. 6): `penaltyGas_i ≤ 0.1 × (callGasLimit_i + pmPostOpGasLimit_i) = PEN_MAX_i`, because `unused_i ≤ executionGasLimit_i` always. No assumption about actual usage is needed.

### Eq. 5 — The 8.5.1 proof sketch, corrected (why `S_i` does not always cover `A_i`)

Decompose the success-path margin with the **old** debit `S_i`:

```
S_i − A_i = (postOpSlack_i − epOverhead_i) × fee_i − penaltyCost_i
          = (0.9 × postOpSlack_i − 0.1 × callSlack_i − epOverhead_i) × fee_i   (approx., 8.5.1-D Lifecycle §2.4)
where postOpSlack_i = pmPostOpGasLimit_i − postOpGasUsed_i ≥ 0
      callSlack_i   = callGasLimit_i − callGasUsed_i ≥ 0
      epOverhead_i  = _postExecution gas after the pre-postOp measurement point, excluding postOp gas and penalty
```

- `S_i − A_i ≥ 0` iff `0.9 × postOpSlack_i − 0.1 × callSlack_i − epOverhead_i ≥ 0`, i.e. roughly `callSlack_i ≤ 9 × postOpSlack_i`. The 8.5.1 proof sketch asserted this always holds; it does not. `maxGasPerTx` has no on-chain upper bound (`SponsorshipPolicy.sol:135` requires only `> 0`), so a policy with large `maxGasPerTx` and an op declaring a large `callGasLimit` that uses little of it makes `S_i − A_i` negative by up to ~444k gas worth per op (worked counterexample, Lifecycle §2.4). **On the success path, the drift is a penalty problem, not a revert problem, and it is fixed by the revised debit (eq. 6), not by float.**
- Fixture numbers satisfy the inequality (worst `opReverted` postOp 590,104 vs 650,000 floor → `postOpSlack ≈ 59,896`; `callGasLimit` 100,000 → margin ≈ +46k gas before overhead). Fixture satisfaction is not a proof.

### Eq. 6 — Revised debit `S'_i` (the penalty fix; proof that `S'_i ≥ A_i` on success)

```
S'_i = actualGasCost_pre,i + (pmPostOpGasLimit_i + PEN_MAX_i + OVH) × fee_i
A_i  = actualGasCost_pre,i + G_post,i × fee_i
       where G_post,i = postOpGasUsed_i + epOverhead_i + penaltyGas_i   (gas units, after the pre-postOp point)
S'_i − A_i = (pmPostOpGasLimit_i + PEN_MAX_i + OVH − G_post,i) × fee_i
```

`G_post,i ≤ pmPostOpGasLimit_i + PEN_MAX_i + OVH` because each term is separately bounded: `postOpGasUsed_i ≤ pmPostOpGasLimit_i` (the `try postOp{gas: pmPostOpGasLimit}` cap, `EntryPoint.sol:1351–1355`); `penaltyGas_i ≤ PEN_MAX_i` (eq. 4); `epOverhead_i ≤ OVH` (**by the measured `OVERHEAD_BOUND` — the single load-bearing measurement in this document, §9**). Hence **`S'_i ≥ A_i` on every successful `postOp`, for every op, regardless of usage.** `ΔF = S'_i − A_i ≥ 0` on success: the float never shrinks on the success path.

Cost of the fix: each settled op over-debits escrow by `(PEN_MAX_i + OVH) × fee_i` beyond `S_i` — for fixture numbers (`callGasLimit` 100,000, `pmPostOpGasLimit` 650,000, `OVH` ≈ 20,000) ≈ 95,000 gas × fee ≈ 8% of `WORST` (0.00117 ether at 1 gwei). Escrow depletes ~8% faster than the deposit on success; that is the price of a provable success-path margin, and it is conservative in the only direction that matters for `F`.

Admission consistency: `S'_i ≤ W'_i` by construction (§1: `actualGasCost_pre,i + pmPostOpGasLimit_i × fee_i ≤ fullCost_i` is the existing design argument — pre-`postOp` gas is bounded by the declared pre-`postOp` limits priced at `maxFeePerGas` — and the margin `(PEN_MAX_i + OVH) × fee_i ≤ (PEN_MAX_i + OVH) × maxFeePerGas` since `fee_i ≤ maxFeePerGas`). Therefore an op admitted with `W'_i ≤ escrowAvailable` can always settle for `S'_i ≤ W'_i`; the revised debit introduces **no new `InsufficientEscrow` revert cause**.

### Eq. 7 — Outstanding reservations (the lock)

```
R_p(t) = Σ over live (Pending/Reserved) reservations of p of reservedAmount
U_p(t) = E_p(t) − R_p(t)                       (withdrawable escrow; invariant I-E4′: R_p ≤ E_p, §4)
reserve():   R_p += amount;  R += amount       (requires eq. 10 and eq. 11; SponsorshipReservation.sol:490)
settle():    R_p −= reservedAmount; R −= reservedAmount   (:659)
release() / releaseAll() / releaseExpired() / markFailed():
             R_p −= reservedAmount; R −= reservedAmount   (:578, :600, :618, :634 — via _release/:634 direct)
```

- A reverted `postOp` changes **none** of these: `R_p` is unchanged (eq. 2). The lock is stuck until the reservation expires (`MAX_RESERVATION_TTL = 3600`, `:273`) and is swept by `releaseExpired` (permissionless, `:618`), or is released under the M1 rules (§5). **The stuck lock is what bounds the revert-drain: each reverted op consumes one lock-slot of escrow commitment until expiry, so the same escrow cannot back an unbounded sequence of reverts** (see Attack Analysis RD-1 for the one ordering that defeats this — release-before-inclusion — and M1, which closes it).
- R6 staleness (`reservedForExcluding` judges "unexpired" by the stored hour epoch, `SponsorshipReservation.sol:743`): the staleness affects only the **exclusion** read used by validation for quota/daily figures (bounded fail-open ≤ 1 × `maxSpendPerTx`, closed at admission by the `validUntil` clamp to `reservationExpiry`, `GasPassPaymaster.sol:1701,1779`). It does **not** affect `R_p` or `R`: the aggregate counts every live reservation regardless of epoch. The float-lock gate (eq. 11) therefore has no staleness term.

### Eq. 8 — Reservation settlement reconciliation (success path)

```
settle(userOpHash, S'_i):  released = max(0, reservedAmount − S'_i); shortfall = max(0, S'_i − reservedAmount)
```

Under the revised design `reservedAmount ≥ W'_i ≥ S'_i`, so `shortfall = 0` always and `released = reservedAmount − S'_i ≥ 0` returns to `U_p`. (The `shortfall` branch in `SponsorshipReservation.sol:659–703` becomes unreachable for escrowed policies; it remains as defence in depth for non-escrowed quota reservations.) Net availability movement across the reservation lifecycle for one op: `−W'_i` at reserve (locked), `+ (reservedAmount − S'_i)` at settle (released), `−S'_i` at escrow debit — i.e. exactly `−S'_i` net, matching eq. 1.

### Eq. 9 — Escrow withdrawals

```
withdrawEscrow(p, amount, to):   requires amount ≤ U_p = E_p − R_p   (else EscrowWithdrawExceedsAvailable)
                                 ΔD = −amount; ΔE_p = −amount; ΔF = 0; ΔR = 0; ΔΨ = 0
                                 Atomically: escrowWithdrawn[p] += amount; E −= amount; entryPoint.withdrawTo(to, amount)
                                 Caller: current sponsor-or-admin (read live from registry.getPolicy(p).sponsor)
                                 Requires: policy.paymaster == address(this) (binding check, cf. setPolicyAllowed :873–881)
                                 Failed/unreadable reservation read → revert fail-closed (never read as 0).
                                 Codeless reservation pointer with non-zero address → revert (misconfiguration).
withdrawFromEntryPoint(to, amt): requires amount ≤ F − R   (REVISED gate — stronger than the 8.5.1 design's F gate; §5 M3)
                                 ΔD = −amount; ΔE = 0; ΔF = −amount; ΔR = 0; ΔΨ = −amount, but Ψ ≥ 0 preserved by the gate
                                 (Current code GasPassPaymaster.sol:974–980 is UNGATED — the live hole, Accounting §1.5 path 6.)
```

- The `F − R` gate (not `F`) is load-bearing: withdrawing down to `F = 0` while `R > 0` would leave live reservations with no float backing their revert exposure. The gate is evaluated against live `balanceOf` in the same transaction as `withdrawTo`; a revert rolls the withdrawal back.
- `withdrawEscrow` moves both sides equally, so it can never repair a broken `F` (it preserves the gap) and never breaks a healthy one — but it **can** strand a settling op if the gate reads a stale `R` (see Attack Analysis RD-4 pointer swap-back, closed by M2).

### Eq. 10 — Funding

```
fundPolicy(p) [payable, msg.value = v]:
    requires policy exists; caller sponsor-or-admin; policy.paymaster == address(this);
    requires policy.requiresReservation == true (D-1, §5 M5)
    requires policy.maxGasPerTx ≤ ESCROW_MAX_GAS_PER_TX (proposed cap; §8)
    ΔD = +v; ΔE_p = +v; ΔF = 0; ΔR = 0; ΔΨ = 0
    Atomic: entryPoint.depositTo{value: v}(address(this)) AND escrowFunded[p] += v, E += v in one tx.
    (depositTo makes no external call back into the paymaster — no reentrancy split; Accounting §1.1.)
creditEscrowFromFloat(p, amount):
    requires amount ≤ F − R (REVISED — stronger than the 8.5.1 design's F ≥ amount; same reasoning as eq. 9)
    requires policy.requiresReservation == true (closes D-1 Gap 1 — the 8.5.1 design omitted this check)
    ΔD = 0; ΔE_p = +amount; ΔF = −amount; ΔR = 0; ΔΨ = −amount, preserved by the gate
depositToEntryPoint(amount) / direct entryPoint.depositTo(paymaster) / receive():
    ΔD = +amount; ΔE = 0; ΔF = +amount. Creates unattributed float only — never spend authority
    (validation admits only against escrow, check 9b; a native transfer changes neither the ledger nor the deposit).
```

### Eq. 11 — The float-lock gate (reserve time; the load-bearing solvency check)

```
reserve(userOpHash, p, user, amount, streamId, expiresAt):
    requires amount = W'_i for the op to be validated under this reservation (SDK reserves exactly W')
    requires amount ≤ E_p − R_p        (escrow conjunct — the reservation cannot commit escrow that does not exist)
    requires amount ≤ F − R            (FLOAT-LOCK conjunct — NEW; the reservation cannot commit revert
                                        exposure the float cannot absorb)
    requires policy.requiresReservation == true (else the op cannot validate under this policy at all — M5)
    requires the existing checks unchanged: duplicate-hash, amount > 0, expiry in (now, now + 3600],
        policy active, amount ≤ maxSpendPerTx (if ≠ 0), stream ownership, quota/daily/budget, live-count ≤ 10
    effect: R_p += amount; R += amount; ΔF = 0; ΔΨ = −amount, preserved by the gate (F − R ≥ amount ⇒ Ψ ≥ 0 after)
    failure mode: any failed/unreadable read of D, E or R reverts fail-closed (never treated as 0).
```

- The gate reads live `D` (`entryPoint.balanceOf(paymaster)` via the paymaster), live `E` (`paymaster.totalEscrowOutstanding()`), and local `R`. All three are single-transaction reads; there is no interleaving between the check and the `R += amount` write (same transaction, no value-moving external call in between).
- **Why the gate lives in `reserve()`, never in validation:** validation is `view` and runs twice per op (off-chain simulation, on-chain re-validation) with all bundle validations reading the **same** pre-execution state (two-loop `handleOps`). A validation-time float check would admit N concurrent ops against the same `F`. `reserve()` is a state-changing transaction: concurrent `reserve()` calls are ordered by the chain, each evaluates `F − R` against the previous calls' committed state, and reverts if it no longer fits. The float check is enforceable **only** at reserve time. Any design that puts the float check in validation alone is unsound for the same reason the quota check alone is unsound. (Coordinator note D-C4: the Sergeant 3 validation-time float gate C-6 is NOT adopted — it is redundant given M3 + the withdrawal gates, and it costs ~7k validation gas; `H_MIN_FLOAT` remains a monitor/runbook liveness target, §8.)
- Cost: `reserve()` gains two cross-contract view reads (paymaster `totalEscrowOutstanding` + `balanceOf`) plus the escrow conjunct. Budget: standalone `reserve()` tx, bound 400,000 (`tests/gas/ReservationGas.t.sol:87–91`; measured 365,409 cold, 34,591 headroom). The added cost **must be measured** (see §9); it is not assumed to fit.

### Eq. 12 — Concurrent UserOperations (one bundle, N ops)

```
For ops i = 1..N in one bundle, each holding a live reservation with lock W'_i:
  Σ_i (settled debits) = Σ_{i settled} S'_i ≤ Σ_i W'_i ≤ R ≤ E_p   (per policy; reserve gate eq. 11)
  Σ_i (deposit charges) = Σ_{i settled} A_i + Σ_{i reverted} A_i
  ΔF = Σ_{settled} (S'_i − A_i) − Σ_{reverted} A_i
  ΔΨ = Σ_{settled} [(S'_i − A_i) + W'_i] + Σ_{reverted} [−A_i + W'_i] ≥ 0   (per-op lemmas, eq. 1–2)
```

- The (N−1)·`maxSpendPerTx` race bound from the 8.5.1 design is **superseded** for escrowed policies: under mandatory reservation + the float-lock gate, concurrent ops cannot overspend escrow (each settles at most its reserved amount, and reservations sum to at most `E_p`) and cannot break `F ≥ 0` (each revert is covered by its own lock, and `Ψ ≥ 0` is preserved per op, hence in sum). The race bound survives only as the bound on **how many** ops can be concurrently live (bounded by `R ≤ E_p` and by `F − R`), not as a bound on overspend.
- Across bundles: a second bundle's validation runs after the first bundle's execution (separate transactions, chain-ordered), so it sees the first bundle's settlements and updated `R`/`E`. The residual unmined window (two bundles simulated against the same snapshot) is closed on-chain: the second bundle's re-validation reads live state and fails any op whose reservation no longer fits (AA33/FailedOp → whole `handleOps` reverts, no charge).

---

## 3. Two impossibility theorems (why the 8.5.1 design could not work, and what no A-P design can do)

### Theorem 1 — Strict I-E2 is unachievable under the 8.5.1 design as specified (refutation, already proven by 8.5.1-D; restated as the starting point)

With zero float (`F = 0`, i.e. `D = E`), a single reverted `postOp` breaks `totalEscrowOutstanding ≤ balanceOf(paymaster)`: `ΔD = −A_i < 0`, `ΔE = 0`, so `F' = −A_i < 0`. The 8.5.1 design's own §3(g)(3) admits this and its §3(e) test admits the deposit can be charged beyond escrow by up to `1 × maxSpendPerTx` — direct self-contradictions with §4. A second, independent counterexample needs no revert at all: a successful op on a large-`maxGasPerTx` policy charges `A_i > S_i` via the 10% penalty (eq. 5), so `F` falls on the success path too. **I-E2 as stated in 8.5.1 ("at every block") is false; no re-audit can revive it without changing the mechanism.** The remainder of this document does not re-litigate this — it replaces the mechanism.

### Theorem 2 — No paymaster-state mechanism can attribute a reverted `postOp` charge after the fact (the attribution impossibility)

After a `postOp` revert in EntryPoint v0.7, **no paymaster storage records that the charge occurred**: the entire `postOp` frame rolls back (F1), the EntryPoint's only records are **logs** (`PostOpRevertReason`, `UserOperationEvent(success=false)`), and the EVM cannot read logs as contract state. The op cannot be re-executed (F2, nonce consumed). Therefore:

1. No on-chain function can compute "which policy's op reverted and for how much" from contract state alone. Any on-chain write-off / haircut / headroom-reduction that claims to attribute a reverted charge **necessarily trusts its caller** (a reconciler, owner, or admin role) to report the true `(policyId, userOpHash, A_i)` from off-chain event observation. It cannot be trustless in pure EVM.
2. No monitoring-only remedy can work: validation reads only on-chain `escrowAvailable`; an off-chain "reduced headroom" that is never written on-chain changes nothing about what `_checkSpending` admits. The 8.5.1 §3(g)(3) remedy ("reduce the affected policy's spendable headroom off-chain") is unenforceable as stated and must be replaced by an on-chain mechanism (M3 float-lock, §5) or by a mechanism that makes the remedy unnecessary.
3. `try/catch` cannot help: the revert that matters is the **whole-`postOp`** revert, which happens outside any try/catch the paymaster controls (the EntryPoint's `try postOp` is the only catcher, and it does not call back). A try/catch **inside** `postOp` around `_debitEscrow` would convert the loud revert into a silent non-debit — strictly worse (the spend would be unrecorded **and** the reservation would settle, freeing the collateral for a second spend). The reverting debit (D-3) is correct; it must stay reverting.

**Consequence.** A design that claims *strict per-policy isolation* — "policy P's reverts can never affect policy Q's escrow claims, with no trusted party and no shared buffer" — is **impossible** under Option A-P (one shared deposit, ledger-only escrow). The shared deposit is fungible; the charge is unattributed by construction. What **is** achievable, and what §5–§6 prove, is the weaker but precise property: **global solvency** (`D ≥ E` always) **plus bounded, attributed loss** (every revert is pre-funded by a float lock, bounded by the op's own reservation). The distinction between solvency (provable, §6) and strict per-policy liveness isolation (impossible, Theorem 2) must be carried into the verdict — see Open Risks U-6. If the deployment requires strict isolation **including liveness** (P's reverts can never delay or block Q's ops), the answer is Option B (one paymaster per policy, separate deposits), not a stronger A-P.

---

## 4. The revised invariant (what replaces I-E2)

### I-E2-R (replaces I-E2) — global deposit solvency

> **For all times `t` (every block boundary and every intra-block state after each transaction): `D(t) ≥ E(t)`, i.e. `F(t) ≥ 0`.**

Equivalently: total outstanding escrow claims never exceed the EntryPoint deposit. The statement is the same inequality as I-E2; what changes is the **mechanism that enforces it** (§5) and the **proof** (§6). I-E2-R is **not** claimed "at every block" as a hope — it is proven from the mechanism's transaction-level case analysis.

**Coordinator note D-C1 — relation to I-E2\* (Sergeant 3, §6.1).** Sergeant 3 states the same inequality as the bounded-drift invariant I-E2\*, with the drift equation `F_t = F_0 − Σ_revertedOps finalCharge − Σ_successfulOps max(0, δ) + Σ_successfulOps max(0, −δ)`, where `δ = finalCharge − settledCost` per op. I-E2-R and I-E2\* are the same claim; I-E2\* is the **dynamics** (how `F` evolves per op) and I-E2-R is the **invariant** (what the mechanism proves). The two formulations are adopted together: the drift equation describes the motion, the induction in §6 proves the bound. The conditions Sergeant 3 attaches to I-E2\* — (a) per-op drift bound, (b) residual reverts bounded, (c) float admission gate — are exactly M6 (§5, proves (a) via `S' ≥ A`), the residual-revert table (Architecture Comparison §1.2, proves (b)), and M3 (§5, proves (c) at reserve time rather than at validation — see D-C4).

### Auxiliary invariants (all required by the proof; all on-chain checkable except I-Ψ*)

| # | Invariant | Enforcement (on-chain) |
|---|---|---|
| I-E1 | Per-policy solvency: `E_p(t) ≥ 0` for every `p`, i.e. `escrowSpent[p] ≤ escrowFunded[p] − escrowWithdrawn[p]`. | `_debitEscrow` hard floor (reverts if `S'_i > E_p`); `withdrawEscrow` availability gate (eq. 9). |
| I-E4′ | Reservation coverage: `R_p(t) ≤ E_p(t)` for every `p`. | `reserve()` escrow conjunct (eq. 11); settlements release `R` by at least as much as they debit `E` (`reservedAmount ≥ S'_i`); withdrawals take only from `U_p = E_p − R_p`. |
| I-S′ | Settlement exactness: every settled op debits exactly `S'_i` from exactly one policy (the pinned `ctx.policyId`), with `S'_i ≥ A_i` (eq. 6). | `_debitEscrow(S'_i)` placed after `_debitStream`, before the try/catch record (D-3/D-4, order unchanged). |
| I-L | Float-lock admissibility: every live reservation was created when `F − R ≥ reservedAmount` held (eq. 11). | `reserve()` gate; `R` maintained O(1) in the reservation contract. |
| I-Ψ* | Master lemma (proof-only): `Ψ(t) = F(t) − R*(t) ≥ 0`. Implies I-E2-R since `R*(t) ≥ 0`. | Proven by induction over transactions (§6); **not** asserted as an on-chain check (`R*` is not readable on-chain). The on-chain proxy is `F − R ≥ 0` at reserve time (I-L), which is strictly stronger than needed at that moment (`R ≥ R*`). |
| I-NR | No replay: no `userOpHash` can be reserved twice, settled twice, or charged twice. | `ReservationAlreadyExists` on re-reserve (`SponsorshipReservation.sol:490`); terminal reservation statuses are permanent; account nonce (EntryPoint); `settled[]` guard (defence in depth only). |

**What I-E2-R does not claim.** It does not claim that policy Q's ops can always be admitted (liveness): after P's reverts consume float, `F − R` can fall below `W'_i` for Q's next reservation, and `reserve()` will revert until float is topped up or locks expire (≤ 1 h) — see §10. It does not claim the float is fairly attributed without a write-off: without one, P's revert cost is socialised to the shared float (see D-C3: no on-chain write-off is adopted; recovery is expiry + top-up). I-E2-R is a **solvency** invariant, not a liveness or fairness invariant. The design must say so in the verdict.

---

## 5. The mechanism package (M0–M8) — exact function, state, and check for each

Every mechanism below is on-chain. Off-chain monitoring appears only as an **alerting** layer (it may page an operator to top up float); no solvency property depends on it. Where a mechanism requires a role, the role's power is bounded in the mechanism itself.

**Coordinator note on M4 (D-C3).** Sergeant 1 specified M4 (bounded trusted-reconciler write-off) and Sergeant 3 rejected any on-chain write-off. The coordinator adopts Sergeant 3's position: **M4 is NOT adopted.** Rationale: M4 is not load-bearing for solvency (Sergeant 1's own statement); it introduces a trusted role with the power to haircut sponsors' claims (bounded per-hash, but real); the alternative — stuck locks expire in ≤ 1 h and float is topped up by the owner — is fully sufficient for recovery and introduces no new trust. The master proof in §6 holds without M4 (the write-off row only increases `Ψ`; removing it does not break the induction). M4 is recorded here as considered-and-rejected, with its specification preserved in the Sergeant 1 draft for the re-audit to examine. Recovery after a revert is therefore: (1) wait for expiry, `releaseExpired` (permissionless) frees the stuck lock; (2) owner tops up float via `depositToEntryPoint`. Solvency does not depend on either step.

### M0 — Deployment precondition: pause, drain the mempool, then fund (closes the pre-deployment in-flight hole)

- **Problem.** The proof (§6) assumes every op that can charge `D` holds a float lock. Ops validated before the escrow code ships (legacy, non-reserved, non-escrowed) hold no lock. A legacy op included after the first escrow funding can charge `D` with no lock and break `F ≥ 0` (worked example: `D = 100`, legacy prefund 140 validated when `D` was 200, escrow funded +50, legacy op reverts for 140 → `D = 10`, `E = 50`, `F = −40`).
- **Mechanism.** Before the first `fundPolicy`/`creditEscrowFromFloat` on a deployment, the operator MUST: (1) call `paymaster.pause()` (rejects all new validations, `GasPassPaymaster.sol:947`); (2) wait out the bundler mempool TTL and verify via the monitor that no UserOp naming this paymaster remains unincluded (no on-chain check can prove this — it is a **deployment procedure**, and it is the **only** off-chain-dependent step in the package, confined to deployment, not to ongoing solvency); (3) assert `F ≥ 0` and `R = 0` in `VerifyDeployment`; (4) fund float (`depositToEntryPoint`) to the §8 target; (5) fund escrow; (6) `unpause()`. Any paymaster replacement follows the same procedure with the old paymaster drained first (withdraw all escrow to zero, wait for all reservations to settle/expire, then re-point the policy's `paymaster` binding — itself a loosening update requiring PAUSED).
- **Check.** `VerifyDeployment` asserts `totalEscrowOutstanding == 0` and `reservedByPolicy == 0` for every known policy **before** first funding, and `F − R ≥ W'_max` for each active policy **after** float funding. If the deployment cannot pause (e.g. live traffic that must not stop), the alternative is to fund escrow **only** via `fundPolicy` while `F` is kept ≥ the maximum legacy prefund exposure — which is not enumerable on-chain — so the pause-and-drain is the only defensible procedure. Record this as a deployment blocker, not a runbook nicety.

### M1 — Reservation lifecycle hardening: `Reserved` is the only validatable state; `Reserved` cannot be released (closes RD-1, RD-2, RD-3)

- **State change (reservation contract).** `markValidated(userOpHash)` (currently `SponsorshipReservation.sol:565`, reserver-only) becomes callable by **reserver OR the reservation's own user** (`reservers[msg.sender] || msg.sender == r.user`, mirroring `release()` `:578–590`). Rationale: self-reserved ops have no reserver to call it; without the user path, self-reserve could never validate under the new rule.
- **Check 1 — validation requires `Reserved`.** `_requireReservationIfMandatory` (`GasPassPaymaster.sol:2258`) must require `hasValidReservation(...) == true` **and** `getReservation(userOpHash).status == Reserved` (new read, or an extended `hasValidReservation` that returns false for `Pending`). A `Pending` reservation no longer satisfies a mandatory policy. The SDK/bundler flow becomes: `reserve()` → `markValidated()` → simulate → submit. An op simulated before `markValidated` fails validation (reverts in simulation **and** in the on-chain re-validation inside `handleOps` — a submitted unmarked op fails the whole `handleOps` with `FailedOp`, charging nothing).
- **Check 2 — `release()`, `releaseAll()`, `markFailed()` revert for `Reserved`.** `release()` (`:578`), `releaseAll()` (`:600`), `markFailed()` (`:634`) gain: `if (r.status == ReservationStatus.Reserved) revert ReservationIsValidated(userOpHash)` (new error). `Pending` reservations may still be released/failed (no op can have validated against them — Check 1). `releaseExpired()` (`:618`) is unchanged: it frees only **expired** reservations, and an expired op cannot be included (its `validUntil` is clamped to the past `expiresAt`, EntryPoint AA32). `settle()` (`:659`, paymaster-only) is unchanged and accepts `Pending` or `Reserved` (defence in depth: an op that settled without `markValidated` — impossible under Check 1 via `handleOps`, reachable only via a direct `postOp` call — still settles rather than stranding funds).
- **Why this closes the drain loop.** The loop's step 2 (user releases their own reservation after validation) becomes impossible: after validation the reservation is `Reserved`, and `release()` reverts. Step 3 (sponsor withdraws the freed escrow) therefore cannot free the op's own cover: `withdrawEscrow` is gated by `U_p = E_p − R_p` and `R_p` still contains the op's `W'_i`. At inclusion, `_debitEscrow(S'_i)` succeeds (`S'_i ≤ W'_i ≤ E_p` by I-E4′ and eq. 6). The revert in step 4 cannot be manufactured by withdrawal. See Attack Analysis RD-1 for the full sequence and the remaining revert causes (which M3, not M1, covers).

### M2 — Pointer pinning while escrow is outstanding (closes RD-4, RD-5, RD-6)

- **Check (paymaster).** `setRegistry(address)` (`GasPassPaymaster.sol:818`), `setReservation(address)` (`:847`), `setStreamController(address)` (`:835`), `setDefender(address)` (`:826`) each gain: `if (totalEscrowOutstanding > 0) revert PointersPinnedWhileEscrowOutstanding()` (new error). `address(0)` is no exception — zeroing a pointer while escrow is outstanding is the swap-away half of the swap-back attack.
- **Check (reservation contract).** `setRegistry(address)` (`SponsorshipReservation.sol:434`), `setPaymaster(address)` (`:451`), `setStreamController(address)` (`:449`) each gain: `if (paymaster.totalEscrowOutstanding() > 0) revert PointersPinnedWhileEscrowOutstanding()`, where `paymaster` is the stored paymaster address. A failed/unreadable read (codeless paymaster, non-conforming paymaster) reverts fail-closed. `setReserver` (`:459`) is **not** pinned (reservers cannot move funds; they can only create reservations bounded by eq. 11 — but see Attack Analysis RD-2 residual on reserver griefing).
- **Check (defender + stream controller — D-C7).** The defender and stream controller store **no** paymaster pointer, so the freeze as stated cannot be written for their `setRegistry`/`setSpender`. Add `address public immutable escrowPaymaster` to both contracts, set at construction (single-paymaster topology — the deployment this project uses). Their `setRegistry`/`setSpender` revert while `IPaymaster(escrowPaymaster).totalEscrowOutstanding() > 0`, fail-closed on unreadable. If the coordinator rejects new state, or the deployment shares one defender across paymasters (where this is inapplicable): timelock-only changes + monitor alert, recorded as residual R5 (delayed + visible, not prevented).
- **Migration procedure (the price of the pin).** To re-point any pointer: (1) pause the paymaster; (2) withdraw all escrow (`withdrawEscrow` for the unreserved part; wait for live reservations to settle or expire, then withdraw the rest) until `totalEscrowOutstanding == 0`; (3) re-point; (4) re-fund; (5) unpause. `VerifyDeployment` asserts the pointers match the deployed wiring whenever `E > 0`. Legitimate redeployment is slower; that is the cost of closing G-1/G-2/G-3 on-chain rather than by owner promise.
- **Note on `setRegistry` in the paymaster vs the registry's own admin.** The pin covers the paymaster's *pointer* to the registry. It does not (and cannot) cover the registry contract's own admin changing policy data — that is M5's territory (§5, M5).

### M3 — Float-lock at reserve + revised withdrawal/float-credit gates (the solvency core)

- **State (reservation contract, new).** `uint256 _totalFloatLocked` (global `R`, O(1)) and `mapping(bytes32 => uint256) _floatLockedByPolicy` (`R_p`, O(1)). Incremented in `reserve()`, decremented in `settle()` / `_release()` / `markFailed()`. These **duplicate** the existing `_reservedByPolicy` aggregate in value; they are named separately so the float-lock accounting is auditable independently of the quota accounting, and so a future quota change cannot silently change the solvency gate. (Implementation may alias them to the same storage with a documented invariant `R == _totalFloatLocked`; the design requires the equality to be asserted in tests, not assumed.)
- **Check (reserve).** Eq. 11, both conjuncts, evaluated against live `D`, live `E`, live `R`. Reads: `paymaster.totalEscrowOutstanding()` and `entryPoint.balanceOf(paymaster)` (via the paymaster's `getDeposit()` view or directly — specify the paymaster view to keep the reservation contract's EntryPoint dependency to one address). Any failed/unreadable read reverts. New error: `InsufficientFloatForReservation(amount, availableFloat)` where `availableFloat = F − R`.
- **Checks (withdrawals).** `withdrawEscrow` gate unchanged in form (`amount ≤ U_p`), but `U_p` now uses the M1-hardened `R_p`. `withdrawFromEntryPoint` gate strengthened to `amount ≤ F − R` (eq. 9). `creditEscrowFromFloat` gate strengthened to `amount ≤ F − R` (eq. 10).
- **Why this is the solvency core.** Every future `D` charge is either a settling op (covered by its own escrow debit, `S' ≥ A`) or a reverting op (covered by its own lock, `A ≤ W'`, and the lock was created only when `F − R` could absorb it) or a gated withdrawal (checked against `F − R`). The proof is §6.

### M5 — Persistent D-1 + persistent policy-shape gates (closes D-1 Gaps 1–2 and the sponsor/paymaster-change theft, RD-8, RD-16)

- **Check (funding paths).** `fundPolicy` keeps `requiresReservation == true` (existing D-1). `creditEscrowFromFloat` **gains** the same check (closes Gap 1: allowlist-at-zero → fund-via-float). `setPolicyAllowed` keeps its check (allowlisting a funded non-reservation policy reverts) **and** gains a re-check on the allowlist path for already-funded policies (if `E_p > 0` and `!requiresReservation`, revert — the allowlist is the last gate before spend, and a policy funded before a flip must not become spendable).
- **Check (registry `updatePolicy`, `GasPassRegistry.sol:417–447`).** The registry must refuse any update that, while `E_p > 0`, would: (a) flip `requiresReservation` true→false; (b) change `sponsor`; (c) change `paymaster`. Mechanism: the registry reads the policy's bound paymaster (`stored.paymaster`) and calls `IPaymasterEscrow(stored.paymaster).escrowOutstanding(policyId)` (new paymaster view returning `E_p`; returns 0 for policies with no escrow). If the paymaster is codeless or does not implement the view, the update **reverts** fail-closed for (a)–(c) (a legacy paymaster that cannot answer the escrow question cannot be the target of a shape-changing update while the policy is live — the operator must drain escrow first, which is observable). Tightening updates (lower caps, shorter expiry, removing targets, turning reservation ON) are unaffected and take effect immediately as today. The `isLoosening` check (`SponsorshipPolicy.sol:208`) already treats the reservation flip as loosening (PAUSED required); M5 adds the **escrow-outstanding** bar on top of the pause requirement — a pause alone no longer suffices to flip a funded policy.
- **Second closer (adopted, D-7).** The `maxSpendPerTx` cap for escrowed policies, named but not adopted in 8.5.1 (`OPTIONS_COMPARISON.md` §2.5), is adopted: D-7a (mandatory) `maxSpendPerTx ≠ 0` for any policy with `E_p > 0`, enforced at funding, at `updatePolicy` (§5 M5 table), and at validation (E8, see Escrow Design §3); D-7b (mandatory, D-C6) `maxSpendPerTx ≤ MAX_ESCROWED_MAX_SPEND = 1 × WORST` (0.00122 ether at the 700k floor), enforced at funding and validation. Rationale: `maxSpendPerTx = 0` (unlimited) makes `W'_i` bounded only by `maxGasPerTx × maxFeePerGas`, i.e. by the op's own declared limits — the per-op lock is then bounded only by the escrow itself, and a single op can lock the entire float. A finite cap makes the per-op exposure enumerable. (The escrow check itself never reads the cap — invariant (c), separate conjunct, is preserved: the cap bounds the *op size*, the escrow bounds the *total*.) Policies needing a per-op spend above 1 × `WORST` use Option B.
- **Check (`activatePolicy`).** `activatePolicy` (`GasPassRegistry.sol:364`) gains no escrow gate (the X17 `activatePolicy` gate is **dropped**: activation of a funded non-reservation policy is already harmless because `setPolicyAllowed` and validation both enforce D-1; adding a third gate adds a failure mode without closing a path — the policy cannot spend without the allowlist, and the allowlist enforces D-1). Sergeant 2 recommends the `activatePolicy` gate as defence-in-depth (E6); it is adopted as recommended, not load-bearing.

### M6 — Revised debit `S'` and revised worst-case `W'` (closes the penalty drift; §2 eq. 6)

- **State (paymaster context, extended).** `PostOpContext` (`_decodeContext`, `GasPassPaymaster.sol:2465`) gains `callGasLimit` (pinned at validation from the parsed op). The context is produced by validation and consumed by `postOp`; pinning the limit there (rather than re-reading it) is the R-1 pattern (pinned, not current). Cost: one extra context word (~32 bytes calldata); measured by G-8.
- **Check (validation, check 9b).** `_checkSpending` (`GasPassPaymaster.sol:1604`) gains the escrow conjunct (unchanged from 8.5.1 in shape): `if (W'_i > escrowAvailable(policyId, userOpHash)) revert InsufficientEscrow(W'_i, escrowAvailable)`, where `escrowAvailable = E_p − reservedForExcluding(...)` (own reservation excluded, existing semantics) and `W'` is the revised worst-case (§1). The check is unconditional and independent of quota/budget (invariant (c)).
- **Debit (`postOp`).** `_debitEscrow(policyId, S'_i)` (new internal, reverting, D-3) placed after `_debitStream` and before the try/catch `registry.recordSpend` (order unchanged from 8.5.1 §0.4). `S'_i` is computed from the pinned `callGasLimit`, the pinned `postOpGasReserve`, and `actualUserOpFeePerGas`. `SpendSettled` reports `S'_i` (via `streamPortion + basePortion == S'_i` — the split is unchanged; the stream absorbs `min(S'_i, streamAvailable)` first, D-4 full-cost debit preserved).
- **`reserve()` amount.** The SDK reserves exactly `W'_i` (the validation worst-case), not `W_i`. `hasValidReservation`'s `minAmount` becomes `W'_i` (passed by `_requireReservationIfMandatory`, `GasPassPaymaster.sol:2258`).
- **Complementary bound (D-C2).** Validation additionally enforces, for escrowed policies, `userOp.callGasLimit ≤ MAX_ESCROWED_CALL_GAS` (recommended 500,000 gas; new error `CallGasLimitExceedsEscrowedBound`). This bounds `PEN_MAX_i` and keeps `S'` enumerable; it is a planning/capacity bound, NOT load-bearing for solvency given M6 (the `S' ≥ A` proof does not need it). The drift inequality behind the cap (`δ ≤ 0.1·callGasLimit − 0.9·postOpSlack + overhead < 0` provided `overhead < 28,200`) must be re-derived from the G-8 overhead measurement (test 19); if the measured overhead forces the cap below legitimate needs, the cap moves — the inequality is stated so the implementer can re-derive it instead of trusting it.

### M7 — Stream pause/cancel lock while reservations are live (closes RD-7; defence in depth, NOT load-bearing for solvency)

- **State (reservation contract, new).** `mapping(bytes32 => uint256) _liveByStream` — count of live (Pending/Reserved) reservations naming each `streamId`. Incremented in `reserve()`, decremented in `settle()` / `_release()` / `markFailed()`. (O(1); the reservation already stores `streamId` per hash.)
- **View (reservation contract, new).** `liveByStream(bytes32 streamId) external view returns (uint256)`.
- **Check (stream controller).** `pauseStream(bytes32)` (`GasStreamController.sol:257`) and `cancelStream(bytes32)` (`:359`) gain: `if (reservation.liveByStream(streamId) > 0) revert StreamHasLiveReservations(streamId)` — where `reservation` is a controller-stored pointer to the reservation contract, set at deployment. If the pointer is `address(0)` (no reservation layer configured), the check is skipped (no escrowed policy can validate without the layer, so no escrow risk exists). If the pointer is set but codeless/unreadable, the call **reverts** fail-closed. `unpauseStream` is unaffected (unpausing can only help settlement).
- **Status.** M7 is **recommended but not load-bearing**: a stream-cancel revert is already covered by the float-lock (M3) as an ordinary revert (eq. 2), bounded by `W'_i`. M7 additionally prevents an owner error (or a compromised stream owner) from **consuming float** on purpose or by accident. If the coordinator rejects the controller↔reservation coupling, M7 may be dropped **without** breaking I-E2-R — but the drop must be recorded as an accepted residual (owner-triggered float consumption up to `W'_i` per live reservation, bounded by `R*`), not silently omitted. `setStream`/`clearStream` in the paymaster (`GasPassPaymaster.sol:927` / `:941`) are covered by M2's pin (they change stream wiring while escrow is outstanding only via the pinned pointer — note `setStream`/`clearStream` themselves are **not** pointer changes; they change the `streamOf` link. A link change takes effect at the next validation and cannot reroute an in-flight op (R-1 pinning in context); a link change that **unlinks** a stream with live reservations would make future validations base-only while in-flight ops still settle against the pinned stream — which is safe (the pinned stream is still debited in `postOp`). No additional gate is needed; record this reasoning.)

### M8 — (Removed — see D-C3)

M8 in the Sergeant 1 draft was the `writeOff` role discipline supporting the rejected M4. With M4 not adopted, M8 is deleted. No reconciler role exists in the revised design.

---

## 6. Master proof — `Ψ(t) ≥ 0` implies I-E2-R (induction over transactions)

**Lemma (per-op).** For every UserOp `i` that is charged `A_i` by the EntryPoint (settled or reverted), `A_i ≤ W'_i`, and the op held a live reservation with `reservedAmount ≥ W'_i` at inclusion. *Proof.* `A_i ≤ prefund_i = fullCost_i ≤ W_i ≤ W'_i` (eq. 3, §1). The reservation: M1 Check 1 requires status `Reserved` with `reservedAmount ≥ W'_i` at on-chain re-validation inside `handleOps` (the same transaction as execution — nothing can change the reservation between re-validation and `postOp` except `postOp` itself, and M1 Check 2 forbids release/markFailed for `Reserved`, M2 forbids pointer swaps while `E > 0`, and expiry is excluded by the `validUntil` clamp + AA32). ∎

**Lemma (success).** A settling op changes `Ψ` by `ΔΨ = (S'_i − A_i) + W'_i ≥ 0`. *Proof.* `S'_i ≥ A_i` (eq. 6); the op leaves `R*` (it was charged), so `−R*` contributes `+W'_i`. ∎

**Lemma (revert).** A reverting op changes `Ψ` by `ΔΨ = −A_i + W'_i ≥ 0`. *Proof.* `ΔF = −A_i` (eq. 2); the op leaves `R*` (F2 — it can never be charged again), so `−R*` contributes `+W'_i`; `A_i ≤ W'_i` by the per-op lemma. ∎

**Theorem (I-E2-R).** `Ψ(t) ≥ 0` for all `t`, hence `F(t) ≥ R*(t) ≥ 0`, hence `D(t) ≥ E(t)`.

*Proof by induction over transactions, from the M0 initial state (`E = 0`, `R = 0`, `F = D ≥ 0`, `Ψ = F ≥ 0`).* Each transaction type (the exhaustive list of state-changing operations on `D`, `E`, `R`, `R*`):

| Transaction | `ΔF` | `ΔR*` | `ΔΨ` | Why `Ψ ≥ 0` is preserved |
|---|---|---|---|---|
| `reserve(amount)` | 0 | `+amount` (new not-yet-charged lock) | `−amount` | Gate eq. 11 requires `F − R ≥ amount`; `R ≥ R*` (on-chain `R` includes dead locks, `R*` does not), so `F − R* ≥ F − R ≥ amount`; `Ψ` after `≥ 0`. |
| `postOp` success (op `i`) | `S'_i − A_i ≥ 0` | `−W'_i` | `≥ 0` | Success lemma. |
| `postOp` revert (op `i`) | `−A_i` | `−W'_i` | `−A_i + W'_i ≥ 0` | Revert lemma. |
| `settle()` alone (no `postOp`) | 0 | 0 | 0 | Unreachable except via `postOp` (`onlyPaymaster`); counted inside the `postOp` rows. |
| `release()` / `releaseAll()` / `releaseExpired()` / `markFailed()` (no charge) | 0 | `−W'_i` or 0 | `≥ 0` | A released reservation's op was never charged (M1: `Reserved` cannot be released; `Pending` cannot have validated; expired cannot be included — AA32). Removing it from `R*` can only increase `Ψ`. |
| `fundPolicy(v)` | 0 | 0 | 0 | Both sides `+v`. |
| `creditEscrowFromFloat(amount)` | `−amount` | 0 | `−amount` | Gate eq. 10 requires `F − R ≥ amount`; `R ≥ R*` ⇒ `F − R* ≥ amount`; `Ψ` after `≥ 0`. |
| `withdrawEscrow(amount)` | 0 | 0 | 0 | Both sides `−amount`. |
| `withdrawFromEntryPoint(amount)` | `−amount` | 0 | `−amount` | Gate eq. 9 requires `F − R ≥ amount` ⇒ `Ψ` after `≥ 0`. |
| `depositToEntryPoint` / direct `depositTo` / `receive()` | `+amount` | 0 | `+amount ≥ 0` | `Ψ` increases. |
| `updatePolicy` / `pause` / `revoke` / `activate` / pointer changes | 0 | 0 | 0 | M2/M5 forbid the shape changes that could break the lemmas while `E > 0`; pure status changes cannot charge `D` (a paused/revoked policy's op is rejected at on-chain re-validation — whole `handleOps` reverts, no charge). |
| Whole-`handleOps` revert (validation failure, AA95, `_compensate` failure) | 0 | 0 | 0 | Entire transaction rolls back, including prefund decrements. |
| Legacy / non-escrowed op charging `D` | `−A` | 0 | `−A` | **Excluded by M0 + check 9b.** No such op can exist after deployment: check 9b (unconditional, all policies) admits an op only against escrow, and M1 requires a reservation for every escrowed policy. Any op that could charge `D` without a lock is a pre-deployment legacy op, drained by M0. If M0 is skipped, this row breaks the proof — see §10. |

Since every row preserves `Ψ ≥ 0` and the initial state satisfies it, `Ψ(t) ≥ 0` for all `t`. Since `R*(t) ≥ 0`, `F(t) ≥ Ψ(t) ≥ 0`. ∎

**What the proof depends on (the load-bearing assumptions, stated plainly so the re-audit can check each):**
1. `OVH ≥` true `_postExecution` overhead (eq. 6) — **unmeasured** (§9, Open Risks U-1).
2. `reserve()` reads live `D`, `E`, `R` and the gate is evaluated in the same transaction as the `R += amount` write, with no value-moving call in between (eq. 11).
3. M1 Check 1 is enforced at **on-chain re-validation** inside `handleOps` (not only in off-chain simulation) — it is, because `_requireReservationIfMandatory` runs in `validatePaymasterUserOp`, which the EntryPoint calls on-chain per op in the validation loop.
4. M0 was performed (no pre-deployment in-flight legacy ops).
5. The EntryPoint is the canonical v0.7.0 (address `0x0000000071727De22E5E9d8BAf0edAc6f37da032`); in particular `A_i ≤ prefund_i` and the no-retry property hold. A different EntryPoint version invalidates eq. 3 and F1.
6. `maxFeePerGas` bounds the fee actually charged (`fee_i ≤ maxFeePerGas`) — EntryPoint `getUserOpGasPrice` (`EntryPoint.sol:1452–1476`).

---

## 7. The 11-scenario proof table (audit §4 scenarios, re-proven under I-E2-R)

`F`, `E`, `R`, `Ψ` are as in §1. "I-E2-R holds?" is evaluated from an entry state satisfying the §6 induction hypothesis.

| # | Scenario | `ΔD` | `ΔE` | `ΔF` | `ΔR` / `ΔR*` | `Ψ` | I-E2-R holds? |
|---|---|---|---|---|---|---|---|
| 1 | Successful UserOp + successful `postOp` | `−A` | `−S'` | `S' − A ≥ 0` (eq. 6) | `R −= reservedAmount`; `R* −= W'` | `+ (S'−A) + W' ≥ 0` | **Yes** — unconditionally (given OVH, §9). The penalty counterexample is closed by the `S'` debit. |
| 2 | UserOp execution revert + successful `postOp` | `−A` | `−S'` | `S' − A ≥ 0` | As (1) | `≥ 0` | **Yes** — identical to (1); no mode branch on the debit path (`GasPassPaymaster.sol:1958` gates only `recordFailure`). |
| 3 | First `postOp` revert (no retry exists) | `−A` | 0 | `−A` | `R` unchanged (stuck lock); `R* −= W'` | `−A + W' ≥ 0` | **Yes** — the float absorbs `A`, the lock `W'` covers it. (8.5.1: violated iff `A > F`. Revised: covered by construction.) |
| 4 | "Both attempts reverting" / low-prefund | `−A` (or `−prefund` on the low-prefund branch) | 0 | `−A` (or `−prefund`) | As (3) | `−A + W' ≥ 0` (resp. `−prefund + W' ≥ 0`, since `prefund ≤ W'`) | **Yes** — there is only one attempt; the low-prefund charge is the largest revert charge and is still `≤ W'`. |
| 5 | `InsufficientEscrow` at settlement | `−A` (via the revert path, eq. 2) | 0 | `−A` | As (3) | `≥ 0` | **Yes if reached; unreachable by construction** — under M1+M3+M5 the op's `W'` is locked and `S' ≤ W' ≤ E_p` at settlement (I-E4′ + eq. 6). If reached through an implementation bug, it degrades to scenario 3 (covered), never to an unbacked debit. The 8.5.1 test that *constructs* this by withdrawing the unreserved remainder is now unconstructible (the remainder excludes the op's own lock). |
| 6 | Stream debit failure (`StreamDebitFailed`, incl. owner pause/cancel) | `−A` | 0 | `−A` | As (3) | `≥ 0` | **Yes** — covered as an ordinary revert by the lock. M7 additionally prevents the owner from manufacturing it while reservations are live (defence in depth). |
| 7 | Reservation settlement failure (`settle()` reverts inside try/catch) | `−A` | `−S'` | `S' − A ≥ 0` | `R` unchanged (reverted `settle()` mutates nothing, `SponsorshipReservation.sol:659–703`); `R* −= W'` (op was charged) | `+ (S'−A) + W' ≥ 0` | **Yes** — the failure mode is a **reservation leak** (locked collateral until swept, ≤ 1 h), not a conservation break. The leaked lock stays in on-chain `R`, conservatively blocking new reserves. |
| 8 | Registry `recordSpend` failure (try/catch) | `−A` | `−S'` | `S' − A ≥ 0` | Settles normally | `≥ 0` | **Yes** — escrow (the binding constraint) is correct; the quota ledger understates the spend (`SpendRecordFailed`). Future admissions remain bounded by the escrow check at their own validation. |
| 9 | Owner withdrawal | `−amount` (separate tx) | `−amount` (`withdrawEscrow`) or 0 (gated `withdrawFromEntryPoint`) | 0 (escrow) or `−amount` (deposit, gated by `F − R`) | Unchanged | 0 or `−amount`, preserved by the gate | **Yes** — both gates preserve `Ψ ≥ 0`. The ungated current code (`:974–980`) and the pointer-swap bypass are closed by M2/M3 (see Attack Analysis RD-4–RD-5). Withdrawal can never repair a broken `F` (both sides move equally) — but `F` cannot break in the first place (§6). |
| 10 | Concurrent UserOperations (N in one bundle) | `−ΣA_i` | `−Σ_{settled} S'_i` | `Σ_{settled}(S'_i−A_i) − Σ_{reverted} A_i` | `R` releases per settled op; stuck per reverted op; `R* −= ΣW'_i` | `Σ per-op ΔΨ ≥ 0` | **Yes** — per-op lemmas sum. The bundle race is closed by the locks taken **before** the bundle (in `reserve()` txs), not by validation-time reads. |
| 11 | Bundle-level revert / whole-tx rollback | 0 | 0 | 0 | 0 | 0 | **Yes** — trivially (nothing happens). |

**Reading the table vs 8.5.1-D:** the audit's table had I-E2 holding unconditionally in exactly one scenario (11) and violated in (3), (4), (5), (6), (10). Under the revised mechanism it holds in **all eleven** — but the holding in (1), (2), (7), (8) depends on the **unmeasured** `OVH` (§9, Open Risks U-1), and the holding in (3)–(6), (10) depends on M1+M2+M3+M5 all shipping together. The mechanism is a package: dropping any one of M1/M2/M3 re-opens the corresponding audit finding. This is stated as a stop condition in Open Risks.

---

## 8. Minimum working float rule (replaces the audit's "F ≥ 1 × maxSpendPerTx per policy")

The audit's minimum-float rule (`F ≥ 1 × maxSpendPerTx` per active escrowed policy) is **adopted as a liveness floor, not as the solvency bound**. The distinction matters:

- **Solvency needs no fixed minimum.** The reserve gate (eq. 11) enforces solvency dynamically: if `F − R < W'_i`, `reserve()` reverts and no new exposure is created. A deployment with `F = 0` is solvent (nothing can be reserved, nothing can be charged beyond `E = 0`) — it is simply **useless** (no ops can validate). Solvency is enforced by the gate, not by a number.
- **Liveness needs a funded float.** For each active escrowed policy `p`, the operator should fund float such that at least one worst-case op can always be reserved:
  - **Liveness floor (per policy):** `F − R ≥ W'_{max,p}` at all times, where `W'_{max,p}` is the largest `W'` over the policy's admissible ops (computed from its `maxGasPerTx`, component caps, and the fee level the operator underwrites). At minimum: `F − R ≥ 1 × W'_{max,p}` per active policy. (This is the audit's rule, restated in `W'` units — `W'` exceeds `maxSpendPerTx` by the penalty/overhead margin and by the gas-limit dimension, so the `W'` form is the correct one.)
  - **Concurrency target:** `F − R ≥ N_{concurrent,p} × W'_{max,p}`, where `N_{concurrent,p}` is the operator's chosen concurrency (derivable from `MAX_LIVE_RESERVATIONS_PER_USER = 10` per user × expected concurrent users; the operator picks it, the monitor alerts when `F − R` falls below it).
  - **Runbook trigger (monitor, alerting only):** alert when `F − R < W'_{max,p}` for any active policy `p` (liveness floor breached — top up float via `depositToEntryPoint`). The alert is **not** a solvency control: solvency holds even while the alert is firing (new reserves simply revert).
  - **`H_MIN_FLOAT` (deployment constant):** `H_MIN_FLOAT = 10 × WORST` = 0.0122 ether at the 700k floor (0.0123 ether if the validation floor rises to 310k). It is the **monitor/runbook liveness target** (alert when `F < H_MIN_FLOAT`), NOT an on-chain validation gate (D-C4). It covers the simultaneous residual-revert exposure of 10 worst-case ops.
- **Fee-level honesty.** `W'` is denominated in wei and scales with `maxFeePerGas` (user-chosen per op). No fixed wei float target can be correct for all fee levels. The operator must size float from the fee level it underwrites (e.g. "concurrent `W'` at 10 gwei"), and the reserve gate enforces the actual bound at runtime. A fee spike does not break solvency (new reserves revert); it degrades liveness until float is topped up. State this in the runbook; do not state a single wei number as "the" float.
- **Caps that make the float enumerable.** `fundPolicy`/`creditEscrowFromFloat` revert unless `policy.maxGasPerTx ≤ ESCROW_MAX_GAS_PER_TX` and `policy.maxSpendPerTx != 0` and `≤ ESCROW_MAX_SPEND_PER_TX` (M5). Deployment parameters (D-C10): `ESCROW_MAX_GAS_PER_TX = 1,220,000` gas; `ESCROW_MAX_SPEND_PER_TX = 1 × WORST = 0.00122 ether` (at 700k/300k). Without the caps, a single op's `W'` is bounded only by its own declared limits and the escrow — the float target is still enforceable per-op by the gate, but the operator cannot plan concurrency. The caps are a planning requirement, not a solvency requirement.

---

## 9. Gas and floor preconditions (measurement items — none assumed)

| Item | What must be measured / decided | Status today |
|---|---|---|
| `OVERHEAD_BOUND` (`OVH`) | Measure the true `_postExecution` gas after the pre-`postOp` point (excluding `postOp` gas and penalty) on the binding path, and set `OVH` above the measured maximum with margin. Until measured, eq. 6 is **conditional** and I-E2-R is not fully proven. | **Unmeasured — verdict-blocking for full proof (Open Risks U-1).** G-8 test 19 measures it. |
| PostOp floor | 650k **fails** the ≥10% bar with the escrow debit under every estimate (8.14% at +7k; 6.45% at corrected +18k; 9.21% even without the debit — 8.5.1-D §1.2). 700k clears for A-P (14.70% / 13.99% / 13.13% at +7k/+12k/+18k; 12.41% at the corrected +23k debit — Gas Budget §3). **Decision (D-C10): raise to 700k with the MED-1 fix pass.** G-8 must measure the real debit on the **590,104 binding path** (`opReverted`, entitlement + stream split + reservation settle + defender reporting), not the 489,646 combined variant (100,458 cheaper — tripwire early-returns). | Decided: 700,000. |
| Validation worst case | 263,370 (not 246,683 — 8.5.1-D X1) + escrow check (~6.4k, three cold SLOADs) = **269,770, headroom 30,230 (10.08%)** — fits the 300k floor, marginal. Must be re-measured with check 9b (`W'` arithmetic included). G-2b rule: keep 300,000 iff G-8 test 16 measures ≤ 270,000; otherwise raise to `ceil(measured / 0.9)` rounded up to 10k (predicted 310,000). | To be measured (G-8). |
| `reserve()` budget | Standalone tx, bound **400,000** (not the 300k validation floor — 8.5.1-D X6; measured 365,409 cold, 34,591 headroom). The float-lock reads (eq. 11) + escrow conjunct + `liveByStream` counter (M7) consume headroom against **400k**. Must be measured; if it exceeds 400k, the bound — not the mechanism — must be revisited explicitly. | To be measured. |
| `WORST` test figure | `WORST = 0.00117 ether` (650k floor) re-derives to **0.00122 ether** at the 700k floor (8.5.1-D X16). All escrow tests must be written against the decided floor. | Decided (700k). |
| Debit cost | Corrected to **+19k (no event) to +23k (with event), cold** (Gas Budget F-GAS-2 — the audit's +14–18k omits the four cold SLOAD reads preceding the two SSTOREs). Floor verdict uses +23k. | Analytic; G-8 test 14 measures. |

**No figure in this document is an unmeasured estimate that a solvency property depends on, except `OVH`.** The `+19–23k` debit, the `+6.4k` validation check, and the `reserve()` additions are all flagged above as must-measure; none of them is load-bearing for the **proof** (the proof is about values, not gas) — but the proof's **realisation** is load-bearing on the floor: if the `S'` debit cannot fit under the decided postOp floor, `postOp` runs out of gas, every op reverts (scenario 3, covered by the lock — solvency holds, liveness fails). The floor decision is therefore a liveness gate, not a solvency hole, **provided** the debit is attempted (reverting) rather than skipped. It must never be made best-effort to fit the floor.

---

## 10. What the revised design does NOT guarantee (residuals — carry into the verdict)

1. **Cross-policy liveness coupling (residual, accepted by construction).** P's reverts consume the **shared** float `F`. While `F − R` is depleted, Q's `reserve()` reverts even though Q's escrow is intact and solvent. Duration: until float is topped up, or until stuck locks expire (≤ 1 h). Bound: Q is delayed, never debited; Q's `E_Q` is never reduced by P's ops. If the deployment requires P's reverts to be unable to delay Q at all, use Option B.
2. **Fairness without a write-off.** Without a write-off (D-C3), P's revert cost stays socialised in the shared float. The sponsor of P keeps their full escrow while the float (funded by the operator / all sponsors) bears the cost. Recovery is expiry (≤ 1 h, frees the lock) + float top-up. There is no trustless attribution in A-P (Theorem 2).
3. **Owner/admin trust (unchanged).** The owner can pause/unpause and withdraw float (gated by `F − R`). An admin can create policies and change sponsors on **unfunded** policies. The mechanisms remove the owner's ability to **silently** break escrow accounting (M2 pin, M3 gates, M5 shape gates), but they do not remove the owner's operational power. A malicious owner can withdraw the float (gated — cannot take escrowed amounts, but the float itself is withdrawable; withdrawing it trips the liveness floor and halts admissions, visible on-chain). The design bounds single-actor failure (MED-1's threat model: "a single admin/owner error"); it does not defend against owner malice. State this.
4. **M0 dependence.** If deployment skips the pause-and-drain (M0), pre-deployment in-flight legacy ops are outside the proof and can break `F ≥ 0` (worked example in M0). This is a deployment-procedure residual, not an ongoing one.
5. **`OVH` measurement (verdict-blocking for full proof).** See §9 / Open Risks U-1.
6. **Fee-spike liveness.** A fee spike raises every op's `W'`; reserves revert until float is topped up. Solvency holds; liveness degrades. No mechanism in A-P can pre-fund an unbounded fee level.
7. **M7 droppable.** If the stream pause/cancel lock (M7) is dropped, owner-triggered float consumption up to `W'_i` per live reservation remains (bounded by `R*`, covered by M3). Dropping it must be recorded as an accepted residual, not silently omitted.

---

*End of Phase 8.5.2 Accounting Model. The invariant I-E2-R is provable from the mechanism package M0–M3, M5–M7 (§6), conditional on the single unmeasured constant `OVH` (§9, Open Risks U-1) and on the package shipping as an indivisible whole. Strict per-policy liveness isolation is impossible under Option A-P (Theorem 2); the design proves solvency isolation only — see Open Risks U-6 for the requirement decision.*
