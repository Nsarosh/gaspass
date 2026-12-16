# Demo v9 — upload plan + link-update inventory (Sergeant 3, 2026-12-13)

> **SUPERSEDED 2026-12-13 evening:** demo v9 uploaded; its funding-pending disclosure is recording-time historical, superseded 2026-12-13 evening (205 PROS locked, live native proof executed, locked then 204.999772581 PROS; current demo is v13, itself recorded before the 2026-12-15 M/F extensions to 13 sponsored and the 2026-12-16 round-3 extension to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3), locked now 204.997850804 PROS wei-exact; no demo v14 uploaded as current — do not use any v9 link or count as current). Body kept as historical record.


**Status: PREPARED ONLY. NOT uploaded, NOT pushed, NOT merged.**
This branch (`demo-v9-links-s3-20261213`, base `dbe081c`) must not be
merged or pushed to `main` until the `demo-v9` GitHub Release exists
and its asset download is verified — until then every `demo-v9` link
in this branch is a prepared target, not a live URL. Upload, push,
form submission, email, spending and deployment each still need
separate owner approval.

## Verified locally (2026-12-13, read-only)

Local file: `~/workspace/gaspass-demo-v9/gaspass-demo-v9.mp4`

- SHA-256 `0d222f438614bbdcc79c8b0619474242fca7c66e70b67675720ec9927602eb22`
  — `sha256sum -c SHA256SUMS.txt`: mp4, `captions-v9.srt`,
  `narration-script-v9.txt`, `thumbnail-v9.png`, `end-card-v9.png` all OK.
- ffprobe: 177.073 s (2:57), 1920×1080, 60 fps, H.264; AAC 48 kHz
  stereo (voice Helio); `mov_text` subtitle track (`language=eng`,
  18 cues extracted, matching `captions-v9.srt`); 85,417,023 bytes;
  faststart (`moov` at byte 36, before `mdat`). Full decode
  (`ffmpeg -f null -`) exits clean: DECODE_OK.
- Script/captions/storyboard counts, cross-checked against this repo
  at `dbe081c`: claims **77/77** (judge-repro pin: "claims: 77 pass,
  0 fail (16 claims)"), SDK **856/856**, app **1,744**, npm
  `gaspass-sdk` **0.1.30** (`sdk/package.json` version 0.1.30),
  **op6** live-bundler UserOp, maximal **QuotaEngine** unit live —
  all present in narration, captions and storyboard.
- Honest limitations stated in the video: no public bundler on
  Atlantic yet; native sponsor deployed, registry cap 10 gwei,
  **locked balance was zero, organizer funding not yet landed**; no external audit
  yet. Dashboard captures DEMO-labelled; hosted site defaults to
  LIVE Atlantic reads, UNKNOWN on failure. No funding/live-native
  claim is made.

## Exact upload command (run ONLY after separate owner approval)

```bash
cd ~/workspace/gaspass-demo-v9
sha256sum -c SHA256SUMS.txt
gh release create demo-v9 \
  gaspass-demo-v9.mp4 captions-v9.srt narration-script-v9.txt thumbnail-v9.png \
  --repo Nsarosh/gaspass \
  --title "GasPass demo v9 — bounded gas sponsorship, verifiable evidence (voiceover)" \
  --notes-file release-notes-v9.md
gh release view demo-v9 --repo Nsarosh/gaspass
# then verify logged-out: release page 200, direct asset
# https://github.com/Nsarosh/gaspass/releases/download/demo-v9/gaspass-demo-v9.mp4
# range request 206, byte size 85417023, sha256 as above, plays.
```

Only after that verification: merge/push this branch (separate
approval), then run the truth-sync below, then re-verify the hosted
site chip and README link resolve to the live release.

## Link updates in THIS branch (prepared, docs/site only)

- `README.md` — headline demo link v8→v9 (2:57, voiceover +
  captioned), screenshot-caption and Carbon Mint identity mentions,
  demo/hosted-currency paragraph rewritten to v9 counts/limitations
  (v8 kept as superseded history), judging-criteria row demo v9.
- `app/src/screens/Overview.tsx` — Overview chip v8·2:47 → v9·2:57.
- `app/src/top1Overview.test.ts` — pin updated to the demo-v9 URL.

## Remaining v8→v9 truth-sync AFTER upload (integration, not done here)

These still say demo-v8 at `dbe081c` and must move together in one
post-upload integration pass — several are pinned by verifiers, so a
blind find/replace will break claims/doc checks:

- Claims/verifier pins: `evidence/claims.json` (`demo-v8-current`
  claim: release/asset/bytes/sha256/duration/recording counts),
  `scripts/verify-claims.mjs` (demo claim + judge-box URL),
  `scripts/check_doc_claims.py` (stale-string list: add demo-v8
  entries, fix comments), `scripts/check-doc-consistency.test.mjs`.
  Judge-repro claims pin (77) must be re-derived if claim count moves.
- Current-facing docs: `EVIDENCE_PACK_INDEX.md`,
  `FINAL_SUBMISSION_SUMMARY.md`, `SUBMISSION_CHECKLIST.md`,
  `SUBMISSION_READINESS.md`, `SUBMISSION_README.md`,
  `docs/DEMO_SCRIPT.md`, `docs/EVALUATOR_CHECKLIST.md`,
  `docs/EVIDENCE_MAP.md`, `docs/FAQ.md`, `docs/README.md`,
  `docs/REVIEWER_MANUAL.md`, `docs/VERIFY_EVERY_CLAIM.md`,
  `docs/COMPETITOR_POSITIONING.md` (distribution row).
- Submission pack: `docs/submission/DEADLINE_REGISTRATION_CHECKLIST.md`,
  `EMAIL_FINAL_DRAFT_DEC15.md`, `FINAL_FORM_DRAFT.md` (§6A demo URL),
  `FORM_TRACK1_FROZEN.md`, `FORM_TRACK2_FROZEN.md`, `README.md`,
  `REGISTRATION_TRACK_OWNER_PACK.md`, `SUBMISSION_DAY_RUNBOOK.md`,
  `make_preview.py` (+ regenerate preview). Frozen form variants
  must be re-frozen, not silently edited.
- `submission-bundle/**` — regenerate from source; do not hand-edit
  (manifest/hashes). `CHANGELOG.md` and `docs/FIXALL_S2_UI_REPORT.md`
  v8 mentions are history: keep, add a v9 entry instead.

## Form fields (read-only check, nothing submitted)

Per `docs/submission/FINAL_FORM_DRAFT.md` (fetched publicly
2026-12-11, nothing filled): submission form
https://forms.gle/MZh3wVj4VYKg8qb36 shows only the title and three
track options (`Custom willPay Policy Contract`,
`Preflight Guard / Monitor (SDK or CLI)`,
`Minimal Gasless App or Agent`). **All other field
names/labels/order/required-ness are TO-CONFIRM at submission
time** — confirm on the live form, screenshot, owner go, then fill.
Registration form fields are known (Email*, Name/Team*, GitHub URL*,
Discord*, Telegram*, pack-vs-BYO*) but Discord/Telegram are still
owner-supplied placeholders. Track rule stands: Track 1 only if
organizer funding has landed (locked > 0) or organizers direct it
in writing; otherwise Track 2.

## Competitor note (read-only, existing tracking only)

`docs/COMPETITOR_POSITIONING.md` own assessment (2026-12-12, not
neutral): GasPass 14/15, pharos-lanes 13/15, TriplePlayLabs 12/15;
native-first entries ahead on live-funded native sponsorship;
Guardian 205 PROS lock on-chain-proven, organizer-funded claim
unverified; whopays most active; pharaday funding requested, not
granted as last verified 2026-12-12. No new competitor fetch was
done in this pass; re-check before final submission (Dec 16 cron).
