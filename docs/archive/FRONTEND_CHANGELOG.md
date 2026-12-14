# GasPass Dashboard — Frontend Changelog (Phase 8.5.79)

Branch `phase-8579-ui-ux`, base `a0837db` (Phase 8.5.78 feature
expansion). Main repo HEAD unchanged at `91998ce`. Frontend only —
no contract changes, no deployment, no chain transactions.

## Commits on the branch

| Commit | Subject |
|---|---|
| `88409ee` | Phase 8.5.79 (S2): Streams OFF state, SecOps Security Center, Accounting Center, advanced SVG visualizations |
| `cfa1658` | Phase 8.5.79 (S1): design system + app shell + Overview/Sponsorship/Policy Engine |
| — (uncommitted) | Phase 8.5.79 (S3): Developer Hub, Proof & Verification, interaction/engineering fixes, docs, screenshots |

## S1 — Design system, shell, Overview / Sponsorship / Policies (`cfa1658`)

- Full token system in `src/index.css` + `DESIGN_TOKENS` in
  `src/theme.tsx`: dark palette (bg `#0B1020`, surface `#111B2D`,
  elevated `#151E31`, accent `#17C897`, secondary `#38BDF8`,
  warning `#F5B942`, critical `#F06464`, text `#F1F5F9`/`#94A3B8`,
  borders `#263449`) and a complete light variant; type, spacing,
  radius, and shadow scales.
- New primitives in `ui.tsx`: `MetricCard`, `SourceBadge` (onchain /
  demo / record / estimate / unavailable), `SegmentedControl`,
  `ChartCard` (chart/table toggle); new icons.
- New charts in `charts.tsx`: `ChartStaleNote`, `ChartEmpty`,
  `CircularGauge`, `LinearQuotaMeter`, `DonutChart`,
  `StackedBudgetChart`, `LineChart`, `BarChart`; new
  `components/overviewCharts.tsx` (`CountBars`, `DistributionBar`,
  `phrsNumber`).
- Shell: global search + breadcrumbs in `Layout.tsx`; nav renamed
  (Policies → "Policy Engine", Streams → "Gas Streams"), new
  "System" section, nav reordered; App footer updated to Phase
  8.5.79 with honest limitations.
- Overview / Sponsorship / Policy Engine screens rebuilt on the new
  system.

## S2 — Streams / Reservations / Security / Accounting, visualizations (`88409ee`)

- `src/data/liveEvidence.ts` (+ 82-check test): verified live-evidence
  module — `LIVE_OPS`, `LIVE_ADDRESSES`, `MONITOR_SNAPSHOT`,
  `OPEN_LIMITATIONS`, `opAccounting()`, `accountingTotals()`,
  `verifyLiveEvidence()`, gwei formatters, explorer helpers.
- `src/components/visualizations.tsx`: `ActivityTimeline`,
  `EventHeatmap`, `ReconciliationPanel`, `NetworkDiagram` /
  `GasPassNetworkDiagram`, `CostComparisonChart`, `SnapshotBanner`.
- `src/screens/Accounting.tsx` (new): Accounting Center — I1
  reconciliation.
- `SecurityCenter.tsx`: SecOps Security Center rebuild.
- `Streams.tsx`: honest streams-OFF state. `Reservations.tsx`:
  updates. `Analytics.tsx`: "Live evidence" section.
  `TransactionExplorer.tsx`: sessionStorage tx-hash prefill.
- `src/data/liveProofOps.ts`: brief-supplied op1/op2/op3 records
  (op1 `txHash: null` — the brief recorded no hash; the full op1
  hash is in the live-proof doc and on the Proof screen).

## S3 — Developer Hub, Proof & Verification, interaction & engineering (uncommitted)

### New files

- `app/src/screens/DeveloperHub.tsx` — 6 tabs (Quick start, API
  reference, Policy templates, Example DApp, Error reference with
  search + category filter, Network & eligibility); real SDK content
  only (`sdk/src/activation.ts`, templates, Phase 1 DApp).
- `app/src/screens/ProofVerification.tsx` — 5 tabs (Deployment,
  Live UserOps, Verification, Tests & gas, Open limitations);
  computed reconciliation badges; explorer links + copy buttons
  throughout.
- `app/src/data/sdkReference.ts` — SDK API surface, template caps,
  DApp steps/proof/does-not-prove, network config, SDK error codes,
  code snippets.
- `app/src/data/proofEvidence.ts` (+ `proofEvidence.test.ts`,
  75 checks) — VerifyDeployment 24/0/0, B2 P3 PASS / P4 9/9 MATCH,
  D1–D10, ledger headline, test evidence, gas benchmarks, contract
  sizes, deployment-contracts table, repo facts.
- `app/docs/screenshots/` — 11 real renders (see `UI_TEST_REPORT.md`).
- Deliverables (worktree root, copied to `~/workspace/8579-ui-ux/s3/`):
  `UI_DESIGN_SYSTEM.md`, `FRONTEND_ARCHITECTURE.md`,
  `COMPONENT_INVENTORY.md`, `DASHBOARD_GUIDE.md`,
  `ACCESSIBILITY_REPORT.md`, `UI_TEST_REPORT.md`,
  `FRONTEND_CHANGELOG.md` (this file).

### Modified files

- `app/src/components/ui.tsx` — `ErrorBoundary` (per-screen
  fallback + reload) and `CodeBlock` (copyable, wrapping code).
- `app/src/index.css` — `.code-block`, `.mode-pill` (demo
  dashed-amber / live green), `.evidence-source`; light-blue
  contrast hardening (`#0284C7` → `#0369A1`); topnav overflow fixes
  (mode pill dot-only ≤1180px, hidden ≤480px).
- `app/src/theme.tsx` — `DESIGN_TOKENS.light.secondaryAccent`
  `#0284C7` → `#0369A1` (kept in sync with the CSS).
- `app/src/components/Layout.tsx` — `developer` (Build section) and
  `proof` (Evidence section) routes; mode pill in the topnav.
- `app/src/App.tsx` — `developer` / `proof` routes; query bar hidden
  on Settings/Developer/Proof; every screen wrapped in its own
  `ErrorBoundary`; demo banner corrected and suppressed on
  Developer Hub / Proof & Verification (its text would be false
  there).
- `app/src/screens/Settings.tsx` — "No deployment exists yet"
  banner corrected; new "Live deployment (verified record)" card.
- `app/src/adapters/liveAdapter.ts` — UNCONFIGURED message corrected
  (a deployment exists; the stream controller has no live value).
- `app/src/config.ts` — address-policy comment corrected.
- `app/README.md` — header clarified (dashboard deploys nothing);
  screens table updated to 15 items; 35+1 rejection-count
  correction.
- `app/src/screens/Analytics.tsx` — 7/14-day date-range selector
  (`SegmentedControl`); totals/chart/sparkline/table follow the
  range; never fetches more history (no indexer).
- `app/src/screens/TransactionExplorer.tsx` — rows focusable
  (Tab, Enter/Space toggles detail, aria-label) + real Details
  View/Hide button per row.
- `app/src/screens/ProofVerification.tsx` — Foundry numbers
  formatted with `toLocaleString`.
- `app/src/data/proofEvidence.test.ts` — `process.exit(1)` →
  `throw` (app has no `@types/node`; established pattern).
- `app/package.json` — scripts `test:evidence` (S2's test, previously
  unwired) and `test:proof`.
- `app/DASHBOARD_GUIDE.md` — extended with Phase 8.5.79 sections
  (§6–§10: Developer Hub, Proof & Verification, demo/live
  separation, interaction quality, pointers).

### Fixes found by testing (all re-verified green)

1. Mobile (390px) and tablet (1024px) topnav horizontal overflow
   — mode pill responsive rules (§3 fixes in `ACCESSIBILITY_REPORT.md`).
2. Demo banner contradicting the Proof/Developer screens.
3. Unformatted Foundry numbers on the Proof screen.
4. Light secondary accent below WCAG AA for text.

## Verification (final state, 2026-12-11)

- `npm run typecheck`: clean, exit 0.
- `npm run build`: exit 0 (~4.4 s); JS 964.04 kB (gzip 267.85 kB),
  CSS 28.14 kB (gzip 6.40 kB); chunk-size warning only (pre-existing).
- Node tests: proof 75, evidence 82, optimizer 19, rejections 7,
  intelligence 49 — **232 checks, 0 failures**.
- Screenshot probe: 10/10 routes, 0 console errors, 0 failed
  requests, no page overflow at 360/390/768/1024/1440px.
- Interaction probe: 22/22 PASS, 0 page/console errors.

## Known open items (not fixed in this phase)

- Network-diagram label crowding on the Proof screen (S2's
  `GasPassNetworkDiagram`) — legible but crowded; SVG has
  `role="img"` + `aria-label` and the facts are in the adjacent
  table.
- `SpendBars` `preserveAspectRatio="none"` distortion (pre-existing,
  noted in 8.5.78).
- Single 964 kB JS chunk — route-level code-splitting is the next
  step, not done here.
- Light accent (4.65:1) and light demo-badge amber (4.51:1) are
  AA-passing floor values — do not lighten.
- No skip link (nav/landmark structure satisfies 2.4.1; a skip link
  would still be better).
- Worktree `deployments/atlantic-testnet.json` is still the unfilled
  template — the UI cites the verified record, but the file itself
  is a known honesty gap for the integrator/owner to close.
- Live-adapter path not exercised against Atlantic; no detector
  feed/indexer; no bundler locally (stated on the Proof screen).
