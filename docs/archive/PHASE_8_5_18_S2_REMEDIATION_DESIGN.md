# Phase 8.5.18 — R-23 Pause-Drain: Sergeant 2 Remediation Design

| Field | Value |
|---|---|
| Phase | 8.5.18 (R-23 Pause-Drain) — **not** 8.5.16 (that number is Closer 14) |
| Role | Sergeant 2 — Independent Remediation Design |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `a5e60b0` (F-S1-1 owner decision, Option (a) ACCEPT FAIL-CLOSED) |
| Scope | DESIGN phase only. Local only, $0, no deployment / mainnet / PHRS / keys / paid services |
| Status | **Design complete. Recommendation in §10. Two owner decisions are required before shipping D2-C and D2-R (§10.3).** |

## 0. Executive summary

R-23 is the pause-drain: a stream owner who also runs the bundler can pause (or cancel, or revoke) a stream between validation and settlement, make the victim op's `postOp` revert, and collect the EntryPoint charge from the paymaster deposit while the charge lands **unrecorded** (`settledSpent` unmoved, no `SpendSettled`, `SHORT_obs` rises by exactly the charge). Prior work established the per-episode bound (net drain ≤ `H_halt` + one op charge, `H_halt` = 0.06 ether) and that cumulative loss across rebaselines is **not** bounded. The live masking primitive is **pause**, not cancel.

**Two new findings from this phase change the picture:**

1. **P1 — Multi-victim amortization (measured, §2).** The prior claim "griefing loses money at equal fees" is **refuted for multi-victim bundles**. One in-bundle pause op + N victim ops: at N=3 the operator is at −0.8% (break-even at ~1% fee asymmetry); at N=5 the operator **profits +140,584 gwei at equal fees**; at N=10, **+510,981 gwei**. Break-even N ≈ 3.1 victims. The mechanism is a protocol feature, not a bug: EntryPoint v0.7.0 charges a **10% penalty on unused execution gas** in `_postExecution` (including `postOpReverted` mode). A masked op declares 750,000 execution gas, uses ~60,000, and pays ~68–69k penalty per victim from the paymaster deposit to the beneficiary. **Consequence: the economic defense is dead for N≥4. D1 alone is no longer sufficient; D2 (or D3) is required.**
2. **D2d — Spender-revoke is a third masking primitive (measured, §3).** An in-bundle `setSpender(paymaster, false)` (stream-owner op) makes the victim postOp revert `CallerNotPolicyPaymaster` with a masked charge of 395,111 gas. It is **repeatable** (revoke → mask → re-authorize → repeat), unlike cancel (one-shot per stream). D1 and D2-P do not fix it. **D2-R (§6.3) closes it, but it reverses an explicit Phase 3.1 Defect-1 decision — see §6.4.**

**Recommendation (§10): ship D1 + D2-P as the core, with D2-R and D2-C as separately owner-gated extensions; D4 (key separation + monitoring) is mandatory alongside any on-chain design. D3 is the principled alternative if the owner refuses all fallbacks.**

- **D1 — Validation-time pause parity** (treat paused like cancelled at validation): paymaster +0 B, lib +124 B, controller +253 B; validation +2,620 gas; **zero pre-existing test failures** (D1-only full suite: 832 passed / 4 failed / 2 skipped, the 4 being my own D2 probe tests). Closes the *pre-validation* pause path and the C3-style interleave. Does **not** close in-bundle pause/cancel/revoke.
- **D2 — PostOp base-fallback** (settle base-only instead of reverting, in `GasPassPaymasterLib.debitStream` only): lib +325 B total (D2-P+C +250 B, D2-R +75 B); paymaster +0 B. PostOp gas: normal 433,371; paused-fallback 468,624; cancelled-fallback 448,818; revoked-fallback 466,358 — all under the 650k floor. Closes **all three** in-bundle primitives. Blast radius: 18 pre-existing tests fail under D1+D2+R (15 cancel / 1 pause / 2 revoke) — the exact list is in §6.5. **D2-C reverses the R-1 fail-closed decision; D2-R reverses the Phase 3.1 Defect-1 "fail loud" rule. Both need explicit owner decisions. D2-P reverses no named decision.**
- **D3 — Pause/cancel timelock** (delay ≥ validityWindow, pending-aware validation): closes pause AND cancel in both orderings while **preserving R-1 and Defect-1**; costs emergency-response speed (pause/cancel delayed ≥ validityWindow, 900 s in fixtures). Not probed; analytic evaluation in §7.
- **D4 — Operational** (key separation, detector, redeploy runbook, optional `H_halt` tightening): 0 bytes, mandatory alongside any design; the **only** mitigation for the revoke residual if D2-R is refused, and the honest fallback if no on-chain design is accepted.

**What no design in this report fixes:** cumulative loss across rebaselines for any *remaining* residual (if D2-C or D2-R is refused, the un-closed primitive still drains per episode, bounded only by `H_halt` + one op charge per episode); the burning-defender worst-case postOp + fallback combination is **estimated at ~639k gas, NOT directly measured** — the implementation phase must measure it on the CH-48 rig before shipping D2 (§10.4, condition C1).

**F-S1-1 compliance:** all four designs are compliant (no owner-only recovery, no surplus adoption, no unbrick path). Per-design statements in §12.

---

## 1. R-23 restated — verified facts, not assumptions

All facts in this section were re-verified by reading the code at baseline `a5e60b0` and by running probes; nothing is assumed from prior reports.

### 1.1 The vulnerability

A stream owner who also runs the self-hosted bundler:

1. Owns a stream linked to a policy; victims' ops are sponsored against that stream's quota.
2. Pauses (or cancels, or revokes the paymaster's spender authorization on) the stream.
3. Self-bundles victim ops whose `postOp` now fails: `spendFromStream` reverts (`StreamIsPaused` / `StreamIsCancelled` / `CallerNotPolicyPaymaster`), `debitStream` reverts `StreamDebitFailed`, `postOp` reverts.
4. EntryPoint v0.7.0 charges the paymaster deposit and pays the beneficiary (the bundler). The charge lands **unrecorded**: `settledSpent` unmoved, no `SpendSettled`, `SHORT_obs` rises by exactly the charge.

### 1.2 EntryPoint v0.7.0 postOp behavior (verified from canonical source)

Fetched 2026-12-08 from `raw.githubusercontent.com/eth-infinitism/account-abstraction/v0.7.0/contracts/core/EntryPoint.sol`:

- `handleOps` validates **all** ops first (loop 1, `_validatePrepayment`), then executes all (loop 2, `_executeUserOp`). This ordering is what makes in-bundle masking possible: a pause op in the same bundle executes after all validations.
- `postOp` is **NOT retried** (the v0.6 assumption was refuted in 8.5.1-D). `PostOpReverted` is an **error**, not an event. A reverted `postOp` rolls back every SSTORE in its frame — only the deposit debit, `PostOpRevertReason`, and `UserOperationEvent(success=false)` survive.
- On postOp revert, `actualGas = preGas − gasleft() + opInfo.preOpGas` (line 267), then `_postExecution(postOpReverted, …)` (line 269).
- `_postExecution` (lines 1376–1396) charges a **10% penalty on unused execution gas**: `executionGasLimit = callGasLimit + paymasterPostOpGasLimit` (750,000 for the standard shape: 100k + 650k); `unusedGasPenalty = (unusedGas × 10) / 100`, added to `actualGas` **in ALL modes including `postOpReverted`**. See §2 for why this matters.

### 1.3 Pause vs cancel vs revoke — the three primitives

| Primitive | Controller call | Who can call | Effect on `spendFromStream` | Repeatable? | Live? |
|---|---|---|---|---|---|
| Pause | `pauseStream` (:281, `onlyOwner`) | stream owner | reverts `StreamIsPaused` | Yes (pause → mask → unpause → repeat) | **Yes — the live masking primitive** (validation does not check paused) |
| Cancel | `cancelStream` (:383, terminal, forfeits quota) | stream owner | reverts `StreamIsCancelled` | No (one-shot per stream) | Limited — cancel cannot land between on-chain validation and postOp of the same op from outside, except in-bundle |
| Spender-revoke | `setSpender(paymaster, false)` (:227, `onlyOwner`) | stream owner | reverts `CallerNotPolicyPaymaster` | Yes (revoke → mask → re-authorize → repeat) | **Yes — NEW finding, §3** |

Key code facts (verified by reading):

- `GasPassPaymaster.sol`: `pause()`/`unpause()` ~:1614–1625 (paymaster-level halt — **not** the stream pause; see §9); `_boundStreamId`:3235 (returns `bytes32(0)` when the stream is cancelled at validation, else the linked id); `validatePaymasterUserOp`:2259 (check 2b funding ledger, checks 8–10 via `checkSpending`); `postOp`:2918; `_checkFundingLedger`:2136; `rebaselineDeposit`:2083.
- `GasPassPaymasterLib.sol`: `debitStream`:888 (cancelled → revert `StreamDebitFailed`; `spendFromStream` failure → revert); `settlePostOpLedgers`:964; `_streamWiringStatus`:1925 (reads `isStreamCancelled`, `authorizedSpenders`, `accruedQuota` — **never reads `paused`**); `_streamAvailableFor`/`_streamAvailable` (~:1899–1923); `_availableQuota` = base remaining + stream accrued (saturating); `_requireStreamWiring`:1344 (reverts `SpenderNotAuthorized` unless the spender is authorized).
- `GasStreamController.sol`: `pauseStream`:281 (`onlyOwner`); `cancelStream`:383 (terminal, forfeits quota); `spendFromStream`:492 (reverts `StreamIsPaused` / `StreamIsCancelled`); `accruedQuota`:440 (**returns checkpointed accrued − spent EVEN WHEN PAUSED** — pause freezes accrual, does not zero the return); `isStreamCancelled`:462; `getStream`:420 (full struct). **No `isStreamPaused` getter existed at baseline.**
- Stream struct fields include `paused`, `cancelled`, `pausedAt`, `totalPaused`, `accruedCheckpoint`, `checkpointAt`.
- `_isAllowedTarget` hard-denies paymaster / registry / EntryPoint / stream controller as op targets — so no in-bundle op can change the paymaster's registry pointer or the controller's code; only the stream owner (via their own op, which needs no paymaster) can pause/cancel/revoke.
- `setSpender` is `onlyOwner` and emits `SpenderUpdated`.

### 1.4 Bounds and accounting (verified)

- **Per-episode bound (sound):** net drain ≤ `H_halt` + one op charge, `H_halt` = `FUNDING_HALT_BOUND` = 0.06 ether. The §9b halt trips when `SHORT_obs` exceeds `H_halt`.
- **Cumulative loss across rebaselines: NOT bounded.** Episodes repeat after each `rebaselineDeposit` (which resets `SHORT_obs`); each episode drains up to `H_halt` + one op charge again.
- **Quota model:** check 9 (sponsor global budget) requires `worstCaseCost ≤ remainingBudget` — the full op cost is already admitted against the base budget regardless of stream. `registry.recordSpend` (:1017) does **not** enforce caps — it adds to spent/counters/daily bucket. All `getRemaining*` getters saturate at 0 (no revert on over-spend). So a postOp base-fallback overrun is recorded, visible, fail-closed afterwards (future ops revert `InsufficientQuota`), and can never exceed the global budget (check 9 + the accepted validation-vs-inclusion race, bounded by one `maxSpendPerTx` per op).
- **Prior single-victim measurements re-verified** (ran `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`, 2026-12-08): victim 382,607 gas, bundle tx 522,413 gas, operator net −139,806 gwei at 1 gwei; flip threshold 522,413/382,607 = 1.36539 → ~36.5% fee asymmetry. (The task brief's 398,726 / 538,531 / −139,805 numbers are the older Closer-12 fixture; the current 8.5.9 test measures 382,607 / 522,413 / −139,806. Both give ~35–36.5%.)

### 1.5 Baseline measurements (re-measured by me, 2026-12-08)

- Sizes (`forge build --sizes`): GasPassPaymaster **24,562 B (14 B under the EIP-170 limit of 24,576 B)**, GasPassPaymasterLib 20,846 B, GasPassRegistry 16,937 B, GasStreamController 5,694 B, SelfDefendingController 10,893 B.
- Gas floors (do NOT propose lowering): `VALIDATION_GAS_FLOOR` 300k, `POST_OP_GAS_FLOOR` 650k. Prior measured M2 validation: plain 278,846; window 284,416. Burning-defender worst-case postOp 649,123 (margin 877 gas — the thinnest margin in the system; carried, not re-measured by me).
- Full suite baseline: **816 passed / 0 failed / 2 skipped (818 total)**. SDK 142/142 (per prior phases).

---

## 2. NEW FINDING P1 — Multi-victim amortization: the economic defense fails at N≥4

### 2.1 Measurement

Probe: one in-bundle pause op + N victim ops, real EntryPoint v0.7.0, 1 gwei, all measured via `gasleft()` around `handleOps` and `UserOperationEvent` `actualGasCost`. (Probe file `tests/regression/Phase8518Sergeant2Probes.t.sol` in the worktree; durable copy under `~/workspace/8518-s2-work/`.)

| N | Σ victim gas | Bundle tx gas | Operator net @1 gwei | Flip ratio (txGas/victimGas) |
|---|---|---|---|---|
| 1 (pause) | 392,496 | 548,499 | −156,003 gwei | 1.3974 (+39.7%) |
| 1 (cancel) | 382,607 | 522,413 | −139,806 gwei | 1.3654 (+36.5%) |
| 2 | 653,771 | 735,614 | −81,843 | 1.1251 (+12.5%) |
| 3 | 915,061 | 922,737 | −7,676 | 1.0083 (+0.8%) |
| **5** | 1,437,680 | 1,297,096 | **+140,584** | 0.9022 (profitable at −9.8%) |
| **10** | 2,744,479 | 2,233,498 | **+510,981** | 0.8138 (profitable at −18.6%) |

Per-op costs (N=5 bundle): pause op 151,726; victims 392,506 (first, cold validation), then 261,283 / 261,290 / 261,297 / 261,304 (warm). Marginal net per additional victim ≈ **+74k gas**; break-even N ≈ **3.1 victims**.

Control (single NORMAL victim, no pause): `actualGasCost` 633,402 vs tx gas 676,978 → net −43,576 — the meter is validated; the anomaly is masking-specific, not a forge artifact.

### 2.2 Mechanism (confirmed from canonical EntryPoint v0.7.0 source)

The 10% unused-execution-gas penalty in `_postExecution` (§1.2): a masked op uses ~60k of 750k declared execution gas → **~68–69k penalty per victim**, paid from the paymaster deposit to the beneficiary, plus 20k `preVerificationGas` charged vs ~8k real calldata cost. The penalty applies in `postOpReverted` mode too. Each additional victim adds ~261k of chargeable gas to the paymaster while the bundle tx only grows by ~187k (warm victims share the bundle's fixed overhead) — hence +74k net per victim and a break-even at N≈3.1.

### 2.3 Consequence

The prior claim "griefing loses money at equal fees" is **refuted for multi-victim bundles** (N≥4–5 profitable at equal fees; N≥3 profitable at <1% asymmetry). The economic defense fails because the penalty is a protocol feature, not a bug. **This elevates D2 (postOp fallback), which closes the in-bundle path entirely, over D1 alone** — D1 only closes the pre-validation path, and the in-bundle path is now the profitable one.

---

## 3. NEW FINDING D2d — Spender-revoke is a third masking primitive

In-bundle `setSpender(paymaster, false)` (stream-owner op) → victim postOp reverts `CallerNotPolicyPaymaster` → **masked charge 395,111 gas** (measured). **Repeatable** (revoke → mask → re-authorize → repeat). D1 does not fix it (validation checked the spender *before* the revoke). D2-P does not fix it (the fallback only matches the `StreamIsPaused` selector). Mitigation is D4 only — unless D2-R (§6.3) is adopted.

Note: `CallerNotPolicyPaymaster` also fires for a **never-authorized** spender (the Phase 3.1 Defect 1 case), so a blanket fallback on it would reopen Defect 1. D2-R's narrowness proof (§6.3) is what makes the fallback safe — and the fact that Defect 1's remediation explicitly pinned the loud-revert behavior is what makes D2-R an owner decision (§6.4).

---

## 4. Evaluation framework

Each design is evaluated on the eleven criteria the task requires, plus the two questions the task makes load-bearing:

| # | Criterion | How evidenced |
|---|---|---|
| E1 | On-chain enforceability | Probe on real EntryPoint v0.7.0 (D1, D2) or analytic argument from code (D3, D4) |
| E2 | Authorization requirements | Who must sign / what key separation is needed |
| E3 | State-transition safety | What states can be reached; can the fix be bypassed by ordering |
| E4 | PostOp non-reversion guarantees | Measured postOp gas + behavior under each in-bundle primitive |
| E5 | Accounting conservation | Does every charge land in a ledger; does `SHORT_obs` move; is the bound preserved |
| E6 | Reservation consistency | Does validation admit exactly what settles; quota overrun bounds |
| E7 | Reentrancy risks | New external calls introduced; call ordering |
| E8 | Pause and cancellation behavior | Effect on legitimate pause/cancel use (emergency response, quota forfeiture) |
| E9 | Cross-policy isolation | Can one policy's stream state affect another policy's ops |
| E10 | Gas consumption | Measured validation/postOp gas vs the 300k / 650k floors |
| E11 | Contract-size impact | Exact bytes per contract, measured with `forge build --sizes` |
| E12 | ERC-4337 v0.7.0 compatibility | Modeled on actual v0.7.0 behavior (no postOp retry; 10% penalty; all-validate-then-execute ordering) |
| Q1 | **Can the design GUARANTEE that a pause or stream failure cannot create an unaccounted sponsor loss?** | Answered per design in its section |
| Q2 | F-S1-1 compliance | Per-design statements in §12 |

---

## 5. Design D1 — Validation-time pause parity (treat paused like cancelled)

### 5.1 Design

New `isStreamInactive(bytes32) → bool` (cancelled **OR** paused) on `GasStreamController`; the paymaster's `_boundStreamId` swaps its `isStreamCancelled` call for `isStreamInactive` (same single-call shape); the lib's `_streamWiringStatus` returns `Cancelled` when inactive; the lib's `_streamAvailable` returns 0 when inactive. **The `_streamAvailable → 0` step is load-bearing**: otherwise validation would authorize against stream quota that postOp can never debit, and the op would settle base-only against a base quota that never admitted it.

Catch-fallbacks preserve pre-D1 behavior on controllers without the getter. The defender's own `_streamAvailableFor` (`SelfDefendingController.sol:472`) is **not** changed — its view being looser is harmless because it is ANDed with the paymaster's tighter check (it can only deny an op the paymaster would also deny); noted as an optional consistency follow-up.

### 5.2 Evaluation

| Criterion | Assessment |
|---|---|
| E1 Enforceability | **Probed and passing.** D1a: paused-before-validation op settles base-only (success, 1 `SpendSettled`, 0 `PostOpRevertReason`, `settledSpent` up, registry base spend up, stream quota untouched). D1b: C3-style interleave killed (3 paused-stream ops all settle). |
| E2 Authorization | None new. No key changes; the paymaster reads a view the controller already exposes via `getStream`. |
| E3 State transitions | Pause now pins the stream id to 0 at validation, exactly like cancel. A stream paused after validation but before inclusion is the residual (D1c, §5.4). Unpause restores normal validation. No new state machine. |
| E4 PostOp non-reversion | D1 does not change postOp. Pre-validation-paused ops cannot revert for pause (they settle base-only). In-bundle pause still reverts (D1c pin). |
| E5 Accounting | Conserved: D1a settled charge 636,845 gas recorded in the funding ledger; `SHORT_obs` +1,693 gwei (inside band); D1b `SHORT_obs` +1,695 gwei after 3 ops. No unaccounted loss on the closed path. |
| E6 Reservation consistency | **Improved.** Validation now admits exactly what settles for pre-validation-paused streams (base-only, `streamAvailable` = 0). Previously validation admitted stream quota that postOp could not debit. |
| E7 Reentrancy | No new external calls — one view call replaces another view call of the same shape. No ordering change. |
| E8 Pause/cancel behavior | Legitimate pause still works (it now also blocks *new* sponsorship, which is the correct semantic — a paused stream should not sponsor). Cancel behavior unchanged. |
| E9 Cross-policy isolation | Unchanged: the check is per-stream, per-policy, via the existing `_boundStreamId` path. |
| E10 Gas | Validation **+2,620 gas** (direct pranked `validatePaymasterUserOp`, same op): cold 217,971 → 220,591; warm 217,455 → 220,075. Implied M2: plain ~281,466, window ~287,036 — still under the 300k floor, **but the gas-profile suite must re-measure M2** (the +2,620 is a direct-call delta, not an M2 measurement). |
| E11 Size | Paymaster 24,562 B (**+0 B**, margin stays 14 B); lib 20,846 → 20,970 (**+124 B**, headroom 3,606 B); controller 5,694 → 5,947 (**+253 B**, headroom 18,629 B); registry/defender unchanged. |
| E12 ERC-4337 v0.7.0 | Fully compatible: validation-time change only; no postOp, EntryPoint, or UserOperation-shape change. |
| **Q1 Guarantee?** | **Partial.** Guarantees no unaccounted loss from a stream paused *before* validation. Does **not** guarantee it for a stream paused *between* validation and postOp (D1c residual). |

### 5.3 Implementation sketch

```solidity
// contracts/GasStreamController.sol — new view (next to isStreamCancelled :462)
function isStreamInactive(bytes32 streamId) external view returns (bool) {
    Stream storage s = streams[streamId];
    return s.cancelled || s.paused;
}

// contracts/GasPassPaymaster.sol — _boundStreamId :3235 (same single-call shape)
- if (controller.isStreamCancelled(streamId)) return bytes32(0);
+ if (controller.isStreamInactive(streamId)) return bytes32(0);
// (with the existing try/catch fallback to isStreamCancelled for controllers
//  without the getter — preserves pre-D1 behavior on old controllers)

// contracts/GasPassPaymasterLib.sol — _streamWiringStatus :1925
- returns Cancelled only when isStreamCancelled
+ returns Cancelled when isStreamInactive (cancelled OR paused)

// contracts/GasPassPaymasterLib.sol — _streamAvailable :~1899-1923
- returns accrued quota for a wired stream
+ returns 0 when the stream is inactive (load-bearing: validation must not
+   admit stream quota postOp can never debit)
```

### 5.4 What D1 does NOT fix

- **In-bundle pause** (D1c pin: success=false, 0 `SpendSettled`, 1 `PostOpRevertReason`, masked charge 395,116 gas under D1 vs 392,496 baseline) — one bundle's victims per pause event, **profitable at N≥4 per P1**.
- **In-bundle cancel** (one-shot per stream).
- **Spender-revoke in-bundle** (§3).
- **Cumulative loss across rebaselines** for the in-bundle residual.

### 5.5 Regression evidence

**D1-only full suite: 832 passed, 4 failed, 2 skipped (838 total). The 4 failures are exactly my own D2 probe tests** (D2a, D2b, `D2gas_postOpFallbackPaused`, `D2gas_postOpFallbackCancelled` — they assert D2 behavior not implemented under D1-only). **Zero pre-existing tests fail under D1 alone.** D1 is the safest change in this report by that measure.

---

## 6. Design D2 — PostOp base-fallback (settle base-only instead of reverting)

### 6.1 Design

Change **only** `GasPassPaymasterLib.debitStream` (:888). In the `spendFromStream` catch, inspect the revert reason; **only exact, named selectors** fall back to base (return `streamPortion` 0) and emit a dedicated event. Any other failure still reverts `StreamDebitFailed`. The fallback is silent in the funding ledger **by design** — the charge is recorded, not lost, so `SHORT_obs` does not move; the two/three events are the detection signal (monitor keys on them, never on `SHORT_obs`).

Three sub-variants, one mechanism, three separate owner decisions (§6.4):

| Sub-variant | Trigger (exact selector) | Effect | Reverses |
|---|---|---|---|
| **D2-P** (pause) | `StreamIsPaused()` = `0xe7d84919` | Fall back to base, emit `StreamPausedFallbackToBase` | No named decision (only a regression pin, 1 test) |
| **D2-C** (cancel) | cancelled check returns 0 instead of reverting, emit `StreamCancelledFallbackToBase` | Fall back to base | **R-1 fail-closed decision** (explicit, 15 tests) |
| **D2-R** (revoke) | `CallerNotPolicyPaymaster(address,bytes32)` = `0x74ce0695` | Fall back to base, emit `StreamSpenderRevokedFallbackToBase` | **Phase 3.1 Defect-1 "fail loud" rule** (explicit, 2 tests) |

Selectors computed with `cast keccak` (2026-12-08). Event topics: `StreamPausedFallbackToBase(bytes32,uint256)` = `0x19d2fa9b…`; `StreamCancelledFallbackToBase(bytes32,uint256)` = `0x38e50b68…`; `StreamSpenderRevokedFallbackToBase(bytes32,uint256)` = `0xf5635154…`.

### 6.2 Evaluation (applies to all three sub-variants unless noted)

| Criterion | Assessment |
|---|---|
| E1 Enforceability | **Probed and passing.** D2a (in-bundle pause): victim SUCCEEDS, 1 `SpendSettled`, 0 `PostOpRevertReason`, 1 fallback event, settled charge 637,430 gas, `SHORT_obs` −463 gwei. D2b (in-bundle cancel): same shape, 627,252 gas, `SHORT_obs` −463 gwei. D2e (in-bundle revoke): same shape, 637,184 gas. D2c (normal path): stream debited, base spend 0, no fallback events — untouched. |
| E2 Authorization | None new. No key changes. |
| E3 State transitions | Fallback is a settlement-time branch, not a state change. Pause remains reversible; cancel remains terminal; revoke remains reversible. No new state machine. |
| E4 PostOp non-reversion | **Guaranteed for the three named selectors** (they can no longer revert postOp). All other failures still revert — the fallback is selector-exact, not blanket. |
| E5 Accounting | **Conserved.** The charge is recorded in the funding ledger (`settledSpent` up in D2a/D2b/D2e); `SHORT_obs` does not move (−463/−464 gwei, inside band) because nothing is lost. The fallback events are the detection signal. |
| E6 Reservation consistency | Fallback overrun of per-user quota / daily spend is bounded by **one `maxSpendPerTx` per in-flight op** (the accepted validation-vs-inclusion race bound). The global budget is never exceeded (check 9 admits the full worst-case cost against the base budget regardless of stream). Stream quota remains unspent after a pause-fallback (double-spendable later — bounded by the same per-op bound). Recorded and fail-closed afterwards (future ops revert `InsufficientQuota` on over-spend). |
| E7 Reentrancy | No new external calls. The fallback replaces a revert with a return + event inside the existing `debitStream` frame. The event is emitted before the return (forge-lint `reentrancy-events` suppression, same pattern as existing events in this file). |
| E8 Pause/cancel behavior | Pause/cancel semantics unchanged (pause still freezes accrual; cancel still forfeits quota). What changes is only the *settlement consequence* for an already-validated op: base absorbs it instead of the op failing loud. A paused stream's quota survives and remains spendable after unpause — the fallback cannot strand quota. |
| E9 Cross-policy isolation | Unchanged: the fallback is per-op, per-stream, inside the existing `debitStream` path. |
| E10 Gas | PostOp (direct pranked `postOp`, standard fixture, incl. ~2.6k call overhead): normal 433,371; pause-fallback 468,624; cancel-fallback 448,818; revoke-fallback 466,358 — **all under the 650k floor (margins ≥181k gas)**. The +35k paused-fallback delta vs normal is a **first-spend fixture artifact** (cold zero→nonzero registry slots in `recordSpend`); steady-state delta estimated ≈ −15k. **Burning-defender combination NOT directly measured**: delta analysis estimates ~639k (649,123 − ~10k, margin ~11k) — **MUST be measured directly by the implementation phase on the CH-48 rig** (same worst-case unit, pause stream between validation and measured postOp, assert < 650k) before shipping D2. |
| E11 Size | Paymaster 24,562 B (**+0 B** — the fallback lives in the lib, which is why the design fits the 14 B paymaster margin); lib 20,846 → 21,295 (**+449 B total**: D1 +124 B, D2-P+C +250 B, D2-R +75 B); controller 5,947 (+253 B, D1 only); registry/defender unchanged. Lib headroom 3,281 B. |
| E12 ERC-4337 v0.7.0 | Fully compatible: works *with* v0.7.0's no-retry postOp (that is the point — the fallback removes the need for a retry). No EntryPoint or UserOperation-shape change. |
| **Q1 Guarantee?** | **Yes, for the three named selectors — if all three sub-variants ship.** A pause, cancel, or revoke between validation and postOp can no longer create an unaccounted sponsor loss: the charge is recorded in the funding ledger and the op settles. If any sub-variant is refused, the guarantee holds only for the shipped ones (§11). |

### 6.3 D2-R narrowness proof (why the revoke fallback does not reopen Defect 1)

The danger: `CallerNotPolicyPaymaster` also fires for a **never-authorized** spender (the Phase 3.1 Defect 1 case), so a blanket fallback would reopen Defect 1 (a never-debitable stream granting infinite quota). The proof that the D2-R fallback is as narrow as D2-P:

1. Any op reaching `postOp` with a pinned non-zero `streamId` **must** have had an authorized spender at validation: `validatePaymasterUserOp` → `_checkSpending` → lib `checkSpending` → `_requireStreamWiring` reverts `SpenderNotAuthorized` otherwise. `checkSpending` is called unconditionally (one validate function; the legacy-format path runs the same checks 8–10).
2. The only mutable input to `CallerNotPolicyPaymaster` at postOp is `authorizedSpenders` itself: the registry binding behind the check is immutable (never cleared, F-U7-3), and no in-bundle op can change the paymaster's registry pointer (registry and controller are hard-denied targets).
3. Therefore `CallerNotPolicyPaymaster` at postOp ⟹ **revoked after validation**. It can never fire for a never-authorized stream (that op would never validate — including across an upgrade window, since the spender check predates D2).
4. So falling back on that selector in `debitStream`'s catch is as narrow as D2-P, and cannot reopen Defect 1's fail-open (a never-authorized stream never reaches `postOp`).

D2d (the narrowness pin) documented the revoke primitive before D2-R and is superseded by D2e; it was deleted from the probe file rather than kept as a failing test.

### 6.4 What D2 reverses — the owner decisions

This is the honest core of the D2 evaluation. The three sub-variants share one mechanism but overturn different prior decisions:

- **D2-C reverses R-1 (explicit).** R-1 established: "a UserOp validated BEFORE cancellation, but included after it, does NOT fall back to the base ledger: the paymaster reverts settlement." D2-C reverses that sentence for cancellation. **Needs an explicit owner decision to overturn R-1.** 15 pre-existing tests pin the R-1 revert (§6.5).
- **D2-R reverses Phase 3.1 Defect-1 part (2) (explicit).** Defect 1's remediation had two parts: (1) validation denies never-authorized streams outright (`SpenderNotAuthorized` at validation) — D2-R **keeps** this; (2) a context validated BEFORE revocation "fails LOUD at settlement (postOp reverts with `StreamDebitFailed`) instead of silently charging the base ledger" — D2-R **reverses** this. The test `test_stream_revokingSpenderFallsBackToBase` (GasPassIntegration.t.sol:209) says it plainly in its comment: "revoking the paymaster's spender authorization mid-flight no longer falls back to the base ledger." **Needs an explicit owner decision to overturn Defect-1 part (2).** 2 pre-existing tests pin it (§6.5). (Note: the fallback is not "silent" — it emits `StreamSpenderRevokedFallbackToBase` — but the *base-absorption* it enables is exactly what Defect 1 part (2) forbade.)
- **D2-P reverses no named decision.** The pause-mid-flight revert is pinned by 1 regression test (`test_regression_stream_pausedMidFlightPostOpReverts`), but no named design decision document says "pause must fail loud" — the R-23 reports treat pause as the live primitive without a fix decision. D2-P needs coordinator + S3 review and owner awareness, but not an overturn of a named decision.

**The three sub-variants are separable in code** (three selector branches in one catch block). The owner may grant any subset; §10 states the recommendation per subset.

### 6.5 Regression evidence — blast radius

- **D1+D2(P+C) full suite: 812 passed, 24 failed, 2 skipped (838 total).** 8 failures are my own probe tests asserting old behavior (P1×5, P1b-masked, D1c, R23-copy — expected: the behavior is fixed). **16 pre-existing tests fail: 15 cancel-related (D2-C) + 1 pause-related (D2-P).**
- **D2-R adds 2 more pre-existing failures** (verified by running the two affected suites under D1+D2+R): `test_stream_revokingSpenderFallsBackToBase` (GasPassIntegration.t.sol:209) and `test_regression_stream_revokedSpenderPostOpReverts` (Remediation.t.sol). **Total under D1+D2+R: 18 pre-existing failures** (15 cancel + 1 pause + 2 revoke).
- The 16 (D1+D2(P+C)) pre-existing failures, by file:
  - `tests/regression/RemediationR1.t.sol` — `test_r1_*` ×6 (incl. `test_r1_baseFallbackAttemptAfterCancellation`)
  - `tests/attacks/RemediationAdversarial.t.sol` — `test_adv_stream_cancelledMidFlightPostOpReverts`
  - `tests/regression/RemediationPostOpGas.t.sol` — `test_f1_revertedPostOpLeavesNoPartialSettlement`
  - `tests/regression/ERC7562Remediation.t.sol` — `test_t8_cancelledStreamPostOpReverts`
  - `tests/integration/EntryPointInclusion.t.sol` — `test_t4ext_streamCancelledPostOpRevertsDirectly`
  - `tests/regression/Phase858Sergeant1.t.sol` — `test_oe1_revertedPostOp_gapIsExactlyTheCharge`, `test_oe1_crossBundleHaltAndRecovery`
  - `tests/attacks/ReservationRace.t.sol` — `test_race_cancelBetweenReserveAndSettleRevertsPostOp`
  - `tests/gas/GasProfilesPhase84.t.sol` — `test_p84_postOp_revertAndRetry_cancelledStream`
  - `tests/regression/Phase859Sergeant2.t.sol` — `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`
  - `tests/regression/Remediation.t.sol` — `test_regression_stream_pausedMidFlightPostOpReverts` (D2-P)
- These tests would need updating if D2 ships; the list above is the exact blast radius of the R-1 / Defect-1 reversals. The implementation phase must update them (and their comments) to assert the new fallback behavior, not merely delete them — they pin decisions, and the update is the record of the owner overturning those decisions.

### 6.6 Implementation sketch

```solidity
// contracts/GasPassPaymasterLib.sol — debitStream :888, spendFromStream catch
// (all three sub-variants in one catch block; each branch is separable)

bytes4 internal constant STREAM_IS_PAUSED_SELECTOR = 0xe7d84919;          // keccak("StreamIsPaused()")[:4]
bytes4 internal constant CALLER_NOT_POLICY_PAYMASTER_SELECTOR = 0x74ce0695; // keccak("CallerNotPolicyPaymaster(address,bytes32)")[:4]

event StreamPausedFallbackToBase(bytes32 indexed streamId, uint256 amount);
event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);
event StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount);

// in debitStream, cancelled check (D2-C — REVERSES R-1, owner-gated):
- if (cancelled) revert StreamDebitFailed(streamId, streamPortion);
+ if (cancelled) { emit StreamCancelledFallbackToBase(streamId, settledCost); return 0; }

// in debitStream, spendFromStream catch (D2-P + D2-R):
try IGasStreamControllerLib(streamController)
    .spendFromStream{gas: POSTOP_STREAM_SPEND_CALL_GAS}(streamId, streamPortion) {}
catch (bytes memory reason) {
    if (reason.length >= 4) {
        bytes4 sel = bytes4(reason);
        if (sel == STREAM_IS_PAUSED_SELECTOR) {                    // D2-P
            emit StreamPausedFallbackToBase(streamId, settledCost);
            return 0;
        }
        if (sel == CALLER_NOT_POLICY_PAYMASTER_SELECTOR) {         // D2-R, owner-gated
            emit StreamSpenderRevokedFallbackToBase(streamId, settledCost);
            return 0;
        }
    }
    revert StreamDebitFailed(streamId, streamPortion);
}
```

### 6.7 What D2 does NOT fix

- **Cumulative loss across rebaselines for any refused sub-variant** (e.g. if D2-C is refused, in-bundle cancel still drains one episode per stream; if D2-R is refused, in-bundle revoke still drains repeatably).
- **The per-op quota overrun** (bounded by one `maxSpendPerTx` per in-flight op — accepted, not eliminated).
- **Stream quota stranded by a pause-fallback** is not a loss (quota survives, spendable after unpause) — but it is a *double-spend surface* bounded by the same per-op bound.
- **D2 does not detect the attack** — it removes the loss. Detection still needs the fallback events monitored (D4).

---

## 7. Design D3 — Pause/cancel timelock + pending-aware validation

### 7.1 Design

Schedule pause/cancel to take effect after a delay **≥ `validityWindow`** (the deployment's validity window; 900 s in fixtures — `validityWindow` is an immutable constructor parameter, so the delay must be set against the deployment's value, not hardcoded). `isStreamInactive` returns true if paused OR pause-pending OR cancelled OR cancel-pending; validation pins 0 as soon as a change is *scheduled*. A cancel scheduled after validation cannot take effect before the op's `validUntil` expires if delay ≥ window.

### 7.2 Evaluation (analytic — not probed)

| Criterion | Assessment |
|---|---|
| E1 Enforceability | **Reasoned, not probed.** Closes pause AND cancel in both orderings *if* delay ≥ validityWindow holds for every deployment. The invariant is a configuration invariant, not a code invariant — a deployment with delay < window silently reopens the hole. |
| E2 Authorization | Needs governance over the delay value: it must be ≥ validityWindow, ideally immutable or itself timelocked. Adds a governance surface that does not exist today. |
| E3 State transitions | New pending states (`pausePendingAt`, `cancelPendingAt`) and an effective-state rule (`spendFromStream` / `accruedQuota` must use effective state, not raw state). The controller state machine touches the money path — the highest-risk change surface in this report. |
| E4 PostOp non-reversion | **Guaranteed** for pause/cancel *if* the delay invariant holds: a scheduled change cannot take effect inside any live op's window, so postOp can never see a newly-paused/cancelled stream. |
| E5 Accounting | Conserved — and cleaner than D2: no fallback, no quota overrun at all. Validation authorizes exactly what settles. |
| E6 Reservation consistency | **Best of all designs.** No overrun of any kind: validation admits exactly what settles, because the stream state cannot change inside the window. |
| E7 Reentrancy | New state reads in `spendFromStream`/`accruedQuota`; no new external calls. Moderate risk from the state-machine change itself (effective-state logic must be identical in every reader). |
| E8 Pause/cancel behavior | **Safety regression for incident response.** Emergency pause/cancel is delayed by ≥ validityWindow (≥15 min in fixtures). An operator responding to an active exploit cannot stop sponsorship immediately. This is the design's central cost. |
| E9 Cross-policy isolation | Unchanged (per-stream pending state). |
| E10 Gas | Not measured. Validation adds one pending-state read (same order as D1's +2,620 gas); postOp unchanged (no fallback branch). Estimated validation delta ≈ D1's (+2–3k gas). |
| E11 Size | **Estimated, not measured:** two-step pause/cancel in the controller ~400–600 B (room available: controller headroom 18,629 B); paymaster/lib changes ~D1's (+124 B lib). Paymaster +0 B expected (same shape as D1). |
| E12 ERC-4337 v0.7.0 | Compatible: validation-time change only. |
| **Q1 Guarantee?** | **Yes, for pause/cancel — conditional on the delay ≥ validityWindow configuration invariant holding.** Does not cover spender-revoke unless revoke is timelocked too (not proposed here — see §7.4). |

### 7.3 What D3 does NOT fix

- **Spender-revoke** (unless revoke is also timelocked — that extends the design and the incident-response cost to revocation too).
- **Emergency response speed** — it *creates* this cost (see E8).
- **Misconfiguration risk**: a deployment with delay < validityWindow silently reopens the hole. Needs a deployment-time assertion (delay ≥ validityWindow enforced in the controller constructor or in the deployment script).
- **Migration**: already-paused streams stay paused; already-pending changes (none exist at baseline) need a defined treatment.

### 7.4 Recommendation on D3

D3 is the **principled alternative if the owner refuses all fallbacks** (i.e. refuses to overturn R-1 and Defect-1): it preserves both named decisions and closes pause/cancel with zero quota overrun. Its price is delayed emergency response and a new governance surface. D1 composes with D3 (D1 is the pending-aware validation's base case). If D3 is chosen, timelock revoke as well, or the revoke residual remains and D4 must carry it.

---

## 8. Design D4 — Operational (no contract change)

### 8.1 Design

1. **Key separation:** the stream-owner key ≠ the bundler-beneficiary key. The attack requires one operator to hold both (pause the stream *and* collect the beneficiary payment). Separating them makes the attack require collusion between two key holders instead of one operator's unilateral action.
2. **Detector:** monitor `StreamPaused` / `StreamCancelled` / `SpenderUpdated` events + `SHORT_obs`, plus the D2 fallback events if D2 ships. Alert on any pause/cancel/revoke of a stream with live sponsored ops, and on any `SHORT_obs` movement.
3. **Redeploy runbook:** the §9b halt + detector + redeploy runbook live (already the standing residual control from 8.5.17).
4. **Optional `H_halt` tightening:** 0.06 → 0.03 ether halves the per-episode net drain. **0-byte change** (a constant). But it does **not** bound cumulative loss — episodes repeat after rebaseline — and below ~0.02 ether it starts interacting with the O-E1 drift budget of 11k gas/op at high gas prices (e.g. 11k gas at 500 gwei = 0.0055 ether). `H_halt` is the **upper** side of the F-S1-1 two-sided check; tightening it cannot unbrick anything.

### 8.2 Evaluation

| Criterion | Assessment |
|---|---|
| E1 Enforceability | **Not enforceable on-chain.** D4 is a control, not a fix. It raises the cost / shortens the window; it cannot prevent a determined single operator who holds both keys or who accepts the detection risk. |
| E2 Authorization | Requires operational discipline (two keys, two holders or two HSMs) and a live detector. No contract authorization change. |
| E3–E4 | No state or postOp change. |
| E5 Accounting | Does not change accounting; shortens the time-to-detection, which bounds the *number* of episodes only if the response (halt/redeploy) is fast and reliable. |
| E6–E7 | No reservation or reentrancy change. |
| E8 Pause/cancel behavior | No change to legitimate use. |
| E9 Cross-policy isolation | Key separation is per-stream-owner; a compromised bundler key alone cannot mask (it cannot pause). |
| E10 Gas / E11 Size | **0 gas, 0 bytes.** |
| E12 ERC-4337 v0.7.0 | N/A. |
| **Q1 Guarantee?** | **No.** D4 cannot guarantee that a pause or stream failure cannot create an unaccounted sponsor loss. It is a detection + response control. |

### 8.3 What D4 does NOT fix

- Anything on-chain. It is the honest fallback if no on-chain design is accepted, and it is **required alongside any design** for the revoke residual (if D2-R is refused) and for detection (the D2 fallback events need a monitor, or the fallback is silent in practice).

---

## 9. Considered and rejected

| Idea | Why rejected |
|---|---|
| **Revert-with-compensation** (postOp reverts but somehow records the charge) | Impossible. A reverted postOp's SSTOREs roll back; only the deposit debit + events survive (§1.2). There is no on-chain hook to record anything after a postOp revert. |
| **Lowering the gas floors** (300k validation / 650k postOp) | Forbidden by the task. The floors are the safety margin; the designs fit under them as measured. |
| **Fee caps on victim ops** (constrain what victims sign) | Cannot constrain what victims sign or when basefee falls. The operator controls the bundle, not the victims' fee choices. |
| **Validation-revert on paused** (deny the op instead of settling base-only) | Worse than D1: it turns a paused stream into a denial-of-service on legitimate users (their ops fail instead of settling base-only), and it does nothing for the in-bundle path. D1's base-only settlement is strictly better. |
| **Blanket fallback** (fall back on *any* `spendFromStream` failure) | Reopens Phase 3.1 Defect 1: a never-debitable stream would grant infinite quota (validation admits stream quota, postOp silently charges base, unbounded by the per-op bound because the stream could *never* be debited — the failure is permanent, not transient). The selector-exact fallback is the whole point of D2. |
| **Paymaster-level `pause()` as mitigation** | The paymaster's own `pause()` halts *all* sponsorship — it is a global kill-switch, not a per-stream control. It cannot be triggered by the detector per-stream, and using it against one bad stream denies service to every policy. Not a fix for R-23. |

---

## 10. Ranking and recommendation

### 10.1 Ranking

| Rank | Design | Closes | Cost | Risk |
|---|---|---|---|---|
| 1 | **D1** | Pre-validation pause + interleave | +0 B paymaster, +124 B lib, +253 B controller, +2,620 gas validation | Lowest — 0 pre-existing failures |
| 2 | **D2-P** | In-bundle pause | +250 B lib (with D2-C), postOp ≤468,624 | Low — reverses no named decision |
| 3 | **D2-R** | In-bundle revoke (repeatable) | +75 B lib, postOp ≤466,358 | Medium — reverses Defect-1 part (2); needs owner decision |
| 4 | **D2-C** | In-bundle cancel (one-shot) | (in D2-P+C +250 B), postOp ≤448,818 | Medium — reverses R-1; needs owner decision |
| 5 | **D3** | Pause + cancel, both orderings, R-1-preserving | ~400–600 B controller (est.), delayed emergency response | Medium-high — new state machine + governance surface |
| 6 | **D4** | Nothing on-chain; detection + response | 0 B, 0 gas | — (control, not fix) |

### 10.2 Recommended design

**Ship D1 + D2-P as the core. Ship D2-R and D2-C as separately owner-gated extensions. D4 is mandatory alongside any on-chain design.**

- **Core (no owner overturn needed): D1 + D2-P.** Closes the pre-validation pause path, the C3 interleave, and the in-bundle pause path — the live primitive, and the profitable one at N≥4. Reverses no named decision. Total cost: paymaster +0 B (24,562 B, margin 14 B preserved); lib +374 B (D1 +124, D2-P+C +250 — note the +250 figure is for P+C together; shipping P without C saves roughly half of it, to be measured exactly by the implementation phase); controller +253 B. Validation +2,620 gas; postOp pause-fallback 468,624 gas.
- **Extension 1 (needs owner decision): D2-R.** Closes the repeatable revoke primitive. Needs an explicit owner decision to overturn Phase 3.1 Defect-1 part (2) (§6.4). Cost: +75 B lib. If refused, the revoke residual remains and D4 must carry it (detector on `SpenderUpdated` + `SHORT_obs`).
- **Extension 2 (needs owner decision): D2-C.** Closes the one-shot in-bundle cancel. Needs an explicit owner decision to overturn R-1 (§6.4). Cost: part of the +250 B D2-P+C figure. If refused, the cancel residual remains (one-shot per stream; profitable at N≥4 per P1, but each episode burns a stream).
- **If both extensions are granted**, the shipped set is **D1 + D2 (P+C+R)**, which closes **all three** in-bundle primitives and answers Q1 with **yes** for pause, cancel, and revoke.
- **If all fallbacks are refused**, ship D1 + D3 (timelock pause/cancel, and timelock revoke too) + D4. D3 is the principled R-1-preserving alternative, priced in emergency-response speed.
- **D4 is mandatory in every case**: key separation, detector (on `StreamPaused` / `StreamCancelled` / `SpenderUpdated` + the D2 fallback events if D2 ships), redeploy runbook.

### 10.3 Owner decisions required (before the implementation phase ships D2)

1. **D2-C:** overturn R-1's "no base fallback after cancellation" rule? (15 tests pin it.)
2. **D2-R:** overturn Phase 3.1 Defect-1 part (2)'s "fail loud on post-validation revoke" rule? (2 tests pin it.)
3. (Implicit in 1–2:) accept the per-op quota overrun bound (one `maxSpendPerTx` per in-flight op) for the fallback paths.

### 10.4 Conditions before shipping D2 (implementation phase must satisfy)

- **C1 — Burning-defender + fallback gas:** measure directly on the CH-48 rig (same worst-case unit, pause stream between validation and measured postOp, assert < 650k). Current estimate ~639k (margin ~11k) is **not** a measurement. If it exceeds 650k, D2 cannot ship with the burning defender active — fall back to D1 + D3.
- **C2 — M2 re-measurement:** the gas-profile suite must re-measure M2 validation (plain/window) with D1's +2,620 gas; implied ~281,466 / ~287,036 must be confirmed under 300k.
- **C3 — Test updates:** update the 18 pre-existing tests in §6.5 to assert the new fallback behavior (with comments recording the owner decisions from §10.3), not merely delete them.
- **C4 — Detector keys:** the D2 fallback events (`StreamPausedFallbackToBase`, `StreamCancelledFallbackToBase`, `StreamSpenderRevokedFallbackToBase`) must be added to the detector before deployment; a fallback that nobody monitors is silent in practice.
- **C5 — D2-R note:** if D2-R ships, the Defect-1 regression tests must be updated to assert the *narrowness* property (never-authorized stream still cannot validate — that part is unchanged) alongside the new fallback behavior.

---

## 11. What each design does NOT fix (matrix)

| Residual | D1 | D2-P | D2-C | D2-R | D3 | D4 |
|---|---|---|---|---|---|---|
| In-bundle pause (profitable N≥4) | ✗ | ✓ | — | — | ✓ | ✗ (detect only) |
| In-bundle cancel (one-shot) | ✗ | — | ✓ | — | ✓ | ✗ (detect only) |
| In-bundle revoke (repeatable) | ✗ | — | — | ✓ | ✗ (unless timelocked too) | ✗ (detect only) |
| Pre-validation pause | ✓ | — | — | — | ✓ (pending-aware) | ✗ |
| C3-style interleave | ✓ | — | — | — | ✓ | ✗ |
| Cumulative loss across rebaselines (for any *un-closed* primitive) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ (bounds episodes only via response speed) |
| Per-op quota overrun (≤1 maxSpendPerTx) | — | bounded, not eliminated | bounded | bounded | ✓ (none) | — |
| Emergency-response speed | ✓ | ✓ | ✓ | ✓ | ✗ (delayed ≥ window) | ✓ |
| Detection (needs a monitor) | ✗ | ✗ (events exist, monitor needed) | ✗ | ✗ | ✗ | ✓ |

**No design in this report bounds cumulative loss across rebaselines for a residual primitive.** If any primitive is left un-closed, its episodes repeat after each `rebaselineDeposit`, each draining up to `H_halt` + one op charge. The only complete answer is closing all three primitives (D1 + D2(P+C+R)) or closing pause/cancel by timelock (D3) plus revoke by timelock or D2-R.

---

## 12. F-S1-1 compliance per design

The owner decision (2026-12-08, HEAD `a5e60b0`, Option (a) ACCEPT FAIL-CLOSED, 6 conditions) forbids, in particular, any owner-only recovery mechanism recreating option (b): **no privileged adopt-surplus / unbrick function**. None of the designs below touches `_checkFundingLedger`, `rebaselineDeposit`, or withdrawal; none adopts surplus; none creates an unbrick path.

| Design | F-S1-1 compliance |
|---|---|
| **D1** | **Compliant.** No owner recovery, no surplus adoption, no change to the funding ledger / `rebaselineDeposit` / withdrawal. Validation-time read only. |
| **D2-P** | **Compliant.** The fallback settles from the sponsor's own base budget (already admitted by check 9); it does not adopt surplus, does not touch `E_p` / `D_live`, does not create an unbrick path. `SHORT_obs` unchanged. |
| **D2-C** | **Compliant** (same as D2-P). Note: D2-C reverses **R-1**, which is a *design decision*, distinct from F-S1-1. R-1 reversal needs an owner decision (§10.3), but it is not an F-S1-1 violation. |
| **D2-R** | **Compliant** (same as D2-P). Note: D2-R reverses **Defect-1 part (2)**, a *remediation decision*, distinct from F-S1-1. Needs an owner decision (§10.3), but it is not an F-S1-1 violation. |
| **D3** | **Compliant.** Timelock on pause/cancel only; no funding-ledger interaction. (The timelock itself is a *delay* on an owner action, not a recovery mechanism.) |
| **D4** | **Compliant.** `H_halt` tightening touches only the **upper** side of the F-S1-1 two-sided check; tightening it cannot unbrick anything. Key separation and monitoring are operational controls. |

---

## 13. Open questions / required confirmations

1. **Owner decisions (§10.3):** D2-C (overturn R-1?) and D2-R (overturn Defect-1 part (2)?). These gate the extensions.
2. **C1 (burning-defender + fallback gas):** must be measured by the implementation phase; the ~639k estimate is not a measurement.
3. **D3 delay value:** if D3 is chosen, the delay must be ≥ the *deployment's* `validityWindow` (immutable constructor parameter; 900 s in fixtures) and enforced at deployment time. Who owns the delay value (immutable vs timelocked governance)?
4. **Defender `_streamAvailableFor` consistency:** D1 deliberately leaves the defender's looser view unchanged (harmless — ANDed with the paymaster's tighter check). Should it be aligned anyway for audit clarity? Optional follow-up, not load-bearing.
5. **D2-P+C size split:** the +250 B figure is for P+C together; the implementation phase should measure P-only and C-only exactly if the owner grants only one extension.

---

## Appendix A — Probe inventory and reproduction

All probes ran in an isolated worktree (`git worktree add /tmp/8518-s2 a5e60b0`); the main tree's contracts/tests were **not** modified. Durable copies under `~/workspace/8518-s2-work/`.

| File | Contents |
|---|---|
| `Phase8518Sergeant2Probes.t.sol` | Probe tests (21 tests): P1 multi-victim N=1/2/3/5/10, P1b per-op costs + normal control, R23-copy, D1a/D1b/D1c, D1gas cold/warm, D2a/D2b/D2c/D2e, D2gas normal/paused/cancelled/revoked. Final run under D1+D2+R: 13 passed, 8 failed (the 8 assert old behavior — P1×5, P1b-masked, D1c, R23-copy — expected: the behavior is fixed). |
| `GasPassPaymasterLib.D1D2.sol` | Lib with D1+D2(P+C) (pre-D2-R snapshot). |
| `GasPassPaymasterLib.D1D2R.sol` | Lib with D1+D2(P+C+R) (final probed state). |
| `d1d2-contracts.diff` | Full contract diff D1+D2(P+C): paymaster +16, lib +87, controller +18 (115 insertions, 6 deletions). |
| `p1.log`, `p1b.log` | P1 multi-victim + per-op-cost runs. |
| `d1-baseline.log`, `d1-after.log` | D1 behavior + gas runs. |
| `d2.log`, `d2r.log` | D2(P+C) and D2-R runs. |
| `fullsuite-d1only.log` | D1-only full suite: **832 passed, 4 failed, 2 skipped (838)**. |
| `fullsuite-d1d2.log` | D1+D2(P+C) full suite: **812 passed, 24 failed, 2 skipped (838)**. |
| `d2r-integration.log`, `d2r-remediation.log` | D2-R delta suites (2 extra pre-existing failures). |
| `probe-final.log` | Final probe run under D1+D2+R: 13 passed, 8 failed. |
| `sizes-d1d2r.txt` | Final `forge build --sizes` (D1+D2+R). |

Reproduction (from the worktree, `export PATH="$HOME/.foundry/bin:$PATH"`):

```bash
forge test --match-contract Phase8518Sergeant2ProbeTest -vv
forge test   # full suite (takes ~3-8 min; D1-only ~163 s in this environment)
forge build --sizes
```

## Appendix B — Full-suite regression tables

| State | Passed | Failed | Skipped | Total | Pre-existing failures |
|---|---|---|---|---|---|
| Baseline (`a5e60b0`) | 816 | 0 | 2 | 818 | 0 |
| D1 only | 832 | 4 | 2 | 838 | **0** (4 = my D2 probe tests) |
| D1 + D2 (P+C) | 812 | 24 | 2 | 838 | **16** (15 cancel + 1 pause) |
| D1 + D2 (P+C+R) | — | — | — | — | **18** (15 cancel + 1 pause + 2 revoke; full suite not re-run for R — delta verified on the two affected suites, §6.5) |

## Appendix C — Selector and event reference

| Name | Value |
|---|---|
| `StreamIsPaused()` selector | `0xe7d84919` |
| `StreamIsCancelled()` selector | `0xa209a345` |
| `CallerNotPolicyPaymaster(address,bytes32)` selector | `0x74ce0695` |
| `StreamPausedFallbackToBase(bytes32,uint256)` topic | `0x19d2fa9b…` |
| `StreamCancelledFallbackToBase(bytes32,uint256)` topic | `0x38e50b68…` |
| `StreamSpenderRevokedFallbackToBase(bytes32,uint256)` topic | `0xf5635154…` |

---

*Sergeant 2, Phase 8.5.18. Design only — no contracts, SDK, scripts, or existing reports were modified in the main tree. No commit made (coordinator commits at the end).*
