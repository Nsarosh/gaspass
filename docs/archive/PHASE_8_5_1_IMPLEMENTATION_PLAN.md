# Phase 8.5.1 — Implementation Plan (DESIGN ONLY — no implementation in this phase)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** Design analysis only. This plan is a *proposal* for the implementation pass. No contract was modified, no test was written or run, no transaction was broadcast, no PHRS was spent, no private key was used. All line references verified against HEAD `3dc597a`.
- **Finding being closed:** 8.5.1-MED-1 (per-policy escrow missing). **User order 2026-12-07:** MED-1 MUST be fixed before the final submission. **Do NOT implement anything in this phase — the user must give explicit approval of the design first.**
- **Design basis:** `PHASE_8_5_1_ESCROW_DESIGN.md` (Option A-P, paymaster-local escrow ledger; invariants (a)–(h); decisions D-1–D-6), `PHASE_8_5_1_OPTIONS_COMPARISON.md` (A/B/C ranking; A recommended general fix, B fallback for small policy counts), `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` (fail-closed backstop R1–R8 + monitor liveness), `PHASE_8_5_1_OPEN_BLOCKERS.md` (all blockers).
- **Baseline (re-confirmed from the re-audit, not re-measured in this pass):** forge 601 passed / 0 failed / 2 skipped (34 suites); SDK vitest 142/142; dashboard typecheck + build clean, rejections 7/7, optimizer 19/19. Binding postOp worst case `opReverted` = **590,104 gas** vs floor 650,000 → headroom **59,896 gas = 9.21% floor-relative**.
- **Correction carried through this plan (verified by Sergeants 1 and 3):** the task brief's claim that a 700,000 floor "would restore ~18.6% floor-relative headroom" is **wrong**. 18.6% is the *measured-relative* figure; floor-relative at 700k is **15.70%** (109,896/700,000). The 650k floor gives **9.21% floor-relative**, **not** 10.1%, and does **not** clear the project's own ≥10% bar. The canonical convention is floor-relative `(floor − measured) / floor`. See §5b for the full correction list.

## 0. Decision gates before implementation starts (user / coordinator)

| # | Gate | Options | Recommendation | If undecided |
|---|---|---|---|---|
| G-1 | **Option A vs B** | A (general fix, single paymaster + escrow ledger) vs B (one paymaster per policy) | **A** for more than a handful of policies; **B** for a small number of high-value policies | Default to A; record the policy-count forecast in the implementation plan before writing code |
| G-2 | **700k floor** | Raise to 700,000 as part of the MED-1 fix pass, OR keep 650,000 and formally retire/lower the ≥10% bar with a recorded decision | **Raise to 700k with the MED-1 fix pass** — 650k fails the project's own bar under the corrected convention, and postOp will almost certainly grow again when escrow accounting lands (the +19,387 growth this pass came from exactly that kind of bookkeeping); 700k buys ~5.5 increments of ~20k growth vs ~3.0 at 650k | Do **not** keep 650k while claiming the bar is cleared — that is the NEW-LOW-1 defect restated |
| G-3 | **Escrow location** | Paymaster-local ledger (A-P) vs standalone escrow contract | **Paymaster-local (A-P)** — cheaper gas (~10k vs ~25–40k postOp), no new deployment surface, structural separation from `updatePolicy` | Standalone variant needs the debit re-analysed as a cross-contract call before implementation |
| G-4 | **D-1 mandatory reservation** | Required for escrowed policies vs optional (accept the (N−1)·maxSpendPerTx race) | **Required** — without it, invariant (e) holds only up to the race bound and MED-1 is not closed exactly | If accepted as a bound instead, downgrade invariant (e)'s exact form in the verdict and record the accepted residual explicitly |
| G-5 | **Paymaster-change escrow handling** | Contract-side check (revert paymaster change while old paymaster reports outstanding escrow) vs procedural runbook gate | **Contract-side check** | Procedural gate alone leaves escrow stranded on the old paymaster (availability loss, must be a known, alerted state) |
| G-6 | **Monitor heartbeat (Tier 2)** | Add `lastEvaluateAndTripAt` + `evaluateAndTripCount` + `MonitorHeartbeat` event to the defender vs Tier 1 only (tx scanning) | **Tier 2** (small change, robust liveness proof from one storage slot) | Tier 1 works without it but is weaker (history scanning, reorg sensitivity) |
| G-7 | **C+ per-policy defender cap** | Add as a complement alongside A/B vs skip | **Evaluate in the implementation phase** — cheap, admin-set, sponsor-unloosenable; a complement, never a substitute for escrow | Do not present C+ as escrow |

**Stop rule:** implementation does not start until G-1 and G-2 are decided (they change the code that gets written). G-3–G-7 have recommendations above and can be confirmed at implementation start.

## 1. Implementation phases (proposed order)

### Phase I — Contract: escrow ledger + validation check + postOp debit (Option A-P)

| # | Work item | File(s) | Exact change | Verification |
|---|---|---|---|---|
| I-1 | Escrow state + `fundPolicy` / `creditEscrowFromFloat` / `withdrawEscrow` / `_debitEscrow` + errors + events | `contracts/GasPassPaymaster.sol` (state §~540–560, new functions) | Per `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2: `escrowFunded` / `escrowSpent` / `escrowWithdrawn` (monotonic), `totalEscrowOutstanding`, `escrowBalance`, `escrowAvailable`, `fundPolicy` (payable, atomic), `creditEscrowFromFloat` (owner-only), `withdrawEscrow` (sponsor-or-admin, gated by unreserved balance), `_debitEscrow` (reverting, postOp only), errors `InsufficientEscrow` / `EscrowWithdrawExceedsAvailable` / `NotSponsorOrAdminForPolicy` / `WithdrawExceedsUnencumberedDeposit`, events `EscrowFunded` / `EscrowWithdrawn` / `EscrowDebited` | `forge build` exit 0; new unit tests in Phase II |
| I-2 | Deposit-withdrawal gate | `contracts/GasPassPaymaster.sol:974` (`withdrawFromEntryPoint`) | Add gate `amount ≤ entryPoint.balanceOf(paymaster) − totalEscrowOutstanding`, else revert `WithdrawExceedsUnencumberedDeposit` | Test `test_escrow_depositWithdrawCannotUndercutReservations` (§3(f)) |
| I-3 | Validation escrow check (check 9b) | `contracts/GasPassPaymaster.sol:1604` (`_checkSpending`) | After the budget check: `if (worstCaseCost > escrowAvailable(policyId, userOpHash)) revert InsufficientEscrow(worstCaseCost, escrowAvailable)` | Tests §3(b), §3(c) |
| I-4 | PostOp mandatory escrow debit | `contracts/GasPassPaymaster.sol:1824` (`postOp`) | After `_debitStream` (`:2017`), before `registry.recordSpend` (`:1867`): `_debitEscrow(ctx.policyId, settledCost)` — reverting, never try/catch | Tests §3(g); gas measurement gate G-8 (§2) |
| I-5 | Advisory mirrors | `contracts/GasPassPaymaster.sol:1141` (`evaluateSponsorship`, `isLive`) | Return `eligible=false` when `escrowAvailable < worstCaseCost` | SDK/dashboard tests (Phase IV) |
| I-6 | Reservation escrow conjunct | `contracts/SponsorshipReservation.sol:490` (`reserve()`) | Add escrow conjunct alongside `_checkBudgetAndDaily`: `amount ≤ escrowAvailable(policyId)` at reserve time (new error `InsufficientEscrowForReservation`); failed/unreadable escrow read reverts fail-closed | Tests §3(e) |
| I-7 | D-1 enforcement | `contracts/GasPassPaymaster.sol` (`fundPolicy`, `setPolicyAllowed`) | `fundPolicy` reverts unless `policy.requiresReservation == true`; `setPolicyAllowed` reverts allowlisting a policy whose escrow is funded but `requiresReservation == false` | Test: fund a non-reservation policy → revert; allowlist funded non-reservation policy → revert |
| I-8 | Paymaster-change guard (G-5, if contract-side chosen) | `contracts/GasPassRegistry.sol:417` (`updatePolicy`) + new paymaster view `escrowOutstanding(policyId)` | Revert a paymaster change while the old paymaster reports outstanding escrow | Test `test_escrow_paymasterChangeStrandsEscrow` (§3(d)) |
| I-9 | Heartbeat slot + event (G-6, if Tier 2 chosen) | `contracts/SelfDefendingController.sol` (`evaluateAndTrip`, `:565`) | Add `lastEvaluateAndTripAt`, `evaluateAndTripCount`, `MonitorHeartbeat` event, updated on every call including no-trip returns | Test: call twice without trip → `evaluateAndTripCount == 2`, `lastEvaluateAndTripAt` advanced |

**Gate G-8 (measured, not assumed):** measure the escrow debit on the GasProfilesPhase84 worst path (entitlement + stream split + reservation settle + defender reporting + `opReverted`). If the combined worst fits 650k → proceed. If it fits only 700k → raise the floor with the full coordinated change (§5b-b3, 19-point list) and re-verify. If it fits neither → **STOP, return to Option B** (do not weaken the floor, do not make the debit best-effort, do not ship A with a known breach).

### Phase II — Contract tests: escrow regression + invariant suites

New test file `tests/regression/PolicyEscrow.t.sol` (zero escrow tests exist today; harness: real canonical EntryPoint v0.7.0 etched bytecode, same fixture as `PolicyAllowlistTest`, so deposit assertions are real charges). Expected suite total after this phase: **602 + new escrow tests** (601 baseline + test 13 from §5a + escrow tests).

| Invariant | Test name | What it proves |
|---|---|---|
| (a) | `test_escrow_policyACannotSpendPolicyBCollateral` | A with 0 escrow reverts `InsufficientEscrow`; B settles; B's escrow debited exactly, A's untouched to the wei; drain A completely, B untouched |
| (b) | `test_escrow_spendCannotExceedFundedCollateral` | Fund exactly `2 × WORST`; two ops succeed, third reverts `InsufficientEscrow`; no third deposit charge |
| (b) boundary | `test_escrow_exactCollateralSpendsOnceMoreIsZero` | Fund `1 × WORST` + 1 wei; one op settles; remainder spendable only by an op whose worst-case fits it |
| (c) | `test_escrow_zeroCapsStillBoundByEscrow` | All caps 0, escrow `1 × WORST`: first op succeeds, second reverts `InsufficientEscrow` (assert the selector, not a cap error) |
| (c) control | `test_escrow_zeroEscrowZeroCapsCannotSpend` | All caps 0, escrow 0: first op reverts `InsufficientEscrow(…, 0)` |
| (d) | `test_escrow_pauseLoosenReactivateCannotExceedEscrow` | Pause → loosen all caps to 0 → reactivate: one op succeeds, second reverts `InsufficientEscrow`; `escrowSpent` equals exactly the first op's settled cost |
| (d) | `test_escrow_updatePolicyCannotCreateEscrow` | `escrowFunded` unchanged across every `updatePolicy` variant (tighten, loosen-while-paused, sponsor change by admin, expiry extension) |
| (d) | `test_escrow_paymasterChangeStrandsEscrow` | Fund on paymaster 1, pause, update paymaster → paymaster 2, reactivate, allowlist on paymaster 2 → op reverts `InsufficientEscrow(…, 0)`; escrow on paymaster 1 fully withdrawable |
| (e) | `test_escrow_concurrentReservedOpsCannotOverspend` | Fund `1 × WORST`; two reservations — second `reserve()` reverts `InsufficientEscrowForReservation` |
| (e) | `test_escrow_concurrentReservedOpsBothFitSettle` | Fund `2 × WORST`; two reservations each `1 × WORST`; both settle via real `handleOps`; total `escrowSpent ≤ 2 × WORST`, `escrowBalance ≥ 0` |
| (e) | `test_escrow_unreservedRaceBoundedByMaxSpendPerTx` | Legacy unreserved path (documented as testing the bound, not the recommended configuration): two ops validated against the same snapshot; second postOp settles within escrow or reverts `InsufficientEscrow` (never negative `escrowBalance`); total deposit charge exceeds escrow by at most `1 × maxSpendPerTx` |
| (f) | `test_escrow_reservedFundsCannotBeWithdrawn` | Fund `2 × WORST`, reserve `1 × WORST`: withdraw 2× reverts, withdraw 1× succeeds, withdraw 1 wei reverts; release → remainder withdrawable |
| (f) | `test_escrow_expiredReservationStillBlocksWithdrawUntilSwept` | Expired reservation still blocks withdrawal; `releaseExpired` → withdrawal succeeds |
| (f) | `test_escrow_depositWithdrawCannotUndercutReservations` | Owner `withdrawFromEntryPoint` leaving `deposit < totalEscrowOutstanding` reverts; withdrawal of exactly the unattributed float succeeds |
| (g) | `test_escrow_opRevertedStillDebitsEscrow` | Target-call-reverting op: `escrowSpent` increased by exactly `settledCost`, `SpendSettled.mode == opReverted`, deposit charged |
| (g) | `test_escrow_postOpRevertIsIdempotent` | Force `_debitEscrow` revert on first attempt (legacy unreserved path): first `postOp` reverts (`PostOpReverted`), retry reverts identically, `escrowSpent` unchanged, `settled[userOpHash] == false`, deposit charged once |
| (g) | `test_escrow_revertedSettlementKeepsReservationLocked` | Mandatory-reservation policy; force postOp revert: reservation stays Pending/Reserved, `reservedByPolicy` unchanged; `releaseExpired` after warp → Released, funds withdrawable |
| (h) | `test_escrow_revocationPreservesInflightSettlement` | Reserve + validate, `revokePolicy`, execute via real `handleOps` → settles; `escrowSpent == settledCost`, `SpendSettledAfterRevoke` emitted (`"policy inactive"`), reservation Settled |
| (h) | `test_escrow_noNewReservationAfterRevocation` | After revocation, `reserve()` reverts `PolicyNotActive`; fresh op validation reverts `PolicyNotActive` |
| (h) | `test_escrow_revokedPolicyEscrowWithdrawableExceptReserved` | After revocation with one live in-flight reservation: unreserved part withdrawable, reserved part reverts; after in-flight op settles, remainder withdrawable in full |

New invariant suite `tests/invariants/PolicyEscrowInvariants.t.sol` (proposed) asserting at every block boundary: I-E1 (per-policy solvency), I-E2 (deposit covers escrow), I-E3 (settlement exactness), I-E4 (reservation conservation), I-E5 (no cross-policy flow) — see `PHASE_8_5_1_ESCROW_DESIGN.md` §4.

**Fail-on-old-code requirement:** every new escrow test must fail on the pre-fix code (no escrow → `InsufficientEscrow` never fires, or the invariant is unenforced). Record the fail-on-old-code run in the implementation report, as was done for the 8.5.1 fix pass (12/19).

**Adversarial re-run:** re-run `tests/attacks/AttackArena.t.sol` and `tests/attacks/RemediationAdversarial.t.sol` (17/17 baseline) plus a new escrow-focused adversarial round (drain loop, concurrent overshoot, withdrawal race, paymaster re-point, sponsor-change) — the escrow debit must not break the double-revert / unrecorded-spend invariants.

### Phase III — Scripts: fail-closed backstop + migration

| # | Work item | File(s) | Exact change | Verification |
|---|---|---|---|---|
| III-1 | Backstop rules R1–R8 in Configure | `scripts/ConfigureGasPass.s.sol` (`_defenderSettings`, `_preChecks`, `_postChecks`) | Per `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §1: replace warn-and-continue with reverts; new errors `DefenderBackstopMissing` / `DefenderBackstopInvalid`; "funded deployment" definition (§1.1); window bound `60 ≤ window ≤ 86400`; cap `0 < cap ≤ depositKnown`; threshold `0 < threshold ≤ cap/window`; post-checks assert stored triple + `getSpendRate(window)` succeeds | Forge-script dry runs: `test_backstop_scriptRejectsCapAboveDeposit`, `test_backstop_scriptRejectsLooseThreshold`, missing-cap/threshold/window → revert (see §1.2 of the backstop design) |
| III-2 | Backstop gate in FundPaymaster | `scripts/FundPaymaster.s.sol` | Before broadcast, read the defender and revert `DefenderBackstopMissing` unless `globalSpendCap > 0 && spendRateThreshold > 0 && 60 ≤ spendRateWindow ≤ 86400` (and `globalSpendCap ≤ depositAfter` in post-checks) | Dry run: fund with backstop down → revert before broadcast |
| III-3 | Backstop gate in allowlist step | `scripts/ConfigureGasPass.s.sol` (`_policyStep`) | Before `paymaster.setPolicyAllowed(policyId, true)`, apply the same on-chain backstop check; revert if the backstop is not active | Dry run: allowlist with backstop down → revert |
| III-4 | Backstop assertions in VerifyDeployment | `scripts/VerifyDeployment.s.sol` | Assert cap/threshold/window non-zero, window in range, `getSpendRate(window)` succeeds; assert I-E2 (`totalEscrowOutstanding ≤ balanceOf(paymaster)`) | Anvil rehearsal (see §4) |
| III-5 | Backstop derivation tests | `tests/regression/PolicyAllowlist.t.sol` (new tests) | `test_backstop_derivedValuesTripOnFullDepositDrainInOneWindow`, `test_backstop_slowDrainBoundedByCapNotRate` (see backstop design §2) | `forge test` — both pass |
| III-6 | Migration runbook: redeploy + re-fund + re-allowlist | `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` (new section) | Old paymaster paused first; new paymaster deployed + wired; deposit withdrawn from old, re-deposited to new; per-policy escrow funded; policies re-allowlisted (default DENY); streams re-linked; legacy-flag flip plan unchanged (§8.2) | Anvil rehearsal (§4) |
| III-7 | Monitor setup (Tier 1 first, Tier 2 with I-9) | Runbook + ops docs | Monitor cron every 300 s (max 600 s) calling `evaluateAndTrip()` from a funded monitor wallet; independent checker process (separate host/channel) reading `lastEvaluateAndTripAt` (Tier 2) or scanning heartbeat txs (Tier 1); WARN > 600 s staleness, PAGE > 3600 s; on PAGE, on-call must within 1 hour restore the monitor or manually halt (`pauseAll()` / `tripCircuitBreaker("monitor stale")`) | Manual drill: stop the monitor, confirm PAGE fires, confirm manual halt works |

### Phase IV — SDK + dashboard

| # | Work item | File(s) | Exact change | Verification |
|---|---|---|---|---|
| IV-1 | Escrow client | `sdk/src/` (new `escrow.ts` or extend `client.ts`) | `fund` / `withdraw` / `balance` / `free` reads; config gains escrow surface (under A-P the escrow *is* the paymaster, so this is a balance/free read surface + fund/withdraw writers); `userOp` flow checks escrow before submit (or surfaces `InsufficientEscrow`); `errors.ts` gains the new revert; ABI regen (paymaster gains `fundPolicy`, `withdrawEscrow`, `escrowBalance`, `InsufficientEscrow`); `reservation.ts` gains the escrow check in `reserve()`; `status.ts`/`inspection.ts` gain escrow balance reads | `cd sdk && npx vitest run` (142 + new tests, 0 failed); `npx tsc -p tsconfig.json --noEmit` exit 0 |
| IV-2 | Dashboard escrow UI | `app/src/` | Escrow balance + fund/withdraw UI per policy + "unfunded" state (distinct from "inactive"); deposit-vs-escrow reconciliation view (I-E2); backstop status (cap/threshold/window, heartbeat staleness) in SecurityCenter | `cd app && npm run typecheck && npm run build` exit 0 |
| IV-3 | Stake helper + dashboard visibility (NEW-INFO-4, §5f) | `sdk/src/client.ts`, `app/src/adapters/liveAdapter.ts`, `app/src/screens/SecurityCenter.tsx` | SDK `getDepositInfo()` + `verifyStake()` (read-only; no `addStake` write helper in this pass); dashboard "Paymaster stake" Card | SDK vitest (142 + new); dashboard typecheck + build |
| IV-4 | Rejection reconciliation (NEW-INFO-1, §5c) | `app/src/rejections-reconciliation.ts:26`, `app/src/rejections.test.ts` | Add `'PolicyNotAllowlisted'` to `POLICY_INACTIVE` + test | `npm run test:rejections` → 8/8 |

### Phase V — Docs + runbook + reports

| # | Work item | File(s) | Exact change |
|---|---|---|---|
| V-1 | Headroom convention correction (NEW-LOW-1, §5b) | `contracts/GasPassPaymaster.sol:456`, `docs/GAS_REPORT.md`, `PHASE_8_5_1_FIX_REPORT.md` (§2 errata note), `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md`, `sdk/src/config.ts:68–73`, `PHASE_8_5_REAUDIT_TEST_RESULTS.md:65` | Floor-relative figures throughout (9.21% / 13.80% / 12.93% / 26.54% / 15.70%); see §5b table for exact replacements |
| V-2 | Commit-hash correction (NEW-INFO-2, §5d) | `PHASE_8_5_1_FIX_REPORT.md:197` only | `2a424dc` → `7305845` |
| V-3 | Pinned-reservation carve-out (NEW-INFO-3, §5e) | `PHASE_8_5_1_FIX_REPORT.md:116` (LOW-3 row) | Append the carve-out sentence (verbatim in §5e) |
| V-4 | Multisig/timelock owner guidance (INFO-1, §5g) | `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` (new §8.8) | Exact text in §5g |
| V-5 | Stale line references (NEW-2, §5h) | `sdk/src/config.ts`, `sdk/src/userOp.ts`, `sdk/src/errors.ts`, `sdk/src/inspection.ts`, `sdk/src/status.ts`, `app/src/rejections.test.ts`, `PHASE_8_6_OPEN_BLOCKERS.md` (B-LEGACY), `PHASE_8_5_1_FIX_REPORT.md` | H-1–H-12 corrections (see §5h table) |
| V-6 | Implementation report + re-audit request | New `PHASE_8_5_1_IMPLEMENTATION_REPORT.md` + `PHASE_8_5_1_TEST_RESULTS.md` | Record: what changed, fail-on-old-code runs, full regression counts, gas measurements (incl. the G-8 measurement), open follow-ups; then request a fresh independent re-audit (same pattern as Phase 8.5 re-audit) before any deployment |

## 2. Verification commands (implementation pass)

| Check | Command | Expected |
|---|---|---|
| Foundry build | `export PATH="$HOME/.foundry/bin:$PATH" && forge build` | exit 0 |
| Gas suite (+ test 13, §5a) | `forge test --match-contract GasProfilesPhase84Test -vv` | 14/14, exit 0; test-13 log ≈ 489,646 (confirm, do not hard-code) |
| Full Foundry suite | `forge test --fuzz-runs 1000` | 602 + new escrow tests passed / 0 failed / 2 skipped, 34 suites, exit 0 |
| Invariant suite | `forge test --match-contract PolicyEscrowInvariants` | I-E1–I-E5 hold (fuzz runs per suite config) |
| Adversarial | `forge test --match-contract RemediationAdversarial` | 17/17 + new escrow adversarial tests, exit 0 |
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| SDK tests | `cd sdk && npx vitest run` | 142 + new escrow/stake tests, 0 failed |
| Dashboard rejections | `cd app && npm run test:rejections` | 8/8, exit 0 |
| Dashboard typecheck + build | `cd app && npm run typecheck && npm run build` | exit 0 (pre-existing chunk-size warning only) |
| Dashboard optimizer | `cd app && npm run test:optimizer` | 19/19 |
| Stale-ref sweep | repo-wide grep per §5h | no live hits for the corrected refs |
| Commit-hash check | `grep -rn "2a424dc" --exclude-dir=.git .` | only the two re-audit citations remain |

## 3. Anvil rehearsal (before any testnet step)

The deployment procedure (Phase III) must be rehearsed on anvil with the real contracts + real canonical EntryPoint before any live step — same pattern as Phase 8.1 (anvil rehearsal passed, 2 real bugs found+fixed). Rehearsal must cover: deploy (single paymaster + escrow wiring) → configure (backstop rules R1–R8 enforced, incl. a negative rehearsal where a missing cap reverts) → fund (backstop gate in FundPaymaster) → allowlist (backstop gate in `_policyStep`) → verify (backstop assertions + I-E2) → a sponsored UserOp through the escrowed paymaster (fund escrow → reserve → validate → settle → assert `escrowSpent == settledCost`) → a drain-loop attempt (sequential ops stop exactly at the escrow) → migration rehearsal (old paymaster paused → new paymaster → re-fund → re-allowlist → streams re-linked). Record the rehearsal in the implementation report.

## 4. Stop conditions (unchanged from every prior phase)

- No deployment, no broadcast, no mainnet, no keys, no PHRS spend in the implementation phase (local + anvil only) unless the user explicitly approves a testnet step with a testnet-only wallet.
- If test 13 (§5a) fails on its floor assertion, that is a real finding (postOp grew past the floor), not a test bug — do not weaken the assertion.
- If the G-8 gas measurement shows the escrow debit does not fit 650k even after the 700k raise, **STOP and return to Option B** — do not weaken the floor, do not make the debit best-effort, do not ship A with a known breach.
- If any invariant test in Phase II fails on the new code, the design is wrong, not the test — stop and return to this design document before proceeding.
- Never lower a gas floor (raise only). Never weaken an existing security control to fit the escrow.
- Do not claim the fix is verified until a fresh independent re-audit (same pattern as Phase 8.5) re-proves MED-1 closed.

## 5. Step 5 — Gas and regression cleanup proposals (exact fixes)

All line numbers below were verified against the live files at HEAD `3dc597a`, not copied from earlier reports. Each item states the exact file, line, change, and verification. If an item cannot be pinned down exactly, that is stated explicitly — nothing here is guessed.

### 5a. 8.5.1-NEW-1: combined settle-revert + opReverted gas test (new test 13)

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §8.5.1-NEW-1. Test 12 (`tests/gas/GasProfilesPhase84.t.sol:326`, `test_p84_postOp_worstCase_settleRevert`) measures settle-revert only in `opSucceeded` mode; the `opReverted` failure-feed path (+29,779 gas between tests 9/10) was never combined with a settle-revert. A disposable-copy probe measured the combined variant at **489,646 gas**.

**Verified in source:** Test 11 is at `:288` (`test_p84_postOp_worstCase_revokeTripwire_opReverted`), test 12 at `:326`. Test 12 ends at the file end (last test function; contract closing brace follows it). `postOp` event order, read from `contracts/GasPassPaymaster.sol:1824–2010`: the reservation-settle block (~:1908–1927, emits `ReservationSettleFailed`) runs **before** the defender block (failure feed, `opReverted` only) and **before** `_detectRevocation` (`:1986`, emits `SpendSettledAfterRevoke`); `_emitSpendSettled` is last. Therefore in the combined test the two `expectEmit` calls must be in the order **ReservationSettleFailed first, SpendSettledAfterRevoke second** — the reverse order would fail. The tripwire does not skip settlement (test 11 proves spend is recorded in full after revoke) and the release does not affect `_detectRevocation`; the two perturbations are independent, so both events fire on the combined path. `_measurePostOp(bytes, uint256, PostOpMode)` is at `tests/gas/GasProfilesPhase84.t.sol:92` (gasleft-delta around a pranked EntryPoint call, fee 1 gwei).

**Exact proposed addition** — insert after test 12's closing brace (end of `tests/gas/GasProfilesPhase84.t.sol`, before the contract's closing brace), as new test 13:

```solidity
    // (13) worst-case postOp with the RESERVATION SETTLE REVERTING
    //      AND the REVOKE TRIPWIRE firing, mode opReverted
    //      (8.5.1-NEW-1, previously unmeasured) — same worst-case
    //      setup as (9), but the reservation is RELEASED and the
    //      policy REVOKED between validation and inclusion, and the
    //      target call reverted, so postOp takes the settle-revert
    //      path, the F-DEF-1 failure feed, AND the tripwire together.
    //      The spend is still recorded in full; both loud events
    //      fire (settle failure first, tripwire second — that is
    //      postOp's emission order). Must fit the 650k floor.
    function test_p84_postOp_worstCase_settleRevert_tripwire_opReverted() public {
        bytes32 id = _makeEntitlementPolicy();
        bytes32 sid = _makeStream(id);
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // Phase 8.4: materialise accrual so the split is exercised
        bytes32 h = keccak256("p84-worst-settle-revert-tripwire");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOp(user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas, bytes memory ctx,) = _measureValidate(op, h);
        emit log_named_uint("P84 validate worst-case valid path (settle-revert + tripwire)", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
        reservation.release(h);
        registry.revokePolicy(id);
        vm.expectEmit(true, false, false, false, address(paymaster));
        emit GasPassPaymaster.ReservationSettleFailed(h, "");
        vm.expectEmit(true, true, true, false, address(paymaster));
        emit GasPassPaymaster.SpendSettledAfterRevoke(id, user, h, "policy inactive");
        uint256 pGas = _measurePostOp(ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("P84 postOp worst-case (settle revert + tripwire, opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "worst-case settle-revert + tripwire postOp must fit the 650k floor");
        assertEq(defender.getFailureRate(id, 1), 1, "worst-case reverted op recorded in failure feed");
        assertEq(stream.getStream(sid).spent, 0.01 ether, "stream took its full accrued");
        assertEq(
            registry.getUserSpent(id, user),
            0.04065 ether,
            "base took the remainder + 650k reserve (0.05 + 0.000655 - 0.01)"
        );
        assertEq(
            uint256(reservation.getReservation(h).status),
            uint256(SponsorshipReservation.ReservationStatus.Released),
            "released reservation stays Released"
        );
        assertEq(reservation.reservedFor(id, user), 0, "aggregate freed after release");
    }
```

**Design notes on the proposal (why each line is as written):**
- Setup is test 12's setup verbatim (same `_makeEntitlementPolicy`, `_makeStream`, warp+checkpoint, `WORST`, 2-call batch) so the measurement is comparable with tests 9–12.
- Both perturbations are applied after `_measureValidate`, mirroring test 11 (`registry.revokePolicy(id)`) and test 12 (`reservation.release(h)`).
- The two `expectEmit` calls are in postOp's emission order (settle first, tripwire second). The `SpendSettledAfterRevoke` expectation uses test 11's exact flags `(true, true, true, false)` and reason `"policy inactive"`.
- The accounting assertions are test 12's (stream 0.01 ether, base 0.04065 ether, reservation Released, aggregate freed) plus test 11's failure-feed assertion (`getFailureRate(id, 1) == 1`). The exact `0.04065 ether` assertion subsumes test 11's `assertGt(getUserSpent, 0)`.
- **No exact-gas assertion.** The file's convention is `assertLt` vs the floor only; the log line records the measurement. Expected log value: **489,646 gas** (probe), headroom 160,354 gas = **24.67% floor-relative** (32.75% measured-relative). If the committed-tree run prints a different number, record the actual — do not adjust the test to fit a number.

**Doc updates that go with test 13 (same change, living docs only):**
- `tests/gas/GasProfilesPhase84.t.sol` header comment (`:29–52`): extend the "Paths:" list with `(13) worst-case postOp with the reservation settle reverting + revoke tripwire firing + opReverted (8.5.1-NEW-1, new)` and update the sentence "Tests (11) and (12) below measure those two variants" to include (13).
- `docs/GAS_REPORT.md` §12.5 "Reproduce" paragraph: "(13 tests; per-path logs)" → **"(14 tests; per-path logs)"**, and add the new log name `P84 postOp worst-case (settle revert + tripwire, opReverted)` to the list. Add a row to the §12 table (see §5b for the headroom-convention correction to apply to that row too): `| postOp — worst-case valid path, reservation settle reverting + revoke tripwire firing + opReverted mode | **489,646** (expected; confirm on run) | 650,000 | **PASS — 160,354 (24.7%) headroom** | — (new, §12.5) |`.
- `PHASE_8_5_1_FIX_REPORT.md` §2 is a **historical record** of the fix pass — do NOT rewrite its "(13 tests, all pass)" counts. Record test 13 in the 8.5.1 cleanup report (this phase's report) instead.

**Verification:** `forge test --match-contract GasProfilesPhase84Test -vv` — expect **14/14, exit 0**, with log `P84 postOp worst-case (settle revert + tripwire, opReverted)` printing **489,646** (confirm; see caveat in §5i). Then full suite `forge test --fuzz-runs 1000` — expect **602 passed, 0 failed, 2 skipped** (601 + the new test 13), 34 suites, exit 0. **No contract change.** If test 13 fails on the floor assertion, that is a real finding (postOp grew past the floor), not a test bug — do not weaken the assertion.

### 5b. NEW-LOW-1: headroom convention + the 700,000-floor option

#### b1. Canonical convention

**Adopt floor-relative as canonical: headroom % = (floor − measured) / floor.** State both conventions wherever a percentage is quoted, with floor-relative first. Rationale: the original 4.9% figure (29,283/600,000 = 4.88%) was floor-relative; the 10.1% figure switched convention silently, which is exactly the NEW-LOW-1 defect.

Recomputed percentages (verified with Python in this pass):

| Path | Measured | Floor | Old (measured-relative) | **Correct (floor-relative)** |
|---|---|---|---|---|
| postOp worst valid | 560,325 | 650,000 | 16.0% | **13.80%** |
| postOp worst `opReverted` (binding) | 590,104 | 650,000 | 10.1% (10.15%) | **9.21%** |
| postOp tripwire + `opReverted` | 565,984 | 650,000 | 14.8% | **12.93%** |
| postOp settle-revert | 477,488 | 650,000 | 36.1% | **26.54%** |
| validate worst valid | 263,370 | 300,000 | 13.9% | **12.21%** (table shows 1.14× ratio — ratio is convention-free, leave it) |
| 600k history (540,810 worst) | 540,810 | 600,000 | 10.9% | **9.87%** |
| 700k option | 590,104 | 700,000 | 18.6% | **15.70%** |

Consequence that must be stated plainly: **under the canonical convention the 650,000 floor does NOT clear the ≥10% bar the project set (9.21% < 10%)**. The claim "10.1% clears the ≥10% bar only just" is false under the original convention. This does not reopen HIGH-1 as a code defect (the floor still bounds every measured path), but the project's own bar is not met, which is precisely why the 700k option below must be decided, not deferred silently.

#### b2. Every file quoting the wrong figure (repo-wide grep for `10.1`, `10.15`, `59,896`, `18.6`, `700,000`)

**Correct in place (living docs / code comments):**

| File:line | Current text | Exact replacement |
|---|---|---|
| `contracts/GasPassPaymaster.sol:456` (NatSpec on `POST_OP_GAS_FLOOR`) | `650,000 gives 59,896 gas (10.1%) headroom over the 590,104 binding worst case` | `650,000 gives 59,896 gas (9.21% floor-relative; 10.15% measured-relative) headroom over the 590,104 binding worst case` — and the following sentence "The tripwire (565,984) and settle-revert (477,488) variants were measured in the same pass and sit further under the floor" is fine as-is. Note: this is a comment-only change (no bytecode change), but re-run `forge build` + the gas suite after editing, per repo policy. |
| `docs/GAS_REPORT.md:314` (§12 table, binding row) | `**PASS — 59,896 (10.1%) headroom — the binding postOp worst case (§12.5)**` | `**PASS — 59,896 (9.21% floor-relative) headroom — the binding postOp worst case (§12.5)**` |
| `docs/GAS_REPORT.md:313` (§12 table) | `**PASS — 89,675 (16.0%) headroom**` | `**PASS — 89,675 (13.80% floor-relative) headroom**` |
| `docs/GAS_REPORT.md:315` (§12 table) | `**PASS — 84,016 (14.8%) headroom**` | `**PASS — 84,016 (12.93% floor-relative) headroom**` |
| `docs/GAS_REPORT.md:316` (§12 table) | `**PASS — 172,512 (36.1%) headroom**` | `**PASS — 172,512 (26.54% floor-relative) headroom**` |
| `docs/GAS_REPORT.md:452–453` (§12.5, tripwire bullet) | `Measures **565,984** gas, 84,016 gas (14.8%) under the 650,000 floor.` | `Measures **565,984** gas, 84,016 gas (12.93% floor-relative) under the 650,000 floor.` |
| `docs/GAS_REPORT.md:460–461` (§12.5, settle-revert bullet) | `Measures **477,488** gas, 172,512 gas (36.1%) under the floor.` | `Measures **477,488** gas, 172,512 gas (26.54% floor-relative) under the floor.` |
| `docs/GAS_REPORT.md:472–473` (§12.5, binding paragraph) | `worst case, **590,104** gas — 59,896 gas (**10.1%**) under the 650,000 floor. That clears the ≥10% bar the project itself required in Phase 8.4 (when it rejected 550k for 1.7% headroom), but only just.` | `worst case, **590,104** gas — 59,896 gas (**9.21% floor-relative**; 10.15% measured-relative) under the 650,000 floor. That does **not** clear the ≥10% bar the project itself required in Phase 8.4 (when it rejected 550k for 1.7% headroom) under the floor-relative convention used for the original 4.9% figure.` |
| `docs/GAS_REPORT.md:483–484` (§12.5) | `A 700,000 floor would restore ~18.6% headroom; that decision is the coordinator's, not this pass's (the task specified 650,000).` | `A 700,000 floor would restore ~15.7% floor-relative headroom (18.6% measured-relative); that decision is the coordinator's, not this pass's (the task specified 650,000).` |
| `sdk/src/config.ts:68–73` (floor comment, historical 600k figure) | `600,000 gives 59,190 gas (10.9%) headroom over the 540,810 worst path.` | `600,000 gives 59,190 gas (9.87% floor-relative; 10.9% measured-relative) headroom over the 540,810 worst path.` |
| `PHASE_8_5_1_FIX_REPORT.md:79` (§2 table) | `**59,896 (10.1%)**` (and the same table's `89,675 (16.0%)`, `84,016 (14.8%)`, `172,512 (36.1%)`) | Replace all four with the floor-relative figures (9.21%, 13.80%, 12.93%, 26.54%), and add a dated errata note at the top of §2: *"Errata (2026-12-07, Phase 8.5.1 cleanup): headroom percentages in this section were measured-relative; the canonical convention is floor-relative (NEW-LOW-1). Binding worst case 590,104 vs 650,000 = 9.21% floor-relative, below the ≥10% bar."* |
| `PHASE_8_5_1_FIX_REPORT.md:84` (§2 margin note) | `10.1% clears the ≥10% bar only just. A 700,000 floor would restore ~18.6% headroom.` | `9.21% floor-relative does not clear the ≥10% bar. A 700,000 floor would restore ~15.7% floor-relative headroom (18.6% measured-relative).` |
| `PHASE_8_5_1_FIX_REPORT.md:178` (§7) | `PostOp floor headroom 10.1% (59,896 gas) — thin; 700,000 floor would restore ~18.6%.` | `PostOp floor headroom 9.21% floor-relative (59,896 gas) — thin, below the ≥10% bar; 700,000 floor would restore ~15.7% floor-relative.` |
| `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md:46` | `(650,000 gives 59,896 gas / 10.1% over the 590,104 binding worst case)` | `(650,000 gives 59,896 gas / 9.21% floor-relative over the 590,104 binding worst case)` |
| `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md:51` | `the thin 10.1% margin, and that a 700,000 floor would restore ~18.6% headroom` | `the thin 9.21% floor-relative margin, and that a 700,000 floor would restore ~15.7% floor-relative headroom` |
| `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md:73` | `**59,896 headroom = 10.1%**` | `**59,896 headroom = 9.21% floor-relative**` |
| `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md:77` | `**Margin is thin: 10.1% clears the ≥10% bar only just.**` | `**Margin is thin: 9.21% floor-relative does not clear the ≥10% bar.**` |
| `PHASE_8_5_1_FIX_PASS_SERGEANT_1_REPORT.md:113` | `worst-case headroom is 10.1% — clears the ≥10% bar only just. A 700,000 floor would restore ~18.6% headroom.` | `worst-case headroom is 9.21% floor-relative — below the ≥10% bar. A 700,000 floor would restore ~15.7% floor-relative headroom.` |

**Annotate, do not rewrite (historical audit records — the measurements are accurate, only the judgment/convention needs an errata note):**
- `PHASE_8_5_REAUDIT.md:16` — states both conventions ("10.1% over measured, 9.2% of floor"); measurements correct. Add an errata note to §5.3/NEW-LOW-1: the "passes the bar" judgment is withdrawn under the canonical convention.
- `PHASE_8_5_REAUDIT.md:106` — table states "10.1% over measured / 9.2% of floor"; accurate as written. Leave.
- `PHASE_8_5_REAUDIT.md:113` — "650k passes the ≥10% bar but only just — 59,896 gas = 10.15% over the binding worst case (9.2% of the floor itself)". The numbers are right; the "passes the bar" judgment is convention-dependent. Annotate, don't rewrite: the judgment holds only under the measured-relative convention.
- `PHASE_8_5_REAUDIT_TEST_RESULTS.md:53` — "10.1% over measured / 9.2% of floor"; accurate. Leave.
- `PHASE_8_5_REAUDIT_TEST_RESULTS.md:65` — "59,896 (10.1%) headroom" (unlabeled). Append "(measured-relative; 9.21% floor-relative)" in place — a clarification, not a rewrite of a measurement.
- `PHASE_8_5_REAUDIT_FINDINGS.md:63–64` and `PHASE_8_5_REAUDIT_VERDICT.md:22,36` — already correct (state 9.21% / floor-relative). No change.
- `PHASE_8_5_REAUDIT.md:166` — finding-table row, correct as written. No change.

**Not errors (checked, excluded):** `app/src/adapters/demoAdapter.ts:651` ("10.1 PHRS" — demo velocity-cap fiction, unrelated). `lib/` vendored files excluded. `GAS_REPORT.md` §12.5 line ~424 ("only 29,283 gas (4.9%) under the 600,000 floor") is already floor-relative (4.88%) — correct, leave.

#### b3. The 700,000-floor option — weighing + full constant list if adopted

**Recommendation: raise to 700,000 as part of the MED-1 fix pass, OR keep 650,000 and formally retire/lower the ≥10% bar with a recorded coordinator decision. Do not keep 650,000 while claiming the bar is cleared.** Case for raising: under the corrected convention 650k fails the project's own bar; postOp will almost certainly grow again when escrow accounting lands in `postOp`/`settle` (the +19,387 growth this pass came from exactly that kind of bookkeeping); 700k buys ~5.5 increments of ~20k growth vs ~3.0 at 650k. Case against: 650k is what the verdict specified, it bounds every measured path, and raising solely for margin churns a large coordinated diff. That position is weaker now that the "clears the bar" premise is corrected — but the decision is the coordinator's (gate G-2), and either branch must be recorded explicitly.

**Trade-offs of 700k (all verified against the repo):**
- Pros: 15.70% floor-relative headroom (was 9.21%); ~5.5 future ~20k increments; still a strengthening change only (a minimum floor — ops must declare *more* gas, which cannot cause underfunding); never a lowering.
- Cons: every UserOp must declare 50,000 more `paymasterPostOpGasLimit`; the priced reserve rises 0.00065 → **0.00070 ether** per op at 1 gwei (+0.00005 ether/op of recorded cost; scales with gas price); worst-case op cost rises 1,170,000 → **1,220,000 gwei** (0.00117 → 0.00122 ether at 1 gwei), which raises every minimum sponsor budget/cap sized to 1.17M (3-op caps, daily limits, `DepositInfo` thresholds); large coordinated diff across contract + SDK + harness + tests + dashboard + docs, all of which must move in lockstep (the SDK guard test fails loudly on drift — good, fail-closed — but the diff must be re-verified end to end).

**Every constant that would need to change for a 700k raise** (mirroring the 8.5.1 coordinated-change list in `PHASE_8_5_1_FIX_REPORT.md` §2; all line numbers verified at HEAD `3dc597a`):
1. `contracts/GasPassPaymaster.sol:471` — `POST_OP_GAS_FLOOR = 650_000` → `700_000`; NatSpec `:440–470` (history paragraph + the 59,896/10.1% sentence, corrected per §5b-b2); comments mentioning 650k at `:97, :105, :251, :1885, :1968`.
2. `sdk/src/config.ts:74` — `PAYMASTER_POST_OP_GAS_FLOOR = 650_000n` → `700_000n`; comment `:68–73`; doc comments `:151` and `:230` ("fallback 650_000" → "fallback 700_000").
3. `sdk/test/userop.test.ts` — guard `:461` (`toBe(650_000n)` → `700_000n`); floor expectations `:373, :380, :387, :391, :394, :401`; regex `:408` (`/650000/` → `/700000/`); table `:416`; `:767–768`.
4. `sdk/examples/local-deploy.ts:476` — `paymasterPostOpGasLimit: 650_000n` → `700_000n`. (Note: the fix report §2 cites this file as `:458` — line shifted; see §5h.)
5. `sdk/README.md:91, :295` — floor 650,000 → 700,000.
6. `tests/helpers/GasPassHarness.sol:303` — `HARNESS_PM_POST_OP_GAS = 650_000` → `700_000`.
7. `tests/gas/GasProfilesPhase84.t.sol:29–31` header; `:53` `WORST = 1_170_000 gwei` → `1_220_000 gwei`; `tests/gas/GasProfiles.t.sol:175` (`HARNESS_PM_POST_OP_GAS, 650_000` → `700_000`).
8. `tests/regression/RemediationPostOpGas.t.sol` — `:40–41` (reserve 650_000 gwei → 700_000), `:71` (boundary comment 649,999 → 699,999), `:75` (649,999 → 699,999), `:84` (250,000 vs 650,000 → 700,000), `:90, :101, :108, :228` (declared 650_000 → 700_000), `:232, :247` (settled/reserve assertions re-derived).
9. `tests/unit/GasPassPaymaster.t.sol` — worst-case/settled constants: `:486, :554, :787–788, :809` (1_170_000 → 1_220_000); comments `:68, :84, :96, :488–489, :501, :510, :513, :521–529, :535, :553` (0.00065 → 0.00070; 0.00097 → 0.00102; 0.00117 → 0.00122).
10. `tests/unit/SponsorshipReservation.t.sol:23–25, :299, :301, :315` — `RESERVE_COST = 650_000 gwei` → 700_000; `SETTLED` 0.00097 → 0.00102 ether; `WORST = 1_170_000 gwei` → 1_220_000.
11. `tests/unit/DepositInfo.t.sol:125, :135` — 0.00117 ether → 0.00122 ether.
12. `tests/integration/EntryPointInclusion.t.sol:195, :318, :858` — `uint128(650_000)` → `uint128(700_000)`; `T4_WORST = 1_170_000 gwei` → 1_220_000.
13. `tests/integration/CrossFeature.t.sol:37–39`; `tests/integration/GasPassIntegration.t.sol:247` — same re-derivation as (10).
14. `tests/attacks/ReservationRace.t.sol:29`; `tests/attacks/RemediationAdversarial.t.sol:221` — `RESERVE_COST` / `4 * 650_000 gwei` re-derived.
15. `tests/regression/PolicyAllowlist.t.sol:153`; `tests/regression/RemediationR1.t.sol:92`; `tests/regression/Phase85Sergeant3.t.sol:86` (`SETTLED = COST + 650_000 gwei` → 700_000).
16. `app/src/rejections.ts:164` — message "below the enforced floor of 650,000" → 700,000.
17. `app/src/policyOptimizer/engine.ts:39, :371` — floor text 650,000 → 700,000.
18. `docs/GAS_REPORT.md` §§1, 6, 11, 12, 12.5 — all 650,000-floor values re-derived (reserve 0.00065 → 0.00070 ether; worst case 1,170,000 → 1,220,000 gwei; settled 0.00097 → 0.00102 ether; §6 line ~120–121).
19. `docs/ARCHITECTURE.md:674, :676` — floor text 650,000 → 700,000.

**Verification for a 700k raise (if adopted):** `forge build` (exit 0) → `forge test --fuzz-runs 1000` (expect 602 passed / 0 failed / 2 skipped after test 13, 34 suites) → `cd sdk && npx vitest run` (142/142 — the guard test at `userop.test.ts:461` is the lockstep check; if any side is missed it fails loudly) → `cd sdk && npx tsc -p tsconfig.json --noEmit` → `cd app && npm run typecheck && npm run build`. Then re-run the gas suite `-vv` and record the new headroom table (binding worst case unchanged at 590,104 → 15.70% floor-relative).

### 5c. NEW-INFO-1: dashboard reconciliation omits `PolicyNotAllowlisted`

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §NEW-INFO-1. `app/src/rejections-reconciliation.ts:26` omits `PolicyNotAllowlisted` (renders `UNKNOWN_ERROR`).

**Verified in source:**
- `app/src/rejections-reconciliation.ts:26`: `POLICY_INACTIVE: ['PolicyNotActive', 'InvalidStatusTransition'],` — confirmed.
- SDK mapping confirmed: `sdk/src/errors.ts:486–492` maps `PolicyNotAllowlisted` → `GasPassErrorCode.POLICY_INACTIVE` (via `PolicyInactiveError`; comment: "Same code as PolicyNotActive"). So the reconciliation table is the only place out of sync.
- `app/src/rejections.ts:61` defines the `POLICY_INACTIVE` reason ("Policy not active") — the reason exists; only the reconciliation table's contract-error list is incomplete. No dashboard decoder of its own exists (finding's impact note verified: `TransactionExplorer.tsx:109` renders `record.rejectionCode`; in live mode that field is only ever `USEROP_REVERTED` or undefined).
- Test coverage exists in the exact pattern needed: `app/src/rejections.test.ts:114–127` asserts `REJECTION_CONTRACT_ERRORS['RESERVATION_REQUIRED']` / `['RESERVATION_NOT_CONFIGURED']` by exact JSON equality.

**Exact fix (one line + one test):**
1. `app/src/rejections-reconciliation.ts:26` — change:
   ```ts
   POLICY_INACTIVE: ['PolicyNotActive', 'InvalidStatusTransition'],
   ```
   to:
   ```ts
   POLICY_INACTIVE: ['PolicyNotActive', 'InvalidStatusTransition', 'PolicyNotAllowlisted'],
   ```
2. `app/src/rejections.test.ts` — add a test after the `RESERVATION_REQUIRED` reconciliation test (`:114–127`), same pattern:
   ```ts
   test('reconciliation maps PolicyNotAllowlisted -> POLICY_INACTIVE', () => {
     eq(
       JSON.stringify(REJECTION_CONTRACT_ERRORS['POLICY_INACTIVE']),
       JSON.stringify(['PolicyNotActive', 'InvalidStatusTransition', 'PolicyNotAllowlisted']),
       'REJECTION_CONTRACT_ERRORS[POLICY_INACTIVE]',
     );
   });
   ```
   (Adjust the `eq` import usage to the file's existing style; the file already imports `REJECTION_CONTRACT_ERRORS`.)
3. No change to `app/src/rejections.ts` (the reason definition needs none) and no SDK change (the decoder already maps it).

**Verification:** `cd app && npm run test:rejections` — expect **8/8** (was 7/7) exit 0; `cd app && npm run typecheck` exit 0. The new test fails on the old table (missing entry) and passes on the fixed table — fail-on-old-code by construction.

### 5d. NEW-INFO-2: fix-report commit hash

**Finding:** `PHASE_8_5_1_FIX_REPORT.md` footer claims commit `2a424dc`; actual HEAD is `7305845` with the identical message.

**Verified in source:**
- `PHASE_8_5_1_FIX_REPORT.md:197` (footer): `*Commit: \`2a424dc\` — "Phase 8.5.1: fix all Phase 8.5 audit findings (CRIT-1 zero-anchor reject, CRIT-2 admin-gate + allowlist, HIGH-1 floor 650k, 3 Mediums, 12 Lows, 8 Informationals)". Working tree clean after commit; no remote exists, nothing pushed.*` — confirmed, sole occurrence in tracked files.
- `git log --oneline`: `7305845 Phase 8.5.1: fix all Phase 8.5 audit findings (...)` — confirmed as the actual fix commit.
- `.git/logs/HEAD` shows the cause: `2a424dc` was the original commit, amended to `7305845` 5 seconds later with the identical message. The reflog is correct history and **must not be edited**.
- Other mentions of `2a424dc` in tracked files: `PHASE_8_5_REAUDIT.md:169` and `PHASE_8_5_REAUDIT_FINDINGS.md:84` — both correctly describe the discrepancy (they cite the wrong hash as the error, not as the truth). Leave them.

**Exact fix:** in `PHASE_8_5_1_FIX_REPORT.md:197` only, replace `` `2a424dc` `` with `` `7305845` ``. No other file changes.

**Verification:** `grep -rn "2a424dc" --exclude-dir=node_modules --exclude-dir=out --exclude-dir=cache --exclude-dir=.git .` returns only the two re-audit citations (which correctly describe the error) and no live claim; `git log -1 --format=%H 7305845` matches the footer hash.

### 5e. NEW-INFO-3: pinned reservation documentation

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §NEW-INFO-3. LOW-3 fix has an undocumented carve-out for explicitly pinned reservation addresses.

**Verified in source:**
- `sdk/src/client.ts:284–285` (in `getReservationClient()`, `:282`): `this.cfg.reservation.address ?? (await resolveReservationAddress(this.publicClient, this.cfg.paymasterAddress))` — confirmed: when `cfg.reservation.address` is set, the pinned address is used and `paymaster.reservation()` is never re-read.
- `sdk/src/config.ts:183–185` documents the override as a config choice: "`address` overrides the reservation contract (default: read from the paymaster's `reservation()` — the paymaster's own wiring is the source of truth…". Confirmed — the SDK side is already documented; the gap is only in the fix report.
- `PHASE_8_5_1_FIX_REPORT.md:116` (LOW-3 row): "…`getReservationClient()` re-reads `paymaster.reservation()` on EVERY call, returns cached client only when it still matches live wiring (rebuild on re-wire, `null` on unwire; null results still deliberately not cached). New public `invalidateReservationClient()`." — confirmed: no carve-out mentioned.

**Exact fix (doc-only, one row):** append to the LOW-3 row at `PHASE_8_5_1_FIX_REPORT.md:116`, after "…null results still deliberately not cached).", the following sentence (verbatim):
> *Carve-out: when `cfg.reservation.address` is explicitly set (`sdk/src/client.ts:284–285`), the SDK uses the pinned address and never re-reads `paymaster.reservation()` — a pinned stale address is the deployer's explicit choice, not a re-validation failure. `getReservationClient()` re-reads the live wiring only when no override is set (`sdk/src/config.ts:183–185`).*

No code change. No SDK doc change needed (`config.ts:183–185` already states it).

**Verification:** `grep -n "Carve-out" PHASE_8_5_1_FIX_REPORT.md` returns the LOW-3 row; `cd sdk && npx vitest run` unchanged (142/142) — doc-only.

### 5f. NEW-INFO-4: stake helper / dashboard visibility

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §NEW-INFO-4. `MIN_STAKE_WEI`/`MIN_UNSTAKE_DELAY_SEC` (`GasPassPaymaster.sol:481,486`) and `addStake` exist on-chain with error mappings (`sdk/src/errors.ts:779`), but there is no SDK `addStake` wrapper and no dashboard stake display/verification UI; the runbook covers verification via `cast`.

**Verified in source:**
- On-chain: `MIN_STAKE_WEI = 0.1 ether` at `GasPassPaymaster.sol:481`; `MIN_UNSTAKE_DELAY_SEC = 3600` at `:486`; `addStake(uint32)` at `:996` (onlyOwner, payable); `unlockStake` at `:1008`; `withdrawStake` at `:1013`; `getDepositInfo()` at `:1047` (view, returns the EntryPoint `DepositInfo` struct — fields per `contracts/IEntryPointV07.sol:104–110`: `{deposit: uint256, staked: bool, stake: uint112, unstakeDelaySec: uint32, withdrawTime: uint48}` — note: **no `withdrawAddress` field** in this struct).
- SDK error mappings confirmed at `sdk/src/errors.ts:776–788` (`StakeBelowMinimum`, `UnstakeDelayBelowMinimum`).
- **No SDK helper exists:** `grep` for `addStake|getDepositInfo|stake` over `sdk/src/client.ts` and `sdk/src/index.ts` returns nothing; the only `stake` hits in `sdk/src` are the generated ABIs and the error mappings. The `GasPass` class methods are `invalidateReservationClient`, `activate`, `buildUserOp`, `getReservationClient`, `checkpointStream`, `execute`, … — no stake method.
- **No dashboard surface exists:** `grep -rn "getDepositInfo|addStake" app/src/` (excluding generated ABIs) returns nothing. `app/src/adapters/demoAdapter.ts` has no stake fixture (its only "stake" hit is an unrelated comment). The runbook is the only verification path: `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md:434–435` (`cast call <paymaster> "getDepositInfo()"` + manual check `stake >= 1 PHRS and unstakeDelaySec >= 86400`).
- Script-side staking already exists (`scripts/FundPaymaster.s.sol:159` calls `paymaster.addStake{value}(unstakeDelay)`; `:173–178` verifies via EntryPoint `getDepositInfo`) — so the SDK/dashboard gap is a *verification-surface* gap, not a capability gap.

**Exact proposed fix (two parts; read helper first, write helper optional):**

**Part 1 — SDK (`sdk/src/client.ts`, `GasPass` class, next to `getReservationClient()` ~:282):**
```ts
/**
 * Read the paymaster's EntryPoint deposit/stake record (Phase 8.5.1
 * cleanup, NEW-INFO-4): `getDepositInfo()` on the paymaster, which
 * forwards to `EntryPoint.getDepositInfo(paymaster)`. Read-only.
 * Returns the raw DepositInfo: { deposit, staked, stake,
 * unstakeDelaySec, withdrawTime }. Compare against the runbook
 * recommended values (stake >= 1 PHRS, unstakeDelaySec >= 86400)
 * with verifyStake() before the first UserOp.
 */
async getDepositInfo(): Promise<DepositInfo> {
  return this.publicClient.readContract({
    address: this.cfg.paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'getDepositInfo',
  });
}

/**
 * Verify the stake against the runbook recommended floors (default:
 * 1 PHRS / 86400 s). Returns { ok, info, failures[] }; throws nothing
 * — the caller decides whether a failure blocks deployment. (The
 * on-chain floors are only 0.1 ether / 3600 s; this checks the
 * recommended values, not the on-chain minimums.)
 */
async verifyStake(
  minStakeWei: bigint = 1_000_000_000_000_000_000n,
  minUnstakeDelaySec: number = 86400,
): Promise<{ ok: boolean; info: DepositInfo; failures: string[] }> { ... }
```
Notes: `gasPassPaymasterAbi` is already imported/generated in the SDK (`abis.generated.ts` carries `getDepositInfo`); `DepositInfo` type comes from the generated ABI / viem. Do **not** add an `addStake` write helper in this pass unless the coordinator explicitly wants a write path — the finding asks for a helper *or* a dashboard readout, and a read+verify helper is the minimal exact fix; a write helper would put a funds-moving method on the client class and needs its own review. If a write helper is later wanted, it is `stake(valueWei, unstakeDelaySec)` → `walletClient.writeContract({ address: paymaster, abi, functionName: 'addStake', args: [unstakeDelaySec], value: valueWei })`, onlyOwner-gated on-chain.

**Part 2 — Dashboard (`app/src/adapters/liveAdapter.ts` + `app/src/screens/SecurityCenter.tsx`, with a `demoAdapter.ts` fixture):**
- `app/src/adapters/liveAdapter.ts`: add a `getStakeVerification()` adapter method following the existing `readContract` pattern (cf. `:346–350`, registry reads with `gasPassRegistryAbi`): `this.client.readContract({ address: paymaster, abi: gasPassPaymasterAbi, functionName: 'getDepositInfo' })`, returning `{ staked, stakePhs, unstakeDelaySec, withdrawTime, depositPhs, passesRecommended }` where `passesRecommended = stake >= 1 PHRS && unstakeDelaySec >= 86400 && staked`.
- `app/src/screens/SecurityCenter.tsx`: add a "Paymaster stake" `Card` (existing `Card`/`Stat` components, cf. `:95–156`) in the security-posture section showing stake (PHRS), unstake delay (h), staked flag, and PASS/FAIL vs the recommended ≥1 PHRS / ≥24 h. In demo mode show a fixture via `demoAdapter.ts` (add a `stakeVerification` fixture; demo must be clearly labeled demo, as the rest of the adapter is).
- **Caveat (flagged, not guessed):** the adapter interface `app/src/adapter.ts` was not read in this pass, so the exact method signature must be matched to that interface at implementation time — the file/component placement above is verified, the interface wiring is to be confirmed by the implementer.

**Verification:** SDK: new vitest tests in `sdk/test/` mocking `publicClient.readContract` to return a canned `DepositInfo` — assert `getDepositInfo()` returns the 5 fields verbatim and `verifyStake()` reports `ok: false` below floors / `ok: true` at/above them; `cd sdk && npx vitest run` (expect 142 + new tests, 0 failed); `npx tsc -p tsconfig.json --noEmit` exit 0. Dashboard: `cd app && npm run typecheck` exit 0; `npm run build` exit 0; `npm run test:rejections` unchanged 7/7 (8/8 after §5c).

### 5g. 8.5.1-INFO-1: multisig/timelock owner guidance

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §8.5.1-INFO-1. The allowlist concentrates drain authority in the single paymaster owner (`contracts/GasPassPaymaster.sol:873`, `setPolicyAllowed`, `onlyOwner`). No new trust assumption (owner was already god-mode), `Ownable2Step` mitigates fat-finger transfers. Recommended: one line in the deployment guidance (prefer multisig/timelock owner), not a code change.

**Verified in source:**
- `setPolicyAllowed` at `GasPassPaymaster.sol:873` (`external onlyOwner`) — confirmed.
- **The runbook contains zero occurrences of "multisig" or "timelock"** (`grep -i` over `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` returns nothing). The existing owner guidance is: §3 step (~:247–277, owner allowlists via `cast send … setPolicyAllowed` with `--sender <paymaster-owner>`), §8.3 (~:407–411, "Ownership transfer: if the long-lived owner differs from the deployer, transfer ownership… only after the new owner is verified to act"), and §8.5 (~:494–503, "Sponsor allowlist warning" — about cross-product selector/target allowlisting, NOT about who holds the owner key).
- The deploy script path also funnels allowlisting through a single sender: `scripts/ConfigureGasPass.s.sol:409–441` (`GASPASS_ALLOWLIST_POLICY` → `paymaster.setPolicyAllowed(policyId, true)`).

**Exact proposed fix (doc-only):** add a new subsection **`### 8.8 Paymaster-owner key: multisig / timelock (8.5.1-INFO-1)`** to `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`, immediately after §8.7 (before any §9, if present), with this exact text:

> ### 8.8 Paymaster-owner key: multisig / timelock (8.5.1-INFO-1)
>
> The paymaster owner is the single highest-blast-radius key in the system. `setPolicyAllowed` (`GasPassPaymaster.sol:873`, `onlyOwner`) can allowlist an attacker policy and drain the entire shared EntryPoint deposit in one call — and the owner was already god-mode before the allowlist existed (`setRegistry` / `setDefender` / `setReservation`, all owner-only). `Ownable2Step` guards only fat-finger transfers, not a compromised or malicious owner key.
>
> **Guidance (no code change): the long-lived paymaster owner MUST be a multisig (e.g. Safe, N-of-M) or a timelock, never a single EOA hot key.** Route `createPolicy` (registry admin) and `setPolicyAllowed` (paymaster owner) through it, including the `GASPASS_ALLOWLIST_POLICY=1` path in `scripts/ConfigureGasPass.s.sol:409–441` (the script's `--sender` must be the multisig/timelock address). Before allowlisting any policy, a second person reviews the policy's sponsor, caps, and paymaster binding (`registry.getPolicy` + `paymaster` binding check in `setPolicyAllowed`); the allowlist action is the highest-blast-radius owner action and is never batched with unrelated changes. Blast radius if the owner key is compromised: full shared-deposit loss (see 8.5.1-MED-1 — per-policy escrow, when implemented, bounds this per policy; until then the multisig/timelock is the only procedural bound). Cross-reference: ownership transfer procedure in §8.3 — transfer ownership to the multisig/timelock only after it is verified to act.

**Verification:** doc-only. `grep -i "multisig\|timelock" docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` returns the new §8.8 (and its cross-references); no test impact (`forge test`, SDK vitest unchanged).

### 5h. NEW-2: stale source line references

**Finding:** `PHASE_8_5_REAUDIT_FINDINGS.md` §8.5.1-NEW-2. `sdk/src/config.ts:55–56` cites `contracts/GasPassPaymaster.sol:340,366` for the floors (actual `:428`, `:471`) and `_checkGasBoundAndCost (:1053–1058)` (actual `:1549`).

**Verified in source — the finding is correct, and the same defect class appears in six more places:**

| # | Stale reference | Where it is | What is actually there now | Correct reference |
|---|---|---|---|---|
| H-1 | `GasPassPaymaster.sol:340,366` | `sdk/src/config.ts:55–56` (floor comment) | `:340` is inside the `POST_OP_GAS_FLOOR` NatSpec history paragraph; `:366` is unrelated. `VALIDATION_GAS_FLOOR = 300_000` is at **:428**; `POST_OP_GAS_FLOOR = 650_000` is at **:471**. | `:428,471` |
| H-2 | `_checkGasBoundAndCost (:1053–1058)` | `sdk/src/config.ts:56` (same comment) | Function is at **:1549** (`function _checkGasBoundAndCost(...)`). `:1053–1058` is inside `getDepositInfo`'s NatSpec. | `:1549` |
| H-3 | `GasPassPaymaster.sol:340` | `sdk/src/config.ts:333` (runtime error string for `paymasterVerificationGasLimit` below floor: `"(GasPassPaymaster.VALIDATION_GAS_FLOOR, contracts/GasPassPaymaster.sol:340)"`) | `VALIDATION_GAS_FLOOR` is at **:428**. | `:428` |
| H-4 | `GasPassPaymaster.sol:576` (×5 occurrences) | `sdk/src/config.ts:82` (`:576: 60..3600 s`), `:158`, `:345`, `:356`; `sdk/src/userOp.ts:218` (same validity-window error string) | `:576` is the `allowedPolicies` mapping NatSpec — nothing to do with validity windows. The 60..3600 bounds check is in the constructor at **:796** (`if (validityWindow_ < 60 \|\| validityWindow_ > 3600) revert InvalidValidityWindow(...)`); the immutable is declared at **:548**; documented at **:783**. | `:796` (bounds check) — or `:548` for the declaration. Use `:796` in error strings (it is the enforcement point). |
| H-5 | `GasPassPaymaster.sol:439,444` | `sdk/src/errors.ts:205` and `:573` (PaymasterGasFloorError docs: "GasPassPaymaster.sol:439,444") | `:439–444` is the `POST_OP_GAS_FLOOR` NatSpec history paragraph. The error declarations are `PmVerificationGasTooLow` at **:704** and `PmPostOpGasTooLow` at **:709** (revert sites :1583, :1586). | `:704,709` |
| H-6 | `GasPassPaymaster.sol:828-838` | `sdk/src/inspection.ts:1318` ("The contract documents the same split (GasPassPaymaster.sol:828-838)") | `:828–838` is `setDefender`/`setStreamController` admin functions. The paymasterData split is parsed in `_parseUserOp` at **:1405** (function start; `policyId`/`callerValidUntil` decode at :1431–1437). | `:1405` |
| H-7 | `GasPassPaymaster.sol:384-401` | `sdk/src/status.ts:50` ("Paymaster `SpendSettled` event (GasPassPaymaster.sol:384-401)") | `:384–401` is header-comment SPOF discussion. The `SpendSettled` event declaration is at **:603**. | `:603` |
| H-8 | `GasPassPaymaster.sol:1432` | `PHASE_8_6_OPEN_BLOCKERS.md`, B-LEGACY evidence ("The legacy TIMESTAMP path (`GasPassPaymaster.sol:1432`, `block.timestamp + validityWindow`) is still live…") | `:1432` is inside `_parseUserOp`'s legacy branch (`callerValidUntil = 0`). The TIMESTAMP execution is at **:1715** (`validUntil = block.timestamp + uint256(validityWindow);` — verified by reading :1708–1720). | `:1715` |
| H-9 | `sdk/examples/local-deploy.ts:458` | `PHASE_8_5_1_FIX_REPORT.md` §2 (coordinated-change list) | The 650k line is now at **:476** (`paymasterPostOpGasLimit: 650_000n`). Line shifted after the fix pass. | `:476` |
| H-10 | `config.ts:338 stale line ref corrected to :471` | `PHASE_8_5_1_FIX_REPORT.md` §2 (coordinated-change list) | **Half-true.** The postOp error string at `config.ts:338` now cites `:471` ✓, but the validation error string at `config.ts:333` still cites `:340` ✗ (see H-3). The fix report's claim overstates the correction. | Correct H-3, then amend the fix-report sentence to "config.ts:333 still cites :340 — corrected to :428 in the cleanup pass". |
| H-11 | `GasPassRegistry.sol:420–447` (`updatePolicy`) | `PHASE_8_5_REAUDIT_FINDINGS.md` §8.5.1-MED-1 (and §8.5.1-NEW-3 cites `:417–441`) | `updatePolicy` signature is at **:417**; body runs :417–447. The MED-1 range start is 3 lines late; the NEW-3 range end (:441) is 6 lines early. | `:417–447` |
| H-12 | `GasPassPaymaster.sol:582` | `app/src/rejections.test.ts` (test: `'ReservationRequired inputs (GasPassPaymaster.sol:582)'`) | `error ReservationRequired(bytes32,bytes32)` is declared at **:761**. (`PolicyNotAllowlisted` :687, `PolicyNotActive` :678, `InvalidStatusTransition` in registry :219 — for reference.) | `:761` |

**Verified correct (no change) — checked against live files this pass:** `GasPassPaymaster.sol:1491` (allowlist check, FINDINGS MED-1) ✓; `:873` (`setPolicyAllowed`) ✓; `:481,486` (stake floors) ✓; `:471` (postOp floor) ✓; `:428` (validation floor) ✓; `:1549` (`_checkGasBoundAndCost`) ✓; `GasPassRegistry.sol:342` (`createPolicy` — function line; `NotAdmin` check inside at :344) ✓; `tests/gas/GasProfilesPhase84.t.sol:288` (test 11) and `:326` (test 12) as cited in FIX_REPORT §2 ✓; `scripts/ConfigureGasPass.s.sol` `_defenderSettings` at **:352** (FINDINGS LOW-1 cites :337–339, :356–391 — the NatSpec is ~:336–351 and the body runs :352–~391, so the cited range is approximately right, function starts 4 lines earlier than :356); `sdk/src/client.ts:284–285` (pinned reservation) ✓; `sdk/src/config.ts:183–185` (reservation override doc) ✓.

**Exact fix:** apply the "Correct reference" column in place in each file (H-1–H-8, H-12 are code/test comments and error strings — no logic change; H-9–H-11 are report corrections). For error strings (H-3, H-4 in `config.ts`/`userOp.ts`), the fix is a string-literal change only; the SDK vitest suite must still pass unchanged (no test asserts on those strings' line numbers — verified: no test greps for `:340`/`:576`; if one does, update it to the corrected ref).

**Verification:** after the edits, repo-wide `grep -rn "GasPassPaymaster.sol:340\|GasPassPaymaster.sol:366\|GasPassPaymaster.sol:576\|GasPassPaymaster.sol:439\|GasPassPaymaster.sol:828\|GasPassPaymaster.sol:384\|GasPassPaymaster.sol:1432\|GasPassPaymaster.sol:582" --exclude-dir=node_modules --exclude-dir=out --exclude-dir=cache sdk app` returns no hits except historical audit-report citations (which are annotated, not corrected — see §5b for the same principle); `cd sdk && npx vitest run` 142/142; `cd app && npm run test:rejections` 8/8 (after §5c).

**Scope note:** every line reference cited in the re-audit findings, the fix report §2, the 8.6 blockers, and the SDK files that grep for `GasPassPaymaster.sol:<digits>` was verified. A full audit of every line number in every report in the repo was not done — there may be further stale refs in older phase reports (pre-8.5), which are historical records and out of scope for this cleanup.

### 5i. Items that could NOT be pinned down exactly

1. **Test 13's exact gas (489,646) on the committed tree.** The probe number comes from a disposable `/tmp` copy probe, not from the committed tree. The code is byte-identical, so it should reproduce exactly — but this pass did not run it (design-only task; running the suite is the implementation pass's verification step). The proposal therefore asserts only the floor bound and treats 489,646 as the *expected* log value to confirm, not as a hard-coded assertion. If the committed-tree run prints a different number, record the actual and re-derive the §12 table row from it.
2. **The ZAN probe result (see `PHASE_8_5_1_OPEN_BLOCKERS.md` B-DEBUG-1).** The result is parent-supplied, but **no file, log, or report in the repo records it** — the latest repo state (HEAD `3dc597a`, Phase 8.6) still lists ZAN as UNVERIFIED/unprobed and names the probe as the next action requiring user credentials. The blocker draft records the parent-supplied result with that provenance gap flagged explicitly; the repo record must be updated with probe evidence (endpoint URL, key scope, traceIds, raw request/response) before the result can be cited as verified. Likewise the "ZAN rejects EIP-1898 block-hash objects" leg: the repo's `PARAM_VERIFY_ERROR` evidence (B-FORGE) is for the *public* RPC, not ZAN.
3. **Dashboard stake-readout interface wiring (§5f, Part 2).** File and component placement are verified (`liveAdapter.ts` readContract pattern, `SecurityCenter.tsx` Card/Stat), but `app/src/adapter.ts` (the adapter interface) was not read in this pass, so the exact adapter-method signature must be matched to that interface at implementation time.
4. **Whether `PHASE_8_5_1_FIX_REPORT.md` §2's "(13 tests, all pass)" counts should be touched.** Decided: no — it is a historical record; test 13 is recorded in this phase's report instead (§5a).
5. **Exhaustiveness of §5h.** See the scope note there — older (pre-8.5) phase reports were not line-audited.
