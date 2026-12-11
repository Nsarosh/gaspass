# Screenshot Inventory — what matches the current UI, what is stale

Honesty inventory (2026-12-11). Current dashboard identity is
**Frost Blue `#4BC4DE` × Deep Graphite** (`app/docs/DESIGN_SYSTEM.md`),
with a first-screen proof/judge-path header and LIVE/DEMO/UNKNOWN
labelling. No capture in the repo shows all of: Frost Blue + current
first screen + op4/proof-unit evidence + live detector feed. Treat
every PNG below as a dated capture, never as current state; the live
read-only dashboard is https://nsarosh.github.io/gaspass/.

## Closest to current (Frost Blue, but not first-screen-current)

| File | State |
|---|---|
| `app/docs/screenshots/identity-overview-dark.png` (1440×900) | Frost Blue identity, **but** captured with RPC unreachable — the frame is dominated by NOT CONNECTED / UNKNOWN error panels. Honest, but do **not** use as a hero/social image. |
| `app/docs/screenshots/identity-security-dark.png` | Frost Blue identity capture; predates the first-screen judge-path header. |
| `app/docs/screenshots/identity-ai-dark.png` | Frost Blue AI Intelligence capture; predates later AI/detector-feed polish — check labels before citing. |
| `app/docs/screenshots/identity-overview-mobile.png` (390×844) | Frost Blue mobile capture; same dating caveat. |

## Stale identity (pre-Frost emerald) — labelled captures only

| Files | Why stale |
|---|---|
| `app/docs/screenshots/final-live-proof-verification.png`, `final-live-overview.png`, `final-live-security-center.png` (Phase 8.5.85) | Emerald identity; proof capture shows block 34,403,936, 3 live UserOps (pre-op4), and "dashboard has no live detector feed" — all superseded. Still the README hero because it is a real live-read capture with the four trust axes separate; its caption says so. |
| `app/docs/screenshots/final-overview.png`, `final-proof-verification.png`, `final-security-center.png` | Demo-labelled variants of the same era. |
| `app/docs/screenshots/01-…` to `23-…` (Phase 8.5.83 overhaul set) + `screenshot-report.json` (8.5.81) | Emerald overhaul captures; useful for layout/coverage history, not current colours or counts. The report also records known horizontal-overflow on 04/09/10 at capture time. |
| `dashboard-overview.png`, `dashboard-optimizer.png`, `dashboard-reservations.png`, `dashboard-trust.png` (repo root, initial commit) | Oldest UI generation. Historical only; do not use in submission material. |
| `docs/submission/SUBMISSION_PREVIEW.png` (1400×3255) | Long-form submission preview render, not a dashboard capture; regenerate at submission time from the final form draft. |

## What a refresh needs (owner-gated, not done here)

1. Serve the current app build; capture Proof & Verification and
   Overview against live Atlantic reads (LIVE labels only where read;
   keep UNKNOWN axes visible if present — do not retouch).
2. Capture AI Intelligence with the browser-local detector feed window
   labelled; capture Security Center and one mobile viewport.
3. Replace the README hero + `docs/DEMO_SCRIPT.md` first-screenshot
   pointer, re-sync `submission-bundle/screenshots/` mirrors and the
   bundle manifest, and only then re-render the demo video (plan in
   `docs/DEMO_SCRIPT.md`).

Until then, cite screenshots with their capture context, exactly as
the README caption does.
