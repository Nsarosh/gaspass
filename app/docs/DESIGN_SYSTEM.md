# GasPass design system

## Royal-blue + white (full site, current)

Owner direction (2026-12-14): the **full website** — every page,
section and component, not only the dashboard — is royal blue
(`#2B4BFF`, hover `#1D3FE0`, deep `#16299E`) and white, on paper
tints (`#EEF0F4` / `#F7F8FB`, tint `#DBE4FF` / `#E3E7F5`, sky
`#7FA6FF` as chart/tint shade only, ink `#0B0D12` for text,
borders `#D4D8E2`). No green, amber, red, orange, yellow, violet
or teal in page chrome, and no black or dark section backgrounds:
the former inverse/cinematic panels are paper-tint panels with ink
text and a royal top rule. Page/component tokens are identical in
both theme blocks, so pages stay royal + white even under a saved
dark shell choice; shell grounds remain the shell layer's tokens.
Light is the **default** theme and a saved choice always wins. Tokens live
in `src/index.css` (`:root` scales, colour in the two
`html[data-theme]` blocks) and are mirrored in `DESIGN_TOKENS`
(`src/theme.tsx`). Shell and components consume `var(--)` only —
literal colour exists solely inside the two token blocks and the
self-contained `.v3-hero` rules; print resolves through the
`--paper` tokens. `src/designSystem.test.ts` pins token parity,
WCAG 2.2 AA contrast (recomputed from the tokens), the navy
gradient stops, no backdrop blur, no stray hex/rgba outside
tokens/hero, and the light default (`theme.tsx` + `index.html`
theme-color metas/loading shell).

| Role | Light (default) | Dark (retained) |
|---|---|---|
| `--bg` | `#EEF0F4` | `#0B0D12` |
| `--sidebar` / topbar | `#FFFFFF` | `#080B14` |
| `--surface` | `#FFFFFF` | `#131826` |
| `--elevated` / hover | `#F7F8FB` / `#E3E7F5` | `#1A2133` / `#232C42` |
| `--border` | `#D4D8E2` | `#2B3550` |
| `--brand` (navy signature) | `#2B4BFF` | `#7FA6FF` (text-safe) |
| `--brand-hover` | `#1D3FE0` | `#A9C2FF` |
| `--accent-blue` | `#16299E` | `#7FA6FF` |
| `--accent-lime` (legacy name, deep-blue accent text) | `#16299E` | `#16299E` |
| `--gradient-brand` | `#16299E → #2B4BFF → #1D3FE0` (white ink AA on every stop) | same |
| `--text` / secondary / muted | `#0B0D12` / `#2A2E38` / `#4B5568` | `#F2F4FA` / `#D4D8E2` / `#A8B2C8` |
| `--success` / `--warning` / `--danger` | `#2B4BFF` / `#7FA6FF` / `#16299E` | same (page tokens) |
| `--ai` (AI surfaces only) | `#2B4BFF` | same (page token) |
| `--inverse-bg` / text | `#E3E7F5` / `#0B0D12` | same (page token) |

State meaning survives without hue, by shape + explicit word,
never colour alone: success/LIVE a royal circle, info a hover-blue
circle, warning/DEMO/estimate a deep diamond on a dashed edge,
danger a deep square on a heavy edge (deep fill, white text),
UNKNOWN/neutral a hollow ring, HISTORICAL its dated-record tag.
Chart series are blue shades only (deep / royal / sky-reserve /
tint-unspent), separated by luminance, deep edges/patterns and
labels. Active nav and the primary action are solid navy;
the gradient token is rationed to the editorial rule and figure
underlines. Flat surfaces, hairline rules, no glass/glow.

Everything below is the historical record of earlier passes
(Frost Blue / Carbon Mint palettes and the dark default are
superseded by this section; token values there no longer apply).

---

Frost Blue on deep graphite. Tokens live in `src/index.css` — scales in
`:root`, colour in the two `html[data-theme]` blocks — and are mirrored
for non-CSS consumers in `DESIGN_TOKENS` (`src/theme.tsx`). Components
read variables; literal colours appear only in the print rules, which
must print black on white. `src/designSystem.test.ts` pins the rules
below (token parity, contrast, flat surfaces) so they cannot drift
quietly.

The identity does not imitate Pharos logos or imply official
endorsement.

## How it should look

An exchange-grade operations console (see
`docs/EXCHANGE_LAYOUT_RESEARCH.md` at the repo root):

- Flat graphite surfaces separated by 1px rules. No gradients, glass,
  glow or drop-shadowed floating tiles anywhere in the stylesheet.
- Frost Blue (`#4BC4DE`) is spent on four things: the primary action,
  the current nav item, live state, the focus ring. Amber and red mean
  state. Violet appears only on AI surfaces.
- One sans for everything (Geist Sans, Inter/system fallback) — no
  serif anywhere. Page titles are 22px semibold; hashes, addresses,
  block heights and state stamps are mono.
- Labels are sentence case. Uppercase micro-type survives in two
  places only, where it reads as a marker rather than decoration: the
  sidebar contents list and the LIVE/DEMO stamp.
- Figures are tabular and numeric columns right-align. A metric is a
  figure in a flat panel with its provenance underneath — not a card
  with a tinted icon tile. Table rows are 36px (32px compact) with
  hairline rules; cells do not wrap by default (`.cell-wrap` opts in).
- Tags are squared (`--radius-xs`) with a hairline edge. Demo and
  estimate tags keep a dashed edge: sample data must never share the
  exact treatment of a verified record.
- Empty states are a left-aligned note against a rule, stating the
  absence plainly. Loading blocks pulse flat; there is no sheen.

## Colour tokens

Dark is the default. Light keeps the same hues, darkened where they
carry text — exact Frost Blue is 2.05:1 on white, so light text roles
use `#0E6E8C` while `--frost`/`--cyan`/`--teal` keep the exact hues
for fills only.

| Role | Dark | Light |
|---|---|---|
| `--bg` | `#0B0E11` | `#F4F6F8` |
| `--sidebar` | `#0D1114` | `#ECEFF2` |
| `--surface` | `#12161A` | `#FFFFFF` |
| `--elevated` | `#171C21` | `#EEF1F4` |
| `--border` | `#21282F` | `#D8DEE4` |
| `--brand` / `--frost` | `#4BC4DE` | `#0E6E8C` (fill `#4BC4DE`) |
| `--cyan` (fills/series only) | `#258FAE` | `#258FAE` |
| `--success` / `--teal` | `#55C6A5` | `#14705A` (fill `#55C6A5`) |
| `--warning` | `#E8B45C` | `#7A5200` |
| `--danger` | `#EF686B` | `#B4232E` |
| `--ai` (AI surfaces only) | `#A78BFA` | `#6D28D9` |
| `--ai-text` | `#BDA6FB` | `#6D28D9` |
| `--text` | `#F3F8FA` | `#10202B` |
| `--text-secondary` | `#91A5B0` | `#425A68` |
| `--text-muted` | `#8BA0AD` | `#4D6575` |

Both themes define the same 58 tokens, including the three-layer
shell/panel/detail tokens (`--layer-1/2/3-bg/border`), `--positive`,
`--negative` and `--text-on-layer`, plus, including `--overlay`,
`--on-danger`, `--placeholder`, `--selection-bg/text`,
`--scrollbar-thumb` and per-theme shadows. Secondary cyan `#258FAE`
is 4.29:1 on a dark card: fills, chart series and large elements only,
never normal text there.

## Contrast

WCAG 2.2 AA, computed from the tokens (the test recomputes every pair,
including tag text composited over its translucent tint on
`--elevated-hover`, the worst surface a tag sits on).

| Pair | Dark | Light |
|---|---|---|
| Text on background | 18.08:1 | 15.34:1 |
| Text on surface | 16.98:1 | 16.62:1 |
| Secondary text on surface | 7.11:1 | 7.26:1 |
| Muted text on surface | 6.69:1 | 6.12:1 |
| Muted text on elevated-hover | 5.83:1 | 4.95:1 |
| Brand on surface | 8.87:1 | 5.79:1 |
| On-brand on brand | 7.98:1 | 5.79:1 |
| Success text on surface | 8.66:1 | 6.01:1 |
| Warning text on surface | 9.62:1 | 6.92:1 |
| Danger text on surface | 7.71:1 | 6.52:1 |
| AI text on surface | 8.66:1 | 7.10:1 |
| On-danger on danger | 5.88:1 | 6.52:1 |
| Focus ring on surface (non-text, ≥3:1) | 8.87:1 | 5.79:1 |
| Input border on surface (non-text, ≥3:1) | 4.80:1 | 3.77:1 |

Two pairs failed before this pass and are now pinned by the test: AI
tag text was 4.30:1 on an elevated soft tint (exact violet kept as the
fill; text lightened to `#BDA6FB`), and white on the dark danger fill
was 3.06:1 (`--on-danger` is now a dark ink in dark theme).

## Scales

- Type: `--text-2xs` 11px, `--text-xs` 12px, `--text-sm` 13px,
  `--text-md` 13px, `--text-base` 14px, `--text-lg` 16px,
  `--text-xl` 20px, `--text-2xl` 24px, `--text-display` 22px,
  `--text-hero` 28px. Weights are only the four that ship
  (400/500/600/700); 550/650 were being rounded by the browser.
- Leading: `--leading-tight` 1.18, `--leading-snug` 1.35,
  `--leading-body` 1.55, `--leading-relaxed` 1.65. Prose is capped at
  `--measure` (74ch).
- Spacing: `--space-1`…`--space-12` on a 4px base. Page gutter is
  `--gutter: clamp(16px, 2vw, 24px)`; content caps at
  `--content-max` (1440px). Density: `--row-h` 36px,
  `--row-h-compact` 32px, `--control-h` 36px (44px below 760px).
- Radius: `--radius-xs`/`--radius-sm` 4px (tags, nav), `--radius-md`/
  `--radius-lg`/`--radius-xl` 6px (controls, panels, dialogs),
  `--radius-pill` for status dots only.
- Motion: `--motion-fast` 110ms, `--motion-base` 170ms,
  `--motion-slow` 260ms, `--ease-out` for state changes. Nothing loops
  except the loading pulse and the refresh spinner.
  `prefers-reduced-motion` collapses all of it.
- Focus: `--focus-width` 2px solid `--focus`, `--focus-offset` 2px, on
  every interactive element via `:focus-visible`; text inputs add a
  3px `--focus-ring` shadow. Forced-colours mode keeps boundaries and
  focus identifiable.

## Primitives (`src/components/ui.tsx`)

`Card`/`CardHead` (head separated by a rule), `Badge` (squared tag),
`Stat`, `MetricCard` (panel figure with provenance),
`SourceBadge`/`ProvenanceLine` (every number names its source),
`ProgressBar` (squared ledger bar), `SegmentedControl` (pressed state
is ink on tint with a Frost Blue underline, not coloured text),
`ChartCard` (every chart ships a table view), `Tabs` (roving
tabindex), `Pagination`, `EmptyState`, `ErrorCard`, `Skeleton`,
`Tooltip`, `CopyButton`, `CodeBlock`, `ConfirmDialog` (focus-trapped,
restores focus to its trigger), toasts, `ErrorBoundary` per screen.

Rules for new work:

1. Add a token before using a colour; add it to both themes.
2. A number without provenance does not ship. Unavailable renders `—`
   with its reason, never 0.
3. Demo stays labelled in the stamp, the strip, the banner and the
   tag — never in only one place.
4. If a surface needs a gradient or a glow to look finished, the
   layout is wrong; fix the layout.

## Premium2 S1 — typography & shell layer

Appended at the end of `src/index.css` as one merge-friendly layer.
Scale: 11 eyebrow (mono, uppercase, 0.12em) / 12 label (medium, muted,
sentence case) / 13 dense body / 14 body / 16 section / 24 page title /
32 hero figure; tracking tightens with size (−0.022em display,
−0.011em headings, +0.015em labels). All figures are tabular lining
numerals; numeric table columns right-align. Shell: 216px sidebar,
34px nav rows, active item = elevated ground + cyan icon + 2px cyan
rail (no filled block); 54px header, quiet search field with mono kbd
hint. Focus is one 2px cyan ring + soft halo everywhere; motion is
120–240ms ease-out state change plus a 4px route settle, fully
disabled under `prefers-reduced-motion`. One sans (self-hosted Geist,
Inter fallback) + mono for hashes/telemetry/eyebrows; cyan is spent
only on active state, focus and links.

## Modern S2 — shell, status strip, Overview (supersedes values above)

Subtraction + hierarchy (S1 research,
`~/workspace/gaspass-modern-research/S1_RESEARCH.md`): the exchange pass
read cheap because every screen opened with a disclaimer wall, amber/
dashed warning chrome was spent everywhere, and five KPI cells carried
equal weight. Modern layer is appended at the end of `src/index.css`;
token values were edited in place.

- **Canvas/ladder (dark):** `--bg #0A0D10` < `--surface #11151B` <
  `--elevated #161C24` < `--elevated-hover #1C232E`; border `#222B35`,
  border-strong `#333F4C`. Text `#F2F5F8` / secondary `#A7B0BC` /
  muted `#98A5B3` (AA on every surface, recomputed by the test).
  Light mirrors on `#FAFAFA` / white with ink `#10161D`.
- **One accent:** frost `#2EBAC6` only for the primary action, active
  nav tick/icon, focus ring and the 2px verdict rule under the hero
  figure. Links inherit ink with a quiet underline. Amber/red/green
  are state only, shown as dot + word. **Dashed borders are banned** —
  demo/estimate provenance is a solid neutral pill tag with an amber
  dot; the tag text still says exactly what the figure is.
- **Type:** 11 tag / 12 caption / 13 dense / 14 body / 15 prose /
  17 panel / 20 section / 28 page title / 44 verdict hero; tracking
  −0.035em display → −0.006em body. Weights 400/500/600/700 only.
- **Radius/spacing:** 8px controls, 12px panels, pill tags; sidebar
  232px, topbar 56px, content max 1280px, section gap 40px, panel
  padding 24px. Depth is the surface ladder + hairline + one soft
  shadow step; no gradients, glass or glow (test-pinned).
- **Shell:** monochrome brand mark, sentence-case nav groups, active
  item = lifted fill + frost tick. Header right cluster is quiet
  neutral pills; the mode pill is neutral with a state dot (demo
  honesty lives in the word + status line + per-figure tags).
- **Environment:** one-line status summary (environment pill +
  demo/live wording + RPC state pill, STALE/offline called out)
  with the four axes verbatim behind an "Environment details"
  disclosure. Nothing is deleted; the wall no longer opens every
  screen. Print expands the axes.
- **Overview:** verdict panel — 44px available figure with frost
  ledger rule, four quieter supporting stats, provenance tag per
  cell, limits as a muted footnote row. Demo banner and query bar
  are single quiet lines under hairlines, not amber boxes.
