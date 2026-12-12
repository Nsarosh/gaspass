# GasPass design system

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
