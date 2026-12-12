# UIUX S2 — Routes / IA / Layout audit (branch `uiux-s2-routes`, base `75db1a3`)

Scope: all 17 routes + 404. Design tokens untouched (S1-owned); appended
layout CSS uses existing tokens only. LIVE honesty / data provenance
unchanged: four-axis env-bar, demo banner, query bar, and every
provenance label render exactly as before — only spacing, grouping,
and onward navigation changed.

## Audit findings (before)

1. **First-30-seconds tax on every route:** ~560px of shell chrome
   (breadcrumb + env-bar + banner + query bar) before the screen H1
   at 1440×900; the judge checklist was below the fold and unreachable
   from deep routes except via search/footer.
2. **IA mis-grouping:** Entitlements (eligibility monitoring) sat under
   "System" below Proof; Developer Hub ("Build") and Proof
   ("Evidence") were singleton sections.
3. **Dead ends:** no route offered a curated next step; exits were
   sidebar/search only.
4. **Triple title repetition:** topnav title + breadcrumb + H1, plus a
   breadcrumb right-side repeat of network/environment already stated
   verbatim by the topnav pills and env-bar.
5. **Tablet squeeze:** 761–1100px kept the 248px sidebar, leaving
   ~520px content at 768px.
6. Per-route states were already consistent (SkeletonCard / UNKNOWN /
   error banners / empty states audited per screen; axe 0 violations,
   0 overflow at 1440/390/360 before and after).

## Changes (per route — shell-level, applies to all)

- **IA regroup** (`Layout.tsx` NAV_ITEMS): Monitor (Overview,
  Sponsorship, Policy Engine, Gas Streams, Reservations, Transactions,
  **Entitlements**), Security (Security Center, Trust & Reputation),
  Insights (Analytics, Sponsor Intelligence, AI Intelligence, Policy
  Optimizer, Accounting), **Build & Evidence** (Developer Hub, Proof &
  Verification), System (Settings).
- **Judge path pinned:** "Judge checklist · 2 min" in the sidebar foot
  on every route (navigates to Overview + opens the checklist).
- **Onward path:** `ROUTE_NEXT` curated 2–3 next routes with a
  one-line "why" per route, rendered as "Continue exploring" cards
  above the footer on all 17 routes (404 keeps its own actions).
  Whys describe the destination only — no health/verification claims.
- **Breadcrumb dedup:** removed the network/environment repeat;
  breadcrumb path + section remain.
- **Shell density:** main/env-bar/banner/query-bar/page-head spacing
  tightened (~50px reclaimed above the fold); H1 19→21px; content
  max-width 1240→1320px at ≥1600px.
- **Tablet icon rail (761–1100px):** 68px rail, icons + aria-labels +
  tooltips; mobile drawer (≤760px) unchanged full-width with labels.
- Print: next-steps + judge entry hidden; forced-colors border kept.

## Verification

- `npm test`: all suites pass, incl. new `uxRoutes` (34 checks) —
  app total 1229 → 1263.
- `npm run typecheck` + `npm run build`: clean.
- `audit:a11y` (demo/dark): 54 route/viewport checks, **0 axe
  violations, 0 overflow**; light spot-check 6 routes × 3 viewports
  0/0; tablet 834px spot-check (overview/security/proof) 0/0.
  (One self-introduced `label-content-name-mismatch` on the judge
  entry was caught by the audit and fixed before commit.)
- Screenshots: `reports/uiux-s2-shots/` — 54 PNGs (18 routes ×
  desktop/mobile/mobile360) + 3 tablet PNGs, demo/dark.

## Not done / for integration

- Env-bar/banner/query-bar still precede the H1 (honesty furniture by
  design); further first-screen gains need an owner decision on
  collapsing axes, not a layout tweak.
- Sidebar nav still scrolls at 900px height (17 items + pinned foot);
  judge entry + collapse stay pinned.
- Live-mode screenshots not captured (audit ran demo; live UNKNOWN
  states share the same shell layout).
