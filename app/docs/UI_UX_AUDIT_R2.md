# UI/UX audit — 10h mission Round 2 (Sergeant 2)

Method: production build served locally, headless Chromium (Playwright)
DOM checks + screenshots. Every route (17 + 404) at 1440/390/320 px
dark; 10 key routes also at 768 px dark and 1440/390 px light.
Demo data source (deterministic; live labels/axes unchanged).
Checks per route/viewport/theme: page horizontal overflow + offending
elements, touch targets < 24 px, unnamed interactives, heading order
(h1 count, level skips), duplicate ids, img alt, text contrast
(alpha-composited effective background, WCAG AA thresholds), text
< 11 px, clipped text, console errors. Plus a keyboard walk (Tab
order + focus visibility), command palette, mobile drawer, and an
invalid-query error state. Regression invariants:
`src/uxAudit.test.ts` (in `npm test`).

## Findings, ranked (all fixed unless noted)

1. **Policies page-level horizontal scroll** at 768/390/320 px
   (+157/+279/+349 px). Root cause: `table.data` min-width 640 px
   (element+class) beat `.table-compact` min-width 0 (class only) —
   "compact" never compacted; the PolicySimulator boundary table also
   had no scroll wrapper. Fix: `table.data.table-compact{min-width:0}`
   and the simulator table now scrolls inside a labelled, focusable
   `role="region"`.
2. **Mobile first screen was chrome, not content**: the 4-axis env-bar
   stacked to ~600 px at 390 px, then a 7-line demo banner — no screen
   content above the fold on any route. Fix: env-bar is two compact
   columns ≤620 px (all four axes, labels, values and details stay
   visible, roughly half the height), banner copy trimmed ~40% with
   every honest qualifier kept, historical-record cell shortened.
3. **Mobile topnav truncated screen titles** ("Security Cent…",
   "Proof & Verifi…") and the network pill measured 26×22 px (below
   the 24 px WCAG 2.5.8 floor). Fix: pill min-height 38 px; ≤480 px it
   yields to the title (chain id remains in the env-bar and Settings).
4. **Duplicate search affordance on desktop**: the mobile-only search
   toggle rendered next to the inline search box (`.btn.icon`
   specificity beat `.mobile-search-btn`). Fix: same-specificity rule.
5. **Heading outline started at h2 on Overview** (judge checklist
   rendered before the screen's h1). Fix: checklist renders inside
   Overview after the page head, before FirstScreenProof.
6. **Command palette had no combobox semantics**: arrow-key selection
   was visual only (no `aria-activedescendant`/listbox/option), and
   Escape blurred focus to `<body>`. Fix: full combobox pattern;
   Escape closes the popup and keeps focus in the field.
7. **Mobile drawer**: opening it did not move focus, Tab escaped
   behind the scrim, there was no visible close button, and the
   desktop-only "Collapse" item showed in the drawer. Fix: focus to a
   labelled Close button on open, Tab trap while open, Escape returns
   focus to the hamburger (already worked), Collapse hidden ≤760 px.
8. **Collapsed sidebar nav buttons were unnamed** (labels
   `display:none`, only `title`). Fix: `aria-label` on every nav item
   and on Collapse/Expand (+ `aria-expanded`).
9. **Small targets/text**: judge checkboxes 20 px and simulator
   checkbox 13 px → 24 px; standalone in-card/table links 21–22 px →
   ≥24 px; 10.5 px env/first-proof micro-labels → 11 px; SVG chart
   axis text 9.5–10.5 px → 11 px (charts keep table alternatives).
10. **Settings kv-grid clipped** 10 px at 768 px (unbreakable token in
    a cell; later a cascade-order regression from this audit's own
    override). Fix: `overflow-wrap:anywhere` on sub-lines, badge wrap
    ≤900 px, kv-grid media rules re-asserted after the override.
11. **Loading/error/empty states**: skeleton cards shimmered with no
    announcement → `role="status"` "Loading…". Tooltip trigger was an
    unnamed tab stop → labelled. Invalid query already produced
    `aria-invalid` + `role="alert"` text (verified, unchanged).
12. **Stale copy**: "fixed samples for local UI development" (hosted
    demo too), Settings "copy these into .env to enable live mode"
    (live is the hosted default), "Proof & Verification Center",
    package description "Local development only", search placeholder
    truncated mid-word at laptop widths, breadcrumb
    "Overview / Monitor / Overview" on Overview itself, empty `<th>`
    in Settings, and `<th>` without `scope` throughout (now
    `scope="col"`).

## Verified clean (no change)

- Contrast: with alpha-composited backgrounds, **zero** AA failures
  sampled on any route/viewport/theme (dark and light). An earlier
  non-compositing pass reported false failures on soft-tint badges.
- One h1 per route, no heading-level skips (after fix 5), no
  duplicate ids, no img without alt, no console errors in demo mode.
- Focus is visible on every Tab stop in the walk (2 px outline;
  search field uses its ring shadow); skip link is the first stop.
- "Unnamed links" on Overview are the judge-path links inside a
  **closed** `<details>` — a checker false positive, confirmed in DOM.
- Outside-click closes topnav menus/search (existing overlay).

## Known remaining (accepted / out of scope this round)

- Desktop env-bar cells stretch to the tallest axis (empty space in
  the environment/RPC cells) — equal-height ledger look kept.
- Tab order passes all 17 nav items before content (skip link is the
  mitigation); nav items are buttons, so no open-in-new-tab/copy-link.
- Audit ran in demo mode; live-mode RPC error/loading states were
  reviewed in code (banner + UNKNOWN axes) but not screenshot-audited
  against a live endpoint in this round.
