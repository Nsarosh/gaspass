# Phase 8.5.4 — Complete State-Transition Table

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 3 (`/tmp/854-drafts/S3_THEOREM_B2.md` §3 — the 70-transition
enumeration; `/tmp/854-drafts/S3_WITHDRAWAL_FUND.md` §§1–5),
Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2–3),
Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md`, `/tmp/854-drafts/S2_SETTER_INVENTORY.md`).
**Purpose.** This table REPLACES 8.5.3 §2, which the 8.5.3-B re-audit DISPROVED
(B-C14: 70 transitions enumerated, 61 outside §2; 17 PASS / 13 FAIL / 40 NOT PROVEN;
§2 R2 wrong three ways, R3+R5 double-count, R9 omits prefund debit). This table is
enumerated from first principles (by actor × operation × state), not by patching
§2. **Completeness of the enumeration itself is NOT PROVEN** (proof obligation
B2-9) — an independent re-enumeration is required.

**How to read a row.** `Pre` is the precondition (what must hold for the transition
to execute); `Post` is the state change; `Guard` is the design mechanism that
constrains it; `Verdict` is the design team's assessment of the transition against
the invariants (D-1, GATE-HOT, B-DRAIN v2, B-STALE v2, Theorem B-2′ clause (a)).

**Notation.** `D_p, E_p, F_p, R_p, St_p, B_p` as in ACCOUNTING_MODEL.md §2.2.
`SHORT_p` = recorded reverted-`postOp` charge since last reset. `S_p` = defender
recorded spend. `tripped_p` = defender circuit-breaker state. `HB_p` =
`lastHeartbeatAt` (paymaster mirror). `U_p` = max users. `W_p` = policy window.

---

## 1. Funding & configuration transitions (T-01–T-12)

| # | Transition (actor → operation) | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-01 | Sponsor → fund policy (paymaster-mediated deposit) | Policy active + allowlisted; `maxSpendPerTx > 0`; env cap == `C_p`, env threshold == `T_p` | `D_p += amount`; `N_p += amount`; `D_ref_p = D_p` (first funding) | Funding gate (§3.1 ACCOUNTING_MODEL) | PASS |
| T-02 | Anyone → direct `depositTo(pm_p)` | None (permissionless) | `D_p += amount`; `N_p` unchanged | B-FUND v2 detect + reconcile | PASS (bounded, §5 ACCOUNTING_MODEL) — masking 1:1 |
| T-03 | Anyone → plain transfer to `pm_p` (`receive()`) | None | `D_p += amount` (via `depositTo(msg.sender)` forwarding) | Same as T-02 | PASS (bounded) |
| T-04 | Admin → `updatePolicy` (tightening: lower cap, lower gas cap, remove target, raise threshold) | Policy exists | Policy field updated; `W′_p`/`H_p` recomputed downward | P-FREEZE-B field gate (tightening permitted) | PASS |
| T-05 | Admin → `updatePolicy` (loosening: raise gas cap, add target, lower threshold, sponsor/paymaster re-point, `requiresReservation` true→false) | `D_p == 0` AND `R_p == 0` | Policy field updated | P-FREEZE-B field gate (loosening reverts while funded) | PASS (conditional on the freeze shipping) |
| T-06 | Admin → `updatePolicy` (loosening) while `D_p > 0` | — | REVERTS | P-FREEZE-B field gate | PASS (the revert IS the protection) |
| T-07 | Timelock → `resetCap()` (first, `D_ref == 0`) | `R_p == 0` | `SHORT_p := 0`; `D_ref_p` set; forgiven amount emitted | Y-4 (monitor-visible) | PASS |
| T-08 | Timelock → `resetCap()` (later) | Paused; `R_p == 0` | `SHORT_p := 0`; `D_ref_p` updated; forgiven amount emitted | Pause → wait → reset → unpause sequence | PASS |
| T-09 | Timelock → `resetCap()` while `R_p > 0` | — | REVERTS | Reset precondition | PASS |
| T-10 | Admin → `setPolicyAllowed(p, true/false)` | Policy exists | Allowlist updated | Default DENY (8.5.1); validation checks allowlist | PASS |
| T-11 | Timelock → `transferOwnership` / `acceptOwnership` | `D_p == 0 AND R_p == 0` | Owner changes (to timelock) | P-FREEZE-B ownership freeze | PASS (conditional) |
| T-12 | Anyone → `renounceOwnership()` | `D_p == 0 AND R_p == 0` | REVERTS while funded; owner → address(0) only if unfunded | P-FREEZE-B (renounce bricks the unit) | PASS (conditional) |

## 2. Reservation transitions (T-13–T-22)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-13 | User → `reserve(p, amount)` | `R_p + amount ≤ E_p`; `amount ≤ maxSpendPerTx_p` (per-op); policy active, not tripped, not stale, not drain-halted | `R_p += amount`; reservation created | B-CAP-RESERVE admission check; validation-time checks | PASS (conditional on (a)–(d) of ACCOUNTING_MODEL §3.3, else `δ_race` fallback) |
| T-14 | User → `reserve(p, amount)` exceeding cap | `R_p + amount > E_p` | REVERTS | Admission check | PASS |
| T-15 | User/operator → `release(reservation)` | Reservation live | `R_p -= reservedAmount`; reservation closed | Y-5 single-release (full amount, exactly once) | PASS |
| T-16 | Operator → `markFailed(reservation)` | Reservation live; op failed/reverted | `R_p -= reservedAmount`; reservation closed | Y-5 single-release | PASS |
| T-17 | Anyone → `releaseExpired(reservation)` | Reservation expired (`block.number > expiry`) | `R_p -= reservedAmount`; reservation closed | Y-5 single-release | PASS |
| T-18 | Paymaster → settlement debit (settled op) | Op executed | `E_p` debited by `charge_true`; `X_p += charge_true`; `R_p -= reservedAmount` (if reserved) | Exact-charge reconstruction (§2.3 ACCOUNTING_MODEL) | PASS |
| T-19 | Paymaster → settlement debit (reverted `postOp`) | `postOp` reverted | `D_p` charged `min(actualGas, prefund)` by EntryPoint; `X_p` unchanged; `SHORT_p += charge_true` | B-DRAIN v2 (§2.3) | PASS (bounded by DRAIN-BOUND) |
| T-20 | Paymaster → settlement (op reverted before `postOp`, charge == prefund) | `actualGasCost > prefund` | `D_p` charged exactly `prefund`; `X_p` unchanged; prefund stays in overstatement pool `P_i` for the bundle | A5 (ATTACK_TRACES §1) | PASS |
| T-21 | 9 users → 9 worst-case `reserve()` (lock-exhaustion construction) | Each `amount = maxSpendPerTx` | `R_p` reaches 9×`maxSpendPerTx`; further `reserve()` reverts until expiry (≤ `W_p`) | Reservation lifetime bounded by `W_p`; `R_p ≤ E_p` | PASS (bounded availability effect, NOT PROVEN as a money effect — no money moves) |
| T-22 | Timelock → drain procedure zeroing | Paused; `R_p == 0` | `E_p := 0`; `R_p := 0` (already 0) | GATE-HOT §4.5 | PASS |

## 3. Validation & execution transitions (T-23–T-34)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-23 | Bundler → `handleOps` validation loop (all ops) | Each op: policy allowlisted; defender non-zero; owner is timelock; escrow check; B-DRAIN v2 check (`SHORT_obs ≤ H_halt`); B-STALE v2 check (`HB_p` fresh); defender caps; reservation exists (if required) | Prefund debited per op (`A_p` decreases by prefund) | All checks are `view` (read-only) except the EntryPoint's prefund debit | PASS |
| T-24 | Bundler → `handleOps` validation failure (any op) | Any check fails | ENTIRE bundle aborts; zero executions; prefunds refunded | Two-loop shape (EntryPoint :174–208) | PASS |
| T-25 | Bundler → `handleOps` execution loop (settled op) | Op validated | Target called; `postOp` runs; `charge_true` recorded in `X_p` | Exact-charge reconstruction | PASS |
| T-26 | Bundler → `handleOps` execution loop (reverted `postOp`) | Op validated; `postOp` reverts | `D_p` charged `min(actualGas, prefund)`; `SHORT_p += charge_true`; op marked reverted | B-DRAIN v2; DRAIN-BOUND | PASS (bounded) |
| T-27 | Bundler → `handleOps` with 30 reverted ops in one bundle (A1) | `SHORT* = H_halt` exactly | Op 2 validation reverts → ENTIRE bundle aborts, zero drain | B-DRAIN v2 validation check counts outstanding prefunds `P_i` | PASS |
| T-28 | Bundler → `handleAggregatedOps` (same attack as T-27) | Same as T-27 | Same as T-27 | Same two-loop shape | PASS |
| T-29 | User → `validatePaymasterUserOp` with empty context | Context empty | REVERTS (fail-closed) | P-DRAIN-5 | PASS |
| T-30 | User → validation with stale heartbeat | `block.number − HB_p > T_stale_p` | REVERTS `StaleMonitor` | B-STALE v2 | PASS |
| T-31 | User → validation with `SHORT_obs > H_halt_p` | Drain halt active | REVERTS `DrainHalt` | B-DRAIN v2 | PASS |
| T-32 | User → validation with defender tripped | `tripped_p == true` | REVERTS (circuit breaker) | Defender trip | PASS |
| T-33 | User → validation with expired `validUntil` | `validUntil` past (or 0 — CRIT-1 fix) | REVERTS | ERC-7562 validity-window clamp (8.5.1 fix) | PASS |
| T-34 | User → validation with policy expired / entitlement expired | Expiry passed | REVERTS | Expiry clamp (8.5.1 CRIT-1 fix) | PASS |

## 4. Defender transitions (T-35–T-44)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-35 | Paymaster → `recordSpend(p, amount)` | Caller is `pm_p` (via registry `getPolicyPaymaster`) | `S_p += amount` | `_requirePolicyPaymasterOrAdmin` | PASS |
| T-36 | Attacker → `recordSpend(p, amount)` (fabricated) | Caller is NOT `pm_p` | REVERTS | Caller gate (CH-7 / X-17: registry re-pointing frozen) | PASS (conditional on the freeze) |
| T-37 | Anyone → `evaluateAndTrip()` (permissionless) | None | Evaluates live rate; if `rate > T_p`, sets `tripped_p = true`; writes NOTHING to `HB_p` | B-STALE v2 separation (BX-11 fix) | PASS |
| T-38 | Drainer → `evaluateAndTrip()` every block (refresh attempt) | Monitor stopped | `HB_p` UNCHANGED; after `T_stale`, validation reverts `StaleMonitor` | Separation (S-A1) | PASS |
| T-39 | Monitor → `heartbeat(observedBlockNumber)` | Caller has `MONITOR_ROLE`; `block.number − observed ≤ 10` | `lastHeartbeatAt_def` updated; mirrored to `pm_p` via `noteHeartbeat` | MONITOR_ROLE + recency check | PASS |
| T-40 | Drainer → `heartbeat()` directly | Caller lacks `MONITOR_ROLE` | REVERTS | AccessControl (S-A2) | PASS |
| T-41 | Drainer → replay old heartbeat | `observedBlockNumber` stale | REVERTS (recency check) / impossible (nonce) | Recency check (S-A3) | PASS |
| T-42 | Admin → `resetCircuitBreaker(p)` | `tripped_p == true` | `tripped_p = false` | Admin-only; does NOT clear `SHORT_p` or `HB_p` | PASS |
| T-43 | Admin → `setRegistry(newRegistry)` while funded | `D_p > 0 OR R_p > 0` | REVERTS | P-FREEZE-B (X-17, two blast radii) | PASS (conditional on the freeze) |
| T-44 | Admin → `setRegistry(newRegistry)` while unfunded | `D_p == 0 AND R_p == 0` | Registry pointer updated | Unfunded — no money at risk | PASS |

## 5. Stream transitions (T-45–T-52)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-45 | Stream → `checkpointStream()` (permissionless) | None | `accruedCheckpoint` updated forward-only (monotone) | Monotone-forward-only; stale-checkpoint over-admission bound exactly 0 (8.4) | PASS |
| T-46 | Stream → `accruedQuota()` (view) | None | Returns `max(0, accruedCheckpoint − spent)` from stored state only; zero TIMESTAMPs in validation | 8.4 stream checkpoint design | PASS |
| T-47 | Paymaster → `postOp` stream debit (settled) | Stream active | Stream spent updated; portion computed from pinned stream id | R-1 fix (pinned authorisation, `isStreamCancelled` check BEFORE portion computation) | PASS |
| T-48 | Paymaster → `postOp` stream debit (cancelled mid-flight) | Stream cancelled between validation and `postOp` | REVERTS `StreamDebitFailed` | R-1 fix | PASS |
| T-49 | Owner → `setStreamController(newController)` mid-flight + colliding id | Contrived | Stream id collision could misattribute a debit | **NOT PROVEN** — documented edge, unfixed (R-1 caveat) | NOT PROVEN |
| T-50 | Admin → `stream.setRegistry(newRegistry)` while funded | `D_p > 0 OR R_p > 0` | REVERTS | P-FREEZE-B (same omission class as X-17) | PASS (conditional) |
| T-51 | User → spend via stream at rate `r` | Stream active; quota remaining | Quota consumed; `S_p` updated | Stream accrual (bounded drift ≤ rate × window) | PASS |
| T-52 | User → spend via stream after expiry | Stream expired | REVERTS (validation-time expiry clamp) | Expiry clamp | PASS |

## 6. Withdrawal & value-out transitions (T-53–T-62)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-53 | Timelock → `withdrawFromEntryPoint(p, amount)` | (0) `F_p − R_p ≥ H_p`; (1) `amount ≤ F_p − R_p − H_p` | `D_p -= amount`; funds to `sponsor(p)` | GATE-HOT (0)+(1); custody I-W5; NO `to` parameter | PASS |
| T-54 | Timelock → `withdrawFromEntryPoint(p, amount)` violating (1) | `amount > F_p − R_p − H_p` | REVERTS | GATE-HOT (1) | PASS |
| T-55 | Timelock → `withdrawEscrow(p, amount)` | (0); (2) `amount ≤ E_p − R_p` AND `amount ≤ D_p − R_p − H_p` | `E_p -= amount`; funds to `sponsor(p)` | GATE-HOT (0)+(2); custody | PASS |
| T-56 | Timelock → `withdrawStake(p, amount)` | (0)+(1) on stake-adjusted float | `St_p -= amount`; funds to `sponsor(p)` | GATE-HOT; custody (closes 8.5.3-B stake finding) | PASS |
| T-57 | Timelock → `withdrawNative(p, amount)` | (0)+(1) on native-adjusted float | `B_p -= amount`; funds to `sponsor(p)` | GATE-HOT; custody | PASS |
| T-58 | Timelock → `creditEscrowFromFloat(p, amount)` | (0)+(1) | `E_p += amount`; `F_p -= amount` (internal reclassification; moves neither IN nor OUT per Y-3) | GATE-HOT (0)+(1) | PASS |
| T-59 | Timelock → `drainToSponsor(p)` | Timelock; paused; `R_p == 0`; atomic `E_p := 0` | `D_p := 0`; `E_p := 0`; all funds to `sponsor(p)`; B-DRAIN re-baseline to zero | GATE-HOT §4.5 (strictly stronger preconditions) | PASS |
| T-60 | Timelock → `drainToSponsor(p)` while live | Unit not paused OR `R_p > 0` | REVERTS | Drain preconditions | PASS |
| T-61 | Anyone → `entryPoint.withdrawTo` directly (not via paymaster) | Caller is `msg.sender` | Moves CALLER's own deposit only; cannot move `D_p` | EntryPoint `msg.sender` keying (B-1) | PASS |
| T-62 | Anyone → `entryPoint.withdrawStake` directly | Caller is `msg.sender` | Moves CALLER's own stake only; cannot move `St_p` | EntryPoint `msg.sender` keying (B-2) | PASS |

## 7. B-FUND / deposit transitions (T-63–T-66)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-63 | Monitor → alert on direct `Deposited` event | `Deposited` event not from funding flow | Alert raised; guardian pauses above dust (`H_p`/100) | B-FUND v2 detect | PASS |
| T-64 | Timelock → `rebaselineDeposit()` | `R_p == 0`; guardian pause active | Surplus absorbed into `D0_p`; `maskedAtMost_p` recorded; `E_p` recomputed | B-FUND v2 reconcile | PASS |
| T-65 | Attacker → direct deposit + reverted-`postOp` drain (masking) | Direct deposit `X` | `SHORT_p` stays flat during masking; after re-baseline, subsequent drain tracks in `SHORT_p` | Masking bounded 1:1 (self-funded) | PASS (bounded, not closed) |
| T-66 | Attacker → direct deposit to miswired unit (EOA owner, zero defender) | None | `D_p` increases; validation REVERTS (defender-zero / owner-timelock / allowlist checks) | B-FUND as sponsoring property (F-8) | PASS (cannot spend) |

## 8. Cross-policy transitions (T-67–T-70)

| # | Transition | Pre | Post | Guard | Verdict |
|---|---|---|---|---|---|
| T-67 | Operator → `updatePolicy(q, …)` changing a cap | Operator is registry admin | `q`'s cap changes; `p` unaffected | A5 — operator power is real (T-B2-2 expects it) | ACKNOWLEDGED (excluded by class) |
| T-68 | Operator → `updatePolicy` re-pointing `q`'s paymaster to `pm_p` while `D_q > 0` | `D_q > 0` | REVERTS | P-FREEZE-B paymaster-change gate (B-9) | PASS |
| T-69 | Anyone → permissionless `rollover()` | None | Daily remaining restored on `p` AND `q` simultaneously | CH-2 (acknowledged; bounded by per-policy daily cap) | ACKNOWLEDGED |
| T-70 | Anyone → `setTokenPolicy(tokenId, otherPolicy)` while funded | Either policy funded | REVERTS | P-FREEZE-B NFT re-binding freeze (CH-3) | PASS (conditional) |

---

## 9. What this table does NOT cover (explicit gaps)

1. **T-49 (stream controller re-point mid-flight + colliding id)** — NOT PROVEN.
   The R-1 caveat survives into this design. It is a contrived edge (requires an
   owner-only re-point in the validation-to-`postOp` window AND a colliding stream
   id), but it is not closed.
2. **Enumeration completeness NOT PROVEN (B2-9).** This table enumerates 70
   transitions from first principles. An independent re-enumeration is required;
   any transition found by the re-enumeration that is not in this table is a
   finding against the design.
3. **Conditional verdicts.** 14 rows are PASS conditional on a mechanism shipping
   (the P-FREEZE-B freeze, the B-CAP-RESERVE conditions (a)–(d), the companion
   gates). A conditional PASS is not a PASS of the shipped system — it is a PASS
   of the design IF implemented as specified. The VERDICT.md verdict reflects this.
4. **The 8.5.3 §2 errors, corrected.** R2 (wrong three ways — the old table's
   prefund accounting, reservation accounting, and settlement accounting were each
   wrong) is replaced by T-18/T-19/T-20/T-23/T-25/T-26. R3+R5 double-count (the old
   table counted the same reservation twice in the cap check) is replaced by T-13
   with the own-`w_i` resolution (§3.3 ACCOUNTING_MODEL). R9 (omits prefund debit)
   is replaced by T-23 (prefund debited in the validation loop, before any execution).
