# Changelog — `gaspass-sdk`

## 0.1.1 — prepared, not yet published

- ERC-7677 paymaster web-service adapter (`createPaymasterRpcHandler`,
  `buildPaymasterServiceCapability`, `PAYMASTER_RPC.md`): wallets can
  request GasPass sponsorship via `pm_getPaymasterStubData` /
  `pm_getPaymasterData`; stub is final (`isFinal: true`) because
  paymasterData carries no signature. Chain/EntryPoint/policy pinned.
- ERC-7769 bundler completeness: `BundlerClient.chainId()`,
  `assertIdentity({chainId, entryPoint})` (wired into
  `executeSponsoredCall` — EntryPoint-only checks cannot catch a
  wrong-chain bundler), and `getUserOperationByHash()`.

Not yet published or verified on the registry; entries below describe
the prepared tree only.

- Smart Sponsorship Policy Optimizer (`optimizeSponsorshipPolicy`,
  `POLICY_OPTIMIZER.md`): recommendation-only quota/cap tuning from
  observed usage via the runway forecast — pure/offline, never
  auto-modifies a limit, owner approval always required.
- Fixes: `formatRunwayForecast` bigint-exact for huge runways;
  `classifyBundlerError` reads AA reasons nested in `data` objects and
  no longer echoes non-integer RPC codes.

- npm metadata polish: expanded keywords (gasless, quota, agent /
  ai-agent, scoped-authorization, receipt-reconciliation, viem),
  homepage points at the hosted read-only dashboard
  (https://nsarosh.github.io/gaspass/).
- Tarball now also ships the SDK guides (`PREFLIGHT_CLI.md`,
  `RECONCILE.md`, `SIMULATION.md`, `EXPLAINABILITY.md`,
  `INTEGRATION_GUIDE.md`) and this changelog, so the offline
  preflight / reconcile / simulation documentation travels with the
  package instead of living only in the repository.
- README: npm / license / Node badges; stale live-proof and test-count
  copy corrected (5 live UserOps via direct `handleOps`, SDK suite
  372/372 as measured 2026-12-12).

## 0.1.0 — 2026-12-12

- First public release on npm as `gaspass-sdk`
  (`npm install gaspass-sdk`; preflight CLI via `npx gaspass-preflight`).
- ERC-4337 gas sponsorship on Pharos Atlantic Testnet (chain ID 688689):
  policy simulation, quota explainability, wei-exact receipt
  reconciliation, preflight-guard CLI, agent-scoped sponsorship.
- Honest limits at release: no public bundler for Atlantic (bundler
  transport mock-proven only), live native willPay sponsorship
  organizer-gated and not performed. See README "Limitations".
