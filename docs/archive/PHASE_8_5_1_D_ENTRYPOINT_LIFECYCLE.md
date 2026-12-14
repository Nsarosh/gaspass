# Phase 8.5.1-D — Escrow Design Consistency Audit: EntryPoint v0.7 Lifecycle (Sergeant 1)

- **Project:** Pharos GasPass, Pharos Atlantic Testnet only, chain ID 688689.
- **Status:** DESIGN ONLY, read-only verification. No contract, SDK, script or test was modified. No transaction was broadcast, no PHRS was spent, no private key was used. Nothing was committed by this audit (the coordinator commits).
- **Design under audit:** Option A-P, paymaster-local collateral ledger, commit `2217b3a` (HEAD at time of audit; `git rev-parse HEAD` = `2217b3ae8ff5b7da0c0bfe7455abffc7795fdc00`). Design docs: `PHASE_8_5_1_ESCROW_DESIGN.md`, `PHASE_8_5_1_OPTIONS_COMPARISON.md`, `PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md`, `PHASE_8_5_1_IMPLEMENTATION_PLAN.md`, `PHASE_8_5_1_OPEN_BLOCKERS.md` (all repo root).
- **Invariant under audit (I-E2):** `totalEscrowOutstanding <= entryPoint.balanceOf(paymaster)` — `PHASE_8_5_1_ESCROW_DESIGN.md` §0.3 rule 3 and §4 ("at every block").
- **Scope of this sergeant:** P0 conservation invariant + EntryPoint lifecycle (scenarios 1–11 + critical question).

## 0. Verdict (read this first)

### Verdict: **REFUTED as stated (unconditional). CONDITIONAL form holds only under C1–C5 below.**

I-E2 as the design states it — "at every block, `totalEscrowOutstanding <= entryPoint.balanceOf(paymaster)`" (`PHASE_8_5_1_ESCROW_DESIGN.md` §0.3 rule 3, §4) — **does not hold**. Two independent, reachable counterexamples break it, and both contradict the design's proof sketch (§0.3 rule 3: "settlement decreases escrow by `settledCost` (over-recorded…) while the EntryPoint charges the deposit by actual cost only, so escrow falls *faster* than the deposit — the inequality is preserved in the conservative direction"):

1. **CRITICAL — the postOp-revert drift (scenarios 3, 4, 5, 6, 10).** Every `postOp` that reverts charges the deposit by its full final `actualGasCost` while debiting **zero** escrow. The design's entire treatment of this case rests on a false premise: **canonical EntryPoint v0.7.0 never retries `postOp`**. There is no second attempt, no `postOpReverted`-mode call to the paymaster, and therefore no second chance for `_debitEscrow` to land. One reverted `postOp` with zero float (`deposit == totalEscrowOutstanding`) breaks I-E2 immediately, and the drift is repeatable (see §5 for the exact loop, which is reachable inside the MED-1 threat model). The design acknowledges the drift in §3(g)(3) but its remedy — "reduce the affected policy's spendable headroom off-chain" — is **not enforceable on-chain**: validation reads only on-chain `escrowAvailable`, and no on-chain write-off/repair function exists (by the design's own decision). The same collateral can therefore be spent again after the deposit backing it is gone.
2. **The 10% unused-execution-gas penalty (scenarios 1, 2, 7, 8).** Canonical EntryPoint v0.7.0 charges a penalty of 10% of unused execution gas (`EntryPoint.sol` L1376–1396). The design's proof sketch never mentions it (repo-wide grep for "penalty" returns zero hits). The settled cost over-records postOp gas only; it does **not** cover the penalty, which scales with unused `callGasLimit`. When `callSlack > 9 × postOpSlack`, a **successful** op charges the deposit more than it debits escrow, drifting I-E2 the wrong way. `maxGasPerTx` has no on-chain upper bound (`SponsorshipPolicy.sol:135` requires only `> 0`), so this is reachable with a large-`maxGasPerTx` policy.

The conditional form that **does** hold is stated in §6 (conditions C1–C5). The most load-bearing condition is C1: **no `postOp` ever reverts while charging the deposit** — which is not a condition the design can guarantee, because the revert triggers are reachable by the MED-1 attacker (release-by-user + sponsor withdrawal, §5.2) and by benign owner action (stream pause, 8.5-INFO-7).

### What this does to the design's claims

| Design claim | Status after this audit |
|---|---|
| I-E2 holds "at every block" (ESCROW_DESIGN §0.3, §4) | **REFUTED** — counterexamples in §4 (scenarios 1/3/5/6/10) and §5 |
| "Escrow falls faster than the deposit" (proof sketch, §0.3 rule 3) | **FALSE in general** — penalty arithmetic in §3.4; true only when `0.9·postOpSlack − 0.1·callSlack − overhead ≥ 0` |
| "The EntryPoint retries once with mode `postOpReverted`" (ESCROW_DESIGN §3(g)(2)(3)(6); paymaster header decisions 5, 11; `ARCHITECTURE.md:173`) | **FALSE for v0.7.0** — canonical `IPaymaster.sol:28–30,94` and `EntryPoint.sol:1349–1367` prove the opposite (§2.2) |
| "`PostOpReverted` (EntryPoint)" as a monitor signal (ESCROW_DESIGN §3(g)(3); paymaster header decision 11) | **WRONG SIGNAL NAME/TYPE** — `PostOpReverted` is an *error* (`IEntryPoint.sol:238`); the observable event is `PostOpRevertReason` (`IEntryPoint.sol:140–150`). A monitor watching for a `PostOpReverted` *event* will never fire (§2.3) |
| Invariant (e) exact form under D-1: "N concurrent UserOps can never settle for more than the funded escrow" (ESCROW_DESIGN §3(e)) | **REFUTED as an exact claim** — the bound omits reverted-`postOp` charges. Correct bound: total deposit charge ≤ settled escrow debits + Σ(final `actualGasCost` over reverted ops); the reverted term is unbounded in the number of revert cycles (§4, scenario 10; §5) |
| `test_escrow_postOpRevertIsIdempotent` as specified ("EntryPoint retries, second attempt reverts identically") (ESCROW_DESIGN §3(g)) | **UNEXECUTABLE against the real EntryPoint** — the second attempt never happens. The test must be rewritten (§7) |
| `settled[userOpHash]` idempotency guard "guards the EntryPoint's `postOpReverted` retry path" (paymaster `:578`, `:1838–1841`) | **DEAD JUSTIFICATION, harmless code** — the guard never triggers via the EntryPoint in v0.7; it only guards direct duplicate `postOp` calls, which only the EntryPoint may make and which it never makes twice (§2.2) |
| "A reverting escrow debit costs gas in the `postOpReverted` retry too" (ESCROW_DESIGN §3(g)(6)) | **FALSE** — there is no retry call, hence no retry gas. The failed attempt's gas *is* charged (inside the single cleanup `_postExecution`), but that is one attempt's gas, not a retry's |
| Gas numbers: 650k floor → 9.21% floor-relative headroom; 700k → 15.70% (IMPLEMENTATION_PLAN §5b) | **CONFIRMED** — recomputation agrees (59,896/650,000 = 9.21%; 109,896/700,000 = 15.70%). The floor does **not** clear the ≥10% bar at 650k |

### Secondary findings (do not break I-E2, recorded for the coordinator)

- **S1.** `OPTIONS_COMPARISON.md` §0.4 step 5 says of a failed reservation settle "the reservation stays terminal". Wrong: a reverted `settle()` mutates nothing (`SponsorshipReservation.sol:659–703` mutates only at the end, L690–700), so the reservation stays **Pending/Reserved** (non-terminal). The escrow design §3(g)(5) states this correctly; the two docs contradict each other.
- **S2.** Scenario 7/8 ordering claim verified correct: `_debitEscrow` placed *before* the try/catch `registry.recordSpend` (ESCROW_DESIGN §0.4) means registry/reservation failures cannot un-debit escrow. The existing `postOp` order (`GasPassPaymaster.sol:1824–2010`) supports this placement.
- **S3.** No escrow code exists in the repo: repo-wide grep for `escrow` in `contracts/` and `sdk/src/` returns only the header note at `GasPassPaymaster.sol:375`. `fundPolicy`, `withdrawEscrow`, `creditEscrowFromFloat`, `_debitEscrow`, and the `withdrawFromEntryPoint` gate (§0.3 rules 1–2) are **design-only**. The current `withdrawFromEntryPoint` (`GasPassPaymaster.sol:974–980`) is ungated — the owner can today withdraw the deposit out from under any future escrow claims.
- **S4.** The existing test-suite "proof" of the retry (direct `postOp` calls via `vm.prank(entryPoint)`, `tests/helpers/GasPassHarness.sol:497–500`) proves only that the paymaster *tolerates* mode `postOpReverted` when called directly. No test drives a reverting `postOp` through the real etched EntryPoint `handleOps` (zero `PostOpReverted` references in `tests/integration/EntryPointInclusion.t.sol` and `tests/attacks/*.sol`).

---

## 1. Sources and method

### 1.1 Canonical EntryPoint v0.7.0 — read, not summarized

No vendored `EntryPoint.sol` exists in the repo. The project's `contracts/IEntryPointV07.sol` is a **minimal local interface** (its own header says so, `:3–24`: "OpenZeppelin v5.7.0 does not ship the EntryPoint v0.7 `IPaymaster` interface… These definitions were written against the EntryPoint v0.7.0 specification"). It contains **no** implementation internals — no `handleOps` body, no `_postExecution`, no deposit-charging order. This audit therefore read the canonical source directly:

- `eth-infinitism/account-abstraction`, tag **`v0.7.0`**, `contracts/core/EntryPoint.sol` (1,537 lines), `contracts/core/StakeManager.sol` (277 lines), `contracts/interfaces/IPaymaster.sol` (122 lines), `contracts/interfaces/IEntryPoint.sol` (423 lines) — fetched from `raw.githubusercontent.com/eth-infinitism/account-abstraction/v0.7.0/...` on 2026-12-07.
- Cross-check: the repo's `sdk/node_modules/@account-abstraction/contracts/package.json` reports version `0.7.0` (`sdk/package.json:7`: `"@account-abstraction/contracts": "^0.7.0"`), consistent with the tag read.
- The deployed Atlantic EntryPoint address `0x0000000071727De22E5E9d8BAf0edAc6f37da032` is the canonical v0.7.0 deployment address (per `IEntryPointV07.sol` header and `GasPassPaymaster.sol` header decision 1); no live-chain re-verification was in scope for this read-only audit.

### 1.2 Project code read

- `contracts/GasPassPaymaster.sol` (2,514 lines, HEAD `2217b3a`): `validatePaymasterUserOp` `:1261`, `_checkPolicyAndAuthorization` `:1471`, `_checkGasBoundAndCost` `:1549`, `_checkSpending` `:1604`, `postOp` `:1824–2010`, `_debitStream` `:2017`, `_detectRevocation` `:2075`, `_emitSpendSettled` `:2119`, `_requireReservationIfMandatory` `:2258`, `_reservedForExcluding` `:2283`, `_decodeContext` `:2465`, `depositToEntryPoint` `:966–971`, `withdrawFromEntryPoint` `:974–980`, `getDeposit` `:1030`, floors `VALIDATION_GAS_FLOOR = 300_000` `:428`, `POST_OP_GAS_FLOOR = 650_000` `:471`, `settled` mark `:1840–1841`, `SpendSettled` event `:603`, `SpendRecordFailed` try/catch `:1867`, reservation settle try/catch `:1916–1927`, defender reporting `:1941+`.
- `contracts/SponsorshipReservation.sol`: `reserve` `:490`, `release` `:578–590`, `releaseAll` `:600`, `releaseExpired` `:618`, `markFailed` `:634`, `settle` `:659–703`, `reservedFor` `:704`, `reservedByPolicy` `:712`, `reservedForExcluding` `:743`, `hasValidReservation` `:814`, `onlyPaymaster` modifier `:411–412`, `onlyReserverOrSelf` `:406–407`.
- `contracts/GasPassRegistry.sol`: `getRemainingQuota` `:585`, `getRemainingBudget` `:598`, `recordSpend` `:755`, `recordStreamDailySpend` `:794`.
- `contracts/GasStreamController.sol`: `pauseStream` `:257` (owner-only), `cancelStream` `:359` (owner-only).
- `contracts/SponsorshipPolicy.sol`: `maxGasPerTx == 0` reverts `:135`; **no upper bound** on `maxGasPerTx` anywhere in the file.
- Design docs (all at commit `2217b3a`): see header.

### 1.3 Notation used in §4

- `D` = `entryPoint.balanceOf(paymaster)` (the deposit; `StakeManager.sol:68–72` reads `deposits[paymaster].deposit`).
- `O` = `totalEscrowOutstanding` = Σ_policy (`escrowFunded − escrowSpent − escrowWithdrawn`) (ESCROW_DESIGN §0.2).
- `F` = `D − O` = the float (unattributed deposit headroom). I-E2 is `F ≥ 0`.
- `settledCost` = `actualGasCost_pre + postOpGasReserveCost`, where `actualGasCost_pre` is the cost passed **into** `postOp` (measured before `postOp` runs) and `postOpGasReserveCost = declared pmPostOpGasLimit × actualUserOpFeePerGas` (`GasPassPaymaster.sol:1856–1857`).
- `final` = the deposit's net decrease for one op = the final `actualGasCost` computed by the EntryPoint **after** `postOp` (including `postOp` gas, `_postExecution` overhead, and the 10% penalty), capped at `prefund` except on the low-prefund path where the full `prefund` is charged (`EntryPoint.sol:1399–1424`).
- `postOpSlack` = `declared pmPostOpGasLimit − postOpGasUsed` (≥ 0 while `postOp` succeeds; the `try` call is gas-capped at the declared limit, `EntryPoint.sol:1351–1355`).
- `callSlack` = `callGasLimit − callGasUsed` (≥ 0).

---

## 2. The EntryPoint v0.7 postOp / deposit-charging flow as actually implemented

### 2.1 The two-phase charge: prefund hold at validation, refund at settlement

The deposit is **not** charged in one step at settlement. It is charged in two steps:

**Step 1 — validation phase (`handleOps` loop 1).** `handleOps` (`EntryPoint.sol:328–386`) first validates **all** ops in a loop (`:343–367`) and only then executes them (`:375–379`). For each op with a paymaster, `_validatePaymasterPrepayment` (`:991–1057`):

1. Reads `deposits[paymaster].deposit` (`:1011–1013`).
2. Reverts `FailedOp(opIndex, "AA31 paymaster deposit too low")` if `deposit < requiredPreFund` (`:1015–1019`), where `requiredPreFund = (verificationGasLimit + callGasLimit + paymasterVerificationGasLimit + paymasterPostOpGasLimit + preVerificationGas) × maxFeePerGas` (`_getRequiredPrefund`, `:760–783`).
3. **Decrements the deposit first:** `paymasterInfo.deposit = deposit - requiredPreFund` (`:1021`) — *before* calling the paymaster.
4. **Then** calls `validatePaymasterUserOp` in a `try` with gas capped at `pmVerificationGasLimit` (`:1025–1047`); a revert becomes `FailedOpWithRevert(opIndex, "AA33 reverted", …)` (`:1045`).

The decrement-then-call order matters for one thing only: if validation reverts, the **whole `handleOps` transaction reverts** (`FailedOp` propagates out of `handleOps`), so the decrement rolls back with everything else. A validation failure charges nothing. (Contrast with the execution phase below, where per-op failures are *contained* and do charge.)

**Step 2 — settlement (`_postExecution`).** After the account call, `_postExecution` (`:1312–1439`) computes the final cost and refunds the difference:

- `actualGasCost = actualGas × gasPrice` (`:1399`), where `actualGas` includes pre-op gas, execution gas, `postOp` gas, `_postExecution` overhead, and the 10% penalty (§2.4).
- If `prefund ≥ actualGasCost`: `refund = prefund − actualGasCost`; `_incrementDeposit(refundAddress, refund)` (`:1427–1429`), where `refundAddress` is the paymaster when one is used (`:1341–1344`). **Net deposit decrease = `actualGasCost`.** The refund is an *increment* of `deposits[paymaster].deposit` (`StakeManager.sol:94–104`).
- If `prefund < actualGasCost` and mode is not `postOpReverted`: the inner call reverts with the `INNER_REVERT_LOW_PREFUND` marker (`:1415–1421`); `_executeUserOp` then treats the **entire prefund as the gas cost** (`collected = actualGasCost = prefund`, `:238–251`), emits `UserOperationPrefundTooLow` (`:246`), and refunds nothing. **Net deposit decrease = full `prefund`, with zero ledger writes.**

### 2.2 The critical correction: v0.7.0 does NOT retry `postOp`

This is the single most consequential finding of this audit, and it contradicts the design docs, the paymaster header, and `ARCHITECTURE.md` in at least nine places (listed in §2.5).

**Canonical `IPaymaster.sol` (v0.7.0), `PostOpMode` (`:18–32`):**

> `postOpReverted` — "Only used internally in the EntryPoint (cleanup after postOp reverts). **Never calling paymaster with this value**" (`:28–30`).

And the `postOp` documentation (`:94`): "`postOpReverted` - **never passed in a call to `postOp()`**." And (`:98`): `actualGasCost` is "Actual gas used so far (**without this postOp call**)" — i.e. measured before `postOp` runs, which is why the paymaster's reserve exists at all.

**Canonical `EntryPoint.sol`, `_postExecution` (`:1349–1367`):**

```solidity
if (mode != IPaymaster.PostOpMode.postOpReverted) {
    try IPaymaster(paymaster).postOp{gas: mUserOp.paymasterPostOpGasLimit}(
        mode, context, actualGasCost, gasPrice
    ) {} catch {
        bytes memory reason = Exec.getReturnData(REVERT_REASON_MAX_LEN);
        revert PostOpReverted(reason);
    }
}
```

The `try postOp` runs **only** when `mode != postOpReverted`. A reverting `postOp` makes `_postExecution` itself revert with the `PostOpReverted` **error** (`IEntryPoint.sol:238`).

**What happens next — the cleanup path, not a retry.** The revert propagates out of `innerHandleOp` (`:589–678`), which was invoked by `_executeUserOp` via a low-level call (`:200–208`). `_executeUserOp` (`:136–285`) sees `success == false`, finds the returndata is not a 32-byte marker (`:214–228`), and takes the `else` branch (`:252–281`):

1. Emits `PostOpRevertReason(userOpHash, sender, nonce, revertReason)` (`:254–264`).
2. Computes `actualGas = preGas − gasleft() + opInfo.preOpGas` — this **includes the gas burned by the failed `innerHandleOp`, i.e. the failed `postOp` attempt** (`:267`).
3. Calls `_postExecution(IPaymaster.PostOpMode.postOpReverted, opInfo, context, actualGas)` (`:269–279`).

In that cleanup call, the guard at `:1349` is false, so **`postOp` is never called**. The cleanup only computes the final cost (including the failed attempt's gas, plus its own overhead, plus the penalty), refunds `prefund − actualGasCost` to the paymaster deposit, and emits `UserOperationEvent(success=false, …)` (`:1431–1433`).

**Consequences that follow strictly from the code:**

- The paymaster's `postOp` is called **at most once per UserOp**, with mode `opSucceeded` or `opReverted` only. There is no second chance for `_debitEscrow`, `_debitStream`, `recordSpend`, or reservation `settle` to land.
- **All state changes of the failed `innerHandleOp` roll back**, including: the account's execution, the paymaster's `settled[userOpHash] = true` mark (`GasPassPaymaster.sol:1840–1841`), any stream debit, any escrow debit, any registry record, any reservation settle. The account **nonce does not roll back** — it was consumed in the validation phase (`_validateAndUpdateNonce`, `EntryPoint.sol:1245`), which runs in the outer `handleOps` frame, not inside `innerHandleOp`. The op therefore cannot be replayed to settle later.
- The deposit is still charged the final `actualGasCost` (failed-attempt gas included). The charge is **permanent and unattributed**: no ledger anywhere records it.
- The `settled` idempotency guard in the paymaster can never trigger via the EntryPoint in v0.7. It is harmless but its stated justification is wrong.
- The v0.6 behaviour (try `postOp`, on revert call it again with `postOpReverted`) is what the project's docs describe. **v0.7.0 removed it.** Every project statement assuming a retry is a v0.6 holdover. The project's own minimal interface `IEntryPointV07.sol:56` repeats the error ("`postOpReverted` is the mode the EntryPoint uses when a previous `postOp` call reverted"), and the paymaster header repeats it at `:157`, `:233`, `:280`, `:1838`, `:2011`, `:2034`; `ARCHITECTURE.md:173` repeats it for the stream-cancel path.

### 2.3 The observable signal is `PostOpRevertReason`, not `PostOpReverted`

`PostOpReverted` is a custom **error** (`IEntryPoint.sol:238`: `error PostOpReverted(bytes returnData);`). It is never emitted as an event; it is the revert data of the failed inner call, visible only inside `PostOpRevertReason`'s `revertReason` field. The on-chain signals of a reverted `postOp` are:

- `PostOpRevertReason(userOpHash, sender, nonce, revertReason)` — `IEntryPoint.sol:140–150`, emitted by `_executeUserOp` at `EntryPoint.sol:254–264`. The `revertReason` bytes contain the paymaster's revert (e.g. `InsufficientEscrow` / `StreamDebitFailed` selector + args, or the `PostOpReverted` error wrapping).
- `UserOperationEvent(…, success=false, actualGasCost, actualGas)` — `IEntryPoint.sol:53–69`, emitted by the cleanup `_postExecution` at `EntryPoint.sol:1431–1433`. This is the authoritative record of the deposit charge.
- `UserOperationPrefundTooLow` — `IEntryPoint.sol:165–173`, only on the low-prefund path (`EntryPoint.sol:246`, `:1409–1411`).

The design's monitoring rule ("reconcile the deposit against `SpendSettled` + `SpendRecordFailed` + `PostOpReverted`", ESCROW_DESIGN §3(g)(3); paymaster header decision 11) names a signal that **does not exist as an event**. A monitor subscribing to a `PostOpReverted` event will never fire. The correct reconciliation set is `SpendSettled` + `SpendRecordFailed` + `StreamDailySpendRecordFailed` + `ReservationSettleFailed` + **`PostOpRevertReason`** + `UserOperationEvent(success=false)`.

### 2.4 The 10% unused-execution-gas penalty — unaccounted for in the design

`_postExecution`, `EntryPoint.sol:1376–1396`:

```solidity
uint256 executionGasLimit = mUserOp.callGasLimit + mUserOp.paymasterPostOpGasLimit;
uint256 executionGasUsed = actualGas - opInfo.preOpGas;
if (executionGasLimit > executionGasUsed) {
    uint256 unusedGas = executionGasLimit - executionGasUsed;
    uint256 unusedGasPenalty = (unusedGas * PENALTY_PERCENT) / 100;  // PENALTY_PERCENT = 10, :79
    actualGas += unusedGasPenalty;
}
```

The penalty is charged on **every** op (success or revert), is priced at `gasPrice`, and is included in the final `actualGasCost` (`:1399`) — i.e. in the net deposit decrease. The paymaster's `settledCost` does **not** include it: `settledCost = actualGasCost_pre + reserve × fee`, where `actualGasCost_pre` is measured **before** `postOp` runs (`innerHandleOp:672`) and `reserve` is the declared `pmPostOpGasLimit`. Algebra (see §1.3 notation; `epOverhead` = EntryPoint overhead inside `_postExecution` after the `postOp` call):

```
settledCost − final  =  [reserve − postOpGas − epOverhead − penalty] × fee
                     ≈  [0.9 × postOpSlack − 0.1 × callSlack − epOverhead] × fee
```

The design's proof sketch asserts this is always ≥ 0 ("escrow falls faster than the deposit"). It is ≥ 0 **only when** `0.9 × postOpSlack − 0.1 × callSlack − epOverhead ≥ 0`, i.e. roughly `callSlack ≤ 9 × postOpSlack`. The fixture numbers satisfy it (worst `opReverted` postOp 590,104 vs 650,000 floor → `postOpSlack ≈ 59,896`; `callGasLimit` 100,000 → `callSlack ≤ ~79,000`; `0.9 × 59,896 − 0.1 × 79,000 ≈ +46,000` gas worth, before overhead). But `callSlack` is bounded only by `callGasLimit ≤ maxGasPerTx`, and **`maxGasPerTx` has no on-chain upper bound** (`SponsorshipPolicy.sol:135` requires only `maxGasPerTx > 0`; component caps are only bounded *relative* to it, `:137–139`). Counterexample: a policy with `maxGasPerTx = 5,000,000` and an op declaring `callGasLimit = 5,000,000` that uses ~21,000 call gas: `callSlack ≈ 4,979,000`, penalty ≈ 500,000 gas, `settledCost − final ≈ −444,000` gas × fee — the deposit falls ~444k gas worth **further** than escrow on a *successful* op. Repo-wide grep for "penalty" returns zero hits: no design doc, comment, or test accounts for this term.

### 2.5 Where the v0.6 retry assumption lives in the project (all must be corrected)

| Location | Claim | Canonical truth |
|---|---|---|
| `contracts/IEntryPointV07.sol:56` | "`postOpReverted` is the mode the EntryPoint uses when a previous `postOp` call reverted" | `IPaymaster.sol:28–30,94` — never passed to `postOp()` |
| `contracts/GasPassPaymaster.sol:157` | "A reverted `postOp` is retried once by the EntryPoint with mode `postOpReverted`" | No retry (`EntryPoint.sol:1349–1367, :252–281`) |
| `contracts/GasPassPaymaster.sol:233, :578` | "`settled` guards the EntryPoint's `postOpReverted` retry path" | Guard never triggers via EntryPoint in v0.7 |
| `contracts/GasPassPaymaster.sol:280, :287–288, :304` | "Double-revert leaves the charge unrecorded… `PostOpReverted` [event]" | Single revert suffices; `PostOpReverted` is an error, signal is `PostOpRevertReason` |
| `contracts/GasPassPaymaster.sol:1838, :2011, :2034` | Retry re-attempts the debit / retry reverts again (stream-cancel) | No retry call exists; the spend is unrecorded after the *first* revert |
| `contracts/GasPassPaymaster.sol:1958` | "`postOpReverted` is the EntryPoint's retry of an already-attempted postOp" | Same error |
| `docs/ARCHITECTURE.md:173` | "The EntryPoint retries `postOp` once; the retry reverts again" | Same error |
| `PHASE_8_5_1_ESCROW_DESIGN.md` §3(g)(2)(3)(6) + tests | Retry re-attempts settlement; "first `postOp` reverts, EntryPoint retries, second reverts identically"; retry gas | Same error (see §7) |
| `PHASE_8_5_1_OPTIONS_COMPARISON.md` §0.4 step 1, §2.9 item 2 | "Guards the EntryPoint's one `postOpReverted` retry"; "double-revert unrecorded-spend residual" | Same error |

Note the tests that "prove" the retry call `postOp` **directly** with `vm.prank(address(entryPoint))` (`tests/helpers/GasPassHarness.sol:497–500` `postOpAsEntryPoint`), e.g. `tests/gas/GasProfilesPhase84.t.sol:204–215`, `tests/regression/RemediationPostOpGas.t.sol:305`, `tests/regression/RemediationR1.t.sol:220–225, :551`, `tests/unit/GasPassPaymaster.t.sol:90–95`. These prove the paymaster tolerates mode `postOpReverted` when invoked directly; they prove nothing about EntryPoint behaviour, because the real EntryPoint never makes that call.

### 2.6 The paymaster's actual `postOp` (for the scenario table)

`GasPassPaymaster.sol:1824–2010` (`postOp`, `nonReentrant`, EntryPoint-only `:1836`):

1. Decode context → `(policyId, user, userOpHash, streamId, postOpGasReserve)` (`_decodeContext`, `:2465`).
2. Idempotency: `if (settled[userOpHash]) return; settled[userOpHash] = true;` (`:1840–1841`).
3. `settledCost = actualGasCost + postOpGasReserve × actualUserOpFeePerGas` (immediately after `:1841`).
4. `_debitStream(ctx.streamId, settledCost, actualGasCost)` (`:2017`) — **reverting** on any failure (`StreamDebitFailed`, `StreamControllerNotConfigured`, `StreamNotFound`); a revert rolls back the whole `postOp` including the `settled` mark.
5. **Design placement for `_debitEscrow`** (not yet implemented — zero escrow code in repo, §0 S3): after `_debitStream`, before `registry.recordSpend` — **reverting** (`InsufficientEscrow`), per D-3 (ESCROW_DESIGN §0.4, §2 D-3).
6. `registry.recordSpend(policyId, user, basePortion)` in try/catch → `SpendRecordFailed` on failure (`:1867`); `recordStreamDailySpend` likewise (`:1880s`).
7. Reservation `settle(userOpHash, settledCost)` in try/catch → `ReservationSettleFailed` (`:1916–1927`); best-effort by design (header decision 12).
8. Defender reporting try/catch (`:1941+`); `recordFailure` only when `mode == opReverted` (`:1958`).
9. `_detectRevocation` — detection only, never reverts (`:2075`).
10. `_emitSpendSettled` last (`:2119`).

Key structural fact: steps 4–5 are the **only** reverting settlement steps. Everything after step 5 is best-effort. A revert in step 4 or 5 therefore discards steps 6–10 entirely (they never run — the whole `postOp` frame reverts), while a failure in steps 6–8 is contained by try/catch and settlement completes.

---

## 3. Deposit-charging order (summary for the scenario table)

| Phase | EntryPoint action | Deposit effect | Escrow effect |
|---|---|---|---|
| Validation (`handleOps` loop 1) | AA31 check, then `deposit −= requiredPreFund` (`EntryPoint.sol:1015–1021`), then `validatePaymasterUserOp` (`:1025–1047`) | Held (reverts wholly if validation reverts — whole tx reverts) | None (validation is `view`; `GasPassPaymaster.sol:1261` is `view`) |
| Execution | Account call via `innerHandleOp` (`:589–678`); mode set `opSucceeded`/`opReverted` (`:637–665`) | None yet | None |
| Settlement, `postOp` succeeds | `try postOp` (`:1351–1355`); refund `prefund − final` (`:1427–1429`) | Net **−final** | **−settledCost** (via `_debitEscrow`, design) |
| Settlement, `postOp` reverts | `revert PostOpReverted` (`:1363`) → `innerHandleOp` reverts → cleanup `_postExecution(postOpReverted)` **skips `postOp`** (`:1349`) → refund `prefund − final` (`:1429`) | Net **−final** (failed-attempt gas included) | **0** — all `postOp` writes rolled back |
| Settlement, low-prefund | `INNER_REVERT_LOW_PREFUND` (`:1415–1421`) → `_executeUserOp` charges **entire prefund** (`:238–251`), no refund | Net **−prefund** | **0** |
| Bundle-level failure | Validation `FailedOp`, AA95 out-of-gas (`:230–237`), `_compensate` failure (`:111–119`) → whole `handleOps` reverts | **0** (rolls back) | **0** (rolls back) |

---

## 4. The 11-scenario lifecycle table

Conventions: "Deposit ↓" means `balanceOf(paymaster)` decreases (net, after refund); "I-E2 holds?" is evaluated from an entry state with `F = D − O ≥ 0`. "HandleOps reverts?" means the **entire** `handleOps` transaction reverts (as opposed to a contained per-op failure). All scenarios assume the escrow design as specified (D-1 mandatory reservation where relevant, `_debitEscrow` reverting and placed after `_debitStream` / before `recordSpend`).

| # | Scenario | Deposit decreases? | `escrowSpent` changes? | `totalEscrowOutstanding` changes? | Reservation state changes? | Entire `handleOps` tx reverts? | I-E2 remains true? |
|---|---|---|---|---|---|---|---|
| 1 | Successful UserOp + successful `postOp` | **Yes** — by `final` (incl. `postOp` gas + 10% penalty; `EntryPoint.sol:1373–1399, :1427–1429`) | **Yes** — `+settledCost` (`_debitEscrow`, design D-3/D-4) | **Yes** — `−settledCost` | **Yes** — `settle()` → Settled; committed amount leaves the aggregate; excess released (`SponsorshipReservation.sol:659–703`) | No | **CONDITIONAL** — holds iff `settledCost − final ≥ −F`, i.e. iff `0.9·postOpSlack − 0.1·callSlack − epOverhead ≥ −F` (§2.4). Fixture numbers: holds. Large-`callGasLimit` policy: **fails** even with `F = 0` (§2.4 counterexample, ~444k gas worth per op) |
| 2 | UserOp execution revert + successful `postOp` | **Yes** — by `final`, same as (1) | **Yes** — `+settledCost`, identical (no mode branch on the debit path; only `recordFailure` is mode-gated, `GasPassPaymaster.sol:1958`) | **Yes** — `−settledCost` | **Yes** — settles exactly as (1) | No | **CONDITIONAL** — identical condition to (1). `SpendSettled.mode == opReverted`; `UserOperationEvent(success=false)` |
| 3 | First `postOp` revert + EntryPoint retry | **N/A — the retry does not exist in v0.7.** Actual: **Yes** — deposit ↓ by `final`, where `final` includes the gas of the failed `postOp` attempt + cleanup `_postExecution` + penalty (`EntryPoint.sol:267, :1373–1399`). `PostOpRevertReason` emitted (`:254–264`); `UserOperationEvent(success=false)` from cleanup (`:1431–1433`) | **No** — the entire `postOp` frame reverts, including the `settled` mark (`GasPassPaymaster.sol:1840–1841`) and any stream/escrow debit | **No** | **No** — reservation stays **Pending/Reserved** (settle never reached); committed amount stays locked until `release()` / `markFailed()` / `releaseExpired()` (`SponsorshipReservation.sol:578, :618, :634`) | No — per-op failure is contained by `_executeUserOp` (`:252–281`); other ops in the bundle still execute | **NO (violated iff `final > F`)** — with `F = 0`, **any** reverted `postOp` breaks I-E2. The drift is permanent on-chain except for slow healing by future over-recorded settlements (§5.1) |
| 4 | Both `postOp` attempts reverting | **N/A — there is only one attempt.** Same outcome as (3): deposit ↓ by `final`. Closest real analogue: `postOp` reverts **and** the cleanup hits the low-prefund path (`prefund < final`, `EntryPoint.sol:1403–1424`) → deposit ↓ by the **entire `prefund`** (no refund; `UserOperationPrefundTooLow` emitted, `:238–251`), escrow unchanged | **No** | **No** | **No** — stays Pending/Reserved | No | **NO (violated iff `final` — or `prefund` on the low-prefund path — `> F`)**. Strictly worse than (3) on the low-prefund branch |
| 5 | `InsufficientEscrow` during settlement | **Yes** — `_debitEscrow` reverts → whole `postOp` reverts → same path as (3): deposit ↓ by `final` (incl. failed-attempt gas) | **No** | **No** | **No** — stays Pending/Reserved (settle never reached) | No | **NO (violated iff `final > F`)**. Reachable by the MED-1 attacker via release-by-user + sponsor withdrawal between validation and inclusion (§5.2). Deterministic whenever `settledCost > escrowBalance` at settlement |
| 6 | Stream debit failure | **Yes** — `_debitStream` reverts (`StreamDebitFailed` / `StreamControllerNotConfigured` / `StreamNotFound`, `GasPassPaymaster.sol:2017`) → whole `postOp` reverts → same path as (3) | **No** (stream debit, escrow debit, registry record all roll back together) | **No** | **No** — stays Pending/Reserved | No | **NO (violated iff `final > F`)**. Triggers are owner-only (`pauseStream` `:257`, `cancelStream` `:359` in `GasStreamController.sol`) or wiring failures — so this drift is owner-triggerable and benign-reachable (8.5-INFO-7), not only attacker-triggerable |
| 7 | Reservation settlement failure | **Yes** — by `final` (settlement completes; only the `settle()` call failed) | **Yes** — `+settledCost` (`_debitEscrow` runs before the try/catch settle, design §0.4) | **Yes** — `−settledCost` | **No effective change** — `settle()` reverted inside try/catch → `ReservationSettleFailed` emitted (`GasPassPaymaster.sol:1916–1927`); reservation stays **Pending/Reserved** (a reverted `settle()` mutates nothing, `SponsorshipReservation.sol:659–703`). Committed funds stay locked until swept — availability loss, not a conservation loss | No | **CONDITIONAL** — same penalty condition as (1). I-E2 itself is preserved by the escrow debit; the failure mode is a **reservation leak** (locked collateral), not a conservation break |
| 8 | Registry `recordSpend` failure | **Yes** — by `final` | **Yes** — `+settledCost` (escrow debit precedes the try/catch record, design §0.4) | **Yes** — `−settledCost` | **Yes** — settles normally (`settle()` runs after the try/catch record) | No | **CONDITIONAL** — same penalty condition as (1). The quota ledger understates the spend (`SpendRecordFailed`, `GasPassPaymaster.sol:1867`); future admissions are still bounded by the escrow check at their own validation (design §3(g)(4) is correct on this point) |
| 9 | Owner withdrawal | **Yes** — by `amount`, in a **separate transaction** (not inside `handleOps`): `withdrawEscrow` (design) does `escrowWithdrawn += amount`, `O −= amount`, `entryPoint.withdrawTo(to, amount)` atomically; the `withdrawFromEntryPoint` gate (design §0.3 rule 2) requires `amount ≤ D − O` | **No** (`escrowSpent` untouched; `escrowWithdrawn` increases instead) | **Yes** — `−amount` | **No** — gated by unreserved balance (`amount ≤ escrowBalance − reservedByPolicy`, design §3(f)); reserved funds cannot be withdrawn | N/A — no bundle involved | **Preserved iff it held before** (both sides decrease equally; the gap `F` is unchanged). **Caveats:** (a) none of this exists in code — current `withdrawFromEntryPoint` (`GasPassPaymaster.sol:974–980`) is **ungated**; (b) if I-E2 is already broken, withdrawal preserves the gap and a full-`escrowBalance` withdrawal may revert at the EntryPoint (`withdrawTo` requires `amount ≤ deposit`, `StakeManager.sol:263`) — escrow becomes partially unwithdrawable |
| 10 | Concurrent UserOperations | **Yes** — by Σ `final` over **all** N ops (settled and reverted alike). Validations run first for the whole bundle (`EntryPoint.sol:343–367`); each decrements the deposit by its `prefund` (AA31 if the deposit cannot cover it, `:1015–1019`); executions then run sequentially (`:375–379`) | **Yes, partially** — `+Σ settledCost` over the subset that settles; **zero** for the subset whose `postOp` reverts | **Yes, partially** — `−Σ settledCost` over the settled subset only | **Mixed** — settled ops: Settled; reverted ops: stay Pending/Reserved (locked) | No — per-op failures are contained; the bundle completes | **NO in general** — violated iff `Σ(final − settledCost)` over settled ops `+ Σ(final)` over reverted ops `> F`. Under D-1, a second *validation* fails once escrow is committed, but the **reverted subset is not bounded by (N−1)·`maxSpendPerTx`**: each reverted op charges ~`final` with zero debit, and the count of revert cycles is unbounded (§5.2). Invariant (e)'s exact form is therefore refuted as a deposit bound (it bounds *settled* spend only) |
| 11 | Bundle-level revert and transaction rollback | **No** — the whole `handleOps` transaction reverts, so the validation-phase prefund decrements roll back with everything else | **No** | **No** | **No** | **Yes** — this is the defining property of the scenario. Triggers: validation `FailedOp`/`FailedOpWithRevert` for any op (`EntryPoint.sol:944, :1017, :1045, :1247`), AA95 out-of-gas (`:230–237`), `_compensate` failure AA90/AA91 (`:111–119`), `nonReentrant` (`:334`) | **Yes — preserved trivially** (both sides unchanged). This is the **only** scenario in which a deposit charge is fully undone |

### Reading the table

- **I-E2 holds unconditionally in exactly one scenario: (11)** — and only because nothing happens at all.
- **I-E2 holds conditionally in (1), (2), (7), (8)** — conditional on the penalty inequality (§2.4) plus non-negative float. The fixture numbers satisfy it; the design never states the inequality, never bounds `callGasLimit` slack, and never constrains `maxGasPerTx` above.
- **I-E2 is violated in (3), (4), (5), (6), (10)** whenever the reverted charges exceed the float — and with zero float, by the first reverted `postOp`. These are the scenarios the design treats as "loud but safe". They are loud; they are not safe for the invariant.
- **I-E2 is preserved-but-not-healed in (9)** — withdrawal moves both sides equally and can never repair a broken gap.
- The design's proof sketch (§0.3 rule 3) is correct **only** for the subset of executions in which every `postOp` succeeds **and** the penalty inequality holds. That is a statement about the happy path, not an invariant.

---

## 5. Critical question: deposit charged, `postOp` state rolled back — how is the escrow ledger reconciled?

### 5.1 Short answer

**It is not reconciled — on-chain, ever — under the design as specified.** The design's stated remedy (ESCROW_DESIGN §3(g)(3)) is: "the runbook reconciliation must treat that op's cost as *spent from the deposit but not from escrow* and reduce the affected policy's spendable headroom **off-chain** until the discrepancy is resolved (no on-chain repair path — re-recording would double-count, same reasoning as LOW-8)."

That remedy cannot work as a conservation mechanism, for four independent reasons:

1. **Validation reads only on-chain state.** The escrow admission check (`_checkSpending` check 9b, design §1) reads `escrowAvailable(policyId, userOpHash)` = `escrowBalance − reservedByPolicy` — on-chain mappings only. There is no monitor input, no oracle, no "headroom reduction" parameter in any specified function. An off-chain spreadsheet cannot change what `_checkSpending` admits. The same collateral **can** be spent again: after a reverted `postOp`, the policy's `escrowBalance` is unchanged, so the next op validates against the full balance — even though the deposit backing it is already gone.
2. **There is no on-chain repair function, by design.** Re-recording the spend later would double-count `recordSpend` tx-counts (design §3(g)(3) is right about this) — but the design offers no alternative on-chain write-down (e.g. a `writeOffUnrecordedSpend` that decrements `totalEscrowOutstanding` without touching tx counts, or a per-policy `escrowHaircut`). The drift is therefore **permanent on-chain** except for one slow, incidental mechanism (point 4).
3. **The op cannot be re-executed to settle later.** The account nonce was consumed in the validation phase (`EntryPoint.sol:1245`), which runs in the outer `handleOps` frame and therefore survives the `innerHandleOp` revert. There is no second inclusion that could land the debit.
4. **The only healing mechanism is incidental over-recording, and it is ~20× slower than the damage.** Each *successful* settlement heals the gap `G = O − D` by `settledCost − final ≈ 0.9·postOpSlack − 0.1·callSlack` — at most ~54k gas worth per op on fixture numbers (postOpSlack ≈ 59,896). Each *reverted* `postOp` damages the gap by `final ≈ 1.17M` gas worth (fixture WORST = 0.00117 ether at 1 gwei, `tests/regression/PolicyAllowlist.t.sol:63`). Healing requires ~20 consecutive successful ops per reverted one, all with positive margin — and the attacker controls the mix (they can keep generating reverts). Healing is not a reconciliation mechanism; it is a hope.

The honest statement is: **a reverted `postOp` converts escrow-backed collateral into an unrecorded deposit charge, permanently, and the design has no on-chain mechanism that prevents the same collateral from being spent a second time.** During the broken period the aggregate claims exceed the backing pool (`O > D`); the EntryPoint will keep charging the deposit for new ops (validated against intact escrows) until the deposit hits zero, at which point **all** policies fail with AA31 — a liveness failure for innocent policies caused by one policy's reverts.

### 5.2 The revert-drain loop (reachable inside the MED-1 threat model)

The MED-1 attacker is a compromised (or mistakenly approved) allowlisted sponsor — the same actor the escrow is meant to bound. The loop uses only actions the design explicitly permits:

1. **Reserve + validate.** Attacker-user self-reserves (`reserve()` is callable by the user themselves: `onlyReserverOrSelf` modifier, `SponsorshipReservation.sol:406–407`, applied at `:490`) and validates an op under the compromised policy. The reservation commits `worstCaseCost` of escrow.
2. **Release the reservation.** The reservation's own user may release it: `release()` requires `reservers[msg.sender] || msg.sender == r.user` (`SponsorshipReservation.sol:578–590`). The attacker-user is `r.user`.
3. **Withdraw the freed escrow.** The compromised sponsor calls `withdrawEscrow(policyId, amount, to)` for the now-unreserved amount (permitted by design §3(f) — withdrawal is gated only by the *unreserved* balance, which step 2 just freed).
4. **Include the op.** The bundler includes the already-validated op. `postOp` runs `_debitEscrow` against an escrow that no longer covers `settledCost` → reverts `InsufficientEscrow` → whole `postOp` reverts → **no retry in v0.7** (§2.2) → deposit charged `final`, escrow debited zero, reservation stays Pending/Reserved (irrelevant — it was already released).
5. **Repeat.** The withdrawn escrow is in the attacker's hands; the deposit is smaller by `final` per cycle. The escrow accounting still shows the policy as funded (the withdrawal in step 3 is *attributed* — `escrowWithdrawn` increases — so this particular loop is visible in `totalEscrowOutstanding`, which *decreases* by the withdrawn amount).

Two precisions about this loop, stated honestly:

- The loop as written **does** reduce `totalEscrowOutstanding` (step 3 is a legitimate withdrawal, not a drift). Its damage to I-E2 is therefore *not* the step-3 withdrawal — it is the step-4 charge: the deposit pays `final` for an op whose escrow was already withdrawn. The net effect per cycle: `D` falls by `final + withdrawn`, `O` falls by `withdrawn` only — so the gap `G = O − D` **grows by `final` per cycle** (equivalently, `F` shrinks by `final`). The attacker drains the deposit by `final` per cycle *in excess of* what they withdrew. The bound on total drain is the deposit itself, not the escrow.
- The cleaner variant needs no withdrawal at all: any `postOp` revert (stream pause by the owner, 8.5-INFO-7; a `spendFromStream` failure; an out-of-gas `postOp`) produces the same `final`-per-event drift with **zero** change to `O`. The withdrawal loop is the *attacker-reachable* variant; the owner-triggered variant is *benign-reachable*.

The design's invariant (e) claims D-1 mandatory reservation "closes the race exactly". It does not close this loop: the reservation protects the escrow *balance* at settlement time, but the deposit charge in step 4 happens regardless of the reservation state, because the EntryPoint charges for execution unconditionally once the op is included. **Reservation is a lock on accounting; the deposit charge is a fact of inclusion.** No accounting lock can un-charge an included op.

### 5.3 What a real reconciliation would require (for the coordinator, not decided here)

Any of the following would be needed before I-E2 could be claimed as an on-chain invariant; none is in the design:

- **(a)** A `postOp` that cannot revert for accounting reasons — i.e. make the escrow debit infallible by construction (e.g. validate-then-debit against a *reserved* amount that cannot be released/withdrawn between validation and inclusion — which would require `release()` to be disabled for in-flight hashes and `withdrawEscrow` to be gated by *validated-but-unincluded* exposure, neither of which the design specifies; the validation-vs-inclusion window makes this fundamentally hard).
- **(b)** An on-chain write-down: a `writeOff` function (owner/admin-only, event-emitting) that decrements `totalEscrowOutstanding` by a proven unrecorded charge without touching `recordSpend` tx-counts — i.e. the "repair path" the design explicitly rejects, in a form that cannot double-count.
- **(c)** A per-policy on-chain headroom control the monitor *can* drive (e.g. a per-policy `escrowHaircut` / `escrowFreeze` the monitor sets when it observes `PostOpRevertReason`), so "reduce headroom off-chain" becomes an on-chain state change validation actually reads.
- **(d)** A minimum-float rule: require `D − O ≥ k × maxSpendPerTx` (or ≥ one worst-case `postOp` charge) at all times, so a bounded number of reverts cannot break I-E2 — converting the invariant from "always" to "always, up to k reverts", stated explicitly.

Without at least one of (a)–(d), the correct claim is the conditional form in §6, not I-E2 as stated.

---

## 6. The conditional form of I-E2 (exact conditions)

I-E2 (`totalEscrowOutstanding ≤ entryPoint.balanceOf(paymaster)`) holds **iff all five** of the following hold. If any fails, I-E2 can break as shown in §4:

- **C1 — No reverting settlement.** No `postOp` ever reverts while charging the deposit. This excludes: `InsufficientEscrow` at settlement, stream debit failure (cancel/pause/wiring), and out-of-gas `postOp`. (Scenarios 3, 4, 5, 6, 10 must never occur.)
- **C2 — Penalty bound on every successful op.** For every settled op, `0.9 × postOpSlack − 0.1 × callSlack − epOverhead ≥ −F_entry`, where `F_entry` is the float at that op's entry. In particular, with zero float this requires `callSlack ≤ 9 × postOpSlack − 10 × epOverhead` — i.e. an effective bound on unused `callGasLimit` relative to postOp headroom. The design states no such bound and `maxGasPerTx` is unbounded above (`SponsorshipPolicy.sol:135`). (Scenarios 1, 2, 7, 8.)
- **C3 — Atomic, gated funding/withdrawal only.** All deposit movement goes through `fundPolicy` / `creditEscrowFromFloat` / `withdrawEscrow` / the gated `withdrawFromEntryPoint` as designed (§0.3 rules 1–2). The current ungated `depositToEntryPoint` (`GasPassPaymaster.sol:966–971`) and `withdrawFromEntryPoint` (`:974–980`) must be disabled or gated; otherwise the owner can withdraw the deposit out from under the escrow claims (breaking I-E2 directly) or create unattributed float the design does not model. (Scenario 9.)
- **C4 — No low-prefund settlement.** No op's final `actualGasCost` ever exceeds its `prefund` (else the full `prefund` is charged with zero debit, `EntryPoint.sol:238–251`). This is implied by C2's bound plus the gas floors, but is a distinct path worth naming.
- **C5 — The design ships as specified.** `_debitEscrow` is reverting (D-3), placed after `_debitStream` and before `recordSpend` (design §0.4); the validation escrow check is a separate conjunct (design §3(c)); D-1 mandatory reservation holds for escrowed policies. (These are currently design-only; zero escrow code exists in the repo.)

**Note on C1:** C1 is not a condition the system can enforce on itself — the revert triggers include owner actions (stream pause/cancel) and attacker actions inside the MED-1 threat model (§5.2). A conditional invariant whose condition is "the attacker never triggers the revert path" is not a security invariant; it is a restatement of the residual risk. The coordinator should either accept that residual explicitly (with the revert-drain loop named as the accepted residual, replacing the current "exact closure" claim for invariant (e)) or adopt one of §5.3 (a)–(d).

---

## 7. Required corrections to the design docs and tests (before implementation)

These are corrections, not implementation work. Each is checkable against the canonical source cited.

1. **ESCROW_DESIGN §0.3 rule 3 (proof sketch) — REWRITE.** Replace "escrow falls faster than the deposit" with the conditional statement: escrow falls by `settledCost` and the deposit by `final`; `settledCost − final ≈ (0.9·postOpSlack − 0.1·callSlack − overhead) × fee`, which is negative when `callSlack > 9 × postOpSlack`; and any reverted `postOp` decreases the deposit by `final` with zero escrow decrease. State I-E2 as the conditional form in §6, not "at every block".
2. **ESCROW_DESIGN §3(e) (invariant (e) exact form) — DOWNGRADE.** The exact form holds for *settled* spend only. The deposit bound is `settled escrow debits + Σ(final over reverted ops)`; the reverted term is unbounded in revert cycles. Record the revert-drain loop (§5.2) as the accepted residual if D-1 is kept, or adopt §5.3 (a)–(d).
3. **ESCROW_DESIGN §3(g)(2)(3)(6) + tests — REMOVE THE RETRY.** There is no `postOpReverted` retry in v0.7. Rewrite `test_escrow_postOpRevertIsIdempotent` to assert the real behaviour via **real `handleOps`** (etched EntryPoint fixture, as `EntryPointInclusion.t.sol` does): `postOp` called exactly once; no `SpendSettled`; `PostOpRevertReason` emitted; `UserOperationEvent(success=false)` with `actualGasCost == final`; `settled[userOpHash] == false`; deposit decreased by exactly `final`; escrow unchanged. Delete the "second attempt reverts identically" assertion. Rewrite §3(g)(6): there is no retry gas; the failed attempt's gas is charged inside the single cleanup `_postExecution`.
4. **Monitoring signal — RENAME.** Everywhere the docs say "the EntryPoint emits `PostOpReverted`", replace with "`PostOpRevertReason` event (`IEntryPoint.sol:140–150`) + `UserOperationEvent(success=false)`". This affects ESCROW_DESIGN §3(g)(3), the paymaster header decisions 5 and 11, and the LOW-1 backstop doc's reconciliation references. A monitor must subscribe to `PostOpRevertReason`, not to a non-existent `PostOpReverted` event.
5. **`IEntryPointV07.sol:56` comment + paymaster header (`:157`, `:233`, `:280`, `:1838`, `:2011`, `:2034`) + `ARCHITECTURE.md:173` — CORRECT the retry claim.** Cite canonical `IPaymaster.sol:28–30,94` and `EntryPoint.sol:1349–1367`.
6. **OPTIONS_COMPARISON §0.4 step 5 — FIX.** "The reservation stays terminal" → "the reservation stays Pending/Reserved (a reverted `settle()` mutates nothing; a reverted `postOp` never reaches `settle()`)". (ESCROW_DESIGN §3(g)(5) already states this correctly.)
7. **New test required (real EntryPoint, not direct `postOp` calls):** a reverting `postOp` driven through `handleOps` with the etched EntryPoint, asserting the §7(3) properties. The existing direct-call tests (`GasProfilesPhase84.t.sol:204–215`, `RemediationPostOpGas.t.sol:305`, `RemediationR1.t.sol:220–225, :551`, `GasPassPaymaster.t.sol:90–95`) must be re-labelled as "paymaster tolerates direct `postOpReverted`-mode calls" — they are **not** evidence about EntryPoint behaviour.
8. **New invariant-test precondition:** the proposed `PolicyEscrowInvariants.t.sol` (I-E1–I-E5, ESCROW_DESIGN §4) must scope I-E2 to executions satisfying C1–C5 (§6), or it will fail on the first fuzzed reverting `postOp` — correctly, because the invariant as stated is false.
9. **Gas-floor note (no change to the numbers):** the 650k floor (9.21% floor-relative, below the ≥10% bar) and the 700k option (15.70%) are confirmed as computed in IMPLEMENTATION_PLAN §5b. The escrow debit estimate (~7–12k, OPTIONS_COMPARISON §2.8) fits 650k on paper but is **unmeasured**; the G-8 measurement gate stands. Note for that measurement: the real revert path charges *more* than the direct-call probe (failed-attempt gas + cleanup + penalty), so test-13-style direct-call numbers understate revert-path deposit charges.

---

## 8. Exact source references (canonical EntryPoint v0.7.0)

Repo: `eth-infinitism/account-abstraction`, tag `v0.7.0`. All line numbers verified by reading the fetched source on 2026-12-07.

**`contracts/core/EntryPoint.sol`**
- `:47` — `contract EntryPoint is IEntryPoint, StakeManager, NonceManager, ReentrancyGuard, ERC165`
- `:67` — `INNER_GAS_OVERHEAD = 10000`; `:79` — `PENALTY_PERCENT = 10`
- `:136–285` — `_executeUserOp` (inner low-level call `:200–208`; AA95 `:230–237`; low-prefund `:238–251`; `PostOpRevertReason` + cleanup `_postExecution(postOpReverted)` `:252–281`)
- `:288–308` — `emitUserOperationEvent`
- `:328–386` — `handleOps` (validation loop `:343–367`; execution loop `:375–379`; `_compensate` `:382`; `nonReentrant` `:334`)
- `:589–678` — `innerHandleOp` (OOG guard `:612–632`; `Exec.call` `:641`; mode `opReverted` `:663`; `actualGas` pre-postOp `:672`; `_postExecution` `:674`)
- `:760–783` — `_getRequiredPrefund`
- `:882–966` — `_validateAccountPrepayment` (account deposit decrement `:960`)
- `:991–1057` — `_validatePaymasterPrepayment` (deposit read `:1011–1013`; AA31 `:1015–1019`; **deposit decrement `:1021`**; `try validatePaymasterUserOp` `:1025–1047`; AA33 `:1045`; AA36 `:1049–1053`)
- `:1180–1291` — `_validatePrepayment` (nonce `:1245`; `prefund` `:1283`; `contextOffset` `:1285`; `preOpGas` `:1287`)
- `:1312–1439` — `_postExecution` (preGas `:1324`; `actualGasCost` pre-postOp `:1347`; **guard `mode != postOpReverted` `:1349`**; `try postOp{gas: pmPostOpGasLimit}` `:1351–1355`; `revert PostOpReverted` `:1359–1364`; `actualGas += preGas − gasleft()` `:1373`; **10% penalty `:1376–1396`**; final `actualGasCost` `:1399`; low-prefund branch `:1403–1424`; **refund `_incrementDeposit` `:1427–1429`**; event `:1431–1433`)
- `:1452–1476` — `getUserOpGasPrice`

**`contracts/core/StakeManager.sol`**
- `:27` — `deposits` mapping; `:68–72` — `balanceOf`; `:94–104` — `_incrementDeposit`; `:115–121` — `depositTo`; `:253–273` — `withdrawTo` (require `amount ≤ deposit` `:263`)

**`contracts/interfaces/IPaymaster.sol`**
- `:18–32` — `PostOpMode` (`postOpReverted` `:28–30`: "Only used internally in the EntryPoint (cleanup after postOp reverts). Never calling paymaster with this value")
- `:82–106` — `postOp` docs (`:94`: "`postOpReverted` - never passed in a call to `postOp()`"; `:98`: `actualGasCost` "without this postOp call")

**`contracts/interfaces/IEntryPoint.sol`**
- `:53–69` — `UserOperationEvent`; `:140–150` — `PostOpRevertReason` event; `:165–173` — `UserOperationPrefundTooLow`; `:218` — `FailedOp`; `:235` — `FailedOpWithRevert`; `:238` — `PostOpReverted` **error**

**Project (`~/workspace/pharos-gaspass/`, HEAD `2217b3a`)**
- `contracts/GasPassPaymaster.sol` — floors `:428`, `:471`; `depositToEntryPoint` `:966–971`; `withdrawFromEntryPoint` (ungated) `:974–980`; `getDeposit` `:1030`; `validatePaymasterUserOp` `:1261`; `_checkSpending` `:1604`; `postOp` `:1824–2010`; `settled` mark `:1840–1841`; `recordSpend` try/catch `:1867`; reservation settle try/catch `:1916–1927`; defender reporting `:1941+`; `recordFailure` mode gate `:1958`; `_debitStream` `:2017`; `_detectRevocation` `:2075`; `_emitSpendSettled` `:2119`; `_requireReservationIfMandatory` `:2258`; `_reservedForExcluding` `:2283`; `_decodeContext` `:2465`; retry claims `:157`, `:233`, `:280`, `:1838`, `:2011`, `:2034`; escrow note (only occurrence) `:375`
- `contracts/IEntryPointV07.sol` — `PostOpMode` `:50–63` (misleading comment `:56`); `handleOps` `:171`; `balanceOf` `:147`; `withdrawTo` `:174`
- `contracts/SponsorshipReservation.sol` — `reserve` `:490`; `release` `:578–590` (user may release own reservation `:583`); `releaseExpired` `:618`; `markFailed` `:634`; `settle` `:659–703`; `reservedFor` `:704`; `reservedByPolicy` `:712`; `onlyReserverOrSelf` `:406–407`; `onlyPaymaster` `:411–412`
- `contracts/GasPassRegistry.sol` — `getRemainingQuota` `:585`; `getRemainingBudget` `:598`; `recordSpend` `:755`; `recordStreamDailySpend` `:794`
- `contracts/GasStreamController.sol` — `pauseStream` (owner-only) `:257`; `cancelStream` (owner-only) `:359`
- `contracts/SponsorshipPolicy.sol` — `maxGasPerTx == 0` reverts `:135`; no upper bound
- `tests/helpers/GasPassHarness.sol:497–500` — `postOpAsEntryPoint` (direct `vm.prank` call, not real EntryPoint)
- `tests/gas/GasProfilesPhase84.t.sol:204–215`; `tests/regression/RemediationPostOpGas.t.sol:305`; `tests/regression/RemediationR1.t.sol:220–225, :551`; `tests/unit/GasPassPaymaster.t.sol:90–95` — direct-call "retry" tests
- Design docs — `PHASE_8_5_1_ESCROW_DESIGN.md` §0.2 (state/functions), §0.3 rules 1–3 (proof sketch), §0.4 (ordering/gas), §3(e) (invariant (e) exact form), §3(f) (withdrawal gates), §3(g)(2)(3)(6) (retry + reconciliation), §4 (I-E1–I-E5); `PHASE_8_5_1_OPTIONS_COMPARISON.md` §0.4 steps 1–8, §2.8 (gas), §2.9 item 2; `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` §5b (9.21% / 15.70%)

---

*End of Phase 8.5.1-D — Sergeant 1 (P0 conservation invariant + EntryPoint lifecycle). DESIGN ONLY, read-only verification. No contract, SDK, script or test was modified; no transaction was broadcast; no PHRS was spent; no private key was used.*
