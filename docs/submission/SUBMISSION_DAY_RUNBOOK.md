# GasPass — Submission-Day Runbook (rehearsal; do not execute early)

Phase 8.5.94 Session 9 (Sergeant 2), 2026-12-11. Owner instruction: do
not submit early (~9 days to deadline at writing; improve/polish mode).
This runbook is executed only on submission day, after the owner's
explicit final go. Conservative target: **submit by Thu 17 Dec 2026,
12:00 Dhaka** unless 19 Dec 23:59 UTC+8 is confirmed in writing (then
prefer Fri 18 Dec; see `DEADLINE_REGISTRATION_CHECKLIST.md`).

Hard gates, in order: (1) placeholders filled + wording approved,
(2) pre-submit verification green, (3) live form filled, (4) screenshot
of exactly what will be submitted shown to owner, (5) owner explicit
final go, (6) submit once, (7) post-submit verification + record.

## Phase 0 — Before submission day (by Tue 15 Dec)

- [ ] Owner answers: registration status, team/contact/social details,
      track, demo-video decision, hosted-demo decision.
- [ ] Dec 15 email decision executed (send clarification or consciously
      decline) — `EMAIL_DECISION_BRIEF_DEC15.md`; cutoff 16 Dec 21:59 Dhaka.
- [ ] `FINAL_FORM_DRAFT.md` placeholders replaced with final values;
      owner approves exact wording. Keep a frozen copy of the approved
      draft (commit it; record commit hash in the submission log).
- [ ] If demo video / hosted demo approved: upload/host, then verify the
      URL logged-out (incognito) plays/loads; confirm no secrets visible
      in any frame/screen; confirm DEMO/UNKNOWN labelling is honest.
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
   `npm --prefix sdk install` then
   `npm --prefix sdk run example:quickstart`; expect exit 0 and the
   exact-edge accept / +1 wei reject / reconcile / tamper-mismatch
   sequence from `docs/QUICKSTART.md`.
3. **Bundle:** if `submission-bundle/` is referenced or attached anywhere,
   verify `MANIFEST.md` hashes match files on disk and the bundle copies
   match their sources (re-sync + regenerate manifest if anything
   changed). Bundle file count at last verification: 91 files (Session 10 re-sync).
4. **Secret scan:** re-run the non-printing credential-pattern scan over
   any file changed since the last scan; expect 0 hits. Never print
   matched content; counts only.
5. **Links:** open every URL that will be pasted (repo, demo video,
   hosted demo, guide) logged-out; confirm each resolves to the intended
   page. Check tx hashes character-for-character against
   `evidence/challenge-sponsor/RESULTS.md` and `SUBMISSION_README.md`
   (boundary, control, op2, op3) and contract addresses against
   `deployments/atlantic-testnet.json` / README table.
6. **Form recon (read-only):** open
   https://forms.gle/MZh3wVj4VYKg8qb36 ; list the actual fields, order,
   required markers, character limits, file-upload fields, and whether
   sign-in is required. Map each field to a draft block (§ numbers in
   `FINAL_FORM_DRAFT.md`). Note any field with no prepared answer —
   draft it, get owner approval, then proceed. Do not fill yet if
   sign-in identity is wrong; confirm the signed-in account is the
   intended submitting identity (matches registration email if any).

## Phase 2 — Fill the form (paste order)

Paste from the frozen approved draft only; do not retype hashes/addresses.

1. Identity fields first (email, name/team, GitHub, Discord, Telegram) —
   exactly as registered.
2. Track selection (confirmed choice; recommended
   `Preflight Guard / Monitor (SDK or CLI)`).
3. Project name, tagline.
4. Short description; long description (short variant if a limit bites —
   never truncate mid-sentence silently; note any truncation in the log).
5. Repository URL; chain/network; contract addresses.
6. Transaction hashes / evidence block.
7. Verification steps; tech stack; limitations (if asked).
8. Demo video URL / hosted demo URL (only if owner-approved and verified
   logged-out in Phase 1; otherwise leave blank — never paste a
   placeholder or a local file path).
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

## Rehearsal record (Session 9)

- Draft, checklist, email brief, and this runbook prepared 2026-12-11.
- Local preview image generated from the draft
  (`SUBMISSION_PREVIEW.png`, generator `make_preview.py`) for owner
  pre-review; live-form fields beyond track options remain to-confirm.
- No form was filled or submitted, no email sent, nothing uploaded or
  hosted, no sign-in performed during rehearsal preparation.
