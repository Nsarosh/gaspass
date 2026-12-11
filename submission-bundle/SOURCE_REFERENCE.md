# GasPass — Source Reference

Prepared in Phase 8.5.85, reconciled through Phase 8.5.89 Session 4
(preparation only). No submission, registration, email, upload, push,
hosting, account creation, deployment, or spend was performed. Route:
announcement final Sat 19 Dec 2026 23:59 UTC+8 (21:59 Dhaka),
submission https://forms.gle/MZh3wVj4VYKg8qb36, registration
https://forms.gle/7hU3vY5B9r3NMEKi7, email by 16 Dec 21:59 Dhaka to
`code@pharos.xyz`; guide campaign 7–17 Dec — plan 17 Dec pending
confirmation (see `SUBMISSION_ROUTE_AND_READINESS.md`).

## Source tree this bundle was copied from

- Worktree: `~/workspace/8577-nemotron-audit/worktree`
- Branch: `phase-8577-nemotron-audit`
- Base HEAD at reconcile: `faa42c3` (Phase 8.5.88 simulation +
  receipt verifier) plus Phase 8.5.89 Session 4 integration
  (explainability + evaluator README/quickstart + QA); final submitted
  commit recorded at submission. Foundry counts measured at `f56148a`.
- Bundle documents are byte-for-byte copies of files in that tree (see
  `MANIFEST.md`), except bundle-only README/SOURCE_REFERENCE/MANIFEST.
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

## Git remote — plainly stated

**No git remote exists** for this repo. A Git repo is a required
artifact, so the owner must pick host/public-vs-private and approve any
push (options + exact steps: `SUBMISSION_ROUTE_AND_READINESS.md` §6.1);
no account was created and nothing was pushed. No LICENSE chosen yet
(§6.2); demo/hosted decisions in §6.3–6.4.

## Live deployment and current verified numbers (summary)

Detail and sourcing are in `SUBMISSION_README.md` and
`EVIDENCE_PACK_INDEX.md`.

- Pharos Atlantic testnet, chain ID 688689; singleton + per-policy unit
  paymasters funded and live; streams OFF.
- Historical deployment verification at commit `91998ce`:
  VerifyDeployment 24 passed / 0 failed / 0 warnings.
- Live proof: op2/op3 succeeded with the I1 accounting identity exact
  to the wei (op1 AA95 failure disclosed in `SUBMISSION_README.md`).
- Foundry 1,469 passed / 56 failed / 2 skipped (the 56 are the known
  baseline failures, disclosed, not hidden); SDK 301/301; app 307/307;
  detector 377/377; monitor 38/38; WCAG 2.2 AA.
- Realistic QuotaEngine `check()`: 57,109 gas (2,891 margin under the
  60,000 stipend). Paymaster size 23,520 B (1,056 B EIP-170 margin).
- Elite hardening (Phase 8.5.84): 42 findings, 34 fixed,
  0 CRITICAL / 5 HIGH — see
  `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`.
- Owner decisions stand: MED-1 B-1:1 bound accepted; QuotaEngine
  fully-configured case advisory-only. R-23 remains OPEN and disclosed.
