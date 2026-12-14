# Phase 8.3 — Security Audit: ERC-7562 Remediation + SDK P0 Fix

- **Date:** 2026-12-07
- **Auditor:** Phase 8.3 Sergeant 3 (fresh audit of the remediated code), with coordinator re-verification
- **Scope:** All Phase 8.3 code changes — contracts (`GasPassPaymaster.sol`, `GasPassRegistry.sol`, `GasStreamController.sol`, `SponsorshipReservation.sol`, `SelfDefendingController.sol`, `IEntryPointV07.sol`), SDK (`config.ts`, `userOp.ts`, `client.ts`, `errors.ts`, `reservation.ts`, `index.ts`, `inspection.ts`, `types.ts`), and the SDK 116-byte migration (follow-up agent)
- **Mode:** Local only. No deployment, no transactions, no private keys, no Mainnet, no unsafe-mode enablement.
- **Status:** The project remains **NOT READY FOR DEPLOYMENT**.

This audit does not claim live safe-mode compliance: no live tracer verdict (T13) exists yet, and none can exist until a Debug-API endpoint, a testnet wallet, and PHRS funding are available.

---

## 1. Verification runs (auditor, independently re-run)

| Check | Result |
|---|---|
| T2 timestamp scan (`scripts/erc7562_timestamp_scan.py`) | **Exit 0 — 33 `block.timestamp` tokens across 7 contracts, all classified; bytecode TIMESTAMP counts match source counts exactly** (NFT 1, Paymaster 2, Registry 9, Stream 4, Defender 5, Reservation 5, TrustRegistry 7). Validation-path residue is exactly two items: `GasPassPaymaster.sol:1345` `_packValidationData` legacy-84-byte path only, and `GasStreamController.sol:383` `_accruedTotal` (R4 irreducible residue). Coordinator re-ran T2: exit 0, same result. |
| Full Foundry suite, `--fuzz-runs 1000` | **478 passed, 0 failed, 2 skipped, 26 suites — three consecutive runs, identical** (auditor). Coordinator re-ran: **478/0/2, 26 suites, 173.28 s**. Matches Sergeant 2's claimed 478/0/2. |
| SDK typecheck + Vitest | **`tsc --noEmit` 0 errors; Vitest 111 passed, 0 failed, 8 files — twice** (auditor, before the 116-byte migration). Coordinator re-ran after the migration: **120 passed, 0 failed, 8 files**. |
| T9 gas (single test, `-vv`) | **Validation 207,742 gas (< 300k floor); postOp 381,550 gas (< 500k floor)** — matches Sergeant 2's claim exactly. |
| ABI sync | **PASS.** Fresh `forge build`, then all four generators (`sdk generate:abis`, `generate:inspection-abis`, `generate:reservation-abi`, `app generate:abis`); second regeneration byte-identical (md5 OK). Coordinator re-verified: regeneration byte-identical (md5 OK ×4). All new items present: `expiresEpoch` (reservation ABI), `getDepositInfo` (inspection + app ABIs), `legacyPaymasterDataAllowed`, `SpendSettledAfterRevoke`, `checkEntitlementWithExpiry`, `streamEndTime`, `rollover`/`currentHour`/`isPolicyActiveStored`. |
| 116-byte encoding | **PASS (coordinator, after the migration).** `cast abi-encode "f(bytes32,uint48)" 0x0000…0001 1800000000` == viem `encodeAbiParameters` output, byte-for-byte; SDK test asserts the same equality; anvil integration passes with 116-byte data through the real contract parser. |

## 2. The 7 known gaps — verdicts

1. **116-byte `paymasterData` not in SDK — CONFIRMED OPEN at audit time; CLOSED after the follow-up migration.** At audit time the SDK still emitted 84 bytes (`sdk/src/userOp.ts:154-176` `encodePaymasterAndData`, `encodePaymasterData` returning just `policyId`; no `validUntil` anywhere in the SDK build path). Contract side was correct: `PAYMASTER_AND_DATA_LENGTH = 116`, `LEGACY = 84`, `legacyPaymasterDataAllowed = true` (default), `onlyOwner` flag flip (`GasPassPaymaster.sol:643`). The follow-up agent implemented the migration: `encodePaymasterAndData`/`encodePaymasterData` now emit 116 bytes with `validUntil = chainNow + validityWindowSeconds` (default 900 s, 60–3600); `buildUnsignedUserOp` sets the anchor once; reservation hashes the final 116-byte op; Vitest 111 → 120, all passing. **What remains before legacy is disabled:** only the flag flip itself (`setLegacyPaymasterDataAllowed(false)`) — an on-chain owner transaction, prohibited in this phase. Flipping it first would brick every current SDK build with `InvalidPaymasterData`. Risk while the flag is true: legacy ops execute TIMESTAMP in validation and are safe-mode-incompatible by design (documented, time-boxed).
2. **ABI-sync hazard — PASS.** Regeneration is deterministic and current. The hazard remains a process risk (any future struct change must re-run the four generators — the `expiresEpoch` incident proves it breaks silently otherwise), but the files are in sync now.
3. **AA32, not AA22 — VERIFIED and CORRECTED.** Empirical proof: T4 tests expect `FailedOp(0, "AA32 paymaster expired or not due")` against etched canonical EntryPoint v0.7.0 bytecode (codehash-pinned fixture) and pass; the live Atlantic `eth_getCode` error strings include "AA32 paymaster expired or not due" (`docs/BUNDLER.md` §3). All paymaster-window AA22 phrasing corrected (§2 of the implementation report).
4. **Checkpoint-accrual fallback — OPEN, recorded, not built.** Zero matches for `accruedCheckpoint`/`poke()` in contracts, SDK, or tests. It stays a specified-but-unbuilt R4 fallback pending the T13 live tracer verdict. Not a silent gap.
5. **FailedOp absent from generated EntryPoint ABI — CONFIRMED, impact mitigated.** `FailedOp` appears 0 times in all three generated ABI files (it is a file-level error in `IEntryPointV07.sol`, so `forge`-generated ABIs omit it). **SDK implication is contained:** `sdk/src/errors.ts:419` carries a hardcoded `sponsorshipErrorAbi` fragment including `FailedOp`/`FailedOpWithRevert`, and `matchAaReason` maps AA32 to `PaymasterValidationExpiredError` (`errors.ts:771`). Any future code decoding EntryPoint reverts via the *generated* ABI (e.g. viem `decodeErrorResult` against `inspection-abis.generated.ts`) will fail to decode `FailedOp`. OPEN — recommend a generator change or a documented rule that EntryPoint errors are decoded only via `errors.ts`; generated code was not changed, as that needs a decision.
6. **FundPaymaster duplicate interface — CONFIRMED.** `scripts/FundPaymaster.s.sol:14-15` still declares its own local `IEntryPointDepositInfo` duplicating the shared `getDepositInfo` now in `contracts/IEntryPointV07.sol`. OPEN — fix is to delete the local interface and use `IEntryPointV07` (small script change; not made — scripts were out of the audit scope).
7. **Flakiness — NO FLAKINESS FOUND.** Three consecutive full `--fuzz-runs 1000` runs: **478/0/2 every time** (26 suites). Sergeant 1's 3 flaky time/warp failures did not reproduce; Sergeant 2's clamp rewrites (T1/T6-style assertions) appear effective. Coordinator's independent run: 478/0/2. No rerun variance to report.

## 3. New audit finding from this review (substantive, doc-level)

**F-1 — ARCHITECTURE.md's "EntryPoint does not re-run validation" claim was wrong; corrected (MEDIUM, docs only).** §5.2 asserted validation "happens once, at bundler simulation / submission time" and Invariants V/VII + §5.1 rows 4/6/7 claimed a revocation/transfer/pause/expiry landing between validation and inclusion could still be included. That is false: the EntryPoint executes `validatePaymasterUserOp` inside `handleOps` at inclusion and re-checks stored state fresh. Proof is airtight from T4 itself — in `test_t4_handleOpsRejectsOpPastPolicyExpiryClamp` the op carries caller `validUntil = now+900` with policy expiry `now+100`; after warp +101, `handleOps` reverts AA32, which is only possible if the paymaster computed the clamp *inside* `handleOps`. Consequence: the validation-vs-inclusion window is **closed for state changes** (revoke/pause/transfer/expiry between simulation and inclusion → inclusion fails, sponsor not charged); what remains is the concurrent-op N-op race and `validUntil` mempool staleness. Corrected in ARCHITECTURE.md §4 V/VII, §5.1, §5.2 and UNSAFE S2. **Honesty note:** T4 directly tests only the expiry cases; pause/revoke/transfer-between-simulation-and-inclusion are implied by the same mechanism (validation executes inside `handleOps`) but have no direct T4 test — recommend adding T4-extension tests for those three cases before claiming the point as tested rather than mechanism-proven.

## 4. Audit findings by area

- **F-2 (LOW, fixed — comment only):** `GasPassPaymaster.sol` `_checkPolicyAndAuthorization` NatSpec said "an expired entitlement fails here", contradicting both `_entitlementStatus` (returns `(true, expiry)`; expiry enforced only by the clamp) and the following sentence. Fixed to state the R2 behaviour.
- **F-3 (LOW, comment only, fixed):** `GasPassPaymaster.sol` `_debitStream` comment said the concurrent-drain race is "bounded by one maxSpendPerTx" — now states pairwise + (N−1) ×.
- **116-byte encoding verification — PASS.** Independent check: `cast abi-encode "f(bytes32,uint48)" 0x…01 1700000900` → `0x…0001` + `0x…6553f484` (64-byte `abi.encode(policyId, validUntil)`); contract parses `[52:84]` as `policyId`, `[84:116]` as `uint48` via `abi.decode` (`_parseUserOp`, `GasPassPaymaster.sol:1097-1113`); harness builds identically (`abi.encodePacked(paymaster, uint128, uint128, abi.encode(policyId, validUntil))`, `GasPassHarness.sol:324-333`); T4/T5 tests pass end-to-end through canonical EntryPoint bytecode. Layout 20+16+16+64 = 116 confirmed byte-for-byte on the contract side. (At audit time the SDK side could not be verified the same way because it did not emit the format yet — gap 1, now closed by the migration and re-verified by the coordinator.)
- **R1/R2/R3 — PASS.** Dual-format parse with exact-length gating, `InvalidPaymasterData` otherwise; caller `validUntil` never trusted alone (clamped to all four expiries in `_packValidationData`); `checkEntitlementWithExpiry` returns `(bool, tokenExpiry)` with no TIMESTAMP branch; `isPolicyActiveStored` + stored `granted` flag used on the validation path (time-aware `isAuthorized`/`isPolicyActive` survive only in advisory `evaluateSponsorship`, where TIMESTAMP is allowed — verified `GasPassPaymaster.sol:864,868,877` are inside that function). T1/T3/T5 tests pass.
- **R4 — PASS with documented residue.** `streamEndTime()` clamp present (`GasStreamController.sol:340`, paymaster `_streamEndTime` fail-soft to 0 on missing/codeless controller — degrades to pre-R4, documented); `accruedQuota` TIMESTAMP read stays in validation by design (T2: `_accruedTotal:383`); drift bounded `rate × window`; T8 tests pass.
- **R5 — PASS.** Stored `currentDay`/`currentHour`/`_currentWindowEpoch`, permissionless monotone-forward-only `rollover()`/`rolloverWindow()`/`rolloverHour()`; `recordSpend` writes into stored buckets (same index validation reads); defender `_checkRateLimit`/`recordAttempt` share `_storedWindowIndex`. Staleness is fail-closed for spending buckets. T6 tests pass. Rollover-monitor liveness remains an ops dependency (documented, not a code gap).
- **R6 — PASS with documented bounded fail-open.** `reservedForExcluding` compares stored hour epoch vs `expiresEpoch` (`SponsorshipReservation.sol:582`); stale-epoch fail-open ≤ 1 × `maxSpendPerTx` per own-reservation, closed by `releaseExpired` sweep; other ops' expired reservations are never excluded. T7 tests pass.
- **R7 — PASS (code complete; staking itself is an ops action, not yet done).** `getDepositInfo` added to `IEntryPointV07.sol` (selector `0x5287ce12`, verified vs canonical v0.7.0 `IStakeManager`); paymaster wrapper `getDepositInfo()` fails closed with `EntryPointNotConfigured` on codeless EntryPoint; T4 proves deposit/stake read against real bytecode (10 ether deposit, 1 ether stake, delay 3600).
- **R8 — PASS.** `sdk/src/reservation.ts` (`GasPassReservationClient`) + `client.ts:270-300` `execute()` pre-reserves worst-case cost before signing by default, aborts on reservation failure (never silently falls back), `markValidated` after bundler acceptance, `markFailed` on submission failure. 18/18 reservation tests pass (part of the 111 at audit time; 120 after the migration).
- **R9 — PASS.** `SpendSettledAfterRevoke` emitted from `_detectRevocation`, which runs **after** settlement in `postOp`, never reverts (all reads try/catch-guarded), never skips `recordSpend`; `SpendSettled` emitted last. Verified `postOp` order: `_debitStream` (reverts on cancelled — R-1, known Finding-1 trade-off, spend unrecorded in both ledgers but loud) → `recordSpend` (try/catch + `SpendRecordFailed`) → reservation settle best-effort → defender best-effort → `_detectRevocation` → `SpendSettled`.
- **R10 — PASS.** `validAfter` stays 0 (`validationData = validUntil << 160`); gas bound + allowlist bodies untouched by the sergeants' diff (0 diff lines touch `_checkGasBoundAndCost`/`_checkAllowlist`); pinned-stream context + postOp reserve intact; `evaluateSponsorship` keeps `tx.gasprice` advisory-only. **Minor note (LOW, open):** `SelfDefendingController` interface comment says `recordAttempt` is "called by the paymaster on EVERY validation" — it is actually called from `postOp` only (`GasPassPaymaster.sol:1516`); loose wording, not a behaviour issue. **Minor note (LOW, open):** `evaluateSponsorship` still returns legacy 32-byte `paymasterData` (`abi.encode(policyId)`); no SDK build-path consumption found (only a comment reference in `client.ts`), but it should be moved to the 116-byte format (or documented as advisory-only legacy output) when the SDK migrates — the migration agent documented it as advisory-only legacy output (`sdk/src/inspection.ts`, `sdk/src/types.ts`, `sdk/test/inspection.test.ts:192`).
- **Budget/quota accounting, reservation races, replay — PASS.** T7/T11 tests pass (3-op overshoot bounded by 2 × `maxSpendPerTx`; 0 overshoot with pre-reservation); `reserve()` reverts on any non-`None` status for a hash (hash-once-ever, `SponsorshipReservation.sol:388`); paymaster `settled[userOpHash]` idempotency + EntryPoint nonce cover replay.
- **SDK P0 gas fix — PASS.** Floors as single source of truth in `config.ts:64-65`, fail-fast `ConfigurationError` below floor, estimation-request substitution + final fallbacks + bundler-estimate clamp-up in `userOp.ts`; 10 regression tests pass.

## 5. Audit verdicts per area

| Area | Verdict |
|---|---|
| TIMESTAMP opcode paths | PASS (residue: legacy path + stream accrual only, both documented) |
| ERC-7562 storage access / staking | PASS (code complete; live stake is an ops action, still pending) |
| `validUntil` clamping | PASS |
| Token expiry | PASS |
| Stream cancellation (R-1) / postOp | PASS |
| Reservation races | PASS |
| Budget / quota accounting | PASS |
| postOp gas accounting | PASS (T9: 381,550 < 500k) |
| Concurrent UserOperations | PASS (bound proven T11) |
| Replay protection | PASS |
| SDK encoding/decoding | **PASS after migration** (was FINDING at audit time — 84-byte vs 116-byte mismatch; closed by the follow-up agent, byte-for-byte verified by the coordinator) |
| ABI sync | PASS |
| Safe-mode compliance claim | **OPEN** — no live safe-mode verdict possible yet (T13 blocked on Debug-API endpoint + stake + funding); nothing in this audit claims live integration |

## 6. Open items for the parent/user (no action taken by the auditor)

1. The legacy-flag flip sequencing (gap 1 residue) — flip only after deployment, via an on-chain owner transaction.
2. `FailedOp` in generated ABIs (gap 5).
3. `FundPaymaster.s.sol` duplicate interface (gap 6).
4. Checkpoint-accrual fallback pending T13 (gap 4).
5. T4-extension tests for pause/revoke/transfer between simulation and inclusion (F-1 honesty note).
6. Re-measure GAS_REPORT worst paths post-redesign.

No production code was changed beyond the approved design and the comment/doc corrections above; no security control, expiry, quota, budget, stream-wiring, or reservation-accounting check was weakened — the full suite (478/0/2, fuzz 1000, ×3 runs by the auditor plus an independent coordinator run) and SDK suite (111/111 at audit time, 120/120 after the migration) are green.
