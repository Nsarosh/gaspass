# `@pharos-gaspass/sdk`

TypeScript SDK for **GasPass** — ERC-4337 gas sponsorship on Pharos
Atlantic Testnet (chain ID **688689**). The SDK is the client side of the
contracts in `../contracts/` (registry, paymaster, stream controller,
NFT entitlement, self-defending controller) against the canonical
EntryPoint v0.7.0.

> **Status (Phase 6, 2026-12-07):** core client + inspection surface +
> example + tests, verified locally on anvil against the real contracts
> and the real EntryPoint v0.7.0. **Not verified on Pharos Atlantic:**
> the bundler transport and all live-network behaviour still need a
> self-hosted bundler and the Phase 2 live test — see
> [Limitations](#limitations--what-is-unverified).

## Install

This package is private and not published. From this directory:

```bash
npm install
npm run build        # tsc, strict mode — outputs dist/
npm run typecheck    # tsc --noEmit
npm test             # vitest (see Tests)
npm run example      # local end-to-end example on anvil (see Example)
```

Requires Node ≥ 20. Chain interaction is all
[viem](https://viem.sh/) (`viem@2.58.10`); there is no other chain
dependency. Foundry (`forge`, `anvil`) is needed for the example/tests
— they resolve `anvil` from `$ANVIL_BIN`, `~/.foundry/bin/anvil`, or
`PATH`.

## Quick start

```ts
import { GasPass } from '@pharos-gaspass/sdk';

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
  // initCode: factory ++ factoryData, for a counterfactual (not yet
  // deployed) account. Omit for an already-deployed account. The SDK
  // drops initCode automatically once the account holds code, so a
  // second UserOp does not revert AA10 ("sender already constructed").
});

// Sponsor/admin only: authorize the account under the policy.
await gasPass.activate({ user: accountAddress }); // expiry 0 = never expires

// One sponsored call. Builds a SimpleAccount-style execute() UserOp,
// sponsors it through the GasPassPaymaster (paymasterAndData =
// abi.encode(policyId), 84 bytes total), submits it to the bundler and
// waits for the receipt.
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
  and are never hardcoded — there is no deployment to default to.
- **Gas limits are never padded.** On Pharos the sponsor is charged by
  `gas_limit`, not gas used, so the SDK uses the bundler's estimates
  verbatim. You may set explicit `gasLimits` (+
  `paymasterVerificationGasLimit` / `paymasterPostOpGasLimit`) instead
  of estimating; the paymaster enforces the policy bound on whatever
  limits the UserOp declares.
- **Custom signing:** override `signUserOp` for a multisig /
  non-ECDSA account. The default signs the raw `userOpHash` (no
  EIP-191 prefix), which is what a SimpleAccount-style ECDSA account
  verifies.
- **Build without submitting:** `gasPass.buildUserOp(call)` returns the
  signed `{ userOp, userOpHash }` (bundler JSON form). `packUserOperation(userOp)`
  converts it to the `PackedUserOperation` struct for a direct
  EntryPoint `handleOps` call — local development only, see
  [Example](#example).

## Inspection — `GasPassInspector`

Read-only surface. No wallet, no transactions, no private keys.

```ts
import { GasPassInspector, waitForUserOperation, getSpendSettlement } from '@pharos-gaspass/sdk';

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
import { inspectionConfigFromProvider } from '@pharos-gaspass/sdk';
const cfg = inspectionConfigFromProvider(sponsorshipProvider, {
  streamControllerAddress, defenderAddress, entitlementTokenAddress,
});
```

| Method | What it reads |
|---|---|
| `policyExists(policyId)` / `getPolicy(policyId)` | Registry policy struct, verbatim |
| `inspectPolicy(policyId)` | Policy + derived `active` / `expired` / effective per-component caps |
| `isPolicyActive(policyId)` | Registry liveness (exists + ACTIVE + not expired) |
| `getAuthorization(policyId, user)` / `isAuthorized(policyId, user)` | Authorization + derived expiry flag |
| `getQuota(policyId, user)` | Base remaining + linked-stream accrued (R-1: cancelled = 0) + budget + daily/window counters |
| `getLinkedStream(policyId, user)` / `getStream(streamId)` / `inspectStream(streamId)` | Linked stream + live accrued quota + cancelled flag |
| `getStreamWiringStatus(policyId, user)` | `ok` / `cancelled` / `controller-not-configured` / `controller-invalid` / `spender-not-authorized` / `stream-not-found` |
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
  validation, deducted in `postOp`).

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
basePortion, blockNumber }`.

**Settlement accounting gap (measured, 2026-12-07, local anvil):**
`streamPortion + basePortion` sums to the settlement's own
`actualGasCost` — the value passed *into* `postOp` — which is smaller
than the `UserOperationEvent`'s `actualGasCost` (measured *after*
`postOp`). The difference is the `postOp` gas (plus trailing
EntryPoint overhead) × gas price: charged to the paymaster's deposit
but never recorded in either quota ledger. Measured on the local run:
event 929,895,893,752,742 wei vs settled 566,010,136,140,533 wei
(~39% unrecorded). Sponsor budgets must carry a margin for it. The
SDK reports both numbers rather than hiding the gap.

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
| `CONFIGURATION_ERROR` | Bad config (missing deployment address, bad bundler URL, …) |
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
| `INVALID_PAYMASTER_DATA` | `paymasterAndData` malformed / wrong paymaster or policy |
| `GAS_BOUND_EXCEEDED` | Declared gas limits exceed `maxGasPerTx` or a per-component cap (check 7 — on Pharos the sponsor is charged by `gas_limit`) |
| `PM_VERIFICATION_GAS_TOO_LOW` | Declared `paymasterVerificationGasLimit` is below the enforced floor (300,000 — Finding 1, check 7): validation could not complete inside the declared limit |
| `PM_POST_OP_GAS_TOO_LOW` | Declared `paymasterPostOpGasLimit` is below the enforced floor (500,000 — Finding 1, check 7): postOp could not complete inside the declared limit, so settlement would fail |
| `MAX_SPEND_PER_TX_EXCEEDED` | Worst-case cost exceeds `maxSpendPerTx` |
| `QUOTA_EXCEEDED` | Worst-case cost exceeds remaining (base + stream) quota (check 8) |
| `DAILY_SPEND_EXCEEDED` | Worst-case cost exceeds remaining daily spend |
| `SPONSOR_BUDGET_EXHAUSTED` | Worst-case cost exceeds sponsor budget or the global cap (check 9) |
| `RATE_LIMITED` | Per-user / per-policy rate or tx-count cap hit (check 10) |
| `STREAM_CANCELLED` | Stream pinned at validation was cancelled before inclusion — `postOp` reverts instead of falling back to base (R-1) |
| `STREAM_ERROR` | Stream wiring broken (not configured, invalid, not found, spender not authorized) |
| `PAYMASTER_DEPOSIT_TOO_LOW` | EntryPoint AA31 — paymaster deposit too low |
| `PAYMASTER_VALIDATION_EXPIRED` | EntryPoint AA32 — validation window expired / not yet due |
| `SIGNATURE_ERROR` | EntryPoint AA34 — account signature failed |
| `REPLAY_DETECTED` | EntryPoint AA25 — nonce already used |
| `ACCOUNT_FUNDING` | EntryPoint AA21 — account did not pay its prefund |
| `BUNDLER_ERROR` | Bundler unreachable / rejected, or a plain submission failure |
| `USEROP_RECEIPT_TIMEOUT` | No UserOp receipt within the configured timeout |
| `USEROP_REVERTED` | UserOp included but its execution reverted (sponsor still charged) |
| `UNKNOWN_ERROR` | Unmapped revert / unmapped `AAxx` reason — the reason string is preserved in the message |

Error ABIs are generated verbatim from the Foundry build output
(`scripts/generate-abis.mjs`, `scripts/generate-inspection-abis.mjs`);
the decoder never hand-writes an error fragment.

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

- **Recommended: Rundler** (Alchemy, Rust, Apache-2.0) — see
  `docs/BUNDLER.md` §5 for the Atlantic chain-spec + Docker Compose
  setup. Alternative: **Alto** (Pimlico, TypeScript) if you prefer a
  TypeScript codebase.
- The bundler's `NODE_HTTP` must be an RPC endpoint **with the Debug
  API enabled** — the public RPC
  (`https://atlantic.dplabs-internal.com`) does **not** expose
  `debug_traceCall` (proven live: error `-32012`), and every bundler
  needs it for ERC-7562 simulation. Alchemy's Pharos RPC advertises
  Debug API coverage; ZAN/Nirvana availability is unverified.
- EntryPoint v0.7 only (`DISABLE_ENTRY_POINT_V0_6=true`); chain ID
  688689; the builder EOA holds testnet-only PHRS, never a mainnet or
  prize key.
- Point the SDK at it: `sponsorshipProvider.bundlerUrl =
  'http://localhost:3000'` (or your deployed URL).

`BundlerClient` (`src/bundler.ts`) is a minimal JSON-RPC client for
`eth_supportedEntryPoints`, `eth_estimateUserOperationGas`,
`eth_sendUserOperation`, `eth_getUserOperationReceipt`. It never falls
back to direct `handleOps` submission.

## Example

`examples/sponsored-call.ts` — minimal working integration on a local
anvil chain (`npm run example`). It starts its own anvil, deploys the
real contracts + the real EntryPoint v0.7.0 + SimpleAccountFactory,
then runs init → activate → inspect → evaluate → build + sign →
direct-`handleOps` submit → wait via logs → settlement. Shared deploy
helper: `examples/local-deploy.ts` (also used by the tests).

**What it proves:** the SDK's init/activate/inspection/evaluation
calls work against the real registry + paymaster, and a UserOp built
and signed by the SDK passes `validatePaymasterUserOp`, executes the
allowlisted call, and settles in `postOp` (quota debited,
`SpendSettled` emitted).

**What it does NOT prove:** the bundler transport
(`eth_sendUserOperation` — no bundler runs locally, so the example
submits via a direct `handleOps` call, the documented stopgap from
`docs/BUNDLER.md` §5.5), and anything about Pharos Atlantic itself
(anvil is chain 31337; Pharos's charge-by-`gas_limit` economics do not
apply here). Both need a self-hosted bundler + the Phase 2 live test.

Local keys used are anvil's public well-known test keys (accounts #0
deployer/sponsor, #1 account owner) — local-only, never funded on, or
used for, any live network.

## Tests

Vitest (`npm test`). One anvil instance for the whole run
(`test/global-setup.ts`); each file deploys its own fresh contracts.

| File | Coverage |
|---|---|
| `test/validation.test.ts` | Input validation (addresses, bytes32, hex, bigints, URLs, expiry, execute calls) |
| `test/errors.test.ts` | `decodeSponsorshipError` against **real encoded reverts** (`encodeErrorResult` with the generated error ABIs, incl. `FailedOpWithRevert` unwrapping and `AAxx` reasons) |
| `test/userop.test.ts` | 84-byte `paymasterAndData` layout + `packUserOperation` packing |
| `test/inspection.test.ts` | Inspector reads + evaluation verdicts against the real contracts on anvil |
| `test/sponsored-call.test.ts` | Full sponsored round-trip (build → `handleOps` → logs → settlement), second UserOp (nonce 1), end-to-end rejection decoding (`SELECTOR_NOT_ALLOWED`, `TARGET_NOT_ALLOWED`), `execute()` with an unreachable bundler → `BundlerError` |

55 tests, all passing (2026-12-07).

## Regenerating ABIs

ABIs are copied verbatim from the Foundry build output — never
hand-written. After any contract change:

```bash
forge build            # in the project root
npm run generate:abis            # src/abis.generated.ts (registry + error fragments)
npm run generate:inspection-abis # src/inspection-abis.generated.ts (paymaster/stream/NFT/defender/EntryPoint views)
```

## Limitations — what is unverified

- **Bundler transport is unverified.** No bundler was available
  locally or publicly; `GasPass.execute()`'s submit + receipt-wait
  path has only been exercised against an *unreachable* bundler
  (correctly throwing `BundlerError`). A full UserOp round-trip
  through Rundler/Alto is a Phase 2 live-test item.
- **Nothing here is verified on Pharos Atlantic.** Chain ID, RPC,
  EntryPoint address, and the charge-by-`gas_limit` rule are verified
  from official docs + live read-only probes (`docs/BUNDLER.md` §3),
  but no contract in this repo has been deployed there and no UserOp
  has been sponsored there.
- **"willPay" is not a Pharos mechanism.** It is project-defined
  terminology for "a sponsor is willing to pay", evaluated through
  `ISponsorshipAdapter` / the paymaster. There is no native sponsored-
  transaction interface to call (`docs/PHAROS_COMPATIBILITY.md` §3).
- **Validation-vs-inclusion race.** Quota/budget/authorization are
  checked at validation and deducted in `postOp`; two concurrently
  validated UserOps can overshoot quota by up to one `maxSpendPerTx`
  (Architecture Invariants I/II). The SDK cannot close this.
- **Settlement gap.** The paymaster records the `actualGasCost`
  passed into `postOp`; the EntryPoint charges the full cost including
  `postOp` gas. Quota accounting understates the deposit drain — see
  the note under `waitForUserOperation` above.
- **Gas-limit defaults in the example/tests are loose on purpose**
  (`maxGasPerTx` 1,000,000; paymaster verification 300,000, postOp
  500,000 — the forge harness's 50,000/100,000 values are too small
  for real validation/settlement: 100,000 verification gas makes
  `validatePaymasterUserOp` run out of gas, surfacing as AA33 with an
  empty inner revert). Production policies need tight caps measured
  against real validation costs — and the paymaster gas limits must be
  sized to the real `validatePaymasterUserOp`/`postOp` costs, or
  UserOps fail with an undiagnosable AA33.
- **ERC-1155, EVM version, and precompiles on Atlantic are
  unverified** as documented statements (`docs/PHAROS_COMPATIBILITY.md`
  §10); the local anvil run proves the contracts against a standard
  EVM, not against Pharos's.
