# GasPass — Final Submission Summary (Phase 8.5.89 Session 4; repo/LICENSE updated Phase 8.5.91 Session 6)

> **Native-proof update (2026-12-15 M + F sequences; decline broadcasts 2026-12-16):** the live native proof is now **21 sponsored transactions** (2 on 2026-12-13 + 6 Dec-15 M sequence, 18/18 landed + 5 Dec-15 F sequence, 18 landed of 20 attempts + 8 Dec-16 round-3 sponsored), sender delta **0 wei on all 21**, cumulative proof fees **0.002149196 PROS** (0.000227419 + 0.000606092 + 0.000499741 + 0.000815944 round-3), locked **204.997850804 PROS**, budgets **0/0 fail-closed**, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Disclosed F incidents: two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain, no nonce consumed) and a runner crash in post-verify after FC3 had landed (verdict recovered read-only from receipt + post-state, step not retried); F owner config cost 0.000545279 PROS paid by the owner, not from the lock. F sponsored hashes are listed in `docs/submission/FORM_TRACK1_FROZEN.md` (amendment) and `docs/submission/FINAL_FORM_DRAFT.md` §9. Evidence: `evidence/native-proof-extended/RESULT.md` (M sequence), `evidence/native-proof-extended-f/RESULT.md` (F sequence), `evidence/native-decline-broadcasts/RESULT.md` (decline 8/8 landed + 6 config, separate from extended 38 attempts / 36 landed). Figures below dated 2026-12-13 are that day's historical record.

**Track 1 native sponsorship funded + live-proven (2026-12-13):** organizer locked 205 PROS (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573, from `0xad03fe9b8b61a5b8a840f092e993370e214cec6b`); grant tx `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`; boundary A `run(0)` type-0x53 status 0 tx `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`; control B `run(1)` status 1 tx `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`; sender delta 0 wei both (locked then 204.999772581 PROS on 2026-12-13, cap 10 gwei); extended 2026-12-15 by 6 more sponsored transactions (M sequence, 18/18 steps PASS, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0)) and then 5 more in the F sequence (20 attempts, 18 landed; FC10 pre-landing rejects + FC3 post-verify runner crash disclosed in the banner above) — **21 sponsored cumulative, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact (≈99.99935% returnable), budgets 0/0 fail-closed** (hashes: `docs/BOUNDARY_PROOF.md` §3). Evidence `evidence/native-sponsor-live/RESULT.md` + `docs/BOUNDARY_PROOF.md` §3. Demo v9 predates the funding and demo v13 was recorded before the 2026-12-15 extension and shows the first 2 sponsored transactions; the current total is 13 and counts spoken in v13 are recording-time counts.

**Capital framing — locked is not spent.** The 205 PROS is the
organizer's lock, not money spent: the 21 sponsored proof transactions consumed **0.002149196 PROS** cumulative (0.000227419 on 2026-12-13 + 0.000606092 Dec-15 M + 0.000499741 Dec-15 F + 0.000815944 Dec-16 round-3), leaving **204.997850804 PROS** (≈99.99935% of the lock) locked, to
return to the Event Treasury after judging. Quota is *reserved* at
`gasLimit × maxFeePerGas` for the approval check, but settlement
charges only `gasUsed × fee`. Honest concession: the larger lock is
**not** more capital-efficient per transaction (~68,333
maximum-size reserves at 205 PROS / 10 gwei vs ~75,000 at ~45 PROS
/ 2 gwei); it buys a higher per-transaction fee ceiling, not
efficiency. Detail: `docs/BOUNDARY_PROOF.md` §3.

**Status: route known, not submitted; binding deadline confirmed.**
Owner confirmed 2026-12-11 ~19:55 Asia/Dhaka: final submission **Sat
19 Dec 2026 23:59 UTC+8 (21:59 Asia/Dhaka)** via
https://forms.gle/MZh3wVj4VYKg8qb36 (registration
https://forms.gle/7hU3vY5B9r3NMEKi7; email requests by 16 Dec 21:59
Asia/Dhaka to `code@pharos.xyz`). Guide campaign 7–17 Dec is superseded
for planning. **Plan: ready Tue 15 Dec, submit Fri 18 Dec with Sat
19 Dec buffer**, after owner final go + live-form screenshot.
Organizer reply received 2026-12-12 confirming cohort_50 is active
and the Track 1 path (wire SponsorRegistry lifecycle, deploy, set
registry cap, verify, email the address before 16 Dec 21:59
Asia/Dhaka): `GasPassNativeSponsor` deployed 2026-12-12 at
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (registry cap 10 gwei,
source verified), address + 210–220 PROS funding-request email sent
2026-12-12 22:42 Asia/Dhaka; organizer review passed (funding review, not an external audit) and **205 PROS
locked 2026-12-13** (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)); live native boundary+control
proof executed 2026-12-13 (sender delta 0 both, locked then
204.999772581 PROS wei-exact), then extended 2026-12-15 (M + F sequences) to 13, then 2026-12-16 round-3 to 21 sponsored cumulative (sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)). Final proof-pack form has not been
sent (due before Dec 19 23:59 UTC+8; vault active until judging ends,
remainder returns to Event Treasury `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`). No external audit is claimed.
Detail: `docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`, `SUBMISSION_README.md`,
`EVIDENCE_PACK_INDEX.md`, `SUBMISSION_CHECKLIST.md`, `submission-bundle/`.

## What GasPass is

Native-first gas-sponsorship infrastructure for the Pharos Atlantic
testnet (chain ID **688689**). **Track 1 `Custom willPay Policy
Contract` is the primary, live-proven rail:** `GasPassNativeSponsor`,
organizer-funded with 205 PROS locked, has run **21 sponsored native
type-`0x53` transactions** (2 on 2026-12-13 + 6 M-sequence + 5
F-sequence on 2026-12-15 + 8 round-3 on 2026-12-16), sender delta 0 wei on all 21, locked
204.997850804 PROS, budgets 0/0 fail-closed. The same
policy/quota/accounting also runs as a supporting, portable ERC-4337
paymaster system on the canonical EntryPoint v0.7.0
(`0x0000000071727De22E5E9d8BAf0edAc6f37da032`), where a sponsor funds a
paymaster policy and UserOperations are sponsored under per-policy caps, reservations,
quota dimensions, and a self-defending controller, with exact postOp
accounting. Six topologies are deployed: singleton, per-policy unit,
scoped-enforcement proof, full-stack, R-23 closure, and QuotaEngine
maximal quota units (MED-1 bound: a compromised sponsor is bounded to its own
policy's deposit, owner-accepted). Ships with a TypeScript
SDK, an off-chain detector/monitor, and a 16-screen dashboard
(light/dark, WCAG 2.2 AA on contrast + keyboard checks; no screen-reader
session run).

## Deployed and proven live

- Singleton paymaster `0x1CD0503bacfa3De01239C38987308c718A67e50E` and unit
  paymaster `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`, funded and live on
  Atlantic; **streams OFF on those two units** (ON only on the
  R-23 closure unit). Filled deployment record is now on this
  branch (`deployments/atlantic-testnet.json`, `verified: true`,
  historical commit `91998ce`) — historical evidence, not current RPC
  health.
- **VerifyDeployment 24 passed / 0 failed / 0 warnings** (historical, at
  `91998ce`); bytecode provenance B2 P3 PASS, P4 9/9 MATCH.
- Live proof — six live UserOps (op1–op6; op1–op5 direct `handleOps`, op5 full-stack unit I1 wei-exact — `evidence/full-stack-redeploy/HANDLEOPS_S2.md`; op6 self-hosted bundler below): op1 (singleton) failed on-chain
  (`AA95 out of gas`, diagnosed by replay; fix `forge -g 250` in the
  runbook); op2/op3 succeeded empty-batch with the **I1 identity
  exact**; op4 (2026-12-11) proved a real target call — ReferenceApp
  `run(1)` through the unit paymaster via direct `handleOps` (tx
  `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`,
  block 34,421,761, I1 wei-exact; `evidence/live-target-call/`), no
  bundler claim for op4 itself; op5 full-stack direct `handleOps`
  (above); **op6 (2026-12-13) live self-hosted bundler transport** —
  `execute()` over HTTP `eth_sendUserOperation` against Atlantic via
  our own loopback shim, bundle tx
  `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
  block 34,537,038, success=true, sender spent 0, net 0.000310968
  PHRS (`evidence/bundler-live/RESULT.md`); no public Atlantic
  bundler exists, no ERC-7562/mempool. Quota-unit proof op
  2026-12-13 (maximal QuotaEngine, see limitations).
  `GasPassWillPayPolicy` deployed
  `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` as an own-funded policy
  ledger (Decision parity only, holds no funds, pays no gas, NOT live
  native 0x53 sponsorship; `evidence/native-willpay-adapter/`).

## Verification density — the 13-transaction native proof, honestly

**Verification density, honestly:** the live native proof is
**21 sponsored transactions** — boundary `run(0)` (status 0) and control `run(1)` (status 1) on 2026-12-13, plus 6 more on 2026-12-15 (M sequence, 18/18 steps PASS: partial-budget, approved-then-revert at 2 gwei, exact 300,000 gas bound, allowlist-on success, freeze recovery, budget-exhausting final; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0)), plus 5 more Dec-15 in the F sequence (20 attempts, 18 landed: registry-cap exact edge at maxFee 10 gwei = cap, selector-cap and per-tx reserve-cap exact edges, per-sender freeze isolation, freeze recovery to budget exactly 0; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); two FC10 pre-landing rejects and the FC3 post-verify runner crash disclosed in the banner above), sender delta 0 wei on all 21 — and it is still not presented as a long live sequence.
A longer multi-step live run (a competitor's claimed 15-step,
later claimed 46-step, campaign) may exercise more distinct live
transitions (competitor claims not rerun by us, UNKNOWN until
re-checked); that gap is conceded, not
relabelled. Around those 13 transactions sits verification a judge can re-run without trusting this page:
the 4 zero-spend edges (exact-edge approve, +1-wei reject, gas-cap
reject, zero-quota reject), the 6-case kata pack (2 broadcast +
4 read-only, each predicted before the fact), Judge Verify-All
(18 checks, **17 PASS / 0 FAIL / 1 N/A** for the historical failed
Op1; the +1 gwei tamper test flips exactly 3 checks to FAIL, so
the panel is falsifiable, not decorative), claims **99/99**
(`node scripts/verify-claims.mjs`), and `./judge-repro.sh` **7/7**
from a fresh clone. Claims 99/99 and Verify-All 17 PASS / 0 FAIL /
1 N/A are two different check sets — do not add them together.
The ERC-4337 operations op2–op6 are a separate rail and are not
counted as native density, and offline checks do not manufacture
live transitions that never happened. Full accounting:
`docs/BOUNDARY_PROOF.md` §"Boundary density".

## Headline numbers (current 2026-12-15; native proof extended M + F + round-3 to 21 sponsored; op6 live bundler + QuotaEngine maximal quota unit 2026-12-13; supersedes Session 4 / Round 4 counts)

- Foundry **1,954 passed / 0 failed / 0 skipped** (124 suites, exit 0,
  fully green since Phase 8.5.96).
- SDK **981/981** (53 files, 357 exports; published npm `gaspass-sdk@0.1.32`, same suite), app **1,880/1,880** (typecheck + build exit 0; SDK  typecheck:examples + offline quickstart also exit 0), detector
  **395/395**, intelligence **59/59**, monitor **72/72**.
- Elite hardening: **42 findings, 34 fixed, 0 CRITICAL / 5 HIGH** remaining
  disclosed. Paymaster runtime at HEAD **24,281 B** (295 B under
  EIP-170, gated by `scripts/check-contract-sizes.mjs`); the
  23,520 B figure in older reports is the pre-scope-fix singleton
  build, preserved as history. Realistic QuotaEngine
  `check()` **57,109 / 60,000** gas (2,891 margin).

## Trust architecture

Environment (demo vs live), RPC connection, current configured-address
check, and the historical verified deployment record are shown as separate
axes on every screen and never merged into one verdict; overall posture is
never HEALTHY while any required input is unknown or disconnected. Demo
data is labelled DEMO everywhere; the Proof & Verification evidence record
is labelled as a record, not a live feed. The dashboard is read-only: no
wallet, no signing, no transactions.

## Honest limitations (disclosed, not hidden)

- **R-23 CLOSED on the R-23 closure unit** (2026-12-12, latch on,
  streams ON there only); OPEN-but-unarmed on old units, residual on
  legacy/unlatched units (cumulative loss unbounded there).
- **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`)** (2026-12-13; legacy units advisory-only for maximal config):
  maximal configuration deadlocks against the gas stipends — documented,
  pinned by test; realistic configurations work.
- **Detector feed scope**: the Sponsor Intelligence screen scans live
  Atlantic events in-browser (bounded 10,000-block window (singleton plus unit/proof
  paymasters when configured),
  UNKNOWN on RPC failure/empty window); D2/Sponsor-Intelligence detector
  sections and monitor figures remain a dated snapshot, and the Python
  monitor daemon is operator-run — no hosted monitoring is claimed.
- **Streams OFF on dashboard-read units** (ON only on the closure
  unit, where stream-settled I1 is proven live via direct handleOps);
  the dashboard does not read the closure unit, so its stream/trust
  reads stay UNCONFIGURED — shown as such.
- **D-9 stranded residual** accepted per unit, no rescue path.
- **No public/production bundler**; op1–op5 went via direct `handleOps` (historical labels), op6 via our live self-hosted loopback shim only (no mempool/ERC-7562, not Rundler/Alto).
- **Dependency audit unknown** (npm audit unavailable in this environment).
- **Public repo live: https://github.com/Nsarosh/gaspass** (`main`, MIT license, root `LICENSE`,
  Copyright (c) 2026 Noman Siddik Arosh; clean-clone gate PASSED
  2026-12-11, Phase 8.5.92 Session 7; initial push of `be75f5c` +
  logged-out public verification 2026-12-11, Phase 8.5.93 Session 8).
- `PostOpRevertReason` live decoding unproven (no live instance);
  timelock undeployed, single-operator interim.

## Final screenshots (`app/docs/screenshots/`)

- Live mode, read-only chain reads against Atlantic (chain 688689,
  connected, block 34,403,936 at capture; captured via a local read-only
  RPC proxy because the sandbox browser cannot egress directly — the reads
  themselves are live): `final-live-overview.png`,
  `final-live-security-center.png`, `final-live-proof-verification.png`.
  The configured-address check honestly reads UNKNOWN (no stream
  controller deployed).
- Demo-mode finals (labelled DEMO DATA in-image): `final-overview.png`,
  `final-security-center.png`, `final-proof-verification.png`, plus the
  23 after-screenshots `01-…`–`23-…`.

## ChallengeSponsor Step 2 (mandatory, evidence complete)

ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`,
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`,
SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`; quotas
A 0.02 / B 0.01 / C 0 PROS; ≥2 boundary checks + B clean control +
confirmed receipts required. Status: **executed and independently
verified 2026-12-11.** Boundary A `run(0)` status 0 block 34,405,531
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`;
zero-spend C Decision 9 / A exact-edge Approved vs over-edge 9 /
gasLimit 300,001 Decision 8; control B `run(1)` status 1 block
34,405,552
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`.
Quota A 0.02→0.01985, B 0.01→0.00985 PROS; sender deltas 0.
Evidence `evidence/challenge-sponsor/RESULTS.md`. Judging: usefulness, boundary verification,
reproducibility; artifacts: Git repo, README, verification scripts,
tx hashes (`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`).

## Exactly what remains before submission

1. Organizer funding landed 2026-12-13 (205 PROS locked, Track 1
   live-funded, proof executed); confirm final registration details
   with the owner and submit the proof-pack form (binding deadline
   Dec 19 23:59 UTC+8 = 21:59 Asia/Dhaka; submit 18 Dec).
   No further organizer email without owner approval.
2. Differentiation delivered: policy simulation, receipt-reconciliation
   verifier, quota explainability, judge-first README/architecture/
   quickstart/demo script. Repo (public) + LICENSE (MIT) are now
   owner-approved; current demo video v13 (predates the 21-tx native proof and 8 decline broadcasts; native counts in it are recording-time) published as a GitHub Release
   asset (demo-v13, 2:51/171 s, 7,912,987 bytes, English voiceover +
   captions; current royal blue + white UI, 205 PROS locked, sender
   delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL /
   1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL;
   superseded v9 states recording-time counts claims 77/77, SDK 856,
   app 1,744, npm v0.1.30 and predates native funding — history, not
   current); hosted demo deployed 2026-12-11 (owner-approved) at   https://nsarosh.github.io/gaspass/ — read-only GitHub Pages
   dashboard, LIVE read-only Atlantic RPC default (LIVE only where
   actually read; RPC failure NOT CONNECTED/UNKNOWN, never fake
   live); demo/sample toggle DEMO-labelled; stream/trust
   UNCONFIGURED (streams OFF on old units, ON only on the
   closure unit; no TrustRegistry); Sponsor Intelligence screen scans live Atlantic
   events in-browser (bounded window; D2 snapshot figures dated); not a live-health guarantee.
3. Approved push executed and verified 2026-12-11 (Session 8):
   https://github.com/Nsarosh/gaspass. Current demo video v13 (predates the 21-tx proof; recording-time native counts):
   https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
   (direct asset https://github.com/Nsarosh/gaspass/releases/download/demo-v13/gaspass-demo-v13.mp4,
   2:51, 7,912,987 bytes; superseded v9 and earlier remain as history).
   Hosted demo live 2026-12-11 (owner-approved):
   https://nsarosh.github.io/gaspass/ (read-only, LIVE read-only default).
   Owner decisions remaining: form team/contact details.
4. **The owner's explicit final go + screenshot**, then submit via the
   submission form.
