# GasPass Dashboard — UI Test Report

> **8.5.81 status update (2026-12-11):** counts below are historical
> (Phase 8.5.79). The app battery after the 8.5.80 UI fixes is
> 235/235 with WCAG 2.2 AA PASS (no screen-reader session); the live
> paymaster is 23,520 B (1,056 B margin — the 24,562 B / 14 B figure
> below was stale and is retired); settled Foundry baseline is
> 1,437/56/2. Current status: `SUBMISSION_README.md` (app counts
> pending coordinator final integration in 8.5.81).


Phase 8.5.79. Run 2026-12-11 by Sergeant 3 in
`~/workspace/8579-ui-ux/worktree/app`. No tests were weakened or
deleted to obtain these results. The only test-file change in this
phase is the `process.exit(1)` → `throw` fix in
`src/data/proofEvidence.test.ts` (the app has no `@types/node`; the
throw pattern is the established one in `sponsorIntelligence.test.ts`
and `rejections.test.ts`).

## 1. Full battery (final run, after all fixes)

| Command | Result |
|---|---|
| `npm run typecheck` (`tsc -p tsconfig.json --noEmit`) | **clean, exit 0** |
| `npm run build` (`vite build`) | **exit 0, built in ~4.4 s** — `dist/assets/index-*.js` 964.04 kB (gzip 267.85 kB), CSS 28.14 kB (gzip 6.40 kB). One warning only: chunk > 500 kB (viem; pre-existing, see `FRONTEND_ARCHITECTURE.md` §7). |
| `npm run test:proof` (`node src/data/proofEvidence.test.ts`) | **75 checks passed** — VerifyDeployment 24/0/0, B2 P3 PASS / P4 9/9 MATCH, D1–D10 complete (D-3 R, D-6 NP kept), Foundry 1,430/56/2, full-op gas split sums, live paymaster 23,520 B (1,056 B margin; corrected 8.5.81). |
| `npm run test:evidence` (`node src/data/liveEvidence.test.ts`) | **82 checks passed** — I1 identity holds for op2/op3 (realised 1,321,654 gwei + unspent 497,758 gwei = settled 1,819,412 gwei), monitor HEALTHY storm 1/10. |
| `npm run test:optimizer` (`node src/policyOptimizer/engine.test.ts`) | **19 passed, 0 failed** |
| `npm run test:rejections` (`node src/rejections.test.ts`) | **7 passed, 0 failed** |
| `npm run test:intelligence` (`node src/sponsorIntelligence.test.ts`) | **49 passed, 0 failed** |

**Total: 232 node checks, 0 failures.** `npm install` reported
"up to date" (no new dependencies). Contract-side tests (Foundry
1,430/56/2, quota-proof 53/53, scenarios 16/16, SDK vitest 155/155)
were not re-run here — they are recorded as evidence on the Proof
screen (`Tests & gas` tab) from the Phase 8.5.78 reports; the app
battery above is this phase's scope.

## 2. Screenshot probe (production build + `vite preview`)

Tool: Playwright-core + cached headless Chromium
(`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`),
`--no-sandbox`. Script: `/tmp/shot/shot.mjs` (kept outside the
worktree; outputs in `app/docs/screenshots/` +
`~/workspace/8579-ui-ux/s3/screenshots/`).

10 routes, each checked for `h1`, horizontal overflow, console
errors, and failed requests:

| Shot | Route | Theme | Viewport | Result |
|---|---|---|---|---|
| 01-overview-dark | `#/overview` | dark | 1440×900 | PASS — 0 console errors, 0 failed requests, no overflow |
| 02-sponsorship-dark | `#/sponsorship` | dark | 1440×900 | PASS |
| 03-policy-engine-dark | `#/optimizer` | dark | 1440×900 | PASS |
| 04-security-center-dark | `#/security` | dark | 1440×900 | PASS |
| 05-accounting-dark | `#/intelligence` | dark | 1440×900 | PASS |
| 05-accounting-center-dark | `#/accounting` | dark | 1440×900 | PASS — 0 errors, no overflow (separate one-off capture) |
| 06-developer-hub-dark | `#/developer` | dark | 1440×900 | PASS |
| 07-proof-verification-dark | `#/proof` | dark | 1440×900 | PASS |
| 08-overview-mobile | `#/overview` | dark | 390×844 | PASS after §4 fix (was overflowing) |
| 09-overview-light | `#/overview` | light | 1440×900 | PASS |
| 10-proof-mobile | `#/proof` | dark | 390×844 | PASS after §4 fix (was overflowing) |

**10/10 routes clean** on the final run (plus the Accounting Center
one-off). All 11 PNGs are real renders of the built app — none
fabricated. `screenshot-report.json` sits next to them.

## 3. Interaction probe (Playwright, 22 checks)

Script: `/tmp/shot/interact.mjs` (+ `/tmp/shot/reprobe.mjs` for
three first-run mismatches that turned out to be probe artifacts —
see notes). Final result: **22/22 PASS, 0 page/console errors.**

- Developer Hub: API tab shows `buildPolicyFromTemplate`; templates
  show `conservative`; Example DApp shows 5 steps; error search
  `QUOTA_EXCEEDED` filters the rejection table to 1 row; Network tab
  shows chain 688689; copy button shows a toast.
- Proof & Verification: UserOps tab shows op2 tx `0xa2015281`;
  reconciliation badge "Reconciled (computed)" present;
  Verification tab shows D-3 REFUTED; Tests & gas shows "1,430
  passed"; Open limitations shows the QuotaEngine item; Deployment
  shows the registry address.
- Analytics: switching 14 days → 7 days changes totals (145.2 →
  85.9 PHRS) and the label updates to "Spend (7 days)".
- Transactions: Enter on a focused row opens the lifecycle detail
  ("Gas & sponsor cost"); each row has a Details View button.
- Settings: live-deployment record card present; theme Light/Dark
  switch works and persists; reset dialog opens and closes on
  Escape.
- Mobile (390px): drawer opens, Developer Hub navigation works,
  `h1` becomes "Developer Hub".

Probe-artifact notes (first run, not app bugs): the error-search
count initially counted both tables on the tab (rejection reasons
+ SDK codes); the Foundry check failed because the number was
unformatted ("1430" — fixed, see §4); the tx-row check looked for
an `aria-label` as visible text (re-probed with the visible
"Gas & sponsor cost" heading — passes).

## 4. Overflow probes (Playwright)

| Width | Routes | Before fix | After fix |
|---|---|---|---|
| 360px | overview, proof, developer, transactions | clean | clean |
| 390px | 10-route set | **overflow** — topnav theme button 14px past viewport (`scrollWidth` 404) | clean (`scrollWidth == clientWidth`) |
| 768px | overview, proof, developer, transactions | clean | clean |
| 1024px | overview, proof, developer, transactions | **overflow** — theme button 61px past viewport (`scrollWidth` 1085) | clean |
| 1440px | 10-route set | clean | clean |

Root cause (both): the topnav's intrinsic width (hamburger/title +
search + net pill + mode pill + status + refresh + theme) exceeded
the viewport in the mobile and tablet bands. Fix: mode pill hidden
≤480px, dot-only ≤1180px (was ≤880px). The mode remains visible in
the breadcrumb and StatusStrip at every width. Wide tables and tab
rows scroll inside their own containers (`.table-wrap`,
`.tabs` with `overflow-x: auto`) — contained scroll, not page
overflow.

## 5. Accessibility probe (summary)

Full detail in `ACCESSIBILITY_REPORT.md`. Headlines: 13 contrast
pairs computed from the exact tokens — all PASS AA (tightest: light
accent 4.65:1, light demo badge 4.51:1); light secondary accent fixed
`#0284C7` (3.75:1) → `#0369A1` (5.43:1); 5 routes probed — 0 unnamed
buttons, 0 unlabeled inputs, 0 images without `alt`, exactly one
`h1` each, `lang="en"`, `:focus-visible` ring present,
`prefers-reduced-motion` respected.

## 6. Fixes made during testing (all re-verified)

1. `proofEvidence.test.ts`: `process.exit(1)` → `throw` (no
   `@types/node` in the app; established pattern).
2. Mobile/tablet topnav overflow (§4).
3. Demo banner suppressed on Developer Hub / Proof & Verification
   (its "every value is sample data" text was false there; spotted
   during screenshot review).
4. Foundry numbers formatted with `toLocaleString` on the Proof
   screen.
5. Light-blue contrast hardening (§5).

Each fix was followed by a full re-run: typecheck + build + all 5
node test scripts + the 10-route screenshot probe + the overflow
probes. Final state is the state reported in §1–§2.

## 7. Not tested (out of scope / honest gaps)

- **Live-adapter path against Atlantic** — not exercised in this
  phase (no detector feed, no bundler, no live RPC session in the
  test run). The Proof screen states this.
- **Contract tests** — recorded from Phase 8.5.78, not re-run here
  (frontend-only phase; contracts untouched).
- **Real-wallet flows** — the app is read-only; there is no connect
  flow.
- **Screen-reader pass** — DOM/ARIA/keyboard probes only; no
  full screen-reader session was run.
