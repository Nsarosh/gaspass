# Phase 8.5.11 — Adoption Record: Owner Decisions D-3–D-6

- **Date:** 2026-12-08
- **Authority:** adopted under the user's directive "Sob pass kor" (pass everything).
  Each decision below quotes the exact recommended default from
  `PHASE_8_5_6_ARCHITECTURE.md` §10. The owner may revisit any of them later;
  a revisit is recorded as a new decision, not a silent edit.
- **Scope:** local only. No deployment, no live transactions, no Mainnet, no PHRS,
  no private keys, no paid services, $0 spent.
- **Repo state:** HEAD `fefda22` (Phase 8.5.10) + this record and one new test file
  (untracked at writing time; no contract, script, or config file changed).
- **Verdict:** stays **FAIL** until closer 12 passes. This record only adopts the
  decisions so closer 12 can run. Nothing here authorises deployment or submission.

## Method

For each decision: (1) the exact 8.5.6 §10 wording is quoted; (2) the current code
was read and checked against the adopted default (file:line citations below —
verified 2026-12-08 against HEAD `fefda22`); (3) where the code already matched,
no code was changed — documentation only; (4) values the owner must supply are
recorded as **DEPLOYMENT-TIME INPUT**s, never invented.

---

## D-3 — O-F2, the ledger shape: ADOPTED

### Exact 8.5.6 §10 wording (quoted)

> "I adopt the single `E_p` definition in §3 (`E_p := D0_p + N_p − X_p`, expected
> deposit only; the 'escrow set aside' reading is deleted) and I accept that the
> re-derivation of D-1, GATE-HOT, and the D-13 bound from it is a proof task for
> the re-audit, not a claim made by this document."

### Adopted

The single `E_p` definition in §3 is adopted: `E_p := D0_p + N_p − X_p`
(expected deposit only). The "escrow set aside" reading is deleted.

### Code verification — ALREADY MATCHES, no fix needed

- **One definition, in storage terms.** `contracts/GasPassPaymaster.sol:862-867`
  (funding-ledger header): "`E_p = fundedTotal - settledSpent - withdrawnTotal
  + ledgerAdjustment`", with `fundedTotal` (N_p) growing ONLY on the one funding
  path (`depositToEntryPoint`, owner-only), `settledSpent` (X_p) growing ONLY in
  `postOp`, and `withdrawnTotal` (W_p) growing ONLY in the gated
  `withdrawFromEntryPoint`. The `DepositRecorded` comment (`:955-960`) states the
  D-3 equivalence explicitly: "`E_p = fundedTotal - withdrawnTotal +
  ledgerAdjustment - settledSpent ≡ D0_p + N_p - X_p`".
- **Single read path.** `expectedDeposit()` (`:1941-1943`) is the one formula;
  the library's pure form `GasPassPaymasterLib.expectedDepositValue`
  (`contracts/GasPassPaymasterLib.sol:605-611`) is the same formula.
- **The §7 treatment is present.** Two-sided validation check
  (`_checkFundingLedger`, `:2055`, invoked from `validatePaymasterUserOp` at
  `:2358`, check 2b) and the ledger-based `min` withdrawal gate
  (`withdrawalAllowance`, `:1927-1941`, `min` of ledger allowance
  `E_p − R − H` and live allowance `D − R − H`).
- **"Escrow set aside" reading is gone.** The only remaining `escrow` mention in
  project contracts is `GasPassPaymaster.sol:397`, a comment about per-policy
  escrow/funding *before activation* — a different, deliberately NOT implemented
  funding model, not an `E_p` definition. No code computes an escrow-set-aside
  `E_p`.

### New regression tests (this phase)

`tests/regression/Phase8511D3D6Adoption.t.sol` (2 tests, both pass):

- `test_d3_singleEpIdentityAcrossTransitions` — asserts the formula
  `expectedDeposit() == fundedTotal + ledgerAdjustment − settledSpent −
  withdrawnTotal` (and that the library pure form agrees) at baseline and
  across a mediated funding, a gated withdrawal, and a settlement.
- `test_d3_epIsNotTheEscrowSetAside` — `E_p` is 10 ether after funding 10
  ether; it equals neither the holdback `H_p` nor the float target `H`.

**Mutation check (proves the tests discriminate):** temporarily dropping
`- int256(settledSpent)` from `expectedDeposit()` made
`test_d3_singleEpIdentityAcrossTransitions` FAIL
(`11000000000000000000 != 10989618722000000000` after the settle); the mutation
was reverted with `git checkout` and both tests pass again. The repo diff after
the check contains no contract change.

### Proof task explicitly NOT claimed by this phase

The re-derivation of D-1, GATE-HOT, and the D-13 bound from the single `E_p`
is a **proof task for closer 12**, not a claim made here — exactly as the
adopted wording states. This phase asserts only that the code implements the
single definition; it does not assert the re-derived bounds.

### Correction — Phase 8.5.13 (C12-06 / D-3)

**Date:** 2026-12-08 · **Author:** Phase 8.5.13, Sergeant 3. The original
text above is preserved; this subsection amends it. (Ledger: C12-06
P flagged OPEN → DISCHARGED; N-CFG-3 NP → CONDITIONAL; D-3r stays
CONDITIONAL — see `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`.)

- **The spec-form identity is DELETED as an executable definition.**
  "`E_p := D0_p + N_p − X_p`" (adopted above from 8.5.6 §3) holds only by
  definitional fiat: the `DepositRecorded` comment
  (`contracts/GasPassPaymaster.sol:975-986`) defines the spec's
  since-reset `N_p` as `netFunded − D0_p + ledgerAdjustment`, which
  folds `ledgerAdjustment` and `D0_p` into `N_p` by construction. The
  equivalence is tautological, not a checkable property of the code
  (Closer 12 F-12-02 / C12-06).
- **The adopted definition is now the CODE-FORM `E_p`:** `E_p =
  fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal`
  (`expectedDeposit()`, `GasPassPaymaster.sol:1941-1943`; pure form
  `GasPassPaymasterLib.expectedDepositValue`, `:605-611`; third inline
  copy in check 10c, `:1193-1194`). This is the only formula any gate
  reads (S2, PROVEN across all 15 transitions).
- **`D0_p` (`fundingSnapshot`) is recorded DEAD/STALE.** Written only by
  `fundPolicy` (`:1732`, to the LIVE deposit — including any unattributed
  direct deposit present at funding time); read by NO gate; never set by
  the legacy funding path (the whole suite runs with `D0_p = 0` while
  `E_p` is correct); never updated by `rebaselineDeposit` (contradicting
  8.5.6 §3). It remains as a deploy-script read-back only, never a gate
  input. Option (i) — making the gates read it — was considered and
  REJECTED in `docs/D3_REDERIVATION_8_5_13.md` §0 (snapshot semantics
  incoherent; validation-gas cost on a 0.89% floor; would change the
  brick condition).
- **The re-derivation is DELIVERED** (no longer "a proof task for closer
  12"): `docs/D3_REDERIVATION_8_5_13.md` re-derives D-1 (code-form
  two-sided float bound `−δ ≤ SHORT_obs ≤ H_halt`), GATE-HOT (code-form
  `min` withdrawal gate, no bypass), and the D-13 bound (same-bundle
  `X_rev ≤ H_halt + maxSpendPerTx`; per-epoch T1) purely from the
  code-form `E_p`, with the telescoping lemma `SHORT_obs = X_rev + E −
  D_dep` pinned by execution
  (`tests/regression/Phase8513Sergeant3.t.sol::test_d3_telescopingLemma_codeFormEp`).
  The 8.5.6 §3 restatement of D-1 as written is NOT re-derived (it
  collapses to `D_dep + δ ≥ E`, a horizon-dependent inequality, not the
  solvency invariant) and is replaced by the two-sided bound. The
  masking bound (gross ≤ 0.0603, net ≤ H) is CARRIED from U-7 §7.3 test
  9, not re-proven on the shipped code — that is why D-3r stays
  CONDITIONAL and N-CFG-3 moves only to CONDITIONAL, not PROVEN.

### Deployment-time inputs

None. D-3 is a pure definition adoption; no value is left unset.

---

## D-4 — B-PM fallback (the operational judgement): ADOPTED (feasible branch)

### Exact 8.5.6 §10 wording (quoted)

> "I judge per-policy deployment (4 deployments + ~8 transactions per policy,
> §5) to be operationally feasible / NOT feasible [delete one]. If NOT feasible,
> the architecture falls back to B-PM (paymaster-granularity accounting:
> per-policy spend caps + total solvency, per-policy money independence
> dropped), and the 8.5.1-MED-1 fix is recorded as capping, not escrow."

### Adopted

**Operationally FEASIBLE** (the "NOT feasible" branch is deleted). B-1:1 is the
architecture. B-PM (paymaster-granularity accounting) is **fallback ONLY** if
the owner later judges per-policy deployment infeasible; that judgement would
itself be a new recorded owner decision, and it would re-record the 8.5.1-MED-1
fix as capping, not escrow.

### Operational basis for the feasibility judgement (recorded)

- Per policy, the §5 procedure is **4 deployments** (unit defender, unit stream,
  unit paymaster, unit reservation) **+ ~8 wiring/funding transactions**
  (wire, create policy, configure defender, allowlist, authorise user(s),
  funding gate + fund, activate) — `PHASE_8_5_6_ARCHITECTURE.md` §5 cost note.
- The procedure is scripted as `scripts/DeployPerPolicyUnit.s.sol` (see below),
  so the per-policy cost is a repeatable script run, not bespoke work.
- **Not measured here:** the exact PHRS cost per policy. §5 states T-N1 must
  measure it and name the PHRS source; T-N1 (Phase 8.5.8) deploys two units
  locally but the live Atlantic PHRS cost/source remains unmeasured. That is a
  known open item, not a blocker to the adoption itself.

### Code verification — ALREADY MATCHES, no fix needed

- **B-1:1 is the shipped topology.** `scripts/DeployPerPolicyUnit.s.sol`
  deploys exactly the four unit contracts per policy (steps 1–4,
  `:deployUnit`), against the SHARED registry + NFT + EntryPoint only, then
  wires, creates, configures, allowlists, funds (step 10, funding gate
  FG-1–FG-11), and activates (step 11). A second live policy can never be
  allowlisted on the same paymaster (F-U7-3; `boundPolicyId`, paymaster
  `:885-893`).
- **The 0.00403-ether margin is NOT used.** Its only occurrence in project code
  is the comment at `contracts/GasPassPaymaster.sol:450-451`: "D-4's
  0.00403-ether margin must NOT be used (~15x smaller than the proven gross
  bound)". No constant, gate, or derivation references 0.00403 ether. The live
  float target is `FUNDING_FLOAT_TARGET = 0.0406286 ether` (paymaster `:627`,
  lib `:213`) — a different number (H ≈ 0.04063, the design float target), not
  the refuted margin.
- **B-PM is not implemented anywhere.** No paymaster-granularity accounting
  path exists in the code; the fallback would require new work, not a flag flip.

### Existing test evidence (not re-written)

- `tests/regression/Phase858TN1.t.sol`: two full units deployed and funded;
  N1 (withdrawal/spend moves only A), N2 (tripping A's breaker leaves B
  validating), F-U7-3 second-policy binding reverts, N3 reserver scoped per
  unit.
- `tests/security/U7FundingLedger.t.sol`: `test_u7_secondPolicyBindingReverts`,
  `test_u7_bindingNeverClearedOnRevoke`,
  `test_u7_replacementPolicyNeedsFreshUnit`.

### What would trigger the B-PM fallback

A later owner judgement, recorded in writing, that per-policy deployment is
operationally infeasible — e.g. the T-N1-measured live PHRS cost per policy is
unaffordable/unfundable, or the ~8-transaction procedure proves unrepeatable in
practice. The trigger is a judgement, not an automatic condition; no code
switches to B-PM on its own.

### Deployment-time inputs

- The live PHRS cost per policy and its funding source (faucet or funded
  deployer wallet) — to be measured/named by T-N1 on Atlantic; **UNSET** here.
- No value was invented.

---

## D-5 — Timelock `minDelay` and key roles: ADOPTED (parameters only)

### Exact 8.5.6 §10 wording (quoted)

> "I set the `TimelockController.minDelay` to [86400 seconds / other: ___], the
> proposer to [deployer multisig address: ___], and I confirm the deployer
> renounces its roles after wiring (CH-9). I understand the timelock does not
> exist today and must be deployed as part of the §5 procedure."

### Adopted (with the blanks filled as far as this phase can fill them)

| Parameter | Adopted value |
|---|---|
| `minDelay` | **86400 seconds** (24 h) — the 8.5.6 recommended minimum, adopted exactly |
| proposer | **deployer multisig** — address **UNSET** (see deployment-time inputs) |
| executor | **`address(0)`** — anyone may execute after the delay, so execution cannot be censored by the proposer |
| canceller | **proposer** (the deployer multisig) |
| deployer renounces roles after wiring (CH-9) | **confirmed as a procedure requirement** (see below) |

### Code verification — NO TIMELOCK EXISTS, nothing depends on one

- **No timelock in project code.** Grep over `contracts/`, `scripts/`, `tests/`:
  the only `TimelockController` hits are (a) the vendored OpenZeppelin library
  at `lib/openzeppelin-contracts/contracts/governance/TimelockController.sol`
  (a dependency, never imported by any project contract), and (b) comments
  stating it does not exist yet — `scripts/DeployPerPolicyUnit.s.sol:59`
  ("the TimelockController once it exists (it does not yet — CH-22; until
  then the single operator holds every unit's keys, A5)") and
  `contracts/GasPassPaymaster.sol:1728-1731, 1789-1793` ("the owner IS the
  timelock … D-5 pending").
- **Nothing depends on a timelock.** No contract reads a timelock address, no
  function requires a timelock caller, no deploy script deploys one. The
  §9 change-10 design ("owner is the timelock — no code change beyond the
  timelock owning the unit") is consistent with this: the mechanism is
  ownership, and ownership is set at deploy time.
- **Current state, stated not hidden:** units are deployed with
  `owner = GASPASS_OWNER` (default `GASPASS_ADMIN`) — one operator address
  holds every unit's keys (CH-9 key collapse / A5). That is the pre-timelock
  state and it stands until the timelock is deployed.

### What this adoption does NOT do

It does **not** instantiate a timelock, deploy one, or set any owner to one.
Instantiation is a deployment-time act under the §5 procedure (precondition:
"one `TimelockController` deployed with `minDelay` … and named proposer …,
executor (`address(0)`), canceller (proposer)"). The deploy script already
accepts the owner as an input (`GASPASS_OWNER`), so once the timelock exists
its address is passed there; no script change is needed for that.

### Deployment-time inputs (UNSET — do not invent)

- **Deployer multisig address** (the proposer / canceller). No address exists
  on file; none is invented here.
- **The timelock deployment itself** (address, `minDelay` = 86400 s as adopted).
- **CH-9 renouncement:** the deployer renouncing its roles after wiring is a
  procedure step to be executed and verified at deploy time (read back roles
  after wiring); it is not verifiable in this local-only phase.

---

## D-6 — `FEE_CEILING` (the sizing constant): ADOPTED (value UNSET)

### Exact 8.5.6 §10 wording (quoted)

> "I set the deployment-wide `FEE_CEILING` to [___ wei/gas], based on the live
> Atlantic base fee at deploy time plus a safety multiple of [___]. I understand
> that if the live base fee exceeds `FEE_CEILING`, new fundings and rebaselines
> revert (fail-closed) until the constant is re-set, and that existing funded
> policies are unaffected."

### Adopted

`FEE_CEILING` is a **deployment-wide constant** whose value is **UNSET**. The
owner sets it at deploy time based on the live Atlantic base fee plus a safety
multiple. **No value is invented by this phase** — not in code, not in tests
(the 1 gwei used in tests is a test value only, see below), not in this record.

### Code verification — ALREADY MATCHES, no fix needed

- **Unset by default.** `feeCeiling` is a plain `uint256` storage field
  (`contracts/GasPassPaymaster.sol:813`), default **0 = unset**. A fresh
  paymaster has `feeCeiling() == 0`.
- **Fail-closed on unset.** The funding derivation reverts the gate with reason
  `"feeCeiling-unset"` when `feeCeiling == 0`
  (`contracts/GasPassPaymasterLib.sol:1511-1512`); a live base fee above the
  ceiling fails with `"basefee-above-feeCeiling"` (`:1519-1520`) — new fundings
  and rebaselines revert while existing funded policies are unaffected (the
  ceiling is read only on the funding/derivation path).
- **Deployment-wide in the procedure.** `scripts/DeployPerPolicyUnit.s.sol`
  documents `GASPASS_UNIT_FEE_CEILING_WEI` as "> 0, deployment-wide constant,
  live Atlantic base fee at deploy time plus a safety multiple" (`:90-92`),
  reads it once per run (`:469`, default 0), and aborts the whole procedure
  with `ProcedureRequiresFeeCeiling` if it is 0 (`:deployUnit` guard). The
  constant is stored per paymaster but sourced from the single deployment-wide
  env var, so every unit in one deployment run shares the value; the script
  sets it on the paymaster before derivation (`:setFeeCeiling` call site).
- **Resettable, frozen while live.** `setFeeCeiling` is owner-only and frozen
  while the unit is live (CH-44, `:1654-1659` — `_requirePointersNotFrozen`),
  so the ceiling cannot be silently resized under live funds; re-setting it
  after a base-fee breach is an owner action, not an automatic one.

### Correction — Phase 8.5.13 (C12-01, fee-ceiling irreversibility)

**Date:** 2026-12-08 · **Author:** Phase 8.5.13, Sergeant 3. The original
text above is preserved; this subsection corrects it. (Ledger: C12-01
stays PROVEN flagged OPEN — the fix is Sergeant 2's scope in 8.5.13, not
this sergeant's. See `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`.)

- **The "resettable" claim above is REFUTED in place (Closer 12 F-12-01 /
  C12-01, Medium).** `setFeeCeiling` (`GasPassPaymaster.sol:1654-1659`)
  calls `_requirePointersNotFrozen()` (`:1462-1474`), which reverts
  whenever `boundPolicyId != bytes32(0)` AND the live deposit is > 0
  (or live reservations exist). A funded unit can therefore NEVER have
  its ceiling changed in place — "re-setting it after a base-fee breach
  is an owner action" is false for live units; it is an owner action
  ONLY for units that were never funded.
- **The ceiling is effectively IMMUTABLE after first funding.** The
  deposit can never reach 0 through normal operation either: the
  withdrawal gate cannot drain below `E_p − R − H`
  (`attributableFloat()`, `:2012-2017`) and sponsored spending is capped
  by the same floor (check 10c), so the freeze condition can never be
  escaped by spending the unit down. `pause()` does not affect the
  freeze (it is not read by `_requirePointersNotFrozen`).
- **Consequence if the live Atlantic base fee rises above a too-low
  ceiling:** all future fundings AND rebaselines (which re-run the gate,
  `:2083-2111`) revert forever; the only recovery is abandoning the unit (its
  attributed funds remain drainable through the `min` gate; the unit
  itself is retired). The fail-closed direction is safe — nothing
  silently resizes under live funds — but the doc overstated recovery.
- **The deploy procedure must treat the initial value as irreversible:**
  pick it from the live Atlantic base fee at deploy time plus a safety
  multiple, and verify it before first funding. (The value and the
  safety multiple remain UNSET deployment-time inputs — this correction
  changes no value, only the irreversibility statement.)
- **✅ CONFIRMED by Sergeant 2's landed work (2026-12-08,
  `PHASE_8_5_13_S2_REPORT.md` §0/§3).** Sergeant 2's verdict on C12-01
  is "DOCUMENTED, no code change": the fee ceiling is effectively
  immutable after first funding; no safe in-place re-setting path
  exists inside the freeze architecture; proven by test (their 14-test
  suite) and recorded as a deployment-time constraint (runbook Step 2d,
  setter docstring). Their only setter change is comment-only (doc
  comment on `setFeeCeiling`, zero bytecode impact). This correction
  therefore matches the LANDED behaviour, not just the behaviour at
  write time — no re-verification against a changed setter is needed,
  because the setter did not change. The row's letter move, if any,
  is the coordinator's call (Sergeant 2 did not claim one).

### Existing test evidence (not re-written)

- `tests/regression/Phase858ConfigGate.t.sol`:
  `test_gate_feeCeilingUnset` — fresh paymaster has `feeCeiling() == 0` and
  `checkFundingGate` returns `(false, "feeCeiling-unset")`;
  `test_gate_basefeeAboveFeeCeiling` — base fee 2 gwei vs 1 gwei ceiling fails
  closed, then passes again at base fee 0. All derivation vectors use
  **1 gwei as a test value only** (header comment: "feeCeiling 1 gwei (>>
  block.basefee 0 in tests)").
- `tests/regression/Phase858TN1.t.sol:457-468`
  (`test_TN1_procedureFailClosed`) — `deployUnit` with `feeCeiling = 0`
  reverts `ProcedureRequiresFeeCeiling`.
- `tests/regression/Phase8510Sergeant2.t.sol` and `Phase858TN1.t.sol` also use
  the 1 gwei test value; none of these is a production value.

### Deployment-time inputs (UNSET — do not invent)

- **`FEE_CEILING` value (wei/gas)** — set at deploy time from the live Atlantic
  base fee plus a safety multiple.
- **The safety multiple** — likewise set by the owner at deploy time.
- The 1 gwei in tests must NOT be copied into a deployment as if it were the
  adopted value; it is a test fixture only.

---

## Deployment-time inputs — consolidated

| # | Input | Decision | Status |
|---|---|---|---|
| 1 | D-5 timelock deployment (address) | minDelay 86400 s; proposer = deployer multisig; executor = `address(0)`; canceller = proposer | **UNSET — deploy as part of §5** |
| 2 | D-5 deployer multisig address | proposer / canceller | **UNSET — no address on file** |
| 3 | D-5 CH-9 deployer role renouncement after wiring | confirmed as a procedure requirement | **To be executed + verified at deploy time** |
| 4 | D-6 `FEE_CEILING` value (wei/gas) | deployment-wide constant, from live Atlantic base fee + safety multiple | **UNSET** |
| 5 | D-6 safety multiple | owner-chosen at deploy time | **UNSET** |
| 6 | D-4 live PHRS cost per policy + funding source | per-policy deployment judged feasible (4 deployments + ~8 txs) | **UNMEASURED — T-N1 to measure/name** |
| 7 | D-3 re-derivation of D-1, GATE-HOT, D-13 bound | proof task for closer 12 | **NOT CLAIMED — closer 12's job** |

---

## Size / gas impact

**None.** No contract, script, or config file was changed — this phase is one
adoption record (this file) plus one test file
(`tests/regression/Phase8511D3D6Adoption.t.sol`, 2 tests). Test files do not
affect deployed bytecode. Paymaster size and gas floors are therefore unchanged
from Phase 8.5.10 (24,490 B / 86 B margin; validate worst 297,329 vs 300k;
postOp opReverted 626,456 vs 650k) — re-confirmed by the full suite run below.

## Test evidence

- New: `Phase8511D3D6AdoptionTest` — **2 passed, 0 failed, 0 skipped**
  (mutation-checked: dropping `settledSpent` from `expectedDeposit()` fails
  `test_d3_singleEpIdentityAcrossTransitions`; reverted, green again).
- Full suite: `forge test` — **769 passed, 0 failed, 2 skipped (771 total,
  49 suites, exit 0)**. Baseline at 8.5.10 was 761 passed / 0 failed / 2
  skipped; the +8 includes my 2 new tests plus other sergeants' in-progress
  test files present in the working tree at run time (e.g.
  `Phase8511BrickDetector.t.sol`, not mine). Zero failures, zero regressions.

## What this phase could NOT do

- **D-3 re-derivation** (D-1, GATE-HOT, D-13 bound from the single `E_p`) — a
  proof task for closer 12, explicitly not claimed here.
- **D-5 instantiation** — no timelock was deployed and no multisig address
  exists to deploy one for; both are deployment-time inputs.
- **D-6 value** — no live Atlantic base fee is observable from this local-only
  phase; the value and its safety multiple are the owner's deploy-time choice.
- **D-4 live cost** — the PHRS cost per policy on Atlantic is unmeasured here;
  T-N1 must measure and name the source.
- **Proof ledger counts** — untouched (another sergeant's area); this record
  makes no ledger claim.
- **F-S1-1** — untouched (another sergeant's area).

## Files

- Adoption record: `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` (this file)
- New tests: `tests/regression/Phase8511D3D6Adoption.t.sol`
