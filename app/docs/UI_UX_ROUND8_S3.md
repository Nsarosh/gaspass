# UI/UX Round 8 — Sergeant 3 (app/docs)

Base: `a9e4021` (Round 7 integration). Branch: `10h-r8-s3`.
Scope: judge narrative landing polish, architecture diagram in-app,
FAQ/search, screenshots. No form/email/spend/deploy.

## What shipped

### 1. Judge narrative landing (`GasPass in 60 seconds`)
- Overview page-head rewritten as the one-line story (bound before
  execution, reconcile to the wei after), then a 3-act narrative card
  after the first-screen proof: **problem** (Pharos charges by declared
  `gas_limit`; no public bundler / published willPay interface) →
  **bound** (validation caps + gas bound + reservations, reserve-
  inclusive `postOp`, I1) → **proof** (5 live UserOps, op1 failure kept,
  `./judge-repro.sh`).
- Every act carries a **"Not claimed:"** boundary (organizer-gated
  native sponsorship; QuotaEngine advisory-only; direct `handleOps`,
  no indexer, testnet-only) and a link to the evidence.

### 2. Architecture diagram in-app (`How a sponsored operation flows`)
- 11 selectable component tiles in 5 flow columns: user/agent + SDK
  preflight → transport (direct `handleOps`) → EntryPoint v0.7.0 →
  paymaster / registry / quota / defender → target / detector /
  dashboard. Selecting a node (click or keyboard, `aria-pressed`)
  shows role, detail, labelled in/out edges, and its honesty boundary.
- Status is **text, never colour alone**: Live-proven / Local-mock-
  proven / Off-scoped (quota) / **Unproven live** (transport) /
  Read-only (detector, dashboard). R-23/streams scoping stays attached
  to the defender node; MED-1 bound to the paymaster node.
- Responsive: columns stack vertically with rotated connectors ≤900px.

### 3. FAQ + search (`Evaluator FAQ — search the answers`)
- 17 condensed answers (Why / How it works / Proof / Limits / Using
  it) from `docs/FAQ.md` + `docs/LIMITATIONS.md`; each names its source
  document and keeps its limitation attached (R-23, advisory-only,
  MED-1, no public bundler, no external audit, not production-ready).
- Deterministic offline search (`searchFaq`): tokenised AND matching
  with judge-vocabulary synonyms (`hacked` → compromised-key answer,
  `r-23`/`streams`, `install` → quickstart/npm), ranked question >
  keywords > category > answer, category chips, result count, honest
  empty state with clear action — never a guessed closest answer.
- Renders even when chain reads fail (outside the loading/error
  conditional), so a dead RPC still leaves the answers readable.
- Discoverability: 3 command-palette actions (narrative / architecture
  / FAQ, sessionStorage handoff across the lazy mount) and shareable
  deep links `#/overview?guide=narrative|architecture|faq&q=bundler`
  (same-page hash changes handled explicitly).

### Implementation notes
- Pure data + logic in `app/src/judgeGuide.ts` (no React/network),
  presentation in `app/src/components/JudgeGuide.tsx`, lazy-loaded
  from Overview: `JudgeGuide` chunk 27.5 kB (gzip 10.2 kB); shell
  imports only the event constants from `onboarding.ts`, so FAQ data
  stays out of the index chunk (index 153.5 kB).
- Docs: `docs/FAQ.md` intro points at the in-app FAQ/diagram/deep
  links; stale npm version in its first answer fixed `v0.1.0` →
  `v0.1.4`; app count updated there and in `proofEvidence.ts`.
  **Integration must propagate app 1,065 → 1,099 (19 → 20 suites)**
  through README/SUBMISSION_*/claims/bundle as in prior rounds.

## Bugs found and fixed during this round
1. FAQ/diagram data initially landed in the index chunk (shell imported
   the event constant from `judgeGuide.ts`) — constants moved to
   `onboarding.ts`; index 174.5 → 153.5 kB.
2. Axe `label-content-name-mismatch` on architecture tiles (aria-label
   diverged from visible text) — aria-label removed; visible text is
   the accessible name.
3. Guide deep link ignored on same-page hash change (component already
   mounted) — explicit `hashchange` listener; verified
   `?guide=faq&q=bundler` opens the no-bundler answer first.
4. Architecture last column clipped at desktop width — columns now
   shrink (`flex: 1 1 0; min-width: 0`) instead of forcing overflow.
5. FAQ card badge stretched vertically — card-head top-aligned in
   guide sections.

## Screenshots (`app/docs/screenshots/round8/`, demo-labelled)
Captured 2026-12-12 from a local production build, DEMO sample data
(labelled in-frame; narrative/architecture/FAQ content is static
documentation, identical in live mode — no live values are claimed):
- `judge-narrative-desktop-demo.png` (1440×900)
- `architecture-diagram-desktop-demo.png` (1440×900, transport node
  selected — "Unproven live" boundary visible)
- `faq-search-bundler-desktop-demo.png` (1440×900, via deep link)
- `architecture-mobile-demo.png` (390×844)
- `faq-search-mobile-demo.png` (390×844, `q=streams`, no overflow)

## Gates
- App suite: **1,099/1,099** (was 1,065; +34 `judgeGuide` checks:
  narrative boundaries, architecture integrity/statuses, FAQ sourcing,
  search ranking/synonyms/AND/empty, deep links).
- Typecheck exit 0; production build exit 0.
- Axe audit (demo, Overview desktop+mobile): **0 violations,
  0 horizontal overflow** (after fix 2 above).
