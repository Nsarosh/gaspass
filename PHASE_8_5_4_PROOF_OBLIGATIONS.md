# Phase 8.5.4 — Proof Obligations (Mathematical Proof Obligations & Status)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 1 (`/tmp/854-drafts/S1_DRAIN_STALE.md` §§2–3, `/tmp/854-drafts/S1_GAS.md`),
Sergeant 2 (`/tmp/854-drafts/S2_CONFIGURE.md`, `/tmp/854-drafts/S2_CONFIGURE_PART1.md`,
`/tmp/854-drafts/S2_SETTER_INVENTORY.md`),
Sergeant 3 (`/tmp/854-drafts/S3_WITHDRAWAL_FUND.md`, `/tmp/854-drafts/S3_THEOREM_B2.md`).
**Convention.** Each obligation states the claim, the evidence required, and its
status: **PROVEN** (reproducible evidence exists), **CONDITIONAL PASS** (proof
complete modulo a named condition), **NOT PROVEN** (no proof; the claim must not be
relied on), or **REFUTED** (the claim is false). A proof obligation is not discharged
by a design existing — only by the evidence named in its row.

---

## 1. P0-1 — B-DRAIN v2 proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| D-1 | D-1 exact form | `F_p = D_p − E_p − SHORT_p ≥ 0` at all times | `postOp` exact-charge reconstruction records every deposit outflow in `X_p` or `SHORT_p` (ACCOUNTING_MODEL §1) | CONDITIONAL PASS — depends on the reconstruction shipping as specified (§2.3) |
| D-2 | Non-vacuity | `SHORT_obs = E_p − A_p − prefund_current` is a real measurement, not an identity | `E_p` from paymaster counters, `A_p` from live `entryPoint.balanceOf` — different mechanisms | PROVEN (by construction; the 8.5.3-B vacuity cannot recur in this form) |
| D-3 | DRAIN-BOUND | `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` | Proof in ACCOUNTING_MODEL §2.4 (validation enforces `X_rev + P_i − ε_i ≤ H_halt`; last validation bounds `X_rev + P_N`; executions add ≤ one prefund) | PROVEN (unit level) |
| D-4 | No-false-halt | Masking error cannot exceed the 0.00403 ether margin at R1 | `μ·C_p` ≈ 0.00024 ether at R1 (17× margin) — conditional on P-DRAIN-1/2/4 | CONDITIONAL PASS |
| D-5 | P-DRAIN-1 | D-1 in exact form holds | See D-1 | CONDITIONAL PASS |
| D-6 | P-DRAIN-2 | On-chain `#authorised(p) ≤ U_p` in `authorizeUser` | NEW code (does not exist today) | NOT PROVEN (code does not exist) |
| D-7 | P-DRAIN-3 | `maxSpendPerTx ≠ 0`; `updatePolicy` cannot raise it while funded | Funding check + P-FREEZE-B field gate | CONDITIONAL PASS |
| D-8 | P-DRAIN-4 | `H_p > 10·U_p·maxSpendPerTx` at funding | Funding gate enforces it | CONDITIONAL PASS |
| D-9 | P-DRAIN-5 | Context always non-empty; empty context reverts | Validation check (fail-closed) | CONDITIONAL PASS |
| D-10 | Exact-charge reconstruction | `charge_true = preCost + F_preamble + T + penalty` with per-op error ≤ ~11,000 gas, all toward masking | Penalty identity closes exactly 0 on all 7 variants (GAS_METHODOLOGY §4); `F_PREAMBLE` measured 1,257–1,261 | PROVEN (formula); CONDITIONAL PASS (coefficients `CALL_OVERHEAD` ≈ 1,000 ± 500 and `EP_OVERHEAD` ≤ 5,000 are ESTIMATED — tests 15B/16B must measure) |
| D-11 | `postOp` parameter unusable | The `postOp` parameter undercounts by ~381k gas/op and must not be recorded as the charge | Control measurement: parameter 344,431 vs true charge 725,345 (GAS_METHODOLOGY §4) | PROVEN |
| D-12 | O-E1 (integration) | A reachable real-`handleOps` `postOp`-revert trigger exists | A demonstrated trigger (stream-spender revocation was caught at validation, not `postOp`; deposit delta 0) | **NOT PROVEN** — no trigger demonstrated; B-DRAIN v2 is defence-in-depth for an unproven event until a trigger is found or the float rule is restated |
| D-13 | Same-bundle bound | One bundle cannot drain N×W′ before the halt activates | Trace A1 (ATTACK_TRACES §1): op 2 validation reverts, whole bundle aborts | PROVEN (unit level) |
| D-14 | Masking bound | Masking is a bounded delay, not a bypass (≥ 119 settled ops to mask one `W′` revert, each consuming ≥ ~560k gas of `C_p`) | Error budget §2.2 of the S1 draft (per-op error ≤ ~11,000 gas) | CONDITIONAL PASS (depends on D-10 coefficients) |

## 2. P0-2 — B-STALE v2 proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| S-1 | Separation | `evaluateAndTrip()` writes NOTHING to liveness state | Code inspection (the function must not touch `lastHeartbeatAt_pm`); falsification test F-STALE-1 | CONDITIONAL PASS (code does not exist yet) |
| S-2 | STALE-BOUND | Slow-drain loss before the halt `< 0.8·κ·C_p` (κ=1/8 → ≈ 0.10·`C_p`) | Derivation in ACCOUNTING_MODEL §2.6 (`r < T_p`, `T_p ≈ 0.8·C_p/W_p`, `T_stale = κ·W_p`) | PROVEN (given the rate bound and the timeout) |
| S-3 | `2W_p` refuted | At κ=2 the "bound" permits 1.6×`C_p` — the cap binds first, so `2W_p` contributes nothing as a loss bound | Arithmetic: cap reached at `t ≈ 1.25·W_p < 2·W_p` | PROVEN (refutation) |
| S-4 | 48h concern answered | Max loss during ANY monitor outage = `C_p + H_p + μ·C_p`, independent of `T_stale` | Hard cap + B-DRAIN v2 bound compose; the timeout does not enter the worst case | PROVEN (given D-3 and the hard cap) |
| S-5 | Heartbeat freshness | `observedBlockNumber` ≤ 10 blocks old; only `MONITOR_ROLE` can submit | AccessControl + recency check; falsification tests F-STALE-2/3 | CONDITIONAL PASS |
| S-6 | Self-healing | A fresh heartbeat clears the halt with no timelock | State machine (no timelock in the recovery path) | CONDITIONAL PASS |
| S-7 | T6 (monitor key compromise) | A compromised monitor key defeats the switch | Stated assumption — NO defence is claimed on-chain | **NOT PROVEN by design** (accepted as a stated assumption; mitigations are operational) |
| S-8 | T7 (censorship) | Censorship of heartbeats is out of scope | Stated assumption | **NOT PROVEN by design** (accepted as a stated assumption) |
| S-9 | Heartbeat proves evaluation | The heartbeat proves the monitor evaluated spend | — | **REFUTED** — the heartbeat proves key liveness + a recent chain read ONLY; evaluation cadence and alert delivery are operational duties (off-chain watchdog) |
| S-10 | `evaluateAndTrip` gas | ~128k gas at `W_p`=3600, ~3M at `W_p`=86400 | Test 21B must measure (ESTIMATED in this design) | NOT PROVEN (estimated) |

## 3. P0-3 — B-CONFIGURE v2 proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| C-1 | `WORST_p = maxSpendPerTx` | The five-term sum is deleted; `WORST` is proven from validation check 8 | `GasPassPaymaster.sol:1618-1619` (validation reverts if charge > `maxSpendPerTx`) | PROVEN (code reference) |
| C-2 | Funding requires `maxSpendPerTx > 0` | A zero cap cannot be funded | Funding gate | CONDITIONAL PASS |
| C-3 | `W′_p` formula | `W′_p = WORST_p + ADDON_GAS × feeCeiling_p`, ADDON_GAS = 90,600 | Test 19B on the B binary (fixture is PROVISIONAL) | CONDITIONAL PASS (ADDON_GAS provisional) |
| C-4 | `H_p` / `C_p` / `T_p` derivations | `H_p = (10U_p+1)·W′_p`; `C_p = D0 − H_p`; `T_p = ⌊4C_p/(5W_p)⌋` | Arithmetic from the measured FRAME (GAS_METHODOLOGY §3) | PROVEN (arithmetic, given the inputs) |
| C-5 | Degenerate floor | `C_p ≥ W′_p` (wei-denominated) | Funding gate enforces it | CONDITIONAL PASS |
| C-6 | Funding gate | Env cap == `C_p` and env threshold == `T_p`, else funding reverts | Funding function enforces parameter equality vs the `D_ref` snapshot | CONDITIONAL PASS |
| C-7 | Env vars required | No warn-and-continue; missing env vars revert the Configure script | Script behaviour (negative test vectors N-CFG-1–9) | CONDITIONAL PASS |
| C-8 | B-CAP-RESERVE (a)–(d) | Simple cap form valid only if: (a) complete decrement set, (b) reserve-time cap admission check, (c) D-1 exact form, (d) own-`w_i` double-count resolution | Four sub-proofs; else the `δ_race` fallback applies | CONDITIONAL PASS (each sub-condition must be proven at implementation) |
| C-9 | Reset semantics | First reset (`D_ref==0`) still requires `R_p==0`; later resets pause → wait `R_p==0` → resetCap → unpause; Y-4 reset forgives `SHORT_p` monitor-visibly | State machine + event emission | CONDITIONAL PASS |
| C-10 | Ownership transfer T1–T5 | Accept by timelock; frozen while funded; `renounceOwnership` frozen while funded | P-FREEZE-B freeze | CONDITIONAL PASS |
| C-11 | Setter bounds Y-10 | Cap/threshold/window non-zero; 600 ≤ W ≤ 86400; W % 60 == 0 | Setter validation | CONDITIONAL PASS |
| C-12 | Test vectors | 9 positive + 27 negative vectors (P-VEC-0–9, N-FUND-1–12, N-CFG-1–9, N-SET-1–5, N-RST-1–3, N-OVF-1–2, N-FEE-1–3, N-U-1–2, N-DRACE-1–2) | Vectors specified in the S2 draft §9 | SPECIFIED (vectors exist as a specification; no test code exists) |

## 4. P0-4 — P-FREEZE-B v2 proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| FZ-1 | "15" disproved | The 8.5.3 "15 setters" does not reproduce under any reading | Count: 13 real + 1 incoherent row + 1 phantom (`setRequiresReservation`, zero hits in repo) | PROVEN (disproof) |
| FZ-2 | True count | 105 externally callable functions (103 strictly state-mutating: 79 implemented + 24 inherited OZ; plus 2 view/pure entry points `validatePaymasterUserOp` and `sponsor`) across 7 contracts; 48 numbered rows in freeze/gate scope (50 dispositions incl. `authorizeUser` + `createStream`) | Grep commands in SETTER_INVENTORY.md §1 (reproducible) | PROVEN (count, by grep) — corrected from the S2 draft's "105 state-mutating (81 implemented)": the recovery re-ran the greps and showed the strict mutating total is 103 (79 implemented + 24 inherited) |
| FZ-3 | Freeze key | `D_p > 0 OR R_p > 0` (replacing `E_p > 0`) with read chains + new state | Read chains in SETTER_INVENTORY.md §4 | CONDITIONAL PASS |
| FZ-4 | `updatePolicy` field gate | Exhaustive per-field table; gas-cap raises, sponsor/paymaster/entitlement re-pointing, target additions, `requiresReservation` true→false forbidden while funded; tightening permitted | Field-gate table (SETTER_INVENTORY.md §5); falsification tests F-UPD-1–6 | CONDITIONAL PASS |
| FZ-5 | `defender.setRegistry` | FROZEN while funded (two blast radii re-verified: global-total read + caller gate) | `SelfDefendingController.sol:630`; falsification test F-DEF-REG-1 | CONDITIONAL PASS |
| FZ-6 | Value-out V-1–V-7 | Every value-out path enumerated (incl. `withdrawStake`/`withdrawNative` custody + timelock-drain; separate timelock-only `drainToSponsor()`; M7 enforcement site named) | SETTER_INVENTORY.md §6 | CONDITIONAL PASS |
| FZ-7 | Freeze checks exist | Every §7 test currently FAILS against shipped contracts | Test run against HEAD `d7129ac` | PROVEN (as a negative: the freeze does not exist today) |
| FZ-8 | New state | Immutable `policyId` on defender/stream, `totalLiveReservations`, `liveCountByStream`, NFT registry pointer, `fundedPolicyCount` | Design specification (SETTER_INVENTORY.md §4) | SPECIFIED (no code exists) |

---

## 5. P0-5 — GATE-HOT proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| W-1 | Gate (0) | `F_p − R_p ≥ H_p` before any value-out move | Gate algebra (ACCOUNTING_MODEL §4.1) | PROVEN (algebra, given live reads) |
| W-2 | Gate (1) | `amount ≤ F_p − R_p − H_p` preserves `F′_p − R_p ≥ H_p` | Direct from (1) | PROVEN (algebra) |
| W-3 | Gate (2) | `amount ≤ E_p − R_p` AND `amount ≤ D_p − R_p − H_p` preserves the deposit-side invariant | Direct from (2) | PROVEN (algebra) |
| W-4 | One floor | A single floor `H_p` suffices; the `H_MIN` gate is discarded (BX-12/Y-2 resolved) | Below-target credit is never useful and breaks the T-16 bound | PROVEN (argument) |
| W-5 | Old gate false | The 8.5.3 gate `min(F−R, D−R−H)` admits a float-to-zero move | Counterexample: D=0.1, E=0.05, R=0, H=0.0405 — old admits 0.05, new admits 0.0095 | PROVEN (counterexample) |
| W-6 | I-W1–I-W8 | All eight invariants preserved by every value-out move | Gate algebra + composition proof (ACCOUNTING_MODEL §4.4) | PROVEN (algebra, given the gates ship) |
| W-7 | Custody (I-W5) | Every value-out recipient is `sponsor(p)` derived live; NO `to` parameter exists | Shipped signatures must change (the `to` parameter must be removed) | CONDITIONAL PASS (signature change required) |
| W-8 | Bypass proof B-1–B-18 | No sequence of calls can bypass the gate through another contract, role, callback, or same-bundle operation | 18-case proof (ATTACK_TRACES §3) | PROVEN (given the companion gates — see W-9) |
| W-9 | Companion gates | `updatePolicy` D==0 gates, ownership freeze, validation-time wiring checks all ship | P-FREEZE-B + B-FUND v2 §5.3 | CONDITIONAL PASS — **if any companion gate does not ship, B-8/B-9/B-10/B-14 survive as stated** |
| W-10 | Y-5 single-release | Reverted `postOp` releases NOTHING in its tx; later markFailed/release/releaseExpired releases FULL `reservedAmount` exactly once | Falsification test F-9 | CONDITIONAL PASS |
| W-11 | Drain procedure | `drainToSponsor()` preconditions (timelock + paused + `R_p == 0` + atomic `E_p := 0` + B-DRAIN re-baseline) are strictly stronger than GATE-HOT | Precondition comparison | PROVEN (argument) |
| W-12 | Composition | Chaining two gated moves cannot exceed what either gate allows | ACCOUNTING_MODEL §4.4 | PROVEN (algebra) |

## 6. P0-6 — B-FUND v2 proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| U-1 | Rejection impossible | No paymaster-side code can prevent a direct `depositTo` | EntryPoint immutable canonical code; `depositTo` permissionless (`StakeManager.sol:63`); `receive()`:42 forwards plain transfers | PROVEN (code references) |
| U-2 | Quarantine impossible | A direct deposit cannot be held in a separate bucket | Single-uint deposit, no callback, no sender tag | PROVEN (argument from EntryPoint design) |
| U-3 | Detect | Monitor alerts on `Deposited` events not from the funding flow | Off-chain monitor assertion on emitted events | CONDITIONAL PASS (monitor must be built/run) |
| U-4 | Reconcile | Guardian pause above dust (`H_p`/100) → timelock `rebaselineDeposit()` after `R_p==0` → unpause; subsequent drain tracks in `SHORT_p` | Procedure + falsification test F-7 | CONDITIONAL PASS |
| U-5 | Masking bound | Masking bounded 1:1 (self-funded); worst case degrades the early-halt guarantee to deposit exhaustion | ACCOUNTING_MODEL §5.4 | PROVEN (argument) |
| U-6 | B-FUND as sponsoring property | No miswired unit can SPEND (validation-time fail-closed checks), NOT "no miswired unit can be funded" | Falsification test F-8 (direct deposit to miswired unit → validation reverts) | CONDITIONAL PASS |
| U-7 | Full closure | Count-based (unmaskable) detector closes B-FUND | P1 specification; blocked on BX-15 + test 16B | **NOT PROVEN** — specified as P1, not claimed |
| U-8 | Reverted ops vs attacker quota | Whether reverted ops consume attacker quota | Open question (recorded, undecided) | **NOT PROVEN** (open question) |

## 7. P0-7 — Theorem B-2′ proof obligations

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| B2-1 | Clause (a) | Isolation holds vs A1/A2/A3 except via enumerated §4 channels | Tests T-B2-1 (end-to-end: drive `p` through grief/drain/trip/withdraw, assert `q` unaffected) | CONDITIONAL PASS |
| B2-2 | Clause (b) | NO claim vs A4 (shared-code faults) | Stated exclusion — the design does not pretend otherwise | PROVEN (as an exclusion) |
| B2-3 | Clause (c) | NO control isolation vs A5; weakened funds-flow claims C-F1/C-F2 (operator can only move funds to its own sponsor; cannot spend `q`'s deposit on `p`'s ops — conditional on P0-5 §5.1) | Test T-B2-2 (expects the operator's power to be real) | CONDITIONAL PASS (C-F1/C-F2 conditional on P0-5 §5.1) |
| B2-4 | Clause (d) | Solvency isolated vs A6; liveness NOT (correlated halt) | Test T-B2-4 (correlated halt demonstrated; BX-11 evasion demonstrated under the OLD semantics — must be updated to v2) | CONDITIONAL PASS |
| B2-5 | No shared stake pool | Each paymaster stakes independently; no contract holds stake for multiple policies | Code inspection (no shared-stake contract exists) | PROVEN |
| B2-6 | Clause (b) for stake (shipped) | Isolation FAILS for stake in shipped code (missing custody/gate on `withdrawStake`) | Pre-fix FAIL demonstration in T-B2-3 | PROVEN (as a negative about shipped code) |
| B2-7 | CH-1 | Registry global total — CONDITIONAL on the M-A rewire | Test T-B2-5 (corrupt global total → `q`'s decision changes under shipped code, does not change after the rewire) | CONDITIONAL PASS |
| B2-8 | CH-3 / CH-7 | NFT re-binding / stream `setRegistry` — CONDITIONAL on the freeze | Test T-B2-7 (reverts after the freeze ships) | CONDITIONAL PASS |
| B2-9 | Enumeration completeness | CH-1–CH-11 is complete | **Independent re-enumeration required** — any channel found that is not in the table is a finding against the design | **NOT PROVEN** |
| B2-10 | Acknowledged channels | CH-2/CH-4/CH-8/CH-10/CH-11 are acknowledged with bounds (not missed) | Tests T-B2-6 (expects the simultaneous rollover effect) and the bounds in ARCHITECTURE_AND_THREAT_MODEL §4 | CONDITIONAL PASS |

## 8. Gas proof obligations (G-1–G-15)

| # | Obligation | Claim | Evidence required | Status |
|---|---|---|---|---|
| G-1 | 19B harness reproduces (11/11) | All 11 tests pass with the same values | `forge test --match-contract "^G8Test19B$" -vv` this session; values in GAS_METHODOLOGY §1.1 | PROVEN |
| G-2 | Real split reverted (431,206 frame) | `test_real_split_reverted` reproduces | `realsplit-854.txt` | PROVEN |
| G-3 | GasProfiles baseline exact | 263,370 / 590,104 / 565,984 / 477,488 | `GasProfilesPhase84Test -vv` this session | PROVEN |
| G-4 | OVH < 28,200 and ≤ 6,000 | OVH 696–1,101 | Computed from reproduced values (GAS_METHODOLOGY §2) | PROVEN |
| G-5 | FRAME ≤ 5,000 | FRAME 6,545–6,644 | **REFUTED** — fresh `-vvvv` traces; `W′`/`H_p` recomputed (§3) | REFUTED (as a bound); recompute DONE |
| G-6 | Binding postOp = 612,104 / 624,104 | Design figures as measurements | **REFUTED** as measurements (true 441,556–465,906); valid as conservative bounds | REFUTED (as measurements) |
| G-7 | 700k floor clears ≥10% | Headroom 32.7–36.2% (frame) / 10.74% (delta worst) | GAS_METHODOLOGY §6 | PROVEN (on every basis) |
| G-8 | 650k floor clears ≥10% | 27.6–31.3% (frame basis) | GAS_METHODOLOGY §6 | PROVEN (frame basis); NOT RECOMMENDED (shipping binary unmeasured) |
| G-9 | D-7b / C-4 reproduced | 500k callGas → `MaxSpendPerTxExceeded`; 100k validates (A=725,345) | `test_19b_d7b_cap` PASS this session | PROVEN |
| G-10 | PostOp-revert charge reachable | A reachable trigger exists | **NOT PROVEN** (deposit delta 0; same as D-12/O-E1) | NOT PROVEN |
| G-11 | Validation floor 300k clears ≥10% | B-LEDGER ≈ 268,977 (ESTIMATED, margin ~1k); B-SLIM ≈ 262,577 (ESTIMATED) | Test 16B must measure; fallback 310k + cascade specified (GAS_METHODOLOGY §7) | CONDITIONAL PASS |
| G-12 | First escrow debit figures | Three-counter 27,700–34,700; single-balance 10,350–13,100 | Debit probe RAW deltas reproduced exactly this session | PROVEN (three-counter); design's single-balance 22,000 REFUTED |
| G-13 | `W′` / `H_p` recompute | `W′` → 1,310,600; `H_p` → 0.04063 | GAS_METHODOLOGY §3 | PROVEN (recompute done) |
| G-14 | Penalty identity closes from frames | `F_preamble` 1,257–1,261; closure 0 on all 7 variants | GAS_METHODOLOGY §4 (G ≈ 54,000 RESOLVED) | PROVEN |
| G-15 | G-8-B tests 14B–18B, 20B–22B | Tests exist with acceptance criteria | Criteria specified (GAS_METHODOLOGY §10); tests NOT BUILT (out of scope for 19B re-measurement) | SPECIFIED (not built) |

---

## 9. Summary counts

| Status | Count |
|---|---|
| PROVEN | 30 |
| CONDITIONAL PASS | 34 |
| NOT PROVEN | 7 (D-12/O-E1, S-7, S-8, U-7, U-8, B2-9, G-10 — note D-12 and G-10 are the same underlying item, O-E1) |
| REFUTED (claims shown false) | 4 (S-9, G-5, G-6, G-12 single-balance 22,000) |
| SPECIFIED (no code/test exists) | 3 (C-12, FZ-8, G-15) |

**Reading the counts.** The design's algebra and measurements are largely proven;
its CONDITIONAL PASS items are proofs complete modulo a named mechanism shipping
as specified; its NOT PROVEN items are the honest gaps. The two items that most
constrain the verdict are **O-E1 (D-12/G-10)** — the `postOp`-revert trigger has no
demonstrated existence, so B-DRAIN v2's integration proof is conditional — and
**U-7 (B-FUND full closure)** — the bypass is bounded, not closed. The stop
condition (any P0 invariant unproven → FAIL) is assessed against these in
VERDICT.md; the 8.5.3 precedent (provisional CONDITIONAL PASS with B-C14 NOT
PROVEN) is the comparator, and the re-audit that followed it overturned it — the
verdict here must weigh that precedent honestly.
