# ERC-7562 Validation Compatibility Report — GasPassPaymaster (Phase 8.1, Sergeant 3)

**Date:** 2026-12-07 · **Scope:** static audit of `contracts/` + research. No deployment, no transactions, no private keys, no code changes.
**Network:** Pharos Atlantic Testnet ONLY. Mainnet strictly prohibited.
**Blocker addressed:** B9 (ERC-7562 simulation vs registry reads unproven).
**Method:** full read of `contracts/GasPassPaymaster.sol` (validation + `postOp`), `contracts/GasPassRegistry.sol` (`checkEntitlement`, quota reads), `contracts/SelfDefendingController.sol`, `contracts/GasStreamController.sol`, `contracts/SponsorshipReservation.sol`; opcode grep across all six validation-path contracts; comparison against ERC-7562 as specified (docs.erc4337.io ERC-7562, Eco/Orca summaries) and against Rundler/Alto safe-mode behaviour. No live bundler exists to test against, so every "will the bundler accept this" statement below is marked **PREDICTED** (from the spec + tracer design) or **UNVERIFIED** (needs the live test) — none is claimed as tested.

---

## 1. Verdict (one paragraph)

**The GasPass paymaster is NOT ERC-7562-clean in safe mode as written, for two independent reasons — and neither is fixable by weakening a security check.** First, `validatePaymasterUserOp` executes the **TIMESTAMP** opcode (banned during validation, with no staking exception) directly and transitively through every registry/defender/stream/reservation read, because the entire design — policy expiry, authorization expiry, entitlement expiry, daily/window quota buckets, stream accrual — is wall-clock based. Second, validation reads extensive **non-associated external storage** (policy structs keyed by `policyId`, global budget/spent counters, day/window buckets, defender global buckets, stream structs, reservation aggregates), which an *unstaked* paymaster may not access; the paymaster **must be staked** (Rundler defaults: ≥1 ETH-equivalent, ≥1-day unstake delay) for a safe-mode bundler to accept these reads at all. The honest path is: stake the paymaster, keep every check, and let the live bundler test deliver the tracer's actual verdict on TIMESTAMP — do **not** remove expiry, entitlement, or quota checks to satisfy simulation.

---

## 2. What ERC-7562 requires (normative baseline used here)

ERC-7562 governs the **validation phase only** (`validateUserOp`, `validatePaymasterUserOp`, factory code). `postOp` and execution are unrestricted. The rules:

| Rule | Content |
|---|---|
| R-OP | **Banned opcodes during validation:** `TIMESTAMP`, `NUMBER`, `BLOCKHASH`, `COINBASE`, `PREVRANDAO`, `GASLIMIT`, `BASEFEE`, `GASPRICE`, `ORIGIN`, `BLOBHASH`, `BLOBBASEFEE`, `CREATE`, `SELFDESTRUCT`, `INVALID` — forbidden outright (values can change between simulation and inclusion). `BALANCE` / `SELFBALANCE` forbidden **unless the entity is staked**. `GAS` allowed only when immediately followed by a `*CALL`. |
| R-STORE | An **unstaked** entity may access only storage **associated with itself** (its own slots) and slots associated with the sender — in the spec's form, slots of type `keccak256(address ‖ x) + n` for `n ≤ 128` (covers `mapping(address => …)` keyed directly by the sender). A **staked** entity may access any storage, subject to reputation tracking. |
| R-EXT | Validation must not depend on arbitrary external contracts. External reads are the paymaster's own risk: they are permitted only via the staking route (R-STORE), and the accessing entity bears the reputation cost if simulation and inclusion diverge. |
| R-WRITE | Validation must not write state (`SSTORE` banned). A validation that writes is rejected and, in the EntryPoint's own simulation, rolled back. |
| R-GAS | Bundlers cap validation gas (Rundler default `max_verification_gas` 5,000,000; the ERC-4337 guidance is that bundlers reject a `verificationGasLimit` above 500,000). |
| R-TIME | Bundlers reject ops whose `validUntil` is already expired or < 60 s away (Rundler), and `validAfter` in the future. |
| R-REP | Entities are reputation-tracked (ops seen vs ops included); throttling and bans follow. Stake is never slashed — it exists so that being banned has a price. |

**Pharos-specific note:** no Pharos-specific ERC-7562 deviation was found in any official Pharos source — Pharos publishes no validation-rule variant, no allowlist of opcodes, and no statement that its node treats validation differently. The standard Ethereum rules are therefore the working assumption, **UNVERIFIED live** (see §7).

---

## 3. Validation-path inventory — every external read in `validatePaymasterUserOp`

`validatePaymasterUserOp` (`GasPassPaymaster.sol:857`) is declared **`external view`** — the compiler enforces R-WRITE for the paymaster's own frame. All reads below are external calls (each is a `CALL`/`STATICCALL` in the validation trace).

| # | Call (paymaster frame) | Target contract + function | What it reads | ERC-7562 classification |
|---|---|---|---|---|
| V1 | Check 1: `defender.isPaused()`, `defender.isCircuitBreakerTripped()` | SelfDefendingController | Global pause flag, breaker flag + `block.timestamp` trip time | Non-associated external storage + TIMESTAMP (transitive) |
| V2 | Check 3: `registry.isPolicyActive(policyId)` | GasPassRegistry | Policy struct (`active`, `paused`, `expiry`) + `block.timestamp` | Non-associated (keyed by `policyId`) + TIMESTAMP |
| V3 | Check 3: `registry.getPolicy(policyId)` | GasPassRegistry | Full `SponsorshipPolicy` struct | Non-associated (keyed by `policyId`) |
| V4 | Check 4: `registry.getAuthorization(policyId, user)` | GasPassRegistry | Authorization grant + expiry; compares `block.timestamp > expiry` | Non-associated (nested key `policyId`→`user`) + TIMESTAMP |
| V5 | Check 5: `registry.checkEntitlement(policyId, user)` | GasPassRegistry → GasPassNFT | `isPolicyActive` + `isAuthorized` (TIMESTAMP again); `IERC1155.balanceOf(user, tokenId)`; `tokenExpiry(tokenId)` + `block.timestamp > expiry` | Non-associated + TIMESTAMP; NFT balance slot is `mapping(id => mapping(user => balance))` — sender is the *inner* key, not the `keccak(sender‖x)` form (grey area, see §4.2) |
| V6 | Check 6: allowlist | (pure, policy memory + `callData`) | — | ✅ Clean |
| V7 | Check 7: gas bound + worst-case cost | (pure arithmetic on UserOp fields) | — | ✅ Clean |
| V8 | Check 8–10: `_requireStreamWiring` → `streamController.isStreamCancelled(streamId)`, `.authorizedSpenders(address(this))`, `.accruedQuota(streamId)` | GasStreamController | Cancel flag; spender allowlist; accrued quota computed from `block.timestamp` (accrual window, pause overlap) | Non-associated (keyed by `streamId`) + TIMESTAMP |
| V9 | Check 8: `_availableQuota` → `registry.getRemainingQuota(policyId, user)` + stream accrued | GasPassRegistry | `_userSpent[policyId][user]`, `_policySpent[policyId]` | Non-associated (nested key, outer key `policyId`) |
| V10 | Check 8: `_availableDailySpend` → `registry.getRemainingDailySpend(policyId, user)` | GasPassRegistry | `_dailySpent[policyId][user][block.timestamp / 1 days]` | Non-associated **and time-bucketed** (slot itself changes daily) + TIMESTAMP |
| V11 | Check 8: `reservation.reservedForExcluding(policyId, user, userOpHash)` | SponsorshipReservation | Reservation aggregates; expiry checks vs `block.timestamp` | Non-associated + TIMESTAMP |
| V12 | Check 8: `defender.checkQuota(policyId, user, worstCaseCost)` | SelfDefendingController | Registry ledgers + defender attempt/spend buckets (`block.timestamp / windowSeconds`, `block.timestamp / RATE_BUCKET`) | Non-associated + TIMESTAMP |
| V13 | Check 9: `registry.getRemainingBudget(policyId)` | GasPassRegistry | `_policySpent[policyId]` vs `sponsorBudget` | Non-associated (keyed by `policyId`) |
| V14 | Check 9: `defender.checkGlobalCaps(worstCaseCost)` | SelfDefendingController | Global spend cap + spend-rate buckets (`block.timestamp`-bucketed) | Non-associated + TIMESTAMP |
| V15 | Check 10: `defender.checkRateLimit(policyId, user)` — or, with no defender, `registry.getUserTxCount` / `getRemainingDailyTx` / `getRemainingWindowTx` | SelfDefendingController / GasPassRegistry | Per-user attempt counts in `block.timestamp`-derived windows | Non-associated + TIMESTAMP |
| V16 | Success path: `_packValidationData` | (paymaster-internal) | **`block.timestamp + validityWindow`**, clamped to `policy.expiry` and `authExpiry` | **TIMESTAMP directly in the paymaster frame** |
| V17 | Success path: `_boundStreamId` → `streamController.isStreamCancelled(streamId)` | GasStreamController | (as V8) | Non-associated + TIMESTAMP |

**Count:** 15 of 17 validation steps touch external storage and/or TIMESTAMP. Only the allowlist (V6) and the gas-bound arithmetic (V7) are clean. The paymaster's own storage is read only for `streamOf[policyId][user]` (paymaster's own mapping — associated with the *paymaster*, not the sender — and keyed by `policyId` first, so not sender-associated either) and `paused()`.

### 3.1 What validation does NOT do (compliant)

- **No state writes:** `validatePaymasterUserOp` is `view`; every helper it calls (`_checkPolicyAndAuthorization`, `_checkAllowlist`, `_checkGasBoundAndCost`, `_checkSpending`, `_packValidationData`, `_streamWiringStatus`, `_availableQuota`, `_reservedForExcluding`) is `view`/`pure`. ✅ R-WRITE satisfied by construction.
- **No `ORIGIN`, `NUMBER`, `BLOCKHASH`, `COINBASE`, `PREVRANDAO`, `GASLIMIT`, `BASEFEE`, `GASPRICE`, `BALANCE`, `SELFBALANCE`, `CREATE`, `SELFDESTRUCT`, `INVALID` in the validation path** (opcode grep across all six validation-path contracts; the only hits were `block.timestamp` and `tx.gasprice` — see §4.1/§4.3).
- **`GAS` only before `CALL`s:** the external reads are ordinary high-level calls; the paymaster never inspects `gasleft()` in validation. ✅
- **`postOp` is execution-phase:** its writes (`settled` mark, `recordSpend`, stream debit, defender reporting, reservation settle) are unrestricted by ERC-7562. The R-1 cancelled-stream revert and the mandatory stream debit live here, correctly. ✅
- **No signature-aggregation games:** `validationData` aggregator bits are 0; `validAfter` is 0. ✅

---

## 4. Compatibility matrix — rule by rule

| ERC-7562 rule | GasPass status | Severity | Can the bundler accept it? |
|---|---|---|---|
| R-OP: `TIMESTAMP` banned | ❌ **VIOLATED** — `block.timestamp` in the paymaster frame (V4-adjacent L979 auth-expiry check; V16 L1142 `validUntil`) and transitively in every registry/defender/stream/reservation read (V1–V5, V8–V15, V17) | **HIGH** | **PREDICTED REJECT in strict safe mode.** Staking does **not** lift opcode bans. The only mitigations are (a) the live tracer's actual behaviour (unverified — tracer implementations differ in how they treat TIMESTAMP in *called* frames), and (b) unsafe mode. |
| R-OP: other banned opcodes | ✅ None present in validation | — | ✅ |
| R-OP: `BALANCE`/`SELFBALANCE` | ✅ Not used in validation (`entryPoint.balanceOf` appears only in `isLive()` / funding views, never in validation) | — | ✅ |
| R-STORE: associated-storage only (unstaked) | ❌ **VIOLATED if unstaked** — V2–V5, V8–V15 read non-associated external storage (policy structs, global counters, day/window buckets, stream structs, reservation aggregates) | **HIGH if unstaked; resolved by staking** | **PREDICTED ACCEPT only if the paymaster is staked** (≥ Rundler default 1 ETH-equivalent, ≥ 1-day unstake delay). With `MIN_STAKE_VALUE=0` (tutorial test config) the bundler must reject these reads. |
| R-STORE: sender-associated reads | ⚠️ **GREY** — NFT `balanceOf` (V5): slot is `keccak(user ‖ keccak(tokenId ‖ slot))` (sender as inner key). The spec's clearly-allowed form is `keccak(sender ‖ x) + n`; nested mappings with the sender as a non-first key are a known bundler-implementation divergence (cf. Rundler issue #480, where the reporter argued such slots "should also be supported" and the implementation disagreed). | MEDIUM | **UNVERIFIED** — depends on the bundler's tracer. Staking the paymaster also covers this read, so it is not a separate blocker once staked. |
| R-EXT: no arbitrary external deps | ⚠️ By design — validation *is* the registry/policy system. Every external dependency is a project contract under the same admin, not an arbitrary third party | MEDIUM | Acceptable **only via the staking route** (same as R-STORE). A safe-mode bundler with an unstaked paymaster cannot accept a validation that depends on five external contracts. |
| R-WRITE: no writes in validation | ✅ `view` throughout | — | ✅ |
| R-GAS: validation gas caps | ⚠️ **WATCH** — measured validation 155,790–213,796 gas (218,488 with reservation layer; `docs/GAS_REPORT.md`). Fits Rundler's 5,000,000 default easily, but the UserOp's total `verificationGasLimit` (account validation + 300,000 pm floor) must stay under the bundler's 500,000 guidance cap — a heavy account could breach it | LOW–MEDIUM | ✅ for SimpleAccount-style accounts; re-check per account implementation |
| R-TIME: `validUntil` ≥ 60 s away | ✅ `validityWindow` default 900 s, clamped to policy/auth expiry | — | ✅ unless policy/auth expiry is < 60 s away at submission (then correct rejection) |
| R-REP: reputation / throttling | ⚠️ New paymaster = no reputation; unstaked entities are throttled (Rundler: 4 pending ops per unstaked sender; paymaster throttling per config) | MEDIUM | Staking + gradual ramp is the path; expect throttling on first runs |
| R-REP: stake never slashed | ✅ N/A — informational; stake is a bond against bans, not a slashable deposit | — | — |

### 4.1 Finding F1 — TIMESTAMP in validation (strict violation, HIGH)

**Evidence.** Direct: `GasPassPaymaster.sol:979` (`block.timestamp > authExpiry_`), `:1142` (`block.timestamp + validityWindow`), and the clamps at `:1146`/`:1149`. Transitive: `GasPassRegistry.sol:353` (`isAuthorized`), `:368` (`isActive`), `:400`/`:409`/`:418` (daily/window bucket indices), `:476` (`checkEntitlement` token expiry), `:507`/`:511` (`recordSpend` — execution phase, not validation, but the same code is *read* through validation's quota queries); `SelfDefendingController.sol:252`/`272`/`284`/`359`/`469`/`491`/`561` (window/bucket indices, spend-rate, trip time); `GasStreamController.sol:370–391` (accrual window from `block.timestamp`); `SponsorshipReservation.sol:372`/`448`/`546`/`559` (reservation expiry).

**Why it matters.** A bundler simulates validation at block N and includes at block N+k. Any branch on `block.timestamp` can flip between the two — an op that passes simulation can fail on-chain (or vice versa), which is exactly the DoS vector ERC-7562 exists to close. The design *needs* wall-clock semantics (expiry is a wall-clock bound by explicit design, ARCHITECTURE.md §3.1, assumption A5) — so this is a genuine design-vs-spec tension, not a coding slip.

**Why it may still work in practice (PREDICTED, not verified).** The expiry checks are *monotone in the fail direction only near the boundary*: an op validated 15 minutes before expiry and included 1 minute later still passes; the dangerous window is the last seconds before expiry, which the 900 s `validUntil` window plus the bundler's 60 s `validUntil` rejection already bound. Some bundler tracers treat TIMESTAMP as a *warning* in paymaster frames or only flag it when it guards a revert on the simulated path — implementation-defined. **Only the live test can say what Rundler v0.10.1 / Alto actually do with this trace.**

**What must NOT be done.** Do not remove the expiry/entitlement/quota checks to pass simulation. That would break Invariants I (quota), II (budget), V (transferred entitlements), VII (paused/expired policies) — the checks *are* the product. The compliant redesign, if the live test rejects TIMESTAMP, is narrow: keep the checks, but (a) rely on `validUntil` clamping for policy/auth expiry (already done — `_packValidationData` clamps to both), and (b) accept that daily/window buckets and stream accrual cannot be expressed in `validUntil` and must remain timestamp reads under a staked paymaster in unsafe mode. Note a gap found in passing: **token expiry is NOT reflected in `validUntil`** (only policy and auth expiry are clamped) — an expired entitlement is enforced only by the in-code TIMESTAMP check, so removing that check would leave no backstop. If any TIMESTAMP removal is ever attempted, token expiry must first be added to the `validUntil` clamp.

### 4.2 Finding F2 — non-associated storage reads require a staked paymaster (HIGH if unstaked)

**Evidence.** Table §3, rows V2–V5, V8–V15, V17. The clearest cases: `_policies[policyId]` (V3), `_policySpent[policyId]` (V13), `_dailySpent[policyId][user][day]` (V10 — triple-nested, time-bucketed), defender global spend-rate buckets (V14), stream structs keyed by `streamId` (V8). None matches `keccak(sender ‖ x) + n`.

**Consequence.** With the tutorial's `MIN_STAKE_VALUE=0` / `MIN_UNSTAKE_DELAY=0`, a safe-mode Rundler **must** reject GasPass UserOps with a stake error (`needsStake: {paymaster: …}`, `minimumStake`, `minimumUnstakeDelay` per Alchemy's bundler error docs). With the defaults restored (min stake **1 ETH**, min unstake delay **1 day** per Rundler v0.10.0), the paymaster must be staked via `addStake(86400)` with ≥1 PHRS before its UserOps are accepted. **Stake is a deployment prerequisite, not an optimisation** — and on a faucet-limited testnet (B16 unverified; third-party reports ~0.2 PHRS/24 h) accumulating 1 PHRS of stake is itself a multi-day funding task. Verify the faucet before promising a date.

**Note on attribution.** The *registry/defender/stream/reservation/NFT* contracts are not ERC-7562 "entities" (only account, factory, paymaster, aggregator are). Their storage reads are attributed to the **paymaster entity**, which performs the calls. Staking the paymaster — not each dependency — is the requirement.

### 4.3 Finding F3 — `tx.gasprice` in the advisory path (LOW, latent)

`GasPassPaymaster.sol:777–779` (`evaluateSponsorship`): `if (tx.gasprice > 0)` prices the worst-case cost. `evaluateSponsorship` is an **advisory view** called off-chain by the SDK/dashboard; the EntryPoint never calls it during validation, so it is **not** a current ERC-7562 violation. It is recorded because (a) `GASPRICE` is a banned validation opcode, so this function must never be wired into `validatePaymasterUserOp`, and (b) in a static `eth_call` `tx.gasprice` is usually 0, which silently skips the cost checks — the function documents this itself. No action required beyond not moving it.

### 4.4 Finding F4 — time-bucketed storage amplifies the simulation gap (MEDIUM)

Daily spend (`block.timestamp / 1 days`) and window tx counts (`block.timestamp / windowSeconds`) read *different slots* as time passes. A UserOp simulated at 23:59:59 and included at 00:00:01 reads a fresh daily bucket — validation passes on both sides, but against different quota. This is the same accepted validation-vs-inclusion race (bounded by one `maxSpendPerTx`), not a new violation — but it is a second, independent reason (besides TIMESTAMP) why the design's time-dependence and ERC-7562's determinism requirement are in tension, and why the race bound in the docs must be honoured when setting caps.

### 4.5 No forbidden/unsafe behaviour found in these areas

- No state writes during validation; no `SELFDESTRUCT`/`CREATE`/`INVALID`; no `ORIGIN` (the paymaster never branches on `tx.origin` — contrast with designs that gate on it, which safe mode rejects); no `BALANCE`/`SELFBALANCE` in validation; no unbounded loops over storage in validation (the allowlist loop is over `callData`-bounded arrays, ~5–10k gas per extra batch call per `docs/GAS_REPORT.md`).
- `postOp` reverting on a cancelled stream (R-1) is execution-phase behaviour and is **not** an ERC-7562 issue; it is the documented fail-loud settlement semantic.

---

## 5. Stake and reputation requirements (what the live deployment needs)

| Item | Requirement | Source |
|---|---|---|
| Paymaster stake (min value) | ≥ **1 ETH-equivalent in PHRS** (Rundler default `MIN_STAKE_VALUE` = 1 ETH) | Rundler CLI defaults |
| Paymaster unstake delay | ≥ **1 day (86,400 s)** (Rundler v0.10.0 default; was shorter before) | Rundler v0.10.0 release notes (#1215) |
| How to stake | `GasPassPaymaster.addStake(86400)` with `msg.value` ≥ 1 PHRS (testnet PHRS) — stakes into the EntryPoint, not the paymaster | `contracts/GasPassPaymaster.sol` funding section; EntryPoint `addStake` |
| How to verify | `EntryPoint.getDepositInfo(paymaster)` → `(deposit, staked, stake, unstakeDelaySec, withdrawTime)` — **note:** the project's local `IEntryPointV07.sol` does *not* declare `getDepositInfo`; use viem's `entryPoint07Abi` or extend the interface before the live test (see `ENTRYPOINT_INTEGRATION_READINESS.md` §5) | Canonical EntryPoint v0.7 ABI |
| Reputation ramp | New entity: expect throttling on first runs; submit a low rate of UserOps first and confirm inclusion before scaling | ERC-7562 reputation rules; Rundler pool defaults |
| What staking does NOT fix | TIMESTAMP opcode ban (F1) — opcode bans have no staking exception | ERC-7562 R-OP |
| Test-config warning | `MIN_STAKE_VALUE=0` / `MIN_UNSTAKE_DELAY=0` in the Jovay tutorial compose **disables** this gate. It is acceptable for a first private-mempool smoke test only. Any UserOp accepted under it proves nothing about safe-mode compliance. | Jovay tutorial production note |

---

## 6. Can the chosen bundler simulate the validation path?

| Bundler | Safe mode | Unsafe / private-mempool mode |
|---|---|---|
| **Rundler v0.10.1** | **PREDICTED REJECT** (TIMESTAMP, F1) and **REJECT unless staked** (F2). Both must be resolved; staking resolves only F2. The live test is the only way to learn whether Rundler's tracer flags TIMESTAMP in the paymaster frame and in called frames. | ✅ **Can simulate** — with `ENABLE_UNSAFE_FALLBACK=true`, Rundler falls back to unsafe simulation when the tracer is unavailable/fails. The validation path executes fully; the bundler simply does not police it. |
| **Alto** | **PREDICTED REJECT** on the same two grounds (same tracer-based safe mode). | ✅ **Can simulate** — `--safe-mode false` skips the ERC-7562 checks; Alto still validates signature, nonce, prefund and gas. |

**Simulation is therefore not the blocker in the mode actually available on Atlantic today (unsafe/private-mempool).** It becomes the blocker the day safe mode is attempted — which is why F1/F2 are recorded here as deployment-gating findings for safe mode, not as reasons to stop the unsafe-mode integration test.

---

## 7. What the live test must check (Phase 2 — not run here)

1. Stake the paymaster (≥1 PHRS, 1-day delay) and record `getDepositInfo` before/after.
2. Run Rundler in **safe mode** against a JS-tracer endpoint (if one is found — see `DEBUG_RPC_REQUIREMENTS.md` §6) and submit a GasPass UserOp. Record the exact rejection, if any: TIMESTAMP opcode violation (which frame? paymaster or registry?), `needsStake`, or acceptance.
3. Repeat with the reservation layer enabled and disabled (validation 186,038 vs 158,270 gas base-only; the extra `reservedForExcluding` read is one more external-storage access to be traced).
4. Submit an op whose policy/auth expiry is < 60 s away — expect clean rejection on `validUntil`, not a tracer error.
5. Submit an op with a heavy account (account validation + 300k pm floor approaching 500k total) — record whether the bundler's verification-gas cap binds.
6. Only after safe-mode results are in, decide: (a) accept unsafe mode for the demo, (b) pursue the narrow `validUntil`-only redesign for expiry checks, or (c) accept that safe mode is unreachable on Atlantic and document the private-mempool operating model.

**Do not remove security checks to satisfy bundler simulation.** If step 2 rejects on TIMESTAMP, the decision is a design decision for the coordinator (unsafe mode vs redesign), not a licence to delete Invariants I/II/V/VII.

---

## 8. Sources

- `contracts/GasPassPaymaster.sol`, `GasPassRegistry.sol`, `SelfDefendingController.sol`, `GasStreamController.sol`, `SponsorshipReservation.sol`, `GasPassNFT.sol`, `SponsorshipPolicy.sol` (read in full for the validation path; line numbers cited from the 2026-12-07 tree).
- ERC-7562 specification summary (`docs.erc4337.io/core-standards/erc-7562.html`); Eco "What Is ERC-7562?"; Orca "Account Abstraction Internals" (banned-opcode table incl. stake-conditional `BALANCE`/`SELFBALANCE`; associated-storage `keccak(address‖x)+n` form; 500,000 verification-gas guidance).
- Rundler issue #480 (associated-storage grey area for nested mappings); Alchemy bundler RPC errors doc (`needsStake` / `minimumStake` / `minimumUnstakeDelay` fields).
- Rundler v0.10.0 release notes (#1215: default `min_unstake_delay` → 1 day); Rundler CLI defaults (`MIN_STAKE_VALUE` 1 ETH).
- Pimlico Alto self-host guide (safe mode = JS-tracer ERC-7562 enforcement; `--safe-mode false` skips it).
- `docs/GAS_REPORT.md` (measured validation/postOp gas), `docs/ARCHITECTURE.md` §2/§4 (invariants, wall-clock design, assumption A5).
