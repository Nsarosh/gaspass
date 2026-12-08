# Phase 8.5.18 — Sergeant 3 (Replacement) Report: R-23 Pause-Drain Adversarial Review

**Role:** Sergeant 3 (replacement) — Adversarial Review (R-23 Pause-Drain)
**Phase:** 8.5.18 (the user brief calls this 8.5.16; that number is already Closer 14, commit `110c7b9` — no `PHASE_8_5_16_*` file was written)
**Audited commit:** `a5e60b090280ee4774539ee7577228c118ad55af` — "Record explicit owner decision on F-S1-1: Option (a) ACCEPT FAIL-CLOSED (2026-12-08)"
**S2 material reviewed:** S2's exact contract diff, snapshotted 2026-12-08 ~19:15 Dhaka as `~/workspace/8518-s3-work/s2-diff-snapshot-20261208-1915.txt` (154 insertions, 6 deletions, 3 files: `GasPassPaymaster.sol`, `GasPassPaymasterLib.sol`, `GasStreamController.sol`); S2's probe file `~/workspace/8518-s2-work/Phase8518Sergeant2Probes.t.sol` (21 tests, incl. D2e); S2's logs `~/workspace/8518-s2-work/d1-*.log`, `d2.log`, `fullsuite-d1d2.log`; and S2's design report `PHASE_8_5_18_S2_REMEDIATION_DESIGN.md`, which landed in the repo root during this review (after the ~19:15 check) and is reconciled in §13. The designs reviewed from code (§1) match the report's D1/D2-P/C/R exactly; the report adds two designs not present in the code diff — D3 (pause/cancel timelock) and D4 (operational) — attacked analytically in §6 (N-S3-10, N-S3-11), and a new severity finding P1 (multi-victim amortization, §2).
**Working method:** isolated worktrees at `a5e60b0` (never the main tree); no contracts, SDK, scripts, or existing reports modified; nothing committed (coordinator commits). Original S3 probes preserved at `~/workspace/8518-s3-work/tests/attacks/` and re-run by me; new probes in the same directory (`Phase8518Sergeant3Replacement.t.sol`, 22 new tests; `S3LoopS2Rig.t.sol`, 3 loop tests in S2's rig shape). All runs local Foundry, real etched EntryPoint v0.7.0 (pinned codehash), $0.
**Scope:** local only, $0, no deployment, no mainnet, no PHRS, no keys, no paid services.

## Verdict (one paragraph)

**D1+D2-P/C/R closes R-23 for the honest controller — all three triggers (pause, cancel, spender-revoke), both orderings — with recorded settlement, preserved execution, and settled reservations. D1 alone does not fix R-23 (in-bundle pause still drains). D2-P/R alone do not fix the pre-validation pause ordering (that is D1's half). The package is shippable ONLY with an explicit owner decision for D2-C, which reverses the Phase 3.1 R-1 fail-closed decision and breaks 6 of the 7 R-1 regression pins plus related tests (the 7th, `test_r1_streamCancelledBeforeValidation`, still passes — that ordering was already base-only). Two disclosed residuals survive even the full package: (a) the fallback is selector-exact and trusts the controller's revert reason — a misbehaving controller can still drain (S3R13, S3R14) or redirect all stream spend onto the base budget (S3R8, S3R15); (b) D2 extends the accepted P6 race to stream ops — the sponsor budget and per-user cap must now be sized as if every stream op could land on base (S3R1d). Key separation (stream-controller owner key ≠ bundler-beneficiary key) remains the only mitigation covering the misbehaving-controller residuals. Two qualifications from the S2-report reconciliation (§13): S2's P1 finding makes the in-bundle path PROFITABLE at N≥4 victims (not merely loss-making grief), so D1 alone leaves the profitable path open; and D2's guarantee is conditional on the still-unmeasured burning-defender worst-case postOp gas (S2's condition C1, N-S3-9) — if postOp runs out of gas there, the drain returns. Without D2-C, the cancel half still drains and R-23 stays OPEN.**

## 1. What was reviewed (S2's designs, from the code)

| Design | Mechanism (code) | Claim |
|---|---|---|
| **D1** | Validation treats paused like cancelled: `_boundStreamId` swaps `isStreamCancelled` → `isStreamInactive` (paymaster, single call swap); `_streamAvailable` returns 0 when inactive; `_streamWiringStatus` returns `Cancelled` when inactive (lib); new `GasStreamController.isStreamInactive` = cancelled OR paused | Pre-validation pause settles base-only |
| **D2-P** | `debitStream`: if `spendFromStream` reverts with the exact `StreamIsPaused()` selector (`0xe7d84919`), fall back to base (streamPortion 0), emit `StreamPausedFallbackToBase` | In-bundle pause settles base-only |
| **D2-C** | `debitStream`: if the postOp `isStreamCancelled` read is true, fall back to base, emit `StreamCancelledFallbackToBase` | In-bundle cancel settles base-only |
| **D2-R** | `debitStream`: if `spendFromStream` reverts with the exact `CallerNotPolicyPaymaster(address,bytes32)` selector (`0x74ce0695`), fall back to base, emit `StreamSpenderRevokedFallbackToBase` | In-bundle spender-revoke settles base-only |

D2-R was added by S2 **after** its full-suite run (lib mtime 2026-12-08 13:14, probe file 13:16; full suite 12:56–13:04). S2's earlier logs and size supplement describe D1+D2-P/C only. All verdicts below are against the **current** D1+D2-P/C/R code.

## 2. Independent attacks on the current code (baseline) — original S3 probes re-run by me

Worktree `/tmp/8518-s3b` (baseline `a5e60b0` + original S3's 4 probe files, nothing else):

```
forge test --match-contract "Phase8518Sergeant3Test|AttackArenaTest|ReservationRaceTest|RemediationAdversarialTest"
Ran 4 test suites: 56 tests passed, 0 failed, 0 skipped
```

The original S3's results are confirmed, not trusted blindly. Every drain in §2 of the S1 report reproduces in this rig (P1/P1b/P1c pause, P2 fee lever, P3 rebaseline loop, P4 multi-op + last-op trick, P6 budget race, P7 defender blindness, P8 reservation races, P10 spender-revoke, P9 direct-deposit boundary). Two qualifications from my re-run:

- **P2b is inconclusive as a drain probe (new).** The burn victim's execution itself reverts: `burn(6000)` consumes 360,976 gas inside a 370,000 call-gas limit (`account execute failed`), so `success=false` comes from execution failure, not from a postOp revert. On the S2 tree the same test passes for the opposite reason — execution still OOGs, but postOp now settles via the fallback (`SpendSettled` emitted, streamPortion 0, basePortion 0.6396 ether). The fee-lever question is therefore answered by S3R9, not P2b: under D2 a 10-gwei victim **executes and records** (S3R9 passes), so the R-23 premium (rollback + unrecorded) is gone; what remains is ordinary honest bundler economics.
- **P7 flips under D2 (see §4).** On baseline the defender's spend rate stays 0 after a drain; under D2 the victim settles and the rate moves (measured 15,625,116,666,666 wei), so the test's "blindness" assertion fails — the fix working.

**S2's new finding P1 — multi-victim amortization (design report §2, measured, corroborates and escalates §2).** One in-bundle pause op + N victims: at N=5 the operator **profits +140,584 gwei at equal fees**; at N=10, **+510,981 gwei**; break-even N≈3.1. Mechanism: EntryPoint v0.7.0 charges a **10% penalty on unused execution gas** in `_postExecution` (including `postOpReverted` mode) — a masked op declares 750,000 execution gas, uses ~60,000, and pays ~68–69k penalty per victim from the paymaster deposit to the beneficiary. The prior claim "griefing loses money at equal fees" is therefore **refuted for multi-victim bundles**. Consequence for this review: D1 alone does not merely leave a residual loss-making grief — it leaves the **profitable** path open, and the in-bundle path (which only D2 closes) is the profitable one. S2's N=1 pause numbers (victim 392,496 gas, bundle 548,499, net −156,003) differ slightly from S1's (398,726 / 538,531 / −139,805) — fixture differences; same conclusion.

## 3. Attack on D1 (in isolation — D1-only tree `/tmp/8518-s3c`)

D1-only tree built by applying S2's snapshot diff and reverting only the D2 hunks in the lib (D2-C block → R-1 revert; D2-P/R catch → plain revert; fallback events + selector constants removed; D1 reads kept). Full replacement file run on that tree: 19 pass / 23 fail, in exactly the expected isolation pattern.

| Test | Result on D1-only tree | Meaning |
|---|---|---|
| S3R11 pre-validation pause → base-only | **PASS** | D1 works for the out-of-band ordering |
| S3R12 in-bundle pause → drain | **PASS** (drain reproduced, victim charge ≈ 395,116 gas in S2's rig) | **D1-alone is KILLED**: the trigger executes after validation and before postOp; D1 never sees it. S2's own D1c says the same |
| S3R5 mock `isStreamInactive` reverts → drain | **PASS** (drain reproduced) | D1 catch fail-open: `_boundStreamId` (`GasPassPaymaster.sol:3249`, `catch { return streamId; }`) falls back to the LIVE id. Same shape as the pre-D1 `isStreamCancelled` read (CH-49 lineage) |
| S3R5c mock `isStreamInactive` lies (false while paused) → drain | **PASS** (drain reproduced) | A stale/foreign/non-conforming controller defeats D1 silently |
| P1b in-bundle pause, P10 revoke | **PASS** (drain) | D1 touches neither the in-bundle ordering nor the revoke trigger |
| P1, P1c, P2, P3, P3b, P4, P4b (pre-validation pause drains) | FAIL (victims now succeed) | D1 closes the pre-validation ordering — the fix working |

**D1 verdict: SURVIVES for the out-of-band ordering, FAILS for the in-bundle ordering and for any controller whose inactive-read fails or lies. D1 alone does not fix R-23.** Note S3R5/S3R5c FAIL on the S2 tree (D2-P saves them — S3R5b passes there): D2 is defence-in-depth for D1's catch fail-open, for pause/revoke only.

## 4. Attack on D2-P / D2-C / D2-R (S2 tree `/tmp/8518-s3e`, current diff)

Full replacement file on the S2 tree: 26 pass / 16 fail. Every failure is a test asserting the OLD drain behaviour (P1/P1b/P1c/P2×4/P3/P3b/P4/P4b/P10/P7) or a D1-only test (S3R5/S3R5c/S3R12) — i.e. the fix working. S2's own probe file on the same tree: 13 pass / 8 fail; all 8 failures assert the old drain (D1c residual pin, P1 multi-victim, P1b masked costs, R23 measurement).

| Design | Killing attack attempted | Result |
|---|---|---|
| D2-P (honest controller) | In-bundle pause (D2a, S3R9, S3R10); pause+revoke combined (S3R2 — the attack that killed D2-P-alone: `onlyPolicyPaymaster` reverts `CallerNotPolicyPaymaster` first, so the pause selector never surfaces) | **No kill.** All fall back to base, recorded, execution preserved. S3R2 is closed by D2-R, not D2-P |
| D2-C (honest controller) | In-bundle cancel (D2b, S3R6); cancel-then-clear-then-fresh-op (S3R7b) | **No kill on the mechanism.** But see §5: it reverses R-1 |
| D2-R (honest controller) | Revoke alone (D2e, S3R3); pause+revoke (S3R2); revoke + mandatory reservation (S3R4b — reservation now Settles, quota freed; S1 N4 fixed for all three triggers) | **No kill.** D2-R's proof argument verified in code: validation's `_requireStreamWiring` proves the spender WAS authorized (a never-authorized stream never reaches postOp — `test_adv_stream_unwiredRepeatedOpsNeverSpend` still passes in the full suite); the registry binding is immutable (CH-26/F-U7-3); UserOp targets hard-deny paymaster/registry/EntryPoint/streamController (`GasPassPaymasterLib.sol:1838-1851`), so no in-bundle op can change the binding. The only mutable input is `authorizedSpenders` itself |
| D2 (all three) | Pause/unpause interleave in one bundle [pause, v1, unpause, v2] (S3R10) | **No kill.** v1 falls back to base, v2 debits the stream; the fallback does not poison later ops |

**D2 verdict (honest controller): SURVIVES on all three triggers, both orderings.** The remaining attacks are the misbehaving-controller residuals in §6.

## 5. The D2-C problem: it reverses R-1

D2-C is mechanically sound and it is also a **policy reversal**. R-1 (Phase 3.1) was closed by an explicit fix + fresh independent re-verification (`SECURITY_REMEDIATION.md` §"R-1 remediation — independent verification", 2026-12-07; suite `tests/regression/RemediationR1.t.sol`, 7/7). Its rule — a stream cancelled between validation and settlement reverts postOp with `StreamDebitFailed`, neither ledger moves — is now inverted by D2-C. Evidence, executed:

- **Full suite on the current tree (D1+D2-P/C/R), run by me** (`/tmp/8518-s3e`, `forge test`, log `/tmp/8518-s3e-fullsuite.log`, ~140 s): **840 passed, 42 failed, 2 skipped (884 total)** vs baseline 816/0/2 (818 total). The 884 total = 818 baseline + 21 S2 probes + 42 my replacement probes + 3 S3Loop probes. The 42 failures decompose exactly: **18 pre-existing** — the blast radius S2's report §6.5 predicts (15 cancel + 1 pause + 2 revoke): 6× `test_r1_*` (the 7th, pre-validation cancel, still passes), `test_adv_stream_cancelledMidFlightPostOpReverts`, `test_race_cancelBetweenReserveAndSettleRevertsPostOp`, `test_p84_postOp_revertAndRetry_cancelledStream`, `test_t8_cancelledStreamPostOpReverts`, `test_t4ext_streamCancelledPostOpRevertsDirectly`, `test_regression_stream_pausedMidFlightPostOpReverts` (D2-P), `test_regression_stream_revokedSpenderPostOpReverts` + `test_stream_revokingSpenderFallsBackToBase` (D2-R), `test_f1_revertedPostOpLeavesNoPartialSettlement`, 2× `test_oe1_*`, `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney` — **plus 24 probe-file old-behaviour assertions** (16 mine: P1/P1b/P1c/P2×4/P3/P3b/P4/P4b/P10/P7/S3R5/S3R5c/S3R12; 8 S2's: P1×5, P1b, D1c, R23-copy). No other pre-existing test fails: `test_adv_stream_unwiredRepeatedOpsNeverSpend` passes on the current tree (the D2-R narrowness pin, §4). S2's pre-D2-R log (`fullsuite-d1d2.log`: 812/24/2) is consistent — 16 pre-existing + 8 own probes — and the 2 extra pre-existing failures are exactly the D2-R revoke tests S2 predicted.
- My S3R6 executes the reversal directly: cancel in-bundle now settles base-only (`SpendSettled`, ledger moves) where R-1 required a revert.
- S2's own code comment states it: "D2-C REVERSES the R-1 fail-closed decision and needs an explicit owner decision before it may ship."

R-1 is a design/security decision, not an explicit owner decision like F-S1-1 — but reversing it without a fresh owner decision would silently retire the 6 R-1 regression pins that break (plus the related pins in §5) that exist precisely to catch this. **D2-C must not ship without an explicit owner decision recorded with the same prominence as the R-1 closure.** Without D2-C, the cancel half still drains in-bundle and R-23 stays OPEN.

## 6. New findings (residuals that survive D1+D2-P/C/R)

### N-S3-1 — D2-R postdates S2's evidence; the size supplement is stale
S2's size table (paymaster unchanged, lib 21,220) was measured before D2-R. Re-measured by me on the current tree (`forge build --sizes`, `/tmp/8518-s3e`): **paymaster 24,562 B (unchanged, 14 B margin) — S2's "same bytecode size" claim for the paymaster is VERIFIED** (the `_boundStreamId` call swap costs 0 bytes); **lib 21,295 B (+449 vs baseline 20,846; +75 vs the supplement's 21,220)**; stream controller 5,947 B (+253); registry 16,937 B; defender 10,893 B. The paymaster margin is still exactly 14 B — any future paymaster change must still fit in 14 bytes.

### N-S3-2 — D2-P's code comment is stale after D2-R (doc defect)
`GasPassPaymasterLib.sol` (~line 963): "Any other failure (misconfigured spender, insufficient quota, controller burn / empty reason) still reverts `StreamDebitFailed`." After D2-R this is false for "misconfigured spender": a `CallerNotPolicyPaymaster` revert now falls back instead of reverting. The comment must be corrected if the code ships; a reader relying on it will misjudge the fallback's breadth.

### N-S3-3 — D2-C coverage gap: cancelled-read failure + in-bundle cancel still drains (S3R13, EXECUTED)
D2-C fires only when the postOp `isStreamCancelled` read **succeeds**. If that read fails (revert, or stipend exhaustion — capped at `POSTOP_STREAM_IS_CANCELLED_CALL_GAS` = 28,000), `debitStream` treats the stream as not-cancelled (`catch { cancelled = false; }`), `spendFromStream` then reverts `StreamIsCancelled` — a selector **no** fallback matches — and the victim drains. Reproduced with a mock controller whose cancelled-read reverts + in-bundle cancel: victim charge **383,442 gwei**, `SpendSettled` 0, `PostOpRevertReason` 1, `SHORT_obs` rises by exactly the charge. The honest controller's read is a cheap SLOAD and never fails, so this needs a misbehaving controller — but it is the D1 catch fail-open (§3) relocated to postOp, and D2 has no third read to close it.

### N-S3-4 — Selector-exactness gap: a burning `spendFromStream` still drains (S3R14, EXECUTED)
`spendFromStream` burning its whole stipend (`POSTOP_STREAM_SPEND_CALL_GAS` = 48,000) reverts with **empty** returndata, which matches no fallback selector, so postOp reverts and the victim drains. Reproduced with a mock that loops until OOG: victim charge **450,707 gwei**, all drain assertions hold. S2's own comment names this branch ("controller burn / empty reason still reverts") — it is by design (Defect 1 fail-closed), but it proves the fallback is **selector-exact, not state-exact**: the paymaster never re-checks stream state after a failed debit, it pattern-matches the revert.

### N-S3-5 — The fallback trusts the controller's revert reason (S3R8, S3R15, EXECUTED)
A controller whose `spendFromStream` **always** reverts `StreamIsPaused()` (stream never paused) makes every op settle base-only with a `StreamPausedFallbackToBase` event, stream quota never touched (S3R8). The same for `CallerNotPolicyPaymaster` (S3R15: event fires for an **authorized** spender). The paymaster never re-checks `paused`/`authorizedSpenders` after the failed debit. A compromised/malicious controller operator can therefore redirect **all** stream spend onto the base budget at will — bounded only by the budget and the P6 race (§7), not by the stream. This is a trust assumption, not a bug: the controller is operator-owned and its pointer is frozen after binding, so the realistic form is a compromised controller owner, against which key separation is the only mitigation.

### N-S3-6 — D2 extends the P6 race to stream ops (S3R1d, EXECUTED)
Check 9 admits the **full** `worstCaseCost` against the sponsor budget per op (`GasPassPaymasterLib.sol:1215-1220`), but each op validates against the same budget snapshot. Two 42-gwei fallback victims in one bundle (worstCase 0.04914 ether each) settle **0.07100625 ether against a 0.05 ether budget** — a 1.42× recorded overshoot, `SHORT_obs` still in band. On baseline the same two stream ops would have settled from the **stream**, leaving the budget untouched; under D2 they land on base. The bound is the same accepted race bound (one maxSpendPerTx per concurrent op, bundle size limited by the prefund funding check), but the reachable set expands: **the sponsor budget and the per-user cap must now be sized as if every stream op could land on base.**

### N-S3-7 — P7 flips: the defender is no longer blind under D2
On baseline the drain never feeds the defender's spend-rate buckets (`evaluateAndTrip` cannot fire). Under D2 the victim settles and the spend is recorded: P7 fails on the S2 tree with `getSpendRate(60)` = 15,625,116,666,666 wei/s (measured directly: `getTotalSpent()` = 0.937507 ether for one foo op — the reserve-inflated settled cost, `actualGasCost` + the 650k-gas postOp reserve, exactly as an honest op of the same shape records; the funding ledger's true charge for the same op is 0.640872 ether). This is the fix working, not a magnitude anomaly — but it is a new availability coupling: fallback volume is now visible to the defender, so an operator pausing a stream repeatedly can push recorded spend over the defender threshold and trip the circuit breaker, halting sponsorship. Monitor design must account for it.

### N-S3-8 — `clearStream` is not a trigger (executed, confirms S1)
`clearStream` on a LIVE link while bound+funded reverts (CH-44 freeze, S3R7a). Cancel-then-clear-then-fresh-op settles base-only normally (S3R7b). Unlinking cannot reroute an in-flight op (the stream id is pinned in the validation context).

### N-S3-9 — C1 is unmeasured: D2's guarantee is conditional on the burning-defender worst case (analytic, from S2's own §6.2/§10.4)
S2 measures postOp gas on the standard fixture only — normal 433,371; paused-fallback 468,624; cancelled 448,818; revoked 466,358 — all under the 650k floor with ≥181k margin. The burning-defender worst-case combination is **estimated at ~639k, NOT directly measured** (S2's condition C1: the implementation phase must measure it on the CH-48 rig before shipping). The estimate's central assumption is that the +35k paused-fallback delta vs normal is a "first-spend fixture artifact" (cold zero→nonzero registry slots in `recordSpend`) and the steady-state delta is ≈ −15k, giving 649,123 − ~10k ≈ 639k. **S3 attack on that assumption:** the CH-48 burning-defender worst case (649,123 gas, 877 gas margin — the thinnest in the system) is constructed from cold accesses; that is why it is the worst case. A first-spend victim in the burning-defender case hits cold `recordSpend` slots AND the fallback branch — the "artifact" condition is exactly the condition the worst case embodies. If the true worst case is 649,123 + 35,000 ≈ 684,123 > 650,000, postOp runs out of gas, postOp reverts, the EntryPoint charges the paymaster with no settlement — **the drain returns, in precisely the worst case the floor exists to cover**. D2's Q1 "yes" is therefore CONDITIONAL on an unmeasured gas precondition. I did not measure C1 either (my probes use the standard fixture, not the CH-48 rig) — this is an open measurement, not a refutation. The implementation phase must measure C1 on the CH-48 rig with a first-spend (cold-slot) victim; if it exceeds 650k, D2 cannot ship with the burning defender active (S2's own fallback: D1+D3).

### N-S3-10 — Attack on D3 (pause/cancel timelock) — analytic; D3 was not probed by S2 or by me
S2's D3 (report §7): schedule pause/cancel to take effect after a delay ≥ `validityWindow` (900 s in fixtures); validation pins the stream id to 0 as soon as a change is scheduled. It is the principled alternative if the owner refuses all fallbacks — it preserves R-1 and Defect-1 and closes pause/cancel in both orderings with zero quota overrun. My attacks:

- **D3-1 — the delay is a configuration invariant, not a code invariant (KILLING CONDITION, not a kill).** The controller never learns the paymaster's `validityWindow` (an immutable constructor parameter of the paymaster); a deployment with delay < window **silently reopens the hole**, and a controller shared across paymasters with different windows cannot satisfy both with one delay. S2 admits this (§7.2 E1, open question 3: who owns the delay value). No on-chain assertion ties delay to the deployment's window. The guarantee holds only while an off-chain configuration fact holds — the same class of fragility as the original R-23 (validation not reading a state it needed).
- **D3-2 — multi-reader consistency (structural).** Effective state (paused OR pause-pending OR cancelled OR cancel-pending) must be computed identically in every reader: `spendFromStream`, `accruedQuota`, `isStreamInactive`, `_streamAvailable`, `_streamWiringStatus`, the defender's `_streamAvailableFor`, and every `getStream` consumer. R-23's root cause was exactly one reader not reading `paused`; D3 multiplies the readers that must agree. Any reader using raw `paused`/`cancelled` reopens a hole or breaks accounting. Unprobed by anyone.
- **D3-3 — revoke survives (admitted by S2, §7.3/§7.4).** D3 as proposed covers pause/cancel only; the repeatable revoke primitive stays open. Timelocking revoke too extends the incident-response cost to revocation.
- **D3-4 — emergency-response cost (the real price).** Pause/cancel are delayed ≥900 s. During an active exploit the operator cannot stop sponsorship immediately; the drain continues through the delay window (bounded per op, but 15 minutes of continued exposure per stream). The operator's fastest incident response — pause — is exactly what gets delayed.
- **D3-5 — inherits the fail-open catch.** D3's pending-aware validation read goes through the same `_boundStreamId` catch (returns the live stream id on failure) and the same postOp read pattern. A controller whose inactive/pending read reverts or lies defeats D3 the same way S3R5/S3R5c defeat D1. D3 closes no misbehaving-controller drain.
- **D3 verdict: NOT KILLED for the honest controller** — the delay invariant, if held, closes pause/cancel in both orderings while preserving R-1 and Defect-1, which is its genuine advantage over D2. But it is **conditional** on an unenforced configuration invariant, it leaves revoke open, and it costs emergency response. It is the fallback if the owner refuses D2-C/D2-R — not a strictly-better design.

### N-S3-11 — Attack on D4 (operational: key separation, detector, runbook, H_halt tightening) — analytic
S2's D4 (report §8) is mandatory alongside any design; I agree it is mandatory as a control. As a fix it fails:

- **D4-1 — threat-model mismatch (KILLING POINT for D4-as-fix).** R-23's threat model IS one operator who is both stream owner and bundler-beneficiary. Key separation requires two key holders; in a self-hosted single-operator deployment there is no second holder to separate to. D4 cannot be satisfied by the deployment the threat model describes — it assumes the deployment changes. For the R-23 threat model as written, D4 is vacuous unless the operator is actually two parties.
- **D4-2 — detection ≠ prevention or recovery.** The detector shortens the window but cannot prevent the first episode(s); at N≥4 (P1, §2) each episode is profitable, so detection-after-the-fact does not recover funds. The §9b halt + rebaseline cycle is the same unbounded-cumulative-loss loop S1 proved — episodes repeat after each rebaseline.
- **D4-3 — `H_halt` tightening (agree with S2).** 0.06 → 0.03 ether halves the per-episode drain but does not bound cumulative loss; below ~0.02 ether it interacts with the O-E1 drift budget (11k gas/op). A 0-byte change with a bounded effect.
- **D4 verdict: FAILS as a fix, REQUIRED as a control.** It cannot carry the revoke residual or the misbehaving-controller residuals alone, and it cannot be the answer for a single-operator deployment.

## 7. The D2-loop probe — EXECUTED (closes original-S3 open item (a))

The D2-loop question: does the fallback leave a per-op `SHORT_obs` residue that **accumulates** across repeated fallback episodes and walks the unit out of band (below −δ = −0.001 ether, halting validation with `UnaccountedSurplus`)? Executed in two rig shapes.

**Sequential in-bundle pause, S2's rig** (`S3LoopS2Rig.t.sol`, 5 × [pause-op, victim] bundles, unpause between episodes):

| Episode | Victim charge (gas) | Funding-ledger delta (wei) | `SHORT_obs` after (gwei) | Δ vs prev (gwei) |
|---|---|---|---|---|
| 1 | 637,427 | 637,891 gwei | −464 | — |
| 2 | 468,065 | 468,511 gwei | −910 | −446 |
| 3 | 468,065 | 468,511 gwei | −1,356 | −446 |
| 4 | 468,065 | 468,511 gwei | −1,802 | −446 |
| 5 | 468,065 | 468,511 gwei | −2,248 | −446 |

The residue **does** accumulate linearly — but at **−446 gwei per fallback op**. The −δ boundary (−1,000,000 gwei) is reached only after **~2,240 fallback episodes**. Every episode's spend is recorded against the sponsor budget, which binds far earlier (S3R1c below). **No loop brick.**

**Single bundle, 10 victims, my rig** (S3R1): `SHORT_obs` −49,813 gwei total after 10 fallbacks (funding delta exceeds charges by 49,813 gwei, ~4,981/op; registry delta = charges + 4,562,338 gwei reserve, ~456k/op, inside the 650k cap). **Single bundle, 5 victims, S2's rig**: `SHORT_obs` −22,407 gwei total. Both far inside the ±0.001 ether band; bundle size is independently bounded by the prefund funding check.

**D1-path control** (out-of-band pause, 5 sequential, S2 rig): `SHORT_obs` +1,693 → +1,697 gwei (one-off +1,693, +1/op). No accumulation hazard.

**Budget binding (S3R1c, EXECUTED):** small sponsor budget (0.05 ether), 42-gwei victims (worstCase 0.04914 ether). Episode 1 settles base-only, recorded 0.039375294 ether; remaining budget 0.010624706 ether < worstCase, so episode 2 validation reverts `InsufficientBudget`. **Under D2 the loss is budget-bounded.** Baseline control (P3): the same episodes drain unrecorded and re-validate until the H_halt trip, and rebaselining restarts the loss — unbounded across episodes.

**Conclusion on the loop: EXECUTED, CLOSED.** The fallback does not brick the unit by accumulation; the binding constraints are the sponsor budget (across episodes) and the prefund funding check (within a bundle).

## 8. Reopen checks: F-S1-1 / D-3 / B2-9r / U-7 / closed CH findings

| Obligation | Verdict | Evidence |
|---|---|---|
| **F-S1-1** (owner decision (a), 6 conditions) | **NOT violated** | Diff adds no owner function, no adopt-surplus/unbrick path (condition 2); `_checkFundingLedger` untouched (condition 1); detector/runbook are operational, unaffected (3); surplus never represented as recoverable (4); no fixed/discharged claim made (5); no switch to (b) (6). The N2 recovery gap (rebaseline alone cannot recover a halt trip; needs an unfunded direct EntryPoint deposit first) is unchanged by D2 |
| **D-3** (accounting inconsistency) | **NOT reopened** | Fallback records the charge in both ledgers (funding `settledSpent` and registry `userSpent`); `SHORT_obs` residuals measured at −446 gwei/op (sequential) and ~−4,981 gwei/op (bundle), inside the documented O-E1 reconstruction budget (11k gwei/op). The registry-vs-funding divergence (registry records cost + postOp reserve, funding records the reconstructed true charge) is the pre-existing Finding-1 reserve, not new |
| **B2-9r** (channel-inventory completeness, PROVEN Closer 15) | **DOES NOT EXTEND to the D2 tree** | B2-9r was proven by re-enumeration over the **baseline** transition table (`PHASE_8_5_17_PROOF_LEDGER.md` §2). D2 adds new postOp transitions (debit-failure → base settle, three fallback events) that are not in that table. This is a scope limit, not a gap in the old table — but the PROVEN status does not cover the D2 tree, and **re-enumeration is required** over the changed code before any ship claim |
| **U-7** (withdrawal bypasses) | **NOT reopened** | D2 touches no withdrawal path (`withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative` untouched by the diff). Fallback spend is recorded, so it reduces the withdrawable float consistently; no new withdrawal channel |
| **Closed CH findings (CH-1–CH-51)** | **R-1 pins BREAK (by design of D2-C); nothing else observed broken** | §5 lists the failing pins. All other CH behaviour in the suites I ran is unchanged (controls P5/P6/P8a/P8b/P9/P10b pass on all three trees). The `test_oe1_*` / `test_f1_*` failures are the O-E1/F-1 pins that assert a postOp revert leaves an exact gap — under D2 the op settles instead, so the pinned gap no longer exists; that is the intended behaviour change, not an accounting break |

## 9. Size watch (re-measured by me on the current tree)

`forge build --sizes` in `/tmp/8518-s3e` (D1+D2-P/C/R applied):

| Contract | Baseline | Under S2 (current) | Margin |
|---|---|---|---|
| GasPassPaymaster | 24,562 B | **24,562 B (unchanged)** | **14 B** |
| GasPassPaymasterLib | 20,846 B | 21,295 B (+449 B) | 3,281 B |
| GasStreamController | 5,694 B | 5,947 B (+253 B) | 18,629 B |
| GasPassRegistry | 16,937 B | 16,937 B | 7,639 B |
| SelfDefendingController | 10,893 B | 10,893 B | 13,683 B |

S2's "same bytecode size" claim for the paymaster is **VERIFIED** (the `_boundStreamId` call swap costs 0 bytes). The supplement's lib figure (21,220 B) is stale — D2-R added 75 B. The paymaster margin is still exactly 14 B.

## 10. Verdict: is R-23 fixable at all?

**Yes — as a package, and only as a package.** D1+D2-P/C/R closes all three triggers in both orderings for the honest controller, with recorded settlement, preserved execution, settled reservations, and a loop-safe funding ledger. The per-episode bound becomes the sponsor budget (recorded) instead of `H_halt` + one charge (unrecorded), and the cumulative loss across episodes becomes budget-bounded instead of unbounded. But the package has two prices that must be accepted explicitly, not silently:

1. **D2-C reverses R-1.** Without an explicit owner decision, D2-C must not ship — and without D2-C the cancel half still drains, so R-23 stays OPEN.
2. **The fallback trusts the controller.** A misbehaving controller can still drain (S3R13: cancelled-read failure, 383,442 gwei; S3R14: stipend burn, 450,707 gwei) or redirect all stream spend onto base (S3R8/S3R15). Key separation — the stream-controller owner key must never be the bundler-beneficiary key — remains the only mitigation covering those residuals, exactly as S1 concluded.
3. **D2's guarantee is conditional on C1 (N-S3-9).** The burning-defender worst-case postOp + fallback gas is estimated ~639k, not measured; if it exceeds the 650k floor, postOp runs out of gas and the drain returns in the worst case. Measure C1 on the CH-48 rig with a first-spend victim before any ship claim.

**Designs that survive:** D1 (out-of-band half only), D2-P, D2-C (mechanism only; needs the owner decision), D2-R. **Designs that fail alone:** D1 (in-bundle pause drains; controller-read fail-open), D2-P without D2-R (pause+revoke drains — killed by S3R2 as originally written; D2-R closes it), D2 without D1 (pre-validation pause would still pin the live stream and drain — D1's half is load-bearing for that ordering).

## 11. Reproduction commands

```bash
# S2 tree (D1+D2-P/C/R, from the snapshot diff) — rebuilt by the reviewer
# at /tmp/8518-s3e (worktree at a5e60b0 + s2-diff-snapshot-20261208-1915.txt)
export PATH="$HOME/.foundry/bin:$PATH"
cd /tmp/8518-s3e
forge test --match-contract Phase8518Sergeant3ReplacementTest   # 26 pass / 16 fail (fails = old drain pins + D1-only tests)
forge test --match-contract Phase8518Sergeant2ProbeTest          # 13 pass / 8 fail (fails = old drain pins)
forge test --match-contract S3LoopS2RigTest -vv                  # D2-loop: SHORT_obs -464..-2248 gwei over 5 episodes
forge test                                                        # full suite (see §5: 840 passed / 42 failed / 2 skipped, 884 total;
                                                                    # 42 = 18 pre-existing + 24 probe-file old-behaviour assertions)

# D1-only tree (/tmp/8518-s3c: snapshot diff with D2 hunks reverted)
cd /tmp/8518-s3c
forge test --match-contract Phase8518Sergeant3ReplacementTest   # 19 pass / 23 fail (isolation pattern, §3)

# Baseline (/tmp/8518-s3b: a5e60b0 + original S3 probes)
cd /tmp/8518-s3b
forge test --match-contract "Phase8518Sergeant3Test|AttackArenaTest|ReservationRaceTest|RemediationAdversarialTest"
# 56 tests passed, 0 failed
```

## 12. Deliverables and open items for the coordinator

- **This report** (`PHASE_8_5_18_S3_ADVERSARIAL_REVIEW.md`, repo root) — the original S3's missing deliverable, now written.
- **New probes** (durable, `~/workspace/8518-s3-work/tests/attacks/`): `Phase8518Sergeant3Replacement.t.sol` (42 tests: 20 original-S3 P-controls + 22 S3R attacks), `S3LoopS2Rig.t.sol` (3 D2-loop tests in S2's rig shape). Also preserved: S2's diff snapshot `~/workspace/8518-s3-work/s2-diff-snapshot-20261208-1915.txt` and S2's probe file `~/workspace/8518-s2-work/Phase8518Sergeant2Probes.t.sol`.
- **Open item (a) CLOSED:** the D2-loop probe is executed (§7) — no accumulation brick; ~2,240 episodes to −δ, budget binds first.
- **Open item (b) CLOSED:** this deliverable file.
- **Needs the coordinator:** (1) reconcile with S2's design report — CLOSED by §13 (report landed during the review; designs match the code reviewed; sizes and blast radius independently confirmed; P1/D3/D4/C1 addressed); (2) full-suite count on the current tree — CLOSED (§5: 840 passed / 42 failed / 2 skipped, 884 total; 42 = 18 pre-existing exactly as S2 §6.5 predicts + 24 probe-file old-behaviour assertions); (3) an explicit owner decision on D2-C / R-1 reversal before any ship — and a second one on D2-R / Defect-1 part (2), per S2 §10.3; (4) B2-9r re-enumeration over the D2 tree; (5) correction of the stale D2-P comment (N-S3-2); (6) the P2b probe is inconclusive and should not be cited as fee-lever evidence in either direction; (7) **C1 must be measured** on the CH-48 rig with a first-spend (cold-slot) victim before any D2 ship claim (N-S3-9); (8) if the owner refuses D2-C and D2-R, the D3 timelock decision (delay value ownership, revoke timelock, emergency-response cost) needs its own owner decision (N-S3-10).
- **Not done:** live-chain execution (local Foundry only, by scope); exact production gas figures (Foundry `gasleft()` deltas, as in S1); a third-party/independent-bundler profit test (no such bundler exists for Atlantic).

## 13. Reconciliation with S2's design report (landed during this review)

S2's design report (`PHASE_8_5_18_S2_REMEDIATION_DESIGN.md`) appeared in the repo root after this review's ~19:15 check of the code snapshot. Read in full and reconciled against the code-reviewed verdicts above.

| S2 claim | S3 check | Result |
|---|---|---|
| D1/D2-P/C/R mechanisms (§5–§6) | Against the snapshot diff | **Match.** Every mechanism, selector (`0xe7d84919`, `0x74ce0695`), event, and file:line matches the code I reviewed |
| Sizes: paymaster 24,562 B (+0), lib 21,295 B (+449), controller 5,947 B (+253) (§6.2 E11) | Re-measured by me (§9) | **Match exactly.** S2's report independently confirms my 21,295 B figure; the supplement's 21,220 B was stale (pre-D2-R) |
| Blast radius: 18 pre-existing failures (15 cancel + 1 pause + 2 revoke) (§6.5, App. B) | Full suite on the current tree (§5) | **Match exactly.** 840/42/2 (884 total); the 18 pre-existing failures are the predicted set, no more |
| D1-only full suite: 832/4/2, 0 pre-existing failures (§5.5, App. B) | My D1-only worktree run (§3) | **Consistent.** D1 is safe and insufficient in both |
| D2-R narrowness proof (§6.3) | Verified in code (§4) | **Agree.** Validation's `_requireStreamWiring` proves the spender was authorized; registry binding immutable; targets hard-denied |
| D2-C reverses R-1 (15 tests); D2-R reverses Defect-1 part (2) (2 tests); D2-P reverses no named decision (§6.4) | Full-suite evidence (§5) | **Agree, with a count correction.** R-1 pins: **6 of 7** break (`test_r1_streamCancelledBeforeValidation` still passes — that ordering was already base-only). The "15 cancel" count is the 6 R-1 pins + 9 related pins, not 15 R-1 tests |
| P1 multi-victim amortization: profitable at N≥4–5 (§2) | Not probed by me; S2's measurement + EntryPoint mechanism | **Accepted, escalates §2.** The in-bundle path is profitable, not merely loss-making. D1 alone leaves the profitable path open |
| Burning-defender + fallback ≈639k, unmeasured; condition C1 (§6.2 E10, §10.4) | Analytic (N-S3-9) | **Agree it is unmeasured; strengthen the warning.** The estimate's warm-slot assumption is exactly what the CH-48 worst case (cold accesses) violates — if the true worst case exceeds 650k, postOp OOGs and the drain returns |
| D3 timelock preserves R-1/Defect-1 (§7) | Analytic attacks (N-S3-10) | **Not killed for the honest controller, but conditional** on an unenforced configuration invariant (delay ≥ validityWindow), leaves revoke open, costs emergency response |
| D4 mandatory alongside any design (§8, §10.2) | Analytic attacks (N-S3-11) | **Agree as a control; fails as a fix.** Vacuous under the single-operator threat model; detection does not recover funds |
| F-S1-1 compliance per design (§12) | Reopen checks (§8) | **Agree.** No design touches the funding ledger, `rebaselineDeposit`, or withdrawal; D2-C/D2-R reverse design decisions, not F-S1-1 |
| D2-P+C size split (+250 B together) unmeasured (§13 Q5) | — | **Noted.** Implementation phase must measure P-only and C-only exactly if the owner grants only one extension |
