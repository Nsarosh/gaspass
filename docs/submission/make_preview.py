#!/usr/bin/env python3
"""Render SUBMISSION_PREVIEW.png: a local rehearsal preview of the final
form draft (FINAL_FORM_DRAFT.md) for owner pre-review.

This is NOT a screenshot of the live Google Form and nothing here has
been submitted. The live-form screenshot happens at final-go time
(see SUBMISSION_DAY_RUNBOOK.md Phase 3). No secrets are rendered.
"""
import textwrap
from PIL import Image, ImageDraw, ImageFont

W = 1400
MARGIN = 70
BG = (250, 250, 248)
INK = (24, 28, 36)
MUTED = (96, 104, 116)
ACCENT = (14, 116, 144)  # Frost Blue family (#4BC4DE darkened for print contrast)
WARN_BG = (255, 243, 214)
WARN_INK = (122, 82, 0)
FIELD_BG = (255, 255, 255)
BORDER = (214, 219, 226)
PLACEHOLDER = (176, 48, 48)

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
]
BOLD_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
]
MONO_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf",
]


def font(paths, size):
    for p in paths:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


F_TITLE = font(BOLD_PATHS, 44)
F_SUB = font(FONT_PATHS, 24)
F_LABEL = font(BOLD_PATHS, 25)
F_BODY = font(FONT_PATHS, 24)
F_MONO = font(MONO_PATHS, 21)
F_SMALL = font(FONT_PATHS, 21)

# (label, value, mono?) — values mirror FINAL_FORM_DRAFT.md (abridged
# where marked; full paste text lives in the draft).
FIELDS = [
    ("Project name", "GasPass", False),
    ("Tagline",
     "Reusable gas sponsorship for Pharos Atlantic: per-policy caps, "
     "reservations, a self-defending controller, and wei-exact "
     "settlement you can verify offline.", False),
    ("Track  [OWNER / CODE CAO TO CONFIRM]",
     "Preflight Guard / Monitor (SDK or CLI)  — recommended; GasPass is "
     "ERC-4337, not native willPay (type 0x53), so the willPay track "
     "would mislabel the mechanism (native willPay adapter is parity-only "
     "ledger + registration-ready sponsor, not live). ", False),
    ("Short description",
     "GasPass is reusable gas-sponsorship infrastructure for the Pharos "
     "Atlantic testnet (chain ID 688689), built on the canonical "
     "ERC-4337 EntryPoint v0.7.0. Quota is reserved by declared "
     "gasLimit x maxFeePerGas while settlement charges gasUsed x fee, "
     "so a sponsor needs validation-time bounds, race-proof quota "
     "accounting, and proof "
     "afterwards that settlement happened exactly as claimed. "
     "[Full text: FINAL_FORM_DRAFT.md section 4; long description "
     "section 5.]", False),
    ("Repository URL", "https://github.com/Nsarosh/gaspass  (public, main, MIT)", True),
    ("Chain / network", "Pharos Atlantic testnet, chain ID 688689", False),
    ("Contract addresses",
     "EntryPoint 0x0000000071727De22E5E9d8BAf0edAc6f37da032\n"
     "Singleton paymaster 0x1CD0503bacfa3De01239C38987308c718A67e50E\n"
     "Unit paymaster 0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc\n"
     "Proof unit 0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4\n"
     "Full-stack unit 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7 (grant + op5 live)\n"
     "[Full table incl. registry/defender/reservation + challenge "
     "contracts: draft section 8.] Streams OFF.", True),
    ("Transaction hashes / evidence",
     "Boundary A run(0) status 0, block 34,405,531:\n"
     "0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d\n"
     "quota 0.02 -> 0.01985 PROS, sender delta 0\n"
     "Control B run(1) status 1, block 34,405,552:\n"
     "0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61\n"
     "quota 0.01 -> 0.00985 PROS, sender delta 0\n"
     "Zero-spend: exact edge Decision 0; +1 wei Decision 9; "
     "gasLimit 300,001 Decision 8; zero quota Decision 9.\n"
     "Live UserOps op1-op5: op1 failed AA95 (disclosed); op2/op3/op4/op5 "
     "success, I1 identity wei-exact; op4/op5 real run(1) target calls, "
     "direct handleOps, bundler unproven. op5 tx 0x1e3ae633...a6d1, "
     "block 34,440,348.", True),
    ("Verification steps",
     "Clone repo -> ./judge-repro.sh (one command: quickstart "
     "exact-edge accept / +1 wei reject / reconcile / 1-wei tamper, "
     "curated tests, preflight Decision-parity; honest PASS/FAIL). "
     "Foundry 1,954/0/0, SDK 976/976, app 2,071/2,071, detector 420/420, "
     "intelligence 59/59, monitor 72/72. "
     "[Full steps: draft section 10.]",
     False),
    ("New evidence (proof + full-stack units, AI suite)",
     "Kata evidence pack: evidence/challenge-sponsor/KATA_EVIDENCE.md "
     "(6 per-case boundary records). Preflight-guard CLI: "
     "npm --prefix sdk run preflight (accept/reject/limited, "
     "Decision 0/8/9, no transaction sent). Native willPay adapter: "
     "deployed parity-only policy ledger 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA, "
     "35 tests, holds no funds/pays no gas, no live native sponsorship. "
     "Gap 4 GasPassNativeSponsor: registration-ready ISponsor.willPay "
     "adapter (34 tests), undeployed/unregistered/unfunded, "
     "organizer-gated funding not performed. "
     "ScopedAuthorization proof unit + full-stack unit live (grant "
     "registered, live scope discrimination, op5 I1 wei-exact). "
     "Deterministic AI suite (no LLM, advisory-only); monitor 72/72 + "
     "browser-local detector feed (UNKNOWN on RPC failure).", False),
    ("Tech stack",
     "Solidity (ERC-4337, Foundry), TypeScript SDK, React dashboard "
     "(read-only), Python detector/monitor (read-only).", False),
    ("Limitations",
     "R-23 CLOSED on closure unit only (latch on; legacy OPEN-unarmed); fully-configured QuotaEngine advisory-only; real target "
     "calls op4/op5 proven via direct handleOps only (bundler local/mock "
     "proven, live unproven); stream I1 live on closure unit, "
     "streams OFF on old units; no public bundler; detector feed browser-local "
     "(10,000-block window, UNKNOWN on RPC failure); native willPay adapter "
     "deployed parity-only; agent/model audits only — no external-audit / "
     "production-ready claim.", False),
    ("Team / contact / socials",
     "[OWNER PLACEHOLDER — name/team, email, GitHub, Discord, Telegram "
     "as registered]", False),
    ("Demo video URL",
     "https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 "
     "(direct asset gaspass-demo-v13.mp4; 2:51, 7,912,987 bytes, English "
     "voiceover + captions; royal blue + white UI, 205 PROS locked, "
     "Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded v9 recording-time "
     "counts are history, not current)", True),
    ("Hosted demo URL",
     "https://nsarosh.github.io/gaspass/ (read-only, LIVE Atlantic default; DEMO toggle labelled)", True),
]


def wrap(draw, text, fnt, max_w):
    lines = []
    for para in text.split("\n"):
        # character-aware wrap for long hashes
        cur = ""
        for word in para.split(" "):
            trial = (cur + " " + word).strip()
            if draw.textlength(trial, font=fnt) <= max_w or not cur:
                if draw.textlength(trial, font=fnt) > max_w and not cur:
                    # break a single over-long token (hash)
                    chunk = ""
                    for ch in word:
                        if draw.textlength(chunk + ch, font=fnt) > max_w:
                            lines.append(chunk)
                            chunk = ch
                        else:
                            chunk += ch
                    cur = chunk
                else:
                    cur = trial
            else:
                lines.append(cur)
                cur = word
        lines.append(cur)
    return lines


def main():
    probe = ImageDraw.Draw(Image.new("RGB", (W, 10)))
    inner = W - 2 * MARGIN - 48
    blocks = []
    for label, value, mono in FIELDS:
        fnt = F_MONO if mono else F_BODY
        lh = 30 if mono else 33
        lines = wrap(probe, value, fnt, inner)
        blocks.append((label, lines, fnt, lh, 46 + len(lines) * lh + 26))

    header_h = 300
    footer_h = 150
    total = header_h + sum(b[4] + 22 for b in blocks) + footer_h
    img = Image.new("RGB", (W, total), BG)
    d = ImageDraw.Draw(img)

    y = 56
    d.text((MARGIN, y), "GasPass — Submission Draft Preview", font=F_TITLE, fill=INK)
    y += 64
    d.text((MARGIN, y),
           "Build Gasless on Pharos / Pharos Sponsored Transaction Challenge",
           font=F_SUB, fill=MUTED)
    y += 38
    d.text((MARGIN, y),
           "Atlantic testnet (chain 688689) · cohort_50 · updated 2026-12-12",
           font=F_SUB, fill=MUTED)
    y += 52
    d.rounded_rectangle([MARGIN, y, W - MARGIN, y + 62], 12, fill=WARN_BG)
    d.text((MARGIN + 24, y + 10),
           "REHEARSAL PREVIEW — NOT SUBMITTED. Local render of FINAL_FORM_DRAFT.md.",
           font=F_SMALL, fill=WARN_INK)
    d.text((MARGIN + 24, y + 36),
           "Owner placeholders in red. Live-form screenshot at final-go time.",
           font=F_SMALL, fill=WARN_INK)
    y = header_h

    for label, lines, fnt, lh, bh in blocks:
        d.rounded_rectangle([MARGIN, y, W - MARGIN, y + bh], 14,
                            fill=FIELD_BG, outline=BORDER, width=2)
        d.text((MARGIN + 24, y + 16), label, font=F_LABEL, fill=ACCENT)
        ty = y + 58
        for line in lines:
            colour = PLACEHOLDER if line.strip().startswith("[OWNER") else INK
            d.text((MARGIN + 24, ty), line, font=fnt, fill=colour)
            ty += lh
        y += bh + 22

    d.text((MARGIN, y + 6),
           "Live-form fields beyond the 3 track options are TO-CONFIRM at submission;",
           font=F_SMALL, fill=MUTED)
    d.text((MARGIN, y + 36),
           "live-form screenshot + owner final go happen before any submit",
           font=F_SMALL, fill=MUTED)
    d.text((MARGIN, y + 66),
           "(SUBMISSION_DAY_RUNBOOK.md Phase 3). No secrets in this image.",
           font=F_SMALL, fill=MUTED)

    out = "SUBMISSION_PREVIEW.png"
    img.save(out)
    print(f"wrote {out} {img.size[0]}x{img.size[1]}")


if __name__ == "__main__":
    main()
