# Test Evidence — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

> **Current-state pointer (2026-12-16):** the body below is a dated
> historical audit record — its counts (e.g. app 235/235, R-23 OPEN)
> are **not** current. Current headline set: Foundry 1,954 · SDK 1,091/1,091 ·
> app 1,931/1,931 · detector 404/404 · monitor 76/76 · claims 99/99 · npm
> `gaspass-sdk` v0.1.35 · demo v13 (2:51, recorded before the
> 2026-12-15 M/F and 2026-12-16 round-3 extensions, stale for native counts; no demo v14
> uploaded as current) · 205 PROS locked, 21 sponsored cumulative
> (2 + 6 M + 5 F + 8 round-3), sender delta 0 wei on all 21, cumulative fees
> 0.002149196 PROS (204.997850804 locked now, wei-exact, budgets
> 0/0 fail-closed,
> 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)). R-23 is CLOSED on the latched
> closure unit only (residual on legacy units). Start from
> `README.md` (first 2 minutes), `docs/BOUNDARY_PROOF.md`,
> `docs/LIMITATIONS.md`; reproduce with `./judge-repro.sh`.
> Sync note (2026-12-16): the counts in this document were synced on 2026-12-16 (app 1,931/1,931; npm `gaspass-sdk` v0.1.35, published suite 1,030/1,030; repo suite 1,091/1,091 (+61 repo-only, not yet published)); native-proof dates in this document (2026-12-13 funding, 2026-12-15 M/F, 2026-12-16 round-3/declines) are event dates, not the count-sync date.

> **8.5.81 status update (2026-12-11):** this deliverable records
> the audit-time state and is preserved as history. Since the audit:
> MED-1 was **resolved by owner decision** (B-1:1 bound accepted,
> ~14:12 Dhaka) and the QuotaEngine fully-configured deadlock was
> **resolved as advisory-only** documented limitation (~14:16);
> QE-1/QE-5/QE-14/QE-16/SA-5 and the 24 UI fixes are applied and
> committed locally; app battery 235/235, WCAG 2.2 AA PASS;
> `proofEvidence` size corrected to 23,520 B; ship gates
> re-evaluated 5 PASS / 3 PARTIAL / 0 OPEN; detector Python tests
> re-run in 8.5.81 (377 detector + 38 monitor, all passing;
> adversarial suite 80/85 with 5 expected-fail findings remaining).
> R-23 remains OPEN and disclosed. Current status:
> `SUBMISSION_README.md` / `docs/archive/SUBMISSION_READINESS.md`. Any
> MED-1/QuotaEngine improvement evaluated in 8.5.81 is pending
> coordinator final integration and is not claimed here.


**Date:** 2026-12-11 (Asia/Dhaka) · **Worktree:** `~/workspace/8577-nemotron-audit/worktree`
**Branch:** `phase-8577-nemotron-audit` · **Base commit:** `314d7b4`
**Evidence location:** `~/workspace/8577-nemotron-audit/s3/logs/` (S3) and
`~/workspace/8577-nemotron-audit/s1/logs/` (S1). This report is the index;
the logs are the evidence. Every number below cites its log.

## 1. Full Foundry suite — BASELINE REPRODUCED EXACTLY

### 1.1 Clean run (S1, pre-edit tree) — the reproduction

- **Command:** `forge test --no-match-test "NetworkSafetyGateRpc"`
  (the exclusion matched no test names; the NetworkSafetyGateRpc suite ran
  its 20 tests in both runs).
- **Log:** `s1/logs/full_suite.log`
- **Result: 1,430 passed / 56 failed / 2 skipped (1,488 total), 101 suites,
  344.30 s, exit 1** (exit 1 is the expected forge exit when tests fail).
- **Failing-set check:** the 56 failing test names were mechanically diffed
  against the 8.5.78 final baseline set — **identical**. The 8.5.78
  `failing_now.txt` snapshot lists 57 names; the extra name
  (`test_QP03_applicationQuotaExceeded`) is a mid-phase snapshot entry — it
  PASSES in both 8.5.77 runs (gas 30,248,259 in both), after the 8.5.78
  coordinator's QP03 rewire. The final 8.5.78 dossier figure is 56.
- **Verdict: BASELINE REPRODUCED EXACTLY. No new failures, no fixed tests,
  no weakened tests.**

### 1.2 S3 run (tree incl. S1's in-progress fix) — explained delta

- **Command:** `RAYON_NUM_THREADS=1 forge test --out s3/out --cache-path s3/cache`
- **Log:** `s3/logs/forge_full_suite_rerun.log`
- **Result: 1,432 passed / 58 failed / 2 skipped (1,492 total), 102 suites,
  274.54 s.**
- **First run (discarded, no result):** `RAYON_NUM_THREADS=1 forge test`
  (default out/cache) died after the git-submodule clone finished, before
  compilation. Cause unknown; log `s3/logs/forge_full_suite.log`. No test
  output was produced; the run was discarded, not reported as a result.
- **Delta analysis:** +4 tests vs the clean run, all from S1's NEW file
  `tests/regression/S1Phase8577QuotaEngine.t.sol` (created 05:45 UTC while
  this run was compiling; S1's run compiled 187 files, this run 188).
  Of the 4: QE-1B and QE-1C PASS; QE-1A ×2 FAIL with
  `panic: arithmetic underflow or overflow (0x11)`. S1 was editing
  `contracts/QuotaEngine.sol` during this run's compilation (mtime 05:45:15
  UTC), so this run measured a **transient intermediate state**, not a
  stable tree. The settled state was re-measured by targeted re-runs (§1.3).
- **Verdict: delta fully explained; no unexplained failures.**

### 1.3 Targeted re-runs (settled tree) — FIX VERIFIED

| Command | Log | Result |
|---|---|---|
| `forge test --match-path "tests/regression/S1Phase8577QuotaEngine.t.sol" -vv` | `s3/logs/forge_qe1a_rerun.log` | **6 passed / 0 failed, exit 0** |
| `forge test --match-path "tests/invariants/QuotaEngineInvariants.t.sol"` | `s3/logs/forge_qe_invariants.log` | **1 test passed, exit 0** — all 4 invariants PASS (`invariant_committedMatchesGhost`, `invariant_spentMatchesGhostAndIsolated`, `invariant_committedWithinCap`, `invariant_monthIndexMonotone`) |
| `forge test --match-path "tests/quota-proof/*"` | `s3/logs/forge_quota_proof.log` | **53 passed / 0 failed, exit 0** (13 adversarial + 13 gas + 27 scenarios) |
| `forge test --match-path "tests/quota-proof/QuotaProofGas.t.sol" -vv` | `s3/logs/forge_qp_gas_vv.log` | **13 passed, exit 0** — `gasleft()` deltas in docs/archive/GAS_BENCHMARK_REPORT.md |

### 1.4 Settled-tree full-suite re-run — COMPLETE

- **Command:** `RAYON_NUM_THREADS=1 forge test --out s3/out --cache-path s3/cache`
- **Log:** `s3/logs/forge_full_suite_settled.log`
- **Result: 1,437 passed / 56 failed / 2 skipped (1,495 total), 102 suites,
  181.60 s, exit 1** (expected given the 56 baseline failures). **This
  settles the arithmetic:** 1,495 = 1,488 + 7 new tests (6 regression + 1
  SA-5), all 7 pass (1,430 + 7 = 1,437). S1's expected 1,436/56/2 (1,494)
  was off by one. The 56 failing test names were mechanically diffed
  against S1's clean-baseline log (`s1/logs/full_suite.log`) — **identical
  sets, 56/56**. No new failures, no fixed tests, no weakened tests.
  **Post-fix baseline: 1,437/56/2 (1,495).**

### 1.5 S1's targeted post-fix suites (S1-reported)

S1 ran targeted suites post-fix: QuotaEngine unit 47, adversarial 16,
invariants 1, integration 7, ScopedAuthorization unit 30, integration 7,
quota-proof 27+13+13 — all 0 failures as reported. Note: S1's report cites
"ScopedAuthorization unit 30" while the file now holds 31 test functions
(30 + the new SA-5 test) and S1's §9 arithmetic (114 tests) does not sum
from the listed suites; S3's own targeted re-runs (§1.3) are the verified
evidence, and the settled full-suite re-run (§1.4) is the authoritative
post-fix count: **1,437/56/2 (1,495)**.

## 2. Node battery — ALL BASELINES REPRODUCED

- **Installs:** `npm ci --prefix sdk` exit 0; `npm ci --prefix app` exit 0.
  Logs: `s3/logs/npm_sdk_install.log`, `s3/logs/npm_app_install.log`.
- **Battery log:** `s3/logs/node_battery.log` (`NODE_BATTERY_DONE=0`).

| Check | Result | Baseline | Verdict |
|---|---|---|---|
| SDK typecheck | exit 0 | exit 0 | ✓ |
| SDK build | exit 0 | exit 0 | ✓ |
| SDK vitest | 155 passed / 155 (13 files) | 155/155 | ✓ |
| SDK typecheck:examples | exit 2, exactly 30 `error TS` | 30 pre-existing | ✓ |
| App typecheck | exit 0 | exit 0 | ✓ |
| App build | exit 0 | exit 0 | ✓ |
| App test:optimizer | 19 passed, 0 failed | 19/19 | ✓ |
| App test:rejections | 7 passed, 0 failed | 7/7 | ✓ |
| App test:intelligence | 49 passed, 0 failed | 49/49 | ✓ |
| App test:evidence | 82 checks passed | 82 | ✓ |
| App test:proof | 75 checks passed | 75 | ✓ |
| **App total** | **232 / 232** | 232/232 | ✓ |

**Finding:** `proofEvidence.test.ts` asserts "live paymaster 24,562 B
(14 B margin)" and passes — but the live chain reads 23,520 B. The test
checks the recorded figure, not the chain. See docs/archive/BUG_FIX_REPORT.md §3.

## 3. Deployment verification (read-only)

- **Method:** `cast` calls against the public Atlantic RPC
  (`https://atlantic.dplabs-internal.com`), block 34,386,267, chainId 688689.
  No transaction, deployment, transfer, or spend was performed. The main-repo
  deployment record was read only.
- **Results:** wallet A 24,613,113,963,075,105 wei (0.024613113963075105 PHRS),
  nonce 46; singleton paymaster `isLive() = true`, EP deposit
  4,999,355,403,000,000,000 wei (5 ether − 644,597 gwei), stake 1 ether /
  86400 s; unit paymaster `isLive() = true`, EP deposit
  1,999,322,943,000,000,000 wei (2 ether − 677,057 gwei), unstaked.
  Codesizes: paymasters 23,520 B ×2; registry 16,937 B; defenders 10,893 B ×2;
  reservations 10,876 B ×2; NFT 7,716 B. All match the 8.5.76 baseline except
  the paymaster size (see §4).
- **Codehash verification:** deployed singleton paymaster bytecode compared
  byte-for-byte against the local build artifact
  (`s3/out/GasPassPaymaster.sol/GasPassPaymaster.json`, solc 0.8.24). Both
  23,520 bytes. 324 bytes differ: 292 in constructor-immutable slots (per
  the artifact's `immutableReferences`), 16 library-link sites (all resolve
  to `0xdbd83852f3f4d5bd674655b4f93d8a638bb014f0`), 32 in the CBOR metadata
  IPFS hash. **The deployed code matches the 314d7b4-tree build exactly
  modulo immutables, library linking, and metadata.**

## 4. New measurement — live paymaster size correction

- Live `eth_getCode` on BOTH paymasters: **23,520 bytes** (direct byte count
  of the returned hex, confirmed by `cast codesize` and by the local
  artifact length). The 24,562 B figure carried in every phase record since
  8.5.54 is NOT reproduced by the chain. The EIP-170 margin is **1,056 B,
  not 14 B**. The 24,562 B figure is retired by this measurement; the records
  (and the UI copy + `proofEvidence.test.ts`) must be corrected.

## 5. Gas benchmarks — REPRODUCED EXACTLY

See docs/archive/GAS_BENCHMARK_REPORT.md. Full op 1,118,202 (reserve 354,810 / validate
226,866 / postOp 536,526); release 76,050; releaseAll(10) 419,036; every
`gasleft()` delta identical to the 8.5.78 baseline. Live UserOp actuals
re-verified from deposit deltas: op2 677,057 gwei, op3 644,597 gwei.

## 6. Contract sizes (local build)

From `s3/out/` artifacts. Paymaster 23,520; lib 22,545; registry 18,461;
defender 11,363; reservation 10,876; stream controller 5,947; NFT 7,716;
TrustRegistry 6,253; **QuotaEngine 23,499** (was 22,872, +627 from S1's
QE-1 fix); **ScopedAuthorization 7,834** (was 7,716, +118 from SA-5). All
under 24,576 B.

## 7. What was NOT run (honest gaps — historical phase record,
superseded by the current-state pointer at the top: Slither has
since been run and triaged 2026-12-12, detector is 404/404)

- **Static analysis:** slither/solhint not installed on this VM; not run.
- **Detector Python tests:** pytest not installed in system Python; the
  detector suite (376–377 tests in prior phases) was NOT re-run by S3.
- **S2's UI re-tests:** not re-run — S2 stopped execution on a fresh
  execution-risk notice; the 8.5.79 battery (typecheck 0, build 0, 232/232,
  22/22 interaction probe, 10-route screenshot probe) stands as recorded,
  and S3 independently re-measured the Node half of it (§2). The rendered
  half (screenshots, interaction probe) was NOT re-run in this phase.
- **Live monitor run:** no new monitor run in this phase (last run 8.5.76,
  HEALTHY). No new live UserOps exist to scan.
- **Nemotron (S3):** unavailable (IncompleteRead + execution-risk notice on
  the API call; step stopped, no retry). **Nemotron (S1): PARTIALLY
  AVAILABLE** — free-tier account, full-file calls fail HTTP 402
  `in_flight_budget_exhausted`; 3 small chunked calls succeeded; 2 findings
  refuted (see docs/archive/SECURITY_REPORT.md §2.11). S2's Nemotron consultation
  succeeded (2 calls, model verified, log `s2/nemotron-log.md`).

## 8. Test integrity statement

No test was weakened, deleted, or modified to obtain passing results in this
phase. The only test files touched are S1's NEW repro file (6 tests), S1's
invariants update (ghost model now uses saturating release subtraction — a
model correction, not a weakening), and S1's +1 test in the
ScopedAuthorization unit file (31 tests, was 30). The 56 baseline failures
are the pre-existing set, inventoried and identical to baseline.

**Reproducibility caveat (S1, verified):** the fresh worktree's
`lib/openzeppelin-contracts` was checked out EMPTY; S1 populated it by
copying the main repo's submodule content at the same commit (`cab19933`,
v4.8.0-1217) and repointing `.git` files. The worktree's nested-submodule
gitlink (`lib/openzeppelin-contracts/modules/lib/erc4626-tests`) is broken,
so plain `git status` fails; `git status/diff --ignore-submodules=all`
works. A future fresh checkout needs `git submodule update --init
--recursive` (which S3's first run performed) or the same copy step.
