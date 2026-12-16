# Screenshot Inventory — what matches the current UI, what is stale

Honesty inventory (updated 2026-12-14). Current dashboard identity is
**royal blue (`#2b4bff`) + white** across the full hosted site.
The README hero is the dated royal capture in
`docs/screenshots/royal-2026-12-14/overview-desktop-royal-live.png`
(1440×900, captured 2026-12-14 from a local production build of this
repo, `VITE_RPC_URL` via a local read-only forwarder to the public
Atlantic RPC because the capture sandbox's egress proxy CA is not in
headless Chrome's trust store; LIVE values in frame are genuine
Atlantic reads at capture time, in-frame proof card labelled
HISTORICAL; a dated record, not a live-state claim). Carbon Mint
captures below are HISTORICAL; the only Carbon Mint captures
on file are the DEMO-labelled set in
`docs/screenshots/tq-palette2-carbon/` (sample data, in-frame strip
predates op6) — formerly the README hero, now history only.
Frost Blue `#4BC4DE` × Deep Graphite was the previous identity
(`app/docs/DESIGN_SYSTEM.md`),
with a first-screen proof/judge-path header and LIVE/DEMO/UNKNOWN
labelling. Treat every PNG below as a dated capture, never as current
state; the live read-only dashboard is https://nsarosh.github.io/gaspass/.

## Round 8 judge-guide set (demo-labelled, 2026-12-12)

Captured 2026-12-12 from a local production build in DEMO mode
(sample data, labelled in-frame). The narrative/architecture/FAQ
content is static documentation, identical in live mode; no live
values are claimed by these frames. Report:
`app/docs/UI_UX_ROUND8_S3.md`.

| File | State |
|---|---|
| `app/docs/screenshots/round8/judge-narrative-desktop-demo.png` (1440×900) | Overview “GasPass in 60 seconds” 3-act narrative, DEMO. |
| `app/docs/screenshots/round8/architecture-diagram-desktop-demo.png` (1440×900) | Architecture diagram, transport node selected (“Unproven live” boundary visible), DEMO. |
| `app/docs/screenshots/round8/faq-search-bundler-desktop-demo.png` (1440×900) | FAQ search via deep link `?guide=faq&q=bundler`, no-bundler answer open, DEMO. |
| `app/docs/screenshots/round8/architecture-mobile-demo.png` (390×844) | Architecture diagram stacked, DEMO. |
| `app/docs/screenshots/round8/faq-search-mobile-demo.png` (390×844) | FAQ search `q=streams`, no horizontal overflow, DEMO. |

## Historical (Round 5, live chain reads, 2026-12-12)

Captured 2026-12-12 from a local production build of the Round 5 S2
branch (same read-only-forwarder method as the Frost set below;
genuine live Atlantic reads, blocks ~34,454,5xx, nothing retouched).
These superseded the Frost set as the then-current-UI record
(the current UI is the royal blue + white site above): they include
the env-bar checked-age label and underlined inline links, and the
build they came from passes the axe audit with 0 violations
(`app/docs/UI_UX_ROUND5.md`).

| File | State |
|---|---|
| `app/docs/screenshots/r5-live-overview-dark.png` (1440x900) | Overview, LIVE connected. |
| `app/docs/screenshots/r5-live-overview-mobile.png` (390x844) | Mobile Overview, LIVE, configured-address verified, "Checked 35s ago" age label visible. |
| `app/docs/screenshots/r5-live-security-dark.png` (1440x900) | Security Center, LIVE. |
| `app/docs/screenshots/r5-live-proof-dark.png` (1440x900) | Proof & Verification, LIVE. |
| `app/docs/screenshots/r5-live-developer-dark.png` (1440x900) | Developer Hub (Playground), LIVE shell. |

## Earlier current set (Frost Blue, live chain reads, 2026-12-12)

Captured 2026-12-12 from a local production build of this repo
(`VITE_RPC_URL` pointed at a local read-only forwarder to the public
Atlantic RPC, because the sandbox egress proxy CA is not in headless
Chrome's NSS store — the hosted site itself returned 200 and its RPC
answered `eth_chainId` 688689 directly; data in frame is genuine live
Atlantic reads, blocks below). Same app as the hosted demo; no values
retouched, UNKNOWN/loading states left visible where present.

| File | State |
|---|---|
| `app/docs/screenshots/frost-live-overview-dark.png` (1440×900) | Former README hero (HISTORICAL Frost Blue live capture; hero is now the royal blue + white capture above). LIVE, RPC connected block 34,441,689, configured-address verified, proof-first strip: 5 ops (op1–op5), I1 wei-exact, R-23/streams-OFF limits on first screen. |
| `app/docs/screenshots/frost-live-proof-dark.png` (1440×900) | Proof & Verification, LIVE block 34,441,706, configured-address axis UNKNOWN (check pending at capture — honest). Known defect in frame: evidence card reads "LIVE USEROPS 4 / op2/op3/op4 succeeded" — stale copy, current record is 6, op1–op6 (Overview strip + `liveEvidence.ts`); flagged for fix, not retouched. |
| `app/docs/screenshots/frost-live-security-dark.png` (1440×900) | Security Center, LIVE block 34,441,747, current posture HEALTHY vs historical monitor snapshot DEGRADED kept as separate axes. |
| `app/docs/screenshots/frost-live-ai-dark.png` (1440×900) | Risk Signals, LIVE block 34,441,809; signal cards still in skeleton/loading state at capture (browser-local feed scan in flight) — use only with that caveat, not as a hero. |
| `app/docs/screenshots/frost-live-overview-mobile.png` (390×844) | Mobile Overview, LIVE block 34,441,779. |

## Earlier Frost Blue identity captures (superseded by the set above)

| File | State |
|---|---|
| `app/docs/screenshots/identity-overview-dark.png` (1440×900) | Frost Blue identity, **but** captured with RPC unreachable — dominated by NOT CONNECTED / UNKNOWN error panels. Honest, but do **not** use as a hero/social image. |
| `app/docs/screenshots/identity-security-dark.png` | Frost Blue identity capture; predates the first-screen judge-path header. |
| `app/docs/screenshots/identity-ai-dark.png` | Frost Blue Risk Signals capture; predates later AI/detector-feed polish. |
| `app/docs/screenshots/identity-overview-mobile.png` (390×844) | Frost Blue mobile capture; same dating caveat. |

## Stale identity (pre-Frost emerald) — labelled captures only

| Files | Why stale |
|---|---|
| `app/docs/screenshots/final-live-proof-verification.png`, `final-live-overview.png`, `final-live-security-center.png` (Phase 8.5.85) | Emerald identity; proof capture shows block 34,403,936, 3 live UserOps (pre-op4), and "dashboard has no live detector feed" — all superseded. Former README hero (replaced 2026-12-12 by `frost-live-overview-dark.png`). |
| `app/docs/screenshots/final-overview.png`, `final-proof-verification.png`, `final-security-center.png` | Demo-labelled variants of the same era. |
| `app/docs/screenshots/01-…` to `23-…` (Phase 8.5.83 overhaul set) + `screenshot-report.json` (8.5.81) | Emerald overhaul captures; useful for layout/coverage history, not current colours or counts. The report also records known horizontal-overflow on 04/09/10 at capture time. |
| `docs/archive/dashboard-overview.png`, `docs/archive/dashboard-optimizer.png`, `docs/archive/dashboard-reservations.png`, `docs/archive/dashboard-trust.png` (initial commit; moved to `docs/archive/` 2026-12-14) | Oldest UI generation. Historical only; do not use in submission material. |
| `docs/submission/SUBMISSION_PREVIEW.png` (1400×3477) | Long-form submission preview render (regenerated 2026-12-12 from the current form draft via `docs/submission/make_preview.py`), not a dashboard capture; regenerate again at submission time if the draft changes. |

## What a refresh still needs

1. The royal live-read Overview hero was captured 2026-12-14
   (above); a matching royal Proof-screen capture is still open.
   The Frost proof capture's stale "LIVE USEROPS 4" card is
   historical.
2. Re-capture Risk Signals after the browser-local feed scan
   completes (cards rendered, window labelled) if it is to be used
   beyond a loading-state illustration.
3. Demo video: v15 (2:05, royal blue + white UI, recorded 2026-12-16,
   current 21 sponsored + 8 declines proof) is the current public
   recording; any re-render needs owner release approval
   (plan in `docs/DEMO_SCRIPT.md`).

Until then, cite screenshots with their capture context, exactly as
the README caption does.
