# GasPass Dashboard — Component Inventory

Phase 8.5.79. Branch `phase-8579-ui-ux`. All paths under `app/src/`
unless noted. Line counts measured 2026-12-11 (HEAD `cfa1658` + S3
uncommitted work). "Owner" = who built / last substantially changed
it in this phase; pre-8.5.79 items are marked as such.

## 1. App shell

| File | Lines | Owner | Purpose |
|---|---|---|---|
| `App.tsx` | — | S1 + S3 | Hash routing (15 routes), query bar, demo/live banners, StatusBar, per-screen `ErrorBoundary` wrapping. |
| `components/Layout.tsx` | 568 | S1 (+S3 routes) | Sidebar (sections, collapse, mobile drawer), topnav (search, network pill, wallet, bell, mode pill, status, refresh, theme), breadcrumbs, `RouteId` / `NAV_ITEMS` / `ROUTE_TITLES`. |
| `components/StatusBar.tsx` | 60 | pre-8.5.79 | Adapter connection / verification / refresh status strip. |
| `theme.tsx` | 149 | S1 (+S3 token fix) | Theme + settings state (localStorage), `DESIGN_TOKENS`. |
| `index.css` | 746 | S1 (+S3) | All design tokens, layout, components, responsive rules, focus ring, reduced motion. |
| `config.ts` | 100 | pre-8.5.79 (+S3 comment fix) | Chain, RPC, explorer, contract addresses, data-source default. |
| `adapter.ts` | 604 | pre-8.5.79 | The single adapter interface every screen reads through. |
| `adapters/demoAdapter.ts` | 871 | pre-8.5.79 | Fixed sample data, labelled DEMO. |
| `adapters/liveAdapter.ts` | 953 | pre-8.5.79 (+S3 message fix) | viem reads; `unavailableReason` where no live source exists. |

## 2. Screens (15)

| Route | File | Lines | Owner | Notes |
|---|---|---|---|---|
| `#/overview` | `screens/Overview.tsx` | 721 | S1 | Budget hero, metric cards, quota meter, charts. |
| `#/sponsorship` | `screens/Sponsorship.tsx` | 363 | S1 | Sponsorship management. |
| `#/optimizer` | `screens/PolicyOptimizer.tsx` | 441 | S1 | Policy Engine; tighten-only recommendations. |
| `#/streams` | `screens/Streams.tsx` | 418 | S2 | Streams OFF state (honest empty state). |
| `#/reservations` | `screens/Reservations.tsx` | 508 | S2 | Reservations. |
| `#/transactions` | `screens/TransactionExplorer.tsx` | 525 | pre-8.5.79 (+S3 keyboard/button fixes) | UserOp table; rows focusable (Enter/Space opens detail); per-row Details View/Hide button; sessionStorage tx-hash prefill (S2). |
| `#/security` | `screens/SecurityCenter.tsx` | 632 | S2 | SecOps Security Center. |
| `#/trust` | `screens/Trust.tsx` | 344 | pre-8.5.79 | Trust & Reputation. |
| `#/analytics` | `screens/Analytics.tsx` | 222 | pre-8.5.79 (+S3 date range) | 7/14-day `SegmentedControl`; totals, chart, sparkline, table follow the range; never fetches more history (no indexer). |
| `#/intelligence` | `screens/SponsorIntelligence.tsx` | 342 | pre-8.5.79 | I1 accounting, budget, history, rejections, D2/detector (unavailable live). |
| `#/accounting` | `screens/Accounting.tsx` | 295 | S2 | Accounting Center — I1 reconciliation. |
| `#/developer` | `screens/DeveloperHub.tsx` | 470 | **S3 (new)** | 6 tabs; real SDK content only; read-only portal. |
| `#/proof` | `screens/ProofVerification.tsx` | 490 | **S3 (new)** | 5 tabs; computed reconciliation badges; every claim sourced. |
| `#/entitlements` | `screens/Entitlements.tsx` | 136 | pre-8.5.79 | Entitlements. |
| `#/settings` | `screens/Settings.tsx` | 249 | pre-8.5.79 (+S3) | Mode/RPC settings; "Live deployment (verified record)" card; reset dialog. |
| — | `screens/AttackReplay.tsx` | 185 | S2 | Attack Replay Center (linked from Security). |
| — | `screens/common.ts` | — | pre-8.5.79 | Shared screen helpers. |

## 3. Shared components

| File | Lines | Owner | Exports / purpose |
|---|---|---|---|
| `components/ui.tsx` | 554 | S1 (+S3) | `MetricCard`, `SourceBadge`, `SegmentedControl`, `ChartCard`, `Toasts`, `Dialog`, `Skeleton`, icons; S3 added `ErrorBoundary`, `CodeBlock`, `CopyButton`. |
| `components/charts.tsx` | 448 | S1 | `ChartStaleNote`, `ChartEmpty`, `CircularGauge`, `LinearQuotaMeter`, `DonutChart`, `StackedBudgetChart`, `LineChart`, `BarChart`. |
| `components/overviewCharts.tsx` | 104 | S1 | `CountBars`, `DistributionBar`, `phrsNumber`. |
| `components/visualizations.tsx` | 419 | S2 | `ActivityTimeline`, `EventHeatmap`, `ReconciliationPanel`, `NetworkDiagram` / `GasPassNetworkDiagram`, `CostComparisonChart`, `SnapshotBanner`. |

## 4. Data modules and pure logic

| File | Lines | Owner | Exports / purpose |
|---|---|---|---|
| `data/liveEvidence.ts` | 465 | S2 | `LIVE_OPS`, `LIVE_ADDRESSES`, `MONITOR_SNAPSHOT`, `OPEN_LIMITATIONS`, `opAccounting()`, `accountingTotals()`, `verifyLiveEvidence()`, gwei formatters, explorer helpers. |
| `data/liveEvidence.test.ts` | 191 | S2 | 82 checks. |
| `data/proofEvidence.ts` | 235 | **S3 (new)** | VerifyDeployment, B2, D1–D10, ledger headline, test evidence, gas benchmarks, contract sizes, deployment-contracts table, repo facts. |
| `data/proofEvidence.test.ts` | 167 | **S3 (new)** | 75 checks. |
| `data/sdkReference.ts` | 358 | **S3 (new)** | SDK API surface, template caps, DApp steps/proof/does-not-prove, network config, SDK error codes, code snippets. |
| `data/attackScenarios.ts` | 175 | S2 | Attack Replay scenarios. |
| `sponsorIntelligence.ts` | 204 | pre-8.5.79 | `computeBudgetUtilization`, `computeI1Status`, stream summarizers. |
| `sponsorIntelligence.test.ts` | — | pre-8.5.79 | 49 checks. |
| `policyOptimizer/engine.ts` | 512 | pre-8.5.79 | Tighten-only optimizer engine. |
| `policyOptimizer/engine.test.ts` | 413 | pre-8.5.79 | 19 checks. |
| `rejections.ts` | 384 | pre-8.5.79 | 35 real reasons + `UNKNOWN_ERROR` fallback; SDK enum 47 codes. |
| `rejections.test.ts` | — | pre-8.5.79 | 7 checks. |

## 5. Duplication and overlap (audited, not hidden)

- `charts.tsx` (S1) vs `visualizations.tsx` (S2): both render SVG
  charts, but no component is duplicated — they cover different
  screens. A future unification pass is possible; it was deliberately
  not attempted while S1/S2 were working in parallel.
- `liveEvidence.ts` (S2) vs `proofEvidence.ts` (S3): overlapping
  subject (live record) but different jobs — liveEvidence is the
  verified data + derivations the screens compute from; proofEvidence
  is the evidence-explorer record (verification results, D1–D10,
  test/gas tables). `ProofVerification.tsx` imports both and does not
  re-derive what `liveEvidence.ts` already computes.
- `Overview.tsx` budget hero vs `SponsorIntelligence.tsx` budget
  hero: same adapter data, different screens — intentional, not a
  duplicate component.

## 6. What was NOT added

- No new npm dependencies in this phase (`npm install`: "up to date").
- No new routes beyond `developer` and `proof` (plus S2's
  `accounting`, wired in by S1).
- No changes to contracts, no deployment, no chain transactions.
