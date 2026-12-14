# Phase 8.5.17 — Regression Results (Closer 15)

**Coordinator:** Closer 15 coordinator. **Audited commit:**
`110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16 Closer 14).
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document
was modified except the deliverable reports. Local only, $0.

**Toolchain:** forge 1.10.1 (`~/.foundry/bin`), solc 0.8.24, optimizer
runs 200, evm Cancun. Node v24.22.1, npm 10.9.4.

## 1. Full forge suite — coordinator's own run (clean committed tree)

Command: `forge test` (background, 139.75 s, exit 0).

```
Ran 59 test suites in 139.75s (214.67s CPU time):
816 tests passed, 0 failed, 2 skipped (818 total tests)
```

**EXACT match** with the claimed 816/0/2. The 2 skips are the live-gate
skips in `NetworkSafetyGateRpc.t.sol` (live tests prohibited in this
phase) — correct, not failures.

Reconciliation with the sergeants' runs (all on the same tree, differing
only by concurrently-present untracked harness files):

| Run | Result | Reconciliation |
|---|---|---|
| Coordinator (clean tree) | **816 / 0 / 2, 59 suites** | Baseline — canonical |
| S1 | 840 / 0 / 2, 64 suites | 816 + S1's 14 + S2's 11 harness tests; S1 flagged a +3 listing-count artifact in its own reconciliation (minor counting imprecision, resolved by the coordinator's clean run) |
| S2 | 830 / 0 / 2, 62 suites | 816 + S1's 14 (S2's harness deleted before its final run) |
| S3 | 828 / 2 / 2, 62 suites | Both failures in S1's untracked mid-edit file — stale-compile artifact (file saved 11:57:08 UTC mid-compile; the failing assertion string does not exist in the on-disk file; the file re-runs 14/14 standalone). Committed-tree subtraction: 816 / 0 / 2 — EXACT |

Zero failures on the committed tree in every run.

## 2. SDK vitest — coordinator's own run

Command: `cd sdk && npx vitest run` → **Test Files 11 passed (11) /
Tests 142 passed (142)**, 21.87 s, exit 0. **EXACT match.**

## 3. Contract sizes — coordinator's own runs (two methods)

`forge build --sizes` and deployed-bytecode length from `out/*.json`
agree on all 8 contracts:

| Contract | Runtime size | EIP-170 margin |
|---|---|---|
| GasPassPaymaster | **24,562 B** | **14 B** |
| GasPassPaymasterLib | 20,846 B | 3,730 B |
| GasPassRegistry | 16,937 B | 7,639 B |
| SelfDefendingController | 10,893 B | 13,683 B |
| GasStreamController | 5,694 B | 18,882 B |
| SponsorshipReservation | 11,154 B | 13,422 B |
| GasPassNFT | 7,716 B | 16,860 B |
| TrustRegistry | 6,253 B | 18,323 B |

**EXACT match** on every figure (S1, S2, S3 all agree independently).

## 4. Sergeant harnesses re-run by the coordinator

Durable copies: `~/workspace/8517-backup/s1/Phase8517Sergeant1.t.sol`
(14 tests), `~/workspace/8517-backup/s2/Phase8517Sergeant2.t.sol`
(11 tests). Copied into `tests/regression/`, ran, deleted afterwards.

```
forge test --match-contract "Phase8517Sergeant1Test|Phase8517Sergeant1RealEPTest|Phase8517Sergeant1CH50RealEPTest|Phase8517Sergeant2Test|Phase8517Sergeant2RealEPTest"
Ran 5 test suites: 25 tests passed, 0 failed, 0 skipped (25 total tests)
```

**25/25 PASS.** Harness files deleted after the run; `git status`
clean except the three sergeant reports.

## 5. Targeted measurements — coordinator's own runs

### 5.1 CH-49 / CH-51 validation (S1's harness, `-vv`)

| Measurement | Result | Claimed |
|---|---|---|
| CH-49 burn delta, window unit (150k vs 700k) | 388,029 / 388,038 → **delta 9** | delta 9 |
| Window validate M2 | **284,416** (5.19% headroom vs 300k) | 284,416 |
| Plain validate M2 | **278,846** (7.05% headroom) | 278,846 |
| Forge-direct window postOp, honest | **671,024**, records lost (userTxCount 0) | 671,024 |
| Forge-direct window + burning defender postOp | **688,393**, records lost (userTxCount 0) | 688,393 |

### 5.2 CH-48 postOp (in-suite tests, `-vv`)

| Path | Result | Claimed |
|---|---|---|
| Honest worst-case | **626,543** | 626,543 |
| Burning registry | **647,172** | 647,172 |
| Burning defender | **649,123** (877 margin to 650k) | 649,123 |

### 5.3 R-23 measurement (in-suite test, `-vv`)

| Measurement | Result | Claimed |
|---|---|---|
| Victim actualGasCost | **382,607 gas** | 382,607 |
| Bundle tx gas | **522,413 gas** | 522,413 |
| Operator net @ 1 gwei | **−139,806 gwei** | −139,806 |

7th identical measurement. Flip threshold re-derived by the
coordinator: 522,413 / 382,607 = **1.36540** → griefing profits above
**~36.5% (≈37%)** fee asymmetry.

### 5.4 Brick detector (in-suite tests)

`forge test --match-contract Phase8511BrickDetectorTest` →
**6 tests passed, 0 failed, 0 skipped.**

### 5.5 Real-EP W1 window postOp trace (in-suite test, `-vvvv`)

Test: `test_8515_realEP_windowFirstOp_postOpIsolated` (run twice — once
per test contract in the suite — identical results both times).

| Quantity | Result |
|---|---|
| `GasPassPaymaster::postOp` gas | **447,473** (margin to 650k: **202,527**) |
| `recordSpend` | **160,077** (stipend 196,000 → margin 35,923) |
| `recordStreamDailySpend` | **7,899** (stipend 30,000 → margin 22,101) |
| Defender `recordSpend` | **53,979** (stipend 60,000 → margin 6,021) |
| `SpendSettled` emitted | yes |
| userTxCount after postOp | **1** — records land |

### 5.6 S2 recordSpend stipend probe (S2's harness, `-vv`)

| Condition | recordSpend gas |
|---|---|
| Fully cold (no validation) | 239,275 |
| After STATICCALL validation | 228,675 |
| After normal CALL validation | 228,675 |
| SECOND recordSpend, same unit (all warm) | 119,575 |
| After direct `getPolicy` warm-up | 231,189 |
| W1-exact parameters | 222,187 |
| Stipend (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS`) | **196,000** |

Reading: a standalone validation does NOT warm `recordSpend` (only
~10k saved); the warming that matters is the SHARED `handleOps`
transaction. The 196k stipend is tight for a first-op window
settlement — it fits in production ONLY via `handleOps` warming.

## 6. Worktree probes — coordinator's own

### 6.1 220k/50k stipend raise — rejected at exactly 691,027

Method: `git worktree add /tmp/c17-head 9bc8e97`, changed only the two
lib constants (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196,000 →
220,000; `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` 30,000 →
50,000), re-ran the CH-48 burning-registry test, removed the worktree.

```
[FAIL: burning-registry postOp must fit the 650k floor: 691027 >= 650000]
```

**691,027 — exactly as claimed.** The raise is correctly rejected.
Worktree removed; main repo untouched.

### 6.2 Old-code behaviour (not re-run by the coordinator)

S1 reproduced the old behaviour on a pristine `a6f0741` worktree
(CH-49 delta 550,263; window M2 304,564; plain M2 294,973 — all
exactly as claimed; CH-49 and window tests fail there as predicted).
The coordinator did NOT re-run the old-code worktree: the fixed-tree
numbers are the load-bearing evidence for this closer, and the
old-code reproductions are corroborating. Recorded honestly, not
claimed as coordinator-verified.

## 7. Ledger recount — coordinator's own fresh script

Script: `/tmp/c17_recount/recount8517_coordinator.py` (written from
scratch; does NOT read `scripts/recount_ledger.py` or any prior
recount script). Two parser bugs found and fixed in the coordinator's
OWN script during the run (status regex matched only one letter, so
"NP" read as "N"; headline key list contained "N" instead of "NP").

```
BASE 8.5.9:    160 ids  P57 / C50 / NP14 / R17 / S13 / D9
Section subtotals (4.1/4.2/4.3/4.4): (89, 34, 7, 30)
8.5.10:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.11:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.12:        166 ids  P64 / C49 / NP14 / R17 / S13 / D9
8.5.13:        166 ids  P58 / C50 / NP13 / R17 / S13 / D15
Closer 13:     169 ids  P61 / C50 / NP14 / R17 / S13 / D14
8.5.15 FINAL:  169 ids  P57 / C50 / NP14 / R17 / S13 / D18
Spot checks: D-13=C, N-CFG-3=NP, F-S1-1=P, F-858-1=D, B2-9r=NP,
             CHG-13=P, C12-05=D, C14-01/02/03=D, N-U7-5/6=S, CHG-7=C, B2-9=R — ALL PASS
RECOUNT EXACT: 169 ids — P57/C50/NP14/R17/S13/D18
```

This independently reproduces S3's recount exactly (same base, same
intermediate headlines, same final headline, same spot checks).

**After this closer's B2-9r NP→P move: 169 ids — P58 / C50 / NP13 /
R17 / S13 / D18.**

## 8. Arithmetic verifications — coordinator's own

- Tail bound: `min((0.06+0.001)/2, 0.06−0.0406286)` =
  min(0.0305, 0.0193714) = **0.0193714 ether**. ✓
- Factorings (sympy): 1,783,651,994,628,895 = **5 · 2099 · 180949 ·
  939229**; divisors in [100k, 1.17M] = [180949, 904745, 939229]
  (exactly 3). 1,022,250,000,000,000 = **2^10 · 3 · 5^12 · 29 · 47**;
  127 divisors in [100k, 1.17M]. ✓
- Stipend sum: 13 `POSTOP_*_CALL_GAS` constants sum to **565,500**;
  565,500 + 131,490 = **696,990**. ✓

## 9. Summary

| Check | Result |
|---|---|
| Full forge suite (clean tree) | **816 / 0 / 2, 59 suites** — exact |
| SDK vitest | **142 / 142, 11 files** — exact |
| Contract sizes (2 methods) | All 8 exact; paymaster 24,562 B (14 B margin) |
| Sergeant harnesses re-run | **25 / 25 PASS** |
| CH-49 / CH-51 / CH-48 / R-23 / brick detector | All numbers reproduced exactly |
| Real-EP W1 trace | postOp 447,473; records land; 202,527 margin |
| 220k/50k raise | Rejected at exactly **691,027** |
| Ledger recount (fresh script) | **EXACT** — 169 ids P57/C50/NP14/R17/S13/D18 |
| B2-9r | **PROVEN** (count 2 of 2) → new headline P58/C50/NP13/R17/S13/D18 |

**Zero failures on the committed tree in every run. No finding
re-opened. No new channel.**
