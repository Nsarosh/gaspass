# Accessibility / Screen-Reader Check — 2026-12-12

Honest scope: **no real screen-reader session has been performed** (no
NVDA/JAWS/VoiceOver in this environment). This is a code-level ARIA/label
audit plus prior WCAG contrast work; it does not upgrade any WCAG claim.

## What was checked

- `app/src` TSX: 183 `aria-label`/`role` usages present.
- No `<img>` without `alt` found.
- Click handlers on non-button elements: only sidebar scrim
  (`aria-hidden="true"`, decorative overlay) and dialog overlay
  (`role="presentation"`) — both have keyboard-equivalent controls elsewhere
  (nav toggle / dialog buttons with focus management from prior passes).
- Prior verified state stands: WCAG 2.2 AA contrast table in
  `app/docs/DESIGN_SYSTEM.md`, keyboard navigation and 200% zoom checks with
  zero horizontal overflow, Copilot latest-answer live region, 44px primary
  targets.

## Remaining gap

A real screen-reader session remains outstanding and is listed in
`docs/LIMITATIONS.md`. Axe-core is not currently a project dependency; adding
it is a candidate CI gate, not claimed as done.
