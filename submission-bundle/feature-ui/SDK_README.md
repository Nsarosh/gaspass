# `gaspass-sdk`

[![npm version](https://img.shields.io/npm/v/gaspass-sdk)](https://www.npmjs.com/package/gaspass-sdk)
[![License: MIT](https://img.shields.io/npm/l/gaspass-sdk)](../../sdk/LICENSE)
[![Node >=20.19](https://img.shields.io/node/v/gaspass-sdk)](../../sdk/package.json)

TypeScript SDK for **GasPass** — native (type `0x53`) and ERC-4337 gas
sponsorship on Pharos Atlantic Testnet (chain ID **688689**). The SDK is
the client side of the contracts in `../../contracts/` (native sponsor,
registry, paymaster, stream controller, NFT entitlement,
self-defending controller, reservation, trust registry) against the
canonical EntryPoint v0.7.0.

**Native rail:** `diagnoseNativeSponsorship` + `fetchNativeDoctorReads`
(read-only "will this sponsored call work, and if not, which exact knob
is wrong?" — locked balance, registry cap, budget, allowlist,
`checkPayment` preview; missing reads stay `unknown`) and
`verifyNativeSponsoredTx` (pure offline re-verification that the sender
paid exactly 0 wei; a status-0 boundary tx can still verify), plus the
`gaspass-sdk doctor` CLI subcommand (exit 0 ready / 2 blocked /
3 unknown / 1 usage, `--json` for CI). See
[`NATIVE_DOCTOR.md`](../../sdk/NATIVE_DOCTOR.md). Shipped in npm
`gaspass-sdk` v0.1.36.

> **Status (2026-12-16):** published on npm as
> [`gaspass-sdk`](https://www.npmjs.com/package/gaspass-sdk)
> (published latest v0.1.36, published 2026-12-16)
> (`npm install gaspass-sdk`; preflight CLI via
> `npx gaspass-sdk`). 0.1.27 closes init/execute typo guards (unknown config/call keys refuse instead of silently defaulting) and URL credential redaction in validation errors. 0.1.26 closes zero-policyId refusal on activation/registration paths and the simulatePolicy typo-key guard. 0.1.25 closes standalone reservation/stream write chain identity: live eth_chainId verified on both clients, code required at unit addresses, coherent unit bindings and post-mining re-checks; caller-supplied chain identity refused. 0.1.24 closes reservation/stream-checkpoint read/write integrity. 0.1.23 closes decision-input integrity: typo'd optional keys in forecast/optimizer/sponsor-risk inputs refuse instead of silently flattering runway, recommendations or risk; above-uint256 evidence amounts refuse; a balance above the stated initial budget leaves utilization/alerts unknown (never clamped 0% healthy); contradictory risk evidence is disclosed while staying critical; format renderers refuse tampered objects. 0.1.22 closes inspection read integrity: a paused stream contributes 0 spendable quota (mirroring on-chain `_availableQuota`), struct/scalar reads are shape- and identity-checked, and contradictory read pairs (active-but-expired, cancelled-but-funded, live-but-paused, foreign adapter paymasterData) are refused as unknown. 0.1.21 closes activation read integrity. 0.1.20 closes mined-receipt integrity: every SDK write path (activate, reservation writes, stream checkpoint, activation steps + funding transfer) refuses a garbage/pending/missing-status, foreign-hash, foreign-target or contract-creation receipt and a malformed wallet-write hash, instead of counting any non-'reverted' receipt as landed. 0.1.19 closes settlement/inclusion record integrity: removed/foreign/pending/non-reconciling `SpendSettled` logs and mismatched-hash inclusion logs are refused, never reported as settled/included, and a settlement attaches only for the configured paymaster + op sender. 0.1.18 closes agent-grant record integrity: budget/revoke/expiry/audit helpers re-validate the grant (EIP-712 digest recomputed; tampered records refused), negative policy caps are malformed evidence (never unlimited), bounds from a mismatched policy are refused, and a paused/expired/out-of-allowlist policy zeroes the effective next-operation ceiling with a warning. 0.1.17 closes quota-cap guard integrity: contradictory live/committed figures assess as `unknown` (never `safe`), re-setting the current cap is a `no-change` verdict, and unknown keys / non-boolean attestation / above-uint256 figures throw. 0.1.16 closes ERC-7677/zero-policy integrity: a zero policyId is refused (pinned, resolved, capability context, client config, `encodePaymasterData`), paymaster gas limits must be bigint fitting uint128, odd-length callData and oversized nonce/chainId are invalid params, sponsor icons must be image data URIs, `authorize` must return a boolean, and unknown handler config keys are rejected. 0.1.15 fixes preflight CLI number parsing: a decimal comma (`--quota-pros 0,02`) was silently read as 2 PROS — thousands separators must now be correctly grouped (`150,000`), `--flag=value` is accepted, and the shipped bin is pinned to the tested TS source by a drift-check test. 0.1.14 adds the package-named `gaspass-sdk` bin so bare `npx gaspass-sdk` resolves explicitly (the previously documented preflight npx name refers to a package that does not exist on npm — registry 404; `gaspass-preflight` remains as an installed alias). 0.1.13 classifies EIP-5792 6xx status as `partial` (terminal, never plain failure) and bounds hung status polls by the wait deadline; 0.1.6 hardened the paymaster-service URL (https-only remote, no userinfo), bounded bundler responses (8 MiB) and redacted paymaster-RPC hook errors; 0.1.5 added the EIP-5792
> `wallet_sendCalls` helper (`WALLET_SEND_CALLS.md`), a runnable
> ERC-7677 paymaster RPC server example and integration templates
> — see `CHANGELOG.md`.
> Full export index: [`API_REFERENCE.md`](../../sdk/API_REFERENCE.md)
> (generated from `src/index.ts`; 357 exports).
> SDK test suite **1,091/1,091** in repo (58 files; published npm v0.1.36 suite 1,091/1,091, published suite = repo suite, no gap — the +115 tests since v0.1.31 (866) (preflight allowlist/example + native doctor/verify + A-Z S1 SDK/security regressions + bug-hunt S1 regressions + deep bug-hunt regressions + native-doctor water-level warning + sponsor-audit CLI + doctor preview-parity + audit-fix S3 gate/script regressions) shipped in v0.1.32 (= 981); the +18 tests since (execute() validation, validation, reconcile fail-closed) shipped in v0.1.33 (= 999); the reconcile sighting-agreement fix shipped in v0.1.34 (999 repo = published then); the +31 bug-hunt regression tests shipped in v0.1.35 (1,030 repo = published then); the +61 tests since (A-Z bug-hunt, bug-hunt round-2, improvement-session and A-Z fix regression tests) shipped in v0.1.36 (1,091 repo = published); previous v0.1.35 suite was 1,030 tests, v0.1.31 suite was 866 tests, v0.1.30 suite was 814 tests) (incl. ERC-7677 paymaster RPC adapter + ERC-7769 bundler identity, `PAYMASTER_RPC.md`; EIP-5792 `wallet_sendCalls` helper + runnable paymaster RPC server example, `WALLET_SEND_CALLS.md`). Contracts are **live on Pharos Atlantic**
> (singleton + per-policy unit + scoped-enforcement proof unit +
> full-stack unit + R-23 closure unit (streams ON there only) + quota unit (streams OFF); op1–op5 via direct `handleOps`, I1
> accounting wei-exact; op6 via self-hosted bundler). Hosted read-only dashboard:
> https://nsarosh.github.io/gaspass/ · Repo:
> https://github.com/Nsarosh/gaspass. **Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool.**
> **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../../evidence/quota-redeploy/RESULT.md`).** **Still unverified:** public
> bundler transport (none exists). Live native willPay sponsorship is
> proven: 205 PROS organizer-locked in SponsorRegistry for the native
> sponsor; **21 sponsored type-0x53 transactions** (boundary `run(0)` +
> control `run(1)` on 2026-12-13, then 6 M-sequence + 5 F-sequence on
> 2026-12-15 and 8 round-3 on 2026-12-16; F: 18 landed of 20 attempts — two FC10 pre-landing
> TX_OVER_SIZE rejects and an FC3 post-verify runner crash, disclosed),
> sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS,
> 204.997850804 PROS still locked, budgets 0/0 fail-closed; 8 decline
> broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, status 0,
> sender paid, locked delta 0).
> Evidence:
> `../../evidence/native-sponsor-live/`,
> `../../evidence/native-proof-extended/`,
> `../../evidence/native-proof-extended-f/`,
> `../../evidence/native-decline-broadcasts/`; hashes in
> `../../docs/BOUNDARY_PROOF.md` §3. See
> [Limitations](#limitations--what-is-unverified).

## Try it — no install, no keys, no transaction

```bash
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# Decision 0 (accept), exit 0 — offline preflight guard, sends nothing.
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0
# Decision 9 (reject), exit 2 — the guard doing its job.
```

## Install

```bash
npm install gaspass-sdk
```

Preflight-guard CLI (offline, sends no transaction):

```bash
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# exit 0 = accept, 2 = reject, 3 = limited, 1 = usage error
```

From source in the repo:

```bash
npm install
npm run build        # tsc, strict mode — outputs dist/
npm run typecheck    # tsc --noEmit
npm test             # vitest (see Tests)
```

Requires Node ≥ 20.19 (the `engines` floor in `package.json`). Chain interaction is all
[viem](https://viem.sh/) (`viem@2.58.10`); there is no other chain
dependency. Foundry (`forge`, `anvil`) is needed for the example/tests
— they resolve `anvil` from `$ANVIL_BIN`, `~/.foundry/bin/anvil`, or
PATH, and the Anvil-backed suites deploy from the `forge build`
artifacts in the repo-root `out/`, so run `forge build` at the repo
root (after `git submodule update --init --recursive`) before
`npm test` in a fresh clone.

## Quick start

```ts
import { GasPass } from 'gaspass-sdk';

// One wallet signs UserOps; a second (sponsor/admin) wallet authorizes users.
const gasPass = await GasPass.init({
  walletClient, // viem WalletClient — the SDK never takes a raw private key
  policyId: '0x…', // bytes32, from registry.createPolicy
  accountAddress: '0x…', // the user's ERC-4337 smart account (UserOp sender)
  sponsorshipProvider: {
    bundlerUrl: 'http://127.0.0.1:3000', // YOUR self-hosted bundler — see Bundler
    registryAddress: '0x…', // GasPassRegistry deployment (required, no default)
    paymasterAddress: '0x…', // GasPassPaymaster deployment (required, no default)
    entryPointAddress: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', // default: canonical Atlantic v0.7.0
    rpcUrl: 'https://atlantic.dplabs-internal.com', // default: public Atlantic RPC
    chainId: 688689, // default: Pharos Atlantic Testnet
  },
  // validityWindowSeconds: 900, // default: how long the UserOp's validUntil anchor lasts (60–3600)
  // initCode: factory ++ factoryData, for a counterfactual (not yet
  // deployed) account. Omit for an already-deployed account. The SDK
  // drops initCode automatically once the account holds code, so a
  // second UserOp does not revert AA10 ("sender already constructed").
});

// Sponsor/admin only: authorize the account under the policy.
await gasPass.activate({ user: accountAddress }); // expiry 0 = never expires

// One sponsored call. Builds a SimpleAccount-style execute() UserOp,
// sponsors it through the GasPassPaymaster (paymasterAndData =
// paymaster ++ verificationGasLimit ++ postOpGasLimit ++
// abi.encode(policyId, validUntil), 116 bytes total), pre-reserves the
// worst-case cost, submits it to the bundler and waits for the receipt.
const { userOpHash, transactionHash } = await gasPass.execute({
  to: '0x…', // must be allowlisted under the policy
  data: '0x…', // at least a 4-byte selector — value-only calls are rejected
  value: 0n,
});
```

`GasPass.init()` verifies on-chain by default (`verifyContracts: true`):
the RPC reports the configured chain ID and the registry, paymaster,
and EntryPoint addresses hold code — failing fast on a wrong network or
an undeployed contract. Set `verifyContracts: false` only for offline use.

Config notes:

- **Addresses are config-driven.** The only defaults are verified
  network facts (chain ID, public RPC, canonical EntryPoint v0.7.0).
  Registry/paymaster/stream/defender/NFT addresses have **no defaults**
  and are never hardcoded in the SDK — pass the live deployment's
  addresses from `../../SUBMISSION_README.md` explicitly.
- **Paymaster gas floors are the single source of truth in
  `config.ts`** (`PAYMASTER_VERIFICATION_GAS_FLOOR = 300_000n`,
  `PAYMASTER_POST_OP_GAS_FLOOR = 650_000n`, matching the paymaster's
  enforced floors). Explicit `gasLimits` below a floor are rejected at
  `init()` with `ConfigurationError` (fail-fast, never silently
  accepted). Bundler estimates are clamped **up** to the floors after
  copying, and passed through verbatim above them — the SDK never pads
  gas above the floors and never lowers the paymaster's security
  floors. On Pharos the sponsor is charged by `gas_limit`, not gas
  used, so the paymaster enforces the policy bound on whatever limits
  the UserOp declares.
- **`validUntil` anchor.** Every UserOp carries a caller-supplied
  `validUntil` in the 116-byte `paymasterData`:
  `validUntil = chainNow + validityWindowSeconds` (default 900 s,
  configurable 60–3600 s, validated at `init()`). Chain time — the
  latest block timestamp — is the anchor clock, because the EntryPoint
  enforces `validUntil` against chain time (AA32). The paymaster
  clamps `validUntil` down to the policy, authorization, token, and
  stream-end expiries on-chain; a caller-supplied anchor is never
  trusted without that clamp. The legacy 84-byte format
  (`abi.encode(policyId)` only, anchor `block.timestamp +
  validityWindow`) is still accepted by the contract while
  `legacyPaymasterDataAllowed` is true, but the SDK no longer emits
  it and fresh deployments default the flag to **false** (116-byte
  only; topology presets: `getTopologyPreset(name)`, canonical protection
  matrix `TOPOLOGY_PROTECTION_MATRIX` + `topologyUseWarnings(name, use)`;
  see `../../docs/TOPOLOGY_AND_OWNER_RISK.md`). Chain-read RPC fallbacks:
  `sponsorshipProvider.rpcFallbackUrls` (ordered, max 4, same-chain only;
  reads only, never the bundler URL).
- **Custom signing:** override `signUserOp` for a multisig /
  non-ECDSA account. The default signs the raw `userOpHash` (no
  EIP-191 prefix), which is what a SimpleAccount-style ECDSA account
  verifies.
- **Build without submitting:** `gasPass.buildUserOp(call)` returns the
  signed `{ userOp, userOpHash }` (bundler JSON form). `packUserOperation(userOp)`
  converts it to the `PackedUserOperation` struct for a direct
  EntryPoint `handleOps` call — local development only, see
  [Example](#example).

## Reservation — pre-reservation by default (Phase 8.3, R8)

`GasPass.execute()` pre-reserves the worst-case cost before signing,
by default. The reservation bounds the validation-to-inclusion race:
with pre-reservation the overshoot is exactly 0; without it, N
concurrently validated ops can overshoot by (N−1) × `maxSpendPerTx`.

```ts
const client = gasPass.getReservationClient(); // GasPassReservationClient
await client.reserve(userOpHash, amount); // Pending → Reserved via markValidated
await client.getReservation(userOpHash);      // { status, amount, expiresAt, expiresEpoch, ... }
await client.release(userOpHash);             // frees the committed quota
await client.sweepExpired([userOpHash]);      // permissionless, per-hash outcomes
```

- `execute()` resolves the reservation contract from config, else from
  the paymaster's `reservation()` (address `0` means "no layer" and
  proceeds unreserved, per paymaster semantics). It reserves the
  worst-case cost (exactly replicable off-chain: EntryPoint `maxCost`
  = sum of all five gas limits × `maxFeePerGas`) against the
  signature-independent `userOpHash` **before** signing/submission,
  calls `markValidated` after the bundler accepts, and `markFailed` if
  signing/submission fails before inclusion (best-effort, never masking
  the original error). It never marks failed on receipt timeout — the
  op may still settle.
- Opt out per call (`execute(call, { reserve: false })`) or globally
  (`reservation: { enabled: false }`). `reservation.ttlSeconds`
  defaults to 900 (validated 1–3600).
- **Two honest limits:** `reserve()` is a separate on-chain
  transaction paid by the wallet account (not sponsored) and requires
  that account to hold the reserver role (owner `setReserver`) —
  otherwise the contract reverts `CallerNotReserver`. A plain user EOA
  cannot self-reserve for its smart account. Duplicate/replay
  protection is enforced both client-side (a per-(policy, user) mutex
  + `hasReservation` check) and on-chain (a hash can never be reserved
  twice, any non-`None` status reverts).
- **Chain/contract identity (standalone clients):** every reservation
  or stream-checkpoint write first verifies the LIVE chain id
  (`eth_chainId` on both clients) against the expected chain —
  Pharos Atlantic (688689) by default — plus code existence and
  unit bindings (`paymaster.reservation()` must be this ledger to
  reserve; lifecycle cleanup still works after an unwire). The main
  `GasPass` client passes its configured `chainId` through, so its
  consumers are unaffected. **Migration:** a standalone
  `GasPassReservationClient` / `checkpointLinkedStream` deployment
  on another chain (e.g. local anvil) must now pass
  `expectedChainId: <id>` explicitly (a `chain` object alone no
  longer opts in), and clients must be real viem clients
  (`getChainId`/`getCode` are required for writes; reads are
  unaffected).
- Typed errors: `RESERVATION_ALREADY_EXISTS`,
  `RESERVATION_NOT_FOUND`, `RESERVATION_INVALID_STATUS`,
  `RESERVATION_INVALID_AMOUNT`, `RESERVATION_EXPIRY_INVALID`,
  `RESERVATION_NOT_EXPIRED`, `RESERVATION_EXCEEDS_MAX_SPEND`,
  `RESERVATION_INSUFFICIENT_QUOTA`, `RESERVATION_STREAM_CANCELLED`,
  `RESERVATION_NOT_CONFIGURED`, `RESERVATION_CALLER_NOT_AUTHORIZED`.

## Inspection — `GasPassInspector`

Read-only surface. No wallet, no transactions, no private keys.

```ts
import { GasPassInspector, waitForUserOperation, getSpendSettlement } from 'gaspass-sdk';

const inspector = new GasPassInspector({
  registryAddress: '0x…', // required
  paymasterAddress: '0x…', // required for paymaster reads / evaluation
  streamControllerAddress: '0x…', // required for stream reads
  defenderAddress: '0x…', // optional
  entitlementTokenAddress: '0x…', // informational only
  entryPointAddress: '0x…', // default: canonical Atlantic v0.7.0
  rpcUrl: 'https://atlantic.dplabs-internal.com', // default
  chainId: 688689, // default
  bundlerUrl: 'http://127.0.0.1:3000', // optional; without it, status is polled from EntryPoint logs
});

// Build an inspection config from a core-client provider config:
import { inspectionConfigFromProvider } from 'gaspass-sdk';
const cfg = inspectionConfigFromProvider(sponsorshipProvider, {
  streamControllerAddress, defenderAddress, entitlementTokenAddress,
});
```

| Method | What it reads |
|---|---|
| `policyExists(policyId)` / `getPolicy(policyId)` | Registry policy struct, verbatim |
| `inspectPolicy(policyId)` | Policy + derived `active` / `expired` / effective per-component caps |
| `isPolicyActive(policyId)` | Registry liveness (exists + ACTIVE + not expired) |
| `getAuthorization(policyId, user)` / `isAuthorized(policyId, user)` | Authorization + derived expiry flag — **scope-blind existence read**: never gate sponsorship on this read alone |
| `getAuthorizationForCalls(policyId, user, calls)` | **Per-operation** authorization: a scoped-grant-only user is granted only when every `{target, selector}` call matches the grant's signed scope (empty/malformed call lists throw before any RPC). Live on the full-stack + proof units; runnable example `examples/scoped-grant.ts` (`npm run example:scoped-grant`, `-- --live` for read-only RPC) |
| `getQuota(policyId, user)` | Base remaining + linked-stream accrued (R-1: cancelled = 0) + budget + daily/window counters |
| `getLinkedStream(policyId, user)` / `getStream(streamId)` / `inspectStream(streamId)` | Linked stream + live accrued quota + cancelled flag |
| `getStreamWiringStatus(policyId, user)` | `ok` / `cancelled` / `paused` / `controller-not-configured` / `controller-invalid` / `spender-not-authorized` / `stream-not-found` |
| `getEntitlement(policyId, user)` | Registry `checkEntitlement` (authoritative) + balance + token expiry |
| `getPaymasterInfo()` / `isSponsorshipLive()` / `getPaymasterDeposit()` | Liveness, mechanism, EntryPoint deposit, validity window |
| `getDefenderStatus()` / `getSpendRate(w)` / `getFailureRate(p, w)` / `checkRateLimit(p, u)` | SelfDefendingController snapshot + rates |
| `evaluateSponsorship({ policyId, user, target, selector, maxGasLimit, gasPrice? })` | Advisory eligibility + per-check breakdown + first-failing-check rejection code |
| `verifyDeployment()` | Chain match + code at every configured address |
| `getEntryPointBalance(account)` / `getRemainingBudget(policyId)` / `getTotalSpent()` | Funding / budget reads |

### `evaluateSponsorship` — advisory only

Runs the paymaster's `evaluateSponsorship` **and** the inspector's own
per-check breakdown, priced at the live gas price, and returns the
first failing check in the paymaster's validation order
(`ARCHITECTURE.md` §2.2) as a `rejection` code (or `null` when
eligible). It is **never** a substitute for `validatePaymasterUserOp`:

- In a static `eth_call` the paymaster prices worst-case cost at
  `tx.gasprice` (usually 0), so its own cost checks are skipped there;
  the inspector prices at the live gas price and can be stricter.
- The inspector prices worst-case cost as `maxGasLimit × gasPrice`;
  validation uses the superset including the paymaster's own
  verification/postOp gas, so an op the inspector calls eligible can
  still be rejected on `MAX_SPEND_PER_TX_EXCEEDED` at validation.
- It cannot see the validation-vs-inclusion race (quota is checked at
  validation, deducted in `postOp`) — pre-reservation (default, see
  above) is what closes that race.
- The `paymasterData` it returns is the legacy 32-byte
  `abi.encode(policyId)` — advisory-only output, never consumed on any
  UserOp build path.

### Waiting for inclusion — `waitForUserOperation`

```ts
const status = await waitForUserOperation(inspector, userOpHash, {
  fromBlock, // log path only; defaults to the current block at call time
  timeoutMs: 300_000, // default: inspector's pollTimeoutMs
  pollIntervalMs: 5_000, // default: inspector's pollIntervalMs
});
// status: 'pending' | 'included' | 'timeout' (+ sender, nonce, success,
// actualGasCost, transactionHash, blockNumber, settlementMode,
// streamPortion, basePortion, settlementFound, receipt)
```

With a bundler URL configured it polls `eth_getUserOperationReceipt`;
without one it polls the EntryPoint's `UserOperationEvent` logs on the
RPC — the ground truth for inclusion, needing no bundler at all. It
returns a `timeout` status instead of throwing on deadline (contrast
`BundlerClient.waitForUserOperationReceipt`, which throws). A
`success: false` result is still `included` — the inner call reverted,
but the op was included and the sponsor was charged (Invariant VIII).

`getSpendSettlement(inspector, userOpHash, fromBlock?, toBlock?)`
returns the paymaster's `SpendSettled` event for a UserOp (or `null`):
`{ policyId, user, userOpHash, mode, actualGasCost, streamPortion,
basePortion, postOpGasReserveCost, blockNumber }`.

**Settlement accounting is reserve-inclusive (Phase 7, Finding 1,
verified Phase 8.3):** `streamPortion + basePortion =
actualGasCost + postOpGasReserveCost` — the `SpendSettled` event
carries all 8 fields including `postOpGasReserveCost`, and the quota
ledgers record the full sponsor cost. The pre-Finding-1 gap (postOp
gas charged to the deposit but never recorded, ~39% undercounted on
the measured local run) is closed; the SDK reports the reserve
explicitly rather than hiding it. The one residual: if `postOp`
itself reverts in both modes, the charge is unrecorded — loud, not
silent (see `ARCHITECTURE.md` §4).

## Errors — rejection reasons

Every failure is a typed `GasPassError` with a stable `code`, a
human-readable `message`, decoded revert arguments in `details`, and
the contract error name in `revertName` where decoded.
`decodeSponsorshipError(err)` maps any failure — a viem error, a
bundler JSON-RPC error, raw revert data, or a plain message — to the
most specific typed error; it never throws.

| Code | Meaning (paymaster validation order, `ARCHITECTURE.md` §2.2) |
|---|---|
| `VALIDATION_ERROR` | Input failed client-side validation — nothing was sent |
| `CONFIGURATION_ERROR` | Bad config (missing deployment address, bad bundler URL, below-floor gas limit, out-of-range validity window, …) |
| `POLICY_INACTIVE` | Policy paused, revoked, or not ACTIVE |
| `POLICY_NOT_FOUND` | Policy ID was never created |
| `POLICY_EXPIRED` | Policy passed its expiry timestamp |
| `NOT_SPONSOR_OR_ADMIN` | `activate()` caller is not the sponsor or an admin |
| `AUTHORIZATION_EXPIRY_IN_PAST` | Authorization expiry is in the past |
| `PAYMASTER_PAUSED` | Paymaster paused (check 1) |
| `CIRCUIT_BREAKER_TRIPPED` | Defender paused / circuit breaker tripped (check 1) |
| `USER_NOT_AUTHORIZED` | User not authorized / authorization expired or revoked (check 4) |
| `ENTITLEMENT_INVALID` | Entitlement missing, expired, or transferred away (check 5) |
| `TARGET_NOT_ALLOWED` | Target not allowlisted, or a protected contract (check 6) |
| `SELECTOR_NOT_ALLOWED` | Selector not allowlisted for the target (check 6) |
| `INVALID_EXECUTION_SHAPE` | CallData is not SimpleAccount-style `execute` / `executeBatch` |
| `INVALID_PAYMASTER_DATA` | `paymasterAndData` malformed / wrong paymaster or policy (must be 116 bytes; 84-byte legacy only while the migration flag is true) |
| `GAS_BOUND_EXCEEDED` | Declared gas limits exceed `maxGasPerTx` or a per-component cap (check 7 — on Pharos the sponsor is charged by `gas_limit`) |
| `PM_VERIFICATION_GAS_TOO_LOW` | Declared `paymasterVerificationGasLimit` is below the enforced floor (300,000 — Finding 1, check 7): validation could not complete inside the declared limit |
| `PM_POST_OP_GAS_TOO_LOW` | Declared `paymasterPostOpGasLimit` is below the enforced floor (650,000 — Finding 1, check 7): postOp could not complete inside the declared limit, so settlement would fail |
| `MAX_SPEND_PER_TX_EXCEEDED` | Worst-case cost exceeds `maxSpendPerTx` |
| `QUOTA_EXCEEDED` | Worst-case cost exceeds remaining (base + stream) quota (check 8) |
| `DAILY_SPEND_EXCEEDED` | Worst-case cost exceeds remaining daily spend |
| `SPONSOR_BUDGET_EXHAUSTED` | Worst-case cost exceeds sponsor budget or the global cap (check 9) |
| `RATE_LIMITED` | Per-user / per-policy rate or tx-count cap hit (check 10) |
| `STREAM_CANCELLED` | Stream pinned at validation was cancelled before inclusion — `postOp` reverts instead of falling back to base (R-1) |
| `STREAM_ERROR` | Stream wiring broken (not configured, invalid, not found, spender not authorized) |
| `RESERVATION_REQUIRED` | Policy requires a mandatory pre-reservation but no valid reservation exists for this UserOp hash — missing, wrong policy/user, terminal status, expired, or committed for less than the worst-case cost (check 10b, Phase 8.4) |
| `PAYMASTER_DEPOSIT_TOO_LOW` | EntryPoint AA31 — paymaster deposit too low |
| `PAYMASTER_VALIDATION_EXPIRED` | EntryPoint AA32 — validation window expired / not yet due |
| `SIGNATURE_ERROR` | EntryPoint AA34 — account signature failed |
| `REPLAY_DETECTED` | EntryPoint AA25 — nonce already used |
| `ACCOUNT_FUNDING` | EntryPoint AA21 — account did not pay its prefund |
| `BUNDLER_ERROR` | Bundler unreachable / rejected, or a plain submission failure |
| `USEROP_RECEIPT_TIMEOUT` | No UserOp receipt within the configured timeout |
| `USEROP_REVERTED` | UserOp included but its execution reverted (sponsor still charged) |
| `RESERVATION_ALREADY_EXISTS` / `RESERVATION_NOT_FOUND` / `RESERVATION_INVALID_STATUS` / `RESERVATION_INVALID_AMOUNT` / `RESERVATION_EXPIRY_INVALID` / `RESERVATION_NOT_EXPIRED` / `RESERVATION_EXCEEDS_MAX_SPEND` / `RESERVATION_INSUFFICIENT_QUOTA` / `RESERVATION_STREAM_CANCELLED` / `RESERVATION_NOT_CONFIGURED` / `RESERVATION_CALLER_NOT_AUTHORIZED` | Reservation-client failures (see Reservation above) |
| `RESERVATION_ERROR` | Reservation failure with no more specific code — the default code of `ReservationError` (unknown reservation status, stream/registry mismatch, live-reservation cap hit, unreadable reservation-expiry read). The decoded revert name is in `revertName` and the arguments in `details`. |
| `UNKNOWN_ERROR` | Unmapped revert / unmapped `AAxx` reason — the reason string is preserved in the message |

Error ABIs are generated verbatim from the Foundry build output
(`scripts/generate-abis.mjs`, `scripts/generate-inspection-abis.mjs`,
`scripts/generate-reservation-abi.mjs`); the decoder never hand-writes
an error fragment. `FailedOp` / `FailedOpWithRevert` are EntryPoint
errors that viem's `entryPoint07Abi` includes, and
`sponsorshipErrorAbi` in `errors.ts` is composed from the generated
ABIs plus viem's EntryPoint errors — there is no hardcoded fragment.
(The previous paragraph claimed `forge`-generated ABIs omit
`FailedOp` and the SDK carries a hardcoded fragment for it; both
halves were stale and have been corrected here — verified via node
that viem's `entryPoint07Abi` includes `FailedOp` /
`FailedOpWithRevert`, and that the generated inspection and app ABIs
contain them too.)

**Naming note — `UserOperationReceipt`:** this package exports exactly
one symbol under that name — the bundler JSON-RPC receipt shape from
`bundler.ts` (also available as the unambiguous alias
`GasPassUserOperationReceipt`). viem exports a *different* type under
the same name (from `viem/account-abstraction`); the SDK does **not**
re-export viem's — import it from viem directly if you need it.

## Bundler — self-hosting required

**There is no public ERC-4337 bundler for Pharos Atlantic.**
Verified 2026-12-07 (`docs/BUNDLER.md`): no bundler, paymaster, or
`eth_sendUserOperation` in the official Pharos docs; Pimlico, Alchemy,
Stackup, and Etherspot/Skandha chain lists do not include Pharos. The
SDK never claims otherwise and never invents a bundler URL.

To submit UserOps you must **run your own bundler**:

- **Recommended: Rundler** (Alchemy, Rust, LGPL-3.0 library /
  GPL-3.0 binaries) — see `docs/BUNDLER.md` §5 for the Atlantic
  chain-spec + Docker Compose setup. Rundler v0.10.1 supports
  EntryPoint v0.6/v0.7 only. Alternative: **Alto** (Pimlico,
  TypeScript) if you prefer a TypeScript codebase — note its version
  is not safely pinnable (0.0.19 vs 0.0.21 vs "1.2.8" conflict).
- The bundler's `NODE_HTTP` must be an RPC endpoint **with the Debug
  API enabled** — the public RPC
  (`https://atlantic.dplabs-internal.com`) does **not** expose
  `debug_traceCall` (proven live: error `-32012`), and every bundler
  needs it for ERC-7562 simulation. Safe-mode bundling is therefore
  **BLOCKED** on every currently known endpoint (Phase 8.2 verdict);
  unsafe/private-mempool mode is feasible only as an explicitly
  experimental, time-boxed testnet test under strict conditions —
  never the steady state. Alchemy's Pharos RPC advertises Debug API
  coverage; ZAN/Nirvana availability is unverified.
- EntryPoint v0.7 only (`DISABLE_ENTRY_POINT_V0_6=true`); chain ID
  688689; the builder EOA holds testnet-only PHRS, never a mainnet or
  prize key. The paymaster must be **staked** for safe-mode
  compatibility (Phase 8.3, R7; inspect via `getDepositInfo`).
- Point the SDK at it: `sponsorshipProvider.bundlerUrl =
  'http://localhost:3000'` (or your deployed URL).

`BundlerClient` (`src/bundler.ts`) is a minimal JSON-RPC client for
`eth_chainId`, `eth_supportedEntryPoints`,
`eth_estimateUserOperationGas`, `eth_sendUserOperation`,
`eth_getUserOperationReceipt`, `eth_getUserOperationByHash`. It never
falls back to direct `handleOps` submission. The full `execute()`
path (identity → estimate → reserve → sign → send → receipt) is
proven locally against a self-hosted bundler shim on anvil with
receipts built from the real `UserOperationEvent`
(`test/bundler-execute-proof.test.ts`, `docs/BUNDLER.md` §10) — local
evidence; the shim is not Rundler/Alto. Live Atlantic: bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool
(`docs/BUNDLER.md` §11).

## Example

`examples/sponsored-call.ts` — minimal working integration on a local
anvil chain (`npm run example`). It starts its own anvil, deploys the
real contracts + the real EntryPoint v0.7.0 + SimpleAccountFactory,
then runs init → activate → inspect → evaluate → build + sign →
direct-`handleOps` submit → wait via logs → settlement. Shared deploy
helper: `examples/local-deploy.ts` (also used by the tests; it now
deploys `SponsorshipReservation`, wires `paymaster.setReservation()`,
and grants the reserver role to the deployer and user EOAs).

**What it proves:** the SDK's init/activate/inspection/evaluation
calls work against the real registry + paymaster, and a UserOp built
and signed by the SDK passes `validatePaymasterUserOp`, executes the
allowlisted call, and settles in `postOp` (quota debited,
`SpendSettled` emitted, reserve-inclusive accounting).

**What it does NOT prove:** the bundler transport
(`eth_sendUserOperation` — no bundler runs locally, so the example
submits via a direct `handleOps` call, the documented stopgap from
`docs/BUNDLER.md` §5.5), and anything about Pharos Atlantic itself
(anvil is chain 31337; Pharos's charge-by-`gas_limit` economics do not
apply here). The bundler path still needs a self-hosted bundler; the live
Atlantic proof (direct `handleOps`) is recorded in
`../../SUBMISSION_README.md`.

Local keys used are anvil's public well-known test keys (accounts #0
deployer/sponsor, #1 account owner) — local-only, never funded on, or
used for, any live network.

## Tests

Vitest (`npm test`; needs Anvil plus the repo-root `forge build`
artifacts in `out/` — see Install). One anvil instance for the whole run
(`test/global-setup.ts`); each file deploys its own fresh contracts.

| File | Coverage |
|---|---|
| `test/validation.test.ts` (13) | Input validation (addresses, bytes32, hex, bigints, URLs, expiry, execute calls) |
| `test/errors.test.ts` (22) | `decodeSponsorshipError` against **real encoded reverts** (`encodeErrorResult` with the generated error ABIs, incl. `FailedOpWithRevert` unwrapping and `AAxx` reasons) |
| `test/userop.test.ts` (30) | 116-byte `paymasterAndData` layout (policyId at [52:84], validUntil at [84:116]) + paymaster gas floors (300k/650k, fail-fast + clamp-up) + `validUntil` anchor (default 900 s, configurable 60–3600) + `packUserOperation` packing + policy-cap pre-sign check |
| `test/inspection.test.ts` (18) | Inspector reads + evaluation verdicts against the real contracts on anvil |
| `test/sponsored-call.test.ts` (7) | Full sponsored round-trip (build → `handleOps` → logs → settlement), second UserOp (nonce 1), end-to-end rejection decoding (`SELECTOR_NOT_ALLOWED`, `TARGET_NOT_ALLOWED`), `execute()` with an unreachable bundler → `BundlerError` |
| `test/reservation.test.ts` (18) | Reservation client (create/inspect/lifecycle/expiry/duplicate/concurrent/conflicting) + pre-reservation `execute()` path settling on anvil via real `handleOps` |
| `test/postop-accounting.test.ts` (14) | Reserve-inclusive settlement on real anvil settlement (no undercounting, no double-counting) |
| `test/spend-settled.test.ts` (4) | `SpendSettled` 8-field decoding incl. `postOpGasReserveCost` |
| `test/activation.test.ts` (12) | One-time activation, policy templates, eligibility discovery, app registration (idempotent re-run) |
| `test/gasless-dapp.test.ts` (1) | Example DApp workflow: activate once, then 3 repeated gasless calls, user pays zero gas |
| `test/mandatory-reservation.test.ts` (7) | Mandatory-reservation policy end-to-end on anvil |
| `test/stream-checkpoint.test.ts` (3) | SDK stream checkpoint caller settles stream-linked ops (streams are OFF on the live deployment) |
| `test/phase85-sergeant3.test.ts` (7) | Receipt-timeout typing (`USEROP_RECEIPT_TIMEOUT`), timeout/poll validation, stream-read failure surfacing |
| `test/simulate.test.ts` (38) | Policy simulation (`simulatePolicy`) decision parity incl. exact/over quota edge |
| `test/reconcile.test.ts` (25) | Receipt reconciliation (`reconcileReceipt`) wei-exact checks + tamper/mismatch cases |
| `test/explain.test.ts` (52) | Quota explainability parity against the recorded ChallengeSponsor evidence cases |
| `test/quickstart.test.ts` (1) | Pins the offline quickstart example's printed claims |
| `test/scoped-grant.test.ts` (4) | Per-operation scoped authorization helper + example: discrimination for both live units, fail-closed validation before RPC, expiry boundary, in-flight `getBlock` dedupe |
| `test/preflight-cli.test.ts` (14) | Preflight-guard CLI: evidence parity (Decisions 0/8/9), exact decimal parsing, human/JSON output, exit codes |
| `test/phase8584-sergeant2.test.ts` (29) | SDK/API hardening regressions: adversarial bundler responses, validation gaps (stubbed clients, no chain) |

525 tests, all passing as measured 2026-12-12 (the per-file table
above predates the scoped-grant, bundler-transport,
agent-sponsorship, runway-forecast, policy-optimizer, paymaster-RPC,
bundler-identity, sponsor-risk, quota-cap-guard, property-invariants,
wallet-send-calls, and paymaster-rpc-server suites and is not a complete inventory — run
`npm test` for the current count; clean-clone verification requires
`forge build` first, see Install).
`npm run typecheck` and `npm run typecheck:examples` (which covers
`src/`, `examples/`, `templates/`, and `test/`) both exit 0 — the 30
pre-existing type errors recorded in Phase 8.5.78 are fixed.

## Regenerating ABIs

ABIs are copied verbatim from the Foundry build output — never
hand-written. After any contract change:

```bash
forge build            # in the project root
npm run generate:abis            # src/abis.generated.ts (registry + error fragments)
npm run generate:inspection-abis # src/inspection-abis.generated.ts (paymaster/stream/NFT/defender/EntryPoint views)
npm run generate:reservation-abi # src/reservation-abi.generated.ts (reservation contract)
```

Regeneration is deterministic: re-running all three generators must
produce byte-identical files (verified Phase 8.3). Any struct change
breaks SDK decoding silently unless the generators are re-run — the
`expiresEpoch` incident (Phase 8.3) proved it. The dashboard has its
own generator (`app/src/abis.generated.ts`, `npm run generate:abis`
from `app/`).

## Limitations — what is unverified

- **No public bundler; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool.** `execute()` needs a self-hosted
  bundler URL; other bundler implementations/versions (Rundler/Alto)
  are untested.
- **Live Atlantic scope is narrow.** op1–op5 were submitted live via
  direct `handleOps` (op6 via self-hosted bundler, above): op1 failed AA95 (diagnosed),
  op2/op3 succeeded as empty-batch no-ops, and op4/op5 proved real
  target calls (ReferenceApp `run(1)`, I1 wei-exact; op5 under a
  registered scoped grant on the full-stack unit). Streams are OFF
  and `PostOpRevertReason` live decoding is unproven (no live
  instance). See `../../SUBMISSION_README.md`.
- **Native `willPay` scope.** The native sponsor's `willPay` /
  `checkPayment(PaymentContext)` surface is the organizer starter-kit
  interface, live-proven on Atlantic for the recorded sponsor (205 PROS
  locked, boundary + control sender delta 0 wei). The older
  `GasPassWillPayPolicy` ledger adapter has a different
  `checkPayment(address,address,bytes4,uint256,uint256)` ABI and claims
  Decision-parity only (`docs/PHAROS_COMPATIBILITY.md` §3). Doctor
  `ready` is a point-in-time diagnosis, not a reservation
  (`NATIVE_DOCTOR.md`).
- **Validation-vs-inclusion race.** The EntryPoint re-runs
  `validatePaymasterUserOp` inside `handleOps` at inclusion and
  re-checks stored state fresh, so a revoke/pause/transfer/expiry
  landing between simulation and inclusion fails inclusion (AA32) and
  the sponsor is not charged — the window is closed for state changes
  (Phase 8.3, F-1). What remains is the concurrent-op race: without
  pre-reservation, N concurrently validated ops can overshoot by
  (N−1) × `maxSpendPerTx`; with the default pre-reservation path the
  overshoot is exactly 0.
- **Settlement accounting.** Reserve-inclusive since Phase 7 Finding 1
  (see above). Residual: if `postOp` itself reverts in both modes,
  the charge is unrecorded — loud, not silent.
- **Gas-limit defaults in the example/tests are loose on purpose**
  (`maxGasPerTx` 1,000,000; paymaster verification floor 300,000,
  postOp floor 650,000). Production policies need tight caps measured
  against real validation costs; note the realistic QuotaEngine
  `check()` margin is 2,913 gas (57,087 / 60,000 stipend; widened from 766 in Phase 8.5.81) and the
  maximal fully-configured QuotaEngine case is advisory-only on legacy units (QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../../evidence/quota-redeploy/RESULT.md`))
  (documented limitation, owner decision — see
  `../../SUBMISSION_README.md`).
- **EVM on Atlantic.** Live read-only probes (Phase 8.1): PUSH0 is
  accepted, MCOPY errors `-32017`, TSTORE/TLOAD accepted,
  SELFDESTRUCT/CALLCODE disabled — the EVM base is AntChainBase, not
  stock Cancun. ERC-1155 is still unproven live on Atlantic (needs a
  deployed mint/transfer/burn test). Per-transaction gas limit is
  **UNMEASURED** (the live block gas limit is 1,000,000,000, which is
  not the per-transaction limit).
- **Safe-mode compliance is NOT claimed.** The ERC-7562 redesign
  (Phase 8.3) removes TIMESTAMP from validation except two documented
  residues — the legacy 84-byte `paymasterData` path (only while the
  migration flag is true) and stream accrual (`_accruedTotal`,
  drift bounded by rate × window). The checkpoint-accrual fallback
  for the stream residue is built (SDK checkpoint caller, tested
  locally) but streams are OFF on the live deployment, so it is
  unproven live; the live tracer verdict still needs a Debug-API
  endpoint. The live singleton paymaster is staked (1 ether /
  86,400 s).
