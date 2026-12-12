# GasPass — Top-1 QA Audit (Sergeant 3, 2026-12-13)

Base: `8379323` (layout-text-fix), branch `top1-s3-qa`. Scope: visual QA,
accessibility, performance, honest final-audit groundwork. **Global palette
was NOT touched — the Medusa palette session merges separately; every
colour judgement below is provisional until that merge lands and this audit
is re-run.** Live RPC was unreachable from the audit sandbox, so live mode
was audited in its genuine RPC-unavailable / UNKNOWN state (which is itself
a state judges will hit); connected-live rendering was not re-verified here.

## Method

- Built `app/dist`, served locally, drove headless Chromium over CDP via the
  repo's own `app/scripts/a11y-audit.mjs` (axe-core, explicit WCAG 2.2 AA
  tag set, incomplete reported separately — undecided, never passes).
- All 18 routes (17 screens + unknown-route 404) × 1440 / 390 / 360 / 320 px,
  demo mode, dark **and** light; live/UNKNOWN subset (overview, security,
  proof × 1440/320).
- Contact-sheet visual inspection of every route at desktop and 320 px,
  plus full-size reads of overview (dark/light/live), sponsorship 320.
- Keyboard probe: real Tab events on Overview, computed outline of every
  focused element sampled (28 stops).
- Long-number stress: injected `1,234,567,890.123456 PHRS` into stat cells.
- Bundle inventory from the production build; RPC cadence read from source.

## Gate numbers (exact, this branch)

| Gate | Result |
| --- | --- |
| App tests (`npm --prefix app test`, 25 suites) | **1,528 passed, 0 failed** |
| Typecheck (`tsc --noEmit`) | clean |
| Build (`tsc && vite build`) | clean, ~6–10 s |
| Axe demo/dark, 72 route×viewport checks | **0 violations, 0 overflow**, 2,294 incomplete nodes (post-fix final run) |
| Axe demo/light, 72 checks | **0 violations, 0 overflow**, 2,284 incomplete nodes (post-fix final) |
| Axe live/UNKNOWN, 6 checks (1440+320) | 0 violations, 0 overflow, 292 incomplete |
| Keyboard focus | 2 px solid outline on every sampled stop; skip link present; route change moves focus to main |
| Long-number stress | no horizontal overflow at 1440 px |

Axe "incomplete" is dominated by `color-contrast` nodes axe cannot decide
over layered/panel backgrounds (overview alone: 7–8 such nodes + 1
`label-content-name-mismatch`). 0 violations therefore means "no decidable
WCAG 2.2 AA failure", **not** "contrast proven everywhere" — roughly 31
undecided nodes per route×viewport check still rest on token-level checks
in `uxA11yPerf.test.ts`, not on rendered-pixel proof. A real screen-reader
session was not run and cannot be claimed.

## Fixes made on this branch (failing-first: 1 hardening + 5 uxA11yPerf checks red before, green after)

1. **RPC error dump** — live UNKNOWN banner and hero verdict printed raw
   viem boilerplate (`URL: [url-redacted] Request body: {"method":…}
   Details: … Version: viem@2.58.10`) twice on the first screen.
   `sanitizeAdapterErrorText` now keeps only the human first sentence
   ("HTTP request failed."); credential redaction unchanged.
2. **320 px topnav title** truncated to 3–4 chars (59 px box for a 126 px
   title). Mobile topnav now hides the keyboard-shortcuts and theme-toggle
   buttons (both reachable elsewhere: `?` key / account menu / Settings)
   and the duplicate sub-line; title wraps instead of ellipsising.
   Measured after: 121/121 px, "Sponsorship" fully visible at 320 px.
3. **Hero stat wrap** — "25.0000 / PHRS" wrapped to two lines at 52 px
   while sibling stats stayed one line. Hero metric is now
   `clamp(32px,3.4vw,46px)` + `nowrap`; measured one line at 1440 and 320.
4. **Sidebar pill labels** ("Trust & Reputation", "Sponsor Intelligence")
   wrapped to two lines, uneven pill heights. Nav metrics tightened
   (13.5 px, gap 10, padding-inline 12); labels now single-line.
5. **Heading-less first paint** — cold desktop Overview had no `<h1>` until
   the lazy screen landed (axe audit read `h1=null`). Loading skeleton now
   carries the route title as an sr-only `<h1>` on all 17 lazy routes +
   adapter-loading state.
6. **Dead selector** `htmlhtml[data-theme='dark'] .brand-tag` → `html[…]`.

Not fixed here (deliberate, see weaknesses): repeated honesty banners,
hero scale, CSS weight, RPC recheck cost.

## Performance

- Initial route payload (gzip): index 54.3 kB + vendor (React) 69.2 kB +
  CSS 30.0 kB ≈ **153 kB**, plus two preloaded Geist weights (~68 kB raw).
  viem (`http` chunk, 286 kB raw / 91.5 kB gzip) and ABIs (85.5 kB) are
  lazy and never load for demo/Proof/Developer — good.
- CSS is the bloat: **186 kB raw, 4,020 lines** of layered overrides where
  later blocks re-specify earlier ones (`.page-head h1` is defined 10+
  times). No safe mechanical purge exists; a consolidation pass is real
  work, not a cheap win, and would collide with the pending palette merge.
- RPC: connection+verification recheck every 60 s in live mode (visible,
  online, idle only — correct gating). But verification re-runs `getCode`
  across the configured contracts each tick, so the "2 bounded reads"
  comment in `liveFreshness.ts` understates the real per-minute cost
  (~6–8 reads/min/tab). Honest freshness vs RPC load is a product call;
  flagged, not silently changed.
- Overview is eager in the index chunk (179 kB raw) while 16 screens are
  lazy — defensible for first paint, but it caps how light the shell can get.

## Honest scores /10 (not inflated; palette pending)

| Dimension | Score | Justification |
| --- | ---: | --- |
| Originality | 7 | Editorial/poster shell + honesty-axes model is genuinely distinctive vs generic admin dashboards; still recognisably a sidebar dashboard underneath. |
| First impression | 6 | Striking wordmark hero, but the first screen is mostly banner + poster; no live figure is visible without scrolling, and in demo the verdict reads "NOT CONNECTED" in display type — honest, but a judge's first read is negative. |
| Hierarchy | 6 | Strong type scale, but every route repeats env bar + demo banner + query bar before its own h1 (~35 % of desktop fold, ~55 % at 320 px), flattening per-screen hierarchy. |
| UX / navigation | 7 | 17 screens grouped by question, search, judge checklist, next-steps, breadcrumbs; breadth itself is the cost — several screens overlap (Intelligence vs AI vs Analytics) and a first-time judge cannot tell which to open. |
| Technical credibility | 8 | Wei-exact I1, UNKNOWN-never-faked model, CSP, redacted errors, 1,528 app checks; docked for CSS layering debt and the understated RPC-cost comment. |
| Evidence | 8 | Proof screen links claims to tx/ledger evidence with not-proven boundaries stated; docked because evidence is point-in-time and the white proof panel breaks the dark theme's visual system. |
| Data integrity | 9 | Demo/live/verified axes never merged, stale labelled, offline banner, no stale-as-live anywhere found. The strongest dimension. |
| Responsive | 7 | 0 overflow at 320/360/390/1440 on all routes, tables scroll in labelled regions; docked for banner-eaten mobile fold and topnav crowding (partly fixed here). |
| Completeness | 6 | Read-only by design and says so; but no bundler on Atlantic, streams OFF, registration/funding still pending organizer — the product story has visible unfinished edges no UI polish can hide. |

Mean ≈ **7.1/10**. Top-1 contention rests on data-integrity/evidence
differentiation, not on visual supremacy; a competitor with a cleaner
first screen and equal honesty would beat this today.

## Top-5 weaknesses

1. **Honesty chrome eats the product.** Env bar + demo banner + query bar
   precede every screen's content; at 320 px the h1 starts below ~55 % of
   the fold. The axes model is right; its per-route repetition is not.
2. **First screen sells the poster, not the proof.** Overview hero +
   "NOT CONNECTED" verdict occupy the fold; the first real figure and the
   verified record require scrolling. Judges scoring in 2 minutes may
   never reach the strongest material.
3. **Error repetition.** RPC-unavailable text appears in banner, hero
   verdict, and executive strip simultaneously (shortened here, still
   tripled). Reads as alarm, not information.
4. **CSS architecture debt.** 4,020 lines, 10+ redefinitions of core
   selectors, dead rules — every future visual change (incl. the Medusa
   palette) risks silent regressions; axe incomplete-contrast volume
   (~31/check) means contrast is asserted by tokens, not proven rendered.
5. **Screen sprawl / overlap.** 17 routes with three intelligence-flavoured
   screens; completeness reads as diffusion. Fewer, sharper screens would
   score higher on hierarchy and UX than any polish pass.

## Incomplete / not verified

- Connected-live rendering (RPC unreachable from sandbox) — UNKNOWN state
  verified instead; re-run `--live` where Atlantic answers.
- Palette-dependent contrast/brand judgements — pending Medusa merge.
- Real screen-reader session (NVDA/VoiceOver) — not run, not claimed.
- PostOpRevertReason live decoding, public bundler, streams — known
  product gaps, unchanged by this branch.
- Registration / Track-1 funding / final submission — organizer-side,
  untouched here.

## Screenshots

`docs/screenshots/top1-s3/` — overview/sponsorship/policies/security/proof
at 1440+320 dark demo, overview+proof light, overview live-UNKNOWN 1440
(post-fix). Full 72-shot matrices were inspected via contact sheets during
the audit and not committed (size).
