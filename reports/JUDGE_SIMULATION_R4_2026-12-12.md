# Judge simulation — Round 4 (2026-12-12, from the public repo)

Method: simulated a judge starting from the public repo
(https://github.com/Nsarosh/gaspass, `main` at Round 3 HEAD
`76c3da0`) at the three advertised budgets. Clone measured ~29 s;
cold `./judge-repro.sh` (fresh worktree, no `sdk/node_modules`,
Node v24.22.1) PASS in 24 s elapsed (6/6 steps: environment, SDK
install, quickstart, curated tests, preflight parity, claims +
willPay matrix 45/45 + 6/6). Monitor suite re-run: 60 tests, OK.
Relative-link check over README / EVALUATOR_CHECKLIST / QUICKSTART /
FINAL_FORM_DRAFT: no broken relative links.

## 5-minute path
Boundary table → judge-repro → spot-check hash → LIMITATIONS fits
easily (clone+repro ≈ 1 min). Friction found and fixed:
1. **Node floor stated three ways** — "Node ≥ 20" (README top,
   evaluator, QUICKSTART, FAQ, form draft) vs the actual
   judge-repro/engines floor **≥ 20.19**. A judge on Node 20.0–20.18
   following the top instruction would fail the environment check.
   Fixed to ≥ 20.19 everywhere on the judge path (app ≥ 22.18 kept
   distinct).
2. **Stale demo staleness paragraph** — README still described the
   v3 recording (counts 1,527/301/307) directly under the v5 demo
   line, and the judging table said "demo v4". Rewritten to v5 with
   its disclosed recording counts (SDK 426, npm v0.1.0 vs current
   445 / v0.1.2).
3. **Root Markdown count** "219" → actual 222.

## 15-minute path
Hosted demo + architecture + deployment/AI sections: no broken
links. Friction found and fixed:
4. **Wrong SDK package name on copy-paste surfaces** — README and
   QUICKSTART integrate snippets and the dashboard SDK-reference
   snippets (`app/src/data/sdkReference.ts`) imported/installed
   `@pharos-gaspass/sdk`, which is not the published package.
   Corrected to `gaspass-sdk` (exports `GasPass`,
   `activateSponsorshipOnce`, `discoverEligiblePolicies`,
   `pharosAtlanticChain` verified in `sdk/src/index.ts`).

## 60-minute path
Full suites + evidence + threat model. Friction found and fixed:
5. **Monitor count 60/59 vs 60/60** — README, evaluator header,
   LIMITATIONS and the form draft said 60/59; the evaluator table,
   bundle manifest and a fresh re-run (60 tests, OK) say 60/60.
   Corrected to 60/60 everywhere judge-facing.

## Organizer reply + competitor delta (same round)
- Gmail read-only check 2026-12-12 ~05:23 Asia/Dhaka: organizer
  email sent ~03:22 Asia/Dhaka to code@pharos.xyz; **no reply yet**
  (only the sent message and npm publish notices match
  pharos/GasPass queries). Nothing sent this round.
- Competitor delta re-scan: zero movement (union 38, headline 31,
  latest competitor push still 2026-12-11T19:01:08Z; ours is now
  the most recently pushed). Detail appended to
  `reports/COMPETITOR_SCAN_2026-12-12.md`.

## Form rehearsal pack
`docs/submission/FINAL_FORM_DRAFT.md` header + verification block
updated (reply status, Node floor, monitor count);
`SUBMISSION_DAY_RUNBOOK.md` refreshed (base HEAD `76c3da0`, demo v5,
organizer email marked sent with no-reply re-check, bundle 133
files). Owner placeholders (team/contact/Discord/Telegram/track/
registration) remain owner-only — not guessed. **Form NOT
submitted; no email sent; no spend.**
