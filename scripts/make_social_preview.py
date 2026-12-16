#!/usr/bin/env python3
"""Regenerate docs/social-preview.png (1280x640, royal blue + white).

Text/stat card, NOT a dashboard screenshot: it makes no live-state claim.
Counts must be updated here whenever the suites change, then re-run:
    python3 scripts/make_social_preview.py
Owner upload steps: docs/SOCIAL_PREVIEW.md (agent never changes repo settings).
"""
from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 640
BG = (255, 255, 255)       # white
FROST = (43, 75, 255)      # royal blue #2b4bff
INK = (11, 13, 18)
MUTED = (75, 85, 104)
CARD = (238, 240, 244)
BORDER = (212, 216, 226)

# Counts read from scripts/counts-manifest.json (single source of
# truth) so this card cannot go stale at a recount (bug-hunt
# 2026-12-16 10:30; previously hard-coded 982/1,887).
import json as _json
import os as _os
with open(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)),
                        "counts-manifest.json")) as _fh:
    _m = _json.load(_fh)
STATS = [
    (f"{_m['foundryPassed']:,}/{_m['foundryFailed']}/{_m['foundrySkipped']}", "Foundry"),
    (f"{_m['sdkTests']:,}/{_m['sdkTests']:,}", "SDK"),
    (f"{_m['appTests']:,}/{_m['appTests']:,}", "App"),
    (f"{_m['detectorTests']:,}/{_m['detectorTests']:,}", "Detector"),
]
SUBLINE = "npm: gaspass-sdk v0.1.32  -  6 live UserOps (op1-op6), I1 wei-exact"

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
]
BOLD_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
]


def font(paths, size):
    for p in paths:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def main():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 14, H], fill=FROST)

    # Logo mark + wordmark
    d.rounded_rectangle([72, 56, 136, 120], 14, fill=FROST)
    d.text((88, 66), "G", font=font(BOLD_PATHS, 44), fill=(255, 255, 255))
    d.text((156, 58), "GasPass", font=font(BOLD_PATHS, 56), fill=INK)
    d.text((158, 122), "Gas Sponsorship Infrastructure", font=font(FONT_PATHS, 24), fill=MUTED)

    d.text((72, 196), "Gas sponsorship infrastructure", font=font(BOLD_PATHS, 52), fill=INK)
    d.text((72, 258), "for Pharos Atlantic", font=font(BOLD_PATHS, 52), fill=FROST)
    d.text((72, 336), "Bounded sponsorship. Wei-exact, re-runnable proof.",
           font=font(FONT_PATHS, 27), fill=INK)
    d.text((72, 380), "ERC-4337 paymaster - preflight guard - receipt reconciliation",
           font=font(FONT_PATHS, 23), fill=MUTED)
    d.text((72, 414), "Deterministic sponsor intelligence - no LLM, advisory only",
           font=font(FONT_PATHS, 23), fill=MUTED)
    d.text((72, 448), SUBLINE, font=font(FONT_PATHS, 23), fill=FROST)

    # Stat cards
    x, y, cw, ch, gap = 72, 510, 218, 88, 18
    for value, label in STATS:
        d.rounded_rectangle([x, y, x + cw, y + ch], 12, fill=CARD, outline=BORDER, width=2)
        vf = font(BOLD_PATHS, 32 if len(value) <= 9 else 27)
        tw = d.textlength(value, font=vf)
        d.text((x + (cw - tw) / 2, y + 14), value, font=vf, fill=FROST)
        lf = font(FONT_PATHS, 20)
        tw = d.textlength(label, font=lf)
        d.text((x + (cw - tw) / 2, y + 54), label, font=lf, fill=MUTED)
        x += cw + gap

    d.text((W - 210, H - 52), "chain 688689", font=font(FONT_PATHS, 22), fill=MUTED)

    out = "docs/social-preview.png"
    img.save(out, optimize=True)
    print(f"wrote {out} {img.size[0]}x{img.size[1]}")


if __name__ == "__main__":
    main()
