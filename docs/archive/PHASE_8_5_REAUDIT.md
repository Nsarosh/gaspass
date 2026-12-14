# Phase 8.5 Re-Audit — Independent Security Review of the Remediated Code

**Project:** Pharos GasPass (Pharos Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state audited:** HEAD `7305845` ("Phase 8.5.1: fix all Phase 8.5 audit findings"), working tree clean before and after.
**Auditors:** Three independent re-audit sergeants, coordinated independently of both the Phase 8.5 audit team and the Phase 8.5.1 fix team. No auditor modified any source file, config, test, or deployment script. All probe tests were written in disposable copies under `/tmp`; the repo was verified untouched (`git status` clean) after every session.

## 1. Executive summary

**Fresh verdict: CONDITIONAL PASS** (see `PHASE_8_5_REAUDIT_VERDICT.md`).

All three Phase 8.5 blockers are re-proven closed by independent reproduction against the real canonical EntryPoint v0.7.0 bytecode:

- **8.5-CRIT-1** (`validUntil = 0` bypasses every expiry clamp) — **RE-PROVEN CLOSED**. The zero-anchor reject at `GasPassPaymaster.sol:1448` was verified by code read and by 8 fresh probe tests through real `handleOps` (6 rejection probes across all five clamps + controls), with fail-on-old-code sensitivity proven (disabling the single line makes 6/8 probes fail).
- **8.5-CRIT-2** (any address self-creates a policy and drains the shared deposit) — **RE-PROVEN CLOSED for the arbitrary-attacker drain**. The admin gate (`GasPassRegistry.sol:342–344`) and the default-deny paymaster allowlist (`GasPassPaymaster.sol:575, :873, :1491`) were verified by code read and by 8 fresh probe tests with sensitivity proven. Allowlisted policies still work (positive control).
- **8.5-HIGH-1** (postOp gas floor headroom) — **RE-PROVEN CLOSED**. Floor 650,000 is coordinated across contract, SDK, harness, tests and docs; binding worst case re-measured at 590,104 gas. Headroom is thin (10.1% over measured, 9.2% floor-relative) but passes the bar the Phase 8.5 verdict specified.

The three Mediums are re-proven closed at code + documentation level (MED-1's live-compliance claim remains open as an infrastructure blocker — T13). All 8 claimed-fixed Lows verify as fixed; all 4 accepted Lows are accepted-defensible; all 8 Informationals verify fixed/accepted.

**Why only Conditional Pass, not Pass:** the re-audit found one new confirmed **Medium** residual — **8.5.1-MED-1**: without per-policy escrow, a single allowlisted (compromised or mistakenly approved) sponsor can still drain the entire shared deposit, and the only bound (defender caps) defaults to OFF. Plus documented Lows (defender backstop opt-in; 9.2% floor-relative headroom) and verification limitations (T13 live tracer, live Atlantic tests, per-tx gas limit, two postOp regimes not re-measured). These do not re-open any Critical/High, but they must be conditions on deployment, not footnotes.

**A CONDITIONAL PASS does NOT prove live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration.** T13 remains BLOCKED.

## 2. Scope and method

### 2.1 What was audited

The entire repository at HEAD `7305845`, including every Phase 8.5.1 change. Scope was set by `git diff f630834..HEAD` (the Phase 8.5 FAIL commit to the fix commit): paymaster (+418 lines), registry (+78), stream controller (+17), reservation (+196), plus SDK/dashboard/docs/scripts.

### 2.2 Method — independent reproduction, not report trust

- Each sergeant read the fix report (`PHASE_8_5_1_FIX_REPORT.md`), the Phase 8.5 verdict, findings, audit and test results — then verified every claim against the actual code.
- CRIT-1 and CRIT-2 were re-proven with **fresh probe tests written by the auditors themselves**, driven through the real canonical EntryPoint v0.7.0 bytecode (etched fixture, codehash asserted `0x8db5ff…582fc58`), in disposable `/tmp` copies only.
- **Sensitivity checks:** each load-bearing fix line was disabled in the `/tmp` copy only, and the probes were confirmed to fail — proving the probes detect the vulnerability, not just pass. Files were restored byte-identical (`diff` clean).
- All test counts below were **run by the auditors themselves** (three separate runs, exact match). No fix-team count was copied.
- Stop conditions: none triggered. No test broadcast a transaction; no wallet or private key was requested or used; no source file was modified.

### 2.3 Auditor assignment

| Sergeant | Scope |
|---|---|
| Sergeant 1 | Re-prove CRIT-1 + CRIT-2; contract test evidence |
| Sergeant 2 | Re-prove HIGH-1 + MED-1/2/3; fresh general audit of changed code |
| Sergeant 3 | Lows + Informationals + follow-ups; SDK/dashboard audit; SDK/dashboard/ABI/secret/Git testing |

## 3. Re-proof results

### 3.1 CRIT-1 — RE-PROVEN CLOSED

**Fix (verified by code read):** `contracts/GasPassPaymaster.sol:1448`, inside `_parseUserOp` (`:1405`), 116-byte branch after `abi.decode`: `if (parsed.callerValidUntil == 0) revert InvalidPaymasterData();`. The legacy 84-byte branch sets `callerValidUntil = 0` by construction and never reads it; its anchor remains `block.timestamp + validityWindow` (`:1715`). `_packValidationData` (`:1680+`) still clamps downward-only, so the reject-at-parse is the load-bearing fix — confirmed correct placement (before any check runs). No `block.timestamp` was added on the 116-byte path. The fix does NOT treat 0 as `now + window`.

**Probe evidence (Sergeant 1, 8 tests, all PASS, `/tmp` only):**

| Probe | Result |
|---|---|
| Zero anchor, expired policy (warp +1000 past expiry at +100) | `FailedOpWithRevert(0, "AA33 reverted", InvalidPaymasterData())`; target not executed; deposit unchanged; sponsor not charged |
| Zero anchor, expired authorization | Same rejection |
| Zero anchor, expired NFT entitlement | Same rejection |
| Zero anchor, ended stream | Same rejection |
| Zero anchor, expired reservation + stale hour epoch (view still reads valid, asserted) | Same rejection |
| Zero anchor, no expiry anywhere (control) | Rejected — unconditional, not clamp-conditional |
| Non-zero anchor past expired policy (sanity) | `FailedOp(0, "AA32 paymaster expired or not due")` — clamp path intact |
| Legacy 84-byte op (control) | Executes, spend recorded — legacy path unaffected |

**Sensitivity:** with only line `:1448` commented out in the `/tmp` copy, all 6 zero-anchor probes FAILED (ops executed instead of reverting); AA32 sanity and legacy control still passed. Paymaster restored byte-identical.

**TIMESTAMP:** scan re-run in the `/tmp` copy → exit 0, 35 occurrences, all classified, bytecode counts match. Only validation-path residue is the legacy `:1715`. No new TIMESTAMP introduced by the fix.

**Repo regression tests re-run:** `test_crit1` 7/7 pass.

### 3.2 CRIT-2 — RE-PROVEN CLOSED (arbitrary-attacker drain)

**Fix (verified by code read):** `contracts/GasPassRegistry.sol:342–344` — `createPolicy` now `if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);`; the `msg.sender == policy.sponsor` branch is gone. `contracts/GasPassPaymaster.sol:575` `allowedPolicies` mapping (default false); `:873` owner-only `setPolicyAllowed` (allowlisting requires the policy to exist — `getPolicy` reverts `PolicyNotFound` — and be bound to this paymaster, else `WrongPaymasterBound`; removal needs no check); `:1491` enforcement in `_checkPolicyAndAuthorization` (after active + binding checks); `:1141` advisory mirror in `evaluateSponsorship`. Paymaster ownership is `Ownable2Step`.

**Probe evidence (Sergeant 1, 8 tests, all PASS, `/tmp` only):**

| Probe | Result |
|---|---|
| Attacker self-create | Reverts `NotAdmin(attacker)` |
| Original attack, worst case (admin-created policy naming attacker as sponsor; attacker activates + authorizes self; op through real `handleOps`) | `FailedOpWithRevert(0, "AA33 reverted", PolicyNotAllowlisted(id))`; target not executed; deposit unchanged |
| Deposit drain loop (5 consecutive sponsored ops) | All rejected; deposit byte-identical afterwards |
| Allowlisted policy spends (positive control) | Op executes; deposit charged; spend recorded |
| Allowlist removal re-blocks | Next validation rejects; deposit unchanged |
| `setPolicyAllowed` by non-owner | Reverts; `allowedPolicies` stays false |
| `setPolicyAllowed` for wrong-paymaster policy | Reverts |
| `setPolicyAllowed` for unknown id | Reverts `PolicyNotFound` |

**Sensitivity:** with only `:1491` enforcement commented out, the 3 attack-path probes FAILED (ops executed); the 5 management/positive-control probes still passed. With only the `NotAdmin` gate commented out, the self-create probe FAILED. Both files restored byte-identical.

**Escrow (verdict condition 2, part b):** confirmed NOT implemented; design options A (per-policy escrow contract), B (one paymaster per policy), C (implemented defence is sufficient) are documented in `PHASE_8_5_SERGEANT_2_CRIT2_REPORT.md` §2(b). Sergeant 1's assessment: (a)+(c) close the attack chain as specified by verdict condition 2 ("and/or") — an arbitrary attacker can neither create nor spend. The remaining blast radius is new finding 8.5.1-MED-1 (§5.1).

**Defender backstop:** verified as deployment-time configuration only — `scripts/ConfigureGasPass.s.sol` `_defenderSettings` (`:337–339` doc, `:385–391` warnings): all three values default 0 = disabled; the script warns loudly per unset value but does not fail; `evaluateAndTrip()` is permissionless but nothing calls it automatically. See 8.5.1-LOW-1 (§5.2).

**Checked and sound (no finding):** stale allowlist entries are harmless — `_checkPolicyAndAuthorization` checks `policy.paymaster != address(this)` → `WrongPaymasterBound` before the allowlist check, so a policy re-pointed to another paymaster by `updatePolicy` cannot spend here; sponsor reassignment in `updatePolicy` is admin-only; revocation/pause still take effect at next validation.

### 3.3 HIGH-1 — RE-PROVEN CLOSED (thin)

**Floor coordination — verified, no stale 600k in live code.** `POST_OP_GAS_FLOOR = 650_000` at `contracts/GasPassPaymaster.sol:471` (history 500k → 600k → 650k, never lowered — confirmed via `git log -S`). Mirrored at `sdk/src/config.ts:74` (`650_000n`), `tests/helpers/GasPassHarness.sol:303`, `sdk/test/userop.test.ts:461`, `app/src/rejections.ts:164`, `app/src/policyOptimizer/engine.ts:39,371`, `docs/ARCHITECTURE.md:674`, `docs/GAS_REPORT.md` §12.5. A repo-wide grep for `600_000/600000` in live code returns only unrelated values; `GAS_REPORT.md` §3/§10/§11 tables still show 600,000 but are explicitly labeled historical (§12.5 note).

**Measurements (Sergeant 2, re-run independently, `GasProfilesPhase84Test` 13/13):**

| Path | Measured | vs 650,000 floor | Headroom |
|---|---|---|---|
| Validate worst-case valid | 263,370 | floor 300,000 | 36,630 (13.9%) |
| postOp worst-case valid | 560,325 | 89,675 | 16.0% |
| **postOp worst-case `opReverted` (binding)** | **590,104** | **59,896** | **10.1% over measured / 9.2% of floor** |
| postOp revoke-tripwire + `opReverted` (new test 11) | 565,984 | 84,016 | 14.8% |
| postOp settle-revert (new test 12) | 477,488 | 172,512 | 36.1% |
| postOp cancelled-stream revert / retry | 92,764 / 86,279 | — | — |

**Sergeant 2's probe (disposable `/tmp` copy):** combined settle-revert + tripwire + `opReverted` — the one combination neither test 11 nor 12 measures — **489,646 gas** (headroom 160,354 / 32.7%), spend still recorded in full. It is cheaper than plain `opReverted` because the tripwire early-returns, skipping the entitlement re-reads. The binding worst case remains plain `opReverted` at 590,104.

**Headroom adequacy judgment (Sergeant 2, own numbers):** 650k passes the ≥10% bar but only just — 59,896 gas = 10.15% over the binding worst case (9.2% of the floor itself). The growth trend is adverse: worst-case `opReverted` grew 570,717 → 590,104 (+19,387, +3.4%) in this single fix pass; in Phase 8.4, F-DEF-1 alone added ~29.8k. At ~20k per fix pass, 650k absorbs ~3 more equivalent increments before breach; a 700,000 floor would give 109,896 gas (18.6%) ≈ 5.5 increments. Sergeant 2 accepts 650,000 for this phase — it is what the verdict specified, it clears the bar the project itself set, and the floor was never lowered — but records it as thin: any future `postOp` growth must raise the floor with it (never lower it), and the floor must be re-measured before any deployment. Sergeant 2 does not recommend re-opening the floor to 700k in this pass solely for margin. Sergeant 3 independently confirmed the 590,104 number and the convention point (see §5.3, NEW-LOW-1).

### 3.4 The three Mediums — RE-PROVEN CLOSED (code + docs; MED-1 compliance still open)

| Finding | Verdict | Evidence |
|---|---|---|
| MED-1 (stake / safe-mode) | **CODE + DOCS CLOSED; COMPLIANCE CLAIM STILL OPEN** | `GasPassPaymaster.sol:481,486` — `MIN_STAKE_WEI = 0.1 ether`, `MIN_UNSTAKE_DELAY_SEC = 3600`; `addStake` (`:997–999`, `onlyOwner`) reverts `StakeBelowMinimum` / `UnstakeDelayBelowMinimum` below either floor and forwards to `entryPoint.addStake`. Runbook §8.1 recommends stronger values (stake ≥ 1 PHRS, delay ≥ 24 h) + `getDepositInfo` verification before the first UserOp; §8.2 gives the legacy-flag flip plan. Tests `test_med1_*` 3/3 re-run. **Not fully closed:** the on-chain floor is 10× below the runbook's own recommended values and blocks only the degenerate (0/dust) case — code comments and runbook say so honestly ("necessary, not sufficient"). ERC-7562 safe-mode compliance still has no live bundler/tracer proof — **T13 remains BLOCKED**; the legacy TIMESTAMP path is still live until the flip. |
| MED-2 (defender fail-closed) | **RE-PROVEN CLOSED** | Validation-path defender reads are fail-closed try/catch with the codeless-address guard in all four places — check 1 (`:1282–1293`, → `DefenderHalted`), `_checkSpending` quota (`:1637–1644` → `DefenderQuotaCheckFailed`), global caps (`:1666–1672` → `GlobalCapExceeded`), `_withinRateLimits` (`:2501–2507`, → `RateLimited`). The `address(defender).code.length == 0` guard precedes every try/catch (correct: solc emits the extcodesize check outside the try region). Registry reads are deliberately NOT wrapped — documented in header decision 14 (`:383–400`) and runbook §8.3. Tests `test_med2_*` 6/6 re-run. Note: the fix changes the error surface (uncaught revert → contract's own error), not the direction — fail-closed either way; the liveness SPOF remains by design, now honestly documented. |
| MED-3 (registry rotation) | **RE-PROVEN CLOSED** | `GasStreamController.sol:187–199` — `setRegistry` authorizes the new registry, then revokes the old one (`authorizedSpenders[oldRegistry] = false`, emits `SpenderUpdated(old, false)`) unless old is zero or equals the new registry. Tests `test_med3_*` 2/2 re-run. One edge, documented as intended: an old registry explicitly re-granted via `setSpender` would also lose authorization on rotation — acceptable, NatSpec says so. |

### 3.5 The 12 Lows — all verified

| ID | Verdict | Evidence (verified in code/tests by Sergeant 3) |
|---|---|---|
| LOW-1 receipt timeout | **FIXED** | `sdk/src/bundler.ts:234` throws `UserOpTimeoutError` (`USEROP_RECEIPT_TIMEOUT`) on deadline expiry; `sdk/src/userOp.ts:810-813` — "no markFailed here on timeout"; `decodeSponsorshipError` passes `GasPassError` through unchanged. |
| LOW-2 `getQuota` swallow | **FIXED** | `sdk/src/types.ts:158` — required `streamReadFailed: boolean`; `sdk/src/inspection.ts:704` sets it `true` on stream-read failure; amount stays fail-closed 0. Dashboard `liveAdapter.getQuota` throws `READ_FAILED` (fail-closed). |
| LOW-3 reservation cache | **FIXED** (carve-out, see NEW-INFO-3) | `sdk/src/client.ts:282-308` re-reads `paymaster.reservation()` on every call, returns cached client only on address match, rebuilds on re-wire, `null` on unwire; public `invalidateReservationClient()` at `:146`. |
| LOW-4 per-user grief bound | **FIXED** | `SponsorshipReservation.sol:284` `MAX_LIVE_RESERVATIONS_PER_USER = 10`, enforced `:885`; `releaseAll` `:600` (victim-or-reserver only, one foreign/terminal hash reverts whole call); aggregates decremented on all terminal paths — `_release` `:642`, `markFailed` `:683`, `settle` `:930`. |
| LOW-5 arbitrary `streamId` | **FIXED** (residual noted) | `_checkStreamOwnership` `:843` — named stream must equal `paymaster.streamOf(policyId,user)`; unreadable wired paymaster fails closed (`ReservationStreamNotConfigured`). **Residual:** the check is skipped entirely when the paymaster is zero/codeless (`:844`) — then any `streamId`'s accrued quota can inflate availability. Impact stays griefing-only (validation still enforces the linked stream at op time), so this does not reopen the finding. |
| LOW-6 no budget/daily at `reserve()` | **FIXED** | `_checkBudgetAndDaily` `:867` — budget check subtracts `_reservedByPolicy` (cross-user), daily check subtracts the user's own committed reservations; new errors `InsufficientBudgetForReservation` / `InsufficientDailySpendForReservation`. |
| LOW-7 `_reservationExpiry` fail-open | **FIXED** | `GasPassPaymaster.sol:1779-1784` — failed/unimplemented read now reverts `ReservationExpiryReadFailed(userOpHash)`; the remaining 0-return branch (reservation zero/codeless) is unreachable for mandatory policies because check 10b rejects first. |
| LOW-8 split postOp settlement | **ACCEPTED-DEFENSIBLE** | No on-chain repair exists (re-recording would double-count tx counts) — documented in paymaster header decision 11(c) (`GasPassPaymaster.sol:280-304`) and runbook §8.4: monitor must reconcile deposit against `SpendSettled` + `SpendRecordFailed` + `StreamDailySpendRecordFailed` + `PostOpReverted`. Loud-event + off-chain reconciliation is the only available shape. |
| LOW-9 cross-product allowlist | **ACCEPTED-DEFENSIBLE** | Cross-product semantics confirmed in `_isAllowed` (`GasPassPaymaster.sol:2183-2189`); sponsor warning now correct and prominent — `docs/ARCHITECTURE.md:375`, runbook §8.5, `_isAllowed` NatSpec. Per-pair would be a breaking policy-struct change; impact bounded (sponsor pays gas only, user spends own funds). |
| LOW-10 stream spend outside daily ledger | **FIXED** | `GasPassRegistry.sol:794` `recordStreamDailySpend` (paymaster-only, daily bucket only); paymaster `postOp` calls it best-effort with loud `StreamDailySpendRecordFailed` on failure (`GasPassPaymaster.sol:1887-1891`); `_availableDailySpend` (`:2235`) now returns registry daily remaining alone (no double-count); SDK mirrors fixed. |
| LOW-11 legacy context fallback | **ACCEPTED-DEFENSIBLE** | `_decodeContext` (`GasPassPaymaster.sol:2465-2483`) still reads current `streamOf` for 96-byte contexts and substitutes the floor for 128-byte — bounded to pre-upgrade ops inside the ≤15 min validity window, and closes with the legacy-flag flip, which runbook §8.2 documents as a verified deployment step. **Contingent on the flip actually happening; if the flip is skipped, the window never closes.** |
| LOW-12 entitlement-token admin surface | **ACCEPTED-DEFENSIBLE** | `setEntitlementToken` (`GasPassRegistry.sol:811`, admin-only) still accepts `address(0)` — deliberate fail-closed unwire hatch, documented in code + runbook §8.6 checklist; `setTokenExpiry` (`GasPassNFT.sol:112`, admin-only) still accepts any timestamp — past expiry is a deliberate immediate expiry, pinned by existing tests. Admin-only + fail-closed read path makes procedure-dependence acceptable. |

### 3.6 The 8 Informationals — all verified

| ID | Verdict |
|---|---|
| INFO-1 README `RESERVATION_ERROR` row | **FIXED** — `sdk/README.md:313` row added; 7 new `ERROR_MAP` entries in `sdk/src/errors.ts`. |
| INFO-2 dashboard `ZeroAddress` | **FIXED** — `app/src/rejections-reconciliation.ts:24` — `VALIDATION_ERROR: ['ZeroUser', 'ZeroAddress']`; note updated 42→43 names, 13→12 unmapped. |
| INFO-3 README stale `FailedOp` claim | **FIXED** — `sdk/README.md:319-327` corrected; `FailedOp`/`FailedOpWithRevert` verified present in generated ABIs and viem `entryPoint07Abi`. |
| INFO-4 dashboard `available` per-user | **FIXED** — `app/src/screens/Overview.tsx:110` label "Available to queried user" + sub-text; `app/src/adapter.ts` doc matches. |
| INFO-5 checkpoint-before-guard ordering | **FIXED** (partial, remainder documented) — `sdk/src/client.ts:443/448` — `assertReservationOptOutAllowed()` now runs before `checkpointStream()` (`:455`); SDK test proves user EOA nonce unchanged on the doomed path. Pre-sign cap check still runs after checkpointing — documented as accepted inefficiency in the code comment. |
| INFO-6 `_reservationExpiry` 0-return | **FIXED** (closed by LOW-7) — 0-on-failed-read gone on every reachable path. |
| INFO-7 stream-pause residual | **ACCEPTED-DEFENSIBLE** (documented) — header decision 11(c) + runbook §8.4 record pause as a second trigger for the double-revert unrecorded-spend residual; pause is owner-only, not attacker-reachable. |
| INFO-8 accepted prior findings | **ACCEPTED** (stands, no change) — F-CTX-1 / F-BATCH-1 / immediate `AccessControl` grants unchanged; no new evidence against the acceptances. |

## 4. Fresh general audit pass over the changed code (Sergeant 2)

Scoped by `git diff f630834..HEAD`: paymaster (+418 lines), registry (+78), stream controller (+17), reservation (+196), plus SDK/dashboard/docs/scripts. The full contract diff was read. Checked: `createPolicy` admin gate (only `DEFAULT_ADMIN_ROLE`, `NotAdmin` error exists; no other policy-creation path — `updatePolicy` cannot create), `setPolicyAllowed` (owner-only; allowlisting requires policy exists + bound to this paymaster; removal needs no check; enforcement in `_checkPolicyAndAuthorization:1491` + advisory mirror in `evaluateSponsorship:1141`), CRIT-1 zero-anchor reject (116-byte branch only, `:1448`, legacy untouched; `_parseUserOp` called only from `validatePaymasterUserOp`), LOW-10 daily-ledger change (no double-count — `recordSpend:773` and `recordStreamDailySpend:798` both write `_dailySpent[policyId][user][currentDay]`), LOW-4 aggregates (incremented in `reserve:550–552`, decremented on every terminal transition), LOW-5/LOW-6 reserve-time checks (all before state change, single-tx atomic), reentrancy (`nonReentrant` on `postOp`; `releaseAll` makes no external calls), `isLoosening` guard on `updatePolicy` (caps/expiry/paymaster/sponsor/token/allowlists/reservation-off all covered; loosening requires PAUSED/DRAFT). **No new Critical/High found in the general pass.**

## 5. New findings from this re-audit

Full detail in `PHASE_8_5_REAUDIT_FINDINGS.md`. Summary:

| ID | Severity | Title |
|---|---|---|
| 8.5.1-MED-1 | **Medium** (confirmed) | No per-policy funding isolation: one allowlisted policy can still drain the entire shared deposit |
| 8.5.1-LOW-1 | Low (confirmed) | Defender backstop is deployment-time configuration only and defaults OFF; it can silently be absent |
| 8.5.1-NEW-3 | Low (potential, documented residual) | Defender spend backstop is opt-in; the only quantitative bound on an allowlisted policy's drain |
| NEW-LOW-1 | Low (documentation/measurement) | PostOp headroom "10.1%" uses a different convention than the 4.9% it replaced (9.21% floor-relative) |
| 8.5.1-NEW-1 | Informational (was Low) | Settle-revert gas measured only in `opSucceeded` mode — closed by Sergeant 2's probe (489,646 gas) |
| NEW-INFO-1 | Informational | Dashboard reconciliation table omits `PolicyNotAllowlisted` |
| NEW-INFO-2 | Informational | Fix-report commit hash does not match HEAD (`2a424dc` claimed; actual `7305845`) |
| NEW-INFO-3 | Informational | LOW-3 fix has an undocumented carve-out for explicitly pinned reservation addresses |
| NEW-INFO-4 | Informational | No SDK helper or dashboard surface for the MED-1 stake floor |
| 8.5.1-INFO-1 | Informational | Allowlist concentrates drain authority in the single paymaster owner (no new trust assumption) |

The two open follow-ups from the fix report: (a) dashboard `PolicyNotAllowlisted` mapping — Sergeant 3 verified the gap is real but the fix report's characterisation is inaccurate: there is **no live path** on which it renders as `UNKNOWN_ERROR` today (the dashboard has no revert decoder of its own; a validation-rejected op never becomes a tx record). The real defect is a stale reconciliation table / latent trap. Severity: Informational. (b) Thin postOp headroom — number confirmed (590,104), convention corrected (9.21% floor-relative).

## 6. SDK / dashboard audit (Sergeant 3)

- **SDK bypass of mandatory reservation: none found.** Enforcement is contract-side (check 10b); SDK checks are advisory only. `evaluateSponsorship` mirrors the CRIT-2 allowlist (`GasPassPaymaster.sol:1141`); validation enforces it (`:1491` reverts `PolicyNotAllowlisted`). SDK `inspection.ts:1390-1415` computes the same cross-product allowlist advisory flag; client-side refusal can never weaken the contract.
- **Client-side checks trusted? No.** All SDK `execute()` guards fail closed; a failed checkpoint throws before submission; receipt-timeout path does not mark the reservation failed (correct — outcome unknown).
- **ABI consistency: verified.** All 4 generators re-run in place and `md5sum -c` passed on the 3 tracked files — byte-identical; `git status` clean afterwards. Spot checks: `PolicyNotAllowlisted` in all 3 generated ABIs; `setPolicyAllowed` in the paymaster (inspection) ABI; `recordStreamDailySpend` in registry/app ABIs — placement correct per contract, no mismatch. New stake-floor surface is ABI + error-mapping only.
- **Transaction status: correct.** Live adapter: included+success → `included`; included+revert → `rejected-onchain` + `USEROP_REVERTED` with "sponsor was charged" wording; settlement cost = `actualGasCost + postOpGasReserveCost` when a `SpendSettled` event exists, else `UserOperationEvent` total (documented fallback).
- **Demo vs live: sound.** Demo data is labelled DEMO on every screen; live trust reads throw `UNCONFIGURED` rather than inventing rows (`liveAdapter.ts:830-838`).
- **Dashboard calculations match contract state:** `getBudget` = `total − spent − reservedForQueriedUser`, saturating at 0, unlimited handled (`liveAdapter.ts:420-446`); matches the INFO-4 per-user labelling.
- **API/RPC failures handled safely:** live-adapter reads throw `AdapterError` (`READ_FAILED`/`UNCONFIGURED`/`INVALID_INPUT`), never silent defaults; `getStream`/`getQuota` fail closed on read error.

## 7. Independent test results (summary)

Full detail in `PHASE_8_5_REAUDIT_TEST_RESULTS.md`. All counts were run by the auditors themselves; three separate full-suite runs matched exactly.

- `forge test --fuzz-runs 1000`: **601 passed, 0 failed, 2 skipped (603 total), 34 suites** — exit 0. (Baseline 558 + 43 new.)
- Independent probes (Sergeant 1, `/tmp` only): **16 passed, 0 failed** (8 CRIT-1 + 8 CRIT-2), with sensitivity proven by disabling each load-bearing line.
- Attack Arena 10/10, Adversarial 17/17, Reservation race 9/9, Invariants 9/9, Gas profiles 13/13, CRIT-1 targeted 7/7, PolicyAllowlist 10/10, Sergeant-3 regressions 23/23, Phase85Sergeant3Test + PolicyAllowlistTest 33/33.
- SDK `tsc --noEmit` exit 0; Vitest **142 passed, 0 failed, 11 files** — exit 0.
- Dashboard typecheck exit 0; production build exit 0 (pre-existing chunk-size warning only); rejections 7/7; optimizer 19/19.
- ABI regen byte-identical ×3 checked files; TIMESTAMP scan exit 0 (35 occurrences, all classified); secret scan clean; Git safety clean (HEAD `7305845`, working tree clean before and after, no remote).
- **NOT RUN:** live Atlantic tests (live-gate tests, live EntryPoint round-trip, T13 tracer, per-tx gas limit, live-browser dashboard check) — externally blocked, unchanged. They require a testnet wallet, PHRS, and a Debug-API endpoint no auditor had or requested.

## 8. What this re-audit does and does not prove

- It proves the three Phase 8.5 blockers are closed at the code level, by independent reproduction with sensitivity checks.
- It does **NOT** prove live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration. T13 remains BLOCKED; the legacy TIMESTAMP path is still live until the flag flip; per-tx gas limit is unmeasured; the live-accrual / no-checkpoint postOp regimes were not re-measured in 8.5.1 (arithmetic estimate only, not measurement).
- It does **NOT** authorize deployment. The deployment conditions in `PHASE_8_5_REAUDIT_VERDICT.md` §4 must be met first, and the external blockers (B1 competition link, B2 testnet wallet, B3 PHRS, B14 git remote, Debug-API endpoint) are unchanged.

## 9. Deliverables

- `PHASE_8_5_REAUDIT.md` (this file)
- `PHASE_8_5_REAUDIT_FINDINGS.md`
- `PHASE_8_5_REAUDIT_TEST_RESULTS.md`
- `PHASE_8_5_REAUDIT_VERDICT.md`
