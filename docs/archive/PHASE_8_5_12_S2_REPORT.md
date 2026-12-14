# Phase 8.5.12 — Closer 12, Sergeant 2 Report: D-3–D-6 and Accounting

- **Role:** Sergeant 2 (D-3–D-6 and accounting), Closer 12 fresh independent adversarial re-audit.
- **Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11, HEAD `master`).
- **Working tree:** clean before and after this audit (`git status --short` empty). No contract, test, SDK, script, or existing document was modified. No commit made.
- **Scope:** read-only audit from shipped Solidity source + deployment scripts only. Prior reports (incl. `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` and `PHASE_8_5_6_ARCHITECTURE.md`) were treated as claims to check, never as proof. Every claim below cites file:line in the shipped code.
- **Budget:** $0. Local only. No deployment, transactions, PHRS, Mainnet, private keys, or paid services.

## Executive verdicts

| Item | Verdict |
|---|---|
| D-3 code identity `E_p = fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal` | **PROVEN** — single formula, verified at every writer, every reader, and by execution (adoption tests + independent mutation re-check). |
| D-3 spec-form identity `E_p ≡ D0_p + N_p − X_p` (as stated in the adoption doc / 8.5.6 §3) | **NOT PROVEN as an independent identity** — holds only by definitional fiat of `N_p` (see F-12-02). The code implements the cumulative 4-variable formula; `D0_p` is never read by any gate. |
| D-3 re-derivation of D-1, GATE-HOT, D-13 bound from the single `E_p` | **NOT PROVEN — not attempted in this report.** Explicitly a closer-12 proof task; no re-derivation is offered here. F-12-02 is a trap for whoever attempts it (code's ledger is cumulative-since-deployment; spec's `N_p` is since-last-rebaseline; `D0_p` is stale after rebaseline). |
| D-3 consistency: `expectedDeposit()` vs validation check 2b vs withdrawal gate | **PROVEN** — same `E_p`, same δ, same `H_halt`, same `H`, same `R` (one nuance: duplicated constant declarations, F-12-03). |
| D-4 B-1:1 (one paymaster per policy) | **PROVEN as enforced** — but enforcement lives in the registry + allowlist, not in the deploy script (F-12-04). No B-PM fallback exists anywhere in code/scripts. |
| D-5 timelock adoption | **DECISION ADOPTED / CODE NOT IMPLEMENTED / DEPLOYMENT-TIME PENDING** — correctly stated in the adoption doc. No timelock exists; all adopted parameters live only in the doc; every privileged function still runs under a single owner address (CH-9 key collapse stands). |
| D-6 fee ceiling | **PROVEN fail-closed on unset; "resettable" claim REFUTED for live units** (F-12-01). Value UNSET (correct); no test-fixture leakage into deployment config. |
| Adoption tests `Phase8511D3D6Adoption.t.sol` | **2/2 PASS**; mutation sensitivity **independently re-verified** in a disposable copy outside the repo (dropping `settledSpent` fails exactly as the adoption doc claimed). |

**Bottom line for the coordinator:** the D-3 accounting identity, as the code actually implements it, is proven. The adoption doc's presentation of it as `D0_p + N_p − X_p` is not independently executable and its `D0_p` maintenance contradicts 8.5.6 §3. Two findings matter for the closer-12 verdict: F-12-01 (fee ceiling cannot be reset on a live funded unit — the D-6 "resettable" claim is false in place, so a too-low ceiling is a permanent funding halt until the unit is abandoned) and F-12-02 (the D-1/GATE-HOT/D-13 re-derivation cannot reuse the spec-form variables as written). Neither is a funds-safety hole — both are availability / proof-integrity issues — but neither should be promoted past its evidence.

## 1. D-3 re-derivation — transition table

Operative code identity (the only formula any gate reads):

- `expectedDeposit()` — `contracts/GasPassPaymaster.sol:1860-1862`:
  `int256(fundedTotal) + ledgerAdjustment − int256(settledSpent) − int256(withdrawnTotal)`
- Pure form `GasPassPaymasterLib.expectedDepositValue` — `contracts/GasPassPaymasterLib.sol:544-551`: identical formula.
- Third inline copy in validation check 10c — `contracts/GasPassPaymasterLib.sol:1132-1136`: identical formula recomputed from ledger fields.

**Writer inventory (exhaustive, by grep over `contracts/`):** the four ledger variables have exactly four writer sites, matching the adoption doc's "grows ONLY" claims:

| Variable | Writers |
|---|---|
| `fundedTotal` | `fundPolicy` (`GasPassPaymaster.sol:1658`), `depositToEntryPoint` (`:1703`) |
| `settledSpent` | `_finishPostOp` (`:2967`, via `recordFundingLedger` reconstruction) |
| `withdrawnTotal` | `withdrawFromEntryPoint` (`:1739`) |
| `ledgerAdjustment` | `rebaselineDeposit` (`:2027`) |

Constants (verified identical in both declarations): δ = 0.001 ether (`GasPassPaymaster.sol:608`, `GasPassPaymasterLib.sol:209`); `H_halt` = 0.06 ether (`:619`, Lib `:211`); `H` = 0.0406286 ether (`:627`, Lib `:213`).

| # | Transition | Ledger moves | Live `D` moves | `E_p` identity | Verdict |
|---|---|---|---|---|---|
| T1 | Gated funding `fundPolicy` (`:1646-1662`) | `fundedTotal += amt`; `fundingSnapshot[policy] = D_after` | `D += amt` | `E_p += amt`; `SHORT_obs` unchanged | **PROVEN** preserved. Note: snapshot records live `D_after`, which includes any unattributed direct deposit present at funding time — `D0_p` ≠ mediated funding (see F-12-02). |
| T2 | Legacy funding `depositToEntryPoint` (`:1693-1711`, gate in Lib `:503-544`) | `fundedTotal += amt`; snapshot NOT updated | `D += amt` | `E_p += amt`; `SHORT_obs` unchanged | **PROVEN** preserved as formula; `D0_p` left stale/0 (harness funds 10 ether this way, snapshot stays 0 — the whole suite's accounting runs with `D0_p = 0`). |
| T3 | Permissionless direct `depositTo` (EntryPoint, anyone) | none | `D += amt` | `E_p` unchanged; `SHORT_obs` falls by `amt`; validation halts if `SHORT_obs < −δ` | **PROVEN** preserved; detection is the designed behaviour (header comment `:431-437`). |
| T4 | `postOp` success (`_finishPostOp` `:2948-2970`) | `settledSpent += chargeTrue` (reconstructed, not exact actual charge) | `D −= actual charge` (incl. postOp gas reserve the EntryPoint charges but never passes in) | `E_p −= chargeTrue`; `SHORT_obs` moves by reconstruction error only (budget ~11k gas/op per header `:442-456`) | **PROVEN** preserved as formula; `E_p ≈ D` within the stated error budget, not exactly. |
| T5 | `postOp` reverted (whole frame reverts) | none (`settledSpent` write rolls back) | `D −= actual gas cost` | `E_p` unchanged; `SHORT_obs` rises by exactly the unrecorded charge; next validation halts once it exceeds `H_halt` | **PROVEN** preserved; halt behaviour matches header `:464-469`. |
| T6 | Gated withdrawal `withdrawFromEntryPoint` (`:1733-1748`) | `withdrawnTotal += amt` | `D −= amt` | `E_p −= amt`; `SHORT_obs` unchanged | **PROVEN** preserved; gate is `min(allowLedger, allowLive)` (`:1736-1738`). |
| T7 | Reconciliation `rebaselineDeposit` (`:2002-2030`) | `ledgerAdjustment += (D_live − E_p)` (= `−SHORT_obs`); only if `SHORT_obs ∈ [−δ, H_halt]` (`Lib.checkFundingLedgerValue :559-567`) | none | `E_p := D_live` by construction | **PROVEN** preserved as formula. `fundingSnapshot` is NOT updated — contradicts 8.5.6 §3 "D0_p updated only by a gated rebaseline-as-funding-event" (F-12-02). Surplus `> δ` is never adoptable (reverts `UnaccountedSurplus`). |
| T8 | Reservation `reserve` / `release` / `releaseExpired` / `markFailed` (`contracts/SponsorshipReservation.sol`, interface `:89-142`) | none (`R` lives in the reservation contract, not the ledger) | none | `E_p` unchanged; `R` moves, so `attributableFloat` (`E_p − R − H`), the withdrawal gate, and check 10c all move with it | **PROVEN** preserved (`E_p` is independent of `R` by design). |
| T9 | Stake `addStake` / `unlockStake` / `withdrawStake` (`:1764-1800`) | none | none (stake is EntryPoint-side, outside `D`) | `E_p` unchanged | **PROVEN** preserved (out of scope by design, 8.5.6 §4 S2-N3). |
| T10 | Native withdrawal `withdrawNative` (`:1813-1824`) | none | none (native balance `B` is a separate bucket) | `E_p` unchanged | **PROVEN** preserved. |
| T11 | Pause / unpause (`:1546-1557`, `onlyOwnerOrGuardian` / `onlyOwner`) | none | none | `E_p` unchanged; validation blocked while paused; rebaseline requires paused | **PROVEN** preserved. |
| T12 | Policy revoke / `setPolicyAllowed(false)` (Lib `:1264-1356`) | none; `boundPolicyId` is NEVER cleared on revoke (Lib `:1308-1325`) | none | `E_p` unchanged; validation denies; attributed funds remain drainable via the `min` gate | **PROVEN** preserved. |
| T13 | Rebind after registry-read failure (Lib `:1326-1345`, `catch → released = true`, `PolicyRebound`) | none, but attribution changes: the same ledger is now bound to a different policy; `fundingSnapshot` keyed by the old policy is orphaned | none | Formula preserved; **attribution is not** — reachable only via owner-only `setRegistry` re-point + re-allowlist, deliberate recovery path | **CONDITIONAL** — preserved as formula, attribution change is by owner design, not by proof. |
| T14 | `setFeeCeiling` (`:1573-1578`) | none | none | `E_p` unchanged; affects only future funding/rebaseline gates | **PROVEN** preserved — but see F-12-01: the setter is frozen on any live funded unit. |
| T15 | Funding-gate derivation / `checkFundingGate` (`:1605-1636`) | none (pure reads) | none | `E_p` unread by derivation except via gate inputs; `feeCeiling` read from storage | **PROVEN** preserved (read-only). |

**D-3 re-derivation — stated explicitly:** the code-form identity `E_p = fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal` is **PROVEN** across all 15 transitions above. The spec-form identity `E_p ≡ D0_p + N_p − X_p` is **NOT PROVEN as an independent identity**: it holds only if `N_p` is defined as `netFunded − D0_p + ledgerAdjustment` (the `DepositRecorded` comment, `GasPassPaymaster.sol:955-960`), which folds `ledgerAdjustment` and `D0_p` into `N_p` by construction — i.e. the equivalence is tautological, not a checkable property of the code. The D-1 / GATE-HOT / D-13 re-derivation from the single `E_p` was **not attempted here** and remains **NOT PROVEN** in this report.

## 2. Consistency: `expectedDeposit()` vs check 2b vs withdrawal gate

| Check | `E_p` source | δ | `H_halt` | `H` | `R` | Verdict |
|---|---|---|---|---|---|---|
| `expectedDeposit()` (`:1860-1862`) | direct formula | — | — | — | — | reference |
| Validation check 2b `_checkFundingLedger` (`:2055-2063`, called from `validatePaymasterUserOp` at `:2277`) | `shortObservedAtValidation` → `shortObserved()` (`:1866-1876`) → `expectedDeposit()` | `FUNDING_DELTA` (paymaster `:608`) | `FUNDING_HALT_BOUND` (`:619`) | n/a | n/a (prefund subtracted, `:2050-2052`) | **PROVEN consistent** |
| Rebaseline two-sided check (`:2019-2027` via `Lib.checkFundingLedgerValue :559-567`) | `expectedDeposit()` passed in as `expectedBefore` | `FUNDING_DELTA` (Lib `:209`) | `FUNDING_HALT_BOUND` (Lib `:211`) | n/a | n/a (prefund = 0) | **PROVEN consistent** — same δ and `H_halt` values as check 2b; same error types (`UnaccountedSurplus` / `UnaccountedShortfall`). |
| Withdrawal gate `withdrawalAllowance()` (`:1941-1951`) | `allowLedger = attributableFloat()` (`:1931-1936`) = `E_p − R − H`; `allowLive = Lib.attributableFloatValue(live D, R)` (`Lib:572-575`) | n/a | n/a | `FUNDING_FLOAT_TARGET` (`:627` / Lib `:213`) | `reservedTotalForBoundPolicy()` (`:1897-1925`) — the same call feeds both legs | **PROVEN consistent** — the `min()` uses the same `E_p` as `expectedDeposit()` and the same `H` and `R` on both legs, so a direct deposit can raise only the live leg and never the `min`. |
| Validation funding cap, check 10c (Lib `:1124-1143`) | inline recomputation of the same 4-variable formula from ledger fields | n/a | n/a | `FUNDING_FLOAT_TARGET` (Lib `:213`) | `_reservedTotalForBoundPolicy` (Lib `:596-624`) | **PROVEN consistent in value** — same formula, same `H`, same `R` semantics. It is a third copy of the formula (see F-12-03). |

Nuances (observations, not inconsistencies):
- Check 2b reads live `D` through a gas-capped `balanceOf` (30k stipend, `:1875`); rebaseline (`:2022`) and the withdrawal live leg (`:1949`) read it uncapped. Same value under an honest EntryPoint; a burning EntryPoint fails validation closed but not the owner reads.
- Sign conventions agree everywhere: `SHORT_obs = E_p − D_live − prefund`; negative = unattributed surplus, positive = unaccounted outflow (`:1866-1876`, `:2047-2052`).

## 3. D-4 topology audit

- **B-1:1 is enforced — but not by the deploy script.** `scripts/DeployPerPolicyUnit.s.sol` deploys a fresh paymaster per invocation (steps 1–4, `:261-283`) and relies on downstream reverts: the registry's first-binding-wins rule (`contracts/GasPassRegistry.sol:387-388,493-499` — second `createPolicy` on the same paymaster reverts `PaymasterAlreadyBound`) and the paymaster allowlist (`GasPassPaymasterLib.sol:1264-1356` — second different policy reverts `PolicyBindingConflict`, `:1340-1344`). The script's reuse path does verify the reused paymaster's bound policy matches (`DeployPerPolicyUnit.s.sol:340-352`). Enforcement is therefore real and two-layered, but no script-level assertion states "this paymaster serves exactly one policy" — the property emerges from registry + allowlist.
- **No shared-paymaster deployment path exists that can actually share.** The singleton script `scripts/DeployGasPass.s.sol` deploys ONE paymaster (`:308-318`) and never sets `feeCeiling` (see §6) — but the registry rule above means that singleton can only ever bind one policy; a second policy creation against it reverts. The singleton is a degenerate one-policy unit, not a sharing path.
- **No B-PM fallback exists.** Grep over `contracts/` + `scripts/` for `B-PM` / paymaster-granularity accounting: zero implementation hits (only prose mentions in comments/docs). The fallback would require new work, not a flag flip — the adoption doc's claim is verified.
- **Escape hatch (by owner design):** if the registry read of the bound id fails (e.g. after owner-only `setRegistry` re-points at a new registry), `setPolicyAllowed` treats the binding as released and rebinds (`Lib:1326-1345`, `PolicyRebound`). B-1:1 can therefore be broken by an owner registry re-point + re-allowlist. Deliberate recovery path, owner-only; recorded here so closer 12 does not treat B-1:1 as unconditional.
- **Adoption-doc line refs:** "boundPolicyId, paymaster :885-893" — the declaration is at `:894`; trivial drift, substance correct.

## 4. D-5 timelock audit

- **No timelock exists.** Grep for `TimelockController` over `contracts/`, `scripts/`, `tests/` (excluding vendored `lib/openzeppelin-contracts`): only three hits, all comments — `scripts/DeployPerPolicyUnit.s.sol:59` ("it does not yet — CH-22"), `contracts/GasPassPaymaster.sol:1729-1731` and `:1789-1793` ("the owner IS the timelock … D-5 pending"). No project contract imports it, no script deploys it, no test references it. Verified.
- **Adopted parameters exist only in the adoption doc** (`docs/PHASE_8_5_11_D3_D6_ADOPTION.md`, D-5 table): `minDelay` 86400 s; proposer = deployer multisig (**UNSET — no address on file**); executor = `address(0)`; canceller = proposer; deployer renounces roles after wiring (CH-9, procedure step). Nothing in code or config enforces any of them. Status per parameter: **DEPLOYMENT-TIME PENDING** (correctly stated in the doc).
- **Privileged functions with no timelock path (all of them):** every `onlyOwner` function on the paymaster runs under the single `owner` address today (`GASPASS_OWNER`, default `GASPASS_ADMIN` — `DeployPerPolicyUnit.s.sol:85,95`): `setRegistry` (`:1332`), `setDefender` (`:1343`), `setStreamController` (`:1355`), `setReservation` (`:1370`), `setPolicyAllowed` (`:1412`), `setLegacyPaymasterDataAllowed` (`:1430`), `setGuardian` (`:1441`), `setStream`/`clearStream` (`:1480`, `:1500`), `unpause` (`:1555`), `setFeeCeiling` (`:1573`), `fundPolicy` (`:1646`), `depositToEntryPoint` (`:1693`), `withdrawFromEntryPoint` (`:1733`), `addStake`/`unlockStake`/`withdrawStake` (`:1764`, `:1776`, `:1795`), `withdrawNative` (`:1813`), `rebaselineDeposit` (`:2002`); plus `pause` (`:1546`, `onlyOwnerOrGuardian`). CH-9 key collapse stands exactly as the adoption doc states it. The doc's claim that the deploy script "already accepts the owner as an input … so once the timelock exists its address is passed there; no script change is needed" is verified (`_resolveConfig`, `DeployPerPolicyUnit.s.sol:461`).

## 5. D-6 fee ceiling audit

- **Unset by default: PROVEN.** `feeCeiling` is plain storage, default 0 (`GasPassPaymaster.sol:813`); a fresh paymaster has `feeCeiling() == 0`.
- **Fail-closed on unset: PROVEN.** `_derive` returns `"feeCeiling-unset"` when `feeCeiling == 0` (`GasPassPaymasterLib.sol:1511-1512`); base fee above the ceiling returns `"basefee-above-feeCeiling"` (`:1519-1520`); the ceiling is read only on the funding/derivation path, so existing funded policies keep validating.
- **Deploy script aborts on 0: PROVEN.** `DeployPerPolicyUnit.s.sol:231` (`if (cfg.feeCeiling == 0) revert ProcedureRequiresFeeCeiling()`), env default 0 at `:469`. The value is read once per run from the single env var `GASPASS_UNIT_FEE_CEILING_WEI` (`:90-92,469`) and set on the paymaster before derivation (`:372-374`) — deployment-wide within one run, as claimed.
- **No silent default: PROVEN.** No other script references `feeCeiling` or `GASPASS_UNIT_FEE_CEILING_WEI` (grep over `scripts/` — only `DeployPerPolicyUnit.s.sol`). In particular `scripts/DeployGasPass.s.sol` never sets a ceiling, so a singleton-deployed paymaster sits at 0 until an owner manually calls `setFeeCeiling` while unbound/unfunded — fail-closed, but the "deployment-wide constant" discipline exists only in the per-policy-unit procedure.
- **No test-fixture leakage: PROVEN.** `1 gwei` appears only as a test fixture (`tests/regression/Phase858ConfigGate.t.sol:16,24`, `Phase8510Sergeant1.t.sol:281-282`, `Phase8510Sergeant2.t.sol:197`, etc.). No script, config, or contract defaults to it; no path copies a test value into deployment config.
- **"Resettable" claim: REFUTED for live units — see F-12-01.** `setFeeCeiling` has no nonzero check either: an owner can set the ceiling back to 0 on an unfunded unit (fail-closed footgun, minor).

## 6. Test evidence

### 6.1 Adoption tests (run by this auditor)

Command: `cd ~/workspace/pharos-gaspass && export PATH="$HOME/.foundry/bin:$PATH" && forge test --match-contract Phase8511D3D6AdoptionTest -vv`

Result: **2 passed, 0 failed, 0 skipped.**
- `[PASS] test_d3_singleEpIdentityAcrossTransitions()` (gas 1,371,859)
- `[PASS] test_d3_epIsNotTheEscrowSetAside()` (gas 39,111)

### 6.2 Mutation sensitivity (independently re-verified by this auditor)

Method: copied the repo to a disposable directory **outside** the repo (`~/workspace/tmp-mut12/`, contracts+tests+scripts+lib+foundry.toml+remappings.txt only), mutated `expectedDeposit()` at `contracts/GasPassPaymaster.sol:1861` to drop `- int256(settledSpent)`, ran the adoption tests there. The repo itself was never modified (`git status` clean throughout).

Result: **1 passed, 1 failed** — `test_d3_singleEpIdentityAcrossTransitions` FAILS with `D-3: E_p is the single mediated-ledger definition: 11000000000000000000 != 10989618722000000000`, exactly the values quoted in the adoption doc. `test_d3_epIsNotTheEscrowSetAside` still passes under this mutation (it does not touch `settledSpent` — it pins `E_p ≠ H`, not the settlement term). Mutation sensitivity is therefore **verified for the identity test, not for the escrow test**. The disposable copy was left in place for the coordinator to inspect and is not part of the repo.

### 6.3 Full suite

Command: `cd ~/workspace/pharos-gaspass && export PATH="$HOME/.foundry/bin:$PATH" && forge test`

Result: **769 passed, 0 failed, 2 skipped (771 total, 49 suites), exit 0, in 246.41 s.** This exactly matches the claimed Phase 8.5.11 state (769/0/2). Note: a first full-suite run was lost to a runtime restart (empty log, no confirmed result); the figure above is from a clean re-run, not the lost run. `git status` after the run shows only untracked report files (`PHASE_8_5_12_S1_REPORT.md` from a sibling sergeant, and this report) — no source file was modified; `forge test` only regenerated gitignored build artifacts.

## 7. Consolidated findings

| ID | Severity | Title | Status |
|---|---|---|---|
| F-12-01 | **Medium** | D-6 ceiling is NOT resettable on a live funded unit — "resettable" claim refuted in place | **REFUTED claim** (code is fail-closed; the doc overstates recovery) |
| F-12-02 | **Low** (proof integrity; no funds impact) | `D0_p` (`fundingSnapshot`) is a dead, stale variable; spec-form `E_p ≡ D0_p + N_p − X_p` is tautological, not executable | **NOT PROVEN** (spec form); code form PROVEN |
| F-12-03 | **Low** | δ / `H_halt` / `H` and the `E_p` formula exist in 2–3 independent copies with no compile-time linkage | Observation / drift risk |
| F-12-04 | **Low** | B-1:1 enforced by registry + allowlist, not by the deploy procedure; rebind escape hatch via registry re-point | **CONDITIONAL** enforcement |
| F-12-05 | **Info** | `setFeeCeiling` accepts 0 (re-unset) on unfunded units; singleton deploy path never sets a ceiling | Observation |
| F-12-06 | **Info** | Adoption-doc line refs drifted slightly (`withdrawalAllowance` cited `:1927-1941`, actual `:1941-1951`; `boundPolicyId` cited `:885-893`, actual `:894`) | Doc hygiene only |

### F-12-01 (Medium) — fee ceiling cannot be reset on a live funded unit

`setFeeCeiling` (`GasPassPaymaster.sol:1573-1578`) calls `_requirePointersNotFrozen()` (`:1393-1405`), which reverts whenever `boundPolicyId != bytes32(0)` AND live deposit `> 0` (or live reservations exist). A funded unit therefore can never have its ceiling changed in place. The withdrawal gate cannot drain the deposit to 0 — `attributableFloat()` (`:1931-1936`) always leaves `H` (0.0406286 ether) plus `R` behind — and sponsored spending is capped by the same `E_p − R − H` floor (check 10c), so the deposit cannot reach 0 through normal operation either. `pause()` does not affect the freeze (it is not read by `_requirePointersNotFrozen`). Consequence: if the live Atlantic base fee rises above a too-low `FEE_CEILING`, all future fundings AND rebaselines (which re-run the gate, `:2009`) revert forever; the only recovery is spending the unit down (itself floored at `H`) or abandoning the unit. The adoption doc's "Resettable, frozen while live (CH-44) … re-setting it after a base-fee breach is an owner action" is therefore misleading: re-setting is an owner action only for units that were never funded. The fail-closed direction is safe — nothing silently resizes under live funds — but the doc should state the ceiling is effectively immutable after first funding, and the deploy procedure should treat the initial value as irreversible. No code change is proposed by this read-only audit.

### F-12-02 (Low) — `D0_p` is dead and stale; spec-form identity is tautological

- `fundingSnapshot` is written only by `fundPolicy` (`:1651`) and read only by the deploy script's read-back check (`DeployPerPolicyUnit.s.sol:431-432`), tests, and the SDK ABI. **No contract gate reads it.** `expectedDeposit()` never uses it.
- 8.5.6 §3 defines `D0_p` as "the deposit at funding (snapshot at first funding; updated only by a gated rebaseline-as-funding-event)". Code does the opposite on both halves: `rebaselineDeposit` (`:2002-2030`) never touches `fundingSnapshot`, and the legacy funding path `depositToEntryPoint` never sets it (the harness funds 10 ether this way — `tests/helpers/GasPassHarness.sol:247` — leaving snapshot 0 while `E_p` works correctly).
- `fundPolicy` sets the snapshot to live `depositAfter` (`:1651`), which includes any unattributed direct deposit present at funding time — so even where set, `D0_p` is not "mediated funding".
- The adoption doc's equivalence `E_p ≡ D0_p + N_p − X_p` therefore holds only under the `DepositRecorded` comment's definition (`:955-960`) `N_p := netFunded − D0_p + ledgerAdjustment`, which defines `N_p` in terms of the code variables. That makes the equivalence true by construction. **Impact:** none on funds (nothing reads `D0_p`); material for the proof: any D-1/GATE-HOT/D-13 re-derivation that treats `D0_p` as "deposit at funding" and `N_p` as "flow since last rebaseline" does not match the code, whose ledger is cumulative-since-deployment with rebaselines folded into `ledgerAdjustment`.

### F-12-03 (Low) — duplicated constants and formula copies

δ, `H_halt`, `H` are declared twice with identical values (paymaster public `:608/:619/:627`; lib internal `:209/:211/:213`) and the `E_p` formula exists three times (paymaster `:1861`, lib pure `:544-551`, lib check-10c inline `:1132-1136`). Values verified identical today; the lib header itself notes they must be "kept in sync" — there is no compile-time enforcement, so a future one-sided edit silently diverges check 2b vs rebaseline vs check 10c. Recommend (not in this read-only audit) a single source of truth.

### F-12-04 (Low) — B-1:1 enforcement location + rebind hatch

See §3. Enforcement is real but emergent (registry `PaymasterAlreadyBound` + allowlist `PolicyBindingConflict`), not asserted by `DeployPerPolicyUnit`. The rebind-on-registry-read-failure path (`Lib:1326-1345`) lets an owner re-point the registry and rebind a paymaster to a new policy, orphaning the old policy's `fundingSnapshot`. Owner-only and deliberate; closer 12 should record B-1:1 as conditional on the registry pointer not being re-pointed.

### F-12-05 (Info) — `setFeeCeiling(0)` and the singleton path

`setFeeCeiling` (`:1573-1578`) has no nonzero guard, so an owner can re-unset the ceiling on an unbound/unfunded unit (fail-closed: funding then reverts `"feeCeiling-unset"` until set again). `scripts/DeployGasPass.s.sol` never calls `setFeeCeiling`, so singleton-deployed paymasters start at 0 — safe, but the D-6 discipline (single deployment-wide value) is only implemented in `DeployPerPolicyUnit.s.sol`.

## 8. Files read (with line citations)

- `contracts/GasPassPaymaster.sol` — funding-ledger header `:862-884`; constants `:608/:619/:627`; `feeCeiling` `:803-813`; `fundingSnapshot` `:815-823`; `boundPolicyId` `:885-894`; `_requirePointersNotFrozen` `:1393-1405`; `setPolicyAllowed` `:1412-1416`; `setFeeCeiling` `:1573-1578`; `fundPolicy` `:1646-1662`; `depositToEntryPoint` `:1693-1711`; `withdrawFromEntryPoint` `:1733-1748`; stake/native `:1764-1824`; `expectedDeposit` `:1860-1862`; `shortObserved` `:1866-1876`; `reservedTotalForBoundPolicy` `:1897-1925`; `attributableFloat` `:1931-1936`; `withdrawalAllowance` `:1941-1951`; `rebaselineDeposit` `:2002-2030`; `_checkFundingLedger` `:2055-2063`; check-2b call site `:2277`; `_finishPostOp` `:2948-2970`; header FLOAT RULE `:431-469`.
- `contracts/GasPassPaymasterLib.sol` — constants `:209-213`; `depositToEntryPoint` `:503-544`; `expectedDepositValue` `:544-551`; `checkFundingLedgerValue` `:559-567`; `attributableFloatValue` `:572-575`; `rebaselinePrechecks` `:654-704`; `rebaselineAdjustment` `:706-714`; check 10c `:1124-1143`; `setPolicyAllowed` `:1264-1356`; `_derive` fee-ceiling gates `:1511-1520`.
- `contracts/GasPassRegistry.sol` — `paymasterPolicy` first-binding-wins `:387-388,493-499`.
- `scripts/DeployPerPolicyUnit.s.sol` — whole file (526 lines); fee-ceiling guard `:231`, env default `:469`, set-before-derivation `:372-374`, snapshot read-back `:431-432`, reuse checks `:340-352`.
- `scripts/DeployGasPass.s.sol` — singleton deployment `:278-318` (no fee-ceiling handling).
- `tests/regression/Phase8511D3D6Adoption.t.sol` — whole file (90 lines).
- `tests/helpers/GasPassHarness.sol` — funding via legacy path `:247` (and `:370,402,499,532,576,631`).
- `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` — the adoption record under audit (claims checked, not trusted).
- `PHASE_8_5_6_ARCHITECTURE.md` §3 (O-F2 resolution, `D0_p`/`N_p` definitions), §5 (procedure), §10 (adopted wording).

## 9. Commands run

- `git rev-parse HEAD` → `92c461208b20183b610fa5bdaaa4b878c9e789b5`; `git status --short` → clean (before and after).
- `forge test --match-contract Phase8511D3D6AdoptionTest -vv` → 2 passed, 0 failed, 0 skipped (see §6.1).
- Mutation re-check in disposable copy `~/workspace/tmp-mut12/` (repo untouched): dropped `- int256(settledSpent)` from `expectedDeposit()` → 1 passed, 1 failed with `11000000000000000000 != 10989618722000000000` (see §6.2).
- Full `forge test` → **769 passed, 0 failed, 2 skipped (771 total, 49 suites), exit 0, 246.41 s** — matches the claimed 8.5.11 state exactly (see §6.3; first attempt lost to a runtime restart with an empty log, re-run clean).

## 10. What this report does NOT claim

- No re-derivation of D-1, GATE-HOT, or the D-13 bound is offered; that proof task remains open for closer 12.
- No deployment or submission is authorised by anything here; the project verdict stays FAIL until closer 12 passes as a whole.
- Paymaster size / gas floors (24,490 B, validate 297,329, postOp 626,456) were not re-measured — outside this sergeant's scope.
