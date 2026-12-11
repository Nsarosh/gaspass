# Hosted Demo Plan — DEPLOYED 2026-12-11

Status: **deployed** (Phase 8.5.99, owner-approved 2026-12-11
~19:56 Asia/Dhaka). Public URL: **https://nsarosh.github.io/gaspass/**
(GitHub Pages, build_type workflow, public, HTTPS enforced; Pages
deploy run 48797931096 success; logged-out index/assets verified
200). Read-only only. LIVE-default upgrade (owner-approved
2026-12-11): the hosted build defaults to live read-only Atlantic
RPC reads (chain 688689; `app/.env.production`), no wallet
connect/signing/transactions; demo/sample data is a Settings toggle,
DEMO-labelled, and a saved visitor choice wins over the default.
LIVE labels appear only where a value was actually read; RPC failure
shows NOT CONNECTED / UNKNOWN, never fake live. Stream/trust reads
report UNCONFIGURED (streams OFF, no TrustRegistry deployed) without
blocking core live reads; detector/D2 sections unavailable live (no
detector feed); deployment record labelled historical, separate
from live reads. Not a live-health guarantee. The plan
below is kept as the deployment record; steps 1–4 are done (step 3
console-error/mobile-render visual check remains a browser check).

## Recommendation

GitHub Pages from the existing public repo
(https://github.com/Nsarosh/gaspass), serving the dashboard app build
(`app/`, Vite static output) read-only.

## Exact steps (executed 2026-12-11)

1. Add a Pages workflow (`.github/workflows/pages.yml`): Node 22,
   `npm --prefix app ci`, `npm --prefix app run build`, upload
   `app/dist` as Pages artifact, deploy. Trigger: manual
   (`workflow_dispatch`) plus pushes to `main` if owner wants
   auto-updates.
2. Enable Pages in repo settings (source: GitHub Actions) — owner
   account action, or via API with the saved login.
3. Verify the public URL logged-out: dashboard loads, trust axes
   render, DEMO/UNKNOWN labelling intact, no console errors.
4. Add the URL to README, `docs/submission/FINAL_FORM_DRAFT.md`
   hosted-demo field, `SUBMISSION_CHECKLIST.md`, bundle mirrors;
   commit + push; re-verify CI.

## Honesty constraints (non-negotiable)

- The hosted dashboard must keep its existing labelling: demo/sample
  data marked DEMO, historical deployment record marked historical,
  configured-address UNKNOWN shown as unknown, monitor snapshot dated
  — never presented as a live feed or live health.
- No wallet connect, no signing, no transactions from the hosted
  page; read-only only. Any live RPC reads must be labelled with
  block height and chain 688689, with rate-limit failure shown as
  unavailable, never as zero.
- If live reads prove flaky under public traffic, ship the
  demo-data build instead and label it as such.

## Risks

- Public surface: another URL judges can open — labelling above is
  the mitigation; a broken/stale hosted page scores worse than none,
  so verify before adding the URL anywhere.
- RPC rate limits on shared public endpoints; mitigated by
  demo-data default or cached snapshot with provenance.
- Maintenance: every `main` push redeploys if auto-trigger enabled;
  manual trigger avoids surprise changes near submission.

## Decision (resolved)

Owner approved GitHub Pages hosting 2026-12-11; deployed same day
at https://nsarosh.github.io/gaspass/. The submission was already
complete without it; this is polish, not a gap in evidence.
