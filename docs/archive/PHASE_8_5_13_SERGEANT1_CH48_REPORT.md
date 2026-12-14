# Phase 8.5.13 — Sergeant 1 Report: CH-48 + Gas

**Scope:** CH-48 (postOp gas inflation via uncapped external calls in
`settlePostOpLedgers`) + gas floors. **Local only, no deployment.**
**Status: GREEN.** Full Foundry suite **804 passed / 0 failed / 2 skipped
(806 total, 55 suites)**; SDK vitest **142/142**. The 11 failures from
Sergeant 2's Run 2 are all fixed, plus 3 further failures found and fixed
during re-sizing (see §3).

**Headline numbers (final):** honest postOp (P84 opReverted) **626,543**
vs the 650,000 floor (headroom 23,457 = 3.61%). Validate worst-case M2
**297,329** (P84's own test) / **294,973** (my fixture) vs the 300,000
floor. Every single-pointer adversarial postOp fits the 650k floor (see
§4). Paymaster **24,557 B (19 B margin under EIP-170)**; library
**20,563 B**.

---

## 1. Exact files changed

### `contracts/GasPassPaymasterLib.sol` — ONLY file changed by S1
(`git diff --stat`: 128 insertions, 18 deletions, vs HEAD `25534e1`.)

**Constants block** (new, lines ~243–322, after the existing
`VALIDATION_*` constants): 13 `POSTOP_*_CALL_GAS` constants plus a
sizing comment (see §2 for the rationale).

| Constant (lines 304–316) | Value |
|---|---|
| `POSTOP_STREAM_IS_CANCELLED_CALL_GAS` | 28,000 |
| `POSTOP_STREAM_ACCRUED_QUOTA_CALL_GAS` | 6,000 |
| `POSTOP_STREAM_SPEND_CALL_GAS` | 48,000 |
| `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` | 196,000 |
| `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` | 30,000 |
| `POSTOP_RESERVATION_HAS_CALL_GAS` | 3,500 |
| `POSTOP_RESERVATION_SETTLE_CALL_GAS` | 85,000 |
| `POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS` | 60,000 |
| `POSTOP_DEFENDER_RECORD_ATTEMPT_CALL_GAS` | 47,000 |
| `POSTOP_DEFENDER_RECORD_FAILURE_CALL_GAS` | 35,000 |
| `POSTOP_REGISTRY_IS_ACTIVE_CALL_GAS` | 3,000 |
| `POSTOP_REGISTRY_GET_AUTH_CALL_GAS` | 6,000 |
| `POSTOP_REGISTRY_CHECK_ENTITLEMENT_CALL_GAS` | 18,000 |
| **Sum of stipends** | **565,500** |

**Call sites** (13 `{gas:}` annotations added, all in
`GasPassPaymasterLib.sol`):

| Line | Call | Stipend |
|---|---|---|
| 860 | `debitStream`: `stream.isStreamCancelled` | 28,000 |
| 867 | `debitStream`: `stream.accruedQuota` | 6,000 |
| 874 | `debitStream`: `stream.spendFromStream` | 48,000 |
| 886 | `detectRevocation`: `registry.isPolicyActiveStored` | 3,000 |
| 894 | `detectRevocation`: `registry.getAuthorization` | 6,000 |
| 903 | `detectRevocation`: `registry.checkEntitlement` | 18,000 |
| 942 | settlement: `registry.recordSpend` | 196,000 |
| 962 | settlement: `registry.recordStreamDailySpend` | 30,000 |
| 991 | settlement: `reservation.hasReservation` | 3,500 |
| 993 | settlement: `reservation.settle` | 85,000 |
| 1016 | settlement: `defender.recordSpend` | 60,000 |
| 1021 | settlement: `defender.recordAttempt` | 47,000 |
| 1044 | settlement: `defender.recordFailure` | 35,000 |

Closer 12 cited 6 uncapped calls; I verified 7 more in the same
function, for **13 call sites total**. No other contract file was touched
by S1. I did **not** touch `GasPassPaymaster.sol`, CH-43, CH-10, C12-01,
C12-02, D-3, or the ledger. I did **not** commit.

**New test file:** `tests/regression/Phase8513Sergeant1CH48.t.sol`
(8 tests, see §5). Scratch probes (`tests/ScratchM2Probe.t.sol`,
`tests/ScratchDefenderCostProbe.t.sol`,
`tests/ScratchStipendProbe.t.sol`) were used during the investigation
and **deleted** before finishing.

---

## 2. How each stipend was measured (refund-aware gross)

All honest costs were measured from the **Foundry trace** (`-vvvv`)
of the P84 worst-case opReverted postOp, in cold/first-write state,
and cross-checked against the base-only
`test_postOp_recordsSpendAndCounts` shape (take the max across shapes).

**The critical correction (v1 → v2).** The trace bracket is **NET**
of the 4,800 gas refund the storage-based `ReentrancyGuard`
(OpenZeppelin v5.5.0, `_status` slot, ERC-7201 namespaced storage)
earns when its `_status` slot is reset (2→1) at the end of a
`nonReentrant` call — but the refund is only realised at transaction
end, so the call needs the **GROSS gas (net + 4,800)** to complete.
Sizing from the net trace value under-sizes every `nonReentrant`
callee by 4,800 and makes it OOG on the unlock SSTORE. That is what
the v1 stipends did, and it caused the 11 failures in S2's Run 2
(see §3). The v2 stipends below are sized on **gross** costs.

| Call | Honest net (trace) | Gross (net + refund) | Stipend | Margin |
|---|---|---|---|---|
| stream.isStreamCancelled | 26,095 cold | 26,095 (view, no guard) | 28,000 | 1,905 |
| stream.accruedQuota | 2,152 warm | 2,152 (view) | 6,000 | 3,848 |
| stream.spendFromStream | 40,808 | 45,608 (+4,800) | 48,000 | 2,392 |
| registry.recordSpend | 191,493 max (187,493 P84 / 191,493 base-only) | 191,493 (not `nonReentrant`) | 196,000 | 4,507 |
| registry.recordStreamDailySpend | 27,799 first-write (see §3b) | 27,799 (not `nonReentrant`) | 30,000 | 2,201 |
| reservation.hasReservation | 2,577 | 2,577 | 3,500 | 923 |
| reservation.settle | 81,627 | 81,627 (not `nonReentrant`) | 85,000 | 3,373 |
| defender.recordSpend | 53,979 | 58,779 (+4,800) | 60,000 | 1,221 |
| defender.recordAttempt | 41,084 | 45,884 (+4,800) | 47,000 | 1,116 |
| defender.recordFailure | 29,173 | 33,973 (+4,800) | 35,000 | 1,027 |
| registry.isPolicyActiveStored | 748 warm (cold 4,748) | 748 | 3,000 | 2,252 |
| registry.getAuthorization | 5,011 | 5,011 | 6,000 | 989 |
| registry.checkEntitlement | 16,320 | 16,320 | 18,000 | 1,680 |

Notes on individual sizing:
- **accruedQuota (6,000):** always follows `isStreamCancelled` in
  `debitStream`, which warms the stream struct; the cold cost
  (~26,095) cannot occur in the fixed call order.
- **isPolicyActiveStored (3,000):** `recordSpend` runs first in the
  settlement body and warms the registry; the cold cost (4,748)
  cannot occur honestly. The 3,000 stipend still covers the warm
  748 with 2,252 margin.
- **Defender stipends were cut** from (62,000 / 49,000 / 37,000) to
  (60,000 / 47,000 / 35,000) to fit the single-defender-burning
  postOp under the 650k floor (see §4). The margins are now thin
  (~1,000–1,200) but the gross costs are deterministic first-write
  maximums (verified identical in the P84 shape and in the
  burning-registry shape: defender recordSpend is 53,979 net in
  both). See §7 for the residual risk and the floor-raise proposal.
- **63/64 forwarding haircut — ruled OUT as a cause in the test
  harness.** I added a temporary `TempGasLeftProbe` event to the
  lib and measured `gasleft = 1,039,961,179` immediately before the
  defender's recordSpend call — the full stipend IS forwarded in
  the harness. (The coordinator's "191,493 forwarded of a 192,500
  stipend" is, in my reading, the registry call's CONSUMPTION
  (191,493), not the forwarded amount — that call succeeded.) The
  63/64 cap could still bind in production (real EntryPoint, postOp
  limit 650k) for late calls if gasleft gets low, but it does not
  explain the test failures. The TempGasLeftProbe event/emit was
  REMOVED.
- **Isolated stipend-threshold probe** (scratch file, since
  deleted): defender recordSpend called directly with an exact gas
  stipend FAILS at 56,000 and at 60,000, SUCCEEDS at 250,000 —
  consistent with gross ~58,779 plus ~1,800 for the cold registry
  read in isolation (~60,579).

---

## 3. Failures found and fixed during re-sizing

### 3a. The 11 failures from S2's Run 2 (v1 refund bug) — FIXED

Full suite Run 2 (S2): **783 passed, 11 failed, 2 skipped**. All 11
were postOp-settlement recording: P84 worst-case ×2, fdef1 ×3,
TN1_N1 ×1, low10 ×2, crit2 spend-rate ×1, checkpoint ×1,
`test_postOp_recordsSpendAndCounts` ×1. Root cause proven by trace:
the defender's recordSpend with the v1 stipend of 56,000 does all
its work, emits `SpendRecorded`, then returns
`[ReentrancySentryOOG]` — out of gas on the reentrancy-sentry
UNLOCK SSTORE — so the subcall reverts and the lib's try/catch
emits `DefenderReportFailed("recordSpend")`, leaving
`defender.getTotalSpent()` at 0. `recordAttempt` (43,000) failed
identically. The v1 stipends were sized from the **net** trace
value; the correct sizing is the **gross** (net + 4,800 refund).
The v2 stipends (§2) fix all 11. Verified: the two P84 worst-case
tests and `test_postOp_recordsSpendAndCounts` pass on v2, and the
full suite is green (§6).

### 3b. 3 further failures found by the full-suite re-run (first-write SSTORE) — FIXED

After the v2 fix the suite showed **801 passed, 3 failed**:
- `test_low10_streamPortionConsumesDailyLedger` — "daily recorded
  full settled cost: 0 != 970000000000000"
- `test_low10_secondStreamOpBlockedByDailyLimit` — "first op
  consumed daily ledger: 0 != 970000000000000"
- `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` —
  "stream portion recorded in daily ledger: 1170000000000000 !=
  300000000000000"

Root cause (proven by trace): `recordStreamDailySpend` was OOGing
at the v1/v2 stipend of 9,000 in the **LOW-10 (stream-only split)
shape**. In that shape `recordSpend` is called with **amount 0**,
so its `_dailySpent += 0` is a no-op and does NOT do the
first-write to the `_dailySpent` slot (both `recordSpend` at
`GasPassRegistry.sol:1003` and `recordStreamDailySpend` at `:1028`
write the same `_dailySpent[policyId][user][currentDay]` slot).
`recordStreamDailySpend` then pays the full first-write SSTORE
(22,100) for a **27,799** total — far above the 9,000 stipend,
which had been sized from the P84 shape's warm-update cost
(7,899, where `recordSpend` with a nonzero amount had already done
the first-write). The checkpoint failure is a cascade of the same
bug: the under-recorded daily ledger lets a later op through that
should have been blocked. Fix: raise
`POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` to **30,000**
(27,799 + 2,201 margin). All 3 tests pass on 30,000. The sizing
comment in the lib records this first-write note.

### 3c. Unresolved tension (recorded honestly)

`spendFromStream` empirically SUCCEEDED at the v1 43,000 stipend
in the P84 test even though its computed gross is 45,608. Either
the refund for `spendFromStream` is smaller than 4,800 or the
trace accounting differs for it. I sized it at 48,000 anyway for
safety; it passes on the full suite.

---

## 4. PostOp floor re-measurement vs ADVERSARIAL pointers

**Harness:** `tests/regression/Phase8513Sergeant1CH48.t.sol`.
Four burning-wrapper mocks (`GasBurningPostOpRegistry`,
`GasBurningPostOpReservation`, `GasBurningPostOpDefender`,
`GasBurningPostOpStream`; fallback-based, raw-returndata proxy
forwarding via assembly, burn loop over `keccak256` with
`burnGas = 200,000`, `burnEnabled` OFF during setup and ON only
for the measured postOp; postOp selectors burn, everything else
forwards). Key design constraint: the state-changing postOp calls
check `msg.sender == policy.paymaster`, so a forwarding wrapper
cannot forward them — the mocks burn (never forward) on those
selectors, which is correct for the adversarial test; views forward
fine. The honest control uses the REAL contracts (P84), never a
wrapper. Fixture replicates P84 test 10 (entitlement + stream
split + reservation + 2-call batch). All measurements are the
opReverted postOp gas (M2 harness, `HARNESS_PM_POST_OP_GAS` =
650,000). **Method:** each test enables burning on exactly one
pointer (or all non-stream pointers), runs the worst-case op, and
asserts the measured postOp is under the 650,000 floor and that
settlement still completes (funding ledger advances, stream
debited).

| Case (final stipends) | Measured postOp | Floor | Headroom |
|---|---|---|---|
| Honest (real contracts) | **626,543** | 650,000 | 23,457 (3.61%) |
| Burning REGISTRY (recordSpend + recordStreamDailySpend burn) | **647,172** | 650,000 | 2,828 |
| Burning DEFENDER (recordSpend + recordAttempt + recordFailure burn) | **649,123** | 650,000 | **877** |
| Burning RESERVATION (hasReservation burns; settle skipped) | **544,607** | 650,000 | 105,393 |
| Burning STREAM (debit reverts) | **112,931** (gas-to-revert) | 650,000 | — |
| Burning REG+RES+DEF (all non-stream) | **585,081** | 650,000 | 64,919 |

**Verdict:** the floor binds against **any SINGLE malicious
pointer** (the realistic CH-48 threat) — the worst single-pointer
case (burning defender) is 649,123, under by 877. The reservation
case is low because a burning `hasReservation` causes `settle` to
be skipped entirely. The burning-stream case reverts the postOp
fail-closed at 112,931 (the stream debit is fail-closed by design,
so a burning stream cannot inflate postOp at all). The
all-non-stream case (585,081) fits because `settle` is skipped
when `hasReservation` burns.

**Caveats (honest):**
- The single-defender margin (877) and the defender stipend
  margins (~1,000–1,200) are **thin**. They are deterministic
  (first-write maximums, verified in two shapes), but any
  unmodelled variance in a defender call's cost would OOG an
  honest call or push the burning-defender total over the floor.
- The **all-pointers-burning aggregate** (base ~131,490 + Σ
  stipends 565,500 = ~696,990) exceeds the 650,000 floor. The
  floor binds against any single pointer but not against all five
  burning simultaneously — which also cannot complete in practice
  because the stream fail-closed reverts first (112,931). **If the
  coordinator wants the floor to bind against the full aggregate,
  raise the postOp floor to 700k** (a coordinator/user decision;
  I did not do it unilaterally, and I did not lower any floor).
- The numbers above are the **measurement regime** (fresh/cold
  state, Foundry harness frame overhead). In production steady
  state the honest SSTOREs are warm, so production postOp is
  lower than the measurement; the measurement is the conservative
  (worst) case.

---

## 5. New regression tests

**`tests/regression/Phase8513Sergeant1CH48.t.sol`** — 8 tests, all
passing (final run: **8 passed, 0 failed**):

1. `test_8513_CH48_honestPostOpUnchanged` — honest worst-case
   postOp 626,543, validate M2 294,973; asserts the honest postOp
   is unchanged and under the floor.
2. `test_8513_CH48_burningRegistryBounded` — burning registry
   postOp 647,172 < 650k; funding ledger (paymaster's own
   `settledSpent`, read via `vm.load`) still advances; stream
   debited.
3. `test_8513_CH48_burningReservationBounded` — burning
   reservation postOp 544,607 < 650k.
4. `test_8513_CH48_burningDefenderBounded` — burning defender
   postOp 649,123 < 650k.
5. `test_8513_CH48_burningStreamRevertsBounded` — burning stream
   reverts fail-closed at 112,931.
6. `test_8513_CH48_burningAllNonStreamBounded` — burning
   reg+res+def postOp 585,081 < 650k.
7. `test_8513_CH48_unstipendedCallBurnsFull` — **fail-on-old-code
   proof:** an unstipended burning `recordSpend` consumes 233,527
   (the full 200k burn + overhead); the same call with the
   196,000 stipend consumes 196,636 — the stipend is the bound.
   The old lib had NO stipend at all (verified by reading HEAD),
   so on the old code every burning call consumed its full burn.
8. `test_8513_CH48_validateM2AfterFix` — validate M2 294,973 <
   300k after the fix.

**Fail-on-old-code evidence (three independent forms):**
- Test 7 above (direct unstipended-vs-stipended proof).
- The 11 S2 Run-2 failures: they failed on the v1 (net-sized)
  stipends and pass on the v2 (gross-sized) stipends — a real
  fail-on-old-code demonstration for the refund fix.
- The 3 low10/checkpoint failures (§3b): they failed on the 9,000
  `recordStreamDailySpend` stipend and pass on 30,000.
- No `git stash` comparison was used (unsafe with two other
  sergeants editing the same repo concurrently).

**Test-artifact note:** the burning tests' validation M2 reads
300,176–318,517 (above the 300k floor) because the forwarding
wrapper adds ~5k–21k of fallback overhead to validation. That is a
**test artifact** (production has no wrapper), not a real problem:
the floor assertion in the test helper was moved so it is asserted
only in the honest tests (real pointers), where M2 is 294,973.
The burning tests assert only that validation SUCCEEDS.

---

## 6. Validate floor re-measurement: M2 vs Method A — VERDICT: floor HOLDS

**Numbers:**
- M2 (P84's own test, `test_p84_postOp_worstCase_opReverted`):
  **297,329**. M2 (my fixture): **294,973**. Both < 300,000.
- Method A: **300,710** — 710 over the floor.
- Binary search (scratch probe, real `handleOps` against the
  canonical EntryPoint v0.7.0 etched from
  `tests/fixtures/entrypoint-v07-runtime.hex`): the minimum
  `paymasterVerificationGasLimit` that passes real `handleOps` is
  **300,000 exactly** (L=300,000 passes; L=297,329 fails;
  L=300,710 passes).

**Why Method A is wrong and M2 is right.** The 300,000 binary-search
threshold is the paymaster's OWN `PmVerificationGasTooLow` check
(`GasPassPaymaster.sol:2702–2706`), not the AA36 meter — confirmed
by a direct-validate probe (L=299,999 reverts
`PmVerificationGasTooLow(299999, 300000)`). So the binary search
proves the AA36 meter is ≤ 300,000 but does not pin it exactly.
The decisive experiment is the access list: `isStreamCancelled`
top-level call #1 = 33,278, #2 = 33,269 (both cold); inner call #1
= 31,111 (cold), #2 = 2,605 (warm). **Foundry resets the access
list between top-level calls from the test contract, so every
P84/M2 measurement IS a cold measurement.** The "fresh setUp =
cold storage" premise in `docs/GAS_REPORT.md`/P84 is CORRECT.
Method A (300,710) overstates the meter by ~710+ gas due to
test-frame overhead (the M2 harness's own gas: prank, arg
encoding; the trace showed ~5,091 of frame overhead in the postOp
measurement). The 710-gas M2-vs-A "breach" is a **measurement
artifact, not a real breach**. Method A is the wrong methodology;
M2 is the better estimate. My own fixture measured validate M2 at
294,973 (vs P84's 297,329) — a 2,356 difference, unexplained,
small; P84's own test still reads 297,329 on the current tree.

**Conclusion:** the validate floor HOLDS in the production-cold
regime. No floor change is needed. (The system works in production
because bundlers simulate cold and set limits from simulation; the
floor gap's concrete effect is `_deriveFunding` (lib line 1492)
pricing validation at the floor.) Do NOT cite the old
`BookkeepingProbe` measurements (29,353 / 33,888) as bookkeeping
cost — they are confounded artifacts.

---

## 7. Sizes before / after

`forge build --sizes` (final, combined tree):

| Contract | Before (baseline, 2026-12-08) | After (final) | Delta |
|---|---|---|---|
| GasPassPaymaster | 24,490 B (86 B margin) | **24,557 B (19 B margin)** | +67 B |
| GasPassPaymasterLib | 20,467 B | **20,563 B** | +96 B |

- The paymaster's +67 B (24,490 → 24,557) is from the **other
  sergeants'** paymaster changes, NOT mine — my changes are
  lib-only (the library is a separate deployed contract linked by
  address), and the paymaster size was already 24,557 B on the
  combined tree before my re-sizing. My stipend-value changes do
  not change the library size (same code, different uint256
  literals).
- **The 19 B paymaster margin is critically thin** — any further
  paymaster addition could breach EIP-170 (24,576 B). Flagged
  prominently for the coordinator.
- Registry 19,976 B; Defender 10,893 B; Reservation 11,154 B;
  Stream 5,694 B; NFT 7,716 B (baseline values, unchanged by S1).

## 8. Full verification (final)

- **Foundry:** `forge test` — **804 passed, 0 failed, 2 skipped
  (806 total), 55 suites.** Baseline was 769/0/2; the total grew
  because S2/S3 added tests. (The last run took ~191 s.)
- **SDK vitest:** **142 passed / 142** (11 test files).
- **P84 worst-case:** validate M2 297,329; postOp opReverted
  626,543 (baseline 626,456; +87 from the stipend forwarding
  overhead — negligible, well within the floor).
- **CH-48 suite:** 8/8 passed (see §4/§5).

## 9. What was NOT fixed and remaining risks (in my scope)

1. **Thin defender stipend margins (~1,000–1,200) and thin
   single-defender floor margin (877).** The gross costs are
   deterministic first-write maximums, but any unmodelled variance
   would OOG an honest defender call or push the burning-defender
   total over the floor. **Proposed fix: raise the postOp floor to
   700k** — this would let the defender stipends carry comfortable
   margins and would cover the all-pointers-burning aggregate too.
   This is a coordinator/user decision; I did not do it.
2. **windowSeconds > 0 gap (unchanged).** A policy with
   `windowSeconds > 0` pays one extra `_windowTxCount` SSTORE in
   `recordSpend` (~+20,000 first-write) that the 196,000 stipend
   does NOT cover. That first op of a new window epoch fails
   best-effort (`SpendRecordFailed` event; funding ledger still
   correct; registry quota under-counted by one op,
   self-correcting on the next op). `defaultPolicy` has
   `windowSeconds: 0`, so no failing test exercises it. Raising
   the floor to 700k would let the stipend cover it.
3. **All-pointers-burning aggregate over the floor** (~696,990 vs
   650,000). The floor binds per-pointer, not against all five
   simultaneously. In practice the stream fail-closed reverts
   first, so the full aggregate cannot complete. Same fix as (1):
   raise the floor to 700k.
4. **spendFromStream refund tension (unexplained).** It succeeded
   at the v1 43,000 stipend though its computed gross is 45,608.
   Sized at 48,000 for safety; passes on the full suite. Worth a
   note for the re-audit, not a blocker.
5. **63/64 forwarding haircut in production.** Ruled out as the
   cause in the harness (full stipend is forwarded), but it could
   still bind in production (real EntryPoint, postOp limit 650k)
   for late calls if gasleft gets low. The re-audit should check
   the late-call gasleft under a real EntryPoint.
6. **Paymaster EIP-170 margin is 19 B.** Any further paymaster
   addition could breach it. Not mine to fix (my changes are
   lib-only), but flagged.
7. **F-S1-1 (a) vs (b) and R-23** are user decisions — not
   decided here. CH-43, CH-10, C12-01, C12-02, D-3, and the ledger
   are other sergeants' scope — not touched.
