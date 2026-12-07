# Phase 8.5 — Findings Register

**Project:** Pharos GasPass (Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state:** HEAD `bc61aed`, working tree clean.

Each finding carries: ID, severity, classification, exact file and line, vulnerable function, root cause, reproducible attack scenario, realistic impact, evidence, recommended remediation.

Classification legend: **CONFIRMED** = vulnerability reproduced against code and/or tests. **POTENTIAL** = plausible but not empirically proven. **DOC** = documentation/display issue. **INFRA** = infrastructure blocker. **ASSUMPTION** = unverified assumption.

---

## Critical

### 8.5-CRIT-1 — `validUntil = 0` bypasses EVERY expiry clamp (R2/R3/R4 + F-EPOCH-1)
- **Severity:** Critical. **Classification:** CONFIRMED.
- **File/line:** `contracts/GasPassPaymaster.sol:1429–1455` (`_packValidationData`); `:1130–1175` (`_parseUserOp`).
- **Vulnerable function:** `_packValidationData` (called from validation for every op).
- **Root cause:** the clamps only move `validUntil` downward: `if (policy.expiry != 0 && policy.expiry < validUntil) validUntil = policy.expiry;` (same pattern for auth, token, stream-end, reservation expiry). When the attacker supplies `callerValidUntil = 0`, every comparison `expiry < 0` is false, so `validUntil` stays 0. The EntryPoint treats `validUntil == 0` as "no expiry" (ERC-4337 convention), so it never AA32-rejects the op. The contract never rejects `callerValidUntil == 0`; the SDK never emits it (`sdk/src/userOp.ts:221` always sets `now + window`), but any direct/bundler submission can.
- **Reproducible attack scenario:** submit a UserOp with 116-byte `paymasterAndData` carrying `validUntil = 0` under a policy whose expiry passed, an authorization that expired, an expired NFT entitlement, an ended stream, or (mandatory policy) an expired reservation. Validation returns `validationData = 0`; the op executes and settles, sponsored.
- **Realistic impact:** total defeat of the expiry-enforcement architecture (R2/R3/R4, F-EPOCH-1). A revoked/expired user can keep spending until the policy is paused/revoked as stored state; an expired reservation can still satisfy a mandatory policy.
- **Evidence:** probe tests written in a disposable copy under `/tmp/gaspass-probe/` (repo untouched), driven through the real canonical EntryPoint v0.7.0 bytecode (etched fixture, codehash pinned): `test_probe_validUntilZero_executes` PASSED (op executed with `validUntil = 0`); `test_probe_validUntilZero_bypassesPolicyExpiry` PASSED (op executed after `vm.warp(now+1000)` against a policy expired at `now+100`). The existing T4 clamp tests all still pass — they only test non-zero anchors, which is why this was missed. Coordinator independently re-read `_packValidationData` and confirmed the downward-only clamp and the absence of any zero check.
- **Recommended remediation:** in `_parseUserOp`, revert `InvalidPaymasterData` (or equivalent) when `callerValidUntil == 0` on the 116-byte path; add regression tests driving `validUntil = 0` through real `handleOps` for each clamp (policy/auth/token/stream/reservation). Do not "fix" by treating 0 as `now + window` — that would reintroduce TIMESTAMP on the new path.

### 8.5-CRIT-2 — Anyone can self-create a policy bound to the live paymaster and drain its shared EntryPoint deposit
- **Severity:** Critical. **Classification:** CONFIRMED.
- **File/line:** `contracts/GasPassRegistry.sol:293–309` (`createPolicy`), `:317–328` (`activatePolicy`), `:406+` (`authorizeUser`); `contracts/GasPassPaymaster.sol:926, 1225` (no policy allowlist; deposit is per-paymaster, not per-policy).
- **Vulnerable function:** `createPolicy` / `activatePolicy` / `authorizeUser` (registry); policy acceptance in paymaster validation.
- **Root cause:** `createPolicy` permits `msg.sender == policy.sponsor` with no admin gate, no funding/escrow, and no check that the named `paymaster` consents: `if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && msg.sender != policy.sponsor) revert NotSponsorOrAdmin(...)`. `sponsorBudget` / `perUserCap` / `maxSpendPerTx` are self-declared accounting caps (0 = unlimited), not collateral. The paymaster validates any ACTIVE policy whose `paymaster == address(this)` and whose sponsor authorized the sender — the attacker is their own sponsor and authorizes their own account. The deposit is a single shared pool.
- **Reproducible attack scenario:** attacker calls `createPolicy` (sponsor = self, paymaster = deployed paymaster, all caps 0/unlimited, `allowedTargets`/`allowedSelectors` = their own contract), `authorizeUser(self-account)`, `activatePolicy`, then submits sponsored UserOps in a loop until the deposit is empty. No victim sponsor, admin, or funder is involved.
- **Realistic impact:** complete drain of the paymaster's EntryPoint deposit (all sponsors' funds), unbounded by any victim-set cap. The threat model (`docs/ARCHITECTURE.md` §6 rows 8/10) only considers an attacker spending a *victim sponsor's* budget; self-created policies are never considered. `ARCHITECTURE.md` §3.4 says budgets "must be ≤ the PHRS actually deposited" — but no mechanism enforces it.
- **Evidence:** probe test in the disposable `/tmp` copy, real EntryPoint bytecode: `test_probe_attackerCreatesOwnPolicyAndDrainsDeposit` PASSED — a non-admin address created, authorized, and activated its own policy and executed a sponsored op, reducing `entryPoint.balanceOf(paymaster)`. Coordinator independently re-read `createPolicy` (line 295), `activatePolicy` (line 319, `_requireSponsorOrAdmin`), `authorizeUser` (line 408), and the paymaster's `policy.paymaster != address(this)` checks (lines 926, 1225) and confirmed the chain.
- **Recommended remediation (choose at least one, defence in depth):** restrict `createPolicy` to `DEFAULT_ADMIN_ROLE` (or an allowlisted-sponsor role); and/or require per-policy escrow/funding before activation; and/or add a paymaster-side policy allowlist (`setPolicyAllowed`) defaulting to deny. Also set the defender's `globalSpendCap` / `spendRateThreshold` (currently 0 = disabled by default) as a backstop. This needs a design decision before any deployment — it is not a one-line patch.

---

## High

### 8.5-HIGH-1 — PostOp gas floor headroom is inadequate as a safety margin
- **Severity:** High. **Classification:** POTENTIAL (availability/accounting) — the measured path passes today; the margin does not cover known unmeasured variants.
- **File/line:** `contracts/GasPassPaymaster.sol:360–380` (`POST_OP_GAS_FLOOR = 600_000`); `tests/gas/GasProfilesPhase84.t.sol:239–268`.
- **Vulnerable function:** `postOp` (worst-case paths).
- **Root cause:** worst-case `opReverted` postOp measures **570,717 gas — 29,283 gas (4.9%) under the 600,000 floor** (reproduced exactly by two auditors). The measured path does *not* include the `_detectRevocation` tripwire firing (`SpendSettledAfterRevoke`: extra registry reads + event, ~5k gas), a reservation-settle revert path, or a defender-report failure path — each eats into the 29k. The trend is adverse: F-DEF-1 alone added ~29.8k; any further postOp feature breaches the floor.
- **Reproducible attack scenario:** none needed — this is a measurement, not an exploit. A legitimate op whose postOp variant exceeds the floor runs out of gas at inclusion; the EntryPoint's one `postOpReverted` retry also OOGs.
- **Realistic impact:** if a legitimate path exceeds the floor, the sponsor is still charged from the deposit but the spend is recorded in **neither** ledger, the reservation never settles (quota locked up to 1 h), and the only trace is `PostOpReverted`. This is the exact Finding-1 residual the floor exists to prevent.
- **Evidence:** `forge test --match-contract GasProfilesPhase84Test` 11/11 pass; postOp worst-case `opReverted` 570,717 / 600,000 reproduced by two auditors independently.
- **Recommended remediation:** raise the floor to **650,000** (keeps ≥10% over 570,717, restoring the margin the project itself required in Phase 8.4 when it rejected 550k for 1.7% headroom) in one coordinated change (contract + SDK + harness + tests + docs), never lower it; add a gas-profile test for the revoke-tripwire postOp path and for the settle-revert path.

---

## Medium

### 8.5-MED-1 — ERC-7562 safe-mode compliance is NOT established
- **Severity:** Medium. **Classification:** ASSUMPTION / INFRA.
- **File/line:** whole validation path (`contracts/GasPassPaymaster.sol` validation); `contracts/IEntryPointV07.sol` (`addStake`).
- **Root cause:** (a) Validation reads storage of *non-associated* contracts — registry policies (keyed by `policyId`), defender, stream controller, reservation ledger — and makes external calls to all four. Under ERC-7562 a paymaster doing this must be staked; nothing in the code enforces any minimum stake or unstake delay (`addStake(uint32)` accepts any value, including 0; `getDepositInfo` is reporting only). (b) The only TIMESTAMP in the paymaster frame is the legacy path (`GasPassPaymaster.sol:1432`, `block.timestamp + validityWindow`), still live while `legacyPaymasterDataAllowed == true` (default). (c) The entitlement read (`registry.checkEntitlementWithExpiry` → foreign ERC-1155 `balanceOf`/`tokenExpiry`) executes arbitrary third-party code on the validation path — a malicious/wired token could execute TIMESTAMP or other banned opcodes. (d) No live bundler/tracer proof exists (T13 still blocked: needs Debug-API endpoint + testnet wallet + PHRS). Static scan (35 occurrences, bytecode counts match) is necessary but not sufficient.
- **Impact:** safe-mode bundlers may refuse or throttle the paymaster; compliance cannot be claimed.
- **Evidence:** source inspection; TIMESTAMP scan exit 0, 35 occurrences classified; no live tracer evidence exists anywhere in the repo.
- **Recommended remediation:** flip the legacy flag off at deployment (on-chain owner tx, still blocked); enforce/document a minimum stake + unstake delay in the deployment runbook (and ideally on-chain); obtain the T13 live tracer verdict; treat any foreign entitlement token as untrusted (pin the GasPassNFT address, or verify its bytecode).

### 8.5-MED-2 — Validation reverts (DoS) if the defender or registry reverts — no try/catch on the validation path
- **Severity:** Medium. **Classification:** POTENTIAL (availability).
- **File/line:** `contracts/GasPassPaymaster.sol` check 1 (`defender.isPaused() || defender.isCircuitBreakerTripped()`, direct calls), `_checkSpending` (`defender.checkQuota`, `defender.checkGlobalCaps`, `defender.checkRateLimit` via `_withinRateLimits`), and all direct `registry.*` reads.
- **Root cause:** the advisory paths (`isLive`, `evaluateSponsorship`) use try/catch, but validation does not. A defender/registry that reverts (bug, upgrade, malicious owner swap via `setDefender`/`setRegistry`) bricks **all** sponsorship (fail-closed direction, but total liveness loss). The defender is owner-settable, so a compromised owner can DoS the system at will — but even an honest bug in the defender kills the paymaster.
- **Impact:** total loss of sponsorship liveness from a single dependency failure.
- **Evidence:** source inspection; advisory-vs-validation try/catch asymmetry confirmed in code.
- **Recommended remediation:** consider try/catch with fail-closed `false` on defender reads in validation (matching the advisory pattern), or at minimum document that defender/registry liveness is a single point of failure and pin versions.

### 8.5-MED-3 — Rotated-out registry keeps `authorizedSpenders` rights on the stream controller
- **Severity:** Medium. **Classification:** POTENTIAL.
- **File/line:** `contracts/GasStreamController.sol:191–200` (`setRegistry` auto-authorizes the new registry; the old one "keeps its authorization until the owner revokes it").
- **Root cause:** `spendFromStream` is callable by `registry` or any `authorizedSpenders` entry. After a registry rotation (e.g., because the old registry was compromised), the old registry can still drain stream quota directly, bypassing paymaster accounting (`recordSpend` is never called for a direct `spendFromStream`), breaking Invariants IV/VIII.
- **Impact:** a compromised rotated-out registry can drain stream quota outside paymaster accounting.
- **Evidence:** source inspection of `setRegistry` and `spendFromStream` authorization.
- **Recommended remediation:** `setRegistry` should revoke the old registry's spender authorization (or document an explicit two-step rotation checklist with a test).

---

## Low

### 8.5-LOW-1 — Receipt timeout misclassified as `BUNDLER_ERROR` instead of `USEROP_RECEIPT_TIMEOUT`
- **Severity:** Low. **Classification:** CONFIRMED.
- **File/line:** `sdk/src/bundler.ts:215–232` (`waitForUserOperationReceipt`); `sdk/src/errors.ts:852`; `sdk/src/userOp.ts` (receipt-wait catch).
- **Root cause:** on receipt timeout the bundler client throws a plain `BundlerError` (code `BUNDLER_ERROR`). `decodeSponsorshipError` returns any `GasPassError` unchanged, so `GasPass.execute()` surfaces a timeout as `BUNDLER_ERROR`. `UserOpTimeoutError` (`USEROP_RECEIPT_TIMEOUT`, `errors.ts:418`) is defined and exported but **never thrown anywhere** in `sdk/src`.
- **Attack/repro scenario:** submit via `execute()` with a slow/unreachable bundler; wait out `userOpReceiptTimeoutMs`; the thrown error's code is `BUNDLER_ERROR`. Any caller keying on code cannot distinguish "bundler down / op rejected" from "op submitted, outcome UNKNOWN, may still be included".
- **Impact:** Low — the error *message* does warn the op "may still be in the mempool… check before re-submitting", and `execute()` correctly does NOT mark the reservation failed on timeout, so no funds/quota harm. But the machine-readable code is wrong, and the dashboard's `USEROP_RECEIPT_TIMEOUT` reason (`app/src/rejections.ts:342`) is unreachable via the `execute()` path.
- **Evidence:** source inspection; `UserOpTimeoutError` grep shows zero throw sites.
- **Recommended remediation:** throw `UserOpTimeoutError` (not `BundlerError`) from `waitForUserOperationReceipt` on deadline expiry; add a regression test asserting `execute()` timeout yields code `USEROP_RECEIPT_TIMEOUT`.

### 8.5-LOW-2 — Inspection `getQuota` swallows stream-read failures and reports a drained stream as live
- **Severity:** Low. **Classification:** CONFIRMED.
- **File/line:** `sdk/src/inspection.ts:689–699` (`GasPassInspector.getQuota`).
- **Root cause:** the stream-inspection read is wrapped in a bare `catch` that sets `streamAccrued = 0n, streamCancelled = false, streamPaused = false`. A failed controller read (RPC error, wrong/codeless controller, reverted `accruedQuota`) is indistinguishable from "live but drained stream".
- **Impact:** Low, advisory/inspection only — quota amount is fail-closed (0), but the `cancelled` flag is affirmatively wrong, so a monitor or UI could report a stream as live when its state is actually unknown. Contrast: `app/src/adapters/liveAdapter.ts` `getQuota` throws `READ_FAILED` on any read failure. The contract enforces the truth at validation; nothing on-chain depends on this.
- **Evidence:** source inspection.
- **Recommended remediation:** surface the failure distinctly — throw, or add a `streamReadFailed: boolean` to `Quota` and display it.

### 8.5-LOW-3 — SDK reservation client is cached forever and never re-validated after a paymaster re-wire
- **Severity:** Low. **Classification:** POTENTIAL.
- **File/line:** `sdk/src/client.ts:115–122` (cache field + comment), `:252–272` (`getReservationClient()`), `:377` (only caller, in `execute()`).
- **Root cause:** a resolved `GasPassReservationClient` is cached indefinitely. Only the `null` (no-layer) result is deliberately not cached (fixed in 8.4.1); a non-null client is never re-checked against the paymaster's current `reservation()` address.
- **Attack scenario:** owner calls `paymaster.setReservation(newAddr)` (or `setReservation(0)`) after a `GasPass` instance first resolved the old address. The SDK keeps reserving against the **old** contract: (a) mandatory policy — the op then fails validation with `ReservationNotConfigured` (fail-closed, but wasted gas + misleading error, and a stale reservation lingers in the dead ledger until expiry); (b) non-mandatory policy — the op proceeds **unreserved while the caller believed it reserved**, silently losing the race protection the reservation was supposed to provide.
- **Impact:** silent loss of reservation protection (non-mandatory) / confusing fail-closed + wasted gas (mandatory). No overspend — the contract remains the enforcement point.
- **Evidence:** `getReservationClient()` returns `this.reservationClientCache` whenever defined; no TTL, refresh, or invalidation path exists anywhere in `sdk/src/`.
- **Recommended remediation:** re-resolve `paymaster.reservation()` on each `execute()` (or cache the address alongside the client and re-resolve on mismatch); expose an explicit cache-invalidation method.

### 8.5-LOW-4 — F-RES-GRIEF-1 bound is per-reservation, not per-user: a reserver can lock a victim's FULL available quota via multiple hashes
- **Severity:** Low. **Classification:** CONFIRMED (bound correction + amplification of a known grief).
- **File/line:** `contracts/SponsorshipReservation.sol:397–433` (`reserve()`).
- **Root cause:** the `maxSpendPerTx` cap is per reservation, and `reserve()` has no per-user reservation-count or aggregate cap. `free = available − committed` only stops the total from exceeding the user's *available* quota — a reserver can issue N reservations (distinct `userOpHash`es), each ≤ `maxSpendPerTx`, until the victim's entire available quota is locked. The regression tests only prove the bound with a tight policy (`perUserCap = WORST`, one reservation suffices), so the multi-hash case was never exercised.
- **Attack scenario:** compromised reserver (owner-authorized role) locks user A's full quota with e.g. 10 reservations of `maxSpendPerTx` each. Every one of A's ops then fails `InsufficientQuota(..., 0)`. The victim must issue **one `release()` transaction per reservation** to free it, and the reserver can re-lock with fresh hashes.
- **Impact:** quota DoS up to 1 h per lock; victim-side remediation cost is O(N) transactions. Mitigations are real and proven (self-release works, `release()` accepts the reservation's own user, expiry + permissionless sweep exist) — this is a bound correction and an amplification, not a bypass. No funds at risk.
- **Evidence:** source inspection of `reserve()`; regression test coverage gap identified (tight-policy single-reservation case only).
- **Recommended remediation:** correct the stated bound to "≤ full available quota per user, ≤ 1 h per reservation"; consider a per-(policy,user) cap on concurrent live reservations or a single `releaseAll`-style sweep for the victim's own reservations.

### 8.5-LOW-5 — `reserve()` accepts an arbitrary `streamId` with no ownership check against (policyId, user)
- **Severity:** Low. **Classification:** POTENTIAL (griefing amplifier only).
- **File/line:** `contracts/SponsorshipReservation.sol:397–433` (`reserve()` → `_availableForReservation()`, `:673–700`); minimal interface `IReservationStreamController` (`:13–16`) exposes only `accruedQuota`/`isStreamCancelled` — there is no `getStream` to check ownership.
- **Root cause:** `_availableForReservation` reads `accruedQuota(streamId)` for whatever `streamId` the caller supplies, never verifying the stream belongs to the named (policyId, user). A reserver can name a fat foreign stream to inflate the availability figure and commit more than the user's true available quota.
- **Impact:** griefing amplifier only — verified there is **no overspend path**: the op's own validation still enforces the paymaster's *linked*-stream quota, and the aggregate deduction saturates at 0 available. Marginal effect beyond 8.5-LOW-4 is nil (it only makes reaching a full lock easier). Money accounting unaffected.
- **Evidence:** source inspection.
- **Recommended remediation:** resolve the stream from the paymaster's `streamOf(policyId, user)` at reserve time (as the SDK already does) or verify `getStream(streamId).policyId/user` on-chain.

### 8.5-LOW-6 — `reserve()` checks per-user quota only, never the sponsor budget or daily spend
- **Severity:** Low. **Classification:** POTENTIAL (liveness/griefing).
- **File/line:** `contracts/SponsorshipReservation.sol:397–433` (`reserve()`); no call to `registry.getRemainingBudget` / `getRemainingDailySpend`, unlike paymaster `_checkSpending` (`GasPassPaymaster.sol`, checks 8–9).
- **Root cause:** a reservation can commit quota that can never validate (budget exhausted, daily spend exhausted, or cross-user budget over-reservation: several users' reservations can sum beyond `sponsorBudget`).
- **Attack scenario:** reserver creates reservations that are guaranteed to fail validation; each locks per-user quota until released/marked-failed/expired (≤ 1 h). No overspend — validation still enforces budget/daily — but it is a liveness/griefing vector and a wasted-gas trap for honest users.
- **Evidence:** source inspection.
- **Recommended remediation:** mirror the paymaster's budget/daily checks in `reserve()` (advisory-fail-closed), or document that reservations are quota-only commitments.

### 8.5-LOW-7 — The F-EPOCH-1 clamp silently degrades to no-clamp if the reservation contract lacks `reservationExpiry`
- **Severity:** Low. **Classification:** POTENTIAL.
- **File/line:** `contracts/GasPassPaymaster.sol:1500–1512` (`_reservationExpiry()` try/catch → returns 0); `:1481` (clamp only when value non-zero). Same pattern as `_streamEndTime`.
- **Root cause:** the clamp that closes F-EPOCH-1 depends on the reservation contract implementing `reservationExpiry`. Nothing at `setReservation()` time enforces this; a foreign/partial reservation contract implementing `hasValidReservation` but not `reservationExpiry` would pass the mandatory check while leaving the stale-epoch fail-open unclosed.
- **Impact:** none on the supported deployment (the real `SponsorshipReservation` implements it, `:653`); requires owner misconfiguration to a foreign contract. Fail-open is bounded (≤ 1 × `maxSpendPerTx`, stale-epoch window). Note: with 8.5-CRIT-1 present, the clamp is already defeatable by `validUntil = 0` regardless.
- **Evidence:** source inspection.
- **Recommended remediation:** make `_reservationExpiry` revert (fail-closed) when a mandatory policy's reservation layer is wired but the read is unavailable, instead of degrading to 0 — or enforce the full interface at `setReservation()` time.

### 8.5-LOW-8 — `postOp` registry-record failure leaves a split settlement
- **Severity:** Low. **Classification:** POTENTIAL.
- **File/line:** `contracts/GasPassPaymaster.sol:postOp` — stream debit succeeds, then `registry.recordSpend` is try/catch'd and failure only emits `SpendRecordFailed`.
- **Root cause:** the stream portion is debited but the base portion is unrecorded on a registry-record failure.
- **Impact:** monitoring must reconcile deposit vs `SpendSettled` + `SpendRecordFailed`, never `SpendSettled` alone. Low (requires registry failure mid-settlement).
- **Evidence:** source inspection.
- **Recommended remediation:** document the reconciliation rule in the runbook; consider a settlement-repair path for the unrecorded base portion.

### 8.5-LOW-9 — Cross-product allowlist
- **Severity:** Low. **Classification:** POTENTIAL (documented design choice).
- **File/line:** `contracts/GasPassPaymaster.sol:_isAllowed` / `contracts/SponsorshipPolicy.sol` choice 4 — target and selector lists are independent.
- **Root cause:** any allowed selector is usable on any allowed target (e.g. a `transfer` selector allowed for one contract becomes usable on every allowlisted contract).
- **Impact:** bounded because the sponsored call spends the *user's own* funds (sponsor pays only gas), but it permits gas-sponsored calls the sponsor never intended.
- **Evidence:** source inspection.
- **Recommended remediation:** per-(target,selector) pairs, or a documented warning to sponsors.

### 8.5-LOW-10 — Stream spend does not consume the daily-spend ledger
- **Severity:** Low. **Classification:** POTENTIAL (documented design).
- **File/line:** paymaster `_availableDailySpend` adds stream accrued to daily remaining, but `recordSpend` increments `_dailySpent` by the base portion only.
- **Root cause:** a stream-backed user can exceed `dailySpendLimit` by the stream amount, bounded by the accrual rate/cap.
- **Impact:** daily-limit overshoot bounded by stream accrual.
- **Evidence:** source inspection.
- **Recommended remediation:** confirm sponsors understand it; consider deducting the stream portion from the daily ledger at settlement.

### 8.5-LOW-11 — Legacy `_decodeContext` fallback reads `streamOf` at settlement time
- **Severity:** Low. **Classification:** POTENTIAL.
- **File/line:** `contracts/GasPassPaymaster.sol:_decodeContext` — 96-byte (pre-R-1) contexts settle against the *current* mapping, not the pinned stream.
- **Root cause:** an unlink/re-link inside the validity window (≤15 min) can reroute those ops. The 128-byte fallback also silently substitutes the 600k floor as reserve.
- **Impact:** bounded to pre-upgrade ops; expires with the upgrade window.
- **Evidence:** source inspection.
- **Recommended remediation:** no action beyond the planned legacy-flag flip; document the window.

### 8.5-LOW-12 — `setEntitlementToken` allows `address(0)` and arbitrary token code; `setTokenExpiry` accepts any timestamp
- **Severity:** Low. **Classification:** POTENTIAL (admin-trusted by design).
- **File/line:** `contracts/GasPassPaymaster.sol` entitlement-token setters.
- **Root cause:** no address pinning or expiry sanity check; fail-closed while unwired.
- **Impact:** admin misconfiguration surface only.
- **Evidence:** source inspection.
- **Recommended remediation:** pin the token address and add an expiry sanity check in the deployment procedure.

---

## Informational

### 8.5-INFO-1 — SDK README has no `RESERVATION_ERROR` table row
- **Severity:** Informational. **Classification:** DOC (confirmed). `sdk/README.md:267–313` (error table); `sdk/src/errors.ts:74,331`; `sdk/src/reservation.ts:198`. `RESERVATION_ERROR` exists as a code and is the default code of `ReservationError` (incl. unknown reservation status), but the README error table lists every other `RESERVATION_*` code and omits it. Remediation: add the row. (Also documented as an 8.4.1 incidental finding.)

### 8.5-INFO-2 — Dashboard has no `ZeroAddress` mapping
- **Severity:** Informational. **Classification:** DOC (confirmed). `sdk/src/errors.ts:717` vs `app/src/rejections.ts:24`, `app/src/rejections-reconciliation.ts:118`. SDK maps `ZeroAddress` → `VALIDATION_ERROR`; the dashboard's `VALIDATION_ERROR` lists only `ZeroUser`. A `ZeroAddress` revert therefore renders as `UNKNOWN_ERROR` in the dashboard (revert name preserved) while the SDK reports `VALIDATION_ERROR`. Display-only. Remediation: add `ZeroAddress` to the dashboard mapping. (Also documented as an 8.4.1 incidental finding.)

### 8.5-INFO-3 — SDK README `FailedOp` claim is stale
- **Severity:** Informational. **Classification:** DOC (confirmed, prior claim refuted). `sdk/README.md:315–320` vs `sdk/src/errors.ts:436–441`. README claims `FailedOp` is omitted from forge-generated ABIs and the SDK carries a "hardcoded `sponsorshipErrorAbi` fragment". Both halves are stale: (a) verified via node that viem's `entryPoint07Abi` includes `FailedOp`/`FailedOpWithRevert`; (b) `errors.ts` *composes* `sponsorshipErrorAbi` from generated ABIs + viem's EntryPoint errors — no hardcoded fragment; (c) the generated inspection ABI (`sdk/src/inspection-abis.generated.ts:5046`) and app ABI (`app/src/abis.generated.ts:8630`) both contain `FailedOp`/`FailedOpWithRevert`. Decoding works; only the doc is wrong. Remediation: correct the README paragraph.

### 8.5-INFO-4 — Dashboard `available` is a per-user view, not global availability
- **Severity:** Informational. **Classification:** DOC (confirmed). `app/src/adapters/liveAdapter.ts:429–446` (`getBudget`); `app/src/screens/Overview.tsx:117`. Dashboard `available = total − spent − reserved`, where `reserved` is only the *queried user's* `combinedRemaining` (base + stream accrued). Committed on-chain reservations of *other* users (contract `_reservedForExcluding`) are not subtracted — live mode has no reservation-contract/indexer read (`NO_RESERVATION_SOURCE`). The field is honestly labelled "reserved for the queried user" and the type documents it as a dashboard-side derivation, not a contract value — but the number is a per-user conservative view, not global availability: it can overstate what is left for others (their reservations uncounted) while understating for the queried user (whole remaining quota treated as committed). Display-only; no contract reliance. Remediation: label the figure "available to queried user (excl. other users' reservations)" or read `reservedForExcluding` once a reservation contract is deployed.

### 8.5-INFO-5 — `execute()` checkpoints before the reservation opt-out guard and pre-sign cap check
- **Severity:** Informational. **Classification:** DOC (ordering inefficiency, confirmed). `sdk/src/client.ts:374` vs `:395/:400` and `userOp.ts` cap check. `execute()` sends the checkpoint transaction *before* the reservation opt-out guard and before the pre-sign cap check, so a doomed op (mandatory policy with no layer wired, or over-cap limits) still pays for a checkpoint first. Wasted gas only — checkpointing is idempotent/monotone and fail-closed. Remediation (optional): run the opt-out guard before checkpointing.

### 8.5-INFO-6 — `_reservationExpiry` returns 0 on a failed/unimplemented read
- **Severity:** Informational. **Classification:** DOC (documented degradation). `contracts/GasPassPaymaster.sol:1481–1490` (`_reservationExpiry`). On a failed/unimplemented `reservationExpiry` read the helper returns 0 (no `validUntil` clamp) — the pre-fix behaviour. Reachable only with a foreign/pre-fix reservation contract; the shipped `SponsorshipReservation` implements the view (verified at `contracts/SponsorshipReservation.sol:653–657`, returns 0 for terminal/unknown hashes). Same fail-open-on-unreadable pattern as `_streamEndTime`, documented in code. No change recommended beyond noting it; not exploitable with the shipped contracts. (Related to 8.5-LOW-7.)

### 8.5-INFO-7 — Pausing a stream mid-flight extends the documented double-revert unrecorded-spend residual
- **Severity:** Informational. **Classification:** DOC. `contracts/GasStreamController.sol:437–447` (`spendFromStream` reverts `StreamIsPaused`); `contracts/GasPassPaymaster.sol:1690–1708` (`_debitStream` wraps any debit failure into `StreamDebitFailed`, reverting `postOp`). The paymaster header (decision 11) already documents that a `postOp` reverting in both modes leaves the charge unrecorded in the quota ledgers (loud, via `PostOpReverted`). Cancellation is the documented trigger; **pausing** the pinned stream between validation and inclusion is a second trigger with the identical outcome (op executes, sponsor deposit charged, spend recorded in neither ledger). Trigger is owner-only (`pauseStream` is `onlyOwner`), so this is not attacker-reachable. No action required beyond noting the pause variant in the decision-11 residual.

### 8.5-INFO-8 — Accepted prior findings (verified, no change)
- **F-CTX-1** (over-long context decodes its prefix) is unreachable in practice: context comes only from `validatePaymasterUserOp` via the EntryPoint and is always 160 bytes. Acceptance stands.
- **F-BATCH-1** acceptance stands: `_extractCalls` runs at check 6 before the check-7 bound, but the bound is on declared limits (`call + verification + preVerification`), so sponsor exposure per op is still capped; the values array length is unchecked in `executeBatch` decoding but values are ignored (user's own funds). No issue.
- **Registry/defender/NFT admin roles (`AccessControl`) grant immediately with no acceptance step** (unlike the `Ownable2Step` fix for the paymaster/stream/reservation). The grantor retains admin, so a typo cannot brick control; informational only.

---

## Checked and found sound (no finding)

- **Reentrancy:** `nonReentrant` on `postOp`, `depositToEntryPoint`, `withdrawFromEntryPoint`, `withdrawNative`, `spendFromStream`, NFT mint/burn/gift, defender records.
- **Integer overflow:** Solidity 0.8 checked math; only `streamCounter` is `unchecked`, unreachable overflow.
- **Signature/replay:** registry-only design — no signature exists to forge; replay rests on EntryPoint account nonces, and `paymasterData` reuse across users is neutralised by the per-sender authorization + allowlist checks; reservation `settle` is paymaster-only and hash-terminal (replay-protected).
- **`sponsor()` direct-call path reverts; `validatePaymasterUserOp`/`postOp` are EntryPoint-only; `recordSpend` is bound-paymaster-only.**
- **NFT invalid/expired/codeless/non-ERC-1155 rejection, transfer-immediate-revocation, and zero-address handling** all verified in code and covered by the passing suite.
- **`postOp` idempotency via `settled` mapping** (set-before-debit reverts atomically, so a reverting debit rolls the mark back).
- **Mandatory reservation enforcement:** zero address, `reserve:false`, SDK opt-out, direct UserOp, duplicate/replayed/expired/failed/settled/under-reserved (incl. 1 wei), concurrent ops — all fail closed at the contract (check 10b, `_requireReservationIfMandatory`).
- **Checkpoints cannot create quota:** absolute recomputation via `_accruedTotal` (`min(cap, rate × elapsed)`, floor rounding, checked math); caller supplies no input; monotone-forward-only; stale checkpoints under-admit only (over-admission bound exactly 0). Permissionless checkpointing is safe. No rate-change path exists (rate immutable after `createStream`). Cancellation forfeits (`accruedQuota` → 0, `cancelStream` materialises first, terminal). `accruedQuota` executes no TIMESTAMP (stored checkpoint only).
- **SDK cannot bypass mandatory reservation; no security property depends on the SDK; demo/live dashboard separation is sound** (see `PHASE_8_5_INDEPENDENT_AUDIT.md` §3).
