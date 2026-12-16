# GasPass — Submission-Day Runbook (rehearsal; do not execute early)

Phase 8.5.98 (Sergeant 2), 2026-12-11 — rehearsal update of the Phase
8.5.94 Session 9 runbook. Owner instruction: do not submit early
(improve/polish mode). Current state at this update (countsync recount, 2026-12-16):
record the exact submitted HEAD at submission time (step 1 below;
do not rely on a HEAD pinned in this runbook),
Foundry 1,954/0/0, SDK 1,083/1,083, app 1,911/1,911, detector 404/404,
monitor 76/76, submission bundle 155 files,
npm `gaspass-sdk` v0.1.35, demo
demo v13 release live (2:51, https://github.com/Nsarosh/gaspass/releases/tag/demo-v13; superseded v9 is history),
kata evidence pack + `./judge-repro.sh` + preflight CLI + native
willPay adapter (deployed parity-only policy ledger) + live target-call evidence all in repo (Option A+B, 2026-12-11).
Binding deadline confirmed by owner 2026-12-11 ~19:55 Asia/Dhaka:
**Sat 19 Dec 2026, 21:59 Asia/Dhaka**. Cohort_50 confirmed active 2026-12-12; Track 1 funded 2026-12-13; final proof-pack form due before Dec 19 23:59 UTC+8, not yet submitted. This runbook is executed only on submission day, after the
owner's explicit final go. Revised target: **ready Tue 15 Dec; submit
Fri 18 Dec 2026**, keeping Sat 19 Dec as buffer (see
`DEADLINE_REGISTRATION_CHECKLIST.md`).

Hard gates, in order: (1) placeholders filled + wording approved,
(2) pre-submit verification green, (3) live form filled, (4) screenshot
of exactly what will be submitted shown to owner, (5) owner explicit
final go, (6) submit once, (7) post-submit verification + record.

## Phase 0 — Before submission day (by Tue 15 Dec)

- [ ] Owner answers: registration status, team/contact/social details
      (Discord + Telegram still missing — owner supplies, never
      guess). Track is settled: `Custom willPay Policy Contract`
      (Track 1 primary, funded 2026-12-13). (Demo-video decision is
      DONE: demo v13 is public at the release URL above; hosted demo
      live; only re-verify both logged-out.) Feature-freeze +
      pre-submit checklist: `FEATURE_FREEZE_CHECKLIST.md`.
- [x] Organizer email SENT 2026-12-12 ~03:22 Asia/Dhaka to
      code@pharos.xyz. Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native boundary+control proof executed 2026-12-13 (sender delta 0 both, locked then 204.999772581 PROS wei-exact), extended 2026-12-15 to 13 sponsored (2 + 6 M + 5 F), then 2026-12-16 round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3; sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); F disclosed: 18 landed of 20 attempts, two FC10 TX_OVER_SIZE rejections never landed, FC3 runner crash reconciled read-only, not retried; Track 1 live-funded). Re-verify locked balance on-chain at fill time; demo v13 predates the M/F extensions (stale for native counts; no demo v14 uploaded as current). Do not send PROS/PHRS or a follow-up
      without owner approval; re-check inbox before submission day
      and record any funding/activation reply verbatim in the log.
- [ ] `FINAL_FORM_DRAFT.md` placeholders replaced with final values;
      owner approves exact wording. Keep a frozen copy of the approved
      draft (commit it; record commit hash in the submission log).
- [ ] Demo video: verify the demo-v13 release page + direct asset URL
      logged-out (incognito) play/load; confirm no secrets visible in
      any frame. Hosted demo (live, owner-approved 2026-12-11,
      https://nsarosh.github.io/gaspass/): same logged-out +
      no-secrets checks; confirm LIVE read-only default labelling
      (LIVE only where read, RPC failure NOT CONNECTED/UNKNOWN,
      demo toggle DEMO, stream/trust UNCONFIGURED).
- [ ] Rehearse: one person reads each draft block aloud, another checks
      it against source docs (README, RESULTS.md). Fix discrepancies in
      the draft, not from memory.

## Phase 1 — Pre-submit verification (submission morning, ~60 min)

Run in order; stop and fix on any failure. Record results + timestamps
(Dhaka) in the submission log.

1. **Repo public + HEAD:** open https://github.com/Nsarosh/gaspass
   logged-out; confirm public, default branch `main`, README renders,
   MIT detected. Record `main` HEAD hash; confirm it equals the local
   worktree HEAD intended for submission (no unpushed commits that the
   form text depends on). If HEAD moved since the draft was frozen,
   re-check every number/hash in the draft against the new HEAD.
2. **Clean-clone spot check:** fresh clone in a temp dir; run
   `./judge-repro.sh` (Node ≥ 20.19); expect final verdict PASS, exit 0
   (quickstart exact-edge accept / +1 wei reject / reconcile /
   tamper-mismatch, curated test subset, preflight Decision-parity
   cases). Also spot-check the preflight CLI once:
   `npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02`
   (accept, Decision 0, exit 0; preflight only, no transaction).
3. **Bundle:** if `submission-bundle/` is referenced or attached anywhere,
   verify `MANIFEST.md` hashes match files on disk and the bundle copies
   match their sources (re-sync + regenerate manifest if anything
   changed). Bundle file count at last verification: 155 files
   (154 listed in `MANIFEST.md` + the manifest itself; mirrors
   re-synced byte-identical at the 2026-12-16 bug-hunt round 2 pass — confirm no later
   `docs/submission/` or judge-path edit landed without a re-sync
   before relying on the bundle, or submit from the repo draft only).
4. **Secret scan:** re-run the non-printing credential-pattern scan over
   any file changed since the last scan; expect 0 hits. Never print
   matched content; counts only.
5. **Links:** open every URL that will be pasted (repo, demo-v13
   release + direct asset, hosted demo if any, guide) logged-out;
   confirm each resolves to the intended page. Check tx hashes
   character-for-character against
   `evidence/challenge-sponsor/RESULTS.md`,
   `evidence/challenge-sponsor/KATA_EVIDENCE.md` and
   `SUBMISSION_README.md` (boundary, control, op2, op3, op4), contract
   addresses against `deployments/atlantic-testnet.json` / README
   table, and counts (Foundry 1,954/0/0, SDK 1,083/1,083, app 1,911/1,911)
   against README/SUBMISSION_README at the submitted HEAD.
6. **Form recon (read-only):** open
   https://forms.gle/MZh3wVj4VYKg8qb36 ; list the actual fields, order,
   required markers, character limits, file-upload fields, and whether
   sign-in is required. Map each field to a draft block (§ numbers in
   `FINAL_FORM_DRAFT.md`). Note any field with no prepared answer —
   draft it, get owner approval, then proceed. Do not fill yet if
   sign-in identity is wrong; confirm the signed-in account is the
   intended submitting identity (matches registration email if any).

## Phase 2 — Fill the form (paste order)

Paste only from `FORM_TRACK1_FROZEN.md` (backed by
`FINAL_FORM_DRAFT.md`); do not paste from checklists/previews and do
not retype hashes/addresses. Verify the track field reads exactly
`Custom willPay Policy Contract` before the screenshot gate.

1. Identity fields first (email, name/team, GitHub, Discord, Telegram) —
   exactly as registered.
2. Track selection: `Custom willPay Policy Contract` (Track 1,
   primary — organizer-funded 205 PROS + live proof 2026-12-13;
   preflight guard/monitor is a supporting component, not the
   selected track).
3. Project name, tagline.
4. Short description; long description (short variant if a limit bites —
   never truncate mid-sentence silently; note any truncation in the log).
5. Repository URL; chain/network; contract addresses.
6. Transaction hashes / evidence block.
7. Verification steps; tech stack; limitations (if asked).
8. Demo video URL (draft §6A, already public; paste after the Phase 1
   logged-out check) / hosted demo URL (draft §6B, already public,
   LIVE read-only default; paste after the Phase 1 logged-out check —
   never paste a placeholder or a local file path).
9. Any remaining fields from Phase 1 recon, using owner-approved text.
10. Re-read the entire filled form top to bottom against the draft;
    check no placeholder brackets `[...]` remain, no stale dates, no
    exaggerated claims (no "production-ready", "fully secure",
    "externally audited").

## Phase 3 — Screenshot + owner final go (hard gate)

- [ ] Screenshot every filled section of the live form (full-page capture
      if possible, otherwise overlapping section shots; include the
      track selection and identity fields).
- [ ] Send screenshots + a one-line summary (track, repo URL, HEAD hash,
      demo/hosted URLs or "none") to the owner.
- [ ] Wait for the owner's explicit final go. Silence is not approval.
      Any owner-requested edit: make it, re-screenshot the changed
      section, re-confirm.

Note: `SUBMISSION_PREVIEW.png` in this directory is a local rehearsal
preview of the draft for pre-review; it is **not** a substitute for the
live-form screenshot in this phase.

## Phase 4 — Submit (once)

- [ ] Click Submit once. Do not double-click; wait for the confirmation
      page. If the page hangs, wait at least 2 minutes before any retry,
      and check for a confirmation email first (see what-ifs).
- [ ] Screenshot the confirmation page (including any response ID /
      timestamp shown).

## Phase 5 — Post-submit verification + record-keeping (same hour)

- [ ] Record in the submission log (commit to repo under
      `docs/submission/SUBMISSION_LOG.md`): date/time (Dhaka + UTC),
      submitting identity/email, track, repo URL + HEAD hash submitted,
      demo/hosted URLs or "none", confirmation screenshot path, any
      response ID, exact final text pasted per field (or frozen draft
      commit + list of deviations/truncations).
- [ ] Check the submitting mailbox for a form confirmation copy; save it.
- [ ] Re-open repo + demo/hosted links logged-out once more; confirm
      still public/working.
- [ ] Tag the submitted commit in git (e.g. `submission-2026-12-17`) if
      the owner approves tagging; push the tag only with approval.
- [ ] Notify the owner: submitted, timestamp, confirmation evidence,
      what happens next (review/results per guide Day 8–10), and that no
      further edits will be made without owner direction.
- [ ] Freeze: no repo changes that alter evidence/numbers after
      submission without owner approval; polish commits after submission
      must not contradict the submitted text.

## What-ifs / rollback

- **Wrong field discovered before submit:** fix in place, re-screenshot,
  re-confirm with owner if the change is substantive.
- **Wrong field discovered after submit:** Google Forms submissions
  generally cannot be edited unless the form enables response editing.
  Options, in order: (1) check the confirmation email for an edit link;
  (2) if the error is material (wrong repo URL, wrong track, wrong tx
  hash), email `code@pharos.xyz` promptly with the correction and the
  submission timestamp/identity — owner approval required before sending;
  (3) do **not** submit a second response unless the organisers confirm
  duplicates are acceptable (a duplicate could be scored as a separate
  or invalid entry).
- **Link broken after submit (repo/demo/hosted):** fix the target, not
  the form — restore repo visibility, re-upload video at the same URL if
  the platform allows, or restore hosting. If the URL itself must change,
  treat as material error above.
- **Form requires sign-in / wrong account:** stop; sign in with the
  intended identity only with owner direction; never create accounts or
  use someone else's identity.
- **Form closed / deadline passed:** screenshot the closed-form page with
  timestamp, notify owner immediately, and (owner-approved) email
  `code@pharos.xyz` with evidence of readiness (frozen draft commit,
  repo HEAD, evidence hashes) asking whether late submission is possible.
  Do not claim submission happened.
- **Submit click outcome unknown (network error, no confirmation):**
  check mailbox for confirmation; wait; only re-submit after owner
  decision, noting the duplicate risk above. Record every attempt with
  timestamps.
- **Owner unreachable at final-go time:** do not submit. The screenshot
  gate is absolute; a missed internal target time is recoverable, an
  unapproved submission is not.

## Rehearsal record

- Phase 8.5.98 (2026-12-11): form draft brought to final paste-ready
  state with Phase 8.5.97 evidence (kata pack, `./judge-repro.sh`,
  preflight CLI, native willPay adapter (then local-only; deployed parity-only 2026-12-11 evening), counts
  1,562/0/0 + 315/315 + 307/307, demo-v3 URL); preview regenerated;
  this runbook, the deadline/registration checklist and the Dec 15
  email brief updated. Remaining placeholders are owner-only
  (team/contact/social, hosted URL, track + registration
  confirmation). Nothing submitted, emailed, hosted or signed.
- Session 9 (Phase 8.5.94): original rehearsal preparation.

- Draft, checklist, email brief, and this runbook prepared 2026-12-11.
- Local preview image generated from the draft
  (`SUBMISSION_PREVIEW.png`, generator `make_preview.py`) for owner
  pre-review; live-form fields beyond track options remain to-confirm.
- No form was filled or submitted, no email sent, nothing uploaded or
  hosted, no sign-in performed during rehearsal preparation.
