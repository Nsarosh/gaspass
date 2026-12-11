# GasPass — Social Preview Image (owner prep note)

Prep note only. **No repository settings have been changed by an
agent** — uploading a social preview image is an owner action in the
GitHub web UI. This note records the recommended source image, how
to prepare it at the right size, and the exact steps.

## Recommended image

- **Size:** 1280 × 640 px (GitHub's recommended social preview size;
  PNG/JPG/GIF, under 1 MB).
- **Prepared asset (2026-12-11): `docs/social-preview.png`** — a
  1280 × 640 Frost Blue (`#4BC4DE`) × Deep Graphite card generated
  locally (58 KB). It is a text/stat card, **not** a dashboard
  screenshot, so it makes no live-state claim; the counts on it
  (Foundry 1,680/0/0, SDK 315/315, app 697/697, detector 419/419)
  were current when generated — regenerate it if counts change
  before upload.
- **Why not a screenshot:** the previous recommendation
  (`app/docs/screenshots/final-live-proof-verification.png`) is a
  pre-Frost emerald capture showing 3 UserOps and "no live detector
  feed"; the Frost Blue `identity-overview-dark.png` capture is
  dominated by an RPC NOT CONNECTED error frame. Full inventory:
  `docs/SCREENSHOTS.md`. If a fresh Frost Blue live capture is taken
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

Asset prepared 2026-12-11 (`docs/social-preview.png`); not uploaded.
Pending owner action; no agent has changed repository settings.
