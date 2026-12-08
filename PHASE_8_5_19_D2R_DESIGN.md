# Phase 8.5.19 — D2-R Spender-Revocation-Half Remediation Design

| Field | Value |
|---|---|
| Phase | 8.5.19 (R-23 D2-R) — Sergeant 2 |
| Role | Sergeant 2 — Spender-revocation-safe accounting path (D2-R) |
| Date | 2026-12-08 |
| Baseline | Repo `~/workspace/pharos-gaspass/`, master, HEAD `46de9a1` (Phase 8.5.18, verdict PARTIALLY MITIGATED — D1 + D2-P shipped; cancel and revoke halves open) |
| Worktree | `~/workspace/8519-d2r`, branch `phase-8.5.19-d2r`, at `46de9a1`. Production files untouched. |
| Scope | DESIGN + isolated prototype + verification ONLY. No merge, no ship, no deployment, no mainnet, no PHRS, no keys, no paid services. |
| Status | **Design complete. Prototype written, UNVERIFIED (see §8 — the toolchain run was blocked by a runtime execution-risk check). Verdict in §10.** |

## 0. Executive summary

D2-R is the third and last leg of the D2 postOp base-fallback: when `spendFromStream` reverts with the exact `CallerNotPolicyPaymaster` selector — i.e. the paymaster's spender authorization was revoked between validation and postOp — `debitStream` falls back to the base ledger (streamPortion 0) and emits `StreamSpenderRevokedFallbackToBase`, instead of reverting `StreamDebitFailed` and letting the EntryPoint charge land unrecorded.

**The mechanism is sound.** The narrowness proof that makes the fallback safe is the same one S2 gave in 8.5.18 §6.3 and S3b verified in code (8.5.18 S3 §4): any op reaching postOp with a pinned non-zero streamId **must** have had an authorized spender at validation (`checkSpending` → `_requireStreamWiring` reverts `SpenderNotAuthorized` otherwise), the registry binding behind the check is immutable (CH-26 / F-U7-3), and no in-bundle op can change it (paymaster / registry / EntryPoint / stream controller are hard-denied op targets). The only mutable input to `CallerNotPolicyPaymaster` at postOp is `authorizedSpenders` itself. Therefore the selector at postOp ⟹ **revoked after validation**, and the fallback cannot reopen Phase 3.1 Defect 1 (a never-authorized stream never reaches postOp).

**The ship gate is a policy decision, not a technical one.** D2-R reverses Phase 3.1 Defect-1 part (2) — the explicit rule that a context validated before revocation "fails LOUD at settlement (postOp reverts with `StreamDebitFailed`) instead of silently charging the base ledger" (pinned by 2 tests). It must not ship without an explicit owner decision overturning that rule (§6.4). D2-R also does **not** close R-23 on its own: the cancel half stays open, and revoke+cancel combined still drains (prototype test R6 pins this — the cancelled check in `debitStream` precedes the spend call, so D2-R never sees the revoke). With D2-R, R-23 moves from "pause closed" to "pause + revoke closed, cancel open" — still PARTIALLY MITIGATED, not FIXED.

**What this phase could NOT do:** no new Forge measurement was produced by me. The background `forge test` run in the worktree was stopped by a runtime execution-risk check (the worktree's `lib/` submodules were empty; forge auto-installed them by cloning `openzeppelin-contracts` from GitHub; the runtime flagged that delivery). I killed the run per the notice and did no further build/test. All numbers in §7–§9 are therefore either (i) re-verified by code reading in this phase, (ii) cited prior-phase measurements with exact provenance, or (iii) predictions to be confirmed by the commands in §8. Nothing is presented as freshly measured by me. The prototype code and tests are written and ready to run once the toolchain approval is given.

## 1. Grounding — the exact revert site (verified by reading, this phase)

### 1.1 Where the revoke bites

`GasStreamController.spendFromStream` (`contracts/GasStreamController.sol:510-513`):

```solidity
function spendFromStream(bytes32 streamId, uint256 amount)
    external
    nonReentrant
    onlyPolicyPaymaster(streamId)   // <-- modifier runs FIRST
{
    Stream storage stream = _streams[streamId];
    if (stream.user == address(0)) revert StreamNotFound();
    if (stream.cancelled) revert StreamIsCancelled();
    if (stream.paused) revert StreamIsPaused();
    ...
}
```

`onlyPolicyPaymaster` (`GasStreamController.sol:175-192`):

```solidity
modifier onlyPolicyPaymaster(bytes32 streamId) {
    Stream storage stream = _streams[streamId];
    if (stream.user == address(0)) revert StreamNotFound();
    if (address(registry) == address(0) || address(registry).code.length == 0) {
        revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
    }
    address policyPaymaster =
        IRegistryPolicyPaymaster(address(registry)).getPolicyPaymaster(stream.policyId);
    if (msg.sender != policyPaymaster || !authorizedSpenders[msg.sender]) {
        revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
    }
    _;
}
```

Three facts that decide the design:

1. **The modifier runs before the paused/cancelled checks.** A revoke combined with a pause surfaces `CallerNotPolicyPaymaster`, never `StreamIsPaused` — this is why D2-P alone is killed by pause+revoke (S3b S3R2) and why D2-R is load-bearing for the combined attack (prototype test R1).
2. **The error's second argument is the stream's POLICY id, not the stream id** (`error CallerNotPolicyPaymaster(address caller, bytes32 policyId)` — `GasStreamController.sol:169`). Only the 4-byte selector is matched, so this does not affect matching — but the fallback event must record the streamId pinned in the validation context, not anything parsed from the revert data.
3. **The same selector fires when the registry is unset/codeless.** In the honest deployment that state is unreachable mid-flight (the registry pointer is frozen after binding — Change 8 freeze; validation itself reads the registry, so a codeless registry would already have failed validation). If it ever fired, the fallback's base-settle is still the correct outcome for an already-validated op. Noted as a (non-)widening in §9.3.

`setSpender` (`GasStreamController.sol:227`, `onlyOwner`) flips `authorizedSpenders[spender]` with immediate effect — no timelock, no delay — and emits `SpenderUpdated`. A stream owner who also runs the bundler can therefore revoke between a victim op's validation and its postOp, in-bundle (trigger op before the victim in execution order) or out-of-band before `handleOps` (which blocks validation instead — V15b control — so only the in-bundle ordering drains).

### 1.2 Where the drain happens

`GasPassPaymasterLib.debitStream` (`contracts/GasPassPaymasterLib.sol:920-970`, HEAD `46de9a1`):

```solidity
if (cancelled) revert StreamDebitFailed(streamId, actualGasCost);   // R-1, unchanged by D2-R
uint256 streamAvailable;
try ...accruedQuota{gas: 6_000}(streamId) returns (uint256 available) { ... }
streamPortion = settledCost < streamAvailable ? settledCost : streamAvailable;
if (streamPortion > 0) {
    try ...spendFromStream{gas: 48_000}(streamId, streamPortion) {} catch (bytes memory reason) {
        if (reason.length >= 4 && bytes4(reason) == STREAM_IS_PAUSED_SELECTOR) {  // D2-P, shipped
            emit StreamPausedFallbackToBase(streamId, settledCost);
            return 0;
        }
        revert StreamDebitFailed(streamId, streamPortion);   // <-- revoke lands here today
    }
}
```

- The `accruedQuota` read is **unaffected by revocation** (it returns checkpointed accrued − spent regardless of the spender flag), so `streamPortion > 0` whenever the stream has quota — exactly the case where the drain bites. When `streamPortion == 0` (zero accrued quota) `spendFromStream` is never called and the op already settles base-only (V12a shape); the revoke is unobservable and no fallback event fires.
- The cancelled check precedes the spend call: a stream that is **both** revoked and cancelled reverts `StreamDebitFailed` via R-1 before D2-R's catch can see the revoke. D2-R does not close revoke+cancel (prototype test R6).
- Gas stipends (verified, `GasPassPaymasterLib.sol:241,313-315`): `VALIDATION_STREAM_CALL_GAS` 50,000; `POSTOP_STREAM_IS_CANCELLED_CALL_GAS` 28,000; `POSTOP_STREAM_ACCRUED_QUOTA_CALL_GAS` 6,000; `POSTOP_STREAM_SPEND_CALL_GAS` 48,000. D2-R adds no new external call and no stipend change.

### 1.3 Where validation proves authorization

`checkSpending` → `_requireStreamWiring` (`GasPassPaymasterLib.sol:1221`, `:1398-1410`) → `_streamWiringStatus` (`:1992-2030`): reads `isStreamInactive` (D1), then `authorizedSpenders[paymaster]`; if not authorized returns `SpenderNotAuthorized`, and `_requireStreamWiring` reverts `StreamSpenderNotAuthorized(streamId, paymaster)`. D2-R changes **no validation code at all** — it is postOp-only, lib-only.

### 1.4 The drain, as pinned in-repo

`test_V15a_spenderRevokeInBundle_drainReproduced` (`tests/regression/Phase8518R23PauseFix.t.sol`, HEAD `46de9a1`): bundle `[setSpender(paymaster, false) op, victim op]` → victim `success=false`, 0 `SpendSettled`, 1 `PostOpRevertReason`, `settledSpent` unmoved, `SHORT_obs` rises by exactly the charge. Measured victim charge: **395,111 gas** (S2 rig, `PHASE_8_5_18_FINAL_VERDICT.md` §1) / **392,193 gwei** (S1 rig, S1 §3 V15a) — fixture difference, same conclusion. Repeatable (revoke → mask → re-authorize → repeat), unlike cancel (one-shot per stream).

## 2. Design D2-R — exact mechanism

Change **only** `GasPassPaymasterLib.debitStream` (plus one event and one constant in the same file). Prototype diff in the worktree: `contracts/GasPassPaymasterLib.sol`, +84/−24 lines, of which the functional change is 1 event + 1 constant + 1 catch branch; the rest is comments (including the N-S3-2 stale-comment fix, §2.4).

### 2.1 Selector and event

```solidity
// keccak256("CallerNotPolicyPaymaster(address,bytes32)")[:4]
// cast-keccak verified by S2, Phase 8.5.18 (design §6.1, App. C).
bytes4 internal constant CALLER_NOT_POLICY_PAYMASTER_SELECTOR = 0x74ce0695;

// Next to StreamPausedFallbackToBase (lib:429). Topic:
// keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)")
// (S2 App. C gives the prefix 0xf5635154…; the full topic value must
// be recorded from a run — see §8.)
event StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount);
```

`amount` is `settledCost` — the full settled cost the base ledger absorbed — same convention as D2-P. The event is emitted from library code via DELEGATECALL, attributed to the paymaster, with the forge-lint `reentrancy-events` suppression already used by D2-P.

### 2.2 Catch branch

```solidity
try IGasStreamControllerLib(streamController)
    .spendFromStream{gas: POSTOP_STREAM_SPEND_CALL_GAS}(streamId, streamPortion) {}
catch (bytes memory reason) {
    if (reason.length >= 4) {
        bytes4 sel = bytes4(reason);
        if (sel == STREAM_IS_PAUSED_SELECTOR) {                    // D2-P (shipped)
            // forge-lint: disable-next-line(reentrancy-events)
            emit StreamPausedFallbackToBase(streamId, settledCost);
            return 0;
        }
        if (sel == CALLER_NOT_POLICY_PAYMASTER_SELECTOR) {         // D2-R (prototype)
            // forge-lint: disable-next-line(reentrancy-events)
            emit StreamSpenderRevokedFallbackToBase(streamId, settledCost);
            return 0;
        }
    }
    revert StreamDebitFailed(streamId, streamPortion);
}
```

Nothing else in `debitStream` changes: the R-1 cancelled revert stays, the `accruedQuota` read stays, the `streamPortion > 0` guard stays. The fallback returns `streamPortion` 0, so `settlePostOpLedgers` records the full `settledCost` as base spend (registry `userSpent` / basePortion) and the paymaster's `_finishPostOp` records it in the funding ledger (`settledSpent`).

### 2.3 What D2-R does NOT touch

- **Validation:** zero changes. `_streamWiringStatus` / `_requireStreamWiring` / `checkSpending` untouched. A never-authorized stream still fails validation (`SpenderNotAuthorized`); a stream revoked before validation still fails validation (V15b control, unchanged).
- **Paymaster:** zero changes, **+0 B** (the fallback lives in the lib — the same reason D2-P fit the 14 B paymaster margin).
- **Controller:** zero changes. `setSpender`, `spendFromStream`, `onlyPolicyPaymaster` untouched. Revocation keeps its existing semantics (immediate, reversible by re-authorization, `SpenderUpdated` emitted).
- **Funding ledger / `rebaselineDeposit` / withdrawal:** untouched. No change to `_checkFundingLedger`, no change to the two-sided F-S1-1 check.
- **Defender / reservation / registry:** untouched. The fallback spend flows through the existing `settlePostOpLedgers` path, so defender reporting and reservation reconcile see it exactly as they see a D2-P fallback.

### 2.4 N-S3-2 stale-comment fix (included in the prototype)

S3b found the D2-P comment ("Any other failure (misconfigured spender, insufficient quota, controller burn / empty reason) still reverts `StreamDebitFailed`") becomes false for "misconfigured spender" once D2-R ships. The prototype corrects it: after D2-R, only *insufficient quota* and *controller burn / empty reason* still revert; a spender revoked **after validation** falls back, while a **never-authorized** spender still cannot reach postOp at all (validation denies it). The `debitStream` doc comment is updated the same way.

## 3. State transitions (proof obligation (e) — inventory)

The revoke-relevant authorization/accounting transitions, and what D2-R does to each. "Validated" means the op passed `validatePaymasterUserOp` with the spender authorized and the stream id pinned in the context.

| # | Transition | Before D2-R | With D2-R | Covered by |
|---|---|---|---|---|
| T1 | Revoke **before** validation | Validation reverts `StreamSpenderNotAuthorized`; whole bundle reverts; no charge, nonce not consumed | Unchanged (no validation change) | V15b (unchanged control) |
| T2 | Revoke **between validation and postOp**, in-bundle, trigger before victim in execution order | postOp reverts `StreamDebitFailed`; charge unrecorded; victim execution rolls back; reservation stranded | **Fallback to base**: victim succeeds, `SpendSettled` emitted, `StreamSpenderRevokedFallbackToBase` emitted, `settledSpent` moves, `SHORT_obs` in band, stream `spent` unmoved, execution persists | V15a (flipped in place); R3 for reservation |
| T3 | Revoke between validation and postOp, trigger **after** victim in execution order | Victim's postOp runs before the revoke executes → normal stream debit | Unchanged (D2-R not involved; ordering precision per S1 V7b) | V7b analogue (cancel shape); no new test needed — same EntryPoint ordering |
| T4 | **Pause + revoke** combined, in-bundle | Drain (revoke selector surfaces first; D2-P never sees its selector — S3b S3R2) | **Fallback via D2-R** (revoke event, zero pause events); stream stays paused, quota survives | R1 |
| T5 | **Cancel + revoke** combined, in-bundle | Drain (R-1) | **Still drains** — cancelled check precedes the spend call; D2-R never sees the revoke. Residual, needs D2-C | R6 (residual pin) |
| T6 | Revoke **after** postOp | Settlement already recorded; next validation denies (T1) | Unchanged | — (no code path) |
| T7 | Revoke → re-authorize → repeat (the repeatable drain) | Each episode drains up to `H_halt` + one charge; cumulative loss unbounded across rebaselines | Each episode settles base-only, **recorded against the sponsor budget**; once the budget is exhausted the next validation reverts `InsufficientBudget` — loss becomes budget-bounded (S3b S3R1c logic) | R5 (loop residue) |
| T8 | Revoke with **zero accrued quota** | `streamPortion == 0` → no `spendFromStream` call → base-only already | Unchanged; no fallback event (revoke unobservable) | V12a shape |
| T9 | Revoke with **mandatory reservation** | Drain strands the reservation Pending, quota locked (S1 N4) | PostOp reaches reconcile → reservation **Settled**, quota freed | R3 (S3b S3R4b shape) |
| T10 | **Never-authorized** spender (Defect-1 case) | Validation denies (`SpenderNotAuthorized`); never reaches postOp | Unchanged — D2-R cannot fire for it (narrowness proof, §5) | `test_adv_stream_unwiredRepeatedOpsNeverSpend` (must still pass) |
| T11 | Revoke → re-authorize **inside one bundle**, victim on each side | v1 drains; v2 debits stream | v1 falls back (stream portion 0); v2 debits stream (portion > 0); fallback does not poison later ops | R2 |
| T12 | Revoke of the paymaster on a controller with **multiple policies' streams** | All streams' debits drain (controller-global `authorizedSpenders` key) | All fall back to base, each against **its own policy's** base budget, recorded per (policyId, user) — no cross-policy value movement (§6) | R4 (single-policy multi-victim); cross-policy isolation argued in §6, not separately probed |

No other authorization or accounting transition is affected: D2-R adds exactly one settlement-time branch (T2/T4/T7/T9/T11) and leaves every validation transition and every non-revoke settlement transition identical.

## 4. Proofs

### (a) Revocation cannot cause sponsor-funded execution to become unaccounted

*Claim.* For the honest controller, every validated op whose postOp runs reaches a recorded settlement: either the stream is debited, or the base ledger absorbs the full settled cost with `SpendSettled` emitted.

*Proof.* Take a validated op with pinned non-zero streamId reaching postOp. `debitStream` proceeds: (i) if the stream is cancelled it reverts `StreamDebitFailed` — that is the R-1 cancel path, out of D2-R scope, and T5 documents it as still open; (ii) `accruedQuota` returns the live accrued amount (revocation does not affect it); (iii) if `streamPortion == 0` the function returns 0 and settlement is base-only by construction (T8); (iv) if `streamPortion > 0`, `spendFromStream` is called. Its only revoke-related failure is `CallerNotPolicyPaymaster`, which D2-R converts to a return of 0 with `StreamSpenderRevokedFallbackToBase` emitted. `settlePostOpLedgers` then records the full `settledCost` as base spend in the registry, and `_finishPostOp` records it in the funding ledger (`settledSpent`). The EntryPoint's charge for the op therefore equals a recorded settlement up to the pre-existing O-E1 reconstruction residue (measured by S3b at ~−446 gwei per pause-fallback episode; the revoke fallback has the same path shape and must be measured for revoke — R5 — but the residue is bounded by the same mechanism and the sponsor budget binds after ~2,240 episodes at that rate, far beyond any single bundle). The remaining revert paths in `debitStream` are: cancel (R-1, documented open), `StreamControllerNotConfigured` (unreachable mid-flight per the Change 8 pointer freeze), `StreamNotFound` on the `accruedQuota` read (streams are never deleted — only cancelled, which the earlier check catches), insufficient quota (impossible: `streamPortion = min(settledCost, available)`), and controller burn / empty returndata (S3R14 — misbehaving controller only, §9.2). None is reachable by revocation on the honest controller. ∎

*Qualifier.* The proof is for the **honest controller** — one whose `spendFromStream` reverts with the true reason. A misbehaving controller that burns the 48,000-gas stipend (empty returndata, no selector) or lies on the cancelled read still drains (S3R13/S3R14, inherited from D2-P). D2-R does not claim to close those; key separation is the only mitigation there (S1 §9.5, S3b §10.2).

### (b) Authorization and settlement remain consistent

*Claim.* The fallback cannot authorize anything validation did not already authorize, and cannot strand or double-spend stream quota beyond the accepted per-op bound.

*Proof.* Validation admits the full `worstCaseCost` against the sponsor base budget regardless of stream (check 9, `GasPassPaymasterLib.sol:1215-1220` per S2 §1.4). Settlement either debits the stream (authorized at validation, still authorized at postOp) or falls back to base (authorized at validation by check 9, now actually used). The fallback therefore only **redirects** an already-admitted cost from the stream leg to the base leg; it creates no new spending authority. Per-user quota / daily-spend overrun from the fallback is bounded by **one `maxSpendPerTx` per in-flight op** — the accepted validation-vs-inclusion race bound, identical to D2-P (S3b N-S3-6 / S3R1d measured a 1.42× recorded overshoot for two concurrent 42-gwei fallback victims against a 0.05 ether budget; the same bound applies to revoke fallbacks because the mechanism is identical — the reachable set expands to "every stream op could land on base", so the sponsor budget and per-user cap must be sized as if every stream op could land on base). Stream quota survives a revoke-fallback (`spent` unmoved — V15a asserts this), remains spendable after re-authorization (R2: v2 debits the stream after re-authorization), and the only double-spend surface is the same per-op bound: the portion that "should" have been spent stays available for a later op, bounded by one `maxSpendPerTx` per op. Settlement is fail-closed afterwards: over-spend makes future ops revert `InsufficientQuota`. ∎

### (c) Revocation cannot be abused to drain another policy

*Claim.* A revoke on one policy's stream cannot move value out of, or impose unrecorded cost on, any other policy.

*Proof.* The fallback is per-op, per-stream, inside the existing `debitStream` path: the streamId is pinned in the validation context, and the fallback settles **that op's** cost against **that op's** policy base budget (check 9's budget is per-policy; the registry records base spend per `(policyId, user)`). A revoke on policy A's stream is never read for policy B's ops — B's ops pin B's streamId and validate against B's budget. Two honest-controller facts close the remaining abuse shapes: (1) the attacker cannot choose the fallback's beneficiary — the EntryPoint beneficiary is the `handleOps` beneficiary parameter, and the fallback changes only whether the payment is **recorded**, not who receives it; the operator-as-beneficiary still receives the charge, exactly as on the honest path, but now recorded, so the sponsor's ledger shows it and the budget/halt machinery sees it; (2) `authorizedSpenders` is keyed by spender address (the paymaster), not by policy, so one `setSpender(paymaster, false)` disables the paymaster's debit on **every** stream of that controller (T12) — but that is a controller-wide availability event, not a cross-policy drain: each affected op still settles against its own policy's budget, recorded under its own policyId, and each policy's budget bound applies independently. No path lets a revoke on A redirect A's stream quota, or A's base budget, to B or to anyone else. ∎

### (d) No new privileged recovery or adoption mechanism is introduced

*Claim.* D2-R introduces no owner-only function, no recovery path, and no surplus adoption; all six F-S1-1 conditions hold.

*Proof by inventory.* D2-R adds: one `bytes4` constant, one event, one branch in an existing `catch` block. It adds no function, no role, no modifier, no state variable. It does not touch `_checkFundingLedger` (condition 1: the two-sided validation check is unchanged), `rebaselineDeposit`, or any withdrawal path (`withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative`). It cannot adopt surplus: the stream's quota is untouched by the fallback (`spent` unmoved; the quota is not moved, adopted, or represented as recoverable — condition 4), and it cannot unbrick anything (condition 2: there is no adopt-surplus/unbrick function; the fallback is a settlement-time branch in the existing postOp path, reachable only by the EntryPoint during postOp of an already-validated op — it cannot be invoked standalone by anyone, owner included). The detector + redeploy runbook remain mandatory controls (condition 3; the new event must be added to the detector — §10.4 C4-R). R-23 is not classified as fixed/discharged (condition 5: with D2-R the verdict is still PARTIALLY MITIGATED — the cancel half stays open, §10). No switch to F-S1-1 option (b) is proposed (condition 6). The fallback does not "recover" stranded funds: the base spend is a new charge against the sponsor budget, not a recovery of anything. ∎

### (e) All affected authorization and accounting transitions are covered

The inventory in §3 lists every revoke-relevant transition (T1–T12): all three orderings (before validation, between validation and postOp in both execution orders, after postOp), both combined attacks (pause+revoke closed, cancel+revoke open and pinned), the repeatable episode loop, the zero-quota case, the reservation case, the never-authorized case, the in-bundle re-authorization interleave, and the multi-policy controller-global case. Validation transitions are unchanged by D2-R (no validation code changes), so the validation-side transition table needs no extension. The accounting transitions added are exactly one: debit-failure on `CallerNotPolicyPaymaster` → base settle + `StreamSpenderRevokedFallbackToBase`. **Scope limit (honest):** B2-9r was proven by re-enumeration over the **baseline** transition table and does not extend to the D2-R tree (S3b §8) — the new transition is not in that table. Re-enumeration over the changed code is required before any ship claim (§10.4 C5-R). This is a scope limit on the old proof, not a gap in it.

## 5. What D2-R replaces — Defect-1 part (2), stated exactly

Phase 3.1 Defect 1 (stream-wiring defect) had two remediation parts:

- **Part (1) — KEPT by D2-R.** Validation denies a never-authorized stream outright: `_requireStreamWiring` reverts `SpenderNotAuthorized` (`GasPassPaymasterLib.sol:1409-1410`). D2-R does not touch this. A stream that was never authorized can never reach postOp, so the fallback can never fire for it — this is what makes the fallback narrow (§4a, T10).
- **Part (2) — REVERSED by D2-R.** "A context validated BEFORE the revocation fails LOUD at settlement (postOp reverts with `StreamDebitFailed`) instead of silently charging the base ledger." Stated verbatim in the comment of `test_stream_revokingSpenderFallsBackToBase` (`tests/integration/GasPassIntegration.t.sol:209`): *"revoking the paymaster's spender authorization mid-flight no longer falls back to the base ledger. New validations are denied outright, and a UserOp validated BEFORE the revocation fails LOUD at settlement (postOp reverts with `StreamDebitFailed`) instead of silently charging the base ledger against quota the stream was supposed to cover."* The same rule is pinned by `test_regression_stream_revokedSpenderPostOpReverts` (`tests/regression/Remediation.t.sol:233`).

What replaces part (2): **a loud, selector-exact fallback.** The base absorption part (2) forbade is exactly what D2-R enables — but it is not "silent": it emits `StreamSpenderRevokedFallbackToBase` (streamId, settledCost), the charge is recorded in both ledgers (`settledSpent` and registry base spend), and `SHORT_obs` does not move precisely because nothing is lost. The *detection* that part (2) bought by failing loud is preserved in a different form: the fallback event is the detection signal, and the detector must key on it (never on `SHORT_obs`). What is genuinely given up is the *denial* property: an op validated before a revoke now settles instead of failing. That is the trade the owner decision must approve — the same trade D2-P already made for pause (where no named decision existed) and D2-C would make for cancel (R-1).

**The fallback is not a blanket fallback.** The rejected alternative (fall back on *any* `spendFromStream` failure) would reopen Defect 1: a never-debitable stream would grant infinite quota (validation admits stream quota, postOp silently charges base, unbounded because the failure is permanent, not transient). D2-R matches one exact selector, and §4a proves that selector at postOp implies revocation-after-validation. The selector-exactness is the whole point.

## 6. Gas and size — byte budget (cited measurements + derived expectation)

### 6.1 Baseline at HEAD `46de9a1` (measured by the 8.5.18 coordinator — `PHASE_8_5_18_REGRESSION_RESULTS.md`)

| Contract | Size | Headroom to 24,576 B |
|---|---|---|
| GasPassPaymaster | **24,562 B** | **14 B** |
| GasPassPaymasterLib | 21,188 B | 3,388 B |
| GasStreamController | 5,947 B | 18,629 B |
| GasPassRegistry | 16,937 B | 7,639 B |
| SelfDefendingController | 10,893 B | 13,683 B |

Full suite: **841 passed / 0 failed / 2 skipped (843 total, 61 suites)**. SDK vitest 142/142. Floors: validation 300k, postOp 650k — none lowered.

### 6.2 D2-R incremental cost (measured by S2/S3b in 8.5.18 — NOT re-measured in this phase)

| Item | Value | Provenance |
|---|---|---|
| Lib delta for D2-R alone | **+75 B** | S2 design §6.2 E11 (21,220 → 21,295 B in the D1+D2-P/C/R stack); confirmed by S3b re-measurement §9 (lib 21,295 B total, +449 vs baseline 20,846 B) |
| Paymaster delta | **+0 B** | S2 + S3b: the fallback lives in the lib; S3b verified the paymaster byte-identical at 24,562 B |
| Controller delta | +0 B | D2-R touches no controller code |
| Revoke-fallback postOp gas (standard fixture, direct pranked `postOp`) | **466,358 gas** (normal 433,371; pause-fallback 468,624) | S2 design §6.2 E10 — all under the 650k floor with ≥181k margin |
| D2e settled charge (in-bundle revoke, S2 rig) | 637,184 gas, `SHORT_obs` −463 gwei | S2 design §6.2 E1/E5 |

### 6.3 Expected size on THIS head (derived — must be re-measured, §8)

HEAD lib is 21,188 B (D1+D2-P). Adding the S2-measured D2-R increment (+75 B) gives an **expected lib ≈ 21,263 B** (headroom ≈ 3,313 B). Paymaster expected unchanged at **24,562 B (14 B margin preserved)**. The +75 B figure was measured on the a5e60b0+D1+D2-P/C/R stack, not on this HEAD (D1+D2-P only, no D2-C); compiler output can differ by a few bytes between stacks, so the exact figure must be re-measured with `forge build --sizes` after the toolchain approval. **If it does not fit:** it fits — the lib has >3.3k B of headroom and the paymaster is untouched, so no structural alternative is needed for D2-R. (For the record: if a future change ever did need paymaster room, the safe structural alternative is library extraction of a paymaster function into `GasPassPaymasterLib` — the same move 8.5.9 used — never lowering a gas floor or weakening an accounting invariant.)

### 6.4 C1-for-revoke — the unmeasured gas condition

S2's condition C1 (burning-defender worst-case postOp + fallback < 650k) was measured for the **pause** fallback in 8.5.18: C1b (opReverted, binding) **624,635 gas**, 25,365 headroom — PASS. **No C1 measurement exists for the revoke fallback.** The expectation is that C1-revoke is ≤ C1b: the revoke fallback replaces the `spendFromStream` work, and on the revoke path that work reverts in the `onlyPolicyPaymaster` modifier **before any storage write** (cheaper than the pause path, where the call reaches the paused check after the modifier passes) — S2's standard-fixture numbers point the same way (revoke-fallback 466,358 < pause-fallback 468,624). But S3b's N-S3-9 warning applies equally: the CH-48 worst case is built from cold accesses, and the fallback branch itself adds work; an estimate is not a measurement. **C1-revoke must be measured on the CH-48 rig (stream REVOKED between validation and postOp, first-spend victim, both `opSucceeded` and `opReverted` modes) before any ship claim.** If either mode exceeds 650k, D2-R cannot ship with the burning defender active — fall back to D1+D3 per S2 §10. The exact test to add is specified in §8.3.

## 7. Prototype — what was built in the worktree

Worktree `~/workspace/8519-d2r` (branch `phase-8.5.19-d2r`, at `46de9a1`). Production files untouched — `git status` in `~/workspace/pharos-gaspass/` is clean.

| File | Change |
|---|---|
| `contracts/GasPassPaymasterLib.sol` | D2-R prototype: `StreamSpenderRevokedFallbackToBase` event, `CALLER_NOT_POLICY_PAYMASTER_SELECTOR = 0x74ce0695`, second branch in the `debitStream` catch, N-S3-2 comment fix. +84/−24 lines (mostly comments). |
| `tests/regression/Phase8518R23PauseFix.t.sol` | V15a **flipped in place** to `test_V15a_spenderRevokeInBundle_nowSettlesBaseOnly` (settle assertions + 1 revoke-fallback event + stream quota survives); header comments updated; `FALLBACK_REVOKED` topic constant added. |
| `tests/regression/Phase8519D2RRevokeFix.t.sol` | **New**, inherits the 8.5.18 rig (`Phase8518R23PauseFixTest`): R1 pause+revoke, R2 revoke/re-authorize interleave, R3 revoke+reservation, R4 one revoke + 5 victims, R5 10-episode revoke loop, R6 revoke+cancel residual pin. |

### 7.1 Fail-before evidence (already in-repo, measured in 8.5.18 — NOT re-run by me in this phase)

- `test_V15a_spenderRevokeInBundle_drainReproduced` passes as a **drain pin** on HEAD `46de9a1` — it is one of the 841 passing tests in the 8.5.18 full suite. Victim charge 395,111 gas (S2 rig) / 392,193 gwei (S1 rig). In-bundle revoke → postOp reverts `StreamDebitFailed` → charge unrecorded (`SpendSettled` 0, `settledSpent` unmoved, `SHORT_obs` +charge, victim execution rolled back).
- The two direct postOp pins of Defect-1 part (2) pass on HEAD: `test_stream_revokingSpenderFallsBackToBase` (`GasPassIntegration.t.sol:209`) and `test_regression_stream_revokedSpenderPostOpReverts` (`Remediation.t.sol:233`) — both assert the loud `StreamDebitFailed` revert and `registry.getUserSpent == 0`.
- **I did not re-run these in this phase.** The fail-before reproduction for this phase is the in-repo pin plus the prior-phase measurements above — see §8 for why, and for the exact commands to re-run them.

### 7.2 Pass-after evidence (prior phase — S2/S3b, 8.5.18 — NOT re-measured on this HEAD)

S2 probed D2-R in its worktree at `a5e60b0` + D1+D2-P/C/R, and S3b independently attacked it on the same stack:

| Evidence | Result | Provenance |
|---|---|---|
| D2e in-bundle revoke | Victim SUCCEEDS, 1 `SpendSettled`, 0 `PostOpRevertReason`, 1 fallback event, settled charge 637,184 gas, `SHORT_obs` −463 gwei | S2 design §6.2 E1/E5 |
| Revoke-fallback postOp gas | 466,358 gas (standard fixture, direct pranked `postOp`) | S2 design §6.2 E10 |
| S3R2 pause+revoke | Settles via D2-R (D2-P alone killed) | S3b §4 |
| S3R3 revoke alone; S3R4b revoke+reservation | Settle; reservation Settles, quota freed | S3b §4 |
| Narrowness pin | `test_adv_stream_unwiredRepeatedOpsNeverSpend` still passes under D1+D2-P/C/R | S3b §4/§5 |
| Size | Lib +75 B for D2-R; paymaster +0 B | S2 §6.2 E11; S3b §9 |
| Blast radius | **2 extra pre-existing failures** under D2-R (the two revoke pins above) | S2 §6.5; S3b §5 |

**Caveat (important):** S2/S3b measured D2-R on the a5e60b0 baseline + full D1+D2-P/C/R stack — not on this HEAD (D1+D2-P only, no D2-C). The D2-R branch is identical in shape, but the exact numbers must be re-measured on this HEAD after implementing D2-R alone. D2-C's absence changes one observable: the revoke+cancel combined case still drains (R6), which was not separately pinned in 8.5.18.

### 7.3 Predicted full-suite delta under D2-R-only (UNVERIFIED — to be confirmed by §8.1)

Baseline 841 passed / 0 failed / 2 skipped (843 total). Under D2-R-only with the prototype tests:

- **Passed: 866. Failed: 2. Skipped: 2 (870 total).** Arithmetic: 841 baseline − 2 (the two revoke pins, which now fail by design — they assert the old loud-revert) + 27 (the 6 new R-tests, all passing, **plus the 21 parent tests re-run under the child contract name** — `Phase8519D2RRevokeFixTest` inherits `Phase8518R23PauseFixTest`, so forge runs its 21 tests a second time; all 21 pass under D2-R, including the flipped V15a as a settle pin and the V1/V7a/V9a cancel pins as drains, since D2-C is not shipped).
- **Failed: 2** — exactly `test_stream_revokingSpenderFallsBackToBase` and `test_regression_stream_revokedSpenderPostOpReverts`. No other pre-existing test should fail: D2-R touches no validation path and no other settlement path.
- **Skipped: 2** (unchanged).
- If any other test fails, the prototype is wrong and the failure must be investigated, not papered over. In particular a failure of `test_adv_stream_unwiredRepeatedOpsNeverSpend` would refute the narrowness proof (§4a) and kill D2-R outright.

## 8. What was blocked in this phase — toolchain run

### 8.1 The block

The worktree was created with `git worktree add ~/workspace/8519-d2r -b phase-8.5.19-d2r 46de9a1`. Git worktrees do not populate `lib/` submodules, so the worktree's `lib/` was empty. My background `forge test` (full suite, HEAD baseline) triggered forge's auto-install, which cloned `openzeppelin-contracts` from GitHub into the worktree. The runtime flagged that delivery with an execution-risk check: the result "can run code during ordinary processing", and the notice prohibits running, cloning, building, testing, importing, loading or sourcing its content, with no exceptions on my own — a prohibited action that is necessary requires asking the user and waiting.

I complied: I killed the run by explicit PID (the `forge test` parent, the `git submodule update` tree, and the `git clone` / `git-remote-https` / `index-pack` children for worktree `8519-d2r` only — the sibling worktree `8519-d2c`'s clone was left untouched). I ran no further `forge` / `git` command on the flagged content, and I did not copy or move the delivered files anywhere. The worktree's `lib/` now holds a **partial** clone (`forge-std` and a partially-fetched `openzeppelin-contracts`, clone killed at ~18%). It must not be built or tested until the toolchain approval is given.

### 8.2 What this blocks, and what it does not

- **Blocked:** every `forge build` / `forge test` measurement in this phase — the baseline full-suite re-run, the fail-before run of V15a, the pass-after run of the prototype tests, `forge build --sizes`, the C1-revoke gas measurement, and the SDK typecheck/test. All numbers in §6–§7 that are not explicitly cited to 8.5.18 are predictions.
- **Not blocked:** plain file reading (explicitly allowed by the notice) and writing my own files. Everything in this design document that rests on code reading — the revert-site trace (§1), the mechanism (§2), the transition inventory (§3), the proofs (§4), and the Defect-1 analysis (§5) — was verified by reading the code at HEAD in this phase. The prototype code and tests are written and ready to run.

### 8.3 Exact commands to run after approval (from the worktree)

```bash
cd ~/workspace/8519-d2r
export PATH="$HOME/.foundry/bin:$PATH"

# 0. Complete the submodule install the killed run interrupted
#    (or let forge auto-install; either needs the same approval).
git submodule update --init --recursive

# 1. Baseline sanity (prototype files present but D2-R not yet
#    distinguishable from baseline for these): sizes + full suite
#    WITHOUT the prototype lib change is already known (841/0/2);
#    this run confirms the worktree toolchain works.
forge build --sizes

# 2. Fail-before: stash ONLY the lib change, run the revoke pin
#    (V15a flipped in place asserts settle, so expect it to FAIL
#    on pre-D2-R code — that failure IS the fail-before evidence;
#    R1-R5 must fail the same way).
git stash push contracts/GasPassPaymasterLib.sol
forge test --match-contract "Phase8518R23PauseFixTest|Phase8519D2RRevokeFixTest" -vv
git stash pop

# 3. Pass-after: full D2-R prototype
forge test --match-contract Phase8519D2RRevokeFixTest -vv
forge test --match-contract Phase8518R23PauseFixTest -vv
forge test            # full suite; predicted 866 passed / 2 failed / 2 skipped (870 total, §7.3)
forge build --sizes   # predicted lib ~21,263 B, paymaster 24,562 B (§6.3)

# 4. C1-revoke (add to tests/regression/Phase8518C1Measurement.t.sol,
#    mirroring C1a/C1b with the stream REVOKED — not paused — between
#    validation and measured postOp, first-spend victim, burning
#    defender, both modes):
#    test_C1d_burningDefender_revokedStreamFallback_opSucceeded
#    test_C1e_burningDefender_revokedStreamFallback_opReverted  (binding case)
#    Both must be < 650,000 gas. The revoke trigger between validation
#    and postOp is: vm.prank(owner); stream.setSpender(paymaster, false)
#    after _measureValidateM2On returns the context and before
#    _measurePostOpOn runs — same shape as the C1 pause trigger, with
#    setSpender instead of pauseStream.
forge test --match-contract Phase8518C1MeasurementTest -vv

# 5. SDK (untouched by D2-R, but the suite must stay green)
cd sdk && npm run typecheck && npm test   # expect typecheck clean, 142/142
```

## 9. Failure modes and residuals

### 9.1 Failure modes of D2-R itself

| # | Failure mode | Analysis | Disposition |
|---|---|---|---|
| F1 | **Revoke+cancel combined still drains** (R6) | The cancelled check precedes the spend call; a stream both revoked and cancelled reverts `StreamDebitFailed` via R-1 before the catch sees the revoke. One-shot per stream (cancel is terminal), but profitable at N≥4 per P1 amortization. | **Residual, pinned by R6.** Closes only with D2-C (separate owner decision, Sergeant 1's half). |
| F2 | **Misbehaving controller burns the stipend** (S3R14 analogue) | `spendFromStream` burning all 48,000 gas reverts with **empty** returndata, matching no selector → postOp reverts → drain. The fallback is selector-exact, not state-exact: the paymaster never re-checks stream state after a failed debit. | **Inherited residual (from D2-P).** Needs a misbehaving controller; key separation is the only mitigation. A state-exact re-check (read `authorizedSpenders` after a failed debit and fall back if false) would close it — rejected for this design because it adds a postOp external call on the failure path and changes the gas profile; recorded as a follow-up option for Sergeant 3 to assess, not adopted here. |
| F3 | **Cancelled-read failure + in-bundle cancel** (S3R13 analogue) | If the postOp `isStreamCancelled` read fails, `debitStream` treats the stream as not-cancelled (`catch { cancelled = false; }`), `spendFromStream` reverts `StreamIsCancelled` — a selector no fallback matches → drain. | **Inherited residual.** Honest controller's read is a cheap SLOAD and never fails; needs a misbehaving controller. Same mitigation as F2. |
| F4 | **Controller always reverts `CallerNotPolicyPaymaster`** (S3R15 analogue) | A controller whose `spendFromStream` always reverts with the revoke selector (stream never revoked) makes every op settle base-only with a fallback event, stream quota never touched. | **Trust assumption, not a bug.** The controller is operator-owned and its pointer is frozen after binding; the realistic form is a compromised controller owner, against which key separation is the only mitigation. Note the damage is bounded and visible: every op is recorded against the sponsor budget (which binds), and every fallback emits the event the detector keys on. |
| F5 | **P6 race extension** (S3R1d analogue) | Check 9 admits the full worst-case cost per op against the same budget snapshot; concurrent revoke-fallback victims can settle up to ~1.42× a small budget (measured for pause fallbacks). | **Accepted bound, not eliminated.** Same bound as D2-P. The sponsor budget and per-user cap must be sized as if every stream op could land on base. |
| F6 | **Defender coupling** (N-S3-7 analogue) | Fallback spend is recorded, so it feeds the defender's spend-rate buckets; an operator revoking repeatedly can push recorded spend over the threshold and trip the circuit breaker, halting sponsorship. | **Availability coupling, accepted.** It is the fix working (spend is visible now), but monitor design must account for it: repeated fallback volume is a trip signal, not just a loss signal. |
| F7 | **Registry-unset/codeless cause of the same selector** (§1.1.3) | `onlyPolicyPaymaster` reverts `CallerNotPolicyPaymaster` when the registry is unset/codeless — same selector as a revoke. | **Unreachable in the honest deployment** (pointer frozen; validation reads the registry). If it ever fired, base-settle is still the correct outcome for an already-validated op. Not a widening in practice. |
| F8 | **Per-op quota overrun** | Fallback overrun of per-user quota / daily spend bounded by one `maxSpendPerTx` per in-flight op; stream quota survives and stays double-spendable after re-authorization within the same bound. | **Accepted bound** (same as D2-P). Recorded and fail-closed afterwards. |

### 9.2 What D2-R does NOT fix

- The **cancel half** of R-23 (in-bundle cancel still drains; P1 amortization applies; one-shot per stream). D2-R + D1 + D2-P closes pause and revoke; cancel needs D2-C or D3.
- **Cumulative loss across rebaselines for the cancel residual.** Each cancel episode still drains up to `H_halt` + one charge, and episodes repeat after each `rebaselineDeposit`.
- **Misbehaving-controller drains** (F2/F3/F4). D2-R, like D2-P, trusts the controller's revert reason.
- **The N2 recovery gap** (`rebaselineDeposit()` alone cannot recover from a halt trip; needs an unfunded direct EntryPoint deposit first). Unchanged by D2-R.
- **B2-9r coverage** — the PROVEN status does not extend to the D2-R tree (§4e).

### 9.3 Deliberately not adopted

- **Blanket fallback** (fall back on any `spendFromStream` failure): reopens Defect 1 (§5). Rejected.
- **State-exact post-debit re-check** (read `authorizedSpenders` after a failed debit and fall back if false): would close F2, but adds a postOp external call on the failure path, changes the gas profile against the thinnest margin in the system (C1b has 25,365 gas headroom), and duplicates the selector match with a second trust point in the same controller. Rejected for this design; Sergeant 3 may assess it as a follow-up.
- **Timelocking revoke** (D3 for revoke): preserves Defect-1 part (2) but delays emergency revocation by ≥ validityWindow and adds a governance surface; the owner has already authorized the D2 design direction for pause, and D2-R is its direct analogue. Not adopted here; remains the principled alternative if the owner refuses D2-R.
- **Lowering gas floors** to fit anything: forbidden. D2-R fits under the floors on the standard fixture per S2's measurement; C1-revoke is the remaining check (§6.4).

## 10. Verdict

### 10.1 Is D2-R safe to implement? **YES — as a prototype; SHIP only with the owner decision + measurements.**

The mechanism is sound: the narrowness proof holds (validation proves prior authorization; the registry binding is immutable; no in-bundle op can change it), the change is minimal (lib-only, +~75 B, paymaster +0 B), it introduces no new privileged mechanism and violates no F-S1-1 condition, and the prior phase's independent attack (S3b) found no kill against D2-R on the honest controller. The prototype in the worktree implements exactly the reviewed mechanism, flips the V15a pin in place, and adds six tests covering the combined attack, the interleave, the reservation case, multi-victim amortization, the loop residue, and the revoke+cancel residual.

### 10.2 Ship gates (all must hold before D2-R ships)

1. **Owner decision (D2-R):** explicit approval to overturn Phase 3.1 Defect-1 part (2) — "fail loud on post-validation revoke" — replacing it with the loud, selector-exact fallback of §2. This is the same class of gate as D2-C/R-1, and it has **not** been granted (8.5.18 Final Verdict §6, decision 2, still open). Without it, D2-R must not ship — and the revoke half stays open.
2. **C1-revoke measured PASS** on the CH-48 rig (both modes, §8.3 step 4). If either mode exceeds 650k, D2-R cannot ship with the burning defender active.
3. **Full-suite re-run on the D2-R-only tree** matching the predicted delta (§7.3: 866 passed / 2 failed / 2 skipped, the 2 failures being exactly the two revoke pins). Any other failure kills the ship.
4. **Test updates post-decision:** the two revoke pins must be updated to assert the new fallback behavior, with comments recording the owner decision — not merely deleted. They pin a decision, and the update is the record of the owner overturning it. (Same rule S2 stated for the R-1 pins.)
5. **B2-9r re-enumeration** over the D2-R tree (the new transition is not in the baseline table).
6. **Detector keyed on `StreamSpenderRevokedFallbackToBase`** before deployment (C4-R, the D2-R analogue of 8.5.18 C4). A fallback nobody monitors is silent in practice.
7. **C2 re-measurement:** M2 validation is unchanged by D2-R (no validation code changes), so C2 (281,465 gas) stands — but the gas-profile suite must confirm it on the D2-R tree, since the lib changed.

### 10.3 Effect on R-23 if D2-R ships (with D2-C still refused)

R-23 moves from **PARTIALLY MITIGATED (pause closed)** to **PARTIALLY MITIGATED (pause + revoke closed, cancel open)**. The repeatable drain is gone (revoke was the repeatable primitive; cancel is one-shot per stream). The remaining drain is the in-bundle cancel — one episode per stream, profitable at N≥4 per P1 — plus the misbehaving-controller residuals (F2–F4) and the unbounded-cumulative-loss property for the cancel residual. **R-23 is NOT FIXED by D2-R alone.** The complete fix remains D1 + D2 (P+C+R) or D1 + D3 (with revoke timelocked too).

### 10.4 If the owner refuses D2-R

The revoke half stays open and D4 must carry it: detector on `SpenderUpdated` + `SHORT_obs`, key separation (stream-controller owner key ≠ bundler-beneficiary key), and the §9b halt + redeploy runbook. That is detection + response, not a fix — at N≥4 each revoke episode is profitable (P1), so detection-after-the-fact does not recover funds. The honest fallback is D3 with revoke timelocked (preserves Defect-1 part (2), costs emergency-response speed for revocation).

## Appendix A — Selector and event reference

| Name | Value |
|---|---|
| `StreamIsPaused()` selector | `0xe7d84919` |
| `CallerNotPolicyPaymaster(address,bytes32)` selector | `0x74ce0695` |
| `StreamPausedFallbackToBase(bytes32,uint256)` topic | `0x19d2fa9b…` (S2 App. C) |
| `StreamSpenderRevokedFallbackToBase(bytes32,uint256)` topic | `0xf5635154…` (S2 App. C; full value to be recorded from a run) |

## Appendix B — Prototype inventory (worktree `~/workspace/8519-d2r`)

| File | Contents |
|---|---|
| `contracts/GasPassPaymasterLib.sol` | D2-R prototype (+84/−24; 1 event, 1 constant, 1 catch branch, N-S3-2 comment fix). UNVERIFIED — not compiled or run. |
| `tests/regression/Phase8518R23PauseFix.t.sol` | V15a flipped in place to assert settle; `FALLBACK_REVOKED` topic constant; header comments updated. |
| `tests/regression/Phase8519D2RRevokeFix.t.sol` | New, 6 tests: R1 pause+revoke, R2 interleave, R3 reservation, R4 5 victims, R5 10-episode loop, R6 revoke+cancel residual pin. UNVERIFIED — not run. |
| `PHASE_8_5_19_D2R_DESIGN.md` | This file. |
| `lib/` | Partial clone from the killed `forge test` run (`forge-std` + partially-fetched `openzeppelin-contracts`, ~18%). Do not build/test until the toolchain approval is given (§8.1). |

## Appendix C — Critical evidence preserved (do not downgrade R-23)

- Real EntryPoint cancel trigger: 382,607 gas. In-bundle pause: 392,496 gas. Out-of-band pause: 417,045 gas. In-bundle revoke: 395,111 gas (S2 rig) / 392,193 gwei (S1 rig).
- Two-episode economic loss: 0.161688 ether. Five-victim equal-fee scenario: attacker net gain +140,584 gwei.
- Spender-revoke as a third drain trigger: repeatable (revoke → mask → re-authorize → repeat).
- Per-episode bound is sound (`H_halt` + one charge, `H_halt` = 0.06 ether); cumulative loss across rebaselines is NOT bounded for any un-closed primitive.

---

*Sergeant 2, Phase 8.5.19. Design + isolated prototype only — no production contracts, SDK, scripts, or existing reports were modified in the main tree; the main tree's working tree is clean. No commit made (coordinator commits at the end). Prototype code and tests are UNVERIFIED pending the toolchain approval in §8.*
