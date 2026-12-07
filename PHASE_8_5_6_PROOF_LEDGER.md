# Phase 8.5.6 — Reconciled Proof-Obligation Ledger

**Phase:** 8.5.6 Sergeant 3 (ledger reconciliation).
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `7275456` (Phase 8.5.5, DESIGN FAIL).
**Supersedes as the current ledger:** `PHASE_8_5_5_PROOF_LEDGER.md` (which superseded the 8.5.4 ledger).
**Baseline preserved:** the 89-row re-audit recount (8.5.4 REAUDIT §13.1), adopted by 8.5.5 §1.
**Mode:** DESIGN ONLY. No contract, SDK, script, test, or deployment file in the repo was modified.
No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**Closes (in part):** re-audit closer 9 (recount under a stated rule + relabellings) — the
relabellings are DONE here; the remaining closer-9 work (rewriting the 8.5.4 tables
themselves) is this ledger. Closer 9 is PARTIALLY DONE as a counting exercise (8.5.7
correction, applied in this revision): the 8.5.5 master table is 85 rows, not 89
(script recount, 16+14+30+15+10); the updated 87-row ledger (85 master + 2 addendum)
is still 2 short of the claimed 89, shortfall unexplained; the underlying
proof gaps it records are NOT closed.

## 0. Verdict

# The ledger is reconciled. The design is still FAIL.

The counts now reproduce from the tables under a stated rule (§1). The reconciliation makes
the ledger WORSE than the 8.5.4 claimed ledger (30/34/7/4/3) and worse than the re-audit
recount (38/36/9/3/3), because nine items the 8.5.4 design counted as PROVEN are now
REFUTED as stated or downgraded to CONDITIONAL, and eight items counted CONDITIONAL are now
NOT PROVEN or SPECIFIED — plus one more (B2-8) now REFUTED as stated (8.5.7 correction:
CH-3 DELETED as vacuous). The three stop-condition gaps remain **NOT PROVEN / NOT PROVEN /
REFUTED** (O-E1 / U-7 / B2-9). No obligation in this ledger authorises implementation.

## 1. Counting rule (stated explicitly — closer 9)

1. **One row = one obligation, one unique ID, one status.** No duplicate IDs, no missing
   IDs, no silently reclassified findings. Every status change vs the previous ledger is
   listed in §2 with a reason.
2. **Status is decided by the row's LEADING status token** (the first status word in the
   row), matching the re-audit's recount method (REAUDIT §13.1) so counts are comparable
   across phases. Dual-status rows are counted once, under their leading token; the
   second status is recorded in Annex D, never hidden.
3. **D-12 and G-10 are the same underlying item (O-E1)** counted as TWO rows (they are two
   rows in the tables) but ONE item — stated wherever the item count is given.
4. **The 89-row baseline and the extended ledger are counted separately.** The baseline is
   exactly the 89 rows of the 8.5.4 tables (D 14 + S 10 + C 12 + FZ 8 + W 12 + U 8 +
   B2 10 + G 15). Rows added by 8.5.5 (§6) and 8.5.6 (§7) live in annexes and are counted
   only in the extended totals. Channel inventory items (N1–N15, CH-12–CH-25) are NOT
   proof obligations and are NEVER folded into obligation totals (Annex C); the obligation
   that covers them is B2-9 (REFUTED) + N-B29-8 (SPECIFIED).
5. **A design specification is NOT a proof. A test specification is NOT a passing test.
   A unit test is NOT an integration proof.** SPECIFIED rows are counted as SPECIFIED,
   never promoted.
6. **"REFUTED as stated"** means the claim as written is false; a qualified restatement
   (if one exists) is a NEW row in Annex B, not a silent edit of the old row.

## 2. Count reconciliation (all three ledgers, one table)

| Source | Rows | PROVEN | CONDITIONAL | NOT PROVEN | REFUTED | SPECIFIED | DISCHARGED |
|---|---|---|---|---|---|---|---|
| 8.5.4 claimed (ledger §9) | 81 claimed; parts sum to **78** | 30 | 34 | 7 | 4 | 3 | — |
| 8.5.4 re-audit recount (REAUDIT §13.1) | **89** | 38 | 36 | 9 rows (8 items) | 3 rows + G-12 partial | 3 | — |
| 8.5.5 stated net (ledger §2) | 89 baseline, but parts sum to **99** | 39 | 36 | 9 | 7 | 8 | — |
| **8.5.6 reconciled baseline (this ledger, §3–§5)** | **89** | **29** | **33** | **15** | **8** | **4** | **0** |
| **8.5.6 extended (baseline + Annex A + Annex B)** | **130** | **32** | **34** | **20** | **14** | **28** | **2** |

**Why 8.5.5's parts sum to 99, not 89:** the 8.5.5 ledger's §2 movement table counts the
89 baseline rows AND new items (masking bound, D-12a/b, U-7a–k, B-2″, F-U7-1–7,
T-N10/T-N5b/T-N1) in the same per-class numbers without stating a new row total. The
movement itself is correct; the arithmetic is not. This ledger separates the two (§1 rule 4):
the baseline-89 counts above are the comparable series; the extended-130 counts include
every annex row exactly once.

**8.5.7 recount correction (applied in this revision):** the 8.5.5 master table itself
contains **85 rows, not 89** — independently re-counted by the 8.5.7 coordinator with a
script (16 + 14 + 30 + 15 + 10; `phase-8.5.7/PROOF_LEDGER_UPDATE.md` §1.3), reproducing
this ledger's finding exactly. The 39/36/9/7/8 headline sums to 99 and must NOT be quoted.
The updated 87-row ledger (85 master + 2 addendum rows A-1/A-2) is still 2 short of the
claimed 89, shortfall unexplained. Closer 9 is therefore PARTIALLY DONE, not closed.

**Grouped-row correction (this revision):** the Annex A row "N-U7-1…7" was one table row
standing for seven obligations (F-U7-1–F-U7-7). The extended-129 counts in the previous
revision of this ledger rested on counting it as 7 rows while displaying it as 1 — the
grouped-ID defect 8.5.7 §1.5 flags. This revision expands it into seven rows (N-U7-1
through N-U7-7), so the extended counts now reproduce row-for-row from the tables.
**DISCHARGED status (this revision):** N-B29-1 and N-B29-2 are DISCHARGED, not SPECIFIED
— the tests ran (T-N10 6/6, T-N5b 4/4, 8.5.7). DISCHARGED is counted in its own column;
the five-class subtotal of the extended ledger is 128 (32/34/20/14/28) + 2 DISCHARGED = 130.

**Why PROVEN falls 38 → 29 (baseline):** nine PROVEN rows are relabelled (§3):
D-3 → REFUTED as stated (8.5.5, omits the direct-deposit term); C-1 → REFUTED as stated
(unqualified; the zero case is unbounded); FZ-2 → REFUTED as stated (the "105" headline;
the 103-count is PROVEN as the new row FZ-2a); W-6, W-8 → CONDITIONAL PASS (their own text
says "given the gates ship" — that IS the definition of CONDITIONAL); S-2, S-4 → CONDITIONAL
PASS (premises conditional: S-2's rate bound unenforced during outages, S-4's premise D-3
REFUTED as stated); U-5 → CONDITIONAL PASS as a bound (REFUTED as closure — the 1:1 slogan
is a cost bound, not closure); G-8 → CONDITIONAL PASS (8.5.5 reclassification). 38 − 9 = 29.
**Why CONDITIONAL falls 36 → 33:** nine CONDITIONAL rows move out (the eight above +
B2-8 → REFUTED as stated, 8.5.7 correction: CH-3 DELETED as vacuous) and six
PROVEN rows move in (W-6, W-8, S-2, S-4, G-8, U-5). 36 − 9 + 6 = 33. Per-family deltas
vs the re-audit recount: D 0, S +2, C −3, FZ −2, W +2, U −1, B2 −1, G +1 (sum −2). The full
row-by-row movement is in §3.

**Why NOT PROVEN rises 9 → 15 (rows):** U-3, U-4 (off-chain-dependent), C-3, C-6 (feeCeiling
has no storage), C-8 (condition (a) false as specified), B2-7 (undecided M-A branch),
FZ-3 (freeze key unimplementable as specified) join the 9 re-audit rows (D-6, D-12, S-7,
S-8, S-10, U-7, U-8, B2-9→moved to REFUTED, G-10 — minus B2-9 = 8, plus the 7 above = 15).
B2-9 moves NOT PROVEN → REFUTED (8.5.5).

**Why REFUTED rises 3 → 8:** B2-9 (NOT PROVEN → REFUTED, 8.5.5) plus the §3
relabellings D-3, C-1, FZ-2 (PROVEN → REFUTED as stated) plus B2-8
(CONDITIONAL PASS → REFUTED as stated, 8.5.7 correction: the combined
"CH-3/CH-7 CONDITIONAL on the freeze" claim is false because CH-3 is DELETED as vacuous).
3 + 1 + 3 + 1 = 8.

## 3. Relabelling register (every status change vs the re-audit recount, with reason)

| ID | Re-audit | 8.5.6 | Reason (finding; evidence) |
|---|---|---|---|
| D-3 | PROVEN | **REFUTED as stated** | Omits the direct-deposit term (S1-N3). Restatement with `+ maskedAtMost_p` specified, not proven. (8.5.5 §2; OE1_EVIDENCE §6.3.) |
| C-1 | PROVEN | **REFUTED as stated** | Check 8 is `!= 0`-gated; at `maxSpendPerTx == 0` there is no bound and `WORST_p` is unbounded. Qualified claim PROVEN as new row C-1q (Annex B). (S856-CFG-01; `GasPassPaymaster.sol:1618-1619`; S856 test: 100-ether op validates.) |
| W-6 | PROVEN | **CONDITIONAL PASS** | Own text: "PROVEN (algebra, given the gates ship)". "Given the gates ship" IS the definition of CONDITIONAL PASS. (S3-N8.) |
| W-8 | PROVEN | **CONDITIONAL PASS** | Own text: "PROVEN (given the companion gates — see W-9)". W-9 is CONDITIONAL and states B-8/B-9/B-10/B-14 survive if any companion gate does not ship. (S3-N8.) |
| S-2 | PROVEN | **CONDITIONAL PASS** | Premise `r < T_p` is not an on-chain property: the trip fires only if someone calls the permissionless `evaluateAndTrip()`, and nobody is obliged to (S1-N5). Arithmetic PROVEN; system property CONDITIONAL. |
| S-4 | PROVEN | **CONDITIONAL PASS** | Rests on D-3 (now REFUTED as stated) and the hard cap (conditional). Must be re-derived once D-3 is restated (8.5.5 ledger §5). |
| FZ-2 | PROVEN | **REFUTED as stated** | "105 externally callable" is false under every counting method: grep yields 103; implemented functions = 151; S2's method = 197; ABI = 242 (§5.1). The 103-count is PROVEN as new row FZ-2a (Annex B). |
| U-3 | CONDITIONAL PASS | **NOT PROVEN** (as an on-chain property) | Off-chain-dependent procedure (monitor must be built/run). Per the acceptance rule, a property relying only on off-chain monitoring cannot carry a PASS-class status for the on-chain invariant. (S3-N8; 8.5.5 ledger §3.2.) |
| U-4 | CONDITIONAL PASS | **NOT PROVEN** (as enforcement) | Procedure undefined (`rebaselineDeposit()` semantics — S2-N13); sub-threshold hole (S2-N15); reconcile blockable via chained self-reservations. CONDITIONAL PASS only as mitigation. (S3-N8; 8.5.5 ledger §3.2.) |
| C-3 | CONDITIONAL PASS | **NOT PROVEN** | Depends on `feeCeiling_p`, which has no storage (D-C4 admitted). Test 19B can measure ADDON_GAS, but the funding gate cannot read a field that does not exist. Unsatisfiable as specified. (S3-N8.) |
| C-6 | CONDITIONAL PASS | **NOT PROVEN** | Same reason as C-3 (`feeCeiling_p` storage; `D_ref` has no specified writer for top-ups). (S3-N8.) |
| C-8 | CONDITIONAL PASS | **NOT PROVEN** | Condition (a) (complete decrement set) is FALSE as specified: omits `releaseAll` (`SponsorshipReservation.sol:600-616`) and the missing *increment* on `recordSpend` failure (CH-14). The `δ_race` fallback is specified and conservative — the honest status for the simple form is NOT PROVEN, with a safe fallback. (REAUDIT §13.3.) |
| B2-7 | CONDITIONAL PASS | **NOT PROVEN** | Condition is an undecided disjunction (retire the global read vs restate B-SETTLED; setter inventory §3.2 residual). A CONDITIONAL PASS whose condition is an undecided branch is not satisfiable as specified. (S3-N8.) |
| FZ-3 | CONDITIONAL PASS | **NOT PROVEN** | Freeze key `D_p > 0 OR R_p > 0` unimplementable as specified (S2-N14): defender/stream lack `policyId`; NFT lacks a registry pointer; `fundedPolicyCount` cannot be maintained on-chain (funding via `entryPoint.depositTo` is invisible to the registry); freeze read chains run through freezable pointers (circular); the `reservation == 0` fail-closed rule permanently freezes legitimately reservation-less units. |
| FZ-4 | CONDITIONAL PASS | **SPECIFIED** | The 8.5.4 table is not exhaustive (S2-N7) and gets the `maxSpendPerTx → 0` direction wrong (S2-N17). The CORRECTED complete table is now specified (`PHASE_8_5_6_CONFIG_SCHEMA.md` §6) — a specification, not an implementation. |
| G-8 | PROVEN | **CONDITIONAL PASS** | Dual status: "PROVEN (frame basis); NOT RECOMMENDED (shipping binary unmeasured)". 8.5.5 reclassified to CONDITIONAL (passes on true-frame basis, fails on design basis). |
| U-5 | PROVEN | **CONDITIONAL PASS (as a bound); REFUTED (as closure)** | The 1:1 slogan is a cost bound, not closure: "masking bounded 1:1 (self-funded)" holds as deposit-balance arithmetic, but "economically inert" is NOT PROVEN (bundler-beneficiary recovery, S2-N12 — attacker-as-bundler recovers part of reverted-`postOp` charges). The sponsor's-loss bound is PROVEN separately (U-7g, Annex A). |
| B2-9 | NOT PROVEN | **REFUTED** | Completeness claim false: CH-12–CH-25 (re-audit) + N1–N6, N8, N15 (8.5.5) exhibited. (8.5.5 §2.) |
| B2-8 | CONDITIONAL PASS | **REFUTED as stated** | Combined claim "CH-3/CH-7 CONDITIONAL on the freeze" is false: CH-3 DELETED as vacuous — T-N5b 4/4 PASS proves `setTokenPolicy` is a no-op on-chain (8.5.7, `f776954`). CH-7 alone carries forward as CONDITIONAL in Annex B row B2-8b. (8.5.7 correction, applied in 8.5.6.) |
| D-10 | PROVEN (leading) | **PROVEN (leading)** | Unchanged by leading-token rule; coefficients remain CONDITIONAL (Annex D). |
| G-12 | PROVEN (leading) | **PROVEN (leading)** | Unchanged by leading-token rule; single-balance 22,000 REFUTED (Annex D). |

**Rows 8.5.5 already moved (adopted here without change):** D-3 (→ REFUTED as stated),
B2-9 (→ REFUTED), G-8 (→ CONDITIONAL), masking bound (new row U-7g, PROVEN, Annex A).
**Rows 8.5.5 flagged but NOT moved until now:** S-4 (→ CONDITIONAL, above), U-3/U-4
(→ NOT PROVEN as on-chain properties, above), C-3/C-6/B2-7/C-8(a) (→ NOT PROVEN, above),
W-6/W-8 (→ CONDITIONAL, above), C-1 (→ REFUTED as stated, above), FZ-2 (→ REFUTED as
stated, above). Closer 9's relabelling list is now fully applied.

## 4. Master ledger — the 89-row baseline (unique IDs, no duplicates, no missing)

Columns: ID | Obligation (exact property) | Dependency | Evidence | Status | Reviewer | Last verified commit.
Reviewer key: D4 = 8.5.4 design team; RA = 8.5.4 independent re-audit (S1/S2/S3);
A5 = Phase 8.5.5; S6 = Phase 8.5.6 Sergeant 3 (this phase, tests in `/tmp/s856-s3/`).
"Last verified commit" is the commit at which the CURRENT status was established or last
re-verified against source/tests — not the commit that first claimed it.

### 4.1 P0-1 — B-DRAIN v2 (D-1–D-14)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| D-1 | D-1 exact form: `F_p = D_p − E_p − SHORT_p ≥ 0` at all times | One consistent `E_p` (closer 1) | `postOp` exact-charge reconstruction (ACCOUNTING_MODEL §1); closer 1 OPEN | CONDITIONAL PASS | RA/A5 | `e6c549d` |
| D-2 | Non-vacuity: `SHORT_obs` is a real measurement, not an identity | `E_p` from paymaster counters, `A_p` from live `balanceOf` | Different mechanisms; 8.5.3-B vacuity cannot recur in this form | PROVEN | RA | `e6c549d` |
| D-3 | DRAIN-BOUND: `SHORT* ≤ H_halt + maxSpendPerTx + μ·C_p` | Direct-deposit term | Proof omits `D_dep`; true bound needs `+ maskedAtMost_p` (S1-N3) | **REFUTED as stated** | A5 | `7275456` |
| D-4 | No-false-halt: masking error ≤ 0.00403 ether margin at R1 | P-DRAIN-1/2/4; D-10 coefficients | Proven masking bound ~0.0603 ether gross (U-7g) is ~15× the margin — arithmetic must be re-derived (8.5.5 ledger §5) | CONDITIONAL PASS | RA/A5 | `7275456` |
| D-5 | P-DRAIN-1: D-1 in exact form holds | D-1 | See D-1 | CONDITIONAL PASS | RA | `e6c549d` |
| D-6 | P-DRAIN-2: on-chain `#authorised(p) ≤ U_p` in `authorizeUser` | New code (authorised-user count) | Code does not exist; `authorizeUser` (`GasPassRegistry.sol:453`) has no count check | NOT PROVEN | RA | `e6c549d` |
| D-7 | P-DRAIN-3: `maxSpendPerTx ≠ 0`; `updatePolicy` cannot raise it while funded | Funding gate + field gate | Both unshipped; field gate as specified permits lowering to 0 while funded (S3-N6) — fixed by FG-7 (SPECIFIED, schema doc §10) | CONDITIONAL PASS | RA/S6 | `7275456` |
| D-8 | P-DRAIN-4: `H_p > 10·U_p·maxSpendPerTx` at funding | Funding gate; `U_p` exists | Funding gate unshipped; `U_p` does not exist — formula must be re-anchored (schema doc §7) | CONDITIONAL PASS | RA/S6 | `7275456` |
| D-9 | P-DRAIN-5: context always non-empty; empty context reverts | Validation check (fail-closed) | Check unshipped | CONDITIONAL PASS | RA | `e6c549d` |
| D-10 | Exact-charge reconstruction: `charge_true = preCost + F_preamble + T + penalty`, per-op error ≤ ~11,000 gas | 15B/16B measurement | Penalty identity closes exactly 0 on all 7 variants (GAS_METHODOLOGY §4); `CALL_OVERHEAD` ≈ 1,000 ± 500 and `EP_OVERHEAD` ≤ 5,000 ESTIMATED | PROVEN (formula); CONDITIONAL PASS (coefficients) | RA | `e6c549d` |
| D-11 | `postOp` parameter unusable (undercounts ~381k gas/op) | EntryPoint semantics | Control: parameter 344,431 vs true charge 725,345; mechanism confirmed from `EntryPoint.sol:685-752` | PROVEN | RA | `e6c549d` |
| D-12 | O-E1: a reachable real-`handleOps` `postOp`-revert trigger exists | A1-reachable trigger, or closer (b) taken in writing | Trigger class demonstrated twice in real `handleOps` (re-audit probe 2/2; 8.5.5 S1 13/13); owner-gated, unreachable by A1 in the default deployment | NOT PROVEN | RA/A5 | `7275456` |
| D-13 | Same-bundle bound: one bundle cannot drain N×W′ before the halt | D-12's halt existing | Trace A1 (bundle abort, `EntryPoint.sol:174-208`); unit-level only — the halt does not exist in code | PROVEN (unit level) | RA | `e6c549d` |
| D-14 | Masking bound: bounded delay, not bypass (≥ 119 settled ops to mask one `W′` revert) | D-10 coefficients | Error budget §2.2 of the S1 draft; the masking bound itself is now PROVEN (U-7g, ~0.0603 ether gross) but the "≥ 119 ops" derivation still depends on unmeasured coefficients | CONDITIONAL PASS | RA/A5 | `7275456` |

### 4.2 P0-2 — B-STALE v2 (S-1–S-10)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| S-1 | Separation: `evaluateAndTrip()` writes NOTHING to liveness state | Code as specified | Code does not exist yet (shipped `evaluateAndTrip` writes only the trip, `SelfDefendingController.sol:565-578`) | CONDITIONAL PASS | RA | `e6c549d` |
| S-2 | STALE-BOUND: slow-drain loss `< 0.8·κ·C_p` | Rate bound `r < T_p` enforced; timeout `κ·W_p` | Arithmetic PROVEN given premises; premises NOT PROVEN as system properties (S1-N5: no keeper/incentive for `evaluateAndTrip()` during outages) | CONDITIONAL PASS | S6 | `7275456` |
| S-3 | `2W_p` refuted (permits 1.6×`C_p`; cap binds first) | Arithmetic | Cap reached at `t ≈ 1.25·W_p < 2·W_p` | PROVEN | RA | `e6c549d` |
| S-4 | 48h concern answered: max loss `C_p + H_p + μ·C_p`, independent of `T_stale` | D-3 + hard cap | D-3 REFUTED as stated — must be re-derived once D-3 is restated (8.5.5 ledger §5) | CONDITIONAL PASS | S6 | `7275456` |
| S-5 | Heartbeat freshness: `observedBlockNumber` ≤ 10 blocks old; only `MONITOR_ROLE` | AccessControl + recency check; mirror pinned | Unshipped; mirror caller/atomicity unspecified (S1-N4, S3-N10) | CONDITIONAL PASS | RA | `e6c549d` |
| S-6 | Self-healing: fresh heartbeat clears the halt with no timelock | State machine | Unshipped | CONDITIONAL PASS | RA | `e6c549d` |
| S-7 | T6 (monitor key compromise defeats the switch) | Stated assumption | NO defence claimed on-chain; mitigations operational | NOT PROVEN by design | RA | `e6c549d` |
| S-8 | T7 (censorship of heartbeats out of scope) | Stated assumption | Out of scope by design | NOT PROVEN by design | RA | `e6c549d` |
| S-9 | Heartbeat proves evaluation | — | REFUTED: proves key liveness + recent chain read ONLY; evaluation cadence is an off-chain duty | REFUTED | RA | `e6c549d` |
| S-10 | `evaluateAndTrip` gas: ~128k at `W_p`=3600, ~3M at `W_p`=86400 | Test 21B | ESTIMATED, not measured | NOT PROVEN | RA | `e6c549d` |

### 4.3 P0-3 — B-CONFIGURE v2 (C-1–C-12)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| C-1 | `WORST_p = maxSpendPerTx` (five-term sum deleted; proven from validation check 8) | `maxSpendPerTx ≠ 0` | `GasPassPaymaster.sol:1618-1619` — but the check is `!= 0`-gated; at 0 there is no bound. Qualified claim PROVEN as C-1q (Annex B). | **REFUTED as stated** | S6 | `7275456` |
| C-2 | Funding requires `maxSpendPerTx > 0` | Funding gate | No enforcement anywhere in shipped code; gate specified (schema doc §10 FG-1) | CONDITIONAL PASS | RA/S6 | `7275456` |
| C-3 | `W′_p` formula: `W′_p = WORST_p + ADDON_GAS × feeCeiling_p` (ADDON_GAS = 90,600) | `feeCeiling_p` storage exists | No field exists (grep zero hits); funding gate cannot read it. Unsatisfiable as specified. | NOT PROVEN | S6 | `7275456` |
| C-4 | `H_p` / `C_p` / `T_p` derivations: `H_p = (10U_p+1)·W′_p`; `C_p = D0 − H_p`; `T_p = ⌊4C_p/(5W_p)⌋` | Inputs exist | Arithmetic verified (R1 `(10·3+1) × 1,310,600 = 0.0406286 ether` ✓) — given inputs that include nonexistent `U_p`. Arithmetic PROVEN; applicability NOT PROVEN. Re-anchored in schema doc §7. | PROVEN (arithmetic, given the inputs) | RA/S6 | `7275456` |
| C-5 | Degenerate floor: `C_p ≥ W′_p` (wei-denominated) | Funding gate | Gate unshipped; rule specified (schema doc §10 FG-6) | CONDITIONAL PASS | RA | `e6c549d` |
| C-6 | Funding gate: env cap == `C_p` and env threshold == `T_p`, else funding reverts | Funding function + `D_ref` snapshot + `feeCeiling_p` storage | `D_ref` has no specified writer for top-ups; `feeCeiling_p` has no storage. Unsatisfiable as specified. | NOT PROVEN | S6 | `7275456` |
| C-7 | Env vars required: no warn-and-continue; missing env vars revert the Configure script | Script behaviour (N-CFG-1–9) | Script behaviour specified, not built | CONDITIONAL PASS | RA | `e6c549d` |
| C-8 | B-CAP-RESERVE (a)–(d): simple cap form valid only if (a) complete decrement set, (b) reserve-time cap admission check, (c) D-1 exact form, (d) own-`w_i` double-count resolution | All four sub-proofs | (a) is FALSE as specified (omits `releaseAll` and the `recordSpend`-failure increment); (b)–(d) unproven, not disproven | NOT PROVEN | S6 | `7275456` |
| C-9 | Reset semantics: first reset (`D_ref==0`) still requires `R_p==0`; later resets pause → wait `R_p==0` → resetCap → unpause; Y-4 reset forgives `SHORT_p` monitor-visibly | State machine + events | Specified; depends on closer 2 (adopt §2.3 semantics verbatim) | CONDITIONAL PASS | RA | `e6c549d` |
| C-10 | Ownership transfer T1–T5: accept by timelock; frozen while funded; `renounceOwnership` frozen while funded | P-FREEZE-B freeze; timelock exists | Freeze unshipped; timelock does not exist (grep zero hits) | CONDITIONAL PASS | RA | `e6c549d` |
| C-11 | Setter bounds Y-10: cap/threshold/window non-zero; 600 ≤ W ≤ 86400; W % 60 == 0 | Setter validation | Bounds are new-code conditions, not shipped (`windowSeconds` unbounded — fuzz F10, 1,000 runs); do not cover `maxSpendPerTx` lowering to 0 (S3-N6) | CONDITIONAL PASS | RA/S6 | `7275456` |
| C-12 | Test vectors: 9 positive + 27 negative (P-VEC-0–9, N-FUND-1–12, N-CFG-1–9, N-SET-1–5, N-RST-1–3, N-OVF-1–2, N-FEE-1–3, N-U-1–2, N-DRACE-1–2) | Vectors as specification | Vectors specified in the S2 draft §9; no test code exists. CORRECTED vector set specified in schema doc §12 (N-FEE/N-U deleted, N-DIR/N-MULTI added). | SPECIFIED | RA/S6 | `7275456` |

### 4.4 P0-4 — P-FREEZE-B v2 (FZ-1–FZ-8)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| FZ-1 | "15" disproved (8.5.3 "15 setters" does not reproduce under any reading) | Count | 13 real + 1 incoherent + 1 phantom (`setRequiresReservation`, zero hits) | PROVEN | RA | `e6c549d` |
| FZ-2 | True count: 105 externally callable (103 strictly state-mutating: 79 implemented + 24 inherited OZ) | Grep method | 103 mutating REPRODUCES exactly (79+24; ABI confirms 103 mutating). The "105 externally callable" headline is FALSE under every method: grep 103, implemented 151, S2's method 197, ABI 242 (§5.1). 103-count PROVEN as FZ-2a (Annex B). | **REFUTED as stated** (headline); count PROVEN (FZ-2a) | S6 | `7275456` |
| FZ-3 | Freeze key: `D_p > 0 OR R_p > 0` (replacing `E_p > 0`) with read chains + new state | New state ships; `fundedPolicyCount` maintainable | Unimplementable as specified (S2-N14 — see §3). Key idea right; read chains cannot be written as specified. | NOT PROVEN | S6 | `7275456` |
| FZ-4 | `updatePolicy` field gate: exhaustive per-field table; gas-cap raises, sponsor/paymaster/entitlement re-pointing, target additions, `requiresReservation` true→false forbidden while funded; tightening permitted | Field-gate table + F-UPD-1–6 | 8.5.4 table NOT exhaustive (S2-N7) and direction-wrong for `maxSpendPerTx → 0` (S2-N17). CORRECTED complete table specified in schema doc §6. | SPECIFIED | S6 | `7275456` |
| FZ-5 | `defender.setRegistry` FROZEN while funded (two blast radii: global-total read + caller gate) | Freeze ships | `SelfDefendingController.sol:630`; falsification test F-DEF-REG-1 specified, not built | CONDITIONAL PASS | RA | `e6c549d` |
| FZ-6 | Value-out V-1–V-7: every value-out path enumerated (incl. `withdrawStake`/`withdrawNative` custody + timelock-drain; separate timelock-only `drainToSponsor()`; M7 enforcement site named) | SETTER_INVENTORY.md §6 | Enumeration specified; V-4/V-5/V-6 (`withdrawEscrow`/`creditEscrowFromFloat`/`drainToSponsor`) do not exist in `contracts/` (zero hits) | CONDITIONAL PASS | RA | `e6c549d` |
| FZ-7 | Freeze checks exist: every §7 test currently FAILS against shipped contracts | Test run against HEAD | PROVEN as a negative (grep `FROZEN` in `contracts/` = zero hits; `setRegistry` `:818` and `withdrawFromEntryPoint` `:974` carry no freeze check) | PROVEN | RA | `e6c549d` |
| FZ-8 | New state: immutable `policyId` on defender/stream, `totalLiveReservations`, `liveCountByStream`, NFT registry pointer, `fundedPolicyCount` | Design specification | No code exists | SPECIFIED | RA | `e6c549d` |

### 4.5 P0-5 — GATE-HOT (W-1–W-12)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| W-1 | Gate (0): `F_p − R_p ≥ H_p` before any value-out move | Live reads; one consistent `E_p` | Algebra PROVEN given the formulas — as ALGEBRA ONLY; the system claim inherits S3-N1 (`E_p` defined twice incompatibly). | PROVEN (algebra only) | RA | `e6c549d` |
| W-2 | Gate (1): `amount ≤ F_p − R_p − H_p` preserves `F′_p − R_p ≥ H_p` | Gate (0) | Direct from (1); same S3-N1 caveat | PROVEN (algebra only) | RA | `e6c549d` |
| W-3 | Gate (2): `amount ≤ E_p − R_p` AND `amount ≤ D_p − R_p − H_p` | `E_p` exists with stated semantics | Direct from (2); same S3-N1 caveat; gate (2) unexecutable under B-SLIM (`E_p ≡ 0`, S2-N11) | PROVEN (algebra only) | RA | `e6c549d` |
| W-4 | One floor: single floor `H_p` suffices; `H_MIN` gate discarded (BX-12/Y-2 resolved) | Argument | Below-target credit never useful and breaks the T-16 bound | PROVEN (argument) | RA | `e6c549d` |
| W-5 | Old gate false: 8.5.3 gate `min(F−R, D−R−H)` admits a float-to-zero move | Counterexample | D=0.1, E=0.05, R=0, H=0.0405: old admits 0.05, new admits 0.0095 ✓ | PROVEN | RA | `e6c549d` |
| W-6 | I-W1–I-W8: all eight invariants preserved by every value-out move | Gates ship | "PROVEN (algebra, given the gates ship)" — explicitly conditional; also I-W1 overbroad (settlement charges are value-out moves the gate does not gate) and I-W6 false under B-SLIM (S2-N11) | CONDITIONAL PASS | S6 | `7275456` |
| W-7 | Custody (I-W5): every value-out recipient is `sponsor(p)` derived live; NO `to` parameter exists | Signature change (remove `to`) | Change required; shipped signatures take arbitrary `to` (`:974`, `:1013`, `:1020`) | CONDITIONAL PASS | RA | `e6c549d` |
| W-8 | Bypass proof B-1–B-18: no sequence of calls can bypass the gate | Companion gates ship | "PROVEN (given the companion gates — see W-9)"; W-9 is CONDITIONAL and states B-8/B-9/B-10/B-14 survive if any companion gate does not ship. Also the pause-drain (§6.1 of 8.5.5 S3) bypasses GATE-HOT custody entirely (charges, not withdrawals). | CONDITIONAL PASS | S6 | `7275456` |
| W-9 | Companion gates: `updatePolicy` D==0 gates, ownership freeze, validation-time wiring checks all ship | P-FREEZE-B + B-FUND v2 §5.3 | Correctly stated as a dependency | CONDITIONAL PASS | RA | `e6c549d` |
| W-10 | Y-5 single-release: reverted `postOp` releases NOTHING in its tx; later markFailed/release/releaseExpired releases FULL `reservedAmount` exactly once | Falsification test F-9; off-chain reserver acts | First half PROVEN by EntryPoint rollback semantics; second half depends on an off-chain reserver acting — not satisfiable on-chain alone | CONDITIONAL PASS | RA | `e6c549d` |
| W-11 | Drain procedure: `drainToSponsor()` preconditions strictly stronger than GATE-HOT | Precondition comparison | Argument holds as a comparison of specified preconditions; `drainToSponsor()` does not exist; "atomic `E_p := 0`" interaction with derived `SHORT_obs` unspecified (S3-N2) | PROVEN (argument, with caveat) | RA | `e6c549d` |
| W-12 | Composition: chaining two gated moves cannot exceed what either gate allows | Gate algebra | Algebra holds given both gates; inherits S3-N1 | PROVEN (algebra only) | RA | `e6c549d` |

### 4.6 P0-6 — B-FUND v2 (U-1–U-8)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| U-1 | Rejection impossible: no paymaster-side code can prevent a direct `depositTo` | Canonical EntryPoint | `StakeManager.sol:63` permissionless; `:42-44` `receive()` forwards | PROVEN | RA | `e6c549d` |
| U-2 | Quarantine impossible: a direct deposit cannot be held in a separate bucket | EntryPoint design | Single-uint deposit, no callback, no sender tag (`StakeManager.sol:63-66`) | PROVEN | RA | `e6c549d` |
| U-3 | Detect: monitor alerts on `Deposited` events not from the funding flow | Off-chain monitor built/run | Off-chain-dependent; cannot carry a PASS-class status for the on-chain invariant. Sub-threshold deposits have no recording mechanism (S2-N15). | NOT PROVEN (as an on-chain property) | S6 | `7275456` |
| U-4 | Reconcile: guardian pause above dust (`H_p`/100) → timelock `rebaselineDeposit()` after `R_p==0` → unpause | `rebaselineDeposit()` semantics; `R_p==0` reachable | Procedure undefined (S2-N13: rebaseline launders surplus, 8.5.5 §6.5); reconcile blockable forever via chained self-reservations (S2-N15). CONDITIONAL only as mitigation. | NOT PROVEN (as enforcement) | S6 | `7275456` |
| U-5 | Masking bound: masking bounded 1:1 (self-funded); worst case degrades to deposit exhaustion | Custody ships (S-2) | Cost bound holds as deposit-balance arithmetic; "economically inert" NOT PROVEN (bundler-beneficiary recovery, S2-N12 — attacker-as-bundler recovers part of reverted-`postOp` charges). The sponsor's-loss bound is PROVEN separately (U-7g, §7.3). | CONDITIONAL PASS (as a bound); REFUTED as closure | RA/A5 | `7275456` |
| U-6 | B-FUND as sponsoring property: no miswired unit can SPEND (validation-time fail-closed checks) | Checks ship (F-8) | 1 of 4 checks exists (allowlist); defender-zero does not revert; no timelock; no escrow ledger (S2-N9). F-8 specified, not built. | CONDITIONAL PASS | RA | `e6c549d` |
| U-7 | Full closure | Count-based detector or §7 treatment | Closer (a) REFUTED as specified (U-7a); full closure within the current architecture REFUTED (U-7b); §7 treatment SPECIFIED, not built (U-7h) | NOT PROVEN | RA/A5 | `7275456` |
| U-8 | Reverted ops vs attacker quota (whether reverted ops consume attacker quota) | Decision | Open question, undecided | NOT PROVEN | RA | `e6c549d` |

### 4.7 P0-7 — Theorem B-2′ (B2-1–B2-10)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| B2-1 | Clause (a): isolation holds vs A1/A2/A3 except via enumerated §4 channels | Channel enumeration complete | Enumeration REFUTED (B2-9); tests T-B2-1 specified, not built | CONDITIONAL PASS | RA | `e6c549d` |
| B2-2 | Clause (b): NO claim vs A4 (shared-code faults) | Stated exclusion | Honest exclusion, correctly labelled | PROVEN (as an exclusion) | RA | `e6c549d` |
| B2-3 | Clause (c): NO control isolation vs A5; weakened funds-flow claims C-F1/C-F2 | P0-5 §5.1 companion gates | C-F1/C-F2 conditional on unshipped gates; pause-drain bypasses custody (8.5.5 §6.1) | CONDITIONAL PASS | RA/A5 | `7275456` |
| B2-4 | Clause (d): solvency isolated vs A6; liveness NOT (correlated halt) | T-B2-4 | First half demonstrated; second half tests OLD B-STALE semantics (must be updated to v2); solvency vs A6 overstated (clause (d) should read CONDITIONAL — re-audit §11.2(d)) | CONDITIONAL PASS | RA | `e6c549d` |
| B2-5 | No shared stake pool: each paymaster stakes independently | Code inspection | No contract holds stake for multiple policies; stake per-paymaster via EntryPoint `deposits[msg.sender]` (`StakeManager.sol:73-127`) | PROVEN | RA | `e6c549d` |
| B2-6 | Clause (b) for stake (shipped): isolation FAILS for stake (missing custody/gate on `withdrawStake`) | Pre-fix FAIL demonstration (T-B2-3) | `withdrawStake` (`GasPassPaymaster.sol:1013-1018`) takes arbitrary `to`, ungated, no `nonReentrant` | PROVEN (as a negative about shipped code) | RA | `e6c549d` |
| B2-7 | CH-1: registry global total — CONDITIONAL on the M-A rewire | M-A rewire (branch chosen) | Rewire site unnamed; branch undecided (retire the global read vs restate B-SETTLED). Not satisfiable as specified. | NOT PROVEN | S6 | `7275456` |
| B2-8 | CH-3 / CH-7: NFT re-binding / stream `setRegistry` — CONDITIONAL on the freeze | Freeze ships | REFUTED as stated (8.5.7 correction): CH-3 DELETED as vacuous — T-N5b 4/4 PASS proves `setTokenPolicy` is a no-op on-chain (`f776954`); the combined "CONDITIONAL on the freeze" claim is false as stated. CH-7 alone carries forward as CONDITIONAL in Annex B row B2-8b. | REFUTED | RA | `f776954` |
| B2-9 | Enumeration completeness: CH-1–CH-11 is complete | Independent re-enumeration | REFUTED: CH-12–CH-25 (re-audit) + N1–N6, N8, N15 (8.5.5) exhibited | REFUTED | RA/A5 | `7275456` |
| B2-10 | Acknowledged channels CH-2/CH-4/CH-8/CH-10/CH-11 with bounds | Bounds quantified | Mixed: CH-11 bound verified; CH-8 bound unquantified; CH-10 assumes `maxSpendPerTx ≠ 0` (S3-N6) | CONDITIONAL PASS | RA | `e6c549d` |

### 4.8 Gas (G-1–G-15)

| ID | Obligation | Dependency | Evidence | Status | Reviewer | Last verified |
|---|---|---|---|---|---|---|
| G-1 | 19B harness reproduces (11/11) | `forge test --match-contract "^G8Test19B$" -vv` | Re-executed by re-audit S1, values exact | PROVEN | RA | `e6c549d` |
| G-2 | Real split reverted (431,206 frame) | `test_real_split_reverted` | Reproduced; postOp try frame 431,206 in fresh `-vvvv` trace | PROVEN | RA | `e6c549d` |
| G-3 | GasProfiles baseline exact (263,370 / 590,104 / 565,984 / 477,488) | `GasProfilesPhase84Test -vv` | 13 passed, values exact | PROVEN | RA | `e6c549d` |
| G-4 | OVH < 28,200 and ≤ 6,000 | Computed from reproduced values | OVH 696–1,101 | PROVEN | RA | `e6c549d` |
| G-5 | FRAME ≤ 5,000 | Fresh `-vvvv` traces | FRAME 6,545–6,644 | REFUTED (as a bound) | RA | `e6c549d` |
| G-6 | Binding postOp = 612,104 / 624,104 | Measurement | REFUTED as measurements (true 441,556–465,906); valid as conservative bounds | REFUTED (as measurements) | RA | `e6c549d` |
| G-7 | 700k floor clears ≥10% | GAS_METHODOLOGY §6 | Headroom 32.7–36.2% (frame) / 10.74% (delta worst) — every basis | PROVEN | RA | `e6c549d` |
| G-8 | 650k floor clears ≥10% | Frame basis vs design basis | PROVEN on frame basis (27.6–31.3%); NOT RECOMMENDED (shipping binary unmeasured); 8.5.5: CONDITIONAL (passes true-frame, fails design basis) | CONDITIONAL PASS | RA/A5 | `7275456` |
| G-9 | D-7b / C-4 reproduced (500k callGas → `MaxSpendPerTxExceeded`; 100k validates, A=725,345) | `test_19b_d7b_cap` | PASS this session | PROVEN | RA | `e6c549d` |
| G-10 | PostOp-revert charge reachable | A reachable trigger exists | NOT PROVEN (deposit delta 0 in the design's attempt; same item as D-12/O-E1 — two rows, one item) | NOT PROVEN | RA | `e6c549d` |
| G-11 | Validation floor 300k clears ≥10% | Test 16B must measure | B-LEDGER ≈ 268,977 (ESTIMATED, margin ~1k); B-SLIM ≈ 262,577 (ESTIMATED); fallback 310k + cascade specified | CONDITIONAL PASS | RA | `e6c549d` |
| G-12 | First escrow debit figures: three-counter 27,700–34,700; single-balance 10,350–13,100 | Debit probe RAW deltas | Three-counter PROVEN (reproduced exactly); design's single-balance 22,000 REFUTED | PROVEN (three-counter); single-balance 22,000 REFUTED | RA | `e6c549d` |
| G-13 | `W′` / `H_p` recompute: `W′` → 1,310,600; `H_p` → 0.04063 | GAS_METHODOLOGY §3 | Recompute done | PROVEN | RA | `e6c549d` |
| G-14 | Penalty identity closes from frames: `F_preamble` 1,257–1,261; closure 0 on all 7 variants | GAS_METHODOLOGY §4 | G ≈ 54,000 RESOLVED | PROVEN | RA | `e6c549d` |
| G-15 | G-8-B tests 14B–18B, 20B–22B exist with acceptance criteria | Criteria specified (GAS_METHODOLOGY §10) | Tests NOT BUILT (out of scope for 19B re-measurement) | SPECIFIED (not built) | RA | `e6c549d` |

**Baseline-89 counts (recomputed from the tables above):** PROVEN 29, CONDITIONAL PASS 33,
NOT PROVEN 15, REFUTED 8, SPECIFIED 4. Sum 89. ✓ (Per-family: D 4/7/2/1/0; S 1/5/3/1/0;
C 1/6/3/1/1; FZ 2/2/1/1/2; W 7/5/0/0/0; U 2/2/4/0/0; B2 3/4/1/2/0; G 9/2/1/2/1.)

## 5. The 8.5.4 counts, the re-audit recount, and the 8.5.5 counts — full discrepancy account

| Discrepancy | Explanation | Resolution in this ledger |
|---|---|---|
| 8.5.4 claimed 81 obligations; tables contain 89 rows | The 8.5.4 summary undercounted its own tables by 8 (no counting rule stated; dual-status rows unhandled). | Baseline is 89 rows (§4). The "81" figure is retired; it matches neither the tables nor any counting rule. |
| 8.5.4 class counts sum to 78 (30+34+7+4+3), not 81 | Arithmetic error in the summary itself. | Counts recomputed from the tables (§4): 29/33/15/8/4 (after the 8.5.7 B2-8 correction). |
| Re-audit recount 38/36/9/3/3 vs 8.5.6 baseline 29/33/15/8/4 | §3 relabellings (7 PROVEN out, 9 CONDITIONAL out — the 8 above + B2-8 → REFUTED as stated, 8.5.7 correction — G-8 PROVEN→CONDITIONAL, B2-9 NOT PROVEN→REFUTED). | Every move listed in §3 with reason and evidence. |
| 8.5.5 stated net 39/36/9/7/8 sums to 99 | 8.5.5 counted baseline rows AND new items in the same per-class numbers without stating a new row total. | Separated: baseline 29/33/15/8/4 (§4, after the 8.5.7 B2-8 correction); extended 32/34/20/14/28 + 2 DISCHARGED, 130 rows (§6–§7). |
| 8.5.5 master table is 85 rows, not 89 (script recount 16+14+30+15+10) | The 8.5.5 ledger never maps the re-audit's 89 rows to its reorganised master table; C/W/FZ/B2 detail is collapsed (8.5.7 PROOF_LEDGER_UPDATE §1.3). | Do NOT quote the 39/36/9/7/8 headline. Updated 87-row ledger (85 master + A-1/A-2) is still 2 short of the claimed 89, shortfall unexplained. Closer 9 PARTIALLY DONE. |
| 8.5.5 "NOT PROVEN 9" vs this ledger's 15 | 8.5.5 adopted the re-audit's 9 and did not apply the closer-9 relabellings (U-3/U-4, C-3/C-6, C-8, B2-7, FZ-3) — its §3.4 lists them as "per closer 9" but leaves the 8.5.4 tables unrewritten. | Applied here (§3). The 8.5.5 ledger's own §3.2 already relabelled U-3/U-4 as NOT PROVEN as on-chain properties — adopted. |
| "Three unproven items" (VERDICT §1) vs 15 NOT PROVEN rows | VERDICT §1 framing omits D-6 and S-10 (and the relabelled rows). | The framing is retired. The stop condition triggers on ANY NOT PROVEN/REFUTED row, not on a count of three. |
| FZ-2 "105" vs 103 / 151 / 197 / 242 | Four methods, four numbers (§5.1). The headline is false under all of them. | §5.1 gives the method-by-method decomposition; the ledger row is REFUTED as stated with FZ-2a (103) PROVEN. |

### 5.1 The "externally callable" count, by method (FZ-2 decomposition)

Verified this phase (Foundry 1.10.1, HEAD `7275456`; ABI from compiled artifacts;
source scan with a paren-balanced parser over the 7 unit contracts):

| Method | Count | What it counts | Verdict |
|---|---|---|---|
| 8.5.4 §1.2 greps | 103 | Implemented `external`/`public` functions with bodies, mutating only | Reproduces the MUTATING total, not "externally callable" |
| Implemented functions with bodies | **151** | All implemented `external`/`public` functions: 79 mutating + 72 view/pure (paymaster 25, defender 29, reservation 20, stream 12, registry 35, trust 15, NFT 15) | PROVEN (this phase, independent scan) |
| S2's method (re-audit §9.1) | **197** | 151 implemented + 46 inherited OZ functions (excluding public-variable getters) | PROVEN (re-audit; adopted) |
| Compiled ABI (`forge inspect <C> abi --json`) | **242** | All externally-callable entries: 151 implemented + 91 inherited OZ functions and public state-variable getters (e.g. `registry`, `defender`, `globalSpendCap`, `allowedPolicies`, `streamOf`, `settled`, `currentDay`, `tokenPolicy`) | PROVEN (this phase, ABI-measured) |
| 8.5.4 headline | 105 | 103 + 2 manual adjustment, not produced by the stated reproducible method | **REFUTED** |

Mutating total by ABI: 21+18+14+11+16+8+15 = **103** (79 implemented + 24 inherited:
Ownable2Step 3×3=9, AccessControl 3×4=12, ERC1155 3×1=3) — the ABI confirms the 103
exactly. `receive()` (`GasPassPaymaster.sol:815`) is an additional externally-callable
state-mutating entry point excluded by the inventory's method; it is recorded here, not
counted in any headline. The S2-vs-ABI gap (197 vs 242) is the 45 public-variable getters
plus interface-declared entries S2's grep method does not count — a method difference,
not a disagreement: both refute 105.

## 6. Annex A — rows added by 8.5.5 (statuses as in 8.5.5 except the 8.5.7 corrections
noted inline: N-B29-1/2 DISCHARGED; N-U7-1…7 expanded into seven rows so the extended
counts reproduce row-for-row)

| ID | Obligation | Status | Evidence / 8.5.6 note |
|---|---|---|---|
| D-12a | B-DRAIN v2 halt engages after the trigger | NOT PROVEN | No B code exists; S1-N2 (stored `SHORT_p` unwritable, `resetCap()` cannot clear). Unchanged. |
| D-12b | B-DRAIN v2 redesign (§9b) engages | SPECIFIED | Disposable prototype tests 10–11 prove the REDESIGN engages, not the delivered design. Unchanged. |
| U-7a | Count-based (unmaskable) detector — 8.5.4 closer (a) | REFUTED as specified | No spec exists; BX-15 is a reservation-cap decrement set; `Deposited` carries no sender/amount; EVM code cannot read events. (8.5.5 U7 §5.) |
| U-7b | Shared deposit does not double-count (`F_p + F_q ≤ real`) | REFUTED | Test 8: `F_p + F_q = 20 ether` vs 10 real. |
| U-7c | Direct deposit does not inflate GATE-HOT allowance | REFUTED | Test 5: 9.95937 → 10.95937 ether, attributable float −0.95937. |
| U-7d | Dust-splitting evades per-event rule | REFUTED (as a rule) | Test 6: 25 × 0.0004 ether evades. |
| U-7e | "Masker cannot recover X" | REFUTED | Test 7: arbitrary `to` in `withdrawFromEntryPoint`. |
| U-7f | `rebaselineDeposit()` semantics defined | NOT PROVEN | Spec gap; as specified it launders surplus. (8.5.5 U7 §6.5.) |
| U-7g | Masking bound (gross ≤ ~0.0603 ether at R1, net ≤ H) | PROVEN | U7 §7.3, test 9: interleave bound 59,088,361,804,104,706 wei ≈ 0.0591 ether. The one new PROVEN bound of 8.5.5. NOTE: D-4's margin (0.00403 ether) must be re-derived against it (ledger §5 of 8.5.5). |
| U-7h | Enforceable treatment (§7: two-sided check + `min` gate + 1:1 or B-PM) | SPECIFIED | Not built, not measured. (8.5.5 U7 §7.) |
| U-7i | `F_p ≥ 0` (deposit-side solvency per policy) | NOT PROVEN | No on-chain enforcement demonstrated in shipped code (no `F_p` ledger exists); holds only under the specified treatment. |
| U-7j | `F_p − R_p ≥ H_p` | NOT PROVEN | Same as U-7i; depends on the unshipped funding gate. |
| U-7k | Cross-policy accounting consistency | REFUTED | Test 8 double-count. |
| B-2″ | Theorem B-2″ (restated) | SPECIFIED | Restated against the actual inventory; (1) NOT PROVEN (N3/N5/N6 FAIL), (2) NO CLAIM, (3) PASS for money / NOT PROVEN for reentrancy, (4) solvency PASS / liveness FAIL by design, (5) NO CLAIM vs protocol faults / PASS for keying. (8.5.5 CHANNEL §3.) |
| N-OE1-1 | A1-reachable real-`handleOps` `postOp`-revert trigger, or closer (b) taken in writing | SPECIFIED | Owner decision, not a test (architecture doc §10). |
| N-OE1-2 | B-DRAIN v2 §9b redesign implemented as specified and proven to engage in the real EntryPoint path | SPECIFIED | Prototype-only (tests 10–11). |
| N-U7-1 | Falsification test F-U7-1 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-2 | Falsification test F-U7-2 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-3 | Falsification test F-U7-3 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-4 | Falsification test F-U7-4 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-5 | Falsification test F-U7-5 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-6 | Falsification test F-U7-6 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-U7-7 | Falsification test F-U7-7 built and run | SPECIFIED | Not built. (8.5.5 U7 §8; REGRESSION §4.) |
| N-B29-1 | T-N10 (`withdrawStake` reentrancy) run | DISCHARGED | T-N10 run 6/6 PASS (8.5.7, `f776954`, `phase-8.5.7/T_N10_EVIDENCE.md`); exploitability REFUTED — canonical EntryPoint zeroes stake before transfer, `onlyOwner` blocks non-owner re-entry. Corroborated this phase by S2's own TN10 run (3 tests, `/tmp/s856-s2/tests/TN10.t.sol`). Guard-missing hygiene item remains (see N10). |
| N-B29-2 | T-N5b (`setTokenPolicy` is a no-op on-chain) run | DISCHARGED | T-N5b run 4/4 PASS (8.5.7, `f776954`, `phase-8.5.7/T_N5B_EVIDENCE.md`); no-op PROVEN BY EXECUTION, CH-3 DELETED as vacuous. Corroborated this phase by S2's own T-N5b execution. |
| N-B29-3 | T-N1 (per-policy deployment test) run | SPECIFIED | Requires a deployment procedure first (architecture doc §5 specifies it; not deployment-tested). |
| N-B29-4 | Reserver per-policy scoping (N3) designed + proven | SPECIFIED | Architecture doc §9 specifies per-policy scoping; not built. |
| N-B29-5 | Entitlement-token pointer (N5) frozen or split per policy | SPECIFIED | Architecture doc §9 specifies a per-policy pointer; not built. |
| N-B29-6 | NFT pause (N6) scoped per token or NFT split | SPECIFIED | Architecture doc §9 specifies per-token pause; not built. |
| N-B29-7 | Per-policy deployment procedure written + deployment-tested (N1/N2 closures) | SPECIFIED | Procedure specified (architecture doc §5); deployment test not run. |
| N-B29-8 | CH-12–CH-25 closed or acknowledged (closer 5) | SPECIFIED | Annex C carries the union inventory; closure requires a revised CH table + independent re-enumeration. |
| N-B29-9 | ≈40 missing 8.5.3-B transitions added to the transition table (closer 5) | SPECIFIED | Still missing. |
| N-GAS-1 | 14B–22B measurement program on the shipping binary (closer 11) | SPECIFIED | Not executed (O-E2). |
| N-CFG-1 | B-CONFIGURE rewrite against the actual struct (closer 7) | SPECIFIED | **Rewrite DELIVERED and verified** (`PHASE_8_5_6_CONFIG_SCHEMA.md`; 45 executed tests). The obligation as a *specification* is satisfied; implementation is not authorised and not built. Closer 7's remainders (deployment test, O-F2 re-derivation) stay open. |

## 7. Annex B — rows added by 8.5.6 (this phase)

| ID | Obligation | Status | Evidence |
|---|---|---|---|
| C-1q | `WORST_p = maxSpendPerTx` GIVEN `maxSpendPerTx ≠ 0` (qualified restatement of C-1) | PROVEN | Check 8 (`GasPassPaymaster.sol:1618-1619`) enforces the bound when the cap is nonzero. S856: `test_check8_nonzeroCapRevertsAboveCap` (2-ether op reverts on a 1-ether cap), `test_check8_nonzeroCapPassesBelowCap`. |
| FZ-2a | Strictly state-mutating count is 103 (79 implemented + 24 inherited OZ) | PROVEN | Independent source scan this phase (per-contract: 18/15/11/8/13/5/9 = 79); compiled ABI mutating total 103. |
| N-CFG-2 | Per-policy deployment procedure (design) exists and is followed | SPECIFIED | Architecture doc §5 specifies the procedure (deploy + wire + fund + verify steps, key roles, failure modes). Not deployment-tested (T-N1). |
| N-CFG-3 | O-F2 ledger shape decided (one `E_p` definition; escrow reading deleted) | NOT PROVEN | Architecture doc §3 decides the shape (SPECIFIED as a decision); the re-derivation of D-1/GATE-HOT from it is a proof task for the re-audit, not claimed here. Owner decision (architecture doc §10). |
| N-CFG-4 | Stake/native gate contradictions resolved (S2-N3/S2-N4) | SPECIFIED | Architecture doc §9: stake = timelock-only drain + `nonReentrant` (T-N10 ran 6/6 in 8.5.7 — exploitability REFUTED, but the guard itself remains a specified hygiene fix); native = custody + balance (`amount ≤ B_p`); the "(0)+(1) on adjusted float" forms are deleted as undefined. |
| N-CFG-5 | `maxSpendPerTx → 0` floor in the field gate (closer 6 fix) | SPECIFIED | Schema doc §6.1 + §10 FG-7: non-zero floor + `D_p == 0` requirement. Demonstrated live (S856 `test_s3n6_…`); fix specified, not built. |
| B2-8b | CH-7 alone: stream `setRegistry` (auto-authorise) — CONDITIONAL on P-FREEZE-B | CONDITIONAL PASS | Split from baseline row B2-8 (8.5.7 correction): CH-3 DELETED as vacuous, so the combined B2-8 row was REFUTED as stated; CH-7's CONDITIONAL status is preserved here. Freeze specified, not built. |

## 8. Annex C — channel inventory (NOT proof obligations; carried for B2-9)

The obligation covering these is B2-9 (REFUTED) + N-B29-8 (SPECIFIED). Channels are listed
here so the ledger states what "complete" would have to cover; they are NOT counted in §2.

| Group | Channels | Status summary | Source |
|---|---|---|---|
| CH-1–CH-11 | Registry global total; rollover; NFT re-binding; NFT transfer; EntryPoint keying; EntryPoint shared code; stream `setRegistry`; one-bundle delay; roles; gas price; `checkpointStream` | 8 correct as stated; CH-8 understated (rejection + re-bundle, not one-bundle delay); CH-3 DELETED as vacuous (T-N5b 4/4 PASS, 8.5.7); CH-1(B)/CH-7 CONDITIONAL on unshipped mechanisms | 8.5.4 §4; 8.5.5 CHANNEL §2.2; 8.5.7 T_N5B_EVIDENCE.md |
| CH-12–CH-25 | Paymaster native store; stake lifecycle; recordSpend-failure undercount; settle-failure in `postOp`; low-prefund charges; shared reserver; NFT mint/expiry/transferability; three rollover functions; registry global-total write; `_compensate`/nonce; nonexistent timelock; deployer-retained admin; dormant TrustRegistry; direct `spendFromStream` by non-paymaster spenders | 14 channels outside CH-1–CH-11; CH-12/14/15/16/17/20 money- or admission-relevant | REAUDIT §10 |
| N1–N15 | Shared deposit; shared defender breaker; shared reserver; stream global spender set; global entitlement-token swap; NFT global pause; paymaster pointer re-pointing; `postOp` failure-swallow; shared clock; `withdrawStake` reentrancy; ERC-1155 callback; bundle atomicity; native balance inflow; off-chain shared actors; direct `depositTo` inflow | N3/N5/N6 FAIL under B itself; N1/N2 FAIL under S, CLOSED-BY-ASSUMPTION under B (no deployment procedure); N10 exploitability REFUTED (T-N10 6/6 PASS, 8.5.7) — guard-missing PROVEN as a hygiene deviation; N4 latent FAIL; N8 FAIL as interaction / CONDITIONAL on M-A rewire | 8.5.5 CHANNEL §2.3; 8.5.7 T_N10_EVIDENCE.md |
| B-2″ clauses | (1) NOT PROVEN; (2) NO CLAIM; (3) PASS money / PASS for the `withdrawStake` reentrancy deviation (T-N10 6/6, 8.5.7) / NOT PROVEN for remaining reentrancy; (4) solvency PASS / liveness FAIL by design; (5) NO CLAIM vs protocol / PASS keying | Restated, not proven | 8.5.5 CHANNEL §3; 8.5.7 CHANNEL_INVENTORY_UPDATE.md |

**The union to close (closer 5):** CH-1–CH-11 (corrected) + CH-12–CH-25 + N1–N15, followed
by an INDEPENDENT re-enumeration (a third party, not the author of the revision) finding
no further channel. Until then no completeness claim may be made.

## 9. Annex D — dual-status rows (counted once, under the leading token)

| ID | Leading (counted) | Second status | Rule applied |
|---|---|---|---|
| D-10 | PROVEN (formula) | CONDITIONAL PASS (coefficients `CALL_OVERHEAD` ≈ 1,000 ± 500, `EP_OVERHEAD` ≤ 5,000 ESTIMATED; 15B/16B must measure) | Counted PROVEN (leading token, re-audit method). The coefficients are the honest gap. |
| G-8 | CONDITIONAL PASS | NOT RECOMMENDED (shipping binary unmeasured) | Counted CONDITIONAL (8.5.5 reclassification adopted). |
| G-12 | PROVEN (three-counter) | REFUTED (single-balance 22,000) | Counted PROVEN (leading token). The refuted sub-claim is recorded, not hidden. |
| U-4 | NOT PROVEN (as enforcement) | CONDITIONAL PASS (as mitigation) | Counted NOT PROVEN. Mitigation ≠ enforcement. |
| U-5 | CONDITIONAL PASS (as a bound) | REFUTED (as closure) | Counted CONDITIONAL. The 1:1 slogan is a cost bound, not closure. |
| W-11 | PROVEN (argument) | Caveat: `drainToSponsor()` does not exist; "atomic `E_p := 0`" unspecified vs derived `SHORT_obs` | Counted PROVEN as an argument comparison only. |

## 10. Dependencies between obligations (why one refutation cascades)

- **D-3 REFUTED as stated → S-4 must be re-derived** (now CONDITIONAL, §4.2); D-4's margin
  must be re-derived against the PROVEN masking bound U-7g (~0.0603 ether gross vs the
  0.00403-ether margin — ~15×).
- **D-13 depends on D-12's halt existing** (unit-level only).
- **U-7i/U-7j depend on the unshipped funding gate** (no `F_p` ledger exists in shipped code).
- **CH-1(B) and N8(B) depend on the M-A rewire** (unshipped, branch undecided — B2-7).
- **C-3/C-6 depend on `feeCeiling_p` storage** (nonexistent — the schema rewrite deletes the field).
- **W-6/W-8 depend on the companion gates shipping** (W-9, CONDITIONAL).
- **B2-1/B2-3/B2-4 depend on B2-9** (REFUTED) and on the companion gates.
- **S-2 depends on an evaluation cadence** (no keeper named, no incentive specified).

## 11. The 12 re-audit closers (§16) — 8.5.6 status

| # | Closer | Status after 8.5.6 Sergeant 3 |
|---|---|---|
| 1 | S3-N1: one consistent `E_p` + funding-time escrow credit | OPEN — shape decided (architecture doc §3, N-CFG-3 SPECIFIED); re-derivation of D-1/GATE-HOT/`SHORT_obs` is a proof task for the re-audit. |
| 2 | S3-N2/S1-N2: `SHORT_p` recording surviving a reverted `postOp`; `SHORT_obs` excluding gated withdrawals/credits; adopt §2.3 semantics verbatim | OPEN — §9b stateless redesign specified (8.5.5); §2.3 semantics adopted as the funding-gate rule (schema doc §10 FG-11) but not implemented. |
| 3 | O-E1: A1-reachable trigger, or closer (b) | OPEN — owner decision (architecture doc §10, exact wording). Trigger class demonstrated twice; closer (b) not taken. |
| 4 | U-7: detector proven, or explicit owner acceptance of bounded mitigation; U-3/U-4 relabelled; S2-N9/N12/N13/N15 closed | OPEN — U-3/U-4 relabelled here; detector refuted as specified (U-7a); owner acceptance not recorded; `rebaselineDeposit()` still undefined as code (specified as a funding event, U-7h). |
| 5 | B2-9: revised CH table; ≈40 missing transitions; correct rows per §12.3 | OPEN — union inventory carried (Annex C); N-B29-8/N-B29-9 SPECIFIED, not done. |
| 6 | S3-N6/S2-N17: non-zero floor on lowering `maxSpendPerTx`; fix §5 direction table | **CLOSED as a specification** (schema doc §6.1 + §10 FG-7; demonstrated live). Implementation not authorised. |
| 7 | B-CONFIGURE: rewrite §2.1; prove one-defender-per-policy deployment or redesign `C_p`/`T_p`; complete §5; resolve stake/native gates; resolve O-F2; prove or drop one-paymaster-per-policy | **PARTIALLY CLOSED** — schema rewritten (schema doc); §5 completed (§6); stake/native gates resolved (architecture doc §9, N-CFG-4); `C_p`/`T_p` storage resolved (§9 resolution A); O-F2 decided (N-CFG-3); one-paymaster-per-policy proven-or-dropped via enforced 1:1 (architecture doc §5, N-CFG-2). REMAINING: deployment test T-N1; O-F2 re-derivation proof. |
| 8 | P-FREEZE-B: correct headline to 103 mutating; fix P-5; prove `fundedPolicyCount` maintainable or replace freeze key; decide createStream branch, count-cap expiry sweep, M-A rewire branch | PARTIALLY CLOSED — headline corrected (§5.1: 103 mutating; 151/197/242 by method); P-5 direction split specified (schema doc §3.3 M-05); freeze key, `fundedPolicyCount`, and the three branch decisions REMAIN OPEN (architecture doc §9 carries them as specified decisions, not proofs). |
| 9 | S3-N7/N8: recount under a stated rule; relabel W-6/W-8, S-2/S-4, C-1, C-3/C-6, B2-7; add D-3, U-3/U-4, C-3/C-6, B2-7, C-8(a) to NOT PROVEN; B2-9 → REFUTED | **PARTIALLY DONE** (8.5.7 correction applied here: rule §1, relabellings §3, counts §2/§4, B2-8 split, N-U7-1…7 expanded). NOT closed: the 8.5.5 master table is 85 rows not 89 (script recount); the updated 87-row ledger is 2 short of 89, shortfall unexplained; the 39/36/9/7/8 headline must not be quoted. The underlying proof gaps are NOT closed. |
| 10 | S3-N9/N10: A5 split by key-holder; timelock instantiated or removed; heartbeat-mirror call graph specified; 21B measured | OPEN — architecture doc §9 specifies the A5 split table and the timelock instantiation (SPECIFIED); heartbeat mirror ELIMINATED by design (paymaster reads the defender directly — architecture doc §8); 21B not measured. |
| 11 | Gas: pin `X_p` storage sharing + restate 15B; measure 16B; fix B-STALE clock to timestamps + pin mirror; downgrade S-2 or staff cadence; restate D-3; execute 14B–22B | OPEN — S-2 downgraded here; D-3 restatement specified (not proven); B-STALE clock fix specified in architecture doc §8 (timestamps + no mirror); 14B–22B not executed (N-GAS-1). |
| 12 | Re-audit the revised design before any implementation decision | OPEN — no revised design exists to re-audit; this ledger + the two companion 8.5.6 documents are inputs to it. |

## 12. Ledger verdict

The 8.5.6 reconciled baseline is **PROVEN 29 / CONDITIONAL PASS 33 / NOT PROVEN 15 /
REFUTED 8 / SPECIFIED 4 (89 rows)**; the extended ledger is **32 / 34 / 20 / 14 / 28
+ 2 DISCHARGED (130 rows)**. The three stop-condition gaps remain **NOT PROVEN / NOT PROVEN / REFUTED**.
Closer 9 is PARTIALLY DONE as a counting exercise (8.5.7 correction applied here; the
2-row shortfall against the claimed 89 is unexplained); closers 6 and 7 are closed as
specifications (the fixes are written and test-evidenced, not built). No obligation in
this ledger authorises implementation. The next step is the owner decisions in the
architecture doc §10, then a fresh independent re-audit of the revised design.

*End of ledger. No repo file modified except this deliverable; no transaction, key, or
PHRS used; $0. Counts recomputed from the tables in §4 (baseline) and §6–§7 (annexes);
the recount script logic is: one row, one leading-token status; duals in Annex D.
This revision (coordinator, 8.5.7 corrections): B2-8 reclassified REFUTED + CH-7 split
to Annex B row B2-8b; N-B29-1/2 DISCHARGED; N-U7-1…7 expanded into seven rows;
85-row recount recorded in §2/§5; closer 9 PARTIALLY DONE.*
