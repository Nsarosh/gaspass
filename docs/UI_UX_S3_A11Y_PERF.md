# UI/UX overhaul S3 — accessibility, mobile, performance, screenshots

Branch `uiux-s3-a11y-perf` from `75db1a3` (main). Scope: WCAG 2.2 AA
audit + fixes, mobile/touch, bundle/font performance, before/after
screenshots. No visual redesign — that is S1/S2's surface; this pass
keeps the Frost Blue/graphite identity exactly as shipped.

Method: headless Chrome (Playwright Chromium) driving the production
build over CDP — the repo's own `app/scripts/a11y-audit.mjs` (axe-core)
plus a DOM probe (overflow, target sizes, headings, landmarks, names,
tab order, drawer/dialog/menu keyboard behaviour, reduced-motion and
text-spacing emulation) at 320 / 360 / 390 / 640 (200% zoom of 1280) /
1440px, dark and light, demo and live. The live RPC is unreachable
from the audit VM, so live runs audited the honest UNKNOWN /
NOT CONNECTED states — which is where one real bug was hiding.

## Headline results

| Check | Before | After |
|---|---|---|
| axe (demo, dark) | 54 route/viewport, 0 violations | 72 route/viewport (320px added), 0 violations |
| axe (demo, light) | 54 route/viewport, 0 violations | 72 route/viewport, 0 violations |
| axe rule set | axe defaults | explicit WCAG 2.0/2.1/2.2 A+AA tags (incl. target-size 2.5.8); incomplete nodes reported, not hidden |
| Horizontal overflow | none at 360/390/1440 demo; **3px at 320 live** (raw RPC URL in UNKNOWN banner) | none at 320/360/390/640/1440, demo or live |
| Mobile controls <44px (390px, 18 routes) | 74 | 11 (5 judge checkboxes whose label row is the 44px target; 6 inline prose links under the WCAG 2.5.8 inline exception) |
| Desktop controls <24px (AA floor) | summaries 18–19px on every route | none except inline prose links (inline exception) |
| Heading order / landmarks | no skips; redundant complementary landmark | no skips; landmark removed |
| dist size | 1,797,953 B | ~1.64 MB (−162 kB dead .woff fallbacks) |
| App tests | 1,229 | 1,274 (+45 in `uxA11yPerf.test.ts`) |

Axe "incomplete" nodes remain numerous (mostly color-contrast over
layered/box-shadow backgrounds and a few aria-prohibited-attr cases
now fixed). Incomplete means axe could not decide — it is not a pass.
Contrast for those surfaces is verified from the design tokens
instead (`uxImprove2.test.ts` badge/text pairs, `uxA11yPerf.test.ts`
placeholder/focus/input-border pairs, both themes). The audit script
now prints the incomplete count so it cannot be mistaken for zero.

## What already passed (verified, not assumed)

- Contrast: text/badge tokens ≥4.5:1 on every surface in both themes;
  focus colour and input borders ≥3:1 (non-text). No purple gradient,
  glass or glow anywhere; violet is AI-surface only.
- Keyboard: skip link first on desktop, visible 2px focus outline on
  every tab stop probed, drawer focus-in + Tab trap + Escape return,
  shortcuts dialog trap + return, tabs roving tabindex with
  Arrow/Home/End, combobox arrows/Enter/Escape, route change moves
  focus to main, scrollable tables become focusable only while they
  overflow. No focus-obscured candidates in a 60-tab walk.
- Reflow: no page-level horizontal scroll at 320px or 640px (200%
  zoom) on any of the 18 routes; WCAG 1.4.12 text-spacing overrides
  cause no overflow at 320px; tables scroll inside labelled regions.
- Reduced motion: emulation shows zero running animations, skeleton
  shimmer and spinner off, smooth-scroll jump respects the query.
- Semantics: one visible h1 per route (Proof's second h1 is
  print-only), no heading-level skips, labelled nav/breadcrumb/search
  landmarks, every input labelled, charts carry img summaries plus
  tabular alternatives, status text never colour-alone.

## Defects found and fixed

1. **Placeholder contrast.** No `::placeholder` rule, so placeholders
   rendered in UA grey `#757575` — ~4.0:1 on both themes' input
   backgrounds, under AA 4.5:1 (axe does not check placeholders).
   Now `--text-muted` at full opacity (≥4.5:1 both themes, tested).
2. **Summary targets.** Disclosure summaries were 18–19px tall on
   desktop (under the 2.5.8 AA 24px floor) and 32px on mobile. Now
   24px desktop / 44px mobile.
3. **Mobile targets at 28–40px.** Table hash links (32px), tooltips
   (32px), standalone judge/narrative links (28px), sort headers
   (32px), menu-note actions, toast dismiss (36px), skip link (40px)
   are now 44px on mobile. Inline sentence links deliberately keep
   the inline exception — 44px boxes inside prose would break
   reading flow.
4. **Names that depended on hidden labels.** Refresh's label hides
   ≤1560px leaving only a `title`; the network pill's name collapsed
   to "688689" ≤1320px; the wallet pill likewise. All three now have
   stable accessible names containing their visible text
   (label-in-name); the network pill uses an sr-only prefix so the
   visible text stays part of the name.
5. **Menu pattern claimed, disclosure delivered.** Network/account/
   bell popovers carried `aria-haspopup="true"` (promising menu
   keyboard behaviour) while containing theme toggles, links and a
   disabled button. They are disclosures: `aria-expanded` +
   `aria-controls`, no haspopup. Arrow keys were never wired and now
   are not promised.
6. **Search options were `<button role="option">`** — interactive
   elements inside a listbox. Now plain option rows driven by
   `aria-activedescendant`; group labels are `role="presentation"`.
7. **Drawer background browsable by AT.** Tab was trapped, but the
   page behind the scrim was not inert, so screen-reader virtual
   browsing could read/activate it. `main-wrap` and the skip link are
   now `inert` while the drawer is open, scoped to the ≤760px
   breakpoint so a resize to desktop cannot inert the page. Closing
   returns focus to the hamburger unless route-change focus already
   landed in main.
8. **Redundant landmark.** The sidebar `<aside aria-label="Primary">`
   wrapped the labelled `<nav aria-label="Sections">` — two landmarks
   for one region. The wrapper is now a plain div.
9. **`aria-label` on generic elements** (prohibited/ignored): five
   `kv-grid` divs, the code-block `<pre>`, Copilot answers div, and
   chart `<g>` children inside `role="img"` SVGs. Groups/region roles
   added where the label is real; chart `<g>` labels removed (the SVG
   summary + data table carry the values).
10. **Toast timing + live regions.** Toasts auto-dismissed after
    4.5s even while hovered or containing keyboard focus (focus drop
    to `<body>`), and an `aria-live` wrapper around `role="status"`
    children risked double announcement. Dismiss now pauses on
    hover/focus, live semantics are per-toast, errors are `alert`.
11. **Tooltip not dismissible** (1.4.13): Escape now hides the tip
    without moving focus.
12. **Live UNKNOWN overflow at 320px.** The RPC error banner embeds
    the endpoint URL — an unbreakable token that pushed the page 3px
    wide. Error text now wraps anywhere. The same screenshot showed
    the topnav title truncated to "Over…" because a flex spacer
    competed with the title block; spacer yields ≤560px and title
    sizing is hand-tuned ≤420px, keeping 40px icon targets.
13. **Focus details.** `scroll-padding-top` so focused/anchored
    content clears the sticky topnav (2.4.11); main no longer draws a
    full-page outline when it receives skip-link/route focus;
    forced-colors mode gets a real outline on text inputs (box-shadow
    rings are stripped there).

## Performance

Before (production build, `75db1a3`):

- dist 1,797,953 B. Eager: `index` 158.45 kB (gzip 49.29),
  `vendor` (React) 223.08 kB (69.17), CSS 56.41 kB (11.25),
  fonts 4× woff2 (~138.9 kB) **plus 4× .woff fallbacks (162 kB)**
  that no woff2-capable browser downloads.
- Lazy and correct already: every screen except Overview, both
  adapters, JudgeGuide and RunwayPlanner are separate chunks; viem
  (`http` 286.44 kB / gzip 91.49) + ABIs (85.53 / 7.14) load only
  with the live adapter or viem-using screens, never up front.
  Overview's initial requests: shell, CSS, index, vendor, 400/600
  font preloads, then demo adapter + JudgeGuide + RunwayPlanner.
- Render-blocking is one stylesheet; the inline loading shell paints
  first with honest copy; module scripts are deferred by default.

Changes:

- **woff2-only `@font-face`** declared in `index.css` (same weights,
  `font-display: swap`); Fontsource CSS imports removed from
  `main.tsx`. Dist drops ~162 kB; rendering identical in every
  evergreen browser. The vite font-preload plugin still matches the
  emitted 400/600 woff2 names (verified in built HTML).
- **Live-only RPC preconnect.** The bootstrap script now preconnects
  to the RPC origin (or a saved override's origin) only when the
  session will actually read the chain — saved live choice or the
  build's live default, stamped into a meta tag by vite.config
  before the bootstrap runs. Demo attempts no RPC connection at all,
  not even a TLS handshake, so the demo banner's wording stays
  literally true.
- Cost of the a11y fixes: index +~1.2 kB, CSS +~1 kB raw. Net dist
  still ~157 kB smaller.

Not done, deliberately: splitting the 56 kB stylesheet per route
(global design system; gzip 11.4 kB is not the bottleneck),
preloading 500/700 fonts (swap already covers them; more preloads
compete with CSS/JS on slow links), deferring JudgeGuide/
RunwayPlanner mounting until scroll (their anchors and the palette
guide events need them mounted; chunks are already lazy and
non-blocking), and shrinking viem further (named imports already
tree-shake; it is lazy). Largest lazy screen is AI Intelligence
(88.16 kB) — worth S1/S2 attention if it grows.

## Screenshots

`docs/screenshots/uiux-overhaul/before/` — 24 PNGs captured from the
unmodified `75db1a3` build: overview / policies / security / proof /
developer / settings × desktop 1440 + mobile 390 × dark + light.
All are **DEMO** (deterministic sample data, labelled DEMO in-frame);
no live values are claimed by any of them.

`docs/screenshots/uiux-overhaul/after/` — overview + security,
desktop + mobile, dark demo, plus
`overview-mobile320-dark-live-unknown.png`: live mode with the RPC
unreachable from the audit VM, showing UNKNOWN / NOT CONNECTED
exactly as rendered (title fits, banner wraps, no overflow). That is
the honest live state from this environment — not a connected LIVE
capture, and it is named as such.

## Human-crafted feel — patterns flagged for S1/S2

The shell already avoids the generic AI-SaaS tells: no gradients,
glass, glow or stock hero; dense ledger/env-bar surfaces, tabular
numerals, provenance lines. What still reads template-made, in
rough order of visibility:

1. **Uniform card treatment everywhere** — same radius, border and
   padding on nearly every panel regardless of importance; hierarchy
   comes from headings alone. Varied surface weight (ledger vs card
   vs bare section) exists in places and could carry more of the
   layout.
2. **Pill/badge density** — status pills, source badges, mode pills,
   trust pills and dashed demo badges stack up; several screens show
   three badge systems at once. Each is honest, together they read
   as generated UI chrome.
3. **Uppercase micro-labels on every metric** (11px, letter-spaced)
   — the single most repeated visual motif; an editorial treatment
   would vary label style by section.
4. **Generic shell copy** — flagged here ("Security Command
   Center" brand tag, "at a glance" subtitles, "New here? Verify
   GasPass in about 2 minutes") and rewritten in the integration
   merge that landed this branch: the brand tag now names the
   product, and the framing lines say what each page actually
   holds.
5. **Identical icon-chip metric cards** (icon in tinted rounded
   square + label + value) — the canonical SaaS stat card. The
   env-bar and ledgers feel hand-built by contrast.
6. **Code-comment archaeology** — phase/sergeant/round references
   throughout the source. These are truthful project records and
   must not be falsified or deleted to look human; if anything,
   they are evidence of process. Flagged only so nobody "cleans"
   them into fake authorship.

None of these were changed in this branch: they are S1/S2's design
surface, and several (badges, provenance) carry honesty semantics
that must survive any restyle.

## Verification

- `npm --prefix app run typecheck` — clean.
- `npm --prefix app test` — 1,274 passed, 0 failed (45 new).
- `npm --prefix app run build` — clean; dist ~1.64 MB, woff2 only,
  font preloads present, data-source-default meta stamped `live`
  from `.env.production`.
- axe demo dark + light: 72 + 72 route/viewport checks, 0
  violations, 0 overflow (320px included).
- axe live (UNKNOWN states) overview/security/proof: 0 violations,
  0 overflow after the banner fix.
- DOM probe re-run after fixes: drawer background inert, menus
  disclosure-pattern, reduced-motion clean, text-spacing clean,
  mobile <44px targets 74 → 11 (exceptions documented above).

Not verified here: a real screen-reader session (NVDA/JAWS/VoiceOver)
and a connected-LIVE capture — the RPC is unreachable from this VM.
Both remain open items for the parent, unchanged by this branch.
