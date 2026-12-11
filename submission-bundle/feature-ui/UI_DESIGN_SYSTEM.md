# GasPass Design System — Pharos Frost Blue × Deep Graphite

Visual identity adopted 2026-12-11 (supplied brief; implementation by
agents). Runtime source of truth: CSS variables in `src/index.css`
(`html[data-theme]` blocks), mirrored for non-CSS consumers in
`DESIGN_TOKENS` (`src/theme.tsx`). No component hardcodes a colour.

This identity does **not** imitate Pharos logos or imply official
endorsement. No purple-pink Web3 gradients, neon, glow or
glassmorphism; graphite/slate is dominant and Frost Blue is a
selective signature (primary actions, active navigation, live events,
focus ring, key chart series).

## Token map (old → new, dark)

| Role | Old | New (exact brief token) |
|---|---|---|
| Background `--bg` | `#0B1020` | `#0C141B` |
| Sidebar `--sidebar` (new token) | surface `#111B2D` | `#101C25` |
| Card `--surface` | `#111B2D` | `#15232D` |
| Elevated `--elevated` | `#151E31` | `#1B2C37` |
| Border `--border` | `#263449` | `#293D49` |
| Primary accent `--brand`/`--frost` | emerald `#17C897` | Frost Blue `#4BC4DE` |
| Secondary `--cyan` (new token) | sky `#38BDF8` | `#258FAE` |
| Healthy `--success`/`--teal` | `#17C897` | muted teal `#55C6A5` |
| Primary text `--text` | `#F1F5F9` | `#F3F8FA` |
| Secondary text | `#94A3B8` | `#91A5B0` |
| Warning | `#F5B942` | `#E8B45C` |
| Critical `--danger` | `#F06464` | `#EF686B` |
| AI accent `--ai` (new token) | — | violet `#A78BFA`, AI surfaces only |
| Info `--info` | sky `#38BDF8` | Frost Blue `#4BC4DE` |

Derived (usage-adjusted, brand tokens unchanged): `--text-muted
#8499A6`, `--danger-text #F58A8D`, `--info-text #7ED6EA`,
`--on-brand #06232C`, `--border-input #6B8799`, soft tints at
13–14% alpha.

**Usage restriction:** secondary cyan `#258FAE` is 4.29:1 on card and
3.84:1 on elevated — below AA for normal text there. It is used only
for fills, chart series, borders and large elements; text that needs
the blue family uses Frost Blue (7.82:1 on card).

## Light theme

Existing architecture already supported light mode, so it is kept and
harmonized: bg `#EEF3F6`, sidebar/elevated `#E7EEF2`, card `#FFFFFF`,
border `#CBD8E0`, text `#10202B` / `#425A68` / muted `#526B7A`.
Exact brand hues fail AA as text on white (Frost Blue 2.05:1, teal
2.10:1, AI violet 2.72:1), so light text/fill roles use darkened
variants of the same hues — brand `#0E6E8C`, success `#14705A`,
warning `#7A5200`, critical `#B4232E`, AI `#6D28D9` — while
`--frost`/`--cyan`/`--teal` retain the exact hues for fills only.

## Contrast (WCAG 2.2 AA; normal text ≥ 4.5:1, non-text ≥ 3:1)

Computed with the WCAG relative-luminance formula.

### Dark

| Pair | Ratio |
|---|---|
| Primary text #F3F8FA on bg | 17.34:1 |
| Primary text on card | 14.97:1 |
| Primary text on elevated | 13.42:1 |
| Secondary #91A5B0 on card | 6.27:1 |
| Secondary on sidebar | 6.76:1 |
| Muted #8499A6 on card | 5.41:1 |
| Muted on elevated | 4.85:1 |
| Frost #4BC4DE on card | 7.82:1 |
| Frost on sidebar | 8.44:1 |
| On-brand #06232C on Frost | 7.98:1 |
| Cyan #258FAE on bg | 4.97:1 |
| Cyan on card (restricted: fills/large only) | 4.29:1 |
| Teal #55C6A5 on card | 7.64:1 |
| Warning #E8B45C on card | 8.48:1 |
| Critical #EF686B on card | 5.24:1 |
| Danger text #F58A8D on card | 6.79:1 |
| AI #A78BFA on card | 5.89:1 |
| AI on elevated | 5.28:1 |
| Info text #7ED6EA on card | 9.69:1 |
| Input border #6B8799 on card (non-text) | 4.24:1 |

### Light

| Pair | Ratio |
|---|---|
| Primary #10202B on white | 16.62:1 |
| Primary on bg #EEF3F6 | 14.87:1 |
| Secondary #425A68 on white | 7.26:1 |
| Muted #526B7A on white | 5.61:1 |
| Muted on elevated | 4.79:1 |
| Brand #0E6E8C on white | 5.79:1 |
| White on brand | 5.79:1 |
| Frost exact #4BC4DE on white (fill only) | 2.05:1 |
| Cyan exact on white (fill only) | 3.74:1 |
| Teal exact on white (fill only) | 2.10:1 |
| Success #14705A on white | 6.01:1 |
| Warning #7A5200 on white | 6.92:1 |
| Critical #B4232E on white | 6.52:1 |
| AI #6D28D9 on white | 7.10:1 |
| AI exact #A78BFA on white (not used for text) | 2.72:1 |
| Input border #6E8797 on white (non-text) | 3.77:1 |

## Product language

- **Dashboard:** calm, dense, analytical — graphite surfaces, Frost
  Blue only for the primary action / active state / live signal.
- **Security:** severity hierarchy is evidence-first; warning/critical
  tokens are reserved for state, never decoration; meaning is never
  colour alone (badges and labels carry text).
- **AI Intelligence / Copilot:** subtle violet (`--ai`) — answer-card
  left rule and the `AI · deterministic` badge; violet appears nowhere
  else.
- **Live Monitor / event heatmap:** Frost Blue events, restrained teal
  healthy, semantic warning/critical cells; intensity via token
  `color-mix`, legend + provenance + counts on every chart.
- **Developer Tools:** mono typography (`--font-mono`, `.mono` /
  `.telemetry`) for hashes, addresses, block numbers and telemetry;
  tabular numerals for metrics.

## Accessibility & interaction

Focus-visible ring in Frost Blue (dark) / darkened brand (light);
keyboard-operable nav, search and dialogs; `prefers-reduced-motion`
and forced-colors support; skip link; responsive sidebar → off-canvas
mobile nav; breadcrumbs, grouped navigation (Monitor / Security /
Insights / Build / Evidence / System), global search, network/mode
status in the topnav. Touch targets: nav/buttons ≥ 38px (≥ WCAG 2.2
AA 24px minimum with spacing); segmented controls 30px.
