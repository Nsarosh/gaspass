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
   204.998666748 PROS wei-exact; declines preview-only).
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

Deadline: owner-confirmed **19 Dec 2026 21:59 Asia/Dhaka**; plan
ready 15 Dec, submit 18 Dec. Submission/email always need the
owner's explicit final go (screenshot first).
