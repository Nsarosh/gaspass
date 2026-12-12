# EIP-5792 wallet path (`sendSponsoredCalls`)

Two ways to get a GasPass-sponsored call executed:

| | SDK UserOp path | EIP-5792 wallet path (this guide) |
|---|---|---|
| Who builds/submits the UserOp | Your app, via `GasPass.execute()` | The user's ERC-4337 wallet |
| Bundler | You host one (no public Atlantic bundler) | The wallet's own |
| Sponsor hosts | Policy + deposit | Policy + deposit + ERC-7677 service URL |
| Entry points | `GasPass.init` / `execute` | `sendSponsoredCalls` + `createPaymasterRpcHandler` |

Use the wallet path when your users already have smart-account
wallets with EIP-5792/ERC-7677 support and you do not want to run a
bundler. Use the SDK path when you control the account/bundler or
need reservations, scoped grants, and preflight evaluation.

## Sponsor: host the ERC-7677 service

Runnable server (Node, no framework dependency):

```sh
GASPASS_PAYMASTER_ADDRESS=0x… GASPASS_POLICY_ID=0x… \
  npm run example:paymaster-server   # POST /rpc, GET /healthz
```

It binds loopback by default, caps body size, rate-limits per IP,
and only emits CORS headers for exact origins you list
(`GASPASS_CORS_ORIGINS`). Optional `GASPASS_ALLOWED_SENDERS` wires a
sender allowlist into the handler's `authorize` hook. Production
needs HTTPS in front of it. Framework route-handler version:
`templates/paymaster-rpc-route.ts`. Handler semantics and the
authorization boundary: [`PAYMASTER_RPC.md`](PAYMASTER_RPC.md).

## App: send a sponsored batch

```ts
import {
  checkPaymasterServiceSupport,
  sendSponsoredCalls,
  waitForSponsoredCalls,
} from 'gaspass-sdk';

// 1. Capability check first — never assume "gasless" is available.
const support = await checkPaymasterServiceSupport(provider, account);
if (support.support !== 'supported') {
  // Show support.reason; offer the SDK path or a normal send the
  // user explicitly chooses. Do NOT send unsponsored silently.
}

// 2. Send. The wallet prompts, calls your ERC-7677 service, and
//    submits through its bundler. User pays zero gas if sponsored.
const { id } = await sendSponsoredCalls(provider, {
  from: account,
  calls: [{ to: target, data: calldata }],
  paymasterServiceUrl: 'https://sponsor.example.com/rpc',
  policyId, // sent as context.policyId; a pinned service refuses mismatches
});

// 3. Poll by batch id (1xx pending / 2xx success / 4xx-5xx failure /
//    6xx partial). `partial` means some call effects may already be
//    on-chain — reconcile receipts before any re-send.
const status = await waitForSponsoredCalls(provider, id, { expectedChainId: 688689 });
if (status.state === 'success') {
  console.log(status.transactionHashes);
}
```

Copy-paste version with outcome typing:
`templates/eip5792-sponsored-batch.ts`. Offline shape proof with a
scripted wallet calling the real handler:
`npm run example:wallet-send-calls` (simulation — no wallet, chain,
or transaction; it proves message shapes, not interoperability).

## Rules the helper enforces

- **Validation before the wallet prompt.** Non-zero `from`/targets,
  ≥4-byte calldata per call (the paymaster rejects selector-less
  inner calls), non-negative bigint values, valid service URL,
  consistent `policyId`/context, and no `extraCapabilities`
  redefining `paymasterService`. `buildSponsoredSendCallsParams`
  exposes the exact params for display/snapshotting.
- **Atomic by default** (`atomicRequired: true`): all-or-nothing
  batches unless the app explicitly opts out.
- **No silent fallback.** Provider rejections throw a typed
  `GasPassError` (`WALLET_PROVIDER_ERROR`, provider code in
  `details` — 4001 user-rejected, 5700 unsupported capability). The
  batch is never retried unsponsored.
- **Timeout ≠ failure.** `waitForSponsoredCalls` throws
  `WALLET_CALLS_TIMEOUT` when the budget expires while pending —
  including when the wallet never answers a status request, since
  the deadline bounds each in-flight poll; keep polling the same
  id — re-sending could double-execute.
- **Partial ≠ failure.** EIP-5792 6xx status resolves as
  `state: 'partial'`: the batch reverted partially and some call
  effects may be on-chain. Check the receipts and reconcile which
  calls landed before constructing any follow-up batch.
- **Chain identity is checked when you name it.** Pass
  `expectedChainId` to `waitForSponsoredCalls` /
  `getSponsoredCallsStatus`: a status reporting a different chain
  throws instead of classifying (a success on another chain is not
  your batch landing). An atomic batch claiming a partial (6xx)
  revert contradicts itself and also throws. Unknown option keys
  (typos like `atomicRequire`) are rejected everywhere instead of
  silently falling back to defaults, and a malformed `atomic`
  capability assesses as `unknown`, never silently dropped.
- **Batch identity is checked, not assumed.** A status answer
  naming a different batch id is rejected, never classified for
  yours; a wallet-returned id that differs from the id you pinned
  (or exceeds the EIP-5792 8194-char bound) throws with the
  returned id in `details` — record it and poll that id, do not
  re-send. `showSponsoredCallsStatus(provider, id)`
  (`wallet_showCallsStatus`) asks the wallet to display a batch in
  its own UI after your app lost local tracking.
- **Receipts must agree with the verdict.** A status whose receipts
  contradict it (success over a reverted `0x0` receipt, plain
  failure over a landed `0x1` receipt — that is 6xx `partial`),
  success with receipts but no usable hash, and present-but-malformed
  `version`/`atomic`/`chainId` fields all throw as unknown-outcome
  instead of classifying. Reconcile on-chain before any re-send.
- **Capabilities are strict JSON.** Context/extra/per-call
  capability objects are validated and deep-cloned when params are
  built: bigint, function, `undefined`, non-finite, circular,
  class-instance (Date/Map/Set), sparse-array, symbol-keyed or
  getter values fail naming the path instead of being silently dropped by
  the wallet transport, and mutating your objects afterwards cannot
  change the built request.
- **Unknown stays unknown.** Capability assessment is fail-closed:
  only explicit `paymasterService: { supported: true }` for the
  exact chain is `supported`; a missing chain entry or a failed
  `wallet_getCapabilities` is `unknown`, never rendered as available.
- **Wallet acceptance ≠ sponsorship.** The on-chain policy
  (allowlist, caps, budget, expiry) authorizes; a batch can pass the
  wallet and still fail paymaster validation, arriving as `failure`
  status. Anyone can construct GasPass `paymasterData` without your
  service — hosting it does not widen who can be sponsored.

## Limits

- EIP-5792 version `2.0.0` params only; version-1-only wallets are
  not guessed at.
- Real-wallet interoperability is not proven by the offline example;
  verify against your target wallets on Atlantic testnet with a
  funded policy before promising users gasless batches.
- The helper does not check on-chain policy state or quota. Pair it
  with `GasPassInspector.evaluateSponsorship` / `simulatePolicy` for
  a pre-flight eligibility read when the UX needs one.
