# Phase 8.5.11 — Proof Ledger Update (Verification Sergeant, landed tree)

**HEAD:** `fefda22` (Phase 8.5.10) + 6 untracked files from Sergeants 1–2
(acceptance record, redeploy runbook, brick-detector script + tests,
D-3–D-6 adoption record + tests). **NOT committed** — the coordinator
commits once at the end. Local only: no deployment, no live tx, no
Mainnet, no PHRS, no keys, no paid services, $0.

## Headline — read this first

- **No status-letter moves this phase.** Recount by script (see §4.5):
  **160 ids, P 58 / C 49 / NP 14 / R 17 / S 13 / D 9 — unchanged from
  8.5.10.** Annex C (§4.4) stays P 18 / C 6 / NP 2 / R 0 / S 3 / D 1.
  The retired 39/36/9/7/8 headline is NOT quoted anywhere in this update.
- **One flag closes: F-S1-1 OPEN → ACCEPTED (option a).** The row stays
  **PROVEN** — the brick is still possible by construction; no on-chain
  property changed (no contract diff this phase). What closed is the
  owner-decision flag: option (a) fail-closed is now recorded, with the
  monitoring script + redeploy runbook as the resolution procedure.
  **F-S1-1 is NOT called PROVEN-fixed and is NOT moved to DISCHARGED**
  (see §2.1 and judgment call J30). **Provenance caveat:** the user did
  NOT explicitly choose (a) over (b) — see §2.1.
- **D-3–D-6 are adopted as decisions; their letters do not move**
  (D-3 R, D-3r C, D-4 C, D-5 C, D-6 NP). Adoption is a decision record,
  not a proof — see §2.2 and judgment call J31. The adoptions are
  recorded in §3, not folded into the counts (decisions are not
  obligations).
- **VAL-FLOOR / POSTOP-FLOOR re-measured, values identical to 8.5.10:**
  validate worst case **297,329 vs 300,000 (M2, 0.89% headroom, FLAG
  critically thin)**; Method A on the same tree reads **300,710 — floor
  breached**, so the pass still depends on the J27 methodology.
  PostOp opReverted **626,456 vs 650,000 (3.62% headroom)**.
- **Verdict stays FAIL until closer 12 passes.** The F-S1-1 blocker is
  removed only in the sense of §2.1 (decision recorded, J30 to
  confirm); closer 12 still cannot claim enumeration completeness
  (B2-9r stays NP), and the D-3 re-derivation, D-5 instantiation, and
  D-6 value remain open work (see §6).

## 1. Counting rule (adopted from 8.5.9 §1, unchanged)

One row = one obligation, one unique ID, one status; status is the
leading status token; D-12 and G-10 are one item counted as two rows;
the 89-row baseline and the extended ledger are counted separately;
**channel inventory items (CH-1–CH-47) are NOT proof obligations and
are NEVER folded into obligation totals** — they are recorded in §3
only. A design specification is NOT a proof; a test specification is
NOT a passing test. "REFUTED as stated" needs a new row for a
qualified restatement (rule 6).

**Verification scope (honest boundary).** The Verification Sergeant
independently re-ran: the FULL Foundry suite (769/0/2, 49 suites), SDK
vitest (142/142), SDK + dashboard typechecks (clean), contract sizes,
the gas measurements (M2 landed + Method A via a temporary probe,
deleted after the run), the ledger recount by script, both sergeants'
mutation checks (reproduced, then restored), the detector script's
error paths (no live network), and spot-checked the sergeants' code
citations by grep (see `PHASE_8_5_11_TEST_RESULTS.md` §6). The
acceptance/runbook/adoption prose was read and checked against the
cited code, not re-derived from first principles. The detector was not
run against a live paymaster (none exists); the runbook's
deployment-time steps were not executed live.

## 2. Reclassification register (8.5.11)

### 2.1 F-S1-1 — OPEN flag closes to ACCEPTED (option a); row stays PROVEN (J30)

| Row | Before | After | Evidence |
|---|---|---|---|
| F-S1-1 | **P, flagged OPEN** (owner decision pending) | **P, flagged ACCEPTED (option a)** — fail-closed default; monitoring + redeploy procedure in place; brick still possible by construction | `docs/F_S1_1_ACCEPTANCE.md` (option (a) record, §1–§7); `scripts/DetectBrickedPaymaster.s.sol` (off-chain detector); `docs/F_S1_1_REDEPLOY_RECOVERY.md` (drain → fresh unit → verify → switch → retire); `tests/regression/Phase8511BrickDetector.t.sol` 6/6 pass in the full suite; both mutation checks reproduced (see test-results §2.3). No contract file modified (`git diff` empty). |

**Why the row stays PROVEN (not DISCHARGED, not "fixed").** In this
ledger DISCHARGED means the underlying requirement is satisfied — the
defect fixed (F-858-1: paymaster brought under the size limit) or the
falsification demonstrated (N-U7-1/2/3/4/7: the specified test built
and run). Neither holds for F-S1-1: the defect — any permissionless
direct deposit above δ permanently bricks the paymaster for that
policy — is PROVEN by test and remains true by construction; no
on-chain code changed, δ and H_halt are unchanged, and the
acceptance record itself states the brick is permanent with the
shipped code (§1). Moving the row to D would make the counts claim one
fewer proven finding and imply the brick no longer exists. It does.
What was pending was never the finding — it was the owner decision.
The 8.5.9 convention (J21) counts F-S1-1 under PROVEN with an OPEN
flag, the flag being the decision-pending marker; closing the flag
while keeping P is the convention-preserving change. The resolution is
the acceptance + monitoring + redeploy procedure, not a fix — and the
ledger must keep saying the brick is proven possible, because that is
the fact the procedure exists to manage.

**Provenance — the decision is a default, not an explicit owner
choice.** The acceptance record (§4) states: the user was asked twice
which option to take and then directed "Sob pass kor" (make everything
pass) without picking an option; under that directive option (a) was
taken as the **fail-closed default**, and it is recorded as such so it
can be revisited. The user did NOT explicitly choose (a) over (b).
This ledger therefore records the flag as ACCEPTED (option a, default)
rather than DECIDED, and the blocker-removal is conditional on the
coordinator confirming J30. The owner may override to (b) later under
the conditions the record sets (fresh security review, regression
tests, closer-12 re-run, explicit recorded decision). Closer 12 may
re-examine the provenance. Nothing in this update hides it.

**What the resolution actually consists of (verified, not assumed).**
The detector reads the exact validation quantity (`shortObserved()` at
prefund 0; δ / H_halt read from the paymaster, never hard-coded) and
classifies with the same strict inequalities as `_checkFundingLedger`
— verified at the code level and by the 6 tests, whose boundaries are
pinned to a single wei on both sides (δ healthy, δ + 1 wei bricked;
H_halt healthy, H_halt + 1 wei shortfall-halt, classified distinctly
from the brick). The runbook's Step 2 (drain the attributed float) was
verified against the code: `withdrawFromEntryPoint` is owner-only,
takes the `min` of the two allowances, reverts
`WithdrawalExceedsAttributableFloat`, pays only the custody recipient,
and debits `withdrawnTotal`, so `SHORT_obs` is invariant under
withdrawal and the surplus can never be extracted through the
paymaster. The runbook's ordering rule (new unit verified BEFORE the
old policy is revoked, revocation terminal, 1:1 binding never
released) is consistent with the enforced 1:1 binding (F-U7-3).

### 2.2 D-3–D-6 — adopted as decisions; letters unchanged (J31)

| Row | Before | After | Evidence |
|---|---|---|---|
| D-3 | R (as stated) | **R — unchanged** | Adoption record quotes the 8.5.6 §10 wording and adopts the single-`E_p` definition; the ORIGINAL statement stays refuted as stated (rule 6). The restatement lives in D-3r. |
| D-3r | C (corrected bound; re-derivation is a re-audit task) | **C — unchanged** | New tests pin the single-`E_p` definition in code (formula identity across funding/withdrawal/settlement + library agreement; mutation reproduced). But D-3r is the corrected BOUND, and the re-derivation of D-1, GATE-HOT, and the D-13 bound from the single `E_p` is explicitly NOT claimed by this phase — it is closer 12's job, exactly as the adopted wording states. Pinning the definition is not proving the bound. |
| D-4 | C (0.00403 margin must NOT be used) | **C — unchanged** | Feasible branch adopted (B-1:1 is the architecture; B-PM fallback only, on a later recorded owner judgement). Code already matches; the 0.00403 margin occurs only in the "must NOT be used" comment (verified by grep). The live PHRS cost per policy remains UNMEASURED — the operational basis for the feasibility judgement is a scripted procedure, not a measured cost. Adoption is a judgement, not a proof. |
| D-5 | C | **C — unchanged** | Parameters adopted (minDelay 86400 s; proposer = deployer multisig; executor = address(0); canceller = proposer) — but NOT instantiated: no timelock exists in project code (verified by grep — vendored OZ library only, never imported), the multisig address is UNSET, and CH-9 key collapse stands. A decision about a mechanism that does not exist cannot move the row past CONDITIONAL. |
| D-6 | NP | **NP — unchanged** | Form adopted (deployment-wide constant) but value UNSET; the 1 gwei in tests is a test value only. The substance of D-6 is the sizing value, and no sizing evidence exists (no live Atlantic base fee observable locally). Per §1, a design specification is not a proof; adopting the form adds no sizing evidence, so the row cannot move to C or S on this record. |

**Why adoption does not move letters.** The ledger tracks proof
status, not decision status. Each D-3–D-6 adoption is a recorded owner
decision (under the same "Sob pass kor" general directive as F-S1-1 —
the adoption record states this authority explicitly and that any of
them may be revisited as a new decision, not a silent edit). A decision
removes the "pending" flag; it does not prove the property the row is
about. The adoptions are therefore recorded in §3 below with their
evidence, and the letters stay where the evidence puts them.

### 2.3 Gas floors — re-measured, values identical to 8.5.10

| Row | Before | After | Evidence |
|---|---|---|---|
| VAL-FLOOR | C (M2 297,329, 0.89%) | **C (M2 297,329, 0.89%)** | Landed `GasProfilesPhase84Test` (4 worst-case tests, M2). Method A re-measured this phase via a temporary probe (deleted after the run): **300,710 — floor breached by 710 gas**, exactly the 8.5.10 value. The pass still depends entirely on J27. Validate frame unchanged (291,752) by construction — no contract code changed. |
| POSTOP-FLOOR | C (Method A 626,456, 3.62%) | **C (Method A 626,456, 3.62%)** | Landed test (10), TRUE worst case (per-policy unit defender). All postOp paths identical to 8.5.10 to the gas. 700k floor retained (626,456 vs 700,000: 10.5% headroom). |
| G-8 | R (J1; 626,456 / 3.62%) | **R (J1; 626,456 / 3.62%)** | "650k floor clears ≥10%" still false. Measured headroom → POSTOP-FLOOR. |
| G-11 | R (J2; M2 297,329 / 0.89%; Method A 300,710 breaches) | **R (J2; M2 297,329 / 0.89%; Method A 300,710 breaches)** | "Validation floor 300k clears ≥10%" false under either methodology. Measured headroom → VAL-FLOOR. |

## 3. Decision record (8.5.11 — not obligations, not folded into counts)

| Decision | Resolution | Evidence (verified on the landed tree) |
|---|---|---|
| F-S1-1 → option (a) | **ACCEPTED fail-closed (default)** — no owner override; monitoring + redeploy recovery | Acceptance record; detector script + 6 tests (mutation-checked, reproduced); redeploy runbook (Step 2 verified against code; ordering rule consistent with F-U7-3). Provenance: default under "Sob pass kor", NOT an explicit (a)-over-(b) choice — revisitable (§2.1, J30). |
| D-3 → single `E_p` | **ADOPTED** — `E_p := D0_p + N_p − X_p`, expected deposit only; "escrow set aside" reading deleted | Code already matches (header :862-867, `expectedDeposit()` :1860-1862, lib pure form :544-551); 2 new tests pin the identity (mutation reproduced). Re-derivation NOT claimed — closer 12's job. |
| D-4 → feasible branch | **ADOPTED** — per-policy deployment feasible; B-PM fallback only | Procedure scripted (`DeployPerPolicyUnit.s.sol`); second-policy binding reverts (F-U7-3, existing tests); 0.00403 margin unused (grep). Live PHRS cost UNMEASURED. |
| D-5 → timelock parameters | **ADOPTED (parameters only)** — minDelay 86400 s; proposer = deployer multisig (UNSET); executor = address(0); canceller = proposer; renouncement a deploy-time procedure step | No timelock exists (grep); nothing depends on one; owner = `GASPASS_OWNER` until it exists (CH-9 stands). Instantiation is a deployment-time act. |
| D-6 → deployment-wide constant | **ADOPTED (value UNSET)** — owner sets it at deploy time from live Atlantic base fee + safety multiple | `feeCeiling` default 0 = unset; fail-closed `"feeCeiling-unset"` / `"basefee-above-feeCeiling"`; deploy script aborts on 0 (`ProcedureRequiresFeeCeiling`); frozen while live (CH-44). 1 gwei is test-only. |

## 4. Master ledger tables after 8.5.11

Only changed rows are listed in full; unchanged sections keep their
8.5.10 counts (reproduced by script — see §4.5).

### 4.1 Baseline-89 after 8.5.11 — P 29 / C 36 / NP 9 / R 11 / S 4 (unchanged)

| ID | Status | Δ | Note |
|---|---|---|---|
| G-8 | R | note | J1: "650k floor clears ≥10%" false on the fixed tree (**3.62% on the 8.5.11 landed measurement, 626,456 vs 650k**; identical to 8.5.10). Measured headroom → POSTOP-FLOOR (§4.4). |
| G-11 | R | note | J2: "Validation floor 300k clears ≥10%" false on the fixed tree (**0.89% on the 8.5.11 landed measurement via M2, 297,329 vs 300k**; Method A 300,710 BREACHES the floor; identical to 8.5.10). Measured headroom → VAL-FLOOR (§4.4). |
| D-3 | R | note | Single-`E_p` definition ADOPTED (8.5.11, S2 record); original statement stays REFUTED as stated (rule 6). Restatement → D-3r (§4.4). |
| D-4 | C | note | Feasible branch ADOPTED (8.5.11, S2 record); B-PM fallback only. 0.00403 margin must NOT be used (verified unused — comment only). Live PHRS cost per policy UNMEASURED. |
| D-5 | C | note | Parameters ADOPTED (8.5.11, S2 record): minDelay 86400 s, proposer = deployer multisig, executor = address(0), canceller = proposer. NOT instantiated — no timelock exists, multisig address UNSET. |
| D-6 | NP | note | Form ADOPTED (8.5.11, S2 record): deployment-wide constant, value UNSET. The sizing content remains NOT PROVEN. 1 gwei in tests is a test value only. |

All other §4.1 rows unchanged from 8.5.10.

### 4.2 Annex A (8.5.5 rows, 34) — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 (unchanged)

### 4.3 Annex B (8.5.6 rows, 7) — P 4 / C 2 / NP 1 / R 0 / S 0 / D 0 (unchanged)

### 4.4 Annex C — rows first recorded in 8.5.8 — P 18 / C 6 / NP 2 / R 0 / S 3 / D 1 (unchanged)

| ID | Item | Status | Δ | Evidence |
|---|---|---|---|---|
| F-S1-1 | Out-of-band gaps UNRECOVERABLE — permanent brick + donation griefing | **P, flagged ACCEPTED (option a)** | **Δ flag OPEN → ACCEPTED** | Option (a) fail-closed recorded (`docs/F_S1_1_ACCEPTANCE.md`); detector (`scripts/DetectBrickedPaymaster.s.sol`, 6/6 tests, mutation-checked); redeploy runbook (`docs/F_S1_1_REDEPLOY_RECOVERY.md`). The brick is still possible by construction — the finding stays PROVEN, the defect is accepted as a monitored residual, NOT fixed. Provenance: fail-closed DEFAULT under "Sob pass kor", not an explicit (a)-over-(b) choice — revisitable (J30). |
| D-3r | Corrected bound `X_rev ≤ H_halt + maxSpendPerTx + D_dep + E_mask` (restatement of D-3, rule 6) | C | note | Single-`E_p` definition ADOPTED and pinned by 2 new tests (formula identity + library agreement, mutation reproduced). The BOUND's re-derivation from the new `E_p` remains a re-audit task (closer 12) — NOT claimed. D-4's 0.00403-ether margin must NOT be used. |
| VAL-FLOOR | Validation worst-case vs 300k floor (fixed tree) | C | re-measured | **Re-measured 8.5.11 (M2, landed tree): 297,329 vs 300,000 — passes with 0.89% headroom (2,671 gas).** CONDITIONAL: critically thin. Method A on the same tree reads 300,710 (breach, re-measured this phase via a temporary probe, deleted after the run) — the pass depends on the M2 methodology (J27). (8.5.10: 297,329 / 0.89% via M2; Method A 300,710.) |
| POSTOP-FLOOR | PostOp worst-case opReverted vs 650k floor (fixed tree) | C | re-measured | **Re-measured 8.5.11 (Method A, landed tree, TRUE worst case on per-policy unit defender): 626,456 vs 650,000 — passes with 3.62% headroom (23,544 gas).** CONDITIONAL: thin headroom; 700k floor retained (G-7 holds). (8.5.10: 626,456 / 3.62%.) |

C.2 subtotal after 8.5.11: P 1 (F-S1-1) / C 4 (VAL-FLOOR, POSTOP-FLOOR,
D-3r, B2-6r) / NP 2 (H-HALT-DEV, B2-9r) / D 1 (F-858-1) — unchanged.
CHG subtotal after 8.5.11: P 17 (1,2,5,6,9,10,11,12,13,14,15,16,17,
18,19,21,22) / C 2 (7,8) / S 3 (3,4,20) — unchanged.

### 4.5 Recount (script — do not trust the file's sums)

Script `/tmp/8511-recount.py` parses §4.1–§4.4 of
`PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` (the last file carrying complete
tables), expands grouped ID cells, and counts by leading status token
(§1 rule). It reproduces the 8.5.9 headline exactly, then the 8.5.10
headline exactly after the CHG-13 C→P delta, before the 8.5.11 delta:

```
§4.1: 89 ids  P 29 / C 36 / NP 9 / R 11 / S 4 / D 0
§4.2: 34 ids  P 7 / C 5 / NP 2 / R 6 / S 6 / D 8
§4.3: 7 ids   P 4 / C 2 / NP 1 / R 0 / S 0 / D 0
§4.4: 30 ids  P 17 / C 7 / NP 2 / R 0 / S 3 / D 1
TOTAL: 160 ids  P 57 / C 50 / NP 14 / R 17 / S 13 / D 9   (8.5.9 file)
--- after 8.5.10 delta CHG-13 C->P ---
TOTAL: 160 ids  P 58 / C 49 / NP 14 / R 17 / S 13 / D 9   (8.5.10 headline reproduced exactly)
--- after 8.5.11 delta — no letter moves ---
TOTAL: 160 ids  P 58 / C 49 / NP 14 / R 17 / S 13 / D 9
```

## 5. Judgment calls for the coordinator (new — J30–J31, to confirm)

- **J30 — F-S1-1 stays PROVEN with the OPEN flag closed to ACCEPTED
  (option a), not moved to DISCHARGED.** The decision is recorded
  (acceptance + monitoring + redeploy procedure) and the blocker is
  removed in that sense only; the defect is accepted as a monitored
  residual, not fixed. The alternative (P→D, "discharged as a design
  decision") was considered and rejected: D in this ledger means the
  underlying requirement is satisfied, and the brick remains possible
  by construction. If J30 is rejected in favour of D, the counts become
  P 57 / D 10 and the ledger would stop recording the brick as a proven
  finding — that trade-off should be decided explicitly, not by
  default. The provenance caveat (default under "Sob pass kor", not an
  explicit (a)-over-(b) choice) stands either way.
- **J31 — D-3–D-6 letters unchanged despite adoption.** Adoption is a
  decision record, not a proof: D-3 stays R (as stated), D-3r stays C
  (bound re-derivation is closer 12's), D-4 stays C (PHRS cost
  unmeasured), D-5 stays C (not instantiated), D-6 stays NP (value
  unset). If the coordinator judges that adoption alone should move a
  row (e.g. D-6 NP→S for the adopted form), that is a ledger-rule
  change to record explicitly — the §1 rule ("a design specification
  is NOT a proof") currently blocks it.

## 6. Still open (8.5.11 does not close these)

- **F-S1-1 (P, ACCEPTED (option a))** — decision recorded as a
  fail-closed default (J30 to confirm; provenance in §2.1). The brick
  remains possible by construction; the mitigation is monitoring +
  redeploy, not a fix. Owner may revisit to (b) under the record's
  conditions.
- **D-3 re-derivation** (D-1, GATE-HOT, D-13 bound from the single
  `E_p`) — closer 12's job, explicitly not claimed.
- **D-5 instantiation** — no timelock, no multisig address; CH-9 key
  collapse stands until deploy time.
- **D-6 value + safety multiple** — unset; set at deploy time from the
  live Atlantic base fee.
- **D-4 live PHRS cost per policy** — unmeasured; T-N1 to measure/name.
- **B2-9r (NP)** — enumeration completeness not proven.
- **Validation headroom 0.89% (M2)** and **postOp headroom 3.62%** —
  both thin; Method A still breaches the validation floor by 710 gas.
  Paymaster size margin is 86 B (24,490 B).
- **F-858-1 (D)** — discharged in 8.5.9; stays discharged (paymaster
  24,490 B, under the 24,576 B limit). Size test is the guard.
- **Documentation gap (flagged, not fixed):**
  `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` contains the unfilled
  placeholder `{FULL_SUITE_COUNTS}` in its "Test evidence" section.
  Verified numbers: 769 passed / 0 failed / 2 skipped, 49 suites
  (see `PHASE_8_5_11_TEST_RESULTS.md` §1).
- **External blockers (unchanged):** competition link, testnet-only
  deployer wallet, PHRS funding, alternate Atlantic RPC / Debug-API
  key, git remote URL. No deployment is authorized.
