# Phase 8.3 — Implementation Report: P0 SDK Fix + ERC-7562 Remediation

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review
- **Deployment:** STRICTLY PROHIBITED — nothing deployed, no transactions sent, no private keys used
- **Mainnet:** STRICTLY PROHIBITED
- **Base:** Phase 8.2 architecture decision (B + A, in that order; C only as a time-boxed test)
- **Status:** The project remains **NOT READY FOR DEPLOYMENT** until the external infrastructure and live verification gates are independently cleared (see §8).

Work was done by three sergeants plus one focused follow-up agent (SDK 116-byte migration), coordinated and verified by the Phase 8.3 coordinator. All test counts in this report were re-run by the coordinator in Phase 6 (see `PHASE_8_3_TEST_RESULTS.md`).

Status labels used: **IMPLEMENTED**, **VERIFIED**, **PARTIALLY VERIFIED**, **BLOCKED**, **NOT TESTED**.

---

## 1. Phase 1 — SDK P0 Gas Estimation Fix — IMPLEMENTED, VERIFIED

**Requirement:** fix the mismatch between SDK gas-estimation placeholders (100,000 verification / 50,000 postOp) and the paymaster enforced gas floors (300,000 / 500,000).

**Root cause (confirmed in code, Phase 8.2 analysis):** the 100k/50k placeholders in `sdk/src/userOp.ts` predated the 300k/500k paymaster floors added by Phase 7 Finding 1; the SDK builder was never updated. Three failure paths, all loud and total: estimation reverted `PmVerificationGasTooLow(100000, 300000)` before signing; a below-floor estimate copied verbatim failed at submission; explicit below-floor config was silently accepted. Liveness blocker, not a fund-safety hole — no below-floor op could ever succeed.

### Files changed

| File | Change |
|---|---|
| `sdk/src/config.ts:64-65` | `PAYMASTER_VERIFICATION_GAS_FLOOR = 300_000n`, `PAYMASTER_POST_OP_GAS_FLOOR = 500_000n` — single source of truth, with a comment citing `contracts/GasPassPaymaster.sol:307,323` |
| `sdk/src/config.ts:334-344` | `resolveConfig()` rejects explicit gas limits below the floors with `ConfigurationError` naming the floor and paymaster constant — fail-fast at `init()`, never silently accepted |
| `sdk/src/userOp.ts` | Estimation request carries the floors; bundler estimates are clamped **up** to the floors after copying (above-floor estimates pass through verbatim — no padding); final fallbacks use the floors |
| `sdk/src/errors.ts` | Floor error messages extended with a "check the SDK's configured paymaster gas floors" hint (cosmetic, per analysis §4) |
| `sdk/src/bundler.ts` | Unchanged — stays a dumb client, per the analysis |

### Regression tests — 10/10 pass (`sdk/test/userop.test.ts`, mock bundler + mock chain, no anvil)

1. Estimation request carries ≥ floors
2. Bundler returns 0n → floors
3. Bundler returns old 100k/50k → clamped to floors
4. Above-floor 350k/550k → verbatim, never padded
5. Realistic measured 218,488/436,706 → clamped to floors
6. Explicit config below floor → `ConfigurationError` at `resolveConfig` (100k, 50k, 299,999, 499,999)
7. Explicit config at/above floor → passes through unchanged, no bundler call
8. Estimation revert decodes to typed `PaymasterGasFloorError` (`PM_VERIFICATION_GAS_TOO_LOW` / `PM_POST_OP_GAS_TOO_LOW`)
9. Guard test asserting constants === 300,000n/500,000n (deliberately brittle)
10. Other gas fields still filled verbatim from the bundler, no floor logic

Fixtures updated 100k/50k → 300k/500k. **Result: VERIFIED** — all three failure paths closed; the paymaster's security floors were never lowered.

---

## 2. Phase 2 — ERC-7562 Remediation R1–R10 — IMPLEMENTED, VERIFIED (with two documented residues)

Implemented per `ERC7562_REMEDIATION_DESIGN.md`. Full Foundry suite: **478 passed, 0 failed, 2 skipped, 26 suites** (`forge test --fuzz-runs 1000`, re-run by the coordinator). No existing test was skipped or had an assertion weakened — 14 existing tests were rewritten to the design-mandated R2/R3/R5/R6 mechanism, each still asserting the same security property through the new enforcement point.

| # | Status | Implementation | Evidence |
|---|---|---|---|
| R1 | IMPLEMENTED, VERIFIED | `paymasterData` 116 bytes (`abi.encode(policyId, validUntil)`). Dual-format acceptance with owner flag `legacyPaymasterDataAllowed` (default true) + `setLegacyPaymasterDataAllowed`; 84-byte legacy computes the old `now + validityWindow` anchor; any other length → `InvalidPaymasterData`. Harness defaults to 116-byte. SDK side now emits 116 bytes (see §2.1). | `contracts/GasPassPaymaster.sol:347,359,414,643,1097-1113`; T5 tests (5) in `tests/regression/ERC7562Remediation.t.sol` |
| R2 | IMPLEMENTED, VERIFIED | `checkEntitlement` is now TIMESTAMP-free (stored status + balance); new `checkEntitlementWithExpiry(policyId, user) → (bool, uint256 tokenExpiry)`; paymaster clamps `validUntil` to token expiry. Boundary: inclusion at exactly `tokenExpiry` passes (AA32), one second later fails — proven end-to-end via real EntryPoint (T4). | `contracts/GasPassRegistry.sol:640`; T3 tests; T4 in `tests/integration/EntryPointInclusion.t.sol` |
| R3 | IMPLEMENTED, VERIFIED | New `isPolicyActiveStored` (stored status only); auth check uses stored `granted` flag; expiry enforced only by the `validUntil` clamp. Time-aware `isPolicyActive`/`isAuthorized` kept for admin/dashboard/advisory. | `contracts/GasPassRegistry.sol:471`; T3 tests |
| R4 | IMPLEMENTED, VERIFIED (residue) | Stream-end clamp via new `streamEndTime()`; `accruedQuota` TIMESTAMP read **stays in validation by design** (money value, irreducible residue; drift ≤ rate × window, proven by T8). **Checkpoint-accrual fallback NOT built**, per design — pending live tracer verdict T13. | `contracts/GasStreamController.sol:340,380`; T8 tests (3) |
| R5 | IMPLEMENTED, VERIFIED | Stored epochs: `currentDay`, per-policy window epoch, `rollover()` / `rolloverWindow()` / `rolloverHour()` (permissionless, monotone-forward-only). Registry daily/window reads + `recordSpend` use stored buckets; defender attempt buckets use `_storedWindowIndex`; `getAttempts` fixed to read the same stored bucket (was reading the wall-clock bucket — a real bug found during test updates). Fail-closed staleness. | `contracts/GasPassRegistry.sol:496,509,525`; T6 tests (3) |
| R6 | IMPLEMENTED, VERIFIED | `Reservation.expiresEpoch` (hour bucket) on the struct, set in `reserve()`; `reservedForExcluding` compares the **stored hour epoch** (`registry.currentHour()` / `rolloverHour()`), not `block.timestamp`. Hour chosen over day (design offered either): reservations live at most 1 h (`MAX_RESERVATION_TTL` = 3600), so an hour bucket bounds the stale-exclusion window to ~1 h past expiry instead of ~1 day. Money bound unchanged (≤ 1 × `maxSpendPerTx` per reservation). | `contracts/SponsorshipReservation.sol:198,422,561`; T7 tests (2) |
| R7 | IMPLEMENTED, VERIFIED (code complete) | Staking mandatory, verified via Phase 4 `getDepositInfo` (mock + real etched EntryPoint). Mock EntryPoint now enforces the canonical stake lifecycle (delay, non-decreasing delay, withdraw-only-when-due). Staking itself is an ops action, not yet done. | `tests/helpers/GasPassHarness.sol`; T7 tests (2); §4 |
| R8 | IMPLEMENTED, VERIFIED | No contract change needed (Feature 2 `reserve()` + `markValidated()` already exist). Validation deducts other ops' reservations from quota/daily/budget. Proven by T11: with pre-reservation the 3rd op is refused at reserve *and* at validation; overshoot exactly 0. SDK client is §3. | T11 tests (2) |
| R9 | IMPLEMENTED, VERIFIED | `SpendSettledAfterRevoke(policyId, user, userOpHash, reason)` emitted from `postOp` after settlement; stored-status checks only (policy → auth → entitlement, first failure wins); all reads guarded; **never reverts, never skips `recordSpend`**. | `contracts/GasPassPaymaster.sol:467,1532`; R9 tests (3) |
| R10 | IMPLEMENTED, VERIFIED | Gas bound, allowlist, pinned-stream context, `validAfter`=0 untouched. `evaluateSponsorship` keeps `tx.gasprice` (advisory only); T12 proves validation is identical at 1 gwei vs 100 gwei. Floors re-measured (T9: validation 207,742 gas < 300k floor; postOp 381,550 gas < 500k floor). | T9 (1), T12 (1) |

### 2.1 SDK 116-byte migration (R1 completion, follow-up agent)

The SDK now emits 116-byte `paymasterAndData` on every build path. No contracts changed for this step; the legacy flag was **not** flipped.

| File | Change |
|---|---|
| `sdk/src/userOp.ts:176` | `encodePaymasterAndData(paymaster, pmVerif, pmPostOp, policyId, validUntil)` emits 116 bytes: paymaster (20) + verificationGasLimit (16) + postOpGasLimit (16) + `abi.encode(policyId, validUntil)` (64) |
| `sdk/src/userOp.ts:204` | `computeValidUntil(nowSeconds, validityWindowSeconds)`: `now + window`, window validated 60–3600, result validated to fit `uint48` |
| `sdk/src/userOp.ts:233` | `encodePaymasterData(policyId, validUntil)` returns 64-byte `abi.encode(policyId, validUntil)`; rejects a `validUntil` outside `uint48` |
| `sdk/src/userOp.ts:251` | `decodePaymasterData()` — inverse of the encoder, mirroring `_parseUserOp`'s `abi.decode(data[52:], (bytes32, uint48))`; rejects anything not exactly 64 bytes |
| `sdk/src/userOp.ts:367` | `buildUnsignedUserOp` sets the anchor once at op assembly; `paymasterData` is never mutated afterwards (gas estimation touches only gas limits), so the `userOpHash` is final over the final paymasterData |
| `sdk/src/config.ts:79-81` | `validityWindowSeconds` added (no config existed): default **900 s**, validated integer **60–3600** at `resolveConfig` (fail fast at `init()`), bounds matching the paymaster constructor (`GasPassPaymaster.sol:576`); `DEFAULT/MIN/MAX_VALIDITY_WINDOW_SECONDS` exported |
| `sdk/src/errors.ts:476` | `InvalidPaymasterData` message updated 84 → 116 bytes (legacy 84 noted as accepted only while the flag is true) |

**Anchor clock decision (documented, not a stopped step):** anchor clock = **chain time**, not local wall clock. The design says "the SDK clock"; the implementation anchors to the latest block timestamp (fetched alongside nonce/fees in `buildUnsignedUserOp`) because the EntryPoint enforces `validUntil` against chain time (AA32) — a skewed local clock could produce an already-expired or over-long anchor. Matches the reservation client's existing `chainNowSeconds()` precedent. Rationale is in the code comment at the fetch site and the `userOp.ts` header.

**Encoding verification (coordinator, independent):** `cast abi-encode "f(bytes32,uint48)" 0x0000…0001 1800000000` = `0x0000…0001` + `0x0000…6b49d200`; viem `encodeAbiParameters` (what the SDK uses) produces the **identical 64-byte hex**. The SDK test additionally asserts equality with viem `encodeAbiParameters`, i.e. exactly what `_parseUserOp` (`GasPassPaymaster.sol:1097-1113`) `abi.decode`s. Layout 20+16+16+64 = 116 confirmed byte-for-byte on the contract side; the anvil integration tests pass with 116-byte data through the real contract parser.

**`evaluateSponsorship` paymasterData — documented as advisory-only legacy output, not fixed to 116.** The contract returns 32-byte `abi.encode(policyId)`; it is **not consumed on any build path** (only surfaced via `GasPassInspector.evaluateSponsorship`). Documented at the SDK layer (`sdk/src/inspection.ts`, `sdk/src/types.ts`, `sdk/test/inspection.test.ts:192`) instead of changed.

### 2.2 Empirical correction — AA32, not AA22

The paymaster's `validUntil` is enforced by the canonical EntryPoint as **`FailedOp(0, "AA32 paymaster expired or not due")`**. AA22 is the *account's* own validationData window; AA32 is the *paymaster's*. The Phase 8.2 design doc's "AA22" phrasing for the paymaster window was wrong in this respect — the clamp mechanism itself is unaffected. The boundary is strict: inclusion at exactly `validUntil` succeeds; one second later reverts AA32. All paymaster-window AA22 phrasing was corrected in the design doc, the decision doc, and NatSpec/test comments (6 in `GasPassPaymaster.sol`, 5 in `GasPassRegistry.sol`, `IEntryPointV07.sol:151`, 8 test files). Deliberately kept: `IEntryPointV07.sol:117-120` and `tests/integration/EntryPointInclusion.t.sol:49`, which correctly state AA22 is the *account's* window.

### 2.3 New tests (44, all passing)

- `tests/regression/ERC7562Remediation.t.sol` — 28 tests: T1 (×2), T3 (×6), T5 (×5), T6 (×3), T7 (×2), T8 (×3), T9 (×1), T11 (×2), T12 (×1), R9 (×3)
- `tests/unit/DepositInfo.t.sol` — 10 tests (see §4)
- `tests/integration/EntryPointInclusion.t.sol` — 6 tests, all against the etched canonical EntryPoint bytecode (fixture codehash pinned): `test_t4_handleOpsExecutesOpWithinValidUntil`, `test_t4_handleOpsRejectsOpPastValidUntil`, `test_t4_handleOpsRejectsOpPastPolicyExpiryClamp`, `test_t4_handleOpsRejectsOpPastAuthExpiryClamp`, `test_t4_handleOpsAtExactlyValidUntilSucceeds`, `test_t4_realEntryPointDepositInfo`
- `scripts/erc7562_timestamp_scan.py` — NEW (T2). Disassembles compiled bytecode with `cast disassemble`, counts real TIMESTAMP opcodes, greps sources with enclosing function, classifies every occurrence, cross-checks bytecode count == source token count, exits 1 on any unclassified use or mismatch. Result: 33 tokens, 7 contracts, all classified (see `PHASE_8_3_SECURITY_AUDIT.md`).

### 2.4 Ambiguous design details — resolved or stopped on

- **R6 day-vs-hour bucket (resolved, design offered either):** hour chosen (see R6 above). One-line change to flip back to day if the coordinator disagrees — coordinator accepts hour (shorter stale window, same money bound).
- **Caller `validUntil == 0` / far-future (resolved per DP-2, documented in-test):** the paymaster does **not** reject a far-future anchor (no expiries → passes through, capped only at uint48.max). Enforcement is the EntryPoint's AA32 check + inclusion-time re-validation; the clamp only ever lowers `validUntil`. Tested explicitly (`test_t5_farFutureValidUntilPassesThroughDocumented`).
- **Checkpoint-accrual fallback (NOT built, per design):** pending live tracer verdict T13. Specified-but-unbuilt — a known open item, not a silent gap. Status: **OPEN** (see §8).
- **T13 live safe-mode verdict: NOT TESTED** (no Debug-API endpoint, no wallet/funding). The T2 scan names every TIMESTAMP validation can execute; it is not a safe-mode compliance claim.

---

## 3. Phase 3 — SDK Reservation Client (R8) — IMPLEMENTED, VERIFIED

### Files changed

| File | Change |
|---|---|
| `sdk/src/reservation.ts` (new) | `GasPassReservationClient`: `reserve()`, `getReservation()`, `hasReservation()`, `isActive()`, `reservedFor()`, `reservedForExcluding()`; lifecycle `markValidated()` (Pending→Reserved), `release()`, `releaseExpired()` (permissionless, client-side expiry pre-check against **chain time**), `markFailed()`, `sweepExpired()` (best-effort, per-hash outcomes, never throws overall) |
| `sdk/src/reservation-abi.generated.ts` (new) | Generated via new `sdk/scripts/generate-reservation-abi.mjs` (`npm run generate:reservation-abi`) |
| `sdk/src/userOp.ts` | `computeWorstCaseCost()` — verified exactly replicable off-chain: EntryPoint `maxCost` (`_getRequiredPrefund`: sum of all five gas limits × `maxFeePerGas`) equals the paymaster's `fullCost`, so worst-case = that product, no margin. `buildUnsignedUserOp` / `signUnsignedUserOp` split (API preserved); `executeSponsoredCall` reservation orchestration with `PreReservationHooks` |
| `sdk/src/client.ts` | `getReservationClient()` + pre-reservation in `execute()` |
| `sdk/src/errors.ts` | 12 new reservation codes + classes (`ReservationAlreadyExistsError`, `ReservationNotFoundError`, `ReservationInvalidStatusError`, `ReservationAmountError`, `ReservationExpiryError`, `ReservationNotConfiguredError`, `ReservationCallerNotAuthorizedError`, base `ReservationError`) and `ERROR_MAP` entries for all 15 reservation contract reverts |
| `sdk/src/index.ts` | New exports (floors, reservation client/types/errors, `computeWorstCaseCost`, `buildUnsignedUserOp`, `PreReservationHooks`) |
| `sdk/examples/local-deploy.ts` | Deploys `SponsorshipReservation`, wires `paymaster.setReservation()`, grants the reserver role to deployer and user EOAs |

**Pre-reservation is now the default SDK execution path.** `GasPass.execute()` resolves the reservation contract (config override, else paymaster `reservation()` — address(0) means "no layer", proceeds unreserved per paymaster semantics), reserves worst-case cost against the signature-independent userOpHash **before** signing/submission, `markValidated` after the bundler accepts (best-effort), `markFailed` if sign/submit fails before inclusion (best-effort, never masks the original error), and **never** marks failed on receipt timeout (the op may still settle). Opt-out: `execute(call, { reserve: false })` or `reservation.enabled: false`. Config: `reservation: { enabled (default true), address?, ttlSeconds (default 900, validated 1..3600) }`.

**Duplicate/replay protection:** client-side `hasReservation` check before any tx (terminal states included) + a per-(policy,user) async mutex serializing concurrent writes, so two in-flight reserves for the same hash cannot both reach the chain; the contract enforces the same rule on-chain (defence in depth).

**Two honest limits, documented in code:** (a) `reserve()` is a separate on-chain tx paid by the wallet account (not sponsored) and requires that account to hold the reserver role (owner `setReserver`) — otherwise the contract reverts `CallerNotReserver` (typed, names the fix); a plain user EOA cannot self-reserve for its smart account. (b) No live integration is claimed: all proofs are local (anvil + mock/fake bundler); the T13 live safe-mode verdict remains blocked on the Debug-API endpoint.

### Tests — 18/18 pass (`sdk/test/reservation.test.ts`, real contracts on anvil + in-process fake bundler)

Reserve creates Pending + commits quota (+ `expiresEpoch` check); duplicate → `AlreadyExists`; concurrent same-hash → one succeeds/one `AlreadyExists`; `markValidated` Pending→Reserved + second call `InvalidStatus`; `release` frees quota; `markFailed` frees quota + hash never re-reservable; expiry (`releaseExpired` fails early with `RESERVATION_NOT_EXPIRED`, succeeds after `evm_increaseTime`, `sweepExpired` per-hash outcomes); conflicting reservations (10×1 ETH fills the 10 ETH cap → 11th throws `RESERVATION_INSUFFICIENT_QUOTA`; >1 ETH throws `RESERVATION_EXCEEDS_MAX_SPEND`); validation (amount 0 / TTL out of range, no tx sent); unconfigured client (address 0); `computeWorstCaseCost` exact values; `execute()` default path (fake bundler submitting via real `handleOps`: reservation ends **Settled**, quota freed, `foo()` executes); submission-failure path (non-allowlisted `payMe`: reservation ends **Failed**, quota freed); `execute({reserve:false})` submits with no reservation.

**Reservation-ordering verification (follow-up agent):** traced `GasPass.execute()` → `executeSponsoredCall`: `buildUnsignedUserOp` (final 116-byte `paymasterData` + final hash) → `preReservation.reserve({userOpHash, worstCaseCost})` → sign → submit. The hash was never computed before `paymasterData` was final. Proven by a new test that re-hashes the submitted op and matches it to the reserved hash.

---

## 4. Phase 4 — EntryPoint Interface (`getDepositInfo`) — IMPLEMENTED, VERIFIED

### Files changed

| File | Change |
|---|---|
| `contracts/IEntryPointV07.sol:104,143` | `DepositInfo` struct + `getDepositInfo(address)`; also added `handleOps(...)` + file-level `error FailedOp(uint256 opIndex, string reason)` (needed for T4) |
| `contracts/GasPassPaymaster.sol:778` | Paymaster wrapper `getDepositInfo()` — fails closed with `EntryPointNotConfigured` on codeless EntryPoint |
| `tests/helpers/GasPassHarness.sol` | `MockEntryPoint.getDepositInfo` + canonical stake lifecycle (delay>0, non-decreasing delay, withdraw-only-when-due) + `handleOps` stub that reverts ("must never pretend to execute ops") |

**Verification evidence for `getDepositInfo`:**
- Canonical source fetched live from eth-infinitism/account-abstraction **v0.7.0**: `contracts/core/StakeManager.sol` (`getDepositInfo(address) public view returns (DepositInfo memory info)`) and `contracts/interfaces/IStakeManager.sol` (`struct DepositInfo { uint256 deposit; bool staked; uint112 stake; uint32 unstakeDelaySec; uint48 withdrawTime; }`). Matches the in-repo `scripts/FundPaymaster.s.sol` 5-tuple exactly.
- Selector confirmed locally via `cast sig "getDepositInfo(address)"` = **`0x5287ce12`**, matching the live Atlantic probe in the Phase 8.2 feasibility report; also asserted in-test (`test_depositInfo_selectorMatchesCanonicalV07`).
- **Live-behaviour proof against real bytecode:** `test_t4_realEntryPointDepositInfo` reads the record from the etched canonical EntryPoint (deposit 10 ether, staked, 1 ether stake, delay 3600).
- Fail-closed: codeless EntryPoint → `EntryPointNotConfigured`; reverting EntryPoint → propagates; truncated (3-byte) response → decode reverts. All tested.

### Tests — 10/10 pass (`tests/unit/DepositInfo.t.sol`)

`test_depositInfo_returnsDeposit`, `..._returnsStakeAfterAddStake`, `..._stakeLifecycleVisible`, `..._unstakedPaymaster`, `..._insufficientDepositVisible`, `..._zeroDepositVisible`, `..._entryPointNotConfigured`, `..._revertingEntryPointPropagates`, `..._truncatedResponseReverts`, `..._selectorMatchesCanonicalV07`.

**Known gap (OPEN, documented):** `FailedOp` is a file-level error, so it does **not** appear in the generated EntryPoint ABI (8 function entries only). The SDK implication is contained: `sdk/src/errors.ts:419` carries a hardcoded `sponsorshipErrorAbi` fragment including `FailedOp`/`FailedOpWithRevert`, and `matchAaReason` maps AA32 to `PaymasterValidationExpiredError`. Any future code decoding EntryPoint reverts via the *generated* ABI will fail to decode `FailedOp`. Recommend a generator change or a documented rule that EntryPoint errors are decoded only via `errors.ts`.

**Known gap (OPEN, documented):** `scripts/FundPaymaster.s.sol:14-15` still declares its own local `IEntryPointDepositInfo` interface duplicating the shared `getDepositInfo`. Fix is to delete the local interface and use `IEntryPointV07` (small script change; not made in this phase).

---

## 5. Phase 5 — Documentation Corrections — IMPLEMENTED, VERIFIED

All Phase 8.2 findings corrected (Sergeant 3):

| File | Correction |
|---|---|
| `docs/BUNDLER.md` | Rundler licence corrected to **LGPL-3.0 library / GPL-3.0 binaries** (was "Apache-2.0"); chain-spec now `block_gas_limit = 1000000000` (measured live) with `transaction_gas_limit` marked **UNMEASURED** (old 80M/16.7M placeholders removed, not copied); §5.2 compose now carries an explicit **experimental, time-boxed testnet-only** warning for `ENABLE_UNSAFE_FALLBACK=true` + `MIN_STAKE_VALUE=0`/`MIN_UNSTAKE_DELAY=0` with the six §A.7 conditions and the retire-when-safe-mode-answers rule; version note that v0.10.1 is one minor behind v0.11.0 (re-decide pin at install; v0.10.1 supports EP v0.6/v0.7 only) |
| `BUNDLER_COMPATIBILITY_MATRIX.md` | Licence row resolved to LGPL-3.0/GPL-3.0 (N1); Rundler EntryPoint row corrected to **v0.6/v0.7 only** for v0.10.1 (N4; the "v0.6–v0.9" claim was a secondary article, not reproduced). Alto's v0.6–v0.9 is per Pimlico's own guide and left as-is |
| `ATLANTIC_BUNDLER_FEASIBILITY.md` | "all 12 checked selectors" → **all 11** (N3; `simulateValidation` correctly absent) |
| `PHASE_8_2_ARCHITECTURE_DECISION.md` | AA22→AA32; §4 item 5 status **BLOCKED → DONE (Phase 8.3)** |
| `docs/ARCHITECTURE.md` | §2.2 steps 3–5 rewritten to the R1–R3 mechanism (stored status + `validUntil` clamp, no `block.timestamp` comparison); §2.4 `validUntil` = caller anchor clamped to policy/auth/token/stream-end; §2.5/§2.6 and §5.1 rows 1 & 8 now state the **pairwise bound AND the (N−1) × `maxSpendPerTx` N-op generalisation**; Invariants V & VII residuals corrected (see §7); §5.1 rows 4/6/7 residuals corrected; §5.2 "What is NOT assumed" bullet corrected; Invariant VII enforcement now cites `isPolicyActiveStored`. Invariants I/II were already corrected by Sergeant 2 — verified in diff |
| `UNSAFE_MODE_THREAT_MODEL.md` | S2 row corrected per T4; §A.5 reservation bullet corrected — **"DORMANT" → "ACTIVE BY DEFAULT in the SDK"**; token-expiry backstop gap marked **CLOSED (R2)**; `validUntil` clamp text updated to the 4-way clamp + caller anchor |
| `docs/GAS_REPORT.md` | New §11 with the T9 re-measurement (207,742 / 381,550, floors hold) and an explicit note that the §10 worst paths (218,488 / 436,706) were **not** re-measured post-redesign and remain the standing worst-path figures |
| `ERC7562_REMEDIATION_DESIGN.md` | AA22→AA32 corrected at all occurrences (headline, DP-2, R1/R2 rationale, §3.6 table, §3.8 step 9, T4 row) |
| `sdk/README.md` | **Rewritten by the coordinator (Phase 8.3):** status Phase 8.3 (120 tests); 116-byte `paymasterData` + `validUntil` anchor (default 900 s, 60–3600); gas floors as single source of truth (fail-fast + clamp-up); new Reservation section (pre-reservation default, honest limits, typed errors); settlement accounting corrected to reserve-inclusive (the pre-Finding-1 ~39% gap text removed — it is closed); tests table updated to 120 tests / 8 files; ABI regen instructions add `generate:reservation-abi` + determinism note; Rundler licence corrected; limitations updated (EntryPoint re-runs validation inside `handleOps`, (N−1) × bound, EVM evidence from Phase 8.1, per-tx gas limit UNMEASURED, safe-mode NOT claimed, checkpoint-accrual fallback pending T13) |

Historical Phase 8.1/8.2 reports were left untouched as dated records (their N1–N4 findings are the source of these corrections).

---

## 6. Phase 6 — Verification (coordinator) — VERIFIED

Full results in `PHASE_8_3_TEST_RESULTS.md`. Summary:

| Suite | Result |
|---|---|
| `forge build` | exit 0 (lint warnings only, pre-existing `vm.warp` style warnings) |
| `forge test --fuzz-runs 1000` | **478 passed, 0 failed, 2 skipped, 26 suites** (173.28 s) |
| Invariants | 2 suites, 2 test functions passed; 14 invariant assertions (9 core + 5 trust) |
| Attack Arena + adversarial | 3 suites, **36 tests passed** (AttackArena 10, RemediationAdversarial 17, ReservationRace 9) |
| T2 timestamp scan | exit 0 — 33 tokens, all classified, bytecode counts match |
| SDK `tsc --noEmit` | exit 0 |
| SDK `vitest run` | **120 passed, 0 failed, 8 files** |
| Dashboard `typecheck` / `build` | exit 0 / exit 0 (chunk-size warning only) |
| ABI reconciliation | SpendSettled 8 inputs incl. `postOpGasReserveCost` in both inspection + app ABIs; `getDepositInfo` present; `expiresEpoch` in reservation ABI; regeneration byte-identical (md5 OK ×4) |
| 116-byte encoding | Verified byte-for-byte by the coordinator (`cast abi-encode` == viem `encodeAbiParameters`) |
| SDK ↔ contract integration | Reservation + sponsored-call anvil round-trips pass with 116-byte data via real `handleOps` |

No assertions were reduced; no existing tests were skipped or loosened to obtain a passing result.

---

## 7. Phase 7 — Security Audit (Sergeant 3) — VERIFIED, with findings

Full audit in `PHASE_8_3_SECURITY_AUDIT.md`. Verdicts per area: TIMESTAMP opcode paths PASS (residue: legacy path + stream accrual only, both documented); ERC-7562 storage access / staking PASS (code complete; live stake is an ops action, still pending); `validUntil` clamping PASS; token expiry PASS; stream cancellation (R-1) / postOp PASS; reservation races PASS; budget / quota accounting PASS; postOp gas accounting PASS (T9: 381,550 < 500k); concurrent UserOperations PASS (bound proven T11); replay protection PASS; ABI sync PASS; SDK encoding/decoding **FINDING** (84-byte vs 116-byte mismatch at audit time — **closed by the follow-up migration agent**, verified byte-for-byte by the coordinator); safe-mode compliance claim **OPEN** (no live safe-mode verdict possible yet — T13 blocked on Debug-API endpoint + stake + funding).

**New audit finding F-1 (MEDIUM, docs only, fixed):** `ARCHITECTURE.md`'s "EntryPoint does not re-run validation" claim was wrong. §5.2 asserted validation "happens once, at bundler simulation / submission time" and Invariants V/VII + §5.1 rows 4/6/7 claimed a revocation/transfer/pause/expiry landing between validation and inclusion could still be included. That is false: the EntryPoint executes `validatePaymasterUserOp` inside `handleOps` at inclusion and re-checks stored state fresh. Proof is airtight from T4 itself — in `test_t4_handleOpsRejectsOpPastPolicyExpiryClamp` the op carries caller `validUntil = now+900` with policy expiry `now+100`; after warp +101, `handleOps` reverts AA32, which is only possible if the paymaster computed the clamp *inside* `handleOps`. Consequence: the validation-vs-inclusion window is **closed for state changes** (revoke/pause/transfer/expiry between simulation and inclusion → inclusion fails, sponsor not charged); what remains is the concurrent-op N-op race and `validUntil` mempool staleness. Corrected in ARCHITECTURE.md §4 V/VII, §5.1, §5.2 and UNSAFE S2. Honesty note: T4 directly tests only the expiry cases; pause/revoke/transfer-between-simulation-and-inclusion are implied by the same mechanism but have no direct T4 test — recommend adding T4-extension tests for those three cases before claiming the point as tested rather than mechanism-proven.

**Other audit findings (LOW, comment-only, fixed):** F-2 (`_checkPolicyAndAuthorization` NatSpec contradicted `_entitlementStatus` — fixed to state the R2 behaviour); F-3 (`_debitStream` comment "bounded by one maxSpendPerTx" — now states pairwise + (N−1) ×). Two minor open notes: `SelfDefendingController` interface comment says `recordAttempt` is "called by the paymaster on EVERY validation" — it is actually called from `postOp` only (`GasPassPaymaster.sol:1516`); `evaluateSponsorship` still returns legacy 32-byte `paymasterData` (documented as advisory-only legacy output, §2.1).

---

## 8. Remaining open items / what must change before the first live UserOperation

| # | Item | Status | Next action |
|---|---|---|---|
| 1 | Legacy flag flip (`setLegacyPaymasterDataAllowed(false)`) | **OPEN** | Requires an on-chain owner transaction after deployment — prohibited in this phase. Only after the SDK emits 116-byte data (done) and the deployment exists. Flipping it first would brick every current SDK build with `InvalidPaymasterData`. |
| 2 | Checkpoint-accrual fallback (R4) | **OPEN** | Specified but unbuilt; pending live tracer verdict T13. If the tracer rejects the `_accruedTotal` TIMESTAMP residue, build it. |
| 3 | T13 live safe-mode verdict | **BLOCKED** | Needs a Debug-API endpoint (user: ZAN credits or Alchemy key), a testnet wallet + PHRS (deploy ≈0.0165 PHRS, deposit, ≥1 PHRS stake, builder float), and the R1–R10 implementation (done). |
| 4 | SDK P0 gas fix | **DONE** | Nothing further; blocks the first UserOp in *every* mode if unfixed — now fixed. |
| 5 | ERC-7562 redesign R1–R10 + tests T1–T12 | **DONE** | Nothing further locally; live tracer verification (T13) remains. |
| 6 | SDK reservation client | **DONE** | Active by default in the SDK. |
| 7 | `getDepositInfo` in `IEntryPointV07.sol` | **DONE** | Nothing further; live stake itself is an ops action. |
| 8 | Doc corrections | **DONE** | Nothing further in this phase. |
| 9 | `FailedOp` in generated EntryPoint ABI | **OPEN** | Generator change or documented rule that EntryPoint errors are decoded only via `errors.ts`. Contained today (see §4). |
| 10 | `FundPaymaster.s.sol` duplicate interface | **OPEN** | Delete the local `IEntryPointDepositInfo` and use `IEntryPointV07` (small script change). |
| 11 | T4-extension tests (pause/revoke/transfer between simulation and inclusion) | **OPEN** | Add before claiming F-1's point as tested rather than mechanism-proven. |
| 12 | GAS_REPORT worst paths re-measure | **OPEN** | §10 worst paths (218,488 / 436,706) not re-measured post-redesign; T9 (207,742 / 381,550) is the current measured figure. |
| 13 | External blockers (unchanged) | **BLOCKED** | B1 competition link/source; B2 testnet deployer wallet (secure channel, never chat); B3 PHRS funding; B4/B5 bundler + Debug-API endpoint; B6/B7 live PUSH0 + ERC-1155 proof (needs B2+B3); B8 live EntryPoint round-trip (needs B4, B2+B3); B9 live bundler test; environment blocker (alternate RPC accepting block-hash objects); B14 git remote URL. |

**No live Pharos testnet evidence exists beyond the read-only RPC probes documented in the Phase 8.2 feasibility report.** No safe-mode compliance is claimed. No live integration is claimed from local simulations. Unsafe mode remains explicitly experimental and time-boxed and was **not** enabled.
