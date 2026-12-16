# GasPass — Source Reference

Prepared in Phase 8.5.85, reconciled through Phase 8.5.89 Session 4;
repo/LICENSE wording updated Phase 8.5.91 Session 6; re-synced
Phase 8.5.95 Session 10 (CI + evaluator polish + Session 9 submission
docs; bundle 91 files then, 97 files since Phase 8.5.97;
re-synced Phase 8.5.98; 105 files since the Option A+B live-proof docs sweep, 2026-12-11 evening). No submission, registration, email, upload,
hosting, account creation, deployment, or spend was performed; the
owner-approved push to public `main` is recorded below. Route:
owner-confirmed binding final Sat 19 Dec 2026 23:59 UTC+8 (21:59
Asia/Dhaka), submission https://forms.gle/MZh3wVj4VYKg8qb36,
registration https://forms.gle/7hU3vY5B9r3NMEKi7, email by 16 Dec
21:59 Asia/Dhaka to `code@pharos.xyz`; plan ready 15 Dec, submit
18 Dec with 19 Dec buffer; Track 1 `Custom willPay Policy
Contract` is the settled primary track (organizer-funded,
live-proven); registration details (Discord/Telegram) remain
owner-supplied (see
`SUBMISSION_ROUTE_AND_READINESS.md`).

## Source tree this bundle was copied from

- Public repo: https://github.com/Nsarosh/gaspass (`main`); bundle
  copies last re-synced 2026-12-16 against `main` (21 sponsored
  native transactions: 2 on 2026-12-13 + 6 M + 5 F on
  2026-12-15 + 8 round-3 on 2026-12-16); the final submitted commit is recorded at
  submission, not pre-claimed here.
- Historical origin (labelled history, not the current source):
  worktree `~/workspace/8577-nemotron-audit/worktree`, branch
  `phase-8577-nemotron-audit`, Session 10 start HEAD `9d513e1`;
  Foundry counts then measured at `f56148a` (1,469/56/2) — superseded
  by the current counts below.
- Bundle documents are copies of files in that tree (see
  `MANIFEST.md`), with three honesty classes, not a blanket
  byte-identical claim: (1) current-facing mirrors named in
  `scripts/check_doc_claims.py` MIRROR_PAIRS are identical to
  their sources once Markdown link destinations are normalised
  for the bundle location (e.g. PROJECT_README,
  feature-ui/SDK_README), and `evidence/claims.json`,
  `deployment/native-sponsor.json` and
  `submission/FORM_TRACK1_FROZEN.md` are byte-identical copies;
  (2) bundle-only README/SOURCE_REFERENCE/MANIFEST/ROUTE have no
  single source file; (3) dated audit/feature-ui reports and the
  evidence subset are snapshots of their era — in particular the
  Dec-15 M/F extended-proof dirs and the Dec-16
  `evidence/native-round3/` + `evidence/native-decline-broadcasts/`
  dirs are repo-only and NOT in this bundle (hashes in the form
  paste blocks). If any source changes, re-sync copies and
  regenerate `MANIFEST.md` before sending.

## Main repo / deployment record

- Main repo: `~/workspace/pharos-gaspass` (not modified; read-only
  source of the filled record, historical commit `91998ce`).
- The filled historical record is now on this branch at
  `deployments/atlantic-testnet.json` (`verified: true`, Atlantic
  688689, VerifyDeployment 24/0/0; historical evidence, not current RPC
  health), with a bundle copy in `deployment/atlantic-testnet.json`;
  see `deployment/DEPLOYMENT_RECORD_NOTE.md`.

## Git remote / license — plainly stated

Public GitHub repository (owner-approved 2026-12-11): https://github.com/Nsarosh/gaspass —
public, default branch `main`, MIT license (root `LICENSE`, Copyright
(c) 2026 Noman Siddik Arosh), detected as MIT by GitHub. Clean-clone
gate PASSED 2026-12-11 (Phase 8.5.92 Session 7); initial push of
integration commit `be75f5c` and logged-out verification (fresh
unauthenticated clone, README rendered, offline quickstart exit 0)
completed 2026-12-11 (Phase 8.5.93 Session 8). Third-party components retain their own licenses. Demo/hosted
decisions remain in `SUBMISSION_ROUTE_AND_READINESS.md` §6.3–6.4.
CI workflow (`.github/workflows/ci.yml`, now 7 jobs (6 gating + 1 report-only); Foundry exact-green
gated since Phase 8.5.96) added Session 10; first run 48775449129
(commit `bb916fb`):
SDK/app/detector+monitor passed, Foundry reproduced exact baseline
1,469/56/2 but its step aborted on forge's expected exit 1 under
Actions' `bash -e` before the baseline check ran — fixed with
`set +e` in the follow-up commit (its CI run pending at this writing).

## Live deployment and current verified numbers (summary)

Detail and sourcing are in `SUBMISSION_README.md` and
`EVIDENCE_PACK_INDEX.md`.

- Pharos Atlantic testnet, chain ID 688689; singleton + per-policy unit
  paymasters funded and live; streams OFF on old units, ON only on
  the R-23 closure unit (paymaster
  `0x810E992D7ED36b8F39C9e1896259A7fBe792454b`, latch on).
- Historical deployment verification at commit `91998ce`:
  VerifyDeployment 24 passed / 0 failed / 0 warnings.
- Live proof, native first (Track 1 primary): `GasPassNativeSponsor`
  organizer-funded 205 PROS locked 2026-12-13 (cap 10 gwei); **21
  sponsored native type-`0x53` transactions** (2 on 2026-12-13 +
  6 M-sequence + 5 F-sequence on 2026-12-15 + 8 round-3 on
  2026-12-16; F: 18 landed of 20
  attempts, FC10 pre-landing rejects + FC3 post-verify runner crash
  disclosed), sender delta 0 wei on all 21, cumulative fees
  0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0
  fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Supporting ERC-4337 rail: six
  UserOps op1-op6 (op5 full-stack unit, direct `handleOps`, I1
  wei-exact; op6 via self-hosted loopback bundler, sender spent 0;
  op2/op3 empty-batch, op4 real target call, op1 AA95 disclosed);
  `GasPassWillPayPolicy` deployed `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`
  as a parity-only policy ledger (the funded native sponsor above is
  the live native rail).
- Foundry 1,954 passed / 0 failed / 0 skipped (124 suites); SDK
  1,091/1,091 (58 files, 357 exports; published npm
  `gaspass-sdk@0.1.35` suite 1,030/1,030); app 1,931/1,931 (34 suites); detector 404/404, monitor 76/76; WCAG 2.2 AA (contrast
  recomputation; no screen-reader session). Bundle: 155 files. npm `gaspass-sdk` v0.1.35 latest (published 2026-12-16, published 1,030/1,030 suite, repo 1,091/1,091 (+61 repo-only, not yet published); preflight CLI `npx gaspass-sdk`); demo v15 public (2:05/125 s, English voiceover + captions; royal blue + white UI, 205 PROS locked, sender 0 wei, Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded demo v9 states recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, history only).
- Realistic QuotaEngine `check()`: 57,109 gas (2,891 margin under the
  60,000 stipend). Paymaster size at HEAD 24,281 B (295 B under EIP-170; 23,520 B is the pre-scope-fix build, history).
- Elite hardening (Phase 8.5.84): 42 findings, 34 fixed,
  0 CRITICAL / 5 HIGH — see
  `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`.
- Owner decisions stand: MED-1 B-1:1 bound accepted; QuotaEngine
  fully-configured case advisory-only. R-23 CLOSED on the closure
  unit only; OPEN-but-unarmed on old units, residual on
  legacy/unlatched units, disclosed.
