# GasPass — Submission Bundle

Send-ready documentation bundle for GasPass, reusable gas-sponsorship
infrastructure on the Pharos Atlantic testnet (chain ID 688689), built
on the canonical ERC-4337 EntryPoint v0.7.0.

**Status: route known, binding deadline confirmed, ChallengeSponsor
boundary/control evidence executed and verified, final owner go required.**
Owner confirmed 2026-12-11: final submission Sat 19 Dec 2026 23:59
UTC+8 (21:59 Asia/Dhaka) via https://forms.gle/MZh3wVj4VYKg8qb36;
plan ready Tue 15 Dec, submit Fri 18 Dec with Sat 19 Dec buffer.
Registration/track unconfirmed. See
`SUBMISSION_ROUTE_AND_READINESS.md` and `SUBMISSION_CHECKLIST.md`.
The submission form has not been submitted; organizer reply received 2026-12-12 and 205 PROS organizer funding locked 2026-12-13 (lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), live native proof extended 2026-12-15 (M + F sequences) to 13 sponsored txs, sender delta 0 wei on all 13, cumulative fees 0.001333252 PROS, locked 204.998666748 PROS, budgets 0/0 fail-closed, declines preview-only (F: 18 landed of 20 attempts; two FC10 pre-landing rejects and an FC3 post-verify runner crash disclosed in submission/FINAL_FORM_DRAFT.md §9). The public repo
(https://github.com/Nsarosh/gaspass, `main`, MIT), hosted read-only
demo (https://nsarosh.github.io/gaspass/), demo v13 (2:51/171 s, English voiceover + captions)
and npm `gaspass-sdk` v0.1.31 are live (owner-approved). Current
counts: Foundry 1,954/0/0, SDK 919/919, app 2,002/2,002, detector420/420, intelligence 59/59, monitor 72/72, claims 99/99 (20 claims).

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
7. `SOURCE_REFERENCE.md` — branch `phase-8577-nemotron-audit`,
   Session 10 start HEAD `9d513e1` (= remote `main` at that point,
   superseded by the Session 10 commit), public repo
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
- `audit/` — 9 deliverables: `FINAL_AUDIT_REPORT.md`,
  `SECURITY_REPORT.md`, `BUG_FIX_REPORT.md`, `ARCHITECTURE_REVIEW.md`,
  `TEST_EVIDENCE.md`, `GAS_BENCHMARK_REPORT.md`,
  `PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`,
  `SUBMISSION_READINESS.md`, `CHANGELOG.md`. Note: the Phase 8.5.77
  audit documents record audit-time state; the owner decisions of
  2026-12-11 (MED-1 B-1:1 accepted; QuotaEngine advisory-only) and the
  Phase 8.5.84 hardening supersede those statuses — see
  `SUBMISSION_READINESS.md` and the 8.5.84 report.
- `feature-ui/` — 28 feature/UI/SDK/evaluator docs (incl. evaluator
  FAQ `FAQ.md`, CI guide `CI.md`, native willPay adapter doc, and
  `R23_STREAMS_HARDENING.md`): policy simulation
  (`SIMULATION.md`), receipt reconciliation (`RECONCILE.md`), quota
  explainability (`EXPLAINABILITY.md`), architecture overview,
  quickstart, demo script, feature expansion report,
  QuotaEngine + Authorization specs, SDK readme + integration guide,
  dashboard guides, UI/UX trust overhaul report, UI design system,
  accessibility report (WCAG 2.2 AA), UI test report, frontend
  architecture, component inventory, Phase 1 completion report.
- `submission/` — 11 submission-preparation files (copies of
  `docs/submission/`): form draft, deadline/registration checklist,
  Dec 15 email decision brief + final email draft (both unsent),
  registration/track owner pack, full-stack redeploy plan, live-proof
  plan, submission-day runbook, local rehearsal preview PNG + its
  generator, and index README.
  Preparation only — form not submitted; Track 1 funded 2026-12-13, live native proof in evidence/native-funding-live/.
- `evidence/challenge-sponsor/` — executed Step 2 evidence: RESULTS,
  Step 0 gate, boundary/control receipt/state JSON, reproducible
  read-only/execution/verification scripts (no secrets).
- `deployment/` — byte-identical copies of all five repo-root
  `deployments/` records (singleton `atlantic-testnet.json`,
  scoped-proof, full-stack, R-23 closure units, and
  `native-sponsor.json` — sponsor deployed 2026-12-12, 205 PROS locked 2026-12-13, live proof (13 sponsored txs), locked 204.998666748 PROS) plus `DEPLOYMENT_RECORD_NOTE.md`.
- `screenshots/` — the full current set of 23 dashboard screenshots
  (dark / light / mobile, numbered 01–23), the 6 final review shots
  (`final-live-overview.png`, `final-live-security-center.png`,
  `final-live-proof-verification.png` captured live read-only against
  Atlantic at block 34,403,936 via a local read-only RPC proxy, plus
  DEMO-labelled `final-overview.png`, `final-security-center.png`,
  `final-proof-verification.png`), plus `screenshot-report.json`. Note: the JSON report records the capture
  run for shots 01–21; shots 22–23 (security mobile / light) are from
  the same current UI set and are not entries in that report.

## Current verified numbers

Foundry 1,954 passed / 0 failed / 0 skipped (124 suites, 2026-12-12);
SDK 919/919 (bundler transport live-proven via self-hosted shim (op6), no public bundler);app 2,002/2,002; detector 420/420; intelligence 59/59; monitor 72/72;
WCAG 2.2 AA. npm `gaspass-sdk@0.1.31` published (latest).
Realistic QuotaEngine `check()` 57,109 gas (2,891 margin); paymaster
23,520 B (1,056 B margin) as deployed. Elite hardening: 42 findings,
34 fixed, 0 CRITICAL / 5 HIGH. Deployment live on Pharos Atlantic
(688689): singleton + unit + scoped proof unit + full-stack unit
(grant registered, op5 sponsored UserOp via direct handleOps, I1
wei-exact; five live UserOps op1–op5). GasPassWillPayPolicy deployed
as a parity-only policy ledger; Gap 4 registration-ready native
sponsor undeployed/organizer-gated. R-23 CLOSED on the R-23 closure
unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed
on old units (streams OFF), residual on legacy/unlatched units.
Bundle: 142 files (see MANIFEST.md). Demo v13 (2:51, 171 s) is the
current demo: https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
(direct asset
https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4);
superseded demo v9 and earlier are history, their counts disclosed as
recording-time counts in `docs/DEMO_SCRIPT.md`, never as current.
