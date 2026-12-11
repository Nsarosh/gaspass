# GasPass — Demo Script (< 3 minutes)

Evaluator flow. Everything shown is either recorded evidence or a local
offline run — the demo never sends a transaction, signs, or spends.
Total spoken time ≈ 2:30 at a normal pace; leave the remaining time
for questions.

**Recording status (2026-12-11):** demo video v3 — a 2:30, 1080p60,
captioned recording of an earlier version of this script with
synthesized sound (no voiceover) — is public as a GitHub Release:
https://github.com/Nsarosh/gaspass/releases/tag/demo-v3 (direct asset
`gaspass-demo-v3.mp4`). The release link stays valid; do not break it.

**Video staleness — read before citing the recording.** The v3 video
predates op4 (real target call), the native willPay adapter, the AI
Sponsorship Intelligence Suite, the Frost Blue (`#4BC4DE`) identity,
the live browser-local detector feed, and the ScopedAuthorization
proof unit. Stale beats, exactly: (1) proof beat (~2:04) shows
Foundry 1,527 / SDK 301 / app 307 at commit `98a2450` — current is
Foundry 1,680/0/0, SDK 319/319, app 735/735 (detector 419/419,
intelligence 40/40, monitor 59/59); (2) deployment beat (~1:50) says
"two topologies … op2/op3" with no op4 and no proof unit; (3)
limitations beat (~2:12) says "no live detector feed" — the AI screen
now scans a bounded 10,000-block singleton/unit/proof window in-browser (UNKNOWN
on RPC failure/empty window; no hosted service); (4) dashboard
captures use the pre-Frost emerald identity. Boundary, quickstart,
and reconciliation beats remain accurate. This script below is
current; the recording is not — never present its counts as current.

**Demo v4 — prepared locally, NOT uploaded (2026-12-12).** A fresh
re-render exists outside the repo in the demo workspace
(`gaspass-demo-v4.mp4`, 154 s, 1920×1080, 60 fps, 9,240 frames,
13,879,844 bytes, sha256
`99b3a010471bf306206e80af02e84bb01122cafcd5388eef1956f36bdcf6626e`;
builder `build_video_v4.py`, `captions-v4.srt`,
`narration-script-v4.txt`, `storyboard-v4.md`, contact sheet).
Frost Blue motion graphics (dashboard scene is an illustrative render,
labelled on screen — no capture presented as live state), AI
Intelligence Suite + live sponsorship event monitor beats, four
topologies (singleton/unit scope-blind, scoped proof unit, full-stack
unit with registered grant + op5 `handleOps`, I1 wei-exact), five live
UserOps, counts as rendered Foundry 1,680/0/0 · SDK 315/315 ·
app 735/735 (detector 419, intelligence 40, monitor 59) — the SDK
count in the recording is superseded by the current 319/319
(+4 scoped-grant tests landed after the render; do not cite the
video's 315 as current), honest limitations
(R-23 OPEN, streams OFF, no external audit). Burned-in captions +
embedded mov_text track + SRT sidecar; synthesized sound only, no
voiceover. QA: full decode clean, stale v3 numbers absent, secret
scan clean. **Upload as a new release (e.g. `demo-v4`) and any
README/form link change require owner approval** — until then the
public link stays `demo-v3` above and v4 must not be cited as public.

**First screenshot (submission form / opening slide):**
`app/docs/screenshots/frost-live-overview-dark.png` (Frost Blue
`#4BC4DE`, captured 2026-12-12 against live Atlantic reads at block
34,441,689; inventory + capture method in `docs/SCREENSHOTS.md`) — the
Overview first screen. It shows, in one frame: the four trust axes
(environment LIVE / RPC connected chain 688689 / configured-address
check verified for the session / historical verified deployment
record, kept separate), the prefilled inspection values, and the
proof-first strip (five verified live UserOps op1–op5, I1 identity
recomputed in-browser, honest limits R-23 OPEN / streams OFF). It is a
capture, not current state, and the caption must say so.
Runners-up, in order: `frost-live-proof-dark.png` (Proof &
Verification, block 34,441,706; note its evidence card still reads
"LIVE USEROPS 4 / op2/op3/op4" — a stale-copy defect in that card,
flagged 2026-12-12, Overview is current at 5),
`frost-live-security-dark.png`, `frost-live-overview-mobile.png`.
The pre-Frost emerald `final-live-*.png` captures are superseded.

## Script

### 0:00–0:25 — Problem and answer

> "On Pharos, gas is charged by `gas_limit`, not gas used — so a
> sponsor's exposure is whatever limits a UserOp declares. GasPass is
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

> "GasPass itself is deployed on Atlantic in four topologies —
> singleton, per-policy unit, scoped proof unit, and the full-stack
> unit (registered grant, streams OFF). Five live UserOps: op1 failed AA95 out
> of gas, diagnosed by replay, fix recorded in the runbook; op2 and
> op3 succeeded, and the accounting identity — realised cost plus
> unspent reserve equals settled cost — held wei-exactly: 677,057
> plus 241,184 equals 918,241 gwei on op2. Both successful ops were
> empty-batch no-ops under empty allowlists; op4 and op5 then proved
> real target calls — ReferenceApp run(1) through the unit and
> full-stack paymasters via direct handleOps, I1 wei-exact (op5
> settled 923,845 gwei) — and bundler transport remains unproven,
> as stated in the README."

Show: README "Deployment and live proof" table, or the screenshot's
Live UserOps axis. op2 tx
`0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
op3 tx
`0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`.

### 2:20–2:30 — Honest limitations (do not skip)

> "Limitations, disclosed in the README: R-23 is open; the maximal
> QuotaEngine configuration is advisory-only by owner decision;
> streams are off; there is no public bundler; the detector
> feed is browser-local over a 10,000-block window (singleton, unit
> and proof paymasters) with no hosted service; audits in the repo
> are agent audits, not an independent external audit. Test suites:
> Foundry 1,680 passed / 0 failed / 0 skipped; SDK 319/319,
> app 735/735, detector 419/419, intelligence 40/40, monitor 59/59.
> The native willPay adapter is a parity-only policy ledger (holds
> no funds, pays no gas), and ScopedAuthorization scope enforcement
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
- A bundler-transported target call, streams live, a public bundler, live
  native willPay sponsorship (adapter is a deployed parity-only
  policy ledger), a hosted detector service (the AI-screen feed is
  browser-local, 10,000-block singleton/unit/proof window), scope
  enforcement on the singleton/unit (proof + full-stack units only), current RPC health/balances from historical records, or the
  v3 video's counts as current.
