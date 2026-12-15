# GasPass — Registration / Track Owner-Ready Pack (Gap 1)

Prepared 2026-12-12 (Sergeant 1, branch `gap-s1-registration-willpay`).
**Nothing here has been submitted, registered, or emailed.** This pack
exists so the owner can complete registration/track confirmation in
minutes, with every field either verifiable from the repo or marked
owner-only. It does **not** fabricate a confirmation: registration
status and track choice remain **UNCONFIRMED** until the owner (ideally
with Code Cao) says otherwise in writing.

Companion files: `FINAL_FORM_DRAFT.md` (paste-ready submission draft),
`EMAIL_FINAL_DRAFT_DEC15.md` (final clarification email, unsent),
`EMAIL_DECISION_BRIEF_DEC15.md` (send/not-send analysis),
`DEADLINE_REGISTRATION_CHECKLIST.md` (deadline record),
`SUBMISSION_DAY_RUNBOOK.md` (screenshot + final-go gates).

## 1. Facts that are settled (sourced, do not re-litigate)

| Fact | Value | Source |
|---|---|---|
| Binding final-submission deadline | **Sat 19 Dec 2026, 21:59 Asia/Dhaka** (23:59 UTC+8); plan: ready Tue 15 Dec, submit Fri 18 Dec, 19 Dec buffer | Owner confirmed 2026-12-11 ~19:55 Asia/Dhaka; `DEADLINE_REGISTRATION_CHECKLIST.md` |
| Email-request cutoff | **Wed 16 Dec 2026, 21:59 Asia/Dhaka**, to `code@pharos.xyz` | Announcement (in-repo record) |
| Registration form | https://forms.gle/7hU3vY5B9r3NMEKi7 | Guide §1 + form fetched publicly 2026-12-11 |
| Submission form | https://forms.gle/MZh3wVj4VYKg8qb36 | Guide §1 + form fetched publicly 2026-12-11 |
| Public repo | https://github.com/Nsarosh/gaspass (main, MIT) | Live; README |
| Hosted demo (read-only) | https://nsarosh.github.io/gaspass/ | GitHub Pages, owner-approved 2026-12-11, LIVE-default |
| Demo video | https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (asset `gaspass-demo-v13.mp4`, 2:51/171 s, 7,912,987 bytes, English voiceover + captions; current royal blue + white UI, 205 PROS locked, Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded v9 states recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, npm v0.1.30, predates native funding) | GitHub release demo-v13 |
| Chain | Pharos Atlantic testnet, chain ID 688689 | Guide + live evidence |
| Cohort | cohort_50; A/B/C address pack received and exercised (quotas A 0.02 / B 0.01 / C 0 PROS) | `evidence/challenge-sponsor/` |
| Rewards | 1,500 PROS across top five (500/400/300/200/100 per announcement) | Guide §1 + announcement |

Weekdays verified: 15 Dec 2026 = Tuesday, 16 Dec = Wednesday,
18 Dec = Friday, 19 Dec = Saturday (Asia/Dhaka).

## 2. Registration form field pack (fill exactly; owner-only marked)

Fields as fetched publicly 2026-12-11 (all required, `*` in the form).
**If registration was already submitted, do not submit again** — instead
confirm the values used match this pack, and record them in the
submission log. Duplicate registration is an owner/Code Cao question,
not an agent decision.

| # | Form field | Value to enter | Status |
|---|---|---|---|
| 1 | Email* | `[OWNER-ONLY: the email that will also send the Dec 15 clarification email and receive organizer replies]` | Owner-only; must match the email used for any prior registration |
| 2 | Your Name / Your Team Name* | `[OWNER-ONLY: name/team exactly as it should appear to judges]` | Owner-only |
| 3 | GitHub Profile URL* | `https://github.com/Nsarosh` **if** that is the submitting identity (repo owner of https://github.com/Nsarosh/gaspass); otherwise `[OWNER-ONLY: correct profile URL]` | Verifiable candidate; owner confirms identity |
| 4 | Discord Username* | `[OWNER-ONLY]` | Owner-only |
| 5 | Telegram Username* | `[OWNER-ONLY]` | Owner-only |
| 6 | "Which one do you prefer?"* — Receive address pack from Pharos / Bring your own addresses | **Receive address pack from Pharos** — the cohort_50 A/B/C pack was already received and its quotas exercised for the mandatory boundary evidence; BYO would invalidate that evidence mapping | Evidence-backed recommendation; owner confirms this matches what was actually done |

Notes for the owner at fill time:

- Never enter a private key, seed phrase, or password in any form
  (Google Forms itself warns against passwords). No legitimate field
  in either form needs one.
- Screenshot the filled registration form before submitting it, the
  same gate as the submission form, and keep the confirmation screen.
- If any field label/order differs from the table above at fill time,
  stop and record the live labels first — the fetched text is from
  2026-12-11 and forms can change.

## 3. Track recommendation — evidence mapping (honest mechanism fit)

The submission form's three track options (fetched 2026-12-11) are:
(1) `Custom willPay Policy Contract`,
(2) `Preflight Guard / Monitor (SDK or CLI)`,
(3) `Minimal Gasless App or Agent`.

### Recommendation: Track 1 — `Custom willPay Policy Contract` (funded 2026-12-13; Track 2 recommendation superseded)

GasPass's deployed, proven mechanisms are an ERC-4337 paymaster
system, SDK preflight/monitor tooling, and — since 2026-12-13 — the
organizer-funded `GasPassNativeSponsor` willPay policy contract
(205 PROS locked, live type-0x53 boundary+control proof). Track 1 is
therefore the honest primary label; the Track 2 mapping below is
kept as supporting substance.

| GasPass capability (actual, evidenced) | Track 2 fit | Evidence |
|---|---|---|
| Preflight-guard CLI: predicts accept/reject/limited with exact boundary, shortfall, remediation, exit codes; sends nothing | **Literal fit** — a runnable guard entry point | `sdk/PREFLIGHT_CLI.md`, `sdk/examples/preflight-cli.ts` |
| Offline policy simulation + quota explainability (Decision 0/8/9 parity) | Guard decision logic | `sdk/src/simulate.ts`, `sdk/src/explain.ts`, `sdk/SIMULATION.md`, `sdk/EXPLAINABILITY.md` |
| Wei-exact receipt reconciliation (1-wei tamper -> mismatch) | Monitor/verification | `sdk/src/reconcile.ts`, `sdk/RECONCILE.md`, `./judge-repro.sh` |
| Detector + monitor daemon (read-only, fail-closed UNKNOWN) + browser-local live detector feed | Monitor | `detector/`, app Sponsor Intelligence screen; limits disclosed in `docs/LIMITATIONS.md` |
| ChallengeSponsor boundary kata pack (exact-edge 0 / +1 wei 9 / gas-limit 8 / zero-quota 9) | Guard behaviour proven against the challenge contract | `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| Read-only dashboard with trust model (never HEALTHY unverified) | Monitor surface | https://nsarosh.github.io/gaspass/ |

### Track 1 — `Custom willPay Policy Contract`: PRIMARY (funded 2026-12-13)

What is true today, stated plainly:

- `GasPassWillPayPolicy` is deployed on Atlantic at
  `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` as an **own-funded,
  self-administered policy ledger** (Decision 0/8/9 parity, 6/6
  boundary checks, consume/settle reserve-kept-on-revert). It holds no
  funds, pays no gas, and its `checkPayment(address,address,bytes4,
  uint256,uint256)` ABI differs from ChallengeSponsor's
  `checkPayment(PaymentContext)`.
- Gap 4 (this branch) adds `GasPassNativeSponsor`: an additive,
  **deployed, organizer-funded 205 PROS 2026-12-13, live proof executed** `ISponsor.willPay(
  PaymentContext) returns (bool)` adapter (selector `0x1e0cf379`)
  with the ChallengeSponsor-shaped `checkPayment` preview,
  per-sender-only writes, replay protection, caps/allowlist/freeze,
  and Foundry tests (`contracts/native/ISponsor.sol`,
  `contracts/native/GasPassNativeSponsor.sol`,
  `docs/NATIVE_WILLPAY_ADAPTER.md`). It is live: organizer review
  passed (funding review, not an external audit), 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), cap
  10 gwei), boundary `run(0)` [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0 + control `run(1)`
  [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1, sender delta 0 both (locked then 204.999772581 PROS
  wei-exact on 2026-12-13), extended 2026-12-15 to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored
  cumulative (2 + 6 M + 5 F + 8 round-3; sender delta 0 wei on all 21,
  cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS
  wei-exact,
  budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)). The `willPay` ABI provenance is
  repo research + evidenced PaymentContext tuple, not a primary
  Pharos source in this repo — keep that disclosure verbatim.
- Track 1 is the honest primary label. Conditions: final proof-pack
  form before Dec 19 23:59 UTC+8; vault active until judging ends;
  remainder returns to Event Treasury `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.

### Track 3 — `Minimal Gasless App or Agent`: weakest fit, do not choose

GasPass is infrastructure (contracts + SDK + dashboard), not a minimal
gasless app, and it has no agent-specific product surface claimed as
such (scoped authorization exists as contract enforcement; no
agent-scoped product claim is made in the form draft). Choosing
Track 3 would undersell the work and misdescribe it. The example DApp
and templates are supporting material, not the entry.

### Decision rule

1. Owner accepts Track 1 (funded, primary), **or**
2. Dec 15 email reply from Code Cao directs another track — follow the
   written direction and record it, **or**
3. (Historical fallback, superseded by 2026-12-13 funding:) no reply by 16 Dec evening would have meant Track 2 on the existing
   plan (ready 15 Dec, submit 18 Dec). Do not let the email become a
   reason to miss the deadline.

## 4. Exact owner action list (in order)

1. **Registration status (before Dec 15):** state whether the
   registration form was already submitted; if yes, provide the exact
   email / name-team / GitHub URL / Discord / Telegram / pack-vs-BYO
   values used. If no, approve registering with the §2 pack.
2. **Identity fields:** fill every `[OWNER-ONLY]` value in §2 (and
   `FINAL_FORM_DRAFT.md` §13) — email, name/team, GitHub identity
   confirmation, Discord, Telegram.
3. **Track:** accept Track 1 (funded) or direct otherwise
   (knowing Track 1's honest-labelling constraint in §3).
4. **Dec 15 email:** approve or decline sending
   `EMAIL_FINAL_DRAFT_DEC15.md` to `code@pharos.xyz` (cutoff
   16 Dec 21:59 Asia/Dhaka). Silence is not approval; if unreachable
   on Dec 15, the email is not sent and the conservative plan stands.
5. **Native willPay registration (optional, organizer-gated):** only
   if pursuing Track 1 credibility beyond registration-ready — approve
   asking Code Cao the registration/funding questions in the email
   draft §4, and separately approve any deployment/registration/
   funding transaction before it happens. No such approval is assumed
   by this pack.
6. **Submission day (18 Dec plan):** review the live-form screenshot,
   give explicit final go, then record the confirmation. Deadline
   19 Dec 21:59 Asia/Dhaka is buffer, not the plan.

## 5. What is prepared vs blocked

| Item | State |
|---|---|
| Registration field pack | **Prepared** (§2); owner-only fields marked |
| Track recommendation + evidence mapping | **Prepared** (§3); owner/Code Cao confirmation blocked |
| Dec 15 clarification email final draft | **Prepared, unsent** (`EMAIL_FINAL_DRAFT_DEC15.md`) |
| Submission form draft + rehearsal preview | **Prepared** (`FINAL_FORM_DRAFT.md`, `SUBMISSION_PREVIEW.png`); live-form fields beyond tracks still to-confirm at fill time |
| Registration confirmation | **Blocked** — owner/Code Cao only; not fabricated |
| Track confirmation | **Blocked** — owner/Code Cao only |
| Live native willPay sponsorship | **Blocked** — organizer-gated registration/funding; adapter is registration-ready only |
