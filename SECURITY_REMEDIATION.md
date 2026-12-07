# Pharos GasPass — Phase 3.1 Security Remediation

**Scope:** independent verification (Sergeant 3) of the four defects fixed in
Phase 3.1. This document covers ONLY those four defects. The bundler and
Pharos Atlantic compatibility blockers are documented separately in
`docs/BUNDLER.md` and `docs/PHAROS_COMPATIBILITY.md` and are deliberately
not repeated here.

---

## Phase 7 — Findings 1 + 2 (postOp gas accounting, realistic gas profiles)

**Date:** 2026-12-07 · **Toolchain:** Foundry 1.10.1, Solidity 0.8.24, EVM
Cancun · **Role:** Sergeant 3 (Security workstream, Phase 7 build). This
section records two NEW findings found in Phase 6 local testing, their
fixes, and a FRESH independent re-verification of R-1 and defects 1–4
against the current code (see "Fresh re-verification" below — all still
FIXED, none re-opened).

### Verification results (Phase 7, after the fixes)

| Check | Command / method | Result |
|---|---|---|
| (a) Full test suite | `forge test` (default 256 fuzz runs) | **297 passed, 0 failed, 0 skipped** (15 suites; was 275 — +14 Finding 1 regression tests, +8 gas-profile tests) |
| (b) Fuzz, ≥1,000 runs | `forge test --fuzz-runs 1000` | **297 passed, 0 failed** |
| (c) Invariant tests | `FOUNDRY_INVARIANT_RUNS=1000 FOUNDRY_INVARIANT_DEPTH=100 forge test --match-path "tests/invariants/*"` | **9 invariants passed, 0 failed** (500,000 handler calls, 0 reverts) — was 8; the 9th is the new Finding 1 budget-consistency invariant |
| (d) Attack Arena | `forge test --match-path "tests/attacks/*"` | **Attack Arena 10/10 passed; RemediationAdversarial 17/17 passed** (27 total) |
| (e) Fresh re-verification of R-1 + defects 1–4 | the five named suites, re-run from the CURRENT code (see below) | **Remediation 17/17, RemediationEntitlement 10/10, RemediationR1 7/7, RemediationAdversarial 17/17, AttackArena 10/10 — all FIXED** |
| (f) Finding 1 regression tests | `tests/regression/RemediationPostOpGas.t.sol` (14 tests, new) | **14 passed, 0 failed** |
| (g) Finding 2 gas-profile tests | `tests/gas/GasProfiles.t.sol` (8 tests, new) | **8 passed, 0 failed** |
| (h) Gas measurement | `forge test --match-path "tests/gas/*" -vv` + `--gas-report` | Measured numbers only — see `docs/GAS_REPORT.md` |

No existing test was weakened to pass. Thirty pre-existing tests had
exact-value assertions on the OLD (under-recording) accounting and were
updated to the corrected accounting — each still asserts exact values,
now to the settled (reserve-inclusive) amounts; the full list is in
Finding 1's "Tests updated" note below. The R-1 revert assertions are
UNCHANGED (the cancelled-stream revert still carries the actualGasCost).

### Fresh re-verification — R-1 and defects 1–4 (2026-12-07)

Re-run from the CURRENT code and test suite, BEFORE the Phase 7
contract changes (baseline: full suite 275 passed, 0 failed) and again
after them (297 passed, 0 failed). Each named suite was run
individually:

| Suite | Before Phase 7 changes | After Phase 7 changes | Verdict |
|---|---|---|---|
| `tests/regression/Remediation.t.sol` (defects 1 + 2) | 17 passed, 0 failed | 17 passed, 0 failed | **FIXED** — still fixed |
| `tests/regression/RemediationEntitlement.t.sol` (defects 3 + 4) | 10 passed, 0 failed | 10 passed, 0 failed | **FIXED** — still fixed |
| `tests/regression/RemediationR1.t.sol` (R-1) | 7 passed, 0 failed | 7 passed, 0 failed | **FIXED** — still fixed |
| `tests/attacks/RemediationAdversarial.t.sol` | 17 passed, 0 failed | 17 passed, 0 failed | **FIXED** — still fixed (incl. the previously-failing `test_adv_stream_cancelledMidFlightPostOpReverts`) |
| `tests/attacks/AttackArena.t.sol` | 10 passed, 0 failed | 10 passed, 0 failed | **FIXED** — still fixed |

No defect re-opened. The only R-1-suite changes were the Finding 1
accounting updates (settled amounts in the positive-control / contrast
legs: `COST` → `SETTLED = COST + 0.0005 ether reserve`; the
`StreamDebitFailed` revert amounts are unchanged because the R-1
revert carries the EntryPoint's `actualGasCost`, not the settled cost).

---

## Finding 1 — postOp gas never recorded in sponsor budget accounting

**Severity:** medium (budget-accounting integrity; bounded, not an
infinite drain). **Status:** FIXED 2026-12-07, independently
regression-tested (14 new tests) + invariant-tested.

### Vulnerability

In Phase 6 local testing, `UserOperationEvent.actualGasCost` was
**929,895,893,752,742 wei** while `SpendSettled` recorded only
**566,010,136,140,533 wei** — a **363,885,757,612,209 wei (~39%)**
difference. The EntryPoint charges the paymaster's deposit for postOp
gas, but the `actualGasCost` it passes INTO `postOp` is measured
BEFORE postOp runs, and the `UserOperationEvent.actualGasCost` it
emits AFTER postOp includes it. `postOp` settled exactly the value it
was passed, so the postOp share of every sponsored op was charged to
the deposit but recorded in NEITHER quota ledger (base or stream).
Consequence: the sponsor budget (the accounting cap) depleted slower
than the deposit (the physical backstop) — the budget could be
silently drained by postOp gas, and quota/budget monitoring based on
`SpendSettled` under-reported real spend by ~39% per op.

### Root cause

Two halves, both in `GasPassPaymaster.sol`: (1) validation priced the
worst-case cost from the UserOp's DECLARED pm gas limits, and the
harness declared 50k/50k — so even the priced-in postOp share was
~10× too small; (2) `postOp` had no source for the postOp gas at all —
it settled `actualGasCost` verbatim, with no reservation and no
measurement of its own gas.

### Code changes — `contracts/GasPassPaymaster.sol` (header decision 11)

- **Floors (constants):** `VALIDATION_GAS_FLOOR = 300_000`,
  `POST_OP_GAS_FLOOR = 500_000` (measured locally, see
  `docs/GAS_REPORT.md`: worst validation 213,796 gas, worst postOp
  427,431 gas).
- **New errors:** `PmVerificationGasTooLow(uint256 declared, uint256
  floor)`, `PmPostOpGasTooLow(uint256 declared, uint256 floor)`.
- **Validation (`_checkGasBoundAndCost`, check 7):** an op declaring
  `pmVerificationGasLimit < 300k` or `pmPostOpGasLimit < 500k` is
  REJECTED here, instead of being admitted and then failing at
  inclusion (AA33) or at settlement (out-of-gas postOp, spend
  unrecorded). Because the declared limits are floored, the worst-case
  cost priced against quota/budget always includes at least 500k gas
  of postOp cost — the floors are both a liveness guard AND the
  postOp gas reserve.
- **Context v3 (160 bytes):** validation pins the reserved postOp gas
  (gas units = the declared `pmPostOpGasLimit`) into the opaque
  context: `abi.encode(policyId, user, userOpHash, streamId,
  postOpGasReserve)`. `_decodeContext` returns a single memory struct
  (`PostOpContext`) instead of five stack slots. Legacy 128-byte (R-1)
  and 96-byte (pre-R-1) contexts still settle, with the reserve
  falling back to `POST_OP_GAS_FLOOR` (conservative over-record for
  ops admitted under the old pricing).
- **`postOp` settlement:** settles the SETTLED cost
  `settledCost = actualGasCost + postOpGasReserve *
  actualUserOpFeePerGas`, split across the stream/base ledgers exactly
  as before (stream absorbs `min(settledCost, streamAvailable)` first;
  `recordSpend` gets the base portion; the defender gets the settled
  cost). `settledCost <= worstCaseCost` by construction: the actual
  cost is bounded by the declared pre-postOp limits and the reserve by
  the declared postOp limit, both priced at `maxFeePerGas` in
  validation, while settlement prices at `actualUserOpFeePerGas <=
  maxFeePerGas`. The reserve is a deliberate OVER-record (upper bound):
  the ledger can only deplete faster than the deposit, never slower —
  the fail-closed direction.
- **`SpendSettled` event:** extended with `postOpGasReserveCost`
  (wei). Invariant: `streamPortion + basePortion == actualGasCost +
  postOpGasReserveCost`. Monitoring can now reconcile `SpendSettled`
  against `UserOperationEvent.actualGasCost` directly.
- **`evaluateSponsorship` (advisory):** the cost check now prices the
  floors too, so the SDK never reports an op eligible that validation
  would reject once the reserve is counted.
- **Refactors forced by the change (behaviour-preserving):** the
  stream-debit block moved to `_debitStream(streamId, settledCost,
  actualGasCost)` and the event emit to `_emitSpendSettled(Settlement
  memory)` — the 8-argument emit next to the settlement locals tripped
  solc's 16-slot "stack too deep" limit. The R-1 cancelled-stream
  revert is unchanged (`StreamDebitFailed(streamId, actualGasCost)` —
  the EntryPoint's figure, not the settled cost).
- **Failed postOp cannot silently bypass accounting:** (i)
  under-declared postOp gas is rejected at validation, so an op can
  never reach a postOp guaranteed to run out of gas; (ii) every
  reverting settlement is atomic — the `settled` mark and all ledger
  writes roll back together, so a reverted postOp leaves NO partial
  settlement (a retry either settles in full or reverts again).
  Residual, inherent to ERC-4337 and documented in the code: a postOp
  that reverts in BOTH modes (validation + the EntryPoint's one
  `postOpReverted` retry) leaves the charge unrecorded in the quota
  ledgers — a reverting postOp cannot write state, and recording the
  spend into the base ledger on the failure path would reintroduce the
  silent fallback Defect 1 / R-1 closed. The failure is LOUD, not
  silent: the revert carries the stream id and amount
  (`StreamDebitFailed`), and the EntryPoint emits `PostOpReverted`.
  Monitoring must reconcile the deposit against `SpendSettled` +
  `PostOpReverted`, never against `SpendSettled` alone.

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| Settled spend per default op (actual 0.00032 ether, fee 1 gwei) | 0.00032 ether recorded; ~0.0005 ether of postOp gas charged to the deposit, recorded nowhere | **0.00082 ether** recorded (actual + 500k gas reserve); `SpendSettled.postOpGasReserveCost` = 0.0005 ether |
| Sponsor budget vs deposit | Budget depletes ~39% slower than the deposit | Budget depletes at least as fast as the deposit (conservative over-record) |
| Op declaring pmPostOpGasLimit 50k / 250k | Admitted; postOp runs out of gas at inclusion, spend unrecorded | Rejected at validation: `PmPostOpGasTooLow` |
| Op declaring pmVerificationGasLimit 50k / 150k | Admitted; validation AA33 at inclusion | Rejected at validation: `PmVerificationGasTooLow` |
| Worst-case cost priced at validation (default op, 1 gwei) | 320,000 gwei (0.00032 ether) | **1,020,000 gwei (0.00102 ether)** |
| Stream split, cost > accrued (0.25 ether actual, 0.1 accrued) | stream 0.1, base 0.15, sum 0.25 | stream 0.1, base **0.1505**, sum **0.2505** (settled cost) |
| Stream boundary: op cost exactly equals accrued (0.01) | Stream pays all, base 0 | Stream pays its 0.01 cap, **base pays the 0.0005 reserve** — the boundary is now a split, and the stream still never over-pays |
| Reverted UserOp (`opReverted` mode) | Charged the actual cost | Charged the settled cost (reserve included) |
| Cancelled stream mid-flight (`postOp` reverts) | Reverts `StreamDebitFailed(streamId, actualGasCost)`; neither ledger moves | Unchanged — revert amount and atomicity preserved (R-1 still FIXED) |
| Legacy 96/128-byte contexts | Settle the actual cost | Settle actual + floor reserve (conservative over-record) |

### Regression tests — `tests/regression/RemediationPostOpGas.t.sol` (14 tests)

| Test | Scenario | Result |
|---|---|---|
| `test_f1_validationRejectsPmPostOpGasBelowFloor` | 499,999 / 250,000 / 50k revert `PmPostOpGasTooLow`; 500,000 passes | PASS |
| `test_f1_validationRejectsPmVerificationGasBelowFloor` | 299,999 / 150,000 revert `PmVerificationGasTooLow`; 300,000 passes | PASS |
| `test_f1_worstCasePricesPostOpReserve` | Budget 0.0005 ether (covers old worst 0.00032, not new 0.00102) → `InsufficientBudget(1_020_000 gwei, 0.0005 ether)` | PASS |
| `test_f1_settledSpendIncludesPostOpReserve` | Settled op records 0.00082 ether in both ledgers + budget; `SpendSettled` fields exact incl. reserve | PASS |
| `test_f1_settledPlusReserveNeverExceedsBudget` | Budget = exactly worst case (0.00102): one op settles 0.00082, next validation rejected | PASS |
| `test_f1_settledCostNeverExceedsWorstCase` | Max pre-postOp actual (0.00052) + reserve = worst case exactly (0.00102) | PASS |
| `test_f1_streamSplitIncludesReserve` | Accrued 0.001, actual 0.01 → stream 0.001, base 0.0095, sum 0.0105 | PASS |
| `test_f1_opRevertedModeStillRecordsReserve` | `opReverted` settles 0.00082, tx counted | PASS |
| `test_f1_contextPinsDeclaredReserve` | Declared 600k postOp gas → settles actual + 600k gwei reserve | PASS |
| `test_f1_contextDecodesPinnedReserve` | Context is 160 bytes; pinned stream `bytes32(0)`, pinned reserve 500,000 | PASS |
| `test_f1_legacyContextsSettleWithFloorReserve` | 128-byte and 96-byte contexts settle actual + floor reserve | PASS |
| `test_f1_revertedPostOpLeavesNoPartialSettlement` | Cancelled stream: revert, both ledgers 0, no `settled` mark, retry reverts again | PASS |
| `test_f1_budgetExhaustionAtRealisticGas` | Budget = 3 worst cases: 3 ops settle, 4th validation rejected | PASS |
| `test_f1_combinedExecutionAtRealisticGas` | Success + reverted modes with a stream split, all under 300k/500k, accounting exact | PASS |

**Result: 14 passed, 0 failed.**

### Invariant test — budget consistency

New invariant `invariant_settledSpendWithinWorstCasePerOp`
(`tests/invariants/GasPassInvariants.t.sol`, now 9 invariants): every
settled op records at most its admitted worst case (1,020,000 gwei at
1 gwei for the default op), so recorded spend can never exceed the
authorized budget by more than the per-op bound — the postOp reserve
lives INSIDE the worst case, not on top of it. The handler's
`actualGasCost` range was capped to 0.0001–0.0005 ether (was
0.0001–0.001) so it only ever passes costs the EntryPoint could pass
(pre-postOp max (220k + 300k) gas × 1 gwei = 0.00052 ether); the range
is still varied, and is now consistent with the EntryPoint's bound
rather than inventing larger costs. **Passes at 1,000 invariant runs
(500,000 handler calls, 0 reverts).**

### Tests updated (not weakened) for the corrected accounting

Thirty pre-existing tests asserted exact values on the OLD
under-recording behaviour. Each was updated to the corrected
accounting — still asserting exact equality, now to the settled
(reserve-inclusive) amounts; no assertion was loosened, removed, or
turned into a range check:

- `tests/unit/GasPassPaymaster.t.sol` (8): postOp spend/count tests
  (0.01 → 0.0105, 0.02 → 0.0205 ether); worst-case comments/formulas
  (320,000 → 1,020,000 gwei); `test_validate_quotaDrainsAfterSpends`
  reworked (cap 0.003 ether, 3 ops settle 0.00246, remainder 0.00054);
  both fuzz tests' worst-case formulas.
- `tests/integration/GasPassIntegration.t.sol` (9): full-flow spend
  assertions (0.00032 → 0.00082, 0.00064 → 0.00164 ether); stream
  split (base 0.009 → 0.0095); multi-user totals (0.00182 ether);
  global-cap worst case (1,020,000 gwei).
- `tests/regression/Remediation.t.sol` (4): control-op stream debits
  (0.00032 → 0.00082 ether); `StreamDebitFailed` amounts for the
  attempted settled debit (0.00082 ether) — the R-1 cancelled-stream
  revert amount is unchanged.
- `tests/regression/RemediationR1.t.sol` (7 tests, ~25 assertions):
  settled amounts `COST` → `SETTLED = COST + 0.0005 ether reserve`
  in the positive-control and contrast legs; `SpendSettled`
  expectations extended with the 8th field; `StreamDebitFailed`
  revert amounts UNCHANGED.
- `tests/attacks/AttackArena.t.sol` (5): quota/budget exhaustion
  reworked to the new worst case (caps 0.003 ether, 3 ops settle
  0.00246, remainder 0.00054); replay / double-spend / stream-boundary
  assertions (attack 9's boundary op is now a split: base 0.0005).
- `tests/attacks/RemediationAdversarial.t.sol` (5): split accounting
  (base 0.1505, sum 0.2505); multi-op sum (0.048 ether); lying-controller
  debit amount (0.00082 ether); retry / cancelled control amounts.

---

## Finding 2 — unrealistic gas harness (50k/50k declarations)

**Severity:** low-medium (test-fidelity hole that hid Finding 1).
**Status:** FIXED 2026-12-07 — harness now declares the working local
values 300k/500k; measured gas documented in `docs/GAS_REPORT.md`;
8 new gas-profile tests pin the profiles.

### Vulnerability

The test harness (`tests/helpers/GasPassHarness.sol`,
`buildPaymasterAndData`) declared `pmVerificationGasLimit` /
`pmPostOpGasLimit` = 50,000 / 50,000 for every UserOp in the suite.
Real validation needs >100k gas and real postOp needs >200k gas, so
every local test passed with a gas profile no real UserOp could ever
use — and the 50k postOp declaration is what let Finding 1 hide: the
worst-case cost priced at validation (320,000 gwei) never contained a
realistic postOp share.

### Root cause

The 50k/50k values were placeholders from the initial harness build,
never re-measured after the paymaster grew (defender checks,
entitlement reads, stream wiring checks, registry + defender reporting
in postOp, the R-1 pinned-context decode).

### Code changes

- **`tests/helpers/GasPassHarness.sol`:** `buildPaymasterAndData`
  now declares `HARNESS_PM_VERIFICATION_GAS = 300_000` /
  `HARNESS_PM_POST_OP_GAS = 500_000` (new named constants, equal to
  the paymaster's floors). New helper `buildPaymasterAndDataWithGas`
  for below-floor / boundary tests.
- **`contracts/GasPassPaymaster.sol`:** the floors themselves
  (`VALIDATION_GAS_FLOOR`, `POST_OP_GAS_FLOOR`) and their enforcement
  are the Finding 1 fix above — Finding 2's contract side is that an
  op declaring less than the measured floors can no longer validate.
- **Measured gas report:** `docs/GAS_REPORT.md` — measured numbers
  only, from `forge test --gas-report` and `gasleft()` deltas on real
  local execution, never invented. Headline: validation 155,790 /
  188,251 / 213,796 gas (base-only / with-stream / worst path);
  postOp 361,505 / 347,833 / 361,520 / 427,431 gas (base-only /
  with-stream / opReverted / worst path). Both methods agree within
  ~3–6%. All paths fit their floors with headroom (validation 40%,
  postOp 17% on the worst path).

### Regression tests — `tests/gas/GasProfiles.t.sol` (8 tests)

| Test | Scenario | Result |
|---|---|---|
| `test_gas_validate_baseOnly_fitsDeclaredLimit` | 155,790 gas: >100k (real need) and < 300k floor | PASS |
| `test_gas_validate_withStream_fitsDeclaredLimit` | 188,251 gas: >150k target and < 300k floor | PASS |
| `test_gas_validate_worstPath_fitsDeclaredLimit` | 213,796 gas (entitlement + stream + batch): >150k and < 300k | PASS |
| `test_gas_postOp_baseOnly_fitsDeclaredLimit` | 361,505 gas: >250k target and < 500k floor | PASS |
| `test_gas_postOp_withStream_fitsDeclaredLimit` | 347,833 gas: >250k and < 500k | PASS |
| `test_gas_postOp_worstPath_fitsDeclaredLimit` | 427,431 gas (entitlement + split + defender): >250k and < 500k | PASS |
| `test_gas_postOp_opReverted_fitsDeclaredLimit` | 361,520 gas: < 500k floor | PASS |
| `test_gas_harnessProfileValidatesAndSettles` | Harness declares 300k/500k = the floors; full validate+settle works | PASS |

**Result: 8 passed, 0 failed.** Combined execution, failure paths
(below-floor rejections), and budget exhaustion at the realistic gas
levels are covered by the Finding 1 regression file
(`RemediationPostOpGas.t.sol`, 14 tests).

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| Harness pm gas declarations | 50,000 / 50,000 | **300,000 / 500,000** (= the measured floors) |
| Validation at 150k+ / postOp at 250k+ | Untested (suite ran at 50k) | Tested: worst-path validation 213,796 gas, worst-path postOp 427,431 gas — both above the targets and below the floors |
| Op declaring 50k pm gas | Passes locally (never validated against reality) | Rejected at validation (`PmVerificationGasTooLow` / `PmPostOpGasTooLow`) |
| Measured gas documented anywhere | No | `docs/GAS_REPORT.md` (both methods, pre/post-fix comparison, caveats) |

**Verification date:** 2026-12-07 · **Toolchain:** Foundry 1.10.1,
Solidity 0.8.24, EVM Cancun · **Verifier role:** independent — the verifier
did not write the fixes and re-checked each claim against the code and
against new adversarial tests, not against the fix authors' word.

## Independent verification results

| Check | Command / method | Result |
|---|---|---|
| (a) Full test suite | `forge test` (default 256 fuzz runs) | **251 passed, 0 failed** (11 suites) |
| (b) Fuzz, ≥1,000 runs | `forge test --fuzz-runs 1000` | **251 passed, 0 failed** (10 fuzz tests × 1,000 runs) |
| (c) Invariant tests | `FOUNDRY_INVARIANT_RUNS=1000 FOUNDRY_INVARIANT_DEPTH=100 forge test --match-path "tests/invariants/*"` | **8 invariants passed, 0 failed** (~100,000 handler calls, 0 reverts) |
| (d) Attack Arena | `forge test --match-path "tests/attacks/*"` (pre-adversarial) | **10 passed, 0 failed** |
| (e) New adversarial tests | `tests/attacks/RemediationAdversarial.t.sol` (17 tests, written by the verifier) | **16 passed, 1 failed** — the failure is a genuine remaining gap, see Finding R-1 below. No test was weakened to pass. |
| (f) Budget / quota accounting | budget/quota-filtered unit tests + adversarial accounting tests | **32 unit tests passed, 0 failed**; stream/base split accounting verified exact (see Defect 1) |
| (g) Code spot-check | manual read of `GasPassPaymaster.sol` (`postOp`, `_checkSpending`, `_streamWiringStatus`, `_requireStreamWiring`, `_isStreamWiringOk`), `SelfDefendingController.sol` (`getSpendRate`, `getFailureRate`), `GasPassRegistry.sol` (`checkEntitlement`), `GasPassNFT.sol` (expiry handling) | All four claimed behaviours confirmed present in the code, except for the gap in Finding R-1 |
| Full suite incl. adversarial tests | `forge test --fuzz-runs 1000` | **267 passed, 1 failed** (268 total) — the 1 failure is Finding R-1 |

---

## R-1 remediation — independent verification (2026-12-07)

Sergeant 1 (fix) and Sergeant 2 (tests) closed Finding R-1 with a
PINNED-AUTHORIZATION design; this section is the independent re-check
(Sergeant 3 — the verifier did not write the fix or the tests). The
bundler and Pharos Atlantic compatibility blockers remain documented
separately in `docs/BUNDLER.md` and `docs/PHAROS_COMPATIBILITY.md` and
are not mixed in here.

| Check | Command / method | Result |
|---|---|---|
| (a) Full test suite | `forge test` (default 256 fuzz runs) | **275 passed, 0 failed, 0 skipped** (13 suites) |
| (b) Fuzz, ≥1,000 runs | `forge test --fuzz-runs 1000` | **275 passed, 0 failed** (15 fuzz tests; one spot-checked at `runs: 1000`) |
| (c) Invariant tests | `FOUNDRY_INVARIANT_RUNS=1000 forge test --match-path "tests/invariants/*"` | **8 invariants passed, 0 failed** (~500,000 handler calls, 0 reverts); also passed at default 256 runs (128,000 calls) |
| (d) Attack Arena | `forge test --match-path "tests/attacks/*"` | **Attack Arena 10/10 passed; RemediationAdversarial 17/17 passed** (27 total) |
| (e) Previously-failing R-1 test | `test_adv_stream_cancelledMidFlightPostOpReverts` (within the attacks run) | **PASSES** — was the 1 failure in the Phase 3.1 run; now green |
| (f) Budget / quota accounting | budget/quota/spend-filtered tests (`forge test --match-test "udget\|uota\|spendIsMonotonic\|splitAccounting"`) + full suite | **17 filtered tests passed, 0 failed**; stream/base split exact; `invariant_sponsorBudgetBounded` and `invariant_streamNeverExceedsCap` green at 1,000 invariant runs |
| (g) Code spot-check | manual read of `GasPassPaymaster.sol` (`postOp`, `_boundStreamId`, `_decodeContext`, header decision 5) and `GasStreamController.sol` (`isStreamCancelled`, `accruedQuota`, `spendFromStream`, `cancelStream`) | All claimed behaviours confirmed present in the code (see below) |

No existing test was weakened. No contract file was edited by the
verifier. No test file was edited by the verifier.

### Finding R-1 — CLOSED (fixed and independently verified)

**Severity:** medium-low (as originally assessed). **Status:** CLOSED
2026-12-07 — fix implemented by Sergeant 1, regression tests by
Sergeant 2, independently verified by Sergeant 3 (this section).

#### Attack sequence

1. A stream is live with accrued quota (e.g. 0.1 ether accrued).
   Validation admits a UserOp counting that quota.
2. The stream owner calls `stream.cancelStream(streamId)` between
   validation and inclusion. Cancellation is terminal and forfeits
   accrued quota: `accruedQuota` returns 0.
3. `postOp` runs for the already-validated op. **Old code:**
   `streamPortion = min(actualGasCost, 0) = 0`, the
   `if (streamPortion > 0)` guard skips the debit entirely,
   `spendFromStream` is never called, and the full cost lands on the
   base ledger with a clean `SpendSettled(streamPortion: 0,
   basePortion: 0.00032 ether)` — no error, no record that a stream
   was supposed to pay. The base ledger is overshot beyond the cap
   validation believed it had.
4. **Fixed code:** `postOp` reverts
   `StreamDebitFailed(streamId, actualGasCost)` — the full cost, not
   the stream portion — and the revert rolls back the whole
   settlement, including the `settled[userOpHash]` mark, so neither
   ledger moves and the EntryPoint's one retry reverts again instead
   of being swallowed.

#### Root cause

`accruedQuota` returns 0 for two indistinguishable reasons: a live
stream legitimately drained to 0 by concurrent spending, and a
cancelled stream whose quota is forfeited. `postOp` used the quota
value alone to decide whether a debit was owed, so the cancelled case
looked identical to "nothing to debit" and fell through to the base
ledger. This is the same fail-open Defect 1 was supposed to close
("the base ledger NEVER silently absorbs a stream debit"), reached
through a state change instead of a wiring miss — and it was
inconsistent with the neighbouring case: a stream *paused*
mid-flight reverted `StreamDebitFailed` (because `spendFromStream`
reverts when paused and the portion was still > 0), while a
*cancelled* stream did not.

#### Exploitability assumptions

Unchanged from the original assessment: cancelling requires the
stream owner (trusted admin role) to act inside the narrow
validation→inclusion window; no user-side attacker can trigger it
without owner action or owner-key compromise. The overshoot was
bounded by one `maxSpendPerTx`. The fix does not change that bound —
it removes the path entirely for the cancelled case.

#### Fix design — PINNED AUTHORIZATION

**`contracts/GasPassPaymaster.sol`** (header decision 5):

- Validation pins the stream it authorized against into the opaque
  `postOp` context: `abi.encode(policyId, user, userOpHash,
  streamId)` (128 bytes), via `_boundStreamId`. `postOp` settles
  against EXACTLY that stream — never the current `streamOf`
  mapping — so unlink/re-link (`clearStream`/`setStream`) between
  validation and inclusion cannot reroute an in-flight op.
- `_boundStreamId` returns `bytes32(0)` (base only) when no stream
  is linked OR the linked stream was already cancelled at validation
  time: a cancelled stream contributed 0 quota, so the op is
  authorized on base-only terms and settles base-only. Cancellation
  removes quota; it never bricks base sponsorship.
- `postOp` reads the pinned stream's state explicitly before
  computing any portion: `isStreamCancelled(streamId)` → if `true`,
  revert `StreamDebitFailed(streamId, actualGasCost)` with the FULL
  actual gas cost. The check runs before the portion computation, so
  it fires even when the accrued portion is 0 — that is the hole it
  closes. A live stream drained to 0 by a concurrent op is the
  accepted validation-vs-inclusion race (bounded by one
  `maxSpendPerTx`) and settles normally; the two are distinguished
  by the explicit cancelled read, not by the quota value.
- Legacy 96-byte contexts (`abi.encode(policyId, user, userOpHash)`,
  pre-R-1) fall back to the `streamOf` mapping in `_decodeContext`,
  so ops validated before a paymaster upgrade still settle — and the
  R-1 cancelled check still applies to the mapped stream. Any other
  context length reverts via `abi.decode` (fail-closed).
- `maxSpendPerTx` remains a secondary limit only; the fix does not
  rely on it.

**`contracts/GasStreamController.sol`**:

- New view `isStreamCancelled(bytes32 streamId) returns (bool)`:
  returns `stream.cancelled`, reverts `StreamNotFound` for an
  unknown id. This is what lets `postOp` distinguish "cancelled"
  from "live with zero accrual" — `accruedQuota` returns 0 for
  both.
- No change to cancellation semantics: `cancelStream` stays
  terminal (`StreamIsCancelled` on a second cancel), accrued quota
  stays forfeited (0, never restored), `spendFromStream` still
  reverts `StreamIsCancelled` on a cancelled stream.

**Verifier spot-check (g) — confirmed in the code:**

- Context construction pins the stream: the `postOp` context is
  `abi.encode(parsed.policyId, userOp.sender, userOpHash,
  _boundStreamId(...))` (128 bytes).
- The cancelled check precedes the portion computation in `postOp`
  (`if (cancelled) revert StreamDebitFailed(streamId,
  actualGasCost);` before `accruedQuota` is read), so a 0-portion
  cancel still reverts.
- The `settled[userOpHash] = true` mark is set before the check but
  a revert rolls back the whole `postOp`, so the mark does not
  survive — confirmed by tests (b), (d), (f), (g) asserting
  `settled == false` after reverts and reverts on every retry.
- `isStreamCancelled` returns the stored `cancelled` flag (not a
  quota-derived value) and reverts on unknown ids.
- Stream ids are `keccak256(abi.encodePacked(policyId, user,
  streamCounter))` — see the residual edge note below.

#### Regression tests — `tests/regression/RemediationR1.t.sol` (7 tests)

| Test | Scenario | Result |
|---|---|---|
| (a) `test_r1_streamCancelledBeforeValidation` | **Positive control.** Stream cancelled BEFORE validation → binds `bytes32(0)`, settles base-only (`streamPortion: 0, basePortion: COST`), budget moves by exactly COST, no quota restoration over time | PASS |
| (b) `test_r1_streamCancelledAfterValidationBeforeInclusion` | **The R-1 case.** Cancel after validation → `postOp` reverts `StreamDebitFailed(streamId, COST)`; retry in `postOpReverted` mode reverts again; both ledgers and budget untouched; no `settled` mark | PASS |
| (c) `test_r1_streamCancelledImmediatelyBeforeExecution` | Cancel at the last moment (600 s queued, still inside the 900 s validity window, 0.7 ether accrued) → reverts; forfeited amount exact | PASS |
| (d) `test_r1_streamCancelledWithConcurrentRequests` | Two ops validated in the same window, both revert after cancel; a third op validated AFTER the cancel settles base-only (contrast leg — the denial is about the validation-time pin, not the cancellation per se) | PASS |
| (e) `test_r1_streamReconfiguredDuringWindow` | Pause-then-cancel inside the window → reverts; pause-then-unpause control leg settles exactly (50 s paused accrues nothing, stream takes full COST, base 0) | PASS |
| (f) `test_r1_baseFallbackAttemptAfterCancellation` | Adversarial: normal op, 0.5 ether large op, `opReverted`-mode op, and a LEGACY 96-byte context all revert `StreamDebitFailed`; link still points at the cancelled stream; post-cancel op settles base-only | PASS |
| (g) `test_r1_repeatedCancellationAndReplay` | Cancel is terminal (second cancel reverts `StreamIsCancelled`; cancelling a nonexistent stream reverts `StreamNotFound`); every replay of the same op reverts in both modes; no quota restoration after 30 days; `spendFromStream` reverts even for the authorized spender | PASS |

**Result: 7 passed, 0 failed.** The previously-failing adversarial
test `test_adv_stream_cancelledMidFlightPostOpReverts`
(`tests/attacks/RemediationAdversarial.t.sol`) also now passes.

**Before / after behaviour:**

| Scenario | Before (Phase 3.1) | After (R-1 fix) |
|---|---|---|
| Stream cancelled after validation, before inclusion | `postOp` settles `streamPortion: 0, basePortion: COST` — silent base fallback | `postOp` reverts `StreamDebitFailed(streamId, actualGasCost)`; neither ledger moves; retry reverts again |
| Stream cancelled before validation | Base-only settle (accrued reads 0) | Base-only settle (binds `bytes32(0)`) — unchanged, pinned by positive control (a) |
| Stream paused then cancelled in the window | Silent base fallback | Reverts `StreamDebitFailed` |
| Stream paused then unpaused in the window | Settles exactly | Settles exactly — unchanged |
| Unlink/re-link (`setStream`) in the window | Settlement follows the NEW mapping (reroute) | Settlement follows the PINNED stream (no reroute) |
| Legacy 96-byte context, stream cancelled | Settles base-only | Reverts `StreamDebitFailed` (R-1 check applies to the mapped stream) |
| Live stream drained to 0 by a concurrent op | Settles base-only remainder | Settles base-only remainder — unchanged (accepted race, bounded by one `maxSpendPerTx`) |
| Correctly wired stream, no cancel | Stream debited, base 0 | Unchanged |

**Pre-fix failure claim — how it was checked.** The repo has no
pre-fix snapshot (no git history), so the claim "6/7 fail on old
code, (a) passes" was verified by code inspection, not by executing
old code: the ONLY revert path for a cancelled-mid-flight op is the
new `if (cancelled) revert StreamDebitFailed(...)` line — without
it, `postOp` settles base-only by construction (`streamPortion = 0`,
debit skipped, `basePortion = full cost`). Tests (b)–(g) all expect
`StreamDebitFailed` reverts, so each would fail on old code with
"next call did not revert as expected"; test (a) expects the
base-only settle the old code already produced. The test file's own
header documents the same old-code outcome per test.

#### Residual edge (documented, not fixed — verifier agrees)

Stream ids are `keccak256(policyId, user, streamCounter)` **per
controller instance**, so a different controller instance can mint
the same id for the same policy/user (same counter). `setStreamController`
is `onlyOwner`, but if the owner re-pointed the paymaster at such an
instance mid-flight, `postOp` would call `isStreamCancelled` /
`spendFromStream` on the NEW controller and debit a same-user /
same-policy stream there. The verifier confirms the edge is real
mechanically, and agrees with leaving it documented-unfixed: it
requires a trusted-owner action inside the validation→inclusion
window AND a colliding stream id on the new controller AND the new
controller authorizing the paymaster as spender — three contrived
preconditions, no user-side attacker path. Binding the controller
address into the pinned context would close it; that is a possible
follow-up hardening, not a blocker for Phase 6.

#### Notes (not gaps)

- **Foreign controllers without `isStreamCancelled`.** The
  `try/catch` around the read sets `cancelled = false` for a
  controller that does not implement it, and the debit below stays
  authoritative (`spendFromStream` reverts on a cancelled stream
  whenever the portion is nonzero). For the project's own
  `GasStreamController` the read is implemented, so the R-1 check is
  authoritative there. A foreign controller whose `accruedQuota`
  returns 0 for a cancelled stream would still fall back to base
  on the zero-portion path — the same limitation Defect 1 had for
  foreign controllers; out of scope for this remediation, which pins
  behaviour against the project's own controller.
- **Legacy-context reroute.** A legacy 96-byte context reads the
  CURRENT `streamOf` mapping, so an op validated before the upgrade
  could still be rerouted by an unlink/re-link — but the R-1
  cancelled check still applies to the mapped stream. Bounded to
  pre-upgrade in-flight ops; not a live risk after the upgrade.

---

---

## Defect 1 — Stream wiring fails silently (infinite stream quota)

### Original vulnerability

A stream linked via `paymaster.setStream(policyId, user, streamId)` was
treated as an *optional* top-up. Validation advertised the stream's accrued
quota (`base remaining + stream accrued`), but `postOp` debited the stream
inside a `try/catch` and, on failure, silently charged the **whole** spend
to the base ledger. If the deploy step `stream.setSpender(paymaster, true)`
was missed (or later revoked), the stream was never debited: the same
accrued amount could be "spent" forever, bounded only by the per-user base
cap — effectively infinite stream quota, with the base ledger absorbing
spends it was never sized for.

### Root cause

Two halves of one design error: (1) validation counted quota the
settlement path could not collect; (2) `postOp` swallowed the debit
failure instead of failing loudly. The stream controller authorizes
spenders explicitly (`onlySpender`), and the paymaster was never
authorized by default — so the "happy path" itself was the broken one.

### Code changes

**`contracts/GasPassPaymaster.sol`**

- New errors: `StreamControllerNotConfigured`, `StreamControllerInvalid`,
  `StreamSpenderNotAuthorized(bytes32 streamId, address spender)`,
  `StreamNotFound(bytes32 streamId)`, `StreamDebitFailed(bytes32 streamId, uint256 amount)`.
- New helper `_streamWiringStatus(policyId, user)` — single source of truth.
  Returns `Ok` when no stream is linked; otherwise checks, in order:
  controller configured and has code → `authorizedSpenders(paymaster)` reads
  `true` (a reverting read means `ControllerInvalid`) → `accruedQuota(streamId)`
  readable (a revert means `StreamNotFound`).
- `_requireStreamWiring(policyId, user)` — called from `_checkSpending`
  (validation check 8–10 path); reverts with the matching error above.
- `_isStreamWiringOk(policyId, user)` — boolean version used by the
  advisory `evaluateSponsorship`, so the SDK never advertises stream quota
  that `postOp` could never debit.
- `postOp`: a linked stream is now a **mandatory dependency**. If the
  controller is missing/codeless it reverts `StreamControllerNotConfigured`;
  if `accruedQuota` reverts it reverts `StreamNotFound`; if
  `spendFromStream` reverts it reverts `StreamDebitFailed`. The base ledger
  **never** absorbs a stream debit on the failure path. A reverted `postOp`
  rolls back the whole settlement (including the `settled` idempotency
  mark), so the EntryPoint's one retry with mode `postOpReverted` can still
  settle if the wiring is fixed in between; a persistent failure leaves the
  spend unrecorded in **both** ledgers — loud, and visible via the
  EntryPoint's `PostOpReverted` event. (Trade-off, documented in the code:
  the sponsor was already charged by the EntryPoint, so a failed settlement
  understates spend rather than overstating it; this is the fail-loud
  choice, not a silent one.)
- The stream split itself is unchanged and exact: the stream absorbs
  `min(actualGasCost, streamAvailable)` first, the base ledger absorbs the
  remainder, and `recordSpend` is always called (even with 0) so tx counts
  stay exact.

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| Stream linked, paymaster never authorized as spender | Validation passes; `postOp` charges base ledger; stream never debited (infinite quota) | Validation reverts `StreamSpenderNotAuthorized`; nothing spent anywhere |
| Stream controller set to `address(0)` after linking | Validation counts stream as 0; `postOp` charges base | Validation reverts `StreamControllerNotConfigured` |
| Controller is an EOA (no code) | Treated as "no stream"; base absorbs | Validation reverts `StreamControllerNotConfigured` |
| Controller is a live contract that is not a stream controller | Treated as "no stream" | Validation reverts `StreamControllerInvalid` |
| Linked stream ID does not exist | Validation counts 0; base absorbs | Validation reverts `StreamNotFound` |
| Spender revoked / stream paused / controller removed **after** validation | `postOp` swallows the debit failure; base absorbs | `postOp` reverts `StreamDebitFailed` / `StreamControllerNotConfigured`; neither ledger moves |
| Stream cancelled **after** validation | (same silent fallback) | **Fixed — see Finding R-1 (CLOSED) above**: `postOp` reverts `StreamDebitFailed`; neither ledger moves |
| Correctly wired stream | Stream debited, base sees 0 | Unchanged (positive control passes) |

### Regression tests — `tests/regression/Remediation.t.sol` (10 of 17)

- `test_regression_stream_unwiredValidationReverts`
- `test_regression_stream_zeroControllerValidationReverts`
- `test_regression_stream_eoaControllerValidationReverts`
- `test_regression_stream_wrongContractControllerValidationReverts`
- `test_regression_stream_nonexistentStreamValidationReverts`
- `test_regression_stream_revokedSpenderPostOpReverts`
- `test_regression_stream_controllerRemovedPostOpReverts`
- `test_regression_stream_pausedMidFlightPostOpReverts`
- `test_regression_stream_unwiredEvaluateIneligible`
- `test_regression_stream_wiredStillDebitsStream`

**Result:** all 10 pass. The verifier additionally confirmed the
accounting split independently (adversarial test
`test_adv_stream_splitAccountingExact`: accrued 0.1 ether, cost 0.25 ether
→ stream 0.1 ether, base 0.15 ether, sum exactly 0.25 ether; policy spent
is base-only; stream drained to 0) and that repeated ops deplete budget and
quota by exactly the sum of actual costs
(`test_adv_budgetQuotaAccountingHoldsOverManyOps`, 4 ops).

---

## Defect 2 — Timestamp underflow panics the defender's rate reads (0x11)

### Original vulnerability

`SelfDefendingController.getSpendRate` / `getFailureRate` summed
1-minute buckets with `currentBucket - i` and no floor. At small
`block.timestamp` (e.g. a fresh chain / genesis, `currentBucket = 0`) any
window requesting more buckets than exist (`buckets = window/60 + 1`)
underflowed and **panicked with 0x11**, reverting the call. Because the
paymaster's first validation check calls the defender (`isPaused` /
`isCircuitBreakerTripped`) and `evaluateAndTrip` calls `getSpendRate`
internally, a panic in a view function could break liveness checks and
any monitoring that reads rates.

### Root cause

Unchecked unsigned subtraction `currentBucket - i` in a loop whose bound
(`window/60 + 1`, up to 1,441 buckets for the 1-day max window) is
independent of the current bucket index.

### Code changes

**`contracts/SelfDefendingController.sol`** — `getSpendRate` and
`getFailureRate` only:

```solidity
for (uint256 i = 0; i < buckets; i++) {
    // Buckets below 0 do not exist: stop instead of underflowing.
    if (i > currentBucket) break;
    total += _spendPerMinute[currentBucket - i];
}
```

Missing buckets contribute 0; the loop stops at bucket 0. No other
behaviour changed (window cap of 1 day, `ZeroWindow` / `WindowTooLong`
reverts, and the `buckets = window/60 + 1` convention are unchanged).

The audit claim that "every other timestamp subtraction across all 8
contracts is guarded" was **independently re-checked** by the verifier
(all subtraction sites):

| Site | Guard |
|---|---|
| `GasStreamController._accruedTotal` — `windowEnd - startTime` | Early return `0` when `windowEnd <= startTime` |
| `GasStreamController._accruedTotal` — `rawElapsed - paused` | Ternary `rawElapsed > paused ? ... : 0` |
| `GasStreamController._pausedOverlap` — `end - start` | Ternary `end > start ? ... : 0` |
| `GasStreamController.accruedQuota` — `accrued - spent` | Early return `0` when `accrued <= spent` |
| `GasStreamController.spendFromStream` — `available - amount` (event) | Revert `InsufficientAccruedQuota` when `amount > available` |
| `GasPassRegistry.getRemainingQuota/Budget/DailySpend/DailyTx/WindowTx` | Saturating ternaries (`spent >= cap ? 0 : cap - spent`) |
| `GasPassPaymaster.postOp` — `actualGasCost - streamPortion` | `streamPortion = min(actualGasCost, streamAvailable)` by construction |
| `SelfDefendingController.getSpendRate/getFailureRate` — `currentBucket - i` | **Fixed by this defect (break at bucket 0)** |

No unguarded subtraction remains in the contracts.

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| `getSpendRate(60)` / `getFailureRate(policy, 60)` at `t = 1` | Panic 0x11 | Returns 0 |
| Same reads at `t = 0` | Panic 0x11 | Returns 0 |
| Max 1-day window at genesis | Panic 0x11 | Returns 0 |
| `evaluateAndTrip()` at `t = 1` with a threshold set | Panic 0x11 | Returns `false`, breaker untripped |
| Spend recorded at `t = 30`, read at `t = 30` | (reachable only if no panic) | Counted: 120 ether / 60 s = 2 ether/s; 1-day window floors correctly |
| Warp back to `t = 100` after spends at `t = 1.7e9` | Panic risk / wrong data | Returns 0 (future spends do not leak into the past) |
| Stream accrual before `startTime` | Already 0 (guarded) | Still 0 (pinned by regression test) |
| Paymaster validation at `t = 1` | Panic risk on defender path | Passes; `validUntil = 1 + 900` |

### Regression tests — `tests/regression/Remediation.t.sol` (7 of 17)

- `test_regression_defender_genesisTimestampRates`
- `test_regression_defender_timestampZeroRates`
- `test_regression_defender_smallTimestampSpendCounted`
- `test_regression_defender_warpBackBeforeSpends`
- `test_regression_defender_evaluateAndTripAtGenesis`
- `test_regression_stream_accrualBeforeStartIsZero`
- `test_regression_paymaster_validationAtTinyTimestamp`

**Result:** all 7 pass. The verifier additionally swept every timestamp
0–2000 (step 37) × windows {1, 60, 61, 3600, 86399, 86400} through both
rate reads with no panic, and verified bucket 0 is still counted (a spend
recorded at `t = 0` reads back at `t = 0` and ages out at `t = 120`,
consistent with the `buckets = window/60 + 1` convention — a 60 s window
at `t = 60` sums buckets 1 and 0).

---

## Defect 3 — Entitlement check reverts on codeless / invalid tokens

### Original vulnerability

`GasPassRegistry.checkEntitlement` wrapped `balanceOf` in `try/catch`,
but a high-level call to an address **without code** (EOA /
not-yet-deployed / misconfigured token address) reverts in the caller and
is **not** caught by `try/catch` — solc emits the `extcodesize` check
outside the try region. So a misconfigured `entitlementToken` made the
entire validation revert with a raw error instead of a clean
`EntitlementInvalid` denial, and a token that could not prove its expiry
was treated as valid on balance alone (see Defect 4).

### Root cause

Missing pre-call code check, and no interface for reading the token's
expiry — the registry only knew `balanceOf`.

### Code changes

**`contracts/GasPassRegistry.sol`**

- New interface `IGasPassEntitlementToken { function tokenExpiry(uint256 tokenId) external view returns (uint256); }`
- `checkEntitlement` now, in order: policy active → user authorized →
  `entitlementTokenId == 0` means no entitlement required (true) →
  token address `0` returns false → **`token.code.length == 0` returns
  false** (the fix: a codeless token fails closed instead of reverting
  the caller) → `try balanceOf` (revert → false; 0 → false) →
  `try tokenExpiry` (revert / missing selector → false, i.e. a generic
  ERC-1155 that cannot prove its expiry is **unsupported**).
- The function never reverts for NFT reasons; it returns `false`. The
  paymaster converts that into the clean `EntitlementInvalid(policyId,
  user)` revert at validation check 5.

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| Entitlement token is an EOA | `checkEntitlement` **reverts** (raw, uncaught) | Returns `false`; paymaster reverts `EntitlementInvalid` |
| Token is a live contract with no `balanceOf` | Returns `false` (try/catch) | Returns `false` (unchanged) |
| Token has `balanceOf` but no `tokenExpiry` (generic ERC-1155) | Returns **true** (balance only) | Returns `false` (expiry unverifiable → unsupported) |
| Token's `balanceOf` reverts | Returns `false` | Returns `false` (unchanged) |
| Token's `tokenExpiry` reverts | (no expiry read existed) | Returns `false` |
| User holds a different token ID than the policy requires | Returns `false` | Returns `false` (unchanged) |
| User holds the token but is not authorized under the policy | Returns `false` | Returns `false` (unchanged — possession alone is never sufficient) |

### Regression tests — `tests/regression/RemediationEntitlement.t.sol` (5 of 10)

- `test_regression_defect3_eoaTokenReturnsFalse`
- `test_regression_defect3_nonERC1155ContractReturnsFalse`
- `test_regression_defect3_balanceOfOnlyTokenReturnsFalse`
- `test_regression_defect3_wrongTokenIdReturnsFalse`
- `test_regression_defect3_unauthorizedHolderReturnsFalse`

**Result:** all 5 pass. The verifier additionally proved the
reverting-`tokenExpiry` case (`MockRevertingExpiryToken`: `balanceOf`
returns 1, `tokenExpiry` always reverts → `false`), the
reverting-`balanceOf` case, and the token-address-is-the-paymaster case —
all return `false` without reverting.

---

## Defect 4 — NFT expiration never enforced

### Original vulnerability

`checkEntitlement` read only `balanceOf > 0` and never read
`tokenExpiry`, so an expired entitlement kept sponsoring indefinitely.
Expiry existed as a field on the NFT (`tokenExpiry`, set by admin) but
nothing on the sponsorship path consulted it.

### Root cause

The entitlement check treated possession as sufficient; expiry was
enforced nowhere at validation time (only minting an already-expired type
was blocked).

### Code changes

**`contracts/GasPassRegistry.sol`** — `checkEntitlement` (see Defect 3):
after the balance check it reads `tokenExpiry(policy.entitlementTokenId)`
via `IGasPassEntitlementToken` and returns `false` when
`expiry != 0 && block.timestamp > expiry`. Boundary is **exclusive**:
valid *through* the expiry timestamp (`block.timestamp == tokenExpiry`
is still valid), expires at `tokenExpiry + 1` — the same convention as
policy expiry, authorization expiry, and `GasPassNFT.isExpired`
(`expiry != 0 && block.timestamp > expiry`).

**`contracts/GasPassNFT.sol`** — no logic change was needed; the verifier
confirmed the properties the fix relies on:

- `tokenExpiry` is **per token type** (`mapping(uint256 => uint256)`),
  written **only** by `setTokenExpiry`, which is
  `onlyRole(DEFAULT_ADMIN_ROLE)`. No transfer, mint, or burn path writes
  it, and the `_update` hook does not touch it.
- Transfers of an expired type revert (`TokenExpired`) in `_update`;
  minting an expired type reverts (`TokenExpired`) in `mintEntitlement`;
  burns remain allowed while paused/expired (admin revocation path).
- `gift` / `safeTransferFrom` / `safeBatchTransferFrom` therefore cannot
  reset, extend, or bypass expiry — expiry travels with the token type,
  and every holder of that type is cut off at the same instant.

### Before / after behaviour

| Scenario | Before | After |
|---|---|---|
| Entitlement expired (`now > tokenExpiry`) | `checkEntitlement` returns **true**; sponsorship continues | Returns `false`; paymaster reverts `EntitlementInvalid`; advisory `evaluateSponsorship` returns ineligible |
| Exactly at `tokenExpiry` | True | **True** (exclusive boundary — valid through the expiry second) |
| One second past expiry | True | False |
| Token type with `tokenExpiry == 0` (no expiry) | True | True (never-expiring entitlements unaffected, incl. +365 days warp) |
| Entitlement transferred to a second wallet, then expiry passes | New holder keeps sponsoring | New holder cut off too; `tokenExpiry` unchanged by the transfer |
| Transfer attempted **after** expiry | (allowed) | Reverts `TokenExpired` (`gift`, `safeTransferFrom`, `safeBatchTransferFrom`) |
| Non-admin tries `setTokenExpiry` to extend expiry | (not applicable — expiry unenforced) | Reverts (AccessControl); expiry unchanged |
| Mint of an expired type after expiry | (allowed) | Reverts `TokenExpired` |

### Regression tests — `tests/regression/RemediationEntitlement.t.sol` (5 of 10)

- `test_regression_defect4_expiredEntitlementReturnsFalse`
- `test_regression_defect4_boundaryAtExpiryStillValid`
- `test_regression_defect4_paymasterRejectsExpiredEntitlement`
- `test_regression_defect4_transferredThenExpiredReturnsFalse`
- `test_regression_defect4_noExpiryTokenStillValid`

**Result:** all 5 pass.

---

## New adversarial tests (Sergeant 3, independent)

File: `tests/attacks/RemediationAdversarial.t.sol` — 17 tests, written by
the verifier to attack the fixed code. Each test states the attack, then
asserts the fixed behaviour.

| Test | Attack | Result |
|---|---|---|
| `test_adv_stream_unwiredRepeatedOpsNeverSpend` | 5 sponsored ops with paymaster never authorized as spender | PASS — all 5 revert; both ledgers stay 0 |
| `test_adv_stream_lyingControllerPostOpReverts` | Controller that claims authorization + huge quota but whose debit always reverts | PASS — validation fooled, `postOp` reverts `StreamDebitFailed`, base absorbs 0 |
| `test_adv_stream_cancelledMidFlightPostOpReverts` | Stream cancelled between validation and `postOp` | **FAIL — see Finding R-1** (historical Phase 3.1 result; **now PASSES** after the R-1 fix — see the R-1 remediation section at the top of this document) |
| `test_adv_stream_splitAccountingExact` | Cost (0.25 ether) > accrued stream (0.1 ether) | PASS — stream 0.1, base 0.15, sum exactly 0.25 |
| `test_adv_stream_postOpRetryDoesNotDoubleCount` | `postOp` retried with the same userOpHash (postOpReverted path) | PASS — debited once |
| `test_adv_budgetQuotaAccountingHoldsOverManyOps` | 4 ops; budget/quota must fall by exactly the sum of costs | PASS — exact |
| `test_adv_defender_noPanicAcrossSmallTimestamps` | Timestamps 0–2000 × windows {1, 60, 61, 3600, 86399, 86400} through both rate reads | PASS — no panic anywhere |
| `test_adv_defender_bucketZeroSpendStillCounted` | Spend recorded at `t = 0`; read back at `t = 0/59/60/120` | PASS — bucket 0 counted, ages out at `t = 120` per the `+1` bucket convention |
| `test_adv_defender_evaluateAndTripAtZeroNoPanic` | `evaluateAndTrip` at `t = 0` with threshold set | PASS — returns `false`, breaker untripped |
| `test_adv_entitlement_revertingExpiryReturnsFalse` | Token with good `balanceOf` but always-reverting `tokenExpiry` | PASS — `false`, paymaster `EntitlementInvalid` |
| `test_adv_entitlement_revertingBalanceReturnsFalse` | Token with reverting `balanceOf` | PASS — `false` |
| `test_adv_entitlement_paymasterAsTokenReturnsFalse` | Token address set to the paymaster contract itself | PASS — `false` |
| `test_adv_expiry_survivesTransferChain` | Expiry reset attempt via 3-hop gift chain | PASS — `tokenExpiry` unchanged; all holders cut off at expiry |
| `test_adv_expiry_nonAdminCannotExtend` | Attacker and holder call `setTokenExpiry` to extend | PASS — both revert; expiry unchanged |
| `test_adv_expiry_batchTransferAfterExpiryReverts` | `safeBatchTransferFrom` after expiry | PASS — reverts `TokenExpired` |
| `test_adv_expiry_mintAfterExpiryReverts` | Fresh mint of the expired type after expiry | PASS — reverts `TokenExpired` |
| `test_adv_expiry_transferredHolderCutOffAtPaymaster` | Transferred holder sponsors at expiry, then 1 s past | PASS — valid at expiry, `EntitlementInvalid` at expiry + 1 |

**16 of 17 pass. The 1 failure was NOT edited to pass — it is the
evidence for Finding R-1.**

---

## Remaining gaps and findings

### Finding R-1 (CLOSED 2026-12-07) — Cancelled stream mid-flight silently fell back to the base ledger

**Severity:** medium-low. **Status:** CLOSED — fixed by the
PINNED-AUTHORIZATION design and independently verified; see the
"R-1 remediation" section at the top of this document for the attack
sequence, root cause, fix design, regression tests, before/after
behaviour, and verification results. The original evidence below is
kept as the historical record of the gap; the failing adversarial
test `test_adv_stream_cancelledMidFlightPostOpReverts` now passes.

**Evidence.** `GasStreamController.accruedQuota` returns 0 for a cancelled
stream (`if (stream.cancelled) return 0`). In `GasPassPaymaster.postOp`,
`streamPortion = min(actualGasCost, streamAvailable)` is therefore 0, and
the debit is skipped entirely (`if (streamPortion > 0)`), so
`spendFromStream` is never called and never reverts. The full cost lands
on the base ledger with no error. Trace from the failing adversarial test
(`forge test --match-test test_adv_stream_cancelledMidFlightPostOpReverts -vvvv`):

- Op 1 (stream live): `SpendSettled(..., streamPortion: 0.00032 ether, basePortion: 0)` — correct.
- Stream cancelled; op 2 validated earlier, `postOp` called:
  `SpendSettled(..., streamPortion: 0, basePortion: 0.00032 ether)` — the
  base ledger silently absorbed the whole cost. Expected:
  revert `StreamDebitFailed`.

**Why it matters.** Validation counted the stream's accrued quota when
admitting the UserOp, so the base ledger can be overshot beyond the cap
validation believed it had. This is the same failure mode Defect 1 was
supposed to close ("the base ledger NEVER silently absorbs a stream
debit"), reached through a different state change — and it is treated
inconsistently with the neighbouring cases: a stream *paused* mid-flight
reverts `StreamDebitFailed` (because `spendFromStream` reverts when
paused and the portion is still > 0), a stream *cancelled* mid-flight
does not.

**Bounding factors (why medium-low, not critical).** Cancelling requires
the stream owner (trusted admin role) to act inside the narrow
validation→inclusion window, and the overshoot is bounded by one
`maxSpendPerTx` — the same bound as the already-accepted
validation-vs-inclusion race. Cancelling *before* validation is safe
(accrued reads 0, validation uses base only). No user-side attacker can
trigger this; it needs an owner action or owner-key compromise.

**Suggested fix (implemented 2026-12-07 — see the R-1 remediation
section at the top of this document).** In `postOp`, when a stream is
linked, read the stream state (or attempt the debit) even when the
accrued portion is 0: if the stream is cancelled, revert (e.g.
`StreamDebitFailed` or a dedicated `StreamCancelled` error) instead of
treating "stream now worth 0" as "base pays everything". The same
reasoning applies to any path where the stream's accrued value drops to
0 between validation and settlement for a reason other than legitimate
concurrent spending.

### Notes (not gaps)

- **Rate-window `+1` bucket convention.** `getSpendRate` / `getFailureRate`
  sum `window/60 + 1` buckets, so a 60 s window at `t = 60` still includes
  bucket 0. This is pre-existing intended behaviour, not a defect — the
  verifier's bucket-age-out expectation was corrected to match it (the
  spend ages out at `t = 120`, verified).
- **Failed `postOp` leaves spend unrecorded in both ledgers.** Intended
  fail-loud design (see Defect 1): the sponsor was already charged by the
  EntryPoint, so a reverted settlement understates rather than
  mis-attributes spend. Visible via `PostOpReverted`; the EntryPoint
  retries once.
- **Validation-vs-inclusion race remains** (two validated UserOps can
  overshoot a quota/budget by up to one `maxSpendPerTx`). Known, bounded,
  accepted per the design — unchanged by this remediation and not
  re-litigated here.

## Verdict

Defects 1, 2, 3, and 4 are **fully verified fixed**, and Finding R-1
is **closed**: the claimed code is present, all 27 pre-existing
regression tests pass, all 17 adversarial tests pass (including the
previously-failing `test_adv_stream_cancelledMidFlightPostOpReverts`),
and the 7 new R-1 regression tests pass. Full suite: **275 passed, 0
failed** (`forge test`, default fuzz runs; also 275 passed at
`--fuzz-runs 1000`), 8 invariants green at 1,000 runs (~500,000
handler calls, 0 reverts), Attack Arena 10/10, budget/quota
accounting exact with no regression.

**Phase 6 (SDK) is unblocked on the security side:** R-1 and all four
Phase 3.1 defects are fixed and independently verified. Two
documented items remain open but are not Phase 6 blockers: (1) the
residual controller-repoint edge (a different controller instance
minting the same stream id — requires a trusted-owner action plus a
colliding stream plus spender authorization; binding the controller
address into the pinned context would close it as follow-up
hardening); (2) the bundler and Pharos Atlantic compatibility
blockers, documented separately in `docs/BUNDLER.md` and
`docs/PHAROS_COMPATIBILITY.md`, which still gate any real deployment
and are unchanged by this remediation. No deployment has been done
and none is authorized by this verification.

### Phase 7 verdict (2026-12-07)

Findings 1 and 2 are **fixed and verified**: the postOp gas reserve is
priced at validation (floors 300k/500k, enforced with new revert
errors) and recorded at settlement (`settledCost = actualGasCost +
reserve × fee`, reported in `SpendSettled.postOpGasReserveCost`); the
harness declares the realistic 300k/500k profile and the measured gas
is documented in `docs/GAS_REPORT.md`. Fresh re-verification confirms
R-1 and defects 1–4 are **still FIXED** (no re-openings). Full suite:
**297 passed, 0 failed** (also 297 at `--fuzz-runs 1000`), **9
invariants green at 1,000 runs (500,000 handler calls, 0 reverts)**,
Attack Arena 10/10 + adversarial 17/17, budget/quota accounting exact
under the corrected (reserve-inclusive) accounting.

**Remaining security blockers / notes (Phase 7):**

1. **Residual, inherent to ERC-4337:** a `postOp` that reverts in BOTH
   modes (first attempt + the EntryPoint's one `postOpReverted`
   retry) leaves the charge unrecorded in the quota ledgers — a
   reverting `postOp` cannot write state. The failure is loud
   (`StreamDebitFailed` + the EntryPoint's `PostOpReverted`), not
   silent, but monitoring must reconcile the deposit against
   `SpendSettled` + `PostOpReverted`, never against `SpendSettled`
   alone. Unchanged from the Defect 1 / R-1 trade-off; not a new gap.
2. **PostOp floor headroom is 17%** (worst measured 427,431 gas vs the
   500,000 floor). If a future code change makes `postOp` more
   expensive, the gas-profile tests fail loudly — but the floor and
   the reserve must then be re-measured and raised together; the
   reserve is only a valid upper bound while measured postOp gas stays
   below the floor.
3. **The reserve is a deliberate over-record** (upper bound on the
   true postOp charge): the quota/budget ledgers deplete faster than
   the EntryPoint deposit. Sponsors should expect budget consumption
   ~39% higher per op than the pre-fix (under-recording) numbers
   suggested at 1 gwei — that is the corrected figure, not new spend.
4. **Unchanged, still open:** the residual controller-repoint edge
   (see above) and the bundler / Pharos Atlantic compatibility
   blockers (`docs/BUNDLER.md`, `docs/PHAROS_COMPATIBILITY.md`),
   which still gate any real deployment. No deployment has been done
   and none is authorized by this work.

---

## Feature 3 — Sponsorship Trust & Reputation Engine (2026-12-07)

**Scope:** new contract `contracts/TrustRegistry.sol` + dashboard
Trust & Reputation page. No existing contract was modified: the
paymaster, registry, defender, NFT and stream controller are
byte-identical to the Phase 7 state, so the Phase 3.1 four defects,
R-1, Finding 1 (postOp accounting, floors 300k/500k) and Finding 2
are untouched by this feature. Full-suite re-verification below
confirms none re-opened.

### Rule model (no numeric reputation score)

Trust decisions are rule outcomes, never a score. Per policy, the
sponsor/admin configures thresholds (`maxSpendVelocityPerHour`,
`maxQuotaExhaustionsPerDay`, `maxFailuresPerHour`; 0 disables a
trigger) and `allowUnknownTargets` (default false), plus per-target
allowlist/denylist entries. `explainTrust` returns a
`TrustExplanation` naming the lists, the fired triggers, the observed
counters, and the evidence status — the dashboard renders exactly
that. Evidence is labelled verified / incomplete / unverified and is
supplied by the recorder per record; a target with no recorded
evidence reports `unverified`, never a fabricated "verified".

### Fail-closed properties (tested, see below)

- **Denylist always wins over allowlist**, even for a target with a
  clean verified history and passing thresholds. Decision is `Denied`,
  distinct from `NotTrusted`.
- **Unknown targets fail closed**: not allowlisted and
  `allowUnknownTargets == false` → `NotTrusted`, whatever the
  history. Only an explicit per-policy rule allows unknown targets.
- **Thresholds are the only abnormal-usage signal**: spend velocity
  (including the candidate op's own worst-case cost, so an op that
  would itself breach the cap is refused), repeated quota-exhaustion
  (daily count), failure bursts (hourly count). No hidden state, no
  weighting.
- **Recording is recorder-or-admin only** (`TRUST_RECORDER_ROLE`,
  intended for the paymaster). Unprivileged callers cannot launder a
  target with fake clean outcomes or frame one with fake violations.
  Admins can record (emergency path) but cannot silently rewrite
  history: counters are append-only and every record emits an event.
- **Failed outcomes count as spend** toward velocity (Invariant VIII:
  a reverted sponsored op still costs gas), so failures cannot be
  hidden from the velocity trigger by failing.

### What this feature does NOT change (security boundaries)

- The TrustRegistry does **not** enforce sponsorship: it is a
  consultative module. The paymaster's allowlist
  (`policy.allowedTargets`, validation step 6) remains the only
  on-chain target gate. Wiring `evaluateTrust` into paymaster
  validation is a separate, explicitly-approved step — its
  interaction with the validation-vs-inclusion window (a target
  denylisted between validation and inclusion) must be specified
  first, by analogy with R-1. Until then, a trust decision of
  `Denied`/`NotTrusted` is advisory to the SDK/dashboard, not an
  on-chain refusal.
- **Trust is only as good as its recorder**: the contract guarantees
  the decision follows the recorded facts; it cannot verify the facts
  themselves. A compromised recorder (or admin) can feed false
  outcomes. Mitigation is the role separation (recorder cannot
  configure rules/lists; admin actions are events) and off-chain
  reconciliation of `OutcomeRecorded`/`ViolationRecorded` events
  against `SpendSettled` — not a contract guarantee.
- **Hour/day bucket boundaries reset counters**: a burst split across
  two hour boundaries is measured per bucket. Sponsors needing
  cross-boundary detection must watch the violation log off-chain.
- **No cross-policy aggregation and no automatic decay**: a denial
  under one policy does not affect another policy; a denied target
  stays denied until an admin lifts it.

### Tests (new, Feature 3 only)

| Suite | Tests | Result |
|---|---|---|
| `tests/unit/TrustRegistry.t.sol` (unit + fuzz) | 44 | **44 passed, 0 failed** |
| `tests/invariants/TrustInvariants.t.sol` (5 invariants, handler over 2 policies × 3 targets; forge counts the invariant suite as 1 test entry) | 5 invariants | **5 passed, 0 failed** |
| Full suite (`forge test`, default runs) incl. all pre-existing suites | 389 | **389 passed, 0 failed** |
| Full suite at `--fuzz-runs 1000` | 389 | **389 passed, 0 failed** (`forge test --fuzz-runs 1000`, 20 suites, 187.52 s) |

Feature 3 contributes 44 unit tests + 5 invariants (45 test entries
in forge's count) to the full-suite total; the baseline was 297, and
the remaining 47 tests in the 389 total belong to features built
concurrently by other sergeants in the same workspace (Policy
Optimizer / Reservations), not to this feature — they are included in
the full-suite green run above but were not written or individually
verified by Sergeant 3.

No existing test was weakened or modified. Gas overhead of the trust
module (measured, local only): see `docs/GAS_REPORT.md` (Feature 3
section) — `explainTrust` is a view (no transaction cost);
`recordOutcome` / `recordViolation` / config writes are admin or
recorder transactions and never sit on the paymaster validation or
`postOp` hot path, so the Finding 1 floors (300k/500k) are unaffected.

## Feature 2 — Atomic Sponsorship Reservation (2026-12-07)

**Scope:** `contracts/SponsorshipReservation.sol` (new), `contracts/GasPassPaymaster.sol` (reservation wiring only), `app/` Reservation Monitor (new route), docs (§2.6, Invariant X). Local development only. No deployment. No existing test weakened or modified; the harness gains only additive helpers (`deployReservation()`, `buildUserOpForPaymaster()`).

### What it is

A per-UserOp reservation ledger. `reserve()` commits worst-case spending before execution; `markValidated()` records that validation succeeded; `settle()` (paymaster-only, called from `postOp`) reconciles against the ACTUAL settled cost (`actualGasCost + postOpGasReserveCost`, Finding 1) and releases the difference; `release()` / `releaseExpired()` / `markFailed()` free a reservation that will never settle. Keyed by `userOpHash`, expiry max 1 hour, one reservation per hash ever (terminal states are permanent replay protection).

### What is and is NOT atomic — the honest statement

ERC-4337 validation is `view`-only, so NO reservation can be created atomically inside validation and "validation + inclusion" can NEVER be atomic. This feature does not claim otherwise — the non-atomicity is stated in the contract header, the paymaster header (decision 12), ARCHITECTURE.md §2.6, and the Reservation Monitor UI itself. What the layer does: an explicit pre-reservation, created by the SDK or the user in a separate transaction BEFORE the bundler simulates the UserOp, which validation subtracts from available quota (`reservedForExcluding`, own reservation excluded). Two ops that BOTH pre-reserve cannot both be admitted against the same quota. The residual race is unchanged for ops that SKIP pre-reservation (bounded by one `maxSpendPerTx`, Invariant I) and for reservations created after simulation. Adversarial tests pin both sides (see below).

### Security properties (verified by tests)

- **No silent fallback on cancelled streams (R-1 preserved).** `reserve()` reverts on an already-cancelled stream; `settle()` reverts if the stream was cancelled between reservation and settlement; the paymaster's own `_debitStream` R-1 check reverts first in `postOp`. A cancelled stream's reservation stays Reserved until its expiry sweep — cancellation removes quota, never bricks base sponsorship, never creates spending authority.
- **Replay protection.** Duplicate `reserve()` for a hash reverts (`ReservationAlreadyExists`), including after terminal states; second `settle()` reverts; the paymaster's own `settled[userOpHash]` mapping is the second idempotency guard on the `postOpReverted` retry path.
- **Fail-closed validation reads.** A configured-but-unreadable reservation contract reverts validation (`ReservationReadFailed` / `ReservationNotConfigured`) — quota is never overstated by ignoring committed reservations. The advisory path reports ineligible instead.
- **Settle is best-effort in `postOp` (deliberate).** A reservation settle failure (e.g. reserver marked the op failed while it was actually included) emits `ReservationSettleFailed` and settlement proceeds — the money accounting in the registry/stream ledgers is authoritative and is never lost because secondary bookkeeping failed. The reservation record can lag the ledgers after that race; monitoring reconciles via the event.
- **Reserver trust is bounded.** A reserver can only lock quota the user actually has (`amount ≤ available − alreadyReserved`, `amount ≤ maxSpendPerTx`); it cannot spend, move, or lock anyone else's quota. `settle()` is paymaster-only.
- **Finding 1 floors still hold with the layer enabled.** Validation (worst path, with-stream) 218,488 gas < 300,000; postOp (base-only) 436,706 and (with-stream) 427,683 gas < 500,000 — see `docs/GAS_REPORT.md` (Feature 2 section). The floors were NOT raised.
- **Phase 3.1 defects and R-1 unchanged.** The paymaster changes are additive (reservation read in `_checkSpending`, settle call in `postOp` after the stream debit and registry record, advisory deduction in `evaluateSponsorship`). The stream-debit revert path, the pinned-context decode, and all remediation tests are untouched and still pass (full suite below).

### Remaining limitations (not hidden)

- **The race is narrowed, not eliminated.** Unreserved ops race exactly as before; the layer only protects ops that pre-reserve in time.
- **Expired reservations still count until swept.** The aggregate cannot enumerate expired entries on-chain; an off-chain monitor MUST call the permissionless `releaseExpired()`. Until then availability is understated (fail-closed direction), never overstated.
- **Reserve costs gas.** `reserve()` is a separate transaction paid by the reserver/user (~276k gas cold, measured) — not by the sponsor and not inside the UserOp's gas limits.
- **No live verification.** There is no deployment, no bundler, no indexer: the live Reservation Monitor reports UNKNOWN rather than invented rows. The validation-vs-inclusion behaviour is proven only in the local harness (pranked EntryPoint), not against a real bundler/EntryPoint.

### Tests (new, Feature 2 only)

| Suite | Tests | Result |
|---|---|---|
| `tests/unit/SponsorshipReservation.t.sol` (unit + fuzz) | 34 | **34 passed, 0 failed** |
| `tests/attacks/ReservationRace.t.sol` (adversarial races + fuzz) | 9 | **9 passed, 0 failed** |
| `tests/gas/ReservationGas.t.sol` (overhead + floor pins) | 4 | **4 passed, 0 failed** |
| Full suite (`forge test`) incl. all pre-existing suites | 389 | **389 passed, 0 failed** (20 suites; 297 baseline + 45 Feature 3 + 47 Feature 2) |
| Full suite at `--fuzz-runs 1000` | 389 | **389 passed, 0 failed** (all 3 Feature 2 fuzz tests at 1000 runs) |

No existing test was weakened or modified. Gas overhead of the reservation layer (measured, local only): see `docs/GAS_REPORT.md` (Feature 2 section) — validation overhead +27,768 gas (base-only, cold), postOp overhead +75,192 gas (base-only, cold); lifecycle calls are separate transactions (reserve 276,391; markValidated 30,893; settle 98,143; release 65,166) and never sit inside the UserOp's declared gas limits.
