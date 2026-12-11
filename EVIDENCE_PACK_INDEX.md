# GasPass — Evidence Pack Index

Index of the evidence behind `SUBMISSION_README.md`. Paths are relative to
the worktree root (`~/workspace/8577-nemotron-audit/worktree`, branch
`phase-8577-nemotron-audit`) unless marked **external**. External paths are
working records on the operator's machine, not part of the submission
tree; they are listed so every claim can be traced to its source.

## Submission materials (worktree root)

| File | Contents |
|---|---|
| `SUBMISSION_README.md` | Submission summary: deployment, live proof, features, audit outcome, limitations, remaining steps |
| `EVIDENCE_PACK_INDEX.md` | This index |
| `SUBMISSION_READINESS.md` | Blocker table (B1–B5), disclosed gaps, acceptance scoring, ship-gate re-evaluation (§6) |

## Audit deliverables (worktree root, Phase 8.5.77 Nemotron audit)

| File | Contents |
|---|---|
| `FINAL_AUDIT_REPORT.md` | Audit-time verdict (NOT READY), findings table incl. MED-1 DISPUTED and the QuotaEngine deadlock as recorded at audit time |
| `SECURITY_REPORT.md` | Security findings (QE/SA/UI), R-23, live deployment posture, 23,520 B size correction |
| `BUG_FIX_REPORT.md` | QE-1/QE-5/QE-14/QE-16/SA-5 fixes and the 24 UI fixes (K1–K4, N1–N20) |
| `ARCHITECTURE_REVIEW.md` | Architecture assessment, detector/Alchemy constraints |
| `TEST_EVIDENCE.md` | Foundry baseline reproduction (1,430/56/2), settled tree (1,437/56/2), node battery, live `eth_getCode` size measurement |
| `GAS_BENCHMARK_REPORT.md` | Gas benchmarks, stipend measurements (107,767 / 244,067 / 59,234), contract sizes |
| `CHANGELOG.md` | Phase changelog incl. size correction and owner-decision entries |

Note on superseded figures inside the audit deliverables: they record the
audit-time state (MED-1 DISPUTED, deadlock open, fixes uncommitted). The
owner decisions of 2026-12-11 (MED-1 B-1:1 bound accepted; QuotaEngine
advisory-only) and the 8.5.80 commits supersede those statuses for
submission — see `SUBMISSION_READINESS.md` §1 and §6. The documents are
preserved as history, not rewritten.

## Feature expansion (Phase 1, worktree root)

| File | Contents |
|---|---|
| `PHASE_1_COMPLETION_REPORT.md` | 5 features, quota-proof/adversarial 16/16, sizes, paymaster 0-byte change |
| `FEATURE_EXPANSION_REPORT.md` | QuotaEngine, ScopedAuthorization, SDK/templates/example DApp, dashboard, proof suite detail |
| `sdk/README.md` | Integration SDK documentation |
| `sdk/INTEGRATION_GUIDE.md` | One-time activation / reusable integration guide |
| `sdk/templates/` | 3 copy-pasteable templates (sponsor activation, user sponsored call, policy config) |
| `sdk/examples/gasless-dapp/` | Example DApp (activate once, repeated gasless calls) |
| `detector/` | Read-only detector + monitor service + Python test suites |
| `reports/` | Quota-proof, adversarial, and gas-benchmark reports from the expansion |

## UI / UX (worktree)

| Path | Contents |
|---|---|
| `UI_DESIGN_SYSTEM.md` | Design system, light + dark themes |
| `ACCESSIBILITY_REPORT.md` | WCAG 2.2 AA assessment (contrast recomputation; no screen-reader session) |
| `UI_TEST_REPORT.md` | UI test report (historical counts; current app battery is 235/235) |
| `DASHBOARD_GUIDE.md`, `app/DASHBOARD_GUIDE.md` | Dashboard guide incl. live UserOps and verification figures |
| `FRONTEND_ARCHITECTURE.md`, `COMPONENT_INVENTORY.md` | Frontend structure and component inventory |
| `app/README.md` | App overview |
| `app/docs/screenshots/` | 12 screenshots (dark/light/mobile) + `screenshot-report.json` |
| `app/src/data/liveEvidence.ts` | Live deployment addresses and op1–op3 evidence (source of truth for live figures; I1 computed, not hardcoded) |
| `app/src/data/proofEvidence.ts` | VerifyDeployment 24/0/0, B2 P3/P4, D1–D10, sizes, deployment table |

## Deployment and operations

| Path | Location | Contents |
|---|---|---|
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | worktree | Deployment runbook incl. the AA95 `forge -g 250` fix |
| `docs/BUNDLER.md` | worktree | Bundler notes (no public bundler locally) |
| `deployments/atlantic-testnet.json` | worktree | **Unfilled template** (`verified: false`, addresses null) — NOT the deployment record |
| `~/workspace/pharos-gaspass/deployments/atlantic-testnet.json` | **external** (main repo, commit `91998ce`) | **Filled deployment record** (`verified: true`): singleton addresses, 5 ether deposit, streams disabled |
| `~/workspace/8547-deploy-ready/s1-runbook-rehearsal/Deployment_Runbook.md` | **external** | Rehearsal copy of the runbook (also updated with `forge -g 250`) |

## Live proof and phase records (external)

| Path | Contents |
|---|---|
| `~/workspace/8576-live-proof/Phase_8_5_76_Live_Proof.md` | Live-proof dossier (op1 AA95, op2/op3 success, I1, residues) |
| `~/workspace/8576-live-proof/s1/results.json` | Full tx hashes, blocks, receipts, event decodes |
| `~/workspace/8576-live-proof/s3/monitor-report-public.json` | Monitor snapshot (pinned block 34,357,252) |
| `~/workspace/8577-nemotron-audit/s1/logs/full_suite.log` | Pre-fix Foundry baseline log (1,430/56/2) |
| `~/workspace/8577-nemotron-audit/s3/logs/forge_full_suite_settled.log` | Settled-tree Foundry log (1,437/56/2) |
| `~/workspace/8544-dev/GasPass_Progress_Checklist.md` | Master progress checklist (phase history, NEXT chain) |
| `PHASE_8_5_*.md` (worktree root) | Per-phase reports (8.5.1–8.5.80 lineage) |

## Consistency re-run (2026-12-11, Phase 8.5.81 S3; 8.5.80 figures
noted where superseded)

- SDK `npm test` (vitest): **156/156** (13 files), exit 0;
  `typecheck` exit 0; `typecheck:examples` exit 0 (30 → 0 errors).
- Detector Python: **377/377** (`detector/tests`), monitor **38/38**
  (`detector/monitor/tests`); adversarial 80/85, 5 expected-fail
  findings remaining (documented in
  `detector/tests_adversarial/README.md`).
- Coordinator final integration (8.5.81): MED-1 hardening and
  QuotaEngine deadlock-fix candidates evaluated and rejected as
  unsafe/topology-changing; baselines stand (B-1:1 accepted;
  QuotaEngine advisory-only). Realistic `check()` margin widened
  766 → 2,913 gas. R-23 remains OPEN.

- Foundry `forge test`: **1,443 passed / 56 failed / 2 skipped (1,501)**,
  103 suites; failing-name set identical to baseline (56/56).
- SDK `npm test` (vitest): **156/156** at 8.5.81.
- App tests: **235/235** (19 + 7 + 49 + 84 + 76), typecheck exit 0,
  build exit 0, WCAG 2.2 AA PASS; 21 fresh screenshots.
- `forge build --sizes`: paymaster 23,520 B (margin 1,056 B) — compiled
  size, agreeing with the live `eth_getCode` measurement in
  `TEST_EVIDENCE.md` §4.
