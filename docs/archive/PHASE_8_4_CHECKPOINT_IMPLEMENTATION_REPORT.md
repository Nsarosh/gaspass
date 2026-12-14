# Phase 8.4 Implementation Report — Sergeant 2: P0 Stream TIMESTAMP / ERC-7562 Remediation (Checkpoint Accrual)

- **Scope:** P0 stream TIMESTAMP remediation only — checkpoint-based accrual in `GasStreamController`, T2 scan re-run, tests, docs. Local only — no deployment, no broadcast, no private keys, no Mainnet, no Phase 9.
- **Author:** Sergeant 2 (session `01a250ae-ca02-72b8-bfe7-f243367474f0`).
- **Date:** 2026-12-07. **Base commit:** `c961182` (Phase 8.3).
- **Design record:** `PHASE_8_4_CHECKPOINT_DESIGN.md` (this report's companion; read it first for the proofs).
- **Status:** IMPLEMENTED and verified locally. The project remains **NOT READY FOR DEPLOYMENT** (T13 live tracer verdict still blocked; see §7).

## 1. Headline

The Phase 8.3 residue — `TIMESTAMP` executed in validation via `GasStreamController._accruedTotal` (reached through `accruedQuota`) — is **removed by construction**. Validation now executes **zero** TIMESTAMPs in the stream controller. The only validation-reachable TIMESTAMP left in the whole system is the legacy 84-byte `paymasterData` path (`GasPassPaymaster._packValidationData:1397`), which disappears only when the owner flips `legacyPaymasterDataAllowed` (an on-chain transaction, prohibited in this phase).

- **Checkpoint mechanism:** `accruedQuota` reads only a stored checkpoint (`accruedCheckpoint` as of `checkpointAt`), materialised by the permissionless execution-phase `checkpointStream()` transaction. No paymaster change was needed (it calls `accruedQuota`, now TIMESTAMP-free).
- **T2 scan:** exit 0 — 35 source occurrences, all classified, bytecode counts match (after fixing one latent scanner bug, §5).
- **Tests:** 18 new checkpoint tests, all passing; 38 pre-existing tests updated to the new mechanism (same properties, checkpoint inserted — no assertion weakened); full suite re-run below (§6).
- **Fail-on-old-code:** proven empirically — 3 probe tests fail on the pristine Phase 8.3 tree (§6.3).
- **Safe-mode compliance:** **NOT CLAIMED.** Static scanning + construction prove validation executes no TIMESTAMP in the stream controller; a live safe-mode bundler verdict (T13) is still required and still BLOCKED (§7). Saying otherwise would be dishonest.

## 2. What changed

### 2.1 Contracts — `contracts/GasStreamController.sol` only (+116/−9 lines)

| Change | Detail |
|---|---|
| `Stream` struct: `accruedCheckpoint`, `checkpointAt` appended | `accruedCheckpoint` = total accrued quota (before `spent`) as of `checkpointAt`; both initialise to 0 (never checkpointed). Existing field order preserved. |
| `checkpointStream(bytes32)` — NEW, permissionless | Execution-phase only. Reverts `StreamNotFound` / `StreamIsCancelled`. No-ops when `block.timestamp <= checkpointAt` (idempotent, monotone-forward only). Otherwise sets `accruedCheckpoint = _accruedTotal(now)`, `checkpointAt = block.timestamp`, emits `StreamCheckpointed(streamId, accruedCheckpoint, checkpointAt)`. |
| `accruedQuota` — rewritten | Returns `max(0, accruedCheckpoint - spent)` from stored state only. **No TIMESTAMP executes.** Cancelled still returns 0; never-checkpointed returns 0 (fail-closed). |
| `cancelStream` — materialises first | Calls `_materializeCheckpoint` before computing `forfeited`, so `StreamCancelled` reports the true accrued remainder, not a stale-checkpoint value. |
| `_materializeCheckpoint(bytes32, Stream)` — NEW internal | Absolute recomputation (`_accruedTotal(now)`), never incremental — no double-counting of paused time. Called only from `checkpointStream` / `cancelStream`. |
| `_accruedTotal` — unchanged arithmetic | Now called ONLY from execution-phase functions. Its NatSpec now states the restriction explicitly. |
| `StreamCheckpointed` event — NEW | Audit trail for who materialised when (checkpointing is permissionless). |
| `GasPassPaymaster.sol` | **ZERO changes.** Validation, `_streamWiringStatus`, `_boundStreamId`, `_debitStream`, R-1 cancellation semantics untouched. |

### 2.2 Why permissionless checkpointing is safe (summary; proof in the design doc)

- **Cannot inflate:** the value is recomputed absolutely from stored `rate / startTime / endTime / pauses` — the caller supplies no input to the computation. Never exceeds `min(cap, rate × elapsed)`.
- **Cannot deflate:** `_accruedTotal` is monotone non-decreasing in time (Lemma 1), and updates are gated on `block.timestamp > checkpointAt` (Lemma 2).
- **Cannot replay:** idempotent — same-block repeat is a no-op; later repeats recompute the same function of the same stored state.
- **Cannot grief:** the caller pays their own gas; checkpointing early only makes truly-accrued quota visible sooner.
- **Cannot create spending authority:** a checkpoint only moves quota from "accrued but not yet admittable" to "admittable"; it never extends a window, revives a cancelled stream, or touches the base ledger.

### 2.3 Scanner — `scripts/erc7562_timestamp_scan.py`

- `_accruedTotal` reclassified `VALIDATION-RESIDUE-R4` → `EXECUTION`; new entries for `checkpointStream` and `_materializeCheckpoint` (`EXECUTION`).
- **Scanner bug fixed (latent, pre-existing):** the scanner disassembled the deployed bytecode INCLUDING the trailing CBOR metadata hash. Metadata bytes are data, not code — a hash byte can mis-decode as an opcode. The paymaster's metadata hash changed with the concurrent P1 edits and produced a phantom third TIMESTAMP (offset `0x56d1`, inside metadata starting at `0x56c5`; real code has 2). The scanner now strips the metadata (last-two-bytes length) before disassembling. This was not caused by my contract change — it was exposed by the metadata hash changing.

### 2.4 ABI regeneration (deterministic, byte-identical on re-run)

All four generators re-run after the build: `sdk generate:abis`, `generate:inspection-abis`, `generate:reservation-abi`, `app generate:abis`. Second regeneration byte-identical (md5 OK ×4). `checkpointStream`, `StreamCheckpointed`, `accruedCheckpoint`, `checkpointAt` present in `sdk/src/inspection-abis.generated.ts` and `app/src/abis.generated.ts`. (The `sdk/src/abis.generated.ts` diff in this tree is the concurrent P1 `requiresReservation` work, not mine.)

### 2.5 Docs — `docs/ARCHITECTURE.md`

- §3.3 rewritten for checkpoint semantics (`accruedQuota` formula, new `checkpointStream` entry, "Checkpointed accrual" design rule with the bounds).
- Invariant IV enforcement line updated to the checkpointed formula.
- `ERC7562_REMEDIATION_DESIGN.md` (Phase 8.2 dated record) left untouched, as in Phase 8.3.

## 3. Checkpoint design (summary)

Full design + proofs: `PHASE_8_4_CHECKPOINT_DESIGN.md`. The essentials:

- **Mechanism:** stored snapshot `accruedCheckpoint = min(cap, rate × elapsed-as-of-checkpointAt)`; `accruedQuota = max(0, accruedCheckpoint - spent)`.
- **Stale-checkpoint over-admission bound: exactly 0.** For any validation at time `t`, admitted stream quota `K(t) - S(t) ≤ A(t) - S(t)` (live available). A stale checkpoint can only UNDER-admit.
- **Under-admission (liveness) bound:** `A(t) - K(t) ≤ rate × (t - checkpointAt)`, capped by `cap - accruedCheckpoint`; closes to 0 when a checkpoint lands. Unbounded in wall-clock time if nobody ever checkpoints — checkpointing is a monitor/SDK liveness dependency (same standing as `rollover()`), fail-closed by design.
- **Checkpoint between validation and inclusion:** `postOp` debits at most the op's settled cost, already bounded by validation (base + checkpointed stream). Only the stream/base split may shift; no additional spendable quota is created.
- **Unchanged bounds:** N-op race `(N−1) × maxSpendPerTx` (RISK-4); stream-end `validUntil` clamp; R-1 cancellation; cap (Invariant IV).

## 4. Every validation-reachable TIMESTAMP opcode (T2 scan, exit 0)

Full scan output: 35 source occurrences across 7 contracts, all classified; bytecode counts match per contract (NFT 1, Paymaster 2, Registry 9, Stream 6, Defender 5, Reservation 5, Trust 7).

**Validation-reachable: exactly ONE.**

| File:line | Function | Disposition | Note |
|---|---|---|---|
| `contracts/GasPassPaymaster.sol:1397` | `_packValidationData` | VALIDATION-LEGACY-R1 | `validUntil = block.timestamp + validityWindow` — legacy 84-byte `paymasterData` path ONLY, flag-gated. New 116-byte path executes no TIMESTAMP. Disappears when the flag flips (on-chain owner tx — prohibited in this phase). |

**Stream controller TIMESTAMPs (all execution-phase only, never validation):**

| File:line | Function | Note |
|---|---|---|
| `contracts/GasStreamController.sol:249` | `pauseStream` | Admin tx; records pause start. |
| `contracts/GasStreamController.sol:264` | `unpauseStream` | Admin tx; settles paused duration. |
| `contracts/GasStreamController.sol:339` | `checkpointStream` | Permissionless checkpoint tx. |
| `contracts/GasStreamController.sol:371` | `_materializeCheckpoint` | Internal checkpoint write. |
| `contracts/GasStreamController.sol:481` (×2 tokens) | `_accruedTotal` | Live computation; called ONLY from `checkpointStream` / `cancelStream`. |

**What is NOT in the table:** `accruedQuota` executes no TIMESTAMP (stored read only). The R4 residue is gone.

## 5. Tests

### 5.1 New — `tests/regression/StreamCheckpoint.t.sol` (18 tests, all PASS)

| Test | Property pinned |
|---|---|
| `test_checkpoint_neverCheckpointedReadsZero` | Fail-closed staleness: live accrual invisible until first checkpoint. |
| `test_checkpoint_normalAccrualBeforeAndAfter` | Checkpoint materialises exactly `rate × elapsed`; second checkpoint adds exactly `rate × Δt`; event emitted. |
| `test_checkpoint_multipleCheckpoints` | 5 checkpoints exact; `spent` subtracted from latest checkpoint. |
| `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` | Stale checkpoint refuses an op live accrual would admit (`InsufficientDailySpend`); one checkpoint admits it; under-admission gap pinned. |
| `test_checkpoint_validationWarpIndependentWithStream` | T1-extension: validation identical before/after +1 day warp with a linked, checkpointed stream. |
| `test_checkpoint_streamCancellation` | Cancel materialises first (forfeited = true remainder 0.13, checkpoint event = total 0.15); checkpoint on cancelled reverts; base-only validation after cancel. |
| `test_checkpoint_streamEnd` | Accrual frozen at `endTime` across checkpoints; `validUntil` still clamps to stream end. |
| `test_checkpoint_rateChanges` | Distinct rates checkpoint exactly per-rate; pause = effective rate 0, resume restarts exactly. (No on-chain rate setter exists — see §8 note N-3.) |
| `test_checkpoint_concurrentUserOps` | T8 mirror through the checkpoint: 2 ops, same snapshot, stream never over-drawn, base absorbs remainder, overshoot ≤ 1 × `maxSpendPerTx`. |
| `test_checkpoint_maximumQuotaBoundary` | Cap boundary: spend exactly cap succeeds, cap+1 reverts (Invariant IV). |
| `test_checkpoint_replay` | Same-block replay no-op; backwards time-travel no-op; forward advance exact. |
| `test_checkpoint_unauthorizedCheckpoint` | Attacker CAN checkpoint (permissionless by design) but value == true live accrual only; unknown/cancelled revert. |
| `test_checkpoint_postOpSettlementUsesCheckpoint` | Uncheckpointed accrual is NEVER spent (stream `spent` capped at checkpoint total despite far larger live accrual); spendable after a later checkpoint. |
| `test_checkpoint_spendRequiresCheckpoint` | `spendFromStream` reverts on uncheckpointed accrual; succeeds after checkpoint. |
| `testFuzz_checkpointMonotoneExact` | Fuzz (256 runs): checkpoint never decreases, never exceeds cap, equals `min(cap, rate × elapsed)` exactly. |
| `testFuzz_checkpointSpendNeverExceedsAvailable` | Fuzz (256 runs): spend never exceeds checkpointed available (Invariant IV). |
| `testFuzz_checkpointOverflowRevertsAndPreserves` | Fuzz (256 runs): overflowing checkpoint reverts (Panic 0x11), stored checkpoint preserved, no quota credited. |
| `testFuzz_checkpointPauseNeverAccrues` | Fuzz (256 runs): no accrual while paused; exact after resume; checkpoint never decreases. |

### 5.2 Updated existing tests (same property, new mechanism — NO assertion weakened)

38 tests across 8 files: each gained a `stream.checkpointStream(streamId)` call after the warp/creation that used to feed live accrual. The asserted values are identical to before.

| File | Tests updated |
|---|---|
| `tests/unit/GasStreamController.t.sol` | 14 (all accrual/spend/pause/cancel/fuzz tests; `test_createStream_storesFields` now also asserts `accruedCheckpoint == 0`, `checkpointAt == 0`; `test_unknownStreamReverts` also covers `checkpointStream(ghost)`; `testFuzz_accrualOverflowReverts` now expects the revert at CHECKPOINT time, not read time — same property, new enforcement point) |
| `tests/regression/ERC7562Remediation.t.sol` | 3 (T8 drift, T8 concurrent drain, T8/R-1 cancel — the T8 drift test now also asserts uncheckpointed reads 0) |
| `tests/regression/Remediation.t.sol` | 7 (unwired, revoked-spender, controller-removed, paused-mid-flight, wired-still-debits, accrual-before-start) |
| `tests/regression/RemediationR1.t.sol` | 7 (R-1 legs a–g, incl. the +600 s queue-warp and pause-leg-2 checkpoints) |
| `tests/regression/RemediationPostOpGas.t.sol` | 2 (F1 stream split, F1 combined execution) |
| `tests/integration/GasPassIntegration.t.sol` | 4 (wired debits-first, splits-over-accrued, unwired FINDING, revoking-spender) |
| `tests/attacks/RemediationAdversarial.t.sol` | 3 (cancelled-mid-flight, split-exact, postOp-retry) |
| `tests/attacks/AttackArena.t.sol` | 1 (attack 9 streaming boundary, incl. the +365 d cap checkpoint) |

### 5.3 Behaviour note found while updating (not a regression)

`test_regression_stream_pausedMidFlightPostOpReverts` exposed a real semantic consequence: with a **zero/stale checkpoint**, a mid-flight PAUSE no longer makes `postOp` revert — the stream portion is 0, so no debit is attempted and settlement proceeds base-only. That is consistent (validation admitted the op against checkpointed 0 + base), and matches the pre-existing "live stream drained to 0 settles normally" case. The R-1 CANCEL path still reverts unconditionally (explicit `isStreamCancelled` check, not quota-dependent). No test was changed to hide this — the test now checkpoints first, so the pause-revert path is still exercised with a real debit at stake.

## 6. Verification runs

### 6.1 Baseline (before my change; tree already contained concurrent P1 work)

`forge test --fuzz-runs 1000`: **487 passed, 1 failed, 2 skipped, 27 suites** (247.94 s). The 1 failure was pre-existing: `test_p84_worstCase_validPath` (F-GAS-1, the other sergeant's deliberate floor-breach evidence — worst-case postOp 536,870 ≥ 500k floor).

### 6.2 Mid-point enumeration (new contract + old test files)

39 failures, all of the form "stream contributed 0 instead of live accrual" — exactly the expected blast radius, plus the pre-existing P84 failure. No other failure class appeared.

### 6.3 Fail-on-old-code proof (empirical)

A 3-test probe file using ONLY pre-8.4 APIs was run against a pristine Phase 8.3 checkout (`git worktree` of `c961182`): **all 3 tests FAILED there**, while the equivalent assertions pass in the new suite:

| Probe (old tree) | Old-code result | New-suite equivalent |
|---|---|---|
| `test_probe_neverCheckpointedReadsZero` | FAIL: `1000 != 0` (live accrual returned) | `test_checkpoint_neverCheckpointedReadsZero` — PASS |
| `test_probe_staleRefusesLiveAdmittableOp` | FAIL: "next call did not revert as expected" (op 2 admitted on live accrual) | `test_checkpoint_staleUnderAdmitsThenCheckpointAdmits` — PASS |
| `test_probe_validationWarpIndependentWithStream` | FAIL: post-warp validation no longer reverts `InsufficientQuota` (live accrual grew past the bound; the defender's base-only check rejected it instead — see note N-1) | `test_checkpoint_validationWarpIndependentWithStream` — PASS |

The probe worktree was removed afterwards; the probe file itself is not committed (it duplicates the new suite and cannot compile against the new contract — it references no checkpoint API by design).

### 6.4 Final full run (2026-12-07 ~20:11 Dhaka)

`forge test --fuzz-runs 1000`: **535 passed, 1 failed, 2 skipped, 538 total, 29 suites** (232.70 s). The single failure is the PRE-EXISTING, deliberate F-GAS-1 evidence test in the other sergeant's file (`tests/gas/GasProfilesPhase84.t.sol::test_p84_worstCase_validPath` — worst-case postOp **505,761 ≥ 500k floor**; baseline was 536,870, so the checkpoint change made postOp cheaper, but it is still above the floor — the floor must be RAISED, never lowered; that decision belongs to the gas sergeant / coordinator). Every other test passes, including all 18 new checkpoint tests (fuzz at 1000 runs in this run) and all 38 updated tests. Baseline for comparison: 487 passed / 1 failed / 2 skipped (490 total) — the total grew by 48 (my 18 + the concurrent P1 work's ~30); the failure count is unchanged at 1 (the same pre-existing test).

SDK `vitest run`: **127 passed, 0 failed, 9 files**; `tsc --noEmit` clean. Dashboard `typecheck` clean, `build` clean (chunk-size warning only). T2 scan: exit 0 (§4). Caveat: the tree is being edited concurrently by other Phase 8.4 sergeants — re-run on a quiesced tree before calling anything green.

### 6.5 Targeted re-runs (already green)

- 9 affected Foundry suites (unit stream, ERC7562 remediation, Remediation, R1, PostOpGas, adversarial, integration, AttackArena, new checkpoint suite): **150 passed, 0 failed**.
- New checkpoint suite alone: **18 passed, 0 failed** (fuzz at 256 runs; see §6.4 for the 1000-run count).
- SDK `tsc --noEmit`: exit 0. SDK `vitest run`: **127 passed, 0 failed, 9 files** (120 at Phase 8.3 baseline; +7 from the concurrent P1 work).
- Dashboard `npm run typecheck`: exit 0. `npm run build`: exit 0 (chunk-size warning only, pre-existing).
- T2 scan: exit 0 (see §4).

## 7. What is NOT claimed — T13 and safe-mode compliance

**ERC-7562 safe-mode compliance is NOT claimed.** What is established:

- (Static + construction) Validation executes no TIMESTAMP in `GasStreamController`, and the only remaining validation-reachable TIMESTAMP in the system is the legacy 84-byte path. A tracer that flags *executed* opcodes will not see stream accrual in a 116-byte op's validation trace.
- (Not established) That a safe-mode bundler (Rundler or other) ACCEPTS the trace. That requires the live tracer verdict T13, which remains **BLOCKED** on an external Debug-API endpoint (plus a staked paymaster and PHRS funding) — unchanged from Phase 8.3. No live Pharos evidence exists beyond the read-only RPC probes in the Phase 8.2 feasibility report.
- The legacy 84-byte path still executes TIMESTAMP in validation while the flag is true. Any safe-mode claim must also cover the flag flip, which is an on-chain owner transaction outside this phase.

## 8. Open notes for the parent / coordinator (no action taken)

- **N-1 (PRE-EXISTING, found during testing): the defender's `checkQuota` re-checks the BASE per-user quota only** (`SelfDefendingController.checkQuota` → `registry.getRemainingQuota >= worstCost`). It does not add stream quota. Consequence: while the defender is wired, an op can only validate if the BASE remaining alone covers the worst-case cost — stream quota never changes the validation outcome through the quota check (it still matters for the daily-spend check, which the defender does not re-check). This predates Phase 8.4 and is NOT caused by checkpointing; my stale-checkpoint test had to be written against the daily limit for exactly this reason. Whether `checkQuota` should become stream-aware is a design decision for the coordinator — it changes defender behaviour and needs its own review. I did not touch it.
- **N-2 (REQUIRED FOLLOW-UP, not done here): SDK + dashboard integration.** The SDK/dashboard currently read `accruedQuota` as if it were live accrual. After this change those reads return the CHECKPOINTED value (stale until a checkpoint lands). Before any stream-backed UserOp is submitted live, the SDK must call `checkpointStream` (and wait for confirmation) first — exactly as it already does for `reserve()` — and the inspection/dashboard reads must either checkpoint first or document the staleness. The contract is fail-closed without this (ops are rejected, never over-admitted), but stream-backed sponsorship is effectively unavailable until the SDK flow exists. Suggested owner: the SDK follow-up agent / next phase. The new ABI entries are already generated (§2.4).
- **N-3 (test coverage note): "rate changes".** There is no on-chain rate setter — the rate is immutable at creation. The required "rate changes" coverage is therefore: (a) streams created with different rates checkpointing exactly per-rate, and (b) pause/resume changing the EFFECTIVE rate to 0 while paused (both in `test_checkpoint_rateChanges` + the pause fuzz). If a future change adds a rate setter, checkpoint semantics around it must be re-proven (a rate increase must not retroactively inflate an existing checkpoint — the absolute-recomputation design handles this only if the setter also resets or re-materialises the checkpoint).
- **N-4 (pre-existing, other sergeant's):** `test_p84_worstCase_validPath` (F-GAS-1) still fails — worst-case postOp exceeds the 500k floor. My contract change moved the measured number (baseline 536,870 → 505,761 in the mid-point run; checkpointed `accruedQuota` is cheaper than the live computation), but it is still above the floor. The floor must be RAISED, never lowered — that decision belongs to the gas sergeant / coordinator, not this phase.
- **N-5 (concurrent work):** this tree contains uncommitted work from other Phase 8.4 sergeants (mandatory reservation, gas re-measurement, T4 extensions). My changes touch `GasStreamController.sol`, the T2 scanner, the stream test files, `docs/ARCHITECTURE.md`, and generated ABIs only. I did not edit any other sergeant's files; the one shared file I edited (`tests/regression/ERC7562Remediation.t.sol`) was not concurrently modified. The final suite numbers in §6.4 are a snapshot of a moving tree — re-run on a quiesced tree before calling anything green.

## 9. Files changed (mine)

| File | Change |
|---|---|
| `contracts/GasStreamController.sol` | Checkpoint mechanism (§2.1). No paymaster change. |
| `scripts/erc7562_timestamp_scan.py` | Reclassification + metadata-strip fix (§2.3). |
| `tests/regression/StreamCheckpoint.t.sol` | NEW — 18 tests (§5.1). |
| `tests/unit/GasStreamController.t.sol` | 14 tests updated to checkpoint-first. |
| `tests/regression/ERC7562Remediation.t.sol` | T8 ×3 updated. |
| `tests/regression/Remediation.t.sol` | 7 tests updated. |
| `tests/regression/RemediationR1.t.sol` | 7 tests updated. |
| `tests/regression/RemediationPostOpGas.t.sol` | 2 tests updated. |
| `tests/integration/GasPassIntegration.t.sol` | 4 tests updated. |
| `tests/attacks/RemediationAdversarial.t.sol` | 3 tests updated. |
| `tests/attacks/AttackArena.t.sol` | 1 test updated. |
| `docs/ARCHITECTURE.md` | §3.3 + Invariant IV checkpoint semantics. |
| `sdk/src/inspection-abis.generated.ts`, `app/src/abis.generated.ts` | Regenerated (new stream ABI entries). |
| `PHASE_8_4_CHECKPOINT_DESIGN.md` | NEW — design + mathematical proofs. |
| `PHASE_8_4_CHECKPOINT_IMPLEMENTATION_REPORT.md` | NEW — this report. |

No deployment, no broadcast, no wallet, no private key, no PHRS, no Mainnet. Phase 9 not started. No security check weakened; no existing test skipped or loosened — 38 tests were rewritten to the new mechanism, each still asserting the same property.
