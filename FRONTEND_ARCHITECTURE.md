# GasPass Dashboard — Frontend Architecture

Phase 8.5.79. Branch `phase-8579-ui-ux` (base `a0837db`). App package
`@pharos-gaspass/dashboard` in `app/`.

## 1. Stack

| Layer | Choice |
|---|---|
| Build | Vite 6 |
| UI | React 19 + TypeScript 5.7 (strict) |
| Chain reads | viem 2.37 |
| Routing | Hash routing (`#/route`) in `App.tsx` — no router dependency |
| Tests | Node test files run directly with `node` (`src/**/*.test.ts`, local `check` helpers — the app has no `@types/node`, so tests throw instead of `process.exit`) |
| Fonts | Geist Sans / Inter (bundled woff/woff2) |

No new dependencies were added in this phase. Production bundle:
`dist/assets/index-*.js` 964.04 kB (267.85 kB gzip), CSS 28.14 kB
(6.40 kB gzip). Vite warns the JS chunk exceeds 500 kB (viem); this
is pre-existing and accepted for a local read-only dashboard — see
§7.

## 2. Routing and screens

`App.tsx` maps a hash to one of 15 screens, each wrapped in its own
`ErrorBoundary` (S3). `Layout.tsx` owns `RouteId`, `NAV_ITEMS`, and
`ROUTE_TITLES`.

| Route | Screen | Owner |
|---|---|---|
| `#/overview` | Overview (budget hero, metrics, quota meter) | S1 |
| `#/sponsorship` | Sponsorship | S1 |
| `#/optimizer` | Policy Engine (Policy Optimizer) | S1 |
| `#/streams` | Gas Streams (streams OFF state) | S2 |
| `#/reservations` | Reservations | S2 |
| `#/transactions` | Transaction Explorer | S3 fixes |
| `#/security` | Security Center (SecOps) | S2 |
| `#/trust` | Trust & Reputation | pre-8.5.79 |
| `#/analytics` | Analytics (date-range selector) | S3 fixes |
| `#/intelligence` | Sponsor Intelligence (I1 accounting) | pre-8.5.79 |
| `#/accounting` | Accounting Center (I1 reconciliation) | S2 |
| `#/developer` | Developer Hub | **S3 (new)** |
| `#/proof` | Proof & Verification | **S3 (new)** |
| `#/entitlements` | Entitlements | pre-8.5.79 |
| `#/settings` | Settings (mode, RPC, live deployment record) | S3 fixes |

Unknown hashes fall back to `#/overview`. The query bar (policy /
user / stream inputs) is hidden on Settings, Developer Hub, and
Proof & Verification — those screens do not query the adapter.

## 3. The adapter seam (single data boundary)

`src/adapter.ts` exposes one interface; screens never touch viem or
an RPC directly.

- `demoAdapter.ts` (871 lines) — fixed sample data, labelled DEMO
  everywhere. `getSponsorIntelligence`, `listTransactions`,
  `getBudget`, `getQuota`, `listSecurityEvents`, `getStream`, etc.
- `liveAdapter.ts` (953 lines) — viem reads against the configured
  Atlantic contracts. Returns `unavailableReason` where there is no
  live source (D2 fallback events, detector alerts, bundler data).
  **The live-adapter path has not been exercised against Atlantic
  in this phase** — see §6.
- `src/config.ts` — contract addresses, chain 688689, RPC
  `https://atlantic.dplabs-internal.com`, explorer
  `https://atlantic.pharosscan.xyz`. **Honesty gap:** the worktree's
  `deployments/atlantic-testnet.json` is still the unfilled template
  (all addresses null); the filled live record lives in the main
  repo's uncommitted file. The UI cites the verified record, not the
  template — see `ProofVerification.tsx` and `proofEvidence.ts`.

Settings (theme, data source, RPC override) persist in localStorage
(`gaspass-theme`, `gaspass-data-source`, `gaspass-rpc-url`) via
`src/theme.tsx` (`loadTheme`, `loadDataSource`, `loadRpcOverride`).
Theme defaults to dark; data source defaults to the config value
(demo).

## 4. Data modules (pure, testable)

| Module | Contents |
|---|---|
| `src/data/liveEvidence.ts` (S2) | Verified live-evidence data + derivations: `LIVE_OPS`, `LIVE_ADDRESSES`, `MONITOR_SNAPSHOT`, `OPEN_LIMITATIONS`, `opAccounting()`, `accountingTotals()`, `verifyLiveEvidence()`, gwei formatters, explorer URL helpers. 82 checks. |
| `src/data/proofEvidence.ts` (S3, new) | VerifyDeployment 24/0/0, B2 (P3 PASS, P4 9/9 MATCH), D1–D10, proof-ledger headline (169 ids, P61/C50/NP14/R17/S13/D14, verdict FAIL), test evidence (Foundry 1,430/56/2; quota-proof 53/53; scenarios 16/16; SDK vitest 155/155), gas benchmarks, contract sizes, deployment-contracts table, repo facts. 75 checks. |
| `src/data/sdkReference.ts` (S3, new) | SDK API surface, policy-template caps, gasless-DApp steps/proof/does-not-prove, network config, SDK error codes, install/quick-start/eligibility snippets. Copied from `sdk/src/activation.ts`, templates, and the Phase 1 DApp — no invented API surface. |
| `src/sponsorIntelligence.ts` | Pure derivations (`computeBudgetUtilization`, `computeI1Status`, …). 49 checks. |
| `src/policyOptimizer/engine.ts` | Tighten-only optimizer engine. 19 checks. |
| `src/rejections.ts` | 35 real rejection reasons + 1 fallback `UNKNOWN_ERROR` (36 `code:` entries); SDK enum 47 codes. 7 checks. |

## 5. New screens (S3)

### Developer Hub (`src/screens/DeveloperHub.tsx`, 6 tabs)

Quick start (workflow diagram + "what each side pays" + install),
API reference, Policy templates (demo / conservative /
daily-allowance caps verbatim from `sdk/src/activation.ts`),
Example DApp (5 steps + measured local results + what it does NOT
prove), Error reference (search + category filter over the 35+1
rejection reasons and the SDK error codes), Network & eligibility
(chain 688689, RPC, explorer, "no public bundler for Pharos
Atlantic"). Read-only portal: it documents the SDK, never executes
SDK calls, never touches a wallet, never sends a transaction. Takes
no adapter props.

### Proof & Verification (`src/screens/ProofVerification.tsx`, 5 tabs)

Deployment (contracts table + system topology diagram), Live
UserOps (op1 failed / op2 / op3 with explorer links, copy buttons,
and computed — not hardcoded — reconciliation badges), Verification
(VerifyDeployment 24/0/0, B2, D1–D10), Tests & gas (Foundry,
quota-proof, SDK, gas benchmarks, contract sizes), Open limitations
(the honest list: QuotaEngine fully-configured never fed, D2/detector
unavailable, no bundler, no indexer, live-adapter path unexercised,
deployment template unfilled in this worktree). Reuses S2's
`ReconciliationPanel`, `CostComparisonChart`, `SnapshotBanner`,
`GasPassNetworkDiagram`. Every claim carries an `.evidence-source`
line naming the repo file / report it came from.

## 6. Honest limitations (carried into the UI, not hidden)

- Live UserOps are ONLY op1 (failed, block 34,355,831), op2 (unit,
  block 34,356,572, tx `0xa201…8084`), op3 (singleton, block
  34,356,647, tx `0xe929…f195`). No invented transaction history.
- I1 proven live wei-exact for both ops; PostOpRevertReason live
  decoding NOT proven (0 events in all scans). Streams OFF.
  Fully-configured QuotaEngine never fed / never passes validation
  (owner decision pending). D2 fallback events + detector alerts
  UNAVAILABLE live. No detector feed/indexer; no bundler locally.
- Dashboard live-adapter path not exercised against Atlantic.
- Monitor snapshot is point-in-time (pinned block 34,357,252,
  2026-12-11 ~04:04 Dhaka), not a live feed.

## 7. Known engineering notes

- **Bundle size.** The single JS chunk is 964 kB (268 kB gzip);
  Vite warns about the 500 kB limit. Cause: viem + the whole app in
  one chunk. Code-splitting per route (`import()`) is the obvious
  next step; it was not done in this phase because the dashboard is
  a local read-only tool and the split would touch the router. Noted
  here, not hidden.
- **No duplicated components.** Charts live in `charts.tsx` /
  `overviewCharts.tsx` / `visualizations.tsx` by owner; primitives
  in `ui.tsx`. S2's `visualizations.tsx` and S1's `charts.tsx` overlap
  in kind (both draw SVG charts) but not in component — a future
  pass could unify them; they were kept separate in this phase to
  avoid rewriting in-progress work.
- **No console errors** on any of the 10 probed routes (see
  `UI_TEST_REPORT.md`).
- **SpendBars `preserveAspectRatio="none"`** distortion (noted in
  the 8.5.78 audit) is still present — left as-is, noted in
  `ACCESSIBILITY_REPORT.md`.

## 8. How to run

```bash
cd app
npm install        # up to date, no new deps in this phase
npm run typecheck  # tsc --noEmit, must be clean
npm run build      # vite build -> dist/
npm run test:optimizer test:rejections test:intelligence test:evidence test:proof
npx vite preview --port 4173   # serve dist/ for screenshots / manual checks
```

See `UI_TEST_REPORT.md` for the exact commands and outputs of the
full battery as run on 2026-12-11.
