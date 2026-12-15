# ERC-7677 Paymaster RPC (`createPaymasterRpcHandler`)

Wallets do not integrate SDKs; they integrate standards. ERC-7677 is
the paymaster web-service standard: an app passes a paymaster service
URL to an ERC-4337 wallet through the EIP-5792 `paymasterService`
capability, and the wallet calls two JSON-RPC methods on that URL —
`pm_getPaymasterStubData` before gas estimation and
`pm_getPaymasterData` for the final paymaster fields.

`createPaymasterRpcHandler` is that service as a pure handler: mount
it on any HTTP framework, it opens no socket and holds no key.

```ts
import { createPaymasterRpcHandler } from 'gaspass-sdk';

const handle = createPaymasterRpcHandler({
  paymasterAddress: '0x…', // your GasPassPaymaster deployment
  policyId: '0x…',         // the one policy this service sponsors
  sponsor: { name: 'My App' },
});

// e.g. Express/Fastify/Workers:
app.post('/rpc', async (req, res) => res.json(await handle(req.body)));
```

And point wallets at it from `wallet_sendCalls`:

```ts
import { buildPaymasterServiceCapability } from 'gaspass-sdk';

capabilities: {
  ...buildPaymasterServiceCapability('https://sponsor.example/rpc'),
}
```

Prefer the typed helper over hand-building the envelope:
`sendSponsoredCalls(provider, { from, calls, paymasterServiceUrl,
policyId })` validates the batch, checks nothing silently, and
returns the batch id for `waitForSponsoredCalls` polling — see
[`WALLET_SEND_CALLS.md`](../../sdk/WALLET_SEND_CALLS.md). Runnable hosting:
`examples/paymaster-rpc-server.ts` (standalone Node server with rate
limiting / CORS allowlist / sender allowlist) or
`templates/paymaster-rpc-route.ts` (Next.js / Workers route
handler).

## Why the stub is final (`isFinal: true`)

ERC-7677 lets a service skip the second call "when the paymasterData
does not contain a signature". GasPass `paymasterData` is exactly
`abi.encode(policyId, validUntil)` — no sponsor signature — so the
stub response is already the final data, byte for byte. The handler
still answers `pm_getPaymasterData` for wallets that call it anyway,
with identical fields.

## Boundary — what hosting this does and does not do

- **It does not authorize sponsorship.** Anyone can construct
  `paymasterData` without this service; the on-chain policy
  (allowlisted sender/target/selector, caps, budget, expiry) is the
  authorization. Hosting the handler does not widen who can be
  sponsored.
- **It pins what it answers.** Chain (default Pharos Atlantic
  688689), EntryPoint (default canonical v0.7) and policy are fixed
  at construction. A request naming another chain/EntryPoint, or a
  `context.policyId` different from the pinned policy, is refused
  with JSON-RPC `-32602` rather than silently sponsoring something
  else. Use `resolvePolicyId` instead of `policyId` to choose the
  policy per request (e.g. by app tier in `context`).
- **Gas floors are enforced.** Returned
  `paymasterVerificationGasLimit` / `paymasterPostOpGasLimit`
  default to the paymaster's on-chain floors (300,000 / 650,000) and
  configuration below a floor throws at construction — every op
  would otherwise revert. Per ERC-7677 the postOp limit MUST be
  returned for EntryPoint v0.7, because the paymaster pays it and
  cannot trust the wallet to estimate it.
- **Sponsor gate.** `authorize(userOperation, context)` can refuse
  individual ops (rate limits, app allowlists) with `-32000`.
- **Clock.** `validUntil` is enforced against chain time on-chain.
  The default clock is wall time and the validity window (default
  900 s, allowed 60–3600 s) absorbs normal skew; inject
  `nowSeconds` from the latest block timestamp for an exact anchor.
- **Sponsor icon** must be an image `data:` URI
  (`data:image/png|jpeg|gif|webp|svg+xml`, ERC-7677 MUST); remote
  icon URLs and non-image data URIs are rejected at construction.
- **Config/request integrity (0.1.16).** A zero `policyId` is
  refused pinned, resolved, in capability context, in client config
  and in `encodePaymasterData` — the registry never assigns it, so
  answering `isFinal` for it would sponsor nothing. Paymaster gas
  limits must be bigint fitting uint128 (packed v0.7 fields);
  unknown config keys (typos) and non-function hooks throw at
  construction; `authorize` must return a boolean (truthy strings
  fail closed); odd-length `callData` and oversized
  nonce/chainId quantities are `-32602` invalid params.

Errors are JSON-RPC shaped and never thrown per-request:
`-32600` invalid request, `-32601` unknown method, `-32602` invalid
params (wrong chain/EntryPoint/policy, malformed op), `-32000`
sponsorship refused by the `authorize` gate, `-32603` internal.

## Companion: bundler identity (ERC-7769)

`BundlerClient.assertIdentity({ chainId, entryPoint })` checks
`eth_chainId` **and** `eth_supportedEntryPoints` before submission
(wired into `executeSponsoredCall`). The EntryPoint list alone is
not a chain check — the canonical EntryPoint v0.7 address is
identical on every chain, so a wrong-chain bundler (e.g. Pharos
Pacific mainnet, 1672) passes an EntryPoint-only check.
`BundlerClient.getUserOperationByHash(hash)` implements the
remaining ERC-7769 read: pending (null block fields) vs included vs
unknown (`null`), with strict field parsing.
