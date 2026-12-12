# Exchange layout research — applied rules for GasPass

Date: 2026-12-12. Scope: public UI/UX of Binance, OKX, Coinbase (incl.
Coinbase Advanced) and Kraken Pro, studied as layout discipline only.
No branding, colour identity, copy or component is cloned; GasPass keeps
its own Frost Blue accent and honesty labelling (LIVE / DEMO / UNKNOWN).

## What the four products agree on

### 1. Density is the product, not a style choice
Trading surfaces are denser than general dashboard guidance allows,
almost always dark, and refresh continuously; switching views costs
time, so several live regions share one screen and stay readable
because each region has a fixed place and a clear boundary
(Binance's five-region terminal is the reference case). Kraken Pro
pushes this furthest with user-arranged detachable panels; Coinbase
Advanced and OKX keep a fixed grid. Common denominator: **fixed
edges, content in the middle, nothing floats**.

Applied: GasPass is a read-only inspection console, so it takes the
fixed-grid variant — permanent left nav, slim top bar, one dense
environment strip, then panels. No hero, no oversized display type,
no whitespace-as-luxury. Screen space goes to data.

### 2. Colour is reserved for meaning
Red/green mean direction and nothing may compete with them. Coinbase
runs a single brand accent used scarcely (primary action, wordmark,
inline emphasis); semantic up/down colours appear as text, not fills.
Surfaces are near-black / white with soft grey elevation bands and
hairlines; depth comes from layering, never decorative shadow.

Applied: one accent (Frost Blue) for primary action, current nav,
live state and focus only. Success/warning/danger/info are state
tokens, text-first with a faint tint. No gradients, glass or glow.
Ground is a neutral near-black (`#0B0E11` family), not tinted navy —
tinted grounds are what make a UI read as generated.

### 3. Typography: one sans, modest weights, tabular numbers
Coinbase display type sits at weight 400–600, not 700+, signalling
calm rather than urgency; body text is 14px, captions 12–13px, large
headings get tight leading and slight negative tracking. Pro surfaces
(Kraken Pro, TradingView-class) use a single sans plus tabular
figures, with mono reserved for tickers/IDs. Serif display faces do
not appear on any of the four trading surfaces.

Applied: Geist Sans (Inter-metric-compatible stack) for everything,
mono only for hashes, addresses and block heights. **No serif
anywhere.** Scale: 11 / 12 / 13 / 14 / 16 / 20 / 24, page title
20–22px semibold. `tabular-nums` is the global default so figures
never reflow; hashes stay mono.

### 4. Tables are the primary component
Row heights run 28–32px on pro surfaces (24–28px order books,
32–40px general data tables). Numeric columns are right-aligned and
decimal-aligned; headers are small, muted, sentence case; separation
is a 1px hairline, not zebra striping or card-per-row. Cells do not
wrap prose — the table scrolls horizontally inside its panel, and
long identifiers truncate with ellipsis rather than breaking layout.
Positive values carry an explicit `+`; compact notation (1.2M) is
for aggregates, never for balances or prices.

Applied (no-wrap rules):
- `th`/`td` are `white-space: nowrap`; the scroll container is the
  panel (`.table-wrap` / `.table-scroll`), never the page.
- Numeric cells (`.num`, `.num-right`) right-align, tabular.
- Mono identifiers in cells truncate (`max-width` + ellipsis);
  full value stays available via title/copy affordances in markup.
- The only wrapping cells are explicit prose cells (`.cell-wrap`,
  min-width 220px) — wrapping is opt-in, not the default.
- Header row is sticky inside the scroll region; hover is a subtle
  surface shift; row height token `--row-h: 36px` (32px compact).

### 5. Nav and status: fixed, slim, always visible
All four keep navigation on a fixed edge and account/environment
state permanently visible in a slim top bar; OKX's lesson is that
opposing actions sit side by side rather than behind a toggle.
Status is compressed into short labelled values, not paragraphs.

Applied: 232px sidebar (68px rail on tablet), 52px top bar, and the
environment status compressed to one dense strip — label + value per
axis, qualifier detail in small muted text, expandable checks behind
the existing disclosure. LIVE/DEMO/UNKNOWN wording is unchanged;
only the furniture shrinks. Mode stays visible at every width the
top bar allows, with the strip as the fallback (existing rule).

### 6. Spacing, radius, shadow discipline
4px spacing scale (4/8/12/16/20/24/32/48). Component padding is
tight (8–16px); section rhythm is carried by hairlines, not gaps.
Pro-dark radius is 4–6px (Coinbase's pill/24px geometry is its
marketing surface, not its terminal). Shadows exist only for true
overlay elevation (menus, dialogs); panels are flat with a 1px border.

Applied: radius tokens 4/6 (pill only for dots; badges-as-tags are
squared), panel padding 16px, grid gap 16px, shadow tokens reserved
for overlay; `--shadow-sm` is effectively flat.

## Three-layer information architecture (tokens)

Every screen is built from three layers; tokens name them so later
layout work cannot invent a fourth:

| Layer | Contents | Tokens |
|---|---|---|
| 1 — Shell | sidebar, top bar, env strip, banners | `--layer-1-bg`, `--layer-1-border`, `--topnav-h`, `--sidebar-w` |
| 2 — Panel | cards, ledgers, metric panels, query bar | `--layer-2-bg`, `--layer-2-border`, `--layer-2-pad`, `--radius-lg` |
| 3 — Detail | inset wells, code, kv cells, table header | `--layer-3-bg`, `--layer-3-border`, `--row-h` |

Rule: a layer-2 panel sits on the ground, layer-3 sits inside a
panel, layer-1 chrome never contains data panels. Borders are
hairlines between layers; background steps are one notch each
(`#0B0E11` ground → `#12161A` panel → `#171C21` inset in dark).

## Anti-patterns removed by this pass
- Serif display titles and 34–58px hero figures (editorial, not
  instrumental — the main "AI-generated" tell in the previous pass).
- Card-less "de-box" sections separated by 56–64px gaps and 2px
  rules: reads as a magazine, wastes the first viewport.
- Tinted blue-graphite ground; saturated surface steps.
- Wrapping table cells (`overflow-wrap: anywhere` on every cell)
  making rows ragged and numbers hard to scan.
- Pill badges and 12px+ radii on data surfaces.

## Honesty and accessibility constraints (unchanged)
LIVE/DEMO/UNKNOWN labelling, provenance lines and dashed demo
markers are untouched. Both themes define the same semantic tokens;
text pairs meet WCAG 2.2 AA (pinned by `designSystem.test.ts`,
including the new layer tokens' text pairs); focus ring, reduced
motion, forced-colours and print rules are preserved. Mobile keeps
44px touch targets and the 16px input floor despite desktop density.

## Sources (public pages, accessed 2026-12-12)
- https://adminlte.io/blog/trading-dashboard-design-examples/
- https://explainx.ai/designs/voltagent-awesome-design-md/coinbase/design-md
- https://opendesignmd.com/designs/coinbase/
- https://github.com/thomaswillner/financial-ui-suite/blob/HEAD/skills/financial-ui-styles/SKILL.md
