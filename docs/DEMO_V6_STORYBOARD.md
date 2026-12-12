# GasPass demo v6 — storyboard + script (rendered + uploaded 2026-12-12)

Status: **rendered, QA'd, and uploaded 2026-12-12** (owner-approved,
Round 9 Sergeant 2):
https://github.com/Nsarosh/gaspass/releases/tag/demo-v6 — direct asset
`gaspass-demo-v6.mp4`, 16,187,916 bytes, sha256 `ae668ce39fbec2f4c62a444c7a030579d903825623b4eba9f556f1b1e811b134`,
169 s (2:49), 1920×1080, 60 fps, burned-in captions + mov_text track +
`captions-v6.srt` sidecar. Logged-out release page HTTP 200 and asset
range HTTP 206 verified; full decode clean; subtitle track matches
the SRT sidecar; contact sheet reviewed; stale-number and secret
scans clean. Demo v5 remains as history.

Why v6: counts and surface changed materially after the v5 render —
Foundry 1,830 → **1,891**, SDK 426 → **517**, app 832 → **1,099**
(detector 420, intelligence 40 → **59**, monitor 60 → **71**),
`gaspass-sdk` v0.1.0 → **v0.1.5** on npm, plus three judge-facing
features v5 never showed: the EIP-5792 `wallet_sendCalls` helper
(scene 12; offline shape proof, live wallet interoperability not
claimed), explainable sponsor-risk indicators with no numeric score
(scene 6), and the Developer Playground labelled simulation
(scene 7). v6 exists to stop citing stale numbers, not to upgrade
any limitation into a feature.

## Format (same identity as v5)

1920×1080, 60 fps, Frost Blue `#4BC4DE`, burned-in captions +
embedded subtitle track + SRT sidecar, synthesized sound only, no
voiceover, no screenshot presented as live state (dashboard scene
labelled "illustrative render" on screen). Runtime 2:49 (169 s,
19 scenes). Every number was re-verified against HEAD `197068b`
(Round 8 integration) at render time.

## Scenes (exact rendered captions)

| # | Time | Scene | Caption |
|---|---|---|---|
| 1 | 0:00–0:07 | Gaspass · Pharos Atlantic · Chain 688689 — Bounded gas sponsorship, verifiable evidence. | GasPass — gas-sponsorship infrastructure for Pharos Atlantic, chain 688689, on the canonical ERC-4337 EntryPoint v0.7.0. |
| 2 | 0:07–0:16 | The Problem — Gas is charged by gas_limit, not gas used. | On Pharos, gas is charged by gas_limit, not gas used — so a sponsor's exposure is whatever limits a UserOp declares, until GasPass caps it at validation. |
| 3 | 0:16–0:25 | Architecture — Sponsor funds a policy. Contracts enforce the bounds. | Contracts enforce it: registry and quota engine hold the ledgers; the sponsor funds a bounded policy, and the UserOp travels to the paymaster. |
| 4 | 0:25–0:33 | Validation — The last point an oversized charge can be refused. | Validation is the last point an oversized charge can be refused: declared gas, spend cap, quota and allowlists — then postOp settles reserve-inclusively. |
| 5 | 0:33–0:42 | Dashboard · Frost Blue — Live chain reads by default. UNKNOWN stays UNKNOWN. | The hosted dashboard opens with live read-only Atlantic chain reads. Unavailable data shows UNKNOWN — never fake live, never zero-as-healthy. |
| 6 | 0:42–0:52 | Ai Suite + Sponsor Risk — Explainable risk. No score to hide behind. | Sponsor-risk indicators are explainable, with no numeric score: missing evidence stays UNKNOWN, a critical indicator is never averaged away, and every judgement shows its threshold and provenance. |
| 7 | 0:52–1:01 | Developer Playground — Try the ERC-7677 flow. Simulation, labelled. | The Developer Playground replays the SDK ERC-7677 handler, forecast and optimizer in-browser from typed assumptions — labelled simulation, no RPC, no wallet, nothing signed or sent. |
| 8 | 1:01–1:09 | Live Sponsorship Event Monitor — Bounded log scan, labelled window. | Live sponsorship event monitoring scans paymaster, registry, defender and EntryPoint logs in-browser over a bounded 10,000-block window — no hosted backend or indexer. |
| 9 | 1:09–1:19 | On-Chain Boundaries — Verified against the official ChallengeSponsor. | Boundaries verified against the official ChallengeSponsor: boundary A reverted yet kept its reserve; control B succeeded. Sender paid zero in both. |
| 10 | 1:19–1:28 | Verify Offline — One command. No network, no wallet, no signing. | Verify it yourself, offline: exact edge Decision 0; one wei over, Decision 9, shortfall 100,000 wei; gasLimit 300,001, Decision 8. |
| 11 | 1:28–1:36 | Reconciliation — Wei-exact. No tolerances. | Simulation parity and wei-exact receipt reconciliation — and tamper with the quota by a single wei, and the verdict flips to mismatch. |
| 12 | 1:36–1:46 | Eip-5792 Wallet Path · Sdk 0.1.5 — wallet_sendCalls, capability-checked first. | New in SDK 0.1.5: an EIP-5792 wallet_sendCalls helper — capability check first, never send unsponsored silently, sponsor hosts the ERC-7677 service, the wallet uses its own bundler. Offline shape proof; live wallet interoperability not claimed. |
| 13 | 1:46–1:56 | Deployed On Atlantic — Deployed topologies live. Scope where it is proven. | Deployed on Atlantic: singleton, per-policy unit, scoped proof unit, and full-stack unit — plus the latched R-23 closure unit, streams ON there only. |
| 14 | 1:56–2:06 | Live Proof — Five UserOps. Accounting identity I1 wei-exact. | Five live UserOps: op1 failed AA95 and was diagnosed; op2 to op5 succeeded, op4 and op5 real target calls — I1 wei-exact on every settled op. |
| 15 | 2:06–2:15 | Op5 · Grant + Handleops — Scope discrimination live, then a sponsored run(1). | Op5: sponsor-signed grant registered, in-scope accepted and out-of-scope reverted live, then a sponsored run(1) via direct handleOps — settled 923,845 gwei, I1 wei-exact. Bundler transport unproven. |
| 16 | 2:15–2:24 | Agent-Scoped Sponsorship — Agent-scoped sponsorship. Bounded by signed scope. | Agent-scoped sponsorship: a sponsor-signed grant bounds an agent to named targets and selectors, with expiry — enforced live on the proof and full-stack units. Singleton and unit remain scope-blind. |
| 17 | 2:24–2:33 | Proof, Re-Runnable — Every number checkable from a clean clone. | Proof, re-runnable: Foundry 1,891 passed, 0 failed, 0 skipped; SDK 517 of 517; app 1,099 of 1,099; detector 420, intelligence 59, monitor 71. |
| 18 | 2:33–2:42 | Limitations, Disclosed — What is not claimed. | Limitations, disclosed: R-23 closed-scoped on the latched closure unit only, legacy units OPEN-unarmed; maximal QuotaEngine advisory-only; no public bundler; Slither triaged, no external audit. |
| 19 | 2:42–2:49 | Gaspass — Bounded sponsorship. Verifiable evidence. | Bounded sponsorship, verifiable evidence. Install gaspass-sdk from npm, clone the repo, run the quickstart, and check every number yourself. |

## QA record

1. Counts/claims re-verified against HEAD `197068b` (Foundry
   1,891/0/0, SDK 517/517, app 1,099/1,099, detector 420,
   intelligence 59, monitor 71; npm `gaspass-sdk` v0.1.5).
2. Render 1920×1080/60, captions burned in + subtitle track + SRT
   sidecar generated from the exact captions above.
3. QA: full decode clean; contact sheet per scene reviewed (no
   overflow); stale-number scan clean (1,830/426/832/v0.1.0 absent);
   secret scan clean; duration 169.000 s, size 16,187,916 bytes,
   sha256 recorded above and in `docs/DEMO_SCRIPT.md`.
4. Uploaded as release `demo-v6` on the owner's approval; README,
   FAQ, evaluator checklist, submission docs and bundle mirrors
   updated v5 → v6 in the same change. Demo v5 stays history.
