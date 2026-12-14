# ABI & Error Reconciliation — Pharos GasPass, Phase 7.2

**Date:** 2026-12-07 · **Author:** Sergeant 2 (Phase 7.2) · **Scope:** Solidity custom
errors → Foundry artifacts → generated ABIs → SDK decoder → dashboard rejection
reference; plus the `SpendSettled` event fragment and the postOp accounting path.

**Method:** every claim below was produced by reading the actual repository and
running checks against it — no generated file was assumed to be the source of
truth. The cross-layer comparison was run by `/tmp/reconcile.mjs` (Node +
viem from `sdk/node_modules`): it parses the `error` declarations out of
`contracts/*.sol`, computes each selector as `keccak256("Name(t1,t2,…)")`,
and compares them against the Foundry artifacts in `out/`, the generated
ABIs (`sdk/src/abis.generated.ts`, `sdk/src/inspection-abis.generated.ts`,
`app/src/abis.generated.ts`), the SDK `ERROR_MAP` in `sdk/src/errors.ts`,
and the dashboard reference (`app/src/rejections.ts`,
`app/src/rejections-reconciliation.ts`). Full raw output:
`/tmp/reconcile-full.txt` (kept on the agent VM, not in the repo).

**Verdict:** the layers agree after the fixes made during this phase. Two
Phase 7.1 findings are closed (stale `SpendSettled` fragment, unmapped
Finding 1 errors), one audit count is corrected (82 → 84 / 101), one
stale generated file was proven and regenerated, and the dashboard now
lists all 34 SDK codes so no known typed error renders as a generic
`UNKNOWN_ERROR`.

**Concurrent work note:** while this task ran, another agent landed the
SDK-side fixes this reconciliation covers (the `status.ts` 8-field
fragment + `postOpGasReserveCost` field, the `errors.ts` Finding 1
mappings + `InvalidStatusTransition` index fix, `spend-settled.test.ts`,
the `errors.test.ts` additions, and the corrected `sponsored-call.test.ts`
assertions). This report **verifies** that work rather than duplicating
it: every fix below was re-checked independently against the contract
source and artifacts, and the new tests were run (see §7).

---

## 1. Verified counts — the audit's "82" is corrected

| File | `error` declarations |
|---|---|
| `GasPassNFT.sol` | 4 |
| `GasPassPaymaster.sol` | **38** (audit said 36 — see below) |
| `GasPassRegistry.sol` | 13 |
| `GasStreamController.sol` | 11 |
| `SelfDefendingController.sol` | 11 |
| `SponsorshipPolicy.sol` (SponsorshipPolicyLib) | 7 |
| **Six-file subtotal (audit scope)** | **84, not 82** |
| `SponsorshipReservation.sol` | 15 |
| `TrustRegistry.sol` | 2 |
| `IEntryPointV07.sol` / `ISponsorshipAdapter.sol` | 0 / 0 |
| **Repo-wide total** | **101** |
| Distinct error names repo-wide | 92 |

**Count correction.** The Phase 7.1 audit counted the paymaster at 36; the
paymaster declares **38** (verified by `grep -cE '^\s*error [A-Za-z0-9_]+\('`
and by the per-line listing in the reconciler output). The two extra
declarations are `ReservationNotConfigured()` and `ReservationReadFailed
(bytes32,address)` — the reservation-integration errors at
`GasPassPaymaster.sol:470,474`. The six-file subtotal is therefore **84**,
and the repo-wide total is **101**. The dashboard reconciliation file
(`app/src/rejections-reconciliation.ts`) has been updated to 84 / 101.

**Scope note.** The audit's six-file scope omits `SponsorshipReservation.sol`
(15) and `TrustRegistry.sol` (2) entirely. Those 17 declarations were never
reconciled anywhere before this report; §5 accounts for all of them.

## 2. Contract source vs Foundry artifacts — PASS

For every contract, **all source declarations are present in the compiled
artifact** (`missingInArt=[]` for all 10 files). The artifacts contain
*extra* errors, all explained, none a drift:

| Artifact extra errors | Explanation |
|---|---|
| `AccessControlBadConfirmation`, `AccessControlUnauthorizedAccount`, `ERC1155*` (9), `EnforcedPause`, `ExpectedPause`, `ReentrancyGuardReentrantCall` | Inherited OpenZeppelin errors (NFT / Pausable / ReentrancyGuard / AccessControl). Not project errors; not decoded by the SDK, correctly. |
| `OwnableInvalidOwner`, `OwnableUnauthorizedAccount` | Inherited Ownable errors (paymaster, stream, reservation). Same as above. |
| `ComponentCapExceedsMaxGas`, `ExpiryInPast`, `WindowWithoutLimit`, `ZeroMaxGasPerTx`, `ZeroPaymaster`, `ZeroSponsor` in the **registry** artifact | `SponsorshipPolicyLib` errors pulled into the registry artifact via the library. They are declared in `SponsorshipPolicy.sol` and counted there (7), not double-counted. |

`forge build` was re-run during this phase; the artifacts above are current
with `contracts/*.sol`.

## 3. Generated ABIs vs artifacts

| Generated ABI | Errors | Artifact | Result |
|---|---|---|---|
| SDK `gasPassPaymasterErrorsAbi` | 43 | 43 | **PASS after regeneration (was 41 — STALE, see below)** |
| SDK `gasPassRegistryErrorsAbi` | 21 | 21 | PASS |
| SDK-inspection `gasPassPaymasterAbi` | 43 | 43 | **PASS after regeneration (was 41 — STALE)** |
| SDK-inspection stream / NFT / defender | 14 / 16 / 16 | 14 / 16 / 16 | PASS |
| App `gasPassPaymasterAbi` | 43 | 43 | PASS (was already current) |
| App registry / stream / NFT / defender / trust / reservation | 21 / 14 / 16 / 16 / 4 / 17 | same | PASS |

**Proven staleness (SDK generated files).** At task start the SDK generated
files lagged the artifacts: `gasPassPaymasterErrorsAbi` had 41 errors vs the
artifact's 43 — `ReservationNotConfigured()` and `ReservationReadFailed
(bytes32,address)` were missing — and `inspection-abis.generated.ts` was
likewise missing the reservation wiring (`reservation` getter,
`setReservation`, `ReservationContractUpdated`, …). The audit's §8 claim
that the SDK generated ABIs were "CURRENT (not stale)" does not hold
against the current artifacts. Regenerating (allowed: generated files
only — `npm run generate:abis` + `npm run generate:inspection-abis` in
`sdk/`, `npm run generate:abis` in `app/`) changed the two SDK files and
nothing in `app/`; a second regeneration is a no-op (idempotent), and
`forge build` before regenerating changed nothing — so the regenerated
files are current with the contracts. **No SDK source file was edited by
the regeneration.**

## 4. `SpendSettled` event — all layers agree

Contract (`GasPassPaymaster.sol:384-401`, 8 fields):

```
event SpendSettled(
  bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash,
  PostOpMode mode, uint256 actualGasCost, uint256 streamPortion,
  uint256 basePortion, uint256 postOpGasReserveCost)
```

| Layer | Fragment | topic0 |
|---|---|---|
| Contract artifact (`out/GasPassPaymaster.sol/…`) | 8 fields | `0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216` |
| Generated ABI (`sdk/...inspection-abis.generated.ts`, `app/...abis.generated.ts`) | 8 fields | `0xda666127…` ✓ |
| SDK hand-written fragment (`sdk/src/status.ts:62`) | 8 fields | `0xda666127…` ✓ (was 7 fields / `0x2424b296…` in Phase 7.1) |
| Dashboard hand-written fragment (`app/src/adapters/liveAdapter.ts:97`) | 8 fields | `0xda666127…` ✓ (fixed in Phase 7.1) |

The stale 7-field topic0 `0x2424b29638bfb6e195259b762f1dd718a65472e7c0ebe923125a368cddcf5846`
matches no real settlement log. These are the **only two** hand-written ABI
fragments in the dashboard and the only hand-written event fragment in the
SDK (`USER_OPERATION_EVENT` is the canonical EntryPoint v0.7 fragment in
both). Verified by an independent decode round-trip (`/tmp/verify-dashboard-decode.mjs`):
a log encoded with the generated ABI decodes through the dashboard fragment
with all 8 fields, `actualGasCost + postOpGasReserveCost == streamPortion +
basePortion == 1,050,000` on the audit's test vector (1,000,000 + 50,000).

## 5. SDK decoder mapping — 40 names → 34 codes

`ERROR_MAP` in `sdk/src/errors.ts` has **42 entries**: 40 contract error
names + the EntryPoint `FailedOp` / `FailedOpWithRevert` wrappers.
`GasPassErrorCode` has **34 keys** (was 32 in Phase 7.1).

**Closed in this phase (verified, not just claimed):**

| Gap (Phase 7.1) | Fix verified |
|---|---|
| `PmPostOpGasTooLow` / `PmVerificationGasTooLow` fell through to `UNKNOWN_ERROR` | Mapped to dedicated codes `PM_POST_OP_GAS_TOO_LOW` / `PM_VERIFICATION_GAS_TOO_LOW` via a new `PaymasterGasFloorError` class (`errors.ts:455-467`). Arg indices verified against the contract: `(uint256 declared, uint256 floor)` → `a[0]`/`a[1]`. Decoder tests in `sdk/test/errors.test.ts` (2 new cases + 1 `FailedOpWithRevert` wrapping case) pass. |
| `InvalidStatusTransition` factory read `a[2]` as "from" and `a[3]` (undefined) as "action" | Fixed to `a[1]`/`a[2]` with a `policyStatusName()` helper (`errors.ts:543-553`). Contract declares `(bytes32 policyId, PolicyStatus from, string action)`. No other factory in `ERROR_MAP` has an index bug — every factory was checked against its contract signature (see §8). |

**Dashboard representation.** The dashboard now lists all 34 codes
(`app/src/rejections.ts`: 2 new entries, `PM_VERIFICATION_GAS_TOO_LOW` /
`PM_POST_OP_GAS_TOO_LOW`, category *Policy violations*, validation step 7,
source *GasPassPaymaster*; `REJECTION_REASON_COUNT` 31 → 33) and maps all
40 contract names (`app/src/rejections-reconciliation.ts`). Verified by
the reconciler: **SDK-mapped names absent from the dashboard map:
`FailedOp`, `FailedOpWithRevert` only** — correct, they are EntryPoint
wrappers that decode to an inner error, not standalone rejection reasons.
**Dashboard-mapped names absent from the SDK map: none.** A Finding 1
rejection can no longer render as a misleading generic error in the
Security Center reference or the Transaction Explorer detail.

## 6. Unmapped errors — full accounting (by signature)

101 declarations − 42 mapped-by-signature = **59 unmapped declarations**
(58 by name; the +1 is the `StreamNotFound()` / `StreamNotFound(bytes32)`
name collision — see below). Every one is accounted for:

| Group | Count | Errors | Why unmapped (by design) |
|---|---|---|---|
| NFT (admin / transfer path) | 4 | `ZeroAddress`, `TokenExpired`, `TokenNotTransferable`, `CallerNotHolderOrAdmin` | NFT admin path only; never a sponsorship rejection. |
| Registry admin | 7 | `PolicyIdMustBeZero`, `PolicyIdMismatch`, `PolicyMustBePausedForLoosening`, `NotPolicyPaymaster`, `NotAdmin`, `SponsorChangeRequiresAdmin`, `ZeroEntitlementToken` | Policy creation / admin path only. |
| Stream-controller admin / lifecycle | 11 | `ZeroAddress`, `ZeroCap`, `ZeroRate`, `InvalidTimeWindow`, `StreamNotFound()` *(no-arg)*, `StreamIsPaused`, `StreamIsCancelled`, `StreamAlreadyPaused`, `StreamNotPaused`, `InsufficientAccruedQuota`, `CallerNotRegistry` | Stream admin path only. |
| Defender admin | 10 | `RegistryNotSet`, `NotPolicyPaymaster`, `NotAuthorizedPaymaster`, `NotAdmin`, `NotGuardianOrAdmin`, `CircuitBreakerAlreadyTripped`, `CircuitBreakerNotTripped`, `WindowTooLong`, `ZeroWindow`, `ZeroRegistry` | Defender admin path only. (The audit's note listed 11 — it wrongly included `PolicyNotFound`, which shares the registry's selector `0xf90d6e6b` and IS decoded. Corrected in the dashboard file.) |
| Policy-creation (SponsorshipPolicyLib) | 7 | `InvalidPolicy`, `ZeroSponsor`, `ZeroPaymaster`, `ZeroMaxGasPerTx`, `ComponentCapExceedsMaxGas`, `WindowWithoutLimit`, `ExpiryInPast` | Policy creation validation only. |
| Paymaster misc | 2 | `ZeroAddress`, `InvalidValidityWindow` | Deployment / configuration path only. |
| **Reservation + trust — NEW in this report** | **18** | SponsorshipReservation (14): `ZeroAddress`, `CallerNotReserver`, `CallerNotPaymaster`, `ReservationAlreadyExists`, `ReservationNotFound`, `InvalidReservationStatus`, `InvalidReservationAmount`, `ReservationExpiryInvalid`, `ReservationExceedsMaxSpend`, `InsufficientQuotaForReservation`, `ReservationStreamCancelled`, `ReservationStreamNotConfigured`, `ReservationStreamNotFound`, `ReservationNotConfigured`; Paymaster (2): `ReservationNotConfigured`, `ReservationReadFailed`; TrustRegistry (2): `ZeroTarget`, `NotTrustRecorder` | Reservation bookkeeping failures surface via `SpendRecordFailed` / `ReservationSettleFailed` events, never as a sponsorship rejection; trust-recorder admin path. The reservation file's `PolicyNotActive` IS mapped (same selector as the paymaster's). Documented in `rejections-reconciliation.ts` by this phase; previously reconciled nowhere. |
| **Total unmapped** | **59** | | All surface as `UNKNOWN_ERROR` with the contract `revertName` preserved — never a throw, never a mislabelled typed error. |

**Name collision — `StreamNotFound`.** Two distinct errors share the name
with different selectors: paymaster `StreamNotFound(bytes32)` =
`0xce6bb620` (mapped → `STREAM_ERROR`) and stream-controller
`StreamNotFound()` = `0x13c872ee` (unmapped). The decoder uses the paymaster
fragment, so a controller `StreamNotFound()` revert decodes as
`UNKNOWN_ERROR` with `revertName: StreamNotFound`. This is by design
(the controller error can only revert on stream-admin calls) and is
documented in the dashboard reconciliation file. Any future mapping must
be by **selector**, not by name.

## 7. Test coverage

| Suite / test | Result |
|---|---|
| `forge test` (Foundry 1.10.1) | **397 passed / 0 failed / 0 skipped, 21 suites, exit 0** (run 2026-12-07 during this phase) |
| `npx vitest run` in `sdk/` | **83 passed / 0 failed (7 files)** — was 69 before this phase's new tests |
| `sdk/test/errors.test.ts` (22) | PASS — incl. the 2 new Finding 1 decoder cases + `FailedOpWithRevert` wrapping a `PmVerificationGasTooLow` |
| `sdk/test/spend-settled.test.ts` (4) | PASS — topic0 guard, fragment-vs-generated-ABI, 8-field decode round-trip + Finding 1 invariant, stale-topic rejection |
| `sdk/test/postop-accounting.test.ts` (14, **new this phase**) | PASS — see §8 of the parent report for the case list |
| `sdk/test/sponsored-call.test.ts` (7) | PASS — with the corrected Finding 1 assertions (split sums to `actual + reserve`; `userSpent` equals the settled cost; reserve `> 0` on anvil) |
| `npx tsc --noEmit` in `sdk/` | PASS, exit 0 |
| `npm run typecheck` in `app/` | PASS, exit 0 |
| `npm run build` in `app/` | PASS, exit 0 (only the known >500 kB chunk-size advisory) |
| Dashboard decode round-trip (`/tmp/verify-dashboard-decode.mjs`) | PASS — topic0 match, all 8 fields, `1,000,000 + 50,000 == 250,000 + 800,000` |

## 8. Per-error table (92 distinct names)

Selectors are `keccak256("Name(t1,…)")` first 4 bytes. "SDK decoder" /
"Dashboard" mean the name is mapped in `ERROR_MAP` /
`REJECTION_CONTRACT_ERRORS`; `—` means it surfaces as `UNKNOWN_ERROR`
with `revertName` preserved (see §6 for why).

| Error | Declared in | Signature | Selector | SDK decoder | Dashboard |
|---|---|---|---|---|---|
| `AuthorizationExpiryInPast` | GasPassRegistry | `AuthorizationExpiryInPast()` | `0x3ac175fa` | mapped | mapped |
| `BatchLengthMismatch` | GasPassPaymaster | `BatchLengthMismatch()` | `0x17e37b5c` | mapped | mapped |
| `CallGasLimitExceeded` | GasPassPaymaster | `CallGasLimitExceeded(uint256,uint256)` | `0x1124a550` | mapped | mapped |
| `CallerNotEntryPoint` | GasPassPaymaster | `CallerNotEntryPoint()` | `0xcb104773` | mapped | mapped |
| `CallerNotHolderOrAdmin` | GasPassNFT | `CallerNotHolderOrAdmin(address,address)` | `0x5aab119b` | — | — |
| `CallerNotPaymaster` | SponsorshipReservation | `CallerNotPaymaster(address)` | `0x90d45dde` | — | — |
| `CallerNotRegistry` | GasStreamController | `CallerNotRegistry()` | `0x8aa2a56f` | — | — |
| `CallerNotReserver` | SponsorshipReservation | `CallerNotReserver(address)` | `0xda69335a` | — | — |
| `CircuitBreakerAlreadyTripped` | SelfDefendingController | `CircuitBreakerAlreadyTripped()` | `0x464d1858` | — | — |
| `CircuitBreakerNotTripped` | SelfDefendingController | `CircuitBreakerNotTripped()` | `0x359a93f8` | — | — |
| `ComponentCapExceedsMaxGas` | SponsorshipPolicy | `ComponentCapExceedsMaxGas()` | `0x6bf4d2f5` | — | — |
| `DefenderHalted` | GasPassPaymaster | `DefenderHalted()` | `0xcc3dbec4` | mapped | mapped |
| `DefenderQuotaCheckFailed` | GasPassPaymaster | `DefenderQuotaCheckFailed(bytes32,address)` | `0x0f3807a6` | mapped | mapped |
| `DirectSponsorshipNotSupported` | GasPassPaymaster | `DirectSponsorshipNotSupported()` | `0x29076366` | mapped | mapped |
| `EmptyCallData` | GasPassPaymaster | `EmptyCallData()` | `0xf83e0d84` | mapped | mapped |
| `EntitlementInvalid` | GasPassPaymaster | `EntitlementInvalid(bytes32,address)` | `0xb2858fb0` | mapped | mapped |
| `ExpiryInPast` | SponsorshipPolicy | `ExpiryInPast()` | `0x79955a10` | — | — |
| `GasBoundExceeded` | GasPassPaymaster | `GasBoundExceeded(uint256,uint256)` | `0x8640f1ff` | mapped | mapped |
| `GlobalCapExceeded` | GasPassPaymaster | `GlobalCapExceeded(uint256)` | `0x2e13ae48` | mapped | mapped |
| `InsufficientAccruedQuota` | GasStreamController | `InsufficientAccruedQuota(uint256,uint256)` | `0xef79c980` | — | — |
| `InsufficientBudget` | GasPassPaymaster | `InsufficientBudget(uint256,uint256)` | `0xa9a711d0` | mapped | mapped |
| `InsufficientDailySpend` | GasPassPaymaster | `InsufficientDailySpend(uint256,uint256)` | `0x4573bbe8` | mapped | mapped |
| `InsufficientQuota` | GasPassPaymaster | `InsufficientQuota(uint256,uint256)` | `0xd217735c` | mapped | mapped |
| `InsufficientQuotaForReservation` | SponsorshipReservation | `InsufficientQuotaForReservation(uint256,uint256)` | `0x08279f0c` | — | — |
| `InvalidPaymasterData` | GasPassPaymaster | `InvalidPaymasterData()` | `0x25d8dfa4` | mapped | mapped |
| `InvalidPolicy` | SponsorshipPolicy | `InvalidPolicy(string)` | `0x53e95a67` | — | — |
| `InvalidReservationAmount` | SponsorshipReservation | `InvalidReservationAmount(uint256)` | `0x3a0026c9` | — | — |
| `InvalidReservationStatus` | SponsorshipReservation | `InvalidReservationStatus(bytes32,uint8)` | `0x55bf2114` | — | — |
| `InvalidStatusTransition` | GasPassRegistry | `InvalidStatusTransition(bytes32,uint8,string)` | `0x37a545c9` | mapped | mapped |
| `InvalidTimeWindow` | GasStreamController | `InvalidTimeWindow()` | `0xb11cd481` | — | — |
| `InvalidValidityWindow` | GasPassPaymaster | `InvalidValidityWindow(uint48)` | `0x3a587477` | — | — |
| `MaxSpendPerTxExceeded` | GasPassPaymaster | `MaxSpendPerTxExceeded(uint256,uint256)` | `0x70efcaf7` | mapped | mapped |
| `NotAdmin` | GasPassRegistry, SelfDefendingController | `NotAdmin(address)` | `0x17a84242` | — | — |
| `NotAuthorizedPaymaster` | SelfDefendingController | `NotAuthorizedPaymaster(address)` | `0xd8b2506c` | — | — |
| `NotGuardianOrAdmin` | SelfDefendingController | `NotGuardianOrAdmin(address)` | `0x04cc31c5` | — | — |
| `NotPolicyPaymaster` | GasPassRegistry, SelfDefendingController | `NotPolicyPaymaster(address,bytes32)` | `0x48e99ead` | — | — |
| `NotSponsorOrAdmin` | GasPassRegistry | `NotSponsorOrAdmin(address,bytes32)` | `0x83e00aba` | mapped | mapped |
| `NotTrustRecorder` | TrustRegistry | `NotTrustRecorder(address)` | `0xbaa86564` | — | — |
| `PaymasterPaused` | GasPassPaymaster | `PaymasterPaused()` | `0x98d07ecc` | mapped | mapped |
| `PmPostOpGasTooLow` | GasPassPaymaster | `PmPostOpGasTooLow(uint256,uint256)` | `0x0d17c4b9` | mapped | mapped |
| `PmVerificationGasTooLow` | GasPassPaymaster | `PmVerificationGasTooLow(uint256,uint256)` | `0x2cb37b37` | mapped | mapped |
| `PolicyExpired` | GasPassRegistry | `PolicyExpired(bytes32)` | `0xb42943f2` | mapped | mapped |
| `PolicyIdMismatch` | GasPassRegistry | `PolicyIdMismatch(bytes32,bytes32)` | `0x4f18fb22` | — | — |
| `PolicyIdMustBeZero` | GasPassRegistry | `PolicyIdMustBeZero()` | `0x4b93d174` | — | — |
| `PolicyMustBePausedForLoosening` | GasPassRegistry | `PolicyMustBePausedForLoosening(bytes32)` | `0xff2877ac` | — | — |
| `PolicyNotActive` | GasPassPaymaster, SponsorshipReservation | `PolicyNotActive(bytes32)` | `0x2033f8f1` | mapped | mapped |
| `PolicyNotFound` | GasPassRegistry, SelfDefendingController | `PolicyNotFound(bytes32)` | `0xf90d6e6b` | mapped | mapped |
| `PreVerificationGasExceeded` | GasPassPaymaster | `PreVerificationGasExceeded(uint256,uint256)` | `0x5615c0d9` | mapped | mapped |
| `ProtectedTarget` | GasPassPaymaster | `ProtectedTarget(address)` | `0xef8f0bb6` | mapped | mapped |
| `RateLimited` | GasPassPaymaster | `RateLimited(bytes32,address)` | `0xb45ec932` | mapped | mapped |
| `RegistryNotSet` | SelfDefendingController | `RegistryNotSet()` | `0xe048e710` | — | — |
| `ReservationAlreadyExists` | SponsorshipReservation | `ReservationAlreadyExists(bytes32)` | `0x0c0348c8` | — | — |
| `ReservationExceedsMaxSpend` | SponsorshipReservation | `ReservationExceedsMaxSpend(uint256,uint256)` | `0xcdd51eb8` | — | — |
| `ReservationExpiryInvalid` | SponsorshipReservation | `ReservationExpiryInvalid(uint256)` | `0x0ca34fa7` | — | — |
| `ReservationNotConfigured` | GasPassPaymaster, SponsorshipReservation | `ReservationNotConfigured()` | `0x0ca06d60` | — | — |
| `ReservationNotFound` | SponsorshipReservation | `ReservationNotFound(bytes32)` | `0x4f31f9ad` | — | — |
| `ReservationReadFailed` | GasPassPaymaster | `ReservationReadFailed(bytes32,address)` | `0x29f0ece3` | — | — |
| `ReservationStreamCancelled` | SponsorshipReservation | `ReservationStreamCancelled(bytes32)` | `0x82584a4e` | — | — |
| `ReservationStreamNotConfigured` | SponsorshipReservation | `ReservationStreamNotConfigured()` | `0xe8772b76` | — | — |
| `ReservationStreamNotFound` | SponsorshipReservation | `ReservationStreamNotFound(bytes32)` | `0xb3acad06` | — | — |
| `SelectorNotAllowed` | GasPassPaymaster | `SelectorNotAllowed(bytes4)` | `0x3b06e146` | mapped | mapped |
| `SponsorChangeRequiresAdmin` | GasPassRegistry | `SponsorChangeRequiresAdmin(address)` | `0x24c8e28a` | — | — |
| `StreamAlreadyPaused` | GasStreamController | `StreamAlreadyPaused()` | `0x7034976c` | — | — |
| `StreamControllerInvalid` | GasPassPaymaster | `StreamControllerInvalid()` | `0x454061a0` | mapped | mapped |
| `StreamControllerNotConfigured` | GasPassPaymaster | `StreamControllerNotConfigured()` | `0x63e510d1` | mapped | mapped |
| `StreamDebitFailed` | GasPassPaymaster | `StreamDebitFailed(bytes32,uint256)` | `0x8f91dca7` | mapped | mapped |
| `StreamIsCancelled` | GasStreamController | `StreamIsCancelled()` | `0xa209a345` | — | — |
| `StreamIsPaused` | GasStreamController | `StreamIsPaused()` | `0xe7d84919` | — | — |
| `StreamNotFound` | GasPassPaymaster, GasStreamController | `StreamNotFound(bytes32)<br>StreamNotFound()` | `0xce6bb620/0x13c872ee` | mapped | mapped |
| `StreamNotPaused` | GasStreamController | `StreamNotPaused()` | `0x3bfd2f98` | — | — |
| `StreamSpenderNotAuthorized` | GasPassPaymaster | `StreamSpenderNotAuthorized(bytes32,address)` | `0x3fb83d6a` | mapped | mapped |
| `TargetNotAllowed` | GasPassPaymaster | `TargetNotAllowed(address)` | `0xe356c1d3` | mapped | mapped |
| `TokenExpired` | GasPassNFT | `TokenExpired(uint256)` | `0x49253137` | — | — |
| `TokenNotTransferable` | GasPassNFT | `TokenNotTransferable(uint256)` | `0xc1272a8e` | — | — |
| `UnknownExecutionShape` | GasPassPaymaster | `UnknownExecutionShape()` | `0x3b041c0f` | mapped | mapped |
| `UserNotAuthorized` | GasPassPaymaster | `UserNotAuthorized(bytes32,address)` | `0xb61b3834` | mapped | mapped |
| `VerificationGasLimitExceeded` | GasPassPaymaster | `VerificationGasLimitExceeded(uint256,uint256)` | `0x325305eb` | mapped | mapped |
| `WindowTooLong` | SelfDefendingController | `WindowTooLong(uint256)` | `0x814d6a5f` | — | — |
| `WindowWithoutLimit` | SponsorshipPolicy | `WindowWithoutLimit()` | `0x31122d13` | — | — |
| `WrongPaymasterBound` | GasPassPaymaster | `WrongPaymasterBound(bytes32,address,address)` | `0xfb0ca28d` | mapped | mapped |
| `WrongPaymasterInData` | GasPassPaymaster | `WrongPaymasterInData(address,address)` | `0xbde55dc5` | mapped | mapped |
| `ZeroAddress` | GasPassNFT, GasPassPaymaster, GasStreamController, SponsorshipReservation | `ZeroAddress()` | `0xd92e233d` | — | — |
| `ZeroCap` | GasStreamController | `ZeroCap()` | `0xdd616a45` | — | — |
| `ZeroEntitlementToken` | GasPassRegistry | `ZeroEntitlementToken()` | `0xd88a9c91` | — | — |
| `ZeroMaxGasPerTx` | SponsorshipPolicy | `ZeroMaxGasPerTx()` | `0xb22619ae` | — | — |
| `ZeroPaymaster` | SponsorshipPolicy | `ZeroPaymaster()` | `0xabdd8c7d` | — | — |
| `ZeroRate` | GasStreamController | `ZeroRate()` | `0x299dcf9a` | — | — |
| `ZeroRegistry` | SelfDefendingController | `ZeroRegistry()` | `0x4a100d59` | — | — |
| `ZeroSponsor` | SponsorshipPolicy | `ZeroSponsor()` | `0x45499e7b` | — | — |
| `ZeroTarget` | TrustRegistry | `ZeroTarget()` | `0x46c2cca1` | — | — |
| `ZeroUser` | GasPassRegistry | `ZeroUser()` | `0xe0830f6b` | mapped | mapped |
| `ZeroWindow` | SelfDefendingController | `ZeroWindow()` | `0x4acbbb65` | — | — |

## 9. Remaining gaps

1. **No live-chain verification.** There is no GasPass deployment on
   Atlantic, no bundler, and no indexer — the same limitation as the
   Phase 7.1 audit (§6). The settlement path is verified statically
   (fragment topic0, decoder round-trips, the reserve formula) and on
   local anvil; the RPC leg against a real deployment is unverified
   by nature, not by omission.
2. **Unmapped errors stay unmapped by design (§6).** 59 declarations
   surface as `UNKNOWN_ERROR` with `revertName` preserved. Mapping any
   of them (e.g. the reservation errors) would need new SDK codes and a
   dashboard reference update in the same change; none is a sponsorship
   rejection today.
3. **`StreamNotFound` name collision (§6).** Any future mapping must be
   by selector, not by name.
4. **Audit count corrected, not just noted.** The Phase 7.1 "82" was
   wrong (paymaster 38, not 36); the six-file total is 84 and the
   repo-wide total is 101. Downstream references should use 84 / 101.
5. **SDK generated ABIs were stale at task start (§3).** Regenerated
   now and idempotent. Any future contract change needs `forge build`
   + regeneration before the SDK/dashboard can be trusted against it.

## 10. Evidence

- This report: `~/workspace/pharos-gaspass/ABI_ERROR_RECONCILIATION.md`
- Reconciler (read-only): `/tmp/reconcile.mjs`; full output:
  `/tmp/reconcile-full.txt`; per-error table source: `/tmp/per-error-table.md`
- Dashboard decode check: `/tmp/verify-dashboard-decode.mjs` (PASS)
- `forge test`: **397 passed, 0 failed, 0 skipped, 21 suites, exit 0**
  (Foundry 1.10.1; run 2026-12-07 during this phase)
- `npx vitest run` in `sdk/`: **83 passed, 0 failed, 7 files, exit 0**
- `npx tsc -p tsconfig.json --noEmit` in `sdk/`: exit 0
- `npm run typecheck` + `npm run build` in `app/`: exit 0
- Files changed by this phase (Sergeant 2): `sdk/test/postop-accounting.test.ts`
  (new, 14 tests), `app/src/rejections.ts` (2 codes), `app/src/rejections-reconciliation.ts`
  (counts + 2 mappings + reservation/trust note), `sdk/README.md` (2 table
  rows); regenerated (generated files only): `sdk/src/abis.generated.ts`,
  `sdk/src/inspection-abis.generated.ts`. Verified, not authored, by this
  phase: `sdk/src/status.ts` fragment + reserve field, `sdk/src/errors.ts`
  Finding 1 mappings + `InvalidStatusTransition` fix,
  `sdk/test/spend-settled.test.ts`, `sdk/test/errors.test.ts` additions,
  `sdk/test/sponsored-call.test.ts` corrected assertions (concurrent work
  by another agent, landed during this task).
