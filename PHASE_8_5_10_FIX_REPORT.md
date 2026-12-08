# Phase 8.5.10 — Fix Report (FINAL)

**Coordinator:** Phase 8.5.10 coordinator (coordinator + 3 sergeants, per the user's standing rule).
**Date:** 2026-12-08.
**Tree:** HEAD `accbda6` (Gate D), one local commit (this phase). No remote; nothing pushed.
**Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
**Toolchain:** Foundry at `~/.foundry/bin/`, solc 0.8.24, optimizer 200, Cancun.

**Verdict: all 14 Gate D items are addressed — items 1–13 are fixed, procedurally recorded, or accepted with evidence; item 14 (F-S1-1 and D-3–D-6) is NOT touched, because those are owner decisions still pending. The project verdict stays FAIL until closer 12 (fresh independent re-audit) passes. Nothing here authorises deployment or submission.**

## 1. What was fixed

### 1.1 CH-42 / CH-44 / CH-43 — defender-freeze-pointer cluster (Sergeant 1)

All with regression tests that fail on the old code and pass on the new code (fail-before verified by temporarily removing each guard and confirming the test fails, then restoring).

- **CH-42 — defender spend-rate ledger is now policy-scoped.** `SelfDefendingController._requirePolicyPaymasterOrAdmin` now reverts `NotBoundPolicy(policyId_)` unless the named policy IS the defender's immutable `policyId`. Before, a foreign paymaster could write into a victim defender's spend-rate ledger under its own id and trip it via permissionless `evaluateAndTrip`. Tests: `test_CH42_crossPolicyRecordSpendReverts`, `test_CH42_crossPolicyRecordAttemptAndFailureRevert` (victim's spend/failure rate stays 0, no trip), `test_CH42_registryLegStaysPerPolicy` (control), `test_CH42_sameDefenderFabricationStillTripsOwnPolicy` (control: own fabrication still trips only its own policy). **Consequence recorded:** after this binding, the harness's shared-defender fresh-paymaster path can no longer record anything in postOp (`recordSpend`/`recordAttempt`/`recordFailure` revert `NotBoundPolicy`, caught as `DefenderReportFailed`) — see §4.2, J28/J29.
- **CH-44 — Change 8 freeze extended to the five unfrozen setters.** `setGuardian`, `setStream`, `clearStream`, `setLegacyPaymasterDataAllowed`, `setFeeCeiling` now call `_requirePointersNotFrozen()` while bound+funded. Direction split: `setStream` skips the freeze only when the currently linked stream is CANCELLED (re-link over cancelled allowed); `clearStream` skips it only when unlinking a CANCELLED link or an already-zero link. The cancelled probe `_linkedStreamCancelled` is hand-written assembly (`STATICCALL isStreamCancelled(bytes32)`, selector `0x87c5af1a`), fail-closed. Tests: frozen-setters test (all five revert `PointersFrozenWhileFunded(id, 10 ether)` while bound+funded), unlink-after-cancel and re-link-over-cancelled tests, unbound control. CH-28 is now CLOSED (was PARTIAL, 4 of 9 frozen).
- **CH-43 — pre-binding window closed (option b) + Change 8 rationale corrected.** Three legs: (a) constructor code checks in `GasPassPaymaster` — registry / defender / streamController with no code revert `PointerHasNoCode` (defender and streamController may still be `address(0)` = "not configured"); (b) deploy-time wiring attestation `scripts/VerifyWiring.s.sol` (new) — checks every pointer has code, defender / stream controller / reservation read the SAME registry as the paymaster, the reservation names this paymaster, and, if bound, the registry knows the bound policy, names this paymaster, and the defender's immutable policyId IS the bound policy; reverts `WiringCheckFailed(reason)`; (c) funding guard — `GasPassPaymasterLib.depositToEntryPoint` reverts `PolicyBindingBroken(boundPolicyId)` when a unit is bound but its registry no longer knows the bound policy, instead of silently skipping the gate and funding into the broken state. The 8.5.9 Change 8 deviation rationale is corrected in code comments and in `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` §5 (owner trusted until bound+funded; the "no funds committed before binding" claim was unsound — `depositToEntryPoint` is ungated before binding). The historical 8.5.9 report was NOT rewritten. Tests: constructor rejects codeless pointers, accepts zero optional pointers, VerifyWiring accepts a good unit, rejects funded-unbound re-point, rejects bound re-point to an unknown registry, funding a bound unit with a broken registry reverts.

### 1.2 CH-29 / CH-10, CH-34, CH-47, CH-46 — funding-gate and library-integrity cluster (Sergeant 2)

- **CH-29 DRAFT hole + CH-10 re-gating — defender-params latch (fully-configured semantics).** New `bool defenderParamsConfigured` + view `paramsRemovedAfterConfiguration()` in `SelfDefendingController`; enforced at `activatePolicy` (registry), `setPolicyAllowed` (lib, new `address defender` param), `depositToEntryPoint` (lib, defender-only check — covers the legacy path even with no policy bound), and `rebaselinePrechecks` (lib, bound-gated). New error `DefenderParamsRemoved(bytes32)` (same selector in registry and lib). The latch means **fully configured (all three params nonzero at once)** — the first design (any single nonzero param = configured) broke `Phase858TN1Test.setUp()` because the deployment procedure sets the window first and derives cap/threshold afterwards; the latch was corrected to fully-configured, with two regression tests covering the staged flow. The never-configured zero-cap case is intentionally NOT closed — zero params from birth are the explicit disabled decision; the funding gate still enforces nonzero on the gated path. Tests (9 CH-29 tests): DRAFT-zeroing-then-activate reverts, DRAFT-zeroing-then-legacy-fund reverts, pre-funded binding of a zero-cap policy reverts, plus legitimate-flow / partial-config / re-set-recovery controls. The DRAFT hole is CLOSED — the CH-29 row does NOT stay PARTIAL on that account.
- **CH-34 — first `setEntitlementToken` constrained.** First set now requires nonzero code **and** ERC-1155 `supportsInterface(0xd9b67a26)` (a reverting `supportsInterface` fails closed); else `EntitlementTokenNotERC1155(address)`. **Trade-off (deliberate): no unwire-to-0 recovery** — a recovery path would let a compromised admin swap the pointer after first set, weakening the 8.5.9 one-time closure. Recovery remains the per-policy `updatePolicy` escape only. No timelock built (D-5 uninstantiated). Tests: EOA reverts, non-ERC-1155 reverts, real NFT succeeds.
- **CH-47 — library codehash pinned at deploy (3 layers).** (a) On-chain constructor probe (0 runtime bytes): the paymaster constructor requires `GasPassPaymasterLib.expectedDepositValue(100,40,10,5) == 55`, else `LibraryLinkMismatch()` — catches fallback-only/stale links at deploy. (b) Deploy-time script check: new `scripts/VerifyLibraryLink.s.sol` (`verify`, `linkSites`, `normalizedCodehash`, `findLinkedLibrary`; `EXPECTED_LINK_SITES = 16`), wired into `scripts/GasPassDeployBase.s.sol` (`_verifyLibraryLink`) and called in `scripts/DeployGasPass.s.sol` and `scripts/DeployPerPolicyUnit.s.sol` (fresh AND reused paymasters, before any wiring/funding). Library form — no extra on-chain deployment. (c) SDK check: `sdk/examples/local-deploy.ts` parses `deployedBytecode`/`deployedLinkReferences`, verifies all deployed link sites hold the lib address and the normalized codehash equals the artifact's, called after all three paymaster deploys. **Key discovery:** solc embeds the library's own address in its code, so the plain codehash is address-dependent — the pin uses the **normalized** codehash (artifact's plain keccak `0x8e5dbbc93f306c4eecf4a5d9273efb178e49cc599d4a101c29f7ee3d6528b50c`). Link sites are **16, not 17** (creation code lists 17; the extra is init-code-only). Size test extended: init/creation code ≤ 49,152 (paymaster 26,117 incl. args; lib 20,520) and linked-library codehash assertion. Tests: honest link verifies at 16 sites; etched fallback-only library → `LibraryLinkFailed("library codehash mismatch")`; quota-violating op rejected.
- **CH-46 — validation-path external reads gas-capped.** `{gas:}` stipends on every validation read: registry 100k, defender 100k (halt reads 20k), stream 50k, reservation 50k, EntryPoint `balanceOf` 30k, tail reads 20k (28 sites total: 18 lib + 10 paymaster). OOG inside a stipend fails closed with the check's own error (or propagates as a revert for plain registry reads). PostOp and advisory paths untouched. Tests: gas-burning defender/registry/quota (200k burns) — check-1 defender gas-to-revert 37,641; check-3 registry 132,793; check-8 checkQuota 37,641 — all fail closed under the 300k floor; honest base validation fits. **The caps cost only 156 gas** (proven by stripping all 28 stipends: 300,710 → 300,554).

### 1.3 CH-45, CHG-13, ledger, README, CH-29 tightening, CH-27 — test-gap, docs, residuals (Sergeant 3)

- **CH-45 — direct test of the postOp controller-removal guard (test-only, no contract change).** A harness contract `DebitStreamHarness` (`tests/regression/Phase8510Sergeant3.t.sol:45`) exposes library-internal `debitStream` as an external function, so the guard is exercised without any setter path. Five tests: zero-controller reverts `StreamControllerNotConfigured`; codeless (EOA) controller reverts the same (the guard keys on `code.length == 0`); zero-stream-id returns 0 (control); unknown stream on a real controller reverts `StreamNotFound` (control); real stream debits in full (positive control: 0.1 ether accrued, 0.05 ether settled cost debited exactly). **COVERED by direct test, not by waiver.**
- **CHG-13 — allowlist freeze-split path executed in the repo suite (test-only).** Ported from Gate D Sergeant 2's disposable harness as two tests: funded unit disallow succeeds but re-enable reverts `PolicyAllowlistFrozenWhileFunded(id, 10 ether)`; boundary control (unfunded disallow/re-allow round-trips; foreign policy hits `WrongPaymasterBound` before the freeze). **CHG-13 moves CONDITIONAL → PROVEN — the only obligation status move in this phase.**
- **Ledger editorial fix.** `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §4.1 row `S-1…S-6 | C` → `S-1, S-2, S-4, S-5, S-6`. No count/status change; the 8.5.10 recount reproduces the 8.5.9 headline exactly before the delta.
- **Change 20 staleness.** `scripts/README.md:98`: "reservation/trust optional, default on" → "reservation optional, default on; TrustRegistry optional, default off — Change 20, Phase 8.5.9".
- **CH-29 tightening residual — ACCEPTED, not gated (decision, pinned by test).** `test_8510_CH29_tighteningWhileLiveAccepted`: with the policy ACTIVE, all four defender parameters tighten to minimum nonzero values and every setter succeeds. Rationale: gating every reduction would block legitimate cap tuning with no principled threshold (any reduction below the live spend rate halts the policy); the dangerous direction is removal to zero (unlimited), already gated by `CapRemovalWhilePolicyLive` while ACTIVE/PAUSED. Admin-only, availability effect only — same acceptance class as CH-30/CH-33 by design. This is a separate, narrower residual from the DRAFT hole (closed by the S2 latch).
- **CH-27 residual — per-unit reservations in the runbook (procedure, not code).** New REQUIRED Step 2b in `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`: one fresh reservation per policy unit via `scripts/DeployPerPolicyUnit.s.sol`; wire before binding/funding (frozen after); verify per unit before Step 3; migration procedure if a shared reservation is found. No on-chain check can prevent sharing (pointers immutable; `settle()` accepts the live policy paymaster OR the immutable stored paymaster), so the fix is topology + procedure. The residual stands by design, now with a REQUIRED procedure instead of an advisory note.

### 1.4 SDK reconciliation (replacement Sergeant 1)

S1's CH-44 freeze broke 2 SDK test files (`test/phase85-sergeant3.test.ts`, `test/stream-checkpoint.test.ts` — both reverted `PointersFrozenWhileFunded` in `beforeAll`, 9 tests skipped). Fixed by an opt-in `prelinkCancelledStream` in `sdk/examples/local-deploy.ts`: creates + links + cancels a stream for the default policy before binding (step 7b), giving tests the legal re-link path (re-link OVER a cancelled link is allowed while bound+funded). Opt-in only — any pre-link breaks base-only `reserve` (`ReservationStreamMismatch`). Both files migrated (6/6 and 3/3 pass). Full SDK vitest: **142/142, 11 files**. SDK typecheck clean; dashboard typecheck clean. The 30 pre-existing `typecheck:examples` errors are unchanged and are not this phase's gate.

## 2. Coordinator judgment calls (J27–J29) — CONFIRMED

- **J27 — M2 methodology adoption: CONFIRMED.** The 4 worst-case validate tests now measure via M2 (pre-encoded raw staticcall) instead of Method A (direct pranked Solidity call). The floor is unchanged (300,000); no test was deleted. Why M2 is legitimate, not a looser floor: CH-44 forced the fixture reorder (the old fixture order now reverts `PointersFrozenWhileFunded`), so Method A now includes ~4,500 gas of test-wrapper struct encoding/decoding the EntryPoint never pays; M2 pre-encodes outside the measured window and raw-staticcalls, mimicking how the EntryPoint calls the paymaster; the validate frame is byte-identical (291,688 old = 291,688 new at the bisect; 291,752 on the landed tree, +64 from the CH-46 stipend shift — independently verified from `/tmp/8510-bisect/validate-old.txt` and `validate-new.txt`). **Correction recorded:** S1's probe claimed M2 = 299,806 on this tree; the Verification Sergeant could NOT reproduce that value — its independent probe measured **297,331** (3/3 runs deterministic), and the landed tests read **297,329**. The +2,475 gap is consistent with calldata encoding inside the measured window in the deleted S1 probe — unconfirmable, recorded, not assumed. Both values are under the floor; the migrated tests assert the independently reproduced value. **Headroom is 2,671 gas = 0.89% — FLAG critically thin.** If M2 were rejected, the 4 tests stay red under Method A and VAL-FLOOR moves to NOT PROVEN.
- **J28 — Unit-defender harness migration: CONFIRMED.** The 4 worst-case tests now build the fixture on a per-policy unit defender (`createActivePolicyOnFreshUnitWithStreamPolicy`) instead of the shared harness defender. This is a test-harness fidelity fix — production deploys one defender per policy (`DeployPerPolicyUnit.s.sol`) — not a contract change. If rejected, tests (10)/(11) fail their failure-feed asserts and the postOp worst case is understated by ~89k gas.
- **J29 — S2's 524,070 postOp figure retired as artifact: CONFIRMED.** The drop from Gate D's 626,371 was not a gas improvement; it was the defender writes silently failing on the shared-defender path after CH-42 (verified in trace — all three record calls revert `NotBoundPolicy`, caught as `DefenderReportFailed`). The true worst case is **626,456** (landed, Method A, per-policy unit defender), essentially Gate D's 626,371 (+85 gas). The number is corrected in POSTOP-FLOOR/G-8; no contract change follows.

## 3. New contract sizes

`forge build --sizes` on the landed tree (Verification Sergeant re-measured; coordinator confirmed via `forge build --sizes`):

| Contract | Runtime bytes | EIP-170 limit | Margin |
|---|---|---|---|
| GasPassPaymaster | **24,490** | 24,576 | **86 B — FLAG, thin** (was 66 B at Gate D) |
| GasPassPaymasterLib | 20,467 | 24,576 | 4,109 B (was 19,507 B, +960 B) |
| GasPassRegistry | 19,976 | — | — |
| SelfDefendingController | 10,893 | — | — |
| SponsorshipReservation | 11,154 | — | — |
| GasStreamController | 5,694 | — | — |
| GasPassNFT | 7,716 | — | — |

Paymaster 20 B smaller than Gate D despite the freeze (the moved `depositToEntryPoint` paid for it). The size test (4/4) now guards runtime ≤ 24,576, init ≤ 49,152, and the linked-library codehash.

## 4. Gas measurements (re-measured on the landed tree)

### 4.1 Validate

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Worst-case valid path (M2, landed) | **297,329** | 300,000 | **2,671 gas (0.89%) — FLAG critically thin** |
| Worst-case valid path (Method A, same tree) | 300,710 | 300,000 | **BREACHES by 710 gas** (recorded for transparency; see J27) |
| Normal (base-only) | 269,916 | 300,000 | passes |
| Stream (1 h accrued) | 273,537 | 300,000 | passes |
| NFT entitlement | 241,230 | 300,000 | passes |
| Reservation (base-only) | 231,638 | 300,000 | passes |
| Reservation (with-stream) | 276,382 | 300,000 | passes |
| Revoked policy (gas-to-revert) | 36,507 | 300,000 | passes |
| Expired entitlement | 241,246 | 300,000 | passes |

All non-worst-case validate paths pass under Method A. The validate frame is 291,752 on the landed tree.

### 4.2 PostOp (Method A throughout, TRUE worst case on per-policy unit defender)

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Worst-case (opReverted) — binding | **626,456** | 650,000 | **23,544 gas (3.62%)** |
| Worst-case valid path (opSucceeded) | 596,858 | 650,000 | passes |
| Worst-case, revoke tripwire (opReverted) | 604,306 | 650,000 | passes |
| Worst-case, settle revert (opSucceeded) | 516,755 | 650,000 | passes |
| Success (base-only) | 426,255 | 650,000 | passes |

700k floor retained (626,456 < 700k, headroom 73,544 = 10.52%).

## 5. Test evidence

- **Forge full suite: 761 passed / 0 failed / 2 skipped (763 total), 47 suites** (Verification Sergeant re-ran independently; Gate D baseline 718/0/2; pre-verification state 757 passed / 4 failed / 2 skipped — the 4 failures were the worst-case validate tests under Method A, migrated to M2 in verification). Coordinator re-ran the 4 new regression files + size test: **45/45 pass**.
- **New tests this phase: 45/45 pass** — S1 `Phase8510Sergeant1.t.sol` 14/14 (CH-42/CH-44/CH-43), S2 `Phase8510Sergeant2.t.sol` 19/19 (CH-29 latch, CH-34, CH-47, CH-46), S3 `Phase8510Sergeant3.t.sol` 8/8 (CH-45, CHG-13, CH-29 tightening), `Phase859SizeLimit.t.sol` 4/4 (runtime + init + codehash).
- **SDK vitest: 142/142, 11 files.** SDK typecheck clean. Dashboard (`app/`) typecheck clean.
- **Proof ledger (Verification Sergeant, script recount): 160 rows — PROVEN 58 / CONDITIONAL 49 / NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 9.** The only status move is CHG-13 C → P. The 39/36/9/7/8 headline is never quoted. Full recount in `PHASE_8_5_10_PROOF_LEDGER_UPDATE.md`.
- **Related closures:** CH-28 PARTIAL → CLOSED (5 setters now frozen); CH-32/CH-38 defender-rate residual → CLOSED by the CH-42 binding; CH-34 first set → fully FIXED.

## 6. What is still open

- **F-S1-1 (HIGH, PROVEN by test) — OWNER DECISION STILL PENDING.** Any permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy. Options: (a) accept fail-closed + monitoring + redeploy recovery, or (b) owner override. Asked 2026-12-08 ~05:56 Dhaka; unanswered. **Do NOT decide it here.** Closer 12 cannot pass while F-S1-1 is open.
- **D-3–D-6 — PENDING** on the 8.5.6 recommended defaults.
- **B2-9r — NOT PROVEN.** Enumeration completeness is still not proven; the pattern repeated this phase (verification found a further measurement-fidelity issue, §4.2, that no sergeant had spotted).
- **Thin margins (FLAG):** paymaster 86 B under the limit; validate 0.89% headroom (M2); postOp 3.62% headroom. Any validation-path addition or contract growth re-opens them; the size test and the floors are the guards.
- **Caveat for closer 12:** any OTHER postOp gas measurement taken on a shared-defender fresh unit understates production the same way §4.2 describes; only the 4 migrated tests were re-measured on the true path.
- **R-23 pause-drain (Critical) — OPEN.** No on-chain fix; griefing still loses money (landed-tree measurement §1.2 of 8.5.9, unchanged).
- **CH-30 / CH-33 — OPEN by design.** CH-27 shared-deployment residual stands (procedure recorded, §1.3). N-U7-5/6 SPECIFIED. H-HALT-DEV NOT PROVEN. Closer 9 stays PARTIALLY DONE.
- **Gate D (independent re-enumeration) + closer 12 (fresh independent re-audit) still required** before any deployment/submission decision. Gate D's 14 items are addressed, but Gate D passing would only have meant the inventory is complete — it does not close F-S1-1 or authorise deployment.

## 7. Process notes (recorded honestly)

- The first Sergeant 1 errored from context overflow after doing most of its work (its test file, freeze, and bisect material were in the tree); a replacement Sergeant 1 with a lean brief verified and completed items 1–3, finished the bisect, and reconciled the SDK. Its `.s1-bisect/` directory (17M of library copies, no notes) was deleted by the coordinator, not committed.
- The original Sergeant 3 completed items 8–13 but shut down before the verification go-ahead arrived (completed agents cannot receive follow-ups); a Verification Sergeant reconstructed its fix-report section from the actual diffs and ran the final verification. The original S3 draft in `/tmp` is lost; the reconstructed section is at `~/workspace/8510-backup/s3-fix-report-section.md`.
- The Verification Sergeant's independent M2 probe did NOT reproduce S1's 299,806 (measured 297,331); the landed value is 297,329. The gap is recorded as unconfirmable, not assumed.
- No security property was weakened to fit the size limit or the gas floors. Where a trade-off was unavoidable it is documented (CH-34 no unwire-to-0 recovery; CH-29 tightening accepted; M2 methodology change with the thin margin flagged).

## 8. Deliverables in this commit

- `PHASE_8_5_10_FIX_REPORT.md` (this file)
- `PHASE_8_5_10_PROOF_LEDGER_UPDATE.md` (Verification Sergeant)
- `PHASE_8_5_10_TEST_RESULTS.md` (Verification Sergeant)
- Contracts: `GasPassPaymaster.sol` (CH-44 freeze, constructor code checks, CH-46 stipends), `GasPassPaymasterLib.sol` (CH-29 latch, CH-46 stipends, `PolicyBindingBroken` guard), `GasPassRegistry.sol` (CH-34 ERC-1155 check, latch enforcement), `SelfDefendingController.sol` (CH-42 policy binding, latch bool)
- Scripts: `scripts/VerifyLibraryLink.s.sol` (new), `scripts/VerifyWiring.s.sol` (new), `scripts/GasPassDeployBase.s.sol` (`_verifyLibraryLink`), `scripts/DeployGasPass.s.sol`, `scripts/DeployPerPolicyUnit.s.sol`, `scripts/README.md` (Change 20)
- SDK: `sdk/examples/local-deploy.ts` (library link verification, `prelinkCancelledStream`), regenerated ABIs, 2 migrated test files
- Docs: `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` (Step 2b per-unit reservations, §5 Change 8 rationale)
- Tests: `tests/regression/Phase8510Sergeant1.t.sol` (14), `Phase8510Sergeant2.t.sol` (19), `Phase8510Sergeant3.t.sol` (8), `Phase859SizeLimit.t.sol` (extended to 4), `tests/gas/GasProfilesPhase84.t.sol` (M2 helper, unit-defender worst-case path), `tests/helpers/GasPassHarness.sol` (new unit helper)

## 9. What was NOT done

- No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
- F-S1-1 not decided (owner decision pending). D-3–D-6 not decided.
- No re-submit, no submission of anything.
