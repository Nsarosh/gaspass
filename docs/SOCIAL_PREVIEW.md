# GasPass — Social Preview Image (owner prep note)

Prep note only. **No repository settings have been changed by an
agent** — uploading a social preview image is an owner action in the
GitHub web UI. This note records the recommended source image, how
to prepare it at the right size, and the exact steps.

## Recommended image

- **Size:** 1280 × 640 px (GitHub's recommended social preview size;
  PNG/JPG/GIF, under 1 MB).
- **Source:** `app/docs/screenshots/final-live-proof-verification.png`
  (1440 × 900) — the same capture the README and `docs/DEMO_SCRIPT.md`
  lead with: Proof & Verification screen against live chain reads at
  block 34,403,936, with the four trust axes kept separate.
- **Honesty note:** it is a capture, not current state, and the
  configured-address axis reads UNKNOWN for that session. That is the
  project's honest-labelling standard — do not retouch the image to
  hide it, and do not substitute a demo-labelled screenshot without
  its label. Runner-up: `app/docs/screenshots/final-live-security-center.png`.

## Prepare the 1280 × 640 file (local, optional)

Crop the 1440 × 900 source to a 2:1 band, then resize to 1280 × 640.
With ImageMagick:

```bash
magick app/docs/screenshots/final-live-proof-verification.png \
  -gravity north -crop 1440x720+0+0 +repage \
  -resize 1280x640 docs/social-preview.png
```

Check the result visually before uploading: the title, trust axes,
and evidence banner should remain legible, and nothing important
should be cut off at the bottom. Adjust the crop offset (`+0+<y>`)
if needed. The generated file does not need to be committed — GitHub
stores the uploaded preview itself; commit it only if the owner
wants the asset versioned.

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

Not uploaded as of Phase 8.5.95 Session 10 (2026-12-11). Pending
owner action; no agent has changed repository settings.
