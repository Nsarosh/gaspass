# Phase 8.5.4 — Test Matrix (with Expected Results)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2.7, 3.8,
`/tmp/854-drafts/S1_GAS.md` §9), Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md` §9,
`/tmp/854-drafts/S2_SETTER_INVENTORY.md` §7), Sergeant 3
(`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md` §7, `/tmp/854-drafts/S3_THEOREM_B2.md` §6).
**Convention.** "Expected result" is the result the test MUST produce for the design
to hold. A test that currently FAILS against shipped contracts is marked as such —
that failure is itself evidence that the mechanism does not exist yet, not a defect
in the test. No test in this matrix has been written or run; this matrix is a
specification for the implementation phase.

---

## 1. How to read this matrix

| Column | Meaning |
|---|---|
| ID | Stable test identifier (carried from the sergeant drafts where one exists) |
| Test | What the test does |
| Expected | The result the design requires |
| Against shipped code | What happens today (HEAD `d7129ac`) — recorded so the falsification is explicit |
| Blocks | Which P0 / proof obligation the test discharges |

---

## 2. P0-1 — B-DRAIN v2 falsification tests (F-DRAIN-1–F-DRAIN-9)

| ID | Test | Expected | Against shipped code | Blocks |
|---|---|---|---|---|
| F-DRAIN-1 | Same-bundle multi-revert (A1): `SHORT* = H_halt` exactly, then one bundle with 30 validated ops, every `postOp` reverting | Op 2 validation reverts → ENTIRE bundle aborts, zero executions, zero drain | No halt exists — all 30 execute and drain | D-3, D-13 |
| F-DRAIN-2 | Single-op bundles, repeated reverts (A2) | Halt fires at the first bundle with `X_rev > H_halt`; total ≤ `H_halt + maxSpendPerTx + μ·C_p` | No halt — drains indefinitely | D-3 |
| F-DRAIN-3 | Masking alternation (A3): alternate one reverted op with settled ops | Masking is a bounded delay; once `C_p` is exhausted no further masking op validates, `SHORT_obs` becomes exact, halt fires; total ≤ `C_p + H_halt + maxSpendPerTx + μ·C_p` | No halt; masking unbounded | D-14 |
| F-DRAIN-4 | Direct-deposit masking (A4): deposit `X` via `depositTo`, then drain `X` via reverted `postOp`s | `SHORT_obs` stays flat during masking; net effect on the policy is zero (attacker paid `X` to mask `X`); attacker cannot recover `X` (withdrawals go only to `sponsor(p)`) | No `SHORT` tracking at all | D-2, U-5 |
| F-DRAIN-5 | Low-prefund op (A5): `actualGasCost > prefund` | Charged exactly `prefund`; prefund stays in overstatement pool `P_i`; next validation counts it | N/A (no pool) | D-3 |
| F-DRAIN-6 | `handleAggregatedOps` multi-revert (A6) | Same as F-DRAIN-1 | No halt | D-13 |
| F-DRAIN-7 | Validation gas grief (A7): inflate the B-DRAIN check's validation cost | Check adds ~5.7k gas (ESTIMATE); cost does not depend on attacker-controlled inputs; op fails validation (fail-closed) if `pmVerificationGasLimit` is below the cost | N/A | D-10 |
| F-DRAIN-8 | No-false-halt: honest traffic at R1 (3 users, worst-case gas, no reverts) | No halt fires over a full window `W_p` (margin 0.00403 ether, 17× the masking error) | N/A | D-4 |
| F-DRAIN-9 | Precondition enforcement: fund with `maxSpendPerTx = 0` / with `H_p ≤ 10·U_p·maxSpendPerTx` / with `#authorised > U_p` | Funding reverts in each case (P-DRAIN-3/4/2) | Funding does not check these | D-6, D-7, D-8 |

## 3. P0-2 — B-STALE v2 falsification tests (F-STALE-1–F-STALE-9)

| ID | Test | Expected | Against shipped code | Blocks |
|---|---|---|---|---|
| F-STALE-1 | Drainer calls `evaluateAndTrip()` every block while the monitor is stopped (S-A1) | `lastHeartbeatAt_pm` UNCHANGED; after `T_stale`, validation reverts `StaleMonitor` | `evaluateAndTrip()` refreshes liveness (BX-11) — validation keeps succeeding | S-1 |
| F-STALE-2 | Drainer calls `heartbeat()` directly (S-A2) | Reverts (lacks `MONITOR_ROLE`) | No `MONITOR_ROLE` exists | S-5 |
| F-STALE-3 | Drainer replays an old heartbeat (S-A3) | Reverts (recency check `block.number − observed > 10`) | No recency check exists | S-5 |
| F-STALE-4 | Slow drain during monitor outage (S-A4): `r = 0.79·C_p/W_p` | Loss ≈ 0.099·`C_p` before the halt at `T_stale` (κ=1/8) | No halt — drains to the cap | S-2 |
| F-STALE-5 | Burst drain during monitor outage (S-A5) | Loss = `C_p` (hard cap binds in minutes, before `T_stale`) — stated limitation | Same (cap binds) | S-4 |
| F-STALE-6 | Monitor key compromise (S-A6 / T6) | **Attack SUCCEEDS** — B-STALE v2 is defeated; the test documents the stated assumption (key hygiene, rotation, cadence anomaly detection) | Same | S-7 |
| F-STALE-7 | Heartbeat recency boundary: `observed = block.number − 10` vs `− 11` | −10 accepted, −11 reverted | No check exists | S-5 |
| F-STALE-8 | Self-healing: halt active, then a fresh heartbeat arrives | Validation succeeds again with no timelock | N/A | S-6 |
| F-STALE-9 | `evaluateAndTrip` gas at `W_p` = 3600 and 86400 | Recorded; ~128k / ~3M (ESTIMATED) — test 21B measures | Unmeasured | S-10 |

## 4. P0-3 / P0-4 — B-CONFIGURE + P-FREEZE-B tests

### 4.1 Configuration vectors (from the S2 draft §9)

| ID | Test | Expected |
|---|---|---|
| P-VEC-0–9 | 9 positive vectors (valid configurations across the parameter space, incl. the R1 fixture U=3, maxSpendPerTx=0.00122) | Funding succeeds; derived `W′`/`H_p`/`C_p`/`T_p` match the formulas |
| N-FUND-1–12 | 12 negative funding vectors (zero cap, zero threshold, zero window, window < 600, window > 86400, window % 60 ≠ 0, env cap ≠ `C_p`, env threshold ≠ `T_p`, `maxSpendPerTx = 0`, missing env vars, `D0 < H_MIN`, `C_p < W′_p`) | Funding reverts in each case |
| N-CFG-1–9 | 9 negative Configure-script vectors (unset env vars, mismatched env cap/threshold, old-derivation cap = `D0`, old-formula threshold = `cap/window`) | Script reverts (no warn-and-continue) |
| N-SET-1–5 | 5 negative setter vectors (cap=0, threshold=0, window=0, window out of range, window not a multiple of 60) | Setter reverts |
| N-RST-1–3 | 3 negative reset vectors (reset with `R_p > 0`, reset without pause, first reset with `R_p > 0`) | Reset reverts |
| N-OVF-1–2 | 2 overflow vectors (extreme `U_p` / `W′_p` products) | Overflow check reverts (not silent wrap) |
| N-FEE-1–3 | 3 fee-ceiling vectors (feeCeiling = 0, feeCeiling below the live base fee, feeCeiling extreme) | Reverts or clamps as specified |
| N-U-1–2 | 2 user-count vectors (`#authorised > U_p`, `U_p = 0`) | Reverts |
| N-DRACE-1–2 | 2 race vectors (reservation between the cap check and settlement; concurrent `reserve()` calls) | `δ_race` fallback applies or the admission check holds |

### 4.2 Freeze falsification tests (from the S2 draft §7)

| ID | Test | Expected | Against shipped code |
|---|---|---|---|
| F-FREEZE-1–6 | Each FROZEN setter (incl. `defender.setRegistry`, `stream.setRegistry`, `reservation.setRegistry`, `paymaster.setRegistry`, ownership transfer, `renounceOwnership`) called while funded (`D_p > 0 OR R_p > 0`), including by the timelock itself | Reverts in every case (the timelock's power is the DELAY, not an exemption) | **FAILS — every §7 test currently fails against shipped contracts** (no freeze checks exist) |
| F-UPD-1–6 | `updatePolicy` field-gate tests (gas-cap raise, sponsor re-point, paymaster re-point, entitlement re-point, target addition, `requiresReservation` true→false — all while funded; plus tightening cases that must succeed) | Loosening reverts; tightening succeeds | Fails (no field gate exists) |
| F-DEF-REG-1 | `defender.setRegistry(attackerRegistry)` while funded | Reverts | Fails (setter is unguarded) |
| F-DRAIN-1 (S2) | `drainToSponsor()` while live (not paused / `R_p > 0`) | Reverts | N/A (function does not exist) |

## 5. P0-5 / P0-6 — GATE-HOT + B-FUND tests (F-1–F-11)

| ID | Test | Expected | Blocks |
|---|---|---|---|
| F-1 | Float-reducing withdrawal at the gate boundary: `amount = F − R − H` vs `F − R − H + 1` | Boundary succeeds; boundary+1 reverts | W-1, W-2 |
| F-2 | Direct deposit to a miswired unit (EOA owner, zero defender), then attempt a UserOp | Deposit lands (`D_p` increases); validation REVERTS (defender-zero / owner-timelock / allowlist checks) — bypass demonstrated, spending closed | U-1, U-6 |
| F-3 | Direct deposit + revert drain masking (equal size) | `SHORT_p == 0` pre-rebaseline (masking demonstrated); after guardian pause + `rebaselineDeposit()` + unpause, subsequent drain tracks in `SHORT_p` | U-4, U-5 |
| F-4 | Escrow-reducing withdrawal violating the deposit-side conjunct (`amount ≤ E − R` but `amount > D − R − H`) | Reverts (the conjunct the 8.5.3 gate omitted) | W-3 |
| F-5 | `withdrawStake` / `withdrawNative` to an arbitrary `to` address | Reverts (no `to` parameter; recipient is `sponsor(p)` derived live) — pre-fix FAIL demonstration: succeeds before the fix | W-7 |
| F-6 | Same-bundle: withdrawal tx + UserOp bundle in one block, both orderings | Gate reads LIVE `D/E/R` at the withdrawal tx's execution; no interleaving mid-transaction (B-6) | W-8 |
| F-7 | `creditEscrowFromFloat` then `withdrawEscrow` chaining | Composition preserves I-W1–I-W8 (B-12) | W-12 |
| F-8 | Sponsor change then withdraw (the §3.2 attack moved) | Sponsor change reverts while `D_p > 0`; sequence "drain to Alice, then change sponsor to Mallory" leaves Mallory with an empty unit | W-9 (B-8) |
| F-9 | Y-5 single-release: reverted `postOp` releases nothing in its tx; later markFailed/release/releaseExpired releases FULL `reservedAmount` exactly once | No double-release; no zero-release | W-10 |
| F-10 | `drainToSponsor()` while live / while `R_p > 0` / by a non-timelock caller | Reverts in each case | W-11 |
| F-11 | Re-entrancy during withdrawal (recipient is a contract whose fallback re-enters) | `nonReentrant` reverts the re-entry; even a successful re-entry goes to `sponsor(p)` (B-4) | W-8 |

## 6. P0-7 — Theorem B-2′ tests (T-B2-1–T-B2-7)

| ID | Test | Expected | Blocks |
|---|---|---|---|
| T-B2-1 | Clause (a) end-to-end: drive `U_p` through grief (9 worst-case reservations), a reverted-`postOp` drain (paused stream), a defender trip, and a `withdrawFromEntryPoint`; throughout, `U_q`'s `reserve()`, validation, and settlement succeed and `V_q` is unchanged except by `U_q`'s own transitions | `q` unaffected (scoped to A1/A2/A3) | B2-1 |
| T-B2-2 | Clause (c): as the timelock, withdraw `p`'s deposit → lands in `sponsor(p)` only; attempt `updatePolicy` re-pointing `q`'s paymaster to `pm_p` while `D_q > 0` → reverts; as the shared reserver, `markFailed` live reservations on `p` AND `q` → BOTH succeed (**expects** the cross-policy effect); as the registry admin, `updatePolicy(q, …)` changing a cap → succeeds (**expects** operator power) | Exclusions proven real by expecting them | B2-3 |
| T-B2-3 | Stake: stake two units; `withdrawStake` on `p` → `St_q` unchanged, `q`'s ops still validate; as the shared owner, attempt `withdrawStake` on `q` to an arbitrary address → reverts after P0-5, succeeds before it (pre-fix FAIL demonstration) | Stake isolation after the fix; FAIL demonstrated before it | B2-5, B2-6 |
| T-B2-4 | Clause (d): stop the monitor; advance past `2W_p`; validation reverts on EVERY policy (correlated halt demonstrated). Separately: arbitrary EOA calls `evaluateAndTrip()` every `W_p` while the monitor is down → validation still succeeds under OLD semantics (**this half must be updated to v2**: under B-STALE v2 the calls must NOT prevent the staleness halt — see F-STALE-1) | Correlated halt demonstrated; v2 semantics asserted by F-STALE-1 | B2-4 |
| T-B2-5 | Clause (b) boundary: corrupt `pm_p`'s instance storage via a test double → `q` unaffected (A3); corrupt the registry global total → `q`'s `checkGlobalCaps` decision changes under shipped code (CH-1 open) and does NOT change after the M-A rewire (CH-1 closed) | Boundary demonstrated both ways | B2-7 |
| T-B2-6 | CH-2 rollover: exhaust a user's daily spend on `p`; call permissionless `rollover()`; daily remaining restored on `p` AND `q` (**expects** the simultaneous effect) | Acknowledged channel proven real | B2-10 |
| T-B2-7 | CH-3 NFT: while funded, attempt `setTokenPolicy(tokenId, otherPolicy)` → reverts after the freeze ships; succeeds before it (pre-fix gap demonstration) | Freeze demonstrated | B2-8 |

## 7. Gas tests 14B–22B (acceptance criteria for the shipping binary)

| ID | Test | Pass criterion |
|---|---|---|
| 14B | `reserve()` gas on the B unit (incl. float gate) | ≤ 400,000 (ceiling 630,000) |
| 15B | Binding `postOp` (opReverted) on the B-LEDGER unit, frame basis | ≤ 470,906 (frame + three-counter debit + B-DRAIN `X_p` update); 700k floor clears ≥10% |
| 16B | Validation worst on the B unit (incl. B-DRAIN/B-STALE reads) | ≤ 270,000 (300k floor clears ≥10%); if higher, floor → 310,000 + §7 cascade (GAS_METHODOLOGY §7) |
| 17B | Binding `postOp` on the B-SLIM unit (if B-SLIM ships) | Measured (not derived by subtraction); floor re-evaluated on the measurement |
| 18B | Settle-revert + tripwire + opReverted combined path | Recorded; must not exceed the 15B binding path |
| 19B | FRAME and OVH on the B unit | FRAME ≤ the newly adopted bound (6,644 max measured on the current paymaster — the B-unit FRAME must be re-measured, not assumed equal); OVH ≤ 6,000 |
| 20B | `withdrawFromEntryPoint` + `creditEscrowFromFloat` gas (gate reads) | Recorded; gates must read live state (no caching) |
| 21B | Defender `recordSpend` / `evaluateAndTrip` gas on the B unit, per `W_p` | Recorded; bounds the monitor cadence (B-STALE v2 §3.6: ~128k at `W_p`=3600, ~3M at 86400 — ESTIMATED) |
| 22B | Deployment gas per B unit | Recorded; feeds the funding model |

**Method constraints (re-affirmed).** Frame basis governs (trace frames, not
`gasleft()` deltas — GAS_METHODOLOGY §1.3). The harness lives ONLY in `/tmp`
(disposable); its method and results must be written into the repo deliverables
(the 852f harness was lost this way — the 853b harness survives only via
`~/workspace/853b-measure-backup/` + `~/workspace/854-runs-19b-rerun/` + the
`/tmp/854-drafts/traces/` logs from this session).

## 8. Coverage summary

| Area | Tests | Status today |
|---|---|---|
| P0-1 B-DRAIN v2 | F-DRAIN-1–9 (9) | Not written; mechanism does not exist in shipped code |
| P0-2 B-STALE v2 | F-STALE-1–9 (9) | Not written; mechanism does not exist in shipped code |
| P0-3 B-CONFIGURE v2 | P-VEC-0–9 + N-FUND-1–12 + N-CFG-1–9 + N-SET-1–5 + N-RST-1–3 + N-OVF-1–2 + N-FEE-1–3 + N-U-1–2 + N-DRACE-1–2 (36) | Specified as vectors; no test code exists |
| P0-4 P-FREEZE-B v2 | F-FREEZE-1–6 + F-UPD-1–6 + F-DEF-REG-1 + F-DRAIN-1 (S2) (14) | Not written; **every §7 test currently FAILS against shipped contracts** |
| P0-5 GATE-HOT | F-1–F-11 (11) | Not written |
| P0-6 B-FUND v2 | F-2, F-3, F-8 (within §5; F-7) | Not written |
| P0-7 Theorem B-2′ | T-B2-1–7 (7) | Not written |
| Gas 14B–22B | 9 tests | Criteria specified; 19B reproduced this session (11/11), the rest NOT BUILT |
| **Total** | **~95 tests/vectors** | **None written; none run** |

**The honest statement.** This matrix specifies ~95 tests and vectors. Zero of them
have been written or run in this phase (design only). The 19B re-measurement (11/11
reproduced this session) is the only executed test work in 8.5.4, and it is a
re-measurement of an existing harness, not a test of the new mechanisms. Any claim
that a mechanism in this package "passes its tests" is false until the
implementation phase writes and runs them.
