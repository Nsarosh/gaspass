# Phase 8.5.12 — Closer 12 Coordinator Report (Step 4 Independent Verification)

**Phase:** 8.5.12 — Closer 12 Fresh Independent Adversarial Re-Audit
**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11, HEAD `master`)
**Working tree:** clean at audit start (only the three sergeant reports untracked at the end); no remote; local commits only
**Date:** 2026-12-08
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or existing document was modified by this audit. `forge test` / `npx vitest` only regenerated gitignored build artifacts. All disposable probes were run in copies outside the repo (`~/workspace/tmp-gas12/`, `~/workspace/tmp-mut12/`); the repo itself was never modified except by the addition of the seven Closer 12 report files, committed at the end.
**Budget:** $0. Local only. No deployment, transactions, PHRS, Mainnet, private keys, or paid services.

## 0. Step 0 — Audit baseline (coordinator, verified before spawning sergeants)

| Item | Result |
|---|---|
| HEAD commit | `92c461208b20183b610fa5bdaaa4b878c9e789b5` ("Phase 8.5.11: resolve F-S1-1 as (a) fail-closed …; adopt D-3–D-6 …") |
| Branch | `master`; no remote; local commits only |
| Working tree at start | Clean (`git status --porcelain` empty); no untracked files |
| Phase 8.5.11 deliverables | All 9 present and committed: `PHASE_8_5_11_FIX_REPORT.md`, `PHASE_8_5_11_PROOF_LEDGER_UPDATE.md`, `PHASE_8_5_11_TEST_RESULTS.md`, `docs/F_S1_1_ACCEPTANCE.md`, `docs/F_S1_1_REDEPLOY_RECOVERY.md`, `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`, `scripts/DetectBrickedPaymaster.s.sol`, `tests/regression/Phase8511BrickDetector.t.sol`, `tests/regression/Phase8511D3D6Adoption.t.sol` |
| Concurrent processes | No forge/vitest process running on the repo at audit start. The earlier Closer 12 coordinator (shorter brief, launched ~5 min earlier) was stopped; this brief supersedes it. No other audit process was writing to the repo. (Only unrelated `freellmapi` node processes were running.) |
| Toolchain | forge 1.10.1 (commit `7c15a1dd`), cast 1.10.1, node v24.22.1, npm 10.9.4, solc 0.8.24, optimizer 200, Cancun |
| Contract bytecode baseline | Paymaster runtime 24,490 B (86 B under EIP-170 24,576); library 20,467 B; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B (`forge build --sizes`, re-measured by coordinator — matches 8.5.10 exactly) |

## 1. Sergeant reports received (all three, in parallel, independent)

| Sergeant | Scope | Report | Headline |
|---|---|---|---|
| S1 | F-S1-1 + R-23 | `PHASE_8_5_12_S1_REPORT.md` | Option (a) acceptance correctly bounded (mechanics PROVEN); 2 Low + 2 Info findings; R-23 CONDITIONAL (fee-conditional loss-making) |
| S2 | D-3–D-6 + accounting | `PHASE_8_5_12_S2_REPORT.md` | D-3 code identity PROVEN; spec-form identity NOT PROVEN; D-3 re-derivation NOT attempted / NOT PROVEN; F-12-01 Medium (fee ceiling not resettable on live unit) |
| S3 | B2-9r + channel enumeration | `PHASE_8_5_12_S3_REPORT.md` | B2-9r NOT PROVEN — new channel CH-48 found; CH-43 PARTIAL; CH-10 MISCLASSIFIED (OPEN residual) |

S3 did not read the S1/S2 reports (stated in its report) to preserve enumeration independence. S1 and S2 treated prior reports as claims, never as proof. All three re-ran their own tests.

## 2. Step 4 — Coordinator independent verification

### 2.1 Critical harnesses re-run by the coordinator (not delegated)

| Harness | Command (repo root unless noted) | Result |
|---|---|---|
| Full Foundry suite | `forge test` | **769 passed / 0 failed / 2 skipped (771 total), 49 suites, 133.15 s, exit 0** — matches the claimed 8.5.11 state exactly |
| SDK vitest | `cd sdk && npx vitest run` | **142 passed (142), 11 files, exit 0** — matches exactly |
| Contract sizes | `forge build --sizes` | Paymaster **24,490 B (86 B margin)**; library 20,467 B; registry 19,976 B; defender 10,893 B — matches 8.5.10 exactly |
| Validate worst case (M2) | `forge test --match-test "test_p84_worstCase_validPath\|test_p84_postOp_worstCase_opReverted\|test_p84_postOp_worstCase_revokeTripwire_opReverted\|test_p84_postOp_worstCase_settleRevert" -vv` | **297,329 gas in all 4 tests**, deterministic — matches claimed value exactly; headroom 2,671 gas = **0.89% — FLAG critically thin** |
| PostOp worst case (opReverted) | same run | **626,456 gas** — matches claimed value exactly; headroom 23,544 gas = **3.62%** |
| Validate worst case (Method A) | Disposable copy `~/workspace/tmp-gas12/` — test (9) patched to `_measureValidateOn` (direct pranked call), no floor assert, value logged | **300,710 gas — BREACHES the 300k floor by 710 gas**, reproduced exactly. The M2-vs-Method-A discrepancy is real, not invented. The floor pass depends entirely on J27/M2 (see §2.7) |
| R-23 measurement | `forge test --match-test "test_oe1_drift\|test_R23_pauseDrainMeasurement" -vv` | Victim 398,726 gas / bundle 538,531 gas / net **−139,805 gwei** — S1's numbers reproduced exactly |
| Drift (F12-S1-1) | same run | `OE1 drift op error (gas): 2722, 1030, 1030, 1030, 1030` — all positive, steady state +1,030 gas/op — S1's finding reproduced exactly |
| 8.5.10 targeted suites | `forge test --match-contract "Phase8510Sergeant1Test\|Phase8510Sergeant2Test\|Phase8510Sergeant3Test\|Phase859SizeLimitTest"` | **45/45 pass** — matches S3 |
| 8.5.11 suites | `forge test --match-contract "Phase8511BrickDetectorTest\|Phase8511D3D6AdoptionTest"` | **8/8 pass** (6 detector + 2 adoption) — matches S1/S2 |
| CHG-13 test existence | grep + full-suite pass | `test_8510_CHG13_freezeSplitReachable` exists (`tests/regression/Phase8510Sergeant3.t.sol:228`) + boundary control (:244); both pass in the full suite. The CHG-13 C→P delta is test-backed. |

### 2.2 Source citations verified (coordinator spot-checks, by grep/read, not by trust)

| Claim (sergeant) | Coordinator check | Result |
|---|---|---|
| S2 F-12-02: `fundingSnapshot` (`D0_p`) never read by any gate | grep `fundingSnapshot` over contracts/scripts/tests/sdk | **CONFIRMED.** Written only at `GasPassPaymaster.sol:1651` (`fundPolicy`); read only by the deploy script read-back (`DeployPerPolicyUnit.s.sol:431-432`), tests, and the SDK ABI. No contract gate reads it. |
| S2 F-12-01: `setFeeCeiling` frozen on bound+funded units | read `GasPassPaymaster.sol:1573-1578` + `_requirePointersNotFrozen` `:1393-1405` | **CONFIRMED.** The setter calls `_requirePointersNotFrozen()`, which reverts when `boundPolicyId != 0` AND live deposit > 0. A funded unit can never have its ceiling changed in place. |
| S3 CH-10: `SponsorshipPolicy.validate()` has no `maxSpendPerTx` check | read `contracts/SponsorshipPolicy.sol:139-158` | **CONFIRMED.** `validate()` rejects `maxGasPerTx == 0` but has no `maxSpendPerTx` check. A zero-cap policy can be created. |
| S3 CH-10: funding gate DOES reject zero-cap; binding/activation do NOT | read `GasPassPaymasterLib.sol:1487-1488` (`maxSpendPerTx-zero`); grep `maxSpendPerTx` in `setPolicyAllowed`/`activatePolicy` | **CONFIRMED.** The gate rejects zero-cap on funding calls only. Neither `setPolicyAllowed` (lib :1264-1371) nor `activatePolicy` (registry :510-530) checks the policy's `maxSpendPerTx`. The pre-funded/ungated path can bind a zero-cap policy. |
| S3 CH-48: postOp settlement calls uncapped | read `GasPassPaymasterLib.sol` `:791` (spendFromStream), `:859` (registry.recordSpend), `:910` (reservation.settle), `:933/:938/:961` (defender recordSpend/recordAttempt/recordFailure) | **CONFIRMED.** All six are `try/catch` with **no `{gas:}` stipend**. The 28 stipend sites (18 lib + 10 paymaster, verified by count) are all on the validation path. No postOp gas-burning test exists (grep confirms). CH-48 is a real, distinct channel from CH-46. |
| S3 CH-43: `VerifyWiring` invoked by no deploy script | grep `VerifyWiring` over scripts/ + docs/ | **CONFIRMED, with a nuance.** No deploy script invokes it (only `scripts/VerifyWiring.s.sol` itself). `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` has **0 hits** — S3's claim about the deployment runbook is accurate. Nuance: `docs/F_S1_1_REDEPLOY_RECOVERY.md:153` DOES cite `VerifyWiring.s.sol` as the Step-5 wiring attestation — so the redeploy runbook references it, but the primary deployment runbook does not, and no script enforces it. The PARTIAL verdict stands. |
| S3 CH-43: funded-unbound re-point window open on-chain | read `_requirePointersNotFrozen` `:1393-1407` | **CONFIRMED.** The freeze returns early when `boundPolicyId == bytes32(0)`, and the four pointer setters impose no code check on the new pointer. |
| S3 CH-43: `setReservation` has no code check | read `GasPassPaymaster.sol:1370-1378` | **CONFIRMED.** The setter accepts any address (including an EOA); `address(0)` is intentionally allowed as "no reservations configured". No code-existence check. |
| S1: detector reads δ/`H_halt` from the paymaster; strict inequalities | read `scripts/DetectBrickedPaymaster.s.sol:121-150` | **CONFIRMED.** `classify` uses strict `< -delta` / `> haltBound`; `detect` reads `pm.FUNDING_DELTA()` / `pm.FUNDING_HALT_BOUND()` / `pm.shortObserved()` from the paymaster, nothing hard-coded. |
| S1 F12-S1-1: acceptance doc §1 claims settled spend never moves `SHORT_obs` | read `docs/F_S1_1_ACCEPTANCE.md:56-57` | **CONFIRMED as stated in the doc** — and **CONFIRMED FALSE** by the drift re-run (§2.1: all 5 measured errors positive, +1,030 gas/op steady state). The doc premise is wrong; the finding stands. |
| 8.5.11 ledger §6: `{FULL_SUITE_COUNTS}` placeholder in the adoption doc | grep the committed `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` | **CLOSED in the landed commit.** No placeholder exists; the Test evidence section (:319-322) carries the filled numbers ("2 passed, 0 failed, 0 skipped"). The ledger note was written pre-commit; the gap is not open. |
| S3 CH-47: codehash pin is procedure-enforced | grep `_verifyLibraryLink` / `EXPECTED_LINK_SITES` | **CONFIRMED as procedure-enforced.** `_verifyLibraryLink` is called by both deploy scripts (`DeployPerPolicyUnit.s.sol:283`, `DeployGasPass.s.sol:188`). No on-chain codehash check exists. **Limit:** the normalized codehash value itself (`0x8e5d…` per the 8.5.10 report) was NOT independently recomputed by S3 or by the coordinator; the verifier test passes end-to-end, which exercises it, but the value is not independently re-derived here. |

### 2.3 Proof ledger recount (coordinator, independent script — NOT the missing /tmp script)

The 8.5.11 recount script `/tmp/8511-recount.py` is **MISSING** (confirmed: `ls: cannot access '/tmp/8511-recount.py'` — wiped by a VM restart). Per the brief, no claim depending on it is accepted. The coordinator wrote a **fresh recount script** at `~/workspace/cl12-recount.py` (durable, outside the repo) that parses the complete master tables in `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §4.1–§4.4, expands grouped ID cells and numeric ranges, and counts by leading status token under the §1 counting rule.

| Section | Recount (coordinator script) | Claimed |
|---|---|---|
| §4.1 Baseline-89 | 89 ids — P 29 / C 36 / NP 9 / R 11 / S 4 / D 0 | identical |
| §4.2 Annex A | 34 ids — P 7 / C 5 / NP 2 / R 6 / S 6 / D 8 | identical |
| §4.3 Annex B | 7 ids — P 4 / C 2 / NP 1 / R 0 / S 0 / D 0 | identical |
| §4.4 Annex C | 30 ids — P 17 / C 7 / NP 2 / R 0 / S 3 / D 1 | identical |
| **TOTAL 8.5.9** | **160 ids — P 57 / C 50 / NP 14 / R 17 / S 13 / D 9; 160 unique ids, no duplicates** | identical |
| After 8.5.10 delta (CHG-13 C→P) | **160 ids — P 58 / C 49 / NP 14 / R 17 / S 13 / D 9** | identical |
| After 8.5.11 delta (no letter moves) | identical | identical |

**Ledger headline REPRODUCED EXACTLY by an independent recount.** The CHG-13 C→P delta is test-backed (§2.1). No row was silently added, dropped, or re-lettered. (The 8.5.10 file's lines 203/205 showing "P 57 / C 50" then "P 58 / C 49" are the before/after delta lines, consistent with this recount — not a discrepancy.)

### 2.4 Cross-checks between the three sergeant reports

| Pair | Apparent tension | Resolution |
|---|---|---|
| S1 (R-23 CONDITIONAL) vs S3 (R-23 OPEN) | S1 calls it CONDITIONAL, S3 calls it OPEN | **No contradiction.** Different framings of the same fact: the charge path works and is bounded (S1 re-measured it; S3 did not re-measure and deferred to S1's scope). Both agree: no on-chain fix, insider-role only, loss-making at equal fees. Recorded as **OPEN (Critical)** with S1's fee-conditionality bound (F12-S1-2). |
| S1 (F-S1-1 acceptance correctly bounded) vs S3 (CH-12 CLOSED-BY-ASSUMPTION, default not explicit choice) | S1 says bounded, S3 says assumption | **No contradiction.** S1 verified the *mechanics* (formula, detector, drain, runbook); S3 flagged the *provenance* (the acceptance is a default under "Sob pass kor", not an explicit owner choice of (a) over (b)). Both are true. The acceptance is mechanically sound but decision-provenance is a default — recorded as a FAIL-relevant caveat in §3. |
| S2 (D-3 code identity PROVEN) vs S1 (E_p formula matches doc) | — | **Consistent.** S2's 15-transition table and S1's formula check agree on the code-form identity. |
| S2 (D-4 B-1:1 PROVEN as enforced) vs S3 (CH-37 CLOSED by code) | S2 says enforced via registry+allowlist; S3 says on-chain at creation | **Consistent; S3 is stronger.** Both agree enforcement is real and two-layered. |
| S2 F-12-04 (rebind hatch) vs S3 CH-38 residual (defender 1:1 procedure-only) | Same underlying escape hatch described twice | **Consistent, same fact.** Owner registry re-point + re-allowlist can rebind; defender↔policy exclusivity has no on-chain enforcement. Folded into one finding (C12-04 / CH-38 residual). |
| S1 (no false Healthy on brick side) vs S1 F12-S1-1 (drift masks small donations) | Drift raises effective brick tolerance to δ + drift | **Disclosed, not contradictory.** S1 states this explicitly in §4 item 5. Drift can only *raise* the tolerance (mask a small donation); it can never manufacture a false Healthy on an already-bricked unit. |
| S2 (D-5 decision adopted, code NOT implemented) vs S3 (CH-22 OPEN) | — | **Consistent.** No timelock exists; parameters live only in the doc. |
| S1/S2/S3 on test counts | S1 6/6 + 1/1 + 4/4; S2 2/2 + full 769/0/2; S3 45/45 + full 769/0/2 + SDK 142/142 | **All consistent with the coordinator's independent re-runs (§2.1).** No count disagrees. |

**No material contradiction between the three reports.** The only corrections are the CH-43 nuance in §2.2 (redeploy runbook does cite VerifyWiring) and the closed `{FULL_SUITE_COUNTS}` placeholder.

### 2.5 Claims rejected for depending on missing /tmp files or unverified assumptions

| Claim | Disposition |
|---|---|
| 8.5.10/8.5.11 ledger recounts as verified by `/tmp/8511-recount.py` | **Script missing** (VM restart wiped /tmp). NOT accepted on that basis. Replaced by the coordinator's own recount (§2.3), which reproduces the headline exactly. |
| S1 probe value M2 = 299,806 (cited in the 8.5.10 test-results report and the test-file comment) | **Unconfirmable.** The probe source is deleted; the 8.5.10 verification probe could not reproduce it (297,331 measured) and neither could this audit (297,329, 4/4 tests). Recorded as unconfirmable, not assumed. Both values are under the floor; the landed tests assert the independently reproduced value. |
| Any claim resting on a /tmp harness from 8.5.4–8.5.7 | **Not relied upon.** S3 explicitly did not rely on /tmp harnesses; S2's mutation evidence lives in the durable `~/workspace/tmp-mut12/` (verified present, mutation intact — `expectedDeposit()` drops `- int256(settledSpent)`); the coordinator's Method A probe lives in durable `~/workspace/tmp-gas12/`. |
| CH-47 normalized codehash value (`0x8e5d…`) | **Not independently recomputed** (S3 states this; coordinator confirms). The verifier test passes end-to-end, but the value itself is taken on the 8.5.10 report's word. Recorded as a limit, not a finding. |

### 2.6 Implementation vs audited design

Spot-checks (§2.2) confirm the shipped code matches the audited design on every item checked: the F-S1-1 brick condition, detector thresholds, drain gate, runbook 1:1 binding, D-3 code identity, D-4 enforcement layers, D-6 fail-closed behaviour, CH-42/CH-44/CH-45/CH-46 fixes, and the CH-47 deploy-time pin all exist in code as described. **Where the implementation diverges from what prior reports claimed, the divergence is in the reports, not the code:** the 8.5.10 "pre-binding window closed" claim overstates CH-43 (the window is open on-chain for funded-unbound units); the 8.5.10 "CH-10 re-gating" claim re-gated defender params, not the policy's own `maxSpendPerTx`; the 8.5.11 adoption doc's "re-setting [the fee ceiling] after a base-fee breach is an owner action" is false in place for live units (F-12-01); the acceptance doc's "settled spend never moves `SHORT_obs`" is false (F12-S1-1); the adoption doc's `E_p ≡ D0_p + N_p − X_p` is tautological because `D0_p` is dead (F-12-02).

### 2.7 Thin margins — explicit review (required)

| Margin | Measured (coordinator) | Assessment |
|---|---|---|
| **Validation headroom: 0.89%** | M2 297,329 vs 300,000 floor (headroom 2,671 gas), deterministic across 4 tests. **Method A on the same tree reads 300,710 — the floor is BREACHED by 710 gas.** | **FLAG — critically thin AND methodology-dependent.** The pass depends entirely on J27/M2. The M2 justification is documented and coherent (Method A pays ~4,500 gas of struct encoding/decoding the EntryPoint never pays; the validate frame is byte-identical at 291,752), and the coordinator reproduced both numbers independently — so M2 is not a fabrication. But a 0.89% margin means any future validation-path addition re-opens the floor, and if M2 is ever rejected the 4 worst-case tests go red under Method A. VAL-FLOOR stays CONDITIONAL. |
| **EIP-170 size margin: 86 B** | Paymaster 24,490 B vs 24,576 B limit (re-measured). Library 20,467 B. | **FLAG — thin.** Any future paymaster growth re-opens F-858-1. The size test (4/4) is the guard. Atlantic enforcement of EIP-170 remains UNVERIFIED. |
| **PostOp headroom: 3.62%** | opReverted 626,456 vs 650,000 floor (headroom 23,544 gas). Other worst cases: tripwire 604,306; valid path 596,858; settle-revert 516,755. | **FLAG — thin, and understated against adversarial pointers.** The 626,456 figure was measured against **honest** pointers only. CH-48 (uncapped postOp external calls) means a compromised/gas-burning pointer can inflate every postOp up to the prefund — the floor has never been measured against adversarial pointers. POSTOP-FLOOR stays CONDITIONAL, and the CH-48 fix must include a re-measurement against adversarial pointers. |
| 700k floor retained | 626,456 vs 700,000 = 10.5% headroom | Holds. G-7 stands. |

## 3. Consolidated new findings (Closer 12)

Severity reflects the finding itself; "OPEN" means the residual is unclosed at HEAD `92c4612`.

| ID | Severity | Finding | Status |
|---|---|---|---|
| **C12-01** (F-12-01) | **Medium** | D-6 fee ceiling is NOT resettable on a live funded unit. `setFeeCeiling` is frozen by `_requirePointersNotFrozen` once bound+funded, and the deposit can never reach 0 (withdrawal/spending floored at `E_p − R − H`), so a too-low ceiling is a permanent funding/rebaseline halt; recovery is abandon-the-unit. The adoption doc's "re-setting after a base-fee breach is an owner action" is false in place. Fail-closed direction is safe; the doc overstates recovery and the deploy procedure should treat the initial value as irreversible. | **OPEN** (record + procedure correction, not a code hole) |
| **C12-02** (F12-S1-1) | **Low** | Acceptance doc §1 premise false for settled spend: `_reconstructSettledCharge` systematically under-records (measured +1,030 gas/op steady state, +2,722 first op — all 5 measured errors positive). A busy unit self-trips the upper halt (`SHORT_obs > H_halt`) by volume alone after ~58k ops @ 1 gwei / ~5.8k @ 10 gwei / ~580 @ 100 gwei. Liveness issue, recoverable via paused rebaseline, detector reports it — but the doc premise is wrong, no drift budget or ops-to-halt horizon is stated in the monitoring schedule, and no cumulative bound over an unbounded op count is proven. | **OPEN** (record correction + drift budget; long-run drift test or explicit acceptance of drift-halt as an operational event) |
| **C12-03** (CH-48) | **Low** | **NEW CHANNEL.** PostOp gas inflation via uncapped external calls: `settlePostOpLedgers` calls `spendFromStream` / `registry.recordSpend` / `reservation.settle` / defender `recordSpend`/`recordAttempt`/`recordFailure` with no `{gas:}` stipend (lib :791/:859/:910/:933/:938/:961). A compromised pointer inflates every postOp up to the prefund, charged to the deposit. Distinct from CH-46 (validation-floor availability vs postOp value drain). The 626,456 postOp measurement covers honest pointers only. | **OPEN** |
| **C12-04** (CH-43) | **Medium** | Pre-binding pointer choice NOT closed on-chain (8.5.10 claim overstated). Constructor code checks + `PolicyBindingBroken` guard ship, but the funded-unbound re-point window stays open: the freeze returns early when `boundPolicyId == 0` and the setters impose no code check; `setReservation` accepts any address (incl. EOA) with no code check. `VerifyWiring` exists but is invoked by no deploy script and is absent from the deployment runbook (it IS cited in the redeploy runbook §5 — nuance, §2.2). Consequence is permanent (abandon unit). | **PARTIAL** (was claimed CLOSED) |
| **C12-05** (CH-10) | **Medium** | 8.5.10 "CH-10 re-gating" claim is **MISCLASSIFIED**. The latch re-gates *defender* params, not the policy's own `maxSpendPerTx`. `SponsorshipPolicy.validate()` has no `maxSpendPerTx` check; neither `setPolicyAllowed` nor `activatePolicy` checks it. A pre-funded/bootstrap unit can bind and activate a zero-cap policy ungated; check 8 is then skipped (`maxSpendPerTx == 0` → unlimited) and a single op can consume a large share of the deposit, bounded only by prefund/deposit/float. | **OPEN residual** (was claimed fixed) |
| **C12-06** (F-12-02) | **Low** (proof integrity) | `D0_p` (`fundingSnapshot`) is dead/stale: written only by `fundPolicy`, never read by any gate; `rebaselineDeposit` never updates it (contradicting 8.5.6 §3); the legacy funding path never sets it (whole suite runs with it at 0); `fundPolicy` sets it to live `D_after`, which includes any unattributed direct deposit. The spec-form identity `E_p ≡ D0_p + N_p − X_p` holds only by definitional fiat of `N_p` — tautological, not executable. **The D-3 re-derivation (D-1, GATE-HOT, D-13 bound) cannot reuse these variables as written.** | **NOT PROVEN** (spec form); code form PROVEN |
| F12-S1-2 | Low | R-23 "loses money" is fee-conditional, not absolute: profitable iff `opFee / txPrice > txGas / victimGas ≈ 1.3506` (victim priority fee > ~35% of base fee while the bundler's tx is at near-base fee, or a bundler that is also the block builder). Risk rating unchanged; the claim needs the threshold. | Record precision |
| F12-S1-3 | Informational | Reservation-layer read failure (catch→0) can inflate the drain allowance by up to `R_true`; locked surplus stays unreachable. Pre-existing LOW-7 residual. | Noted |
| F12-S1-4 | Informational | Detector is point-in-time (already documented; tripwire mitigates). | Noted |
| F-12-03 | Low | δ / `H_halt` / `H` and the `E_p` formula exist in 2–3 independent copies with no compile-time linkage (values verified identical today; a future one-sided edit silently diverges check 2b vs rebaseline vs check 10c). | Drift risk |
| F-12-04 | Low | B-1:1 enforced by registry + allowlist, not by the deploy procedure; rebind escape hatch via registry re-point (`PolicyRebound`). Same fact as the CH-38 residual. | CONDITIONAL enforcement |
| F-12-05/06 | Informational | `setFeeCeiling(0)` allowed on unfunded units; singleton deploy path never sets a ceiling; minor adoption-doc line-ref drift. | Doc hygiene |

## 4. What Closer 12 confirms (stands)

- **Full suite 769/0/2, SDK 142/142, sizes, and both gas floors re-measured independently** — all claimed numbers reproduce exactly (§2.1).
- **Ledger headline reproduces exactly** under an independent recount (§2.3): 160 ids, P58/C49/NP14/R17/S13/D9.
- **F-S1-1 option (a) acceptance is mechanically correctly bounded** (S1, verified by coordinator §2.2): brick condition, detector thresholds, drain gate, and runbook 1:1 binding all match the code. The brick remains possible by construction; the acceptance is a monitored residual, not a fix.
- **D-3 code identity is PROVEN** across all 15 transitions (S2); check 2b / rebaseline / withdrawal gate are mutually consistent; D-4 B-1:1 is enforced (registry + allowlist); D-6 is fail-closed on unset.
- **8.5.10 fixes for CH-42, CH-44, CH-45, CH-29, CH-34, CH-46 (validation leg) are real**, code-verified and test-backed (S3). 11 of the 14 Gate D items are confirmed fixed/closed as claimed.
- **CH-37 (1:1 paymaster↔policy) is CLOSED by code**, stronger than Gate D recorded — enforced on-chain at `createPolicy` (`PaymasterAlreadyBound`), not only by procedure (S3).

## 5. What must happen before Closer 12 can pass (coordinator's list)

1. **CH-48** — cap the postOp settlement calls with stipends (CH-46 pattern) and re-measure the 650k postOp floor against adversarial (gas-burning) pointers.
2. **CH-43** — enforce the wiring attestation: invoke `VerifyWiring.verify()` inside the deploy scripts before funding/binding (or gate first funding/binding on it); add a code check to `setReservation` and the pre-binding setters; close or explicitly restate the funded-unbound re-point window. Name `VerifyWiring` as a REQUIRED step in the deployment runbook.
3. **CH-10** — reject `maxSpendPerTx == 0` in `SponsorshipPolicy.validate()`, or re-run the funding gate at binding/activation, so a pre-funded unit cannot bind a zero-cap policy ungated.
4. **F-12-01 (C12-01)** — correct the adoption doc: the fee ceiling is effectively immutable after first funding; the deploy procedure must treat the initial value as irreversible (and pick it from live Atlantic base fee + safety multiple).
5. **F12-S1-1 (C12-02)** — correct acceptance doc §1 (settled spend drifts `SHORT_obs` positive ~1–3k gas/op); state the ops-to-halt budget as a function of fee in the monitoring schedule; add a long-run drift test (50+ ops) asserting the cumulative trajectory, or explicitly accept drift-halt as an operational event handled by monitor + rebaseline.
6. **F-12-02 (C12-06)** — correct the D-3 record: `D0_p` is dead; the spec-form identity is not executable. **Re-derive D-1, GATE-HOT, and the D-13 bound from the single code-form `E_p`** — this was explicitly closer 12's job and was not attempted.
7. **B2-9r** — a second consecutive independent re-enumeration finding **zero** new channels **and zero** downgraded closure claims. This pass is the first of the two; it found CH-48 and two downgrades, so the count restarts.
8. **F-S1-1 decision provenance** — obtain an **explicit** owner decision between option (a) and option (b). The current resolution is a default taken under the general directive "Sob pass kor", not an explicit choice. Closer 12 should not certify a HIGH finding closed on a default.
9. **R-23** — still OPEN (Critical, no on-chain fix). Either close it or obtain an **explicit** owner acceptance of R-23 as a bounded residual (charge path only, `H_halt + one max charge` bound, insider-role only, loss-making at equal fees with the >35% fee-asymmetry threshold recorded) — a Critical OPEN item cannot sit under a PASS without that acceptance.
10. **CH-47 / CH-38 residuals** — record explicitly that the library codehash pin is procedure-enforced (hand-rolled deploys bypass it except for the probe) and that defender↔policy 1:1 is procedure-only; or enforce both on-chain.

**Do NOT begin Phase 8.5.13 or modify implementation in this phase.** The fixes above are the next phase's work, not this audit's.

## 6. Files written by this audit (coordinator)

- `PHASE_8_5_12_S1_REPORT.md` (Sergeant 1), `PHASE_8_5_12_S2_REPORT.md` (Sergeant 2), `PHASE_8_5_12_S3_REPORT.md` (Sergeant 3) — written by the sergeants, not modified by the coordinator.
- `PHASE_8_5_12_COORDINATOR_REPORT.md` (this file).
- `PHASE_8_5_12_PROOF_LEDGER.md` — ledger verification + new rows + channel record.
- `PHASE_8_5_12_REGRESSION_RESULTS.md` — all test executions (coordinator + sergeants).
- `PHASE_8_5_12_FINAL_VERDICT.md` — the verdict (see below).

## 7. Verdict (summary — full reasoning in `PHASE_8_5_12_FINAL_VERDICT.md`)

**CLOSER 12: FAIL.**

B2-9r is NOT PROVEN (new channel CH-48 found — the fourth consecutive phase in which a fresh enumeration finds something missed before). The D-3 re-derivation is NOT PROVEN (not attempted). New OPEN findings: CH-48, C12-01 (Medium), C12-04 (CH-43 partial, Medium), C12-05 (CH-10 residual, Medium). F-S1-1 rests on a default, not an explicit owner choice. R-23 remains OPEN (Critical). The validation-floor pass depends entirely on J27/M2 (Method A breaches by 710 gas) with 0.89% headroom.

**A FAIL here does not authorise deployment or submission, and a PASS would not have either.** The project verdict stays FAIL until a future closer passes.
