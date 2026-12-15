# GasPass Dashboard (Phase 8.5.81)

> **Historical snapshot — not the current dashboard record.**
> This file describes the Phase 8.5.81 dashboard era and is kept
> as history. Its era details below (for example the dark-mode
> design description, 16 sidebar items, op1–op4 proof scope, and
> the 235/235 app battery) are **not current claims** and must
> not be read as the present state. For current counts and proof
> scope use the root `README.md` (app 2,090/2,090, 13 native
> sponsored transactions) and `docs/LIMITATIONS.md` (including
> R-23 status by unit).

Read-only inspection dashboard for GasPass gas sponsorship on Pharos
Atlantic Testnet. Local development only: **the dashboard deploys nothing; no wallet,
no private keys, no transactions**. A verified GasPass deployment exists on Atlantic
(commit 91998ce, singleton + unit funded and live since 2026-12-10/11) — see the Proof
& Verification Center.

## Stack

Vite 6 + React 19 + TypeScript (strict) + viem. No chart library
(hand-rolled SVG), no router (hash routing in `App.tsx`). Design tokens
in `src/index.css` implement the v3 light editorial navy identity
(light default + deep-navy dark mode, persisted in localStorage; Geist Sans with system-font fallback (Inter removed 2026-12-11; font payload 519,436 → 300,924 B)).

Stack choice: Vite + React + TS is the standard minimal choice for a
read-only inspection dashboard — no SSR, no state library, no UI
framework. All styling is CSS variables in one file (`src/index.css`):
the v3 light editorial navy palette (light default: paper #EEF0F4,
white sidebar/surface, ink #0B0D12, navy brand #2B4BFF; dark
retained: ground #0B0D12, surface #131826, brand #7FA6FF; state
green/amber/red and AI violet stay semantic) — no hardcoded
colors in components outside the token blocks and the hero. See `docs/DESIGN_SYSTEM.md` for the
token map and WCAG contrast table. Fonts are
bundled locally via @fontsource so the dashboard works offline.

## Run

Requires Node ≥ 22.18 (declared in `package.json` engines).

```sh
cd app
npm install   # once; may need network access
npm run dev      # http://127.0.0.1:5173
npm run build    # tsc + vite build
npm run typecheck
```

Regenerate ABIs after any contract change (run `forge build` in the
project root first):

```sh
npm run generate:abis
```

## Data source

- **Live (hosted production default, `VITE_DATA_SOURCE=live` in
  `.env.production`)**: read-only viem calls via `LiveAdapter`
  against the public Atlantic RPC. Core reads need
  `VITE_REGISTRY_ADDRESS`, `VITE_PAYMASTER_ADDRESS` and
  `VITE_NFT_ADDRESS`; a read whose contract is not configured throws
  UNCONFIGURED for that read only — the stream controller (streams
  OFF, none deployed) and trust registry (none deployed) never block
  core live reads. RPC failure shows NOT CONNECTED / UNKNOWN, never
  fake live data. RPC defaults to the public Atlantic endpoint;
  overridable with `VITE_RPC_URL` / `VITE_CHAIN_ID`. There is **no
  public bundler for Pharos Atlantic**; the dashboard never claims one
  exists and never needs one (reads only).
- **Demo (`VITE_DATA_SOURCE=demo`, or the Settings toggle)**: fixed
  sample data from `DemoAdapter`. Never touches the network. Every
  screen shows a DEMO DATA banner; demo values are labelled DEMO.
  Unset/invalid `VITE_DATA_SOURCE` fails closed to demo (local dev).

Copy `.env.example` to `.env` and fill in locally. Never commit `.env`.

## Screens (sidebar, 16 items + honest 404 — Phase 8.5.81)

| Route | Screen | Owner |
|---|---|---|
| Overview | Budget availability (hero), streams, rejected requests, security status, utilization chart | Sergeant 1 |
| Sponsorship | Sponsor account, activation status, paymaster deposit, limits, history | Sergeant 1 |
| Policies | Policy Engine — caps, quotas, rate limits, allowlists, draft + summary (apply disabled: read-only build) | Sergeant 1 |
| Streams | Gas Streams — state, accrued/remaining quota, lifecycle | Sergeant 1 |
| Entitlements | Entitlement validity + eligibility | Sergeant 1 |
| Transactions | **Transaction Explorer** — UserOp lifecycle (submitted → validated → included → settled), validation + postOp gas, sponsor cost, rejection reason | Sergeant 2 |
| Reservations | Reservation Monitor — committed quota, settlement, races | Sergeant 2 (Feature 2) |
| Security Center | Rejection reference (35 reasons + 1 fallback), security events, circuit breaker, attack replay | Shared (S1 shell, S2 data) |
| Trust | Trust & Reputation — rule-based trust, no numeric score | Sergeant 2 (Feature 3) |
| Analytics | Utilization series + live-evidence cost comparison (7/14-day range) | Sergeant 1 + S2 (8.5.79) |
| Sponsor Intelligence | Budget, history, rejections, streams, and I1 accounting — read-only | Sergeant 2 (Feature 4) |
| Accounting | Accounting Center — I1 reconciliation (realised, unspent reserve, settled cost) | Sergeant 2 (8.5.79) |
| Policy Optimizer | Current vs recommended policy, budget/spend projections, risk indicators, Apply (local draft only) / Reject — never auto-applies | Sergeant 1 (Feature 1) |
| Developer Hub | SDK install, quick start, API reference, templates, example DApp, error reference, network config, eligibility | Sergeant 3 (8.5.79) |
| Proof & Verification | Deployment addresses, live UserOps (op1–op4; op4 real target call, direct handleOps), VerifyDeployment 24/0/0, B2 P3/P4, D1–D10, tests, gas, open limitations | Sergeant 3 (8.5.79) |
| Settings | Data source, RPC override, theme, live deployment record | Sergeant 1 + S3 (8.5.79) |

The Developer Hub and Proof & Verification Center show documentation / the verified
live record and need no adapter data — the shared query bar is hidden on both. The
rejection count is 35 real reasons + 1 fallback (`src/rejections.ts`); the README's
older "31 + 1" figure predates the Phase 8.4 reservation-check additions.

## The single seam

All data flows through `GasPassAdapter` (`src/adapter.ts`). No screen
imports viem, calls an RPC, or touches an ABI directly. Two
implementations: `DemoAdapter` and `LiveAdapter`. Failures are
`AdapterError`s rendered explicitly — never blank, never zero-filled.

Sergeant 2 additions to the seam (documented in `adapter.ts`):
`getDefenderStatus()`, `getSpendRate()`, `getFailureRate()`,
`getTransactionByHash()`, plus nullable gas fields on
`TransactionRecord` (validation/postOp gas are not separately
observable from EntryPoint logs — see below).

## Rejection reasons — 35 + 1 fallback = 36 codes

`src/rejections.ts` is the canonical reference: 35 real rejection
reasons + `UNKNOWN_ERROR` as the fallback (the older "31 + 1" figure
predates the Phase 8.4 reservation-check additions).
`src/rejections-reconciliation.ts` (Sergeant 2) maps every code to the
contract error name(s) that decode to it and lists the 42 contract
error declarations the SDK does **not** map (admin / policy-creation /
stream-admin path only — they decode as UNKNOWN_ERROR by design).
The Phase 7 briefs say "31" — that is the count of real reasons; the
SDK defines 32 codes including the fallback.

## Data-integrity rules enforced

- **Never fabricate live data.** Demo data is labelled DEMO on every
  screen; live mode shows connection + verification status
  (StatusStrip) next to the data.
- **Preflight ≠ on-chain.** A preflight rejection (refused by
  `validatePaymasterUserOp` / the bundler, never included, sponsor
  charged 0) is never shown as an on-chain rejection (included but
  reverted, sponsor charged). A receipt timeout is never shown as a
  rejection — inclusion is UNKNOWN.
- **Security state is never "Protected" when unknown.** Demo mode,
  unverified live mode, or a disconnected RPC all render UNKNOWN.
- **Gas honesty.** Actual validation and postOp gas are not separately
  observable from EntryPoint logs — only declared limits (in the UserOp
  / bundler receipt) and the totals (`UserOperationEvent`
  actualGasCost/actualGasUsed, `SpendSettled` split). Live lookups
  report them as "Not available", never estimated. Demo rows carry
  illustrative DEMO values.
- **Settlement gap.** `SpendSettled` stream + base portions sum to the
  settlement's own actualGasCost (measured *into* postOp), which is
  smaller than the `UserOperationEvent` actualGasCost (measured *after*
  postOp). The difference is postOp gas + trailing EntryPoint overhead,
  charged to the paymaster but never recorded in either quota ledger
  (~39% unrecorded on the local anvil run — sdk/README.md). The
  dashboard reports both numbers rather than hiding the gap.
- **History needs an indexer.** In live mode, transaction / event /
  policy-history / utilization lists resolve to an explicit
  "unavailable — no indexer" empty state, never invented rows. The one
  exception is `getTransactionByHash`, a bounded point lookup via
  indexed `UserOperationEvent` + `SpendSettled` logs.
- **No hardcoded deployment addresses.** Atlantic network facts
  (chain 688689, public RPC, canonical EntryPoint v0.7.0) have verified
  defaults; deployment addresses are config-only.
- **Live reads are read-only RPC only** — the hosted build defaults
  to live reads of the configured Atlantic contracts; LIVE labels
  appear only where a value was actually read, RPC failure shows
  NOT CONNECTED / UNKNOWN, and stream/trust/detector/history areas
  stay UNCONFIGURED / unavailable rather than invented.
- **Owner decisions stand**: MED-1 is an accepted bound (B-1:1);
  the QuotaEngine is advisory-only and the fully-configured engine is
  not validated; R-23 remains OPEN and disclosed; streams are OFF.

## Policy Optimizer (Feature 1)

Route `#/optimizer` (sidebar: Insights → Policy Optimizer). Off-chain and
advisory only: the pure engine (`src/policyOptimizer/engine.ts`) reads the
current policy, budget, quota and utilization series through the adapter
seam and recommends safer per-transaction and daily quotas (2.00x mean cost
per tx, 1.25x busiest day, 2.00x cumulative user spend, budget = spent +
30-day projection + 10% headroom, never below spent + reserved). It only
ever tightens — never loosens — and never changes `maxGasPerTx` (no gas
price is measured). Current values are labelled MEASURED; 30-day
projections, runway and every recommendation are labelled ESTIMATE. In live
mode the utilization series is unavailable (no indexer), so run-rate output
is withheld with an explicit reason, never invented; in demo mode inputs
are DEMO sample data and projections are estimates from that sample.

**Apply never writes on-chain.** It opens a confirmation dialog stating
that applying only saves a local draft (localStorage); the sponsor must
submit the registry update from their wallet. **Reject** discards the
recommendations. No write path or wallet connection exists. Tests:
`npm run test:optimizer` (19 tests, no framework — plain `node`).
Full app battery: 235/235 (`test:optimizer` 19 + `test:rejections` 7 +
`test:intelligence` 49 + `test:evidence` 84 + `test:proof` 76).

## Attack Replay Center

`src/screens/AttackReplay.tsx` + `src/data/attackScenarios.ts`
(Sergeant 2, rendered as a Security Center tab). Six reproducible
scenarios — cancelled-stream fallback (R-1), expired entitlement,
wrong token, quota exhaustion, per-tx cap violation, postOp accounting
+ budget exhaustion — each as Attack Attempt → Validation →
Decision → Rejection Reason → Budget Impact, with an animated
step-through of the §2.2 validation checks. All runs are LOCAL
SIMULATIONS: no UserOp is built, nothing is sent, no funds move, and
a simulation is never presented as on-chain proof of prevention.

## Verification status

Phase 8.5.81 final A-Z pass (S2): app battery 235/235, typecheck
exit 0, build exit 0 with route-level code splitting (index +
vendor + per-route chunks). Rendered-UI probes (Playwright/Chromium)
cover every route at desktop/tablet/mobile in dark and light themes:
no horizontal overflow, no console errors, keyboard paths verified.
Fresh screenshots live in `docs/screenshots/` with
`screenshot-report.json`. See `DASHBOARD_GUIDE.md` §11.

One-line type fix applied to Sergeant 2's `TransactionExplorer.tsx`
(`list.data?.items[0]?.userOpHash ?? ''`) — a null-narrowing fix so the
build passes; no behaviour change.

## ABI drift — regenerated 2026-12-07

Re-running `forge build` + `npm run generate:abis` at the end of this
build picked up Sergeant 3's Finding 1 (postOp gas accounting) changes to
`GasPassPaymaster.sol` (`POST_OP_GAS_FLOOR` / `VALIDATION_GAS_FLOOR`,
`PmPostOpGasTooLow` / `PmVerificationGasTooLow`,
`actualUserOpFeePerGas` / `postOpGasReserveCost`; paymaster ABI
90 → 94 entries). `src/abis.generated.ts` is current and the dashboard
rebuilds clean against it. **The SDK's generated ABIs
(`sdk/src/abis.generated.ts`, `sdk/src/inspection-abis.generated.ts`)
are now stale against these contract changes and need their own
regeneration.**

## Hosted demo build (GitHub Pages, Phase 8.5.99)

The dashboard can be built for the GitHub Pages project site
(`https://nsarosh.github.io/gaspass/`) without changing local dev or CI:

- Base path is env-driven: `VITE_BASE_PATH=/gaspass/ npm run build`
  (see `vite.config.ts`). Unset/malformed values default to `/`, so
  `npm run dev`, `npm run preview` and the CI app build are unchanged.
  The Pages workflow sets `VITE_BASE_PATH` in the shell; it is
  deliberately absent from `.env.production`.
- Routing is hash-based (`#/policies`, …), so deep links/refreshes
  never request a subpath and cannot 404 on Pages. The build also
  emits `dist/404.html` as a copy of `index.html` for non-hash paths.
- Production builds load the committed PUBLIC config in
  `.env.production` (LIVE data source by default — read-only calls
  to the public Atlantic RPC; deployed registry / singleton
  paymaster / NFT addresses from `deployments/atlantic-testnet.json`;
  stream + trust registry empty because no deployment exists, so
  those reads report UNCONFIGURED instead of inventing data). No
  secrets: every `VITE_*` value is public in the bundle. Demo/sample
  data remains a Settings toggle, labelled DEMO; a saved visitor
  choice wins over the build default. There is no wallet connect,
  signing, or transaction code in the app at all.
