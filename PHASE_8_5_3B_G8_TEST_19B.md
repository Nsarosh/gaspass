# Phase 8.5.3-B — G-8 Test 19B: Rebuilt Measurement

> Adopted sergeant report (Sergeant 1) of the Phase 8.5.3-B Independent Accounting Re-Audit. Coordinator synthesis: `PHASE_8_5_3B_ACCOUNTING_REAUDIT.md`. READ-ONLY audit; harness built disposable in `/tmp/853b-measure/` (backup `~/workspace/853b-measure-backup/`); no repo file modified.

# Sergeant 1 — G-8 Test 19B: Rebuilt Measurement (Phase 8.5.3-B)

**Task:** Rebuild the G-8 test-19 harness from repository source and the documented test
specification in `PHASE_8_5_2_G8_MEASUREMENT.md`; independently verify FRAME and OVH;
reproduce or refute the design's binding postOp (612,104 / 624,104) and the 700k floor.
**Status:** DRAFT — measurements complete, all 11 harness tests passing.
**Date:** 2026-12-08. **Author:** Sergeant 1 (coordinator: Phase 8.5.3-B review).
**Repo:** `~/workspace/pharos-gaspass/` — READ-ONLY. No file in the repo was modified
(`git status` clean; no 19B files exist under the repo's `tests/`). All new test files
live only in the disposable copy under `/tmp/853b-measure/`.

## 0. Headline verdicts

| # | Claim under test | Measured | Verdict |
|---|---|---|---|
| 1 | EntryPoint is canonical v0.7.0 | Source byte-identical to upstream tag `v0.7.0`; fixture keccak = pinned codehash | **PASS** |
| 2 | GasProfiles baseline reproduces exactly | validation 263,370; postOp opReverted 590,104; tripwire 565,984; settle-revert 477,488; valid 560,325 — all exact | **PASS** |
| 3 | OVH (design formula) < 28,200 | 696–1,101 across 7 variants | **PASS** |
| 4 | OVH (design formula) ≤ 6,000 (design bound) | max 1,101 | **PASS** |
| 5 | FRAME (true `_postExecution` entry overhead) ≤ 5,000 | **6,545–6,644** on every variant | **FAIL** by 1,545–1,644 |
| 6 | FRAME (inner frame overhead K) ≤ 5,000 | 331 (success) / 4,351 (revert, incl. 4,020 revert event) | **PASS** |
| 7 | Binding postOp = 612,104 / 624,104 (design) | True binding cost 431,206 (frame) + debit → 441,556–465,906 | **REFUTED as a measurement** (overstates by ~158–171k); still valid as a conservative bound |
| 8 | 700k floor clears ≥10% | 33.4–36.9% headroom (frame basis); 10.74–14.22% (delta basis) | **PASS** on both bases |
| 9 | 650k floor clears ≥10% | 28.3–32.1% (frame basis) **PASS**; 3.9–7.6% (delta basis) FAIL | **PASS (frame basis governs)** — reverses the design §2 verdict, which rested on the inflated Method A delta basis |
| 10 | D-7b / C-4 contradiction (500k callGas unconstructible on escrowed policy) | Reproduced: `MaxSpendPerTxExceeded` | **PASS** (reproduced) |
| 11 | PostOp-revert charge reachable in real handleOps | No trigger found; deposit delta 0 | **NOT PROVEN** (consistent with 8.5.2 §B.2) |
| 12 | Validation floor 300k clears ≥10% | True validation frame 256,877; +6,400 escrow check → ~263,277 → 12.24% headroom | **CONDITIONAL PASS** (conditional on test 16B measuring ≤270,000) |
| 13 | First escrow debit ~27–34k (three-counter) / ~22k (single-balance, design) | Three-counter first 27,700–34,700 ✓; single-balance first **10,350–13,100** — design's 22,000 refuted | **PASS** (three-counter); **FAIL** (single-balance 22k) |
| 14 | `W′` / `H_p` (FRAME correction) | `W′` 1,309,000 → **~1,310,600 gas**; `H_p` 0.0405 → **~0.04063 ether** | **RECOMPUTE REQUIRED** (consequence of #5) |
| 15 | B-C14 proven | Not addressed by test 19B | **NOT PROVEN** (unchanged) |
| 16 | G-8-B tests 14B–18B, 20B–22B | Not built (out of Sergeant 1 scope) | **NOT BUILT** |

Two methodological findings change how the design's numbers must be read:

- **(M1) Method A (`gasleft()`-delta on a directly-called `postOp`) overstates the real
  `postOp` cost by ~148k (frame) / ~159k (delta).** The direct call re-pays cold reads that real
  `handleOps` has already warmed inside the same top-level call (Foundry resets the
  warm/cold access list at each top-level call boundary — proven by traces, §7.3), and
  the direct-call frame carries a ~21,100 surcharge (§7.2). The design's binding
  figures (612,104 / 624,104) and its 650k-floor FAIL verdict both rest on the
  inflated Method A basis. On the true frame basis the binding cost is ~442–466k and
  even the 650k floor clears the ≥10% bar.
- **(M2) The 8.5.2 review's "~5,000–5,267 true `_postExecution` entry overhead" is
  understated by ~1,517 gas** because it was computed with the design's penalty
  formula, which over-counts the penalty (the formula is self-referential: it feeds
  the final `actualGas`, which already includes the penalty, back into
  `executionGasUsed`). The frame-direct measurement is 6,545–6,644. The design's
  FRAME = 5,000 was set from the understated figure, so the FRAME ≤ 5,000 criterion
  FAILS on the true measurement and `W′` + every derived constant must be recomputed
  (the change is small: +0.12%).

## 1. Harness location and reproducible command

**Harness:** `/tmp/853b-measure/` — slim disposable copy of the repo (19 MB:
`contracts/`, `tests/`, `lib/`, `scripts/`, `foundry.toml`, `remappings.txt`,
`foundry.lock`; excluded `app/`, `sdk/node_modules`, `out/`, `cache/`).
New files (disposable, `/tmp` copy only — never in the repo):

- `tests/gas/G8Test19B.t.sol` — the 19B harness (11 tests).
  Persistent backup of the source: `~/workspace/853b-measure-backup/G8Test19B.t.sol`.
- `tests/gas/MiniProbe19B.t.sol`, `tests/gas/MiniProbe2B.t.sol`,
  `tests/gas/CallerCostProbe.t.sol` — SSTORE / call-shape / caller-cost probes.

**Persistent run artefacts (because `/tmp` is wiped between turns):**

- `~/workspace/853b-runs-19b-vv.log` — `-vv` run logs (event values, all runs).
- `~/workspace/853b-trace-gp10.txt` — GasProfiles test-10 trace (baseline).
- `~/workspace/853b-trace-19b-base.txt` — Method A baseline trace.
- `~/workspace/853b-trace-variants.txt` — 5 handleOps variants, `-vvvv`.
- `~/workspace/853b-trace-realsplit.txt` — RealSplitProbe full run, `-vvvv`
  (incl. the true-split trace).

**Reproducible command** (Foundry 1.10.1; run from the copy):

```bash
cd /tmp/853b-measure && export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract "^G8Test19B$" -vv
forge test --match-contract "^RealSplitProbe$" --match-test "test_real_split_reverted" -vv
```

**Runner caveats (measured, not assumed):**

- `--match-contract "G8Test19B"` (no anchors) also matches the abstract base
  `G8Test19BBase`, which has no `setUp` (empty rig) and fails 7 tests with
  `EvmError: Revert`. Use the anchored form `^G8Test19B$`.
- `--match-test` with a trailing `$` never matches: forge matches the test name
  with `()` appended, so `test_19b_control_100k$` matches nothing. Use no `$`.
- In `G8Test19BBaseline`, `test_19b_control_uncapped_2M` fails (2M > maxGasPerTx
  500k) and the 500k primary/secondary fail (500k > maxCallGasLimit 300k) —
  expected: those variants only run on the extended rig.
- `CallerCostProbe` inherits `G8Test19BBaseline`, so it also runs the inherited
  baseline tests (expected failures against its rig — isolate with `--match-test`).

**Result (re-run 2026-12-08, this session):** 11 passed, 0 failed for `^G8Test19B$`;
`test_real_split_reverted` PASS. Full list (§5.1).

## 2. Compiler / optimizer / environment configuration

Verified in the repo's `foundry.toml` (not taken on trust):

| Setting | Value | Source |
|---|---|---|
| solc | 0.8.24 | `foundry.toml` (`solc = "0.8.24"`) |
| optimizer | enabled, 200 runs | `foundry.toml` (`optimizer = true`, `optimizer_runs = 200`) |
| evm_version | Cancun | `foundry.toml` (`evm_version = "cancun"`; bumped from Paris in Phase 3 because OZ v5.7 ERC-1155 needs MCOPY — see the file's own DEVIATION comment) |
| src / test / script | `contracts/` / `tests/` / `scripts/` | `foundry.toml` |
| libs | `lib/` | `foundry.toml` |
| Foundry | 1.10.1 (commit `7c15a1dd`, build 2026-11-26) | `forge --version` |
| Fee | 1 gwei (`maxFeePerGas` = `maxPriorityFeePerGas` = 1,000,000,000) | Harness constants; `block.basefee` = 0 in the Foundry default environment, so `getUserOpGasPrice` = 1 gwei and `actualGasCost` (wei) / 1e9 = `actualGas` (gas) exactly |
| Chain | local Foundry EVM only (no RPC, no fork, no broadcast) | Harness runs entirely in-process |

**Harness constants** (`G8Test19B.t.sol` lines 189–191 and rig builders):

- `WORST = 1_170_000 gwei` (GasProfiles test-10 rig reservation).
- `PM_VERIFICATION = 300_000`; `PM_POSTOP = 650_000` (the **code** floor
  `POST_OP_GAS_FLOOR`, not the design's 700k — the 700k variant is run explicitly
  as `test_19b_control_100k_pm700k`).
- Extended rig (default for `G8Test19B`): wide caps 3,000,000 / 2,500,000 /
  500,000 / 500,000, `maxSpendPerTx` = 1 ether, 2 targets / 3 selectors
  (incl. `RevertTarget`).
- Baseline rig (`G8Test19BBaseline`): GasProfiles-exact rig — default caps
  500k / 300k / 150k / 50k, `maxSpendPerTx` = 1 ether, 1 target / 2 selectors.
- Stream: 0.001 ether/s, warp +10 s, checkpoint → 0.01 ether accrued (standard
  rig); low-rate rig (`RealSplitProbe`): 0.0001 ether/s, warp +5 s → 0.0005
  ether accrued.
- Reservation: `WORST` (1,170,000 gwei) unless stated otherwise.
- Warp base: 1,700,000,000.

## 3. EntryPoint source provenance

| Item | Value |
|---|---|
| Implementation | eth-infinitism `account-abstraction` **v0.7.0**, `contracts/core/EntryPoint.sol` |
| Vendored copy | `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` |
| Vendored source sha256 | `ddad73961da5bad85f0656d9c8e6e729d36a02854198765d335fb59205a55b9e` — **byte-identical to upstream tag `v0.7.0`** (fetched from `raw.githubusercontent.com`; pragma `^0.8.23`). GitHub API was rate-limited; the raw fetch succeeded. |
| Runtime fixture | `tests/fixtures/entrypoint-v07-runtime.hex` (16,035 bytes) |
| Fixture keccak-256 | `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58` — verified with `cast keccak` on the raw bytes; **equals the pinned codehash** in the repo's own tests (`tests/integration/EntryPointInclusion.t.sol:83`, `tests/regression/PolicyAllowlist.t.sol:45`, `tests/security/NetworkSafetyGate.t.sol:30`) |
| Fixture vs npm v0.7.0 artifact | Byte-identical `deployedBytecode` except the 20-byte `_senderCreator` immutable at offset 3374 (fixture: `0xefc2c1444ebcc4db75e7613d20c6a62ff67a167c1`; artifact: zeros). Metadata tail shows solc 0.8.23. |
| Etch address | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (canonical v0.7.0 address; etched from the fixture exactly as the 8.5.2 review did) |

**EntryPoint v0.7.0 behaviour relied on (all verified in the vendored source):**

- `INNER_GAS_OVERHEAD = 10000` (line 39); `PENALTY_PERCENT = 10` (line 46).
- `_executeUserOp` (line 76) calls `this.innerHandleOp` via raw assembly `call(gas(), …)`.
- `innerHandleOp` (line 314); 63/64 gas check (line 330).
- `_validatePrepayment` (line 616); **`preOpGas = preGas - gasleft() + userOp.preVerificationGas`** (line 672) — preOpGas **includes** the 20,000 preVerificationGas.
- `_postExecution` (lines 685–748); `try postOp` (lines 704–712); `PostOpReverted` is a **revert** (line 711), not an event — no postOp retry (canonical v0.7).
- Penalty (lines 720–728): `executionGasLimit = callGasLimit + paymasterPostOpGasLimit`;
  `executionGasUsed = actualGas - opInfo.preOpGas`; `unusedGasPenalty = unusedGas * 10 / 100`;
  `actualGas += unusedGasPenalty`.
- `actualGas += preGas - gasleft()` (line 716) — the gas consumed by `_postExecution`
  itself (up to the penalty point) is added to `actualGas` **before** the penalty is
  computed (this is what makes the design's penalty formula self-referential — §7.4).

## 4. Transaction sequence (per handleOps variant)

1. **Etch** the canonical EntryPoint v0.7.0 runtime at
   `0x0000000071727De22E5E9d8BAf0edAc6f37da032` from
   `tests/fixtures/entrypoint-v07-runtime.hex` (`vm.etch`, as in
   `tests/integration/EntryPointInclusion.t.sol`).
2. **Deploy the system** (same order as GasProfiles): `GasPassNFT`, `GasPassRegistry`,
   `GasStreamController`, `SponsorshipReservation`, `SelfDefendingController`,
   `GasPassPaymaster`, `Mock4337Account2` (account), `MockTarget` (`foo`/`bar`),
   `RevertTarget` (`boom`).
3. **Fund / stake:** paymaster deposits 10 ether into the EntryPoint (`depositTo`);
   account funded; NFT minted to the account (entitlement token 1).
4. **Policy / stream / reservation:** policy created (extended-rig caps or
   GasProfiles-exact caps); stream created (0.001 ether/s, or 0.0001 for the
   low-rate rig); `vm.warp(+10 s)` (or +5 s) + `checkpointStream` → accrued
   0.01 ether (or 0.0005); `reserve()` for the op hash with amount `WORST`.
5. **Build the op** (`_buildOp`): `verificationGasLimit` 100,000;
   `callGasLimit` per variant (100,000 / 500,000 / 2,000,000);
   `pmVerificationGasLimit` 300,000; `pmPostOpGasLimit` 650,000 (or 700,000);
   `preVerificationGas` 20,000; fee 1 gwei; `paymasterAndData` = paymaster +
   validUntil/validAfter + context (policy id, user, userOpHash, stream id,
   reservation hash).
6. **`handleOps` with `vm.recordLogs()`**; parse `UserOperationEvent`
   (`actualGasCost`, `actualGas`) and `SpendSettled` (`actualGasCost` = preCost,
   `streamPortion`, `basePortion`, `postOpGasReserveCost`); assert
   `actualGasCost == deposit delta` (paymaster deposit before/after via
   `getDeposit()`). All variants assert this — all PASS.
7. **Trace** with `-vvvv` for the frame decomposition (§6).

Definitions used throughout (fee = 1 gwei, so gas units = wei / 1e9):

- `A` = `UserOperationEvent.actualGasCost` (gas units) = deposit delta.
- `S` = settled cost = `preCost + postOpGasReserveCost` = `streamPortion + basePortion`.
- `preCost` = `SpendSettled.actualGasCost` = the gas used before the `postOp` try
  (preOpGas + callUsed + inner overhead K).
- `δ = (A − S) / 1 gwei` (negative: the prefund reserve exceeds the actual cost).
- `callUsed` = the account `execute`/`executeBatch` trace frame.
- `postOpUsed` = the `postOp` try trace frame.
- `K` = inner frame overhead = `preCost − preOpGas − callUsed`.
- `F` = `_postExecution` entry overhead (excl. the try) =
  `innerHandleOp frame − K − callUsed − postOpUsed`.

## 5. Raw gas numbers — all runs

### 5.1 Harness test results (re-run 2026-12-08)

`forge test --match-contract "^G8Test19B$"` — **11 passed, 0 failed**:

| Test (`G8Test19B.t.sol`) | Result | Test fn gas |
|---|---|---|
| `test_19b_control_100k` (L491) | PASS | — (see note) |
| `test_19b_control_100k_pm700k` (L544) | PASS | 1,242,521 |
| `test_19b_control_batch_100k` (L508) | PASS | 1,257,577 |
| `test_19b_control_uncapped_2M` (L526) | PASS | 1,242,476 |
| `test_19b_primary_revert_500k` (L457) | PASS | 1,256,041 |
| `test_19b_secondary_success_500k` (L475) | PASS | 1,258,153 |
| `test_19b_debit_probe` (L593) | PASS | 1,021,643 |
| `test_19b_d7b_cap` (L643) | PASS | 21,661,361 |
| `test_19b_postop_revert_charge` (L689) | PASS | 770,008 |
| `test_19b_direct_polluted` | PASS | 21,464,634 |
| `test_19b_artifact_calibration` | PASS | — |

`forge test --match-contract "^RealSplitProbe$" --match-test "test_real_split_reverted"`
(`CallerCostProbe.t.sol:78`) — **PASS** (test fn gas 1,349,082).

Note: `test_19b_d7b_cap` and `test_19b_direct_polluted` deploy a fresh rig inside
the test (hence ~21.6M gas) — that is deployment gas, not per-op gas.

### 5.2 Baseline reproduction — exact (GasProfiles Phase 84 rig)

Ran the repo's own `GasProfilesPhase84Test` in the copy. Method A `gasleft()` deltas:

| Quantity | Measured here | 8.5.2 review | Match |
|---|---|---|---|
| validation (`test_19b_baseline_validation`) | 263,370 | 263,370 | exact |
| postOp opReverted, res WORST (test 10, L255) | 590,104 | 590,104 | exact |
| tripwire (test 11, L288) | 565,984 | 565,984 | exact |
| settle-revert (test 12, L326) | 477,488 | 477,488 | exact |
| valid path (test 9, L226) | 560,325 | 560,325 | exact |

Trace frames on the same rig: `validatePaymasterUserOp` [256,877] (identical in the
GasProfiles trace and mine); `postOp` opReverted [579,479] (GasProfiles) vs
[579,467] (mine) — differ by 12 (the reservation amount: 0.0016 ether vs WORST
0.00117 ether; immaterial to gas).

### 5.3 Event-derived numbers — handleOps variants (extended rig)

All `A == depositDelta` asserted and PASS. `S = preCost + reserve`.

| Variant | A | S | preCost | δ | stream | base | reserve |
|---|---|---|---|---|---|---|---|
| control 100k (single `foo`) | 725,345 | 994,431 | 344,431 | −269,086 | 994,431 | 0 | 650,000 |
| control 100k pm700k | 730,345 | 1,044,431 | 344,431 | −314,086 | 1,044,431 | 0 | 700,000 |
| control batch 100k (`foo`+`bar`) | 733,167 | 1,002,651 | 352,651 | −269,484 | 1,002,651 | 0 | 650,000 |
| control uncapped 2M | 915,345 | 994,431 | 344,431 | −79,086 | 994,431 | 0 | 650,000 |
| primary revert 500k (single `boom`) | 775,052 | 975,393 | 325,393 | −200,341 | 975,393 | 0 | 650,000 |
| secondary success 500k (batch) | 773,167 | 1,002,651 | 352,651 | −229,484 | 1,002,651 | 0 | 650,000 |
| **real split reverted** (batch `foo`+`boom`, low-rate rig) | **818,283** | 1,007,715 | 357,715 | −189,432 | 500,000 | **507,715** | 650,000 |

Rig note: my control numbers differ from the 8.5.2 review's 100k control
(A=712,910, S=977,416, preCost=327,416, δ=−264,506) because my account executes
`foo()` (SSTORE + event, callUsed 27,418) where theirs executed an empty `noop()`
(callUsed 3,498). Rig difference, documented — the OVH identity is unaffected (§8).

### 5.4 Trace frames — handleOps variants

| Variant | handleOps | validateUserOp | validatePaymasterUserOp | innerHandleOp | preOpGas | execute | postOp try |
|---|---|---|---|---|---|---|---|
| control 100k | 760,938 † | 390 | 256,750 | 376,047 † | 316,682 | 27,418 | 341,729 |
| control 100k pm700k | 760,938 | 390 | 256,750 | 376,047 | 316,682 | 27,418 | 341,729 |
| control batch 100k | 771,227 | 390 | 260,756 | 380,117 | 320,907 | 31,413 | 341,729 |
| control uncapped 2M | 760,938 | 390 | 256,750 | 376,047 | 316,682 | 27,418 | 341,729 |
| primary revert 500k | 771,631 | 390 | 257,278 | 386,224 | 317,210 | 3,832 | 371,496 |
| secondary success 500k | 771,227 | 390 | 260,756 | 380,117 | 320,907 | 31,413 | 341,729 |
| **real split reverted** | 865,580 | 390 | 261,100 | 474,300 | 321,233 | 32,130 | **431,206** |

† Control 100k (extended rig) was excluded from the variants trace by the
`--match-test …$` anchor quirk (§1); its event values are from the `-vv` log.
Its frame values are inferred as identical to pm700k/uncapped (same preOpGas,
same execute, same postOp — both traced at 376,047 / 341,729). The low-rate-rig
control 100k (traced in `853b-trace-realsplit.txt`) shows innerHandleOp [435,757]
and postOp [401,439] — the split path, not the stream-only path.

**Derived per variant** (`K = preCost − preOpGas − callUsed`;
`F = innerHandleOp − K − callUsed − postOpTry`):

| Variant | K | F | callSlack | postOpSlack |
|---|---|---|---|---|
| control 100k | 331 | 6,569 | 72,582 | 308,271 |
| control 100k pm700k | 331 | 6,569 | 72,582 | 358,271 |
| control batch 100k | 331 | 6,644 | 68,587 | 308,271 |
| control uncapped 2M | 331 | 6,569 | 1,972,582 | 308,271 |
| primary revert 500k | 4,351 | 6,545 | 496,168 | 278,504 |
| secondary success 500k | 331 | 6,644 | 468,587 | 308,271 |
| real split reverted | 4,352 | 6,612 | 67,870 | 218,794 |

Notes:

- `K = 331` on every success path (the `innerHandleOp` pre-execution overhead:
  63/64 check + `Exec.call` dispatch). On revert paths `K = 4,351/4,352` =
  331 + 4,020 — the `UserOperationRevertReason` event (~4,020 gas).
- `preOpGas` varies with the call shape: 316,682 (single), 320,907 (batch,
  +4,225 — the allowlist check iterates 2 calls), 317,210 (revert single, +528 —
  the `boom` target is the 2nd allowlisted target, +1 iteration).
- The `postOp` try is **341,729 on every stream-only variant** (success or
  batch or 2M — the try cost does not depend on `callGasLimit` or `pmPostOpGasLimit`);
  371,496 on the stream-only revert path (+29,767 — the failure feed, cold bucket);
  **431,206 on the split + revert path** (+59,710 vs stream-only revert — the base
  record); 401,439 on the split + success path (low-rate rig, traced).
- The reservation amount does not move the frame (res WORST vs 0.0016 ether:
  frames differ by 12). The 8.5.2 doc's "reservation 0.0016 ether" vs
  GasProfiles' WORST 0.00117 ether is immaterial to gas.

### 5.5 Real split through handleOps — the binding path, confirmed live

Low-rate rig (stream 0.0001 ether/s, warp +5 s → accrued 0.0005 ether),
batch [`foo`, `boom`] → opReverted. `test_real_split_reverted` PASS:

- `streamPortion` = 0.0005 ether (the full accrued — stream drained),
  `basePortion` = 0.000507715 ether — **a true split in real handleOps**.
- A = 818,283; `actualGas` = 818,283; preCost = 357,715; S = 1,007,715;
  δ = −189,432; depositDelta = A.
- `postOp` try frame **[431,206]** (mode 1, opReverted, first failure in bucket).
  Split + success try frame [401,439] (low-rate rig, same stream).
- Sub-tree of the 431,206 try frame (full decomposition, §7.1).

### 5.6 Debit probe (escrow ledger shapes) — direct-call, frame + delta

`DebitProbe`: three-counter shape (`escrowFunded`/`escrowSpent`/`escrowWithdrawn`)
vs single-balance shape (`escrowBalance`), warm-counters helper, with/without event.
Raw `gasleft()`-delta and trace frame:

| Probe | Delta | Frame |
|---|---|---|
| debit3 first, event | 58,760 | [55,839] |
| debit3 second, event | 41,660 | [38,739] |
| debit3 first, no event | 56,879 | [53,958] |
| debit1 first, event | 37,120 | [34,199] |
| debit1 second, event | 37,120 | [34,199] |
| debit1 first, no event | 35,283 | — |

- First−second debit3 difference is exactly 17,100 in both delta and frame
  (= 20,000 − 2,900 SSTORE).
- Event costs ~1,837–1,881.
- **debit1 first == second exactly: the single-balance first debit has NO 0→X
  SSTORE** — `fund()` sets the balance non-zero before any debit, so the debit is
  always a non-zero→non-zero update (2,900). This **refutes** the 8.5.2 analytic
  single-balance figure of ~22,000 (which assumed a 0→X 20,000 SSTORE) and the
  design's +22,000 (B-L1 central).
- Corrected debit ranges (analytic / frame-based with the −21,100 surcharge
  correction of §7.2; the frame-based value is the conservative upper end):
  - Three-counter first: ~27,700 / ~34,700 (range 27,700–34,700)
  - Three-counter second: ~10,600 / ~17,600
  - Single-balance first: ~10,350 / ~13,100 (range 10,350–13,100)
  - Single-balance second: same as first (~10,350–13,100)
- The design's central 612,104 (= 590,104 + 22,000) matches **neither** ledger
  shape; its upper 624,104 matches the three-counter upper (within ~700) — but
  only because the 590,104 baseline is itself inflated (§7.3).

### 5.7 SSTORE / call-shape calibration (direct-call probes)

Reproduced twice (`MiniProbe19B`, `MiniProbe2B`):

- Bare `noop()` external call: delta 524, frame [141]. **The 8.5.2 "~21k artifact"
  does NOT reproduce for a bare noop.**
- `setX` 0→1: delta 46,416, frame [43,513]; 1→2: delta 26,816, frame [26,413] —
  the 1→2 delta matches the 8.5.2 review exactly (26,816).
- Call to EOA (no code): delta 23,767, frame [21,000].
- `noop` frame [119] (delta 502); `doNothing(uint)` frame [297] (delta 3,198);
  `touch()` SLOAD-only frame [2,344] (delta 5,231); `set(1)` frame [43,535];
  `set(2)` frame [26,435]; `setTwo` (2 SSTOREs) frame [26,622] — only 187 more
  than `set(2)`.
- Preset `set(2)` (orig=1, curr=1, new=2): delta 31,404, frame [26,413]; fresh
  `set(1)`: delta 48,504, frame [43,513]; fresh `set(2)` dirty: delta 26,895,
  frame [26,413]; `set(1)` again (current==new): delta 24,095, frame [23,613].

Finding (§7.2): every SSTORE-containing frame called directly by the test
contract carries a ~21,000–21,200 surcharge (consistent fit:
frame ≈ 21,100 + SSTORE case price + 2,100 cold slot + ~300 dispatch; the
surcharge also applies to calls to empty accounts, frame [21,000]). The surcharge
does **not** apply to EntryPoint-internal frames (the 8.5.2 OVH identity closes
to within 1 gas on internal frames; handleOps try frames are self-consistent).
Per-frame-original SSTORE pricing (first dirty write in a frame costs 2,900, not
EIP-2200's 100) affects second-debit pricing only, not the first-debit worst case.

### 5.8 Caller-cost probe (Method A noise)

- (a) Direct `postOp` opReverted delta: 585,522 (frame 579,467 → caller 6,055).
- (b) Helper `postOp` opReverted delta: 370,993 — **stream-only** path (shape (a)
  had already spent the stream; +1 s warp accrued only 0.001 ether, so
  basePortion = 0), not comparable to (a).
- (c) Direct `postOp` opSucceeded delta: 358,348 — stream-only.
- (b)−(c) = 12,645 = warm failure-feed cost. Cold failure feed ≈ 29,745
  (Method A valid [549,688] vs opReverted [579,467] differ by 29,779;
  warm/cold difference 17,100 = 20,000−2,900 bucket SSTORE).

### 5.9 Baseline exactness — Method A deltas carry caller-side noise

My setUp-deployed exact-rig baselines do NOT reproduce the Method A deltas
exactly: validate 263,707 vs 263,370 (+337); postOp opReverted (res 0.0016)
583,365 vs 590,104 (−6,739); valid 553,585 vs 560,325 (−6,740); tripwire
563,745 vs 565,984 (−2,239); settle-revert 475,248 vs 477,488 (−2,240).
(Earlier in-test-deployed rig was worse: validate −2,277, postOp −6,727 —
warm-slot sequencing.)

**Explanation, proven by traces:** the trace FRAMES are identical (validate
[256,877] both; postOp [579,467] vs [579,479]). The difference is entirely
caller-side cost of the test contract's CALL (CALL opcode + memory):
GasProfiles' postOp caller cost 10,625; mine 3,898–6,055 (varies by test
function / memory layout). **Conclusion: `gasleft()`-delta Method A numbers
carry caller-side noise of ~±4–11k gas; trace frame gas is the stable ground
truth (±12 gas).** True validation cost = frame 256,877 (not 263,370); true
binding postOp (split) = frame ~579,467 Method A / 431,206 real handleOps (§7.3).
The 8.5.2/8.5.3 delta-basis figures are conservative upper bounds, not true costs.

## 6. OVH — design formula (measured)

**Method.** Design formula (8.5.2 review §4, reproduced exactly):
`OVH = δ − 0.1 × callSlack + 0.9 × postOpSlack`, where
`callSlack = callGasLimit − callUsed` (callUsed = account execute frame) and
`postOpSlack = pmPostOpGasLimit − postOpUsed` (postOpUsed = postOp try frame).
All inputs are directly measured (§5.3, §5.4). No penalty formula is involved.

| Variant | δ | callSlack | postOpSlack | OVH |
|---|---|---|---|---|
| control 100k | −269,086 | 72,582 | 308,271 | **1,100** |
| control 100k pm700k | −314,086 | 72,582 | 358,271 | **1,100** |
| control batch 100k | −269,484 | 68,587 | 308,271 | **1,101** |
| control uncapped 2M | −79,086 | 1,972,582 | 308,271 | **1,100** |
| primary revert 500k | −200,341 | 496,168 | 278,504 | **696** |
| secondary success 500k | −229,484 | 468,587 | 308,271 | **1,101** |
| real split reverted | −189,432 | 67,870 | 218,794 | **696** |

**Result: OVH = 696–1,101 across all 7 variants** — success paths ≈ 1,100–1,101,
revert paths ≈ 696. The 8.5.2 review's range (700–1,100) is reproduced almost
exactly (the revert path at 696 sits 4 below their 700 floor — a rig difference:
their revert target differed; immaterial).

**Invariance checks (all pass):**

- pm700k vs pm650k: OVH identical (1,100) — the +50,000 pmPostOp is exactly
  offset by δ (−45,000) and the slack term (+45,000). ✓
- 2M vs 100k callGas: OVH identical (1,100) — the +1,900,000 callSlack is
  exactly offset by δ (+190,000 = 1,900,000/10, the penalty effect). ✓
- Batch vs single: OVH identical (1,101 vs 1,100) despite different callUsed
  and preOpGas. ✓
- Split vs stream-only: OVH 696 (split + revert) vs 696 (stream-only revert) —
  the +59,710 postOp cost is exactly offset by the δ/slack terms. ✓

**Verdicts:**

- OVH < 28,200 (the binding constraint from the 8.5.2 review): **PASS** with
  ~27,100 gas of headroom (max measured 1,101).
- OVH ≤ 6,000 (design's provisional bound, test-19B criterion): **PASS** with
  ~4,900 gas of headroom.

## 7. Method notes — why the frame basis governs

### 7.1 PostOp sub-tree decomposition (ground truth for the binding path)

**Real-split try frame [431,206]** (`test_real_split_reverted`, mode 1):

| Sub-call | Frame |
|---|---|
| `GasStreamController::isStreamCancelled` | 2,073 |
| `GasStreamController::accruedQuota` | 2,130 |
| `GasStreamController::spendFromStream` | 32,621 |
| `GasPassRegistry::recordSpend` (base, non-zero) | 139,812 |
| `GasPassRegistry::recordStreamDailySpend` | 8,262 |
| `SponsorshipReservation::hasReservation` | 577 |
| `SponsorshipReservation::settle` | 68,195 |
| `SelfDefendingController::recordSpend` | 54,134 |
| `SelfDefendingController::recordAttempt` | 42,068 |
| `SelfDefendingController::recordFailure` | 29,284 |
| `GasPassRegistry::isPolicyActiveStored` | 814 |
| `GasPassRegistry::getAuthorization` | 924 |
| `GasPassRegistry::checkEntitlement` | 8,134 |
| **Subtotal** | **389,028** |
| postOp's own frame overhead (dispatch, context decode, `SpendSettled` event, CALL costs) | 42,178 |
| **Total** | **431,206** |

**Stream-only try frame [341,729]** (pm700k control, mode 0) — same structure
except `recordSpend` is **[60,212] with amount 0** (basePortion = 0) and
`recordStreamDailySpend` is [28,162]; no `recordFailure`. Subtotal 300,044;
postOp's own overhead 41,685. **The base record with a non-zero amount costs
139,812 vs 60,212 with amount 0 (+79,600)** — that is the split-path premium
inside the postOp (the remaining +59,710 vs the stream-only revert path is net
of the failure-feed difference).

**Method A postOp frame [579,467]** (opReverted, actual = 0.05 ether, direct call):
`isStreamCancelled` [26,073] (vs [2,073] in handleOps — **+24,000**);
`accruedQuota` [2,130] (same); `spendFromStream` [34,621] (+2,000);
`recordSpend` [189,330] (vs [139,812] — **+49,518**);
`recordStreamDailySpend` [7,780] (−482); `hasReservation` [2,577] (+2,000);
`settle` [84,492] (vs [68,195] — **+16,297**); defender `recordSpend` [56,134]
(+2,000); defender `recordAttempt` [41,086] (−982); defender `recordFailure`
[29,284] (same). Listed subtotal 473,507; frame − subtotal ≈ 96,000 (postOp's
own overhead, incl. the ~21,100 direct-call surcharge of §7.2 and cold re-reads).

### 7.2 The ~21,100 direct-call surcharge

Every SSTORE-containing frame called **directly by the test contract** carries a
~21,000–21,200 surcharge (fits in §5.7: frame ≈ 21,100 + SSTORE case price +
2,100 cold slot + ~300 dispatch; it also applies to calls to empty accounts,
frame [21,000]). It does **not** apply to EntryPoint-internal frames (the 8.5.2
OVH identity closes to within 1 gas on internal frames; handleOps try frames are
self-consistent across variants). The surcharge is therefore subtracted (−21,100)
when a direct-call frame is used to price a cost that will be paid inside
`handleOps` — this is the correction applied to the debit-probe ranges in §5.6.
The mechanism of the surcharge (a Foundry/REVM frame-accounting artefact of
direct top-level calls) is not fully identified; the correction is empirical and
validated by independent fits (~21,100 ± 100 across six probe shapes).

### 7.3 The access-list reset — why Method A overstates the real postOp by ~148k

`isStreamCancelled` costs **[26,073] on its first call in a transaction** (cold,
~11 slots) and **[2,073] on subsequent calls** (warm). In real `handleOps`,
validation calls it first (cold, 26,073) and the `postOp` then reads the same
slots warm (2,073). In Method A, the direct `validatePaymasterUserOp` call reads
it cold (26,073) **and the direct `postOp` call reads it cold again (26,073)** —
the warm/cold access list **resets at each top-level call boundary in Foundry**.
The same pattern holds for `recordSpend` (+49,518), `settle` (+16,297),
`hasReservation` / `spendFromStream` / defender `recordSpend` (+2,000 each).

Consequence: **Method A (direct-call) postOp figures are inflated by ~148k (frame)
to ~159k (delta)** (579,467 frame vs 431,206 real try frame = 148,261; 590,104
delta vs 431,206 = 158,898) —
~127k of cold re-reads plus the ~21k surcharge. Method A numbers are
**conservative upper bounds, not true costs**. Any conclusion that rests on the
Method A basis (the design's 612,104/624,104 binding figures; the 650k-floor FAIL)
must be re-evaluated on the frame basis (§9).

### 7.4 The penalty identity does not close from frames alone — open anomaly (G)

The EntryPoint's penalty (`EntryPoint.sol:720–728`) is computed from
`executionGasUsed = actualGas − preOpGas`, where `actualGas` at the penalty point
already includes the `_postExecution` gas consumed so far (`actualGas += preGas -
gasleft()`, line 716). The design's penalty formula feeds the **final** `actualGas`
(which already includes the penalty) back into `executionGasUsed`, over-counting
the penalty by ~1,517 gas on the control (and understating the entry overhead by
the same amount — this is why the 8.5.2 review's "~5,000–5,267" is ~1,517 below
the frame-direct F ≈ 6,569, §8).

Going further: combining the A-identity (`A = preCost + T + F + penalty`, all
directly measured) with the penalty formula implies `executionGasUsed ≈ 423,840`
for the control, while the frame decomposition gives
`K + callUsed + postOpTry + (Y0+Y1) ≈ 369,478 + ~500 ≈ 369,978`. The gap is
**≈ 54,000 gas, constant across all 7 variants** (`U − (K+C+T)` = 54,141–55,097;
of this, (Y0+Y1) — the `_postExecution` preamble/epilogue — is a few hundred gas
by code inspection, leaving an unaccounted constant **G ≈ 54,000 ± 500**).

G is **NOT PROVEN** — it is not attributable to any measured frame (candidates:
tracer frame-attribution for the assembly `call` to `innerHandleOp` in
`_executeUserOp` (line ~108), or an unmeasured EntryPoint-side gas component in
`executionGasUsed`). **It does not affect any verdict in this draft**: OVH,
FRAME, the binding path and the floor are all direct frame/event measurements
that do not use the penalty formula. It is recorded here so the coordinator does
not treat the penalty's absolute level as independently reproduced, and so the
8.5.2 review's penalty-derived entry figure is not mistaken for a frame
measurement.

## 8. FRAME — measured values and verdict

**Method.** `F` = the `_postExecution` entry overhead **excluding** the `postOp`
try = `innerHandleOp frame − K − callUsed − postOpTry`. All four inputs are
directly measured trace frames (§5.4). (Equivalently, `F = A − preCost − T −
penalty_true`, where `penalty_true` is recovered from the A-identity with the
frame-derived F — the two routes agree exactly by construction; the design's
penalty formula must NOT be used here, §7.4.)

| Variant | innerHandleOp | K | callUsed | postOpTry | **F** |
|---|---|---|---|---|---|
| control 100k | 376,047 | 331 | 27,418 | 341,729 | **6,569** |
| control 100k pm700k | 376,047 | 331 | 27,418 | 341,729 | **6,569** |
| control batch 100k | 380,117 | 331 | 31,413 | 341,729 | **6,644** |
| control uncapped 2M | 376,047 | 331 | 27,418 | 341,729 | **6,569** |
| primary revert 500k | 386,224 | 4,351 | 3,832 | 371,496 | **6,545** |
| secondary success 500k | 380,117 | 331 | 31,413 | 341,729 | **6,644** |
| real split reverted | 474,300 | 4,352 | 32,130 | 431,206 | **6,612** |

**Result: F = 6,545–6,644 (central ~6,600) on every variant.** The spread (±50) is
dispatch variation (batch/revert paths cost ~75 more in the `_postExecution`
preamble); the value is invariant to `callGasLimit`, `pmPostOpGasLimit`, and the
split/stream-only path.

**Relation to the 8.5.2 review's "~5,000–5,267":** that figure is
`A − preCost − T − penalty_mine` (the design's penalty formula). For my control
that computation gives 5,052 — inside their range. The frame-direct value is
6,569; the 1,517 difference is exactly the penalty-formula over-count (§7.4).
The two figures are the **same quantity** measured two ways; the frame-direct
value is the ground truth (no formula involved). The design's FRAME = 5,000 was
set from the understated figure.

**Verdict under each plausible mapping** (the design's test-19B criterion —
"FRAME ≤ 5,000; OVH ≤ 6,000" — does not state which measured quantity maps to
which bound, so all three are evaluated):

| Mapping | Measured | vs FRAME ≤ 5,000 | vs OVH ≤ 6,000 |
|---|---|---|---|
| (i) FRAME = design-formula OVH (§6) | 696–1,101 | PASS | PASS |
| (ii) FRAME = true `_postExecution` entry overhead F (this section) | **6,545–6,644** | **FAIL by 1,545–1,644** | FAIL by 545–644 (category error — F is not OVH) |
| (iii) FRAME = inner frame overhead K | 331 / 4,351 | PASS | PASS |

**Adopted mapping:** (ii) — the 8.5.2 review defines FRAME as the "true
`_postExecution` entry overhead", the design's `W′` "includes FRAME = 5,000"
(`PHASE_8_5_3_OPTION_B_DESIGN.md:124`), and Theorem B-1 is "conditional on G-8-B
test 19B measuring FRAME ≤ 5,000" (`OPTION_B_DESIGN.md:105`). Under the design's
own mapping, **FRAME FAILS the ≤ 5,000 bound by 1,545–1,644 gas on every variant**,
and the criterion's consequence applies: **`W′` and every derived constant must be
recomputed** (§11). The failure is small in magnitude (+0.12% on `W′`) but it is
a binary criterion and it fails.

## 9. Binding path and floor verdict

### 9.1 The binding path

The binding `postOp` is the **split + opReverted** path (stream drained, base
record required, first failure in the bucket — cold):

| Basis | Binding postOp | Source |
|---|---|---|
| Real handleOps try frame (current paymaster, no escrow ledger) | **431,206** | §5.5, trace `853b-trace-realsplit.txt` |
| + single-balance first debit (corrected probe, §5.6) | 441,556–444,306 | 431,206 + 10,350–13,100 |
| + three-counter first debit (corrected probe, §5.6) | 458,906–465,906 | 431,206 + 27,700–34,700 |
| Method A delta (for comparison — inflated, §7.3) | 590,104 | §5.2 |
| Method A frame (for comparison — inflated, §7.3) | 579,467 | §5.2 |
| Design's claim (612,104 / 624,104) | 590,104 + 22,000 / +34,000 | `PHASE_8_5_3_GAS_ANALYSIS.md` §1 |

**Refutation of the design's binding figures as measurements:** the design's
612,104 / 624,104 = 590,104 (Method A delta) + 22,000 / 34,000 (debit). The
590,104 baseline is inflated by ~159k (§7.3) and the +22,000 single-balance
debit is refuted (§5.6 — measured 10,350–13,100). The true binding cost is
**441,556–465,906** (frame basis, with the future escrow debit). The design's
figures remain valid **as conservative upper bounds** (they exceed the true cost
by ~158–171k), but they are not measurements of the binding path.

Caveats on the binding figure:

- The probe debit values are **cold (direct-call) measurements** — a
  conservative upper bound for the in-`postOp` increment, because validation
  warms the escrow slots in real `handleOps` (saving ~2,000 per slot validation
  touches: ~2,000 for single-balance, ~6,000 for three-counter). The true
  in-`postOp` binding cost is therefore likely ~2–6k **below** the ranges above.
- The split path with a **full** stream (accrued 0.01) is unreachable on the R1
  fixture: it requires settledCost > 0.01 ether, i.e. ~9.8M call gas, above
  `maxGasPerTx` 3M. The low-accrual split (431,206) is the worst reachable case.
- A second failure in the same defender bucket is **cheaper** (warm bucket);
  431,206 is the first-failure (cold) worst case.

### 9.2 Floor verdict

Headroom is **floor-relative**: `(floor − binding) / floor` — the convention the
8.5.1 re-audit established (verified against the design's own table:
(700,000−612,104)/700,000 = 12.56%; (700,000−624,104)/700,000 = 10.84%).

**Frame basis (governs — true costs):**

| Floor | vs 441,556 (single-balance lower) | vs 465,906 (three-counter upper) | Verdict |
|---|---|---|---|
| **700,000 (retained)** | **36.9%** | **33.4%** | **PASS** |
| 650,000 (code floor) | 32.1% | 28.3% | **PASS** |

**Delta basis (reproduced for comparison — inflated Method A):**

| Floor | vs 600,454 (single-balance lower) | vs 624,804 (three-counter upper) | Verdict |
|---|---|---|---|
| **700,000 (retained)** | 14.22% | 10.74% | **PASS** |
| 650,000 (code floor) | 7.62% | 3.88% | FAIL |

Exact minimum floor (the floor that exactly clears 10% headroom, `binding / 0.9` —
verified against the design's 680,116 / 693,449 for 612,104 / 624,104):
frame basis — single-balance 490,618–493,673, three-counter 509,896–517,673;
delta basis — single-balance 667,171–670,227, three-counter 686,449–694,227.

**Verdict:** the **700k floor PASSES on every basis** (10.74–36.9% headroom) and is
retained. The **650k floor PASSES on the true (frame) basis** (28.3–32.1%) and
FAILS only on the inflated delta basis — **reversing the design §2 verdict**
("650k fails"), which rested on the Method A delta. The 700k floor is retained
regardless (uniformity across B-LEDGER/B-SLIM + conservatism); the 650k question
may be revisited only on a frame-basis measurement of the shipping binary, never
on a subtraction (§6 test 17B).

## 10. D-7b / C-4, postOp-revert charge, validation floor

### 10.1 D-7b / C-4 contradiction — reproduced

`test_19b_d7b_cap` (**PASS**): a 500k-callGas op against an escrowed-cap policy
(`maxSpendPerTx` = 0.00122 ether = 1×WORST) reverts `FailedOpWithRevert` (outer
selector `0x65c8fd4d`) with inner `MaxSpendPerTxExceeded`
(`GasPassPaymaster.sol:710`, check 8 ~lines 1619–1624). A 100k op on the **same**
policy validates and executes (A=725,345). **Test 19 as specified (500k
callGasLimit) is unconstructible on an escrowed policy**; the C-4 fallback (lower
the cap to 400k) is vacuous for escrowed policies. This confirms the 8.5.3 §4
resolution (the 500k cap is deleted as an independent cap; the binding
constraint is `maxSpendPerTx ≤ WORST`; the effective call-gas ceiling is ~100k
for the R1 fixture) and its falsification test (500k → must revert
`MaxSpendPerTxExceeded`; 100k → must validate).

### 10.2 PostOp-revert charge — NOT PROVEN (no reachable trigger)

`test_19b_postop_revert_charge` (**PASS**): a stream-spender revocation is caught
at **validation**, not `postOp`; deposit delta = 0; the reservation stays Pending.
No reachable real-handleOps `postOp`-revert trigger was demonstrated. Consistent
with 8.5.2 §B.2. The `PostOpReverted` path (and its charge) therefore remains
**NOT PROVEN** — not a pass, not a fail; there is no measurement to report.

### 10.3 Validation floor

True validation cost = the `validatePaymasterUserOp` **frame** 256,877
(GasProfiles-exact rig) / 256,750 (extended rig, single) / 260,756 (batch) —
not the Method A delta 263,370, which carries ~6,500 of caller-side noise (§5.9).
Adding the design's +6,400 escrow check: ~263,277 → **12.24% headroom at the
300k floor**. **CONDITIONAL PASS** — conditional on test 16B measuring the
validation worst on the B unit at ≤270,000 (test 16B does not exist yet; the
B-DRAIN/B-STALE reads it must include are unmeasured).

## 11. Recomputed W′ and derived constants (consequence of the FRAME FAIL)

`W′` "includes FRAME = 5,000 + OVH = 6,000 + debit 27–34k + penalty"
(`PHASE_8_5_3_OPTION_B_DESIGN.md:124`). FRAME is additive in `W′`, so the
measured FRAME (~6,600 vs 5,000) raises `W′` by ~1,600 gas. OVH needs no
correction (measured 696–1,101 ≪ design's 6,000 — the design's OVH is
conservative). The debit needs no correction here (the design's 27–34k range
already covers the measured three-counter first debit 27,700–34,700).

| Constant | Design value | Recomputed (FRAME ≈ 6,600) | Change |
|---|---|---|---|
| `W′` | 1,309,000 gas (0.001309 ether) | **~1,310,600 gas (0.0013106 ether)** | +1,600 (+0.12%) |
| `H_p` = (10U+1)·`W′`, U=3 | ≈ 0.0405 ether (31 × 0.001309 = 0.040579) | **≈ 0.04063 ether** (31 × 0.0013106 = 0.0406286) | +0.00005 (+0.12%) |
| `H_MIN_FLOAT_p` = 10 × `W′` | 0.01309 ether | **0.013106 ether** | +0.000016 (+0.12%) |
| R2 opt-in `W′` (500k call gas) | 0.001749 ether | **0.0017506 ether** | +0.0000016 |
| R2 opt-in `H_p` (U=3) | ≈ 0.0542 ether | **≈ 0.05427 ether** | +0.00007 |

`WORST` (1,220,000 gas) is unchanged (it is the gas-limits sum, not FRAME-dependent).
The floor verdict is unchanged (the floor bounds the `postOp` try, not F — §9.2).
The change is small, but the design's test-19B criterion is binary and the
recompute is required by the design's own rule.

## 12. Per-item verdict table (with source references)

| # | Item | Verdict | Evidence (file : function : line) |
|---|---|---|---|
| 1 | EntryPoint is canonical v0.7.0 (source + fixture) | **PASS** | Vendored source sha256 `ddad7396…` = upstream v0.7.0; fixture keccak `0x8db5ff69…fc58` = pinned codehash (`tests/integration/EntryPointInclusion.t.sol:83`); `_senderCreator` immutable at offset 3374 (`EntryPoint.sol:31`) |
| 2 | GasProfiles baseline reproduces exactly | **PASS** | `tests/gas/GasProfilesPhase84.t.sol` tests 9/10/11/12 (L226/255/288/326): 560,325 / 590,104 / 565,984 / 477,488; validation 263,370 |
| 3 | OVH (design formula) < 28,200 | **PASS** | §6: 696–1,101 over 7 variants; `G8Test19B.t.sol` L457–544, `CallerCostProbe.t.sol:78` |
| 4 | OVH (design formula) ≤ 6,000 | **PASS** | §6: max 1,101 |
| 5 | FRAME (true `_postExecution` entry overhead) ≤ 5,000 | **FAIL** (6,545–6,644) | §8; `EntryPoint.sol:685–748` (`_postExecution`); frames in `853b-trace-variants.txt`, `853b-trace-realsplit.txt` |
| 6 | FRAME (inner frame overhead K) ≤ 5,000 | **PASS** | §5.4: K = 331 / 4,351; `EntryPoint.sol:314` (`innerHandleOp`), L357 (`actualGas = preGas − gasleft() + preOpGas`) |
| 7 | Binding postOp = 612,104 / 624,104 | **REFUTED** (true 441,556–465,906) | §9.1; `CallerCostProbe.t.sol:78` (real split); debit probe `G8Test19B.t.sol:593` |
| 8 | 700k floor clears ≥10% | **PASS** | §9.2: 33.4–36.9% (frame) / 10.74–14.22% (delta) |
| 9 | 650k floor clears ≥10% | **PASS** (frame basis) | §9.2: 28.3–32.1% (frame); delta-basis FAIL is a Method A artefact (§7.3) |
| 10 | D-7b / C-4 contradiction reproduced | **PASS** | `G8Test19B.t.sol:643` (`test_19b_d7b_cap`); `GasPassPaymaster.sol:710` (`MaxSpendPerTxExceeded`), check 8 ~L1619–1624 |
| 11 | PostOp-revert charge reachable | **NOT PROVEN** | `G8Test19B.t.sol:689` (`test_19b_postop_revert_charge`); deposit delta 0 |
| 12 | Validation floor 300k clears ≥10% | **CONDITIONAL PASS** | §10.3; frame 256,877; conditional on test 16B (not built) |
| 13 | First escrow debit figures | **PASS** (three-counter 27,700–34,700); **FAIL** (single-balance 22,000 → measured 10,350–13,100) | `G8Test19B.t.sol:593` (`test_19b_debit_probe`); §5.6 |
| 14 | `W′` / `H_p` recompute (FRAME correction) | **RECOMPUTE REQUIRED** | §11; `PHASE_8_5_3_OPTION_B_DESIGN.md:124`, `:105` (Theorem B-1 conditional on FRAME ≤ 5,000) |
| 15 | B-C14 proven | **NOT PROVEN** | Not addressed by test 19B; unchanged from the design's status |
| 16 | G-8-B tests 14B–18B, 20B–22B | **NOT BUILT** | Out of Sergeant 1 scope (test 19B only) |
| 17 | Penalty identity closes from frames | **NOT PROVEN** (gap G ≈ 54,000) | §7.4; `EntryPoint.sol:716`, `:720–728` |
| 18 | Design-doc escrow ledger shape consistent | **FAIL** (doc inconsistency) | `PHASE_8_5_2_ESCROW_DESIGN.md` §0.2 (three counters + `totalEscrowOutstanding`) vs §8 (single `escrowBalance`); §8's claim the ledger is "already present" in the paymaster is false (grep: zero occurrences). The paymaster has **no** escrow ledger — the debit is a future addition, so the binding path must be measured on the shipping binary (tests 15B/17B), not derived. |

## 13. Open items and limits of this measurement

1. **Penalty-identity gap G ≈ 54,000** (§7.4) — the EntryPoint's
   `executionGasUsed` exceeds the frame-decomposed gas by a constant ~54k.
   Unresolved; does not affect any verdict here, but the penalty's absolute level
   is not independently reproduced.
2. **The ~21,100 direct-call surcharge** (§7.2) — empirical correction, mechanism
   not fully identified. It affects only direct-call (Method A / probe) frames,
   never EntryPoint-internal frames.
3. **Tests 14B–18B, 20B–22B do not exist.** In particular: 15B (binding postOp
   on the B-LEDGER unit) and 17B (binding postOp on the B-SLIM unit) must measure
   the **shipping binary** — the floors in §9.2 are measured on the current
   paymaster (no escrow ledger) plus a probe debit, not on B code. 16B (validation
   worst incl. B-DRAIN/B-STALE reads) gates the validation-floor verdict (§10.3).
   14B (`reserve()` ≤ 400,000) and 22B (deployment gas) are unmeasured here.
4. **B-SLIM vs B-LEDGER is undecided.** The binding path differs by ledger shape
   (~10–35k); the floor must be re-evaluated on the shipping binary's measurement.
5. **The 8.5.2 review's "~5,000–5,267 true entry overhead" is superseded** by the
   frame-direct 6,545–6,644 (§8). Any downstream constant that used 5,000–5,267
   (notably FRAME in `W′`) must use ~6,600.
6. **Live-Atlantic probes were not run** (read-only audit; no RPC, no broadcast,
   no PHRS). All figures are Foundry-local at 1 gwei; the Atlantic base fee was
   measured at 1 gwei in Phase 8, but a live re-check is outside this task.
7. **`/tmp` is wiped between turns** (512M tmpfs). The harness at
   `/tmp/853b-measure/` and this draft at `/tmp/853b-drafts/` may not survive;
   the persistent copies are `~/workspace/853b-measure-backup/G8Test19B.t.sol`,
   `~/workspace/853b-runs-19b-vv.log`, `~/workspace/853b-trace-*.txt`, and
   `~/workspace/853b-drafts/S1_G8_TEST_19B.md` (this file's mirror).

## Appendix A — Exact commands used

```bash
# Environment
export PATH="$HOME/.foundry/bin:$PATH"   # Foundry 1.10.1
cd /tmp/853b-measure

# Full 19B suite (11 tests)
forge test --match-contract "^G8Test19B$" -vv

# Real split (low-rate rig)
forge test --match-contract "^RealSplitProbe$" --match-test "test_real_split_reverted" -vv

# Traces (saved to ~/workspace/)
forge test --match-contract "^G8Test19B$" \
  --match-test "test_19b_control_100k_pm700k|test_19b_control_batch_100k|test_19b_control_uncapped_2M|test_19b_primary_revert_500k|test_19b_secondary_success_500k" \
  -vvvv > ~/workspace/853b-trace-variants.txt 2>&1
forge test --match-contract "^RealSplitProbe$" -vvvv > ~/workspace/853b-trace-realsplit.txt 2>&1
forge test --match-contract "^G8Test19BBaseline$" --match-test "test_19b_baseline_binding" -vvvv > ~/workspace/853b-trace-19b-base.txt 2>&1

# Provenance
sha256sum ~/workspace/pharos-gaspass/sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol
# -> ddad73961da5bad85f0656d9c8e6e729d36a02854198765d335fb59205a55b9e
cast keccak 0x$(tr -d ' \n\r' < ~/workspace/pharos-gaspass/tests/fixtures/entrypoint-v07-runtime.hex)
# -> 0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58
```

## Appendix B — File inventory (persistent copies)

| File | Contents |
|---|---|
| `~/workspace/853b-measure-backup/G8Test19B.t.sol` | 19B harness source (backup; the live copy is `/tmp/853b-measure/tests/gas/G8Test19B.t.sol`) |
| `~/workspace/853b-runs-19b-vv.log` | `-vv` run logs (all event values) |
| `~/workspace/853b-trace-gp10.txt` | GasProfiles test-10 trace (baseline frames) |
| `~/workspace/853b-trace-19b-base.txt` | Method A baseline trace |
| `~/workspace/853b-trace-variants.txt` | 5 handleOps variants, `-vvvv` |
| `~/workspace/853b-trace-realsplit.txt` | RealSplitProbe full run, `-vvvv` (true split) |
| `~/workspace/853b-drafts/S1_G8_TEST_19B.md` | Mirror of this draft |
