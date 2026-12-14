# GasPass Dashboard — Accessibility Report

Phase 8.5.79. Target: **WCAG 2.2 AA**. Audited 2026-12-11 by Sergeant
3 on the production build (`npm run build` + `vite preview`), with
Playwright + the cached headless Chromium, at 360 / 390 / 768 / 1024 /
1440 px, dark and light themes.

Method: (1) computed contrast ratios from the exact token values in
`src/index.css` / `src/theme.tsx`; (2) a DOM probe on 5 routes
(Overview, Developer Hub, Proof & Verification, Transactions,
Settings) counting unnamed buttons, unlabeled inputs, images without
`alt`, `h1` count, and unlabelled SVGs; (3) a keyboard/interaction
probe (Tab order, Enter/Space on table rows, tabs, dialog Escape,
mobile drawer); (4) horizontal-overflow probes at 5 widths × 4
routes; (5) visual inspection of 11 screenshots.

## 1. Verdict

**WCAG 2.2 AA: PASS with two notes.** All measured text contrast
passes AA; all probed routes have 0 unnamed buttons, 0 unlabeled
inputs, 0 images without alt, exactly one `h1`; keyboard paths work;
no page-level horizontal overflow at any tested width; no console
errors. One token was fixed during the audit (§3). Two minor open
items remain (§5) — neither blocks AA.

## 2. Contrast (computed, WCAG relative luminance)

| Pair | Ratio | AA 4.5:1 |
|---|---|---|
| Dark text `#F1F5F9` on bg `#0B1020` | 17.28:1 | PASS |
| Dark muted `#94A3B8` on bg `#0B1020` | 7.38:1 | PASS |
| Dark muted `#94A3B8` on surface `#111B2D` | 6.72:1 | PASS |
| Dark muted `#8296AF` on bg `#0B1020` | 6.25:1 | PASS |
| Dark muted `#8296AF` on surface `#111B2D` | 5.69:1 | PASS |
| Dark accent `#17C897` on bg `#0B1020` | 8.79:1 | PASS |
| Dark secondary `#38BDF8` on bg `#0B1020` | 8.84:1 | PASS |
| Dark warning `#F5B942` on bg `#0B1020` | 10.73:1 | PASS |
| Dark critical `#F06464` on bg `#0B1020` | 6.05:1 | PASS |
| Dark info-text `#7DD3FC` on bg `#0B1020` | 11.36:1 | PASS |
| Dark danger-text `#F28A8A` on bg `#0B1020` | 7.91:1 | PASS |
| Dark success-text `#2AD9A8` on bg `#0B1020` | 10.45:1 | PASS |
| Dark on-brand `#05281E` on brand `#17C897` | 7.33:1 | PASS |
| Light text `#0F1B2D` on bg `#F2F5F9` | 15.81:1 | PASS |
| Light muted `#4B5B73` on bg `#F2F5F9` | 6.31:1 | PASS |
| Light muted `#4B5B73` on surface `#FFFFFF` | 6.90:1 | PASS |
| Light muted `#5D6E87` on bg `#F2F5F9` | 4.75:1 | PASS |
| Light muted `#5D6E87` on surface `#FFFFFF` | 5.19:1 | PASS |
| Light accent `#0B7D64` on bg `#F2F5F9` | 4.65:1 | PASS (margin 0.15) |
| Light accent `#0B7D64` on surface `#FFFFFF` | 5.08:1 | PASS |
| Light secondary `#0369A1` on bg `#F2F5F9` | 5.43:1 | PASS |
| Light secondary `#0369A1` on surface `#FFFFFF` | 5.93:1 | PASS |
| Light warning `#8A5A00` on bg `#F2F5F9` | 5.42:1 | PASS |
| Light warning-text `#7A4E00` on bg `#F2F5F9` | 6.58:1 | PASS |
| Light critical `#C22E3A` on bg `#F2F5F9` | 5.13:1 | PASS |
| Light danger-text `#A92532` on bg `#F2F5F9` | 6.41:1 | PASS |
| Light success-text `#0A6B56` on bg `#F2F5F9` | 5.91:1 | PASS |
| Light info-text `#0369A1` on bg `#F2F5F9` | 5.43:1 | PASS |
| Light on-brand `#FFFFFF` on brand `#0B7D64` | 5.08:1 | PASS |
| Light demo badge (warning-text `#7A4E00` on warning-soft over white) | ~7.2:1 | PASS |
| Amber badge text `#FDE68A` on `#451A03` (dark demo badge) | 12.03:1 | PASS |

Notes:
- The tightest pair is the light accent `#0B7D64` on the light
  background (4.65:1, margin 0.15). It passes, but any future darkening
  of the light background or lightening of that text colour would break
  AA — treat it as a floor value.
- Correction (Phase 8.5.80): an earlier revision cited a light demo-badge
  pair `#B45309` on `#FEF3C7` at 4.51:1; those hex values do not exist in
  this codebase's tokens. The actual light demo badge measures ~7.2:1.

## 3. Fixed during this audit

1. **Light secondary accent `#0284C7` → `#0369A1`** (S3). The old
   value was 3.75:1 on the light background and 4.10:1 on white —
   below AA for normal text. It was used only for icons and fills
   (which pass the 3:1 non-text criterion), but the token is now
   safe for text too. Changed in `src/index.css` (light block:
   `--accent-blue`, `--info`, `--focus`) and `src/theme.tsx`
   (`DESIGN_TOKENS.light.secondaryAccent`). `--info-text` was
   already `#0369A1`. Re-verified: typecheck + build + full test
   battery green after the change.
2. **Mobile horizontal overflow (390px)** — the topnav's intrinsic
   width pushed the theme-toggle button 14px past the viewport
   (`scrollWidth` 404 vs 390). Fixed by hiding the mode pill below
   480px (mode still shown in the StatusStrip; the breadcrumb is hidden below 760px — accepted trade-off, N19).
3. **Tablet horizontal overflow (1024px)** — same cause in the
   880–1180px band (search + net pill + status + full mode pill +
   refresh + theme = 61px too wide; theme button at 1085).
   Fixed by making the mode pill dot-only below 1180px (was 880px);
   the full label stays in the breadcrumb.
4. **Foundry numbers unformatted** on the Proof screen ("1430
   passed / 1488 total") — now `toLocaleString` ("1,430 passed /
   1,488 total").

## 4. Keyboard and interaction (probed, all PASS)

- Tab reaches every nav item, tab, button, and input, plus the
  interactive table rows (Transaction Explorer and, since Phase 8.5.80,
  Security Center activity rows — Enter/Space + a real Details button);
  `:focus-visible` shows a 2px ring (`--focus`) with 2px offset.
- Transaction Explorer rows: `tabIndex 0`, Enter/Space toggles the
  lifecycle detail; each row also has a real Details View/Hide
  button.
- Tabs (`role="tab"`) switch panels on click; the Developer Hub
  error-reference search filters live.
- Dialogs (Settings reset, Policies lifecycle): `role="alertdialog"`,
  Escape closes; since Phase 8.5.80 the shared ConfirmDialog traps Tab
  and returns focus to the trigger on close.
- Mobile drawer (390px): hamburger opens the nav, selecting a
  route navigates and closes the drawer.
- Theme toggle switches `data-theme` and persists to localStorage.
- No keyboard traps found. Skip link: **present since Phase 8.5.80**
  (first Tab stop, moves focus to `<main id="main-content">`).

## 5. Open items (not blocking AA)

1. **Network-diagram label crowding — FIXED Phase 8.5.80** (680×280
   viewBox, spread nodes, edge-label halo, shortened streams sub-label).
   Original note: (S2's `GasPassNetworkDiagram`
   on the Proof screen, 1440px): node labels and their sub-labels
   ("LiveAccount / 0x715e…BDDa", "Registry / policies + quota") sit
   close to edge labels ("UserOp", "SpendSettled") and to the
   circle borders. Legible, but crowded. The SVG has
   `role="img"` + `aria-label` and the same facts appear in the
   adjacent contracts table. Suggested fix: more node spacing or
   smaller sub-labels — left to S2 / integration, not reworked
   here to avoid touching in-progress visualization code.
2. **`SpendBars`/`CountBars` `preserveAspectRatio="none"` distortion —
   FIXED Phase 8.5.80** (attribute removed; aspect preserved). Original
   note:
   in the 8.5.78 audit, still present. Bars stretch to fill; values
   are labelled, so it is a fidelity note, not an accessibility
   failure.
3. **Light accent and light demo-badge margins** — see §2 notes.
   Floor values; do not lighten.
4. **No skip link** — see §4.

## 6. Charts and tables

- Every chart is an SVG with `role="img"` + a descriptive
  `aria-label` (heatmap totals, diagram purpose, cost-comparison
  purpose). Verified in `visualizations.tsx` (3 labelled SVGs) and
  `charts.tsx` (11 `aria-` usages).
- Every chart ships with a table alternative via `ChartCard`'s
  chart/table view toggle (S1).
- Tables use `th` headers; the Transaction Explorer and Proof
  tables scroll inside `.table-wrap` (`overflow-x: auto`) instead
  of forcing page scroll. At 390px the tables scroll horizontally
  inside their cards — that is contained scroll, not page overflow
  (verified: `scrollWidth == clientWidth` on all routes after the
  §3 fixes).

## 7. Responsive and theme

| Width | Result |
|---|---|
| 360px | No page overflow, 0 page errors (4 routes probed) |
| 390px | No page overflow, 0 console errors (10-route set) |
| 768px | No page overflow, 0 page errors (4 routes probed) |
| 1024px | No page overflow, 0 page errors (4 routes probed) |
| 1440px | No page overflow, 0 console errors (10-route set) |

- Dark and light themes both render cleanly (screenshots
  `01-overview-dark.png`, `09-overview-light.png`); light theme
  contrast verified in §2.
- `prefers-reduced-motion: reduce` is respected in `index.css`.
- `html lang="en"` is set; exactly one `h1` per route (probed on 5
  routes); 0 unnamed buttons, 0 unlabeled inputs, 0 images without
  `alt` on all 5 probed routes.
- Wallet states: the app is read-only ("No wallet · read-only");
  there is no connect flow to audit.
- API loading/error states: adapter failures render error cards
  with retry (never blank); skeletons match card layout.


## 8. Addendum — Frost Blue identity tokens (2026-12-11, recomputed)

The §2 table above measured the pre-identity token set and is
superseded for colour values by the Pharos Frost Blue × Deep
Graphite identity. Ratios were recomputed from the exact new tokens
(full table: `app/docs/DESIGN_SYSTEM.md`): dark primary text
`#F3F8FA` on card `#15232D` 14.97:1; secondary `#91A5B0` on card
6.27:1; muted `#8499A6` on card 5.41:1; Frost Blue `#4BC4DE` on card
7.82:1; teal `#55C6A5` 7.64:1; warning `#E8B45C` 8.48:1; critical
`#EF686B` 5.24:1; AI violet `#A78BFA` 5.89:1. **Restriction:**
secondary cyan `#258FAE` is 4.29:1 on card / 3.84:1 on elevated —
below AA for normal text there, so it is used only for fills, chart
series, borders and large elements; blue-family text uses Frost
Blue. Light theme uses darkened variants for text roles (brand
`#0E6E8C` 5.79:1 on white; exact Frost/teal/AI hues are fill-only in
light mode). Integrator a11y pass same day: Copilot announces only
the latest answer (visually-hidden `aria-live`), AI loading state is
`role="status"`, primary and suggested-question touch targets are
44px, and the score-basis text moved to section level. No
screen-reader session has been run — that limitation stands.
