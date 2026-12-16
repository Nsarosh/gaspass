# GasPass — Submission Summary

> **Native-proof update (2026-12-15 M + F sequences; decline broadcasts 2026-12-16):** the live native proof is now **21 sponsored transactions** (2 on 2026-12-13 + 6 Dec-15 M sequence, 18/18 landed + 5 Dec-15 F sequence, 18 landed of 20 attempts + 8 Dec-16 round-3), sender delta **0 wei on all 21**, cumulative proof fees **0.002149196 PROS** (0.000227419 + 0.000606092 + 0.000499741 + 0.000815944 round-3), locked **204.997850804 PROS**, budgets **0/0 fail-closed**, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Disclosed F incidents: two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain, no nonce consumed) and a runner crash in post-verify after FC3 had landed (verdict recovered read-only from receipt + post-state, step not retried); F owner config cost 0.000545279 PROS paid by the owner, not from the lock. F sponsored hashes are listed in `docs/submission/FORM_TRACK1_FROZEN.md` (amendment) and `docs/submission/FINAL_FORM_DRAFT.md` §9. Evidence: `evidence/native-proof-extended/RESULT.md` (M sequence), `evidence/native-proof-extended-f/RESULT.md` (F sequence), `evidence/native-decline-broadcasts/RESULT.md` (decline 8/8 landed + 6 config, separate from extended 38 attempts / 36 landed). Figures below dated 2026-12-13 are that day's historical record.

Sync note (2026-12-16): the counts in this document were synced on 2026-12-16 (app 1,931/1,931; npm `gaspass-sdk` v0.1.35, published suite 1,030/1,030; repo suite 1,091/1,091 (+61 repo-only, not yet published)); native-proof dates in this document (2026-12-13 funding, 2026-12-15 M/F, 2026-12-16 round-3/declines) are event dates, not the count-sync date.

**Current state (2026-12-16): Track 1 `Custom willPay Policy
Contract` is the settled primary track — organizer-funded and
live-proven.** Organizer reply received 2026-12-12 (cohort_50
active); `GasPassNativeSponsor`
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` passed the organizer's
source/bytecode review (a funding review, not an external audit)
and **205 PROS were locked** in the SponsorRegistry on 2026-12-13
(cap 10 gwei, lock tx
`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`,
block 34,574,573). The live native type-`0x53` boundary `run(0)`
(status 0, gasUsed 113,693) + control `run(1)` (status 1, gasUsed
113,726) proof left the sender delta at 0 wei on both
(locked then 204.999772581 PROS on 2026-12-13), and the proof was
extended 2026-12-15 by 6 more sponsored transactions (M sequence, 18/18 steps PASS, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0)) and then 5 more in the F sequence (20 attempts, 18 landed; FC10 pre-landing rejects + FC3 post-verify runner crash disclosed in the banner above) — **21 sponsored cumulative, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact (≈99.99895% returnable), budgets 0/0 fail-closed** (hashes: `docs/BOUNDARY_PROOF.md` §3). Locked is not spent — the remainder (≈99.99895% of the lock) returns to the Event Treasury after
judging. Demo v15 was recorded before the 2026-12-15 extension
and shows the first 2 sponsored transactions; counts spoken in
it are recording-time counts. Reserve vs settlement: quota is
*reserved* at `gasLimit × maxFeePerGas`, the sponsor is *settled*
on actual `gasUsed × fee` only (detail:
`docs/BOUNDARY_PROOF.md` §3). Current counts: Foundry 1,954 ·
SDK 1,091/1,091 (58 files; published npm `gaspass-sdk`
v0.1.35 suite 1,030/1,030 (repo suite 1,091/1,091, +61 repo-only)) · app 1,931/1,931 · claims
99/99 · demo v15; any different count below is labelled
historical (recording/deployment time), not current. Deployment
and live-proof figures below are **historical evidence** (Atlantic,
chain 688689); they do not claim current RPC health, balances, or
connectivity — re-check the locked balance read-only as in
`docs/EVALUATOR_CHECKLIST.md` step 2.

**Status: NOT submitted yet — final owner go + live-form screenshot
required.** Final proof-pack form due **Sat 19 Dec 2026 23:59 UTC+8
(21:59 Asia/Dhaka)**; vault stays active until judging ends. The
preflight guard / monitor (SDK/CLI) and the ERC-4337 paymaster
system are supporting components, not the selected track; the
Track 2 variant is superseded-but-kept
(`docs/submission/FINAL_FORM_DRAFT.md` track note). Registration
status is still an owner confirmation (Discord/Telegram not yet
supplied in-repo) — that open item does not make the track
undecided. Submission form:
https://forms.gle/MZh3wVj4VYKg8qb36 · Registration:
https://forms.gle/7hU3vY5B9r3NMEKi7. No form submission, email,
deployment, wallet use, or spend was performed in preparing this
summary.

Every claim below is sourced to the deliverables and records indexed in
`EVIDENCE_PACK_INDEX.md`. Where a figure is historical (superseded by a
later measurement), it is labelled as such.

## What GasPass is

GasPass is native-first gas-sponsorship infrastructure for the Pharos
Atlantic testnet (chain ID **688689**). **Track 1 `Custom willPay
Policy Contract` is the primary, live-proven rail:**
`GasPassNativeSponsor`, organizer-funded with 205 PROS locked, has run
**21 sponsored native type-`0x53` transactions** (2 on 2026-12-13 +
6 M-sequence + 5 F-sequence on 2026-12-15 + 8 round-3 on 2026-12-16), sender delta 0 wei on
all 21, locked 204.997850804 PROS, budgets 0/0 fail-closed. The same
policy/quota/accounting also runs as a supporting, portable ERC-4337
paymaster system on the canonical EntryPoint v0.7.0 at
`0x0000000071727De22E5E9d8BAf0edAc6f37da032`, where a sponsor funds a
paymaster policy and user operations are sponsored under per-policy caps,
reservations, and a self-defending controller, with exact postOp
accounting (the I1 identity below). Six topologies are deployed on Atlantic testnet: singleton,
per-policy unit, scoped-enforcement proof, full-stack, R-23
closure, and QuotaEngine maximal quota units. The original pair (singleton + per-policy unit)
carries the B-1:1 bound: a compromised sponsor is bounded to its
own policy's deposit. A minimal ScopedAuthorization proof unit (paymaster
`0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`; defender/stream/
reservation absent, no sponsored UserOp claimed; singleton/unit
scope-blind — Limitations #13).

## Verification density — the 21-transaction native proof, honestly

**Verification density, honestly:** the live native proof is
**21 sponsored transactions** — boundary `run(0)` (status 0) and control `run(1)` (status 1) on 2026-12-13, plus 6 more on 2026-12-15 (M sequence, 18/18 steps PASS: partial-budget, approved-then-revert at 2 gwei, exact 300,000 gas bound, allowlist-on success, freeze recovery, budget-exhausting final; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0)), plus 5 more Dec-15 in the F sequence (20 attempts, 18 landed: registry-cap exact edge at maxFee 10 gwei = cap, selector-cap and per-tx reserve-cap exact edges, per-sender freeze isolation, freeze recovery to budget exactly 0; 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); two FC10 pre-landing rejects and the FC3 post-verify runner crash disclosed in the banner above), plus 8 round-3 sponsored on 2026-12-16 (2 node-rejected broadcasts disclosed in evidence/native-round3/RESULT.md), sender delta 0 wei on all 21 — and it is still not presented as a long live sequence.
A longer multi-step live run may exercise more distinct live
transitions; that gap is conceded, not relabelled. Around those 21 transactions sits verification a judge can re-run without trusting this page:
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

## Historical Atlantic deployment (verified at deployment time)

Singleton deployment, from the filled deployment record now on this
submission branch at `deployments/atlantic-testnet.json`
(`verified: true`, historical commit `91998ce`, sourced read-only from
the main repo in Phase 8.5.87 S2; clearly historical evidence, not
current RPC health):

| Contract | Address |
|---|---|
| Library (GasPassPaymasterLib) | `0xDBd83852F3f4D5BD674655B4f93d8A638bB014f0` |
| Registry | `0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e` |
| Defender (SelfDefendingController) | `0x11B6d8C46F3EA863Bd29415F96F19D58D59fC68b` |
| NFT (GasPassNFT) | `0xe87176463CE09285a129d05a7eaccA053B15d739` |
| Paymaster (singleton) | `0x1CD0503bacfa3De01239C38987308c718A67e50E` |
| Reservation | `0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493` |
| Policy ID | `0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3` |

- EntryPoint deposit **5 ether**; stake **1 ether / 86,400 s**; fee ceiling
  **5 gwei**; `isLive() = true`; **streams disabled**
  (`streamsEnabled: false`, no stream controller deployed).

Per-policy unit deployment (Phase 8.5.74):

| Contract | Address |
|---|---|
| Paymaster (unit) | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` |
| Defender | `0x083fc6dc720bc3Db8912815619433Bbc27DefAA7` |
| Reservation | `0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92` |
| Policy ID | `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e` |

- EntryPoint deposit **2 ether**; `isLive() = true`; policy **ACTIVE**;
  fee ceiling **5 gwei**.

Deployment verification: **VerifyDeployment 24 passed / 0 failed /
0 warnings**; bytecode provenance checks **B2 P3 PASS, P4 9/9 MATCH**
(`docs/archive/DASHBOARD_GUIDE.md`, `app/src/data/proofEvidence.ts`).

Live paymaster size is **23,520 B** (1,056 B under the EIP-170 limit),
measured by `eth_getCode` on both paymasters and matching the local build
artifact (`TEST_EVIDENCE.md` §3–§4). The 24,562 B / 14 B-margin figure in
older phase records was stale and is retired.

## Live proof (six live UserOps op1–op6; op4/op5 = real target calls, op6 = self-hosted bundler)

op6 (2026-12-13, self-hosted loopback bundler, sender spent 0): bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038 (`evidence/bundler-live/RESULT.md`); no public Atlantic bundler. op1–op5 detail below.

Source: `app/src/data/liveEvidence.ts` (Phase 8.5.76 dossier artifacts).

- **op1 (singleton) — FAILED** on-chain: bundle tx reverted
  `FailedOp(0, "AA95 out of gas")` at block 34,355,831. Forge had
  estimated 650,378 gas while the op declared 1,170,000 gas total;
  diagnosis proven by `eth_call` replay (650,378 → AA95; 1,500,000 →
  clean). The fix — `forge -g 250` — is recorded in the deployment
  runbook (`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`).
- **op2 (unit) — SUCCESS**: `handleOps` tx
  `0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
  block **34,356,572**, actual gas cost **677,057 gwei**, `success = true`.
- **op3 (singleton) — SUCCESS**: `handleOps` tx
  `0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`,
  block **34,356,647**, actual gas cost **644,597 gwei**, `success = true`.

**I1 identity (realised + unspent reserve = settled cost), exact:**

- op2: 677,057 + 241,184 = **918,241 gwei**
- op3: 644,597 + 256,574 = **901,171 gwei**

Deposit residues of **+2,517 gwei** (unit) and **+807 gwei** (singleton)
relative to the naive expectation are reconciled to the gas-metered
reconstruction in the live-proof dossier; with only two samples, whether
the residue drifts is an open question (disclosed below).

- **op4 (unit) — SUCCESS, real target call** (2026-12-11):
  ReferenceApp `run(1)` through the unit paymaster via direct
  `handleOps` tx
  `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`,
  block 34,421,761, `success=true`, actualGasCost 534,051 gwei,
  SpendSettled base 912,122 / stream 0, I1 wei-exact (912,122 =
  262,122 + 650,000; 534,051 + 378,071 = 912,122 gwei; settledSpent
  residue -826 gwei), policy ACTIVE single allowlist ReferenceApp /
  `0xa444f5e9`, net spend 0.000598683 PHRS (cap 0.0010); pause/update/
  activate/reserve txs and the disclosed handleOps gasLimit deviation
  (1,104,170 < declared 1,170,000 plan check) are in
  `evidence/live-target-call/`. No bundler claim.
- **Option B**: `GasPassWillPayPolicy` deployed
  `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (tx
  `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`,
  block 34,422,035, code 6,438 B) as an own-funded, self-administered
  policy ledger — holds no funds, pays no gas, Decision 0/8/9 parity
  only, NOT live native 0x53 sponsorship for the ledger, ABI mismatch
  disclosed (live native runs through the funded `GasPassNativeSponsor`:
  organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` boundary+control proof 2026-12-13, sender delta 0 both, locked then 204.999772581 PROS; extended 2026-12-15 (M + F) to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored cumulative, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7))); 6/6 boundary checks, consume
  0.02 -> 0.01985, settle(false) no refund; deviation (stop after
  deploy, one resume, no tx failed/resent) in
  `evidence/native-willpay-adapter/`. Combined A+B spend 0.002769227
  PHRS (cap 0.0070); wallet A final 0.021843886959771827 PHRS,
  nonce 62.

- **op5 (full-stack unit) — SUCCESS, real target call under scoped
  grant** (2026-12-12): ReferenceApp `run(1)` through paymaster
  `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` via direct `handleOps` tx
  `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1`,
  block 34,440,348, `success=true`, actualGasCost 680,425 gwei, I1
  wei-exact (settled 923,845 = 273,845 + 650,000; 680,425 + 243,420 =
  923,845 gwei); grant registered tx
  `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f`
  (block 34,439,906) with live in/out-of-scope discrimination;
  `evidence/full-stack-redeploy/`. No bundler claim.

Honest scope: op2/op3 were empty-batch no-ops under empty allowlists;
op4/op5 prove real target calls via direct `handleOps` (historical);
op6 proved self-hosted bundler transport live 2026-12-13 (tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`;
no public bundler).

## Phase 1 feature expansion

Source: `docs/archive/FEATURE_EXPANSION_REPORT.md`, `docs/archive/PHASE_1_COMPLETION_REPORT.md`.

- **Hierarchical QuotaEngine** — 15 quota dimensions, reservations,
  freeze, invariants 4/4.
- **EIP-712 ScopedAuthorization** — scoped, signed authorizations; target/selector scope enforced per operation (2026-12-11 High fix, 29-test enforcement suite), live on a minimal scoped-enforcement proof unit on Atlantic (registry `0x45fE53C26ded609f1F8d240270d303e99555096e`, paymaster `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, EP deposit 0.045 PHRS; defender/stream/reservation absent by design, singleton/unit unchanged; `docs/LIMITATIONS.md` #13, `evidence/scoped-authorization-deploy/RESULT.md`).
- **One-time activation / reusable integration SDK** with templates and an
  example DApp (activate once, then repeated gasless calls).
- **Sponsor Intelligence Dashboard.**
- **Quota proof / adversarial suite: 16/16 scenarios PASS** (53 tests,
  plus Anvil real-transaction evidence for 8 scenarios).

The paymaster contract changed **0 bytes** during the expansion
(23,520 B before and after); nothing was redeployed for Phase 1.

## UI / UX

- Design system with **light and dark** themes (`docs/archive/UI_DESIGN_SYSTEM.md`).
- **Trust architecture (Phase 8.5.83, `c5ca41e`):** a 4-axis env-bar
  (environment, RPC connection, configured-address check, historical
  verified-deployment record — the last explicitly labelled historical,
  never implying current RPC health); one shared posture model
  **HEALTHY / DEGRADED / CRITICAL / UNKNOWN / NOT CONNECTED** in which
  HEALTHY is impossible in demo/disconnected/unverified/unread states;
  and full provenance on metrics (kind, detail, snapshot age, last sync,
  unavailable reason — unavailable renders "—" plus reason, never 0;
  sample data visually distinct). Source:
  `app/docs/UIUX_TRUST_OVERHAUL_REPORT.md`, `app/src/trust.ts`.
- App test battery **1,931/1,931** current (34 suites, 2026-12-16
  bug-hunt recount: 1,880 + 7 (06:30 round) + 5 (08:30 round)
  + 3 (10:30 round) = 1,895, + 2 fix-all checks = 1,897,
  + 10 A-Z bug-hunt checks = 1,907, + 4 bug-hunt round-2 checks = 1,911,
  + 20 A-Z fix detector checkpoint fail-closed checks = 1,931; recount arithmetic in
  `SUBMISSION_PROOF.md` §6; typecheck and production build exit 0).
- **WCAG 2.2 AA contrast criteria pass on recomputation**
  (`docs/archive/ACCESSIBILITY_REPORT.md`); no screen-reader session has been run,
  so this is not a full WCAG conformance claim (disclosed below).
- Screenshots in `app/docs/screenshots/` (23 overhaul PNGs, 01–23,
  Phase 8.5.83, plus 6 final live/demo PNGs, 5 Frost Blue identity
  PNGs, and screenshot report). Currency inventory — which captures
  match the current royal blue + white UI and which are
  historical/stale:
  `docs/SCREENSHOTS.md`. Current demo is v15 (2:05, English voiceover +
  captions, royal blue + white UI, 205 PROS locked, Verify-All
  17 PASS / 0 FAIL / 1 N/A); superseded v9 states its recording-time counts (claims 77/77, SDK
  856/856, app 1,744/1,744; current SDK 1,091/1,091 (published npm v0.1.35 suite 1,030/1,030), app 1,931/1,931,
  claims 99/99) and predates the 2026-12-13 native funding
  (historical recording); the superseded v8 recording counts
  (1,942/808/1,696 at `23c0949`) are likewise recording-time, not
  current; see
  `docs/DEMO_SCRIPT.md`.

## Audit (Nemotron, Phase 8.5.77) and owner decisions (8.5.80)

The Nemotron audit and the agent hardening audits below are
**agent/model audits, not an independent external audit**; no such
claim is made.

Historical audit verdict at audit time: **NOT READY**
(`docs/archive/FINAL_AUDIT_REPORT.md`). Findings QE-1, QE-5, QE-14, QE-16, and SA-5
were **fixed and verified** (6/6 repro tests, 4 invariants, quota-proof
53/53). Two blockers were then closed by explicit owner decision on
2026-12-11:

- **B1 / MED-1 — RESOLVED by owner decision** (~14:12 Dhaka): at audit time
  MED-1 was **DISPUTED** (a cited decision-doc sentence belonged to a
  deleted branch); the owner accepted the B-1:1 bound — a compromised
  sponsor is bounded to its own policy's deposit — closing the order. The
  audit-time DISPUTED record remains history; the decision supersedes it
  for submission. No further MED-1 remediation.
- **B2 / QuotaEngine gas budget — RESOLVED, advisory-only** (~14:16 Dhaka):
  realistic configurations work end-to-end; the maximal fully-configured
  configuration still deadlocks after Phase 8.5.81 gas optimization
  (`check()` 105,686 gas > 60,000 stipend; first-write `consume`
  243,636 > 150,000 stipend) and is a **documented limitation**, pinned
  by test. Safe-fix routes were evaluated and rejected with proof; no
  stipend redesign was adopted then. **Superseded in-repo
  2026-12-13:** sentinel warm-up + reservations-never flag + measured
  stipend raises close the deadlock in-repo (superseded 2026-12-13:
  QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`) —
  `docs/LIMITATIONS.md` item 3).

Ship gates, last re-evaluated in 8.5.80 (not re-scored at HEAD
`f56148a`): **5 PASS / 3 PARTIAL / 0 OPEN** (gate 4: no live detector
feed; gate 7: R-23 disclosed + B2 documented limitation; gate 8:
final-tree certification blocked by the unverified submission route
only). Readiness score at that evaluation: **6 PASS / 0 FAIL /
3 PARTIAL / 2 PASS-with-note** (partials: R-23, key rotation, B3 route).
See `docs/archive/SUBMISSION_READINESS.md` §6 and §9.

## Elite hardening (Phase 8.5.84, HEAD `f56148a`)

Source: `docs/archive/PHASE_8_5_84_ELITE_HARDENING_AUDIT_REPORT.md` (agent audit,
not independent external). **42 classified findings — 0 CRITICAL,
5 HIGH, 20 MEDIUM, 13 LOW, 4 INFORMATIONAL; 34 fixed**, one mitigated
with its full harness deferred, seven deferred/informational with
explicit reasons. Material fixes spanned contracts/accounting
(policy-loosening governance bypass, cross-user stream-quota confusion,
allowlist gas-griefing, QuotaEngine zero-input griefing), SDK/API
(strict bundler receipt/envelope validation, ambiguous-submission
reservation retention, bundler timeout), and frontend/DevSecOps
(fail-closed env/config parsing, unknown-never-zero presentation,
provenance/settlement integrity, RPC dedupe). Demonstrably stronger,
**not production-certified**; the limitations below remain.

## Differentiation delivered (Phases 8.5.88–8.5.89)

- **Policy simulation / dry-run** (`sdk/src/simulate.ts`, Policy Engine
  simulator panel): accept/reject/limited verdicts with provenance and
  stale-state downgrade; Session 2 ChallengeSponsor boundary cases are
  pinned for parity in SDK and app suites. Simulation sends no
  transaction and consumes no quota.
- **Receipt reconciliation verifier** (`sdk/src/reconcile.ts`,
  `sdk/RECONCILE.md`): offline, wei-exact reconciliation of submission,
  bundler claim, chain receipt/logs, and quota/accounting state;
  verdicts reconciled/mismatch/ambiguous/inconclusive. Real boundary,
  control, op2, and op3 fixtures reconcile; adversarial malformed
  receipts are pinned. It proves supplied evidence agrees; receipt
  authenticity still requires a trusted caller-fetched RPC source.
- **Quota explainability** (`sdk/src/explain.ts`,
  `sdk/EXPLAINABILITY.md`, dashboard explanation panels): structured
  accepted/rejected/limited/inconclusive outcomes with triggered and
  binding boundary, current/limit/remaining/shortfall, window/reset
  caveats, exact remediation, raw code preservation, provenance, and
  confidence. Only Decision 0/8/9 semantics are claimed; undocumented
  codes and contradictions are inconclusive, never invented.
- **Evaluator path:** judge-first `README.md`,
  `docs/ARCHITECTURE_OVERVIEW.md`, offline runnable
  `docs/QUICKSTART.md` + `sdk/examples/quickstart.ts`, and
  `docs/DEMO_SCRIPT.md` (<3 minutes).

## Test evidence (Session 4 integration, coordinator-verified 2026-12-11;
Foundry/detector labelled by measurement commit)

- **Foundry: 1,954 passed / 0 failed / 0 skipped (1,954 total, 124 suites; +12 QuotaMaximalConfig tests 2026-12-13, +35 native-adapter tests Phase 8.5.97, +29 Day 1 S1-02/03/04 security-fix tests, +34 Gap 4 GasPassNativeSponsor tests, +48 Gap 2 R-23/streams hardening tests, +26 Round 4, +13 Round 6, +22 Round 8 tests, 2026-12-12)**,
  exit 0 — fully green since Phase 8.5.96, which fixed all
  56 former failures + 2 skips (21 test-rig setup, 35 outdated
  expectations, 0 contract bugs; changes only under `tests/`, no
  production contract touched). (Historical: 1,469/56/2 before
  8.5.96; 1,430/56/2 pre-fix baseline; 1,437/56/2 at 8.5.80;
  1,443/56/2 at 8.5.81/8.5.83 baseline.)
- **SDK (vitest): 1,091/1,091** (58 files; 2026-12-15 recount: 884 + 27 native doctor/verify tests in 2 new files + 8 A-Z bug-fix regression tests + 20 bug-hunt S1 regression tests in 1 new file + 22 deep bug-hunt regression tests in 1 new file + 7 native-doctor water-level tests (warn + supplied-level verify) + 5 sponsor-audit CLI tests + 3 doctor preview-parity tests + 5 audit-fix S3 gate/script regression tests in 1 new file + 1 execute() call-validation regression test (bug-hunt 2026-12-16 06:30) + 4 validation regression tests (08:30 round) + 5 bug-hunt 10:30 regression tests (eth_getCode non-hex, explain quota-shortfall, paymasterData/pack bounds) + 8 reconcile fail-closed regression tests (fix-all round) + 14 bug-hunt Sergeant-1 regression tests in 1 new file  + 17 bug-hunt integration residual regression tests in 1 new file + 20 A-Z bug-hunt 2026-12-16 regression tests in 1 new file + 27 bug-hunt round-2 regression tests in 1 new file + 6 improvement-session DX regression tests + 8 A-Z fix regression tests in 1 new file (agent-grant typedData tamper-check, CLI numeric bounds, forecast/doctor self-reject) (= 1,091); published npm v0.1.35 suite 1,030/1,030; repo 1,091/1,091 (+61 repo-only; previous v0.1.31 suite was 866); recount arithmetic in
  `SUBMISSION_PROOF.md` §6; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool), exit 0; `npm run typecheck`,
  `npm run typecheck:examples`, `npm run example:quickstart`, and build
  all exit 0.
- **Detector (Python):** detector suite **404/404**, monitor suite **76/76** (Candidate B cursor pipeline,
  2026-12-11; +2 Day-1 hardening); adversarial
  suite 83/85 with 2 expected-fail findings remaining (unshipped
  fallback events F3, mid-plan divergence F7 — see
  `detector/tests_adversarial/README.md`).
- **App: 1,931/1,931** (34 suites; recount in `SUBMISSION_PROOF.md` §6),  typecheck exit 0, build exit 0;
  **WCAG 2.2 AA contrast** on recomputation (no screen-reader session; not a full conformance claim).
- Compiled sizes (Round 8, `scripts/check-contract-sizes.mjs` gate):
  paymaster 24,281 B (margin 295 B), library 24,498 B (margin 78 B),
  registry 18,794 B, defender 11,457 B, QuotaEngine 23,678 B
  (margin 898 B) — all under the 24,576 B EIP-170 limit. Compiled
  sizes are not live sizes: the deployed units predate Round 8
  hardening (historical live paymaster 23,520 B, registry 16,937 B,
  live defenders 10,893 B); Round 8 contracts are not deployed.

## Honest limitations (disclosed, not hidden)

- **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`.**
- **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there** (Sergeant
  2b, 2026-12-13): sentinel warm-up + reservations-never flag +
  measured stipend raises (defender check 125k, lib checkQuota-only
  155k, registry forward 210k inside the unchanged 400k cap).
  Maximal `check()` 111,476, first-write `consume` ~122k — both fit,
  pinned by tests. Live Atlantic units keep the old stipends, so
  maximal configuration on legacy units remains advisory-only; quota unit only (above), until an
  owner-approved redeploy; no deploy was done in this change.
- **Detector feed is browser-local by default and bounded**: the Sponsor Intelligence
  screen scans a 10,000-block window in-browser (UNKNOWN on RPC
  failure/empty window, compact 4,000-event checkpoint, no hosted
  service). An optional operator indexer checkpoint seam
  (`VITE_DETECTOR_INDEXER_URL`) exists in code — hash-verified,
  completeness labelled indexer-attested, RPC fallback — but no
  indexer is configured or hosted. D2/daemon monitor figures
  elsewhere remain a dated snapshot (pinned block 34,357,252,
  2026-12-11), not a live feed.
- **Streams OFF on old units, ON only on the closure unit**; stream-settled I1 proven live there (direct `handleOps`), unproven via bundler.
- **`PostOpRevertReason` live decoding is unproven** — no live instance
  exists (the event exists only in the EntryPoint v0.7 interface).
- **D-9 stranded residual**: 0.0406286 ether per unit, accepted, no
  rescue path.
- **No public/production bundler** exists for Atlantic; op1–op5
  were submitted via direct EntryPoint `handleOps`, and op6
  (2026-12-13) via a self-hosted loopback bundler shim only.
- **Alchemy `eth_getLogs` 10-block cap** constrains log scanning; the
  monitor fails closed under it.
- **Hosted dashboard is LIVE-default read-only** (https://nsarosh.github.io/gaspass/;
  UNKNOWN/NOT CONNECTED on RPC failure, not a live-health guarantee);
  demo and live data are never mixed, and no fake live data is shown.
- **No screen-reader session** has been run (WCAG 2.2 AA passes on
  contrast recomputation and keyboard checks only).
- Static analysis: Slither 0.11.6 was run and triaged 2026-12-12
  (`docs/STATIC_ANALYSIS_REPORT.md`, incl. a same-day re-run delta),
  with a manual-review code-quality pass 2026-12-13; solhint is not
  installed, Slither does not run in CI, and neither is an external
  audit — a bounded layer, not a pass. Detector Python tests are
  current at 404/404 (monitor 76/76).
- Timelock (D-5) is **undeployed with no signers**: scripts built, no
  timelock deployed, roles not renounced; single-operator interim
  (wallet A holds all keys/roles until handover).
- **Monitor snapshot is singleton-only** (dated, pinned block
  34,357,252); the unit paymaster has no equivalent live monitor
  snapshot; the Sponsor-Intelligence-screen live feed is browser-local
  (10,000-block window) and scans the singleton plus the unit/proof
  paymasters when configured — the dated monitor snapshot above is the
  singleton-only part.
- **Rig pin is REHEARSAL-ONLY** — rehearsal evidence, not live
  evidence; it must not be cited as a live deployment pin.
- **Public repo live; clean-clone gate PASSED (2026-12-11, Phase 8.5.92 Session 7):**
  https://github.com/Nsarosh/gaspass (default branch `main`, MIT,
  root `LICENSE`, Copyright (c) 2026 Noman Siddik Arosh); initial
  push and logged-out public verification completed 2026-12-11
  (Phase 8.5.93 Session 8).
- **Dependency audit unknown**: `npm audit` returned 403
  (policy-blocked), so dependency vulnerability status is unknown —
  not a pass. CI workflow (`.github/workflows/ci.yml`) added
  2026-12-11 (Phase 8.5.95 Session 10); first CI run (48775449129, commit `bb916fb`): SDK, app and
  detector+monitor jobs passed; the Foundry job reproduced the exact
  baseline (1,469/56/2) but its step aborted on forge's expected
  exit 1 under Actions' `bash -e` before the baseline check ran —
  fixed with `set +e` in the follow-up commit, whose CI run is the
  one the badge reflects.
- **Key rotation is the user's action** and remains outstanding
  (recommended because a key was pasted in chat; no secret is
  reproduced here).
- Foundry suite is fully green (1,954/0/0; green since Phase 8.5.96, native adapter added Phase 8.5.97); that
  is a statement about this suite passing, not a proof of absence of
  bugs — R-23 (scoped closure above) / QuotaEngine / MED-1 items stand as stated.
- Phase 8.5.81 evaluated MED-1 hardening and a QuotaEngine deadlock
  fix under strict safety conditions. Neither baseline was traded:
  MED-1 remains the accepted B-1:1 bound (candidate hardening needed
  topology/redeployment or added false-halt risk), and QuotaEngine
  remained advisory-only for the fully-configured case at that time
  (no safe fix within CH-48 then; in-repo fix landed 2026-12-13,
  not deployed at that time — superseded: QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `evidence/quota-redeploy/RESULT.md`)). Measurable adopted improvement: realistic `check()`
  margin widened 766 → 2,913 gas (8.5.81), re-measured 2,891 gas at
  HEAD `f56148a` (57,109 gas, 8.5.84).

## ChallengeSponsor Step 2 compliance (mandatory; evidence complete)

Real official requirement (corrects the stale claim in older research):
ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`,
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`,
SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`; Step 2
quotas A 0.02 / B 0.01 / C 0 PROS. Required: ≥2 quota-boundary checks
(≥1 on-chain) + B clean control transaction + confirmed receipts.
Status: **executed 2026-12-11 under owner authorization and
independently receipt-verified.** Boundary 1 A `run(0)` status 0,
block 34,405,531:
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`;
quota A 0.02→0.01985 PROS, sender delta 0. Zero-spend boundaries:
C Decision 9, A exact-edge Approved vs over-edge Decision 9, gasLimit
300,001 Decision 8. Control B `run(1)` status 1, block 34,405,552:
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`;
quota B 0.01→0.00985 PROS, sender delta 0. Evidence:
`evidence/challenge-sponsor/RESULTS.md`; plan:
`evidence/challenge-sponsor/TX_PLAN.md`; route,
judging (usefulness, boundary verification, reproducibility), and
required artifacts (Git repo, README, verification scripts, tx hashes):
`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`.

## Remaining before submission

1. **Confirm registration status** (owner-supplied Discord/Telegram;
   track is already settled — Track 1 `Custom willPay Policy
   Contract`, organizer-funded 205 PROS locked 2026-12-13, see
   header; binding deadline 19 Dec 2026, 21:59 Asia/Dhaka).
2. **Dec 15 email decision** (clarification-only draft ready/unsent;
   cutoff 16 Dec 21:59 Asia/Dhaka; assessment: not required for
   mandatory compliance).
3. **Hosted demo DONE** (deployed 2026-12-11 owner-approved at
   https://nsarosh.github.io/gaspass/ — read-only, LIVE read-only
   Atlantic RPC default, demo toggle DEMO-labelled, stream/trust
   UNCONFIGURED, Sponsor-Intelligence-screen live detector feed wired (browser read-only log scan; D2 snapshot figures remain dated), RPC failure
   NOT CONNECTED/UNKNOWN; record in `docs/HOSTED_DEMO_PLAN.md`).
   Public repo + MIT are live and current demo v15 is public (2:05/125 s,
   5,873,227 bytes, English voiceover + captions; current royal blue +
   white UI, 205 PROS locked, sender delta 0 wei on boundary/control,
   Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips
   exactly 3 checks to FAIL)
   (https://github.com/Nsarosh/gaspass/releases/tag/demo-v15 — direct asset https://github.com/Nsarosh/gaspass/releases/download/demo-v15/gaspass-demo-v15.mp4).
   Superseded v9 (states recording-time counts claims 77/77, SDK 856/856,
   app 1,744/1,744, npm v0.1.30; predates native funding) and earlier are history.
4. **Owner's final go + screenshot**, then submit via
   https://forms.gle/MZh3wVj4VYKg8qb36.

R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`. The legacy/unlatched residual is disclosed for the owner to weigh at submission time, not a hidden defect.
