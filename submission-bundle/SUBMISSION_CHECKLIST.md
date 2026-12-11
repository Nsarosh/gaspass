# GasPass — Submission Checklist (Phase 8.5.85, preparation only)

The send-ready bundle is `submission-bundle/` in this worktree (see its
`README.md` and `MANIFEST.md`; a copy of this checklist is inside it).
It is assembled so the submission can be sent **within minutes** once
the route is confirmed.

**The route itself is UNVERIFIED**: no competition link, deadline,
eligibility rule, or submission format has been confirmed, and none is
invented here. Nothing has been submitted, uploaded, pushed, deployed,
or spent in preparing this package.

Status key: **ready** = in the bundle / done · **needs-user** = owner
decision or action required · **needs-Code-Cao** = fact only the Pharos
DevRel contact can supply.

## The two hard gates (both must clear before anything is sent)

| Gate | Status | What clears it |
|---|---|---|
| **B3 — competition route** | **needs-Code-Cao** | Code Cao supplies the competition link, deadline, eligibility, and exact submission format/fields. Until then there is nowhere verified to send this package. |
| **Final go + screenshot** | **needs-user** | Owner sees a screenshot of exactly what will be sent and gives the explicit final go-ahead. No submission without it, per standing boundary. |

## Likely required formats → status

| Likely requirement | Status | Where / what remains |
|---|---|---|
| Project summary / description | ready | `submission-bundle/SUBMISSION_README.md` (deployment, live proof, features, audit outcome, honest limitations). |
| Documentation pack | ready | `submission-bundle/EVIDENCE_PACK_INDEX.md`, `PROJECT_README.md`, `feature-ui/` (14 docs: feature expansion, QuotaEngine + Authorization specs, SDK readme + integration guide, dashboard guides, UI/UX trust overhaul report, UI design system, accessibility, UI tests, frontend architecture, component inventory). |
| Audit / security evidence | ready | `submission-bundle/audit/` (9 deliverables incl. Phase 8.5.84 elite hardening report: 42 findings, 34 fixed, 0 CRITICAL / 5 HIGH). Audit-time docs are preserved as history; owner decisions of 2026-12-11 supersede MED-1/QuotaEngine statuses. |
| Screenshots | ready | `submission-bundle/screenshots/` — full current set of 23 PNGs (dark/light/mobile) + `screenshot-report.json` (report covers shots 01–21; 22–23 noted in bundle README). |
| Deployment proof (addresses, chain, verification) | ready | `submission-bundle/deployment/atlantic-testnet.json` (filled verified record copy, commit `91998ce`) + `DEPLOYMENT_RECORD_NOTE.md`; singleton + unit addresses and op1–op3 proof in `SUBMISSION_README.md`. Pharos Atlantic 688689, historical VerifyDeployment 24/0/0. |
| Test evidence | ready | `submission-bundle/audit/TEST_EVIDENCE.md` + 8.5.84 report: Foundry 1,469/56/2 (56 known baseline failures, disclosed), SDK 185/185, app 288/288, detector 377/377, monitor 38/38, WCAG 2.2 AA. |
| Source snapshot reference | ready | `submission-bundle/SOURCE_REFERENCE.md` — branch `phase-8577-nemotron-audit`, HEAD `f56148a`. |
| Repository link | **needs-user** | **No git remote exists** (verified `git remote -v` empty). Owner must host/provide a remote and approve any push before a repo link can be given. No account created, nothing pushed. |
| Demo video | **needs-user** | No demo video exists in the tree (searched: no .mp4/.mov/.webm). Owner decision: record one, or submit without if the confirmed format allows. The 23 screenshots + dashboard guide are the current visual evidence. |
| Live demo URL (hosted dashboard) | **needs-user** | Dashboard runs locally; no hosted URL exists. Only needed if the confirmed format asks for one — owner decides whether to host. |
| Submission link / form / deadline / eligibility / required fields | **needs-Code-Cao** | UNVERIFIED (gate B3 above). Do not invent. Ask Code Cao. |
| Form fields (see draft values below) | **needs-Code-Cao** + needs-user | Exact field list unknown until route confirmed; draft text below can be pasted once known. Owner supplies personal/team details and approves wording. |
| License | **needs-user** | No LICENSE file in the tree. Only needed if the route requires one (e.g. public repo); owner picks the license. |
| Final go-ahead + pre-submission screenshot | **needs-user** | Hard gate above. |
| Disclosed residuals acknowledged | ready (disclosed) | R-23 OPEN; QuotaEngine fully-configured advisory-only; MED-1 B-1:1 accepted; streams OFF; timelock undeployed; no screen-reader session. All in `SUBMISSION_README.md` "Honest limitations". Owner weighs R-23 at submission time. |

## Draft form-field values (paste-ready once fields are known)

Drafts only — owner approves final wording; nothing here asserts a
route, deadline, or eligibility.

- **Project name:** GasPass
- **Tagline (draft):** Reusable ERC-4337 gas sponsorship for Pharos
  Atlantic — per-policy caps, reservations, self-defending controller,
  wei-exact postOp accounting.
- **Short description (draft):** GasPass is gas-sponsorship
  infrastructure for the Pharos Atlantic testnet (chain ID 688689),
  built on the canonical ERC-4337 EntryPoint v0.7.0. A sponsor funds a
  paymaster policy; user operations are sponsored under per-policy
  caps, reservations, and a self-defending controller, with exact
  postOp accounting. Singleton and per-policy unit paymasters are live
  and funded; live sponsored operations are proven with the accounting
  identity exact to the wei.
- **Long description:** lift from `submission-bundle/SUBMISSION_README.md`
  ("What GasPass is" + features + limitations).
- **Chain / network:** Pharos Atlantic testnet, chain ID 688689.
- **EntryPoint:** `0x0000000071727De22E5E9d8BAf0edAc6f37da032`
  (canonical ERC-4337 v0.7.0).
- **Singleton paymaster:** `0x1CD0503bacfa3De01239C38987308c718A67e50E`
- **Unit paymaster:** `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
- **Full address table:** `SUBMISSION_README.md` (registry, defender,
  NFT, reservation, policy IDs for both topologies) and
  `deployment/atlantic-testnet.json`.
- **Repository link:** needs-user (no git remote exists yet).
- **Demo video / live demo URL:** needs-user (none exists yet).
- **Team / contact / socials:** needs-user (owner supplies; not in the
  bundle).
- **Tech stack / categories:** Solidity + ERC-4337 paymaster, TypeScript
  SDK, React dashboard — confirm against the form's own categories once
  known (needs-Code-Cao for the category list).

## Bundle contents (summary)

Full list with sizes and SHA-256 hashes: `submission-bundle/MANIFEST.md`.

- Top level: README, SUBMISSION_README, EVIDENCE_PACK_INDEX,
  SUBMISSION_CHECKLIST (copy of this file), SOURCE_REFERENCE,
  PROJECT_README, MANIFEST
- `audit/` — 9 audit/hardening deliverables (incl. SUBMISSION_READINESS)
- `feature-ui/` — 14 feature/UI/SDK docs
- `deployment/` — verified deployment record copy + provenance note
- `screenshots/` — 23 numbered PNGs + 6 final PNGs + screenshot-report.json

`FINAL_SUBMISSION_SUMMARY.md` and the 6 `final-*.png` screenshots
(3 live read-only Atlantic captures at block 34,403,936 via a local
read-only RPC proxy + 3 DEMO-labelled finals) were added to the bundle
by the coordinator at integration. Source code itself is not in the
bundle —
it travels by repo link or archive once the owner chooses the route
(see `SOURCE_REFERENCE.md`).

## Secret scan

Run at packaging time over every text file in the bundle
(non-printing pattern scan; hit counts only, no contents printed,
logged, or saved). Result is recorded in the Phase 8.5.85 S2 report to
the coordinator; re-run before sending if any bundle file changes. No
`.env`/credential files are in the bundle; the deployment record
contains only public on-chain addresses/IDs.

## Coordinator re-sync warning

Bundle files are copies. `SUBMISSION_README.md`,
`EVIDENCE_PACK_INDEX.md`, and `SUBMISSION_READINESS.md` were copied into
the bundle last in the S2 workflow; if they (or any other source) change
afterwards, re-copy the changed files into the bundle and regenerate
`MANIFEST.md` before the packaging commit and again before sending.
