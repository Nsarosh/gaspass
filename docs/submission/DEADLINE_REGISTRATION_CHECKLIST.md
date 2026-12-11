# GasPass — Deadline & Registration Confirmation Checklist

Phase 8.5.98 (Sergeant 2), 2026-12-11 — update of the Phase 8.5.94
Session 9 checklist. Preparation only; nothing
submitted/registered/emailed. Plan unchanged: ready by Tue 15 Dec,
conservative submit Thu 17 Dec 12:00 Asia/Dhaka, Dec 15
clarification-only email decision (cutoff 16 Dec 21:59 Dhaka).

## What is known (sourced)

| Fact | Source | Confidence |
|---|---|---|
| Campaign dates **07/12/26 to 17/12/26** (Thursday 17 Dec 2026) | Guide fetched publicly 2026-12-11, §1 table | High for what the guide says; closing **time** on 17 Dec not in fetched text |
| Final submission **Sat 19 Dec 2026 23:59 UTC+8 = 21:59 Dhaka** | Announcement supplied to the team (in-repo record) | Medium — conflicts with guide campaign end |
| Email requests by **Wed 16 Dec 2026 21:59 Dhaka** to `code@pharos.xyz` | Announcement (in-repo record) | Medium-high; plan against it |
| Submission form https://forms.gle/MZh3wVj4VYKg8qb36 ; registration https://forms.gle/7hU3vY5B9r3NMEKi7 | Guide §1 + fetched forms 2026-12-11 | High |
| Registration fields: Email*, Name/Team*, GitHub URL*, Discord*, Telegram*, address-pack vs BYO* | Registration form fetched publicly 2026-12-11 | High |
| Submission form track options (3) | Submission form fetched publicly 2026-12-11 | High for tracks; **all other fields to-confirm** |
| Rewards 500/400/300/200/100 PROS, top 5 (1,500 total) | Guide §1 (1,500 across top five) + announcement split | High total; split per announcement |
| Registration status of this team | — | **UNKNOWN** (cohort_50 A/B/C pack was received, which suggests registration happened, but no confirmation record in repo) |
| Judging: practical usefulness, boundary verification, independent reproducibility | Announcement/guide (in-repo record); guide: reviewers reproduce with fresh accounts, verify boundary evidence + Account B control | High |
| Demo video v3 public: https://github.com/Nsarosh/gaspass/releases/tag/demo-v3 (direct asset `gaspass-demo-v3.mp4`) | GitHub release, owner-approved upload 2026-12-11 | High — demo decision DONE; re-verify logged-out on submission day |
| Evidence state: Foundry 1,562/0/0, SDK 315/315, app 307/307, bundle 97 files, kata pack, `./judge-repro.sh`, preflight CLI, native willPay adapter local-only/not deployed | Repo HEAD `4e336a7` (Phase 8.5.97), CI 5 jobs green | High |
| Hosted demo | — | **None exists**; owner decision pending, hosting not approved |

Weekdays verified: 15 Dec 2026 = Tuesday, 16 Dec = Wednesday,
17 Dec = Thursday, 19 Dec = Saturday (Asia/Dhaka).

## Conservative plan (adopted)

1. **Be fully submission-ready by end of Tue 15 Dec** (form draft final,
   demo/hosted decisions made, email decision executed or consciously
   declined). This leaves 16 Dec as buffer for the email cutoff and
   17 Dec as the working submission deadline.
2. **Submit on or before Thu 17 Dec** (owner final go + screenshot first),
   at a time of day that is safe under *any* plausible 17 Dec closing
   time — i.e. submit by **17 Dec 12:00 Dhaka** unless a later closing
   time is confirmed in writing. Rationale: if the guide's 17 Dec end is
   binding with an unstated time, an early-in-day submission is safe
   under every timezone interpretation; waiting for evening Dhaka time
   risks missing a UTC+8 or UTC cutoff.
3. Treat 18–19 Dec as slack **only if** the 19 Dec 23:59 UTC+8 deadline
   is confirmed by Code Cao / updated guide. Even then, prefer submitting
   by 18 Dec to keep a recovery day (form edits after submission are not
   guaranteed to be possible).

## If 19 Dec is confirmed binding — what changes

- Submission can move to Fri 18 Dec (still not the last evening), giving
  ~1 extra day for demo video upload / hosted demo decisions and polish.
- The Dec 16 21:59 Dhaka email cutoff does **not** move (separate date);
  the Dec 15 email decision stands either way.
- Nothing else changes: same form draft, same evidence, same hard gates.
- Do not use the extra days for contract changes/redeployment without a
  fresh owner decision — evidence in the form is pinned to current
  addresses/hashes.

## Exact questions for the owner (answer before Dec 15)

1. Did you already submit the registration form
   (https://forms.gle/7hU3vY5B9r3NMEKi7)? If yes: with which email, name/
   team name, GitHub URL, Discord, Telegram, and pack-vs-BYO choice?
   (Form answers at submission should match registration.)
2. If not registered: approve registering now (fields above) — the A/B/C
   pack was already received via Code Cao; confirm that pack is this
   team's cohort_50 pack.
3. Team/contact/social details for the form (see placeholders in
   `FINAL_FORM_DRAFT.md` §13).
4. Demo video: DONE (v3 public, URL above) — confirm it is the URL to
   paste. Hosted demo: host (where, whose account?) or submit without?
   (None exists; do not host without explicit approval.)
5. Track choice: accept the recommended `Preflight Guard / Monitor
   (SDK or CLI)`, or direct otherwise?
6. Final go: you will receive a screenshot of the filled live form before
   anything is submitted — confirm you will review it on submission day.

## Exact questions for Code Cao (via Dec 15 email if sent — see brief)

1. Binding final submission deadline: guide campaign end **17 Dec** or
   announcement **19 Dec 23:59 UTC+8**? If 17 Dec, what closing time and
   timezone?
2. Is our cohort_50 registration confirmed complete, or is any
   registration step still outstanding for this team?
3. Track fit: GasPass is an ERC-4337 paymaster policy system with SDK
   preflight simulation / explainability / receipt reconciliation, plus
   ChallengeSponsor boundary evidence — it is not a native `willPay`
   (type 0x53) contract. Should it be submitted under
   `Preflight Guard / Monitor (SDK or CLI)` or
   `Custom willPay Policy Contract`?
4. Are a demo video and/or hosted demo required, optional, or scored?
5. Can a submission be edited after submitting, or is it final?
6. (Only if applicable) allowlist / Track 1 funding / BYO — assessed not
   needed; see `EMAIL_DECISION_BRIEF_DEC15.md`. Do not request funding
   without a verified need.

## Checklist (tick with dates when done)

- [ ] Owner answers registration status + identity details
- [ ] Deadline confirmed (17 vs 19 Dec) or conservative plan explicitly accepted by owner
- [ ] Track confirmed (owner, ideally Code Cao)
- [ ] Dec 15 email decision made; if sending, sent before 16 Dec 21:59 Dhaka
- [x] Demo video decision made and v3 published (2026-12-11); re-check logged-out on submission day
- [ ] Hosted demo decision made; URL (if any) live and checked logged-out
- [x] Form draft final paste-ready except owner placeholders (Phase 8.5.98); preview regenerated
- [ ] Form draft placeholders all filled; wording approved by owner
- [ ] Submission-day runbook rehearsed (`SUBMISSION_DAY_RUNBOOK.md`)
- [ ] Live form filled, screenshot taken, owner final go received
- [ ] Submitted; confirmation recorded (see runbook post-submit steps)
