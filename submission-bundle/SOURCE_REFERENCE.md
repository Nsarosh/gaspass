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
18 Dec with 19 Dec buffer; registration/track unconfirmed (see
`SUBMISSION_ROUTE_AND_READINESS.md`).

## Source tree this bundle was copied from

- Worktree: `~/workspace/8577-nemotron-audit/worktree`
- Branch: `phase-8577-nemotron-audit`
- HEAD at Session 10 start: `9d513e1` (= remote `main`; Phase 8.5.93
  Session 8 URL integration), superseded by the Phase 8.5.95 Session 10
  commit (CI + evaluator polish + submission docs + this bundle
  re-sync); final submitted commit recorded at submission. Foundry
  counts measured at `f56148a`, re-verified Session 10 by Sergeant 1
  (full forge test 1,469/56/2, exit 1 expected).
- Bundle documents are copies of files in that tree (see
  `MANIFEST.md`), byte-identical except bundle-only
  README/SOURCE_REFERENCE/MANIFEST/ROUTE and link-adjusted mirrors
  (e.g. PROJECT_README, feature-ui/SDK_README).
  If any source changes, re-sync copies and regenerate `MANIFEST.md`
  before sending.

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
- Live proof: five UserOps op1-op5 (op5 full-stack unit, direct
  `handleOps`, I1 wei-exact); op2/op3 succeeded empty-batch and op4 proved a real
  target call (ReferenceApp `run(1)`, unit paymaster, direct
  `handleOps`, tx `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`)
  with the I1 identity exact to the wei (op1 AA95 disclosed);
  `GasPassWillPayPolicy` deployed `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`
  as a parity-only policy ledger, no live-native sponsorship claimed.
- Foundry 1,954 passed / 0 failed / 0 skipped (124 suites); SDK
  884/884; app 1,958/1,958 (33 suites); detector 420/420,  intelligence 59/59, monitor 72/72; WCAG 2.2 AA (contrast
  recomputation; no screen-reader session). Bundle: 142 files. npm `gaspass-sdk` v0.1.31 latest (registry-verified, clean-install smoke; preflight CLI `npx gaspass-sdk`); demo v13 public (2:51/171 s, English voiceover + captions; royal blue + white UI, 205 PROS locked, sender 0 wei, Verify-All 17 PASS / 0 FAIL / 1 N/A; superseded demo v9 states recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, history only).
- Realistic QuotaEngine `check()`: 57,109 gas (2,891 margin under the
  60,000 stipend). Paymaster size at HEAD 24,281 B (295 B under EIP-170; 23,520 B is the pre-scope-fix build, history).
- Elite hardening (Phase 8.5.84): 42 findings, 34 fixed,
  0 CRITICAL / 5 HIGH — see
  `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`.
- Owner decisions stand: MED-1 B-1:1 bound accepted; QuotaEngine
  fully-configured case advisory-only. R-23 CLOSED on the closure
  unit only; OPEN-but-unarmed on old units, residual on
  legacy/unlatched units, disclosed.
