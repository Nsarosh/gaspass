# GasPass — Evidence Pack Index

Index of the evidence behind `SUBMISSION_README.md`, current at
**2026-12-16 (native proof extended M + F (2026-12-15) and round-3 (2026-12-16) to 21 sponsored transactions, 8 decline broadcasts landed 2026-12-16 Decisions 9/6/8/3/2/1/4/7 with all 8 decisions broadcast, sender delta 0 wei on all 21, locked 204.997850804 PROS; counts and npm synced 2026-12-16 — SDK repo 1,091/1,091, published npm v0.1.36 suite 1,091/1,091; demo v15 predates the Dec-15 extension; op6 live self-hosted bundler transport and the QuotaEngine maximal quota unit landed 2026-12-13; full-stack redeploy steps 1–19 incl. grant + op5, R-23 closure unit, Option A+B live proof + scoped proof unit included)**; final submitted commit recorded at
submission. Paths are relative to the repository root
(https://github.com/Nsarosh/gaspass, `main`) unless marked
**external**. Deployment /
live-proof records are **historical evidence** (Atlantic, chain 688689,
commit `91998ce`, VerifyDeployment 24/0/0), not current RPC health.
Nemotron/agent audits are labelled as such — no independent external
audit is claimed. External paths are
working records on the operator's machine, not part of the submission
tree; they are listed so every claim can be traced to its source.

One-page claim → evidence → re-check map: `docs/EVIDENCE_MAP.md`.

## Submission materials (worktree root)

| File | Contents |
|---|---|
| `README.md` | Judge-first repo entry point: problem, solution, sponsorship/fund protection, ChallengeSponsor boundary evidence, receipt verification, quickstart, deployment, tests, limitations |
| `docs/ARCHITECTURE_OVERVIEW.md`, `docs/QUICKSTART.md`, `docs/DEMO_SCRIPT.md` | Current architecture diagram/overview, offline runnable quickstart with exact output, <3-minute demo script |
| `sdk/SIMULATION.md`, `sdk/RECONCILE.md`, `sdk/EXPLAINABILITY.md` | Policy simulation, receipt reconciliation, quota explainability APIs, parity/adversarial evidence, honest limits |
| `SUBMISSION_README.md` | Submission summary: deployment, live proof, features, audit outcome, limitations, remaining steps |
| `EVIDENCE_PACK_INDEX.md` | This index |
| `docs/archive/SUBMISSION_READINESS.md` | Blocker table (B1–B5), disclosed gaps, acceptance scoring, ship-gate re-evaluation (§6, historical), final A-Z state (§8, historical), current HEAD state (§9) |
| `docs/archive/SUBMISSION_ROUTE_AND_READINESS.md` | Route/deadlines (owner-confirmed binding 19 Dec 2026, 21:59 Asia/Dhaka; ready 15 Dec, submit 18 Dec), forms, artifacts, judging, ChallengeSponsor Step 2, repo/LICENSE/demo/hosted options + owner decisions |
| `SUBMISSION_CHECKLIST.md` / `FINAL_SUBMISSION_SUMMARY.md` | Checklist with ready/needs-user status; one-page final summary |
| `evidence/challenge-sponsor/` | ChallengeSponsor requirements map, exact tx plan, Step 0 gate, executed boundary/control RESULTS + receipt/state JSON + reproducible scripts, email assessment/draft (that draft not sent; organizer reply received 2026-12-12 confirming cohort_50 active, sponsor deployed, address + 210–220 PROS funding-request email sent 2026-12-12 22:42 Asia/Dhaka, organizer-funded 205 PROS 2026-12-13, live native proof executed 2026-12-13 (locked then 204.999772581 PROS wei-exact) and extended 2026-12-15 (M + F) to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored cumulative (sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); F hashes in `docs/submission/FORM_TRACK1_FROZEN.md` amendment); `docs/BOUNDARY_PROOF.md` §3) |
| `reports/DAILY_PROGRESS.md` | Sessions 1–4 daily progress |
| `docs/PHAROS_COMPATIBILITY.md` | Compatibility research, corrected 8.5.87: ChallengeSponsor requirement is real (see its correction banner) |
| `docs/EVALUATOR_CHECKLIST.md` | Criterion-by-criterion evidence map + 5-minute judge path (Phase 8.5.97) |
| `docs/LIMITATIONS.md` | One-page limitations: impact / mitigation / why the submitted configuration stands (incl. R-23 closed-scoped, QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`), native adapter deployed parity-only, op4 target call direct-`handleOps` historical label, op6 live self-hosted bundler, no public bundler) |
| `docs/FAQ.md` | Evaluator FAQ (demo v15 release, counts, limitations, deadline status) |
| `docs/INCIDENT_FREEZE_RUNBOOK.md` + `docs/INVARIANT_CATALOGUE.md` + `scripts/check-invariant-catalogue.mjs` | Operator incident/freeze procedure (per-rail brake scope and roles from contract source, in-flight behaviour, guardian = none / no live fire drill stated) and plain-English catalogue of every `invariant_*` property test, drift-gated offline against `tests/invariants/` |
| `evidence/claims.json` + `scripts/verify-claims.mjs` | Prediction→receipt→wei reframing of existing kata/op evidence (20 claims, offline verifier, honest native boundary) |
| `evidence/forge-summary-2026-12-15.md` | Dated summary of a full local `forge test` run (2026-12-15, commit `4ebb7ff`, forge v1.10.1): 1,954 passed / 0 failed / 0 skipped, 124 suites, exit 0, with the exact rerun command and the grep-vs-runner count reconciliation (`docs/CI.md`); committed because the CI `forge-test-log` artifact is retained only 7 days — summary only, the full log is regenerated by rerunning `forge test`, not stored in the repo |
| `evidence/native-proof-extended/` | Extended native proof 2026-12-15 M sequence: 18/18 landed (12 owner config + 6 sponsored); the later F sequence added 5 sponsored (20 attempts, 18 landed, FC10 pre-landing rejects + FC3 post-verify crash disclosed in `docs/submission/FORM_TRACK1_FROZEN.md` amendment) and round-3 on 2026-12-16 added 8 sponsored (`evidence/native-round3/RESULT.md`) — 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3), sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0 fail-closed; RESULT.md + results.json + verification.json + keyless verify-receipts.mjs |
| `evidence/native-proof-extended-f/` | Extended native proof 2026-12-15 F sequence: 20 attempts, 18 landed (13 owner config + 5 sponsored); two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain, no nonce consumed) and a runner crash in post-verify after FC3 had landed (verdict recovered read-only, step not retried) — 21 sponsored cumulative with the Dec-13 pair + M sequence + 8 round-3 on 2026-12-16 (2 + 6 M + 5 F + 8 round-3), sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); RESULT.md + results.json |
| `evidence/native-decline-broadcasts/` | Decline broadcasts 2026-12-16: 8/8 landed (Decisions 9 InsufficientBudget, 6 InvalidRequest, 8 GasLimitTooHigh, 3 SelectorCapExceeded, 2 TargetNotAllowed, 1 Frozen, 4 PerTxCapExceeded, 7 NonceAlreadyConsumed; type 0x53, status 0, sender paid 0.000357495 PROS total, locked delta 0 on all eight, locked 204.997850804 PROS, budgets 0/0) + 6 owner config set/restore landed (0.000228423000228423 PROS, restore verified frozen false/allowlist off/selector cap cleared); declines are not sponsored; sponsored total is 21 with round-3 (D4/D7 in `evidence/native-round3/RESULT.md`); extended 38 attempts / 36 landed historical line separate; RESULT.md + results.json |
| `evidence/native-funding-live/` | Organizer funding + Dec-13 live native pair record (2026-12-13): 205 PROS lock, boundary A `run(0)` status 0 + control B `run(1)` status 1, sender delta 0 wei both — RESULT.md + results.json + verification.json + keyless verify-receipts.mjs; the Dec-13 sender deltas are a counts-manifest source of truth |
| `evidence/native-sponsor-live/` | Live native (type 0x53) boundary + control proof record (2026-12-13), the pair later extended by M/F/round-3 to 21 sponsored — RESULT.md + results.json + verification.json |
| `evidence/native-sponsor-deploy/` | GasPassNativeSponsor Atlantic deploy + SponsorRegistry cap record (2026-12-12, pre-funding) — RESULT.md |
| `evidence/r23-closure/` | R-23 closure live record (2026-12-12): code fix + redeploy under owner cap, RESULT.md + results-live.json (bundle copy) + reference inventory/drafts |
| `evidence/r23-redeploy-prep/` | R-23 redeploy preparation record (2026-12-11, snapshot 2026-12-12): RUNBOOK + SNAPSHOT + snapshot JSON + docs draft, pre-execution prep for the closure above |
| `evidence/fixall-s2/` | Fix-all S2 UI screenshot evidence (2026-12-13; overview/risk-signals, desktop + 390px mobile PNGs); dated UI record, not a live-proof claim |
| `evidence/bundler-live/RESULT.md` | Live self-hosted bundler proof 2026-12-13: bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool |
| `evidence/quota-redeploy/RESULT.md` | QuotaEngine maximal redeploy 2026-12-13: QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`) |
| `deployments/atlantic-quota-unit.json` | Quota unit deployment record (paymaster `0x73570EC757E9d7a717E1f5B485874C8146299D2A`, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, streams OFF) |
| `docs/WILLPAY_PREVIEW_MATRIX.md` + `scripts/willpay-preview-matrix.mjs` | Exact-edge eth_call preview matrix for deployed willPay ledger (offline re-derivation; --rpc read-only) |
| `docs/FAIRNESS_PARALLEL_SAFETY.md` | Per-policy isolation bound + storage-keying parallel-safety note (evidence-backed) |
| `judge-repro.sh` + `sdk/PREFLIGHT_CLI.md` | One-command judge reproduction (quickstart + curated tests + Decision parity, PASS/FAIL verdict) and preflight-guard CLI reference (Phase 8.5.97) |
| `evidence/challenge-sponsor/KATA_EVIDENCE.md` | Kata-format per-case pack: boundary → prediction → receipt → `remainingBudgetWei` before/after → verdict, all six cases |
| `docs/NATIVE_WILLPAY_ADAPTER.md` + `contracts/native/` | Original native willPay policy adapter — deployed 2026-12-11 at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` as an own-funded policy ledger (Decision parity only, holds no funds, pays no gas, ABI mismatch disclosed; live native via funded GasPassNativeSponsor 205 PROS + proof 2026-12-13), 35 Foundry tests |
| `evidence/live-target-call/` | Option A kata record: prediction + RESULT + results.json — ReferenceApp `run(1)` through the unit paymaster via direct `handleOps` (tx `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`, block 34,421,761), I1 wei-exact, deviation disclosed; no bundler claim |
| `evidence/native-willpay-adapter/` | Option B kata record: prediction + RESULT + results.json + execution script — deploy/config/consume/settle receipts, 6/6 boundary checks, honest labelling, deviation disclosed |
| `evidence/scoped-authorization-deploy/` | ScopedAuthorization minimal proof-unit deploy: PLAN_AND_BLOCKER (NO-GO under 0.008 cap, fork dry-run) + RESULT (12 txs live under ~0.065 cap, outlay 0.062411603 PHRS, registry `0x45fE53C26ded609f1F8d240270d303e99555096e`, paymaster `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, verified in/out-of-scope validation) + read-only verify script (25/25); record `deployments/atlantic-scoped-proof-unit.json`; SDK read path `sdk/examples/scoped-grant.ts` (offline recorded + `--live` read-only) |
| `docs/submission/LIVE_PROOF_PLAN.md` | Option A+B plan, caps/floor, approvals, filled decision log with actual spend |
| `evidence/full-stack-redeploy/` | Full-stack redeploy EXECUTED steps 1–19 (2026-12-12, owner cap 0.13 PHRS + 0.003 additional): PREFLIGHT (dry-run + D→A top-up) + RESULT (18/18 txs status 1, blocks 34,438,429–34,438,529, outlay 0.122674281 PHRS, paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, registry `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, reservation `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, policy `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`, EP deposit 0.1 PHRS initially, isLive, streams OFF, verification 67/67, fail-closed before grant) + results.json + read-only verify script + GRANT_STEP19_S1 (grant tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` block 34,439,906, live discrimination) + HANDLEOPS_S2 (op5 direct handleOps tx `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` block 34,440,348, success=true, actualGasCost 680,425 gwei, I1 wei-exact; op5 direct-`handleOps` historical label, bundler proof is op6); record `deployments/atlantic-full-stack-unit.json` |
| `docs/submission/FULL_STACK_REDEPLOY_PLAN.md` | Full-stack redeploy plan (EXECUTED steps 1–19 on 2026-12-12; grant + op5 proof done): 19-tx sequence, cost model, verification checklist, handleOps proof plan, R-23 cumulative-loss characterisation, dependency audit status; gap G-1 closed in code+tests (`scripts/DeployFullStackUnit.s.sol` + `tests/security/DeployFullStackUnit.t.sol` 15/15) |
| Demo v15 + hosted demo (**external**) | https://github.com/Nsarosh/gaspass/releases/tag/demo-v15 — direct asset https://github.com/Nsarosh/gaspass/releases/download/demo-v15/gaspass-demo-v15.mp4 — 2:05 (125 s), 5,873,227 bytes, English voiceover + captions (current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL; no public ERC-4337 bundler / no external audit disclosed); superseded v9 (2:57) states recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, npm v0.1.30 and predates native funding — history, not current; script record `docs/DEMO_SCRIPT.md`, storyboard `docs/DEMO_V6_STORYBOARD.md` (v6, historical). Hosted demo https://nsarosh.github.io/gaspass/ — read-only, LIVE read-only Atlantic RPC default, demo toggle DEMO-labelled, stream/trust UNCONFIGURED, Sponsor Intelligence live detector feed wired (browser-local, singleton plus unit/proof when configured; daemon-monitor snapshot dated) |

## Audit deliverables (worktree root, Phase 8.5.77 Nemotron audit)

| File | Contents |
|---|---|
| `docs/archive/FINAL_AUDIT_REPORT.md` | Audit-time verdict (NOT READY), findings table incl. MED-1 DISPUTED and the QuotaEngine deadlock as recorded at audit time |
| `docs/archive/SECURITY_REPORT.md` | Security findings (QE/SA/UI), R-23, live deployment posture, 23,520 B size correction (historical pre-scope-fix singleton build; paymaster at HEAD is 24,281 B, 295 B margin — consistency section below) |
| `docs/archive/BUG_FIX_REPORT.md` | QE-1/QE-5/QE-14/QE-16/SA-5 fixes and the 24 UI fixes (K1–K4, N1–N20) |
| `docs/archive/ARCHITECTURE_REVIEW.md` | Architecture assessment, detector/Alchemy constraints |
| `TEST_EVIDENCE.md` | Historical: Foundry baseline reproduction (1,430/56/2), settled tree (1,437/56/2; 1,443/56/2 at 8.5.81 in `docs/archive/SUBMISSION_READINESS.md` §8), node battery, historical live `eth_getCode` size measurement. Current counts: hardening report below |
| `docs/archive/GAS_BENCHMARK_REPORT.md` | Gas benchmarks, audit-time stipend measurements (107,767 / 244,067 / 59,234 — superseded in 8.5.81, see next row), contract sizes |
| `contracts/QUOTA_ENGINE_SPEC.md` | QuotaEngine gas figures (8.5.81): fully-configured `check()` 105,686 / `consume()` 243,636; realistic `check()` 57,087 there is **superseded** by the 8.5.84 re-measurement 57,109 (2,891 margin) in the hardening report |
| `CHANGELOG.md` | Phase changelog incl. size correction and owner-decision entries |

Note on superseded figures inside the audit deliverables: they record the
audit-time state (MED-1 DISPUTED, deadlock open, fixes uncommitted). The
owner decisions of 2026-12-11 (MED-1 B-1:1 bound accepted; QuotaEngine
advisory-only) and the 8.5.80 commits supersede those statuses for
submission — see `docs/archive/SUBMISSION_READINESS.md` §1 and §6. The documents are
preserved as history, not rewritten.

## Trust overhaul + elite hardening (Phases 8.5.83–8.5.84, HEAD `f56148a`)

| File | Contents |
|---|---|
| `app/docs/UIUX_TRUST_OVERHAUL_REPORT.md` | 4-axis env-bar, HEALTHY/DEGRADED/CRITICAL/UNKNOWN/NOT CONNECTED model, full provenance; historical deployment record labelled historical |
| `app/docs/UIUX_TRUST_OVERHAUL_PLAN.md` | Overhaul plan/audit |
| `app/src/trust.ts` | Shared trust-state model, posture derivation, provenance types |
| `docs/archive/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md` | Agent hardening audit (not independent external): 42 findings, 34 fixed, 0 CRITICAL / 5 HIGH; counts at hardening time Foundry 1,469/56/2, SDK 185/185, app 288/288, detector 377/377, monitor 38/38 (current SDK/app counts in consistency section below); realistic `check()` 57,109 (2,891 margin); paymaster 23,520 B at hardening time (1,056 B margin; HEAD paymaster 24,281 B, 295 B margin) |
| `docs/phase-8.5.84/ARCHITECTURE_MAP.md` | Architecture map at hardening time |
| `docs/phase-8.5.84/S1_Contracts_Accounting_Paymaster_Report.md` | S1 contracts/accounting/paymaster hardening |
| `docs/phase-8.5.84/S2_SDK_Adversarial_Report.md` | S2 SDK/API adversarial hardening |
| `docs/phase-8.5.84/S3_Frontend_Performance_DevSecOps_Report.md` | S3 frontend/performance/DevSecOps hardening |

## Feature expansion (Phase 1, worktree root)

| File | Contents |
|---|---|
| `docs/archive/PHASE_1_COMPLETION_REPORT.md` | 5 features, quota-proof/adversarial 16/16, sizes, paymaster 0-byte change |
| `docs/archive/FEATURE_EXPANSION_REPORT.md` | QuotaEngine, ScopedAuthorization, SDK/templates/example DApp, dashboard, proof suite detail |
| `sdk/README.md` | Integration SDK documentation |
| `sdk/INTEGRATION_GUIDE.md` | One-time activation / reusable integration guide |
| `sdk/templates/` | 3 copy-pasteable templates (sponsor activation, user sponsored call, policy config) |
| `sdk/examples/gasless-dapp/` | Example DApp (activate once, repeated gasless calls) |
| `detector/` | Read-only detector + monitor service + Python test suites |
| `reports/` | Quota-proof, adversarial, and gas-benchmark reports from the expansion |

## UI / UX (worktree)

| Path | Contents |
|---|---|
| `docs/archive/UI_DESIGN_SYSTEM.md` | Design system, light + dark themes |
| `docs/archive/ACCESSIBILITY_REPORT.md` | WCAG 2.2 AA assessment (contrast recomputation; no screen-reader session) |
| `docs/archive/UI_TEST_REPORT.md` | UI test report (historical counts; current app battery is 1,931/1,931) |
| `docs/archive/DASHBOARD_GUIDE.md`, `app/DASHBOARD_GUIDE.md` | Dashboard guide incl. live UserOps and verification figures |
| `docs/archive/FRONTEND_ARCHITECTURE.md`, `docs/archive/COMPONENT_INVENTORY.md` | Frontend structure and component inventory |
| `app/README.md` | App overview |
| `app/docs/screenshots/` | 23 overhaul screenshots 01–23 (dark/light/mobile/404, Phase 8.5.83) + 6 final live/demo PNGs + `app/docs/screenshots/screenshot-report.json` |
| `app/src/data/liveEvidence.ts` | Live deployment addresses and op1–op5 ledger evidence (source of truth for live figures; I1 computed, not hardcoded; op1–op5 direct `handleOps` historical labels; op6 live-bundler and quota-unit proof ops are not ledger entries — `evidence/bundler-live/RESULT.md`, `evidence/quota-redeploy/RESULT.md`) |
| `app/src/data/proofEvidence.ts` | VerifyDeployment 24/0/0, B2 P3/P4, D1–D10, sizes, deployment table |

## Deployment and operations

| Path | Location | Contents |
|---|---|---|
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | worktree | Deployment runbook incl. the AA95 `forge -g 250` fix |
| `docs/BUNDLER.md` | worktree | Bundler notes (§11 live self-hosted loopback shim op6 2026-12-13; no public/production Atlantic bundler, no ERC-7562/mempool) |
| `deployments/atlantic-testnet.json` | worktree | **Filled historical deployment record** (`verified: true`, historical commit `91998ce`, Atlantic 688689, VerifyDeployment 24/0/0): singleton addresses, 5 ether deposit, streams disabled; brought onto this branch 8.5.87 S2 — historical evidence, not current RPC health. Unit addresses + op2/op3/op4 I1 in `SUBMISSION_README.md` |
| `~/workspace/pharos-gaspass/deployments/atlantic-testnet.json` | **external** (main repo, commit `91998ce`) | Original filled record the worktree copy was sourced from read-only (main repo not modified) |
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
| `PHASE_8_5_*.md` (worktree root) | Per-phase reports (145 files matching in this tree, incl. `docs/archive/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md`; 8.5.80/8.5.81 records are `docs/archive/SUBMISSION_READINESS.md` §6–§8 + `CHANGELOG.md`) |

## Consistency state at HEAD (2026-12-16; native M + F (2026-12-15) + round-3 (2026-12-16) extension to 21 sponsored; op6 + quota unit 2026-12-13; supersedes the
2026-12-14 / Phase 8.5.97 / 8.5.96 / 8.5.89 states)

- Foundry `forge test`: **1,954 passed / 0 failed / 0 skipped (1,954)**,
  124 suites, exit 0 — fully green (1,680 before the 2026-12-12 gap
  work; +34 Gap 4 GasPassNativeSponsor tests, +48 Gap 2 R-23/streams
  hardening tests). Phase 8.5.96 fixed all 56 former
  (1,527), Phase 8.5.97 added 35 native-adapter tests and the
  ScopedAuthorization fix added 37 scope-enforcement tests; 8.5.96 fixed the
  failures + 2 skips (21 test-rig setup, 35 outdated expectations,
  0 contract bugs; changes only under `tests/`).
- SDK `npm test` (vitest): **1,091/1,091** (58 files; 2026-12-15 recount 884 + 27 doctor/verify in 2 new files + 8 A-Z regression + 20 bug-hunt S1 regression in 1 new file + 22 deep bug-hunt regression in 1 new file + 7 native-doctor water-level (warn + supplied-level verify) + 5 sponsor-audit CLI + 3 doctor preview-parity + 5 audit-fix S3 gate/script regression in 1 new file + 1 execute() call-validation regression test (bug-hunt 2026-12-16 06:30) + 4 validation regression tests (08:30 round) + 5 bug-hunt 10:30 regression tests + 8 reconcile fail-closed regression tests (fix-all round) + 14 bug-hunt Sergeant-1 regression tests in 1 new file  + 17 bug-hunt integration residual regression tests in 1 new file + 20 A-Z bug-hunt 2026-12-16 regression tests in 1 new file + 27 bug-hunt round-2 regression tests in 1 new file + 6 improvement-session DX regression tests + 8 A-Z fix regression tests in 1 new file (agent-grant typedData tamper-check, CLI numeric bounds, forecast/doctor self-reject) (= 1,091), published npm v0.1.36 suite 1,091/1,091; repo 1,091/1,091 (published in v0.1.36 (published = repo); previous v0.1.31 suite was 866); recount in
  `SUBMISSION_PROOF.md` §6; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool), exit 0;
  `typecheck`, `typecheck:examples`, `example:quickstart`, and build
  exit 0.
- Detector Python: **404/404** (`detector/tests`), monitor **76/76**
  (`detector/monitor/tests`); adversarial 83/85, 2 expected-fail
  findings remaining (F3, F7; documented in
  `detector/tests_adversarial/README.md`).
- Hardening (8.5.84, agent audit — not independent external): **42
  findings, 34 fixed, 0 CRITICAL / 5 HIGH**; one mitigated with harness
  deferred, seven deferred/informational. MED-1 B-1:1 accepted and
  QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`). Realistic
  `check()` **57,109 gas / 2,891 margin**. R-23 CLOSED on the closure unit only (legacy residual). Ship gates
  last re-evaluated 8.5.80: **5 PASS / 3 PARTIAL / 0 OPEN**; readiness
  then **6 PASS / 0 FAIL / 3 PARTIAL / 2 PASS-with-note** (not re-scored
  at HEAD).
- App tests: **1,931/1,931** (34 suites; recount in  `SUBMISSION_PROOF.md` §6),
  typecheck exit 0,
  build exit 0, WCAG 2.2 AA contrast recomputation (no screen-reader session; not a full conformance claim); 23 overhaul + 6 final screenshots.
- Contract runtime sizes at HEAD (EIP-170 limit 24,576 B, gated by
  `scripts/check-contract-sizes.mjs`): paymaster 24,281 B (margin
  295 B), library 24,498 B (78 B), registry 18,794 B,
  ScopedAuthorization 9,503 B, defender 11,457 B, reservation
  9,628 B, QuotaEngine 23,678 B (898 B). The 23,520 B paymaster /
  22,793 B library figures in older reports are the pre-scope-fix
  singleton build, preserved as history.
- Dependency audit: `npm audit` 403 policy-blocked in the audit
  environment (reproduced 2026-12-12); OSV batch query over both
  lockfiles initially found 4 vulnerable packages, all dev-only in
  `sdk/`; after the gated vitest ^4.1.12 upgrade (resolved 4.1.12,
  tinypool removed) the OSV re-query (232 unique pairs) found 1
  remaining — transitive OZ 3.4.2-solc-0.7 (5 advisories, never
  compiled against or deployed) — app lockfile unchanged and clean
  by that check; detail in
  `docs/submission/FULL_STACK_REDEPLOY_PLAN.md` §8; no 'clean' claim.
  CI workflow (`.github/workflows/ci.yml`, 7 jobs (6 gating: SDK, judge repro,
  app, clone-smoke, detector+monitor+adversarial, Foundry exact green
  gate; + 1 report-only) ≥1,954/0/0; ABI-drift + coverage manifest, contract-size,
  CSP exact-directive, evidence-index and adversarial-baseline
  gates; actions SHA-pinned) — badge in
  `README.md` reflects the latest `main` run; public repo live at
  https://github.com/Nsarosh/gaspass (`main`, MIT), clean-clone gate
  PASSED Session 7, initial push + logged-out verification Session 8;
  key rotation is the user's outstanding action.
