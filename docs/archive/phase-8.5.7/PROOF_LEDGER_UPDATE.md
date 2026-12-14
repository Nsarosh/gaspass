# Proof Ledger Update (Phase 8.5.7)

- **Repo:** `~/workspace/pharos-gaspass/`, base HEAD `7275456` (Phase 8.5.5, verdict DESIGN FAIL).
- **Mode:** read-only inspection + local tests only. No implementation, no deployment, no Mainnet, no PHRS. Budget $0.
- **Baseline:** the 8.5.5 ledger (`PHASE_8_5_5_PROOF_LEDGER.md`), itself adopting the 8.5.4 re-audit recount baseline (89 rows claimed).
- **Status vocabulary:** PROVEN / CONDITIONAL PASS / NOT PROVEN / REFUTED / SPECIFIED, as defined in `PHASE_8_5_5_PROOF_LEDGER.md` §"Status vocabulary" (a design proposal is NOT proof; a test specification is NOT a test result; a passing unit test is NOT an integration proof).
- **What changed in 8.5.7:** exactly two rows (N10, CH-3) plus two obligations discharged (N-B29-1, N-B29-2). Every other row carries forward its 8.5.5 status unchanged. No 8.5.6 claim is adopted into any row.

## 1. Counting reconciliation — the 8.5.5 ledger does NOT reproduce (S3-N7 recurs)

### 1.1 The claimed numbers

| Source | Rows | PROVEN | CONDITIONAL | NOT PROVEN | REFUTED | SPECIFIED |
|---|---|---|---|---|---|---|
| 8.5.4 claimed (LEDGER §1) | 81 claimed; class counts sum to **78** | 30 | 34 | 7 | 4 | 3 |
| 8.5.4 re-audit recount (REAUDIT §13, line 1062) | **89** (D 14 + S 10 + C 12 + FZ 8 + W 12 + U 8 + B2 10 + G 15) | 38 | 36 | 9 rows (8 items) | 3 rows + G-12 partial | 3 |
| 8.5.5 claimed end state (LEDGER §2, FINAL §"What changed") | **89** (claimed) | **39** | **36** | **9** | **7** | **8** |

### 1.2 The claimed end state is arithmetically impossible

**39 + 36 + 9 + 7 + 8 = 99, not 89.** The 8.5.5 net-movement statement (LEDGER §2: "PROVEN 38 → 39 (+1); CONDITIONAL 36 → 36; NOT PROVEN 9 → 9; REFUTED 3 → 7 (+4); SPECIFIED 3 → 8 (+5)") sums to a **net +10** against a fixed 89-row baseline. Reclassifications must net to zero; new items must grow the row count. Neither happened on paper: the baseline is still quoted as 89 rows and no row-count growth is stated. The +10 is unexplained in the source. **The 39/36/9/7/8 headline must not be quoted.**

### 1.3 The master table itself contains 85 rows, not 89

Machine count of LEDGER §3 (families 3.1–3.5, data rows only, header/separator excluded): **§3.1 = 16, §3.2 = 14, §3.3 = 30, §3.4 = 15, §3.5 = 10 → 85 rows.** No duplicate IDs (verified: zero duplicated ID strings across the 85 rows). The coordinator independently re-ran the count in this phase (Python row-count over `PHASE_8_5_5_PROOF_LEDGER.md` §3) and reproduced exactly **85** (16 + 14 + 30 + 15 + 10). The 4-row shortfall against the claimed 89 is unexplained in the source: LEDGER never provides a row-level mapping from the re-audit's 89 rows (D/S/C/FZ/W/U/B2/G families) to its own reorganised master table. What can be established from the source is *where the collapse happened*: the re-audit's C-family (12 rows), W-family (12), FZ-family (8) and B2-family (10) are represented in the 8.5.5 master table only by B2-9, B-2′, B-2″, the P-FREEZE-B row, and a single §3.4 "relabelling" row standing in for eight IDs (W-6, W-8, S-2, S-4, C-1, C-3, C-6, B2-7). IDs C-1, C-3, C-6, C-8, W-6, W-8, B2-7 and the whole FZ family have **no individual row** in the master table (verified by grep over LEDGER: FZ matches zero; C-1/C-3/C-6/C-8 and W-6/W-8 occur only inside the relabelling row; B2-7 likewise). Whether those 4 missing rows are exactly the collapsed C/W/FZ/B2 detail is a hypothesis, not a fact — the source does not state it, and this document does not assert it.

### 1.4 Two §2 movement items never became master-table rows

LEDGER §2 (26-row movement table) records two REFUTED items that have **no row in the §3 master table** at all:

- **`postOpReverted` retry** — REFUTED: canonical v0.7.0 calls `postOp` exactly once (OE1 §5.2; CHAN §5.2). Counted in the REFUTED 3 → 7 movement, absent from §3.
- **INNER_REVERT_LOW_PREFUND as a reachable trigger** — REFUTED as reachable: `pmPostOpGasLimit` ≥ 650k vs max `postOp` try 431k (OE1 §4). Counted in the REFUTED 3 → 7 movement, absent from §3.

They are carried in §2.6 of this document as addendum rows A-1 and A-2 (flagged as such), bringing this document's table to **87 rows — still 2 short of the claimed 89, with the remaining shortfall unexplained in the source.**

### 1.5 The master table cannot be reduced to the five-class vocabulary

LEDGER §3 uses statuses outside the five-class vocabulary, with **no mapping rule stated** (the same defect as REAUDIT S3-N7, which LEDGER §4 closer 9 admits is only "PARTIALLY DONE"). Literal status distribution over the 85 master-table rows (leading-token rule, the rule REAUDIT §13.1 used):

| Leading status | Rows |
|---|---|
| PROVEN (plain 7 + qualified: formula 1, unit-level 1, given-rate-bound 1, refutation 1, given-D-3 1, "Count PROVEN" 1) | **13** |
| CONDITIONAL (PASS 11 + on-P-FREEZE-B 2 + (B)/FAIL (S) 1 + plain 1) | **15** |
| NOT PROVEN (plain 14 + by-design 2 + as-on-chain-properties 1 + exploitability 1 + NOT PROVEN/REFUTED 1) | **19** |
| REFUTED (plain 7 + as-stated 2 + as-specified 1 + as-a-rule 1 + (8.5.4) 1) | **12** |
| SPECIFIED | **3** |
| FAIL (S and B 3 + S/CLOSED-BY-ASSUMPTION (B) 2 + latent 1 + interaction 1 + omission 1 + plain 1) | **9** |
| PASS (CH-5) | **1** |
| ACKNOWLEDGED (plain 2 + bounded variants 7) | **9** |
| EXCLUDED (A4/A5/A5-A6) | **3** |
| No status ("Per closer 9" — the relabelling row) | **1** |
| **Total** | **85** |

No mapping of FAIL / PASS / ACKNOWLEDGED / EXCLUDED onto PROVEN / CONDITIONAL / NOT PROVEN / REFUTED / SPECIFIED is stated anywhere in LEDGER. Under the leading-token rule the five-class subtotal is PROVEN 13 / CONDITIONAL 15 / NOT PROVEN 19 / REFUTED 12 / SPECIFIED 3 = 62 of 85 rows; the other 23 rows (FAIL 9, ACKNOWLEDGED 9, EXCLUDED 3, PASS 1, unstated 1) are unclassifiable without a rule. **The claimed 39/36/9/7/8 is not derivable from the master table under any rule stated in the source.** Closer 9 is therefore NOT satisfied — LEDGER §4 itself records it as "PARTIALLY DONE" (recount adopted; D-3 and B2-9 relabelled; remaining relabellings only recorded, tables not rewritten). The recount rule that must be stated by the next ledger revision: one row per obligation ID, one status per row from the five-class vocabulary, dual-status rows split or given an explicit precedence rule, grouped IDs (CH-12–CH-25, 14B–22B, 15B/16B, W-6/W-8…) expanded or given an explicit grouping rule.

### 1.6 Other flags from the carry-forward check

- **S-4 is listed PROVEN (given D-3 + hard cap) while D-3 is REFUTED as stated.** LEDGER §5 acknowledges this ("S-4 must be re-derived once D-3 is restated") but the §3 row still carries a PROVEN-leading status. Flagged: S-4 cannot be relied on; its status is misleading as written.
- **D-4's margin (0.00403 ether at R1) vs the PROVEN masking bound (~0.0603 ether gross).** The proven gross bound is ~15× the claimed margin (LEDGER §5). D-4 stays CONDITIONAL PASS but its arithmetic must be re-derived against the proven bound.
- **S-2 is listed PROVEN (given rate bound + timeout) with a note "downgrade to CONDITIONAL or staff the evaluation cadence"** (REAUDIT closer 11). The downgrade was not applied in the table. Flagged: status and note disagree.
- **D-10 is a dual-status row** (PROVEN formula; CONDITIONAL PASS coefficients) and **P-FREEZE-B is a triple-status row** (Count PROVEN; headline REFUTED; key unimplementable). No counting rule for dual-status rows exists (REAUDIT S3-N7).
- **CH-1, N1, N2, N4, N8, N15 carry split S/B statuses** (e.g. FAIL (S) / CLOSED-BY-ASSUMPTION (B)). The (B) verdicts rest on the per-policy deployment procedure, which does not exist (CHAN §6(d)); "CLOSED-BY-ASSUMPTION" is an assumption, not a demonstration — the table's own note says so, but the split status invites misreading the (B) half as closed.
- **Rows with no property text:** S-10 ("(8.5.4 obligation, omitted from VERDICT §1's 'three unproven' framing)") and U-3/U-4 ("(8.5.4: sponsoring-property checks)") state no property. Flagged as incomplete rows, carried as written.
- **Grouped/range IDs:** CH-12–CH-25 (14 channels, one row), 14B–22B (9 tests, one row), 15B/16B (two tests, one row), and the relabelling row (8 IDs, one row, **no status**, and it double-lists S-2/S-4, which also have their own rows). Flagged: grouping hides per-item status; S-2/S-4 are counted twice if the relabelling row is counted as a row.
- **Status changes WITH a stated reason (accepted, not flagged):** D-3 PROVEN (unit level) → REFUTED as stated (omits direct-deposit term, S1-N3); CH-3 listed channel → REFUTED as stated (F-B29-05, `policyOf` zero on-chain readers) — now superseded by the 8.5.7 T-N5b execution proof, see §2.3; B-2′ FAILS → REFUTED (withdrawn, B-2″ restated); Floor 650k FAILS (8.5.3 design) → CONDITIONAL (passes on true-frame basis); CH-8 "delays by one bundle" → ACKNOWLEDGED, corrected (rejection + re-bundle). All five carry their reason in LEDGER §2/§3.
- **No ID is duplicated** across the 85 master-table rows (verified programmatically).

### 1.7 Arithmetic summary (to be quoted, not the 8.5.5 headline)

- Re-audit baseline rows: **89** (REAUDIT §13.1: D 14 + S 10 + C 12 + FZ 8 + W 12 + U 8 + B2 10 + G 15).
- 8.5.5 master-table rows: **85** (16 + 14 + 30 + 15 + 10) — independently re-counted by the 8.5.7 coordinator, same result.
- This document's updated table: **87 rows** (85 master + A-1 + A-2), of which **0 are PENDING** (both 8.5.7 verdicts inserted: N10, CH-3).
- Claimed end-state class counts 39 + 36 + 9 + 7 + 8 = **99 ≠ 89**. Do not quote.
- Leading-token five-class subtotal of the 85 master rows: PROVEN 13 / CONDITIONAL 15 / NOT PROVEN 19 / REFUTED 12 / SPECIFIED 3 (= 62); 23 rows use non-vocabulary statuses.

---

## 2. Updated proof-ledger table (87 rows: 85 master rows carried forward + 2 addendum rows)

Conventions: **Status** is the 8.5.5 status verbatim, except the two 8.5.7-updated rows (N10, CH-3), which are marked **[8.5.7]**. **Test** names the executed test where one exists, else "—". **Reviewer/phase** names who last established the status. **Last verified commit** is `e6c549d` for re-audit-baseline rows and `7275456` for rows whose status was set or changed by 8.5.5; the two 8.5.7-updated rows cite the 8.5.7 commit (hash in `FINAL_REPORT.md` and `git log`). 8.5.6 overlap is noted in Evidence where it applies; 8.5.6 claims are NOT adopted (see `CHANNEL_INVENTORY_UPDATE.md` §5).

### 2.1 O-E1 family (D-12 and dependents) — 16 rows

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| D-12 | O-E1: a reachable real-`handleOps` `postOp`-revert trigger exists | **NOT PROVEN** | Trigger class demonstrated twice independently in real `handleOps` (mid-flight stream cancel/pause); owner-gated (A5), unreachable by A1 in default deployment. Honest closure is closer (b). (LEDGER §3.1; OE1 §3–§5) [8.5.6 overlap: CHAN-856 CH-35 notes cancel as the demonstrated trigger class, SOURCE, not re-driven.] | S1 harness 13/13; re-audit probe 2/2 | 8.5.5 S1 + coordinator re-run | 7275456 |
| D-12a | B-DRAIN v2 halt engages after the trigger | **NOT PROVEN** | No B code exists; S1-N2: stored `SHORT_p` unwritable, `resetCap()` cannot clear. (LEDGER §3.1; OE1 §6) | — (closing test R-OE1-11 cannot run: no B code) | 8.5.5 S1 | 7275456 |
| D-12b | B-DRAIN v2 redesign (§9b) engages | **SPECIFIED** | Disposable prototype tests prove the redesign engages, not the delivered design. (LEDGER §3.1; OE1 §9b) | OE1 prototype tests 10–11 | 8.5.5 S1 | 7275456 |
| D-1 | D-1 exact form (`F_p = D_p − E_p − SHORT_p ≥ 0`) | **CONDITIONAL PASS** | Depends on reconstruction shipping as specified; closer 1 (one consistent `E_p`) unclosed. (LEDGER §3.1) [8.5.6 overlap: BFUND-856 §1 confirms S3-N1 — `E_p` still defined twice, NOT fixed.] | — | 8.5.4 re-audit S3 | e6c549d |
| D-2 | Non-vacuity of `SHORT_obs` | **PROVEN** | By construction; 8.5.3-B vacuity cannot recur in this form. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-3 | DRAIN-BOUND `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` | **REFUTED as stated** | Omits the direct-deposit term; restatement with `+ maskedAtMost_p` specified (closer 11), not proven. Unit-level proof in 8.5.4 does not cover the omitted term. (LEDGER §3.1; OE1 §6.3; U7 §5) | — | 8.5.5 S1 | 7275456 |
| D-4 | No-false-halt (masking ≤ 0.00403 ether margin at R1) | **CONDITIONAL PASS** | Depends on P-DRAIN-1/2/4; masking bound now PROVEN at ~0.0603 ether gross — margin arithmetic must be re-derived against the proven bound (see §1.6). (LEDGER §3.1, §5) | — | 8.5.4 re-audit S3; bound by 8.5.5 S2 | 7275456 |
| D-5 | P-DRAIN-1 (D-1 in exact form) | **CONDITIONAL PASS** | See D-1. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-6 | P-DRAIN-2 (on-chain `#authorised(p) ≤ U_p`) | **NOT PROVEN** | Code does not exist. REAUDIT notes VERDICT §1's "three unproven items" framing omits D-6. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-7 | P-DRAIN-3 (`maxSpendPerTx ≠ 0`; cannot raise while funded) | **CONDITIONAL PASS** | Funding check + P-FREEZE-B field gate (both unshipped). (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-8 | P-DRAIN-4 (`H_p > 10·U_p·maxSpendPerTx` at funding) | **CONDITIONAL PASS** | Funding gate unshipped. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-9 | P-DRAIN-5 (context always non-empty) | **CONDITIONAL PASS** | Validation check unshipped. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-10 | Exact-charge reconstruction (error ≤ ~11,000 gas) | **PROVEN (formula); CONDITIONAL PASS (coefficients)** | Penalty identity closes exactly 0 on all 7 variants; `CALL_OVERHEAD` ≈ 1,000 ± 500 and `EP_OVERHEAD` ≤ 5,000 are ESTIMATED — tests 15B/16B must measure (closer 11). Dual-status row; no counting rule. (LEDGER §3.1) | 15B/16B NOT run | 8.5.4 re-audit S3 | e6c549d |
| D-11 | `postOp` parameter unusable (undercounts ~381k gas/op) | **PROVEN** | Mechanism confirmed from EntryPoint source. (LEDGER §3.1) | — | 8.5.4 re-audit S3 | e6c549d |
| D-13 | Same-bundle bound (one bundle cannot drain N×W′ before halt) | **PROVEN (unit level)** | Trace A1; depends on D-12's halt existing — unit-level only. (LEDGER §3.1) | Trace A1 (unit) | 8.5.4 re-audit S3 | e6c549d |
| D-14 | Masking bound (bounded delay, not bypass) | **CONDITIONAL PASS** | Depends on D-10 coefficients. Masking bound itself now PROVEN at ~0.0603 ether gross (U7 §7.3, test 9); D-14's "≥ 119 settled ops" derivation still depends on unmeasured coefficients. (LEDGER §3.1) | U7 test 9 (bound instance) | 8.5.5 S2 | 7275456 |

### 2.2 U-7 family (B-FUND) — 14 rows

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| U-7 | B-FUND full closure | **NOT PROVEN** | Gap wider than stated; closer (a) refuted as specified. (LEDGER §3.2; U7) [8.5.6 overlap: BFUND-856 §5–§6 honest restatement + root-cause remediation design, SPECIFIED.] | S2 harness 10/10 (falsification) | 8.5.5 S2 + coordinator re-run | 7275456 |
| U-7a | Count-based (unmaskable) detector — 8.5.4 closer (a) | **REFUTED as specified** | No spec exists; BX-15 is a reservation-cap decrement set; `Deposited` carries no sender/amount; EVM code cannot read events. (LEDGER §3.2; U7 §3) | — | 8.5.5 S2 | 7275456 |
| U-7b | Shared deposit does not double-count (`F_p + F_q ≤ real`) | **REFUTED** | Test 8: `F_p + F_q = 20 ether` vs 10 real. (LEDGER §3.2) | S2 test 8 | 8.5.5 S2 | 7275456 |
| U-7c | Direct deposit does not inflate GATE-HOT allowance | **REFUTED** | Test 5: 9.95937 → 10.95937 ether, attributable float −0.95937. (LEDGER §3.2) | S2 test 5 | 8.5.5 S2 | 7275456 |
| U-7d | Dust-splitting evades per-event rule | **REFUTED** (as a rule) | Test 6: 25 × 0.0004 ether evades. (LEDGER §3.2) | S2 test 6 | 8.5.5 S2 | 7275456 |
| U-7e | "Masker cannot recover X" | **REFUTED** | Test 7: arbitrary `to` in `withdrawFromEntryPoint`. (LEDGER §3.2) | S2 test 7 | 8.5.5 S2 | 7275456 |
| U-7f | `rebaselineDeposit()` semantics defined | **NOT PROVEN** | Spec gap; as specified it launders surplus. (LEDGER §3.2) | — | 8.5.5 S2 | 7275456 |
| U-7g | Masking bound (gross ≤ ~0.0603 ether at R1, net ≤ H) | **PROVEN** | U7 §7.3, test 9 interleave bound 59,088,361,804,104,706 wei ≈ 0.0591 ether. Bound holds UNDER the §7 treatment (Parts 1+2), which is SPECIFIED, not built — see gate (C) in `RESIDUAL_P0_P1.md`. (LEDGER §3.2) | S2 test 9 | 8.5.5 S2 | 7275456 |
| U-7h | Enforceable treatment (§7: two-sided check + `min` gate + 1:1 or B-PM) | **SPECIFIED** | Not built, not measured. (LEDGER §3.2; U7 §7) [8.5.6 overlap: BFUND-856 §6 specifies the same package (funding ledger, Parts 1–4). Do not duplicate — see `FINAL_REPORT.md`.] | F-U7-1–7 SPECIFIED, not built | 8.5.5 S2 | 7275456 |
| U-7i | `F_p ≥ 0` (deposit-side solvency per policy) | **NOT PROVEN** | No on-chain enforcement demonstrated in shipped code (no `F_p` ledger exists); holds only under the specified treatment. (LEDGER §3.2) | — | 8.5.5 S2 | 7275456 |
| U-7j | `F_p − R_p ≥ H_p` | **NOT PROVEN** | Same as U-7i; depends on the unshipped funding gate. (LEDGER §3.2) | — | 8.5.5 S2 | 7275456 |
| U-7k | Cross-policy accounting consistency | **REFUTED** | Test 8 double-count. (LEDGER §3.2) | S2 test 8 | 8.5.5 S2 | 7275456 |
| U-3/U-4 | (8.5.4: sponsoring-property checks) | **NOT PROVEN as on-chain properties** | REAUDIT closer 4: the checks do not exist (defender-zero does not revert; no timelock; no escrow ledger). Relabel per closer 4. Property text incomplete in source. (LEDGER §3.2) | — | 8.5.4 re-audit S3 | e6c549d |
| U-6 | Scope decision (solvency-only vs strict liveness isolation) | **NOT PROVEN** | 8.5.3 claims MOOT under B; re-audit says not honestly closed. Owner decision still pending. (LEDGER §3.2) | — | 8.5.4 re-audit S3 | e6c549d |

### 2.3 B2-9 family (channels, theorem) — 30 rows

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| B2-9 | Channel enumeration CH-1–CH-11 is complete | **REFUTED** | N1–N6, N8, N15 (8.5.5) + CH-12–CH-25 (re-audit). (LEDGER §3.3; CHAN) [8.5.6 overlap: CHAN-856 rebuilds the inventory as CH-1–CH-41; its §6 says the inventory is still NOT PROVEN.] | S3 harness 9/9 | 8.5.5 S3 + coordinator re-run | 7275456 |
| B-2′ | Theorem B-2′ | **REFUTED** | Rests on the refuted enumeration; A5 monolith; timelock nonexistent; clause (c) drops availability; clause (d) overstates solvency vs A6. (LEDGER §3.3; REAUDIT §11) | — | 8.5.4 re-audit; confirmed 8.5.5 S3 | 7275456 |
| B-2″ | Theorem B-2″ (restated) | **SPECIFIED** | Restated against the actual inventory; (1) NOT PROVEN (N3/N5/N6 FAIL), (2) NO CLAIM, (3) PASS for money / **PASS for the `withdrawStake` reentrancy deviation [8.5.7]** / NOT PROVEN for remaining reentrancy, (4) solvency PASS / liveness FAIL, (5) NO CLAIM vs protocol faults / PASS for keying. (LEDGER §3.3; CHAN §3) [8.5.6 overlap: THEOREM-856 amends B-2″ (§3) and splits A5 (§2). Not adopted here.] | T-N10 6/6 (8.5.7) for the (3) reentrancy-deviation half | 8.5.5 S3; 8.5.7 S1 for the (3) half | 7275456; 8.5.7 commit for the (3) half |
| CH-1 | Registry global total | **CONDITIONAL** (B) / **FAIL** (S) | Conditional on the M-A rewire (unshipped). (LEDGER §3.3) | S3 test (CH-1 read/write) | 8.5.5 S3 | 7275456 |
| CH-2 | Rollover simultaneity | **ACKNOWLEDGED** (bounded) | Demonstrated; permissionless restore of all policies at once. (LEDGER §3.3) | S3 harness | 8.5.5 S3 | 7275456 |
| CH-3 | NFT re-binding | **[8.5.7] DELETED — vacuous, PROVEN by execution** | `setTokenPolicy` writes `tokenPolicy`, whose only on-chain reader is the `policyOf` getter itself; entitlement decision reads `balanceOf` + `tokenExpiry` only. Full paymaster validation bit-identical across rebinds to a different live policy, back, to zero, and to a garbage id (two tokenIds/policies). T-70 / T-B2-7 moot for CH-3. See `T_N5B_EVIDENCE.md` and `CHANNEL_INVENTORY_UPDATE.md` §2. | T-N5b 4/4 PASS (8.5.7) | 8.5.7 S2 | 8.5.7 commit (see FINAL_REPORT.md) |
| CH-4 | NFT transfer (bearer entitlement) | **ACKNOWLEDGED** (bounded by per-policy cap) | (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| CH-5 | EntryPoint `msg.sender` keying | **PASS** | Money movement only by the owning paymaster. (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| CH-6 | EntryPoint shared code | **EXCLUDED (A4)** | Correctly excluded; no claim. (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| CH-7 | Stream `setRegistry` (auto-authorise) | **CONDITIONAL** on P-FREEZE-B | No freeze in code. (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| CH-8 | One-bundle delay | **ACKNOWLEDGED, corrected** | Rejection + re-bundle, not a one-bundle delay. (LEDGER §3.3; CHAN §2.2) | — | 8.5.5 S3 | 7275456 |
| CH-9 | Roles (admin/owner) | **EXCLUDED (A5)** | Correctly excluded; no control isolation claim. (LEDGER §3.3) [8.5.6 overlap: CHAN-856 §5 "What CH-9 hides".] | — | 8.5.4 re-audit | e6c549d |
| CH-10 | Gas price | **ACKNOWLEDGED** (bounded per-op) | (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| CH-11 | `checkpointStream` | **ACKNOWLEDGED** (bound exactly 0) | Recomputation from stored state; cannot create quota. (LEDGER §3.3) | — | 8.5.4 re-audit | e6c549d |
| N1 | Shared EntryPoint deposit | **FAIL (S) / CLOSED-BY-ASSUMPTION (B)** | No deployment procedure. (LEDGER §3.3) [8.5.6 overlap: CHAN-856 CH-37, OPEN under shipped singleton, TESTED.] | S3 test 3; T-N1 SPECIFIED (needs procedure) | 8.5.5 S3 | 7275456 |
| N2 | Shared defender breaker + buckets | **FAIL (S) / CLOSED-BY-ASSUMPTION (B)** | No deployment procedure. (LEDGER §3.3) [8.5.6 overlap: CHAN-856 CH-38, OPEN under shipped singleton, TESTED.] | S3 test 4; T-N1 SPECIFIED | 8.5.5 S3 | 7275456 |
| N3 | Shared reserver | **FAIL (S and B)** | One key kills any policy's reservations. (LEDGER §3.3) | S3 harness (demonstrated) | 8.5.5 S3 | 7275456 |
| N4 | Stream controller global spender set | **FAIL as latent (S) / CONDITIONAL (B)** | Authorisation exists; no caller today. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N5 | Global entitlement-token swap | **FAIL (S and B)** | Needs freeze or per-policy pointer. (LEDGER §3.3) [8.5.6 overlap: CHAN-856 CH-34, OPEN, TESTED.] | — | 8.5.5 S3 | 7275456 |
| N6 | NFT global pause | **FAIL (S and B)** | Needs per-token pause or NFT split. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N7 | Paymaster pointer re-pointing | **CONDITIONAL** on P-FREEZE-B | (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N8 | `postOp` failure-swallow → global-total divergence | **FAIL as interaction (S) / CONDITIONAL on M-A (B)** | Trigger: paymaster re-point while funded. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N9 | Shared block clock | **ACKNOWLEDGED** (seconds-bounded) | (LEDGER §3.3) [8.5.6 overlap: CHAN-856 CH-39, ACKNOWLEDGED.] | — | 8.5.5 S3 | 7275456 |
| N10 | `withdrawStake` without `nonReentrant` | **[8.5.7] Guard missing PROVEN (unchanged); exploitability REFUTED** | Guard missing PROVEN (`GasPassPaymaster.sol:1013-1018` `external onlyOwner`, no `nonReentrant`, vs guarded siblings :974, :1020). **Exploitability REFUTED by execution (T-N10, 6/6 PASS):** canonical EntryPoint zeroes the stake before the transfer; `onlyOwner` blocks non-owner re-entry; cumulative withdrawals ≤ entitled stake in all 6 variants. The guard deviation stays open as a hygiene item (add `nonReentrant` for V-1/V-3 consistency — implementation NOT authorized here). Liveness side-effect: a reverting `to` bricks that one call (recoverable by retry). See `T_N10_EVIDENCE.md` and `CHANNEL_INVENTORY_UPDATE.md` §1. | T-N10 6/6 PASS (8.5.7) | 8.5.5 S3 (guard); 8.5.7 S1 (exploitability) | 7275456 (guard); 8.5.7 commit (exploitability — see FINAL_REPORT.md) |
| N11 | ERC-1155 receiver callback | **ACKNOWLEDGED, bounded** | Hook can call permissionless functions only. (LEDGER §3.3) [8.5.6 overlap: CHAN-856 CH-40 cross-check.] | — | 8.5.5 S3 | 7275456 |
| N12 | Bundle atomicity (CH-8 correction) | **ACKNOWLEDGED** | No money effect. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N13 | Paymaster native balance (unattributed inflow) | **ACKNOWLEDGED** | Normally ~0; no `D_p` attribution. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N14 | Off-chain shared actors | **EXCLUDED (A5/A6)** | On-chain footprints are N2/N3/N5. (LEDGER §3.3) | — | 8.5.5 S3 | 7275456 |
| N15 | Direct `depositTo` inflow (B-FUND primitive) | **FAIL as omission (S) / ACKNOWLEDGED-as-B-FUND (B)** | No paymaster-side record exists. (LEDGER §3.3) | S3 R-7 | 8.5.5 S3 | 7275456 |
| CH-12–CH-25 | Re-audit channels (14 channels, one row) | **NOT PROVEN / REFUTED as omitted** | CH-12/14/15/16/17/20 money- or admission-relevant. Must be closed or acknowledged (closer 5). Grouped row — per-channel status not stated. (LEDGER §3.3; REAUDIT §10) [8.5.6 overlap: CHAN-856 §7 cross-checks CH-12–CH-25.] | — | 8.5.4 re-audit | e6c549d |

### 2.4 B-STALE v2, B-CONFIGURE v2, P-FREEZE-B, GATE-HOT — 15 rows

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| S-1 | Separation (`evaluateAndTrip` writes nothing to liveness state) | **CONDITIONAL PASS** | Code does not exist yet. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-2 | STALE-BOUND (slow-drain loss `< 0.8·κ·C_p`) | **PROVEN (given rate bound + timeout)** | REAUDIT closer 11: downgrade to CONDITIONAL or staff the evaluation cadence with a named keeper (S1-N5). Downgrade NOT applied in the table — status and note disagree (see §1.6). (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-3 | `2W_p` refuted | **PROVEN** (refutation) | Arithmetic. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-4 | 48h concern answered (max loss `C_p + H_p + μ·C_p`) | **PROVEN (given D-3 + hard cap)** | Depends on D-3, which is now REFUTED as stated — S-4 must be re-derived once D-3 is restated (LEDGER §5). Status as written cannot be relied on (see §1.6). (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-5 | Heartbeat freshness (≤ 10 blocks; `MONITOR_ROLE` only) | **CONDITIONAL PASS** | AccessControl + recency check unshipped. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-6 | Self-healing (fresh heartbeat clears halt, no timelock) | **CONDITIONAL PASS** | State machine unshipped. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-7 | T6 (monitor key compromise defeats switch) | **NOT PROVEN by design** | Accepted as a stated assumption; mitigations operational. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-8 | T7 (censorship of heartbeats out of scope) | **NOT PROVEN by design** | Accepted as a stated assumption. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-9 | Monitor liveness (heartbeat mirror) | **REFUTED** (8.5.4) | Unchanged in 8.5.5. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| S-10 | (8.5.4 obligation, omitted from VERDICT §1's "three unproven" framing) | **NOT PROVEN** | Per REAUDIT S3-N7. Property text incomplete in source. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |
| B-STALE v2 | Clock + heartbeat design | **NOT PROVEN** | S1-N1: blocks vs seconds contradiction; Pharos block time undocumented. Fix to timestamps + pin mirror (closer 11). (LEDGER §3.4; OE1 §6.4) | — | 8.5.5 S1 | 7275456 |
| B-CONFIGURE v2 | Configuration schema vs shipped code | **FAIL** | `maxUsers` doesn't exist; window is `windowSeconds`; `maxSpendPerTx == 0` = unlimited; `feeCeiling` has no field; cap/threshold global. Rewrite per closer 7. (LEDGER §3.4; CHAN §2.5; REAUDIT §9) | — | 8.5.5 S3 | 7275456 |
| P-FREEZE-B | Freeze inventory (103 mutating reproduced) | **Count PROVEN; headline REFUTED; key unimplementable as specified** | "105 externally callable" false (151 / ≈197); freeze key `D_p > 0 OR R_p > 0` unimplementable as specified; `fundedPolicyCount` maintainability unproven (closer 8). Triple-status row; no counting rule. (LEDGER §3.4; CHAN §1.2) | Count reproduced (103) | 8.5.5 S3 | 7275456 |
| GATE-HOT | Hot-path gate (`E_p` definition) | **NOT PROVEN** | `E_p` defined twice incompatibly; closer 1 requires one consistent definition + funding-time escrow credit. (LEDGER §3.4; U7 §4) [8.5.6 overlap: BFUND-856 §1 confirms S3-N1 NOT fixed.] | — | 8.5.5 S2 | 7275456 |
| W-6/W-8, S-2/S-4, C-1, C-3/C-6, B2-7 | Relabelling per REAUDIT §13 | **Per closer 9** (no status stated) | C-3/C-6 unsatisfiable as specified; B2-7 undecided branch; U-3/U-4 off-chain-dependent; add D-3, U-3/U-4, C-3/C-6, B2-7, C-8(a) to the NOT PROVEN set; move B2-9 to REFUTED. Grouped row of 8 IDs; S-2/S-4 double-listed (own rows above); no status — see §1.6. (LEDGER §3.4) | — | 8.5.4 re-audit S3 | e6c549d |

### 2.5 Gas — 10 rows

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| 19B | Gas measurement reproduction (11/11) | **PROVEN** | Independently re-executed by re-audit S1; values exact. (LEDGER §3.5; REG §2) | 19B 11/11 PASS | 8.5.4 re-audit S1 | e6c549d |
| FRAME | True `_postExecution` entry overhead ≤ 5,000 | **REFUTED** | Measured 6,545–6,644. (LEDGER §3.5; REG §2) | 19B measurement | 8.5.4 re-audit S1 | e6c549d |
| OVH | EntryPoint frame overhead | **PROVEN** | Measured ≈ 700–1,100 gas. (LEDGER §3.5) | 19B measurement | 8.5.4 re-audit S1 | e6c549d |
| G | Penalty-identity gap | **PROVEN** | Closes exactly 0 on all 7 variants. (LEDGER §3.5; REG §2) | 19B variants | 8.5.4 re-audit S1 | 7275456 |
| Floor 700k | `postOp` gas floor 700,000 | **PROVEN** | Passes on every basis (10.74–14.22% delta; 32.7–36.2% frame). (LEDGER §3.5; REG §2) | 19B measurement | 8.5.4 re-audit S1 | e6c549d |
| Floor 650k | `postOp` gas floor 650,000 | **CONDITIONAL** | Passes on true-frame basis; fails on design basis. Reverses 8.5.3 design §2 verdict. (LEDGER §3.5; REG §2) | 19B measurement | 8.5.5 coordinator | 7275456 |
| Validation floor | B-LEDGER 10.34%, ~1,031 gas margin | **CONDITIONAL PASS** | Margin thin; depends on the unmeasured coefficients. (LEDGER §3.5; REG §2) | 15B/16B NOT run | 8.5.4 re-audit S1 | e6c549d |
| 14B–22B | Full measurement program on the shipping binary (O-E2) | **NOT PROVEN** | Not executed (closer 11). Grouped row (9 tests). (LEDGER §3.5) | Not executed | 8.5.4 re-audit S1 | e6c549d |
| 15B/16B | `CALL_OVERHEAD` / `EP_OVERHEAD` measurement | **NOT PROVEN** | Coefficients still estimated (closer 11). (LEDGER §3.5) | Not executed | 8.5.4 re-audit S1 | e6c549d |
| 21B | (heartbeat-mirror measurement) | **NOT PROVEN** | Per closer 10. (LEDGER §3.5) | Not executed | 8.5.4 re-audit S1 | e6c549d |

### 2.6 Addendum — §2 movement items absent from the §3 master table (2 rows)

| ID | Property | Status | Evidence | Test | Reviewer/phase | Last verified commit |
|---|---|---|---|---|---|---|
| A-1 | `postOpReverted` retry (repo comments assert it) | **REFUTED** | Canonical v0.7.0 calls `postOp` exactly once; `PostOpReverted` is an error `handleOps` catches per-op. In LEDGER §2 movement table only; no §3 row. (OE1 §5.2; CHAN §5.2) | S1 retry probe | 8.5.5 S1 | 7275456 |
| A-2 | INNER_REVERT_LOW_PREFUND as a reachable trigger (candidate class) | **REFUTED as reachable** | `pmPostOpGasLimit` ≥ 650k vs max `postOp` try 431k. In LEDGER §2 movement table only; no §3 row. (OE1 §4) | S1 candidate hunt (T-12–T-15 + re-audit T-1–T-11) | 8.5.5 S1 | 7275456 |

**Table totals:** §2.1 16 + §2.2 14 + §2.3 30 + §2.4 15 + §2.5 10 = **85 master rows**; + §2.6 2 addendum rows = **87 rows in this document**. Claimed baseline 89 — shortfall 2, unexplained in the source (see §1.3–§1.4). PENDING rows: **0** (both 8.5.7 verdicts inserted: N10, CH-3). Every other row carries forward its 8.5.5 status unchanged.

---

## 3. §6 new obligations (LEDGER §6) — NOT ledger rows, status after 8.5.7

N-OE1-1 (A1-reachable trigger, or closer (b) taken in writing), N-OE1-2 (§9b redesign implemented + proven — maps to D-12b), N-U7-1…7 (F-U7-1–F-U7-7 built and run), N-B29-1 (T-N10 — maps to N10), N-B29-2 (T-N5b — maps to CH-3), N-B29-3 (T-N1 — needs a deployment procedure first), N-B29-4 (reserver per-policy scoping, N3), N-B29-5 (entitlement-token pointer, N5), N-B29-6 (NFT pause, N6), N-B29-7 (per-policy deployment procedure + deployment test, N1/N2), N-B29-8 (CH-12–CH-25 closed or acknowledged — maps to the CH-12–CH-25 row), N-B29-9 (≈40 missing 8.5.3-B transitions added), N-GAS-1 (14B–22B — maps to the 14B–22B row), N-CFG-1 (B-CONFIGURE rewrite — maps to B-CONFIGURE v2). Status after 8.5.7:

| Obligation | Status after 8.5.7 |
|---|---|
| N-B29-1 (T-N10 run) | **DISCHARGED** — T-N10 run 6/6 PASS; exploitability REFUTED. Guard hygiene remains (see N10 row). |
| N-B29-2 (T-N5b run) | **DISCHARGED** — T-N5b run 4/4 PASS; CH-3 DELETED as vacuous. |
| All others (N-OE1-1/2, N-U7-1…7, N-B29-3/4/5/6/7/8/9, N-GAS-1, N-CFG-1) | **SPECIFIED, unchanged.** None discharged by this phase. |

## 4. Net movement in 8.5.7

- **Rows changed: 2 of 87.** N10: exploitability NOT PROVEN → REFUTED (drain not exploitable); guard-missing half PROVEN, unchanged. CH-3: REFUTED as stated → DELETED (vacuous, PROVEN by execution).
- **Obligations discharged: 2.** N-B29-1, N-B29-2 (both SPECIFIED → DISCHARGED).
- **B-2″ clause (3) reentrancy half: NOT PROVEN → PASS** for the `withdrawStake` deviation only. B-2″ itself stays SPECIFIED.
- **No headline class counts are quoted in this document.** The 8.5.5 headline (39/36/9/7/8) sums to 99 ≠ 89 and is not derivable from the master table (§1.2, §1.5). Any future phase that needs headline counts must first perform the closer-9 recount under a stated rule (one row per obligation ID, one five-class status per row, dual-status rows split or given a precedence rule, grouped IDs expanded or given a grouping rule) — until then, quote the table, not a headline.

## 5. Ledger verdict (carried forward, unchanged)

**DESIGN FAIL — IMPLEMENTATION PROHIBITED.** The three stop-condition gaps remain **NOT PROVEN / NOT PROVEN / REFUTED** (O-E1 / U-7 / B2-9). No obligation in this ledger authorises implementation. (LEDGER §7; FINAL executive verdict.)
