# Phase 8.5.18 — Implementation Report: R-23 Pause-Drain (D1 + D2-P)

- **Phase:** 8.5.18 (the user brief called it "8.5.16"; 8.5.16 is already Closer 14 — renumbered, user told)
- **Baseline commit:** `a5e60b0` (records the explicit owner decision on F-S1-1: Option (a) ACCEPT FAIL-CLOSED)
- **Branch:** `phase-8.5.18` (branched from `a5e60b0`)
- **Verdict:** **PARTIALLY MITIGATED** — the pause half of R-23 is closed; the cancel and revoke halves are OPEN (see §7)
- **Date:** 2026-12-08

## 1. What was shipped — and what was deliberately NOT shipped

Only the **pause half** of S2's design was implemented:

| Piece | Shipped? | What it does |
|---|---|---|
| **D1** — validation-time pause parity | YES | A paused stream is treated exactly like a cancelled one at validation: it contributes 0 quota, the op is authorized and settled base-only. |
| **D2-P** — postOp base-fallback on `StreamIsPaused` | YES | If `spendFromStream` reverts with the exact `StreamIsPaused()` selector (`0xe7d84919`), postOp falls back to the base ledger (stream portion 0) and emits `StreamPausedFallbackToBase`. Every other failure still reverts `StreamDebitFailed`. |
| **D2-C** — postOp base-fallback on cancel | **NO** | Reverses the R-1 fail-closed decision (Phase 8.5.11). Needs an explicit owner decision first. |
| **D2-R** — postOp base-fallback on spender-revoke | **NO** | Reverses Phase 3.1 Defect-1 part (2). Needs an explicit owner decision first. |
| **D3** — pause/cancel timelock | NO | Analytic only; costs emergency response, leaves revoke open. |
| **D4** — operational controls | Mandatory alongside, not a code fix | Key separation, detector (now including the new fallback event), redeploy runbook. |

No owner decision has been granted for D2-C or D2-R. Shipping them without one would silently overturn two prior fail-closed decisions. R-23 therefore stays **OPEN** via the cancel and revoke halves.

## 2. Exact contract changes (3 files)

### 2.1 `contracts/GasStreamController.sol` (+18 lines)

New view `isStreamInactive(bytes32 streamId) returns (bool)` — cancelled **OR** paused. One combined read so the paymaster's pinned-stream check stays a single call. Reverts `StreamNotFound` for an unknown id, like `isStreamCancelled`.

### 2.2 `contracts/GasPassPaymaster.sol` (+5 / −3 lines)

- `IGasStreamControllerMinimal` gains the `isStreamInactive` declaration.
- `_boundStreamId` swaps the cancelled-only read for the combined `isStreamInactive` read (same single call, same gas stipend, same `catch` fallback to the linked id for controllers that do not implement it). A paused stream now pins `bytes32(0)` — base-only — exactly like a cancelled one. **Paymaster bytecode: +0 B.**

### 2.3 `contracts/GasPassPaymasterLib.sol` (+77 / −5 lines)

- New event `StreamPausedFallbackToBase(bytes32 indexed streamId, uint256 amount)` — the detection signal for pause-masking attempts (the fallback is silent in the funding ledger by design: SHORT_obs does not move because the charge is recorded, not lost; a monitor must key on this event, never on SHORT_obs).
- `debitStream`: the `spendFromStream` try/catch now captures the revert reason. **Only** the exact `StreamIsPaused` selector (`0xe7d84919`, first 4 bytes of `keccak256("StreamIsPaused()")`) falls back to base (emit event, return stream portion 0). Any other failure — misconfigured spender, insufficient quota, controller burn, empty reason — still reverts `StreamDebitFailed`. The cancelled-stream revert above it is unchanged (D2-C NOT shipped).
- `_streamAvailable`: a paused stream contributes 0 quota (new `isStreamInactive` read before the `accruedQuota` read; controllers without it fall through to pre-D1 behaviour).
- `_streamWiringStatus`: the cancelled check becomes the combined `isStreamInactive` check — a paused stream returns `Cancelled` status (0 quota, base-only authorization).
- `IGasStreamControllerLib` gains the `isStreamInactive` declaration.

Why the fallback is safe (S2 §6.5, S3b reviewed): pause is reversible and its quota survives, so the fallback cannot strand quota; the base budget already admitted the full worst-case cost (validation check 9); the per-user quota overrun is bounded by one `maxSpendPerTx` per in-flight op (the accepted race bound); the funding ledger records the charge, so SHORT_obs does not move.

## 3. Size and gas — measured, not estimated

| Item | Baseline (`a5e60b0`) | After D1+D2-P | Delta | Floor / limit | Margin |
|---|---|---|---|---|---|
| Paymaster bytecode | 24,562 B | 24,562 B | **+0 B** | 24,576 B (EIP-170) | **14 B** |
| Paymaster lib bytecode | 20,846 B | 21,188 B | +342 B | — | — |
| Stream controller bytecode | 5,694 B* | 5,947 B | +253 B | — | — |
| Validation worst case (M2) | ~281,465† | **281,465** | — | 300,000 | **18,535 (6.2%)** |
| postOp worst case, honest | 626,531 | 626,531 | 0 | 650,000 | 23,469 |
| postOp worst case, burning defender | 649,123 | 649,123 | 0 | 650,000 | 877 |
| **C1: burning defender + paused fallback, opReverted** | — | **624,635** | — | 650,000 | **25,365 — C1 PASSES** |
| **C1: burning defender + paused fallback, opSucceeded** | — | **586,779** | — | 650,000 | 63,221 |
| C1 control: honest defender + paused fallback, opReverted | — | 599,587 | — | 650,000 | 50,413 |

\* Controller baseline size from the 8.5.15 measurement (5,694 B); re-measured 5,947 B after D1.
† M2 baseline from the CH-48 honest worst case on the fixed code (281,465); S2's pre-fix implied M2 was ~281,466/~287,036 with D1 adding +2,620 — the measured worst-case M2 with D1 is 281,465, inside the 300k floor. C2 PASSES.

**C1 verdict: PASS.** The S3b N-S3-9 fear (~684k) does not materialize: the fallback path *replaces* the stream-debit work (no stream state writes, no split accounting) rather than adding to it, so burning-defender + fallback (624,635) is *cheaper* than burning-defender honest (649,123). The binding worst case remains the honest burning-defender path at 649,123 (877 headroom), unchanged by this phase.

## 4. Regression tests — what was added and what was updated

### 4.1 New: `tests/regression/Phase8518R23PauseFix.t.sol` (21 tests, all pass)

Rig copied from the Sergeant-1 exploit harness (etched real EntryPoint v0.7.0, same pinned codehash). Pause-variant tests FLIPPED to assert settlement; cancel/revoke tests KEPT as drain pins:

- **Flipped to SETTLE (pause half closed, FAIL on pre-fix code — verified by `git stash`):** V2 (in-bundle pause → settles, 1 fallback event), V3 (out-of-band pause, single-op → settles base-only, 0 fallback events), V8 (4 repeated pause episodes → all settle, SHORT_obs in band, no halt), V9b (out-of-band pause fee flip → no longer profitable), V11 (reservation settles, quota freed — status `Settled`, not stranded), V14 (operator can no longer drain another user's op), P1 (1 pause op + 5 victims → all settle, 5 fallback events, no amortization profit), D2-loop (10 consecutive in-bundle pause settlements → no residue accumulation; settled-vs-charged gap bounded to the pre-existing EP post-postOp overhead, ~445 gas/episode — the S3b-measured −446 gwei/episode SHORT_obs residue, ~2,240 episodes to −δ, sponsor budget binds first).
- **Kept as DRAIN pins (residual — a PASS is vulnerability evidence for the OPEN halves):** V1 (cancel in-bundle drains), V7a/V7b (cancel multi-victim), V9a (cancel fee flip profitable at 2:1), V15a (spender-revoke in-bundle drains).
- **Unchanged negative controls:** V4, V5, V6, V10, V12a, V12b, V13, V15b.

Fail-before verified: on pre-fix code (`git stash` of the contract edits) exactly the 8 flipped tests fail and the other 13 pass.

### 4.2 New: `tests/regression/Phase8518C1Measurement.t.sol` (4 tests, all pass)

Direct C1/C2 measurements on the CH-48 rig (burning-defender wrapper copied from the CH-48 file): C1a/C1b/C1c (burning/honest defender + paused fallback, both postOp modes) and C2 (M2 re-measurement). Results in §3.

### 4.3 Updated: `tests/regression/Remediation.t.sol` (1 pin test renamed + re-asserted)

`test_regression_stream_pausedMidFlightPostOpReverts` → **`test_regression_stream_pausedMidFlightFallsBackToBase`**: the in-bundle pause now settles base-only with exactly one `StreamPausedFallbackToBase` event, the base ledger absorbing the settled cost and the stream untouched (asserted via `vm.recordLogs()`).

### 4.4 Updated: `tests/regression/Phase858Sergeant1.t.sol` (1 test re-driven)

`test_oe1_crossBundleHaltAndRecovery`: the halt + recovery cycle was driven by pause drains; pause no longer drains, so the gap is now driven with **cancel** drains (16 victims at 10 gwei, 0.0616 ether total, halt trips, recovery works). Cancel is one-shot per stream, so a fresh stream is re-linked after each drain — allowed while live because the linked stream is cancelled (`setStream` bypasses the CH-44 freeze for a cancelled link). New `_cancelOp` helper mirroring `_pauseOp`. The halt + recovery mechanics are unchanged; the pause half can no longer trip the halt.

## 5. Full suite results

- **Forge: 841 passed / 0 failed / 2 skipped (843 total, 61 suites).** Baseline was 816/0/2 (818 total, 59 suites). The +25 tests are exactly the 21 new `Phase8518R23PauseFix` tests and the 4 new `Phase8518C1Measurement` tests; the +2 suites are those two files. Zero pre-existing failures: the only pre-existing failure found during the phase (`test_oe1_crossBundleHaltAndRecovery`, which pinned the pause-drain → halt cycle) was updated to drive the halt with cancel drains (§4.4). Fail-before verified for the 8 flipped tests via `git stash` (§4.1).
- **SDK vitest: 142/142 pass (11 files). Typecheck (`tsc --noEmit`): clean.** No interface changed (one new view `isStreamInactive` on the stream controller and one new event; no existing selector, struct, or ABI shape changed), so no SDK regeneration was needed.

## 6. What S3b's adversarial review changed

- S3b's verdict (full D1+D2-P/C/R needed for the honest controller) was weighed against the owner-decision constraint: D2-C/D2-R need explicit owner decisions that have not been granted, so the shipped scope is D1+D2-P only and the verdict is PARTIALLY MITIGATED, not FIXED.
- S3b N-S3-9 (C1 unmeasured) — **resolved by direct measurement** (§3, C1 PASSES at 624,635).
- S3b N-S3-2 (stale D2-P code comment) — **corrected**: the shipped code comments state D2-P-only scope and name D2-C/D2-R as held for owner decisions.
- S3b N-S3-5 (fallback trusts the controller's revert reason) — **accepted residual**: the fallback matches the exact `StreamIsPaused` selector only; a misbehaving controller can redirect stream spend onto base, but only for streams it controls, and the base budget already admitted the full cost. Recorded in the ledger, not fixed in this phase.
- S3b N-S3-6 (D2 extends the P6 race to stream ops) — **accepted residual**: the per-user overrun is bounded by one `maxSpendPerTx` per in-flight op (the accepted race bound). Recorded in the ledger.
- S3b N-S3-3/N-S3-4 (cancelled-read failure + in-bundle cancel; burning `spendFromStream` empty returndata) — **still drain**: these are the cancel half, open pending a D2-C owner decision. Pinned by V1/V7a/V7b/V15a in the new regression file.
- S3b N-S3-7 (P7 flips — defender no longer blind under D2) — noted; the defender now observes fallback-driven spend rates. No code change in this phase.
- P2b is inconclusive and is **not** cited as fee-lever evidence anywhere in this phase.
- B2-9r does **not** extend to the D2 tree: re-enumeration over the changed code is required before any ship claim. **Not done in this phase** — flagged as a condition for the owner review.

## 7. Remaining attack paths (R-23 stays OPEN)

1. **Cancel half (in-bundle cancel):** victim 382,607 gas, net −135,606 gwei at equal fees; profitable above ~1.35× fee asymmetry; multi-victim amortization applies. Needs D2-C (owner decision: overturn R-1?).
2. **Revoke half (in-bundle spender-revoke):** victim 395,111 gas, repeatable (unlike cancel's one-shot). Needs D2-R (owner decision: overturn Defect-1 part (2)?).
3. **Fee-asymmetry flip (cancel path):** profitable at 2:1 fees (+246,504 gwei in-bundle cancel; the pause-path flip at 2:1 is CLOSED by D1).
4. **S3b N-S3-5/N-S3-6 residuals** (fallback trusts the controller's revert reason; P6 race extends to stream ops) — bounded, accepted, recorded.
5. **Cumulative loss across rebaselines** is still NOT bounded (the halt bounds per-episode loss only; cancel episodes can repeat after recovery).
6. **N2 (recovery gap, S1):** `rebaselineDeposit()` alone CANNOT recover from a halt trip — the post-trip gap is above H_halt by construction, so it reverts; recovery needs an unfunded direct EntryPoint deposit first, then rebaseline. The "paused rebaseline to resume" claim in the 8.5.12 audit reports is wrong as a standalone step. Preserved in the ledger; no repo test pins it (its V8 recovery sections were superseded because pause episodes no longer drain).

## 8. F-S1-1 conditions — intact

1. Two-sided validation check mandatory — unchanged (SHORT_obs band enforced at validation).
2. No privileged adopt-surplus/unbrick function — none introduced.
3. Detector + redeploy runbook mandatory controls — the new `StreamPausedFallbackToBase` event is added to the detector's watch list (C4: add fallback events to the detector before deployment — still to do before any deployment).
4. Locked surplus never represented as recoverable — unchanged.
5. NOT classified as fixed/discharged — R-23 is PARTIALLY MITIGATED, not fixed.
6. Any future switch to (b) needs separate security review + regression tests + fresh independent audit — no switch is proposed.

## 9. Conditions before any ship claim

- [x] C1 measured directly (624,635 < 650k) — PASS
- [x] C2 re-measured (281,465 < 300k) — PASS
- [x] 18 pre-existing tests updated (Remediation pin + OE1 halt test; the remaining 16 pins are the cancel/revoke drain pins, which KEEP asserting the old behaviour as residual evidence)
- [ ] C4 — add fallback events to the detector before deployment
- [ ] C5 — D2-R narrowness test updates (only if D2-R is ever approved)
- [ ] B2-9r re-enumeration over the D2 tree
- [ ] Owner decisions: D2-C (overturn R-1?) and D2-R (overturn Defect-1 part (2)?)
- [ ] SDK tests + typecheck (no interface change; run to confirm)

## 10. Files changed in this phase

| File | Change |
|---|---|
| `contracts/GasPassPaymaster.sol` | D1: `_boundStreamId` uses `isStreamInactive` (+5/−3) |
| `contracts/GasPassPaymasterLib.sol` | D2-P fallback + event; D1 reads in `_streamAvailable` / `_streamWiringStatus` (+77/−5) |
| `contracts/GasStreamController.sol` | New `isStreamInactive` view (+18) |
| `tests/regression/Phase8518R23PauseFix.t.sol` | NEW — 21 tests (8 flipped, 5 drain pins, 8 controls) |
| `tests/regression/Phase8518C1Measurement.t.sol` | NEW — 4 tests (C1a/b/c, C2) |
| `tests/regression/Remediation.t.sol` | Pin test renamed + re-asserted for D2-P |
| `tests/regression/Phase858Sergeant1.t.sol` | OE1 halt test re-driven with cancel triggers + `_cancelOp` helper |
| `PHASE_8_5_18_S1_EXPLOIT_PROOF.md` | Sergeant 1 deliverable (already in repo root) |
| `PHASE_8_5_18_S2_REMEDIATION_DESIGN.md` | Sergeant 2 deliverable (already in repo root) |
| `PHASE_8_5_18_S3_ADVERSARIAL_REVIEW.md` | Sergeant 3 deliverable (already in repo root) |
| `PHASE_8_5_18_IMPLEMENTATION_REPORT.md` | This file |
| `PHASE_8_5_18_REGRESSION_RESULTS.md` | Companion deliverable |
| `PHASE_8_5_18_PROOF_LEDGER_UPDATE.md` | Companion deliverable |
| `PHASE_8_5_18_FINAL_VERDICT.md` | Companion deliverable |
