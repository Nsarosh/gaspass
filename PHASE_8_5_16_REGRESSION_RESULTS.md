# Phase 8.5.16 — Closer 14 Regression Results

**Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (Phase 8.5.15).
**Date:** 2026-12-08. **Mode:** READ-ONLY audit. No contract, test, SDK, script, or
document was modified except the Closer 14 deliverables. Local only, $0.
**Toolchain:** forge 1.10.1, solc 0.8.24, optimizer runs 200, evm Cancun; Node v24.22.1.

## 1. Full suites (each run independently by coordinator, S1, S2, S3)

| Run | Command | Result |
|---|---|---|
| Coordinator full forge | `forge test` | **816 passed / 0 failed / 2 skipped (818 total), 59 suites**, 392.66 s wall. Exact match with the 8.5.15 claim. |
| S3 full forge | `forge test` | **816 / 0 / 2, 59 suites**, 393.48 s wall. Exact match. |
| S1 full forge (with S2's 19 tests concurrently present) | `forge test` | 835 / 0 / 2, 60 suites = 816 + 19 (S2's untracked file). Reconciled. |
| S2 full forge (with own 26 tests) | `forge test` | 842 / 0 / 2, 61 suites = 816 + 26. Reconciled. Clean-tree re-run: **816 / 0 / 2, 59 suites.** |
| Coordinator SDK vitest | `cd sdk && npx vitest run` | **142 passed / 142, 11 files.** Exact match. |
| S3 SDK vitest | `cd sdk && npx vitest run` | **142 / 142, 11 files.** Exact match. |
| S1 SDK vitest | `cd sdk && npx vitest run` | **142 / 142, 11 files.** Exact match. |

The 2 skipped forge tests are the live-gate skips in `NetworkSafetyGateRpc.t.sol`
(`test_liveFullGatePassesAgainstAtlantic`,
`test_livePaymasterWithoutCodeRejected` — `[SKIP: Set GASPASS_LIVE_GATE_TEST=1 …]`).
Live tests are prohibited in this phase; the skips are correct, not failures.
No `[FAIL]` lines in any log.

## 2. Sergeant harnesses re-run by the coordinator

| Harness | Tests | Coordinator re-run |
|---|---|---|
| S1 `Phase8516Sergeant1.t.sol` (durable: `~/workspace/8516-backup/s1/`) | 8 (5 + 3 real-EP) | **8/8 PASS.** CH-49 delta 9 (382,459 vs 382,468); window M2 284,416; plain M2 278,846; forge-direct window postOp 671,048 records lost; forge-direct window+burning-defender 688,393 records lost; real-EP W1' + W3 + W4 PASS. |
| S2 `Phase8516Sergeant2CH50.t.sol` (durable: `~/workspace/8516-backup/s2/`) | 19 | **19/19 PASS** (mock EntryPoint attacks A1–A17 + P1–P2). |
| S2 `Phase8516Sergeant2Masking.t.sol` (durable: `~/workspace/8516-backup/s2/`) | 7 | **7/7 PASS**, incl. C3 interleave and C4 exact-zero attempt. Combined S2: **26/26 PASS.** |
| S3 `recount.py` + `enumerate.py` (durable: `~/workspace/8516-backup/s3/`) | — | Recount re-run by coordinator: **exact match** (169 ids P57/C50/NP14/R17/S13/D18). Enumeration raw output in `~/workspace/8516-backup/s3/enumeration_raw.txt`. |

All harness files were copied into `tests/regression/` temporarily, run, then deleted;
`git status --short` confirmed clean after each run (only the three S-reports remained
untracked until the coordinator deliverables were written).

## 3. Gas measurements (reproduced)

### Validation M2 (300k floor)

| Shape | M2 | Headroom | Reproduced by |
|---|---|---|---|
| Window first-op | **284,416** | 15,584 (**5.19%**) | S1 (independent 120 s/3 fixture), coordinator (S1 harness re-run), S2 (re-run of 8.5.15 tests) |
| Plain worst-case | **278,846** | 21,154 (7.05%) | S1, coordinator, S2 |
| Old window (on `a6f0741`) | 304,564 | — (over floor) | S1 (pristine old worktree) |
| Old plain (on `a6f0741`) | 294,973 | — | S1 (pristine old worktree) |

The 0.89% flag (pre-fix worst M2 297,329, 2,671 headroom) is genuinely cleared. The
297,329 figure itself was not independently re-derived (pre-fix number from the 8.5.13
report); the bracketing old window/plain numbers were reproduced exactly.

### CH-49 burn delta (validation M2, burning stream pointer)

| Tree | Burn 100k | Burn 500k | Delta |
|---|---|---|---|
| Fixed (`9bc8e97`, S1 wider levels) | 382,459 | 382,468 | **9** |
| Old (`a6f0741`, S1) | 413,986 (60k) | 554,109 (200k) | **140,123** |

Fail-on-old / pass-on-fixed reproduced.

### PostOp (650k floor, forge-direct, opReverted mode unless noted)

| Shape | PostOp gas | Headroom | Reproduced by |
|---|---|---|---|
| Honest worst-case | **626,543** | 23,457 | S1 (CH-48 suite re-run) |
| Burning registry | **647,172** | 2,828 | S1 |
| Burning defender | **649,123** | **877** | S1 |
| Forge-direct window honest | **671,048** | −21,048 (records lost) | S1, coordinator — **measurement artifact** (see §4) |
| Forge-direct window+burning-defender | **688,393** | −38,393 (records lost) | S1, coordinator — **new worst case found by this audit; artifact** (see §4) |
| Burning-registry with 220k/50k stipends | **691,027** | −41,027 | S1 (scratch worktree) — raise correctly REJECTED |

### Real-EntryPoint production evidence (etched canonical EntryPoint v0.7.0, codehash pinned)

| Test | Result |
|---|---|
| W1' — window first-op, combined 300k/650k floors, 2 gwei | PASS. `handleOps` 901,078 gas; both records land (`userTxCount: 1`, `userSpent > 0`, `dailySpent > 0`). `recordSpend` 160,077 (stipend 196,000, margin 35,923); `recordStreamDailySpend` 7,899 (stipend 30,000, margin 22,101). |
| W3 — window + burning defender, opSucceeded | PASS. `handleOps` 924,207 (+23,129 vs W1'); records land. |
| W4 — window + burning defender, opReverted | PASS. `handleOps` 973,560; records land; `DefenderReportFailed` ×3; `failureRate == 0` (expected best-effort degradation — monitor the events, not the feed). |
| 8.5.15 W1/W2 | PASS on re-run (S1). |

## 4. The forge-direct 671k/688,393 artifact — trace-level proof (S1, coordinator re-ran the measurements)

- Forge-direct trace: `recordSpend` consumes its **full 196,000 stipend** (OOG signature);
  `recordStreamDailySpend` consumes its full 30,000. Both records lost.
- Same calls inside `handleOps`: `recordSpend` **160,077** (52,000 less), `recordStreamDailySpend` **7,899** (~19,900 less). Difference = cold-access cost: validation has already read exactly the slots `recordSpend` writes, so they are warm in production; forge-direct top-level calls have fresh EIP-2929 access lists.
- **Decision: the forge-direct failure does not matter for production safety** (single-tx shared access list in `handleOps`), with the caveat that the warming dependency is structural, not pinned as an invariant — any validation-path change must re-run the real-EP window tests.

## 5. Contract sizes (all exact matches)

| Contract | Runtime size | EIP-170 margin | Source |
|---|---|---|---|
| GasPassPaymaster | **24,562 B** | **14 B** | Coordinator (artifact), S1/S2/S3 (`forge build --sizes`) |
| GasPassPaymasterLib | **20,846 B** | 3,730 B | Coordinator, S1/S2/S3 |
| GasPassRegistry | **16,937 B** | 7,639 B | Coordinator, S1/S2/S3 |
| SelfDefendingController | 10,893 B | 13,683 B | Coordinator, S1/S3 |
| GasStreamController | 5,694 B | 18,882 B | S1/S3 |
| GasPassNFT | 7,716 B | 16,860 B | S3 |
| SponsorshipReservation | 11,154 B | 13,422 B | S3 |
| TrustRegistry | 6,253 B | 18,323 B | S3 |

CH-49 stipend cost exactly +5 B paymaster (24,557 → 24,562). The 14 B margin is the
thinnest recorded (66 B at 8.5.9 → 19 B at 8.5.13 → 14 B now). Atlantic EIP-170
enforcement remains UNVERIFIED.

## 6. R-23 measurement (S3, corroborated by the passing measurement test in the coordinator's full-suite run)

| Measurement | Victim charge (gas) | Bundle tx gas | Operator net @1 gwei (gwei) |
|---|---|---|---|
| 8.5.6 F9 | 418,674 | 550,349 | ≈ −131,675 |
| 8.5.9 S2 (pre-integration) | 387,961 | 527,272 | −139,311 |
| 8.5.9 S3 (landed tree) | 398,685 | 538,489 | −139,804 |
| 8.5.14 (Closer 13) | — | — | −139,806 |
| **8.5.16 S3 (this audit)** | **382,607** | **522,413** | **−139,806** |

Victim charge fell 398,685 → 382,607 (−16,078) from the CH-51 getter slimming; the net
is unchanged because it is dominated by the cancel op + EntryPoint overhead. The net
flips sign when `fee_op / price_tx > 522,413 / 382,607 ≈ 1.37` — a 37% fee gap suffices
(S3 fee-divergence analysis). Per-episode drain remains bounded by H_halt (S2 C3:
net 0.0601054432 over 476 cycles).

## 7. Falsification tests (recorded as proof of the vulnerability class, not of safety)

- S2's CH-50 attacks (A1–A17) are falsification tests: each PASSes by demonstrating
  the attack path reverts. The exact 0.307-ether reproduction reverts with
  `MaxSpendPerTxExceeded(0.30654 ether, 0.01 ether)` on the real EntryPoint.
- S2's C1 pause primitive PASSes by demonstrating the masking mechanism (0.000424904
  ether/op masked, execution rolled back, `settledSpent` unmoved) — proof that the
  R-23 channel is live, not proof of safety.
- S1's forge-direct window postOp tests PASS by demonstrating the artifact (records
  lost cold) — the production safety case rests on the real-EP tests (W1'/W3/W4), not
  on these.
