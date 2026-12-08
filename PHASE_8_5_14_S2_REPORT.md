# GasPass Phase 8.5.14 (Closer 13) — Sergeant 2 Report

**Auditor:** Sergeant 2 (fresh independent adversarial re-audit)
**Scope:** CH-43 / CH-10 / C12-01 / C12-02 + D-3 re-derivation + D-4/D-5/D-6
**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (Phase 8.5.13 fix phase)
**Repo:** `~/workspace/pharos-gaspass/`, branch `master`, working tree clean, no remote, local commits only
**Date:** 2026-12-08
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in the repo was modified. No deployment, transaction, PHRS spend, Mainnet use, private key, or paid service. $0 budget. All execution local (Foundry) against the etched canonical EntryPoint v0.7 fixture.
**Toolchain:** forge 1.10.1 (`~/.foundry/bin`), solc 0.8.24, Node v24.22.1.
**Harnesses:** disposable, in `/tmp/cl13-audit/tests/regression/` (slim copy of the audited tree; the real repo was never touched). Copies preserved outside the repo for re-running at `~/workspace/cl13-audit-harnesses/` (`Closer13Sergeant2.t.sol`, `Closer13Sergeant2EntryPoint.t.sol`). Note: `/tmp` was wiped once by a service restart mid-audit; both harnesses were rebuilt from scratch and re-run to the same results.

## 0. Verdicts (summary)

| Item | Verdict | One line |
|---|---|---|
| CH-43 setters (code checks on all 4) | **PROVEN** | EOA/codeless rejected (S2 suite); wrong-interface accepted by the setter but fails closed downstream; proxy indistinguishable (residual, §2). |
| CH-43 VerifyWiring enforced in deployUnit | **PROVEN** | `VerifyWiringLib.verify` runs at `DeployPerPolicyUnit.s.sol:327` and `:430`; either failure reverts the deploy (verify reverts on failure). |
| CH-43 residual: self-consistent fake set | **PROVEN RESIDUAL** | A fully fake registry/defender/stream/reservation binds, attests, and funds. On-chain checks verify self-consistency only; intended-ness comes solely from the off-chain deployment record. |
| CH-43 residual: singleton attestation | **CONDITIONAL** (process gap) | Runbook Step 2c does instruct the standalone attestation, but nothing enforces it on the singleton path (`ConfigureGasPass` never calls `VerifyWiring`; Step 4 `VerifyDeployment` misses 3 consistency legs). |
| CH-10 binding re-gate (`ZeroMaxSpendPerTx`) | **PROVEN** (binding leg only) | Direct binding of a zero-cap policy reverts. |
| CH-10 / C12-05 overall (zero-cap on a funded unit) | **NOT PROVEN** | The update-while-unfunded sliver reaches a bound + ACTIVE + funded zero-cap policy; one op then spends 0.307 ether, 30× the original 0.01-ether cap. The fix closes the binding leg, not the update leg. |
| C12-01 fee-ceiling irreversibility | **PROVEN** | All three legs now verified, including the spending leg (EntryPoint prefund `AA31`, probed empirically). Procedure gaps remain (unquantified safety multiple, no live-base-fee check, stranded float per migration). |
| C12-02 drift (+1 gas/op) | **PROVEN** | Base shape +1 gas/op steady state (S3 50-op pin stands); my variant shapes measure 0 gas/op steady state (better); halt trips exactly at the boundary. |
| D-3 code-form `E_p` identity | **PROVEN** | Telescoping identity holds exactly in wei on a new variant (7 gwei, direct deposit); writer enumeration re-done independently. |
| D-1, code form (two-sided bound) | **PROVEN** | Both sides pinned exactly (delta boundary ±1 wei; halt boundary just-below/just-above). |
| D-1, loose form (`F_p ≥ 0` at all times) | **REFUTED** (as a code property) | Spending drives D below H (proven by execution); the doc itself records this refutation. |
| GATE-HOT, code form (`min` gate) | **PROVEN** | Both legs verified; no bypass exists in the code. |
| D-13, code form (same-bundle bound) | **CONDITIONAL** (precondition fails) | Derivation is correct **under P-FLOAT-1** (`maxSpendPerTx ≠ 0`), but P-FLOAT-1 is now **proven false as a global invariant** by the CH-10 sliver. The ledger row D-13 PROVEN cannot stand as a global claim. |
| N-CFG-3 label (NP → C, not P) | **CONDITIONAL — HONEST** | The label is accurate and the doc states its own conditions precisely; my findings add a second reason it must stay C (P13-01 is not merely "pending verification" — it is unsatisfied). |
| D-4 topology (1:1) | **CONDITIONAL** | Registry + allowlist enforce 1:1 at creation; conditional on the registry pointer not being re-pointed (T13: ledger preserved, attribution moves — proven by execution). |
| D-5 timelock | **NOT IMPLEMENTED** | Decision adopted (parameters only); no timelock in project code; owner is an EOA. Must not be promoted. |
| D-6 fee ceiling | **CONFIGURATION PENDING** | Behaviour proven (C12-01); value unset (defaults 0); funding gate rejects `feeCeiling-unset`. |

**Headline:** the 8.5.13 fix phase is real and mostly holds, but **CH-10 is not closed**: a funded zero-cap policy is reachable through the DRAFT-update leg, and that single hole voids the D-13 PROVEN label (its precondition P-FLOAT-1 is false as a global invariant). The CH-43 fake-set residual is inherent to the design (self-consistency ≠ intended-ness) and is correctly documented as such; the singleton attestation gap is a process gap, not a code hole.

## 1. Baseline (independent re-runs, real repo)

```sh
cd ~/workspace/pharos-gaspass && export PATH="$HOME/.foundry/bin:$PATH"
forge test
# => 794 passed / 0 failed / 2 skipped (796 total), 52 suites, 207.99s
#    Matches the claimed 794/0/2.
forge test --match-contract "Phase8513Sergeant2Test|Phase8513Sergeant3Test"
# => 17 tests passed, 0 failed, 0 skipped (14 S2 + 3 S3)
```

Paymaster size (independent measurement, disposable copy):

```sh
forge build --sizes
# => GasPassPaymaster runtime 24,557 bytes; 19 bytes under the 24,576 EIP-170 limit. Matches the claim.
```

## 2. CH-43 — code checks + VerifyWiring

### 2.1 What I verified from the shipped code (independent enumeration)

The 4 setters at `contracts/GasPassPaymaster.sol:1357–1414` (`setRegistry`, `setDefender`, `setStreamController`, `setReservation`) each call `_requireHasCode` after `_requirePointersNotFrozen`. `_requireHasCode` (`:1438–1446`) is hand-written assembly reverting `PointerHasNoCode` (`0xccf748ac`) when `extcodesize == 0` for a nonzero pointer. `address(0)` stays allowed for the 3 optional pointers; `setRegistry` rejects zero separately. The constructor (`:1293+`) code-checks registry/defender/streamController (not EntryPoint, not reservation — reservation is not a constructor arg).

`_requirePointersNotFrozen` (`:1462+`): returns early when `boundPolicyId == 0`; frozen when bound AND (`getDeposit() > 0` OR live reservations for the bound policy).

`scripts/VerifyWiring.s.sol`: `VerifyWiringLib.verify` (5 checks: pointers have code; defender/stream/reservation read the same registry; reservation names this paymaster + same stream controller; if bound, registry knows the policy + names this paymaster + defender.policyId == bound). `scripts/DeployPerPolicyUnit.s.sol` calls it at `:327` (after step-5 wiring, pre-binding) and `:430` (after step-8 binding, pre-funding). `verify` reverts `WiringCheckFailed(reason)` on any failure, so either call site aborts the deploy — enforcement is real, not merely present. Funding is step 10; deploy-only mode (`fundingAmount == 0`) returns after step 8 with no re-verification before later manual funding (a later manual funding re-runs the funding gate, which re-reads the wiring indirectly, but no attestation re-runs).

### 2.2 Attacks attempted (harness `Closer13Sergeant2Test`, MockEntryPoint)

Command: `cd /tmp/cl13-audit && forge test --match-contract Closer13Sergeant2Test -vv`

| Attack | Result |
|---|---|
| `test_cl13_ch43_setterAcceptsWrongInterfacePointer` — `setRegistry(address(defender))` | **PASS.** Setter accepts (code-only check — expected). `setPolicyAllowed` then reverts (defender has no `getPolicy`; trace: `unrecognized function selector 0xa3f685f9 … no fallback function`). `VerifyWiring.verify` reverts `WiringCheckFailed("defender registry mismatch")`. Restoring the real registry passes attestation again. The wrong-interface pointer fails closed downstream, caught by the attestation because the real defender still points at the real registry. |
| `test_cl13_ch43_proxyPointerPassesAllChecks` — EIP-1167 minimal proxy of the real defender as `setDefender` | **PASS (attack succeeds).** Setter accepts the proxy AND `VerifyWiring.verify` returns true — proxies are indistinguishable from the implementation. A proxy to a malicious implementation that answers the wiring queries consistently would pass identically. (Harness note: the full EIP-1167 creation code is required; using the runtime code alone as init code deploys nothing.) |
| `test_cl13_ch43_selfConsistentFakeSetBindsAttestsAndFunds` — full fake set (`Cl13FakeRegistry` + `Cl13FakeDefender` + `Cl13FakeStream` + `Cl13FakeReservation`, all answering consistently; fake defender computes `globalSpendCap`/`spendRateThreshold` live from the paymaster's feeCeiling + fake policy maxSpendPerTx + operator-set expected total, using the same constants as `Lib._derive`: ADDON_GAS 90_600, MASKING_BOUND 0.0603 ether, threshold `4*cap/(5*3600)`) | **PASS (attack succeeds — strongest residual proof).** All 4 setters accept the fakes; fee ceiling set to 1 gwei pre-binding; fake policy (maxSpendPerTx 1 ether, requiresReservation true, ACTIVE) **BINDS** (`boundPolicyId == fakeId`); `VerifyWiring.verify` **PASSES**; `checkFundingGate(fakeId, 1 ether)` returns `(true, "")` with expectedTotal 11 ether; `fundPolicy(fakeId, 1 ether)` **SUCCEEDS** (deposit 11 ether, `fundingSnapshot(fakeId)` 11 ether); `registry.policyExists(fakeId)` is **false** — the real registry never saw the policy. The unit is then frozen on the fake wiring (`setRegistry(real)` reverts). |
| EOA pointer / codeless pointer | **Covered by the existing S2 suite** (re-run §1): `test_8513_CH43_setRegistryRejectsCodelessAddress`, `…setDefender…`, `…setStreamController…`, `…setReservation…`, `…zeroOptionalPointersStillAllowed` — all pass. |

### 2.3 Singleton / outside-deployUnit path

- `scripts/DeployGasPass.s.sol` and `scripts/ConfigureGasPass.s.sol` contain **no** reference to `VerifyWiring` (grep-verified). The singleton path never enforces attestation in code.
- The runbook **does** instruct it: Step 2c ("REQUIRED: wiring attestation (CH-43)") sits in the documented sequence between Step 2 (Configure) and Step 3 (Fund) and gives the standalone command (`GASPASS_PAYMASTER=<...> forge script scripts/VerifyWiring.s.sol --rpc-url pharos_atlantic -vvv`). The gap is therefore **enforcement, not instruction**: Step 2c is manual and read-only — an operator who skips it, or runs it and ignores a failure, can still fund the unit at Step 3. The deployUnit path, by contrast, reverts inside the script.
- Step 4 (`scripts/VerifyDeployment.s.sol`) checks getters against the deployment **record**, but misses 3 of VerifyWiring's consistency legs: it does **not** check `reservation.streamController == paymaster.streamController`, nor `registry.getPolicyPaymaster(bound) == paymaster`, nor `defender.policyId() == bound` (it checks only `registry.policyExists(policyId)`). A self-consistent fake set with a matching (falsified or mistaken) record passes Step 4 too.
- **Doc/code mismatch (Low):** runbook Step 4 text says configuration state is "reported as warnings, not failures", but `_configurationWarnings` uses fatal `_check` (increments `failures`) for "recorded policy exists", "registry.entitlementToken == record nft", and "paymaster.reservation == record". Behaviour is stricter than documented (fail-closed direction), but the doc is wrong about the code.
- The runbook (Step 2c item 3) and the `VerifyWiring.s.sol` header both state the limitation honestly: "two distinct deployments of the SAME audited bytecode are indistinguishable on-chain… the deployment record must additionally pin the INTENDED registry address… this script verifies the unit is self-consistent, the record verifies it is the INTENDED unit." My fake-set test is the execution of exactly that caveat.

## 3. CH-10 — zero-cap binding re-gate (FG-1)

### 3.1 What I verified from the shipped code

- `GasPassPaymasterLib.setPolicyAllowed` (`:1347+`, allow path only) reverts `ZeroMaxSpendPerTx(bytes32)` (`:373`) when `policy.maxSpendPerTx == 0`, after the `WrongPaymasterBound` check. `boundPolicyId` is written ONLY in `setPolicyAllowed` (paymaster `:1485`) — single binding path.
- `SponsorshipPolicy.validate()` does **not** reject `maxSpendPerTx == 0` (verified `contracts/SponsorshipPolicy.sol:139–154`); zero-cap policies are creatable. `activatePolicy` (registry `:510–531`) checks only defender-params-removed, no cap.
- FG-7 (registry `:630–642`): cap-removal-to-zero on a non-DRAFT policy requires `_requirePaymasterDepositZero` (deposit exactly 0); **DRAFT policies are exempt**. Loosening (incl. cap removal) requires PAUSED unless DRAFT.
- Legacy funding gate (`Lib.depositToEntryPoint`, `:~528–540`): the gate runs ONLY when a policy is live-bound AND defender params (cap/threshold/window) are ALL nonzero; a never-configured defender (all zero) **skips the gate**. `fundPolicy` always runs the gate; `_derive` (`:1578+`) rejects zero-cap as `"maxSpendPerTx-zero"`.

### 3.2 The sliver (proven by execution, twice)

State-level harness (`Closer13Sergeant2Test.test_cl13_ch10_sliverUpdateWhileUnfunded`, **PASS**):

1. Bind a 0.01-ether DRAFT policy (`setPolicyAllowed` succeeds — cap nonzero).
2. `registry.updatePolicy(id, {maxSpendPerTx: 0})` while DRAFT (FG-7 exempt) — `getPolicy(id).maxSpendPerTx == 0` asserted.
3. `registry.activatePolicy(id)` — no cap check; `isPolicyActive(id)` true.
4. State asserted: bound + ACTIVE + deposit 10 ether + defender never configured (`GasPassPaymasterLib.defenderParams` returns `(0, 0, 0)`).
5. `checkFundingGate(id, 0)` returns `(false, "maxSpendPerTx-zero")` — the gate itself rejects zero-cap — **but nothing re-runs it**.
6. `paymaster.depositToEntryPoint(1 ether)` **SUCCEEDS** (legacy gate skipped: defender all-zero) — deposit 11 ether, `fundedTotal` 11 ether under a zero-cap policy.

End-to-end harness (`Closer13Sergeant2EntryPointTest.test_cl13_ch10_sliverEndToEnd`, real `handleOps`, **PASS**):

- Control first (`test_cl13_ch10_controlOriginalCapBlocks`, **PASS**): the same op shape at 500 gwei under the original 0.01-ether cap reverts `FailedOpWithRevert(0, "AA33 reverted", MaxSpendPerTxExceeded(1_170_000 * 500 gwei, 0.01 ether))`.
- Sliver state built identically, then ONE 500-gwei op settles: **true charge 0.307068 ether, recorded 0.306222 ether, err 1,692 gas** — 30× the original cap. `target.value() == 1` (foo executed).

The 8.5.13 fix comment in `Lib.setPolicyAllowed` claims "Binding is the paymaster-exposure choke point: nothing can sponsor without it." That is **false as a global claim**: the update-after-binding leg bypasses the choke point. The binding gate itself works; the fix is incomplete.

**Threat model (bounds the severity):** the sliver requires owner/admin actions (`setPolicyAllowed` is owner-only; `updatePolicy` is registry-admin-only). It is not reachable by an external attacker. But it is a silent footgun: the runbook itself instructs creating policies in DRAFT and updating them later (`registry.updatePolicy` "as a deliberate step"), and the binding gate's existence invites the belief that zero-cap can never bind. Once in the sliver state, the exposure is the *existing* deposit (top-ups via `fundPolicy` would revert under FG-11, but the funded deposit keeps sponsoring uncapped ops — check 8 skips zero-cap, and `checkGlobalCaps` with cap 0 passes as "unconfigured").

## 4. C12-01 — fee-ceiling deployment-time constraint

### 4.1 The "no safe in-place re-set" proof — now complete (all three legs)

1. **Freeze mechanics — PROVEN.** `setFeeCeiling` (paymaster `:1654`) calls only `_requirePointersNotFrozen`; the freeze does not read `paused` (pausing cannot unfreeze); the freeze engages when bound AND deposit > 0. My drain test asserts `setFeeCeiling` still reverts after D is driven below H (D > 0).
2. **Deposit can never reach 0 — PROVEN, both legs.**
   - *Withdrawal leg:* the withdrawal gate leaves `R + H` (`withdrawalAllowance = max(D − R − H, 0)`; `allowLedger = max(E_p − R − H, 0)`); S2 test `test_8513_C1201_maxWithdrawalCannotReachZeroDeposit` (re-run, passes).
   - *Spending leg (new, proven by me):* reverted postOps drive D down while `E_p` never moves — my drain test: 16 victims × 0.00398734 ether → **D = 0.03620256 ether (< H = 0.0406286), `E_p` = 0.1 ether exactly, SHORT = 0.06379744 (> H_halt)**. D below H is reachable by spending alone. Exact zero, however, is blocked by the EntryPoint prefund — see the probe below.
3. **Ceiling change without defender re-derivation bricks funding — PROVEN.** S2 test `test_8513_C1201_ceilingChangeWithoutDefenderRederivationBricksFunding` (re-run, passes); `_derive` requires the defender's stored cap/threshold to match the ceiling-derived values (`defender-cap-mismatch` / `defender-threshold-mismatch`).

### 4.2 Prefund probe (new test — the missing leg)

`test_cl13_c1201_prefundCheckBlocksOverDepositOp` (**PASS**): with SHORT driven to 0.0598101 (D = 0.0401899, `E_p` = 0.1), a probe op with **maxCost = 1,170,000 gas × 43 gwei = 0.05031 ether > D** passes the paymaster's own check 2b (SHORT_obs = 0.0598101 − 0.05031 = 0.00949, inside [−δ, H_halt]) — so the ONLY thing between this op and a negative deposit is the EntryPoint prefund check. Result: `handleOps` reverts with **`FailedOp(0, "AA31 paymaster deposit too low")`** (selector `0x220266b6`); D unchanged at 0.0401899 ether.

**Consequence (exact-zero analysis, now complete):** every settling op has `charge < maxCost ≤ D` (charge is strictly below maxCost because the declared paymaster floors sit above measured actuals: validation 300,000 vs ~297,329; postOp 650,000 vs ~626,543 — positive gas slack), hence `D_after > 0` always, but D can be driven arbitrarily close to 0 with tiny fees. The runbook's "deposit can never reach 0" conclusion is TRUE, but its cited evidence (`test_8513_C1201_maxWithdrawalCannotReachZeroDeposit`) proves only the withdrawal leg; the spending leg needed this probe.

### 4.3 Runbook Step 2d procedure — executable, but underspecified

Walked against the shipped code:

1. "Read the LIVE Atlantic base fee and set the ceiling to base fee plus a safety multiple. Record all three." — **Executable but underspecified:** no command is given for reading the live base fee, and the "safety multiple" is never quantified (no number anywhere in the runbook or scripts). The deploy script reads `GASPASS_UNIT_FEE_CEILING_WEI` (`DeployPerPolicyUnit.s.sol:492`, default 0) and enforces only **nonzero** (`:238 ProcedureRequiresFeeCeiling`). A 1-wei ceiling — or the 1 gwei test fixture the runbook says never to copy — passes silently. There is no check that the ceiling ≥ live base fee × any multiple.
2. "If the live base fee later rises above a unit's ceiling… Do not fund that unit further." — **Executable:** `_derive` reverts `basefee-above-feeCeiling` (`Lib:1629–1632`); already-funded policies keep validating.
3. "Deploy a FRESH unit… migrate… drain the old unit… abandon it." — **Executable in principle** (fresh policy required; 1:1 binding forbids re-pointing, CH-26). **Cost:** each migration strands the float H (0.0406286 ether) on the abandoned unit — the withdrawal allowance can never release it, and `rebaselineDeposit` does not change the allowance formula. On Atlantic testnet PHRS this is $0; the mechanism is permanent, not the amount.

## 5. C12-02 — drift fix

`OE1_POST_OP_TAIL_GAS = 17_944` in both copies (paymaster `:744`, lib `:340`). Reconstruction: `chargeTrueGas = actualGas + PREAMBLE + postOpGasEff + penalty`, `postOpGasEff = postOpGasUsed + TAIL`, `penalty = (executionGasLimit − executionGasUsed)/10`.

Measured by me (real `handleOps`, `Closer13Sergeant2EntryPointTest`):

| Shape | Per-op err (gas) | Cumulative after 10 ops | Budget |
|---|---|---|---|
| 300k call-gas limit, 1 gwei (`test_cl13_c1202_drift300kCallShape`) | 1,692, then 0 × 9 | 1,692 gas | 11,000 |
| Base shape, 10 gwei (`test_cl13_c1202_driftFeeIndependence`) | 1,692, then 0 × 9 | 1,692 gas (SHORT tracks exactly) | 11,000 |
| Base shape, 1 gwei (S3 50-op pin, re-run) | ~1,693 first, then +1/op | ~1,742 after 50 ops | 11,000 |

The "+1 gas/op" figure is the **base-shape worst case**; my variant shapes measure **0 gas/op steady state** (better, not worse — the per-op error in wei is sub-gas-unit at higher fees/shapes and truncates to 0 in gas units). The first-op 1,692 gas is the one-time nonce-0 effect (P13-06), not cumulative drift. The doc's P13-05 note ("300k-call op error is 1,693 gas") matches my first-op measurement (1,692) and my 10-op run shows no steady drift at 300k either.

Halt boundary (`test_cl13_haltBoundaryJustBelowThenAbove`, **PASS**): after 14 victims SHORT = 0.05582276 ether (≤ 0.06) — a normal op still validates and settles (`target.value()` +1). After 2 more victims SHORT = 0.063491332 ether (> 0.06) — the next op reverts with the **exact live SHORT** in `UnaccountedShortfall(0.063491332 ether, 0.06 ether)` and does not execute. Just-below admits, just-above rejects, with exact values.

## 6. D-3 re-derivation — explicit answer

**Is D-1 / GATE-HOT / D-13 genuinely re-derived from the single code-form `E_p`?**

- **Code-form `E_p` itself: YES, PROVEN.** `E_p = fundedTotal + ledgerAdjustment − settledSpent − withdrawnTotal` (`expectedDeposit()`, paymaster `:1941–1943`; pure form lib `:627`; third inline copy in check 10c, lib `:1193–1201`). I re-enumerated the writers independently by grep: `fundedTotal +=` only at paymaster `:1739` (`fundPolicy`) and `:1784` (`depositToEntryPoint`); `withdrawnTotal +=` only at `:1820`; `ledgerAdjustment +=` only at `:2108` (`rebaselineDeposit`); `settledSpent +=` only at `:3048` (`postOp`). `fundingSnapshot` is written ONLY at `:1732` (`fundPolicy`) and read by NO gate (only deploy-script read-back at `DeployPerPolicyUnit.s.sol:454`, tests, SDK ABI) — confirmed dead/stale as a gate input. My telescoping variant pins the identity exactly in wei: fee 7 gwei, direct deposit 0.0007 ether, 8 ops → `SHORT_obs == Σ(true − recorded) − D_dep` exactly; `expectedDeposit() == 10 ether − settledSpent()`; `fundingSnapshot(id) == 0`; `fundedTotal == 10 ether` (`test_cl13_d3_telescopingVariant`, **PASS**).
- **D-1, code form: YES, PROVEN.** The two-sided bound `−δ ≤ SHORT_obs ≤ H_halt` (check 2b, `_checkFundingLedger` paymaster `:2136–2144`, called at `:2358` after check 7 with `prefund_current = maxCost`) is pinned exactly on both sides by my delta-boundary tests: direct deposit of exactly δ (0.001 ether) → SHORT == −δ → op validates and settles (true charge 0.00061415 ether, recorded 0.000612458, err 1,692 gas); δ + 1 wei → op reverts with the exact `UnaccountedSurplus(−δ−1, δ)`. (Note the prefund subtlety: in real `handleOps` the EntryPoint's prefund debit cancels against the check's `prefund_current`, so the boundary is on `E_p − D` before prefund — the tests confirm this.) The 8.5.6 D-1 restatement as stated collapses to `D_dep + δ ≥ E` (verified by hand algebra: via Lemma L1-code `SHORT_obs = X_rev + E − D_dep`) — it is NOT re-derived as stated; the code-form two-sided bound replaces it, as the doc itself records.
- **D-1, loose form (`F_p = D_p − E_p ≥ 0` at all times): NO — REFUTED as a code property.** My drain test proves D can go below H via spending (D = 0.0362 < H = 0.0406 while `E_p` = 0.1). The protection is the halt, not the invariant. The doc records this refutation itself (§8).
- **GATE-HOT, code form: YES, PROVEN.** The withdrawal gate is the `min` of two legs (`withdrawFromEntryPoint` `:1814–1829`: `amount ≤ min(allowLedger, allowLive)`, `allowLedger = max(E_p − R − H, 0)`, `allowLive = max(D − R − H, 0)`; recipient is `custodyRecipient()`, no `to` param). Check 10c (lib `:1179–1201`) caps op worst-case cost at `E_p − R − H` using the same code-form `E_p` inline. No bypass exists in the code: the 8.5.4 §4.5 "drain procedure" (`drainToSponsor`) does not exist in the shipped code (grep-verified in the earlier session; the doc §5 states the same). Direct-deposit separation is proven by the delta tests (a direct deposit raises only D, never `E_p`).
- **D-13, code form: DERIVATION CORRECT, CLAIM NOT PROVEN GLOBALLY.** The same-bundle bound follows from the code-form `E_p` **under precondition P-FLOAT-1** (`maxSpendPerTx ≠ 0` — check 8 skips zero-cap, so the per-op tail is unbounded without it). The doc is explicit about this (§6: "PROVEN at unit level, under P-FLOAT-1"; §9 P13-01: OPEN, "Sergeant 2 claims CH-10/C12-05 FIXED… not independently verified by this sergeant — the coordinator confirms it before treating P13-01 as satisfied"). **I have now independently verified it, and the fix is incomplete (§3): the sliver reaches a funded zero-cap policy, so P-FLOAT-1 is false as a global invariant.** In the sliver state a single op spends 0.307 ether with no per-op cap — the D-13 bound is vacuous there. D-13 must therefore be demoted from PROVEN to **CONDITIONAL** (holds on the subset of states where P-FLOAT-1 holds) until the CH-10 update leg is closed. The supporting mechanism (prefund counting, 3-op abort at `SHORT_obs = 0.117 > 0.06`) is independently attested by the existing S1/S3 tests, which I re-ran green.
- **N-CFG-3 label (NP → C, not P): HONEST.** The doc states its own conditions precisely: the masking bound is **carried, not re-proven** (P13-03, §7 — gross ≤ 0.0603, net ≤ H from U-7 §7.3 test 9 on the R1 fixture; the constants test `test_u7_maskingBoundConstants` pins only the constants, not a re-measurement on shipped code), and P13-01 is OPEN. My findings add a second, stronger reason it must stay C: P13-01 is not merely "pending verification" — it is **unsatisfied** (sliver). The condition is stated precisely; the label is accurate. Promotion blocker stands (masking-bound interleave re-measurement on shipped code, plus now the CH-10 update leg).
- **T13 (rebind): CONDITIONAL, as the doc states.** My test (`test_cl13_t13_rebindPreservesLedgerNotAttribution`, **PASS**): fresh unfunded unit, policy1 bound; re-point registry to a fresh `GasPassRegistry`, re-allowlist policy2 → binding moves via the release branch (`catch { released = true; }`); `E_p`/SHORT/`fundedTotal` unchanged (0); but `custodyRecipient()` now returns sponsor2, not sponsor1. Formula preserved, attribution not — per-ledger, not per-policy, across a rebind. Owner-only deliberate recovery path.

## 7. D-4 / D-5 / D-6

| Item | Decision adopted | Code implemented | Property proven | Deployment-time pending |
|---|---|---|---|---|
| D-4 1:1 topology | Yes | Yes — registry `createPolicy` (`:462+`) enforces via `paymasterPolicy` mapping + `PaymasterAlreadyBound`, never cleared (not on revoke); paymaster allowlist enforces independently | Yes at unit level (B-1:1); **CONDITIONAL** on the registry pointer not being re-pointed (T13, §6) | — |
| D-5 timelock | **Adopted (parameters only)** — adoption doc says ADOPTED; `minDelay` 86400 s adopted | **No** — no timelock in project code (only vendored OZ lib; `DeployPerPolicyUnit.s.sol:66`: "TimelockController once it exists (it does not yet — CH-22)"); paymaster comments assume "the owner IS the timelock" as a future state | No | Yes — timelock deployment + ownership transfer |
| D-6 fee ceiling | Yes (deployment-time constraint, C12-01) | Yes — `feeCeiling` state var (`:838`, defaults 0); funding gate rejects `"feeCeiling-unset"`; freeze mechanics proven (§4) | Yes (behaviour); value itself is per-deployment | Yes — value unset; must be set ≥ live base fee × multiple before first funding |

D-4 live PHRS cost per policy remains unmeasured (carried, not verified by me).

## 8. Remaining risks

| # | Risk | Severity | Notes |
|---|---|---|---|
| R-14-01 | **CH-10 sliver: funded zero-cap policy via DRAFT update** — bind nonzero DRAFT → update to 0 while DRAFT → activate → funded; legacy funding ungated; ops uncapped (0.307 ether/op measured vs 0.01 cap). Voids D-13 globally. | **High** | Requires owner/admin action (not externally exploitable), but the runbook's own DRAFT-update workflow makes it a live footgun. Fix: gate `updatePolicy` cap-removal-to-zero on the bound unit's funded state (or re-run the binding gate on update/activate), and/or gate `depositToEntryPoint` on the bound policy's cap regardless of defender configuration. |
| R-14-02 | **CH-43 fake set: self-consistent fake components bind, attest, fund.** On-chain checks verify self-consistency only. | **Medium** | Requires deployer/operator error or compromise (pointers are owner-set). Mitigation is entirely the off-chain deployment record pinning intended addresses; no on-chain mechanism distinguishes a fake set. Inherent to the design; documented honestly. |
| R-14-03 | **CH-43 proxy pointers indistinguishable.** EIP-1167 proxy of the real defender passes setter + attestation; same for any implementation answering consistently. | **Medium** | Same threat model as R-14-02. Codehash pinning would not help (proxy codehash differs from implementation; a proxy to the *audited* implementation is behaviourally identical by construction). |
| R-14-04 | **Singleton attestation unenforced.** Step 2c is manual; `ConfigureGasPass` never calls `VerifyWiring`; Step 4 `VerifyDeployment` misses 3 consistency legs and its doc says "warnings" while the code fails fatal. | **Medium** | Process gap. Fix: call `VerifyWiringLib.verify` in `ConfigureGasPass` (or make Step 4 fail on the 3 missing legs), and correct the Step 4 doc. |
| R-14-05 | **Masking bound carried, not re-proven** (P13-03). Gross ≤ 0.0603 / net ≤ H rests on the R1 fixture, not a re-measurement on shipped code. D-3r promotion blocker stands. | **Medium** (known) | No new evidence either way; the doc is honest about it. |
| R-23 | **Pause-drain griefing (Critical, OPEN, carried).** No on-chain fix; bounded residual. | **Critical** (known, out of scope) | Not re-verified by me; recorded as the standing open Critical. |
| F-S1-1 | **Explicit (a) vs (b) still a DEFAULT** under "Sob pass kor". No owner decision recorded. | **High** (user decision) | Not decided by me; audit residual only. |
| R-14-06 | **D-5: no timelock; owner is an EOA.** All owner powers (pause, rebaseline, pre-freeze setters, allowlist) are single-key until a timelock is deployed and ownership transferred. | **Medium** | Decision adopted, code/deployment pending. |
| R-14-07 | **C12-01 migration strands H per abandoned unit** (0.0406286 ether, permanently un-withdrawable). | **Low** | Testnet PHRS = $0; mechanism permanent. Also note for any future mainnet use. |
| R-14-08 | **C12-01 procedure underspecified:** safety multiple unquantified; deploy script enforces only nonzero ceiling (1 wei passes); no live-base-fee check. | **Low** | Operator-side risk; a too-low ceiling bricks future funding fail-closed (safe direction) but forces a migration (§4.3). |
| R-14-09 | **Paymaster 19 bytes under the EIP-170 limit** (24,557 / 24,576). Any future addition risks breaching the limit. | **Low** | Independently measured (§1). |
| R-14-10 | **PostOp single-defender headroom 877 gas** (649,123 vs 650k floor) and defender stipend margins ~1,000–1,200 gas (carried from 8.5.13, not re-measured by me). | **Low** (carried) | Thin margins; any postOp-path change must re-run the drift/halt guards. |

## 9. Tests run (complete list)

All in the disposable copy `/tmp/cl13-audit` (`forge test --match-contract Closer13Sergeant2`), plus re-runs in the real repo. **15/15 harness tests pass; 17/17 S2+S3 suite tests pass; 794/0/2 full suite re-run matches the claim.**

File 1 — `Closer13Sergeant2Test` (MockEntryPoint harness), 5 tests, all PASS:
- `test_cl13_ch43_setterAcceptsWrongInterfacePointer`
- `test_cl13_ch43_proxyPointerPassesAllChecks`
- `test_cl13_ch43_selfConsistentFakeSetBindsAttestsAndFunds`
- `test_cl13_ch10_sliverUpdateWhileUnfunded`
- `test_cl13_t13_rebindPreservesLedgerNotAttribution`

File 2 — `Closer13Sergeant2EntryPointTest` (etched canonical EntryPoint v0.7, codehash `0x8db5ff69…582fc58`), 10 tests, all PASS:
- `test_cl13_ch10_controlOriginalCapBlocks` — `FailedOpWithRevert(0, "AA33 reverted", MaxSpendPerTxExceeded(1_170_000 * 500 gwei, 0.01 ether))`
- `test_cl13_ch10_sliverEndToEnd` — true charge 0.307068 ether / recorded 0.306222 / err 1,692 gas
- `test_cl13_c1201_depositBelowHViaSpending` — 16 victims; D 0.03620256 / `E_p` 0.1 / SHORT 0.06379744
- `test_cl13_c1201_deltaBoundaryExactPasses` — SHORT exactly −δ; op settles (true 0.00061415 / recorded 0.000612458 / err 1,692)
- `test_cl13_c1201_deltaBoundaryOneWeiOverReverts` — `UnaccountedSurplus(−δ−1, δ)` exact
- `test_cl13_c1202_drift300kCallShape` — cumulative 1,692 gas / 10 ops
- `test_cl13_c1202_driftFeeIndependence` — cumulative 1,692 gas / 10 ops at 10 gwei
- `test_cl13_d3_telescopingVariant` — `SHORT == Σerr − D_dep` exactly in wei (7 gwei, 8 ops, D_dep 0.0007)
- `test_cl13_haltBoundaryJustBelowThenAbove` — SHORT 0.05582276 admits; 0.063491332 rejects with exact `UnaccountedShortfall`
- `test_cl13_c1201_prefundCheckBlocksOverDepositOp` — `FailedOp(0, "AA31 paymaster deposit too low")`; D unchanged

Harness engineering notes (for reproducibility): the legacy codegen stack limit ("Stack too deep", `CompilerUtils.cpp:1455`) forced three refactors — fake-set/T13 pieces moved to contract state, `VerifyWiringLib.verify` called via the wrapper contract instead of inlined, and the fake registry stores scalars (no struct copies). No `--via-ir` was used (it would change gas behaviour and contaminate drift measurements). Victim charges vary slightly with warm/cold state (0.00398734 ether standard, ~0.00383 after a settled op), so the drain/halt loops run until SHORT crosses the bound rather than assuming a fixed count.

## 10. Method and limitations

- Independent evidence throughout: every fix was re-derived from the shipped code and re-executed in disposable harnesses; prior reports (`PHASE_8_5_13_S2_REPORT.md`, `PHASE_8_5_13_FIX_REPORT.md`, `docs/D3_REDERIVATION_8_5_13.md`) were treated as claims to test, not proof. Where a prior report and my execution disagreed (CH-10 completeness, the singleton attestation gap as originally framed, the C12-01 spending leg), execution wins and the discrepancy is recorded above.
- Local only: no testnet interaction was needed; the etched EntryPoint fixture is the pinned canonical v0.7 bytecode. Nothing here is a live-network proof.
- Not covered by this sergeant: R-23 re-verification, CH-48 stipend gas measurements, SDK vitest (142/142 claim not re-run), D-4 live PHRS cost, and any fix work. No fix phase was begun.

**Overall:** Closer 13 does **not** pass as a clean close. The 8.5.13 fixes are largely real (CH-43, C12-01, C12-02, D-3 code-form identity, D-1/GATE-HOT re-derivations all verify), but the CH-10 update leg is open and it takes D-13's PROVEN label down with it. The next phase must close the sliver (gate the update/activate leg) and re-verify P13-01 before D-13 or D-3r can be promoted.
