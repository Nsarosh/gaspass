# UI/UX overhaul screenshots (S3)

Captured with `app/scripts/a11y-audit.mjs --shots` from production
builds in headless Chrome. File names carry route, viewport, theme
and environment; the environment label visible in-frame is the
truth — nothing here is retouched or relabelled.

- `before/dark-demo/`, `before/light-demo/` — unmodified `75db1a3`
  build. Overview, Policy Engine, Security Center, Proof &
  Verification, Developer Hub, Settings × desktop (1440×900) +
  mobile (390×844). All **DEMO** sample data, labelled in-frame.
- `after/` — this branch (`uiux-s3-a11y-perf`). Overview + Security
  Center, desktop + mobile, dark demo; plus
  `overview-mobile320-dark-live-unknown.png`, live mode at 320px
  with the RPC unreachable from the audit environment, showing
  UNKNOWN / NOT CONNECTED exactly as rendered. It is not a
  connected-LIVE capture and is not named as one.

Full audit: `docs/UI_UX_S3_A11Y_PERF.md`.
