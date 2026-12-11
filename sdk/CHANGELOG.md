# Changelog — `gaspass-sdk`

## 0.1.1 — prepared, not yet published

Packaging and documentation only; no API or behaviour change is claimed
for this version until it is published and verified on the registry.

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
