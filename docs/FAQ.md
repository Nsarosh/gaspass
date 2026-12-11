# GasPass — Evaluator FAQ

Short answers for evaluators. Every claim here is labelled with its
evidence or its limit; the full record is in `README.md`,
`SUBMISSION_README.md`, and `EVIDENCE_PACK_INDEX.md`. Nothing in this
FAQ upgrades a limitation into a feature.

## What is GasPass?

Reusable gas-sponsorship infrastructure for the Pharos Atlantic
testnet (chain ID **688689**), built on the canonical ERC-4337
EntryPoint v0.7.0 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`.
It is contracts (`contracts/`) + a TypeScript SDK (`sdk/`,
`@pharos-gaspass/sdk`) + a read-only dashboard (`app/`) + a read-only
Python detector/monitor (`detector/`). A sponsor funds a paymaster
policy; user operations are sponsored under per-policy caps, quota
dimensions, reservations, and a self-defending controller, with
reserve-inclusive postOp accounting that can be verified wei-exactly,
offline. Public repository: https://github.com/Nsarosh/gaspass
(default branch `main`, MIT license). Competition track:
**Preflight Guard/Monitor (SDK or CLI)**.

Why it exists: on Pharos the fee is charged by `gas_limit`, not gas
used, so a UserOp that declares a huge limit costs the sponsor the
full declared amount even if execution is trivial. Pharos has a
native sponsored-transaction path (type `0x53`), but no published
"willPay" interface in official sources, and no public ERC-4337
bundler for Atlantic (`docs/PHAROS_COMPATIBILITY.md`,
`docs/BUNDLER.md`), so the validation-time bounds, quota accounting,
and after-the-fact proof have to be built — that layer is GasPass.
A native willPay policy adapter also exists and is deployed as an
own-funded, self-administered policy ledger (parity only, no live
native sponsorship — `docs/NATIVE_WILLPAY_ADAPTER.md`,
`evidence/native-willpay-adapter/`; see Limitations).

## How do sponsorship and quota boundaries work?

1. An admin creates a policy (caps, budgets, target/selector
   allowlists, expiry); the sponsor funds the paymaster's EntryPoint
   deposit. A policy spends the deposit only while also allowlisted
   on the paymaster (default deny) — two independent gates.
2. The sponsor/admin authorizes the user's smart account once
   (`activate()`); repeated sponsored calls then need no sponsor
   action.
3. The SDK pre-reserves the worst-case cost
   (`sum of gas limits × maxFeePerGas`) against the UserOp hash
   before signing (default; without it, N concurrent ops can
   overshoot by (N−1) × `maxSpendPerTx`).
4. `validatePaymasterUserOp` enforces, in order: liveness/pause and
   circuit breaker; caller is the EntryPoint; policy active; user
   authorized; entitlement re-checked in the registry (holding the
   NFT alone never authorizes); target/selector allowlist
   (empty = deny); **the gas bound**
   `callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx`
   plus per-component caps and paymaster gas floors; worst-case cost
   vs `maxSpendPerTx`; per-user quota/daily limits; sponsor budget
   and global caps; rate limits; reservation validity. `validUntil`
   is clamped to policy/authorization/token/stream expiries and
   enforced by the EntryPoint at inclusion.
5. The EntryPoint executes and charges the deposit; `postOp` settles
   reserve-inclusively (`actualGasCost + postOpGasReserveCost`). A
   reverted inner call still settles — the sponsor paid, and the
   spend is recorded. A stream cancelled mid-flight makes `postOp`
   revert rather than fall back to the base ledger (fail-closed).

Quota dimensions: `QuotaEngine` provides 15 hierarchical quota
dimensions with reservations and freeze. The maximal
fully-configured configuration exceeds the validation stipends
(`check()` 105,686 > 60,000 gas) and is **advisory-only by owner
decision** — a documented limitation, not a hidden one. Realistic
configurations work (`check()` 57,109 / 60,000 gas; margin 2,891 gas,
to be monitored). Two topologies are deployed: a singleton paymaster
and a per-policy unit paymaster (B-1:1 — a compromised sponsor is
bounded to its own policy's deposit; owner-accepted bound for
MED-1). **Streams are OFF** on the live deployment.

Boundary behaviour was also verified directly against the
challenge's official `ChallengeSponsor`
(`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`; quotas A 0.02 / B 0.01
/ C 0 PROS). That contract is not a GasPass contract; the evidence is
about boundary behaviour an evaluator can re-check
(`evidence/challenge-sponsor/RESULTS.md`):

| Case | Result | Evidence |
|---|---|---|
| Boundary A `run(0)` — approved, target reverted | Receipt status **0**, quota 0.02 → **0.01985 PROS** (reserve 0.00015 kept despite revert), **sender paid 0** | tx `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d` |
| Control B `run(1)` — clean success | Receipt status **1**, quota 0.01 → **0.00985 PROS**, **sender paid 0** | tx `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61` |
| Exact edge (read-only) | Reserve == remaining quota → **Decision 0 Approved** | block 34,405,378 |
| Over edge (read-only) | Same at +1 wei fee → **Decision 9 InsufficientBudget** | same |
| Gas bound / zero quota (read-only) | `gasLimit` 300,001 → **Decision 8**; quota 0 → **Decision 9** | same |

## How do I verify receipts independently?

An SDK/bundler "success" is a claim, not proof. `reconcileReceipt`
(`sdk/src/reconcile.ts`, `sdk/RECONCILE.md`) checks submission,
bundler claim, chain receipt/logs, and quota/balance accounting
against each other **wei-exactly, with no tolerances**, returning
`reconciled` / `mismatch` / `ambiguous` / `inconclusive`. A bundler
claim alone can never produce `reconciled`; missing evidence is
`inconclusive`, never success; a timed-out submission with no chain
receipt is `ambiguous`, not safe to re-submit.

Three ways to check, weakest to strongest:

1. **Offline quickstart** (below): both transactions above reconcile,
   and a 1-wei tamper flips the verdict to `mismatch`.
2. **Pinned tests:** `npm --prefix sdk test` — fixtures in
   `sdk/test/reconcile.test.ts` cover the real boundary/control pair,
   the op2/op3 accounting identities (op4 identity in app live-evidence tests), and adversarial malformed
   receipts. The full SDK suite needs Anvil on PATH and the
   `forge build` artifacts in `out/` first (`docs/QUICKSTART.md` §3
   gives the exact order).
3. **On-chain, yourself:** fetch each tx hash from an Atlantic
   RPC/explorer you trust (`eth_getTransactionReceipt`), confirm
   status, the `QuotaReserved` log, and quota/balance state at
   block−1 vs the receipt block; feed those values into
   `reconcileReceipt`. Reconciliation proves the supplied pieces
   agree; chain truth requires a receipt source you trust — that
   boundary is stated in `sdk/RECONCILE.md`, not papered over.

Live GasPass proof is five UserOps: op1 (singleton) **FAILED**
on-chain (`FailedOp(0, "AA95 out of gas")`, block 34,355,831); op2
(unit) and op3 (singleton) succeeded empty-batch with the I1 identity
exact to the wei (op2: 677,057 + 241,184 = 918,241 gwei; op3:
644,597 + 256,574 = 901,171 gwei); op4 (2026-12-11) proved a real
target call — ReferenceApp `run(1)` through the unit paymaster via
direct `handleOps` (tx
`0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`,
block 34,421,761, `success=true`, actualGasCost 534,051 gwei, I1
wei-exact; `evidence/live-target-call/`); op5 (2026-12-12) proved the
same real target call through the full-stack unit under a registered
scoped grant via direct `handleOps` (tx
`0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1`,
block 34,440,348, `success=true`, actualGasCost 680,425 gwei, I1
wei-exact; `evidence/full-stack-redeploy/`). No bundler claim.
Deployment record (historical,
commit `91998ce`, VerifyDeployment 24/0/0):
`deployments/atlantic-testnet.json`.

## How do I run the quickstart offline?

Fastest path — one command from a fresh clone at the repo root:
`./judge-repro.sh` (Node ≥ 20; installs SDK dependencies once if
needed, then runs offline: quickstart + curated
simulation/explainability/reconcile/preflight tests + recorded
Decision-parity cases, honest PASS/FAIL verdict, no transaction).
Preflight-guard CLI: `npm --prefix sdk run preflight -- --help`
(`sdk/PREFLIGHT_CLI.md`). Or just the quickstart:

```bash
npm --prefix sdk install            # once; Node >= 20; may need network
npm --prefix sdk run example:quickstart   # runs offline
```

After the one-time dependency install, the run itself needs no
network, wallet, signing, or secrets. It simulates the exact quota
edge (accept, Decision 0) and the +1-wei-fee over-edge (reject,
Decision 9, with remediation), reconciles boundary A and control B
wei-exactly, then shows a 1-wei tamper flipping the verdict to
`mismatch`. Exact expected output and what each step does/does not
prove: `docs/QUICKSTART.md`. Source: `sdk/examples/quickstart.ts`,
pinned by `sdk/test/quickstart.test.ts`. A clean-clone gate (fresh
clone + offline quickstart) PASSED on 2026-12-11.

Full test commands (SDK, app, Foundry, detector) are in
`docs/QUICKSTART.md` §3, including prerequisites: Foundry
(`forge`/`anvil`) and a recursive clone for the contract path,
Node ≥ 22.18 for the dashboard app, Python 3 for the detector.

## What were the 56 Foundry failures? (fixed in Phase 8.5.96)

They are gone. The Foundry suite is now **fully green: 1,762 passed /
0 failed / 0 skipped** (110 suites; 1,527 after Phase 8.5.96, +35
native-adapter tests Phase 8.5.97, +37 ScopedAuthorization
scope-enforcement tests, +29 Day 1 S1-02/03/04 security-fix tests,
+34 Gap 4 GasPassNativeSponsor tests and +48 Gap 2 R-23/streams
hardening tests 2026-12-12, `forge test` exits 0), and CI
gates on exactly that — any failure, skip, or lost passing test fails
the build (`docs/CI.md`).

In plain language, the old 56 failures + 2 skips were **problems in
the tests, not in the contracts**: 21 came from test-rig setup (the
harness deployed contracts in an order that clashed with a safety pin
in the controller), 35 were outdated expectations (tests still
asserting old behaviour after deliberate fixes — e.g. rogue-mock drain
pins, validation-wiring pins, and pre-fix probes), and the 2 skips
were live-network checks that now also run an offline equivalent
locally (the live branch remains available behind an explicit opt-in
flag). Classification found **zero real contract bugs** and nothing
unfixable, and the fix changed only files under `tests/` — no
production contract was touched, so contract sizes and the live
deployment are unchanged. That does not mean the contracts are
proven bug-free — only that this suite, as written, now passes in
full; the open limitations below (R-23, QuotaEngine, MED-1 bound)
stand exactly as before. The other suites are green as measured:
SDK **351/351**, dashboard app **747/747**, detector **419/419**,
intelligence **40/40**, monitor **59/59** (provenance and commands: `README.md` "Test
evidence", `docs/QUICKSTART.md` §3). The submission bundle is 125
files (`submission-bundle/MANIFEST.md`).

## What are the limitations?

Disclosed, not hidden (full list: `README.md` "Limitations",
`SUBMISSION_README.md` "Honest limitations"):

- **R-23 OPEN** (High): cancel/revoke halves mechanism-safe only;
  cumulative loss unbounded. Gap 2 hardening evidence (2026-12-12,
  `docs/R23_STREAMS_HARDENING.md`) pins the exposure bound, recorded
  lifecycle cycle and defender-cap behaviour locally — still OPEN,
  streams OFF.
- **QuotaEngine fully-configured case is advisory-only** (owner
  decision): maximal configuration deadlocks against validation
  stipends; realistic `check()` margin is 2,891 gas.
- **MED-1** is bounded, not eliminated: the B-1:1 unit topology
  confines a compromised sponsor to its own policy's deposit
  (owner-accepted bound).
- **Real target call proven live via direct `handleOps` only**
  (2026-12-11, ReferenceApp `run(1)` through the unit paymaster,
  I1 wei-exact; `evidence/live-target-call/`); earlier live ops were
  empty-batch no-ops and bundler live transport remains unproven
  (local/mock proven, Gap 3). **Streams OFF**; stream-settled I1 is
  proven locally (wei-exact, Gap 2) but unproven live.
  `PostOpRevertReason` live decoding unproven (no live instance
  exists).
- **No public bundler** for Atlantic; bundler transport is
  local/mock-proven only (SDK error taxonomy + receipt-poll backoff,
  32 tests over a local mock bundler, `docs/BUNDLER.md` §9) and
  unverified live end-to-end (live UserOps used direct `handleOps`);
  safe-mode bundling needs a Debug-API RPC the public endpoint lacks.
- **Detector feed browser-local, monitor snapshot dated**: the AI
  screen scans a bounded 10,000-block singleton window in-browser
  (UNKNOWN on RPC failure/empty window; no hosted service); daemon
  monitor figures elsewhere are a dated snapshot (pinned block
  34,357,252, singleton-only), not a live feed.
- **Native willPay adapter deployed, parity only**: `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. This does **not** claim live native type-0x53 sponsorship through GasPass: payer registration and locked-balance funding in SponsorRegistry are organizer-gated (~200 PROS water level) and were not performed. ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`
  (`docs/NATIVE_WILLPAY_ADAPTER.md`). Gap 4 adds a registration-ready
  `ISponsor.willPay(PaymentContext)` sponsor (`GasPassNativeSponsor`,
  +34 tests) — undeployed, unregistered, unfunded; registration/
  funding organizer-gated, not performed.
- **Timelock undeployed**, no signers; single-operator interim.
- Audits in this repo are **agent/model audits only** — there is
  **no independent external audit**, and no production-ready or
  fully-secure claim is made. Dependency audit status is unknown
  (`npm audit` policy-blocked — unknown, not a pass).

## Is there a demo video or hosted demo?

Yes — demo video v4 (2:34, 1080p60, captioned, synthesized sound,
no voiceover; recording counts Foundry 1,680/SDK 315/app 747,
current 1,762/351/735, see `docs/DEMO_SCRIPT.md`) is public as a
GitHub Release:
https://github.com/Nsarosh/gaspass/releases/tag/demo-v4 (direct asset
`gaspass-demo-v4.mp4`). Script: `docs/DEMO_SCRIPT.md`. Hosted demo
(read-only): https://nsarosh.github.io/gaspass/ — GitHub Pages,
deployed 2026-12-11 (owner-approved), LIVE read-only Atlantic RPC
default (LIVE only where actually read; RPC failure NOT CONNECTED /
UNKNOWN); demo/sample toggle DEMO-labelled; stream/trust
UNCONFIGURED; AI-screen detector feed browser-local (10,000-block
singleton window), D2 sections a dated snapshot. The offline quickstart /
`./judge-repro.sh` above is the reproducible demo path; labelled
screenshots are in `app/docs/screenshots/`.

## What is the license?

MIT — see `LICENSE` (Copyright (c) 2026 Noman Siddik Arosh).
Third-party components retain their own licenses: vendored libraries
under `lib/` (forge-std, OpenZeppelin Contracts), npm dependencies in
`sdk/` and `app/`, and any file carrying its own
`SPDX-License-Identifier` header are governed by those terms, not by
the root MIT grant.

## Submission status and deadline

Nothing has been submitted, registered, or emailed yet (the demo
video and hosted demo above are public; neither is a submission). The deadline is **unconfirmed**: one announcement says 19 Dec
2026, the guide campaign ends 17 Dec — planning is conservative for
**17 Dec 2026, 12:00 Dhaka**. Registration status is likewise
unconfirmed (`SUBMISSION_ROUTE_AND_READINESS.md`,
`SUBMISSION_CHECKLIST.md`).

## Where do I ask questions or report a bug?

Use the repository issues:
https://github.com/Nsarosh/gaspass/issues — templates are provided
for bug reports and evaluator questions. There is **no dedicated
security contact** (no `SECURITY.md` and no security email is
published); please do not invent one. If you believe you found a
security issue, open an issue describing the impact at a high level
without posting exploit details or any secret material, and the
owner can arrange a private channel from there.
