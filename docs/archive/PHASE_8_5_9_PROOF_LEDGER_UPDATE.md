# Phase 8.5.9 — Proof Ledger Update (FINAL)

**Sergeant:** S3 (Stage C — re-verification and proof-ledger finalisation; verification only).
**Date:** 2026-12-08, ~08:30 Dhaka.
**Status:** FINAL. Supersedes the Stage B draft (`~/workspace/859-s3-work/S3_LEDGER_RECONCILIATION_DRAFT.md`).
**Base:** `PHASE_8_5_6_PROOF_LEDGER.md` (130-row extended ledger) + `PHASE_8_5_8_PROOF_LEDGER_UPDATE.md`
(deltas only, no recount) + `PHASE_8_5_8_FIX_REPORT.md` + `PHASE_8_5_8_TEST_RESULTS.md`, plus the
8.5.9 work of Sergeant 1 (size, `~/workspace/859-s1-work/S1_SIZE_REPORT.md`) and Sergeant 2 (channels,
`~/workspace/859-s2-work/S2_CHANNELS_REPORT.md`) as integrated by the coordinator on the landed tree.
**Tree:** HEAD `718885b`, working tree dirty with the uncommitted 8.5.9 work (Sergeants 1+2 + coordinator
integration). S3 modified NO contract, test, SDK, or script file in this phase — only the two deliverable
files in the repo root. Nothing is committed by S3 (the coordinator commits once at the end).
**Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, $0 spent.

**Evidence standard (from the 8.5.8 update, applied throughout):** reclassification ONLY on test
evidence. A design proposal is NOT proof. A test specification is NOT a test result. A passing unit
test is NOT an integration proof.

**Verdict: the ledger is reconciled; the design is still FAIL until closer 12 (fresh independent
re-audit) passes. Nothing here authorises deployment or submission.**

## Headline — read this first

- **True counts after a full recount, finalised in Stage C: 160 rows — PROVEN 57 / CONDITIONAL PASS 50 /
  NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 9.**
- The 8.5.6 extended ledger **reproduces exactly** from its tables: **32 / 34 / 20 / 14 / 28 + 2 DISCHARGED
  = 130 rows** (§2).
- The 8.5.8 update performed **no recount** and its §4 "delta summary" **cannot be summed to a total**:
  it mixes row moves, item moves with no row, and a move whose stated old value matches no row. It is
  retired as a count source (see §2).
- The 8.5.5 master table is **85 rows, not 89**; the claimed headline **39+36+9+7+8 = 99 ≠ 89** — never
  quoted anywhere in this file.
- **F-858-1 is DISCHARGED in 8.5.9** (defect fixed: paymaster landed at 24,510 B, under the EIP-170 limit;
  SDK vitest fully green again, 142/142). The margin is **66 bytes — FLAG the thin margin** as a residual
  risk; the size regression test is the guard.
- **F-S1-1 stays PROVEN with OPEN flag** (owner decision pending). Nothing in this file reclassifies it.
- **Change 8 is implemented via the sanctioned freeze alternative** (not by deletion); CHG-8 moves to
  CONDITIONAL (J23). The freeze engages only once a policy is BOUND and (deposit > 0 OR live
  reservations) — a documented deviation from S2's draft, which froze on deposit alone.
- **R-23 (pause-drain, Critical) stays OPEN** — no on-chain fix exists; S2 measured the economics again
  on the landed tree (victim charge 398,685 gas, operator net −139,804 gwei at 1 gwei: griefing still
  net-negative for the operator; mitigations are the §9b halt + key separation).
- The three stop-condition gaps are now **CONDITIONAL / CONDITIONAL / NOT PROVEN** (O-E1 / U-7 / B2-9r)
  — improved from 8.5.6's NOT PROVEN / NOT PROVEN / REFUTED, but **none is PROVEN**, and B2-9 as
  written remains REFUTED.

## 1. Counting rule (adopted from 8.5.6 §1, unchanged)

1. One row = one obligation, one unique ID, one status. No duplicate IDs, no missing IDs, no silently
   reclassified findings. Every status change vs the 8.5.6 ledger is listed in §3 with a reason.
2. Status is decided by the row's **leading status token** (first status word in the row), matching the
   re-audit's recount method, so counts are comparable across phases. Dual-status rows are counted once,
   under their leading token.
3. **D-12 and G-10 are the same underlying item (O-E1)** counted as TWO rows but ONE item.
4. **The 89-row baseline and the extended ledger are counted separately.** Channel inventory items
   (N1–N15, CH-1–CH-41) are NOT proof obligations and are NEVER folded into obligation totals; the
   obligations covering them are B2-9 (+ B2-9r, new) and N-B29-8. (The 8.5.8 update §4 violates this
   rule by counting N1/N2 "under PROVEN" — see discrepancy D4.)
5. **A design specification is NOT a proof. A test specification is NOT a passing test. A unit test is
   NOT an integration proof.** SPECIFIED rows stay SPECIFIED until test evidence moves them.
6. **"REFUTED as stated" means the claim as written is false; a qualified restatement is a NEW row,**
   not a silent edit of the old row. (The 8.5.8 update violates this rule for B2-9 and D-3 — see
   discrepancies D2/D5 and judgment calls J5/J6. This recount applies rule 6 strictly.)
7. **Rows track the CURRENT tree.** A row whose claim describes a mechanism that no longer exists in
   the code is re-evaluated against the current tree (see J3, J4, J8, J9). A row whose claim describes
   the OLD architecture (superseded by a topology change, not a code change) stays as written; the fix
   is recorded in the covering row (see J19).

Status vocabulary: PROVEN · CONDITIONAL PASS · NOT PROVEN · REFUTED · SPECIFIED · DISCHARGED · OPEN.
**Convention (J21, coordinator-accepted): PROVEN is the epistemic status of the claim; OPEN is a
workflow flag, not an epistemic class.** F-S1-1 is counted under PROVEN with an OPEN flag (the finding
is proven by test; the owner decision it blocks is open). F-858-1 was counted the same way in Stage B
and is DISCHARGED in Stage C (the defect is fixed, so the flag is gone with the row's move).

## 2. Count reconciliation table

### 2.1 The 8.5.6 extended ledger reproduces (130 rows)

Re-added from the tables in `PHASE_8_5_6_PROOF_LEDGER.md` (§4 baseline, §6 Annex A, §7 Annex B).
S3 re-added every family independently; the sums below are S3's, and they match the file's stated totals.

| Part | Rows | PROVEN | CONDITIONAL | NOT PROVEN | REFUTED | SPECIFIED | DISCHARGED |
|---|---|---|---|---|---|---|---|
| Baseline-89 (§4: D 4/7/2/1/0; S 1/5/3/1/0; C 1/6/3/1/1; FZ 2/2/1/1/2; W 7/5/0/0/0; U 2/2/4/0/0; B2 3/4/1/2/0; G 9/2/1/2/1) | 89 | 29 | 33 | 15 | 8 | 4 | 0 |
| Annex A — 8.5.5 rows (§6: 34 rows) | 34 | 1 | 0 | 4 | 6 | 21 | 2 |
| Annex B — 8.5.6 rows (§7: 7 rows) | 7 | 2 | 1 | 1 | 0 | 3 | 0 |
| **Extended total** | **130** | **32** | **34** | **20** | **14** | **28** | **2** |

Annex A detail (S3's re-add, for the record): PROVEN 1 (U-7g); NOT PROVEN 4 (D-12a, U-7f, U-7i, U-7j);
REFUTED 6 (U-7a/b/c/d/e/k); SPECIFIED 21 (D-12b, U-7h, B-2″, N-OE1-1, N-OE1-2, N-U7-1…7, N-B29-3…9,
N-GAS-1, N-CFG-1); DISCHARGED 2 (N-B29-1/2). Annex B detail: PROVEN 2 (C-1q, FZ-2a); CONDITIONAL 1
(B2-8b); NOT PROVEN 1 (N-CFG-3); SPECIFIED 3 (N-CFG-2, N-CFG-4, N-CFG-5).

### 2.2 Comparison table (same counting rule throughout) — RETIRED headlines struck

| Ledger | Rows | P | C | NP | R | S | D |
|---|---|---|---|---|---|---|---|
| 8.5.4 claimed (ledger §9) | 81 claimed; parts sum 78 | 30 | 34 | 7 | 4 | 3 | — |
| 8.5.4 re-audit recount | 89 | 38 | 36 | 9 rows | 3 rows + G-12 partial | 3 | — |
| ~~8.5.5 stated net (headline — DO NOT QUOTE: parts sum 99)~~ | ~~89 claimed~~ | ~~39~~ | ~~36~~ | ~~9~~ | ~~7~~ | ~~8~~ | — |
| 8.5.6 reconciled baseline | 89 | 29 | 33 | 15 | 8 | 4 | 0 |
| 8.5.6 extended | 130 | 32 | 34 | 20 | 14 | 28 | 2 |
| 8.5.9 recount (Stage B draft) | 160 | 53 | 50 | 15 | 17 | 22 | 3 |
| **8.5.9 final (Stage C, this file)** | **160** | **57** | **50** | **14** | **17** | **13** | **9** |

Arithmetic check: 57+50+14+17+13+9 = 160. ✓

**Retired as count sources (do not quote):** the 8.5.5 headline 39/36/9/7/8 (parts sum 99 ≠ 89) and the
8.5.8 update §4 delta summary (unsummable — mixes row moves, item moves with no row, and a move whose
stated old value matches no row; see §5 D1–D11). The 8.5.8 §4 is retained only as a list of claimed
moves, each mapped to rows in §3.

### 2.3 What moved the counts, Stage B → Stage C

Stage B → Stage C is a net of +4 PROVEN, −1 NOT PROVEN, −9 SPECIFIED, +6 DISCHARGED (CONDITIONAL and
REFUTED unchanged). The moves: F-858-1 P→D (defect fixed); CHG-8 S→C (freeze alternative shipped, J23);
CHG-16/17/22 S→P (M-A rewire + stream rewire + SDK regen); N-U7-1/2/3/4/7 S→D (falsification tests
built, run, and passing — mapping verified in the test file itself, J18 as re-verified in Stage C);
N-B29-5 C→P (CH-34 one-time token closes the legacy half, J25); B2-7 NP→P (M-A rewire branch chosen
and shipped, J26). N-U7-5/6 stay SPECIFIED (mapping exists in headers but the specified falsification
is only partially implemented — see §6 J18).

What moved the counts overall (8.5.6 → 8.5.9): the 8.5.8 implementation genuinely closed a large block
of SPECIFIED rows (13 of Annex A's 21 and all 3 of Annex B's SPECIFIED rows moved to P/C/D by Stage B,
plus 5 more N-U7 rows discharged in Stage C), and added 30 new rows (22 §9 changes, 2 new findings,
3 floor/deviation rows, 3 rule-6 restatement rows) of which 17 are PROVEN at Stage C. The REFUTED count
rose 14 → 17 not because new failures were found in the code, but because this recount applies
"REFUTED as stated" consistently to claims the new measurements contradict (G-8, G-11, B2-6, D-12a)
instead of leaving them at their old statuses.

## 3. Reclassification register (8.5.9)

### 3.1 Every 8.5.8 reclassification → ledger row(s)

Each row of the 8.5.8 update's §1 table is mapped to the row(s) it actually moves, or marked as
unmappable. "8.5.8 says" is the update's stated old → new; "Recount does" is this file's row-level
disposition. Full per-row tables are in §4; judgment calls are collected in §6.

| 8.5.8 item | 8.5.8 says | Recount does |
|---|---|---|
| O-E1 | NOT PROVEN → CONDITIONAL | D-12 NP→C, G-10 NP→C (two rows, one item). Caveat: the trigger itself is still NOT PROVEN; CONDITIONAL rests on closer (b) adoption, not on a demonstrated A1 trigger. (D10) |
| U-7 | NOT PROVEN → CONDITIONAL | U-7 NP→C; U-7h S→C. Caveat: full closure still NOT PROVEN (CH-32, R-23, F-S1-1, change 8 remain — CH-32 and change 8 are now fixed in 8.5.9, R-23 and F-S1-1 remain; see §3.2). |
| B2-9 | REFUTED → NOT PROVEN | **B2-9 stays REFUTED as stated** (rule 6); new row B2-9r (restated completeness, CH-1–CH-41) NOT PROVEN. (J5) |
| B-CONFIGURE | FAIL → CONDITIONAL | C-3 NP→C, C-6 NP→C (test evidence: ConfigGate 34/34). C-5 stays C (now test-evidenced: FG-6 enforced). C-2 stays C (N-FUND-1 proves the configured case only; gate engagement is conditional). |
| D-3 (T1) | SPECIFIED → CONDITIONAL | **D-3 stays REFUTED as stated** (rule 6); new row D-3r (corrected bound) CONDITIONAL. (J6, D2) |
| N1 | CLOSED-BY-ASSUMPTION → DEMONSTRATED | Not a row (channel). Recorded via N-B29-7 S→P and N-CFG-2 S→P (T-N1 9/9). (D4) |
| N2 | CLOSED-BY-ASSUMPTION → DEMONSTRATED | Not a row (channel). Same covering rows as N1. (D4) |
| N3 | FAIL → CLOSED per-unit / FAIL shared | Not a row (channel). Recorded via N-B29-4 S→C. |
| N5 | FAIL → CLOSED per-policy / OPEN legacy | Not a row (channel). Recorded via N-B29-5 S→C in Stage B; **N-B29-5 C→P in Stage C** (CH-34 one-time token closes the legacy half — J25). |
| N6 | FAIL → CLOSED by deletion | Not a row (channel). Recorded via N-B29-6 S→P. |
| N10 | REFUTED → CLOSED | Not a row (channel). Recorded via B2-6 P→R + new row B2-6r C (same fact; see J3). |
| T-N10 | PASS 6/6 → PASS 6/6 (rebuilt) | N-B29-1 stays DISCHARGED (rebuilt 6/6, real EntryPoint, corroborates). |
| T-N5b | PASS 4/4 → PASS 4/4 (rebuilt) | N-B29-2 stays DISCHARGED (rebuilt 4/4, corroborates). |
| CH-3 | DELETED → CLOSED by deletion | Not a row (channel). Already recorded in 8.5.7 (CH-3 DELETED as vacuous); B2-8 stays REFUTED as stated, B2-8b stays C. No move. |
| CH-32 | PROVEN by test, OPEN (unchanged) | Not a row (channel). **FIXED in 8.5.9 by the M-A rewire** (see §3.2); no row move (recorded via CHG-16 → P and B2-7 → P). |
| B-DRAIN v2 (delivered) | REFUTED (unchanged) | Not a row as such. Recorded via D-12a NP→R (delivered stored-SHORT_p design proven unimplementable, S1-N2). (J4, D9) |
| B-DRAIN §9b | CONDITIONAL (8.5.6) → CONDITIONAL (implemented + tested) | D-12b S→C, N-OE1-2 S→C (S1 10/10, real handleOps). Note the update's "old" value is wrong (D1). |
| F-U7-3 | SPECIFIED → DEMONSTRATED | No row exists for the §7 binding item (name collides with Annex A row N-U7-3, a falsification test — D11). Recorded via CHG-1 (Change 1) P + T-N1. N-U7-3 itself moves S→D in Stage C on its own evidence (J18 re-verified). |
| Change 1 | SPECIFIED → IMPLEMENTED | New row CHG-1 P (first rowed here; see §4.4). |
| Change 6 | SPECIFIED → IMPLEMENTED | New row CHG-6 P. |
| Change 9 | SPECIFIED → IMPLEMENTED | New row CHG-9 P. |
| Changes 10/11/12 | SPECIFIED → IMPLEMENTED | New rows CHG-10 P, CHG-11 P, CHG-12 P. |
| Change 13 | SPECIFIED → IMPLEMENTED | New row CHG-13 C (implemented in code; no test executes the freeze-split path — J22, re-verified in Stage C: zero test references to `PolicyAllowlistFrozenWhileFunded`). |
| Change 14 | SPECIFIED → IMPLEMENTED | New row CHG-14 P. |
| Change 15 | SPECIFIED → IMPLEMENTED | New row CHG-15 P. |
| Change 2 (FG-7) | SPECIFIED → IMPLEMENTED | New row CHG-2 P. |
| Change 7 | SPECIFIED → IMPLEMENTED | New row CHG-7 C (gate is conditional; D-6 pending). |
| Change 19 | SPECIFIED → IMPLEMENTED | New row CHG-19 P. |
| Change 21 | SPECIFIED → IMPLEMENTED | New row CHG-21 P (new script, not a rewrite of DeployGasPass.s.sol — divergence noted). |
| Change 5 (N8) | SPECIFIED → IMPLEMENTED | New row CHG-5 P. |
| Change 18 | SPECIFIED → IMPLEMENTED | New row CHG-18 P (verified already satisfied, no code change). (D3) |
| F-S1-1 | (new) PROVEN by test, OPEN | New row F-S1-1 P, flagged OPEN. **Stays OPEN — owner decision pending.** |
| F-858-1 | (new) PROVEN by measurement + test, OPEN | New row F-858-1 P, flagged OPEN (Stage B). **DISCHARGED in Stage C** — see §3.2. |
| H_halt deviation | (new) FLAGGED | New row H-HALT-DEV NP (J7; the update's §4 lumps it as CONDITIONAL — disagreed, see §6). |
| Validation floor | (new) CONDITIONAL | New row VAL-FLOOR C (295,431 vs 300k, 1.5% at 8.5.8; **re-measured 296,146 vs 300k, 1.3% in Stage C** — see §3.2). |
| PostOp floor | (new) CONDITIONAL | New row POSTOP-FLOOR C (626,208 vs 650k, 3.7% at 8.5.8; **re-measured 626,371 vs 650k, 3.6% in Stage C** — see §3.2). |

Additional row-level moves made in Stage B (test evidence from 8.5.8, NOT listed in the update's §1 —
all flagged as judgment calls in §6): U-7e R→P (J8); U-7f NP→P (J9); N-OE1-1 S→P (J10);
N-B29-3 S→D; N-B29-4 S→C (J15); N-B29-5 S→C (J15); N-B29-6 S→P (J16); N-B29-7 S→P (J16);
N-CFG-1 S→C (J11); N-CFG-2 S→P (J12); N-CFG-4 S→C (J13); N-CFG-5 S→P (J14); G-8 C→R (J1);
G-11 C→R (J2); B2-6 P→R + new B2-6r C (J3); D-12a NP→R (J4).

NOT moved in Stage B (stays as in 8.5.6, with reason): U-7b/c/d/k stay REFUTED (J19); U-7i/j stay
NOT PROVEN (J20); N-U7-1…7 stay SPECIFIED in Stage B (J18 — no mapping found at that time; **revised
in Stage C for five of the seven — see §3.2**); N-B29-8/9, N-GAS-1 stay SPECIFIED; N-CFG-3 stays
NOT PROVEN; B2-8b stays CONDITIONAL; C-1q, FZ-2a, U-7g stay PROVEN; all other baseline rows unchanged.

### 3.2 Stage C moves (8.5.9 — Sergeants 1+2 + coordinator integration, verified by S3 on the landed tree)

Every move below was re-verified by S3 against the landed tree (full suite 718/0/2, sizes, gas,
SDK vitest 142/142 — see §8 and `PHASE_8_5_9_TEST_RESULTS.md`). Channel fixes with no dedicated
ledger row are recorded here as channel-level entries, not row moves.

| Item | Move | Evidence (test names cited) |
|---|---|---|
| F-858-1 | **P (OPEN) → DISCHARGED** | Paymaster landed at **24,510 B** (`forge build --sizes`, S3 re-measured; margin **66 B** — FLAG, thinner than S1's scratch 24,336 / 240 B, because the coordinator's integrated freeze added 174 B). Library 19,507 B. New size regression test `tests/regression/Phase859SizeLimit.t.sol` (2 tests, both passing in the final suite): `test_859_paymasterRuntimeFitsEIP170`, `test_859_libraryRuntimeFitsEIP170`. SDK vitest fully green again, **142/142, 11 files** (was 82 passed / 60 skipped / 7 files failed `CreateContractSizeLimit` at 8.5.8). Residual risk: any future growth re-opens it; the size test is the guard. Atlantic enforcement of EIP-170 remains UNVERIFIED (no deployment in this phase). |
| F-S1-1 | **UNCHANGED — P, flagged OPEN** | Owner decision still pending. No 8.5.9 work touches it. Do NOT reclassify. |
| CHG-8 (Change 8) | **S → C** (J23) | Pointer setters NOT deleted (deletion of `setReservation` stays unimplementable as specified — circular dependency, proven by S2); the §6-sanctioned **freeze alternative is implemented and tested**: `_requirePointersNotFrozen()` in `GasPassPaymaster.sol:1304` (returns early if `boundPolicyId == 0`; freezes when `depositLive > 0` OR live reservations > 0 with both pointers live), called at the top of all four setters (`setRegistry`, `setDefender`, `setStreamController`, `setReservation`). Proven by `test_CH28_paymasterPointersFreezeWhileBoundAndFunded` (flipped from the OPEN demonstration; all four setters revert `PointersFrozenWhileFunded(policyId, 10 ether)` on a bound+funded paymaster, pointers unchanged). **Documented deviation from S2's draft:** S2's draft froze on deposit alone; the landed freeze engages only once a policy is BOUND and (deposit > 0 OR live reservations) — pre-binding re-pointing is configuration, not an attack (21 call sites run before any policy is bound; the harness/deploy flow funds in setUp and wires the reservation afterwards). Residual: if the registry/reservation pointer itself is broken (codeless/non-conforming), the reservation leg may revert and the unit must be abandoned (redeploy) — same recovery as F-S1-1. |
| CHG-16 (Change 16) | **S → P** | Defender `setRegistry` DELETED; `registry` immutable; constructor `(registry_, policyId_)` with zero checks; `checkGlobalCaps` reads `registry.getPolicySpent(policyId)` (M-A rewire). Proven by `test_CH1_CH20_checkGlobalCapsReadsBoundPolicyOnly`, `test_CH32_recordSpendInflationHaltsOnlyItsOwnPolicy`, `test_TN1_CH1_residual_globalTotalCoupling` (flipped), `test_previewNextPolicyId_matchesCreationAndGoesStale`. |
| CHG-17 (Change 17) | **S → P** | Stream `setRegistry` DELETED; `registry` immutable; constructor reverts on zero registry; registry no longer auto-authorised; spend-side gate is `onlyPolicyPaymaster` (authorised spender AND policy paymaster). Proven by `test_CH36_onlyPolicyPaymasterCanDebitStream`, `test_CH25_registryCannotDebitStream`, `test_registryPointerIsConstructorFixed`. |
| CHG-22 (Change 22) | **S → P** (J24) | SDK ABIs regenerated 2026-12-08 (S1: `generate:abis`, `generate:inspection-abis`); SDK vitest 142/142; SDK src + app typechecks clean. The 8.5.8 staleness (ABIs stale vs the new contracts) is resolved. The one 8.5.9-introduced typecheck error (`readArtifact` linkReferences, `exactOptionalPropertyTypes`) was fixed by the coordinator. The 30 remaining `typecheck:examples` errors are pre-existing at HEAD `718885b` (S3 stash-verified: baseline also 30, same files and counts) and are NOT part of the 8.5.9 gate. |
| CHG-13 (Change 13) | **Stays C** (J22 re-verified) | S3 grepped the final tree: `PolicyAllowlistFrozenWhileFunded` appears in code only (library error + revert site `GasPassPaymasterLib.sol:1123` + paymaster duplicate declaration); **zero test references**. The closest test (`test_u7_secondAllowlistWhileBoundReverts`) exercises the earlier `WrongPaymasterBound` gate, not the split. The 8.5.9 CH-28 freeze test uses a DIFFERENT error (`PointersFrozenWhileFunded`) and does not cover the allowlist split. Note: the freeze-split branch is narrow — reachable only for re-enabling the already-bound policy while funded (a foreign policy hits `WrongPaymasterBound` first; a second policy bound here cannot exist under 1:1). Closer 12 must test the split itself; if it fails, CHG-13 moves to NOT PROVEN. |
| CHG-20 (Change 20) | **Stays S** | S2 flipped the `GASPASS_DEPLOY_TRUST` default in `DeployGasPass.s.sol` from `1` to `0` (opt-in preserved). S2's own report states there is **no test evidence** (no test runs `DeployGasPass`). Under the evidence standard, no test evidence = no reclassification. |
| N-U7-1, N-U7-2, N-U7-3, N-U7-4, N-U7-7 | **S → D** (J18 re-verified) | The mapping S3 could not find in Stage B **exists in the test file itself**: `tests/security/U7FundingLedger.t.sol` header states the file is the "Falsification tests for the enforceable §7 mechanism (8.5.5 §10.4, F-U7-1..F-U7-7)", and section headers map each item to named, passing tests — F-U7-1: `test_u7_directDepositIsUnrecorded`, `test_u7_directDepositHaltsValidation`, `test_u7_subDustDirectDepositPasses`; F-U7-2: `test_u7_directDepositCannotInflateWithdrawalAllowance`, `test_u7_withdrawalAboveLedgerAllowanceReverts`, `test_u7_maskerCannotRecoverDirectDeposit`; F-U7-3: `test_u7_secondPolicyBindingReverts`; F-U7-4: `test_u7_miswiredPolicyCannotSpend` (asserts the `WrongPaymasterBound` validation revert for the miswired unit; no direct-deposit preamble, but the falsification substance — the miswired unit cannot spend — is demonstrated); F-U7-7: `test_u7_bindingNeverClearedOnRevoke`, `test_u7_replacementPolicyNeedsFreshUnit`, `test_u7_secondAllowlistWhileBoundReverts`. All 22 U7FundingLedger tests pass in the final suite (718/0/2). S2's 8.5.9 report contains no F-U7 mention (the coordinator's check was correct as far as it went); the mapping lives in the 8.5.8 test file, not the 8.5.9 report. |
| N-U7-5, N-U7-6 | **Stay S** (J18 re-verified) | The header mapping exists for these two as well, but the named tests do NOT implement the specified falsification as written: F-U7-5 ("rebaseline with incoherent defender params reverts; rebaseline emits `DepositRebaselined`") — zero test references to `DepositRebaselined` in the suite, and no test rebaselines with incoherent defender params (the `FundingGateRejected` tests exercise the gate at funding time, not at rebaseline). F-U7-6 ("dust-split deposits + interleaved revert-drains → total gross masked drain ≤ ≈0.0603 ether at R1, end-to-end") — `test_u7_dustSplittingTripsCumulativeCheck` covers the dust-split cumulative trip only; no "interleav" test exists anywhere in the suite, and the 0.0603 bound is asserted only as a constants check (`test_u7_maskingBoundConstants`: `FUNDING_HALT_BOUND ≤ 0.0603 ether`), not as an end-to-end drain bound. A header comment is a test specification, not a test result. These two stay SPECIFIED until tests asserting the specified falsifications exist. |
| N-B29-5 | **C → P** (J25) | CH-34: `setEntitlementToken` is now one-time (reverts `EntitlementTokenAlreadySet` unless first set or same-value no-op). The legacy half of N5 ("legacy policies remain exposed to the global swap") no longer holds — there is no swap to be exposed to. Proven by `test_CH34_entitlementTokenOneTime`, `test_N5_perPolicyToken_survivesGlobalSwap`, `test_N5_legacyPolicy_followsGlobalSwap` (rewritten: the swap ATTEMPT reverts, the global pointer stays put, both policies keep validating), plus `test_setEntitlementToken_onlyAdmin` (strengthened). Escape hatch for a bad global remains the per-policy `entitlementToken` via `updatePolicy`. |
| B2-7 | **NP → P** (J26) | The M-A rewire branch is now DECIDED and shipped: branch (A), retire the global read — `checkGlobalCaps` reads `registry.getPolicySpent(policyId)`; `getTotalSpent()` is kept for monitoring only and no security reader uses it. The 8.5.6 objection ("branch undecided… not satisfiable as specified") no longer holds. Proven by the CH-1/CH-20/CH-32 tests listed under CHG-16. Caveats recorded: the preview-stale abort is procedural (a policy created by anyone else in between advances the nonce — abort the unit; covered by N-CFG-2 / N-B29-7, both PROVEN with local-Foundry-only caveats). |
| VAL-FLOOR | **Stays C (re-measured)** | S3 re-measured Method A on the landed tree: **296,146 vs 300,000 — headroom 3,854 gas = 1.28%** (8.5.8: 295,431 / 4,569 / 1.52%). Still CONDITIONAL: one validation-path addition away from breaking the floor. Note the landed number is 2,637 gas LOWER than S1's scratch measurement (298,783) — S1's scratch copy had S2's files at HEAD (no M-A rewire); the rewire changed the validation read paths. |
| POSTOP-FLOOR | **Stays C (re-measured)** | S3 re-measured Method A on the landed tree: **626,371 vs 650,000 — headroom 23,629 gas = 3.64%** (8.5.8: 626,208 / 23,792 / 3.66%). Still CONDITIONAL: thin headroom; 700k floor retained (G-7 holds at 10.52%). Landed is 7,613 gas lower than S1's scratch (633,984) for the same reason as VAL-FLOOR. |
| G-8 / G-11 | **Stay R** (J1/J2, re-measured) | Still REFUTED as stated under the new measurements: 626,371 vs 650k = 3.64% (not ≥10%); 296,146 vs 300k = 1.28% (not ≥10%). |
| B2-9r | **Stays NP** | Enumeration completeness over CH-1–CH-41 still NOT PROVEN: the 8.5.9 fixes close named channels, but completeness (dynamic-call paths, ERC-1155 callbacks, off-chain actors, EntryPoint trust, future wiring) is still a manual enumeration. B-2″ stays SPECIFIED. |
| D-10 | **Stays P (coefficients C) — note updated** | S1 recalibrated `OE1_POST_OP_TAIL_GAS` 16,000 → 16,800 (+800, explicitly authorised by the task brief) in both the paymaster's public constant and the library's internal copy (they MUST stay identical). Re-measured drift on the landed tree: steady-state error 1,030 gas/op (8.5.8: 883), first-op 2,722 (8.5.8: 2,575), cumulative SHORT_obs after 5 ops 6,842 gwei — inside the 11,000 budget (62%). Formula PROVEN; coefficients CONDITIONAL (unchanged). |

### 3.3 Channel-level record (8.5.9 — no dedicated ledger row; recorded here, not folded into counts)

| Channel(s) | 8.5.9 outcome | Evidence |
|---|---|---|
| CH-1 / CH-20 | **FIXED** (M-A rewire) | Defender stores `policyId` immutable; `checkGlobalCaps` reads `registry.getPolicySpent(policyId)`. `test_CH1_CH20_checkGlobalCapsReadsBoundPolicyOnly`, `test_TN1_CH1_residual_globalTotalCoupling` (flipped). |
| CH-32 | **FIXED** (M-A rewire) | Fabrication blast radius is now ONE policy. `test_CH32_recordSpendInflationHaltsOnlyItsOwnPolicy` (old test `test_CH32_recordSpendInflationHaltsEveryone` PASSES on pristine baseline — fail-before demonstrated). |
| CH-26 | **FIXED** | `updatePolicy` reverts `PaymasterRepointForbidden` on ANY paymaster change (PAUSED/DRAFT/ACTIVE). `test_CH26_paymasterRepointWhilePausedReverts` (flipped), `test_CH26_repointRevertsOnDraftPolicy`, `test_TN1_FU73_boundOnceForever` (rewritten). |
| CH-29 | **FIXED** | Defender `setRegistry` DELETED (change 16); all four parameter setters gain a nonzero→0 guard reverting `CapRemovalWhilePolicyLive` while ACTIVE/PAUSED. `test_CH29_defenderRegistryIsConstructorFixed` (flipped), `test_CH29_capRemovalGuardMatrix`. |
| CH-34 | **FIXED** | `setEntitlementToken` one-time. `test_CH34_entitlementTokenOneTime`, `test_N5_perPolicyToken_survivesGlobalSwap`, `test_N5_legacyPolicy_followsGlobalSwap` (rewritten). |
| CH-25 / CH-36 | **FIXED** | Stream `setRegistry` DELETED (change 17); `onlyPolicyPaymaster` spend gate (authorised spender AND policy paymaster). `test_CH36_onlyPolicyPaymasterCanDebitStream` (flipped), `test_CH25_registryCannotDebitStream` (flipped). |
| CH-27 (transfer half) | **FIXED** | `setRegistry`/`setStreamController`/`setPaymaster` DELETED from `SponsorshipReservation`; pointers immutable. `test_CH27_reservationPaymasterIsConstructorFixed` (flipped). |
| CH-27 (shared deployment) | **RESIDUAL, documented, NOT fixed** | One reservation can still serve TWO units (singleton topology). Fix is per-unit reservations (T-N1), not a code change here. Documented by `test_CH27_sharedDeploymentResidual_oneReservationServesTwoUnits` (proves the residual is real). N-B29-4 stays C. |
| CH-28 | **FIXED** (coordinator's integrated freeze) | See CHG-8 in §3.2. `test_CH28_paymasterPointersFreezeWhileBoundAndFunded`. |
| CH-30 / CH-33 | **By design, NOT fixed** | Guardian asymmetry (pause but not unpause) and sponsor lifecycle powers are fail-closed by design; constraining them needs the pending timelock (D-5). Tests pass unchanged (`test_CH30_guardianPausesButCannotUnpause`, `test_CH33_sponsorPausesAndAuthorizesAtWill`). |
| R-23 (pause-drain) | **OPEN (Critical) — no on-chain fix exists** | S2 measured on the landed tree (S3 re-ran the test: PASS): victim charge **398,685 gas** (S2's pre-integration number was 387,961 — the +10,724 is the library DELEGATECALL overhead on the landed tree), bundle tx gas **538,489** (S2: 527,272), operator net at 1 gwei **−139,804 gwei** (S2: −139,311). Economics UNCHANGED: the grief is net-negative for the operator at any gas price where the tx fee ≥ the op fee. Mitigations are the §9b halt + key separation. |
| setPolicyAllowed auto-wire | **DEFERRED by the coordinator (proposal only, NOT applied)** | S2 drafted the auto-wire (require nonzero defender params on allowlist-true) in `~/workspace/859-s2-work/PAYMASTER_PATCH_SETPOLICYALLOWED_GATE.md`. Large blast radius (the whole harness allowlists with params 0). The funding gate still engages at funding time. No `DefenderParamsNotConfigured` symbol exists anywhere in the landed tree (S3 grepped). Do not list as fixed. |
| FG-7 vs §7 min-gate deadlock | **RESIDUAL by design** | No drain-to-zero path exists: full withdrawal reverts `WithdrawalExceedsAttributableFloat`; cap removal reverts while live (CH-29 guard); removal succeeds after revocation. Proven by `test_FG7_deadlockEvidence_fullWithdrawalRevertsAndCapStays`. Exits are spending the float down through settled ops or revoking the policy. |

## 4. Master ledger tables (finalised, Stage C)

Status key: **P** PROVEN · **C** CONDITIONAL PASS · **NP** NOT PROVEN · **R** REFUTED · **S** SPECIFIED ·
**D** DISCHARGED. "Δ" marks a change vs the 8.5.6 ledger; "ΔC" marks a change made in Stage C (vs the
Stage B draft). Evidence shorthand: S1-10 = Phase858Sergeant1 10/10; U7-22 = U7FundingLedger 22/22
(corrected count); U7RE-5 = U7RealEntryPoint 5/5; CG-34 = Phase858ConfigGate 34/34; TN1-9 =
Phase858TN1 9/9; CH-16 = Phase858Channels 16/16; TN10-6 = Phase858TN10 6/6 (real EntryPoint);
TN5b-4 = Phase858TN5b 4/4; S2-8 = Phase859Sergeant2 8/8 (new in 8.5.9); SZ-2 = Phase859SizeLimit 2/2
(new in 8.5.9).

### 4.1 Baseline-89 after 8.5.9 — P 29 / C 36 / NP 9 / R 11 / S 4 (was 29/33/15/8/4)

| ID | Status | Δ | Note |
|---|---|---|---|
| D-1 | C | — | Closer (b) adopted; float rule restated in code (S1-10). |
| D-2 | P | — | Unchanged. |
| D-3 | R | — | REFUTED as stated (omits direct-deposit term). Restatement → D-3r (§4.4). |
| D-4 | C | — | 0.00403 margin must NOT be used (U-7g bound ~0.0603 gross). |
| D-5 | C | — | Unchanged. |
| D-6 | NP | — | Unchanged. |
| D-7 | C | — | Unchanged (FG-7 now implemented — see CHG-2 — but D-7's own conditions unchanged). |
| D-8 | C | — | Unchanged. |
| D-9 | C | — | Unchanged. |
| D-10 | P | — | Formula PROVEN; coefficients CONDITIONAL (Annex D). Drift recalibrated on fixed tree (S1-10): steady-state error 883 gas/op at 8.5.8. **8.5.9: `OE1_POST_OP_TAIL_GAS` recalibrated 16,000 → 16,800 (authorised); steady-state error 1,030 gas/op, first-op 2,722, cumulative SHORT_obs after 5 ops 6,842 gwei — inside the 11,000 budget (S3 re-measured on the landed tree).** |
| D-11 | P | — | Unchanged. |
| D-12 | C | Δ NP→C | O-E1 per 8.5.8 update. CAVEAT: the A1-reachable trigger itself is still NOT PROVEN; CONDITIONAL rests on closer (b). |
| D-13 | P | — | Unchanged (unit level). |
| D-14 | C | — | Unchanged. |
| S-1, S-2, S-4, S-5, S-6 | C | — | Unchanged (S-2/S-4 premises still conditional). |
| S-7, S-8, S-10 | NP | — | Unchanged. |
| S-9 | R | — | Unchanged. |
| S-3 | P | — | Unchanged. |
| C-1 | R | — | REFUTED as stated. Qualified restatement C-1q PROVEN (Annex B). |
| C-2 | C | — | N-FUND-1 proves enforcement in the configured case only; gate engagement is conditional. (Auto-wire deferred in 8.5.9 — see §3.3.) |
| C-3 | C | Δ NP→C | `feeCeiling` storage now exists; W′ derivation measured (CG-34). ADDON_GAS 90,600 PROVISIONAL; D-6 pending. |
| C-4 | P | — | Arithmetic PROVEN (given inputs). |
| C-5 | C | — | Now test-evidenced: FG-6 floor enforced (pass at floor, revert below — CG-34). Status unchanged (gate conditional). |
| C-6 | C | Δ NP→C | Funding gate implemented (conditional gate + `fundPolicy` + `checkFundingGate`, CG-34). Conditional engagement; D-6 pending. |
| C-7 | C | — | Unchanged (script env-var behaviour not re-evidenced in 8.5.8/8.5.9). |
| C-8 | NP | — | Unchanged (not claimed fixed in 8.5.8/8.5.9). |
| C-9 | C | — | Unchanged (reset semantics; `rebaselineDeposit` exists now but C-9's `resetCap` semantics are a different row). |
| C-10 | C | — | Unchanged (timelock still absent). |
| C-11 | C | — | Unchanged (setter bounds; FG-7 covers the maxSpend→0 direction — see CHG-2). |
| C-12 | S | — | Unchanged (specified vectors not built as specified; CG-34 is a different test set). |
| FZ-1, FZ-7 | P | — | Unchanged. |
| FZ-2 | R | — | REFUTED as stated (headline); 103-count PROVEN as FZ-2a. |
| FZ-3 | NP | — | Unchanged. |
| FZ-4, FZ-8 | S | — | Unchanged. |
| FZ-5, FZ-6 | C | — | Unchanged. |
| W-1…W-5, W-11, W-12 | P | — | Unchanged (algebra only). |
| W-6…W-10 | C | — | Unchanged (companion gates conditional). |
| U-1, U-2 | P | — | Unchanged. |
| U-3, U-4 | NP | — | Unchanged as on-chain properties (U-4's mitigation reading stands). |
| U-5 | C | — | CONDITIONAL as a bound; REFUTED as closure (Annex D). Bundler-beneficiary caveat unchanged. |
| U-6 | C | — | Unchanged. |
| U-7 | C | Δ NP→C | §7 treatment implemented + tested (U7-22 + U7RE-5). CAVEAT: full closure still NOT PROVEN (R-23 and F-S1-1 remain; CH-32 and change 8 are now fixed in 8.5.9 — see §3.2). |
| U-8 | NP | — | Unchanged. |
| B2-1 | C | — | Unchanged (depends on B2-9). |
| B2-2 | P | — | Unchanged (exclusion). |
| B2-3, B2-4, B2-10 | C | — | Unchanged. |
| B2-5 | P | — | Unchanged. |
| B2-6 | R | Δ P→R | J3: "missing custody/gate on withdrawStake" is false on the current tree (custody + `nonReentrant` shipped; TN10-6 rebuilt, real EntryPoint). Successor → B2-6r (§4.4). |
| B2-7 | P | **ΔC NP→P** | **J26: the M-A rewire branch is now decided and shipped — branch (A), retire the global read: `checkGlobalCaps` reads `registry.getPolicySpent(policyId)`; `getTotalSpent()` is monitoring-only. Proven by the CH-1/CH-20/CH-32 tests (see CHG-16). The 8.5.6 objection ("branch undecided… not satisfiable as specified") no longer holds. Caveat: preview-stale abort is procedural (N-CFG-2 / N-B29-7).** |
| B2-8 | R | — | REFUTED as stated (CH-3 DELETED as vacuous). CH-7 alone → B2-8b (C). |
| B2-9 | R | — | REFUTED as written (CH-1–CH-11 completeness false). Restatement → B2-9r (§4.4). |
| G-1, G-2, G-3, G-4, G-7, G-9, G-12, G-13, G-14 | P | — | Unchanged, with the carry-forward caveat: G-1/G-2/G-3/G-9 were NOT re-measured standalone on the fixed tree in 8.5.8 (FIX_REPORT §4); the 19B control values were reproduced inside the S1 drift tests (S=994,431 vs A=725,345). G-7 holds on the new measurement (626,371 vs 700k = 10.52%). |
| G-5, G-6 | R | — | Unchanged (REFUTED as bounds/measurements). |
| G-8 | R | Δ C→R | J1: "650k floor clears ≥10%" is false on the fixed tree (3.66% at 8.5.8; **3.64% on the 8.5.9 landed measurement, 626,371 vs 650k**). Measured headroom → POSTOP-FLOOR (§4.4). |
| G-10 | C | Δ NP→C | O-E1, same item as D-12 (see D-12 caveat). |
| G-11 | R | Δ C→R | J2: "Validation floor 300k clears ≥10%" is false on the fixed tree (1.52% at 8.5.8; **1.28% on the 8.5.9 landed measurement, 296,146 vs 300k**). Measured headroom → VAL-FLOOR (§4.4). |
| G-15 | S | — | Unchanged (14B–22B program not executed; N-GAS-1). |

### 4.2 Annex A (8.5.5 rows, 34) after 8.5.9 — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 (was 1/0/4/6/21/2)

| ID | Status | Δ | Note |
|---|---|---|---|
| D-12a | R | Δ NP→R | J4: delivered stored-SHORT_p design proven unimplementable (S1-N2). |
| D-12b | C | Δ S→C | §9b redesign implemented; engages in real handleOps (S1-10). Full PROVEN needs closer 12. |
| U-7a | R | — | Unchanged (count-based detector REFUTED as specified). |
| U-7b | R | — | Unchanged (J19 — claim about the shared architecture; B-1:1 fix recorded in N-B29-7). |
| U-7c | R | — | Unchanged (J19 — claim about the GATE-HOT allowance as specified; §7 min-gate property recorded under U-7). |
| U-7d | R | — | Unchanged (J19 — claim about the per-event rule; cumulative check recorded under U-7). |
| U-7e | P | Δ R→P | J8: "masker cannot recover X" now TRUE for the withdrawal path — structural custody, no `to` (test_u7_maskerCannotRecoverDirectDeposit, U7-22). Bundler-beneficiary caveat stays with U-5. |
| U-7f | P | Δ NP→P | J9: `rebaselineDeposit()` semantics defined in code (owner-only, requires paused, re-runs funding gate + two-sided check) + 4 passing tests. The sharp edge of those semantics is F-S1-1 (OPEN). |
| U-7g | P | — | Unchanged (masking bound, PROVEN). |
| U-7h | C | Δ S→C | §7 treatment implemented + tested (U7-22 + U7RE-5). Same conditions as U-7. |
| U-7i, U-7j | NP | — | Unchanged (J20 — no test evidence for `F_p ≥ 0` or `F_p − R_p ≥ H_p` as on-chain properties in S1's or S2's 8.5.9 work; S3 verified: zero `F_p`/`R_p`/`H_p` references in S2's report and no `F_p` ledger in the tests). |
| U-7k | R | — | Unchanged (J19). |
| B-2″ | S | — | Unchanged (restated, not proven; clause (3) reentrancy now also guarded by `nonReentrant` post-fix — see B2-6r). |
| N-OE1-1 | P | Δ S→P | J10: closer (b) taken in writing — D-1 resolved by the user's fix order (FIX_REPORT §6). Coordinator caveat: "taken in writing" rests on the user's 8.5.9 fix order ("fix the problems"); closer 12 may re-examine. |
| N-OE1-2 | C | Δ S→C | §9b implemented as specified + proven to engage in the real EntryPoint path (S1-10). Full PROVEN needs closer 12. |
| N-U7-1 | D | **ΔC S→D** | J18 re-verified: falsification test F-U7-1 built and run — `test_u7_directDepositIsUnrecorded`, `test_u7_directDepositHaltsValidation`, `test_u7_subDustDirectDepositPasses` (U7-22, all passing in the final suite). Mapping recorded in the test file header + section comments. |
| N-U7-2 | D | **ΔC S→D** | J18 re-verified: F-U7-2 built and run — `test_u7_directDepositCannotInflateWithdrawalAllowance`, `test_u7_withdrawalAboveLedgerAllowanceReverts`, `test_u7_maskerCannotRecoverDirectDeposit`. |
| N-U7-3 | D | **ΔC S→D** | J18 re-verified: F-U7-3 built and run — `test_u7_secondPolicyBindingReverts` (createPolicy on an already-bound paymaster reverts `PaymasterAlreadyBound`). Distinct from the §7 binding item of the same name (D11); the binding item is recorded under CHG-1. |
| N-U7-4 | D | **ΔC S→D** | J18 re-verified: F-U7-4 built and run — `test_u7_miswiredPolicyCannotSpend` (miswired unit's validation reverts `WrongPaymasterBound`; no direct-deposit preamble, but the falsification substance — the miswired unit cannot spend — is demonstrated). |
| N-U7-5 | S | — | J18 re-verified: header mapping exists, but the specified falsification is only partially implemented — no test asserts the `DepositRebaselined` emission (zero references in tests) and no test rebaselines with incoherent defender params. Stays SPECIFIED. |
| N-U7-6 | S | — | J18 re-verified: header mapping exists, but the specified end-to-end interleave (dust-split + interleaved revert-drains → total gross masked drain ≤ ≈0.0603 ether) has no test — `test_u7_dustSplittingTripsCumulativeCheck` covers the dust-split cumulative trip only; the 0.0603 bound is asserted only as a constants check (`test_u7_maskingBoundConstants`). Stays SPECIFIED. |
| N-U7-7 | D | **ΔC S→D** | J18 re-verified: F-U7-7 built and run — `test_u7_bindingNeverClearedOnRevoke`, `test_u7_replacementPolicyNeedsFreshUnit`, `test_u7_secondAllowlistWhileBoundReverts` (second binding impossible under enforced 1:1). |
| N-B29-1, N-B29-2 | D | — | DISCHARGED (tests re-run rebuilt in 8.5.8: TN10-6, TN5b-4, real EntryPoint). |
| N-B29-3 | D | Δ S→D | T-N1 ran 9/9 PASS (two full Option B units, local Foundry). |
| N-B29-4 | C | Δ S→C | J15: N3 closed per-unit (T-N1), FAIL under a shared reservation (CH-17 test). **8.5.9: the shared half is confirmed still open by `test_CH27_sharedDeploymentResidual_oneReservationServesTwoUnits`.** |
| N-B29-5 | P | **ΔC C→P** | **J25: CH-34 one-time `setEntitlementToken` closes the legacy half — the global can no longer be swapped, so legacy policies are no longer exposed to a swap. Proven by `test_CH34_entitlementTokenOneTime`, `test_N5_perPolicyToken_survivesGlobalSwap`, `test_N5_legacyPolicy_followsGlobalSwap`.** |
| N-B29-6 | P | Δ S→P | J16: N6 scoped per-token (`pauseToken`/`unpauseToken`); global `pause()`/`unpause()` + `Pausable` DELETED. |
| N-B29-7 | P | Δ S→P | J16: procedure written (`scripts/DeployPerPolicyUnit.s.sol`) + deployment-tested (TN1-9, local Foundry only). |
| N-B29-8 | S | — | Unchanged (inventory extended to CH-1–CH-41, but closure + independent re-enumeration not done). |
| N-B29-9 | S | — | Unchanged (≈40 transitions still missing). |
| N-GAS-1 | S | — | Unchanged (14B–22B not executed). |
| N-CFG-1 | C | Δ S→C | J11: B-CONFIGURE rewrite delivered (8.5.6 schema doc) + implementation built and tested (CG-34); D-6 sizing pending. |

### 4.3 Annex B (8.5.6 rows, 7) after 8.5.9 — P 4 / C 2 / NP 1 / R 0 / S 0 / D 0 (was 2/1/1/0/3/0)

| ID | Status | Δ | Note |
|---|---|---|---|
| C-1q | P | — | Unchanged. |
| FZ-2a | P | — | Unchanged (103 mutating). |
| N-CFG-2 | P | Δ S→P | J12: per-policy deployment procedure exists as a script and is followed (T-N1); local-only. Coordinator caveat: Atlantic caveat recorded — local Foundry only. |
| N-CFG-3 | NP | — | Unchanged (O-F2 shape decided + implemented, but the re-derivation of D-1/GATE-HOT/D-13 is a re-audit task; S2 draft §1.2 "equivalence shown" is not a proof). |
| N-CFG-4 | C | Δ S→C | J13: stake/native gates resolved as specified except the timelock half — no timelock exists (D-5 pending); `withdrawStake` gained `nonReentrant` (TN10-6), `withdrawNative` gained `amount ≤ B` check. Note that a stricter standard would put it at NOT PROVEN. |
| N-CFG-5 | P | Δ S→P | J14: FG-7 implemented + tested (CG-34, generalised to all caps, applies even when PAUSED). Caveat: FG-7 vs §7 min-gate deadlock (cap removal to zero permanently blocked) — re-audit must decide on a drain-to-zero path. |
| B2-8b | C | — | Unchanged (CH-7 alone; change 17 not implemented — **change 17 IS implemented in 8.5.9 (CHG-17 → P); B2-8b itself is unchanged because it is the CH-7-alone claim, and change 17's implementation is recorded under CHG-17**). |

### 4.4 Annex C — rows first recorded in 8.5.8, finalised in Stage C (30 rows) — P 17 / C 7 / NP 2 / R 0 / S 3 / D 1

**C.1 §9 changes (CHG-1…22)** — the 22 exact proposed code changes (8.5.6 ARCHITECTURE §9) are rowed
here (see D5). "Implemented" = in code on the landed tree + passing tests where stated;
"counted as PROVEN for the implemented mechanism, CONDITIONAL where a condition is stated" (8.5.8
update §4, adopted).

| ID | Change | Status | Evidence |
|---|---|---|---|
| CHG-1 | Binding never cleared | P | Registry `revokePolicy`/`updatePolicy` no longer clear the binding (S2); T-N1. |
| CHG-2 | FG-7 cap-removal guard | P | Generalised to ALL spending/count caps; applies even when PAUSED (CG-34). |
| CHG-3 | (not implemented in 8.5.8/8.5.9) | S | Unchanged — still a specified design. |
| CHG-4 | `setEntitlementToken` deletion | S | NOT implemented — kept as legacy fallback (documented deviation). Superseded in effect by the one-time rule (CH-34, §3.3); the deletion itself never happened. |
| CHG-5 | N8 monitor visibility | P | Satisfied as `SpendRecordFailed` (postOp catch emits it; swallow remains by design). |
| CHG-6 | `getPolicyOfPaymaster` | P | View added (S2). |
| CHG-7 | Funding gate | C | Conditional gate in `depositToEntryPoint` + `fundPolicy()` + `checkFundingGate()` (S1/S3). Condition: gate engages only when a policy is live-bound AND the defender holds nonzero cap, threshold AND window; bootstrap funding ungated; D-6 FEE_CEILING sizing pending. |
| CHG-8 | Pointer setters DELETED | **C (ΔC S→C)** | **J23: deletion NOT implemented (S2 proved `setReservation` deletion unimplementable — circular dependency). The §6-sanctioned freeze alternative IS implemented + tested: `_requirePointersNotFrozen()` + `PointersFrozenWhileFunded`, all four setters, proven by `test_CH28_paymasterPointersFreezeWhileBoundAndFunded`. Freeze engages only once bound AND (deposit > 0 OR live reservations) — documented deviation from S2's deposit-only draft. Residual: broken registry/reservation pointer → abandon unit (redeploy).** |
| CHG-9 | `DepositRecorded` | P | Emitted in `depositToEntryPoint` + `fundPolicy` (S2). |
| CHG-10 | No-`to` withdrawals (1) | P | Recipient is `custodyRecipient()` by construction (S2). |
| CHG-11 | No-`to` withdrawals (2) | P | `withdrawStake` gained `nonReentrant` (S2; TN10-6). |
| CHG-12 | No-`to` withdrawals (3) | P | `withdrawNative` gained explicit `amount ≤ B` check (S2). |
| CHG-13 | Allowlist freeze split | C | Implemented in code (`PolicyAllowlistFrozenWhileFunded` error + revert site, library :1123) but NO test executes the freeze-split path — S3 grepped the final tree: zero test references to the error. The closest test (`test_u7_secondAllowlistWhileBoundReverts`) exercises the WrongPaymasterBound/second-binding path, not the split. CONDITIONAL: engagement unproven. (J22 — closer 12 must test the split itself; if it fails, CHG-13 moves to NOT PROVEN.) |
| CHG-14 | Rebaseline as funding event | P | Re-runs funding gate + two-sided check before re-anchoring (S2). The sharp edge is F-S1-1 (OPEN). |
| CHG-15 | `SpendRecordFailed` | P | Already satisfied — postOp `recordSpend` try/catch already emits it (S2). |
| CHG-16 | Defender `setRegistry` deletion + M-A rewire | **P (ΔC S→P)** | **`setRegistry` DELETED; `registry` immutable; defender stores `policyId` immutable; `checkGlobalCaps` reads `registry.getPolicySpent(policyId)`. Proven by `test_CH1_CH20_checkGlobalCapsReadsBoundPolicyOnly`, `test_CH32_recordSpendInflationHaltsOnlyItsOwnPolicy`, `test_TN1_CH1_residual_globalTotalCoupling` (flipped).** |
| CHG-17 | Stream `setRegistry` deletion | **P (ΔC S→P)** | **`setRegistry` DELETED; `registry` immutable; `onlyPolicyPaymaster` spend gate. Proven by `test_CH36_onlyPolicyPaymasterCanDebitStream`, `test_CH25_registryCannotDebitStream`, `test_registryPointerIsConstructorFixed`.** |
| CHG-18 | (already satisfied) | P | Verified satisfied, no code change (S3). (See D3 — the update's §3 lists it as not implemented; §1 is right.) |
| CHG-19 | NFT `setTokenPolicy` delete + per-token pause | P | `setTokenPolicy` deleted; `pauseToken`/`unpauseToken` added (S3). |
| CHG-20 | TrustRegistry exclusion | S | NOT implemented as a tested change in 8.5.8 or 8.5.9. S2 flipped the `GASPASS_DEPLOY_TRUST` default (1→0) in `DeployGasPass.s.sol`, but no test runs `DeployGasPass` — no test evidence, so no reclassification. |
| CHG-21 | Deploy script | P | `scripts/DeployPerPolicyUnit.s.sol` (S3) — new script instead of rewriting `DeployGasPass.s.sol` (divergence, flagged). |
| CHG-22 | SDK no change | **P (ΔC S→P)** | **J24: ABIs regenerated in 8.5.9 (S1) and SDK vitest is 142/142; the 8.5.8 staleness is resolved. SDK src + app typechecks clean. (The 30 `typecheck:examples` errors are pre-existing at HEAD `718885b` and out of scope — see §8.)** |

CHG subtotal: P 16 (1,2,5,6,9,10,11,12,14,15,16,17,18,19,21,22) / C 3 (7,8,13) / S 3 (3,4,20).

**C.2 New findings and restatement rows (8 rows)**

| ID | Item | Status | Evidence |
|---|---|---|---|
| F-S1-1 | Out-of-band gaps UNRECOVERABLE — permanent brick + donation griefing | **P, flagged OPEN** | PROVEN by test (S1 test 8 sticky halt; test 9 in-band adoption; boundary exactly δ = 0.001 ether). ANY permissionless direct deposit above δ permanently bricks the paymaster for that policy. Decision (a) fail-closed + monitoring + redeploy vs (b) owner override — **PENDING, do NOT decide here**. |
| F-858-1 | Paymaster exceeds EIP-170 limit — deployment blocker | **D (ΔC P→D)** | **DISCHARGED in 8.5.9: paymaster landed at 24,510 B (S3 re-measured `forge build --sizes`; margin 66 B — FLAG the thin margin); library 19,507 B; size regression test `Phase859SizeLimit.t.sol` 2/2 passing; SDK vitest 142/142 (was 82/60-skipped/7-failed at 8.5.8). S1's scratch figure was 24,336 B (margin 240 B) — the landed tree is 174 B larger because the coordinator's integrated freeze was added after S1's measurement. Residual risk: any future growth re-opens it; the size test is the guard. Atlantic enforcement UNVERIFIED.** |
| H-HALT-DEV | `FUNDING_HALT_BOUND` = 0.06 ether (code) vs 0.03941 ether (8.5.4 R1 design) | NP | J7: the 0.06 value's correctness is NOT PROVEN; it is load-bearing for S2's design (0.0591 ether interleave bound fits just under it) and needs adjudication. (The 8.5.8 update's §4 lumps this as CONDITIONAL — disagreed; the deviation is a fact, its correctness is unproven.) |
| VAL-FLOOR | Validation worst-case vs 300k floor (fixed tree) | C | **Re-measured Stage C (Method A, landed tree): 296,146 vs 300,000 — passes with 1.28% headroom (3,854 gas).** CONDITIONAL: one validation-path addition away from breaking the floor. (8.5.8: 295,431 / 1.52%.) |
| POSTOP-FLOOR | PostOp worst-case opReverted vs 650k floor (fixed tree) | C | **Re-measured Stage C (Method A, landed tree): 626,371 vs 650,000 — passes with 3.64% headroom (23,629 gas).** CONDITIONAL: thin headroom; 700k floor retained (G-7 holds at 10.52%). (8.5.8: 626,208 / 3.66%.) |
| D-3r | Corrected bound `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask` (restatement of D-3, rule 6) | C | Implemented in code (prefund-aware two-sided check + exact-charge reconstruction) and exercised by S1-10 + U7-22 + U7RE-5. Mathematical re-derivation from the new E_p definition is a re-audit task (closer 12). D-4's 0.00403-ether margin must NOT be used. |
| B2-9r | Enumeration completeness, restated over CH-1–CH-41 (restatement of B2-9, rule 6) | NP | Inventory extended to CH-1–CH-41 (CH-16 PASS); N1/N2 demonstrated (TN1-9); N3/N5/N6 closed where implementable; **CH-1/CH-20/CH-32, CH-25/26/27-transfer/28/29/34/36 fixed in 8.5.9 (see §3.3)**. Completeness NOT PROVEN: manual enumeration; dynamic-call paths, ERC-1155 callbacks, off-chain actors, EntryPoint trust, future wiring unresolved (8.5.6 §6). B-2″ stays SPECIFIED. |
| B2-6r | Stake isolation now holds via custody + `nonReentrant` (successor of B2-6, rule 6) | C | TN10-6 rebuilt against the REAL canonical EntryPoint v0.7.0 (propagate/catch/looped re-entry all withdraw exactly 1 ether once; cross-function `withdrawFromEntryPoint(0)` from inside `withdrawStake` now reverts `ReentrancyGuardReentrantCall`). CONDITIONAL: full B-2 clause (b) needs closer 12. |

C.2 subtotal: P 1 (F-S1-1) / C 4 (VAL-FLOOR, POSTOP-FLOOR, D-3r, B2-6r) / NP 2 (H-HALT-DEV, B2-9r) / D 1 (F-858-1).

## 5. Discrepancies found and fixed (D1–D12 — all resolved in this ledger)

- **D1 — B-DRAIN §9b "old" value wrong.** The update's §1 says B-DRAIN §9b was CONDITIONAL PASS in
  8.5.6. Both ledgers say SPECIFIED: 8.5.6 Annex A row D-12b ("SPECIFIED") and 8.5.5 ledger line 52
  ("SPECIFIED — stateless validation-time gap check; disposable prototype engages"). The reclassification
  itself (→ CONDITIONAL, implemented + tested) is sound; only the stated old value is wrong.
  **Resolved:** D-12b is rowed S→C here with the correct old value.
- **D2 — D-3 (T1) "old" value matches no row.** The update says D-3 was SPECIFIED in 8.5.6 (Thm T1).
  In the 8.5.6 baseline, D-3 is REFUTED as stated; the corrected bound was described in §3 but never
  given a row (rule 6 restatement row missing). The update's D-3 row is about the restatement, not the
  row. **Resolved:** D-3 stays REFUTED as stated; new row D-3r carries the restatement.
- **D3 — Change 18 listed both ways.** Update §1 lists Change 18 as IMPLEMENTED (verified satisfied,
  no code change); §3 lists 18 among "not implemented in this phase". §1 is right; §3's inclusion is
  sloppy. **Resolved:** CHG-18 is rowed PROVEN (verified satisfied).
- **D4 — Channels folded into counts.** Update §4 counts N1/N2 "under PROVEN" and N3/N5/N6/N10 as
  "CLOSED". N1–N6/N10 are channel inventory (8.5.6 Annex C), not obligation rows, and 8.5.6 §1 rule 4
  forbids folding them into obligation totals. **Resolved:** the closures are recorded here in their
  covering rows (N-B29-3…7, N-CFG-2, B2-6/B2-6r) and in §3.3 as channel-level entries, never in the
  obligation totals.
- **D5 — §9 changes treated as rows that never existed.** Update §4 moves "F-U7-3 + changes
  1/2/5/6/7/9/10/11/12/13/14/15/18/19/21 SPECIFIED → IMPLEMENTED", but the 22 §9 changes were never
  rows in the 130-row ledger. **Resolved:** they are rowed here (Annex C, CHG-1…22, §4.4).
- **D6 — Test-count errors.** The 8.5.8 test-results file states "105 new tests" and "U7FundingLedger
  21/21". Measured: **106 new tests in the 8 new files; U7FundingLedger is 22/22** (S3_BASELINE.md
  §3.2). Sergeant 2's U-7 evidence is therefore 27/27 (22 + 5), not 26/26. The full-suite total
  (708) was unaffected. **Resolved:** the 8.5.9 test-results file uses 106 / 22 / 27; the 8.5.8
  "105" / "21/21" figures are not quoted anywhere in 8.5.9.
- **D7 — G-8/G-11 left untouched although contradicted.** The update's §2 adds new CONDITIONAL rows
  for the floor headrooms but does not touch G-8 ("650k floor clears ≥10%") or G-11 ("Validation floor
  300k clears ≥10%"). Measured on the fixed tree: 626,208 vs 650k = **3.66%** headroom; 295,431 vs
  300k = **1.52%** headroom — neither clears ≥10%. **Resolved:** both moved to REFUTED as stated,
  with the measured-headroom rows VAL-FLOOR / POSTOP-FLOOR. (G-7, the 700k floor, still holds:
  626,371 vs 700k = 10.52% on the 8.5.9 measurement — stays PROVEN.)
- **D8 — B2-6 left untouched although N10 was closed.** The update reclassifies N10 to CLOSED but
  does not touch B2-6 ("isolation FAILS for stake (missing custody/gate on withdrawStake)", PROVEN as
  a negative). The custody + `nonReentrant` fix is the same fact as the N10 closure; leaving B2-6
  PROVEN alongside N10 CLOSED is contradictory. **Resolved:** B2-6 → REFUTED as stated (as a
  description of the current tree) and B2-6r CONDITIONAL (J3).
- **D9 — "B-DRAIN v2 (delivered) REFUTED (unchanged)" is not unchanged.** The 8.5.5/8.5.6 ledgers have
  the delivered design at D-12a NOT PROVEN, not REFUTED. The REFUTED status itself is right (stored
  `SHORT_p` unwritable, S1-N2); the "unchanged" is wrong. **Resolved:** D-12a is rowed NP→R (J4).
- **D10 — O-E1/U-7 CONDITIONAL rests on adoption, not on the rows as written.** The update states this
  honestly in its evidence column (trigger still NOT PROVEN; full closure still NOT PROVEN). **Resolved:**
  this file keeps the CONDITIONAL statuses and records the row-as-written caveat on each row, so a later
  reader cannot mistake CONDITIONAL for "the trigger / closure is proven".
- **D11 — F-U7-3 name collision.** The update's "F-U7-3" (§7 binding "bound once, forever") collides
  with Annex A row N-U7-3 (falsification test F-U7-3, SPECIFIED). They are different items. No ledger
  row exists for the §7 binding item. **Resolved:** the binding evidence is recorded under CHG-1
  (Change 1, PROVEN) + T-N1; N-U7-3 is the falsification test, discharged in Stage C on its own
  evidence (J18). The collision should be renamed in a future revision (suggest: F-U7-3-BIND vs
  F-U7-3-TEST) or the binding item rowed explicitly.
- **D12 — Stage B draft §5.4 header typo (found in Stage C).** The draft's §5.4 header states Annex C
  as "P 16 / C 5", but its own subtotals give P 15 / C 6 (CHG 13/2 + C.2 2/4), and the draft's §7
  comparison table correctly states P 15 / C 6. The header was a typo; the §7 table and the grand
  total (53/50/15/17/22/3 = 160) were correct. **Resolved:** this file uses P 15 / C 6 as the Stage B
  Annex C baseline (§2.2).

## 6. Judgment calls and adjudications

### 6.1 J1–J22 (Stage B, coordinator-adjudicated — ALL ACCEPTED as S3 proposed)

The coordinator adjudicated every Stage B call as S3 proposed. Each entry below records S3's call and
the coordinator's decision. Overturning any of them changes the §2 counts, so the decisions are
recorded here with the final ledger.

- **J1 — G-8 C→R. ACCEPTED.** "650k floor clears ≥10%" is false on the fixed tree (3.66% at 8.5.8;
  3.64% on the 8.5.9 measurement). Precedent: D-3/C-1/FZ-2 were moved to REFUTED as stated when their
  claims proved false. Counter-reading (keep C, record 3.66% in the evidence column) was rejected:
  the row's claim is the ≥10% clearance; it fails on the shipping binary.
- **J2 — G-11 C→R. ACCEPTED.** Same reasoning as J1 (1.52% at 8.5.8; 1.28% on the 8.5.9 measurement
  vs the claimed ≥10%).
- **J3 — B2-6 P→R + new B2-6r C. ACCEPTED.** The "missing custody/gate" description is false on the
  current tree. Counter-reading (keep B2-6 PROVEN as a historical negative about the 8.5.4 tree) was
  rejected: the ledger tracks the current tree.
- **J4 — D-12a NP→R. ACCEPTED.** The delivered stored-SHORT_p design is proven unimplementable
  (S1-N2: stored `SHORT_p` unwritable, `resetCap()` cannot clear), so "halt engages after the trigger"
  is unsatisfiable for the delivered design. Same logic as U-7a (REFUTED as specified).
- **J5 — B2-9 stays R + new B2-9r NP (rule 6). ACCEPTED** vs the update's literal B2-9 R→NP. The
  literal move silently rewrites the row's claim from "CH-1–CH-11 is complete" to "CH-1–CH-41
  completeness is unproven". Rule 6 forbids silent rewrites.
- **J6 — D-3 stays R + new D-3r C (rule 6). ACCEPTED** vs the update's literal D-3 S→C. Same reasoning
  as J5; additionally the update's stated old value (SPECIFIED) matches no row.
- **J7 — H-HALT-DEV NP. ACCEPTED** vs the update's §4 lumping as CONDITIONAL. The deviation (0.06 in
  code vs 0.03941 in design) is a fact; the claim "0.06 is the correct H_halt" is unproven and needs
  adjudication. CONDITIONAL would imply the bound passes subject to a stated condition; no condition is
  stated that would make 0.06 correct — the adjudication itself is the open question.
- **J8 — U-7e R→P. ACCEPTED.** The property ("masker cannot recover X" via withdrawal) is now true in
  all deployments because the mechanism (arbitrary `to`) no longer exists in the code. Distinguished
  from J19 by the code-level vs topology-level principle (§1 rule 7).
- **J9 — U-7f NP→P. ACCEPTED.** `rebaselineDeposit()` semantics are defined in code + 4 passing tests.
  The sharp edge of those semantics is recorded separately as F-S1-1 (OPEN), which is not a reason to
  keep the "semantics defined" row unproven.
- **J10 — N-OE1-1 S→P. ACCEPTED, with the caveat recorded** that "taken in writing" rests on the
  user's 8.5.9 fix order ("fix the problems"); closer 12 may re-examine. If the fix order is judged
  too informal to count as "taken in writing", this row reverts to SPECIFIED and O-E1's CONDITIONAL
  status should be re-examined.
- **J11 — N-CFG-1 S→C. ACCEPTED.** The rewrite is delivered (8.5.6) and its implementation is built +
  tested (8.5.8); D-6 sizing pending is the stated condition.
- **J12 — N-CFG-2 S→P. ACCEPTED, with the Atlantic caveat recorded** — local Foundry only. Procedure
  exists as a script and is followed by T-N1; "followed" is demonstrated on local Foundry only, never
  on Atlantic (no deployment in this phase).
- **J13 — N-CFG-4 S→C. ACCEPTED; note that a stricter standard would put it at NOT PROVEN.**
  Stake/native resolution implemented except the timelock half (no timelock exists). If the
  coordinator had required the timelock half for any pass-class status, this row would go to
  NOT PROVEN instead.
- **J14 — N-CFG-5 S→P. ACCEPTED, FG-7 deadlock caveat recorded.** FG-7 implemented + tested. Caveat:
  FG-7 vs §7 min-gate deadlock (cap removal to zero permanently blocked) — re-audit must decide on a
  drain-to-zero path.
- **J15 — N-B29-4/5 S→C. ACCEPTED.** Both are half-closed by construction (per-unit / per-policy
  closed, shared / legacy open). PROVEN would overstate; NOT PROVEN would understate the implemented
  half. **Stage C update:** N-B29-5 moves C→P (J25) because CH-34 closed the legacy half; N-B29-4
  stays C (the shared half is confirmed still open in 8.5.9).
- **J16 — N-B29-6 S→P; N-B29-7 S→P. ACCEPTED, N-B29-7 local-Foundry caveat recorded.** Both satisfied
  as written. N-B29-7's deployment-testing is local-Foundry only.
- **J17 — C-3/C-6 NP→C, not P. ACCEPTED.** ADDON_GAS is PROVISIONAL, D-6 FEE_CEILING sizing is
  pending, and the gate engages conditionally. PROVEN would require an unconditional, fully-sized gate.
- **J18 — N-U7-1…7: Stage B STAY SPECIFIED; Stage C PARTIALLY DISCHARGED (see §6.2).** The coordinator
  accepted the Stage B call (no mapping found in S2's report) with the instruction to verify by
  grepping S2's report AND the U7 test file, moving rows to DISCHARGED ONLY if an explicit mapping
  with test names cited is found. S3's Stage C verification is recorded in §6.2.
- **J19 — U-7b/c/d/k stay R. ACCEPTED.** These rows state claims about the OLD architecture/mechanisms
  (shared deposit double-count, GATE-HOT allowance inflation, per-event-rule evasion, cross-policy
  consistency under the singleton). Those claims remain true as findings about that architecture. The
  B-1:1 / §7 fixes are recorded in the covering rows (N-B29-7, U-7, U-7h), not by rewriting history.
  Distinguishing principle: code-level removal of a mechanism (J8) reclassifies the row; a topology /
  procedure change does not rewrite a finding about the old topology.
- **J20 — U-7i/j stay NP. ACCEPTED.** No S1/S2 evidence for `F_p ≥ 0` or `F_p − R_p ≥ H_p` as
  on-chain properties was found in S2's report; **S3 verified in Stage C: zero `F_p`/`R_p`/`H_p`
  references in S2's report, and no `F_p` ledger in the tests** (the 8.5.6 row notes already record
  "no `F_p` ledger exists in shipped code").
- **J21 — F-S1-1/F-858-1 counted under PROVEN with OPEN flag. ACCEPTED** — the convention is stated
  explicitly in §1: PROVEN is the epistemic status of the claim; OPEN is a workflow flag, not an
  epistemic class. (F-858-1 has since moved to DISCHARGED in Stage C; the flag is gone with the move.)
- **J22 — CHG-13 C, not P. ACCEPTED.** Implemented in code, but the freeze-split behavior is never
  executed by any test. **S3 re-verified in Stage C on the final tree:** zero test references to
  `PolicyAllowlistFrozenWhileFunded`; the 8.5.9 CH-28 freeze test uses a DIFFERENT error
  (`PointersFrozenWhileFunded`) and does not cover the allowlist split. Closer 12 must test the split
  itself; if it fails, CHG-13 moves to NOT PROVEN.

### 6.2 J18 re-verified in Stage C (partial discharge — coordinator may overturn)

The coordinator accepted J18 (stay SPECIFIED) because its check of S2's report found NO mapping from
S2's U7 tests to F-U7-1…7, and instructed S3 to verify by grepping S2's report AND the U7 test file,
moving rows to DISCHARGED ONLY if an explicit mapping with test names cited is found.

S3's verification:
- **S2's report:** confirmed — zero mentions of `F-U7` / `F_U7` / `N-U7`. The coordinator's check was
  correct as far as it went.
- **The U7 test file (`tests/security/U7FundingLedger.t.sol`): the mapping EXISTS and is explicit.**
  The file header states the file is the "Falsification tests for the enforceable §7 mechanism (8.5.5
  §10.4, F-U7-1..F-U7-7)", and section headers map each item to named tests (see §3.2 for the full
  mapping). S3 in Stage B missed the in-file comments; the mapping was recorded by S2 in 8.5.8, in the
  test file rather than in the 8.5.9 report.
- **Substance check (evidence standard: a header comment is a test specification, not a test result):**
  S3 read each named test against the 8.5.5 §10.4 specification (`PHASE_8_5_5_U7_CLOSURE.md:235-241).
  Five of the seven implement the specified falsification directly and pass in the final suite → **N-U7-1,
  N-U7-2, N-U7-3, N-U7-4, N-U7-7 move S→D**. Two do not implement the specification as written →
  **N-U7-5 and N-U7-6 stay SPECIFIED** (see §3.2 for the clause-by-clause reasons: no
  `DepositRebaselined` emission assertion and no incoherent-defender-params rebaseline test; no
  end-to-end interleave bound test).

This is the one place where Stage C goes beyond the coordinator's mapping check and applies the
evidence standard to the substance of the mapping. If the coordinator judges the header mapping alone
sufficient for all seven, N-U7-5/6 move to DISCHARGED (counts would become P 57 / C 50 / NP 14 /
R 17 / S 11 / D 11). If the coordinator judges the header mapping insufficient for any of the five,
those rows revert to SPECIFIED.

### 6.3 New Stage C judgment calls (J23–J26 — for the coordinator to confirm)

- **J23 — CHG-8 S→C, not P.** The row's literal claim is "pointer setters DELETED"; deletion never
  happened. What shipped is the §6-sanctioned freeze alternative, implemented and tested. CONDITIONAL
  (not PROVEN) reflects the literal claim vs the shipped alternative, the stated engagement condition
  (bound + funded/reserved), and the documented residual (broken pointer → abandon unit). The
  coordinator called Change 8 "IMPLEMENTED in 8.5.9" — this call does not dispute that; it records the
  status under the row as written.
- **J24 — CHG-22 S→P.** The row's claim is "SDK no change"; in 8.5.9 the SDK ABIs were regenerated
  and the SDK is green (142/142) with clean typechecks, resolving the 8.5.8 staleness the row recorded.
  The 30 `typecheck:examples` errors are pre-existing at HEAD `718885b` (verified by S3 against the
  baseline worktree: also 30, same files and counts) and are NOT part of the 8.5.9 gate, so they do not
  block the move.
- **J25 — N-B29-5 C→P.** CH-34's one-time `setEntitlementToken` closes the global swap for legacy
  policies too, so the row's stated condition ("legacy policies remain exposed to the global swap") no
  longer holds. The tests prove the swap attempt reverts and both policy kinds keep validating.
- **J26 — B2-7 NP→P.** The M-A rewire branch is decided (retire the global read) and shipped with
  tests. The 8.5.6 objection was the undecided branch; with the branch chosen and implemented, the
  row's condition is satisfied. Caveats (monitoring-only `getTotalSpent`, procedural preview-stale
  abort) are recorded on the row and covered by N-CFG-2 / N-B29-7 (both PROVEN with local-only caveats).

## 7. NOT reclassified / still open

Open items carried forward (unchanged in substance unless noted):

- **F-S1-1 (OPEN — owner decision pending).** PROVEN by test; the decision (a) fail-closed + monitoring
  + redeploy vs (b) owner override is pending. Do NOT decide here.
- **R-23 (Critical OPEN — pause-drain).** No on-chain fix exists. Re-measured on the landed tree
  (victim 398,685 gas, operator net −139,804 gwei at 1 gwei — grief still net-negative for the
  operator). Mitigations: §9b halt + key separation.
- **CH-27 shared-deployment residual.** One reservation serving two units (singleton topology); fix is
  per-unit reservations (T-N1). Documented by test, not fixed.
- **CH-30 / CH-33.** Residual by design (guardian asymmetry; sponsor powers; D-5 timelock pending).
- **Change 8 deletion.** Never implemented as specified (circular dependency); the freeze alternative
  shipped instead (CHG-8 → C). The deletion itself remains unimplemented.
- **setPolicyAllowed auto-wire.** Deferred by the coordinator (proposal only, not applied).
- **D-3–D-6 (PENDING — defaults adopted, owner decision pending).** D-3r is CONDITIONAL; D-4, D-5 are
  CONDITIONAL; D-6 is NOT PROVEN.
- **N1/N2/N3/N5 under the singleton (FAIL).** The singleton topology is superseded by the per-policy
  procedure (T-N1), not repaired in place.
- **H_halt deviation (NOT PROVEN — needs adjudication).** 0.06 ether in code vs 0.03941 ether in the
  8.5.4 R1 design.
- **CHG-13 freeze-split (CONDITIONAL — engagement unproven).** Closer 12 must test the split itself.
- **N-U7-5 / N-U7-6 (SPECIFIED).** Specified falsifications only partially implemented (see §6.2).
- **N-B29-8 / N-B29-9 / N-GAS-1 (SPECIFIED).** Inventory closure, transition coverage, and the
  14B–22B program not done.
- **N-CFG-3 (NOT PROVEN).** Re-derivation of D-1/GATE-HOT/D-13 is a re-audit task.
- **CHG-3 / CHG-4 / CHG-20 (SPECIFIED).** Not implemented (CHG-4's effect is superseded by the CH-34
  one-time rule; CHG-20's default flip has no test evidence).
- **B2-9r (NOT PROVEN).** Enumeration completeness over CH-1–CH-41.
- **VAL-FLOOR / POSTOP-FLOOR (CONDITIONAL — thin headroom).** 1.28% / 3.64% on the landed tree.
- **F-858-1 residual risk (DISCHARGED, margin flagged).** 66-byte margin; any future growth re-opens
  it; the size regression test is the guard. Atlantic EIP-170 enforcement UNVERIFIED.
- **Closer 9 stays PARTIALLY DONE.** The 2-row shortfall against the claimed 89 remains unexplained by
  this recount: the 8.5.5 master table's 85 rows vs the re-audit's 89 rows is a mapping gap in the
  8.5.5 ledger itself, not something 8.5.9 evidence can repair. Only a re-write of the 8.5.5 tables
  (or the re-audit) closes it.
- **Closer 12 (fresh independent re-audit) has not run.** The verdict stays FAIL until it passes.

## 8. Stage C appendix — final verification results (S3, landed tree)

All measurements below are S3's own, taken on the landed tree (HEAD `718885b` + uncommitted 8.5.9
work) unless stated otherwise. Full detail, per-suite tables, and logs are in
`PHASE_8_5_9_TEST_RESULTS.md` (same directory). Raw logs are under `~/workspace/859-s3-work/`.

| Check | Result | Coordinator's number | S3 verdict |
|---|---|---|---|
| Forge full suite (`--fuzz-runs 256`) | **718 passed / 0 failed / 2 skipped (720 total), 44 suites, exit 0** | 718/0/2, 44 suites | ✓ EXACT match |
| Contract sizes (`forge build --sizes`, exit 0) | Paymaster **24,510 B (margin 66)**; Lib 19,507; Registry 19,311; NFT 7,716; Reservation 11,154; Stream 5,694; Defender 10,594; TrustRegistry 6,253 | all eight identical | ✓ EXACT match (all eight) |
| Gas, Method A (`GasProfilesPhase84Test`) | Validate worst-case **296,146** vs 300k (headroom 3,854 = 1.28%); postOp worst-case opReverted **626,371** vs 650k (headroom 23,629 = 3.64%); revoke-tripwire postOp **604,219**; 700k floor retained (626,371 < 700k) | 296,146 / 626,371 / 604,219 | ✓ EXACT match (all three) |
| SDK vitest | **142 passed / 0 failed, 11 files** | 142/0, 11 files | ✓ EXACT match |
| SDK src typecheck | Clean, exit 0 | clean | ✓ match |
| App/dashboard typecheck | Clean, exit 0 | clean | ✓ match |
| SDK examples typecheck | **30 errors, exit 2** | 30 errors, pre-existing | ✓ match — S3 verified against the pristine baseline worktree (HEAD `718885b`): also 30, same files and per-file counts. One error message's text differs (TS2740 lists 18 vs 17 properties — the regenerated ABI added the `entitlementToken` field); same error, same site. **Honest note: examples typecheck was never green and is NOT part of the 8.5.9 gate; do not claim it clean.** |
| OE1 drift (landed tree) | Steady-state 1,030 gas/op; first-op 2,722; cumulative SHORT_obs after 5 ops within the 11,000 budget (test passes) | (S1's numbers) | ✓ match S1 exactly |
| R-23 measurement (landed tree) | Victim charge **398,685 gas**; bundle tx gas **538,489**; operator net at 1 gwei **−139,804 gwei** | victim 387,961; bundle 527,272; net −139,311 | ⚠️ **DIFFERS** — S2 measured pre-integration (baseline + S2 patch only); the landed tree costs ~11k gas more (library DELEGATECALL overhead). Economics UNCHANGED (operator still loses money). S3's landed-tree numbers are the Stage C record. |
| Freeze-migration inventory | **15 test functions** directly call the new harness helpers (`freshPaymasterWith` / `createActivePolicyOnPaymaster*`), **32 call sites** across 6 test files; 25 test functions touch any freeze-migration marker (including 10 pre-existing direct `new GasPassPaymaster(` constructions) | "23-test freeze migration" | ⚠️ **Count not reproduced** under either definition (15 direct / 25 with pre-existing constructions). Minor inventory note only — the freeze itself is proven by the CH-28 test and the suite is green. |
| S1 paymaster size | Landed **24,510 B** | (S1 reported 24,336 B) | ⚠️ **Differs by +174 B** — S1 measured a pre-freeze scratch copy; the coordinator's integrated freeze added 174 B. Margin is 66 B, not 240 B. Recorded on the F-858-1 row. |
| Deleted test | `test_regression_stream_controllerRemovedPostOpReverts` deleted; NOTE in `Remediation.t.sol:211-219` documents the reason (scenario unimplementable by construction under the freeze) | deleted, documented in Remediation.t.sol | ✓ match. Reconciliation: 708 + 9 (S2) + 2 (S1 size tests) − 1 (deleted) = 718. ✓ |
| `setPolicyAllowed` auto-wire | **NOT applied** — no `DefenderParamsNotConfigured` symbol anywhere in the landed tree | deferred | ✓ match |

Stage C re-verification notes (what S3 itself grepped/read, not taken on trust):
- `PolicyAllowlistFrozenWhileFunded`: code only (library error + revert site + paymaster duplicate
  declaration); zero test references — J22 confirmed, CHG-13 stays CONDITIONAL.
- `PointersFrozenWhileFunded`: error + `_requirePointersNotFrozen()` + all four setters +
  `test_CH28_paymasterPointersFreezeWhileBoundAndFunded` (all four setters revert, pointers unchanged).
- F-U7 mapping: S2's report has zero `F-U7` mentions; the mapping lives in the U7 test file header +
  section comments — J18 re-verified, partial discharge (§6.2).
- `F_p`/`R_p`/`H_p`: zero references in S2's report — J20 confirmed, U-7i/j stay NOT PROVEN.
- All 15 key S2 tests (CH-1/20/32, CH-26 ×2, CH-29 ×2, CH-34, CH-25/36, CH-27, R-23, FG-7 deadlock,
  CH-27 residual, TN1 CH-1 flip, CH-28 freeze) show `[PASS]` in the final full-suite log.
- The 2 skipped forge tests are the live-gate skips in `NetworkSafetyGateRpc.t.sol`
  (`test_liveFullGatePassesAgainstAtlantic`, `test_livePaymasterWithoutCodeRejected` — skip unless
  `GASPASS_LIVE_GATE_TEST=1`; live tests are prohibited in this phase).

*End of ledger. No repo file modified by S3 except the two deliverables in the repo root; no
transaction, key, or PHRS used; $0. Counts recomputed from the tables in §4; recount logic: one row,
one leading-token status; channels never folded in; restatements are new rows (rule 6). Verdict stays
FAIL until closer 12 passes.*
