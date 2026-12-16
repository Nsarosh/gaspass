# GasPass — Deadline & Registration Confirmation Checklist

Phase 8.5.98 (Sergeant 2), 2026-12-11 — update of the Phase 8.5.94
Session 9 checklist; deadline confirmation added 2026-12-11 ~19:55
Asia/Dhaka. Preparation only; form not submitted/registered. Update 2026-12-13: organizer reply received 2026-12-12 (Track 1 path), sponsor deployed + cap set, address/funding-request reply email sent 2026-12-12 22:42 Asia/Dhaka (210-220 PROS), organizer-funded 205 PROS 2026-12-13, live native proof executed 2026-12-13 (locked then 204.999772581 PROS wei-exact), extended 2026-12-15 to 13 sponsored (2 + 6 M + 5 F), then 2026-12-16 round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3; sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); F disclosed: 18 landed of 20 attempts, two FC10 rejections never landed, FC3 crash reconciled read-only).
**Owner-confirmed binding deadline: Sat 19 Dec 2026, 21:59 Asia/Dhaka**
(23:59 UTC+8). Revised plan: ready by Tue 15 Dec, submit Fri 18 Dec
with Sat 19 Dec as buffer, after owner final go + live-form screenshot.
Dec 15 clarification-only email decision unchanged (draft ready, unsent;
cutoff Wed 16 Dec 21:59 Asia/Dhaka). Cohort_50 confirmed active 2026-12-12; Track 1 if funded
Track 1 funded 2026-12-13; final proof-pack form due before Dec 19 23:59 UTC+8, not yet submitted.

## What is known (sourced)

| Fact | Source | Confidence |
|---|---|---|
| Campaign dates **07/12/26 to 17/12/26** (Thursday 17 Dec 2026) | Guide fetched publicly 2026-12-11, §1 table | High for what the guide says; closing **time** on 17 Dec not in fetched text |
| Final submission **Sat 19 Dec 2026 23:59 UTC+8 = 21:59 Asia/Dhaka** | Announcement supplied to the team; **owner confirmed binding 2026-12-11 ~19:55 Asia/Dhaka** | **Confirmed** — guide campaign end is superseded for planning |
| Email requests by **Wed 16 Dec 2026 21:59 Dhaka** to `code@pharos.xyz` | Announcement (in-repo record) | Medium-high; plan against it |
| Submission form https://forms.gle/MZh3wVj4VYKg8qb36 ; registration https://forms.gle/7hU3vY5B9r3NMEKi7 | Guide §1 + fetched forms 2026-12-11 | High |
| Registration fields: Email*, Name/Team*, GitHub URL*, Discord*, Telegram*, address-pack vs BYO* | Registration form fetched publicly 2026-12-11 | High |
| Submission form track options (3) | Submission form fetched publicly 2026-12-11 | High for tracks; **all other fields to-confirm** |
| Rewards 500/400/300/200/100 PROS, top 5 (1,500 total) | Guide §1 (1,500 across top five) + announcement split | High total; split per announcement |
| Registration status of this team | — | **UNKNOWN** (cohort_50 A/B/C pack was received, which suggests registration happened, but no confirmation record in repo) |
| Judging: practical usefulness, boundary verification, independent reproducibility | Announcement/guide (in-repo record); guide: reviewers reproduce with fresh accounts, verify boundary evidence + Account B control | High |
| Demo video v13 public (2:51, 7,912,987 bytes, English voiceover + captions; current royal blue + white UI, 205 PROS locked, Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded v9 states recording-time counts only, predates native funding): https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (direct asset `gaspass-demo-v13.mp4`) | GitHub release demo-v13 | High — demo decision DONE; re-verify logged-out on submission day |
| Evidence state: Foundry 1,954/0/0, SDK 1,077/1,077, app 1,911/1,911, bundle 155 files, kata pack, `./judge-repro.sh`, preflight CLI, native willPay adapter deployed parity-only + Gap 4 GasPassNativeSponsor deployed 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 (cap 10 gwei, 205 PROS locked 2026-12-13, live proof 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3), sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)) + six topologies (+ quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, streams OFF, maximal live there only) + op1-op5 direct handleOps + op6 self-hosted bundler (tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, no public bundler) | Repo HEAD at Option A+B docs commit, CI 7 jobs (6 gating + 1 report-only) (verify at submission) | High |
| Hosted demo live: https://nsarosh.github.io/gaspass/ (read-only, LIVE read-only Atlantic RPC default; demo toggle DEMO-labelled; stream/trust UNCONFIGURED, Sponsor-Intelligence-screen live detector feed wired (D2 snapshot dated)) | GitHub Pages, owner-approved + deployed 2026-12-11, LIVE-default upgrade same day | High — hosted-demo decision DONE; re-verify logged-out on submission day |

Weekdays verified: 15 Dec 2026 = Tuesday, 16 Dec = Wednesday,
17 Dec = Thursday, 19 Dec = Saturday (Asia/Dhaka).

## Confirmed plan (adopted)

1. **Be fully submission-ready by end of Tue 15 Dec** (form draft final,
   hosted-demo decision made, email decision executed or consciously
   declined).
2. **Submit Fri 18 Dec** — only after the live form is filled, a
   screenshot of exactly what will be submitted is shown to the owner,
   and the owner gives explicit final go. This keeps Sat 19 Dec as a
   recovery/buffer day before the confirmed **19 Dec 21:59 Asia/Dhaka**
   deadline; do not leave submission to the final evening.
3. The Dec 16 21:59 Asia/Dhaka email cutoff does **not** move (separate
   date); the Dec 15 clarification-only email decision stands, with the
   draft ready and unsent.
4. Do not use the extra days for contract changes/redeployment without a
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
4. Demo video: DONE (v13 public, URL above) — confirm it is the URL to
   paste. Hosted demo: DONE (live URL above, owner-approved) —
   confirm it is the URL to paste.
5. Track choice: settled — `Custom willPay Policy Contract`
   (Track 1 primary, organizer-funded 205 PROS + live native proof
   2026-12-13; preflight guard/monitor is a supporting component).
   Owner only confirms nothing has changed.
6. Final go: you will receive a screenshot of the filled live form before
   anything is submitted — confirm you will review it on submission day.

## Exact questions for Code Cao (via Dec 15 email if sent — see brief)

1. Is our cohort_50 registration confirmed complete, or is any
   registration step still outstanding for this team?
2. Track fit: settled by the 2026-12-13 funding — GasPass enters
   as `Custom willPay Policy Contract` (Track 1) with the funded
   `GasPassNativeSponsor`; no track-fit question remains to ask.
   (Pre-funding wording of this question is superseded.)
3. Are a demo video and/or hosted demo required, optional, or scored?
4. Can a submission be edited after submitting, or is it final?
5. (Only if applicable) allowlist / Track 1 funding / BYO — assessed not
   needed; see `EMAIL_DECISION_BRIEF_DEC15.md`. Do not request funding
   without a verified need.

## Checklist (tick with dates when done)

- [ ] Owner answers registration status + identity details
- [x] Deadline confirmed by owner 2026-12-11: Sat 19 Dec 2026, 21:59 Asia/Dhaka; submit Fri 18 Dec with 19 Dec buffer
- [x] Track settled: `Custom willPay Policy Contract` (Track 1 primary, funded + live-proven 2026-12-13); freeze checklist `FEATURE_FREEZE_CHECKLIST.md`
- [ ] Dec 15 email decision made; if sending, sent before 16 Dec 21:59 Dhaka
- [x] Demo video decision made; current v13 published (superseded v3 2026-12-11 and v9 are history); re-check logged-out on submission day
- [x] Hosted demo decision made and deployed 2026-12-11 (LIVE read-only default); re-check logged-out on submission day
- [x] Form draft final paste-ready except owner placeholders (Phase 8.5.98); preview regenerated
- [ ] Form draft placeholders all filled; wording approved by owner
- [ ] Submission-day runbook rehearsed (`SUBMISSION_DAY_RUNBOOK.md`)
- [ ] Live form filled, screenshot taken, owner final go received
- [ ] Submitted; confirmation recorded (see runbook post-submit steps)
