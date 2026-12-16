# GasPass — Submission Route, Deadlines & Readiness Prep

Phase 8.5.87 Session 2 (S2 reconcile, 2026-12-11); repo/LICENSE
decisions updated Phase 8.5.91 Session 6. **Preparation only:** nothing
here was pushed, published, submitted, emailed, hosted, or signed by
S2. Owner approved (2026-12-11) a public GitHub repository, MIT
license (root `LICENSE`, Copyright (c) 2026 Noman Siddik Arosh);
clean-clone gate PASSED 2026-12-11 (Phase 8.5.92 Session 7); the
public repository is live at https://github.com/Nsarosh/gaspass (default branch `main`) — initial
push and logged-out verification completed 2026-12-11 (Phase 8.5.93
Session 8).
Coordinator integrates/commits; the owner's explicit final go (with
screenshot) is still required before any submission.

**Update (2026-12-16):** native proof is now 21 sponsored
transactions (2 + 6 M + 5 F + 8 round-3), 8 decline broadcasts
landed (all 8 decision codes), locked 204.997850804 PROS,
budgets 0/0; demo v13 predates the 21-tx proof (stale for native
counts, labelled as such). The 2026-12-15 update below is the
dated record of that day.

**Update (2026-12-15):** CI exists (`.github/workflows/ci.yml`,
7 jobs: 6 gating + 1 report-only; plus `pages.yml`), the read-only
dashboard is hosted at https://nsarosh.github.io/gaspass/, and demo
video v13 is public (it predates the Dec-15 extension to 13 sponsored txs and the Dec-16 round-3 extension to 21; no v14 is
uploaded as current). Track 1 is funded (205 PROS locked
2026-12-13), extended 2026-12-15 to 13 sponsored native
transactions live-proven (2 + 6 M + 5 F, sender delta 0 wei on
all 13, locked then 204.998666748 PROS), then 2026-12-16
round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3,
sender delta 0 wei on all 21, locked 204.997850804 PROS). The final form is still not submitted; owner
go + live-form screenshot remain hard gates. Sections below keep
their dated decision record where labelled; §6 states current
repo/CI/demo/hosted state.

## 1. Deadlines — Dec 19 confirmed binding

Two official-looking sources disagreed; both are recorded. The owner
confirmed on 2026-12-11 ~19:55 Asia/Dhaka that **19 Dec** is binding.

| Source | What it says |
|---|---|
| Announcement (supplied to the team) | Final submission **Saturday 19 Dec 2026, 23:59 UTC+8 = 21:59 Asia/Dhaka** — **owner-confirmed binding**. Email requests by **16 Dec 2026, 21:59 Asia/Dhaka** to `code@pharos.xyz`. |
| Guide (fetched text) | Campaign window **7–17 Dec 2026**; fetched text ends at section 2, so its exact closing time/field list was not captured. |

**Revised plan: be submission-ready by Tue 15 Dec and submit Fri
18 Dec 2026**, keeping Sat 19 Dec as buffer before the confirmed
21:59 Asia/Dhaka deadline. Submission still requires the owner's
explicit final go after a live-form screenshot. The Dec 16 21:59
Asia/Dhaka email cutoff is unchanged (decide by Dec 15;
clarification-only draft superseded by funding — see
`docs/submission/EMAIL_DECISION_BRIEF_DEC15.md`). Cohort_50 confirmed active by organizer 2026-12-12; **Track 1
funded 2026-12-13 (205 PROS locked, live native proof)**; final
proof-pack form not yet submitted (due before Dec 19 23:59 UTC+8,
vault active until judging ends, remainder returns to Event
Treasury).

## 2. Route / links

- Registration form: https://forms.gle/7hU3vY5B9r3NMEKi7
- Submission form: https://forms.gle/MZh3wVj4VYKg8qb36
- Email requests (by 16 Dec 21:59 Dhaka): `code@pharos.xyz`
- Guide link: https://daffy-helicona-72b.notion.site/Build-Gasless-on-Pharos-Developer-Challenge-42be6346f1e880538bc4d1da4389ca72?pvs=73
  (supplied in the official announcement; coordinator restored it here
  after S2 could not locate it in-repo). Re-check campaign dates and
  required fields against the live guide before submitting.

Registration/submission status: **not registered, not submitted** by S2.
Whether registration was already completed by the owner is a user
confirmation item (§7).

## 3. Required artifacts (per announcement/guide as supplied)

- Git repository link: https://github.com/Nsarosh/gaspass (public, `main`, MIT; see §6).
- README (repo `README.md` + `SUBMISSION_README.md`).
- Verification scripts (in-repo: `scripts/VerifyDeployment.s.sol` and the
  test/evidence commands in `README.md`; ChallengeSponsor receipt
  verification per `evidence/challenge-sponsor/TX_PLAN.md`).
- Transaction hashes: GasPass live proof op2/op3/op4 (in
  `SUBMISSION_README.md`) **plus** ChallengeSponsor boundary/control
  hashes (§5, executed and independently verified in Phase 8.5.87).

## 4. Judging criteria (as supplied)

Usefulness, **boundary verification**, and reproducibility. Practical
consequence: the ChallengeSponsor boundary evidence (§5) and a
reproducible repo/README/verification path are scored items, not
optional extras; reviewers reproduce with fresh accounts.

## 5. Step 2 — ChallengeSponsor compliance (mandatory, real requirement)

Contracts (Atlantic, chain 688689):

- ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`
- ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`
  (`run(n>0)` succeeds, `run(0)` reverts)
- SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`

Step 2 quotas: **A 0.02 PROS / B 0.01 PROS / C 0 PROS**
(A probes/boundary, B clean control only, C rejection checks; wallet
addresses in `evidence/challenge-sponsor/README.md`).

Mandatory evidence: **≥2 quota-boundary checks** (≥1 on-chain: receipt
or before/after `remainingBudgetWei` at stated blocks; the other may be
a reproducible preflight `checkPayment` decision) **+ B clean control
transaction** (not a boundary) **+ confirmed receipts** for each.
Exact plan, sizing, hard stops, and receipt checks:
`evidence/challenge-sponsor/TX_PLAN.md`.

Status: **EXECUTED AND INDEPENDENTLY VERIFIED (Phase 8.5.87 S1).**
Boundary 1 (A `run(0)`, status 0, block 34,405,531):
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`.
Boundary 2 evidence (zero-spend `checkPayment`, block 34,405,378): C
Decision 9; A exact-edge Approved vs over-edge Decision 9; gasLimit
300,001 Decision 8. B control (`run(1)`, status 1, block 34,405,552):
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`.
Quota A 0.02→0.01985 PROS, B 0.01→0.00985 PROS; sender deltas 0;
full expected-vs-actual in `evidence/challenge-sponsor/RESULTS.md`.

## 6. Repo link / LICENSE / demo / hosted readiness

### 6.1 GitHub public repo (live: https://github.com/Nsarosh/gaspass)

Decision (2026-12-11): public GitHub repository `gaspass` under
Nsarosh (fallback `pharos-gaspass`), `main` branch. Full-history
secret scan reported clean in Session 5; root MIT `LICENSE` added in
Session 6. CI was added later (Session 10) and now runs
`.github/workflows/ci.yml` (7 jobs: 6 gating + 1 report-only) plus
`pages.yml` for the hosted dashboard. Clean-clone gate PASSED
2026-12-11 (Phase 8.5.92
Session 7). The repository is live at https://github.com/Nsarosh/gaspass (public, default branch
`main`, MIT detected by GitHub); the initial push of integration
commit `be75f5c` and logged-out verification (fresh unauthenticated
clone, README rendered, offline quickstart exit 0) were completed
2026-12-11 (Phase 8.5.93 Session 8), and the verified URL is recorded
in `SUBMISSION_CHECKLIST.md`. The options table below is retained as
the decision record.

| Option | Pros | Cons / risks |
|---|---|---|
| Public repo | Judges open it directly; matches "Git repo" artifact; reproducibility scored | Code/history permanently public; must secret-scan full history first; license choice becomes visible/binding |
| Private repo + judge invite | Keeps code non-public | Judges may not accept invites / may score reproducibility lower; form may expect a public link — confirm in guide |
| Archive upload only | No hosting decision | Weakest reproducibility; may not satisfy "Git repo" requirement |

Approved execution steps (Sessions 6–7):
1. Clean-clone gate: DONE — PASSED 2026-12-11 (Session 7; fresh clone,
   README quickstart + SDK/app/Foundry/detector/monitor gates; see
   `reports/DAILY_PROGRESS.md` Session 7 entry).
2. Secret scan: full-history scan reported clean (Session 5); re-scan
   the bundle/working tree after doc integration (counts only).
3. Root MIT `LICENSE` added (§6.2); confirm it is in the pushed tree.
4. Create the public repo and push `main`: DONE 2026-12-11
   (Session 8) — https://github.com/Nsarosh/gaspass; verified URL recorded in
   `SUBMISSION_CHECKLIST.md` draft fields. Tagging the submitted
   commit remains open until the final submitted commit is fixed.
5. Open the repo link logged-out to verify judges can read it: DONE
   2026-12-11 (Session 8; unauthenticated clone + public page fetch,
   README rendered, MIT detected).

### 6.2 LICENSE (owner decision: MIT)

MIT, root `LICENSE`, Copyright (c) 2026 Noman Siddik Arosh;
`sdk/package.json` and `app/package.json` declare MIT. Third-party
components retain their own licenses (vendored `lib/`, npm
dependencies, files with their own SPDX headers). The choices table
below is retained as the decision record.

| Choice | Implication |
|---|---|
| MIT | Maximal reuse, minimal conditions; common for hackathon infra |
| Apache-2.0 | Like MIT + explicit patent grant; matches Pharos examples repo |
| GPL-3.0 | Copyleft: derivatives must stay open; may deter commercial reuse |
| No license / proprietary | Keeps all rights; may fail a form/guide requirement if one exists |

Owner picked MIT (holder above) on 2026-12-11; `LICENSE` added in
Session 6.

### 6.3 Demo video (demo v13 public; predates the 21-tx proof)

Demo video v13 (2:51, English voiceover + captions) is public at
https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (asset
`gaspass-demo-v13.mp4`; no video file is stored in the repo tree).
It predates the 2026-12-15 M + F extension and the 2026-12-16
round-3 extension, so it does not show the 21 sponsored
transactions or the 8 decline broadcasts; no demo v14 is uploaded as current,
and the superseded v9 recording states recording-time counts only.
Other assets: 23 dashboard screenshots + 6 final PNGs
(`submission-bundle/screenshots/`), dashboard guide, live-proof
figures. Any future recording needs owner approval before upload
and must never show secrets/wallet keys on screen.

### 6.4 Hosted demo (live, read-only)

The dashboard is hosted at https://nsarosh.github.io/gaspass/
(GitHub Pages, owner-approved, deployed 2026-12-11): read-only
live Pharos Atlantic reads (chain 688689), no wallet/signing, and
RPC failure shows UNKNOWN, never simulated live data. The local
Vite/React app in `app/` is the same UI.

## 7. Exact remaining user decisions

1. Confirm whether the registration form was already submitted
   (binding deadline confirmed: 19 Dec 2026, 21:59 Asia/Dhaka;
   submit 18 Dec).
2. Approve the ChallengeSponsor evidence wording (execution complete;
   receipts in `evidence/challenge-sponsor/RESULTS.md`).
3. Dec 15: decide whether any `code@pharos.xyz` email is needed before
   16 Dec 21:59 Dhaka (assessment: not required for compliance).
4. Repo: DONE — public repository live at
   https://github.com/Nsarosh/gaspass (`main`, MIT); approved push
   executed and verified 2026-12-11 (Session 8). No further decision
   needed.
5. LICENSE: MIT decided and added; no further decision needed.
6. Demo video: record or submit without; hosted demo: host or not.
7. Team/contact/social details for form fields; final wording approval.
8. Final go + screenshot before submitting via the submission form.
