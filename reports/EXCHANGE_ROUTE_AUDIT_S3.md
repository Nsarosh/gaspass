# Exchange-grade route audit — S3 (2026-12-12)

Owner directive: audit all 17 routes with screenshots, 3-layer IA,
P0–P3 findings, QC at 1440/1280/1024/768/375, table-wrapping fixes,
Geist Sans + mono consistency. Scope: every route except Overview and
Proof & Verification plus the shell (S2). Base `ef53efc`, branch
`exchange-s3-routes`.

Method: built app served locally, headless Chrome via
`app/scripts/a11y-audit.mjs` (axe-core WCAG 2.2 AA + horizontal
overflow + PNG per route/viewport), demo mode. Screenshots are audit
artifacts, not committed; regenerate with
`node app/scripts/a11y-audit.mjs --widths 1440,1280,1024,768,375,360,320 --shots <dir>`
(and `--light` for the light theme).

## 3-layer IA (as applied)

1. **Shell / status layer (S2)** — sidebar, topnav, environment axes,
   demo/live banner, query bar. Honesty text unchanged; S3 only
   restyles the query bar when a non-Overview/Proof route is active
   (`main:has(.route-screen)`), so Overview/Proof are untouched.
2. **Route layer** — 22px Geist Sans title + one-line purpose, then
   the headline figures as one divided metric strip (`kv-grid` /
   `metric-grid`: hairline cells, label → tabular figure →
   provenance), then the primary panel.
3. **Detail layer** — dense tables (header band, ~36px rows,
   hairlines, hover, right-aligned tabular numerics), label/value
   detail rows (label left, value right), forms with filled fields,
   evidence/provenance lines, empty/loading/error states as flat
   panels with state carried by edge + text, never colour alone.

Palette: `#0B0E11` ground, `#12161A` panel, `#171C21` header/field
tone, `#21282F` hairline, restrained cyan (`--brand`) for the primary
action, active tab and focus only. Light theme: white panels,
`#F5F6F7` header tone, `#E6E8EA` hairlines. No gradients, glass,
glow, or card proliferation; panels separate by 1px rule.
Type: Geist Sans everywhere inside a route; mono only for hashes,
addresses, code and telemetry; figures tabular.

## Findings by priority

### P0 — broken / misleading
- None found. No axe violations, no horizontal page overflow, no
  LIVE/DEMO honesty regression on any audited route/viewport.

### P1 — looked unfinished / AI-generated (fixed in this branch)
- Editorial layer applied to data routes: 52px serif titles, 56px
  section gaps, de-boxed floating content with no panel surface,
  dashed amber rules over every demo metric. Fixed by the scoped
  `.route-screen` layer: sans titles, 16px rhythm, flat panels.
- Numeric table columns left-aligned under left-aligned headers
  (Reservations, Transactions, Streams, Accounting, Sponsorship,
  AI, Security, Developer, Optimizer, Simulator, Playground,
  Runway). Headers now `num-right`, cells right-aligned tabular.
- Detail `kv` rows floated without rules; now hairline rows,
  value right.
- Metric figures floated in open space; now one divided strip.
- Lookup/form buttons stretched to field-row height; now aligned
  to the input baseline.

### P2 — consistency (fixed)
- Serif display face leaked into card/section headings; route
  headings are Geist Sans, mono reserved for hashes/code.
- Table prose cells broke mid-word (`overflow-wrap:anywhere`);
  prose wraps at word boundaries, only hash/code tokens break
  anywhere; headers stay one line and the table wrap scrolls.
- Inputs were transparent on the ground; now filled header-tone
  fields, 4px radius, quiet 12px labels, visible focus ring.
- Empty state was a left-ruled note; now a centred flat panel.
  Error/state panels share the panel/hairline system.

### P3 — remaining / owned elsewhere
- Shell environment axes + demo banner still use the editorial
  floating style above every route (S2 shell) — visually louder
  than the route content below it.
- Overview/Proof keep the editorial treatment until S2 lands;
  merging both branches is the point where the app becomes one
  system. The `.route-screen` scope can then be lifted.
- Wide tables (9 columns) scroll inside their wrap at ≤768px by
  design; a column-priority/card-row treatment is future work,
  not an overflow defect.
- Axe "incomplete" nodes (contrast undecided on tinted badges)
  remain undecided, not passes; token contrast is pinned by
  `designSystem.test.ts` instead.

## QC matrix

Widths 1440 / 1280 / 1024 / 768 / 375 / 360 / 320, dark theme, all
17 named routes + the 404 route, demo mode; light theme at
1440 / 768 / 375. Results recorded in the branch report; the audit
script exits non-zero on any axe violation or page overflow.

Responsive rules: metric strip 4 → 2 (≤1024) → 1 (≤480); card grids
3/4 → 2 (≤1024) → 1 (≤760), 2-col → 1 (≤880); detail rows stack
≤480; inputs 16px/44px ≤760 (iOS zoom floor + touch target);
buttons/tabs/segmented 44px ≤760; tables scroll in-wrap, page
never scrolls sideways.
