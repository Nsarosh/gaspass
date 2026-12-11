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
Foundry 1,680/0/0, SDK 315/315, app 712/712 (detector 419/419,
intelligence 40/40, monitor 59/59); (2) deployment beat (~1:50) says
"two topologies … op2/op3" with no op4 and no proof unit; (3)
limitations beat (~2:12) says "no live detector feed" — the AI screen
now scans a bounded 10,000-block singleton window in-browser (UNKNOWN
on RPC failure/empty window; no hosted service); (4) dashboard
captures use the pre-Frost emerald identity. Boundary, quickstart,
and reconciliation beats remain accurate. This script below is
current; the recording is not — never present its counts as current.

**Exact re-render plan (v4, owner-gated release upload):** assets live
outside the repo in the demo workspace (`build_video_v3.py`,
`captions-v3.srt`, `narration-script-v3.txt`, contact sheet). To
re-render: copy the v3 builder to v4; update the proof-beat stats to
1,680/315/712 (+ detector 419, intelligence 40, monitor 59) and the
then-current HEAD; add op4 + proof-unit wording to the deployment
beat; replace "no live detector feed" with the browser-local wording
above; swap dashboard captures for Frost Blue captures (see
`docs/SCREENSHOTS.md` — a fresh Proof & Verification capture against
live reads is needed first; do not reuse the RPC-error identity
capture); regenerate captions/narration text from the updated scene
list; render 1080p60, verify with ffprobe (duration ~150 s) and a
contact sheet; upload as a **new** release (e.g. `demo-v4`) and update
README/form links only after the owner approves — keep `demo-v3`
reachable. No re-render was performed in the session that wrote this
note (fresh live captures + owner release approval are prerequisites).

**First screenshot (submission form / opening slide):**
`app/docs/screenshots/final-live-proof-verification.png` (pre-Frost
emerald capture — labelled as such; current UI is Frost Blue
`#4BC4DE`, inventory in `docs/SCREENSHOTS.md`) — the Proof &
Verification screen captured against live chain reads at block
34,403,936. It shows, in one frame: the four trust axes (environment /
RPC connection / configured-address check / historical verified
deployment record, kept separate), the evidence-record banner ("not
demo data, not live feed"), deployed commit `91998ce`,
VerifyDeployment 24/0/0, and the live UserOps shown in that capture
(op2/op3 succeeded, op1 failed AA95; op4 real target call came later
and is in the current dashboard evidence). It is a capture, not current state: the
configured-address axis honestly reads UNKNOWN for that session, and
the caption must say so. Do not use the Overview capture
(`final-live-overview.png`) first — it shows an empty inspection form.
Runners-up, in order: `final-live-security-center.png`,
`11-proof-verification-dark.png` (demo-labelled variant).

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

> "GasPass itself is deployed on Atlantic in two topologies —
> singleton and per-policy unit — VerifyDeployment 24 passed, 0
> failed, at commit 91998ce. Four live UserOps: op1 failed AA95 out
> of gas, diagnosed by replay, fix recorded in the runbook; op2 and
> op3 succeeded, and the accounting identity — realised cost plus
> unspent reserve equals settled cost — held wei-exactly: 677,057
> plus 241,184 equals 918,241 gwei on op2. Both successful ops were
> empty-batch no-ops under empty allowlists; op4 then proved
> a real target call — ReferenceApp run(1) through the unit paymaster
> via direct handleOps, I1 wei-exact — and bundler transport remains
> unproven, as stated in the README."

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
> Foundry 1,680 passed / 0 failed / 0 skipped; SDK 315/315,
> app 712/712, detector 419/419, intelligence 40/40, monitor 59/59.
> The native willPay adapter is a parity-only policy ledger (holds
> no funds, pays no gas), and ScopedAuthorization scope enforcement
> is live only on a minimal proof unit — singleton and unit remain
> scope-blind, and the S1-02/03/04 fixes are in the repo, not yet live."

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
  browser-local, 10,000-block singleton window only), scope
  enforcement on the singleton/unit (proof unit only), S1-02/03/04
  live, current RPC health/balances from historical records, or the
  v3 video's counts as current.
