# Phase 8.5.18 — Final Verdict: R-23 Pause-Drain

## Verdict: PARTIALLY MITIGATED

**The pause half of R-23 is closed. The cancel and revoke halves are open. R-23 is NOT genuinely fixed.**

- **Audited commit (baseline):** `a5e60b0`
- **Branch:** `phase-8.5.18` (to be merged to `master` — see §8)
- **Date:** 2026-12-08
- **Coordinator decision basis:** exploit reproducible (S1) ✓ · root cause established (S1/S2) ✓ · fix minimal (D1+D2-P) ✓ · independently reviewed (S3b) ✓ · no unresolved critical regression (C1 measured PASS) ✓ — for the pause half only. The full fix (D1+D2-P/C/R) was reviewed and recommended by S3b but CANNOT ship: D2-C and D2-R need explicit owner decisions that have not been granted, because they overturn prior fail-closed decisions (R-1 and Defect-1 part (2)).

## 1. Exact exploit reproduction (S1, on baseline `a5e60b0`)

All reproductions run through the REAL EntryPoint v0.7.0 (etched, pinned codehash) in `tests/attacks/Phase8518Sergeant1.t.sol` (19 tests, preserved at `~/workspace/8518-s1-work/`). Commands:

```bash
cd ~/workspace/8518-s1-work
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract Phase8518Sergeant1Test -vv
```

| Variant | Victim charge | Net at equal fees | Who receives it |
|---|---|---|---|
| V1 cancel, in-bundle | 382,607 gas | −135,606 gwei | bundler-beneficiary, unrecorded (0 `SpendSettled`, `settledSpent` unmoved, SHORT_obs +charge) |
| V2 pause, in-bundle | 392,496 gas | −150,635 gwei | same |
| V3 pause, out-of-band, single-op | 417,045 gas | −10,775 gwei (handleOps-only; ~−92,249 fully loaded) | same — **no bundle cooperation needed** |
| V7a one trigger, 3 victims | 885,395 gwei total | — | same |
| V8 two episodes | **0.161688 ether** total | — | same — cumulative loss NOT bounded |
| V9a fee flip, cancel, 2:1 fees | — | **+246,504 gwei PROFIT** (break-even 1.355×) | operator |
| V9b fee flip, out-of-band pause, 2:1 | — | **+324,301 gwei PROFIT** (break-even 1.222×) | operator |
| V15a spender-revoke, in-bundle | 395,111 gas | — | same — **third trigger, repeatable** |
| P1 (S2) 1 pause op + 5 victims | — | **+140,584 gwei PROFIT at EQUAL fees** | operator (10% penalty on unused execution gas) |

**Attacker privilege requirements:** the trigger is insider-only — the stream owner (stream-controller owner). The guardian can only pause the paymaster (no value path). But the VICTIM need not be the attacker: V14 proves an operator drains another user's op. In every drain the victim's execution rolls back (`target.value == 0`).

**Loss taxonomy:** sponsor money loss (deposit falls by exactly the charge, recorded nowhere) + beneficiary payment (beneficiary receives it) + user liveness loss (nonce consumed, action never happens, reservation stranded). NOT an accounting mismatch that self-corrects: SHORT_obs rises by exactly the charge until the halt trips.

## 2. What was implemented (D1 + D2-P only)

Exact changed contract files (3):
- `contracts/GasStreamController.sol` — new `isStreamInactive` view (cancelled OR paused).
- `contracts/GasPassPaymaster.sol` — `_boundStreamId` uses the combined read (paymaster **+0 B**).
- `contracts/GasPassPaymasterLib.sol` — D2-P selector-exact fallback in `debitStream` (only `StreamIsPaused` `0xe7d84919` → base + `StreamPausedFallbackToBase` event); D1 reads in `_streamAvailable` / `_streamWiringStatus`.

Deliberately NOT shipped: D2-C (reverses R-1), D2-R (reverses Defect-1 part (2)), D3 (timelock), D4 as a fix (operational controls are mandatory alongside, not a substitute).

## 3. Evidence the pause half is closed (measured)

- 21-test regression file (`tests/regression/Phase8518R23PauseFix.t.sol`): the 8 pause-variant tests now assert settlement and **fail on pre-fix code** (verified via `git stash`); the 5 cancel/revoke tests still assert drains (residual pins).
- C1 measured directly: burning-defender worst-case postOp + paused fallback = **624,635 gas** (opReverted, binding case), 25,365 headroom under the 650k floor. The S3b N-S3-9 fear (~684k) does not materialize.
- C2 measured: worst-case M2 validation with D1 = **281,465 gas**, 18,535 headroom under the 300k floor.
- 10 consecutive fallback episodes: SHORT_obs stays in band; residue ~445 gas/episode (pre-existing EP overhead; ~2,240 episodes to −δ; sponsor budget binds first). No loop brick.
- Full suite: **841 passed / 0 failed / 2 skipped (843 total, 61 suites)**. SDK vitest 142/142, typecheck clean. Floors held, none lowered. Paymaster 24,562 B (14 B margin preserved).

## 4. Remaining attack paths (why the verdict is not FIXED)

1. **Cancel half:** in-bundle cancel still drains (V1/V7a/V7b pins). Profitable above ~1.35× fee asymmetry; P1 amortization applies (N≥4 profitable at equal fees). One-shot per stream, but the halt + recovery cycle repeats (OE1 test now drives it with cancel: 16 victims, 0.0616 ether).
2. **Revoke half:** in-bundle spender-revoke still drains (V15a pin, 395,111 gas, repeatable).
3. **S3b residuals (accepted, bounded):** N-S3-5 (fallback trusts the controller's revert reason — a misbehaving controller can redirect stream spend onto base); N-S3-6 (D2 extends the P6 race to stream ops, 1.42× overshoot in the probe). Key separation is the only mitigation.
4. **Cumulative loss across rebaselines** is still NOT bounded (halt bounds per-episode loss only).
5. **N2 recovery gap:** `rebaselineDeposit()` alone cannot recover from a halt trip; recovery needs an unfunded direct EntryPoint deposit first, then rebaseline. The 8.5.12 "paused rebaseline to resume" claim is wrong as a standalone step.
6. **B2-9r does not extend to the D2 tree** (new ledger row B2-9r-D2, NP) — re-enumeration required before any ship claim.

## 5. F-S1-1 conditions — intact

All 6 conditions of the explicit owner decision (a) ACCEPT FAIL-CLOSED (2026-12-08 ~18:31 Dhaka) hold: two-sided validation check unchanged; no privileged adopt-surplus/unbrick function introduced; detector + redeploy runbook still mandatory (C4: add `StreamPausedFallbackToBase` to the detector before deployment); locked surplus never represented as recoverable; R-23 NOT classified as fixed/discharged (verdict: PARTIALLY MITIGATED); no switch to (b) proposed.

## 6. Owner decisions required (before anything further ships)

1. **D2-C:** overturn R-1 (fail-closed cancel) to close the cancel half? (Breaks 6 of 7 R-1 pins by design.)
2. **D2-R:** overturn Defect-1 part (2) to close the revoke half?
3. **Deployment inputs (unchanged, still missing):** competition link, testnet-only deployer wallet, PHRS funding (~0.0165 PHRS), alternate Atlantic RPC key (Debug API), git remote URL — plus explicit approval + screenshot before any submission.

## 7. Proof ledger

**187 ids — P71 / C52 / NP14 / R17 / S13 / D20** (was 169 — P58/C50/NP13/R17/S13/D18). +18 rows: P1, N1–N7, N-S3-2 (D), N-S3-3/4/5/6/7 (P), N-S3-9 (D), N-S3-10/11 (C), B2-9r-D2 (NP). No letter moves on pre-existing rows. See `PHASE_8_5_18_PROOF_LEDGER_UPDATE.md`.

## 8. Deliverables in this phase

| File | Purpose |
|---|---|
| `PHASE_8_5_18_S1_EXPLOIT_PROOF.md` | Sergeant 1: exploit reproduction (19-test harness) |
| `PHASE_8_5_18_S2_REMEDIATION_DESIGN.md` | Sergeant 2: remediation designs (D1/D2/D3/D4, P1, D2d) |
| `PHASE_8_5_18_S3_ADVERSARIAL_REVIEW.md` | Sergeant 3 (S3b): adversarial review (N-S3-1…11, D2-loop probe) |
| `PHASE_8_5_18_IMPLEMENTATION_REPORT.md` | Coordinator: what shipped, sizes, gas, residuals |
| `PHASE_8_5_18_REGRESSION_RESULTS.md` | Coordinator: full suite + C1/C2 measurements |
| `PHASE_8_5_18_PROOF_LEDGER_UPDATE.md` | Coordinator: 169 → 187 ids recount |
| `PHASE_8_5_18_FINAL_VERDICT.md` | This file |

**STOP CONDITION:** Do not deploy, submit, spend PHRS, or begin unrelated implementation after this phase. Wait for explicit owner review of this report — in particular the D2-C and D2-R decisions in §6.
