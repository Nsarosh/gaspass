# Phase 8.5.9 — Fix Report (FINAL)

**Coordinator:** Phase 8.5.9 coordinator (coordinator + 3 sergeants, per the user's standing rule).
**Date:** 2026-12-08.
**Tree:** HEAD `718885b`, one local commit (this phase). No remote; nothing pushed.
**Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
**Toolchain:** Foundry at `~/.foundry/bin/`, solc 0.8.24, optimizer 200, Cancun.

**Verdict: the two 8.5.8 deployment blockers are resolved as far as code can resolve them — F-858-1 is DISCHARGED (paymaster under the EIP-170 limit, SDK green again) — but the project verdict stays FAIL until closer 12 (fresh independent re-audit) passes. F-S1-1 stays OPEN: it needs an OWNER DECISION that has still not arrived. Nothing here authorises deployment or submission.**

## 1. What was fixed

### 1.1 F-858-1 (CRITICAL) — paymaster over the EIP-170 limit: FIXED (Sergeant 1)

GasPassPaymaster runtime went from **33,693 B → 24,510 B** (under the 24,576 B limit by **66 B** — FLAG, thin margin; see §4). The mechanism is one external library, `contracts/GasPassPaymasterLib.sol` (19,507 B), holding the funding/ledger apparatus, postOp helpers, advisory evaluation, postOp settlement, and the `_checkSpending` cluster. Storage layout is unchanged (`settledSpent` still slot 13). No security logic changed: O-E1 §9b gap check, U-7 §7 treatment, B-CONFIGURE funding gate, exact-charge reconstruction, context v4, D-3 bound all intact and tested. External interface stable (no new error selectors). Total saved 9,357 B.

Two measurement lessons from S1, recorded because they change how gas is measured in this repo: (1) **63/64 rule** — never measure gas with `gasleft()` deltas across a DELEGATECALL boundary (it inflated reconstruction by ~16.9M gas in tests); `postOpGasUsed` is now measured in the paymaster frame and passed in. (2) **Struct encoding** — never pass `SponsorshipPolicy` across a DELEGATECALL in validation (~3,000 gas); pass only the fields read, packed in small structs (`SpendCaps`/`FundingLedger`). The drift was recalibrated (explicitly authorized): `OE1_POST_OP_TAIL_GAS` 16,000 → **16,800** in both paymaster and library (must stay identical); final drift steady-state 1,030 gas/op, first-op 2,722, cumulative SHORT_obs after 5 ops 6,842 gwei — inside the 11,000 budget (62%).

New regression test `tests/regression/Phase859SizeLimit.t.sol` (2 tests, passing) asserts the paymaster and library runtime code lengths are ≤ 24,576 via deployed code — the size limit is now enforced by the suite, not by a human remembering it.

### 1.2 The other code-level open items: FIXED (Sergeant 2)

All with regression tests that fail on the old code and pass on the new code (fail-before verified via stash runs and targeted logic-reversion runs for CH-26, CH-29, CH-34, CH-36, N5):

- **CH-1 / CH-20 / CH-32 (M-A rewire):** the defender now stores `policyId` immutable (constructor `(registry_, policyId_)`); `checkGlobalCaps` reads `registry.getPolicySpent(policyId)`; the registry gains `previewNextPolicyId()`; harness + scripts migrated. Branch (A) decided and shipped: retire the global read; `getTotalSpent()` is monitoring-only (B2-7 NP→P, J26).
- **CH-26:** paymaster re-point reverts `PaymasterRepointForbidden` on ANY status.
- **CH-27 (transfer half):** `setRegistry` / `setStreamController` / `setPaymaster` DELETED from SponsorshipReservation; pointers immutable. Residual (documented, NOT fixed): one reservation serving two units — fix is per-unit reservations.
- **CH-28:** see §2 (coordinator-integrated freeze).
- **CH-29:** defender `setRegistry` DELETED, registry immutable; cap-removal guard `CapRemovalWhilePolicyLive` on all four parameter setters when the policy is ACTIVE/PAUSED.
- **CH-34:** `setEntitlementToken` one-time (reverts `EntitlementTokenAlreadySet`); closes the N5 legacy half (N-B29-5 C→P, J25).
- **CH-25 / CH-36:** stream controller `setRegistry` DELETED, registry immutable, constructor zero-check, registry no longer auto-authorised; new `onlyPolicyPaymaster` modifier (authorizedSpenders AND msg.sender == the policy's paymaster).
- **Change 20:** TrustRegistry default off in `DeployGasPass.s.sol` (`GASPASS_DEPLOY_TRUST` 1→0).
- **FG-7 vs §7 min-gate deadlock:** documented fail-closed with evidence test (no drain-to-zero path; exits are spending the float down or revoking).
- **R-23 pause-drain:** NO on-chain fix exists. Re-measured on the landed tree (Stage C): victim charge **398,685 gas**, bundle tx gas **538,489**, operator net **−139,804 gwei** at 1 gwei — reproducing the 8.5.5 F9 economics (S2's pre-integration numbers were 387,961 / 527,272 / −139,311; the delta is library DELEGATECALL overhead). The griefing still LOSES money; mitigations are the §9b halt + key separation. Stays OPEN (Critical).
- **CH-30 / CH-33:** by design, NOT fixed (guardian asymmetry, sponsor powers, D-5 timelock pending).

### 1.3 Change 8 (pointer setters) — IMPLEMENTED by the coordinator, with a documented deviation

S2 drafted the freeze as a paymaster patch (freeze on deposit alone). The coordinator integrated it with a deviation, because S2's draft would break the harness/deploy flow that funds in setUp and wires the reservation afterwards (21 call sites run BEFORE any policy is bound; S2's patch missed this).

**Landed freeze:** the four setters (`setRegistry`, `setDefender`, `setStreamController`, `setReservation`) revert `PointersFrozenWhileFunded(boundPolicyId, deposit)` only once a policy is BOUND **and** (deposit > 0 **or** live reservations). Pre-binding re-pointing is configuration, not an attack: no policy's funds are committed yet, and the §5 procedure wires before funding. Single revert site (size discipline — the first attempt landed 1 byte OVER the limit at 24,577 B; the rewrite saved 67 B). Proven by `test_CH28_paymasterPointersFreezeWhileBoundAndFunded` (flipped from the OPEN demonstration; all four setters revert with `PointersFrozenWhileFunded(policyId, 10 ether)`, pointers unchanged).

**Residual:** if the registry/reservation pointer itself is broken (codeless/non-conforming), the reservation leg may revert and the unit must be abandoned (redeploy) — same recovery as F-S1-1.

**Change 8 ledger status:** S→C (J23). The literal row claim (setters deleted) is NOT satisfied — deletion stays unimplementable as specified (circular dependency, proven by S2) — but the §6-sanctioned freeze alternative is implemented and tested, so CONDITIONAL, not PROVEN.

### 1.4 The freeze broke 23 forge tests — migrated by the coordinator

All 23 failed with `PointersFrozenWhileFunded` (they called a pointer setter after a policy was bound — exactly the behaviour the freeze blocks). Migration, per group:

- **med2 ×6 (Phase85Sergeant3):** broken defenders constructed into fresh paymasters via the new harness helper `freshPaymasterWith(registry_, defender_, streamController_, reservation_)`, policies bound with `createActivePolicyOnPaymaster` / `createActivePolicyOnPaymasterWith`.
- **low7 ×2 (Phase85Sergeant3):** the partial reservation layer wired on a fresh unit before binding (`_mandatoryPolicy` rewritten to wire first).
- **N8 ×1 (Phase858Channels):** new `MockForwardingRevertingRegistry` — forwards every call except `recordSpend` to the real registry (plain CALL, so the real registry's own storage is read), reverts `recordSpend`; the paymaster is constructed with it. (A plain `MockRevertingRegistry` has no `getPolicy`, so validation would revert on the read.)
- **CH-17 ×1 (Phase858Channels):** the `pm2.setReservation(...)` line was REDUNDANT (`_freshPaymaster()` already wires the harness reservation before funding) — deleted.
- **Stream controller ×3 (Remediation):** broken controllers (zero / EOA / wrong contract) constructed into fresh paymasters; streams linked via the new `_makeStreamOn(pm, id)` helper.
- **controllerRemoved ×1 (Remediation):** DELETED. Its scenario — remove the controller after validation — is now UNIMPLEMENTABLE BY CONSTRUCTION; the freeze makes the removal impossible and CH-28 covers the freeze. The postOp guard it exercised remains in code but is unreachable via the setter.
- **Lying controller ×1 (RemediationAdversarial):** fresh paymaster constructed with the lying controller; the stream is still created on the real controller.
- **oe1 ×3 (Phase858Sergeant1) + R-23 ×1 (Phase859Sergeant2):** `_setupOwnerStream` split into `_deployOwnerStream()` (deploy + re-point, BEFORE binding) and `_linkOwnerStream(id)` (create + authorize + link + checkpoint, AFTER binding). `setStream` is a link, not a pointer setter, so it stays allowed once bound.
- **CH-27 residual ×1 (Phase859Sergeant2):** the shared reservation is created FIRST and wired on each fresh unit before binding (new `_freshUnitWithReservation` helper).
- **Mandatory zero/codeless ×2 (MandatoryReservation):** mandatory units constructed with no / ghost reservation.
- **u7 rebaseline ×1 (U7FundingLedger):** fresh unit (fresh pm → setReservation → fund → bind policy → reserve → rebaseline).

New harness helpers (`tests/helpers/GasPassHarness.sol`): `freshPaymasterWith`, `createActivePolicyOnPaymaster`, `createActivePolicyOnPaymasterWith`, `MockForwardingRevertingRegistry`.

### 1.5 SDK: ABIs regenerated, vitest green again (Sergeant 1 + coordinator)

- ABIs regenerated (`generate:abis`, `generate:inspection-abis`); `sdk/examples/local-deploy.ts` updated (library deploy + bytecode linking via `linkReferences`, 17 refs, 0 placeholders; defender deploy for S2's new constructor with preview + created==previewed assertion; funding switched to the mediated path — the old direct `EntryPoint.depositTo` tripped `UnaccountedSurplus` on every validation, pre-existing since 8.5.8 and previously masked by the size-limit failure; `entitlementToken: zeroAddress` added).
- The second-paymaster binding (`PaymasterAlreadyBound`, 3 files) was fixed by the coordinator with an exported `deploySecondPaymasterUnit` helper: the three failing files create their second policy on a second paymaster. The 1:1 binding was NOT revisited (it is a security property).
- The freeze broke 2 more SDK tests (unwire/re-wire on a live paymaster now reverts `PointersFrozenWhileFunded`). Migrated by the coordinator with a new `deployBarePaymasterUnit(d, { wireReservation })` helper (defender + paymaster, no policy bound, no funding): the LOW-3 unwire/re-wire test now runs on a bare wired unit; the mandatory unwired test now binds a fresh mandatory policy on a bare unwired unit (new `createMandatoryPolicyOn` helper in the test file).
- One 8.5.9-introduced `typecheck:examples` error (S1's `readArtifact` linkReferences vs `exactOptionalPropertyTypes`) was fixed by the coordinator (omit the key when undefined). The remaining 30 `typecheck:examples` errors are pre-existing at HEAD `718885b` (verified by stash: baseline also 30, same files/counts) and are NOT part of the 8.5.9 gate. `typecheck:examples` was never green; do not claim it clean.

## 2. New contract size

`forge build --sizes` on the landed tree (Stage C re-measured, exact match):

| Contract | Runtime bytes | EIP-170 limit | Result |
|---|---|---|---|
| GasPassPaymaster | **24,510** | 24,576 | UNDER by 66 — FLAG, thin |
| GasPassPaymasterLib (new) | 19,507 | 24,576 | UNDER by 5,069 |
| GasPassRegistry | 19,311 | — | — |
| GasPassNFT | 7,716 | — | — |
| SponsorshipReservation | 11,154 | — | — |
| GasStreamController | 5,694 | — | — |
| SelfDefendingController | 10,594 | — | — |
| TrustRegistry | 6,253 | — | — |

Note: S1's handoff figure was 24,336 B (under by 240) — that was a pre-freeze scratch figure. The landed 24,510 B (+174 B) is the coordinator's integrated freeze. The 66-byte margin is enforced going forward by the size regression test; any future growth re-opens F-858-1.

## 3. Gas measurements (re-measured on the landed tree)

Method A (`GasProfilesPhase84Test`), Stage C re-measured — exact match with the coordinator's numbers:

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Validate worst-case (valid path) | **296,146** | 300,000 | 3,854 gas (1.28%) — FLAG, thin |
| PostOp worst-case, opReverted | **626,371** | 650,000 | 23,629 gas (3.64%) |
| PostOp worst-case, revoke tripwire (opReverted) | 604,219 | 650,000 | 45,781 gas |
| PostOp worst-case, valid path | 596,818 | 650,000 | — |
| PostOp success, base-only | 426,213 | — | — |

Comparison vs S1 (pre-freeze): validate 298,783 → 296,146 (−2,637); postOp opReverted 633,984 → 626,371 (−7,613). Both floors hold with MORE headroom than S1 reported (validate 0.4% → 1.28%; postOp 2.5% → 3.64%). The 700k floor is retained. The freeze adds no cost to the validation/postOp paths (it guards only the setters); the small decreases are code-layout effects of the refactor.

## 4. Test evidence

- **Forge full suite: 718 passed / 0 failed / 2 skipped (720 total), 44 suites, exit 0** (Stage C re-ran independently, exact match). Reconciliation: 708 (8.5.8 baseline) + 9 (S2) + 2 (S1 size tests) − 1 (deleted controllerRemoved test) = 718.
- **SDK vitest: 142 passed / 0 failed, 11 files** (Stage C re-ran, exact match). Was 82 passed / 60 skipped / 7 files failed `CreateContractSizeLimit` at 8.5.8.
- **SDK src typecheck:** clean, exit 0. **App/dashboard typecheck:** clean, exit 0. **SDK examples typecheck:** 30 errors, all pre-existing at HEAD (see §1.5) — not part of the gate.
- **Test-count correction** (applies to the 8.5.8 test-results file too): 8.5.8 added **106** new tests, not 105; `U7FundingLedger` is **22** tests, not 21; S2's U-7 evidence is **27/27**, not 26/26.
- Full per-suite results, sizes, gas, and the freeze-migration inventory are in `PHASE_8_5_9_TEST_RESULTS.md` (S3, Stage C).

## 5. What is still open

- **F-S1-1 (HIGH, PROVEN by test) — OWNER DECISION STILL PENDING.** Any permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy. Options: (a) accept fail-closed + monitoring + redeploy recovery, or (b) owner override. Asked 2026-12-08 ~05:56 Dhaka; unanswered. **Do NOT decide it here.** The coordinator did not touch it.
- **R-23 pause-drain (Critical) — OPEN.** No on-chain fix exists; the griefing loses money (landed-tree measurement §1.2), mitigations are the §9b halt + key separation.
- **CH-30 / CH-33 — OPEN by design** (guardian asymmetry, sponsor powers, D-5 timelock pending).
- **CH-27 shared-deployment residual — OPEN** (one reservation serving two units; fix is per-unit reservations).
- **CHG-13 (allowlist freeze split) — CONDITIONAL.** No test executes the `PolicyAllowlistFrozenWhileFunded` path (Stage C verified by grep); closer 12 must test the split itself — if it fails, CHG-13 moves to NOT PROVEN.
- **D-3–D-6 — PENDING** on the 8.5.6 recommended defaults.
- **N-U7-5 / N-U7-6 — SPECIFIED.** The header mapping exists, but the specified falsifications are not implemented as tests (no test asserts the `DepositRebaselined` emission or an incoherent-defender-params rebaseline revert; no end-to-end interleave bound test). A header comment is a specification, not a result.
- **H-HALT-DEV — NOT PROVEN.** Code 0.06 ether vs 8.5.4 R1 design 0.03941 ether; no stated condition makes 0.06 correct.
- **Thin margins (FLAG):** paymaster 66 B under the limit; validate 1.28% headroom. Any validation-path addition or contract growth re-opens them; the size test and the floors are the guards.
- **setPolicyAllowed auto-wire — DEFERRED** (proposal only, not applied — large blast radius; the funding gate still engages at funding time, so the property is enforced at the funding point).
- **Gate D (independent re-enumeration) + closer 12 (fresh independent re-audit) still required** before any deployment/submission decision. Closer 9 stays PARTIALLY DONE (the 85-vs-89 mapping gap in the 8.5.5 ledger is unexplained by this recount).
- **Ledger (final, Stage C): 160 rows — PROVEN 57 / CONDITIONAL 50 / NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 9.** Full recount in `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` (S3, Stage C). The 39/36/9/7/8 headline (parts sum 99 ≠ 89) and the 8.5.8 §4 delta summary are retired as count sources — do not quote them.

## 6. Deliverables in this commit

- `PHASE_8_5_9_FIX_REPORT.md` (this file)
- `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` (S3, Stage C)
- `PHASE_8_5_9_TEST_RESULTS.md` (S3, Stage C)
- Contracts: `GasPassPaymaster.sol` (library extraction + freeze), `GasPassPaymasterLib.sol` (new), `GasPassRegistry.sol` (previewNextPolicyId), `GasStreamController.sol`, `SelfDefendingController.sol` (M-A rewire), `SponsorshipReservation.sol` (pointer setters deleted, pointers immutable)
- Scripts: `DeployGasPass.s.sol` (TrustRegistry default off), `DeployPerPolicyUnit.s.sol`
- SDK: regenerated ABIs, `local-deploy.ts` (library linking, second-paymaster + bare-unit helpers, mediated funding), 2 migrated test files
- Tests: new `Phase859SizeLimit.t.sol` (2 size tests), `Phase859Sergeant2.t.sol` (9 tests: 8 channel + 1 defender constructor), harness helpers + `MockForwardingRevertingRegistry`, freeze migration across 6 test files (23 tests), 1 test deleted (controllerRemoved — unimplementable by construction)

## 7. What was NOT done

- No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
- F-S1-1 not decided (owner decision pending).
- No security property weakened to hit the size limit. Where a trade-off was unavoidable it is documented (bound-gated freeze deviation §1.3; auto-wire deferral §5).
- No re-submit, no submission of anything.
