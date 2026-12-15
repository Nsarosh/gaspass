# GasPass Docs Index

Start here. The repo root carries 11 Markdown documents; the dated
phase/audit reports were archived under `archive/` in the
2026-12-14 cleanup (evidence, not entry points).

## Evaluate (in order)

1. [`REVIEWER_MANUAL.md`](REVIEWER_MANUAL.md) — how to review:
   first impression, 5/15/60-minute judge path, proof-clarity labels
   (LIVE/OFFLINE/LOCAL/HISTORICAL/UNKNOWN), plain-English limitations,
   common misreadings, review worksheet.
2. [`EVIDENCE_MAP.md`](EVIDENCE_MAP.md) — one-page claim →
   evidence → re-check table (native proof: 13 sponsored
   transactions, sender delta 0 wei on all 13, locked
   204.998666748 PROS wei-exact; 6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1; 4/7 preview-only)).
3. [`../README.md`](../README.md) — problem, solution, boundary
   evidence, deployment/live proof, test counts, limitations.
   Includes 5/15/60-minute evaluator paths.
4. [`EVALUATOR_CHECKLIST.md`](EVALUATOR_CHECKLIST.md) — criterion →
   evidence map, 5/15/60-minute paths.
   [`VERIFY_EVERY_CLAIM.md`](VERIFY_EVERY_CLAIM.md) — every judge-facing
   tx hash/address on one page, explorer links, one-command check.
5. [`QUICKSTART.md`](QUICKSTART.md) — `./judge-repro.sh`, offline
   quickstart, full-suite commands (§3).
   [`AUDIT_YOUR_SPONSOR_60_SECONDS.md`](AUDIT_YOUR_SPONSOR_60_SECONDS.md)
   — read-only sponsor self-check: sponsor-audit CLI (step 0),
   offline preflight, native doctor, verify-after, claims gate,
   plus the dashboard Sponsor Inspector tab; no wallet, no transaction,
   not an external audit.
6. [`BOUNDARY_PROOF.md`](BOUNDARY_PROOF.md) — boundary A/B + I1
   totals + native-sponsor status, explorer links, falsification list.
7. [`LIMITATIONS.md`](LIMITATIONS.md) — full honest limits
   (summary at top; not one page)
   (R-23 closed-scoped — closure unit only, legacy OPEN-unarmed; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`), proof-unit
   scope, S1-02/03/04 not live).
8. [`FAQ.md`](FAQ.md) · [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md)
   (demo v13 status, 2:51) ·
   [`DEMO_V6_STORYBOARD.md`](DEMO_V6_STORYBOARD.md) (v6 storyboard/
   script, historical; current demo is release demo-v13) ·
   [`SCREENSHOTS.md`](SCREENSHOTS.md) (royal blue + white hero vs
   historical Carbon Mint / Frost Blue captures).
9. SDK from npm: [`../sdk/README.md`](../sdk/README.md)
   (`npm install gaspass-sdk`, `npx gaspass-sdk`) ·
   [`../sdk/PREFLIGHT_CLI.md`](../sdk/PREFLIGHT_CLI.md) ·
   [`../sdk/RECONCILE.md`](../sdk/RECONCILE.md) ·
   [`../sdk/SIMULATION.md`](../sdk/SIMULATION.md) ·
   [`../sdk/EXPLAINABILITY.md`](../sdk/EXPLAINABILITY.md) ·
   [`../sdk/INTEGRATION_GUIDE.md`](../sdk/INTEGRATION_GUIDE.md) ·
   [`../sdk/CHANGELOG.md`](../sdk/CHANGELOG.md).

## Understand

- [`TOPOLOGY_MATRIX.md`](TOPOLOGY_MATRIX.md) — canonical
  six-topology matrix (what is live where; native sponsor separate).
- [`TOPOLOGY_AND_OWNER_RISK.md`](TOPOLOGY_AND_OWNER_RISK.md) — canonical
  protection matrix (which unit has which protection), scope-blind legacy
  warning, single-key/guardian/timelock runbook (undeployed), EIP-170
  migration playbook, RPC-fallback/hosted-monitor honest state.
- [`REPORT_ARCHIVE_INDEX.md`](REPORT_ARCHIVE_INDEX.md) — index of
  the dated phase/audit reports (moved to `docs/archive/`
  2026-12-14, provenance kept).
- [`ARCHITECTURE_OVERVIEW.md`](ARCHITECTURE_OVERVIEW.md) ·
  [`ARCHITECTURE.md`](ARCHITECTURE.md) ·
  [`THREAT_MODEL.md`](THREAT_MODEL.md)
- [`PHAROS_COMPATIBILITY.md`](PHAROS_COMPATIBILITY.md) ·
  [`BUNDLER.md`](BUNDLER.md) ·
  [`NATIVE_WILLPAY_ADAPTER.md`](NATIVE_WILLPAY_ADAPTER.md)
- [`AI_SAFETY_BOUNDARIES.md`](AI_SAFETY_BOUNDARIES.md) — deterministic
  AI suite, no LLM connected.
- [`AGENT_SCOPED_SPONSORSHIP.md`](AGENT_SCOPED_SPONSORSHIP.md) —
  signed-scope grants; proof/full-stack units only, singleton/unit
  scope-blind.
- [`R23_STREAMS_HARDENING.md`](R23_STREAMS_HARDENING.md) — R-23
  hardening + closure record (closed on the closure unit only;
  legacy/unlatched residual stands).
- [`STATIC_ANALYSIS_REPORT.md`](STATIC_ANALYSIS_REPORT.md) — real
  Slither run, triaged; not an external audit.
- [`INCIDENT_FREEZE_RUNBOOK.md`](INCIDENT_FREEZE_RUNBOOK.md) —
  operator incident procedure: per-rail freeze/pause brakes, who
  can apply/release each, what each does not stop (T-17).
- [`INVARIANT_CATALOGUE.md`](INVARIANT_CATALOGUE.md) — every
  `invariant_*` property test in plain English, drift-gated by
  `scripts/check-invariant-catalogue.mjs`.
- [`AUDIT_READY_PACK.md`](AUDIT_READY_PACK.md) ·
  [`FAIRNESS_PARALLEL_SAFETY.md`](FAIRNESS_PARALLEL_SAFETY.md) ·
  [`HOSTED_DEMO_PLAN.md`](HOSTED_DEMO_PLAN.md)
- [`CI.md`](CI.md) — 7-job exact-green gates (6 gating +
  1 report-only).

## Submit (owner-gated; nothing here submits anything)

- [`submission/FORM_TRACK1_FROZEN.md`](submission/FORM_TRACK1_FROZEN.md) —
  primary paste source (Track 1 `Custom willPay Policy Contract`),
  NOT submitted; form submit only after owner screenshot + explicit go.
- [`submission/FINAL_FORM_DRAFT.md`](submission/FINAL_FORM_DRAFT.md) —
  supporting draft, NOT submitted.
- [`submission/SUBMISSION_DAY_RUNBOOK.md`](submission/SUBMISSION_DAY_RUNBOOK.md) —
  submission-day steps and owner gates.
- [`../SUBMISSION_README.md`](../SUBMISSION_README.md) ·
  [`../EVIDENCE_PACK_INDEX.md`](../EVIDENCE_PACK_INDEX.md) ·
  [`SOCIAL_PREVIEW.md`](SOCIAL_PREVIEW.md) (owner upload steps).

## Complete document list (additional and dated records)

Add-only completeness list: every other Markdown document under
`docs/` (outside `archive/`, which `REPORT_ARCHIVE_INDEX.md`
covers), so nothing in this tree is unindexed. The dated
audit/phase/demo/submission-preparation records below are
historical records of their date — their counts and status
lines are not current claims; the entry points above and
`../README.md` carry the current headline set. Nothing here
submits, sends, or authorizes anything.

- [`ACCESSIBILITY_SR_CHECK.md`](ACCESSIBILITY_SR_CHECK.md) — Accessibility / Screen-Reader Check — 2026-12-12
- [`ATLANTIC_DEPLOYMENT_RUNBOOK.md`](ATLANTIC_DEPLOYMENT_RUNBOOK.md) — GasPass — Atlantic Testnet Deployment Runbook
- [`AUDIT_SUBSTITUTE_S3_2026-12-13.md`](AUDIT_SUBSTITUTE_S3_2026-12-13.md) — Independent Agent Audit + Keyboard/Axe Audit — 2026-12-13 (Sergeant 3)
- [`AZ_AUDIT_S1_CONTRACTS.md`](AZ_AUDIT_S1_CONTRACTS.md) — A-Z Audit S1 — Contracts / Security
- [`D3_REDERIVATION_8_5_13.md`](D3_REDERIVATION_8_5_13.md) — D-3 Re-derivation from the single code-form `E_p` — Phase 8.5.13
- [`DEMO_V5_STORYBOARD.md`](DEMO_V5_STORYBOARD.md) — GasPass demo v5 — storyboard + script (rendered + uploaded 2026-12-12)
- [`EXCHANGE_LAYOUT_RESEARCH.md`](EXCHANGE_LAYOUT_RESEARCH.md) — Exchange layout research — applied rules for GasPass
- [`FIXALL_S2_UI_REPORT.md`](FIXALL_S2_UI_REPORT.md) — Fix-all Sergeant 2 — UI report (2026-12-13)
- [`F_S1_1_ACCEPTANCE.md`](F_S1_1_ACCEPTANCE.md) — F-S1-1 Acceptance Record — option (a): accept fail-closed
- [`F_S1_1_REDEPLOY_RECOVERY.md`](F_S1_1_REDEPLOY_RECOVERY.md) — F-S1-1 Redeploy Recovery Runbook
- [`GAS_REPORT.md`](GAS_REPORT.md) — Pharos GasPass — Measured Gas Report (Phase 7, Finding 2)
- [`PHASE_8_5_11_D3_D6_ADOPTION.md`](PHASE_8_5_11_D3_D6_ADOPTION.md) — Phase 8.5.11 — Adoption Record: Owner Decisions D-3–D-6
- [`ROUND4_CONTRACTS_SECURITY.md`](ROUND4_CONTRACTS_SECURITY.md) — Round 4 — Contracts Security Deepening (10H mission, Sergeant 1)
- [`ROUND5_AUDIT_S1.md`](ROUND5_AUDIT_S1.md) — Round 5 — Independent Final Audit (Sergeant 1)
- [`ROUND6_QUOTA_RETROACTIVE.md`](ROUND6_QUOTA_RETROACTIVE.md) — Round 6 — QuotaEngine retroactive caps (F-R4-1 fix, Sergeant 1)
- [`ROUND8_S1_CONTRACTS.md`](ROUND8_S1_CONTRACTS.md) — Round 8 — Sergeant 1: contracts (timelock/multisig readiness, defender foreign-policy, allowlist scope)
- [`ROUND9_S1_SECURITY_SWEEP.md`](ROUND9_S1_SECURITY_SWEEP.md) — Round 9 S1 — final security sweep (contracts / SDK / app / detector)
- [`UI_UX_S3_A11Y_PERF.md`](UI_UX_S3_A11Y_PERF.md) — UI/UX overhaul S3 — accessibility, mobile, performance, screenshots
- [`WILLPAY_PREVIEW_MATRIX.md`](WILLPAY_PREVIEW_MATRIX.md) — willPay exact-edge preview matrix (read-only)
- [`audit/TOP1_QA_AUDIT.md`](audit/TOP1_QA_AUDIT.md) — GasPass — Top-1 QA Audit (Sergeant 3, 2026-12-13)
- [`phase-8.5.84/ARCHITECTURE_MAP.md`](phase-8.5.84/ARCHITECTURE_MAP.md) — GasPass Phase 8.5.84 — Technical Architecture Map
- [`phase-8.5.84/S1_Contracts_Accounting_Paymaster_Report.md`](phase-8.5.84/S1_Contracts_Accounting_Paymaster_Report.md) — S1 Report — GasPass Phase 8.5.84 (Phases 2, 3, 4)
- [`phase-8.5.84/S2_SDK_Adversarial_Report.md`](phase-8.5.84/S2_SDK_Adversarial_Report.md) — S2 — SDK/API Hardening & Adversarial Audit (Phase 8.5.84, Phases 5 & 7)
- [`phase-8.5.84/S3_Frontend_Performance_DevSecOps_Report.md`](phase-8.5.84/S3_Frontend_Performance_DevSecOps_Report.md) — S3 Report — Phase 8.5.84 Elite Hardening & Adversarial Audit
- [`submission/DEADLINE_REGISTRATION_CHECKLIST.md`](submission/DEADLINE_REGISTRATION_CHECKLIST.md) — GasPass — Deadline & Registration Confirmation Checklist
- [`submission/DEMO_V5_PLAN.md`](submission/DEMO_V5_PLAN.md) — Demo v5 — rendered + uploaded 2026-12-12
- [`submission/DEMO_V9_UPLOAD_PLAN_S3.md`](submission/DEMO_V9_UPLOAD_PLAN_S3.md) — Demo v9 — upload plan + link-update inventory (Sergeant 3, 2026-12-13)
- [`submission/EMAIL_DECISION_BRIEF_DEC15.md`](submission/EMAIL_DECISION_BRIEF_DEC15.md) — GasPass — Dec 15 Email Decision Brief (UNSENT — do not send without owner approval)
- [`submission/EMAIL_FINAL_DRAFT_DEC15.md`](submission/EMAIL_FINAL_DRAFT_DEC15.md) — GasPass — Dec 15 Clarification Email, Final Draft (UNSENT)
- [`submission/FEATURE_FREEZE_CHECKLIST.md`](submission/FEATURE_FREEZE_CHECKLIST.md) — GasPass — Feature-Freeze Checklist (before the Dec 19 deadline)
- [`submission/FORM_TRACK2_FROZEN.md`](submission/FORM_TRACK2_FROZEN.md) — GasPass — Form Variant, Track 2 (SUPERSEDED 2026-12-13 evening — kept as history/fallback, NOT submitted)
- [`submission/FULL_STACK_REDEPLOY_PLAN.md`](submission/FULL_STACK_REDEPLOY_PLAN.md) — Full-stack redeploy readiness plan (EXECUTED steps 1–19 on 2026-12-12; grant registered + op5 handleOps proof)
- [`submission/LIVE_PROOF_PLAN.md`](submission/LIVE_PROOF_PLAN.md) — GasPass Live-Proof Strengthening Plan
- [`submission/README.md`](submission/README.md) — GasPass — Submission Preparation (Phase 8.5.98)
- [`submission/REGISTRATION_TRACK_OWNER_PACK.md`](submission/REGISTRATION_TRACK_OWNER_PACK.md) — GasPass — Registration / Track Owner-Ready Pack (Gap 1)

Deadline: owner-confirmed **19 Dec 2026 21:59 Asia/Dhaka**; plan
ready 15 Dec, submit 18 Dec. Submission/email always need the
owner's explicit final go (screenshot first).
