# Phase 8.4.1 — Fix Pass Report (Phase 8.4 Open Items)

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY. No deployment, no broadcast, no wallet, no private keys, no PHRS, no Mainnet, no unsafe bundler mode, no Phase 9.
- **Baseline:** Phase 8.4 commit `5be639f` (forge test 536 passed, 0 failed, fuzz 1000; SDK vitest 127/127; dashboard builds clean).
- **Method:** Coordinator + 3 sergeants (Sergeant 1: F-STREAM-1 + F-EPOCH-1; Sergeant 2: F-8.4-1 + F-DEF-1 + F-GUARD-1 + F-OWN-1; Sergeant 3: F-SDK-RES-1 dashboard + F-RES-GRIEF-1 + INFORMATIONALs). Full regression re-run by the coordinator on the final quiesced tree.
- **Status key:** FIXED AND VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED / ACCEPTED WITH REASON.

## Summary

| Item | Severity | Status |
|---|---|---|
| F-STREAM-1 — checkpoint has no production caller | HIGH | **FIXED AND VERIFIED** |
| F-8.4-1 — defender `checkQuota` stream-blind | MEDIUM | **FIXED AND VERIFIED** |
| F-EPOCH-1 — stale epoch gates mandatory reservation | MEDIUM | **FIXED AND VERIFIED** (one documented deviation, see §3) |
| F-DEF-1 — `recordFailure` never called | LOW | **FIXED AND VERIFIED** |
| F-GUARD-1 — guardian can unpause | LOW | **FIXED AND VERIFIED** |
| F-OWN-1 — one-step `Ownable` | LOW | **FIXED AND VERIFIED** |
| F-SDK-RES-1 — dashboard rejection mapping | LOW | **FIXED AND VERIFIED** |
| F-RES-GRIEF-1 — reservation griefing | LOW | **FIXED AND VERIFIED** (regression proof; no contract change) |
| F-CTX-1 — `abi.decode` over-long input | INFORMATIONAL | **ACCEPTED WITH REASON** (pinned by test) |
| F-BATCH-1 — batch gas bound | INFORMATIONAL | **ACCEPTED WITH REASON** (note corrected) |
| F-SDK-EST-1 — SDK policy-cap check missing | INFORMATIONAL | **FIXED AND VERIFIED** |
| F-T2-1 — legacy 84-byte TIMESTAMP residue | INFORMATIONAL | **ACCEPTED WITH REASON** |

No unresolved CRITICAL. No unresolved HIGH. No unresolved MEDIUM. No unresolved LOW. All four INFORMATIONALs are addressed (one fixed, three accepted with reason).

---

## 1. F-STREAM-1 (HIGH) — FIXED AND VERIFIED

**Finding (Phase 8.4):** the stream checkpoint had no production caller — SDK/dashboard/paymaster never called `checkpointStream()`. Fail-closed functional gap, not an exploit: stream quota was invisible in the default production flow, so stream-backed sponsorship could never validate or settle through the stream.

**Decision:** candidate (a) — the design's own stated requirement (SDK checkpoints before execution). Candidate (b) was explicitly not recommended in the design doc; candidate (c) (`postOp` checkpointing) was rejected on the merits: a settlement-time checkpoint cannot help validation, so it cannot close this gap. No new trusted role was invented.

**Fix (SDK only, zero contract changes):**

- `sdk/src/stream.ts` (NEW) — `checkpointLinkedStream()`: reads the link from the paymaster (`streamOf`, the authority) + controller address; no-op when unlinked/unwired; otherwise sends the permissionless `checkpointStream(streamId)` and waits for receipt. Fail-closed: any read failure or reverted checkpoint throws and nothing is submitted.
- `sdk/src/client.ts:325` — public `GasPass.checkpointStream()` (monitor/dashboard entry point).
- `sdk/src/client.ts:374` — `GasPass.execute()` checkpoints FIRST, before building the op, so the pre-reservation read and bundler simulation both see materialised accrual.
- `sdk/src/index.ts:111–115` — exports.
- `docs/ARCHITECTURE.md` §3.3 updated (SDK now does the checkpointing it previously only "must" do).

**Regression tests (new `sdk/test/stream-checkpoint.test.ts`, 3/3 pass):**

1. No-op when unlinked / materialises accrual when linked.
2. Negative control: the same stream submitted WITHOUT the SDK settles base-only (`stream.spent == 0`).
3. Acceptance: `execute()` validates AND settles with stream quota (stream absorbs the settled cost, base moves 0, reservation settles) with **no hand-placed checkpoint in the file**.

Forge-level guarantees re-verified from the existing `StreamCheckpoint.t.sol` (checkpoint advances accrual; stale checkpoint fails closed; attacker checkpoint = exactly true accrual).

**Composition note:** stream-load-bearing *validation* (base alone insufficient) was previously also blocked by the defender's base-only re-check — that is F-8.4-1 (§2), fixed in this same pass. The two fixes compose: Sergeant 2's end-to-end test proves a stream-backed op validates and settles when the base cap is exhausted.

**Limitation (documented, not a blocker):** dashboard `checkpointStream()`-before-display wiring is not done — the inspection client has no wallet, so there is nothing to wire. The exported `GasPass.checkpointStream()` helper is the wiring point for any future wallet-bearing UI path. The production path (`execute()`) is complete.

---

## 2. F-8.4-1 (MEDIUM) — FIXED AND VERIFIED

**Finding (Phase 8.4):** the defender's `checkQuota` was stream-blind — it saw only base quota, so a stream-backed op could be denied by the defender even when the paymaster would sponsor it from the stream.

**Decision (audit offered two options):** implemented "defender reads the linked stream's accrued quota" — resolved through the policy's paymaster, not a second copy of the wiring. The defender reads `streamOf(policyId, user)` + `streamController()` from the policy's paymaster (new minimal interfaces `IPaymasterStreamLink` / `IStreamAccruedQuota`) and `accruedQuota(streamId)` from that controller — the same link and controller the paymaster's own `_availableQuota` uses, so the two views agree by construction. Any unreadable link/controller/quota contributes 0 (fail-closed on the stream component only); cancelled streams contribute 0 (`accruedQuota` reads 0). Saturating add mirrors the paymaster. Because the paymaster's own check is strictly at least as tight (it also deducts committed reservations, which the defender cannot see), this re-check can only deny an op the paymaster would also deny. No TIMESTAMP added: all reads are storage/checkpoint state only.

**Fix:**

- `contracts/SelfDefendingController.sol` — interfaces `:18` (`IPaymasterStreamLink`), `:25` (`IStreamAccruedQuota`); `checkQuota` rewritten `:386–404`; new `_streamAvailableFor` `:409–435`; `checkQuota` NatSpec updated.
- Comment updates in `tests/regression/StreamCheckpoint.t.sol` (defender-constraint note), `tests/integration/EntryPointInclusion.t.sol` (T4-ext test 6 note), `sdk/src/inspection.ts` (comment corrected to "base + linked-stream accrued quota").

**Regression tests (3, all pass; fail-on-old-code proven):**

- `SelfDefendingController.t.sol::test_checkQuota_countsStreamAccruedQuota` — base exhausted, uncheckpointed stream contributes 0, checkpointed 0.6 ether covers 0.5/0.6 but not 0.6+1.
- `SelfDefendingController.t.sol::test_checkQuota_cancelledStreamContributesZero` — cancelled stream contributes 0.
- `tests/regression/Phase84FollowUpFixes.t.sol::test_f841_streamBackedOpValidatesWhenBaseExhausted` — end-to-end: base per-user cap exhausted, checkpointed stream 0.002 ether covers WORST 0.00112 ether; op validates and settles from the stream (previously reverted `DefenderQuotaCheckFailed`).
- Fail-on-old-code: stashing `SelfDefendingController.sol` makes all 3 tests fail on the old code; restored.

---

## 3. F-EPOCH-1 (MEDIUM) — FIXED AND VERIFIED

**Finding (Phase 8.4):** stored-epoch staleness gated mandatory reservation too (bounded ≤1×`maxSpendPerTx`): with a stale epoch, `hasValidReservation` could read true for an expired reservation, and the mandatory-reservation check had no independent expiry anchor.

**Decision — neither audit option as written, with documented reasoning:**

- (i) `rollover()` inside the mandatory path is unimplementable — validation is `view` and cannot write state.
- (ii) A `block.timestamp` check in `hasValidReservation` was **rejected** — it would put an unflippable TIMESTAMP on the validation path, tripping this phase's stop condition (ERC-7562 compliance un-establishable for mandatory policies).
- Implemented instead: a **`validUntil` clamp to the reservation's stored `expiresAt`** — the codebase's own established pattern (`_packValidationData` NatSpec: "the paymaster does not need `now` to enforce it"). The EntryPoint enforces `validUntil` at inclusion (AA32), so an expired reservation is rejected at admission even though the view still reads it.

**Fix:**

- `contracts/SponsorshipReservation.sol:68,653` — new view `reservationExpiry(userOpHash)` (0 for unknown/terminal); NatSpec updated.
- `contracts/GasPassPaymaster.sol:1423,1441,1481,1133` — `_packValidationData` gains the clamp; new `_reservationExpiry()` helper (mirrors `_streamEndTime`); the call site passes it **only when `policy.requiresReservation`**, so non-mandatory ops are never clamped to an expired reservation.

**Regression tests (5 new, all pass):**

- `tests/regression/MandatoryReservation.t.sol:294,318,335,350` (4 tests).
- `tests/integration/EntryPointInclusion.t.sol:641` — `test_t4ext_reservationExpiredStaleEpoch_rejectedAA32` (real EntryPoint, far-future anchor proving the clamp rejects).
- Fail-on-old-code proven via a pristine `5be639f` worktree: the headline test FAILS there (`validUntil` = anchor `1700001501` ≠ expiry `1700000600`); the control passes; worktree removed afterwards.

**Documented deviation / residue:** the audit's literal test ("assert `hasValidReservation` returns false with a stale epoch") cannot pass without a banned opcode. Test 1 instead proves the honest pair — the view still reads true (documented residue) AND the op is rejected via a past `validUntil`. Enforcement is proven at admission level. No SDK `rolloverHour()` call was added — the clamp closes the admission gap, so no extra transaction per op is needed.

---

## 4. F-DEF-1 (LOW) — FIXED AND VERIFIED

**Finding (Phase 8.4):** `recordFailure` was never called — the defender's failure-rate signal had no on-chain source, so `getFailureRate` could never trip on real failures.

**Decision (audit offered off-chain monitor OR postOp-recorded ledger):** implemented the on-chain option — `postOp` now calls `defender.recordFailure(policyId)` when `mode == PostOpMode.opReverted` (included-but-reverted ops), best-effort try/catch with `DefenderReportFailed(..., "recordFailure")` on failure, so settlement can never break. Only `opReverted` records: `opSucceeded` is not a failure, and `postOpReverted` is the EntryPoint's retry of an already-attempted postOp (recording there would double-count a success whose first postOp attempt reverted; and a reverted postOp never reaches this block — the only postOp revert path, cancelled-stream debit, reverts deterministically on retry). Failed *validations* still cannot be recorded on-chain (EntryPoint try/catch rollback) — documented in both headers, not hidden; no auto-trip wired to `getFailureRate` as a validation-failure signal.

**Fix:**

- `contracts/GasPassPaymaster.sol:1649–1657` (postOp defender-reporting block); header decision 6 updated (`:181–198`).
- `contracts/SelfDefendingController.sol` header decision 3 (`:88–95`) and `recordFailure` NatSpec (`:340–350`) updated.

**Regression tests (`tests/regression/Phase84FollowUpFixes.t.sol`, all pass):**

- `test_fdef1_opRevertedPostOpRecordsFailure` — failure rate 0→1/s, reverted op still settles per Invariant VIII.
- `test_fdef1_opSucceededPostOpRecordsNoFailure` — rate stays 0, attempt still recorded.
- `test_fdef1_twoRevertedOpsCountTwo` — rate 2/s.
- Fail-on-old-code: a temporary probe test failed on the stashed (old) paymaster and passed on the fixed paymaster; probe deleted afterwards.

**Gas consequence:** the F-DEF-1 feed adds ≈29.8k gas to the worst-case `opReverted` postOp path — see §9. The floor was NOT lowered; the path still fits under the 600,000 floor.

---

## 5. F-GUARD-1 (LOW) — FIXED AND VERIFIED

**Finding (Phase 8.4):** the guardian could unpause — a pause/unpause asymmetry that let a lower-privilege role restore a system the owner had paused.

**Fix:** `unpause()` is now `onlyOwner`; `pause()` stays `onlyOwnerOrGuardian`. Mirrors the defender (`unpauseAll` admin-only).

- `contracts/GasPassPaymaster.sol:762` (`function unpause() external onlyOwner`); guardian NatSpec (`:418`, constructor param doc) and `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` updated.

**Regression tests:**

- `tests/regression/Phase84FollowUpFixes.t.sol::test_fguard1_guardianMayPauseButNotUnpause` — guardian pause OK, guardian unpause reverts `OwnableUnauthorizedAccount`, owner unpause OK, stranger pause reverts. PASS.
- Pre-existing `tests/unit/GasPassPaymaster.t.sol::test_pause_guardianMayPauseNotConfig` was updated to the fixed behaviour and renamed `test_pause_guardianMayPauseNotUnpause` — it asserted the finding itself. This is the intended behaviour change, not a weakening.
- Fail-on-old-code: the updated test fails on the stashed old paymaster (guardian unpause succeeded). PROVEN.

---

## 6. F-OWN-1 (LOW) — FIXED AND VERIFIED

**Finding (Phase 8.4):** one-step `Ownable` — ownership could be transferred in a single transaction with no acceptance step, so a typo'd address would permanently brick admin control.

**Fix:** migrated all three contracts to OpenZeppelin `Ownable2Step` (v5.7.0, already in `lib/`): `transferOwnership` only nominates a pending owner; `acceptOwnership` is required. Constructors still call `Ownable(...)` (OZ pattern — `Ownable2Step` defines no constructor; both imports retained). No other code changes needed; no `transferOwnership` callers exist in scripts/tests.

- `contracts/GasPassPaymaster.sol:5,329`, `contracts/GasStreamController.sol:5,27`, `contracts/SponsorshipReservation.sol:5,185` (+ one-line NatSpec note at each declaration).

**Regression tests (`tests/regression/Phase84FollowUpFixes.t.sol`, all pass):**

- `test_fown1_paymasterTwoStepOwnership`, `test_fown1_streamTwoStepOwnership`, `test_fown1_reservationTwoStepOwnership` — each pins: owner unchanged until accept, non-pending cannot accept, accept moves ownership and clears pending, old owner loses control (onlyOwner call reverts); reservation test additionally pins the cancel path (`transferOwnership(address(0))`).
- Fail-on-old-code: stashing all three contracts makes `forge build` fail (`Member "pendingOwner" not found` — the tests cannot even compile against one-step `Ownable`). PROVEN.
- ABIs regenerated (4 generators; `acceptOwnership` / `pendingOwner` / `OwnershipTransferStarted` now present for all three contracts; second regeneration byte-identical, md5 OK ×4). `sdk/src/abis.generated.ts` unchanged (error-only ABI; no new errors).

---

## 7. F-SDK-RES-1 — dashboard rejection mapping (LOW) — FIXED AND VERIFIED

**Finding (Phase 8.4):** the SDK side of mandatory-reservation error decoding was already closed; only the dashboard rejection mapping remained open — the dashboard showed a generic error when a mandatory reservation was missing/invalid/expired.

**Verification against the real layers (not the audit summary):** contract `contracts/GasPassPaymaster.sol:582` declares `ReservationRequired(bytes32,bytes32)`, reverted by check 10b (`:1837–1853`); SDK decoder `sdk/src/errors.ts:707` already maps it. The dashboard gap was real: `app/src/screens/TransactionExplorer.tsx:109` does `REJECTION_REASONS.find(...)`, which returned `undefined` for this code → generic fallback text.

**Fix (dashboard only, no redesign):**

- `app/src/rejections.ts:169,178` — added `RESERVATION_REQUIRED` and `RESERVATION_NOT_CONFIGURED` (Policy violations, GasPassPaymaster, validationStep 10 = check 10b). Header count note corrected: SDK enum has 47 codes, not 34; dashboard now 35 reasons + 1 fallback; the other 11 SDK codes are reservation-bookkeeping codes that never revert during validation. `REJECTION_REASON_COUNT` 33 → 35.
- `app/src/rejections-reconciliation.ts:58–59` — both codes mapped to their contract errors; count notes corrected (SDK ERROR_MAP is 57 entries = 55 names + 2 wrappers, verified programmatically); unmapped-reservation note corrected 18 → 16 (the Phase 7.2 note was stale — `ReservationNotConfigured` was already SDK-mapped). `ReservationReadFailed` stays unmapped: no SDK code exists for it.
- `sdk/README.md` — added the missing `RESERVATION_REQUIRED` table row; fixed a stale 500,000 postOp floor number in the same table (floor is 600,000).
- `app/package.json` — added `test:rejections` script.

**Regression test (`app/src/rejections.test.ts`, new, 7/7 pass, exit 0):** entry fields; verbatim TransactionExplorer lookup resolving; reconciliation mapping; generated-ABI cross-checks (inputs + selector = keccak256 of signature for both errors); count/uniqueness. Fail-on-old-code: with the two mapping files stashed, **4/7 fail**; restored, 7/7.

One test-side fix, no source change: the first dashboard typecheck failed on the new test's `process.exit(1)` (no `@types/node` in the app) — changed to the repo convention (`throw`), as in `engine.test.ts`.

---

## 8. F-RES-GRIEF-1 (LOW) — FIXED AND VERIFIED

**Finding (Phase 8.4):** reservation griefing — a reserver could lock a victim's full quota with a reservation, blocking the victim's sponsored ops.

**Fix:** the audit remediation as written ("none proposed beyond the existing self-release + sweep") — the fix is the regression proof, not a new restriction on the reserver role. The existing self-release + expiry sweep already bound the grief (≤ maxSpendPerTx, ≤ 1 h TTL); this pass proves it.

**Regression tests (`tests/regression/ReservationGriefing.t.sol`, new, 4/4 pass, tight policy `perUserCap = WORST`):**

- `test_griefing_lockBlocksOp_selfReleaseUnblocks` (:61) — full-quota lock → victim's op reverts `InsufficientQuota(WORST, 0)` → victim self-releases → same op validates and settles.
- `test_griefing_otherUserUnaffected` (:88) — lock on user A leaves user B validating/settling under the same policy.
- `test_griefing_reReserveAfterRelease_needsFreshHash_userReleasesAgain` (:104) — released hash is terminal; re-lock needs a fresh hash/transaction, stays bounded (≤ maxSpendPerTx, ≤ 1 h TTL), and is again self-releasable.
- `test_griefing_lockCannotExceedBounds` (:132) — over-cap and over-TTL reserves revert; a stranger cannot release the victim's lock.

**Mutation proof:** with `release()` temporarily narrowed to reserver-only, **2/4 fail** (`CallerNotReserver`); contract restored byte-identical afterwards (verified with `cmp` against a pre-mutation backup; restored by file copy, never `git checkout`, so siblings' uncommitted diffs were untouched).

---

## 9. INFORMATIONAL findings — all addressed

### F-CTX-1 — ACCEPTED WITH REASON

Open question: `abi.decode` on over-long input. Closed empirically: a scratch Foundry test proved over-long input decodes its prefix (trailing bytes ignored) and too-short input reverts (fail-closed). Kept permanently as `tests/regression/ContextDecodeFallthrough.t.sol` (2/2 pass) so the acceptance rests on a pinned test. Documented in `PHASE_8_4_SECURITY_AUDIT.md` §2.12.

### F-BATCH-1 — ACCEPTED WITH REASON (original note corrected)

The bound is the op's *declared verification gas limit* (AA36 on overrun), not `maxGasPerTx` — `_extractCalls` runs at check 6, before the check-7 bound. Sponsor exposure per op is still capped by declared limits. No code change. Documented in audit §2.12.

### F-SDK-EST-1 — FIXED AND VERIFIED

The SDK had no pre-sign policy-cap check. `sdk/src/userOp.ts:367` adds the new exported `assertWithinPolicyCaps`, called at `:603–620` (step 4b, after limits are final, before the hash is computed): reads the stored policy via `getPolicy` and throws `GasBoundExceededError` (total gas > `maxGasPerTx`) or `MaxSpendPerTxExceededError` (worst-case cost > `maxSpendPerTx`, 0 = unlimited), mirroring paymaster checks 7–8 and `evaluateSponsorship` exactly; policy-read failure throws fail-closed. Exported from `sdk/src/index.ts`.

Tests: `sdk/test/userop.test.ts:677` new describe, 6 tests (over-cap gas/spend with 0 signing calls counted, exact-boundary pass, explicit limits without bundler, read-failure fail-closed, direct helper unit test); mock client now answers `getPolicy` via selector-branched `eth_call`. userop 30/30, full SDK vitest 133/133 at the time (136/136 on the final tree, see §10), `tsc --noEmit` exit 0. Documented in audit §2.12 as FIXED.

### F-T2-1 — ACCEPTED WITH REASON

Legacy R1 residue; disappears only on the owner flag flip (on-chain transaction, prohibited in this phase); SDK never emits 84-byte data; T2 scan classifies all 35 occurrences. No code change. Documented in audit §2.12.

---

## 10. Full regression — coordinator, final quiesced tree

All commands run by the coordinator on the final tree (all three sergeants' work merged, no remaining uncommitted work except this report).

| Check | Command | Result |
|---|---|---|
| forge build | `forge build` | **exit 0** (pre-existing `vm.warp` lint warnings only) |
| forge test (fuzz 1000) | `forge test --fuzz-runs 1000` | **558 passed, 0 failed, 2 skipped (560 total), 32 suites, ~183 s, exit 0** (baseline 536/0/2, 29 suites; +22 tests, +3 suites) |
| Invariants | included in forge test | 14 assertions / 9 suites, all pass |
| Attack Arena | included in forge test | 10/10 |
| Adversarial | included in forge test | 17/17 |
| Reservation race tests | included in forge test | `ReservationRaceTest`, `ReservationGriefingTest`, `CrossFeatureTest` — all pass |
| Gas profiles | `forge test --match-contract GasProfilesPhase84Test -vv` | **11/11 pass** — see §11 |
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | **exit 0** |
| SDK Vitest | `cd sdk && npx vitest run` | **136 passed, 0 failed, 10 files, exit 0** (baseline 127/127, 9 files) |
| Dashboard typecheck | `cd app && npm run typecheck` | **exit 0** |
| Dashboard production build | `cd app && npm run build` | **exit 0** (chunk-size warning only, pre-existing) |
| Dashboard rejection tests | `cd app && npm run test:rejections` | **7/7 pass, exit 0** |
| Dashboard optimizer tests | `cd app && npm run test:optimizer` | **19/19 pass, exit 0** |
| ABI reconciliation | 4 generators run twice + `md5sum -c` | **OK ×4, byte-identical**; SpendSettled 8 fields incl. `postOpGasReserveCost` in SDK inspection ABI + dashboard ABI; `reservationExpiry` in reservation + app ABIs; `ReservationRequired` in SDK + app ABIs |
| TIMESTAMP bytecode scan | `python3 scripts/erc7562_timestamp_scan.py` | **exit 0** — 35 occurrences, all classified, bytecode counts match; validation-path residue only legacy R1 (`GasPassPaymaster.sol:1432`) |
| Secret scan | grep for key/mnemonic patterns + `.env` search | **clean** — only anvil's public well-known test keys in `sdk/examples/local-deploy.ts` (documented local-only), `.env.example` placeholders, forge-std library code; no `.env` file; `cache/` gitignored |
| Git working-tree audit | `git status`, `git log` | HEAD `5be639f` (Phase 8.4); no remote; this pass's changes committed as the fix-pass commit (see §13) |

The 2 skipped forge tests are the live-gate tests requiring `GASPASS_LIVE_GATE_TEST=1` — correctly not run locally. No tests were skipped, weakened, deleted, or excluded to obtain a passing result. One pre-existing test was updated because it asserted the old vulnerable behaviour (F-GUARD-1, §5) — that is the intended behaviour change, not a weakening.

Suite composition (32 suites, verified via `forge test --list`): AttackArenaTest, RemediationAdversarialTest, GasPassInvariantTest, ReservationRaceTest, ReservationGriefingTest, CrossFeatureTest, StreamCheckpointTest, MandatoryReservationTest, Phase84FollowUpFixesTest, ContextDecodeFallthroughTest, EntryPointInclusionTest, NetworkSafetyGateTest, NetworkSafetyGateRpcTest, GasProfilesPhase84Test, GasProfilesTest, DepositInfoTest, ERC7562RemediationTest, RemediationR1Test, RemediationTest, RemediationEntitlementTest, RemediationPostOpGasTest, and the remaining unit/integration suites.

---

## 11. Gas vs floors — re-measured by the coordinator

`GasProfilesPhase84Test` (11 tests, all pass) on the final tree:

| Path | Measured | Floor | Headroom |
|---|---|---|---|
| Validate worst-case valid path | 260,170 | 300,000 | 39,830 (13.3%) |
| PostOp worst-case valid path | 540,960 | 600,000 | 59,040 (9.8%) |
| PostOp worst-case valid path (`opReverted`) | **570,717** | 600,000 | **29,283 (4.9%)** |

The `opReverted` postOp path is the new binding worst case (F-DEF-1 feed ≈ +29.8k vs Phase 8.4). Floors were NOT lowered. `docs/GAS_REPORT.md` §12 table + §12.2 note updated with these numbers (other validate paths +~4–8k from the defender's stream reads; postOp success base 383,816).

**Watch item:** postOp headroom is now 4.9% on the worst path, thinner than Phase 8.4's 10.9%. If `postOp` gets more expensive, the floor and the reserve must rise together — never lower the floor to force a pass.

---

## 12. Externally blocked items — confirmed still blocked (not attempted)

| Item | Status | Needed from the user / external |
|---|---|---|
| T13 live safe-mode verdict | BLOCKED | Debug-API endpoint + testnet wallet + PHRS |
| Legacy 84-byte flag flip | BLOCKED | On-chain owner transaction after deploy |
| B1 competition link/source | BLOCKED | Official link, or standalone-build confirmation |
| B2 testnet deployer wallet | BLOCKED | Testnet-only wallet via secure channel, never chat |
| B3 PHRS funding | BLOCKED | PHRS for deployer (deploy ≈0.0165 PHRS at measured 1 gwei) |
| B14 git remote | BLOCKED | Remote URL for backup |
| Per-transaction gas limit | NOT TESTED | Live measurement (block gas limit 1,000,000,000 is not the per-tx limit) |
| Relayer implementation | NOT TESTED | Option A (recommended) is zero new code — nothing to implement; option B (EIP-712) only after T3/T11 decisions — not implemented in this pass |

---

## 13. Files changed and commit

Sergeant 1: `sdk/src/stream.ts` (new), `sdk/src/client.ts`, `sdk/src/index.ts`, `sdk/test/stream-checkpoint.test.ts` (new), `contracts/SponsorshipReservation.sol`, `contracts/GasPassPaymaster.sol`, `tests/regression/MandatoryReservation.t.sol`, `tests/integration/EntryPointInclusion.t.sol`, `docs/ARCHITECTURE.md`, `PHASE_8_4_FIX_PASS_SERGEANT_1_REPORT.md` (new).

Sergeant 2: `contracts/SelfDefendingController.sol`, `contracts/GasPassPaymaster.sol`, `contracts/GasStreamController.sol`, `contracts/SponsorshipReservation.sol`, `tests/regression/Phase84FollowUpFixes.t.sol` (new), `tests/unit/SelfDefendingController.t.sol`, `tests/unit/GasPassPaymaster.t.sol`, `tests/gas/GasProfilesPhase84.t.sol`, `docs/GAS_REPORT.md`, `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`, `sdk/src/inspection.ts`, ABI regenerations (`sdk/src/*-abis.generated.ts`, `app/src/abis.generated.ts`), comment updates in `tests/regression/StreamCheckpoint.t.sol`, `tests/integration/EntryPointInclusion.t.sol`.

Sergeant 3: `app/src/rejections.ts`, `app/src/rejections-reconciliation.ts`, `app/src/rejections.test.ts` (new), `app/package.json`, `tests/regression/ReservationGriefing.t.sol` (new), `tests/regression/ContextDecodeFallthrough.t.sol` (new), `sdk/src/userOp.ts`, `sdk/src/index.ts`, `sdk/test/userop.test.ts`, `sdk/README.md`, `PHASE_8_4_SECURITY_AUDIT.md` §2.12, `PHASE_8_4_SERGEANT_3_FOLLOWUP_REPORT.md` (new).

Coordinator: `PHASE_8_4_1_FIX_REPORT.md` (this file), `PHASE_8_4_SECURITY_AUDIT.md` addendum (status update for §0, history preserved).

Committed locally on branch `master`; no remote exists, nothing pushed.

---

## 14. Incidental findings (out of scope, not fixed in this pass)

Noted by Sergeant 3 while working; left for the Phase 8.5 independent audit to assess:

- `RESERVATION_ERROR` is still absent from the SDK README table.
- The dashboard lists only `ZeroUser` (not `ZeroAddress`) under `VALIDATION_ERROR`, though the SDK maps both.
- The audit §0 "Five LOW findings remain open" line is now stale — corrected by the addendum added to `PHASE_8_4_SECURITY_AUDIT.md` in this pass.

## 15. Readiness for Phase 8.5

All Phase 8.4 open items are closed. The code is ready for the independent audit: forge test 558/0/2 (fuzz 1000), SDK vitest 136/136, dashboard typecheck + build clean, ABI regeneration deterministic, TIMESTAMP scan clean except the documented legacy-R1 residue, secret scan clean, working tree committed locally. The remaining blockers are all external (T13, flag flip, B1/B2/B3/B14, per-tx gas limit) and are listed in §12.
