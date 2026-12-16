# GasPass — Submission Checklist (Phase 8.5.89 Session 4; repo/LICENSE updated Phase 8.5.91 Session 6)

> **Native-proof update (2026-12-15 M + F sequences; decline broadcasts 2026-12-16):** the live native proof is now **21 sponsored transactions** (2 on 2026-12-13 + 6 Dec-15 M sequence, 18/18 landed + 5 Dec-15 F sequence, 18 landed of 20 attempts + 8 Dec-16 round-3), sender delta **0 wei on all 21**, cumulative proof fees **0.002149196 PROS** (0.000227419 + 0.000606092 + 0.000499741 + 0.000815944 round-3), locked **204.997850804 PROS**, budgets **0/0 fail-closed**, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Disclosed F incidents: two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain, no nonce consumed) and a runner crash in post-verify after FC3 had landed (verdict recovered read-only from receipt + post-state, step not retried); F owner config cost 0.000545279 PROS paid by the owner, not from the lock. F sponsored hashes are listed in `docs/submission/FORM_TRACK1_FROZEN.md` (amendment) and `docs/submission/FINAL_FORM_DRAFT.md` §9. Evidence: `evidence/native-proof-extended/RESULT.md` (M sequence), `evidence/native-proof-extended-f/RESULT.md` (F sequence), `evidence/native-decline-broadcasts/RESULT.md` (decline 8/8 landed + 6 config, separate from extended 38 attempts / 36 landed). Figures below dated 2026-12-13 are that day's historical record.

The send-ready bundle is `submission-bundle/` in this worktree (see its
`README.md` and `MANIFEST.md`; a copy of this checklist is inside it).
Canonical route/deadline/readiness reconcile:
`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`.

**Route known; binding deadline confirmed.** Owner confirmed
2026-12-11 ~19:55 Asia/Dhaka: final submission **Sat 19 Dec 2026
23:59 UTC+8 (21:59 Asia/Dhaka)** via
https://forms.gle/MZh3wVj4VYKg8qb36 (registration
https://forms.gle/7hU3vY5B9r3NMEKi7; email requests by 16 Dec 21:59
Asia/Dhaka to `code@pharos.xyz`). Guide shows campaign 7–17 Dec, now
superseded for planning. **Plan (ready-by date Tue 15 Dec has
passed): submit Fri 18 Dec with Sat 19 Dec buffer**, after final
go + live-form screenshot.
Cohort_50 confirmed active 2026-12-12; **Track 1 funded 2026-12-13 (205 PROS locked, live native proof executed)**; final proof-pack form not yet submitted (due before Dec 19 23:59 UTC+8). Guide:
https://daffy-helicona-72b.notion.site/Build-Gasless-on-Pharos-Developer-Challenge-42be6346f1e880538bc4d1da4389ca72?pvs=73.
The form has not been
submitted/registered. Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native boundary+control proof executed 2026-12-13 (sender delta 0 both, locked then 204.999772581 PROS wei-exact), extended 2026-12-15 (M + F) to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored cumulative (sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); Track 1 live-funded). The owner-approved hosted demo
is live at https://nsarosh.github.io/gaspass/ (read-only, LIVE
read-only default — see Live demo URL row); the
owner-approved public push was completed and verified in Session 8
(see below).
Repo/LICENSE update (Sessions 6–7): owner-approved (2026-12-11) public GitHub repository `gaspass` under Nsarosh (fallback `pharos-gaspass`), `main` branch, MIT license (root `LICENSE`, Copyright (c) 2026 Noman Siddik Arosh); clean-clone gate PASSED 2026-12-11 (Phase 8.5.92 Session 7); public repository live at https://github.com/Nsarosh/gaspass (`main`), initial push + logged-out verification completed 2026-12-11 (Phase 8.5.93 Session 8).

Status key: **ready** = done/in bundle · **needs-user** = owner decision/action ·
**needs-confirmation** = user/Code Cao fact.

## Hard gates (all must clear before anything is sent)

| Gate | Status | What clears it |
|---|---|---|
| **Binding deadline** | **ready** | Owner-confirmed Sat 19 Dec 2026, 21:59 Asia/Dhaka; submit Fri 18 Dec with 19 Dec buffer. Cohort_50 confirmed; final registration form not yet submitted. |
| **ChallengeSponsor evidence** | **ready** | Executed/verified: A boundary `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d` status 0; zero-spend Decision 9/Approved/Decision 8 boundaries; B control `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61` status 1. See `evidence/challenge-sponsor/RESULTS.md`. |
| **Final go + screenshot** | **needs-user** | Owner sees a screenshot of exactly what will be sent and gives the explicit final go-ahead. No submission without it. |

## Likely required formats → status

| Likely requirement | Status | Where / what remains |
|---|---|---|
| Project summary / description | ready | `submission-bundle/SUBMISSION_README.md` (deployment, live proof, features, audit outcome, honest limitations). |
| Documentation pack | ready | `submission-bundle/EVIDENCE_PACK_INDEX.md`, `PROJECT_README.md`, `submission-bundle/feature-ui/` (31 docs: feature expansion, QuotaEngine + Authorization specs, SDK readme + integration guide, simulation, receipt reconciliation, quota explainability, architecture overview, quickstart, demo script, dashboard guides, UI/UX trust overhaul report, UI design system, accessibility, UI tests, frontend architecture, component inventory). |
| Audit / security evidence | ready | `submission-bundle/audit/` (11 deliverables incl. Phase 8.5.84 elite hardening report: 42 findings, 34 fixed, 0 CRITICAL / 5 HIGH). Audit-time docs are preserved as history; owner decisions of 2026-12-11 supersede MED-1/QuotaEngine statuses. |
| Screenshots | ready | `submission-bundle/screenshots/` — 23 numbered PNGs (dark/light/mobile) + 6 final live/demo PNGs + 5 Frost Blue live PNGs + `playground-full.png` (35 PNGs) + `screenshot-report.json` (report covers shots 01–21; 22–23 and finals noted in bundle README). |
| Deployment proof (addresses, chain, verification) | ready | Filled historical record on branch: `deployments/atlantic-testnet.json` (`verified: true`, historical commit `91998ce`, Atlantic 688689, VerifyDeployment 24/0/0) + bundle copy/note; six topologies (singleton, per-policy unit, scoped proof unit, full-stack unit, latched R-23 closure unit, quota unit) and op1-op6 proof (op4 unit + op5 full-stack real target calls, op6 self-hosted bundler) in `SUBMISSION_README.md`. Historical evidence, not current RPC health. |
| Test evidence | ready | `submission-bundle/audit/TEST_EVIDENCE.md` + 8.5.84 report: current Foundry 1,954/0/0, SDK 1,091/1,091 (58 files; published npm `gaspass-sdk@0.1.35` suite 1,030/1,030 (repo 1,091/1,091, +61 repo-only)), app 1,931/1,931, detector 404/404, monitor 76/76 (8.5.84 report counts are audit-time history), WCAG 2.2 AA contrast recomputation (no screen-reader session). |
| Source snapshot reference | ready | `submission-bundle/SOURCE_REFERENCE.md` — bundle copies re-synced 2026-12-16 against `main` (21 sponsored native txs: 2 + 6 M + 5 F + 8 round-3, round-3 on 2026-12-16); the final submitted commit is recorded at submission, not pre-claimed here. Bundle is 155 files (`submission-bundle/MANIFEST.md`). |
| ChallengeSponsor boundary/control evidence | **ready** | ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`; A boundary + zero-spend boundaries + B control executed, receipts independently verified; bundle copy under `evidence/challenge-sponsor/`. |
| Verification scripts | ready | `scripts/VerifyDeployment.s.sol`, offline `npm --prefix sdk run example:quickstart`, simulation/explainability/reconcile test suites, and receipt checks per `evidence/challenge-sponsor/TX_PLAN.md` + `sdk/RECONCILE.md`. |
| Repository link | **ready** | https://github.com/Nsarosh/gaspass — public, default branch `main`, MIT license (root `LICENSE`, Copyright (c) 2026 Noman Siddik Arosh), detected as MIT by GitHub. Initial push of integration commit `be75f5c` and logged-out verification (fresh unauthenticated clone, README rendered, offline quickstart exit 0) completed 2026-12-11 (Phase 8.5.93 Session 8); clean-clone gate PASSED Session 7. |
| Demo video | **ready** | Demo v13 (predates the 21-tx proof and 8 decline broadcasts; recording-time native counts), 2:51 (171 s), 7,912,987 bytes, English voiceover + captions, published as GitHub Release asset (current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL; no public ERC-4337 bundler / no external audit disclosed): https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 — direct asset https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4. Script record: `docs/DEMO_SCRIPT.md`. Superseded v9 (recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744, npm v0.1.30; predates native funding) and earlier are history. |
| Live demo URL (hosted dashboard) | **ready** | https://nsarosh.github.io/gaspass/ — GitHub Pages, deployed 2026-12-11 (owner-approved), LIVE-default upgrade same day. Read-only; opens with live read-only Atlantic RPC reads (chain 688689), no wallet/signing/transactions; LIVE only where actually read, RPC failure NOT CONNECTED/UNKNOWN (never fake live); demo/sample data via Settings toggle, DEMO-labelled. Stream/trust UNCONFIGURED (streams OFF, no TrustRegistry) without blocking core reads; Sponsor-Intelligence-screen live detector feed wired (browser read-only log scan; D2 snapshot figures remain dated); deployment record labelled historical; not a live-health guarantee. Plan/record: `docs/HOSTED_DEMO_PLAN.md`. |
| Submission / registration forms | ready (links) | Submission https://forms.gle/MZh3wVj4VYKg8qb36 · registration https://forms.gle/7hU3vY5B9r3NMEKi7. Not submitted/registered by S2; confirm registration status + exact field list from live guide. |
| Deadline | **ready** | Owner-confirmed 19 Dec 2026, 21:59 Asia/Dhaka; submit 18 Dec (ready-by 15 Dec plan date passed). The 16 Dec 21:59 Asia/Dhaka email cutoff (`code@pharos.xyz`) has passed; the clarification-only draft stayed unsent, so no email decision remains open. |
| Form fields (draft values below) | **needs-confirmation** + needs-user | Confirm exact fields from live guide/form; owner supplies team/contact details and approves wording. Judging: usefulness, boundary verification, reproducibility. |
| License | **ready** | MIT; root `LICENSE` (Copyright (c) 2026 Noman Siddik Arosh), `sdk/package.json` and `app/package.json` declare MIT; third-party components retain their own licenses (route doc §6.2). |
| Final go-ahead + pre-submission screenshot | **needs-user** | Hard gate above. |
| Disclosed residuals acknowledged | ready (disclosed) | R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`); MED-1 B-1:1 accepted; timelock undeployed; no screen-reader session. All in `SUBMISSION_README.md` "Honest limitations". Owner weighs R-23 at submission time. |

## Draft form-field values (summary only — do not paste from here)

**Paste rule:** form text is copied only from
`docs/submission/FORM_TRACK1_FROZEN.md` in the repo — copied into
the bundle as `submission-bundle/submission/FORM_TRACK1_FROZEN.md`
(`submission/FORM_TRACK1_FROZEN.md` from inside the bundle),
backed by `docs/submission/FINAL_FORM_DRAFT.md`; the values below are a
summary for orientation and can lag the frozen draft. The track
must paste as `Custom willPay Policy Contract` (Track 1 primary,
organizer-funded 205 PROS + live native proof 2026-12-13).
Feature-freeze + pre-submit checklist:
`docs/submission/FEATURE_FREEZE_CHECKLIST.md`. Owner approves final
wording; nothing here asserts eligibility.

- **Project name:** GasPass
- **Track:** `Custom willPay Policy Contract` (Track 1 primary;
  preflight guard/monitor and the ERC-4337 paymaster are supporting
  components, not the selected track).
- **Tagline:** Native Pharos gas sponsorship with policy caps and wei-exact settlement: 205 PROS locked, 21 sponsored transactions, sender paid 0 wei on every one.
- **Short description (summary; paste the frozen block):** native
  `GasPassNativeSponsor` willPay policy contract, organizer-funded
  205 PROS locked 2026-12-13, live native proof of 21 sponsored transactions (2 on 2026-12-13 + 6 Dec-15 M + 5 Dec-15 F + 8 Dec-16 round-3, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); F: 18 landed of 20 attempts, FC10 rejects + FC3 crash disclosed in the banner above) with sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact (≈99.99895% returnable), budgets 0/0 fail-closed; demo v13
  predates the 2026-12-15 extension (recording-time counts); same policy engine as an ERC-4337 paymaster system (six
  live UserOps op1–op6, I1 wei-exact on the successes); SDK
  `gaspass-sdk` v0.1.35 with offline simulation, preflight CLI and
  wei-exact reconciliation; `./judge-repro.sh` reproduces the core
  claims from a fresh clone.
- **Site judge path:** 1 Overview
  https://nsarosh.github.io/gaspass/#/overview → 2 Proof &
  Verification / Verify-All https://nsarosh.github.io/gaspass/#/proof
  (17 PASS / 0 FAIL / 1 N/A Op1) → 3 Developer Hub
  https://nsarosh.github.io/gaspass/#/developer.
- **Long description:** lift from `submission-bundle/SUBMISSION_README.md`
  ("What GasPass is" + features + limitations).
- **Chain / network:** Pharos Atlantic testnet, chain ID 688689.
- **EntryPoint:** `0x0000000071727De22E5E9d8BAf0edAc6f37da032`
  (canonical ERC-4337 v0.7.0).
- **Singleton paymaster:** `0x1CD0503bacfa3De01239C38987308c718A67e50E`
- **Unit paymaster:** `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
- **Full address table:** `SUBMISSION_README.md` (registry, defender,
  NFT, reservation, policy IDs for the six topologies) and
  `deployments/atlantic-testnet.json` (repo root; bundle copy:
  `submission-bundle/deployment/atlantic-testnet.json`).
- **Repository link:** https://github.com/Nsarosh/gaspass
- **ChallengeSponsor tx hashes:** boundary A `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d` (status 0, block 34,405,531); control B `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61` (status 1, block 34,405,552); zero-spend boundary decisions in `evidence/challenge-sponsor/RESULTS.md`.
- **GasPass live-proof tx hashes:** native boundary/control + op1–op6 in `SUBMISSION_README.md` (op4 unit + op5 full-stack real target calls via direct handleOps; op6 via self-hosted loopback bundler, sender spent 0; no public Atlantic bundler).
- **Demo video:** ready — demo v13 (predates the 21-tx proof; recording-time native counts) (2:51, English voiceover + captions) https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
  (direct asset https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4, 7,912,987 bytes; superseded v9 is history). **Live demo URL:** ready —
  https://nsarosh.github.io/gaspass/ (read-only, LIVE read-only default).
- **Team / contact / socials:** needs-user (owner supplies; not in the
  bundle).
- **Tech stack / categories:** Solidity native willPay sponsor (Track 1 primary) + ERC-4337 paymaster (supporting), TypeScript
  SDK, React dashboard — confirm against the form's own categories once
  known (needs-confirmation for the category list).

## Bundle contents (summary)

Full list with sizes and SHA-256 hashes: `submission-bundle/MANIFEST.md`.

- Top level (10 files incl. MANIFEST.md; 9 listed in it): README, SUBMISSION_PROOF,
  FINAL_SUBMISSION_SUMMARY, SUBMISSION_README, EVIDENCE_PACK_INDEX,
  SUBMISSION_CHECKLIST (copy of this file),
  SUBMISSION_ROUTE_AND_READINESS, SOURCE_REFERENCE, PROJECT_README,
  MANIFEST
- `audit/` — 11 audit/hardening deliverables (incl. SUBMISSION_READINESS)
- `feature-ui/` — 31 feature/UI/SDK/evaluator docs
- `evidence/` — 48 files: ChallengeSponsor kata pack, claims index,
  native funding/sponsor, bundler-live, quota-redeploy, R-23 closure,
  full-stack, live-target-call, scoped-authorization,
  native-willpay-adapter, and the Dec-15 M/F extended-proof
  (`native-proof-extended/`, `native-proof-extended-f/`), Dec-16
  decline-broadcast (`native-decline-broadcasts/`) and round-3
  (`native-round3/`) evidence dirs, copied byte-identical from the
  repo `evidence/` tree
- `submission/` — 12 submission-preparation files (form paste source `FORM_TRACK1_FROZEN.md`, form draft,
  checklists, runbook, owner pack; preparation only, form not sent)
- `deployment/` — all six deployment record copies (byte-identical to repo-root `deployments/`, incl. `native-sponsor.json`; `atlantic-testnet.json` covers singleton + per-policy unit) + provenance note (7 files)
- `screenshots/` — 35 PNGs (23 numbered + 6 final + 5 Frost Blue + playground-full.png) + screenshot-report.json (36 files)
- Total: 155 files (154 listed in MANIFEST.md + MANIFEST.md itself)

`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md` (route/deadlines/readiness) is in
the bundle top level. `FINAL_SUBMISSION_SUMMARY.md` and the 6 `final-*.png` screenshots
(3 live read-only Atlantic captures at block 34,403,936 via a local
read-only RPC proxy + 3 DEMO-labelled finals) were added to the bundle
by the coordinator at integration. Source code itself is not in the
bundle —
it travels by repo link or archive once the owner chooses the route
(see `SOURCE_REFERENCE.md`).

## Secret scan

Re-run 2026-12-16 (bug-hunt round 2, after the bundle evidence
completion) over all 119 bundle text files of the 155-file bundle
(non-printing credential-value pattern scan; hit counts only, no
contents printed, logged, or saved): **0 hits**. (The earlier
Phase 8.5.91 Session 6 run covered the then-53 text files.)
Re-run before sending
if any bundle file changes. No
`.env`/credential files are in the bundle; the deployment record
contains only public on-chain addresses/IDs.

## Coordinator re-sync warning

Bundle files are copies. The bug-hunt round 2 docs/evidence pass
(2026-12-16: FAQ 21-tx heading, app recount arithmetic,
detector-feed scope, WCAG scope, bundle evidence completed with
the M/F/decline/round-3 dirs) was one re-sync round, not the last:
its SDK file count then was 56, since superseded — the current SDK
suite is 1,091/1,091 in **58 files** (published npm v0.1.35 suite
1,030/1,030, +61 repo-only). Later 2026-12-16 rounds re-synced the
mirrors again; `submission-bundle/MANIFEST.md` (head note + rows,
sizes + SHA-256) records the latest sync state. If any source
changes afterwards, re-copy and regenerate the manifest again
before sending.
