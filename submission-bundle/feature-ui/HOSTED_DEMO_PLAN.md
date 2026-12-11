# Hosted Demo Plan (prepared, NOT deployed — owner decision)

Status: plan only. Nothing is hosted. Deployment requires explicit
owner approval; this document exists so approval can be one tap.

## Recommendation

GitHub Pages from the existing public repo
(https://github.com/Nsarosh/gaspass), serving the dashboard app build
(`app/`, Vite static output) read-only.

## Exact steps (on owner approval, ~1 hour)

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

## Decision needed from owner

Host (GitHub Pages, steps above) or submit with demo video +
screenshots + local-run instructions only. Current submission is
complete without a hosted demo; this is polish, not a gap in
evidence.
