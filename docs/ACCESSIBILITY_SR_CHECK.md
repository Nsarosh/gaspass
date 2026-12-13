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
`docs/LIMITATIONS.md`. Axe-core is a project dependency
(`app/package.json`) with a runnable gate
(`npm --prefix app run audit:a11y`, dark and `--light`), and
2026-12-13 added a CDP keyboard-navigation audit over all routes
(`npm --prefix app run audit:keyboard`) — see
`docs/AUDIT_SUBSTITUTE_S3_2026-12-13.md`. Both are automated probes,
**not** a screen-reader session, and neither upgrades any WCAG or
screen-reader claim.
