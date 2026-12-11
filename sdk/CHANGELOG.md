# Changelog — `gaspass-sdk`

## Unreleased

- Fix `gaspass-preflight` bin silently doing nothing when invoked via
  the `node_modules/.bin` symlink (`npx gaspass-preflight`): the
  invoked-as-script check now resolves symlinks (`realpathSync`).
  Affects published 0.1.0/0.1.1; workaround until the next release:
  `node node_modules/gaspass-sdk/bin/preflight.js ...`.

## 0.1.1 — 2026-12-12

- Sponsorship runway forecast (`forecastSponsorshipRunway`,
  `formatRunwayForecast`, `FORECAST.md`): burn rate, runway alerts and
  top-up sizing from observed spend — pure/offline.
- Agent-scoped sponsorship workflow (`agentSponsorship` exports:
  dedicated policy per agent, grant binding/subset checks, audit
  records) carried forward and re-verified in this release.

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
  package instead of living only in the repository; `FORECAST.md` and
  `POLICY_OPTIMIZER.md` ship too.
- README: npm / license / Node badges; stale live-proof and test-count
  copy corrected (5 live UserOps via direct `handleOps`, SDK suite
  426/426 as measured 2026-12-12).

## 0.1.0 — 2026-12-12

- First public release on npm as `gaspass-sdk`
  (`npm install gaspass-sdk`; preflight CLI via `npx gaspass-preflight`).
- ERC-4337 gas sponsorship on Pharos Atlantic Testnet (chain ID 688689):
  policy simulation, quota explainability, wei-exact receipt
  reconciliation, preflight-guard CLI, agent-scoped sponsorship.
- Honest limits at release: no public bundler for Atlantic (bundler
  transport mock-proven only), live native willPay sponsorship
  organizer-gated and not performed. See README "Limitations".
