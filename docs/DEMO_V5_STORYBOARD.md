# GasPass demo v5 — storyboard + script (rendered + uploaded 2026-12-12)

Status: **rendered, QA'd, and uploaded 2026-12-12** (owner-approved):
https://github.com/Nsarosh/gaspass/releases/tag/demo-v5 — direct asset
`gaspass-demo-v5.mp4`, 15,116,457 bytes, sha256 `e606464d36fa925d34b01d403f1dd917b2876a3012749c3a1cc0c780077ac227`,
164 s, 1920×1080, 60 fps, burned-in captions + mov_text track +
`captions-v5.srt` sidecar. Logged-out release page HTTP 200 and asset
range HTTP 206 verified; full decode clean; subtitle track matches
the SRT sidecar; stale-number and secret scans clean. Demo v4 remains
as history. Two caption beats were corrected at render time against
merged HEAD `5f22cb6` (scene 6 forecast/optimizer, scene 11 R-23
closure unit, scene 16 R-23 closed-scoped) — the table below carries
the rendered captions.

Why v5: counts and surface changed after the v4 render — Foundry
1,680 → **1,830**, SDK 315 → **426**, app **832**, `gaspass-sdk`
**published on npm (v0.1.0)**, agent-scoped sponsorship live on the
proof/full-stack units, and a real Slither run triaged
(`docs/STATIC_ANALYSIS_REPORT.md`). v5 exists to stop citing stale
numbers, not to upgrade any limitation into a feature.

## Format (same identity as v4)

1920×1080, 60 fps, Frost Blue `#4BC4DE`, burned-in captions +
embedded subtitle track + SRT sidecar, synthesized sound only, no
voiceover, no screenshot presented as live state (dashboard scene
labelled "illustrative render" on screen). Target runtime ≈ 2:44
(164 s, 17 scenes). Every number below must be re-verified against
the merged HEAD at render time; if a count moved, the caption moves
or the render waits — never render a number from this file blind.

## Scenes

| # | Time | On-screen title | Caption (exact) |
|---|---|---|---|
| 1 | 0:00–0:08 | Bounded gas sponsorship, verifiable evidence. | GasPass — gas-sponsorship infrastructure for Pharos Atlantic, chain 688689, on the canonical ERC-4337 EntryPoint v0.7.0. |
| 2 | 0:08–0:18 | Gas is charged by gas_limit, not gas used. | On Pharos, gas is charged by gas_limit, not gas used — so a sponsor's exposure is whatever limits a UserOp declares, until GasPass caps it at validation. |
| 3 | 0:18–0:28 | Sponsor funds a policy. Contracts enforce the bounds. | Contracts enforce it: registry and quota engine hold the ledgers; the sponsor funds a bounded policy, and the UserOp travels to the paymaster. |
| 4 | 0:28–0:37 | The last point an oversized charge can be refused. | Validation is the last point an oversized charge can be refused: declared gas, spend cap, quota and allowlists — then postOp settles reserve-inclusively. |
| 5 | 0:37–0:47 | Live chain reads by default. UNKNOWN stays UNKNOWN. | The hosted dashboard opens with live read-only Atlantic chain reads. Unavailable data shows UNKNOWN — never fake live, never zero-as-healthy. |
| 6 | 0:47–0:57 | Deterministic risk signals, evidence-linked. | The AI Intelligence Suite: deterministic risk signals, runway forecast from observed spend only, and a recommend-only policy optimizer — no LLM connected, nothing signs or transfers. |
| 7 | 0:57–1:06 | Bounded log scan, labelled window. | Live sponsorship event monitoring scans paymaster, registry, defender and EntryPoint logs in-browser over a bounded 10,000-block window — no hosted backend or indexer. |
| 8 | 1:06–1:17 | Verified against the official ChallengeSponsor. | Boundaries verified against the official ChallengeSponsor: boundary A reverted yet kept its reserve; control B succeeded. Sender paid zero in both. |
| 9 | 1:17–1:27 | One command. No network, no wallet, no signing. | Verify it yourself, offline: exact edge Decision 0; one wei over, Decision 9, shortfall 100,000 wei; gasLimit 300,001, Decision 8. |
| 10 | 1:27–1:36 | Wei-exact. No tolerances. | Simulation parity and wei-exact receipt reconciliation — and tamper with the quota by a single wei, and the verdict flips to mismatch. |
| 11 | 1:36–1:47 | Four topologies live. Scope where it is proven. | Deployed on Atlantic: singleton, per-policy unit, scoped proof unit, and full-stack unit — plus the latched R-23 closure unit, streams ON there only. |
| 12 | 1:47–1:58 | Five UserOps. Accounting identity I1 wei-exact. | Five live UserOps: op1 failed AA95 and was diagnosed; op2 to op5 succeeded, op4 and op5 real target calls — I1 wei-exact on every settled op. |
| 13 | 1:58–2:08 | Scope discrimination live, then a sponsored run(1). | Op5: sponsor-signed grant registered, in-scope accepted and out-of-scope reverted live, then a sponsored run(1) via direct handleOps — settled 923,845 gwei, I1 wei-exact. Bundler transport unproven. |
| 14 | 2:08–2:18 | Agent-scoped sponsorship. Bounded by signed scope. | Agent-scoped sponsorship: a sponsor-signed grant bounds an agent to named targets and selectors, with expiry — enforced live on the proof and full-stack units. Singleton and unit remain scope-blind. |
| 15 | 2:18–2:27 | Every number checkable from a clean clone. | Proof, re-runnable: Foundry 1,830 passed, 0 failed, 0 skipped; SDK 426 of 426; app 832 of 832; detector 420, intelligence 40, monitor 60. |
| 16 | 2:27–2:37 | What is not claimed. | Limitations, disclosed: R-23 closed-scoped on the latched closure unit only, legacy units OPEN-unarmed; maximal QuotaEngine advisory-only; no public bundler; Slither triaged, no external audit. |
| 17 | 2:37–2:44 | Bounded sponsorship. Verifiable evidence. | Bounded sponsorship, verifiable evidence. Install gaspass-sdk from npm, clone the repo, run the quickstart, and check every number yourself. |

## On-screen payloads (per changed scene)

- Scene 1 pills: `ERC-4337 EntryPoint v0.7.0` · `npm: gaspass-sdk` ·
  `Demo v5`.
- Scene 14 cards: `Signed grant` (target + selector scope) ·
  `Expiry` (clamped at validation) · `Out-of-scope` (reverts live) ·
  `Scope-blind` (singleton + unit, disclosed).
- Scene 15 stats: `1,830` Foundry /0/0 · `426/426` SDK · `832/832`
  app · `420 · 40 · 60` detector·intel·monitor. Footer must carry the
  merged HEAD short hash at render time (fill in then, not now).
- Scene 16 cards: `R-23 closed-scoped` (closure unit latch on, streams ON there only; legacy OPEN-unarmed) · `Advisory-only` maximal
  QuotaEngine · `Slither triaged` 1 High false-positive in context +
  21 Medium, no contract change · `No external audit` agent audits
  only.
- Scene 17 lines: `npm install gaspass-sdk` ·
  `github.com/Nsarosh/gaspass` · `nsarosh.github.io/gaspass`.

## Render + QA checklist (coordinator, after merge)

1. Re-verify every count/claim above against merged HEAD (Foundry,
   SDK, app, detector, intelligence, monitor; npm version live on
   the registry; Slither wording vs `docs/STATIC_ANALYSIS_REPORT.md`).
2. Render 1920×1080/60, captions burned in + subtitle track + SRT
   sidecar generated from the exact captions above.
3. QA: full decode clean; contact sheet per scene; stale-number scan
   (1,680 / 315 / 735 must be absent); secret scan; duration and
   file size recorded; sha256 recorded in `docs/DEMO_SCRIPT.md`.
4. Upload only on the owner's go (already given for v5 per mission
   brief; coordinator uploads after merge), then update README, FAQ,
   and `docs/DEMO_SCRIPT.md` v4 → v5 in the same change. Until then,
   v4 stays the cited recording everywhere.
