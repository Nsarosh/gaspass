# Day 2 UX / judge path (improve-s1-ux)

Scope: first-screen proof, bundle split, one LIVE/DEMO/UNKNOWN visual
language, guided "Verify in 2 minutes", keyboard + 200% zoom checks.
No certification claim is made; this records checks actually performed.

## What changed

- **First-screen proof** (`src/components/FirstScreenProof.tsx`, top of
  Overview, rendered before/independent of the budget load):
  environment pill, 4 verified live UserOps (3 included, 1 failed
  bundle), I1 identity recomputed in-browser (`verifyLiveEvidence()`),
  live paymaster 23,520 B / 1,056 B EIP-170 margin, evidence links,
  honest-limits line. All numbers computed from
  `src/data/liveEvidence.ts` / `src/data/proofEvidence.ts`.
- **One visual language**: `EnvironmentPill` (LIVE / DEMO / UNKNOWN)
  reuses the trust-pill shape in the shell env-bar (every route) and
  the Overview proof card. The word is derived in `src/judgePath.ts`:
  LIVE only when the live adapter is selected **and** this session's
  RPC check answered `connected`; pending/disconnected/error = UNKNOWN;
  demo = DEMO always. Unit-tested in `src/judgePath.test.ts`.
- **Verify in 2 minutes**: native `<details>` judge path (keyboard
  operable without JS handlers) with 5 steps — first-screen proof →
  Proof & Verification → spot-check a hash → `./judge-repro.sh`
  (preflight CLI documented at `sdk/PREFLIGHT_CLI.md`) → limitations.
  Every step states what it does **not** prove.
- **Bundle split**: adapters are lazy chunks. The live adapter carries
  the generated ABIs; the demo adapter carries sample data; only the
  selected environment downloads. Measured with `npm run build`
  (same machine, before = HEAD 0ffaec8):
  - index chunk: **452.89 kB → 338.81 kB** (−114.08 kB, −25.2%);
    gzip 120.88 kB → 105.07 kB.
  - New lazy chunks: `liveAdapter` 21.72 kB (gzip 6.23),
    `abis.generated` 83.22 kB (gzip 6.96), `demoAdapter` 17.80 kB
    (gzip 5.55, never downloaded in live mode).
  - vendor unchanged: 305.87 kB (gzip 98.09). Routes were already
    lazy; Overview stays eager as the first screen.
  - Adapter chunk failure renders an UNKNOWN banner + Retry; an
    environment switch clears the adapter immediately so demo values
    never render under a live label while loading.

## Keyboard-only checks performed (code audit)

No browser binary was available in this environment, so these are
source-level checks, not a live keyboard walkthrough — a live pass is
still recommended before submission.

- Skip link present and focus-moving (hash routing safe) — Layout.
- Nav items, menus, search, theme, refresh are native `<button>` /
  `<input>`; menus carry `aria-expanded`/`aria-haspopup`; Escape
  closes menus/mobile nav and returns focus to the trigger; `/`
  focuses search outside form fields.
- Tabs (Developer Hub, Proof, Security Center) use the shared Tabs
  component with arrow-key handling and `aria-controls`/
  `aria-labelledby` panel pairing; panels are `tabIndex={0}`.
- New judge path uses native `<details>/<summary>` + real links —
  reachable and operable by keyboard, visible `:focus-visible`
  outline from the global rule.
- Dialog Escape handling present in `ui.tsx`; tooltips focusable with
  `aria-describedby`.
- No clickable `<div>`/`<span>` found in the audited shell/Overview
  path (scrim/overlay click targets are `aria-hidden`/`presentation`
  with keyboard equivalents: Escape / close buttons).

## 200% zoom / reflow checks performed (CSS audit)

200% zoom on a 1280px viewport ≈ 640 CSS px; WCAG reflow target
320 CSS px. Checked breakpoints and fixed-width risks:

- **Defect fixed**: `.table-wrap` used `margin: 0 -18px` against
  `.card` padding 16px (14px ≤760px), overflowing the card 2–4px per
  side — page-level horizontal scroll risk at high zoom. Now matches
  card padding exactly at both breakpoints.
- **Defect fixed**: `.query-bar .field` `min-width: 200px` →
  `min(200px, 100%)`, matching the existing filter-bar pattern.
- New proof grid: 4 → 2 (≤1020px) → 1 column (≤560px),
  `minmax(0,1fr)` + `overflow-wrap:anywhere` on values/hashes.
- Env-bar already reflows 4 → 2 → 1; tables scroll inside
  `.table-wrap`; grids collapse to one column ≤760px.
- `prefers-reduced-motion` and `forced-colors` rules already present;
  proof card added to the forced-colors border rule.

Remaining: live keyboard walkthrough + screenshot pass at 200% zoom
in a real browser (not available here) before Dec 18 submission.
