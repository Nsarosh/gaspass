# GasPass — Feature-Freeze Checklist (before the Dec 19 deadline)

**Binding deadline: Sat 19 Dec 2026, 21:59 Asia/Dhaka**
(23:59 UTC+8). **Submission status: NOT submitted yet.**
Working plan in the repo docs: submission-ready Tue 15 Dec, submit
Fri 18 Dec after the screenshot + owner-go gate, Sat 19 Dec kept as
buffer. Submitting earlier than 18 Dec is an owner decision, not
assumed here. This file is an internal operations checklist; it is
not part of the judge-facing submission bundle and nothing in it
authorizes a form submit, email, wallet action, transaction, npm
publish, or deploy — each of those still needs its own explicit
owner approval.

## The one story (form = README = site)

Every judge-facing surface must tell the same story, with the same
numbers and links. If any surface disagrees, fix the surface — do
not paste around it.

- **Track (only correct selection):** `Custom willPay Policy Contract`
  (Track 1, primary). The preflight guard/monitor (SDK simulation,
  CLI, detector/monitor) and the ERC-4337 paymaster system are
  supporting components, not the selected track.
  `FORM_TRACK2_FROZEN.md` is superseded-but-kept history; never paste
  from it.
- **Only paste source for the form:** `FORM_TRACK1_FROZEN.md`
  (short paste blocks), backed by the full-length
  `FINAL_FORM_DRAFT.md`. Do not paste form text from
  `SUBMISSION_CHECKLIST.md`, old previews, screenshots, or memory —
  those summarize and can lag. Copy blocks, never retype hashes,
  addresses, or counts.
- **Native proof:** organizer locked 205 PROS 2026-12-13 for native
  sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (cap 10 gwei,
  lock tx
  `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`,
  block 34,574,573); boundary `run(0)` status 0 and control `run(1)`
  status 1, sender delta 0 wei on both (locked then
  204.999772581 PROS on 2026-12-13); extended 2026-12-15 to
  21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3; F: 18 landed of 20
  attempts, two FC10 TX_OVER_SIZE rejections never landed, FC3
  runner crash reconciled read-only, not retried), sender delta
  0 wei on all 21, cumulative fees 0.002149196 PROS, locked now
  204.997850804 PROS wei-exact (≈99.99895% returnable), sender
  budgets 0/0 (fail-closed), 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Demo v13
  predates the M/F extensions (stale for native counts; no demo
  v14 uploaded as current). Re-verify the locked balance on-chain at
  fill time and state the fill-time amount + block exactly.
- **Current counts (2026-12-15):** Foundry 1,954/0/0 · SDK 1,030/1,030 ·
  app 1,897/1,897 · detector 397/397 ·
  monitor 76/76 · claims 99/99 (99 checks over 20 claims) ·
  Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1; 18 UI checks —
  a different set from claims 99/99, do not add them together) ·
  npm `gaspass-sdk` v0.1.34 · demo v13. Any different count must be
  labelled historical (recording/deployment time) on the same line.
- Sync note (2026-12-16): the counts in this document were synced on 2026-12-16 (app 1,897/1,897; npm `gaspass-sdk` v0.1.34, published suite 999/999; repo suite 1,030/1,030 (+31 repo-only bug-hunt regression tests not yet published; a future publish is a separate decision)); the 2026-12-15 date above is the native-proof/status date, not the count-sync date.
- **Canonical links:** repo https://github.com/Nsarosh/gaspass ·
  hosted demo https://nsarosh.github.io/gaspass/ · demo video
  https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 ·
  submission form https://forms.gle/MZh3wVj4VYKg8qb36 ·
  registration form https://forms.gle/7hU3vY5B9r3NMEKi7 ·
  chain Pharos Atlantic testnet, chain ID 688689.
- **Site judge path (same order everywhere — site rail, README,
  form draft §10, evaluator checklist):**
  1. **Overview** — https://nsarosh.github.io/gaspass/#/overview
     (what GasPass is, current state, 205 PROS locked);
  2. **Proof & Verification / Verify-All** —
     https://nsarosh.github.io/gaspass/#/proof (17 PASS / 0 FAIL /
     1 N/A for the historical failed Op1; +1 gwei tamper flips
     exactly 3 checks to FAIL);
  3. **Developer Hub** —
     https://nsarosh.github.io/gaspass/#/developer (SDK quickstart,
     preflight, playground simulation).
  Then `./judge-repro.sh` from a fresh clone and
  `docs/LIMITATIONS.md` (no public bundler, no external audit).

## Freeze rules (from freeze point until after submission)

The owner sets the freeze point; the repo plan implies ready
15 Dec / submit 18 Dec. From the freeze point:

- [ ] No new features, contract changes, redeployments, npm
      publishes, or demo re-renders/uploads without a fresh explicit
      owner decision. Evidence in the form is pinned to current
      addresses, hashes, counts, and links.
- [ ] Allowed without a new decision: bug fixes that do not change
      claimed behaviour, doc/count/link sync, and gate fixes — each
      landed with the gates below green and every affected surface
      (form draft, frozen Track 1 variant, README, site copy, bundle
      mirrors) updated in the same pass.
- [ ] If a count, version, link, or hash changes anywhere, sweep all
      of: `README.md`, `docs/submission/FINAL_FORM_DRAFT.md`,
      `docs/submission/FORM_TRACK1_FROZEN.md`,
      `docs/EVALUATOR_CHECKLIST.md`, `SUBMISSION_CHECKLIST.md`,
      site copy under `app/src/`, and the `submission-bundle/`
      mirrors (+ `MANIFEST.md` rows for changed bundle files).
      Historical/recording-time mentions stay labelled historical.
- [ ] After submission: no repo change that alters evidence or
      numbers without owner approval; polish must not contradict
      the submitted text (runbook Phase 5).

## Owner-only items still open

- [ ] **Registration Discord + Telegram usernames** — still missing;
      owner supplies them (never guess). Registration status itself
      is unconfirmed in the repo: confirm whether registration was
      submitted, and with which email, name/team, GitHub URL,
      Discord, Telegram, and address-pack-vs-BYO choice. Form
      identity fields must match registration.
- [ ] Team/name, contact email, GitHub profile URL placeholders in
      `FINAL_FORM_DRAFT.md` §13 filled from owner-supplied values.
- [ ] Owner approves the exact final wording (frozen draft commit
      recorded in the submission log).
- [ ] **Final submission screenshot + owner go (hard gate):** fill
      the live form, screenshot every filled section including the
      track selection (`Custom willPay Policy Contract`) and
      identity fields, show the screenshots to the owner, and submit
      only after the owner's explicit final go. Silence is not
      approval. Any owner-requested edit is made, re-screenshotted,
      and re-confirmed. `SUBMISSION_PREVIEW.png` is a rehearsal
      preview, not a substitute for the live-form screenshot.
- [ ] Never fill any field asking for a private key, seed phrase,
      or password.

## Pre-submit verification (runbook Phase 1, summarized)

- [ ] Repo public logged-out, default branch `main`, README renders;
      record the exact submitted HEAD (no unpushed commits the form
      text depends on). If HEAD moved since the draft froze,
      re-check every number/hash in the draft against the new HEAD.
- [ ] **CI green on the submitted HEAD** (GitHub Actions `ci.yml`
      all gating jobs) and **Pages deploy green** (`pages.yml`);
      hosted site loads logged-out at https://nsarosh.github.io/gaspass/
      and the judge path Overview → Proof/Verify-All → Developer
      Hub works end to end (Verify-All 17 PASS / 0 FAIL / 1 N/A).
- [ ] Local gates green at the submitted HEAD:
      `node scripts/verify-claims.mjs` (claims 99 pass, 0 fail),
      `python3 scripts/check_doc_claims.py`,
      `node scripts/check-doc-consistency.mjs`,
      `./judge-repro.sh` from a fresh clone (7/7 PASS, exit 0).
- [ ] Every pasted URL opened logged-out (repo, demo-v13 release +
      direct asset, hosted demo, forms); tx hashes and addresses
      checked character-for-character against the evidence files;
      locked balance re-verified on-chain at fill time (amount +
      block recorded).
- [ ] Bundle mirrors match their sources and `MANIFEST.md` rows
      match files on disk, or the bundle is not referenced/attached
      and submission proceeds from the repo draft only.
- [ ] Secret scan re-run over changed files: 0 hits (counts only,
      never print matched content).
- [ ] Live-form recon (read-only first): actual fields, order,
      required markers, character limits, sign-in identity mapped
      to draft blocks; no `[...]` placeholders remain in the filled
      form; no stale dates or exaggerated claims
      ("production-ready", "fully secure", "externally audited").

## Submit + after (runbook Phases 4–5)

- [ ] Submit once (no double-click; on a hang, wait and check for a
      confirmation email before any retry — a duplicate response
      could be scored as a separate or invalid entry).
- [ ] Screenshot the confirmation page; record date/time (Dhaka +
      UTC), submitting identity, track, repo HEAD, demo/hosted
      URLs, response ID if shown, and the exact text pasted per
      field (or frozen draft commit + deviations) in
      `docs/submission/SUBMISSION_LOG.md`.
- [ ] Vault stays active until judging ends; remaining PROS then
      return to the Event Treasury
      `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.
