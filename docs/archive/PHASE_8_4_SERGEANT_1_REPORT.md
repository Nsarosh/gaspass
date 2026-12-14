# Phase 8.4 (Sergeant 1) — Final Local Security Hardening: Reservation Enforcement Audit

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY. No deployment, no
  broadcast transactions, no wallet imports, no private keys, no PHRS transfers,
  no Mainnet, no unsafe bundler mode. No Phase 9 work started.
- **Scope (this sergeant):** (a) P0 reservation-enforcement audit + fix,
  (b) gasless-reservation relayer threat model + recommendation (no implementation),
  (c) required tests, (d) P1 EntryPoint inclusion test extensions (T4).
- **Status:** Work complete locally. Project remains **NOT READY FOR DEPLOYMENT**
  (external gates from Phase 8.3 §8 unchanged).

## 0. Headline results

| Item | Result |
|---|---|
| Contract-level mandatory reservation | **IMPLEMENTED + VERIFIED.** New per-policy `requiresReservation`, enforced by the paymaster at validation (check 10b). All 8 investigated bypasses close at contract level (see §1). |
| SDK opt-out guard | **IMPLEMENTED + VERIFIED.** `GasPass.execute()` refuses unreserved execution under a mandatory policy with `ReservationRequiredError`. |
| Relayer (gasless reservation) | **THREAT MODEL DELIVERED; IMPLEMENTATION STOPPED.** `RELAYER_THREAT_MODEL.md`. Recommendation: funded project relayer (reserver role) now; EIP-712 permissionless relayer only after the T3/T11 decisions (§6). No relayer code written. |
| Required tests (c) | **19 contract + 7 SDK tests, all passing.** 12/19 contract tests fail with the enforcement disabled (fail-on-old-code proof, §3). |
| T4 extensions (d) | **11 new tests, all passing** (17 total in the file, 6 pre-existing untouched). Every case directly tested through the real canonical EntryPoint bytecode, except where explicitly labelled inferred (§4). |
| Full suite | **forge: 535 passed, 1 failed, 2 skipped, 29 suites (`--fuzz-runs 1000`)** — the single failure is `test_p84_worstCase_validPath` (postOp 505,761 gas ≥ 500k floor), proven NOT caused by this sergeant's change (§7); SDK vitest **127/127** (9 files); dashboard typecheck + build pass. |
| New findings | **F-8.4-1 (MEDIUM): defender `checkQuota` is stream-blind** (§5). **F-8.4-2 (LOW): SDK reservation-client null cache went stale on re-wire — fixed** (§5). **F-8.4-3 (HIGH, pre-existing path, newly measured): worst-case postOp 505,761 gas exceeds the 500,000 floor** (§7) — not caused by this work, not fixed here (stop condition: never weaken a security parameter to make a test pass). |

## 1. (a) P0 — Reservation enforcement audit: bypass-by-bypass verdicts

**Baseline finding (verified in code, Phase 8.3): contract-level mandatory
reservation did NOT exist.** `SponsorshipPolicy` had no reservation
requirement field, and `GasPassPaymaster.validatePaymasterUserOp` never
checked for a reservation. Pre-reservation was SDK-opt-in only
(`execute({ reserve: false })` / `reservation.enabled: false`), and the
paymaster's own documentation (header decision 12) stated the residual race
for ops that skip pre-reservation, bounded by (N−1) × `maxSpendPerTx`.
Every bypass below was therefore OPEN at contract level in Phase 8.3.

### Fix implemented

- `contracts/SponsorshipPolicy.sol` — new field `requiresReservation: bool`
  (appended last in the struct; default `false`). Turning it ON is
  tightening (immediate, no pause needed); turning it OFF is loosening
  (`SponsorshipPolicyLib.isLoosening` returns true → requires PAUSED first).
- `contracts/SponsorshipReservation.sol` — new view
  `hasValidReservation(policyId, user, userOpHash, minAmount) -> bool` on
  the implementation and on `ISponsorshipReservation`. True only when the
  reservation is Pending/Reserved, bound to exactly (`policyId`, `user`),
  committed for at least `minAmount`, and unexpired by the **stored hour
  epoch** (`registry.currentHour() <= expiresEpoch`). No `block.timestamp`
  executes on this path (ERC-7562-safe, same R6 mechanism as
  `reservedForExcluding`).
- `contracts/GasPassPaymaster.sol` — new check 10b
  `_requireReservationIfMandatory(policy, user, userOpHash, worstCaseCost)`,
  run AFTER the quota/budget checks so the worst-case cost is known, with
  new errors `ReservationRequired(policyId, userOpHash)` (and reuse of
  `ReservationNotConfigured` / `ReservationReadFailed`). A valid
  reservation must cover at least the op's worst-case cost — a 1-wei
  reservation must not satisfy the presence check. Header decision 12
  updated. No security parameter, gas floor, quota, or budget check was
  weakened; no existing assertion was loosened.
- `sdk/src/client.ts` — `assertReservationOptOutAllowed()` guard (see §2).
- ABIs regenerated (all four generators) — `requiresReservation`,
  `ReservationRequired`, `hasValidReservation` present in every generated file.

### Verdicts per bypass

| # | Bypass investigated | Contract-level verdict | Evidence (file/line + test) |
|---|---|---|---|
| 1 | Reservation contract address is zero | **CLOSED.** Mandatory policy + `reservation == address(0)` reverts `ReservationNotConfigured`. | `GasPassPaymaster.sol` `_requireReservationIfMandatory`; `tests/regression/MandatoryReservation.t.sol::test_mandatory_zeroReservationAddress_reverts` |
| 2 | SDK execution uses `reserve: false` | **CLOSED.** Contract rejects the op (`ReservationRequired`); SDK additionally refuses before submission. | Same function; `::test_mandatory_directUserOpWithoutReservation_reverts`; SDK `sdk/test/mandatory-reservation.test.ts::execute({reserve:false}) … throws ReservationRequiredError` |
| 3 | SDK `reservation.enabled = false` | **CLOSED.** Same as (2). | SDK test `reservation.enabled: false … throws ReservationRequiredError` |
| 4 | Reservation contract disconnected / misconfigured (codeless address) | **CLOSED.** Codeless configured address reverts `ReservationNotConfigured`; unreadable contract reverts `ReservationReadFailed`. | `GasPassPaymaster.sol` `_requireReservationIfMandatory`; `::test_mandatory_codelessReservationAddress_reverts` |
| 5 | Policy requires reservation but the SDK skips it | **CLOSED.** The paymaster does not trust the SDK: validation enforces the requirement regardless of how the op was built. | `::test_mandatory_directUserOpWithoutReservation_reverts` (op built directly, no SDK reservation) |
| 6 | Direct UserOperation submission bypassing the SDK | **CLOSED.** Direct `validatePaymasterUserOp` (EntryPoint prank) and direct `handleOps` through the real canonical EntryPoint both reject. | Contract test (1) above; `tests/integration/EntryPointInclusion.t.sol::test_t4ext_reservationExpiredBetweenSimulationAndInclusion` / `…Released…` (direct `handleOps`, no SDK) |
| 7 | Duplicate, replayed, expired, failed, settled reservations | **CLOSED.** Duplicate hash → `ReservationAlreadyExists` (hash-once-ever, incl. terminal states); settled → second validation `ReservationRequired`; released/failed → `ReservationRequired`; expired (stored epoch advanced) → `ReservationRequired`; under-reserved (incl. 1 wei) → `ReservationRequired`. | `::test_mandatory_settledReservationCannotReplay`, `::test_mandatory_expiredReservation_reverts`, `::test_mandatory_releasedReservation_reverts`, `::test_mandatory_failedReservation_reverts`, `::test_mandatory_underReserved_reverts`, `::test_mandatory_oneWeiReservation_reverts`, `::test_hasValidReservation_unit` |
| 8 | Concurrent operations, same policy + user | **CLOSED (for reserved ops).** Two hashes, one reserved → reserved validates, unreserved `ReservationRequired`; both reserved → both validate. Unreserved-op race on non-mandatory policies remains the documented (N−1) × `maxSpendPerTx` bound. | `::test_mandatory_concurrent_reservedPassesUnreservedFails`, `::test_mandatory_concurrent_bothReservedPass` |

### Compatibility

- Policies with `requiresReservation == false` (the default, including every
  policy created before this phase) behave exactly as in Phase 8.3:
  `test_nonMandatory_noReservation_passes` proves an unreserved op still
  validates and settles.
- Enabling the requirement on a live ACTIVE policy is tightening (immediate);
  disabling it requires PAUSED first
  (`test_disablingRequiresReservation_needsPause`,
  `test_enablingRequiresReservation_isTighteningImmediate`).

### Known residual (documented, bounded — not hidden)

- **Stored-epoch staleness (same R6 residue):** expiry is judged by the
  stored hour epoch, so a wall-clock-expired reservation whose epoch has
  not yet advanced can still read valid — bounded fail-open of at most
  1 × `maxSpendPerTx`, closing to fail-closed once `rolloverHour()` runs.
  This is the same bound Phase 8.3 accepted for `reservedForExcluding`,
  and it is the only expiry mechanism available without executing
  TIMESTAMP in validation (ERC-7562). An expired-but-unswept reservation
  still counts in the aggregate until swept (fail-closed direction).
- **`evaluateSponsorship` (advisory) does not enforce mandatory
  reservation:** it has no `userOpHash` to check a reservation against.
  Validation is authoritative; the advisory path must never be treated
  as proof an op will be admitted. (Documented here, not changed.)

## 2. SDK enforcement (defence in depth — the contract is authoritative)

- `GasPass.execute()` now calls `assertReservationOptOutAllowed()` whenever
  it would proceed unreserved (explicit `{ reserve: false }`,
  `reservation.enabled: false`, or no reservation layer wired). It reads
  the stored policy via `registry.getPolicy` and throws the new typed
  `ReservationRequiredError` (code `RESERVATION_REQUIRED`, decoded from the
  paymaster's `ReservationRequired` revert as well) when the policy is
  mandatory. A policy-read failure also throws (fail-closed).
- `sdk/src/types.ts` (`Policy.requiresReservation`) and
  `sdk/src/inspection.ts` (`toPolicy`) carry the new field; the error is
  exported from `sdk/src/index.ts`.
- **Bug found by the new tests (F-8.4-2, LOW, fixed):**
  `GasPass.getReservationClient()` cached a `null` (no-layer) result
  forever, so after an owner re-wired the reservation layer
  (`setReservation`), an existing `GasPass` instance kept refusing
  pre-reservation. Fix: only a resolved client is cached; a null result
  is re-read on the next call. The unwire → rewire → execute sequence in
  the new SDK test file is the regression test.

## 3. (c) Required tests

### Contract — `tests/regression/MandatoryReservation.t.sol` (19 tests, 19 pass)

Covers every item in the task list: zero reservation address; `reserve:false`
(equivalent direct-op path); SDK-disabled equivalent (contract path is the
same — the SDK test file covers the flag itself); unauthorized relayer
(`test_reserve_unauthorizedRelayer_reverts`); duplicate signature —
see note below; replay (settled hash re-validation + hash-once-ever
re-reserve); wrong policy/user binding; expired authorization
(expired reservation); concurrent reservation attempts; reservation
cancellation (released/failed) and settlement; direct UserOp without
reservation.

**"Duplicate signature" note:** GasPass `paymasterData` is registry-only
by design (ARCHITECTURE.md §7 Q2) — there is NO paymaster signature to
duplicate. The replay/duplicate surface is the `userOpHash` (hash-once-ever
reservation + EntryPoint account nonce), which is what the tests prove:
duplicate reserve → `ReservationAlreadyExists`; settled hash re-validated
→ `ReservationRequired`; same signed op re-submitted → EntryPoint nonce
rejection (SDK replay test). No signature-duplication test is possible, and
none was faked.

**Fail-on-old-code proof:** with ONLY the enforcement call in
`validatePaymasterUserOp` disabled (all other Phase 8.4 code present),
**12 of 19 tests fail** ("next call did not revert as expected") and 6 pass
(the positive controls and checks that do not depend on enforcement:
non-mandatory pass, valid-reservation pass, both-reserved pass,
`hasValidReservation` unit, disabling-needs-pause, codeless-address —
the last already reverted via the pre-existing `_reservedForExcluding`
fail-closed read). The enforcement call was restored immediately after
(grep-verified). On unmodified Phase 8.3 code the tests cannot even
compile (no `requiresReservation` field exists) — the mechanism itself is
the fix.

### SDK — `sdk/test/mandatory-reservation.test.ts` (7 tests, 7 pass)

`execute({reserve:false})` → `ReservationRequiredError`, no submission,
no quota moved; `reservation.enabled:false` → same; no layer wired →
same (and re-wire restores the default path — F-8.4-2 regression);
default `execute()` under a mandatory policy succeeds end to end via the
fake bundler and the reservation settles; duplicate reserve →
`ReservationAlreadyExistsError`; replay of the same signed op →
EntryPoint nonce rejection, target executed exactly once; unauthorized
relayer (reserver role revoked) → `ReservationCallerNotAuthorizedError`.

## 4. (d) P1 — T4 inclusion test extensions

File: `tests/integration/EntryPointInclusion.t.sol` — **17 tests, 17 pass**
(6 pre-existing T4 tests untouched and passing; 11 new `test_t4ext_*`).

Method (applies to every case): the op is first validated successfully
via the same `validatePaymasterUserOp` the EntryPoint runs (the
bundler-simulation step, pranked as the EntryPoint), the state is then
changed, and `handleOps` is driven through the **real canonical EntryPoint
v0.7.0 bytecode** (etched fixture, codehash pinned). **Directly tested**
means this sequence ran against the real EntryPoint; **inferred** means
the behaviour follows from the same mechanism but was not driven through
`handleOps` — each such case is labelled below.

| # | Case | Result (directly tested) | EntryPoint error / evidence |
|---|---|---|---|
| 1 | Policy paused between simulation and inclusion | **Directly tested: inclusion rejects; nothing executes; sponsor not charged; budget unmoved.** | `handleOps` reverts `FailedOpWithRevert(0, "AA33 reverted", PolicyNotActive(policyId))` |
| 2 | Authorization revoked | **Directly tested: rejects; not charged.** | `FailedOpWithRevert(0, "AA33 reverted", UserNotAuthorized(policyId, user))` |
| 3 | NFT transferred | **Directly tested: rejects; not charged.** (Account gifted its entitlement away via its own `execute`; balance 0 asserted before inclusion.) | `FailedOpWithRevert(0, "AA33 reverted", EntitlementInvalid(policyId, user))` |
| 4 | Entitlement expired | **Directly tested: rejects; not charged.** | `FailedOp(0, "AA32 paymaster expired or not due")` (R2 token-expiry clamp) |
| 5 | Policy expired | **Directly tested: rejects; not charged; policy spend unmoved.** (Extends the existing T4 policy-expiry test with budget assertions + a prior successful simulation.) | `FailedOp(0, "AA32 paymaster expired or not due")` |
| 6 | Stream cancelled (load-bearing) | **Directly tested: rejects; not charged; stream never debited.** Load-bearing axis is the DAILY spend limit (base 0.0005 ether < worst-case; stream accrued 0.1 ether) — see F-8.4-1 for why the per-user-cap axis could not be used. | `FailedOpWithRevert(0, "AA33 reverted", InsufficientDailySpend(worstCase, 0.0005 ether))` |
| 6b | Stream cancelled, `postOp` guard (direct) | **Directly tested at `postOp` level (NOT via `handleOps`):** validate with live stream (context pins it), cancel, call `postOp` with the stale context → reverts `StreamDebitFailed(streamId, actualGasCost)`. | `StreamDebitFailed` |
| 6c | Stream cancelled, base-only settlement | **Directly tested: op executes; base ledger records the full spend; cancelled stream never debited.** | Success; `SpendSettled` base-only |
| 7a | Reservation valid (positive control) | **Directly tested: executes; spend recorded; reservation Settles; aggregate freed.** Also proves the test's canonical `getUserOpHash` computation matches the EntryPoint's. | Success |
| 7b | Reservation expired | **Directly tested: rejects; not charged; expired reservation stays Pending and committed until swept (fail-closed aggregate).** Far-future caller anchor used so the ONLY rejection cause is the expired reservation. | `FailedOpWithRevert(0, "AA33 reverted", ReservationRequired(policyId, userOpHash))` |
| 7c | Reservation released | **Directly tested: rejects; not charged; released amount freed.** | `FailedOpWithRevert(0, "AA33 reverted", ReservationRequired(policyId, userOpHash))` |

### Empirical findings from the T4 work (not assumptions)

1. **Custom-error validation reverts are `FailedOpWithRevert`, not a
   `FailedOp` event.** When paymaster validation reverts with a custom
   error, the canonical EntryPoint v0.7.0 reverts the whole `handleOps`
   batch with `FailedOpWithRevert(0, "AA33 reverted", <paymaster revert
   data>)`. (The first version of the helper asserted a `FailedOp` event
   and no revert; the real behaviour corrected it.) AA32 (expiry) is the
   exception: it reverts as plain `FailedOp(0, "AA32 …")`.
2. **The R-1 `postOp` revert is unreachable through `handleOps`.**
   Inclusion re-runs validation fresh: a stream cancelled between
   simulation and inclusion is seen as cancelled, `_boundStreamId`
   pins `bytes32(0)`, and the op settles base-only (test 6c) — or is
   rejected on quota (test 6) — instead of reaching `postOp` with a
   stale pinned stream. The `postOp` `StreamDebitFailed` guard (test
   6b) is therefore defence-in-depth for a stale context, not a path
   `handleOps` can take. This does not weaken R-1: the fail-closed
   outcome (no silent base fallback for a cancelled stream's quota)
   is achieved at inclusion-time re-validation instead.
3. **Mock4337Account needed ERC-1155 receiver hooks** to hold an
   entitlement NFT in tests (test-only mock change in the T4 file;
   no product behaviour changed).

## 5. New findings

### F-8.4-1 (MEDIUM) — Defender `checkQuota` is stream-blind

`SelfDefendingController.checkQuota` (`contracts/SelfDefendingController.sol:323-332`)
re-checks ONLY the registry base remaining quota
(`registry.getRemainingQuota(policyId, user) >= worstCaseCost`). It does not
count stream accrued quota. Consequence, **proven by test failure, not
inferred**: a stream-load-bearing op (base remaining < worst-case cost,
stream accrued covering the gap) FAILS validation with
`DefenderQuotaCheckFailed` while a defender is configured — even though
the paymaster's own quota check (base + stream) passes. Since the defender
is configured in every deployment path in this repo, **stream quota is
effectively unusable for admission whenever base remaining alone is below
the worst-case cost**; the stream then only affects the settlement split.
The T4 stream-cancellation test therefore uses the daily-spend axis
(no defender re-check there) to isolate the paymaster's own behaviour.
**Not fixed in this phase:** changing the defender check would alter a
security enforcement, and the correct fix (defender reads the linked
stream's accrued quota, or a deliberate decision that stream policies run
without a defender) is a coordinator decision. No check was weakened to
make the tests pass — the test was re-scoped to the daily axis instead.

### F-8.4-2 (LOW, fixed) — SDK reservation-client null cache went stale

See §2. Fixed by not caching the null result; regression-covered by the
unwire → rewire → execute SDK test.

### Parallel-work note (not my change — record for the coordinator)

While this work ran, other Phase 8.4 sergeants changed shared files in the
working tree: `GasStreamController.accruedQuota` became checkpointed
(a never-checkpointed stream reports 0; `checkpointStream()` materialises
accrual — the T4 stream tests call it after warping), `FailedOp` /
`FailedOpWithRevert` moved inside `IEntryPointV07` (fixing the Phase 8.3
open item 9 — the generated EntryPoint ABI now has 10 entries), and
`scripts/FundPaymaster.s.sol` / `app/scripts/generate-abis.mjs` were
updated. My changes were kept additive and re-verified against the
current tree (full suite re-run, §7); nothing of theirs was reverted or
silently overwritten. If the coordinator merges per-sergeant, the
checkpoint change means the SDK/monitor MUST call `checkpointStream()`
before submitting stream-backed UserOps (the other sergeant's own note) —
and the T4 stream tests depend on it.

## 6. (b) Relayer — threat model and recommendation

Deliverable: `RELAYER_THREAT_MODEL.md` (full analysis: 11 threats T1–T11,
assets/actors, 6 invariants a relayer must never break, failure-recovery
table, 4 options).

**Recommendation: DO NOT implement a permissionless gasless relayer in
this phase (STOP).** The funded-relayer model already works today with
zero new code (project-operated EOA holds the `reserver` role and pays
`reserve()` gas; quota-bounded, owner-revocable). A permissionless
relayer needs a new on-chain authorization primitive (EIP-712 signed
authorization + per-user nonce store + domain separation) and two open
decisions: (T3) the signer-authority source of truth for a smart account,
and (T11) the relayer economic model (who pays gas, how griefing is
compensated). No relayer code, role, or SDK client was written; no check
was weakened. Options A–D are in the threat-model document §8 for the
coordinator/user to decide.

## 7. Test commands and results

Final numbers, all run by this sergeant (full suite re-run after the
parallel sergeants' in-flight test updates landed; an earlier run mid-flight
showed 24 failures that were all in tests the other sergeants were actively
rewriting for the checkpoint change — none in this sergeant's files, and all
resolved except the one below).

| Command | Result |
|---|---|
| `forge build` | Exit 0 (warnings only — pre-existing `vm.warp` lint warnings + one pre-existing `NetworkSafetyGate` mutability warning). |
| `forge test --match-path tests/regression/MandatoryReservation.t.sol` | **19 passed, 0 failed** |
| `forge test --match-path tests/regression/MandatoryReservation.t.sol` (enforcement disabled — fail-on-old-code proof) | **12 failed, 6 passed** (enforcement restored immediately after; grep-verified) |
| `forge test --match-path tests/integration/EntryPointInclusion.t.sol` | **17 passed, 0 failed** (6 pre-existing + 11 new) |
| `forge test --fuzz-runs 1000` (full suite) | **535 passed, 1 failed, 2 skipped, 29 suites, 297.60 s.** Baseline Phase 8.3: 478 passed / 0 failed / 2 skipped, 26 suites. Delta +57 (this sergeant +30; parallel sergeants +27). The single failure is F-8.4-3 below. |
| `python3 scripts/erc7562_timestamp_scan.py` | **Exit 0 — 35 source occurrences across 7 contracts, all classified; bytecode counts match.** (Was 33 in Phase 8.3; the parallel checkpoint work added 2.) Validation-path residue is now ONLY the legacy-84-byte `_packValidationData` path — the stream-accrual TIMESTAMP residue is gone (checkpoint change, parallel sergeant). |
| `cd sdk && npx tsc -p tsconfig.json --noEmit` | Exit 0 |
| `cd sdk && npx vitest run` | **127 passed, 0 failed, 9 files** (baseline 120 + 7 new) |
| `cd app && npm run typecheck` / `npm run build` | Exit 0 / exit 0 (chunk-size warning only, pre-existing). |

### F-8.4-3 (HIGH) — worst-case postOp exceeds the 500k floor (NOT caused by this work)

`tests/gas/GasProfilesPhase84.t.sol::test_p84_worstCase_validPath`
(new test by a parallel sergeant): the heaviest legitimate path
(entitlement + stream split + reservation + 2-call batch + defender
reporting) measures **postOp 505,761 gas ≥ `POST_OP_GAS_FLOOR` 500,000**
(validation on the same path: 252,251 < 300,000 — passes). This
contradicts the Phase 8.3 standing claim of 17% headroom on the worst
path (T9 measured 381,550 on a lighter path; the GAS_REPORT §10 figure
was 436,706 pre-redesign).

**Attribution proof:** with ONLY this sergeant's enforcement call
disabled (all other Phase 8.4 code present), the test fails
**identically** — postOp 505,761, validation 252,251. This sergeant's
code does not execute in `postOp` at all (the enforcement call lives in
`validatePaymasterUserOp`; `postOp` is untouched). The failure is a
property of the current worst-case path under the current code, not of
the mandatory-reservation change. **Not fixed here, per the stop
conditions:** raising `POST_OP_GAS_FLOOR` or weakening the assertion
would be weakening a security parameter to make a test pass. The
coordinator must decide: raise the floor (and re-price the worst-case
cost everywhere), reduce postOp gas on this path, or accept the
overrun with a documented deviation. Until decided, the 500k floor is
**violated on the worst-case path** and any op declaring exactly 500k
postOp gas on that path risks an out-of-gas settlement.

## 8. Files changed by this sergeant

| File | Change |
|---|---|
| `contracts/SponsorshipPolicy.sol` | `requiresReservation` field; disabling it is loosening. |
| `contracts/SponsorshipReservation.sol` | `hasValidReservation` (interface + implementation). |
| `contracts/GasPassPaymaster.sol` | `ReservationRequired` error; check 10b `_requireReservationIfMandatory`; header decision 12 updated. |
| `contracts/GasPassRegistry.sol` | No change (policy struct flows through `createPolicy`/`updatePolicy` unchanged). |
| `tests/regression/MandatoryReservation.t.sol` | **New** — 19 tests. |
| `tests/integration/EntryPointInclusion.t.sol` | 11 new T4-extension tests; ERC-1155 receiver hooks on the test mock; `requiresReservation: false` on the default policy literal (struct-field addition). |
| `tests/helpers/GasPassHarness.sol` | `requiresReservation: false` on the default policy literal only. |
| `tests/unit/SponsorshipPolicy.t.sol`, `scripts/ConfigureGasPass.s.sol` | `requiresReservation: false` on struct literals only. |
| `sdk/src/client.ts` | `assertReservationOptOutAllowed()` guard; `getReservationClient()` null-cache fix. |
| `sdk/src/errors.ts` | `RESERVATION_REQUIRED` code, `ReservationRequiredError`, `ReservationRequired` decode mapping. |
| `sdk/src/types.ts`, `sdk/src/inspection.ts`, `sdk/src/index.ts` | `Policy.requiresReservation` field + mapping + export. |
| `sdk/test/mandatory-reservation.test.ts` | **New** — 7 tests. |
| `sdk/src/*.generated.ts`, `app/src/abis.generated.ts` | Regenerated (all four generators) — includes parallel sergeants' contract changes too (notably the `FailedOp` ABI fix). |
| `RELAYER_THREAT_MODEL.md` | **New** — relayer threat model + recommendation (no implementation). |
| `PHASE_8_4_SERGEANT_1_REPORT.md` | **New** — this report. |

## 9. Open items / decisions for the coordinator (no action taken)

1. **F-8.4-3 (HIGH):** worst-case postOp 505,761 > 500k floor — decide:
   raise the floor (re-price worst-case cost), reduce postOp gas on the
   heaviest path, or document a deviation. Do not weaken the assertion.
2. **F-8.4-1 (MEDIUM):** defender `checkQuota` stream-blind — decide the fix
   (defender counts stream accrued vs. stream policies run without a
   defender) before stream-backed admission is promised anywhere.
3. **Relayer options A–D** (`RELAYER_THREAT_MODEL.md` §8) — A is the
   recommendation now; B needs the T3/T11 decisions first.
4. **Stored-epoch staleness residue** (§1): accepted bounded fail-open
   (≤ 1 × `maxSpendPerTx`, same as R6); confirm the coordinator accepts it
   for the mandatory check too.
5. **`evaluateSponsorship` advisory gap** (§1): mandatory reservation is
   not reflected in the advisory eligibility read — confirm documentation
   is sufficient, or specify an advisory signal.
6. Phase 8.3 open items unchanged by this sergeant: legacy-flag flip,
   checkpoint-accrual fallback (now implemented in the tree by a parallel
   sergeant — T2 scan re-run confirms the validation-path stream residue
   is closed; the T13 live verdict still needs the Debug-API endpoint),
   T13 live verdict, GAS_REPORT worst-path re-measure (now more urgent
   given F-8.4-3).
