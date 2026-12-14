# Phase 8.5.11 — Fix Report (FINAL)

**Coordinator:** Phase 8.5.11 coordinator (coordinator + 3 sergeants, per the user's standing rule).
**Date:** 2026-12-08.
**Tree:** HEAD `fefda22` (Phase 8.5.10), one local commit (this phase). No remote; nothing pushed.
**Mode:** LOCAL ONLY. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
**Toolchain:** Foundry at `~/.foundry/bin/`, solc 0.8.24, optimizer 200, Cancun.

**Verdict: F-S1-1 is resolved as option (a) fail-closed — ACCEPTED, not fixed on-chain — and D-3–D-6 are formally adopted on the 8.5.6 recommended defaults. This removes the last blocker for closer 12. The project verdict stays FAIL until closer 12 (fresh independent re-audit) passes. Nothing here authorises deployment or submission.**

## 1. What was done

### 1.1 F-S1-1 option (a) — accept fail-closed (Sergeant 1)

No contract file was modified. All three deliverables are new files (docs + script + tests).

- **Acceptance record — `docs/F_S1_1_ACCEPTANCE.md` (185 lines).** Exact brick condition: any permissionless direct `EntryPoint.depositTo(paymaster)` with cumulative surplus `D_live − E_p > δ` (δ = 0.001 ether), i.e. `SHORT_obs = E_p − D_live < −δ` at prefund 0. Validation check 2b reverts `UnaccountedSurplus` on every sponsored op, and `rebaselineDeposit()` reverts with the same error (only ≤ δ surplus is adoptable). No shipped function reduces `D_live` without moving `E_p` equally (`withdrawFromEntryPoint` debits `withdrawnTotal`, so `SHORT_obs` is invariant) — the brick is permanent for that policy. A single 0.002 ether donation bricks; so does 25 × 0.0004 ether (cumulative check). Fail-closed meaning: sponsored ops for that policy halt; the deposit is NOT lost — funds are not at risk, only availability. The attributed float (`E_p − R − H`) stays withdrawable to the sponsor via the `min` withdrawal gate; only the surplus itself (`D_live − E_p`) is locked and written off. Escrow/float accounting unchanged; blast radius is one policy unit (B-1:1); the attacker gains nothing. Rationale for (a) over (b): zero new on-chain code / attack surface; no owner key that could be compromised or coerced into laundering surplus (single-operator key collapse, CH-9, TimelockController CH-22 still open); the brick is fail-closed, not fail-open; and no on-chain (b) can distinguish an attacker's donation from the owner's own mistaken direct deposit (`depositTo` carries no sender tag). **Decision provenance (recorded explicitly):** taken under the user's "Sob pass kor" directive after two unanswered option questions, with the fail-closed default — recorded as a default, NOT an explicit user choice of (a). **Override path to (b) recorded:** a paused-only adopt-surplus function would require a fresh security review, regression tests proving the lower-side halt still binds, and a closer 12 re-run — never a quick patch to un-brick a live unit.
- **Monitoring script — `scripts/DetectBrickedPaymaster.s.sol` (202 lines).** `BrickDetector` library + `DetectBrickedPaymaster` script. It classifies the exact validation quantity — `shortObserved()` read from the paymaster — against δ / `H_halt` read from the paymaster itself (never hard-coded, so the band can't drift from the shipped check). Three statuses: `Healthy`, `BrickedSurplus` (F-S1-1), `HaltedShortfall` (distinct cause). Read-only, no broadcast; exits non-zero on bricked/halted (report-only mode via `GASPASS_BRICK_REPORT_ONLY=1`); run as `GASPASS_PAYMASTER_ADDRESS=<paymaster> forge script scripts/DetectBrickedPaymaster.s.sol --rpc-url pharos_atlantic`.
- **Monitoring tests — `tests/regression/Phase8511BrickDetector.t.sol` (176 lines), 6/6 pass** (real EntryPoint v0.7.0 etched fixture, codehash pinned; real paymaster; mediated funding only). (i) 0.002 ether direct deposit → detected `BrickedSurplus`, `SHORT_obs` = −0.002 ether; cross-checked the brick is real — `rebaselineDeposit()` reverts `UnaccountedSurplus` on the same gap. (ii) Healthy fresh unit → `Healthy`, `SHORT_obs` = 0 (no false positive). (iii) 0.0005 ether in-band gap → `Healthy` (no false positive). Boundaries pinned to 1 wei: exactly δ → healthy; δ + 1 wei → bricked; `H_halt` → healthy; `H_halt` + 1 wei → shortfall halt. **Mutation check:** flipping `<` to `<=` in `classify` fails 2 boundary tests, as required; mutation reverted (independently reproduced by Sergeant 3).
- **Redeploy recovery runbook — `docs/F_S1_1_REDEPLOY_RECOVERY.md` (238 lines).** Concrete steps, each tagged `[READ-ONLY]` or `[DEPLOYMENT-TIME]` (live Atlantic broadcast): 0) confirm with detector → 1) pause → 2) drain attributed float to sponsor via `withdrawFromEntryPoint` (min-gate, verify `SHORT_obs` unmoved; surplus stays locked) → 3) optional stake recovery via `unlockStake`/delay/`withdrawStake` → 4) fresh unit via `DeployPerPolicyUnit.s.sol` two-invocation flow (new policyId; users re-authorised) → 5) verify new unit BEFORE switching (VerifyWiring, VerifyLibraryLink, VerifyDeployment, funding gate, detector Healthy, smoke sponsored op) → 6) revoke old policy (terminal; **revocation does NOT release the 1:1 binding** — verified in `GasPassRegistry.revokePolicy`, so the bricked paymaster can never host a replacement) → 7) switch SDK/dashboard to new unit → 8) retire bricked unit + incident record template (incl. locked surplus written off). Live-Atlantic steps are marked deployment-time only and were not executed.

### 1.2 D-3–D-6 formal adoption (Sergeant 2)

Adoption record — `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` (347 lines). New tests — `tests/regression/Phase8511D3D6Adoption.t.sol` (90 lines), 2/2 pass. No contract, script, or config file was changed. **All four decisions already matched the code; no fixes were needed.**

- **D-3 (single E_p) — ALREADY MATCHED.** `GasPassPaymaster.sol:862-867` implements exactly one definition (`fundedTotal − settledSpent − withdrawnTotal + ledgerAdjustment ≡ D0_p + N_p − X_p`, stated explicitly in code comments at :955-960); `expectedDeposit()` (:1860-1862) and the lib pure form are the same formula; two-sided check (check 2b) and `min` withdrawal gate present. The "escrow set aside" reading is gone — the only remaining `escrow` mention (:397) is a different, deliberately unimplemented funding model. Tests: `test_d3_singleEpIdentityAcrossTransitions` (formula across fund/withdraw/settle), `test_d3_epIsNotTheEscrowSetAside`. **Mutation-checked:** dropping `settledSpent` from `expectedDeposit()` fails the identity test (`11.0 ether != 10.9896… ether`); mutation reverted, green again (independently reproduced by Sergeant 3).
- **D-4 (B-1:1 feasible) — ALREADY MATCHED.** `scripts/DeployPerPolicyUnit.s.sol` deploys exactly 4 unit contracts per policy against the shared registry/NFT/EntryPoint, with F-U7-3 one-policy binding. The 0.00403-ether margin appears only in a comment stating it must NOT be used (paymaster :450-451); the live float target is 0.0406286 ether. B-PM exists nowhere in code. Existing evidence cited: TN1 two-unit tests, U7 second-binding tests.
- **D-5 (timelock params) — ADOPTED AS PARAMETERS; NO TIMELOCK EXISTS.** Adopted: minDelay **86400 s**, proposer = deployer multisig, executor = `address(0)`, canceller = proposer. Verified by grep: no `TimelockController` in project contracts/scripts/tests (only the vendored OZ lib, never imported, plus comments stating it does not yet exist — DeployPerPolicyUnit :59, CH-22). Nothing depends on one. Units are currently owned by the operator (GASPASS_OWNER, default admin) — CH-9/A5 key collapse stands until deployment.
- **D-6 (FEE_CEILING) — ALREADY MATCHED, value UNSET.** `feeCeiling` defaults to 0; derivation fails closed with `"feeCeiling-unset"` (lib :1511-1512) and `"basefee-above-feeCeiling"` (:1519-1520); deploy script aborts with `ProcedureRequiresFeeCeiling` if 0; `setFeeCeiling` is owner-only and frozen while live (CH-44). The 1 gwei in tests is a test fixture only, recorded as such. Existing evidence cited: ConfigGate `test_gate_feeCeilingUnset`, TN1 `test_TN1_procedureFailClosed`.

**Deployment-time inputs left unset (recorded in the adoption record, none invented):** (1) D-5 timelock deployment itself (address) + deployer multisig address (proposer/canceller) + CH-9 role renouncement to be executed/verified at deploy time. (2) D-6 `FEE_CEILING` value (wei/gas) + safety multiple — owner sets at deploy from live Atlantic base fee. (3) D-4 live PHRS cost per policy + funding source — unmeasured; T-N1 to measure/name. (4) D-3 re-derivation of D-1, GATE-HOT, D-13 bound — explicitly recorded as a **closer-12 proof task, not claimed** by this phase.

## 2. Coordinator judgment calls (J30–J31) — CONFIRMED

- **J30 — F-S1-1 ledger status: ACCEPTED, not DISCHARGED — CONFIRMED.** The brick is still possible by construction, so the requirement is not satisfied (D means satisfied). The resolution is acceptance + monitoring + redeploy procedure, not a fix. The ledger flag reads ACCEPTED (option a), and the acceptance record states the provenance (default under "Sob pass kor", revisitable by the owner). Sergeant 3's ledger update applies this.
- **J31 — D-3–D-6 adoption ≠ proof; letters unchanged — CONFIRMED.** Adoption is a decision record, not a proof. D-3 stays R, D-3r C, D-4 C, D-5 C, D-6 NP in the ledger. The D-3 re-derivation remains a closer-12 proof task.
- **S3 flag 2 (adoption-record placeholder) — CHECKED, already resolved, no action.** Sergeant 3 flagged an unfilled `{FULL_SUITE_COUNTS}` placeholder in S2's "Test evidence" section. The coordinator read the file: the section is fully filled in (769 passed, 0 failed, 2 skipped, 771 total, 49 suites, exit 0). The placeholder does not exist in the landed file — S3 read an earlier version or misread. The only mentions of `{FULL_SUITE_COUNTS}` are in S3's own files, reporting the flag. No edit was made.

## 3. New contract sizes

`forge build --sizes` on the landed tree (Sergeant 3 re-measured; identical to 8.5.10 to the byte — no contract file was modified):

| Contract | Runtime bytes | EIP-170 limit | Margin |
|---|---|---|---|
| GasPassPaymaster | **24,490** | 24,576 | **86 B — FLAG, thin** |
| GasPassPaymasterLib | 20,467 | 24,576 | 4,109 B |
| GasPassRegistry | 19,976 | — | — |
| SelfDefendingController | 10,893 | — | — |
| SponsorshipReservation | 11,154 | — | — |
| GasStreamController | 5,694 | — | — |
| GasPassNFT | 7,716 | — | — |

## 4. Gas measurements (re-measured on the landed tree — identical to 8.5.10 to the gas)

### 4.1 Validate

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Worst-case valid path (M2, landed) | **297,329** | 300,000 | **2,671 gas (0.89%) — FLAG critically thin** |
| Worst-case valid path (Method A, same tree) | 300,710 | 300,000 | **BREACHES by 710 gas** (recorded for transparency; see J27, 8.5.10) |
| Normal (base-only) | 269,916 | 300,000 | passes |
| Stream (1 h accrued) | 273,537 | 300,000 | passes |
| NFT entitlement | 241,230 | 300,000 | passes |
| Reservation (base-only) | 231,638 | 300,000 | passes |
| Reservation (with-stream) | 276,382 | 300,000 | passes |
| Revoked policy (gas-to-revert) | 36,507 | 300,000 | passes |
| Expired entitlement | 241,246 | 300,000 | passes |

### 4.2 PostOp (Method A, TRUE worst case on per-policy unit defender)

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Worst-case (opReverted) — binding | **626,456** | 650,000 | **23,544 gas (3.62%)** |
| Worst-case valid path (opSucceeded) | 596,858 | 650,000 | passes |
| Worst-case, revoke tripwire (opReverted) | 604,306 | 650,000 | passes |
| Worst-case, settle revert (opSucceeded) | 516,755 | 650,000 | passes |
| Success (base-only) | 426,255 | 650,000 | passes |

700k floor retained (626,456 < 700k, headroom 73,544 = 10.52%).

## 5. Test evidence

- **Forge full suite: 769 passed / 0 failed / 2 skipped (771 total), 49 suites** (Sergeant 3 re-ran independently; 8.5.10 baseline 761/0/2, 47 suites — the delta is exactly the 8 new tests in 2 new suites; a pre-landing baseline run reproduced 761/0/2 exactly).
- **New tests this phase: 8/8 pass** — `Phase8511BrickDetector.t.sol` 6/6 (S1), `Phase8511D3D6Adoption.t.sol` 2/2 (S2). Size test `Phase859SizeLimit.t.sol` 4/4 (unchanged).
- **SDK vitest: 142/142, 11 files.** SDK typecheck clean. Dashboard (`app/`) typecheck clean.
- **Proof ledger (Sergeant 3, script recount): 160 rows — PROVEN 58 / CONDITIONAL 49 / NOT PROVEN 14 / REFUTED 17 / SPECIFIED 13 / DISCHARGED 9 — unchanged counts.** No status-letter moves; only flag/decision-level moves (F-S1-1 P, OPEN → ACCEPTED (a); D-3–D-6 adopted as decisions, letters unchanged). Full recount in `PHASE_8_5_11_PROOF_LEDGER_UPDATE.md`.

## 6. What is still open

- **F-S1-1 — ACCEPTED as a monitored residual (option a), NOT fixed.** The brick remains possible by construction. Monitoring (detector script) + redeploy recovery (runbook) are the mitigation. The owner may override to (b) later via the recorded override path (fresh security review + regression tests + closer 12 re-run).
- **D-5 not instantiated** (timelock + multisig are deployment-time inputs). **D-6 value unset** (set at deploy from live Atlantic base fee). **D-4 PHRS cost unmeasured** (T-N1). **D-3 re-derivation not claimed** (closer-12 proof task).
- **B2-9r — NOT PROVEN.** Enumeration completeness is still not proven.
- **Thin margins (FLAG):** paymaster 86 B under the limit; validate 0.89% headroom (M2); postOp 3.62% headroom. Any validation-path addition or contract growth re-opens them.
- **R-23 pause-drain (Critical) — OPEN.** No on-chain fix; griefing still loses money.
- **CH-30 / CH-33 — OPEN by design.** CH-27 shared-deployment residual stands (procedure recorded). N-U7-5/6 SPECIFIED. H-HALT-DEV NOT PROVEN. Closer 9 stays PARTIALLY DONE.
- **Closer 12 (fresh independent re-audit) is now unblocked and is the next step.** It must re-audit the revised design + implementation, including the F-S1-1 acceptance, the D-3–D-6 adoptions, and the D-3 re-derivation. The verdict stays FAIL until closer 12 passes.

## 7. Process notes (recorded honestly)

- No contract, SDK, or script file was modified in this phase — only 8 new files (2 docs + 1 script + 2 tests from S1/S2, 2 ledger/test-results docs from S3, plus this report). `git diff` is empty; all additions are untracked until this commit.
- Sergeant 3 verified everything independently: full suite re-run, SDK vitest, both typechecks, sizes, gas (M2 + Method A via a temporary probe, deleted after), ledger recount by script, both sergeants' mutation checks (reproduced, then restored), detector script error paths, and S1/S2 code citations by grep.
- S3's flag 2 (adoption-record placeholder) was checked by the coordinator and found already resolved (see §2).
- No security property was weakened. No floor or limit was adjusted to make a measurement pass.

## 8. Deliverables in this commit

- `PHASE_8_5_11_FIX_REPORT.md` (this file)
- `PHASE_8_5_11_PROOF_LEDGER_UPDATE.md` (Sergeant 3)
- `PHASE_8_5_11_TEST_RESULTS.md` (Sergeant 3)
- `docs/F_S1_1_ACCEPTANCE.md` (Sergeant 1)
- `docs/F_S1_1_REDEPLOY_RECOVERY.md` (Sergeant 1)
- `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` (Sergeant 2)
- `scripts/DetectBrickedPaymaster.s.sol` (Sergeant 1)
- `tests/regression/Phase8511BrickDetector.t.sol` (Sergeant 1, 6 tests)
- `tests/regression/Phase8511D3D6Adoption.t.sol` (Sergeant 2, 2 tests)

## 9. What was NOT done

- No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
- No option (b) owner override implemented — no new privileged un-brick function exists anywhere.
- No re-submit, no submission of anything.
- Closer 12 not run (next step, separate phase).
