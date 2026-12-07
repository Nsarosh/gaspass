# Phase 8.4 Fix Pass — Sergeant 1 Report (F-STREAM-1 + F-EPOCH-1)

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY — no deployment, no broadcast, no wallet import, no private key, no Mainnet.
- **Scope:** the two assigned items only (F-STREAM-1 HIGH, F-EPOCH-1 MEDIUM). No other finding was touched. No gas floor was lowered; no existing check was weakened; no existing assertion was loosened. Baseline preserved: 116-byte paymasterData, 300,000 verification gas floor, 600,000 postOp gas floor, R1–R10, per-policy mandatory reservation (check 10b), stored-epoch rollover, validUntil clamping, checkpoint accrual (stored state only), postOp settlement accounting, fail-closed behaviour.
- **Baseline (before this work, dirty tree as found):** `forge test --fuzz-runs 1000` 551 passed / 0 failed / 2 skipped (553 total, 31 suites); SDK vitest 127/127 at Phase 8.4 sign-off (the tree as found already carried further uncommitted follow-up work — see §7).

## 1. F-STREAM-1 (HIGH) — FIXED AND VERIFIED

### 1.1 Decision: candidate (a) — SDK checkpoints before submitting

The Phase 8.4 report documents three candidates. The design doc (`PHASE_8_4_STREAM_CHECKPOINT_DESIGN.md` §2.3, §6) states (a) as the design's own requirement ("The SDK / monitor MUST call this (and wait for confirmation) before submitting stream-backed UserOps and before displaying live accrual — exactly as it already does for `reserve()`"), and (b) is explicitly NOT recommended. (c) (`postOp` materialises the checkpoint at settlement) was rejected on the merits, not just on preference: a checkpoint at settlement cannot help VALIDATION (validation runs before execution), so an op whose cost exceeds the base quota would still be rejected before `postOp` ever runs. Only a pre-submission checkpoint makes stream quota visible to the validation that admits the op. No new trusted role was invented; no architectural decision was guessed at.

### 1.2 The fix (SDK only — zero contract changes)

| File | Change |
|---|---|
| `sdk/src/stream.ts` (NEW, 190 lines) | `checkpointLinkedStream()` — reads the link from the paymaster (`streamOf`, the authority) and the controller address (`streamController()`); no-op `{checkpointed:false, streamId:null}` when no stream is linked or no controller is wired; otherwise sends permissionless `checkpointStream(streamId)` from the wallet account and waits for the receipt. Fail-closed: any read failure, missing wallet account, or reverted checkpoint transaction throws and the op is NOT submitted. Also exports `readStreamControllerAddress`, `ZERO_STREAM_ID`, `LinkedStreamCheckpoint`. The full safety argument (permissionless, absolute recomputation, monotone-forward-only, over-admission bound exactly 0, under-admission ≤ rate × (t − checkpointAt)) is in the module header. |
| `sdk/src/client.ts:325` | Public `GasPass.checkpointStream()` — the monitor/dashboard entry point (call before refreshing a quota display; inspection reads show CHECKPOINTED accrual). |
| `sdk/src/client.ts:374` | `GasPass.execute()` calls `await this.checkpointStream()` FIRST, before building the op — so the pre-reservation availability read and the bundler's send-time simulation both see the materialised accrual. A failed checkpoint aborts the submission. Runs regardless of `reserve` options (validation needs the quota even for unreserved ops). |
| `sdk/src/index.ts:111-115` | Exports `checkpointLinkedStream`, `readStreamControllerAddress`, `ZERO_STREAM_ID`, `LinkedStreamCheckpoint`, `CheckpointLinkedStreamConfig`. |
| `docs/ARCHITECTURE.md` §3.3 | Checkpoint paragraph updated: "The SDK/monitor must checkpoint" → "The SDK checkpoints … (`GasPass.execute()` …, `GasPass.checkpointStream()` …)". |

Notes / boundaries:
- A checkpoint costs gas, paid by the wallet account (NOT sponsored) — one extra transaction per `execute()` while a stream is linked, same standing as the pre-reservation transaction.
- A cancelled linked stream makes the checkpoint revert (`StreamIsCancelled`) and `execute()` refuses to submit. The remedy is for the sponsor to unlink it (`paymaster.clearStream`). This is fail-closed, not a regression: the default path already fails such ops at `reserve()` (`ReservationStreamCancelled`).
- `buildUserOp()` (no submission) does NOT checkpoint — the checkpoint would go stale before the caller submits. Callers of that flow must call `checkpointStream()` themselves first; documented on the method.
- The dashboard does NOT yet call `checkpointStream()` before displaying live accrual (the inspection client has no wallet). The exported helper + `GasPass.checkpointStream()` are the wiring points; dashboard wiring is a follow-up, not claimed here.

### 1.3 Regression tests

Forge-level guarantees were already proven in Phase 8.4 and were re-verified, not re-written: `tests/regression/StreamCheckpoint.t.sol` — checkpoint advances accrual (`test_checkpoint_normalAccrualBeforeAndAfter`), stale checkpoint fails closed (`test_checkpoint_staleUnderAdmitsThenCheckpointAdmits`), unauthorized quota creation impossible (`test_checkpoint_unauthorizedCheckpoint` — an attacker's checkpoint materialises exactly the true live accrual, never more). The missing piece was the CALLER, so the new regression tests are SDK end-to-end tests:

New file `sdk/test/stream-checkpoint.test.ts` (3 tests, anvil + fake bundler, real contracts):
1. `checkpointStream() is a no-op with no stream linked, then materialises accrual once linked` — no-link policy → `{checkpointed:false, streamId:null}`; linked stream → `checkpointed:true`, `accruedQuota > 0` afterwards.
2. `negative control: the same stream, submitted WITHOUT the SDK, settles base-only (0 stream quota)` — a never-checkpointed stream, direct `handleOps` submit (no SDK `execute()`, no reservation): target executes, `stream.spent == 0`, base ledger absorbs the cost. Proves the caller — not the stream, not the harness — is what makes quota visible.
3. `execute() validates AND settles a stream-linked op with stream quota (no hand-placed checkpoint)` — the acceptance test: `execute()` through the fake bundler; receipt success; `stream.spent` increases by the settled cost; base ledger moves by 0 for the op; the pre-reservation settles (`Settled`). NO hand-placed checkpoint anywhere in the file for this op.

Result: **3/3 pass** (`npx vitest run test/stream-checkpoint.test.ts`).

Known boundary, stated plainly: stream-load-bearing VALIDATION (base quota alone below the op's worst-case cost, stream covering the gap) is still blocked by the defender's base-only re-check — that is F-8.4-1 (open, needs a design decision), NOT this fix. This test proves admission + settlement with stream quota where the base ledger also admits the op; the discriminating assertion is the SETTLEMENT SPLIT. The defender was not weakened to make it pass.

## 2. F-EPOCH-1 (MEDIUM) — FIXED AND VERIFIED (with one documented deviation)

### 2.1 Decision: NEITHER audit option as written — a third, TIMESTAMP-free fix

The audit lists two remediations:
- (i) "call `rollover()` before `hasValidReservation` in the mandatory path" — UNIMPLEMENTABLE as written: `_requireReservationIfMandatory` runs inside `validatePaymasterUserOp`, which is `view` — it cannot write state. (As an SDK liveness step it narrows the window but leaves the contract-level bypass open to direct submissions.)
- (ii) "judge expiry by `block.timestamp` … in addition to the epoch" — REJECTED. It would put a TIMESTAMP on the validation path: the T2 scanner has no disposition for a validation TIMESTAMP other than `VALIDATION-LEGACY-R1`, and unlike the legacy path it would be UNFLIPPABLE — safe-mode compliance for mandatory-reservation policies would become structurally un-establishable. That trips this task's own stop condition ("ERC-7562 compliance cannot be established"), so the change was stopped and the alternative below implemented instead.

**Implemented fix — validUntil clamp to the reservation's stored `expiresAt`:** the paymaster already enforces stored expiries (policy / auth / token / stream-end) by clamping `validationData.validUntil` and letting the EntryPoint reject a past `validUntil` (AA32) — the `_packValidationData` NatSpec states this pattern explicitly ("the paymaster does not need `now` to enforce it"). The fix extends that clamp to the mandatory reservation's stored `expiresAt`. When the epoch is stale and the reservation has wall-clock-expired, `hasValidReservation` still reads true — but the op carries a `validUntil` already in the past, and the EntryPoint rejects it at simulation AND inclusion. Zero new TIMESTAMP executions; the admission consequence is closed with stored state only.

### 2.2 The fix (exact files + lines)

| File:line | Change |
|---|---|
| `contracts/SponsorshipReservation.sol:68` | `ISponsorshipReservation.reservationExpiry(bytes32) returns (uint256 expiresAt)` — new view: absolute expiry of the live (Pending/Reserved) reservation for the hash, or 0 when none exists. |
| `contracts/SponsorshipReservation.sol:653-657` | Implementation of `reservationExpiry` (returns 0 for terminal/unknown hashes, so a settled/released reservation never clamps an op). |
| `contracts/SponsorshipReservation.sol:22-26, 49-56, 675-692` | NatSpec: interface now lists the four paymaster-called functions; `hasValidReservation` documents that view-level staleness is NOT the admission decision (the clamp is). |
| `contracts/GasPassPaymaster.sol:1423, 1441` | `_packValidationData` gains a `reservationExpiry` parameter and the clamp `if (reservationExpiry != 0 && reservationExpiry < validUntil) validUntil = reservationExpiry;`. |
| `contracts/GasPassPaymaster.sol:1481-1492` | New `_reservationExpiry(userOpHash)` helper, mirroring `_streamEndTime`: 0 when no layer / codeless / no live reservation / unreadable layer (a missing read degrades to pre-fix behaviour rather than bricking the op — same pattern as `_streamEndTime`; the reservation layer is owner-wired trusted infrastructure, and the read cannot fail in the same frame after check 10b passed). |
| `contracts/GasPassPaymaster.sol:1133` | Call site passes `policy.requiresReservation ? _reservationExpiry(userOpHash) : 0` — the clamp applies ONLY to mandatory policies. A non-mandatory op with an (expired) reservation must NOT be clamped to it, because it does not need a reservation to be admitted. |
| `contracts/GasPassPaymaster.sol:1915-1926` | `_requireReservationIfMandatory` NatSpec documents the F-EPOCH-1 clamp. |

ABIs regenerated (all four generators, second run byte-identical — md5 OK ×4): `reservationExpiry` now in `sdk/src/reservation-abi.generated.ts` and `app/src/abis.generated.ts`. (`sdk/src/inspection-abis.generated.ts` changed only by the pre-existing dirty-tree follow-up work; this fix adds no public ABI there.)

### 2.3 Regression tests (5 new)

`tests/regression/MandatoryReservation.t.sol` (4 new):
1. `test_epoch_stale_expiredReservation_rejectedByValidUntil` (:294) — headline: reserve (+600), warp +601, NO rollover. Asserts `hasValidReservation == true` (the view-level residue, documented as expected) AND `validationData.validUntil == expiresAt` (past) — validation itself does not revert on the stale epoch; the EntryPoint must AA32.
2. `test_epoch_stale_liveReservation_stillValidates` (:318) — live reservation under a stale epoch still validates, `validUntil == expiresAt` (future). The clamp tightens the window to the reservation's life; it does not break live reservations.
3. `test_epoch_stale_expiredReservation_nonMandatory_stillValidates` (:335) — scope guard: non-mandatory policy is NOT clamped; `validUntil` stays the caller anchor (+900). No regression for the default opt-in flow.
4. `test_reservationExpiry_view` (:350) — unit: unknown hash → 0; live → `expiresAt`; released → 0.

`tests/integration/EntryPointInclusion.t.sol` (1 new):
5. `test_t4ext_reservationExpiredStaleEpoch_rejectedAA32` (:641) — end-to-end through the real canonical EntryPoint: far-future caller anchor (+3500, proving the clamp — not the anchor — rejects), reserve (+600), validate OK, warp +601 with NO rollover, `handleOps` reverts `FailedOp(0, "AA32 paymaster expired or not due")`; nothing executes, sponsor not charged, reservation stays Pending until swept.

Result: **41/41 pass** in the two affected suites (`forge test --match-contract "MandatoryReservationTest|EntryPointInclusionTest"`).

Fail-on-old-code proven: the headline validUntil assertion was run as a probe against a pristine Phase 8.4 checkout (`git worktree`, HEAD `5be639f`) — it FAILED there (`validUntil 1700001501 != 1700000600`, i.e. the caller anchor, not the expiry) while the live-reservation control PASSED. The probe worktree was removed afterwards.

### 2.4 Documented deviation from the literal audit test

The audit's specified test — "expire a reservation, delay rollover, assert `hasValidReservation` returns false" — is NOT written as a passing test, because it cannot pass without reading `block.timestamp` on the validation path (a banned opcode; see §2.1). Instead, test 1 above asserts the honest pair: the view still reads true with a stale epoch (expected, documented residue) AND the op is nevertheless rejected via the clamped `validUntil`. Enforcement is proven at the admission level (the level that moves sponsor money), not at the view level. If the coordinator decides the view itself must read false, that requires the TIMESTAMP option (ii) and a deliberate T2-scanner disposition + safe-mode trade-off — a coordinator decision, not a sergeant guess.

Residual, unchanged and bounded: the `reservedForExcluding` view-level staleness (an expired own reservation still excluded, overstating available quota by ≤ 1 × `maxSpendPerTx`) is the same R6 residue Phase 8.3 accepted. Under the clamp it cannot cause an ADMITTED op for mandatory policies (admission requires passing the EntryPoint's `validUntil` check), so it is observable in views but not exploitable for admission.

## 3. Gas re-measurement (after the fix — floors NOT lowered)

`forge test --match-contract GasProfilesPhase84Test` (11 tests, all pass):
- Validate worst-case valid path: **260,170** (was 252,511; +7,659 from the extra `reservationExpiry` read) vs 300,000 floor — PASS, 39,830 gas (13.3%) headroom.
- PostOp worst-case valid path: **540,960** (was 540,810; +150, layout noise — `postOp` does not call the new read) vs 600,000 floor — PASS, 59,040 gas headroom.

## 4. Verification — commands and exit codes

| Check | Command | Result |
|---|---|---|
| Baseline (before work) | `forge test --fuzz-runs 1000` | 551 passed, 0 failed, 2 skipped (553 total), 31 suites, exit 0 |
| Affected forge suites | `forge test --match-contract "MandatoryReservationTest\|EntryPointInclusionTest"` | 41 passed, 0 failed, exit 0 |
| Gas profiles | `forge test --match-contract GasProfilesPhase84Test` | 11 passed, 0 failed, exit 0 |
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| SDK vitest (new file) | `cd sdk && npx vitest run test/stream-checkpoint.test.ts` | 3 passed, 0 failed, exit 0 |
| SDK vitest (full) | `cd sdk && npx vitest run` | 136 passed, 0 failed, 10 files, exit 0 |
| Dashboard typecheck | `cd app && npm run typecheck` | exit 0 |
| Dashboard build | `cd app && npm run build` | exit 0 (chunk-size warning only, pre-existing) |
| T2 TIMESTAMP scan | `python3 scripts/erc7562_timestamp_scan.py` | exit 0 — 35 occurrences, all classified, bytecode counts match; validation-reachable TIMESTAMP still exactly one (legacy 84-byte path, `GasPassPaymaster.sol:1432`) |
| ABI determinism | all four generators, run twice, `md5sum -c` | OK ×4 (second regeneration byte-identical) |
| Fail-on-old-code probe | probe test vs pristine `5be639f` worktree | headline FAILS on old code (validUntil = anchor), control PASSES; worktree removed |
| Full forge suite (final) | `forge test --fuzz-runs 1000` | **558 passed, 0 failed, 2 skipped (560 total), 32 suites, exit 0** |

## 5. Status

| Item | Status |
|---|---|
| F-STREAM-1 (HIGH) | **FIXED AND VERIFIED** — SDK candidate (a) implemented; end-to-end SDK test proves a stream-linked op validates AND settles with stream quota with no hand-placed checkpoint; negative control proves the caller is what makes quota visible. |
| F-EPOCH-1 (MEDIUM) | **FIXED AND VERIFIED** — validUntil clamp closes admission for stale-epoch expired reservations with stored state only (zero new validation TIMESTAMP); 5 new tests pass; fail-on-old-code proven. One documented deviation: the literal `hasValidReservation == false` unit test is not achievable without a banned opcode (see §2.4). |

## 6. Open / for the coordinator

- Full final `forge test --fuzz-runs 1000`: **558 passed, 0 failed, 2 skipped (560 total), 32 suites** — up from the 551/31 baseline by exactly the 5 new F-EPOCH-1 tests (+2 tests / +1 suite from concurrent follow-up work on the shared tree: `tests/regression/ContextDecodeFallthrough.t.sol` was being edited by another agent during this session — 2 tests, mtime inside this session — and was not a suite at baseline time; none of my files were touched by that work and none of its files were touched by mine).
- F-8.4-1 (defender stream-blind) still bounds stream-load-bearing VALIDATION; untouched here by design.
- Dashboard `checkpointStream()`-before-display wiring is not done (inspection client has no wallet); the exported helper is the wiring point.
- No SDK `rolloverHour()` call was added to `execute()`: the F-EPOCH-1 clamp closes the admission gap at contract level, so no extra transaction was imposed on every op. The `reservedForExcluding` view-level staleness remains as the documented R6 residual.
- The working tree as found was already dirty with uncommitted follow-up work (other sergeants' files, e.g. `PHASE_8_4_SERGEANT_3_FOLLOWUP_REPORT.md`, `tests/regression/Phase84FollowUpFixes.t.sol`); this work's files are listed in §1.2/§2.2 and the test files in §1.3/§2.3 — nothing else was touched.
