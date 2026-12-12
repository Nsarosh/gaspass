# UI/UX improve2 (Sergeant 2) — mobile, a11y, first 30 seconds

Base: `f2c8f87` (app 1,168 tests). Branch: `improve2-s2-ui`.
Method: built `app/dist`, headless Chromium (Playwright cache build)
over CDP, axe-core 4.14.1 injected per route; DOM probe for overflow,
touch-target sizes, input font sizes, heading order, duplicate ids.
Routes: all 17 + honest 404. Widths: 360 / 390 (+1440 in the audit
script). Themes: dark + light. Modes: demo (deterministic) and live
(RPC unreachable from the audit sandbox, so the audited live state is
the honest NOT CONNECTED / UNKNOWN one — never fake live).

## Findings (before) → fixes

### 1. Mobile first screen was all shell chrome (judge first 30s)
At 360px demo Overview: env-bar 439px + demo banner 244px + query
bar 307px pushed the screen `<h1>` to **1114px** — the entire first
viewport was trust chrome, no product content or value proposition.
Fixes are disclosures, not deletions; LIVE/DEMO/UNKNOWN wording is
unchanged and every qualifier stays in the DOM:

- Env-bar (≤760px): axis labels, pills and values always visible;
  the four qualifier paragraphs + check list collapse behind an
  "Axis details & qualifiers" toggle (`aria-expanded`). Desktop
  unchanged (toggle hidden, details always shown).
- Demo banner: "DEMO ENVIRONMENT — sample data…" headline always
  visible; the verified-record qualifier moves into a native
  `<details>` disclosure.
- Query bar (≤760px): fields collapse behind a summary naming the
  inspected policy/user (abbreviated) with an Edit toggle; values
  keep applying while collapsed, and a parse error is surfaced in
  the collapsed summary. Desktop layout identical
  (`.query-fields { display: contents }`).
- Print expands all disclosures and hides the toggles.

Result: `<h1>` at **552px** (360px) / 548px (390px), with the
Overview value proposition inside the first viewport. Developer
Hub / Proof h1: 527→305px; Settings 789→460px; 404 589→367px.

### 2. Light-theme badge contrast (axe serious ×8)
Light Overview architecture-node badges failed `color-contrast`:
translucent soft tints composited over `--bg-subtle` put
success/info badge text at 4.42:1 / 4.27:1. Light soft tints are
now solid hex (the old composite over `--surface`), so badge text
is 5.10–6.15:1 on any surface. `--text-muted` also bumped in both
themes (was 4.23:1 dark / 4.42:1 light on `--elevated-hover`;
now ≥4.6:1 everywhere). A new test computes WCAG ratios from the
actual CSS tokens so this cannot silently regress.

### 3. Live Security Center crashed on slow/unreachable RPC
Live audit (9s wait): Security Center had no `<h1>` — the whole
screen was in its ErrorBoundary. Root cause: `SponsorRiskPanel`
froze `nowSeconds` at mount; adapter reads landing seconds later
carried `observedAtSeconds` (their local check time) after that
frozen clock, and `sponsorRiskFromReads` rightly throws on
"future evidence". The panel now assesses against the wall clock
at assessment time (genuinely future evidence still throws), and
the ErrorBoundary fallback keeps the screen `<h1>` so a crash
never leaves a route headless. After the fix, live Security with
unreachable RPC renders h1 + NOT CONNECTED / UNKNOWN axes + panel
error cards with retry — honest, no crash.

### 4. Touch targets + iOS input zoom (mobile)
Before: 11–51 visible controls per route under 44px at 360px
(`btn.sm` 30px, tabs/segmented 30–38px, topnav icons 34×38px,
summaries 18px, table links 21px) and text inputs at 12.5–14px on
most routes (iOS Safari zooms on focus below 16px; only the query
bar / FAQ / planner had the floor). Now ≤760px: buttons, tabs,
nav, segmented, search/menu rows, FAQ chips ≥44px; summaries
≥32–44px; all text-like inputs 16px / ≥44px. Table links get a
real inline-block 24px floor at all widths (32px mobile).
After: most routes have 1–6 sub-44px controls left, all ≥24px
(checkboxes inside 44px labels, prose links, table links) —
WCAG 2.5.8 AA met; the remaining gap to 44px-everywhere is
deliberate density in tables/prose.

### 5. Audit coverage locks
`scripts/a11y-audit.mjs` now also covers 360px, `--light`, and
the honest 404 route (previously 390px/dark/17 routes only —
which is how finding 2 shipped).

## Evidence (after)

- `npm run audit:a11y` (demo/dark): **54 route/viewport checks,
  0 axe violations, 0 horizontal overflow.**
- `node scripts/a11y-audit.mjs --light`: **54 checks, 0 / 0.**
- Live subset (overview/security/proof/settings × 3 widths):
  security crash reproduced before, fixed after (see §3);
  remaining live state is NOT CONNECTED / UNKNOWN with panel
  error cards — no fake live values.
- DOM probe 360/390 × dark/light × 18 routes: 0 overflow,
  0 heading-order skips, 0 duplicate ids; h1 positions above.
- Interaction probe (360px): env toggle expands qualifiers with
  `aria-expanded`; query Edit reveals 16px fields, invalid value
  surfaces in collapsed summary; banner disclosure opens with
  full qualifier text; drawer opens focused on Close, Escape
  returns focus to hamburger, nav items 44px; mobile search
  focuses combobox (`aria-expanded`, 16px), Escape closes;
  `?` shortcuts dialog traps focus, Escape closes;
  `prefers-reduced-motion` collapses transitions.
- Tests: app **1,229/1,229** (1,168 + 61 new `uxImprove2`),
  typecheck clean, production build clean.

## Residual limits (honest)

- No real screen-reader session (NVDA/VoiceOver) and no physical
  device: a11y evidence is axe + DOM/focus probes in headless
  Chromium. Touch sizes are measured rects, not finger tests.
- Live audit ran with the RPC unreachable from the sandbox, so
  the connected-live rendering was not re-audited this round;
  the UNKNOWN/NOT CONNECTED states were.
- Prose inline links remain ~21–28px tall (WCAG 2.5.8 inline
  exception; vertical padding expands the hit area but not the
  measured rect). Table links are 32px on mobile, not 44px.
- Overview is still a long page (~18.8k px at 360px); this round
  fixed the first screen, not total length. Judge checklist +
  jump nav remain the guided path.
- Desktop first screen unchanged except the shorter demo banner
  (h1 549→542px at 1440px).
