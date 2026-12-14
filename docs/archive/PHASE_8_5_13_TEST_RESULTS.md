# Phase 8.5.13 — Test Results

**Phase:** 8.5.13 (implementation) · **Date:** 2026-12-08 ·
**Repo:** `~/workspace/pharos-gaspass/`, branch `master`, base HEAD
`25534e1` (Phase 8.5.12). **Local only.** No deployment, no live tx,
no Mainnet, no PHRS, no keys, no paid services. $0 spent.
Toolchain: Foundry (via `~/.foundry/bin`, not on PATH).

## 1. Coordinator verification runs (merged tree, final)

### 1.1 Full Foundry suite — GREEN

Command: `export PATH="$HOME/.foundry/bin:$PATH" && forge test`

```
Ran 52 test suites in 128.89s (199.35s CPU time):
794 tests passed, 0 failed, 2 skipped (796 total tests)
```

- Baseline (8.5.11/Closer 12): 769 passed / 0 failed / 2 skipped
  (771 total, 49 suites).
- New tests in this phase: 25 (Sergeant 1: 8; Sergeant 2: 14;
  Sergeant 3: 3). 771 + 25 = **796 — reconciles exactly**. The 2
  skips are the baseline skips.
- Note: Sergeant 1's reported 804 passed / 806 total (55 suites)
  included scratch probe files that were deleted before the merge;
  the clean-tree count is 796. No test was lost — the count is
  baseline + 25 new.

### 1.2 SDK vitest — GREEN

Command: `cd sdk && npx vitest run`

```
Test Files  11 passed (11)
     Tests  142 passed (142)
```

No SDK files were touched in this phase.

### 1.3 Contract sizes — GREEN (thin margin)

Command: `forge build --sizes`

| Contract | Runtime | Deployed | Margin / note |
|---|---|---|---|
| GasPassPaymaster | **24,557 B** | 25,960 B | **19 B under EIP-170 24,576 B — critically thin** |
| GasPassPaymasterLib | 20,563 B | 20,616 B | +96 B vs 8.5.11 (stipends + CH-10 + tail comment) |
| GasPassRegistry | 19,976 B | 20,198 B | unchanged |
| SelfDefendingController | 10,893 B | 11,521 B | unchanged |

Paymaster delta vs baseline 24,490 B: +67 B = Sergeant 2's assembly
`_requireHasCode` helper (+65 B) + 4 setter call sites. Sergeant 1's
changes are lib-only (zero paymaster impact); Sergeant 3's tail
constant is value-only (size-neutral — verified in a disposable copy:
24,490 B with only the tail change).

## 2. Sergeant 1 — CH-48 + gas

New file `tests/regression/Phase8513Sergeant1CH48.t.sol`: **8/8 pass**
(final run). Honest worst-case postOp 626,543; validate M2 294,973
(S1 fixture) / 297,329 (P84's own test).

**Fail-on-old-code evidence (three forms, no `git stash` — unsafe
with concurrent editors):**
1. Test 7 — unstipended burning `recordSpend` consumes 233,527 (full
   200k burn + overhead); stipended at 196,000 consumes 196,636; old
   lib had NO stipend (verified from HEAD `25534e1`).
2. The 11 S2 Run-2 failures (see §5) failed on v1 stipends, pass on
   v2 stipends.
3. The 3 low10/checkpoint failures failed on the 9,000
   `recordStreamDailySpend` stipend, pass on 30,000.

**Adversarial re-measurement** (burning mocks, burnGas 200,000,
opReverted, floor 650,000): honest 626,543; burning registry 647,172;
burning defender 649,123; burning reservation 544,607; burning stream
112,931 (gas-to-revert, fail-closed); burning reg+res+def 585,081.
All under the floor. All-pointers-burning aggregate ~696,990 exceeds
the floor but cannot complete in practice (stream fail-closed reverts
first at 112,931).

**Validate M2 vs Method A:** M2 297,329 / 294,973; Method A 300,710.
Binary search (real `handleOps`, canonical EntryPoint v0.7.0 etched):
minimum `paymasterVerificationGasLimit` = 300,000 exactly — the
paymaster's own `PmVerificationGasTooLow` check, not the AA36 meter.
Foundry resets the access list between top-level calls (cold
measurements confirmed), so M2 is the correct methodology and the
710-gas Method A "breach" is a test-frame-overhead artifact.

## 3. Sergeant 2 — CH-43 + CH-10 + C12-01

New file `tests/regression/Phase8513Sergeant2.t.sol`: **14/14 pass**
(4 CH-43 setter rejections, 2 positives, 2 deploy attestation incl.
foreign-reservation rejection, 2 CH-10 incl. positive bind-and-fund,
4 C12-01 pins).

**Fail-on-old-code:** disposable copy `~/workspace/tmp-8513-s2-old/`
(S2's 5 source files reverted to HEAD `25534e1`, repo untouched):
**8 passed, 6 failed** — exactly the six fix tests fail; fixed tree
14/14. C12-01 tests pass on both trees by design (they pin existing
behaviour).

**Four pre-existing tests repaired (§5.2 of S2's report):** they wired
codeless pointers via the setters to prove downstream fail-closed
behaviour; the mandated setter checks made those setups unreachable.
Repaired via direct `stdstore` slot write (`checked_write`) with
original assertions unchanged; all four pass again:
`test_mandatory_codelessReservationAddress_reverts`,
`test_med2_codelessDefenderCheck1FailsClosed`,
`test_regression_stream_eoaControllerValidationReverts`,
`test_postOp_codelessRegistryEmitsAndSettles`.

Targeted suites (S2's Run 2): `Phase8513Sergeant2Test` 14/14;
`Phase8510Sergeant1Test` 14/14; `Phase858ConfigGateTest` 34/34;
`Phase859SizeLimitTest` 4/4; `MandatoryReservationTest` 23/23;
`RemediationTest` 16/16; `Phase8513Sergeant3Test` 3/3;
`ERC7562RemediationTest` 28/28.

## 4. Sergeant 3 — D-3 + C12-02 + ledger

New file `tests/regression/Phase8513Sergeant3.t.sol`: **3/3 pass**
(50-op long-run drift; halt-still-trips; telescoping lemma).

**Fail-on-old:** disposable copy `~/workspace/tmp-8513-mut/`
(constants reverted to 16,800, repo untouched): **2 passed, 1
failed** — the 50-op test FAILS at op 10 (cumulative 11,992 >
11,000 gas); halt + lemma tests PASS on old code, as designed (the
halt mechanism is unchanged; the lemma is accounting, not
calibration).

Targeted re-run of both suites in the current tree: **13/13** (3 new
+ 10 drift-shape tests). Existing drift tests now read 1,693 / 1 /
1 / 1 / 1 (was 2,722 / 1,030 × 4); 300k-call op 1,693 (was 2,722);
stream op 2,002 (was 3,031).

**Ledger recount:** `python3 scripts/recount_ledger.py`, exit 0 —
reproduces every headline exactly (8.5.9 → 8.5.10 → 8.5.11 → 8.5.12
→ 8.5.13 S3-scope); see `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` §4.5.

## 5. Mid-phase regression and its fix (the important finding)

Sergeant 2's full-suite Run 2 (after their code was complete, before
§5.2 repairs, and after Sergeant 1's v1 CH-48 edit landed) read
**783 passed, 11 failed, 2 skipped (796)**. All 11 failures were
postOp-settlement recording, none in S2's scope: P84 worst-case ×2,
fdef1 ×3, TN1_N1 ×1, low10 ×2, crit2 spend-rate ×1, checkpoint ×1,
`test_postOp_recordsSpendAndCounts` ×1.

**Root cause, proven by trace** (`forge test --match-test
test_postOp_recordsSpendAndCounts -vvvv`): Sergeant 1's v1 stipends
were sized from NET trace values and under-sized every
`nonReentrant` callee by the 4,800 gas refund (realised only at
transaction end). Defender `recordSpend` at 56,000 did all its work,
emitted `SpendRecorded`, then returned `[ReentrancySentryOOG]` on the
sentry-unlock SSTORE; the Lib try/catch emitted
`DefenderReportFailed("recordSpend")` and `defender.getTotalSpent()`
stayed 0. `recordAttempt` (43,000) failed identically.

**Fix:** v2 stipends sized from GROSS (net + 4,800) + first-write
shapes (defender recordSpend 60,000; recordAttempt 47,000;
recordFailure 35,000; spendFromStream 48,000;
`recordStreamDailySpend` 30,000 — the LOW-10 zero-amount shape pays
the full first-write SSTORE, 27,799 total). The coordinator sent S1
the trace evidence; S1 re-sized before finishing. The merged suite
is green (§1.1). Three further failures found on S1's own full-suite
re-run (low10 ×2, checkpoint ×1) were fixed by the same re-sizing.

## 6. Gas measurements (final, merged tree)

| Measurement | Value | Floor | Headroom |
|---|---|---|---|
| Validate worst (M2, P84) | 297,329 | 300,000 | 2,671 (0.89%) — critically thin |
| Validate worst (M2, S1 fixture) | 294,973 | 300,000 | 5,027 (1.68%) |
| Validate (Method A) | 300,710 | 300,000 | −710 — resolved as measurement artifact (§2) |
| PostOp worst, honest (opReverted) | 626,543 | 650,000 | 23,457 (3.61%) |
| PostOp worst, burning defender | 649,123 | 650,000 | 877 — thin |
| PostOp worst, burning registry | 647,172 | 650,000 | 2,828 |
| PostOp floor | 650,000 | — | unchanged (700k proposal NOT adopted — see fix report §3, J-13-06) |

Drift (C12-02): steady-state error +1,030 → **+1 gas/op**;
first-op 2,722 → 1,693; 50-op cumulative `SHORT_obs` 1,742 gas;
ops-to-halt ~60M @ 1 gwei / ~6M @ 10 / ~600k @ 100 (was ~58k /
~5.8k / ~580). `H_halt` unchanged at 0.06 ether.
