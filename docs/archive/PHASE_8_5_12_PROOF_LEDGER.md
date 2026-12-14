# Phase 8.5.12 — Closer 12 Proof Ledger

**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11)
**Counting rule:** adopted from 8.5.9 §1, unchanged. One row = one obligation, one unique ID, one status; status is the leading status token. Channel inventory items (CH-1–CH-48) are NOT proof obligations and are NEVER folded into obligation totals — they are recorded in §3 only. A design specification is NOT a proof; a test specification is NOT a passing test. "REFUTED as stated" needs a new row for a qualified restatement (rule 6).

## 1. Recount verification (coordinator, independent script)

The 8.5.11 recount script `/tmp/8511-recount.py` is **MISSING** (wiped by a VM restart — confirmed). It is not relied upon. The coordinator wrote a fresh recount script at `~/workspace/cl12-recount.py` (durable, outside the repo) parsing the complete master tables in `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §4.1–§4.4, expanding grouped ID cells and numeric ranges, counting by leading status token.

| Section | Coordinator recount | Claimed |
|---|---|---|
| §4.1 Baseline-89 | 89 ids — P 29 / C 36 / NP 9 / R 11 / S 4 / D 0 | identical |
| §4.2 Annex A | 34 ids — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 | identical |
| §4.3 Annex B | 7 ids — P 4 / C 2 / NP 1 / R 0 / S 0 / D 0 | identical |
| §4.4 Annex C | 30 ids — P 17 / C 7 / NP 2 / R 0 / S 3 / D 1 | identical |
| **TOTAL 8.5.9** | **160 ids — P 57 / C 50 / NP 14 / R 17 / S 13 / D 9; 160 unique ids, no duplicates** | identical |
| After 8.5.10 delta (CHG-13 C→P, test-backed — `test_8510_CHG13_freezeSplitReachable` exists at `tests/regression/Phase8510Sergeant3.t.sol:228` and passes) | **160 ids — P 58 / C 49 / NP 14 / R 17 / S 13 / D 9** | identical |
| After 8.5.11 delta (no letter moves) | identical | identical |

**Headline REPRODUCED EXACTLY.** No row was silently added, dropped, or re-lettered.

## 2. Status moves in Closer 12

**No existing row changes its status letter in this phase.** Every prior claim re-checked either held or was downgraded in prose (CH-43, CH-10) without a counted-row letter move — the downgrades are recorded as new finding rows (§3) and in the channel record (§4), not by rewriting history.

| Row | Before | After | Evidence |
|---|---|---|---|
| B2-9r | NP | **NP — unchanged** | New channel CH-48 found by S3's fresh enumeration; completeness NOT PROVEN (fourth consecutive phase finding something missed). See §4. |
| D-3 | R (as stated) | **R — unchanged** | Spec-form identity `E_p ≡ D0_p + N_p − X_p` is tautological (C12-06); `D0_p` is dead. Restatement → D-3r. |
| D-3r | C | **C — unchanged** | Code-form identity PROVEN across all 15 transitions (S2); the BOUND's re-derivation (D-1, GATE-HOT, D-13) was NOT attempted and remains NOT PROVEN — it was explicitly closer 12's job. |
| D-4 | C | **C — unchanged** | B-1:1 enforced (registry + allowlist), no B-PM code anywhere; enforcement is conditional on the registry pointer not being re-pointed (F-12-04 / CH-38 residual). Live PHRS cost per policy still UNMEASURED. |
| D-5 | C | **C — unchanged** | Parameters adopted; NOT instantiated — no timelock exists anywhere (grep-verified); multisig address UNSET; CH-9 key collapse stands. |
| D-6 | NP | **NP — unchanged** | Form adopted (deployment-wide constant), value UNSET. **Plus C12-01:** the ceiling is effectively immutable after first funding — the adoption doc's "resettable" claim is refuted in place. |
| F-S1-1 | P, flagged ACCEPTED (option a) | **P, flagged ACCEPTED (option a) — unchanged** | Mechanics PROVEN and correctly bounded (S1, coordinator-verified). Provenance caveat reinforced: the acceptance is a **default** under "Sob pass kor", NOT an explicit (a)-over-(b) owner choice (S3). The brick remains possible by construction. |
| VAL-FLOOR | C (M2 297,329, 0.89%) | **C — unchanged** | Re-measured by coordinator: M2 297,329 (4/4 tests, deterministic); Method A 300,710 (breach, reproduced in a disposable copy). Pass depends entirely on J27/M2. |
| POSTOP-FLOOR | C (Method A 626,456, 3.62%) | **C — unchanged** | Re-measured by coordinator: 626,456. **Caveat added:** measured against honest pointers only; CH-48 means the floor was never measured against adversarial pointers. |
| G-8 | R | **R — unchanged** | "650k floor clears ≥10%" false (3.62%). |
| G-11 | R | **R — unchanged** | "Validation floor 300k clears ≥10%" false under either methodology (0.89% M2; breach under Method A). |
| F-858-1 | D | **D — unchanged** | Paymaster 24,490 B (86 B margin, re-measured). Size test is the guard. Atlantic EIP-170 enforcement UNVERIFIED. |
| CHG-13 | P | **P — unchanged** | Freeze-split test exists and passes (coordinator-verified). |
| R-23 | (no counted row; Critical residual) | **OPEN — unchanged** | Re-measured by S1 and coordinator: victim 398,726 gas / bundle 538,531 gas / net −139,805 gwei at equal fees. Loss-making at equal fees; profitable above a ~35% fee asymmetry (F12-S1-2). Bounded by `H_halt + one max charge`. No on-chain fix. |

## 3. New rows (Closer 12 findings — proven findings, flagged OPEN where unclosed)

New finding rows follow the established pattern (cf. F-S1-1, F-858-1): the row records the *finding* as PROVEN, with the residual flagged. Informational notes (F12-S1-2/3/4, F-12-03/05/06) are recorded in the coordinator report §3 and are NOT given rows, to avoid inflating the ledger.

| ID | Finding | Status | Evidence |
|---|---|---|---|
| C12-01 | D-6 fee ceiling NOT resettable on a live funded unit (F-12-01, Medium) | **P, flagged OPEN** | `setFeeCeiling` (`GasPassPaymaster.sol:1573-1578`) calls `_requirePointersNotFrozen()` (`:1393-1405`); deposit can never reach 0 (floored at `E_p − R − H`). Adoption doc's "re-setting after a base-fee breach is an owner action" is false in place. |
| C12-02 | Settled-spend drift self-trips the upper halt (F12-S1-1, Low) | **P, flagged OPEN** | Drift re-run by S1 and coordinator: +2,722 first op, +1,030 gas/op steady state, all positive. Acceptance doc §1 premise ("settled spend never moves `SHORT_obs`") is false. Ops-to-halt ~58k @ 1 gwei / ~5.8k @ 10 gwei / ~580 @ 100 gwei. |
| C12-03 | PostOp gas inflation via uncapped external calls — NEW CHANNEL CH-48 (Low) | **P, flagged OPEN** | `GasPassPaymasterLib.sol:791/:859/:910/:933/:938/:961` — six postOp external calls with no `{gas:}` stipend. No postOp gas-burning test exists. Distinct from CH-46. |
| C12-04 | Pre-binding pointer choice NOT closed on-chain — CH-43 PARTIAL (Medium) | **P, flagged OPEN** | Freeze returns early when `boundPolicyId == 0` (`GasPassPaymaster.sol:1394`); setters impose no code check; `setReservation` accepts any address with no code check; `VerifyWiring` invoked by no deploy script and absent from the deployment runbook. 8.5.10 "closed" claim overstated. |
| C12-05 | Zero-cap policy bindable on a pre-funded unit — CH-10 MISCLASSIFIED (Medium) | **P, flagged OPEN** | `SponsorshipPolicy.validate()` (`:139-158`) has no `maxSpendPerTx` check; neither `setPolicyAllowed` nor `activatePolicy` checks it; only the funding gate rejects zero-cap (lib `:1487-1488`). 8.5.10 "re-gating" re-gated defender params, not the policy cap. |
| C12-06 | `D0_p` dead/stale; spec-form D-3 tautological (F-12-02, Low — proof integrity) | **P, flagged OPEN** | `fundingSnapshot` written only at `:1651`, read by no gate (grep-verified); `rebaselineDeposit` never updates it; legacy funding never sets it; `fundPolicy` sets it to live `D_after` (includes unattributed deposits). D-3 re-derivation cannot reuse these variables. |

**New headline after Closer 12: 166 ids — P 64 / C 49 / NP 14 / R 17 / S 13 / D 9.**
(160 + 6 new P rows; no letter moves on existing rows.)

## 4. Channel record (not folded into counts)

| Channel | Verdict after Closer 12 | Note |
|---|---|---|
| CH-1–CH-41 | As recorded in 8.5.9/8.5.10, except: CH-10 → **OPEN residual** (C12-05); CH-12 → **CLOSED-BY-ASSUMPTION** (F-S1-1 acceptance is a default, not an explicit choice); CH-37 → **CLOSED by code** (stronger than Gate D recorded — on-chain at `createPolicy`); CH-38 → **CLOSED-BY-ASSUMPTION + residual** (defender↔policy 1:1 is procedure-only; read side takes an arbitrary policyId) | S3 re-verified all 41 against code |
| CH-42 | **CLOSED by code** | PolicyId-bound defender gate (`SelfDefendingController.sol:878-879`); tests 4/4 |
| CH-43 | **PARTIAL** (was claimed CLOSED) | C12-04 |
| CH-44 | **CLOSED by code** | All 5 setters frozen; direction split verified; residual: split trusts the stream controller's `isStreamCancelled` answer (inside CH-43's domain) |
| CH-45 | **CLOSED** (direct test) | `DebitStreamHarness` test, 5/5 |
| CH-46 | **CLOSED for the validation path** | 28 stipend sites verified; postOp leg is CH-48, not CH-46 |
| CH-47 | **CLOSED-BY-ASSUMPTION** (deploy procedure) | Codehash pin enforced by scripts/SDK, not on-chain; hand-rolled deploys bypass it except for the probe; normalized codehash value not independently recomputed in this audit |
| **CH-48** | **OPEN (NEW)** | PostOp gas inflation via uncapped external calls (C12-03) |
| N1 | **CLOSED** (= CH-37) | |
| N2 | **CLOSED-BY-ASSUMPTION** (= CH-38) | |
| N3 | **OPEN** (= CH-17; fails under S and B) | |
| N4 | **CLOSED-BY-ASSUMPTION** (per-unit topology) | |
| N5 | **CLOSED** (= CH-34) | |
| N6 | **OPEN by design** (= CH-30) | |
| N7 | **CLOSED** (= CH-28) | |
| N8 | **PARTIAL** (divergence consequence closed; swallow mechanism CH-14/CH-15 OPEN) | |
| N9 | **ACK** (= CH-39) | |
| N10 | **CLOSED** (= CH-41) | |
| N11 | **ACK, bounded** (= CH-40) | |
| N12 | **ACK** (= CH-8) | |
| N13 | **CLOSED-BY-ASSUMPTION** (= CH-12) | |
| N14 | **EXCL by class** (A5/A6) | |
| N15 | **CLOSED-BY-ASSUMPTION** (= CH-12/B-FUND) | |

**B2-9r (channel-inventory completeness): NOT PROVEN.** A new channel (CH-48) was found in this pass, and two 8.5.10 closure claims were downgraded (CH-43 PARTIAL, CH-10 MISCLASSIFIED). This is the fourth consecutive phase in which a fresh enumeration finds something the previous one missed. What would change the verdict: an exhaustive enumeration method with a machine-checkable completeness argument, or a second consecutive independent re-enumeration finding zero new channels and zero downgraded closure claims. Neither holds today.

## 5. Judgment calls (coordinator, Closer 12)

- **J32 — New finding rows are PROVEN findings, flagged OPEN.** C12-01–C12-06 record defects proven to exist (by code reading and/or execution), not properties proven to hold. The P letter means "the finding is proven", following the F-S1-1/F-858-1 pattern. If a future phase prefers a separate "finding" letter, that is a ledger-rule change to record explicitly.
- **J33 — R-23 is not used as a FAIL driver by itself.** R-23 was OPEN before Closer 12 and remains OPEN; it is a pre-existing accepted residual (bounded, insider-only, loss-making at equal fees), not a new failure. The FAIL verdict is fully determined by B2-9r + D-3 re-derivation + the new findings. However: a future PASS cannot carry a Critical OPEN item without either closing it or an explicit owner acceptance of R-23 as a bounded residual (see coordinator report §5 item 9).
- **J34 — VAL-FLOOR stays CONDITIONAL under M2.** The coordinator independently reproduced both M2 (297,329) and Method A (300,710). M2 is documented, coherent, and not a fabrication — but the pass depends entirely on J27, and the margin is 0.89%. The floor is not promoted.
- **J35 — The `{FULL_SUITE_COUNTS}` placeholder gap is CLOSED.** The 8.5.11 ledger §6 flagged it as unfilled; the committed adoption doc carries the filled numbers. The ledger note was written pre-commit.
