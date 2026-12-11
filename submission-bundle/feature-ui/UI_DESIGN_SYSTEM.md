# GasPass Dashboard — UI Design System

Phase 8.5.79 (World-Class UI/UX & Frontend Engineering Upgrade).
Branch `phase-8579-ui-ux` (base `a0837db`, Phase 8.5.78). Design system
owner: Sergeant 1. This document describes the system as shipped
(S1 commit `cfa1658` + S3 fixes listed in §8).

Source of truth: `app/src/index.css` (all tokens as CSS variables) and
`app/src/theme.tsx` (`DESIGN_TOKENS` — keep the two in sync; the CSS
variables are the runtime source of truth). **No component hardcodes a
colour** — everything reads the variables.

## 1. Palette

| Role | Dark (default) | Light |
|---|---|---|
| Background | `#0B1020` | `#F2F5F9` |
| Background subtle | `#0E1526` | `#E8EDF4` |
| Surface | `#111B2D` | `#FFFFFF` |
| Elevated | `#151E31` | `#EDF1F7` |
| Elevated hover | `#1A2540` | `#E2E8F1` |
| Border | `#263449` | `#D8E0EC` |
| Border strong | `#33445F` | `#B9C4D6` |
| Primary accent (brand) | `#17C897` | `#0B7D64` |
| Brand hover | `#12AC81` | `#096A55` |
| On brand (text on filled accent) | `#05281E` | `#FFFFFF` |
| Secondary accent (blue) | `#38BDF8` | `#0369A1` |
| Warning | `#F5B942` | `#8A5A00` |
| Critical / danger | `#F06464` | `#C22E3A` |
| Primary text | `#F1F5F9` | `#0F1B2D` |
| Secondary text | `#94A3B8` | `#4B5B73` |
| Muted text | `#8296AF` | `#5D6E87` |
| Success text | `#2AD9A8` | `#0A6B56` |
| Warning text | `#F5B942` | `#7A4E00` |
| Danger text | `#F28A8A` | `#A92532` |
| Info text | `#7DD3FC` | `#0369A1` |
| Focus ring | `#38BDF8` | `#0369A1` |

Soft tints are 9–14% alpha of the same hues (`--brand-soft`,
`--success-soft`, `--warning-soft`, `--danger-soft`, `--info-soft`,
`--accent-blue-soft`) and are used for badge/icon backgrounds only.

**Contrast note (S3, 2026-12-11).** The light secondary accent was
`#0284C7` (3.75:1 on the light background — below WCAG AA 4.5:1 for
normal text). It was used only for icons and fills, but the token is
now `#0369A1` (5.43:1 on `#F2F5F9`, 5.93:1 on `#FFFFFF`) so it is safe
for text too. The light `--info` and `--focus` tokens were changed
with it (`#0284C7` → `#0369A1`); `--info-text` was already `#0369A1`.
See `ACCESSIBILITY_REPORT.md` for the full measured table.

## 2. Typography

- Sans: `'Geist Sans', 'Inter Variable', Inter, system stack`.
- Mono: `ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace`
  (addresses, hashes, code — `.mono`, 12.5px).
- Base: 14px, line-height 1.55.
- Type scale (tokens in `:root`): `--text-xs` 11.5px, `--text-sm`
  12.5px, `--text-base` 14px, `--text-lg` 15px, `--text-xl` 20px
  (page `h1`), `--text-2xl` 26px, `--text-hero` 34px.
- Labels: 11–12px, weight 600, letter-spacing 0.05–0.08em, uppercase
  (`.stat-label`, `.metric-label`, `.nav-section`, `.badge`).
- Headings: page `h1` 20px/600; card titles 15px/600–700.

## 3. Spacing, radius, shadow

- Spacing tokens: `--space-1` 4px, `--space-2` 8px, `--space-3` 12px,
  `--space-4` 16px, `--space-5` 20px, `--space-6` 24px, `--space-8` 32px.
- Radius tokens: `--radius-sm` 6px, `--radius-md` 10px,
  `--radius-lg` 14px, `--radius-xl` 20px.
- Shadows: `--shadow-sm` (1px/2px), `--shadow` (1px/2px + 4px/16px),
  `--shadow-lg` (8px/28px). Dark values use black alpha; light values
  use `rgba(16, 24, 40, 0.06)`.
- Layout constants: sidebar 248px (collapsed 68px), topnav 60px.

## 4. Motion and decoration

- **No gradients, no neon, no decorative borders, no gratuitous
  animation.** One flat accent, one focus ring.
- `:focus-visible` — 2px solid `var(--focus)` outline, 2px offset,
  4px radius, on every interactive element.
- `prefers-reduced-motion: reduce` is respected (animations and
  transitions reduced in `index.css`).
- Skeleton shimmer uses `--skeleton` / `--skeleton-shine`.

## 5. Components (primitives, `app/src/components/ui.tsx`)

| Primitive | Purpose |
|---|---|
| `MetricCard` | Label + big value + sub-note + optional icon badge + `SourceBadge`. |
| `SourceBadge` | Provenance chip: `onchain` / `demo` / `record` / `estimate` / `unavailable`. Every number that is not live carries one. |
| `SegmentedControl` | Accessible tab-like selector (`role="group"`, `aria-pressed`); used for Analytics date range, theme, and similar. |
| `ChartCard` | Card with a chart/table view toggle — every chart ships with a table alternative (accessibility). |
| `ChartStaleNote`, `ChartEmpty` | Honest empty/stale states for charts. |
| `CircularGauge`, `LinearQuotaMeter`, `DonutChart`, `StackedBudgetChart`, `LineChart`, `BarChart` (`charts.tsx`) | SVG charts, all with `role="img"` + `aria-label` and a table alternative via `ChartCard`. |
| `CodeBlock` (S3) | Copyable, wrapping `<pre>` for SDK code; copy button gives a toast. |
| `CopyButton` (S3) | Clipboard copy with success/failure toast; never silently fails. |
| `ErrorBoundary` (S3) | Per-screen class-component boundary; a crashed screen shows its name, a reload button, and the error — the rest of the app keeps working. |
| `Toasts` / toast system | Bottom-right toasts for copy, refresh, and action feedback. |
| `Dialog` | Accessible modal (`role="alertdialog"`, focus trap, Escape to close) — used by Settings reset. |
| `Skeleton` | Loading placeholder matching the card layout. |

Icons: inline SVG set in `ui.tsx` (home, shield, gauge, layers, check,
bell, user, chevron-down, download, search, sun/moon, refresh). No
emoji as UI icons.

## 6. Layout

- Sidebar (248px, collapsible to 68px) with sections Monitor /
  Security / Insights / Build / Evidence / System; active item is
  accent-tinted. Below 760px it becomes an off-canvas drawer
  (hamburger in the topnav, focus-managed, closes on navigation).
- Topnav (60px): page title + subtitle, global search, network pill,
  wallet state, notifications bell, **mode pill** (S3, §7), adapter
  status item, Refresh, theme toggle.
- Content: `.page-head` (h1 + subtitle), then cards in a responsive
  grid (4 → 2 → 1 columns). Tables live in `.table-wrap`
  (`overflow-x: auto`) so wide tables scroll inside their card instead
  of pushing the page.
- Breadcrumbs under the topnav repeat the current route and the
  data mode ("Network: Pharos Atlantic · 688689 · Demo data").

## 7. Demo / live mode indicator (S3)

The mode is unmistakable in four places at once:

1. **Topnav mode pill** — `DEMO DATA` (amber, dashed border) or
   `LIVE DATA` (green). Dot-only below 1180px (tablet band), hidden
   below 480px (the breadcrumb and StatusStrip still show the mode).
2. **StatusStrip** under the breadcrumbs — `DEMO DATA · RPC: not
   connected (demo mode) · Unverified — do not treat as a confirmed
   deployment`, or the live equivalent.
3. **Demo banner** on every adapter-driven screen in demo mode —
   states plainly that values are fixed sample data, that a verified
   deployment DOES exist (commit `91998ce`), and how to switch to
   live. **Not shown on Developer Hub / Proof & Verification** —
   those screens show the verified live record in both modes and
   carry their own banners saying so; the generic banner text would
   be false there.
4. **SourceBadge `demo`** on every demo metric card, and the
   breadcrumb's "Demo data" suffix.

## 8. Changes in this phase

- S1 (`cfa1658`): full token system above, primitives, charts,
  shell (search, breadcrumbs, nav reorder/rename), light theme.
- S3 (uncommitted on top of `cfa1658`): `ErrorBoundary`, `CodeBlock`,
  `CopyButton`, `.mode-pill` + `.code-block` + `.evidence-source`
  styles, light-blue contrast hardening (`#0284C7` → `#0369A1`),
  topnav overflow fixes (mode pill dot-only ≤1180px, hidden ≤480px;
  see `ACCESSIBILITY_REPORT.md` §4).
- S2 (`88409ee`): `visualizations.tsx` (ActivityTimeline,
  EventHeatmap, ReconciliationPanel, NetworkDiagram,
  CostComparisonChart, SnapshotBanner) — same tokens, same card
  language.

## 9. Rules for future work

1. Never hardcode a colour; add a token first.
2. Never use the accent blue (`--accent-blue`) for body text in a
   way that depends on the old `#0284C7` value — the token is now
   AA-safe, keep it that way.
3. Every number gets a `SourceBadge`; every chart gets a table
   alternative; every screen gets an `ErrorBoundary`.
4. Demo data is labelled in the pill, the strip, the banner, and the
   badge — never in only one place.
5. Keep the light theme a complete variant: any new token needs
   both `html[data-theme]` blocks.
