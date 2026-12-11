# Demo v5 — plan/storyboard only (NOT rendered, NOT uploaded)

Prepared 2026-12-12 (Sergeant S3b). Owner approval required before any
render upload or release; until then cite demo v4
(https://github.com/Nsarosh/gaspass/releases/tag/demo-v4) with its
staleness note. No upload was performed for this plan.

## Staleness assessment of v4 (material — v5 recommended if time allows)

| Item | v4 recording | Current | Delta |
|---|---|---|---|
| Foundry | 1,680/0/0 | 1,830/0/0 | +150 |
| SDK | 315/315 | 426/426 | +111 (+4 scoped-grant, +32 bundler-mock, +21 agent-scoped, +23 runway-forecast, +28 policy-optimizer, +3 stream-checkpoint) |
| App | 747/747 | 832/832 | +85 (+54 uxFeatures, +19 uxAudit, +12 runway; hardening recount 83→93 and optimizer 19→21 are suite-sum corrections within that delta) |
| Detector/intelligence/monitor | 420/40/60 | 420/40/60 | — |
| npm | not published | `gaspass-sdk` v0.1.0 published, `npx gaspass-preflight` | new beat |
| Organizer email | not sent | sent 2026-12-12 to code@pharos.xyz, reply pending | status line only; do not present as approval |
| Credibility | — | Slither triage (1H FP in context + 21M), claims verifier 45/45 (14 claims) | new beat |

Verdict: counts changed materially and a headline distribution channel
(npm) is missing from v4, so a v5 re-render is worth it **if** it does
not displace submission-day rehearsal; v4 remains honest with the
staleness disclosure in `docs/DEMO_SCRIPT.md` / form draft §6A.

## Storyboard (≤2:45, 1080p60, captioned, synthesized sound, no voiceover — same format as v4)

1. **0:00–0:20 Problem:** Pharos charges by declared `gas_limit`;
   sponsor exposure = declared limits. GasPass one-liner + chain 688689.
2. **0:20–0:50 Guard:** `npx gaspass-preflight` exact-edge accept
   (Decision 0) → +1 wei reject (Decision 9, shortfall 100,000 wei);
   `npm install gaspass-sdk` v0.1.0 on screen.
3. **0:50–1:25 Boundary evidence:** kata cases A/B — tx
   `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`
   (status 0, quota reserved) and
   `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`
   (status 1); sender delta 0 both.
4. **1:25–1:55 Live proof:** five UserOps op1–op5, I1 wei-exact on four
   successes, op1 AA95 disclosed; op5 full-stack scoped grant via
   direct `handleOps` (bundler unproven, labelled).
5. **1:55–2:20 Dashboard:** hosted LIVE read-only demo, trust axes,
   UNKNOWN never rendered healthy; AI suite rule-based score label.
6. **2:20–2:45 Verify + limits:** `./judge-repro.sh`,
   `node scripts/verify-claims.mjs` 45/45, current counts
   (Foundry 1,830/0/0 · SDK 426/426 · app 832/832 · detector 420 ·
   intelligence 40 · monitor 60), honest limits card (R-23 closed-scoped — closure unit only, legacy OPEN-unarmed, no external audit, native willPay parity-only,
   organizer reply pending).

## Production checklist (owner-gated)

- [ ] Owner approves v5 render + upload (release tag `demo-v5`).
- [ ] Re-verify every on-screen count/hash character-for-character
      against `evidence/claims.json` at render time; freeze counts in
      captions + SRT sidecar.
- [ ] Secret scan + full-decode QA, stale-number grep (1,680 / 315
      must be absent except in a labelled history line, if any).
- [ ] Logged-out release page + asset range check after upload.
- [ ] Update form draft §6A, README, `docs/DEMO_SCRIPT.md`,
      `docs/EVALUATOR_CHECKLIST.md` in the same commit as the upload
      announcement; keep v4 cited as history.
