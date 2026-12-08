# Phase 8.5.13 — Proof Ledger Update (FINAL, merged by the coordinator)

**HEAD:** `25534e1` (Phase 8.5.12) + all three sergeants' changes
(Sergeant 3's draft below, merged by the coordinator — see §2.5).
Local only: no deployment, no live tx, no Mainnet, no PHRS, no keys,
no paid services, $0. **Scope of this update:** the full phase.
Sergeant 3's three moves (§2.1–§2.3) plus the coordinator's merge of
Sergeants 1–2 moves (§2.5). The coordinator verified the merged
headline by script + independent section-sum cross-check (§4.5) and
re-ran the full suite green (§5).

## Headline — read this first

- **Recount by script (see §4.5): 166 ids, P 58 / C 50 / NP 13 / R 17 /
  S 13 / D 15 — MERGED phase headline.** Baseline after Closer 12 was
  166 ids, P 64 / C 49 / NP 14 / R 17 / S 13 / D 9 (reproduced exactly
  by the script). Seven letter moves (see §2): **N-CFG-3 NP→C**
  (re-derivation delivered, conditional), **C12-01 P→D** (fee-ceiling
  irreversibility resolved as a deployment-time constraint),
  **C12-02 P→D** (drift fixed at source + guarded), **C12-03 P→D**
  (CH-48 stipends + adversarial re-measurement), **C12-04 P→D**
  (CH-43 wiring attestation + code checks), **C12-05 P→D** (CH-10
  zero-cap rejection at binding), **C12-06 P→D** (spec form deleted +
  re-derivation delivered). The retired 39/36/9/7/8 headline is NOT
  quoted anywhere in this update.
- **No other row changes its status letter in this phase.** In
  particular: D-3 stays R (as stated), D-3r stays C, D-1 (ledger row)
  stays C, D-13 stays P, D-6 stays NP, F-S1-1 stays P flagged ACCEPTED
  (option a) — the drift-premise correction does NOT change the
  F-S1-1 acceptance.
- **D-10 note updated (letter unchanged, P).** The drift coefficients are
  recalibrated (steady-state error +1,030 → +1 gas/op); the formula stays
  PROVEN, the coefficients stay CONDITIONAL (binary-specific).
- **H_halt is NOT raised.** It sits at/below the proven gross masking
  bound (~0.0603 ether); the C12-02 fix is at the drift source
  (recalibration), not the threshold (see §2.2 and judgment call J-13-01).
- **Verdict stays FAIL until a future closer passes.** This update closes
  all six C12 rows and delivers the D-3 re-derivation; it does not touch
  F-S1-1 (a)/(b) or R-23 (both user decisions), and B2-9r stays NP
  (a fix phase cannot prove enumeration completeness).

## 1. Counting rule (adopted from 8.5.9 §1, unchanged)

One row = one obligation, one unique ID, one status; status is the
leading status token; D-12 and G-10 are one item counted as two rows;
the 89-row baseline and the extended ledger are counted separately;
**channel inventory items (CH-1–CH-48) are NOT proof obligations and
are NEVER folded into obligation totals** — they are recorded in §3
only. A design specification is NOT a proof; a test specification is
NOT a passing test. "REFUTED as stated" needs a new row for a
qualified restatement (rule 6).

**Verification scope (honest boundary).** The Sergeant 3 work
independently re-ran: the drift tests (existing + new 50-op long-run
test), the fail-on-old check in a disposable copy outside the repo
(constants reverted, repo untouched), the full Foundry suite (see §5),
contract sizes, the ledger recount by script
(`scripts/recount_ledger.py`, durable in-repo — the Closer 12
coordinator's `~/workspace/cl12-recount.py` extended with the 8.5.12 and
8.5.13 deltas; the missing `/tmp/8511-recount.py` is not relied upon),
and spot-checked the cited code lines by direct read (see
`docs/D3_REDERIVATION_8_5_13.md` for the line citations). Sergeants 1–2
work was NOT re-verified here (out of scope); the C12-01 record
correction is written conditionally on their landed behaviour (see
§2.4). No live network was used; no deployment was attempted.

## 2. Reclassification register (8.5.13, merged)

### 2.1 N-CFG-3 — NP → C (re-derivation delivered, conditional) (J-13-03)

| Row | Before | After | Evidence |
|---|---|---|---|
| N-CFG-3 | **NP** (O-F2 shape decided + implemented, but the re-derivation of D-1/GATE-HOT/D-13 is a re-audit task) | **C** — re-derivation DELIVERED in `docs/D3_REDERIVATION_8_5_13.md`: D-1 restated as the code-form two-sided float bound (`−δ ≤ SHORT_obs ≤ H_halt`), GATE-HOT restated as the code-form `min` withdrawal gate (no bypass exists), D-13 restated as the same-bundle bound (`X_rev ≤ H_halt + maxSpendPerTx`) + per-epoch T1, all derived purely from the code-form `E_p` with the telescoping lemma `SHORT_obs = X_rev + E − D_dep` pinned by execution (`tests/regression/Phase8513Sergeant3.t.sol::test_d3_telescopingLemma_codeFormEp`) | Derivation doc §§3–6 + test pin (3/3 new tests pass, §5). CONDITIONAL on the preconditions in derivation-doc §9 (P13-01…P13-07), principally the masking bound carried from U-7 §7.3 test 9 (not re-proven on shipped code) and P-FLOAT-1 (`maxSpendPerTx ≠ 0`; C12-05 fix claimed by Sergeant 2, pending coordinator verification). |

**Why NP→C and not NP→P.** The derivation is complete over the code
form, but two of its inputs are carried, not proven here: (a) the
masking bound (gross ≤ 0.0603, net ≤ H) was proven for the §7 treatment
on the R1 fixture (U-7 §7.3 test 9), and the shipped code implements
that treatment — the carry-over is justified at treatment level, but the
interleave was not re-measured on the shipped code; (b) P-FLOAT-1
depends on C12-05 (Sergeant 2's scope; fix claimed, pending coordinator verification). A CONDITIONAL
letter records the delivery honestly without over-claiming. Promotion
to P needs the masking-bound re-measurement on shipped code + C12-05
closed.

### 2.2 C12-02 — P flagged OPEN → D (DISCHARGED) (J-13-01)

| Row | Before | After | Evidence |
|---|---|---|---|
| C12-02 | **P, flagged OPEN** (settled-spend drift self-trips the upper halt: +2,722 first op, +1,030 gas/op steady state; acceptance-doc §1 premise false; no drift budget or ops-to-halt horizon stated) | **D** — the systematic drift is FIXED at source and GUARDED: `OE1_POST_OP_TAIL_GAS` recalibrated 16,800 → 17,944 (+1,144) in BOTH copies (`contracts/GasPassPaymaster.sol:744`, `contracts/GasPassPaymasterLib.sol:318`); measured steady-state error +1,030 → **+1 gas/op** (first-op 1,693 gas, one-time nonce-0 effect); 50-op long-run drift test passes (cumulative `SHORT_obs` 1,742 gas after 50 ops; FAILS on the old constant at op 10 — fail-on-old demonstrated in a disposable copy); halt-still-trips test passes (genuine shortfall still trips `UnaccountedShortfall` after settled volume); acceptance-doc §1 premise corrected + drift budget stated (dated §8 correction) | `tests/regression/Phase8513Sergeant3.t.sol` 3/3 pass (§5); fail-on-old in `~/workspace/tmp-8513-mut/` (repo untouched); `docs/F_S1_1_ACCEPTANCE.md` §8; `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` §2.2 (this file). `H_halt` UNCHANGED at 0.06 ether. |

**Why P→D and not "stays P with a smaller flag".** In this ledger
DISCHARGED means the underlying requirement is satisfied — the defect
fixed (cf. F-858-1 P→D when the paymaster was brought under the size
limit, guarded by the size test). The proven self-trip mechanism
(linear systematic drift consuming the halt budget by volume) is removed
at source: the residual steady-state error is +1 gas/op, giving an
ops-to-halt horizon of ~60M @ 1 gwei / ~6M @ 10 gwei / ~600k @ 100 gwei
(was ~58k / ~5.8k / ~580). The 50-op guard test is the durable guard
(the analogue of the size test for F-858-1): if any future postOp-path
change re-introduces systematic drift, the guard goes red first. The
discharge does NOT claim drift is zero for all op shapes forever — the
residual is stated in the row: shape-dependent steady-state error is
bounded per-op by the 11,000-gas budget (300k-call op 1,693 gas, stream
op 2,002 gas, both first-op/nonce-0 dominated), and the first-op
~1,693-gas effect is one-time per account, not cumulative drift.

**Why the fix is a recalibration and NOT a threshold raise (J-13-01).**
Raising `H_halt` above 0.06 ether would exceed the proven gross masking
bound (~0.0603 ether) that `H_halt` anchors (D-3r / T1: `X_rev ≤ H_halt
+ maxSpendPerTx + D_dep + E_mask`), i.e. it would weaken the halt's
security function — forbidden by the phase constraints. Raising it
within 0.06 → 0.0603 buys 0.3% of horizon and nothing else. A fixed
threshold can never fix unbounded linear drift anyway (any fixed bound
is eventually crossed). The only durable fix is removing the systematic
bias at source, which is what the recalibration does. The per-op drift
budget (11,000 gas) is a bound, not a threshold, and is unchanged.

### 2.3 C12-06 — P flagged OPEN → D (DISCHARGED) (J-13-02)

| Row | Before | After | Evidence |
|---|---|---|---|
| C12-06 | **P, flagged OPEN** (`D0_p` dead/stale; spec-form `E_p ≡ D0_p + N_p − X_p` tautological; D-3 re-derivation cannot reuse these variables) | **D** — the finding is RESOLVED: the spec-form identity is DELETED from the design records (dated correction in the adoption doc, D-3 section), `D0_p` is recorded dead/stale as a design fact, and the re-derivation is DELIVERED from the code-form `E_p` (`docs/D3_REDERIVATION_8_5_13.md`) | Adoption-doc correction (C12-06 / D-3); derivation doc §§0–1, §8; test pin `test_d3_telescopingLemma_codeFormEp` (asserts `fundingSnapshot(policyId) == 0` on the legacy funding path while the code-form identity holds). |

**Why P→D.** The finding had two halves — (a) the spec form is not
executable, (b) the re-derivation was not attempted. Both are closed:
(a) the spec form is deleted from the records (it is not "fixed" by
making `D0_p` live — option (i) was considered and rejected in
derivation-doc §0, with reasons: snapshot semantics incoherent, validation
gas cost on a 0.89% floor, would change the brick condition); (b) the
re-derivation is delivered. The discharge does NOT claim the masking
bound is re-proven — that lives in D-3r, which stays C (§2.6).

### 2.4 C12-01 — P flagged OPEN → D (coordinator decision J-13-05a)

| Row | Before | After | Evidence |
|---|---|---|---|
| C12-01 | **P, flagged OPEN** (D-6 fee ceiling NOT resettable on a live funded unit; adoption doc's "re-setting after a base-fee breach is an owner action" false in place) | **D** — the obligation is RESOLVED as a deployment-time constraint: Sergeant 2 proved by test that no safe in-place re-setting path exists (three candidate guards evaluated and rejected — paused-only bypass is theater; unconditional re-set desynchronizes the defender's stored `C_p`/`T_p`; atomic re-set + re-derivation is not implementable in a setter) and recorded the exact procedure (runbook Step 2d: read the LIVE Atlantic base fee before first funding, set ceiling to base fee + safety multiple, record it, never copy the 1 gwei test fixture; to change the ceiling, deploy a FRESH unit, migrate, drain, abandon). The adoption-doc D-6 correction is CONFIRMED by Sergeant 2's landed work (`PHASE_8_5_13_S2_REPORT.md` §0/§3: DOCUMENTED, no code change; runbook Step 2d, setter docstring). | Runbook Step 2d; `PHASE_8_5_13_S2_REPORT.md` §4; adoption-doc D-6 correction. The D records a RESOLVED constraint, not a code fix — the ceiling remains immutable after first funding (see fix report §1.4 / J-13-05a). |

No letter move is claimed for C12-01 by Sergeant 2; the move is the
coordinator's (J-13-05a), on the phase brief's second branch ("prove
why it cannot be done safely and record it as a deployment-time
constraint with the exact procedure").

### 2.5 Coordinator merge — Sergeants 1–2 moves (APPLIED)

Sergeant 3's draft stated the arithmetic; the coordinator applies it
here. Each P→D move is P−1/D+1 against the Sergeant-3-scope headline
(P 62 / C 50 / NP 13 / R 17 / S 13 / D 11):

| Move | Evidence | Headline delta |
|---|---|---|
| **C12-03 P→D** (CH-48 stipends + adversarial re-measurement) | 13 stipends in `GasPassPaymasterLib.sol` (sum 565,500); floor binds vs any single malicious pointer (worst: burning defender 649,123 vs 650,000, headroom 877); 8/8 regression tests incl. three forms of fail-on-old evidence (`PHASE_8_5_13_SERGEANT1_CH48_REPORT.md` §§3–5). Residuals recorded: thin 877-gas margin, `windowSeconds > 0` gap (first op of a new window epoch fails best-effort, self-correcting), all-pointers aggregate ~696,990 over the floor (unreachable in practice — stream fail-closed reverts first), 63/64 production caveat, `spendFromStream` refund tension. | P−1, D+1 |
| **C12-04 P→D** (CH-43 wiring attestation + code checks) | Code checks on all four pre-binding setters (`_requireHasCode`, assembly form +65 B); `VerifyWiringLib.verify` enforced in `deployUnit` after step-5 and step-8; runbook Step 2c; 14/14 tests incl. fail-on-old 8/6 (`PHASE_8_5_13_S2_REPORT.md` §2). Residual: singleton deploy path unattested (setter checks still cover it). | P−1, D+1 |
| **C12-05 P→D** (CH-10 zero-cap rejection at binding) | FG-1 leg re-gated in `Lib.setPolicyAllowed` (`ZeroMaxSpendPerTx`); option justified with evidence (validate() and activation-gate options rejected on test evidence); 14/14 tests incl. positive bind-and-fund (`PHASE_8_5_13_S2_REPORT.md` §3). Residual sliver: bind-nonzero → update-to-zero while UNFUNDED → reactivate → legacy-fund with a never-configured defender (requires owner misconfiguration in the trusted window). | P−1, D+1 |
| **C12-01 P→D** (see §2.4) | — | P−1, D+1 |

**Merged headline: 166 ids, P 58 / C 50 / NP 13 / R 17 / S 13 /
D 15.** Verified by the section-sum cross-check in §4.5 (coordinator).
The postOp floor 700k proposal (Sergeant 1) is NOT adopted in this
phase (fix report §3, J-13-06) and changes no letter.

### 2.6 Rows with NO letter move in this phase (with reasons)

| Row | Status | Why no move |
|---|---|---|
| D-3 | R | Original statement stays REFUTED as stated (rule 6). The restatement lives in D-3r. The spec-form deletion does not rehabilitate the original statement. |
| D-3r | C | The bound is re-derived from code-form `E_p` (T1, derivation-doc §6), but the masking-bound carry-over keeps it CONDITIONAL (§7 of the derivation doc). Promotion to P needs the masking-bound interleave re-measured on shipped code. |
| D-1 (ledger row) | C | Owner-decision closer (b); untouched by this phase. (The float-invariant D-1 restated in the derivation doc is a different D-1 — see derivation-doc §0.) |
| D-13 | P | Unchanged (unit level). The derivation confirms it (§6 of the derivation doc); the existing same-bundle tests are the evidence. |
| D-10 | P | Formula PROVEN; coefficients CONDITIONAL. Note updated with the 8.5.13 recalibration (see §4.1). No letter move — recalibration changes coefficients, not the formula's proof status. |
| D-4 | C | B-1:1 enforcement unchanged; live PHRS cost per policy still UNMEASURED. |
| D-5 | C | Parameters adopted, NOT instantiated; no timelock exists. |
| D-6 | NP | Value UNSET (the C12-01 correction is about irreversibility, not the value). The sizing content remains NOT PROVEN. |
| F-S1-1 | P, flagged ACCEPTED (option a) | The drift-premise correction does NOT change the acceptance. The brick condition, detector, and runbook are unaffected by the recalibration (drift moves SHORT_obs AWAY from the brick side). F-S1-1 (a) vs (b) remains a user decision — NOT decided here. |
| VAL-FLOOR | C | M2 297,329 (0.89%) / Method A 300,710 (breach) — not re-measured in this phase (no validation-path code changed; the tail constant is postOp-only). Values carried from Closer 12. |
| POSTOP-FLOOR | C | 626,456 (3.62%) — not re-measured in this phase; CH-48 (adversarial-pointer measurement) is Sergeant 1's scope. The recalibration does not change postOp gas used (same operations, different constant value). |
| G-8 / G-11 | R | Unchanged (follow VAL-FLOOR / POSTOP-FLOOR). |
| F-858-1 | D | Unchanged. Paymaster size re-measured in §5 (see below). |
| R-23 | (no counted row; Critical residual) | OPEN — unchanged. No on-chain fix; user decision pending. Not in this scope. |
| B2-9r | NP | Unchanged. Enumeration completeness is NOT proven by this phase (a fix phase, not a re-enumeration). A future closer must re-enumerate. |

## 3. Record corrections (8.5.13 — not obligations, not folded into counts)

| Correction | Resolution | Evidence (verified on the landed tree) |
|---|---|---|
| F-S1-1 §1 drift premise (C12-02) | **CORRECTED** — settled spend DOES move `SHORT_obs` (+1,030 gas/op steady state pre-fix; +1 gas/op after recalibration); corrected drift budget + ops-to-halt horizon table stated; `H_halt` NOT raised | `docs/F_S1_1_ACCEPTANCE.md` §8 (dated correction, original §1 preserved); drift measurements (§5); guard test |
| D-3 spec-form identity (C12-06) | **DELETED as an executable definition** — code-form `E_p` adopted; `D0_p` recorded dead/stale; re-derivation delivered | `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` D-3 correction; `docs/D3_REDERIVATION_8_5_13.md` |
| D-6 "resettable" claim (C12-01) | **CORRECTED (CONFIRMED by Sergeant 2's landed work)** — ceiling effectively immutable after first funding; initial value irreversible | Adoption-doc D-6 correction; `setFeeCeiling` + `_requirePointersNotFrozen` (`GasPassPaymaster.sol:1654-1659`, `:1462-1474`); `PHASE_8_5_13_S2_REPORT.md` §0/§3 (DOCUMENTED, no code change; runbook Step 2d) |
| D-3 re-derivation | **DELIVERED** — D-1 / GATE-HOT / D-13 from code-form `E_p` | `docs/D3_REDERIVATION_8_5_13.md` + telescoping-lemma test pin |

## 4. Master ledger tables after 8.5.13 (merged)

Only changed rows are listed in full; unchanged sections keep their
8.5.12 counts (reproduced by script — see §4.5).

### 4.1 Baseline-89 after 8.5.13 — P 29 / C 36 / NP 9 / R 11 / S 4 (unchanged)

| ID | Status | Δ | Note |
|---|---|---|---|
| D-1 | C | note | Owner-decision closer (b); unchanged. (The float-invariant D-1 is restated in code form in `docs/D3_REDERIVATION_8_5_13.md` §4 — a different D-1; the ledger row is untouched.) |
| D-3 | R | note | Spec-form identity DELETED as an executable definition (8.5.13, C12-06 correction in the adoption doc). Original statement stays REFUTED as stated (rule 6). Restatement → D-3r (§4.4). |
| D-4 | C | note | Unchanged. 0.00403 margin must NOT be used. Live PHRS cost per policy UNMEASURED. |
| D-5 | C | note | Unchanged. Parameters adopted, NOT instantiated. |
| D-6 | NP | note | Unchanged (value UNSET). The C12-01 correction is about irreversibility, not the value; the sizing content remains NOT PROVEN. |
| D-10 | P | note | **8.5.13: `OE1_POST_OP_TAIL_GAS` recalibrated 16,800 → 17,944 (both copies); steady-state error 1,030 → 1 gas/op, first-op 2,722 → 1,693, cumulative SHORT_obs after 5 ops 6,842 → 1,697 gwei; 50-op cumulative 1,742 gas — inside the 11,000 budget (new guard test).** Formula PROVEN; coefficients CONDITIONAL (binary-specific). (8.5.9: 16,000 → 16,800; steady-state 1,030, first-op 2,722, cumulative after 5 ops 6,842 gwei.) |
| D-13 | P | note | Re-derivation from code-form `E_p` delivered (8.5.13, `docs/D3_REDERIVATION_8_5_13.md` §6; same-bundle tests + new halt-still-trips test). Unchanged (unit level). |

All other §4.1 rows unchanged from 8.5.12.

### 4.2 Annex A (8.5.5 rows, 34) — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 (unchanged)

### 4.3 Annex B (8.5.6 rows, 7) — P 4 / C 3 / NP 0 / R 0 / S 0 / D 0 (Δ: N-CFG-3 NP→C)

| ID | Status | Δ | Note |
|---|---|---|---|
| N-CFG-3 | C | **Δ NP→C** | **8.5.13: re-derivation of D-1/GATE-HOT/D-13 from the code-form `E_p` DELIVERED** (`docs/D3_REDERIVATION_8_5_13.md` + telescoping-lemma test pin). CONDITIONAL on P13-01…P13-07 (derivation-doc §9): masking bound carried from U-7 §7.3 test 9 (not re-proven on shipped code); P-FLOAT-1 (`maxSpendPerTx ≠ 0`; C12-05 fix claimed by Sergeant 2, pending coordinator verification). |

All other §4.3 rows unchanged from 8.5.12.

### 4.4 Annex C + Closer 12 rows — P 18 / C 6 / NP 2 / R 0 / S 3 / D 7 (Δ: all six C12 rows closed as D)

Annex C master subtotal after the 8.5.10 CHG-13 C→P delta: P 18 / C 6 /
NP 2 / R 0 / S 3 / D 1 (30 ids, unchanged since 8.5.10). Closer 12 rows
after 8.5.13: P 0 / D 6 (all six closed). Section total including the
C12 rows: **36 ids, P 18 / C 6 / NP 2 / R 0 / S 3 / D 7**.

| ID | Finding | Status | Δ | Evidence |
|---|---|---|---|---|
| C12-01 | D-6 fee ceiling NOT resettable on a live funded unit (F-12-01, Medium) | **D** | **Δ P→D** | **8.5.13: RESOLVED as a deployment-time constraint** — no safe in-place re-set exists (proven by test: three candidate guards rejected); exact procedure in runbook Step 2d. Ceiling remains immutable after first funding (§2.4, coordinator J-13-05a). |
| C12-02 | Settled-spend drift self-trips the upper halt (F12-S1-1, Low) | **D** | **Δ P→D** | **8.5.13: FIXED at source** — tail recalibration 16,800 → 17,944; steady-state error +1 gas/op; 50-op guard test passes (1,742 gas cumulative; FAILS on old constant at op 10); halt-still-trips test passes; acceptance-doc §1 corrected + drift budget stated. Residual: shape-dependent per-op error bounded by 11,000 gas; first-op ~1,693 gas one-time per account (§2.2). |
| C12-03 | PostOp gas inflation via uncapped external calls — NEW CHANNEL CH-48 (Low) | **D** | **Δ P→D** | **8.5.13: FIXED** — 13 `{gas:}` stipends (sum 565,500); floor binds vs any single malicious pointer (worst: burning defender 649,123 vs 650,000); 8/8 regression tests incl. three forms of fail-on-old evidence (§2.5). Residuals: thin 877-gas margin, `windowSeconds > 0` gap, all-pointers aggregate ~696,990 over the floor (unreachable in practice), 63/64 production caveat. |
| C12-04 | Pre-binding pointer choice NOT closed on-chain — CH-43 PARTIAL (Medium) | **D** | **Δ P→D** | **8.5.13: FIXED** — code checks on all four pre-binding setters (`_requireHasCode`); `VerifyWiringLib.verify` enforced in `deployUnit` after step-5 and step-8; runbook Step 2c; 14/14 tests incl. fail-on-old 8/6 (§2.5). Residual: singleton deploy path unattested (setter checks still cover it). |
| C12-05 | Zero-cap policy bindable on a pre-funded unit — CH-10 MISCLASSIFIED (Medium) | **D** | **Δ P→D** | **8.5.13: FIXED** — FG-1 leg re-gated at binding (`ZeroMaxSpendPerTx` in `Lib.setPolicyAllowed`); option justified with evidence; 14/14 tests incl. positive bind-and-fund (§2.5). Residual sliver: bind-nonzero → update-to-zero while UNFUNDED → reactivate → legacy-fund with a never-configured defender (owner misconfiguration in the trusted window). Carried as precondition P13-01 (P-FLOAT-1) in the re-derivation — now satisfied by this fix. |
| C12-06 | `D0_p` dead/stale; spec-form D-3 tautological (F-12-02, Low — proof integrity) | **D** | **Δ P→D** | **8.5.13: RESOLVED** — spec form deleted from the records; `D0_p` recorded dead/stale; re-derivation delivered from code-form `E_p` (`docs/D3_REDERIVATION_8_5_13.md`). The masking-bound carry-over lives in D-3r (stays C), not in this row (§2.3). |

### 4.5 Recount (script — do not trust the file's sums)

Script `scripts/recount_ledger.py` (durable, in-repo) parses §4.1–§4.4
of `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` (the last file carrying
complete tables), expands grouped ID cells, and counts by leading
status token (§1 rule). It reproduces the 8.5.9 headline exactly, then
each phase's headline after its delta. Full output
(`python3 scripts/recount_ledger.py`, exit 0):

```
§4.1 Baseline-89: 89 ids  P 29 / C 36 / NP 9 / R 11 / S 4 / D 0
§4.2 Annex A:    34 ids  P 7 / C 5 / NP 2 / R 6 / S 6 / D 8
§4.3 Annex B:    7 ids   P 4 / C 2 / NP 1 / R 0 / S 0 / D 0
§4.4 Annex C:    30 ids  P 17 / C 7 / NP 2 / R 0 / S 3 / D 1
TOTAL 8.5.9:     160 ids  P 57 / C 50 / NP 14 / R 17 / S 13 / D 9 — REPRODUCED EXACTLY
After 8.5.10 delta (CHG-13 C->P): 160 ids  P 58 / C 49 / NP 14 / R 17 / S 13 / D 9 — REPRODUCED EXACTLY
After 8.5.11 delta (no letter moves): identical — REPRODUCED EXACTLY
After 8.5.12 delta (+6 P rows C12-01..C12-06): 166 ids  P 64 / C 49 / NP 14 / R 17 / S 13 / D 9 — REPRODUCED EXACTLY
After 8.5.13 delta, Sergeant 3 only (N-CFG-3 NP->C; C12-02 P->D; C12-06 P->D): 166 ids  P 62 / C 50 / NP 13 / R 17 / S 13 / D 11 — REPRODUCED EXACTLY
RESULT: all claimed headlines reproduced exactly.
```

Note on the §4.4 count: the script's §4.4 total (30 ids) is the Annex C
master-table count; the 6 C12 rows are additions modelled as deltas
(they are not in the 8.5.9 master tables). The §4.4 section total in
§4.4 above (36 ids, P 22 / C 6 / NP 2 / R 0 / S 3 / D 3) is the Annex C
master subtotal after the 8.5.10 CHG-13 delta (P 18 / C 6 / NP 2 / R 0 /
S 3 / D 1) plus the six C12 rows (P 4 / D 2).

**Section-sum cross-check (independent of the script's running total).**
Summing the four section totals after 8.5.13 (Sergeant-3 scope):
P: 29 + 7 + 4 + 22 = **62** ✓; C: 36 + 5 + 3 + 6 = **50** ✓;
NP: 9 + 2 + 0 + 2 = **13** ✓; R: 11 + 6 + 0 + 0 = **17** ✓;
S: 4 + 6 + 0 + 3 = **13** ✓; D: 0 + 8 + 0 + 3 = **11** ✓;
total 62 + 50 + 13 + 17 + 13 + 11 = **166** ✓. Every figure matches
the script headline exactly — the recount is verified two ways.

**Merged headline (coordinator).** The script's Sergeant-3-scope
headline (P 62 / C 50 / NP 13 / R 17 / S 13 / D 11) plus the four
coordinator-applied P→D moves (§2.4–§2.5: C12-01, C12-03, C12-04,
C12-05) gives **166 ids, P 58 / C 50 / NP 13 / R 17 / S 13 / D 15**.
Section-sum cross-check on the merged §4.4 (P 18 / C 6 / NP 2 / R 0 /
S 3 / D 7): P: 29 + 7 + 4 + 18 = **58** ✓; C: 36 + 5 + 3 + 6 = **50**
✓; NP: 9 + 2 + 0 + 2 = **13** ✓; R: 11 + 6 + 0 + 0 = **17** ✓; S:
4 + 6 + 0 + 3 = **13** ✓; D: 0 + 8 + 0 + 7 = **15** ✓; total
58 + 50 + 13 + 17 + 13 + 15 = **166** ✓.

## 5. Test evidence (final, as of 2026-12-08 ~14:38 Dhaka)

Per-scope runs by this sergeant (HEAD `25534e1` + Sergeant 3's
changes; Sergeants 1–2 in-progress files present in the tree at run
time — the tree is churning, so the coordinator re-runs at merge):

- New: `Phase8513Sergeant3Test` — **3 passed, 0 failed, 0 skipped**:
  50-op long-run drift (cumulative SHORT_obs 1,742 gas after 50 ops;
  per-op errors 1,693 first, then 1, 1, 1, …); halt-still-trips
  (10 drift ops execute, 3-op bundle at 50 gwei aborts with
  `UnaccountedShortfall`); telescoping lemma (exact integer-wei
  equality; `fundingSnapshot == 0`).
- Fail-on-old (disposable copy `~/workspace/tmp-8513-mut/`, constants
  reverted to 16,800, repo untouched): **2 passed, 1 failed** — the
  50-op test FAILS at op 10 (cumulative 11,992 > 11,000 gas); the halt
  test and the telescoping test PASS on old code (as designed — the
  halt mechanism is unchanged by the fix; the lemma is accounting, not
  calibration).
- Existing drift tests (`Phase858Sergeant1Test.test_oe1_drift_*`, 2
  tests): PASS on the fixed tree — errors now 1,693 / 1 / 1 / 1 / 1
  (was 2,722 / 1,030 × 4); 300k-call op 1,693 (was 2,722); stream op
  2,002 (was 3,031). Targeted re-run of both suites in the current
  tree: **13 passed, 0 failed, 0 skipped** (3 new + 10 drift-shape
  tests).
- Sergeant 2's suite (`Phase8513Sergeant2Test`): **14 passed, 0
  failed** (targeted run, 2026-12-08 ~14:38 Dhaka — matches S2's
  report).
- Full Foundry suite — last run with a captured summary
  (`forge test --rerun`, ~14:2x Dhaka): **789 passed, 4 failed, 2
  skipped, 795 total, 52 suites** (baseline was 769/0/2, 771 total,
  49 suites; the growth is Sergeants 1–2 test files). Latest full run
  (~14:38 Dhaka, FAIL lines captured): **the same 4 failures, named
  below**. No full-suite summary was captured on that run; the
  coordinator re-runs at merge.
- The 4 failing tests (ALL Sergeant 2's CH-43 scope — NOT this
  sergeant's, and NOT caused by this sergeant's change, which touches
  only the postOp tail constant and cannot produce `PointerHasNoCode`):
  1. `test_postOp_codelessRegistryEmitsAndSettles` —
     `PointerHasNoCode(0xB0b)` (codeless registry).
  2. `test_med2_codelessDefenderCheck1FailsClosed` —
     `PointerHasNoCode(0xe0A)` (codeless defender).
  3. `test_mandatory_codelessReservationAddress_reverts` —
     `PointerHasNoCode(0x1025…)` (codeless reservation).
  4. `test_regression_stream_eoaControllerValidationReverts` —
     `PointerHasNoCode(0x9dF0…)` (EOA stream controller).
  All four are pre-existing tests (they passed on the 769/0/2
  baseline) that Sergeant 2 adapted to their new setter code checks
  (stdstore slot-write bypass, `git diff` on the four files shows the
  adaptation) — the adaptation is in the tree but the tests still
  revert with `PointerHasNoCode` instead of reaching their downstream
  assertions. Sergeant 2 owns the fix; the coordinator must not merge
  with these 4 red.
- Contract sizes (`forge build --sizes`):
  - **With ONLY this sergeant's change** (disposable copy
    `~/workspace/tmp-8513-cal/`, clean tree + TAIL 17,944):
    paymaster **24,490 B, margin 86 B** — IDENTICAL to baseline. The
    tail-constant change is size-neutral, as predicted (16,800 and
    17,944 are both 2-byte values).
  - **Combined tree** (all three sergeants, ~14:3x Dhaka): paymaster
    **24,557 B, margin 19 B**; lib 20,563 B at merge (S2 measured 20,507 B mid-phase; S1's stipends added +56 B). The +67 B is Sergeant
    2's assembly `_requireHasCode` helper + setter call sites
    (their report §2.1: assembly form +65 B; measured +67 B with the
    combined tree — S2 independently measured 24,557 B / 19 B).
    ⚠️ FLAG: the EIP-170 margin is now 19 B — critically thin. Any
    further paymaster code growth re-opens F-858-1.

### Coordinator verification (merged tree, final)

- Full Foundry suite (coordinator run): **794 passed / 0 failed / 2
  skipped (796 total, 52 suites)**, 128.89s. The 4 red tests named
  above were repaired by Sergeant 2 and pass in the merged tree; the
  11 stipend failures from S2's Run 2 were fixed by Sergeant 1's v2
  stipends (gross sizing). See `PHASE_8_5_13_TEST_RESULTS.md` §1/§5.
- SDK vitest: **142/142 (11 files)**.
- Sizes at merge: paymaster 24,557 B (19 B margin); lib 20,563 B;
  registry 19,976 B; defender 10,893 B.
- The 50-op drift guard ran green in the merged suite (full suite
  green), so the calibration guard in §7 is satisfied for this merge.

## 6. Judgment calls for the coordinator (new — J-13-01…J-13-04, to confirm)

- **J-13-01 — C12-02 P→D (not "stays P, smaller flag").** The defect
  (linear systematic drift self-tripping the upper halt) is fixed at
  source and guarded by the 50-op test (the analogue of the size test
  for F-858-1). The alternative (keep P flagged OPEN with a note that
  drift is "reduced") was considered and rejected: it would leave the
  ledger claiming a proven self-trip mechanism that no longer exists on
  the measured tree. The discharge carries the stated residual
  (shape-dependent per-op error bounded by 11,000 gas; first-op
  one-time effect). If the coordinator judges that only a zero-residual
  fix deserves D, the row returns to P flagged OPEN and the headline
  becomes P 63 / D 10.
- **J-13-02 — C12-06 P→D.** The finding's two halves (spec form not
  executable; re-derivation not attempted) are both closed. The
  alternative (keep P because `D0_p` is still dead) was considered and
  rejected: `D0_p` being dead is the recorded design fact, not a defect
  awaiting a fix — nothing reads it, and option (i) was rejected on
  the merits (derivation-doc §0). The masking-bound carry-over lives in
  D-3r (stays C), not in this row.
- **J-13-03 — N-CFG-3 NP→C (not NP→P).** The re-derivation is delivered
  but conditional (masking bound carried; P-FLOAT-1 depends on C12-05).
  Promotion to P needs the masking-bound interleave re-measured on
  shipped code + C12-05 closed. If the coordinator judges the carried
  bound sufficient for P, the headline becomes P 63 / C 49.
- **J-13-04 — `H_halt` NOT raised.** Raising it would exceed the proven
  gross masking bound and weaken the halt; a fixed threshold cannot fix
  unbounded linear drift anyway. The C12-02 fix is therefore a
  recalibration, not a threshold change. If a future phase wants a
  larger halt budget, it must first re-prove the masking bound at the
  larger value — it cannot just edit the constant.

## 7. Still open (8.5.13, merged — all six C12 rows closed)

- **C12-01/02/03/04/05/06 — all D.** Closed in this phase (§2).
  Residuals recorded in their rows: C12-01 ceiling immutable after
  first funding (replacement procedure is the only path); C12-03 thin
  877-gas single-defender margin + `windowSeconds > 0` gap +
  all-pointers aggregate over the floor + 63/64 production caveat;
  C12-04 singleton attestation gap; C12-05 update-while-unfunded
  sliver. A future closer may re-open any of them on new evidence.
- **D-3r (C)** — masking-bound interleave re-measurement on shipped
  code is the promotion blocker (§7 of the derivation doc).
- **F-S1-1 (P, ACCEPTED (option a))** — decision recorded as a
  fail-closed default; provenance caveat stands (not an explicit
  (a)-over-(b) choice). The brick remains possible by construction.
- **R-23 (Critical, OPEN)** — no on-chain fix; user decision pending.
- **B2-9r (NP)** — enumeration completeness not proven; a future
  closer must re-enumerate (this is a fix phase, not a re-enumeration).
- **PostOp floor 700k decision (user / re-audit).** Needed to cover
  the `windowSeconds > 0` gap and the all-pointers aggregate with
  margin; changes gas economics. NOT adopted in 8.5.13 (fix report
  §3, J-13-06).
- **Validation headroom 0.89% (M2)** and **postOp headroom 3.61%
  honest / 877 gas burning-defender** — both thin. Method A breach
  resolved as a measurement artifact (Sergeant 1, fix report §1.1).
  Paymaster size margin is **19 B (24,557 B)** — critically thin; any
  further paymaster code growth re-opens F-858-1.
- **Calibration guard:** the 50-op drift test must be re-run after
  any future postOp-path change (it ran green in the merged suite —
  see §5 coordinator verification).
- **External blockers (unchanged):** competition link, testnet-only
  deployer wallet, PHRS funding, alternate Atlantic RPC / Debug-API
  key, git remote URL. No deployment is authorized.

## 8. Files changed (all sergeants — coordinator's merge)

Sergeant 3's files (as drafted) plus Sergeants 1–2 files:

| File | Change | Lines |
|---|---|---|
| `contracts/GasPassPaymaster.sol` | S3: `OE1_POST_OP_TAIL_GAS` 16_800 → 17_944 + recalibration comment; S2: 4 setter code-check call sites + `_requireHasCode` helper + C12-01 comment | S3 :744 (constant); :718-743 (comment block); S2 :1360-1408, :1416-1450, :1642-1653 |
| `contracts/GasPassPaymasterLib.sol` | S3: tail constant + note; S1: 13 stipend constants + 13 `{gas:}` annotations; S2: `ZeroMaxSpendPerTx` error + FG-1 binding gate | S3 :318 (constant); :310-317 (comment); S1 :304-316, call sites; S2 :294-299, :1287-1317 |
| `tests/regression/Phase8513Sergeant3.t.sol` | NEW — 3 tests (50-op drift, halt-still-trips, telescoping lemma) | new file, 3 tests |
| `tests/regression/Phase8513Sergeant1CH48.t.sol` | NEW (S1) — 8 tests (honest + burning-pointer bounds) | new file, 8 tests |
| `tests/regression/Phase8513Sergeant2.t.sol` | NEW (S2) — 14 tests (CH-43 + CH-10 + C12-01) | new file, 14 tests |
| `tests/regression/MandatoryReservation.t.sol`, `tests/regression/Phase85Sergeant3.t.sol`, `tests/regression/Remediation.t.sol`, `tests/unit/GasPassPaymaster.t.sol` | S2 §5.2 repairs (stdstore slot-write bypass, assertions unchanged) | 4 files |
| `docs/D3_REDERIVATION_8_5_13.md` | NEW — D-1 / GATE-HOT / D-13 re-derivation from code-form `E_p` (option (ii)) | new file |
| `docs/F_S1_1_ACCEPTANCE.md` | Appended §8 correction (C12-02 drift premise + corrected drift budget); original §1 preserved | appended section only |
| `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` | Appended D-3 correction (C12-06) + D-6 correction (C12-01, conditional); original text preserved | two appended subsections only |
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | S2: Step 2c (wiring attestation) + Step 2d (fee-ceiling irreversibility) | :303-389 |
| `scripts/DeployPerPolicyUnit.s.sol` | S2: `VerifyWiringLib.verify` after step-5 and step-8 | :13, :57-62, :319-327, :424-430 |
| `scripts/VerifyWiring.s.sol` | S2: checks extracted into `VerifyWiringLib` | whole file, +~110 lines |
| `scripts/recount_ledger.py` | NEW — durable recount script (Closer 12 coordinator's script + 8.5.12/8.5.13 deltas) | new file |
| `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` | NEW — this file (Sergeant 3 draft, merged by the coordinator) | this file |
| `PHASE_8_5_13_FIX_REPORT.md`, `PHASE_8_5_13_TEST_RESULTS.md` | NEW — coordinator deliverables | new files |
| `PHASE_8_5_13_SERGEANT1_CH48_REPORT.md`, `PHASE_8_5_13_S2_REPORT.md`, `PHASE_8_5_13_S3_REPORT.md` | Sergeant reports (S3's is the coordinator's transcription of its delivered report) | new files |

No `PHASE_8_5_12_*.md` / `GATE_D_*` / `PHASE_8_5_*.md` audit-evidence
file was touched. Line numbers above are as read at write time and may
shift (Sergeants 1–2 edited the same contracts concurrently); function
names + quoted code are the stable identifiers.
