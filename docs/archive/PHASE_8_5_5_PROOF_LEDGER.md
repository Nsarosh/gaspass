# Phase 8.5.5 — Updated Proof-Obligation Ledger

**Phase:** 8.5.5, coordinator synthesis.
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e6c549d`.
**Mode:** Remediation + reproducible testing ONLY. No repo file modified. No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**Supersedes:** `PHASE_8_5_4_PROOF_OBLIGATIONS.md` (8.5.4) as the current ledger. The 8.5.4 re-audit (`PHASE_8_5_4_REAUDIT.md`, commit `e6c549d`) is the baseline for the recount below.

## Status vocabulary (unchanged from 8.5.4)

- **PROVEN** — reproducible evidence exists.
- **CONDITIONAL PASS** — proof complete modulo a named condition.
- **NOT PROVEN** — no proof; the claim must not be relied on.
- **REFUTED** — the claim is false.
- **SPECIFIED** — a design or test specification exists; it is NOT a result.
- A proof obligation is not discharged by being written down. A design proposal is NOT proof. A test specification is NOT a test result. A passing unit test is NOT an integration proof.

## 1. Counting reconciliation (the 8.5.4 ledger does not reproduce)

| Source | Rows | PROVEN | CONDITIONAL | NOT PROVEN | REFUTED | SPECIFIED |
|---|---|---|---|---|---|---|
| 8.5.4 claimed (VERDICT §1 / ledger summary) | 81 claimed; the class counts sum to **78** (30+34+7+4+3) | 30 | 34 | 7 | 4 | 3 |
| 8.5.4 re-audit recount (REAUDIT §13, line 1062) | **89** | 38 | 36 | 9 rows (8 items) | 3 rows + G-12 partial | 3 |

The 8.5.4 summary does not reproduce its own tables (re-audit contradiction S3-N7, P1): 89 rows counted vs 81 claimed, and the class counts sum to 78 rather than 81. There is no stated counting rule for dual-status rows, and VERDICT §1's "three unproven items" framing omits D-6 and S-10. **This ledger adopts the re-audit recount (89 rows) as the baseline and applies the 8.5.5 results on top of it.** Any future revision must state its counting rule explicitly (closer 9).

## 2. What 8.5.5 changed (net movement vs the re-audit baseline)

| Obligation | Re-audit baseline | 8.5.5 result | Evidence |
|---|---|---|---|
| O-E1 (D-12) | NOT PROVEN — trigger class demonstrated, owner-gated | **NOT PROVEN** (unchanged verdict; evidence sharpened: trigger class now demonstrated twice independently, in real `handleOps`, with deposit deltas; A1-reachable trigger still not found; honest closure is closer (b)) | OE1_EVIDENCE.md §3–§5; S1 harness 13/13; re-audit probe 2/2 |
| B-DRAIN v2 integration (D-12's mechanism) | NOT PROVEN | **NOT PROVEN** (unimplementable as specified — S1-N2; D-3 omits direct-deposit term — S1-N3) | OE1_EVIDENCE.md §6 |
| D-3 (DRAIN-BOUND) | PROVEN (unit level) in 8.5.4; re-audit: needs `+ maskedAtMost_p` restatement (closer 11) | **REFUTED as stated** — the bound as written omits the direct-deposit term; restatement specified, not proven | OE1_EVIDENCE.md §6.3; U7_CLOSURE.md §5 |
| U-7 (B-FUND closure) | NOT PROVEN (gap wider than stated) | **NOT PROVEN** (unchanged verdict; gap wider still — closer (a) refuted as specified) | U7_CLOSURE.md |
| U-7 closer (a) — count-based detector | (8.5.4 claim) | **REFUTED as specified** — no spec exists; the primitive it needs does not exist | U7_CLOSURE.md §3 |
| B2-9 (completeness) | REFUTED (CH-12–CH-25) | **REFUTED** (independently confirmed — N1–N6, N8, N15 outside CH-1–CH-11; CH-3 vacuous) | CHANNEL_INVENTORY.md |
| Theorem B-2′ | FAILS (re-audit §11) | **REFUTED** — withdrawn; B-2″ restated (SPECIFIED, not proven) | CHANNEL_INVENTORY.md §3 |
| CH-3 | (8.5.4: listed as a channel) | **REFUTED as stated** — `policyOf` has zero on-chain readers | CHANNEL_INVENTORY.md §2.2 |
| CH-8 | (8.5.4: "delays by one bundle") | **Corrected** — rejection + re-bundle, not a one-bundle delay | CHANNEL_INVENTORY.md §2.2 |
| B-STALE v2 | NOT PROVEN (S1-N1 clock contradiction, re-audit) | **NOT PROVEN** (unchanged; clock must be fixed to timestamps, mirror pinned — closer 11) | OE1_EVIDENCE.md §6.4 |
| B-CONFIGURE v2 | FAIL (re-audit §9) | **FAIL** (unchanged; schema false vs shipped code) | CHANNEL_INVENTORY.md §2.5; re-audit §9 |
| P-FREEZE-B counts | 103 mutating reproduced; "105 externally callable" FALSE | **Count PROVEN (103); headline REFUTED** (true total 151 per S3 / ≈197 per re-audit) | CHANNEL_INVENTORY.md §1.2 |
| GATE-HOT | NOT PROVEN (E_p defined twice incompatibly) | **NOT PROVEN** (unchanged; closer 1) | U7_CLOSURE.md §4 |
| 19B gas | 11/11 PASS (re-audit S1 re-executed) | **PROVEN** (unchanged) | REGRESSION_TESTS.md §2 |
| FRAME ≤ 5,000 | FAIL (6,545–6,644) | **REFUTED as a bound** (unchanged) | REGRESSION_TESTS.md §2 |
| Penalty gap G | PASS (closes exactly 0, 7 variants) | **PROVEN** (unchanged) | REGRESSION_TESTS.md §2 |
| 700k floor | PASS on every basis | **PROVEN** (unchanged) | REGRESSION_TESTS.md §2 |
| 650k floor | (8.5.3 design: FAILS) | **CONDITIONAL** — passes on true-frame basis, fails on design basis (reverses design §2 verdict) | REGRESSION_TESTS.md §2 |
| Validation floor | CONDITIONAL PASS (10.34%, ~1,031 gas margin) | **CONDITIONAL PASS** (unchanged) | REGRESSION_TESTS.md §2 |
| `postOpReverted` retry | (repo comments assert it) | **REFUTED** — canonical v0.7.0 calls `postOp` exactly once | OE1_EVIDENCE.md §5.2 |
| INNER_REVERT_LOW_PREFUND as a trigger | (candidate class) | **REFUTED as reachable** — `pmPostOpGasLimit` ≥ 650k vs max `postOp` try 431k | OE1_EVIDENCE.md §4 |
| Masking bound (U-7 §7.3) | (not stated in 8.5.4) | **PROVEN** — gross ≤ ~0.0603 ether at R1, net ≤ H (test 9) | U7_CLOSURE.md §7.3 |
| B-DRAIN v2 redesign (§9b) | (not stated in 8.5.4) | **SPECIFIED** — stateless validation-time gap check; disposable prototype engages (tests 10–11 prove the redesign, not the delivered design) | OE1_EVIDENCE.md §9b |
| U-7 enforceable treatment (§7) | (not stated in 8.5.4) | **SPECIFIED** — two-sided validation check + ledger-based `min` gate + 1:1 topology or B-PM | U7_CLOSURE.md §7 |
| F-U7-1–F-U7-7 falsification tests | (not stated) | **SPECIFIED** — not built | U7_CLOSURE.md §8; REGRESSION_TESTS.md §4 |
| T-N10, T-N5b, T-N1 | (not stated) | **SPECIFIED** — runnable against shipped code now; not yet run | CHANNEL_INVENTORY.md §6; REGRESSION_TESTS.md §4 |

**Net count movement vs the re-audit baseline (89 rows):** PROVEN 38 → 39 (+1 masking bound); CONDITIONAL 36 → 36 (650k reclassified within the class); NOT PROVEN 9 → 9 (O-E1, B-DRAIN v2, U-7, B-STALE v2, GATE-HOT, N10, + 3 unchanged); REFUTED 3 → 7 (+ D-3 as stated, CH-3, B2-9 already counted, `postOpReverted` retry, INNER_REVERT_LOW_PREFUND); SPECIFIED 3 → 8 (+ B-2″, B-DRAIN §9b redesign, U-7 §7 treatment, F-U7-1–7, T-N10/T-N5b/T-N1). The headline is unchanged in the only respect that matters: **the three stop-condition gaps are NOT PROVEN / NOT PROVEN / REFUTED.**

## 3. Master ledger (by family)

### 3.1 O-E1 family (D-12 and dependents)

| ID | Obligation | Status | Evidence / note |
|---|---|---|---|
| D-12 | O-E1: a reachable real-`handleOps` `postOp`-revert trigger exists | **NOT PROVEN** | Trigger class demonstrated (mid-flight stream cancel/pause) in real `handleOps` twice independently; owner-gated (A5), unreachable by A1 in the default deployment. Honest closure is closer (b). |
| D-12a | B-DRAIN v2 halt engages after the trigger | **NOT PROVEN** | No B code exists; S1-N2: stored `SHORT_p` unwritable, `resetCap()` cannot clear. |
| D-12b | B-DRAIN v2 redesign (§9b) engages | **SPECIFIED** | Disposable prototype tests 10–11 prove the redesign engages, not the delivered design. |
| D-1 | D-1 exact form (`F_p = D_p − E_p − SHORT_p ≥ 0`) | **CONDITIONAL PASS** | Depends on the reconstruction shipping as specified; closer 1 (one consistent `E_p`) unclosed. |
| D-2 | Non-vacuity of `SHORT_obs` | **PROVEN** | By construction; the 8.5.3-B vacuity cannot recur in this form. |
| D-3 | DRAIN-BOUND `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` | **REFUTED as stated** | Omits the direct-deposit term; restatement with `+ maskedAtMost_p` specified (closer 11), not proven. Unit-level proof in 8.5.4 does not cover the omitted term. |
| D-4 | No-false-halt (masking ≤ 0.00403 ether margin at R1) | **CONDITIONAL PASS** | Depends on P-DRAIN-1/2/4; masking bound now PROVEN at ~0.0603 ether gross — the margin arithmetic must be re-derived against the proven bound (see §5). |
| D-5 | P-DRAIN-1 (D-1 in exact form) | **CONDITIONAL PASS** | See D-1. |
| D-6 | P-DRAIN-2 (on-chain `#authorised(p) ≤ U_p`) | **NOT PROVEN** | Code does not exist. Re-audit notes VERDICT §1's "three unproven items" framing omits D-6. |
| D-7 | P-DRAIN-3 (`maxSpendPerTx ≠ 0`; cannot raise while funded) | **CONDITIONAL PASS** | Funding check + P-FREEZE-B field gate (both unshipped). |
| D-8 | P-DRAIN-4 (`H_p > 10·U_p·maxSpendPerTx` at funding) | **CONDITIONAL PASS** | Funding gate unshipped. |
| D-9 | P-DRAIN-5 (context always non-empty) | **CONDITIONAL PASS** | Validation check unshipped. |
| D-10 | Exact-charge reconstruction (error ≤ ~11,000 gas) | **PROVEN (formula); CONDITIONAL PASS (coefficients)** | Penalty identity closes exactly 0 on all 7 variants; `CALL_OVERHEAD` ≈ 1,000 ± 500 and `EP_OVERHEAD` ≤ 5,000 are ESTIMATED — tests 15B/16B must measure (closer 11). |
| D-11 | `postOp` parameter unusable (undercounts ~381k gas/op) | **PROVEN** | Mechanism confirmed from EntryPoint source. |
| D-13 | Same-bundle bound (one bundle cannot drain N×W′ before halt) | **PROVEN (unit level)** | Trace A1; depends on D-12's halt existing — unit-level only. |
| D-14 | Masking bound (bounded delay, not bypass) | **CONDITIONAL PASS** | Depends on D-10 coefficients. The masking bound itself is now PROVEN at ~0.0603 ether gross (U7 §7.3, test 9); D-14's "≥ 119 settled ops" derivation still depends on the unmeasured coefficients. |

### 3.2 U-7 family (B-FUND)

| ID | Obligation | Status | Evidence / note |
|---|---|---|---|
| U-7 | B-FUND full closure | **NOT PROVEN** | Gap wider than stated; closer (a) refuted as specified. |
| U-7a | Count-based (unmaskable) detector — 8.5.4 closer (a) | **REFUTED as specified** | No spec exists; BX-15 is a reservation-cap decrement set; `Deposited` carries no sender/amount; EVM code cannot read events. |
| U-7b | Shared deposit does not double-count (`F_p + F_q ≤ real`) | **REFUTED** | Test 8: `F_p + F_q = 20 ether` vs 10 real. |
| U-7c | Direct deposit does not inflate GATE-HOT allowance | **REFUTED** | Test 5: 9.95937 → 10.95937 ether, attributable float −0.95937. |
| U-7d | Dust-splitting evades per-event rule | **REFUTED** (as a rule) | Test 6: 25 × 0.0004 ether evades. |
| U-7e | "Masker cannot recover X" | **REFUTED** | Test 7: arbitrary `to` in `withdrawFromEntryPoint`. |
| U-7f | `rebaselineDeposit()` semantics defined | **NOT PROVEN** | Spec gap; as specified it launders surplus. |
| U-7g | Masking bound (gross ≤ ~0.0603 ether at R1, net ≤ H) | **PROVEN** | U7 §7.3, test 9 interleave bound 59,088,361,804,104,706 wei ≈ 0.0591 ether. |
| U-7h | Enforceable treatment (§7: two-sided check + `min` gate + 1:1 or B-PM) | **SPECIFIED** | Not built, not measured. |
| U-7i | `F_p ≥ 0` (deposit-side solvency per policy) | **NOT PROVEN** | No on-chain enforcement demonstrated in shipped code (no `F_p` ledger exists); holds only under the specified treatment. |
| U-7j | `F_p − R_p ≥ H_p` | **NOT PROVEN** | Same as U-7i; depends on the unshipped funding gate. |
| U-7k | Cross-policy accounting consistency | **REFUTED** | Test 8 double-count. |
| U-3/U-4 | (8.5.4: sponsoring-property checks) | **NOT PROVEN as on-chain properties** | Re-audit closer 4: the checks do not exist (defender-zero does not revert; no timelock; no escrow ledger). Relabel per closer 4. |
| U-6 | Scope decision (solvency-only vs strict liveness isolation) | **NOT PROVEN** | 8.5.3 claims MOOT under B; re-audit says not honestly closed. Owner decision still pending. |

### 3.3 B2-9 family (channels, theorem)

| ID | Obligation | Status | Evidence / note |
|---|---|---|---|
| B2-9 | Channel enumeration CH-1–CH-11 is complete | **REFUTED** | N1–N6, N8, N15 (this phase) + CH-12–CH-25 (re-audit). |
| B-2′ | Theorem B-2′ | **REFUTED** | Rests on the refuted enumeration; A5 monolith; timelock nonexistent; clause (c) drops availability; clause (d) overstates solvency vs A6. |
| B-2″ | Theorem B-2″ (restated) | **SPECIFIED** | Restated against the actual inventory; (1) NOT PROVEN (N3/N5/N6 FAIL), (2) NO CLAIM, (3) PASS for money / NOT PROVEN for reentrancy, (4) solvency PASS / liveness FAIL, (5) NO CLAIM vs protocol faults / PASS for keying. |
| CH-1 | Registry global total | **CONDITIONAL** (B) / **FAIL** (S) | Conditional on the M-A rewire (unshipped). |
| CH-2 | Rollover simultaneity | **ACKNOWLEDGED** (bounded) | Demonstrated; permissionless restore of all policies at once. |
| CH-3 | NFT re-binding | **REFUTED as stated** | `policyOf` has zero on-chain readers. |
| CH-4 | NFT transfer (bearer entitlement) | **ACKNOWLEDGED** (bounded by per-policy cap) | — |
| CH-5 | EntryPoint `msg.sender` keying | **PASS** | Money movement only by the owning paymaster. |
| CH-6 | EntryPoint shared code | **EXCLUDED (A4)** | Correctly excluded; no claim. |
| CH-7 | Stream `setRegistry` (auto-authorise) | **CONDITIONAL** on P-FREEZE-B | No freeze in code. |
| CH-8 | One-bundle delay | **ACKNOWLEDGED, corrected** | Rejection + re-bundle, not a one-bundle delay. |
| CH-9 | Roles (admin/owner) | **EXCLUDED (A5)** | Correctly excluded; no control isolation claim. |
| CH-10 | Gas price | **ACKNOWLEDGED** (bounded per-op) | — |
| CH-11 | `checkpointStream` | **ACKNOWLEDGED** (bound exactly 0) | Recomputation from stored state; cannot create quota. |
| N1 | Shared EntryPoint deposit | **FAIL (S) / CLOSED-BY-ASSUMPTION (B)** | No deployment procedure. |
| N2 | Shared defender breaker + buckets | **FAIL (S) / CLOSED-BY-ASSUMPTION (B)** | No deployment procedure. |
| N3 | Shared reserver | **FAIL (S and B)** | One key kills any policy's reservations. |
| N4 | Stream controller global spender set | **FAIL as latent (S) / CONDITIONAL (B)** | Authorisation exists; no caller today. |
| N5 | Global entitlement-token swap | **FAIL (S and B)** | Needs freeze or per-policy pointer. |
| N6 | NFT global pause | **FAIL (S and B)** | Needs per-token pause or NFT split. |
| N7 | Paymaster pointer re-pointing | **CONDITIONAL** on P-FREEZE-B | — |
| N8 | `postOp` failure-swallow → global-total divergence | **FAIL as interaction (S) / CONDITIONAL on M-A (B)** | Trigger: paymaster re-point while funded. |
| N9 | Shared block clock | **ACKNOWLEDGED** (seconds-bounded) | — |
| N10 | `withdrawStake` without `nonReentrant` | **NOT PROVEN** (exploitability) | Guard missing (proven); exploitability needs T-N10. |
| N11 | ERC-1155 receiver callback | **ACKNOWLEDGED, bounded** | Hook can call permissionless functions only. |
| N12 | Bundle atomicity (CH-8 correction) | **ACKNOWLEDGED** | No money effect. |
| N13 | Paymaster native balance (unattributed inflow) | **ACKNOWLEDGED** | Normally ~0; no `D_p` attribution. |
| N14 | Off-chain shared actors | **EXCLUDED (A5/A6)** | On-chain footprints are N2/N3/N5. |
| N15 | Direct `depositTo` inflow (B-FUND primitive) | **FAIL as omission (S) / ACKNOWLEDGED-as-B-FUND (B)** | No paymaster-side record exists. |
| CH-12–CH-25 | Re-audit channels | **NOT PROVEN / REFUTED as omitted** | 14 channels; CH-12/14/15/16/17/20 money- or admission-relevant. Must be closed or acknowledged (closer 5). |

### 3.4 B-STALE v2, B-CONFIGURE v2, P-FREEZE-B, GATE-HOT

| ID | Obligation | Status | Evidence / note |
|---|---|---|---|
| S-1 | Separation (`evaluateAndTrip` writes nothing to liveness state) | **CONDITIONAL PASS** | Code does not exist yet. |
| S-2 | STALE-BOUND (slow-drain loss `< 0.8·κ·C_p`) | **PROVEN (given rate bound + timeout)** | Re-audit closer 11: downgrade to CONDITIONAL or staff the evaluation cadence with a named keeper (S1-N5). |
| S-3 | `2W_p` refuted | **PROVEN** (refutation) | Arithmetic. |
| S-4 | 48h concern answered (max loss `C_p + H_p + μ·C_p`) | **PROVEN (given D-3 + hard cap)** | Depends on D-3, which is now REFUTED as stated — **S-4 must be re-derived once D-3 is restated** (see §5). |
| S-5 | Heartbeat freshness (≤ 10 blocks; `MONITOR_ROLE` only) | **CONDITIONAL PASS** | AccessControl + recency check unshipped. |
| S-6 | Self-healing (fresh heartbeat clears halt, no timelock) | **CONDITIONAL PASS** | State machine unshipped. |
| S-7 | T6 (monitor key compromise defeats switch) | **NOT PROVEN by design** | Accepted as a stated assumption; mitigations operational. |
| S-8 | T7 (censorship of heartbeats out of scope) | **NOT PROVEN by design** | Accepted as a stated assumption. |
| S-9 | Monitor liveness (heartbeat mirror) | **REFUTED** (8.5.4) | Unchanged in 8.5.5. |
| S-10 | (8.5.4 obligation, omitted from VERDICT §1's "three unproven" framing) | **NOT PROVEN** | Per re-audit S3-N7. |
| B-STALE v2 | Clock + heartbeat design | **NOT PROVEN** | S1-N1: blocks vs seconds contradiction; Pharos block time undocumented. Fix to timestamps + pin mirror (closer 11). |
| B-CONFIGURE v2 | Configuration schema vs shipped code | **FAIL** | `maxUsers` doesn't exist; window is `windowSeconds`; `maxSpendPerTx == 0` = unlimited; `feeCeiling` has no field; cap/threshold global. Rewrite per closer 7. |
| P-FREEZE-B | Freeze inventory (103 mutating reproduced) | **Count PROVEN; headline REFUTED; key unimplementable as specified** | "105 externally callable" false (151 / ≈197); freeze key `D_p > 0 OR R_p > 0` unimplementable as specified; `fundedPolicyCount` maintainability unproven (closer 8). |
| GATE-HOT | Hot-path gate (`E_p` definition) | **NOT PROVEN** | `E_p` defined twice incompatibly; closer 1 requires one consistent definition + funding-time escrow credit. |
| W-6/W-8, S-2/S-4, C-1, C-3/C-6, B2-7 | Relabelling per re-audit §13 | **Per closer 9** | C-3/C-6 unsatisfiable as specified; B2-7 undecided branch; U-3/U-4 off-chain-dependent; add D-3, U-3/U-4, C-3/C-6, B2-7, C-8(a) to the NOT PROVEN set; move B2-9 to REFUTED. |

### 3.5 Gas

| ID | Obligation | Status | Evidence / note |
|---|---|---|---|
| 19B | Gas measurement reproduction (11/11) | **PROVEN** | Independently re-executed by re-audit S1; values exact. |
| FRAME | True `_postExecution` entry overhead ≤ 5,000 | **REFUTED** | Measured 6,545–6,644. |
| OVH | EntryPoint frame overhead | **PROVEN** | Measured ≈ 700–1,100 gas. |
| G | Penalty-identity gap | **PROVEN** | Closes exactly 0 on all 7 variants. |
| Floor 700k | `postOp` gas floor 700,000 | **PROVEN** | Passes on every basis (10.74–14.22% delta; 32.7–36.2% frame). |
| Floor 650k | `postOp` gas floor 650,000 | **CONDITIONAL** | Passes on true-frame basis; fails on design basis. Reverses 8.5.3 design §2 verdict. |
| Validation floor | B-LEDGER 10.34%, ~1,031 gas margin | **CONDITIONAL PASS** | Margin thin; depends on the unmeasured coefficients. |
| 14B–22B | Full measurement program on the shipping binary (O-E2) | **NOT PROVEN** | Not executed (closer 11). |
| 15B/16B | `CALL_OVERHEAD` / `EP_OVERHEAD` measurement | **NOT PROVEN** | Coefficients still estimated (closer 11). |
| 21B | (heartbeat-mirror measurement) | **NOT PROVEN** | Per closer 10. |

## 4. The 12 re-audit closers (§16) — 8.5.5 status

All 12 are required; the stop condition triggers on any one. **None is satisfied by 8.5.5.**

| # | Closer (re-audit §16, summarised) | 8.5.5 status |
|---|---|---|
| 1 | S3-N1: one consistent `E_p` + funding-time escrow credit; D-1, GATE-HOT, `SHORT_obs` re-derived; T-53 precondition satisfiable at funding | **OPEN** — no consistent `E_p` produced; U-7 treatment (§7) specifies the shape, not the definition. |
| 2 | S3-N2 / S1-N2: `SHORT_p` recording that survives a reverted `postOp`; `SHORT_obs` excluding gated withdrawals/credits (or a false-halt margin with arithmetic); adopt §2.3 state semantics verbatim | **OPEN** — the §9b redesign specifies the stateless alternative; the delivered mechanism remains unimplementable as specified. |
| 3 | O-E1: demonstrated real-`handleOps` trigger with trace + deposit delta, A1-reachable — or closer (b) (restate float rule, B-DRAIN v2 as defence-in-depth) | **PARTIALLY ADVANCED, OPEN** — trigger class demonstrated twice; A1-reachable trigger not found; closer (b) not taken (no restated float rule written). |
| 4 | U-7: count-based detector proven + measured, or explicit owner acceptance of bounded mitigation (recorded, not inferred); U-3/U-4 relabelled; S2-N9/N12/N13/N15 closed | **OPEN — and the detector is refuted as specified**; owner acceptance not recorded; `rebaselineDeposit()` still undefined; sub-threshold hole still open; reconcile still blockable. |
| 5 | B2-9 / S3-N4: revised CH table closing/acknowledging CH-12–CH-25; transition table with counterparts for the ≈40 missing 8.5.3-B transitions; correct rows per §12.3 | **OPEN** — this phase supplies the revised inventory (N1–N15) and the restated theorem (B-2″); CH-12–CH-25 still unclosed; the ≈40 missing transitions still missing. |
| 6 | S3-N6 / S2-N17: non-zero floor on lowering `maxSpendPerTx` (or treat lower-to-0 as loosening); fix the §5 direction table | **OPEN** — untouched in 8.5.5. |
| 7 | B-CONFIGURE: rewrite §2.1 against the actual struct; prove one-defender-per-policy deployment or redesign `C_p`/`T_p`; complete §5 table; resolve stake/native gate contradictions; resolve O-F2; prove or drop one-paymaster-per-policy | **OPEN** — untouched in 8.5.5; the schema remains false vs shipped code. |
| 8 | P-FREEZE-B: correct headline to 103 mutating; fix P-5; prove `fundedPolicyCount` maintainable or replace the freeze key; decide createStream branch, count-cap expiry sweep, M-A rewire branch | **OPEN** — counts reproduced (103) and headline corrected in this ledger; the freeze key, P-5, and branch decisions untouched. |
| 9 | S3-N7/N8: recount under a stated rule; relabel W-6/W-8, S-2/S-4, C-1, C-3/C-6, B2-7; add D-3, U-3/U-4, C-3/C-6, B2-7, C-8(a) to NOT PROVEN; B2-9 → REFUTED | **PARTIALLY DONE** — recount adopted (§1); D-3 moved to REFUTED as stated; B2-9 moved to REFUTED; the remaining relabellings are recorded in §3.4 but the 8.5.4 tables themselves are not rewritten (that is a revision task, not a proof task). |
| 10 | S3-N9/N10: A5 split by key-holder; timelock instantiated or removed; heartbeat-mirror call graph specified; 21B measured | **OPEN** — untouched in 8.5.5. |
| 11 | Gas: pin `X_p` storage sharing + restate 15B; measure `EP_OVERHEAD`/`CALL_OVERHEAD` on the B unit (16B); fix B-STALE clock to timestamps + pin mirror; downgrade S-2 to CONDITIONAL or staff cadence; restate D-3 with `+ maskedAtMost_p`; execute 14B–22B on the shipping binary | **OPEN** — D-3 restatement specified, not proven; B-STALE clock still contradictory; 14B–22B not executed. |
| 12 | Then re-audit the revised design before any implementation decision | **OPEN** — no revised design exists to re-audit. |

## 5. Dependencies between obligations (why one refutation cascades)

- **D-3 REFUTED as stated → S-4 must be re-derived.** S-4's "48h concern answered" proof is "PROVEN (given D-3 and the hard cap)". D-3 as written omits the direct-deposit term, so the S-4 derivation inherits the omission. S-4 is listed above as PROVEN-given-D-3 with this explicit warning; it cannot be relied on until D-3 is restated and S-4 re-derived.
- **D-4's margin (0.00403 ether at R1) vs the proven masking bound (~0.0603 ether gross at R1).** The proven gross bound is ~15× the margin D-4 claims. D-4 is CONDITIONAL on P-DRAIN-1/2/4 and on the `μ·C_p` estimate (≈0.00024 ether); the proven bound shows the *gross* masking can exceed the margin, with the *net* bounded by H. The D-4 arithmetic must be re-derived against the proven bound before it can be relied on.
- **D-13 (same-bundle bound) depends on D-12's halt existing.** D-13 is PROVEN at unit level (Trace A1: op 2 validation reverts, whole bundle aborts), but the halt it presupposes does not exist in code. Unit-level only.
- **U-7i/U-7j depend on the unshipped funding gate.** No `F_p` ledger exists in shipped code, so no invariant about `F_p` can be PROVEN against the shipped system; they are design obligations, not code properties.
- **CH-1 (B) and N8 (B) depend on the M-A rewire.** The rewire is a design change with no code, no test, and no deployment procedure.

## 6. New obligations added by 8.5.5 (all SPECIFIED, none discharged)

| ID | Obligation | Status |
|---|---|---|
| N-OE1-1 | A1-reachable real-`handleOps` `postOp`-revert trigger, or closer (b) taken in writing | SPECIFIED |
| N-OE1-2 | B-DRAIN v2 §9b redesign implemented as specified and proven to engage in the real EntryPoint path | SPECIFIED |
| N-U7-1…7 | Falsification tests F-U7-1–F-U7-7 built and run | SPECIFIED |
| N-B29-1 | T-N10 (`withdrawStake` reentrancy) run | SPECIFIED |
| N-B29-2 | T-N5b (`setTokenPolicy` is a no-op on-chain) run | SPECIFIED |
| N-B29-3 | T-N1 (per-policy deployment test) run — requires a deployment procedure first | SPECIFIED |
| N-B29-4 | Reserver per-policy scoping (N3) designed + proven | SPECIFIED |
| N-B29-5 | Entitlement-token pointer (N5) frozen or split per policy | SPECIFIED |
| N-B29-6 | NFT pause (N6) scoped per token or NFT split | SPECIFIED |
| N-B29-7 | Per-policy deployment procedure written + deployment-tested (N1/N2 closures) | SPECIFIED |
| N-B29-8 | CH-12–CH-25 closed or acknowledged (closer 5) | SPECIFIED |
| N-B29-9 | ≈40 missing 8.5.3-B transitions added to the transition table (closer 5) | SPECIFIED |
| N-GAS-1 | 14B–22B measurement program on the shipping binary (closer 11) | SPECIFIED |
| N-CFG-1 | B-CONFIGURE rewrite against the actual struct (closer 7) | SPECIFIED |

## 7. Ledger verdict

The 8.5.5 ledger is **worse than the 8.5.4 claimed ledger and slightly worse than the re-audit recount**, because three items the 8.5.4 design counted as PROVEN or CONDITIONAL are now REFUTED as stated (D-3, CH-3, the `postOpReverted` retry), and one new PROVEN bound (masking, ~0.0603 ether) contradicts the margin D-4 relies on. The three stop-condition gaps remain **NOT PROVEN / NOT PROVEN / REFUTED**. No obligation in this ledger authorises implementation.
