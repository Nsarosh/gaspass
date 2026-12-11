# GasPass — Source Reference

Prepared in Phase 8.5.85 (submission packaging redo, preparation only).
No submission, upload, push, account creation, deployment, or spend was
performed. Nothing in this bundle invents a competition link, deadline,
eligibility rule, or submission route — all of those remain UNVERIFIED
(see `SUBMISSION_CHECKLIST.md`).

## Source tree this bundle was copied from

- Worktree: `~/workspace/8577-nemotron-audit/worktree`
- Branch: `phase-8577-nemotron-audit`
- HEAD at packaging: `f56148a` (Phase 8.5.84 elite hardening audit report;
  on top of UI/UX trust overhaul `c5ca41e` and hardening commits
  `c8b9704` / `cd00f80` / `a44ea66`)
- Bundle documents and screenshots are byte-for-byte copies of files in
  that tree (see `MANIFEST.md` for sizes and SHA-256 hashes). The
  coordinator's packaging commit will advance HEAD beyond `f56148a`;
  that does not change the copied content. If a source file is edited
  after packaging — notably `SUBMISSION_README.md`,
  `EVIDENCE_PACK_INDEX.md`, and `SUBMISSION_READINESS.md` — the
  coordinator must re-sync the bundle copies and regenerate
  `MANIFEST.md` before sending.

## Main repo / deployment record

- Main repo: `~/workspace/pharos-gaspass`, HEAD `91998ce` at packaging
  time (not modified by this packaging).
- The filled, verified deployment record lives in the main repo:
  `deployments/atlantic-testnet.json` (`verified: true`, commit
  `91998ce…`). A copy is in `deployment/atlantic-testnet.json` in this
  bundle; see `deployment/DEPLOYMENT_RECORD_NOTE.md`.
- The worktree copy of `deployments/atlantic-testnet.json` is the
  unfilled template (`verified: false`, addresses null) and is **not**
  the deployment record; it is deliberately not what was copied here.

## Git remote — plainly stated

**No git remote exists** for this repo (`git remote -v` returns nothing
in the worktree). History is local only. If the confirmed submission
route requires a repository link, the owner must host/provide a remote
first and approve any push; no account was created and nothing was
pushed during packaging. Until then, this bundle (docs + screenshots +
deployment record) is the sendable artifact, and the source itself
would need to be shared by whatever route the owner chooses (hosted
remote, archive upload, etc.) once the route is known.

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
  baseline failures, disclosed, not hidden); SDK 185/185; app 288/288;
  detector 377/377; monitor 38/38; WCAG 2.2 AA.
- Realistic QuotaEngine `check()`: 57,109 gas (2,891 margin under the
  60,000 stipend). Paymaster size 23,520 B (1,056 B EIP-170 margin).
- Elite hardening (Phase 8.5.84): 42 findings, 34 fixed,
  0 CRITICAL / 5 HIGH — see
  `audit/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`.
- Owner decisions stand: MED-1 B-1:1 bound accepted; QuotaEngine
  fully-configured case advisory-only. R-23 remains OPEN and disclosed.
