# Round 5 S2 — UI/UX final: live-mode states, bundle, axe, mobile

Base `301cf7e` (Round 4 integration). All numbers below were measured
in this round, not carried over.

## 1. Performance: viem leaves the eager bundle

The index chunk's only viem value-imports were `formatEther`,
`isAddress`, `isHex` (format/query/Overview charts) — yet they dragged
all of viem into the vendor chunk every visitor pays before first
paint, including demo mode and the Proof/Developer screens that never
call the chain.

- New `app/src/hex.ts`: exact BigInt `formatEtherExact`, EIP-55-strict
  `isAddressStrict` (own Keccak-256, ~60 lines), `isHexString`.
  Semantics are **not** loosened: `hex.test.ts` differentially tests
  all three against viem (45 checks, incl. corrupted-checksum
  addresses and `2^256-1` formatting). viem is a test-only oracle.
- `vite.config.ts`: vendor chunk is React-only (function-form
  `manualChunks`; the array form left react-dom in index). viem is
  deliberately **not** manual-chunked — naming it made Rollup park
  the shared `__vitePreload` helper in the viem chunk, putting a
  static import + modulepreload of all of viem back into index
  (caught by inspecting `dist/index.html`, now gated, see below).
  Generated ABIs get their own lazy chunk so Policies/simulator
  visitors don't pay for them either.
- Geist Sans 400/600 woff2 are preloaded from the finished bundle
  (hashed names injected at build time, never hand-written).

Measured (node:zlib gzip, as `scripts/check-bundle-budget.mjs`):

| Chunk | Before | After |
|---|---|---|
| index | 356,350 B raw / 110,880 gzip | 151,724 B / 47,508 gzip |
| vendor | 305,870 B / 98,088 gzip (React+viem) | 223,078 B / 69,169 gzip (React only) |
| initial (index+vendor+css) | ~218,800 gzip | **126,607 gzip (−42%)** |

Honest scope: live mode still downloads the viem chunk (~286 kB raw /
~91 kB gzip) + ABIs (~85 kB / ~7 kB gzip) right after the shell
paints, when the live adapter loads. The win is first paint for
everyone, and never downloading viem at all in demo / Proof /
Developer. The budget gate was tightened to the new reality
(index 52k, vendor 76k, initial 138k gzip) and now also **fails if
index.html modulepreloads a lazy chain chunk** (viem/http/abis/
liveAdapter) or the font preloads disappear.

## 2. Live-mode states: age, STALE, offline, auto-recheck

Before: the env-bar showed a wall-clock check time and nothing else —
a tab left open ten minutes still read "LIVE · connected" with no
hint the reading was old, and going offline changed nothing.

- `app/src/liveFreshness.ts` (pure, 21 boundary tests): age
  classification fresh (<75 s) / aging / **stale (≥180 s, labelled
  STALE in the env-bar)** / unknown (never-checked and future-dated
  checks are unknown, never fresh).
- The RPC cell now shows "Checked 35s ago" ticking in live mode.
- **Auto-recheck**: connection + configured-address axes re-run every
  60 s in live mode while the tab is visible and the browser is
  online (immediately on tab-return / reconnect). Panel data still
  refreshes on explicit Refresh — the UI says so — so this never
  becomes dozens of RPC calls a minute.
- **Offline banner**: browser offline is its own state, distinct
  from an RPC error; values on screen are labelled as the last
  check's and stale until connectivity returns.

## 3. Accessibility: real axe-core audit, 23 → 0

New `app/scripts/a11y-audit.mjs` (`npm run audit:a11y`): serves
`dist/`, drives headless Chrome over CDP (no Playwright dependency),
injects axe-core 4.14.1 (new devDependency), checks all 17 routes ×
desktop 1440×900 + mobile 390×844 for axe violations and horizontal
overflow. Not in `npm test` — it needs a Chrome binary
(`CHROME_PATH`); exit 2 says so plainly instead of passing silently.

First run (demo): **23 violation nodes**. Fixed, not suppressed:

- `link-in-text-block` (serious): inline prose links underlined.
- `aria-prohibited-attr` (serious): `aria-label` removed from bare
  SVG `<circle>`/`<g>` chart children (legend/table carry values).
- `empty-table-header` (minor): sr-only "Explorer link" headers.
- `scrollable-region-focusable` (serious, mobile): table regions
  become keyboard-focusable **only while actually overflowing**
  (measured in App, unique `aria-label` per region — the first fix
  tripped `landmark-unique`, also fixed).
- `label-content-name-mismatch` (serious, live only): bell badge
  "1" glyph → dot; the accessible name already says "1 RPC error".
- Overflow bug found by the audit: an sr-only span inside a wide
  table cell escaped the scroll clip and stretched mobile Proof to
  569 px; cells containing sr-only are now its containing block.

Final: **demo 34/34 checks 0 violations, 0 overflow; live
(overview/security/proof/developer × 2 viewports) 0 violations,
0 overflow.** Still no screen-reader session — axe is not that, and
the README keeps saying so.

## 4. Mobile polish

- Query inputs 16 px / ≥44 px targets at ≤760 px (no iOS focus zoom).
- Long hex wraps in kv/table cells; env-bar detail wraps at ≤480 px.
- Verified by the audit: no horizontal overflow on any route at
  390 px, demo or live.

## 5. Screenshots + social preview

- Fresh live captures (genuine Atlantic reads via a local read-only
  forwarder, same method as the Frost set; blocks ~34,454,5xx):
  `app/docs/screenshots/r5-live-{overview-dark,overview-mobile,
  security-dark,proof-dark,developer-dark}.png`. Inventory updated
  in `docs/SCREENSHOTS.md`. Axes left as captured (e.g. a pending
  configured-address check stays UNKNOWN in frame).
- `docs/social-preview.png` regenerated with current counts
  (app 1,007/1,007); upload remains an owner-only GitHub UI action.

## Tests

App suite **920 → 1,007** (+87: hex 45, liveFreshness 21,
uxRound5 21), typecheck clean, production build clean, bundle gate
PASS. `app/package.json` gains `audit:a11y` + the three test suites.
