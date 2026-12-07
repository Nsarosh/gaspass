# ERC-7562 Remediation Design — GasPassPaymaster Validation Path

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07. **Phase:** 8.2, Phase 3.
**Mode:** Architecture analysis only. No contract was edited, no deployment, no transaction, no private key.
**Status key:** VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED.

All findings verified by reading the 2026-12-07 tree at `~/workspace/pharos-gaspass/contracts/`. Line numbers below are from that tree. This design builds on `ERC7562_COMPATIBILITY_REPORT.md` (Phase 8.1) and corrects/extends it where the code says otherwise.

**Headline conclusion:** the paymaster can be made *strictly* ERC-7562-clean for expiry enforcement and for bucketed counters, but **two things cannot both be true**: (a) validation never executes `TIMESTAMP`, and (b) validation admits ops against live stream accrual. Stream accrual is continuous wall-clock state with no expiry-shaped equivalent, so it is the irreducible residue. The design below removes `TIMESTAMP` from every check that has an equivalent enforcement point, keeps the value-reads that protect sponsor money in validation (they cannot move to `postOp` — `postOp` cannot un-spend), and isolates the stream-accrual residue behind staking + a specified materialisation fallback. The single most important architectural fact the redesign relies on: **in EntryPoint v0.7, `validatePaymasterUserOp` re-runs inside `handleOps`/`innerHandleOp` at inclusion, and the EntryPoint enforces `validUntil` there (AA22)** — so simulation is a preview, inclusion-time re-validation is the true enforcement point, and `validUntil` clamping is real on-chain enforcement, not an advisory hint.

---

## 1. Current validation-path map (file/line evidence)

`validatePaymasterUserOp` — `contracts/GasPassPaymaster.sol:857`, `external view`. Every helper it calls is `view`/`pure`; no state writes in validation (R-WRITE satisfied by construction). Execution order follows the 11 checks.

### 1.1 Paymaster-frame calls

| Step | Location | Call | Target / reads |
|---|---|---|---|
| C1 | `GasPassPaymaster.sol:866` | `paused()` | Own OZ Pausable slot — **paymaster-associated** |
| C1 | `GasPassPaymaster.sol:868` | `defender.isPaused()`, `defender.isCircuitBreakerTripped()` | `SelfDefendingController.sol:421`, `:412` — defender storage, non-associated, **no TIMESTAMP** |
| C2 | `GasPassPaymaster.sol:871` | `msg.sender == address(entryPoint)` | Immutable (code, not storage) — clean |
| C3–5 | `GasPassPaymaster.sol:963` `_checkPolicyAndAuthorization` | `registry.isPolicyActive` (`:968`), `registry.getPolicy` (`:969`), `registry.getAuthorization` (`:976`), `registry.checkEntitlement` (`:992`) | See §1.2 |
| C3–5 | `GasPassPaymaster.sol:979` | `block.timestamp > authExpiry_` | **DIRECT TIMESTAMP, paymaster frame** |
| C6 | `GasPassPaymaster.sol:999` `_checkAllowlist` | Memory-only (policy struct already fetched) | ✅ Clean |
| C7 | `GasPassPaymaster.sol:1020` `_checkGasBoundAndCost` | `pure` arithmetic on UserOp fields | ✅ Clean |
| C8 | `GasPassPaymaster.sol:1075` `_checkSpending` → `_requireStreamWiring` (`:1587` `_streamWiringStatus`) | `streamOf[policyId][user]` (`:1588`, own mapping — **paymaster-associated**); `streamController.isStreamCancelled` (`:1600`), `.authorizedSpenders(address(this))` (`:1607`), `.accruedQuota` (`:1613`) | Stream controller storage, non-associated; `accruedQuota` is TIMESTAMP-transitive |
| C8 | `:1504` `_reservedForExcluding` → `:1511` | `reservation.reservedForExcluding(policyId, user, userOpHash)` | Reservation storage, non-associated; TIMESTAMP-transitive (§1.5) |
| C8 | `:1478` `_availableQuota` → `:1479` | `registry.getRemainingQuota` + `_streamAvailableFor` (`:1540` → `:1546` `_streamAvailable` → `:1552` `streamController.accruedQuota`) | Registry + stream storage, non-associated; TIMESTAMP-transitive via stream |
| C8 | `:1489` `_availableDailySpend` → `:1490` | `registry.getRemainingDailySpend` + stream accrued | Registry daily bucket — **TIMESTAMP-transitive** (§1.2) |
| C8 | `:1103` | `defender.checkQuota(policyId, user, worstCaseCost)` | See §1.4 — no TIMESTAMP in own frame |
| C9 | `:1118` | `registry.getRemainingBudget` | No TIMESTAMP |
| C9 | `:1123` | `defender.checkGlobalCaps(worstCost)` | No TIMESTAMP in own frame |
| C10 | `:1713` `_withinRateLimits` → `:1719` | `defender.checkRateLimit` (or, no defender, `:1721–1723` `registry.getUserTxCount` / `getRemainingDailyTx` / `getRemainingWindowTx`) | TIMESTAMP-transitive via daily/window buckets |
| C11 | — | No-op by design (nonce + binding) | ✅ Clean |
| Success | `:1653` `_boundStreamId` → `:1659` | `streamController.isStreamCancelled` | Non-associated; no TIMESTAMP |
| Success | `:1135` `_packValidationData` → `:1142` | `block.timestamp + validityWindow` | **DIRECT TIMESTAMP, paymaster frame** |
| Success | `:1146`, `:1149` | Clamps to `policy.expiry`, `authExpiry` | Stored values only — clean (the `block.timestamp` in the comments is the `:1142` anchor) |
| Success | `:908` context | `abi.encode(policyId, user, userOpHash, streamId, pmPostOpGasLimit)` | ✅ Clean (pinned stream + gas reserve, R-1 / Finding 1) |

`validityWindow` is an immutable set at deployment; deploy default is **900 s** (`scripts/DeployGasPass.s.sol:203`, env-overridable 60–3600). `_parseUserOp` (`:936`) reads calldata only — clean.

### 1.2 Registry reads (`contracts/GasPassRegistry.sol`)

| Function | Lines | Storage read | TIMESTAMP? |
|---|---|---|---|
| `isPolicyActive` | `:366–369` → `SponsorshipPolicyLib.isActive(policy, block.timestamp)` | `_policyExists[policyId]`, `_policies[policyId]` (full struct incl. allowlist arrays) | **YES — TIMESTAMP executed in the registry frame** (the library is `pure`; the opcode executes where `block.timestamp` is evaluated, i.e. the caller). Non-associated (keyed by `policyId`) |
| `getPolicy` | `:359–361` | `_policies[policyId]` | No (pure copy) — non-associated |
| `getAuthorization` | `:573–578` | `_authorizations[policyId][user]` | No — non-associated (nested key, outer `policyId`) |
| `isAuthorized` | `:347–355`, `:353` | `_authorizations[policyId][user]` | **YES (`:353` `block.timestamp > auth.expiry`)** — called transitively by `checkEntitlement` (`:450`) |
| `checkEntitlement` | `:447–481` | `isPolicyActive`, `isAuthorized`, `_policies[policyId]`, `IERC1155.balanceOf(user, tokenId)`, `tokenExpiry(tokenId)` | **YES (`:476` `block.timestamp > expiry`)** — TIMESTAMP in registry frame. NFT `balanceOf` slot is `mapping(tokenId => mapping(user => balance))`, sender as *inner* key (grey area, Rundler #480). `tokenExpiry` read itself is TIMESTAMP-free |
| `getRemainingQuota` | `:375–382` | `_policies[policyId]`, `_userSpent[policyId][user]` | No — non-associated |
| `getRemainingBudget` | `:388–394` | `_policies[policyId]`, `_policySpent[policyId]` | No — non-associated |
| `getRemainingDailySpend` | `:397–403`, `:400` | `_dailySpent[policyId][user][block.timestamp / 1 days]` | **YES — time-bucketed slot** (slot itself changes daily) |
| `getRemainingDailyTx` | `:406–412`, `:409` | `_dailyTxCount[policyId][user][block.timestamp / 1 days]` | **YES — time-bucketed** |
| `getRemainingWindowTx` | `:415–421`, `:418` | `_windowTxCount[policyId][user][block.timestamp / windowSeconds]` | **YES — time-bucketed** |
| `getUserTxCount` | `:555–557` | `_userTxCount[policyId][user]` | No |
| `getPolicyPaymaster` | `:538–541` | `_policies[policyId].paymaster` | No (called by defender) |
| `getTotalSpent` | `:551–553` | `_totalSpent` | No (called by defender) |

Correction to Phase 8.1 §3 (V5): the token-expiry TIMESTAMP is **`GasPassRegistry.sol:476`, not in the NFT**. `GasPassNFT.isExpired` (`GasPassNFT.sol:157–160`, `:159` `block.timestamp > expiry`) is **never called in the validation path** — the registry reads `tokenExpiry()` and compares itself. `recordSpend` (`:498–522`) is execution-phase only (`postOp`); its TIMESTAMP uses (`:507`, `:511`) do not execute in validation.

### 1.3 Stream controller reads (`contracts/GasStreamController.sol`)

| Function | Lines | Storage read | TIMESTAMP? |
|---|---|---|---|
| `accruedQuota` | `:363–371` → `_accruedTotal` (`:367–393`) | `_streams[streamId]` (struct: `user`, `cancelled`, `paused`, `accrualRatePerSecond`, `cap`, `startTime`, `endTime`, `spent`, `totalPaused`, `pausedAt`) | **YES — `:372` `windowEnd = min(block.timestamp, endTime)`; `:385` elapsed; `:391` cap. Continuous wall-clock accrual** |
| `isStreamCancelled` | `:379–383` | `_streams[streamId].cancelled` | No (reverts `StreamNotFound` for unknown id) |
| `authorizedSpenders` | `:76` (public mapping) | `authorizedSpenders[paymaster]` | No |

`spendFromStream` is execution-phase only (`postOp`); not a validation read.

### 1.4 Defender reads (`contracts/SelfDefendingController.sol`)

| Function | Lines | Storage read | TIMESTAMP? |
|---|---|---|---|
| `isPaused` | `:421–423` | OZ `paused()` | No |
| `isCircuitBreakerTripped` | `:412–414` | `_circuitBreakerTripped` | No |
| `isHalted` | `:428–430` | `paused() \|\| _circuitBreakerTripped` | No |
| `checkQuota` | `:299–309` | `isHalted`, `registry.getPolicyPaymaster`, `registry.getRemainingQuota` | No (transitively TIMESTAMP-free) |
| `checkGlobalCaps` | `:344–351` | `isHalted`, `globalSpendCap`, `registry.getTotalSpent` | No |
| `checkRateLimit` | `:225–235` → `_checkRateLimit` (`:242–262`) | `registry.getPolicy`, `getUserTxCount`, `getDailyTxCount` (TIMESTAMP), `getWindowTxCount` (TIMESTAMP), `_attempts[policyId][user][block.timestamp / windowSeconds]` (`:252`) | **YES — time-bucketed attempt ledger** (`RATE_BUCKET` is 60 s for spend/failure buckets, `:155`; attempt window is `policy.windowSeconds`, default 1 day) |

`getSpendRate`/`getFailureRate` (`:461–505`) and `recordAttempt`/`recordFailure`/`recordSpend` are **not** in the validation path (monitoring / `postOp` only).

### 1.5 Reservation reads (`contracts/SponsorshipReservation.sol`)

| Function | Lines | Storage read | TIMESTAMP? |
|---|---|---|---|
| `reservedForExcluding` | `:540–559`, `:546` | `_reservedByUser[policyId][user]`, `_reservations[userOpHash]` | **YES (`:546` `block.timestamp <= own.expiresAt`)** — decides whether the op's *own* reservation is excluded |
| `reservedFor` | `:535–538` | `_reservedByUser[policyId][user]` | No (advisory path only) |
| `hasReservation` | `:565–568` | `_reservations[userOpHash].status` | No (`postOp` only) |

`reserve`/`settle`/`releaseExpired` are execution-phase; their TIMESTAMP uses (`:372`, `:396`, `:448`, `:559`) do not execute in validation.

### 1.6 Not in the validation path — verified by grep

- **`TrustRegistry.sol` is never called by the paymaster** (zero references in `GasPassPaymaster.sol`, `GasPassRegistry.sol`, `SelfDefendingController.sol`). Its `block.timestamp` uses (`:283`, `:312`, `:342–344`, `:428`, `:433`, `:442`) are irrelevant to ERC-7562 validation. No change needed; no change proposed.
- **`evaluateSponsorship`** (`GasPassPaymaster.sol:724–779`) uses `tx.gasprice` (`:777–779`) — advisory-only, never called by the EntryPoint, never wired into validation. Latency only (F3, unchanged).
- `postOp` (`:1190+`), `_debitStream`, `recordSpend` paths are execution-phase: TIMESTAMP is allowed there and the R-1 cancelled-stream revert and Finding 1 reserve accounting live there correctly.

**Count:** on every validation, TIMESTAMP executes at minimum in the paymaster frame (`:1142`) and the registry frame (`isPolicyActive`, via `SponsorshipPolicyLib.isActive`). With an auth expiry set, `:979` also executes. With entitlement/stream/reservation/defender features enabled, the transitive TIMESTAMPs in §1.2–§1.5 additionally execute. Only C6, C7, C11, the gas-bound arithmetic, and the defender halt/bool reads are TIMESTAMP-free.

---

## 2. ERC-7562 violations, with severity

Rule baseline is ERC-7562 as recorded in `ERC7562_COMPATIBILITY_REPORT.md` §2 (R-OP, R-STORE, R-EXT, R-WRITE, R-GAS, R-TIME, R-REP). All "bundler will reject" statements remain **PREDICTED** — no safe-mode bundler exists to test against (B4/B5 blocked).

| # | Violation | Evidence | Severity | Fixable by staking? |
|---|---|---|---|---|
| V-OP-1 | **Direct TIMESTAMP in paymaster frame — validity-window anchor** | `GasPassPaymaster.sol:1142` `block.timestamp + validityWindow` | **HIGH** | **No** — opcode bans have no staking exception |
| V-OP-2 | **Direct TIMESTAMP in paymaster frame — auth-expiry comparison** | `GasPassPaymaster.sol:979` `block.timestamp > authExpiry_` | **HIGH** | **No** |
| V-OP-3 | **Transitive TIMESTAMP — policy expiry** | `GasPassRegistry.sol:368` → `SponsorshipPolicyLib.isActive(policy, block.timestamp)` (`SponsorshipPolicy.sol`, `isActive`/`isExpired` are `pure`; the opcode executes in the registry frame) | **HIGH** | **No** |
| V-OP-4 | **Transitive TIMESTAMP — auth expiry (second path)** | `GasPassRegistry.sol:353` inside `isAuthorized`, reached via `checkEntitlement:450` | **HIGH** | **No** |
| V-OP-5 | **Transitive TIMESTAMP — token/entitlement expiry** | `GasPassRegistry.sol:476` `block.timestamp > expiry` | **HIGH** | **No** |
| V-OP-6 | **Transitive TIMESTAMP — stream accrual** | `GasStreamController.sol:372,385,391` (`_accruedTotal`) | **HIGH** | **No** |
| V-OP-7 | **Transitive TIMESTAMP — time-bucketed quota/rate slots** | `GasPassRegistry.sol:400,409,418` (daily/window buckets); `SelfDefendingController.sol:252` (attempt buckets) | **HIGH** (MEDIUM as a race — see F4) | **No** |
| V-OP-8 | **Transitive TIMESTAMP — reservation expiry** | `SponsorshipReservation.sol:546` `block.timestamp <= own.expiresAt` | **MEDIUM** (only gates own-reservation exclusion) | **No** |
| V-STORE-1 | **Non-associated external storage reads (unstaked)** | Every registry/defender/stream/reservation read in §1.2–§1.5: `_policies[policyId]`, `_policySpent`, `_userSpent`, `_dailySpent`, `_windowTxCount`, `_authorizations`, stream structs keyed by `streamId`, reservation aggregates, defender global buckets. None matches the sender-associated form `keccak(sender ‖ x) + n` — all are keyed by `policyId`/`streamId` first, or nested with the sender as a non-first key | **HIGH if unstaked; resolved by staking** | **Yes** — stake the paymaster (≥1 PHRS, 1-day unstake delay, Rundler defaults; `addStake` exists, `GasPassPaymaster.sol` funding section) |
| V-STORE-2 | **NFT `balanceOf` slot — sender as inner key (grey area)** | `GasPassRegistry.sol:465` → OZ ERC-1155 `_balances[tokenId][user]`; cf. Rundler #480 | **MEDIUM** (grey) | **Yes, covered by staking** — not a separate blocker once staked |
| V-GAP-1 | **Token expiry NOT reflected in `validUntil`** (confirmed) | `_packValidationData` (`GasPassPaymaster.sol:1135–1155`) clamps only to `policy.expiry` (`:1146`) and `authExpiry` (`:1149`). No `tokenExpiry` input exists — the in-code check at `GasPassRegistry.sol:476` is the only backstop | **MEDIUM** (latent; becomes HIGH if any TIMESTAMP check is removed without adding the clamp) | N/A — fixed by redesign change R2 |
| V-RACE-1 | **Time-bucketed storage race (F4)** — daily/window slots change as time passes; an op simulated at 23:59:59 and included at 00:00:01 reads a fresh bucket | `GasPassRegistry.sol:400,409,418`; `SelfDefendingController.sol:252` | **MEDIUM** | N/A — bounded, see §4 |
| V-LAT-1 | **`tx.gasprice` in advisory path** | `GasPassPaymaster.sol:777–779` (`evaluateSponsorship`) | **LOW, latent** | N/A — must never be wired into validation |

**Compliant (verified, no change):** no state writes in validation (`view` throughout); no `ORIGIN`/`NUMBER`/`BLOCKHASH`/`COINBASE`/`PREVRANDAO`/`GASLIMIT`/`BASEFEE`/`GASPRICE`/`BALANCE`/`CREATE`/`SELFDESTRUCT`/`INVALID` anywhere in the validation path; `GAS` only before `CALL`s; `postOp` is execution-phase and unrestricted; `validationData` aggregator bits are 0, `validAfter` is 0; paymaster's own storage reads (`paused()`, `streamOf`, config addresses, immutables) are paymaster-associated and clean even unstaked.

**Correction to Phase 8.1:** the report's §3 table lists the paymaster's own `streamOf[policyId][user]` read as "not sender-associated either" — that is true but immaterial: `streamOf` is the **paymaster's own storage**, which is associated with the *paymaster* entity, so it is clean under R-STORE regardless of staking. The staking requirement comes from the *external* reads, not from `streamOf`. Similarly, `paused()` and the config-address reads are paymaster-associated and clean.

---

## 3. The redesign (per-change, with rationale)

### Design principles (binding on every change below)

- **DP-1 — Money-protecting checks never move to `postOp`.** `postOp` runs after execution; the sponsor has already been charged and a `postOp` revert does not un-charge them (the EntryPoint retries once with `postOpReverted`, then the spend stands unrecorded). Quota, budget, `maxSpendPerTx`, gas bound, allowlist, policy/auth/entitlement, stream wiring, and reservation deduction therefore **stay in validation**. Only checks whose failure mode is "refuse to record / reroute settlement / alert" may live in `postOp` — and the R-1 stream-cancelled revert already does exactly that.
- **DP-2 — Expiry is enforced by `validUntil`, not by TIMESTAMP comparisons.** In EntryPoint v0.7 the EntryPoint enforces `validUntil` at inclusion (AA22 expired/not-due) and re-runs `validatePaymasterUserOp` inside `innerHandleOp`, so a `validUntil` clamp is real on-chain enforcement at inclusion, not an advisory hint. Any expiry that can be expressed as an absolute stored timestamp is therefore enforced by clamping, with no TIMESTAMP executed in validation.
- **DP-3 — Value reads stay; time comparisons go.** A check that *compares now against a stored expiry* can be replaced by a clamp (DP-2). A check that *reads a value which changes with time* (accrued quota, daily spent, window counts, reservation aggregates) cannot be expressed in `validUntil` and must either stay (under staking, as a documented tracer-dependent residue) or be converted to **materialised time** (stored-epoch reads — DP-4).
- **DP-4 — Materialised time for bucketed state.** Where a value is bucketed by wall-clock time, the bucket index becomes **stored state**, advanced only by an execution-phase transaction (where TIMESTAMP is allowed). Validation reads the stored index and never executes TIMESTAMP. Staleness is fail-closed by construction (see R5).
- **DP-5 — No check is removed without an equivalent enforcement point.** Every protection that leaves validation gets a named replacement: `validUntil` clamp (EntryPoint-enforced at inclusion), `postOp` re-check (execution-phase, TIMESTAMP allowed), or pre-reservation (mined before simulation). §3.6 is the equivalence table.
- **DP-6 — Staking is mandatory, not optional.** All non-associated external reads (§1.2–§1.5) are resolved only by a staked paymaster. The redesign does not attempt to make validation clean unstaked (the policy struct alone, keyed by `policyId`, makes that impossible without moving policy storage into the paymaster — considered and rejected, §3.7).

### R1 — Caller-supplied `validUntil` in `paymasterData` (removes V-OP-1)

**Change.** Extend `paymasterData` from 84 bytes (`abi.encode(policyId)`) to 116 bytes (`abi.encode(policyId, validUntil)` — `uint48`, appended after `policyId`). `_parseUserOp` (`GasPassPaymaster.sol:936`) decodes both; `PAYMASTER_AND_DATA_LENGTH` becomes 116; `PAYMASTER_AND_DATA_LENGTH` validation and the SDK's `encodePaymasterAndData` are updated in lockstep. The SDK sets `validUntil = now + validityWindow` (default 900 s) from its own off-chain clock at UserOp construction.

**New validation path (`_packValidationData`, `GasPassPaymaster.sol:1135`).**

```solidity
// No block.timestamp anywhere in this function.
uint256 validUntil = uint256(callerValidUntil);          // from paymasterData
if (policy.expiry != 0 && policy.expiry < validUntil) validUntil = policy.expiry;
if (authExpiry != 0 && authExpiry < validUntil) validUntil = authExpiry;
if (tokenExpiry != 0 && tokenExpiry < validUntil) validUntil = tokenExpiry;   // R2
if (streamEnd != 0 && streamEnd < validUntil) validUntil = streamEnd;         // R3
if (validUntil > type(uint48).max) validUntil = type(uint48).max;
validationData = uint256(uint48(validUntil)) << 160;   // validAfter stays 0
```

**Rationale.** The only TIMESTAMP in `_packValidationData` is the `now + validityWindow` anchor (`:1142`). The anchor's *purpose* is to bound the validation→inclusion window; its *source* (the chain's clock at validation) is not load-bearing — the SDK already knows the wall-clock time when it builds the op, and the EntryPoint + bundler enforce the supplied value at simulation and inclusion (bundler rejects `validUntil` < 60 s away; EntryPoint reverts AA22 after expiry). Moving the anchor off-chain removes the last direct TIMESTAMP in the paymaster frame without weakening the bound: the bound is still enforced, by the same parties, at the same points.

**Residual of R1 (honest).** The paymaster can no longer verify that a caller-supplied `validUntil` is "not absurdly far in the future" — that comparison needs `now`. Mitigations, in order: (i) the clamp to stored expiries bounds it whenever any expiry is set; (ii) inclusion-time re-validation re-checks quota/policy/auth/entitlement fresh, so a long-lived op can only execute if it is *still* valid then — the sponsor-money risk of a far-future `validUntil` is ≈ 0, the residual is bundler-mempool staleness (a stale op occupies a mempool slot and fails re-validation at inclusion, costing the *account* gas, not the sponsor); (iii) the SDK defaults to 900 s and the ops runbook sets a monitoring alert on `validUntil > now + 1 h`; (iv) policies that carry no expiry at all should be the exception, and the deploy runbook should recommend an expiry or a short `validityWindow` for them. **Transition:** accept both 84-byte (legacy) and 116-byte (new) `paymasterData` during a migration window; the legacy path keeps the old `block.timestamp + validityWindow` computation (documented deviation, TIMESTAMP executes only on the legacy path — tracers flag *executed* opcodes, so new-format ops trace clean). After migration, reject 84-byte data. This is a breaking SDK change and must ship with the SDK update, not alone.

**Alternative considered and not recommended:** keep `block.timestamp + validityWindow` and document it as the single remaining direct TIMESTAMP. This is the canonical v0.7 paymaster pattern (every windowed paymaster computes its window this way) and the live tracer may accept it — but it leaves a strict HIGH violation in place by design, and the safe-mode verdict would then rest entirely on tracer leniency. R1 is preferred because it removes the violation rather than betting on leniency.

### R2 — Extend `validUntil` clamping to token expiry (removes V-OP-5 and V-GAP-1)

**Change.** `GasPassRegistry.checkEntitlement` (`GasPassRegistry.sol:447`) gains a companion read that returns the token expiry alongside the boolean — e.g. `checkEntitlementWithExpiry(policyId, user) returns (bool valid, uint256 tokenExpiry)` — or the paymaster reads `registry.tokenExpiry(policyId)` / `entitlementToken.tokenExpiry(tokenId)` directly (the registry already exposes `tokenExpiry(tokenId)` on the token; the paymaster needs the *policy's* token id, which it has in the fetched policy struct). The paymaster passes `tokenExpiry` into `_packValidationData` and clamps as in R1. The in-code TIMESTAMP comparison at `GasPassRegistry.sol:476` is then **removed** from the validation path (the check becomes: `balance > 0 && tokenExpiry == 0 || tokenExpiry >= validUntil`… precisely: the registry returns the expiry; the paymaster enforces it via the clamp; the registry's own boolean no longer branches on `block.timestamp`).

**Rationale.** This is the exact gap Phase 8.1 flagged: token expiry is the only expiry with no `validUntil` backstop. After R2, *all three* expiry kinds (policy, auth, token) are enforced by the same mechanism, and the EntryPoint's AA22 check at inclusion is the enforcement point for all three. The registry's `checkEntitlement` remains the balance + wiring check (fail-closed on codeless/non-ERC-1155 token, Defects 3+4 unchanged).

**What does not change.** `GasPassNFT.isExpired` (`GasPassNFT.sol:157`) keeps its TIMESTAMP — it is an execution-phase/admin function (mint gating), not validation. The "valid through the expiry second" boundary convention (`block.timestamp == expiry` still valid) is preserved in the clamp: `validUntil = tokenExpiry` means inclusion at exactly `tokenExpiry` still passes AA22, matching the current convention.

### R3 — Policy and auth expiry via clamp only (removes V-OP-2, V-OP-3, V-OP-4)

**Change.** (a) Remove the `block.timestamp > authExpiry_` comparison from `_checkPolicyAndAuthorization` (`GasPassPaymaster.sol:979`): the function returns `granted` + `authExpiry` and the paymaster enforces expiry solely through the R1 clamp. A revoked authorization (`granted == false`) still reverts immediately — revocation is stored state, not time, and stays a validation-time revert. (b) `GasPassRegistry.isPolicyActive` (`:366–369`) stops taking `block.timestamp`: split it into `isPolicyActiveStored` (status == ACTIVE, no time) for validation, and keep the time-aware `isActive` for admin/dashboard reads. The paymaster calls the stored-status variant; expiry is enforced by the clamp. Same for `isAuthorized` (`:347`): validation uses the stored `granted` flag; the expiry comparison (`:353`) is removed from the validation path (kept as a non-validation helper for the SDK/dashboard). (c) `SponsorshipPolicyLib.isActive/isExpired` (`SponsorshipPolicy.sol`) are unchanged as `pure` helpers — they take a timestamp argument and are used by admin/execution-phase callers; validation simply stops passing `block.timestamp` to them.

**Rationale.** These are the purest applications of DP-2: each is a comparison of `now` against a stored absolute expiry, and each has an exact `validUntil` equivalent enforced by the EntryPoint at inclusion. Removing the comparison does not widen the window by one second: an op validated at T0 with `validUntil = min(expiries)` cannot be included after any expiry, because the EntryPoint checks `validUntil` at inclusion. The enforcement point moves from the paymaster frame to the EntryPoint frame — which is the protocol-supported place for it.

### R4 — Stream end-time clamp; accrual stays, isolated (addresses V-OP-6)

**Change.** (a) The paymaster reads the linked stream's `endTime` (via `streamController.getStream(streamId)` — a new minimal-interface read, or a `streamEndTime(streamId)` view) and clamps `validUntil` to it (R1 code above). This bounds the window over which accrual can drift after validation. (b) The `accruedQuota` read itself **stays in validation** (DP-1: it is a money value, not a time comparison; removing it would let an op validate against stream quota that does not exist, and `postOp` cannot un-spend). Its internal TIMESTAMP (`GasStreamController.sol:372,385,391`) is therefore the **residue** — see §4, RISK-1.

**Rationale / why accrual cannot be clamped away.** Accrual is continuous (`rate × elapsed`), not an expiry. There is no absolute timestamp whose clamp bounds the *amount* admitted. The only exact replacements are (i) materialised accrual — a checkpoint model in which `accruedQuota` reads a stored `accruedAsOf` value advanced only by an execution-phase `poke()` — or (ii) accepting the TIMESTAMP residue. (i) is specified as the fallback below, not the primary recommendation, because it changes product semantics (accrual becomes discrete; the SDK must mine a `poke()` tx before submitting any stream-backed op, adding latency + a transaction per op, and a missed poke under-admits quota). The primary recommendation is (ii) with the end-time clamp + staking + the live-tracer verdict, because the *harm* of accrual drift is already bounded (§4, RISK-1: ≤ `rate × window`, and total overshoot ≤ 1 × `maxSpendPerTx` via the authoritative `postOp` debit). **Fallback (specified, not built):** if the live safe-mode test rejects on stream accrual, implement checkpoint accrual: `Stream` gains `accruedCheckpoint` + `checkpointAt`; `accrue(streamId)` (execution-phase, permissionless, monotone-forward only) sets `accruedCheckpoint = _accruedTotal(now)`; `accruedQuota` returns `min(cap, accruedCheckpoint) - spent` with no TIMESTAMP. Staleness is fail-closed (understates available quota; ops are rejected, never over-admitted). The `poke()` must be mined before the bundler simulates — the SDK calls it and waits for confirmation, exactly as it already does for `reserve()`.

### R5 — Stored-epoch bucketing for daily/window counters (removes V-OP-7)

**Change.** Introduce a stored time-epoch in the registry (and mirror it in the defender), advanced only by an execution-phase transaction:
- `GasPassRegistry` gains `uint256 public currentDay` (+ `currentWindow(policyId)` derived from a stored `windowEpoch` per policy, or a single stored `currentTimestampBucket` per window length). `rollover()` (permissionless, execution-phase) sets `currentDay = block.timestamp / 1 days` if greater than the stored value, else no-ops. All validation reads — `getRemainingDailySpend` (`:400`), `getRemainingDailyTx` (`:409`), `getRemainingWindowTx` (`:418`), `getDailySpent`/`getDailyTxCount`/`getWindowTxCount` (`:560`, `:564`, `:570`) — index by the **stored** epoch instead of `block.timestamp / …`.
- `SelfDefendingController._checkRateLimit` (`:252`) indexes `_attempts` by the stored epoch (read from the registry, or its own stored epoch advanced by the same `rollover()` pattern).
- `recordSpend` (`GasPassRegistry.sol:498`) continues to write using `block.timestamp` at inclusion (execution-phase, TIMESTAMP allowed) — **but** it must write into the bucket the *stored* epoch names, not the live wall-clock bucket, or validation and settlement would disagree about which bucket a spend belongs to. Concretely: `recordSpend` uses the stored `currentDay`/window epoch (reading stored state, no TIMESTAMP needed for the index). The rollover transaction is what moves spends into a new bucket. This keeps validation and settlement consistent by construction.

**Rationale (DP-4).** A daily/window bucket is discrete wall-clock state; materialising its index as stored state removes TIMESTAMP from every bucketed read while preserving the exact semantics — with one deliberate difference: the bucket advances when a `rollover()` transaction lands, not at the stroke of midnight. The difference is fail-closed: if nobody rolls over, yesterday's bucket keeps being charged (ops are rejected once the old bucket is exhausted — availability loss, never over-admission). `rollover()` is permissionless and monotone-forward-only (it can only set the epoch to the true current bucket, never ahead, never backward), so it cannot be griefed; the SDK/monitor calls it before submitting ops near a boundary, exactly as it already sweeps expired reservations (`releaseExpired`, permissionless, same pattern). **Boundary race, before/after:** today, an op validated at 23:59:59 against today's bucket and included at 00:00:01 settles into tomorrow's bucket — validation checked the wrong bucket (bound: 1 × `maxSpendPerTx`, §4 RISK-2). After R5, validation and settlement use the same stored bucket; if `rollover()` lands between validation and inclusion, the spend lands in the new bucket while validation checked the old one — the same 1 × `maxSpendPerTx` bound, but now the window is "time between validation and the next rollover" rather than "time to midnight", and the SDK controls it (roll over *before* submitting, not after).

### R6 — Reservation expiry via stored epoch (removes V-OP-8)

**Change.** `SponsorshipReservation` stores `expiresEpoch` (day- or hour-bucket, same epoch source as R5) alongside `expiresAt` at `reserve()` time (execution-phase, TIMESTAMP allowed there). `reservedForExcluding` (`:540–559`) compares the **stored** current epoch against `expiresEpoch` instead of `block.timestamp <= expiresAt`. The absolute `expiresAt` remains for `releaseExpired`/`settle` (execution-phase) and for the monitor.

**Rationale.** The validation-time expiry check exists only to decide whether the op's *own* reservation is excluded from the deduction. With a stored epoch the decision is identical in the common case and fail-closed in the stale case: if the epoch has not advanced past expiry, the reservation is treated as live (excluded — correct); if the epoch is stale (rollover lagging), an expired reservation is still treated as live and still excluded — that *overstates* available quota by the expired reservation's amount. Bound: the expired amount is ≤ `maxSpendPerTx` per reservation (reservations are capped at `maxSpendPerTx` by `reserve()`), and the existing monitor sweep (`releaseExpired`, permissionless) removes it from the aggregate entirely once it lands. Note the asymmetry with R5: rollover staleness is fail-closed for *spending* buckets (under-admits) but fail-open-by-≤1×`maxSpendPerTx` for the *own-reservation exclusion* — acceptable because the aggregate still counts every *other* expired reservation (they are never excluded), and the sweep closes the gap. If the coordinator wants zero fail-open here, the alternative is to **never exclude** an own reservation whose expiry cannot be proven live in validation — i.e. drop the exclusion when the stored epoch is stale — but that breaks Feature 2's purpose for legitimately reserved ops (they would need 2× quota), so it is not recommended; the bounded fail-open + sweep is the right trade.

### R7 — Staking (resolves V-STORE-1, V-STORE-2)

**Change.** None to contracts — `addStake` already exists. **Operational requirement (unchanged from Phase 8.1):** before any safe-mode submission, stake the paymaster with ≥ 1 PHRS and a 1-day unstake delay (`addStake(86400)`), and verify via `EntryPoint.getDepositInfo(paymaster)` (note: the project's local `IEntryPointV07.sol` still lacks `getDepositInfo` — extend the interface or use viem's ABI, per `ENTRYPOINT_INTEGRATION_READINESS.md` §5). All non-associated reads in §1.2–§1.5 are then permitted under R-STORE; the NFT `balanceOf` grey area (V-STORE-2) is covered by the same stake. **Do not** re-key registry storage to sender-first mappings to dodge staking: the policy struct (`_policies[policyId]`) can never be sender-associated, so re-keying cannot make validation clean unstaked — it would churn storage layout for zero compliance gain. Funding note (unchanged): on a faucet-limited testnet, accumulating 1 PHRS of stake is itself a multi-day task; verify the faucet before promising a date.

### R8 — Pre-validation reservation becomes the default SDK path (closes the race for reserved ops)

**Change.** No contract change — Feature 2 already exists (`SponsorshipReservation.sol`). **SDK/ops change:** the SDK calls `reserve()` and waits for confirmation *before* submitting every quota-sensitive UserOp, and `markValidated()` after simulation succeeds. Unreserved ops keep the §4 bound; reserved ops cannot both be admitted against the same quota (the second validation fails `InsufficientQuota` / `InsufficientBudget`, `GasPassPaymaster.sol` `_checkSpending`). The reservation read in validation (`reservedForExcluding`) is non-associated storage covered by staking (R7) and TIMESTAMP-free after R6.

### R9 — `postOp` re-checks: detection + settlement routing only (no new money checks)

**Change.** (a) **Add** a lightweight `postOp` re-check of policy/auth/token *stored status* (not expiry — expiry is already enforced by `validUntil` at inclusion, so a `postOp` expiry check is defence-in-depth only): if the policy was paused/revoked or the authorization revoked between validation and inclusion, `postOp` still records the spend in full (Invariant VIII — the money is spent; recording is mandatory) but emits a dedicated event (`SpendSettledAfterRevoke` or equivalent) for monitoring. It must **not** revert and must **not** skip `recordSpend` — a reverting or skipping `postOp` would leave spend unrecorded, repeating the Finding 1 failure mode. (b) **Keep** the R-1 cancelled-stream revert (`_debitStream`, `GasPassPaymaster.sol`) and the authoritative `spendFromStream` debit — these are the settlement-routing checks that *do* belong in `postOp`, and they already re-check time-sensitive state at execution time where TIMESTAMP is allowed. (c) **Do not** add quota/budget/`maxSpendPerTx` re-checks to `postOp` as reverts — they cannot protect money after execution and would only create unrecorded-spend holes.

### R10 — What stays exactly as-is

- Gas bound + worst-case cost (`_checkGasBoundAndCost`, pure) — untouched; it is already TIMESTAMP-free and is the Pharos-critical check (charge-by-limit).
- Allowlist (`_checkAllowlist`, memory-only) — untouched.
- Pinned-stream context + postOp gas reserve (R-1, Finding 1) — untouched; the context is the mechanism that makes R4's residue safe.
- `validAfter` stays 0; no delayed-start semantics are introduced.
- `evaluateSponsorship` keeps `tx.gasprice` (advisory only) with its existing documentation; add a code comment cross-referencing this design (V-LAT-1) so a future edit cannot wire it into validation unnoticed. No behavioural change.
- Validation/postOp gas floors (300k/500k) — re-measured after implementation (see §5, T9); the redesign removes reads (expiry comparisons) and adds reads (token expiry, stream end-time, stored epoch), net gas impact expected small, but the floors must be re-proven, not assumed.

### 3.6 Equivalence table — every protection that moves, and its replacement

| Protection (today) | Enforcement today | After redesign | Equivalent enforcement point |
|---|---|---|---|
| Policy expiry | `isPolicyActive` TIMESTAMP (`Registry:368`) | Stored-status check in validation + `validUntil ≤ policy.expiry` | EntryPoint AA22 at inclusion (R3 + R1) |
| Auth expiry | Paymaster `:979` + registry `:353` TIMESTAMP | Stored `granted` check in validation + `validUntil ≤ authExpiry` | EntryPoint AA22 at inclusion (R3 + R1) |
| Token expiry | Registry `:476` TIMESTAMP | Balance + `tokenExpiry` read in validation + `validUntil ≤ tokenExpiry` | EntryPoint AA22 at inclusion (R2 + R1) |
| Validity window (900 s) | `block.timestamp + validityWindow` (`:1142`) | Caller-supplied `validUntil` in `paymasterData`, clamped to all expiries | EntryPoint AA22 + bundler 60 s rule (R1) |
| Daily spend / daily tx / window tx caps | Time-bucketed slot reads (`Registry:400,409,418`; `Defender:252`) | Same reads, indexed by **stored epoch** | Same checks, same caps, same fail-closed direction; bucket advances via `rollover()` (R5) |
| Stream accrual quota | `accruedQuota` TIMESTAMP (`Stream:372,385,391`) | **Unchanged read** + `validUntil ≤ stream.endTime` clamp | Validation (unchanged) + authoritative `postOp` debit + R-1 cancel revert; residue bounded (§4 RISK-1) (R4) |
| Stream cancellation | `isStreamCancelled` (no TIMESTAMP) + `postOp` revert | Unchanged | `postOp` re-check at execution (R-1, already correct) |
| Reservation deduction | `reservedForExcluding` TIMESTAMP (`Reservation:546`) | Same read, expiry via **stored epoch** | Same deduction; sweep closes the stale-exclusion gap, bounded ≤ 1 × `maxSpendPerTx` (R6) |
| Quota / budget / maxSpend / gas bound / allowlist / wiring | Validation reads (TIMESTAMP-free except via stream/daily paths above) | Unchanged | Validation (DP-1) |
| Non-associated storage | — | — | Staked paymaster (R7) |
| Global caps / rate limits | Defender reads | Unchanged except stored-epoch attempt index | Validation (R5 for the index) |

### 3.7 Considered and rejected

- **Moving quota/budget checks to `postOp`.** Rejected (DP-1): `postOp` cannot un-spend; a reverting `postOp` leaves the sponsor charged and the spend unrecorded. This is the single most consequential design error to avoid — it would trade a tracer violation for a money hole.
- **Removing expiry/entitlement/quota checks to pass simulation.** Rejected (Phase 8.1, unchanged): breaks Invariants I, II, V, VII. The checks are the product.
- **Re-keying registry storage sender-first to dodge staking.** Rejected: `_policies[policyId]` can never be sender-associated; the policy struct alone forces staking. Storage churn for zero gain.
- **Moving policy storage into the paymaster.** Rejected: duplicates the source of truth, creates a sync/consistency hazard between registry and paymaster, and is a far larger change than staking.
- **Block-number-based buckets (`block.number` instead of `block.timestamp`).** Rejected: `NUMBER` is also a banned validation opcode, and Pharos block times are not a documented constant — a block-based day is not a day.
- **Checkpoint/materialised accrual as the primary stream design.** Deferred to fallback (R4): discrete accrual + a mandatory pre-submit `poke()` tx changes product semantics and SDK flow for a residue whose harm is already bounded. Specified, not built, pending the live tracer verdict.
- **TrustRegistry wiring into validation.** Not applicable: it is not in the validation path and nothing in it gates sponsorship. No change.

### 3.8 New validation path, step by step (after R1–R8)

1. `paused()` (own) + defender halt bools (stored, no TIMESTAMP) — reject if halted.
2. Caller is EntryPoint (immutable).
3. Registry stored-status: policy ACTIVE (no time), paymaster bound; auth `granted` (no time); entitlement balance > 0 + `tokenExpiry` read (no time comparison). All reverts are on stored state.
4. Allowlist (memory) — unchanged.
5. Gas bound + worst-case cost (pure) — unchanged.
6. Stream wiring: `isStreamCancelled` + `authorizedSpenders` + `accruedQuota` (TIMESTAMP residue — R4); `streamOf` (own).
7. Reservation deduction via stored epoch (R6); available quota = registry base (stored-epoch daily bucket, R5) + stream accrued; budget; defender quota/global-caps/rate-limit (stored-epoch attempt index, R5).
8. Context pins `(policyId, user, userOpHash, streamId, pmPostOpGasLimit)` — unchanged.
9. `validationData.validUntil = min(callerValidUntil, policy.expiry, authExpiry, tokenExpiry, streamEndTime)` — **no `block.timestamp` executed anywhere in validation except the stream-accrual residue in step 6**. EntryPoint enforces the clamp at inclusion (AA22); inclusion-time re-validation re-checks steps 1–7 fresh.
10. `postOp` (execution phase): pinned-stream debit with `isStreamCancelled` re-check (R-1), authoritative `spendFromStream`, base `recordSpend` (stored-epoch bucket), reservation settle (best-effort), defender reporting, `SpendSettled` — plus the R9 detection event if stored status changed between validation and inclusion.

---

## 4. Residual risks, with bounds

| # | Risk | Bound / mitigation | Severity after redesign |
|---|---|---|---|
| RISK-1 | **Stream-accrual TIMESTAMP residue.** `accruedQuota` still executes TIMESTAMP in validation (R4). A safe-mode tracer may still reject on this call. Accrual drift between simulation and inclusion admits stream quota that has not yet accrued (if time moves forward, accrual only *increases* — drift is in the over-admission direction only when the stream's `endTime`/cap interacts, or when a pause lands between simulation and inclusion). | Drift per op ≤ `accrualRatePerSecond × validUntilWindow` (900 s default); total overshoot per policy ≤ **1 × `maxSpendPerTx`** (pairwise race — see RISK-4), because `postOp`'s authoritative debit takes `min(settledCost, streamAvailable-at-execution)` and the base ledger absorbs the remainder, and the base ledger was itself checked at validation. Cancellation is excluded from this bound (R-1 revert, not absorption). If the live tracer rejects, implement the specified checkpoint-accrual fallback (R4), which removes the residue entirely. | **MEDIUM** (was HIGH — now the *only* TIMESTAMP residue, isolated to one call, with a specified fallback) |
| RISK-2 | **Stored-epoch staleness (R5/R6).** If no `rollover()` lands, buckets do not advance and expired reservations keep counting. | Spending buckets: fail-closed (under-admits; ops rejected, never over-admitted). Own-reservation exclusion: fail-open by ≤ **1 × `maxSpendPerTx`** per stale reservation until the monitor sweep (`releaseExpired`) lands. `rollover()` is permissionless, monotone-forward-only, and cannot be griefed (it can only set the true current bucket). Availability impact if the monitor is down: ops rejected until a rollover lands — monitor liveness becomes an ops dependency, documented in the runbook. | **LOW** |
| RISK-3 | **Caller-supplied `validUntil` far-future (R1).** A caller may supply a distant `validUntil`; the paymaster cannot bound it without `now`. | Sponsor-money risk ≈ 0: inclusion-time re-validation re-checks quota/policy/auth/entitlement fresh, so a stale op can only execute if still valid then. Residual is bundler-mempool staleness (wasted bundle slot; account pays for a failed re-validation). Mitigated by the clamp to stored expiries, the SDK 900 s default, and a monitor alert on `validUntil > now + 1 h`. | **LOW** |
| RISK-4 | **Validation-vs-inclusion race, N-op generalisation (correction to the docs).** The documented "bounded by one `maxSpendPerTx`" (Invariant I/II, ARCHITECTURE.md §4) is the **pairwise** bound: two ops validated against the same quota snapshot overshoot by ≤ 1 × `maxSpendPerTx`. Validation writes nothing, so N ops validated against the same snapshot can overshoot by up to **(N−1) × `maxSpendPerTx`** in the worst case. The redesign does not change this; it makes the bound explicit. | Bounded in practice by: (i) the 900 s validity window limiting the concurrency window; (ii) per-user/per-policy rate limits (admission control); (iii) **pre-reservation (R8) — exact for reserved ops**, the only mechanism that makes concurrent admission impossible; (iv) the EntryPoint deposit as the ultimate finite backstop (ops fail when the deposit is exhausted — fail-safe); (v) the defender spend-rate circuit breaker (reactive, execution-phase). **Doc correction required:** ARCHITECTURE.md §4 Invariants I/II should state the pairwise bound and the N-op generalisation, not "bounded by one `maxSpendPerTx`" unconditionally. | **MEDIUM** (unchanged by the redesign; made explicit here) |
| RISK-5 | **Tracer behaviour unverifiable without a live safe-mode bundler.** Every "the bundler will accept" statement remains PREDICTED until the Phase 2 live test (B4/B5 blocked: no Debug-API endpoint, no self-hosted Rundler yet). The strict-clean claim for R1–R3/R5–R6 rests on the spec text, not a live verdict. | Mitigation: the design removes the *executions* a tracer flags (TIMESTAMP in the executed trace), so it does not depend on tracer leniency except for RISK-1. The live test (Phase 2, `ERC7562_COMPATIBILITY_REPORT.md` §7) remains the only proof. In unsafe/private-mempool mode all of this is moot (no simulation enforcement) — but the race semantics (§4) still apply. | **MEDIUM** (process risk, not code risk) |
| RISK-6 | **`postOp` revert leaves spend unrecorded (Finding 1 trade-off, unchanged).** A `postOp` that reverts in both modes (validation + the EntryPoint's one `postOpReverted` retry) leaves the charge unrecorded in the quota ledgers. | Unchanged by this redesign; the R-1/stream-debit revert path is the known instance. Monitoring must reconcile the deposit against `SpendSettled` + `PostOpReverted`, never against `SpendSettled` alone. The redesign adds no new reverting `postOp` path (R9 is event-only by design). | **LOW–MEDIUM** (unchanged) |
| RISK-7 | **Legacy 84-byte `paymasterData` during migration.** Old-format ops keep executing TIMESTAMP (`block.timestamp + validityWindow`) and will be tracer-rejected in safe mode. | Time-boxed migration: SDK ships the 116-byte format first, then the paymaster rejects 84-byte data. Until then, legacy ops are safe-mode-incompatible by design and documented as such; unsafe mode is unaffected. | **LOW** (transitional) |
| RISK-8 | **Staking funding (unchanged).** 1 PHRS stake + 1-day delay is a deployment prerequisite; faucet limits make accumulation multi-day. | Unchanged from Phase 8.1; verify the faucet before promising a date. No code impact. | **MEDIUM** (ops) |

---

## 5. Verification plan (tests that would prove the redesign)

No test below weakens, skips, or loosens an existing test. The full suite (434 passed / 0 failed / 2 skipped, Foundry 1.10.1, plus fuzz 1000, invariant 9/9, Attack Arena 10/10, adversarial 17/17) must stay green throughout.

| # | Test | What it proves | How (local, no deployment) |
|---|---|---|---|
| T1 | **Old TIMESTAMP path is gone (behavioural).** Warp time forward within the validity window (`vm.warp`) and assert `validatePaymasterUserOp` returns the *identical* outcome (same pass/fail, same `validUntil` clamp values relative to stored expiries) at T0 and T0+Δ for a policy with no stream, no reservation, no defender. Before the redesign this fails (`validUntil` moves with `now`); after R1–R3 it passes. | No validation outcome depends on `block.timestamp` except through the stream-accrual residue | Foundry test, anvil harness, canonical EntryPoint bytecode (as in Phase 8.1 rehearsal) |
| T2 | **Opcode-trace scan (static, belt-and-braces).** Disassemble the built paymaster/registry/defender/stream/reservation/NFT runtime bytecode (`cast disassemble`) and assert no `TIMESTAMP` (0x42) opcode in the validation-path functions' ranges. Acknowledge PUSH-data false positives: use proper disassembly, not a byte scan. Run in CI alongside `forge build`. | The residue is exactly RISK-1 (stream `_accruedTotal`) and nothing else | Script under `scripts/` (new), run in CI; expected result after R1–R3/R5–R6: TIMESTAMP appears only in `GasStreamController._accruedTotal` on the validation path |
| T3 | **ValidUntil clamping — all four expiries.** For each of policy expiry, auth expiry, token expiry (new), stream end-time: set the expiry to E, validate at T0 < E, assert returned `validUntil == min(callerValidUntil, E)`. Set caller `validUntil` below all expiries → passes through unchanged. All expiries 0 → caller value passes through. | R1/R2/R3/R4 clamps are exact | Foundry tests on the paymaster + registry |
| T4 | **Inclusion-time enforcement (the load-bearing protocol fact).** Via `handleOps` on anvil with canonical EntryPoint v0.7 bytecode: (a) op validated at T0, included at T0+Δ within window → succeeds; (b) policy paused / auth revoked / entitlement transferred / quota drained *between* validation and inclusion → inclusion reverts (no execution, sponsor not charged); (c) op included after `validUntil` → AA22 revert. | `validUntil` + re-validation at inclusion is the real enforcement point (DP-2), and the redesign relies on true protocol behaviour | Anvil + canonical EntryPoint (same harness as the Phase 8.1 B10 rehearsal) |
| T5 | **Caller-supplied `validUntil`.** 116-byte `paymasterData` accepted; `validUntil` above the nearest stored expiry is clamped down; 84-byte legacy format accepted during migration (TIMESTAMP path) and rejected after the migration flag flips. SDK `encodePaymasterAndData` emits the new format. | R1, including the transition | Foundry + SDK vitest |
| T6 | **Stored-epoch rollover (R5).** (a) Validation before rollover uses the old bucket: exhaust the old day's cap, warp past midnight, validation still rejects (fail-closed) until `rollover()` is called; after `rollover()`, the new bucket applies. (b) `rollover()` is permissionless, monotone-forward-only, and a second call in the same bucket no-ops. (c) `recordSpend` writes into the *stored* bucket, so validation and settlement agree. (d) Defender attempt buckets follow the same stored epoch. | R5 correctness + fail-closed staleness | Foundry tests on registry + defender |
| T7 | **Reservation stored-epoch expiry (R6).** Own reservation excluded while its epoch is live; after its epoch passes (and before sweep) the exclusion still applies (bounded fail-open, ≤ 1 × `maxSpendPerTx`); after `releaseExpired` sweep it leaves the aggregate. Two reserved ops cannot both validate against the same quota (second fails `InsufficientQuota`). | R6 + R8 | Foundry tests on reservation + paymaster |
| T8 | **Stream residue bound (RISK-1).** (a) Warp within the window: admitted stream portion changes by ≤ `rate × Δt`. (b) Concurrent-drain race: stream drained by a second op between validation and settlement settles normally with the base ledger absorbing the remainder; total overshoot ≤ 1 × `maxSpendPerTx`. (c) Cancelled-stream `postOp` revert preserved (existing R-1 tests — must stay green). (d) `validUntil` clamps to `stream.endTime`. | R4 + the §4 bound, and that R-1 is not regressed | Foundry tests (extend existing stream/R-1 suites) |
| T9 | **Gas re-measurement.** Re-run `tests/gas/GasProfiles.t.sol`; assert validation ≤ 300k floor and `postOp` ≤ 500k floor on the worst paths (entitlement + linked stream + 2-call batch; entitlement + stream split + defender reporting). Update `docs/GAS_REPORT.md` figures if they move; fail loudly if a floor is breached (existing tests already do this — they must stay green, not be adjusted). | R10 — floors still hold after the redesign | `forge test` gas suite |
| T10 | **Full regression.** `forge test` (434), `forge test --fuzz-runs 1000`, SDK `vitest`, dashboard typecheck + build, ABI reconciliation — all green, zero tests weakened. | No regression; no security check removed | Existing CI commands |
| T11 | **N-op race bound (RISK-4).** Three ops validated against the same quota snapshot, all included: assert total overshoot ≤ 2 × `maxSpendPerTx` (the (N−1) generalisation), and that with pre-reservation (R8) the overshoot is 0. | The corrected bound is real and the reservation closes it | New Foundry test |
| T12 | **`tx.gasprice` non-dependence.** Same UserOp validated at different `tx.gasprice` values returns the identical result (validation prices off `maxFeePerGas`, never `tx.gasprice`). | V-LAT-1 stays latent | Foundry test |
| T13 | **Live safe-mode verdict (Phase 2, not runnable now).** Stake the paymaster (≥1 PHRS, 1-day delay, `getDepositInfo` verified); run Rundler in safe mode against a JS-tracer endpoint; submit a GasPass UserOp in each configuration (base / +entitlement / +stream / +reservation / +defender); record the exact verdict per configuration. Expected after this redesign: acceptance in all configurations except possibly the stream-accrual residue (RISK-1) — which the test will confirm or refute. Then decide: checkpoint-accrual fallback (R4) vs. documented deviation. | The only proof that matters for safe mode | Phase 2, blocked on B2+B3+B4/B5 (wallet, funding, Debug-API endpoint) — same gating as `ERC7562_COMPATIBILITY_REPORT.md` §7 |

**What is deliberately not tested locally:** whether a safe-mode bundler accepts the new validation trace (T13 — needs a live bundler + Debug API); whether an unstaked paymaster is rejected (same). Those are Phase 2 live tests, not claims made here.

---

## 6. Deliverable note

This document is the design only. No contract, script, SDK file, or doc was modified in producing it. Implementation order, if approved: R7 (ops — stake, no code) → R1+R2+R3 (paymaster + registry, one change set — they share `_packValidationData`) → R5+R6 (stored epoch, registry + defender + reservation, one change set) → R8 (SDK default) → R4 clamp (paymaster) → R9 (postOp event) → T1–T12, then T13 live. The R4 checkpoint-accrual fallback is specified but not built, pending the T13 verdict.
