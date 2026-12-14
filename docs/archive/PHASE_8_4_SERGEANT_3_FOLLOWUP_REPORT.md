# Phase 8.4 Follow-up — Sergeant 3 Report (F-SDK-RES-1, F-RES-GRIEF-1, 4× INFORMATIONAL)

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY. No deployment, no broadcast, no wallet, no private keys, no PHRS, no Mainnet.
- **Scope:** exactly the three items assigned — F-SDK-RES-1 (dashboard side), F-RES-GRIEF-1, and the four INFORMATIONAL findings (F-CTX-1, F-BATCH-1, F-SDK-EST-1, F-T2-1). No other finding was touched.
- **Baseline preserved:** 116-byte paymasterData; 300,000 verification gas floor; 600,000 postOp gas floor (not lowered); R1–R10 ERC-7562 remediation; per-policy mandatory reservation (check 10b); stored-epoch rollover; validUntil clamping; stream checkpoint; postOp settlement accounting; fail-closed behaviour. No existing check was weakened; no existing assertion was loosened.
- **Shared-tree note:** sibling sergeants are concurrently editing the same working tree (uncommitted contract diffs for F-OWN-1, F-DEF-1, F-8.4-1 were observed during this task — none of them is mine and none was touched). Full-suite numbers below therefore cover the shared in-flight tree, not only my diff; the targeted suites for my own files are listed separately and are unaffected by that.

## 1. F-SDK-RES-1 — dashboard mapping (LOW) — FIXED AND VERIFIED

**Verified against the actual layers (not the audit summary alone):**
- Contract: `contracts/GasPassPaymaster.sol:582` declares `error ReservationRequired(bytes32 policyId, bytes32 userOpHash)`; check 10b (`:1837-1853`, called at `:1072`) reverts it when `requiresReservation == true` and no valid reservation exists for the UserOp hash. A second check-10b revert, `ReservationNotConfigured()`, fires when no reservation layer is configured under a mandatory policy.
- SDK decoder: `sdk/src/errors.ts:707` maps `ReservationRequired` → `RESERVATION_REQUIRED` (`ReservationRequiredError`); `ReservationNotConfigured` is likewise decoded. SDK side was already closed — confirmed, not re-done.
- Dashboard gap (confirmed): `app/src/rejections.ts` had no entry for either code, so `TransactionExplorer` (`app/src/screens/TransactionExplorer.tsx:109`, `REJECTION_REASONS.find(r => r.code === record.rejectionCode)`) resolved `reason === undefined` and rendered the generic fallback text with no source/validation-step line.

**Fix (dashboard only, no redesign):**
- `app/src/rejections.ts` — added `RESERVATION_REQUIRED` (Policy violations, source GasPassPaymaster, validationStep 10 = check 10b) and `RESERVATION_NOT_CONFIGURED` (same category/source/step; the "missing layer" half of "missing" in the assignment). Header count note corrected: the SDK enum carries 47 codes, not 34; the dashboard lists 35 reasons + 1 fallback; the other 11 SDK codes are reservation-bookkeeping codes that never revert during validation and stay unmapped by design. `REJECTION_REASON_COUNT` 33 → 35.
- `app/src/rejections-reconciliation.ts` — added both codes to `REJECTION_CONTRACT_ERRORS` (`ReservationRequired`, `ReservationNotConfigured`); corrected the count notes (42 contract names → 36 codes; SDK ERROR_MAP is 57 entries = 55 names + 2 wrappers, verified programmatically); corrected the unmapped-reservation note (16 declarations, not 18 — `ReservationNotConfigured` was already SDK-mapped since Phase 8.x, the Phase 7.2 note was stale); added a "Mapped (Phase 8.4, F-SDK-RES-1)" note recording the two mappings and that `ReservationReadFailed` remains unmapped because no SDK code exists for it (it still surfaces as UNKNOWN_ERROR with `revertName` preserved).
- `sdk/README.md` — added the missing `RESERVATION_REQUIRED` row to the error table; fixed a stale floor number in the same table (`PM_POST_OP_GAS_TOO_LOW` said 500,000 — the floor is 600,000 since the Phase 8.4 raise).
- `app/package.json` — added `test:rejections` script (node-run, no new dependency, same convention as `test:optimizer`).

**Regression test:** `app/src/rejections.test.ts` (new, 7 tests) — entry fields for both codes; the verbatim TransactionExplorer `find`-by-code lookup resolves (previously `undefined`); reconciliation mapping; generated-ABI cross-checks (`ReservationRequired(bytes32,bytes32)` inputs + selector = keccak256 of the signature; `ReservationNotConfigured()` likewise); count/duplicate-code self-consistency.
- Result: **7/7 pass** (`npm run test:rejections`, exit 0).
- Fail-on-old-code: with `rejections.ts` + `rejections-reconciliation.ts` stashed (old code), **4/7 fail** (the 3 ABI/count tests are controls that pass either way); restored, 7/7 again.

## 2. F-RES-GRIEF-1 — reservation griefing (LOW) — FIXED AND VERIFIED (test proof; no contract change)

**Audit remediation applied as written:** "none proposed beyond the existing self-release + sweep." No contract change was made — the fix is the regression proof that those mitigations close the vector end to end. (A contract change here would have meant inventing a new restriction on the reserver role, which the audit does not ask for.)

**Regression test:** `tests/regression/ReservationGriefing.t.sol` (new, 4 tests, tight policy `perUserCap = WORST` so one full reservation exhausts the victim):
- `test_griefing_lockBlocksOp_selfReleaseUnblocks` — reserver locks the victim's full quota; the victim's own op (different hash) reverts `InsufficientQuota(WORST, 0)`; the victim self-releases via `release()` (no reserver/owner/admin needed); the same op then validates and settles.
- `test_griefing_otherUserUnaffected` — a full lock on user A leaves user B's op under the same policy validating and settling (per-(policy,user) scoping at the validation level, not just the aggregate).
- `test_griefing_reReserveAfterRelease_needsFreshHash_userReleasesAgain` — a released hash is terminal (hash-once-ever), so re-locking needs a fresh hash and a fresh reserver transaction; the new lock is again bounded (≤ maxSpendPerTx, ≤ 1 h TTL, asserted from the stored reservation) and again self-releasable.
- `test_griefing_lockCannotExceedBounds` — reserve above maxSpendPerTx and above the 1 h TTL both revert; a stranger cannot release the victim's lock (only reserver or the reservation's own user).
- Result: **4/4 pass** (`forge test --match-contract ReservationGriefingTest`).
- Mutation proof (fail-on-weakened-code): with `release()` temporarily narrowed to reserver-only (self-release removed), **2/4 fail** (`CallerNotReserver` on the two self-release tests); contract restored byte-identical afterwards (verified with `cmp` against a backup copy taken before the mutation; the restore was done by file copy, never by `git checkout`, so the siblings' uncommitted contract diffs were untouched).

## 3. INFORMATIONAL findings — dispositions

### F-CTX-1 — ACCEPTED (with empirical evidence)
`_decodeContext` fallthrough. The open question (abi.decode on over-long input) is closed by experiment: a scratch Foundry test (2/2) proved `abi.decode` IGNORES trailing bytes (a 200-byte input decodes its first 96 bytes correctly) and REVERTS on too-short input (< 96 bytes, fail-closed). Kept permanently as `tests/regression/ContextDecodeFallthrough.t.sol` (2/2 pass) so the acceptance rests on a pinned test, not an assertion. Reason: the fallthrough is deterministic — policyId/user/userOpHash are prefix-identical across formats, the stream comes from `streamOf`, and the R-1 guard + `settled` mark still apply; reachable only from a context the EntryPoint did not get from this paymaster's validation. No code change. Documented in `PHASE_8_4_SECURITY_AUDIT.md` §2.12.

### F-BATCH-1 — ACCEPTED (with a correction to the original note)
Unbounded batch in `_extractCalls`. Accepted: the loop does O(1) work per call with fail-fast revert on the first empty inner call, and its cost is bounded by the op's DECLARED verification gas limit (AA36 on overrun, before execution) — the original note said "bounded by declared limits + maxGasPerTx", which is imprecise because `_extractCalls` runs at check 6, before the check-7 gas bound. Sponsor exposure per op is still capped by the declared limits check 7 enforces regardless of batch length; a malicious batch can only burn its own prefund / fail its own validation. No code change. Documented in the audit file §2.12.

### F-SDK-EST-1 — FIXED AND VERIFIED
No client-side cap check before signing. `sdk/src/userOp.ts`: new exported `assertWithinPolicyCaps` (step 4b in `buildUnsignedUserOp`, after gas limits are final and floors clamped, before the userOpHash is computed) reads the stored policy via `getPolicy` and throws `GasBoundExceededError` (total declared gas > `maxGasPerTx`) or `MaxSpendPerTxExceededError` (worst-case cost > `maxSpendPerTx`, 0 = unlimited) — mirroring the paymaster's checks 7–8 and the advisory `evaluateSponsorship` checks exactly. A policy-read failure throws (fail-closed). Per-component caps remain enforced only at validation (out of scope). The contract remains the enforcement point. Exported from `sdk/src/index.ts`.
- Regression tests: `sdk/test/userop.test.ts`, new describe "pre-sign policy-cap check (F-SDK-EST-1)", 6 tests — over-cap gas (typed error + 0 signing calls, counted via a signing-count wallet client), over-cap spend (same), exact-boundary pass (inclusive), explicit over-cap limits with no bundler, policy-read failure fail-closed (`BundlerError`), direct helper unit test. The mock public client answers `getPolicy` via eth_call (selector-branched; caps mutable per test; generous defaults so all 24 pre-existing tests still pass).
- Result: **userop 30/30 pass** (24 pre-existing + 6 new); **full SDK vitest 133/133** (was 127); **`npx tsc --noEmit` exit 0**.
- Documented in the audit file §2.12 as FIXED.

### F-T2-1 — ACCEPTED
Validation-path TIMESTAMP residue (legacy R1 `validUntil`). Accepted: it disappears only when the owner flips `legacyPaymasterDataAllowed` (on-chain transaction, prohibited in this phase); the SDK never emits 84-byte data, so no new 84-byte op can be created from this codebase; the T2 scan classifies all 35 occurrences. No code change in this pass; the flag flip remains an owner decision after deploy. Documented in the audit file §2.12.

## 4. Incidental findings (found while working; NOT in scope, not fixed beyond the one-line doc corrections noted above)

- The SDK README error table was missing `RESERVATION_REQUIRED` (fixed, §1) and carried a stale 500,000 postOp floor (fixed, §1). `RESERVATION_ERROR` (generic base-class code) is still absent from that table — pre-existing doc gap, flagged, not changed.
- The dashboard reconciliation previously listed `ZeroAddress` as unmapped while the SDK maps it to `VALIDATION_ERROR` (dashboard lists only `ZeroUser` there) — pre-existing gap, flagged in the reconciliation note, not changed (out of scope for F-SDK-RES-1).
- The audit file's §0 "Five LOW findings remain open" line is now stale in the shared tree (siblings are landing F-OWN-1 / F-DEF-1 / F-8.4-1 fixes concurrently) — left for the coordinator to update; not touched here.

## 5. Verification — commands and exit codes

| Check | Command | Result |
|---|---|---|
| Dashboard rejection tests | `cd app && npm run test:rejections` | 7 passed, 0 failed, exit 0 |
| Dashboard rejection fail-on-old-code | stash `rejections*.ts`, rerun test | 4 failed (expected), then 7/7 after restore |
| Griefing tests | `forge test --match-contract ReservationGriefingTest` | 4 passed, 0 failed |
| Griefing mutation proof | reserver-only `release()`, rerun | 2 failed (expected); restored byte-identical, 4/4 again |
| F-CTX-1 tests | `forge test --match-contract ContextDecodeFallthroughTest` | 2 passed, 0 failed |
| SDK userop tests | `cd sdk && npx vitest run test/userop.test.ts` | 30 passed, 0 failed |
| SDK full suite | `cd sdk && npx vitest run` | 133 passed, 0 failed, 9 files |
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| Forge build | `forge build` | exit 0 (pre-existing `vm.warp` lint warnings only) |
| Full forge suite | `forge test --fuzz-runs 1000` | **553 passed, 0 failed, 2 skipped (555 total), 32 suites, exit 0** — baseline was 536/0/2 in 29 suites; +17 tests are this task's 6 (4 griefing + 2 F-CTX-1) plus siblings' in-flight additions. The 2 skipped are the same live-gate tests skipped by design. |
| Dashboard typecheck + build | `cd app && npm run typecheck && npm run build` | exit 0 both (chunk-size warning only, pre-existing). NOTE: the first typecheck run failed on my new test file's `process.exit(1)` (no @types/node in the app) — fixed in the TEST to the repo convention (`throw`), no source change. |
| Dashboard optimizer tests | `cd app && npm run test:optimizer` | 19 passed, 0 failed |

## 6. Files changed (this task only)

- `app/src/rejections.ts` (2 entries + count note), `app/src/rejections-reconciliation.ts` (2 mappings + notes), `app/src/rejections.test.ts` (new, 7 tests), `app/package.json` (`test:rejections` script).
- `tests/regression/ReservationGriefing.t.sol` (new, 4 tests), `tests/regression/ContextDecodeFallthrough.t.sol` (new, 2 tests).
- `sdk/src/userOp.ts` (`assertWithinPolicyCaps` + step 4b call), `sdk/src/index.ts` (export), `sdk/test/userop.test.ts` (mock `getPolicy` answers + 6 new tests), `sdk/README.md` (1 row + 1 floor-number fix).
- `PHASE_8_4_SECURITY_AUDIT.md` §2.12 (4 dispositions), this report.
- No contract file was modified by this task (the contract diffs in the working tree belong to sibling sergeants).

## 7. Status summary

| Item | Status |
|---|---|
| F-SDK-RES-1 (dashboard) | **FIXED AND VERIFIED** |
| F-RES-GRIEF-1 | **FIXED AND VERIFIED** (regression proof; audit remediation required no contract change) |
| F-CTX-1 | **ACCEPTED WITH REASON** (empirically grounded, pinned by test) |
| F-BATCH-1 | **ACCEPTED WITH REASON** (original note corrected) |
| F-SDK-EST-1 | **FIXED AND VERIFIED** |
| F-T2-1 | **ACCEPTED WITH REASON** |

No STOP condition was triggered: no fix weakens budget enforcement, no reservation bypass, no ERC-7562 compliance question arose, no CRITICAL/HIGH vulnerability was exposed, and no security assertion was weakened to pass a test (one test bug of mine — an `expectRevert` consumed by a view call inside its arguments — was fixed in the TEST, not by weakening any check).
