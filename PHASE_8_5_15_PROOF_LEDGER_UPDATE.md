# Phase 8.5.15 — Proof Ledger Update

**Base:** Closer 13 headline, `PHASE_8_5_14_PROOF_LEDGER.md` §2.5:
**169 ids — P61 / C50 / NP14 / R17 / S13 / D14.**
**Phase 8.5.15 headline (coordinator-adjudicated): 169 ids — P57 / C50 / NP14 / R17 / S13 / D18.**
No new ids added; no id removed. Four P→D moves. D-13 stays C; N-CFG-3 stays NP.

## 1. Recount verification

`scripts/recount_ledger.py` was re-run by the coordinator on the merged
tree: **exit 0, every claimed checkpoint reproduced exactly** (8.5.9 base
160 ids P57/C50/NP14/R17/S13/D9; 8.5.10 → P58/C49; 8.5.11 unchanged;
8.5.12 +6 P rows → 166 P64/C49; 8.5.13 S3-only → 166 P62/C50/NP13/R17/
S13/D11). Sergeant 3 independently read the script in full, ran it, and
hand cross-checked §4.1 (57 rows → 89 ids via grouped cells), §4.2
(32→34), §4.3 (7→7), §4.4 (30→30), and re-applied the Closer 13 step
arithmetic to reach 169 P61/C50/NP14/R17/S13/D14 exactly. The script's
documented limitation stands: it does not apply the S1/S2 8.5.13 moves
(coordinator merges them — done in the 8.5.13 ledger file: 166
P58/C50/NP13/R17/S13/D15).

Closer 13 step arithmetic (verified by S3, re-checked by the
coordinator): 166 P58/C50/NP13/R17/S13/D15 → N-CFG-3 C→NP → D-13 P→C →
C12-05 D→P → +3 C14 rows = **169 P61/C50/NP14/R17/S13/D14**. Exact.

## 2. Status moves in 8.5.15 (coordinator-adjudicated)

| Row | Move | Evidence |
|---|---|---|
| C12-05 (CH-10 binding-time instance) | **P → D** | S2's fix: binding-time `ZeroMaxSpendPerTx` stays fixed (test green) AND the DRAFT-update end state is closed from both directions (pre-funded: update reverts; unfunded: policy can reach bound+ACTIVE+zero-cap but can never be funded — legacy, gated, rebaseline all reject). 8/8 S2 tests pass on the fixed tree, 4/8 fail on base (S2 via `git stash`; S3 independently re-ran 8/8 on `f608452`, 4/8 fail on base). |
| C14-01 (CH-49) | **P → D** | S1's one-line stipend. Burn delta 9 (≤ 5,000 bound) on fixed code vs 140,123 on old code. Fail-on-old / pass-on-fixed proven on pristine `a6f0741`. Coordinator re-ran the test on the merged tree: 382,459 (60k burn) vs 382,468 (200k burn). |
| C14-02 (CH-50) | **P → D** | S2's fix (see C12-05 evidence — same 8 tests, incl. the exact 0.307-ether reproduction now reverting). The 8.5.13 residual sliver (bind-nonzero → update-to-zero while UNFUNDED → reactivate → legacy-fund with a never-configured defender) is closed by legs (a)+(b). |
| C14-03 (CH-51) | **P → D** | S1's validation fix (window M2 304,564 → 284,416; W2 AA36 on old code, PASS on fixed) + real-EP production proof that the shipped 196k/30k stipends suffice (W1: records land at 650k declared) + coordinator probe proving the second record (recordStreamDailySpend, `getDailySpent > 0`) lands via `handleOps` at 400k and 300k validation. The 220k/50k stipend raise was measured and rejected (691,027 > 650k floor). The forge-direct postOp failure (671k) is documented as a measurement artifact, not a production failure — see the fix report §1/§5. |
| D-13 | **stays C** | S3's fixed-code re-derivation (§8 of the S3 report): the sliver test fails on the fixed tree as predicted, but the degraded δ/2 bound is NOT proven — the tail bound is (e + δ)/2 with residue e unproven (P13-03). A narrowed gap is not a proof. |
| N-CFG-3 | **stays NP** | Governing precondition P13-01 as stated is still false; the degraded operational form needs a restated P13-01' + residue bound that do not exist. Promotion path: re-measure the masking interleave on shipped code (P13-03), adopt restated D-13r + P13-01'. |

Arithmetic: P61 − 4 = **P57**; D14 + 4 = **D18**; C/NP/R/S unchanged.
**Headline: 169 ids — P57 / C50 / NP14 / R17 / S13 / D18.**

## 3. Channel-status restorations (no counted rows — channels carry no ledger rows)

| Channel | Before (Closer 13) | After (8.5.15) | Basis |
|---|---|---|---|
| CH-10 | PARTIAL (end state reachable via CH-50) | **CLOSED** | CH-50 closed (C14-02 → D) + C12-05 re-discharged; the 8.5.13 residual sliver is closed by S2 legs (a)+(b). |
| CH-46 | PARTIAL (CH-49 instance) | **CLOSED** (validation path) | CH-49 fixed (C14-01 → D); the missed validation-path site is now stipended. |
| CH-48 | CLOSED (stands) | **CLOSED** (stands) | Window gap was a stipend-sizing failure inside CH-48's closed scope, recorded as C14-03, not a CH-48 re-open. |

## 4. What did NOT move (and why)

- **D-13 (C):** see §2. The single open term is the residue e (P13-03).
  S2's degraded bound `X_rev ≤ H_halt + δ/2` is a conjecture resting on
  e ≈ 0 until the masking interleave is re-measured on shipped code.
- **N-CFG-3 (NP):** see §2. Needs the P13-03 re-measurement + a
  restated precondition before it can stand even as C.
- **No other letter moves.** B2-9r NOT PROVEN (count restarts at zero;
  needs TWO consecutive clean re-enumerations). R-23 remains OPEN
  (Critical, no counted-row change). F-S1-1 remains ACCEPTED (a) as a
  DEFAULT (no letter change).

## 5. Sergeant 3's draft ledger

`PHASE_8_5_15_S3_DRAFT_LEDGER.md` (merged as-is) contains the full
recount detail, the withdrawn first-draft projection, and the §8
fixed-code re-derivation. Its conditional projection (D-13 C→P,
N-CFG-3 NP→C, C12-05 P→D, C14-02 P→D → P60/C50/NP13/D16) is WITHDRAWN
by S3 — the D-13/N-CFG-3 legs did not verify. The coordinator's
adjudication above supersedes it: only the four finding-row moves
(C12-05, C14-01, C14-02, C14-03) are applied.

## 6. Headline history (for the record)

- 8.5.9: 160 ids P57/C50/NP14/R17/S13/D9
- 8.5.10: 160 ids P58/C49/NP14/R17/S13/D9 (CHG-13 C→P)
- 8.5.11: 160 ids P58/C49/NP14/R17/S13/D9 (no moves)
- 8.5.12: 166 ids P64/C49/NP14/R17/S13/D9 (+6 C12 rows)
- 8.5.13 (merged): 166 ids P58/C50/NP13/R17/S13/D15
- Closer 13: 169 ids P61/C50/NP14/R17/S13/D14
- **8.5.15: 169 ids P57/C50/NP14/R17/S13/D18**
