# 10H Round 3 — Sergeant 3 research note

Base: `5f22cb6`. Scope honoured: code/edit/commit only; no form,
email, spend, deploy, or push. Question asked: against judging
(usefulness / boundary / reproducibility), what is the highest-value
remaining gap that official sources expose?

## Sources consulted (2026-12-12)

| Source | What was taken from it |
|---|---|
| ERC-7769, *JSON-RPC API for ERC-4337* — https://ercs.ethereum.org/ERCS/erc-7769 | The standardized bundler method set: `eth_sendUserOperation`, `eth_estimateUserOperationGas`, `eth_getUserOperationByHash`, `eth_getUserOperationReceipt`, `eth_supportedEntryPoints`, `eth_chainId`; factory/paymaster field-group rules (both/all or none); pending-vs-included semantics of `eth_getUserOperationByHash`; error-code taxonomy already implemented in `bundler.ts`. |
| ERC-7677, *Paymaster Web Service Capability* — https://eips-wg.github.io/EIPs/7677/ | `pm_getPaymasterStubData` / `pm_getPaymasterData` params `[userOp, entryPoint, chainId, context]`; v0.7 result fields; postOp gas limit MUST be returned for v0.7; `isFinal: true` may skip the second call "when the paymasterData does not contain a signature"; sponsor icon MUST be a data URI; services SHOULD validate and reject at stub stage; EIP-5792 `paymasterService` capability shape. |
| Candide bundler/paymaster RPC references — https://docs.candide.dev/wallet/bundler/rpc-methods/ and https://docs.candide.dev/wallet/paymaster/rpc-methods-v07/ | Cross-check that production providers expose exactly the ERC-7769/7677 surfaces above for EntryPoint v0.7 (same params/results), i.e. these are the interop surfaces wallets actually call. |
| Pharos official presence — https://github.com/PharosNetwork , https://www.pharos.xyz/ ; network facts cross-checked against the repo's own verified records (`sdk/src/config.ts`, `docs/BUNDLER.md`) | Atlantic testnet chain ID 688689 (PHRS), Pacific mainnet chain ID 1672 (PROS) — two live Pharos chains sharing the canonical EntryPoint v0.7 address, which is what makes a wrong-chain bundler plausible, not hypothetical. No public ERC-4337 bundler for Atlantic (repo-verified; unchanged). |
| EIP-712 (via existing implementation audit) | Scoped-grant typed data already implemented and domain-bound (`sdk/src/agentSponsorship.ts`); no gap found, nothing added. |

## Gap analysis

Already strong (no work needed): policy simulation/explainability,
forecast, optimizer, reconcile, preflight CLI, agent scoped grants
(EIP-712), bundler error taxonomy, receipt parsing, monitor/detector.

Two gaps stood out against the standards:

1. **Usefulness/interop — no ERC-7677 surface.** GasPass could only
   be driven through its own SDK. ERC-4337 wallets request
   sponsorship through ERC-7677 `pm_*` methods pointed to by the
   EIP-5792 `paymasterService` capability; without that surface, a
   wallet-based dApp cannot use GasPass at all, however good the
   paymaster contract is. GasPass is unusually well-suited: its
   `paymasterData = abi.encode(policyId, validUntil)` contains no
   signature, so ERC-7677's `isFinal: true` shortcut applies
   legitimately — one round trip, stub equals final byte-for-byte.
2. **Boundary — bundler identity was EntryPoint-only.**
   `executeSponsoredCall` verified `eth_supportedEntryPoints`
   contains our EntryPoint before reserving quota. But the
   canonical EntryPoint v0.7 address is identical on every chain,
   so a bundler serving Pharos Pacific mainnet (1672) — or any
   other network — passes that check while every submitted op is
   for the wrong chain (wrong userOpHash domain, wasted on-chain
   reservation). ERC-7769 defines `eth_chainId` precisely as part
   of the bundler surface; the SDK never called it. The RPC-side
   chain was already checked (`client.ts`); the bundler-side chain
   was not. `eth_getUserOperationByHash` was likewise missing, so
   "pending vs dropped vs included" could not be distinguished
   without a receipt.

Deliberately NOT done: EIP-7702 `eip7702Auth` support (ERC-7769
describes it, but Pharos Atlantic support is unverified — claiming
it would be dishonest); a hosted paymaster service (deploy/spend
out of scope — the handler is pure and mountable); debug-namespace
bundler methods (ERC-7769: testing only, must be blocked in
production).

## Implemented

- `sdk/src/paymasterRpc.ts` — `createPaymasterRpcHandler(config)`:
  pure JSON-RPC handler for `pm_getPaymasterStubData` (with
  `isFinal: true`) and `pm_getPaymasterData`. Pins chain (default
  688689), EntryPoint (default canonical v0.7) and policy
  (`policyId` or per-request `resolvePolicyId`); refuses mismatched
  `context.policyId`; enforces paymaster gas floors at construction
  (300k/650k defaults); optional `authorize` sponsor gate;
  injectable clock (chain time); data-URI sponsor icon enforced;
  JSON-RPC errors, never throws per-request.
  `buildPaymasterServiceCapability(url, context)` for EIP-5792
  `wallet_sendCalls`. Guide: `sdk/PAYMASTER_RPC.md` (shipped in the
  npm tarball `files`).
  Boundary stated in code and guide: hosting this does not
  authorize sponsorship — paymasterData is unsigned and anyone can
  construct it; the on-chain policy is the authorization.
- `sdk/src/bundler.ts` — `BundlerClient.chainId()`,
  `assertIdentity({chainId, entryPoint})` (chain checked first),
  `getUserOperationByHash()` with strict parsing (field-group
  rules, uint128 quantities, even-length bytes, pending nulls).
  `executeSponsoredCall` now calls `assertIdentity` with the
  configured chain + EntryPoint before building/reserving.
  Existing mock bundlers in tests gained `eth_chainId` answers;
  stub bundlers gained `assertIdentity`.

## Tests

New: `sdk/test/paymaster-rpc.test.ts` (9) and
`sdk/test/bundler-identity.test.ts` (10) — local/mock only, fixed
injected clock, no live bundler or wallet contacted; they prove
wire shape and refusal behaviour, not live interoperability.
Full SDK suite re-run clean: **445/445 tests, 26 files** (was
426/24; +19 new), typecheck clean. One earlier partial run showed
the `bundler-transport` backoff timing test failing under
shared-CPU load (`expected 196 to be greater than 345`, first poll
gap inflated by scheduling; poll code untouched) — it passed in
the full-suite run. Headline counts in README/CHANGELOG (SDK 426)
not edited here; integrator to sync to 445/26.
