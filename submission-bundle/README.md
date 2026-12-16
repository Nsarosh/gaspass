# GasPass — Submission Bundle

Send-ready documentation bundle for GasPass, native-first
gas-sponsorship infrastructure on the Pharos Atlantic testnet
(chain ID 688689). Track 1 `Custom willPay Policy Contract`
(`GasPassNativeSponsor`, organizer-funded 205 PROS locked, 21
sponsored native type-`0x53` transactions (2 on 2026-12-13 +
6 M + 5 F on 2026-12-15 + 8 round-3 on 2026-12-16), sender
delta 0 wei on all 21) is the primary, live-proven rail; the ERC-4337 paymaster
system on the canonical EntryPoint v0.7.0 is the supporting,
portable rail.

**Status: route known, binding deadline confirmed, ChallengeSponsor
boundary/control evidence executed and verified, final owner go required.**
Owner confirmed 2026-12-11: final submission Sat 19 Dec 2026 23:59
UTC+8 (21:59 Asia/Dhaka) via https://forms.gle/MZh3wVj4VYKg8qb36;
plan ready Tue 15 Dec, submit Fri 18 Dec with Sat 19 Dec buffer.
Track 1 is the settled primary track; registration details
(Discord/Telegram) are still owner-supplied and the final form
needs the owner's explicit go + screenshot. See
`SUBMISSION_ROUTE_AND_READINESS.md` and `SUBMISSION_CHECKLIST.md`.
The submission form has not been submitted; organizer reply received 2026-12-12 and 205 PROS organizer funding locked 2026-12-13 (lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), live native proof extended 2026-12-15 (M + F sequences) to 13, then 2026-12-16 round-3 to 21 sponsored txs, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7) (F: 18 landed of 20 attempts; two FC10 pre-landing rejects and an FC3 post-verify runner crash disclosed in submission/FINAL_FORM_DRAFT.md §9). The public repo
(https://github.com/Nsarosh/gaspass, `main`, MIT), hosted read-only
demo (https://nsarosh.github.io/gaspass/), demo v13 (2:51/171 s, English voiceover + captions)
and npm `gaspass-sdk` v0.1.35 are live (owner-approved). Current
counts: Foundry 1,954/0/0, SDK 1,091/1,091 (58 files, 357 exports; published npm `gaspass-sdk@0.1.35` suite 1,030/1,030), app 1,931/1,931, detector 404/404, monitor 76/76, claims 99/99 (20 claims).

## Start here

1. `SUBMISSION_PROOF.md` — claim → evidence map (start here for verification).
2. `FINAL_SUBMISSION_SUMMARY.md` — one-page final summary.
3. `SUBMISSION_README.md` — submission summary: what GasPass is, live
   deployment addresses, live proof, features, audit outcome, honest
   limitations, remaining steps.
4. `EVIDENCE_PACK_INDEX.md` — where every claim in the summary is
   sourced.
5. `SUBMISSION_CHECKLIST.md` — bundle mapped to likely submission
   formats, with ready / needs-user / needs-confirmation status.
6. `SUBMISSION_ROUTE_AND_READINESS.md` — deadlines/forms/artifacts/
   judging/ChallengeSponsor + repo/LICENSE/demo/hosted prep.
7. `SOURCE_REFERENCE.md` — bundle copies re-synced 2026-12-16
   against `main` (final submitted commit recorded at submission),
   public repo
   https://github.com/Nsarosh/gaspass (MIT, clean-clone gate PASSED
   Session 7, initial push + logged-out verification Session 8).
8. `MANIFEST.md` — every bundle file with size and SHA-256 hash.

## Contents

- Top level: this README, `SUBMISSION_PROOF.md`, `SUBMISSION_ROUTE_AND_READINESS.md`,
  `FINAL_SUBMISSION_SUMMARY.md`,
  `SUBMISSION_README.md`,
  `EVIDENCE_PACK_INDEX.md`, `SUBMISSION_CHECKLIST.md`,
  `SOURCE_REFERENCE.md`, `PROJECT_README.md` (copy of the repo README),
  `MANIFEST.md`.
- `audit/` — 11 deliverables: `FINAL_AUDIT_REPORT.md`,
  `SECURITY_REPORT.md`, `BUG_FIX_REPORT.md`, `ARCHITECTURE_REVIEW.md`,
  `TEST_EVIDENCE.md`, `GAS_BENCHMARK_REPORT.md`,
  `PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`,
  `SUBMISSION_READINESS.md`, `CHANGELOG.md`,
  `ROUND4_CONTRACTS_SECURITY.md`, `STATIC_ANALYSIS_REPORT.md`. Note: the Phase 8.5.77
  audit documents record audit-time state; the owner decisions of
  2026-12-11 (MED-1 B-1:1 accepted; QuotaEngine advisory-only) and the
  Phase 8.5.84 hardening supersede those statuses — see
  `SUBMISSION_READINESS.md` and the 8.5.84 report.
- `feature-ui/` — 31 feature/UI/SDK/evaluator docs (incl. evaluator
  FAQ `FAQ.md`, CI guide `CI.md`, native willPay adapter doc, and
  `R23_STREAMS_HARDENING.md`): policy simulation
  (`SIMULATION.md`), receipt reconciliation (`RECONCILE.md`), quota
  explainability (`EXPLAINABILITY.md`), architecture overview,
  quickstart, demo script, feature expansion report,
  QuotaEngine + Authorization specs, SDK readme + integration guide,
  dashboard guides, UI/UX trust overhaul report, UI design system,
  accessibility report (WCAG 2.2 AA), UI test report, frontend
  architecture, component inventory, Phase 1 completion report.
- `submission/` — 12 submission-preparation files (copies of
  `docs/submission/`): form paste source (`FORM_TRACK1_FROZEN.md`), form draft, deadline/registration checklist,
  Dec 15 email decision brief + final email draft (both unsent),
  registration/track owner pack, full-stack redeploy plan, live-proof
  plan, submission-day runbook, local rehearsal preview PNG + its
  generator, and index README.
  Preparation only — form not submitted; Track 1 funded 2026-12-13, live native proof in evidence/native-funding-live/.
- `evidence/` — 48 files: `challenge-sponsor/` executed Step 2
  evidence (RESULTS, Step 0 gate, boundary/control receipt/state
  JSON, reproducible read-only/execution/verification scripts, no
  secrets), `claims.json`, and RESULT records for native
  funding/sponsor, bundler-live (op6), quota-redeploy, R-23 closure,
  full-stack redeploy, live-target-call, scoped-authorization and
  native-willpay-adapter, plus the Dec-15 M/F extended-proof
  evidence dirs (`evidence/native-proof-extended/`,
  `evidence/native-proof-extended-f/`) and the Dec-16 round-3 /
  decline evidence dirs (`evidence/native-round3/`,
  `evidence/native-decline-broadcasts/`), copied byte-identical
  from the repo `evidence/` tree; their hashes are also in
  `submission/FINAL_FORM_DRAFT.md` §9 and
  `submission/FORM_TRACK1_FROZEN.md`.
- `deployment/` — byte-identical copies of all six repo-root
  `deployments/` records (singleton `atlantic-testnet.json`,
  scoped-proof, full-stack, R-23 closure, quota units, and
  `native-sponsor.json` — sponsor deployed 2026-12-12, 205 PROS locked 2026-12-13, live proof (21 sponsored txs), locked 204.997850804 PROS) plus `DEPLOYMENT_RECORD_NOTE.md`.
- `screenshots/` — 35 PNGs: the 23 dashboard screenshots
  (dark / light / mobile, numbered 01–23), the 6 final review shots,
  5 Frost Blue live PNGs and `playground-full.png`, plus
  `screenshot-report.json` (36 files). The final review shots are
  `final-live-overview.png`, `final-live-security-center.png`,
  `final-live-proof-verification.png` (captured live read-only against
  Atlantic at block 34,403,936 via a local read-only RPC proxy, plus
  DEMO-labelled `final-overview.png`, `final-security-center.png`,
  `final-proof-verification.png`). Note: the JSON report records the capture
  run for shots 01–21; shots 22–23 (security mobile / light) are from
  the same current UI set and are not entries in that report.

## Current verified numbers

Foundry 1,954 passed / 0 failed / 0 skipped (124 suites);
SDK 1,091/1,091 (58 files, 357 exports; published npm
`gaspass-sdk@0.1.35` suite 1,030/1,030; bundler transport
live-proven via self-hosted shim (op6), no public bundler);
app 1,931/1,931; detector 404/404; monitor 76/76;
WCAG 2.2 AA contrast recomputation (no screen-reader session; not a full conformance claim). npm `gaspass-sdk@0.1.35` published (latest).
Realistic QuotaEngine `check()` 57,109 gas (2,891 margin); paymaster
24,281 B at HEAD (295 B margin; 23,520 B is the pre-scope-fix
historical build). Elite hardening: 42 findings,
34 fixed, 0 CRITICAL / 5 HIGH. Deployment live on Pharos Atlantic
(688689): six topologies (singleton, per-policy unit, scoped proof
unit, full-stack unit, R-23 closure unit, quota unit); six live
UserOps op1–op6 (op5 full-stack via direct handleOps, I1 wei-exact;
op6 via self-hosted loopback bundler, sender spent 0).
GasPassWillPayPolicy deployed as a parity-only policy ledger;
`GasPassNativeSponsor` deployed 2026-12-12, organizer-funded
205 PROS locked 2026-12-13, 21 sponsored native transactions,
sender delta 0 wei on all 21, locked 204.997850804 PROS,
budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). R-23 CLOSED on the R-23 closure
unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed
on old units (streams OFF), residual on legacy/unlatched units.
Bundle: 155 files (see MANIFEST.md). Demo v13 (2:51, 171 s) is the
current demo: https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
(direct asset
https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4);
superseded demo v9 and earlier are history, their counts disclosed as
recording-time counts in `docs/DEMO_SCRIPT.md`, never as current.
