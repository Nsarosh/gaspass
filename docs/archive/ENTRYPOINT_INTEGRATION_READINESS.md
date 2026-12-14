# EntryPoint Integration Readiness — GasPass on Atlantic (Phase 8.1, Sergeant 3)

**Date:** 2026-12-07 · **Scope:** audit + static verification + read-only RPC verification. No deployment, no transactions, no private keys, no code changes.
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689). Mainnet strictly prohibited.
**Blocker addressed:** B8 (no live EntryPoint round-trip yet).
**Method:** full read of `contracts/IEntryPointV07.sol` and the paymaster's EntryPoint usage; selector-presence check of the canonical v0.7 functions against the **live** EntryPoint bytecode (read-only `eth_getCode`); cross-check of the local interfaces against the canonical `@account-abstraction/contracts@0.7.0` artifacts in `sdk/node_modules` and viem's `entryPoint07Abi`; read of `sdk/src/userOp.ts`, `sdk/src/bundler.ts`, `sdk/src/config.ts`; local `forge build` + full `forge test`.

---

## 1. Verdict (one paragraph)

**The on-chain interface side is READY for an isolated testnet round-trip; the round-trip itself is NOT done and cannot be claimed.** The live EntryPoint is verified v0.7.0 (16,035 B; 11 of 11 checked canonical selectors present in its bytecode), the project's local `IEntryPointV07.sol` is a correct subset of the canonical interface with correct v0.7 packing documentation, the SDK builds spec-correct v0.7 UserOps, and the paymaster's validation/postOp gas profile fits the measured floors. Two things block the attempt, not the design: **(a)** a P0 SDK bug — gas-estimation placeholders and fallbacks (100,000 / 50,000) are below the paymaster's enforced floors (300,000 / 500,000), so the first live estimate would fail before any UserOp is built; **(b)** no deployment exists yet (B2/B3/B10) and no bundler runs (B4/B5), so there is no account, no funded paymaster, and no transport to carry the UserOp. Fix (a), close the deployment gaps, then run the procedure in §7.

---

## 2. Live EntryPoint verification (read-only, 2026-12-07)

### 2.1 Code presence

| Check | Result |
|---|---|
| `eth_getCode` EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, `latest` | **16,035 bytes** ✅ (re-confirms Phase 8 audit C3) |
| `eth_getCode` SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`, `latest` | **451 bytes** ✅ (re-confirms C4) |
| `eth_getLogs` `UserOperationEvent`, last 500 blocks (correct topic `0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f`) | **0 events** — EntryPoint deployed but idle recently |

### 2.2 Selector-presence check (canonical v0.7 functions in live bytecode)

Selectors computed with `cast sig` from the canonical signatures and searched in the live runtime bytecode fetched via `eth_getCode`:

| Function (canonical v0.7) | Selector | Present in live bytecode |
|---|---|---|
| `handleOps(PackedUserOperation[],address)` | `0x765e827f` | ✅ True |
| `getNonce(address,uint192)` | `0x35567e1a` | ✅ True |
| `getUserOpHash(PackedUserOperation)` | `0x22cdde4c` | ✅ True |
| `getSenderAddress(bytes)` | `0x9b249f69` | ✅ True |
| `depositTo(address)` | `0xb760faf9` | ✅ True |
| `balanceOf(address)` | `0x70a08231` | ✅ True |
| `getDepositInfo(address)` | `0x5287ce12` | ✅ True |
| `addStake(uint32)` | `0x0396cb60` | ✅ True |
| `unlockStake()` | `0xbb9fe6bf` | ✅ True |
| `withdrawStake(address)` | `0xc23a5cea` | ✅ True |
| `withdrawTo(address,uint256)` | `0x205c2878` | ✅ True |
| `simulateValidation(PackedUserOperation)` | `0xc3bce009` | ❌ **False — correctly absent** (see §2.3) |
| `simulateHandleOp(PackedUserOperation,address,bytes)` | `0x97b2dcb9` | ❌ **False — correctly absent** (see §2.3) |

### 2.3 Why `simulateValidation` / `simulateHandleOp` are correctly absent

In canonical ERC-4337 v0.7, `simulateValidation` and `simulateHandleOp` are **not** EntryPoint functions. Verified against the canonical artifacts in `sdk/node_modules/@account-abstraction/contracts/artifacts/`:

- `EntryPoint.json` function list: `addStake`, `balanceOf`, `delegateAndRevert`, `depositTo`, `deposits`, `getDepositInfo`, `getNonce`, `getSenderAddress`, `getUserOpHash`, `handleAggregatedOps`, `handleOps`, `incrementNonce`, `innerHandleOp`, `nonceSequenceNumber`, `supportsInterface`, `unlockStake`, `withdrawStake`, `withdrawTo` — **no `simulateValidation`, no `simulateHandleOp`**.
- `EntryPointSimulations.json` function list: the same, **plus `simulateValidation` and `simulateHandleOp`**.

The simulation entry points live in the separate **`EntryPointSimulations`** contract, which bundlers deploy/use alongside the EntryPoint. Their absence from the live EntryPoint is therefore **expected, not a discrepancy** — but it creates an open item: **no `EntryPointSimulations` deployment on Atlantic is known** (no address in Pharos docs, no address in the repo). Rundler and Alto each handle simulation with their own contracts/logic (Alto deploys its own simulation contracts on first run against a chain); **which path the chosen bundler takes on Atlantic, and whether it needs a simulations contract deployed first, must be confirmed in the Phase 2 live test.** The project's local `IEntryPointV07.sol` correctly does not declare them (the paymaster never calls them).

### 2.4 Local interface vs canonical interface

`contracts/IEntryPointV07.sol` declares:

- `IPaymasterV07`: `validatePaymasterUserOp(PackedUserOperation,bytes32,uint256)` and `postOp(PostOpMode,bytes,uint256,uint256)` — matches canonical v0.7 (the paymaster's `validatePaymasterUserOp` is `view` in the implementation, stricter than the interface — compiler-enforced no-write, good for ERC-7562 R-WRITE).
- `IEntryPointV07`: `depositTo`, `balanceOf`, `withdrawTo`, `addStake`, `unlockStake`, `withdrawStake` — **a correct subset** of the canonical `IEntryPoint`. The file header documents the design decision (no eth-infinitism dependency) and the packing rules; the packing documentation was verified correct against the canonical struct (see §4).

**Gaps in the local interface (ops-relevant, not paymaster-blocking):**

| Missing function | Why it matters | Where it is needed |
|---|---|---|
| `getDepositInfo(address)` → `(deposit, staked, stake, unstakeDelaySec, withdrawTime)` | The **only** way to verify the paymaster's stake/unstake-delay on-chain (required for the ERC-7562 stake gate, `ERC7562_COMPATIBILITY_REPORT.md` §5) | Ops / live-test verification. The SDK currently uses viem's `entryPoint07Abi` for `getNonce`; the same ABI covers `getDepositInfo` — no new dependency, but the local interface should be extended (or the ops runbook should call it via viem) before the live test |
| `getNonce(address,uint192)` | SDK needs it (uses viem's ABI — fine) | SDK (already covered via viem) |
| `handleOps` / `handleAggregatedOps` | Only a direct-`handleOps` diagnostic caller needs it; the SDK deliberately has no such path | Diagnostic only — do not add it to the delivery path |
| `getUserOpHash`, `getSenderAddress`, `deposits` | Verification/diagnostics | Diagnostics |

**No interface error was found.** The local definitions that exist match the canonical ones (names, argument types, mutability). The EntryPoint address is a constructor argument, never hard-coded in the paymaster — a different EntryPoint requires an explicit re-deployment and re-audit.

---

## 3. SenderCreator compatibility

| Item | Status |
|---|---|
| Live code | 451 B at `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` ✅; referenced in the EntryPoint bytecode (Phase 8 audit C3) |
| Canonical interface (v0.7) | `createSender(bytes initCode) returns (address)` — deterministic CREATE2 deployment of the account; `initCode` = factory address ++ factory call data |
| Project usage | The SDK accepts user-supplied `initCode` (`config.initCode`: factory ++ factoryData) and **drops it once the account is deployed** (`userOp.ts`: re-sending `initCode` would revert AA10 "sender already constructed") — correct |
| **Gap: no account factory ships with the project** | The repo ships no smart-account factory. The anvil-local example (`sdk/examples/local-deploy.ts`) deploys `SimpleAccountFactory` from `@account-abstraction/contracts@0.7.0` against a local node only. For Atlantic, a factory (SimpleAccountFactory or equivalent) must be **deployed on Atlantic and its address recorded** before any counterfactual account can be created via SenderCreator. Until then, only an already-deployed account can be used. |
| EIP-7702 accounts | **UNVERIFIED on Pharos** — no docs statement, no live proof. Do not plan an EIP-7702 account path (and set Alto's `--eip-7702-support false` if Alto is used) until proven |

---

## 4. UserOperation v0.7 packing — verified

### 4.1 Packed struct (on-chain)

Verified against the canonical `PackedUserOperation` and the paymaster's `_parseUserOp` (`GasPassPaymaster.sol`, `PAYMASTER_AND_DATA_LENGTH = 84`):

| Field | Encoding | Verified |
|---|---|---|
| `accountGasLimits` (bytes32) | HIGH 128 bits = `verificationGasLimit`, LOW 128 bits = `callGasLimit` | ✅ Paymaster unpacks low-128 as call, high-128 as verification; SDK `packUserOperation` packs `(verificationGasLimit << 128) \| callGasLimit` — consistent |
| `gasFees` (bytes32) | HIGH 128 bits = `maxPriorityFeePerGas`, LOW 128 bits = `maxFeePerGas` | ✅ Paymaster unpacks low-128 as `maxFeePerGas`; SDK packs `(maxPriorityFeePerGas << 128) \| maxFeePerGas` — consistent |
| `paymasterAndData` (bytes) | `[0:20]` paymaster address, `[20:36]` `pmVerificationGasLimit` (uint128), `[36:52]` `pmPostOpGasLimit` (uint128), `[52:]` `paymasterData` | ✅ SDK `encodePaymasterAndData` produces exactly this 84-byte layout; paymaster `_parseUserOp` enforces exact length 84 and the named paymaster; `paymasterData` = `abi.encode(bytes32 policyId)` on both sides |
| `validationData` (uint256) | bits `[0:160)` aggregator (0 = none), `[160:208)` `validUntil` (uint48), `[208:256)` `validAfter` (uint48) | ✅ Paymaster `_packValidationData` packs `uint48(validUntil) << 160`, `validAfter` = 0, aggregator = 0; `validUntil` clamped to policy expiry, auth expiry, and `now + validityWindow` (900 s default) |
| `initCode` | `factory ++ factoryData`, empty for deployed accounts | ✅ SDK `packUserOperation` / `splitInitCode` consistent |

### 4.2 JSON-RPC form (bundler-facing)

`sdk/src/bundler.ts` `BundlerUserOperation` carries the v0.7 split fields — `factory` / `factoryData` (not `initCode`), `callGasLimit`, `verificationGasLimit`, `preVerificationGas`, `maxFeePerGas`, `maxPriorityFeePerGas`, `paymaster`, `paymasterVerificationGasLimit`, `paymasterPostOpGasLimit`, `paymasterData`, `signature` — matching the ERC-4337 v0.7 bundler JSON-RPC schema. ✅

### 4.3 UserOp hash and signing

- Hash via viem `getUserOperationHash` with `entryPointVersion: '0.7'`, chain ID 688689, canonical EntryPoint — correct inputs. ✅
- Signing default: raw `userOpHash` (no EIP-191 prefix), matching SimpleAccount-style ECDSA `validateUserOp`; override via `config.signUserOp` for other schemes. ✅
- Hash-mismatch guard: `executeSponsoredCall` refuses to wait on a receipt if the bundler returns a different hash than the SDK computed. ✅
- Account execution shape: SDK builds only SimpleAccount `execute(address,uint256,bytes)` (`0xb61d27f6`); the paymaster accepts only `execute` / `executeBatch` (`0x47e1da2a`) and rejects anything else, including value-only calls with empty inner calldata. ✅ Consistent on both sides.

---

## 5. Validation and postOp gas requirements

Measured locally (`docs/GAS_REPORT.md`, Methods A+B agree within ~3–6%; cold-path, conservative):

| Function | Path | Measured gas | Floor / cap |
|---|---|---|---|
| `validatePaymasterUserOp` | base-only | 155,790 | `VALIDATION_GAS_FLOOR` 300,000 (1.93×) |
| `validatePaymasterUserOp` | linked stream | 188,251 | 300,000 (1.59×) |
| `validatePaymasterUserOp` | worst: entitlement + stream + 2-call batch | 213,796 | 300,000 (1.40×) |
| `validatePaymasterUserOp` | with reservation layer, base-only | 186,038 | 300,000 (1.61×) |
| `validatePaymasterUserOp` | with reservation layer, with-stream | 218,488 | 300,000 (1.37×) |
| `postOp` | base-only, `opSucceeded` | 361,505 | `POST_OP_GAS_FLOOR` 500,000 (1.38×) |
| `postOp` | worst: entitlement + stream split + defender | 427,431 | 500,000 (1.17× — thinnest margin) |
| `postOp` | with reservation layer, base-only | 436,706 | 500,000 (1.15×) |

Rules that follow:

1. **Floors are enforced at validation** (`PmVerificationGasTooLow` / `PmPostOpGasTooLow`): an op declaring `pmVerificationGasLimit < 300,000` or `pmPostOpGasLimit < 500,000` is rejected at validation rather than failing at inclusion (AA33) or settlement (out-of-gas `postOp`, spend unrecorded). ✅
2. **Worst-case cost priced at validation** is `max(maxCost, (call + verification + preVerification + pmVerification + pmPostOp) × maxFeePerGas)` — a conservative superset of the doc formula, covering the paymaster's own gas. At 1 gwei, the default op's worst case is (100k call + 100k verification + 20k preVerification + 300k pmVerification + 500k pmPostOp) × 1 gwei = **1,020,000 gwei (0.00102 PHRS)**. ✅
3. **The postOp floor is the binding constraint.** Worst measured `postOp` (436,706 with reservation) leaves 15% headroom. Any future code growth in `postOp` must re-measure and raise the floor together (the gas-profile tests fail loudly if a change pushes `postOp` past 500k). Re-measure on Atlantic: Pharos's charge-by-`gas_limit` semantics do not change *amounts* (EVM-determined), but the bundler's reimbursement behaviour is unverified live.
4. **Total verification gas vs bundler cap:** the UserOp's `verificationGasLimit` must cover account validation **plus** the 300,000 pm floor. ERC-4337 guidance is that bundlers reject `verificationGasLimit` > 500,000 — a heavy account could breach that. Check per account implementation in the live test.
5. **`postOp` must never silently under-record:** the Finding-1 reserve prices `postOpGasReserve × actualUserOpFeePerGas` into the settled cost (`streamPortion + basePortion == actualGasCost + postOpGasReserveCost` by construction). The EntryPoint's `actualGasCost` passed *into* `postOp` is measured before `postOp` runs; the `UserOperationEvent.actualGasCost` emitted *after* includes it — the live test must reconcile the two (see §7 step 9).

---

## 6. Deposit and stake assumptions — verified as far as possible without a deployment

| Assumption | Status |
|---|---|
| Standard ERC-4337 deposit model (paymaster funds via `EntryPoint.depositTo`; EntryPoint charges the deposit) | **Assumed, not proven live.** No deposit has ever been made on Atlantic by this project. The model is standard v0.7 and the live EntryPoint exposes `depositTo`/`balanceOf`/`withdrawTo` (selectors present, §2.2). First deposit is a Phase 2 step. |
| `sponsorBudget` (accounting cap) ≤ EntryPoint deposit (physical backstop) | **Ops rule, not code.** The paymaster cannot enforce it; the deploy runbook must reconcile the two before sponsoring (ARCHITECTURE.md §3.4). If the deposit is lower than the budget, the EntryPoint itself rejects UserOps for insufficient funds — fail-safe, not a failure. |
| Paymaster stake for ERC-7562 (≥1 PHRS-equivalent, ≥1-day unstake delay, Rundler defaults) | **Required for safe mode** (see `ERC7562_COMPATIBILITY_REPORT.md` §5). `GasPassPaymaster.addStake(uint32)` exists; `unlockStake` / `withdrawStake` exist. No stake exists today. |
| Stake verification | Needs `getDepositInfo` — **missing from local `IEntryPointV07.sol`** (§2.4). Use viem's `entryPoint07Abi` or extend the interface before the live test. |
| Deposit/withdraw flows in the paymaster | `depositToEntryPoint`, `withdrawFromEntryPoint`, `addStake`, `unlockStake`, `withdrawStake`, `withdrawNative`, `getDeposit` — all present, owner-only, `nonReentrant` where they move funds. ✅ |
| Bundler reimbursement | **UNVERIFIED live.** Standard model: bundler fronts bundle gas, EntryPoint reimburses from paymaster/account deposits. On Pharos the paymaster is charged by `gas_limit`, so the first live bundle must measure paymaster charge vs bundler reimbursement (see §7 step 8). |
| Direct PHRS held by the paymaster contract | Not charged by the EntryPoint — must be forwarded via `depositToEntryPoint`. The paymaster documents this; `receive()` accepts native PHRS. ✅ |

### 6.1 ⚠️ P0 SDK finding — estimation placeholders below the paymaster floors (blocks the first live UserOp)

| Location | Current value | Required value |
|---|---|---|
| `sdk/src/userOp.ts` — estimation-request substitution | `paymasterVerificationGasLimit = 100,000`, `paymasterPostOpGasLimit = 50,000` when the op has 0n ("unset") markers | **≥ 300,000 / ≥ 500,000** (the paymaster floors) |
| `sdk/src/userOp.ts` — final fallbacks if estimation returns nothing | `100,000` / `50,000` | **≥ 300,000 / ≥ 500,000** |
| `sdk/src/config.ts:109–112,158–161` — documented defaults | "fallback 100_000" / "fallback 50_000" | Update docs to the floors |

**Why it blocks:** `eth_estimateUserOperationGas` simulates validation against the declared pm limits. Validation alone needs 155,790–218,488 gas, so a simulation capped at 100,000 pm-verification gas cannot complete — the estimate fails (AA33-style out-of-gas in simulation) before any UserOp is built. And if estimation returned nothing, the 100k/50k fallbacks would be submitted and rejected at validation with `PmVerificationGasTooLow` / `PmPostOpGasTooLow` (the SDK's own error decoder knows these codes — `sdk/src/errors.ts` — but nothing in the build path enforces the floors client-side). **Fix required before the first live round-trip. No SDK code was changed in this phase; this is reported as a finding for the coordinator.** The fix is mechanical (raise four constants + docs) and must be covered by a test that builds an op without explicit pm limits and asserts the submitted/estimated limits are ≥ the floors.

---

## 7. Isolated testnet round-trip procedure (Phase 2 — NOT executed here)

**Prohibitions:** do NOT call `handleOps` directly as a substitute for a genuine bundler workflow (a direct call proves the on-chain path only, never the bundler transport); do NOT claim live ERC-4337 compatibility without a successful round-trip through the bundler; no mainnet, no private keys in chat, no prize/claim keys anywhere in this flow.

**Preconditions (all outside this phase):** B6/B7 minimal probes pass (PUSH0 contract deploys + executes; minimal ERC-1155 mints/transfers/burns); deployment scripts exist (B10); deployer wallet + PHRS funding exist (B2/B3); SDK placeholder fix (§6.1) is in; Rundler runs in unsafe/private-mempool mode against a Debug-API endpoint (B4/B5 per `ATLANTIC_BUNDLER_FEASIBILITY.md`).

| Step | Action | Pass criterion |
|---|---|---|
| 1 | Deploy GasPassRegistry, GasPassNFT, GasStreamController, SelfDefendingController, SponsorshipReservation, GasPassPaymaster (EntryPoint = canonical address, `validityWindow` = 900) in the reviewed deploy order; record addresses | All deployments succeed; `eth_getCode` non-empty at each address; paymaster `entryPoint` reads back the canonical address |
| 2 | Create + activate a policy with tight test caps (`maxGasPerTx` admitting the estimated limits, `maxSpendPerTx` small, single allowed target/selector); authorize the test user; wire the NFT if the policy requires an entitlement | `isPolicyActive` true; `isAuthorized` true for the test user |
| 3 | Fund the paymaster: `depositToEntryPoint` (test amount, e.g. enough for ~10 worst-case ops at 0.00102 PHRS ≈ 0.011 PHRS + margin); record `getDeposit` before/after | Deposit increases by the funded amount; `isLive()` true |
| 4 | Stake the paymaster: `addStake(86400)` with ≥1 PHRS (testnet); verify via `getDepositInfo` | `staked == true`, `stake ≥ 1 PHRS`, `unstakeDelaySec == 86400` |
| 5 | Deploy a smart-account factory on Atlantic (e.g. SimpleAccountFactory from `@account-abstraction/contracts@0.7.0`); deploy the test account via SenderCreator (counterfactual `initCode` path) | Account address holds code; `getNonce(account, 0)` returns 0 |
| 6 | Start Rundler (unsafe/private-mempool mode); smoke-test `eth_supportedEntryPoints` → canonical EntryPoint, `eth_chainId` → `0xa8231` | Both return the expected values |
| 7 | Build the UserOp via the SDK (fixed placeholders, §6.1); call `eth_estimateUserOperationGas` | Returns estimates with pm limits ≥ 300k/500k; no simulation revert |
| 8 | Submit via `eth_sendUserOperation`; poll `eth_getUserOperationReceipt` (timeout 120 s) | Receipt `success == true`; `userOpHash` matches the SDK-computed hash |
| 9 | Reconcile: `UserOperationEvent.actualGasCost` (from receipt logs) vs `SpendSettled` event (`actualGasCost + postOpGasReserveCost == streamPortion + basePortion`); registry `getUserSpent` / `getPolicySpent` increments; paymaster deposit delta | All three agree; settled cost ≤ worst-case cost admitted at validation (invariant `invariant_settledSpendWithinWorstCasePerOp`) |
| 10 | Negative test: submit the same op shape with `pmVerificationGasLimit = 100,000` (below floor) | Rejected at validation with `PmVerificationGasTooLow` (bundler error decodes to it) — proves the floor is live |
| 11 | Negative test: submit an op whose `callGasLimit + verificationGasLimit + preVerificationGas > maxGasPerTx` | Rejected with `GasBoundExceeded` — proves the Pharos-critical bound is live |
| 12 | Measure and record: per-tx gas limit boundary (stepped bundle gas), paymaster charge vs bundler reimbursement on the successful bundle and on a reverting UserOp (`opReverted` still settles — Invariant VIII), inclusion latency P50/P95 | Numbers recorded; `transaction_gas_limit` filled from measurement; `validUntil` window confirmed adequate |

**What each outcome proves:** steps 1–6 prove the deployment + transport; step 8 proves the round-trip; step 9 proves settlement accounting; steps 10–11 prove the guards are live rather than decorative; step 12 closes the open measurements (B17, charge-vs-reimbursement, latency). **None of it is claimed until it runs.**

---

## 8. Local test evidence (this phase)

- `forge build` — exit 0 (only `forge-lint` warnings about `block.timestamp` reuse across `vm.warp` in tests; no errors).
- `forge test` (full suite, Foundry 1.10.1, 2026-12-07) — **434 passed, 0 failed, 2 skipped, 23 suites, 256.09 s.** (Phase 7.2 reported 397/397; the suite has grown since — 436 tests total now. Local result only; it proves nothing about Atlantic.)
- Selector-presence check (§2.2) and canonical-ABI cross-check (§2.3) — executed live against the Atlantic RPC in this phase, read-only.

---

## 9. Sources

- Live probes 2026-12-07 (this phase): `eth_getCode` (EntryPoint 16,035 B; SenderCreator 451 B), `eth_getLogs` (0 `UserOperationEvent` in 500 blocks), selector-presence check via `cast sig` + bytecode search.
- Canonical ABIs: `sdk/node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json` (no simulation functions) and `EntryPointSimulations.json` (adds `simulateValidation`, `simulateHandleOp`); viem `entryPoint07Abi` (`sdk/src/userOp.ts` usage).
- `contracts/IEntryPointV07.sol`, `contracts/GasPassPaymaster.sol` (validation, `postOp`, floors, funding), `sdk/src/userOp.ts`, `sdk/src/bundler.ts`, `sdk/src/config.ts`, `sdk/src/errors.ts`.
- `docs/GAS_REPORT.md` (measured gas), `docs/BUNDLER.md` (§5–§6), `docs/ARCHITECTURE.md` (§2, §4 invariants), `PHASE_8_READINESS_AUDIT.md` (C1–C6), `PHASE_7_2_REMEDIATION_REPORT.md`.
