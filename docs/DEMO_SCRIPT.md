# GasPass — Demo Script (< 3 minutes)

> Superseded 2026-12-13 (recording-time narration below unchanged): bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool. QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`).

Evaluator flow. Everything shown is either recorded evidence or a local
offline run — the demo never sends a transaction, signs, or spends.
Total spoken time ≈ 2:30 at a normal pace; leave the remaining time
for questions.

**Recording status (2026-12-14):** demo video v13 — 2:51 (171 s),
English voiceover + captions track `captions-v13.srt`, asset
`gaspass-demo-v13.mp4` (7,912,987 bytes) — is the current public
GitHub Release (v13 predates the 21-tx proof and the 8 decline
broadcasts; its native counts are recording-time counts):
https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (direct
asset https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4).
It shows the current royal blue + white UI as live on the hosted
dashboard, 205 PROS locked in the SponsorRegistry for the native
sponsor, sender delta 0 wei on the sponsored boundary and control
runs, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1, the historical
failed UserOp), and the tamper test (+1 gwei flips exactly 3 checks
to FAIL); it discloses no public ERC-4337 bundler on Pharos Atlantic
yet and no external audit yet — bundler transport is live-proven
(2026-12-13) via a self-hosted loopback shim (op6), with no
public/production bundler.
Current counts (2026-12-16, not spoken in v13): Foundry
1,954/0/0 · SDK 1,091/1,091 (published npm v0.1.35 suite 1,030/1,030, repo suite 1,091/1,091, +61 repo-only) · app 1,931/1,931 · detector 404/404 ·
monitor 76/76; native proof 21 sponsored (2 + 6 M + 5 F +
8 round-3) + 8 declines. Cite v13. The superseded v9 (2:57, 177 s) states recording-time
counts (claims 77/77, Foundry 1,954/0/0, SDK 856/856, app
1,744/1,744, npm `gaspass-sdk` v0.1.30), predates the 2026-12-13
native funding, and remains history only — its counts are not
current; the evaluator-flow script below is the v9-era record, kept
unchanged, not a v13 transcript. Superseded v8 and earlier releases
likewise remain valid as history only.

**What v8 showed (HISTORICAL; recording counts current at HEAD `23c0949`).**
Carbon Mint identity, explainable sponsor-risk indicators
(no numeric score; missing evidence stays UNKNOWN), Developer
Playground (labelled simulation — ERC-7677 handler/forecast/optimizer
replayed in-browser, no RPC/wallet/signing), live sponsorship event
monitor, EIP-5792 `wallet_sendCalls` helper (capability-checked;
offline shape proof, live wallet interoperability not claimed),
deployed topologies (singleton/unit scope-blind, scoped proof unit,
full-stack unit with registered grant + op5 `handleOps`, plus the
latched R-23 closure unit with streams ON there only), five live
UserOps, agent-scoped sponsorship, npm `gaspass-sdk` v0.1.30, and
honest limitations (R-23 closed-scoped — closure unit only, legacy
units OPEN-unarmed; maximal QuotaEngine advisory-only; no public
bundler; Slither triaged; no external audit). Dashboard scene is an
illustrative render, labelled on screen — no capture presented as
live state. Counts as rendered, current at `23c0949`: Foundry
1,942/0/0 · SDK 808/808 · app 1,696/1,696 (detector 404,
intelligence 59 — module since removed (AI Intelligence Suite removal, 2026-12-16) — monitor 76). If counts move after `23c0949`,
disclose recording-vs-current. Storyboard + exact captions:
`docs/DEMO_V6_STORYBOARD.md` (v6 storyboard, historical). Burned-in captions + embedded mov_text
track + SRT sidecar; synthesized sound only, no voiceover. QA: full
decode clean, subtitle track matches SRT sidecar, contact sheet
reviewed, stale-number scan clean, secret scan
clean.

**First screenshot (submission form / opening slide):**
`docs/screenshots/royal-2026-12-14/overview-desktop-royal-live.png`
(royal blue `#2b4bff` + white, captured 2026-12-14 from a local
production build with genuine Atlantic reads at capture time;
inventory + capture method in `docs/SCREENSHOTS.md`) — the current
Overview first screen and README hero, with the 205 PROS funded
hero and the HISTORICAL boundary/control proof card (sender delta
0 wei). It is a dated capture, not current state, and the caption
must say so. The Frost Blue set (`frost-live-*.png`, captured
2026-12-12, five UserOps op1–op5, R-23 then OPEN) and the pre-Frost
emerald `final-live-*.png` captures are superseded history.

## Script

### 0:00–0:25 — Problem and answer

> "Quota is reserved by declared `gasLimit × maxFeePerGas`, while
> settlement charges only `gasUsed × fee` — so a sponsor's quota
> exposure is whatever limits a UserOp declares. GasPass is
> gas-sponsorship infrastructure for Pharos Atlantic, chain 688689,
> built on the canonical ERC-4337 EntryPoint v0.7.0. A sponsor funds a
> policy; the paymaster enforces hard bounds on declared gas, spend,
> quota, and allowlists at validation time — the last point where an
> oversized charge can still be refused."

Show: first screenshot (Proof & Verification). Point at the trust axes
and the evidence banner: historical deployment record is labelled
historical, never merged into a "healthy" claim.

### 0:25–1:05 — Quota boundaries, proven on-chain

> "We verified sponsorship boundaries against the official
> ChallengeSponsor directly. Boundary A called `run(0)`: approved, the
> target reverted — receipt status 0 — yet the 0.00015 PROS quota
> reserve was kept, quota 0.02 to 0.01985, and the sender paid exactly
> zero. That's tx `0xda5d…520d`. Control B called `run(1)`: clean
> success, quota 0.01 to 0.00985, sender paid zero — tx `0xd1b3…bc61`.
> Read-only, zero-spend: the exact quota edge is Approved, one wei of
> fee over the edge is Decision 9 InsufficientBudget, gasLimit 300,001
> is Decision 8 GasLimitTooHigh, and a zero-quota wallet is Decision 9."

Show: `evidence/challenge-sponsor/RESULTS.md` (or the explorer pages
for the two hashes, if online). Full hashes:
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`
and
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`.

### 1:05–1:50 — Verify it yourself, offline, in one command

Run live in a terminal:

```bash
npm --prefix sdk run example:quickstart
```

> "No network, no wallet, no signing. First the SDK simulates the
> exact quota edge — Approved — and the same call at plus-one-wei fee
> — rejected, Decision 9, with remediation. Then it reconciles both
> real transactions wei-exactly: quota delta equals reserve, sender
> delta zero, sponsor vault delta equals minus the fee. Finally it
> tampers one value by one wei and the verdict flips to mismatch.
> A success claim from any SDK or bundler is not proof; this is how an
> evaluator checks."

Show: the terminal output (expected output is pinned in
`docs/QUICKSTART.md`). If the terminal is unavailable, show that
pinned output and `sdk/test/quickstart.test.ts`.

### 1:50–2:20 — Live deployment and accounting

> "GasPass itself is deployed on Atlantic in six topologies —
> singleton, per-policy unit, scoped proof unit, full-stack unit
> (registered grant, streams OFF), latched R-23 closure unit, and
> the QuotaEngine-maximal quota unit. Six live UserOps (op1–op6):
> op1 failed AA95 out
> of gas, diagnosed by replay, fix recorded in the runbook; op2 and
> op3 succeeded, and the accounting identity — realised cost plus
> unspent reserve equals settled cost — held wei-exactly: 677,057
> plus 241,184 equals 918,241 gwei on op2. Both successful ops were
> empty-batch no-ops under empty allowlists; op4 and op5 then proved
> real target calls — ReferenceApp run(1) through the unit and
> full-stack paymasters via direct handleOps, I1 wei-exact (op5
> settled 923,845 gwei); op6 then ran through our own self-hosted
> bundler shim — no public Atlantic bundler exists, as stated in
> the README."

Show: README "Deployment and live proof" table, or the screenshot's
Live UserOps axis. op2 tx
`0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
op3 tx
`0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`.

### 2:20–2:30 — Honest limitations (do not skip)

> "Limitations, disclosed in the README: R-23 is closed-scoped on
> the latched closure unit only (legacy units OPEN-unarmed); the
> maximal QuotaEngine configuration is advisory-only by owner
> decision; streams are ON only on the closure unit, OFF elsewhere; there is no public bundler; the detector
> feed is browser-local over a 10,000-block window (singleton, unit
> and proof paymasters) with no hosted service; audits in the repo
> are agent audits, not an independent external audit. Test suites:
> Foundry 1,891 passed / 0 failed / 0 skipped; SDK 808/808,
> app 1,696/1,696, detector 404/404, intelligence 59/59, monitor 76/76
> (recording-time counts in this v9-era script; current counts
> are stated in the recording-status note above).
> The native willPay adapter (`GasPassWillPayPolicy`) is a
> parity-only policy ledger (holds no funds, pays no gas) —
> distinct from the funded `GasPassNativeSponsor`, which is the
> live native rail (21 sponsored, sender delta 0 wei), and ScopedAuthorization scope enforcement
> is live on the proof and full-stack units — singleton and unit
> remain scope-blind."

## Fallback if live RPC / explorer is unavailable

Nothing in this demo needs live RPC. The screenshot is a labelled
capture, the boundary/control evidence is recorded in
`evidence/challenge-sponsor/` (RESULTS.md + JSON), and the quickstart
runs fully offline against that recorded evidence. If asked to verify
on-chain and the RPC is down, say exactly that, show the recorded
receipt/state JSON, and give the two tx hashes for later checking on
https://atlantic.pharosscan.xyz — do not present recorded evidence as
a live read.

## Do not claim

- Production-ready / fully secure / enterprise-grade.
- An independent external audit (agent/model audits only, labelled).
- A bundler-transported target call, streams live, a public bundler,
  sponsorship by the parity-only adapter itself
  (`GasPassWillPayPolicy` holds no funds and pays no gas; live
  native sponsorship is the funded `GasPassNativeSponsor` only,
  21 sponsored txs, sender delta 0 wei), a hosted detector service (the Sponsor-Intelligence-screen feed is
  browser-local, 10,000-block singleton/unit/proof window), scope
  enforcement on the singleton/unit (proof + full-stack units only), current RPC health/balances from historical records, or the
  v3 video's counts as current.
