# GasPass — Social Preview Image (owner prep note)

Prep note only. **No repository settings have been changed by an
agent** — uploading a social preview image is an owner action in the
GitHub web UI. This note records the recommended source image, how
to prepare it at the right size, and the exact steps.

## Recommended image

- **Size:** 1280 × 640 px (GitHub's recommended social preview size;
  PNG/JPG/GIF, under 1 MB).
- **Prepared asset (regenerated 2026-12-16): `docs/social-preview.png`** — a
  1280 × 640 royal blue + white card generated locally (~64 KB, under
  GitHub's 1 MB limit; verified 1280×640 PNG).
  It is a text/stat card, **not** a dashboard screenshot, so it makes
  no live-state claim; the counts on it (Foundry 1,954/0/0, SDK
  1,077/1,077, app 1,911/1,911, detector 404/404) plus the
  "npm: gaspass-sdk v0.1.35 — 6 live UserOps (op1-op6), I1 wei-exact"
  line are current at regeneration. (The previous card, regenerated
  2026-12-12 in the Frost Blue identity, showed Foundry 1,856/0/0,
  SDK 445/445, app 1,007/1,007 and 5 live UserOps — superseded.)
  Regenerate before upload if counts change:
  `python3 scripts/make_social_preview.py` (counts are read from
  `scripts/counts-manifest.json`; update SUBLINE there if the
  npm version or UserOp line changes).
- **Why not a screenshot:** the previous recommendation
  (`app/docs/screenshots/final-live-proof-verification.png`) is a
  pre-Frost emerald capture showing 3 UserOps and "no live detector
  feed"; the Carbon Mint captures on file
  (`docs/screenshots/tq-palette2-carbon/`) are DEMO-labelled sample
  data whose in-frame strip predates op6, so a screenshot card would
  present dated sample values as the project's face. Full inventory:
  `docs/SCREENSHOTS.md`. If a fresh royal blue + white live capture is taken
  later, it can replace the card — keep its capture caption honesty
  (UNKNOWN axes visible, no retouching).

## Upload steps (owner, GitHub web UI)

1. Open https://github.com/Nsarosh/gaspass and sign in as the owner.
2. Go to **Settings** (repository settings, not account settings).
3. Stay on **General** and scroll to the **Social preview** section.
4. Click **Edit**, then **Upload an image…**, and select the prepared
   1280 × 640 file.
5. Wait for the preview thumbnail to render, then verify by pasting
   the repository URL into any link-preview checker or a draft post
   (do not post publicly just to test).
6. To remove or replace later: same section, **Edit** → **Remove
   image** / upload a new one.

## Status

Asset regenerated 2026-12-16 (`docs/social-preview.png`, 1280×640,
~64 KB, royal blue + white, counts Foundry 1,954/0/0, SDK 1,077/1,077, app
1,911/1,911, detector 404/404, 6 live UserOps, npm
`gaspass-sdk` v0.1.35); **not
uploaded**. Uploading it is a pending **owner-only** action in the
GitHub web UI (steps above) — GitHub exposes no API for the social
preview image, and no agent has changed repository settings.
