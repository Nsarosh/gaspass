# Fix-all Sergeant 2 — UI report (2026-12-13)

Base `c01d8b1`, branch `fixall-s2-ui`, worktree `~/workspace/gaspass-fixall-s2`.
Local commit only; nothing pushed.

## Implemented
- **Overview external links** (chip row, new-tab labelled): Demo video v8 · 2:47
  (`github.com/Nsarosh/gaspass/releases/tag/demo-v8`), GitHub repo,
  npm `gaspass-sdk` v0.1.30.
- **Native sponsor card** directly after the judge checklist: Track 1 sponsor
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (Pharosscan link), registry cap
  10 gwei, locked balance was zero, organizer funding not yet landed (requested 2026-12-12),
  labelled VERIFIED RECORD · 2026-12-12 — never LIVE; live native (type 0x53)
  sponsorship explicitly "not proven and not claimed".
- **Honesty chrome / search dedupe, no honesty label removed**: Overview lookup
  is now hash point-lookup only; screen-name search is owned by the topbar
  global search (Ctrl/⌘+K) and the field/error copy says so. Address input
  still gets the honest query-bar pointer. Verdict strip no longer repeats the
  freshness/block/DEMO segment already stated in the network line (KPI source
  tags LIVE READ / DEMO SAMPLE / VERIFIED RECORD / COMPUTED unchanged).
- **Judge checklist moved up** to immediately after the KPI row (before the
  chart/ops split); chip + sidebar + GUIDE_SHOW_EVENT behaviour unchanged.
- **Mobile KPI / a11y title-tooltip fixes**: ≤620px KPI row is a compact 2×2
  grid (21px values, stacked source tags), chips/search-results ≥44px touch
  targets, native grid 2-col. Removed title-only/duplicate tooltips: verdict
  reason (now wraps, no ellipsis), settled-gas bar cols (aria-hidden under the
  chart's role=img label + table), nav items/judge/collapse/status/theme/
  refresh (aria-labels kept), nav-section guide moved from title to
  aria-label, disabled wallet button explanation is visible text referenced
  by aria-describedby.
- **AI Intelligence → Risk Signals** (safe: route id `ai` unchanged): nav
  label, route title, screen H1 (badge "deterministic · no LLM"), loading
  label, error-boundary name, Overview/Layout detector-feed references.
  Global search still finds it via subtitle "(formerly AI Intelligence)".
  Internal filenames and evidence-data strings intentionally untouched.

## Verification
- `npm run typecheck` exit 0; `npm test` exit 0 (all suites; top1Overview 48,
  top1S2 and uxA11yPerf pins updated for the new order/labels);
  `npm run build` exit 0.
- Axe (`scripts/a11y-audit.mjs --routes overview,ai --widths 1440,390,320`,
  demo/dark): 0 violations, 0 horizontal overflow. Incomplete (undecided, not
  passes): color-contrast + aria-prohibited-attr nodes as before.
- Screenshots: `evidence/fixall-s2/` (Overview 1440/390, mobile
  KPI→checklist→native crop, Risk Signals 1440). Tall live-mode capture
  confirmed RPC-unreachable renders UNKNOWN, never stale/LIVE.

## Not done / limits
- No push, no deploy, no submission. Other screens' prose still says
  "Sponsor/AI Intelligence" in places (evidence-linked copy left for a
  docs-sync pass; primary labels are renamed).
