# GasPass — Evaluator FAQ

Short answers for evaluators. Every claim here is labelled with its
evidence or its limit; the full record is in `README.md`,
`SUBMISSION_README.md`, and `EVIDENCE_PACK_INDEX.md`. Nothing in this
FAQ upgrades a limitation into a feature. A condensed, searchable
version lives in the dashboard itself (Overview → “Evaluator FAQ”,
deep-linkable as `#/overview?guide=faq&q=bundler`), next to the
60-second judge narrative and the selectable architecture diagram
(`#/overview?guide=architecture`); each in-app answer names the
document below that carries the full answer.

## Who is this for, in plain terms?

Someone whose users should not need gas before their first
action: an app onboarding a new user with an empty wallet, a
team paying its members, a game admitting its first players, or
an agent acting without a gas balance. The sponsor — the app,
team, or operator — sets the policy (who, which contract, how
much per day) and GasPass enforces it at validation time and
accounts for settlement to the wei afterwards. That is the use
case the infrastructure is built for; it is an illustration of
intent on testnet, not a claim of live production users — the
live evidence is the boundary/control proof in `README.md`, and
the limits are in `docs/LIMITATIONS.md`.

## Hard questions, direct answers

The four weaknesses a judge should weigh first, answered in one
paragraph each — no softening. Detail and evidence for each are in
the sections below and in `docs/LIMITATIONS.md`.

**Is there a public ERC-4337 bundler for Atlantic? No.** None
exists that we could find, and GasPass does not operate one.
op1–op5 were submitted by direct EntryPoint `handleOps` calls and
are labelled that way everywhere; op6 went through a self-hosted
loopback bundler shim, which proves bundler *transport* against our
own shim — not a public service, no ERC-7562/mempool simulation,
and safe-mode bundling still needs a Debug-API RPC the public
endpoint lacks. If your scoring requires a public bundler endpoint,
GasPass does not have one; what it has is a preflight guard that
runs before any bundler, plus wei-exact reconciliation after
inclusion, whichever transport submitted the op. (§"There is no
public bundler — how does anything get submitted?", `docs/BUNDLER.md`.)

**Is this controlled by a single key? Yes.** One operator key
administers the deployed units; no separate guardian is appointed on
the live units (guardian = none), multisig/timelock are undeployed
with no signers, and roles are not renounced. The guardian role
exists in the contracts as pause/freeze-only — it cannot
unpause/unfreeze, loosen caps, or move deposits/budgets — but
appointing a distinct guardian is a future runbook step, not the
current state, so no second key can halt sponsorship independently
today. That operator key is a single point of compromise for admin
actions, and key rotation is still the owner's outstanding action.
What bounds the damage today is scope, not governance: testnet
only, per-policy unit topology confines a compromised
sponsor/operator to that policy's deposit (MED-1 B-1:1 bound,
owner-accepted; the singleton's shared deposit is the exception,
bounded only by policy caps and any defender caps actually enabled,
which default OFF), budgets fail closed at 0, and the native
sponsor's locked balance can only be drawn by sponsored fees under
its caps. None of that makes
single-key control good — it is disclosed as an interim state, not
dressed as governance. (`docs/LIMITATIONS.md` item 9.)

**Has it had an external audit? No.** There is no independent
external audit, and no production-ready or fully-secure claim is
made anywhere in this repo. The audits in-repo are agent/model
audits, labelled as such; a real Slither 0.11.6 run (80 contracts,
22 findings, each triaged, none requiring a contract change) is
recorded in `docs/STATIC_ANALYSIS_REPORT.md`, and the organizer's
source/bytecode review before locking 205 PROS was a funding
review, not an external audit. `npm audit` status is unverified
(policy-blocked endpoint), not clean. Judge the code as
unaudited testnet code with extensive tests, because that is what
it is. (§"Has it been audited? What did Slither find?")

**Is the live native proof only 2 transactions? No — it is 21.**
Boundary `run(0)` (status 0, approved-then-reverted, reserve
kept) and control `run(1)` (status 1) on 2026-12-13, then 11 more
sponsored transactions on 2026-12-15 (6 M-sequence: partial-budget
consumption, approved-then-revert at a 2 gwei maxFee, exact 300,000
gas bound, allowlist-on success, freeze recovery,
budget-exhausting final; 5 F-sequence exact-edge/freeze cases), then 8 more
round-3 sponsored transactions on 2026-12-16 (2 node-rejected
broadcasts disclosed in `evidence/native-round3/RESULT.md`),
sender delta 0 wei on all 21, locked balance down by the fees
exactly (cumulative 0.002149196 PROS; 204.997850804 PROS remains
locked, budgets 0/0, config restored). Separately, **8 decline
broadcasts landed 2026-12-16** (Decisions 9/6/8/3/2/1/4/7, type `0x53`,
status 0, sender paid 0.000357495 PROS, locked delta 0 on all eight;
all 8 decision codes broadcast) — declines are not counted in
the 21 sponsored, and the extended sequences' 38 attempts / 36
landed historical line is separate (decline 8/8 landed + 6 config
set/restore). Settle calls used operator = wallet A, so settle
role separation is weak (settle is accounting-only). A longer multi-step live
sequence still exercises more distinct live state transitions,
and on that axis GasPass's native run is still short; that gap is
conceded, not argued away. What
surrounds the 21 tx is verification density a
judge can re-run in minutes: 4 zero-spend `checkPayment` edges,
the 6-case kata pack, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A
with a +1 gwei tamper flipping exactly 3 checks, claims 99/99, and
`./judge-repro.sh` 7/7. ERC-4337 op2–op6 are a different rail and
are not counted toward native density, and offline checks do not
manufacture live transitions that never happened. If you weight
distinct live native transitions above re-runnable verification,
GasPass is thinner there. (`docs/BOUNDARY_PROOF.md` §"Boundary
density".)

## What is GasPass?

Reusable gas-sponsorship infrastructure for the Pharos Atlantic
testnet (chain ID **688689**), built on the canonical ERC-4337
EntryPoint v0.7.0 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`.
It is contracts (`contracts/`) + a TypeScript SDK (`sdk/`, published
on npm as [`gaspass-sdk`](https://www.npmjs.com/package/gaspass-sdk)
v0.1.35) + a read-only dashboard (`app/`) + a read-only
Python detector/monitor (`detector/`). A sponsor funds a paymaster
policy; user operations are sponsored under per-policy caps, quota
dimensions, reservations, and a self-defending controller, with
reserve-inclusive postOp accounting that can be verified wei-exactly,
offline. Public repository: https://github.com/Nsarosh/gaspass
(default branch `main`, MIT license). Dual-rail, native first:
**Track 1 `Custom willPay Policy Contract` is the settled primary
track** (organizer-funded 205 PROS locked 2026-12-13, live native
proof of 21 sponsored txs, 204.997850804 PROS still locked after
cumulative proof fees); the SDK/preflight guard and the ERC-4337 paymaster system
are supporting components, not the selected track, and the Track 2
variant is superseded-but-kept
(`docs/submission/FINAL_FORM_DRAFT.md` track note + §3). Settled
track ≠ submitted form: the final proof-pack form is **not yet
submitted** (due 19 Dec 2026, 21:59 Asia/Dhaka; owner go +
live-form screenshot first), and registration status remains an
owner confirmation.

Why it exists: quota/budget is *reserved* by declared
`gasLimit × maxFeePerGas`, while the fee actually settled is
`gasUsed × fee` (ChallengeSponsor kata boundary A reserved
0.00015 PROS; the vault was charged exactly the 34,233-gas fee —
`docs/BOUNDARY_PROOF.md` §1; GasPass's own funded sponsor, §3,
reserved 0.00015 PROS per proof tx and settled only the
113,693- / 113,726-gas fees, 0.000227419 PROS for that pair;
0.002149196 PROS cumulative across all 21 sponsored txs).
So a huge declared limit does not overcharge the sponsor in fees,
but it does lock up that much quota/budget at approval time — and
on the native rail an approved-then-reverted transaction keeps its
quota reserve consumed (fail-closed accounting, not extra payment).
Without validation-time bounds, declared limits alone can exhaust
a sponsor's budget headroom and crowd out legitimate users. Pharos has a
native sponsored-transaction path (type `0x53`), but no published
"willPay" interface in official sources, and no public ERC-4337
bundler for Atlantic (`docs/PHAROS_COMPATIBILITY.md`,
`docs/BUNDLER.md`), so the validation-time bounds, quota accounting,
and after-the-fact proof have to be built — that layer is GasPass.
A native willPay policy adapter also exists and is deployed as an
own-funded, self-administered policy ledger (parity only, live native sponsorship proven 2026-12-13 — `docs/NATIVE_WILLPAY_ADAPTER.md`,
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
dimensions with reservations and freeze. Scope the maximal claim
exactly: the maximal fully-configured configuration deadlocked
against the old validation stipends (`check()` 105,686 > 60,000
gas) on the legacy units; the fix (2026-12-13, sentinel warm-up +
reservations-never flag + measured stipend raises, maximal
`check()` 111,476/95,532) is **live on the QuotaEngine-maximal
quota unit only** — `0x73570EC757E9d7a717E1f5B485874C8146299D2A`
(2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`,
policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`,
isLive, deposit 0.09 PHRS, proof success, consumed
1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams
OFF; `evidence/quota-redeploy/RESULT.md`). It is **not** deployed
to the legacy/dashboard-read units: those are unchanged and
maximal config there remains advisory-only — a documented
limitation, not a hidden one. Realistic configurations work live.
Six testnet topologies are deployed (singleton, per-policy unit,
scoped proof unit, full-stack unit, latched R-23 closure unit, and
the QuotaEngine-maximal quota unit — canonical matrix:
`docs/TOPOLOGY_MATRIX.md`;
B-1:1 — a compromised sponsor is bounded to its own policy's
deposit; owner-accepted bound for MED-1). **Streams are OFF** on the old live units (ON only on the R-23 closure unit).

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

Live GasPass proof is six UserOps (op1–op6): op1 (singleton) **FAILED**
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
wei-exact; `evidence/full-stack-redeploy/`). op6 (2026-12-13) then proved bundler transport via a self-hosted loopback shim (bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists.
Deployment record (historical,
commit `91998ce`, VerifyDeployment 24/0/0):
`deployments/atlantic-testnet.json`.

## How do I run the quickstart offline?

Fastest path — one command from a fresh clone at the repo root:
`./judge-repro.sh` (Node ≥ 20.19; installs SDK dependencies once if
needed, then runs offline: quickstart + curated
simulation/explainability/reconcile/preflight tests + recorded
Decision-parity cases, honest PASS/FAIL verdict, no transaction).
Preflight-guard CLI: `npm --prefix sdk run preflight -- --help`
(`sdk/PREFLIGHT_CLI.md`). Or just the quickstart:

```bash
npm --prefix sdk install            # once; Node >= 20.19; may need network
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

They are gone. The Foundry suite is now **fully green: 1,954 passed /
0 failed / 0 skipped** (124 suites; 1,527 after Phase 8.5.96, +35
native-adapter tests Phase 8.5.97, +37 ScopedAuthorization
scope-enforcement tests, +29 Day 1 S1-02/03/04 security-fix tests
= 1,628, then +52 to the 1,680 recorded in `docs/CI.md` before the
2026-12-12 gap work — that +52 step is not itemised in `docs/CI.md`,
so it is not itemised here either. From 1,680 the `docs/CI.md` chain
is: +34 Gap 4 GasPassNativeSponsor tests + 48 Gap 2 R-23/streams
hardening tests = 1,762, +68 R-23 closure tests = 1,830, +26 Round 4
contracts-deepening tests incl. 4 willPay/native invariants
(`docs/ROUND4_CONTRACTS_SECURITY.md`) = 1,856, +13 Round 6
quota-retroactive = 1,869, +22 Round 8
defender/allowlist/timelock-readiness = 1,891, +5 net A-Z audit S1
= 1,896, +12 improve2 native-prep = 1,908, +4 bug-hunt = 1,912,
+30 native-sponsor lifecycle = 1,942 (2026-12-12), +12
QuotaMaximalConfig maximal-configuration tests = 1,954 (2026-12-13);
`forge test` exits 0), and CI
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
SDK **1,091/1,091**, dashboard app **1,931/1,931**, detector **404/404**, monitor **76/76** (provenance and commands: `README.md` "Test
evidence", `docs/QUICKSTART.md` §3). The submission bundle is 155
files (`submission-bundle/MANIFEST.md`).

## Judge first 2 minutes — what should I look at?

1. Demo v13 (predates the 21-tx proof and 8 decline broadcasts;
   recording-time native counts; first 30 s) or https://nsarosh.github.io/gaspass/#/proof
   — 205 PROS locked, sender delta 0 wei on boundary/control,
   Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1, below).
2. Fresh clone, `./judge-repro.sh` (Node ≥ 20.19; one SDK install
   may need network, then offline; no wallet/keys/transaction).
   Expect 7/7 steps PASS and `VERDICT: PASS`, exit 0; any failure
   prints FAIL with non-zero exit — nothing is skipped silently.
   It does not run the full Foundry/app/SDK suites
   (`docs/QUICKSTART.md` §3 gives those exact commands/counts).
3. `docs/LIMITATIONS.md` before scoring depth.

## Why do some records say PHRS and others PROS?

Naming follows the source record, not a conversion. The Atlantic
chain configuration in this repo names the native currency
`PHRS` (`sdk/src/config.ts`; `docs/PHAROS_COMPATIBILITY.md`, which
also records Pacific mainnet's token as `PROS`), and older
ERC-4337 deposit records use `PHRS`. The organizer Track 1 /
SponsorRegistry evidence records the locked amount and native
quota amounts as `PROS`, so those amounts keep the `PROS` label
here. Amounts are recorded in wei (18 decimals) under either
label; do not apply an exchange rate between the two labels.

## Why 205 PROS locked — is that the capital requirement?

No. 205 PROS was the organizer's lock amount after source/bytecode
review (10 gwei cap), not a GasPass requirement. **Locked is not
spent:** the live proofs consumed **0.002149196 PROS** in total
(0.001048% of the lock); **204.997850804 PROS** stayed locked
(99.99895%, wei-exact, sender budgets back to 0/0) and returns to the Event Treasury after judging. A
~45 PROS / 2 gwei lock like comparable Track 1 entries would also
have covered the proof — almost none of either lock is spent by a
boundary proof, so "205 vs 45 spent" is the wrong comparison.
Honest concession: the bigger lock is **not** more
capital-efficient per transaction (~68,333 maximum-size reserves
at 205 PROS / 10 gwei vs ~75,000 at ~45 PROS / 2 gwei —
comparable, slightly fewer). It buys a higher per-transaction fee
ceiling and absolute fee budget, not efficiency. Per-tx cost is
settled on `gasUsed × fee` either way. Detail:
`docs/BOUNDARY_PROOF.md` §3.

## Does the sponsor overpay for unused declared gas?

No — reserve and settlement are different columns. Approval
compares the worst-case reserve `gasLimit × maxFeePerGas` against
remaining quota (that is what the exact-edge / +1-wei checks test),
but settlement charges `gasUsed × fee` only. In the
ChallengeSponsor kata (§1) boundary A reserved 0.00015 PROS and
the vault fell by exactly the 34,233-gas fee; on GasPass's own
funded sponsor (§3) each proof tx reserved 0.00015 PROS and
settled only its 113,693- / 113,726-gas fee — 0.000227419 PROS
for that pair, 0.002149196 PROS cumulative across all 21
sponsored txs, leaving 204.997850804 PROS locked for return to
the Event
Treasury after judging.
Two layers, kept separate. (1) Sender quota ledger: *every*
approved native transaction — success or revert — consumes the full
quota reserve `gasLimit × maxFeePerGas`, with no refund of the
unused part; that is the documented fail-closed design, not a
revert-only exception. (2) Locked balance: the protocol deducts
only the actual fee `gasUsed × fee` from the 205 PROS lock
(205 − 0.002149196 = 204.997850804 PROS, wei-exact), so the sponsor
is not overcharged for unused declared gas. The quota burn is
accounting; it is not an extra payment from the lock.

## Why is Op1 a failure / 1 N/A in Verify-All — is something hidden?

Op1 is a historical live UserOp that failed on-chain (`AA95 out of
gas`) and is disclosed everywhere it is cited; it is never counted
as a success. Verify-All therefore reports 17 PASS / 0 FAIL /
1 N/A (Op1) rather than pretending 18/18, and the +1 gwei tamper
test flips exactly 3 checks to FAIL. I1 wei-exact settlement is
claimed on op2–op5, the four successes.

## Claims 99/99, Verify-All 17 PASS, or 20 claims — which is it?

All three, different check sets — do not add them together.
**99/99** is the offline claims verifier:
`node scripts/verify-claims.mjs` recomputes **99 checks across
20 claims** in `evidence/claims.json` and prints
`claims: 99 pass, 0 fail (20 claims)`. **17 PASS / 0 FAIL /
1 N/A** is a separate set: the hosted proof screen's Judge
Verify-All panel (18 UI checks at
https://nsarosh.github.io/gaspass/#/proof, the 1 N/A being the
historical failed Op1). Same subject, different checks, different
counts; neither total contains the other. Headline counts elsewhere
(Foundry 1,954 · SDK 1,091 · app 1,931 · npm `gaspass-sdk` v0.1.35 ·
demo v13 — current public video, predates the 21-tx proof and
8 declines, recording-time native counts) are the current set; v9 recording-time counts are
labelled historical wherever they appear.

## What are the limitations?

Disclosed, not hidden (full list: `README.md` "Limitations",
`SUBMISSION_README.md` "Honest limitations"):

- **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`.**
- **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there**
  (2026-12-13): the maximal configuration deadlocked against the
  old validation stipends on the legacy units; the fix is live on
  the quota unit only (above) and test-pinned in-repo, while the
  legacy/dashboard-read units were not redeployed and remain
  advisory-only for maximal config.
- **MED-1** is bounded, not eliminated: the B-1:1 unit topology
  confines a compromised sponsor to its own policy's deposit
  (owner-accepted bound).
- **Real target call proven live via direct `handleOps`** (op4/op5,
  historical labels unchanged; 2026-12-11, ReferenceApp `run(1)`
  through the unit paymaster, I1 wei-exact;
  `evidence/live-target-call/`); earlier live ops were empty-batch
  no-ops. Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool (`docs/BUNDLER.md` §10 local, §11 live). **Streams OFF on old units**; stream-settled I1 is proven live on the closure unit only, and is
  proven locally (wei-exact, Gap 2); that live proof is scoped to the
  closure unit only and does not extend to unlatched units.
  `PostOpRevertReason` live decoding unproven (no live instance
  exists).
- **No public bundler** for Atlantic; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool
  (§10 local shim, §11 live; SDK error taxonomy + receipt-poll
  backoff vs local mock, `docs/BUNDLER.md` §9); safe-mode bundling
  needs a Debug-API RPC the public endpoint lacks.
- **Detector feed browser-local, monitor snapshot dated**: the Sponsor Intelligence
  screen scans a bounded 10,000-block window in-browser (singleton, plus
  unit/proof paymasters when configured)
  (UNKNOWN on RPC failure/empty window; no hosted service); daemon
  monitor figures elsewhere are a dated snapshot (pinned block
  34,357,252, singleton-only), not a live feed.
- **Native willPay adapter deployed, parity only**: `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. The ledger itself claims no sponsorship; live native type-0x53 sponsorship runs through `GasPassNativeSponsor` (organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof (21 sponsored txs), sender delta 0 on all 21; locked 204.997850804 PROS after cumulative proof fees, wei-exact); lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)). ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`
  (`docs/NATIVE_WILLPAY_ADAPTER.md`). Gap 4 adds a registration-ready
  `ISponsor.willPay(PaymentContext)` sponsor (`GasPassNativeSponsor`,
  +34 tests) — deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` with registry cap 10 gwei set, organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof (21 sponsored txs), sender delta 0 on all 21; locked 204.997850804 PROS after cumulative proof fees, wei-exact).
- **Timelock undeployed**, no signers; single-operator interim.
- Audits in this repo are **agent/model audits only** — there is
  **no independent external audit**, and no production-ready or
  fully-secure claim is made. Dependency audit status is unknown
  (`npm audit` policy-blocked — unknown, not a pass; OSV lockfile query
  2026-12-12: 1 remaining vulnerable package, a transitive dev-only
  `@openzeppelin/contracts` 3.4.2-solc-0.7 copy under account-abstraction
  dev deps, never compiled against or deployed — `docs/LIMITATIONS.md` #8).

## Is there a demo video or hosted demo?

Yes — current demo video v13 (predates the 21-tx proof and 8
decline broadcasts; recording-time native counts; 2:51, 171 s, 7,912,987 bytes, English
voiceover + captions; current royal blue + white UI, 205 PROS locked
in the SponsorRegistry, sender delta 0 wei on the sponsored boundary
and control runs, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1),
+1 gwei tamper flips exactly 3 checks to FAIL; discloses no public
ERC-4337 bundler yet and no external audit yet; see
`docs/DEMO_SCRIPT.md`) is public as a GitHub Release:
https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (direct asset
`gaspass-demo-v13.mp4`). The superseded v9 (2:57) states
recording-time counts (claims 77/77, SDK 856/856, app 1,744/1,744,
npm `gaspass-sdk` v0.1.30), predates the 2026-12-13 native funding,
and remains history — its counts are not current; v8 and earlier
likewise. Script record: `docs/DEMO_SCRIPT.md`. Hosted demo
(read-only): https://nsarosh.github.io/gaspass/ — GitHub Pages,
deployed 2026-12-11 (owner-approved), LIVE read-only Atlantic RPC
default (LIVE only where actually read; RPC failure NOT CONNECTED /
UNKNOWN); demo/sample toggle DEMO-labelled; stream/trust
UNCONFIGURED on the hosted singleton view (streams OFF on old units, ON
only on the latched R-23 closure unit); Sponsor-Intelligence-screen detector feed
browser-local (10,000-block window, singleton plus unit/proof when
configured), daemon-monitor figures a dated snapshot. The offline quickstart /
`./judge-repro.sh` above is the reproducible demo path; labelled
screenshots are in `app/docs/screenshots/`.

## Why not just use Pharos native sponsorship (type 0x53)?

We do — through the organizer-gated path: official sources publish
no public "willPay" interface, and payer registration plus
locked-balance funding in the SponsorRegistry are organizer-gated
(~200 PROS water level), so GasPass went through the organizer
review — Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native proof executed (21 sponsored txs: boundary+control + 6 M + 5 F on 2026-12-15 + 8 round-3 on 2026-12-16, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)), sender delta 0 on all 21, locked 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, config restored (Track 1 live-funded). GasPass's native stack is therefore: a deployed parity-only
policy ledger (holds no funds, pays no gas) plus the funded
`ISponsor.willPay` sponsor at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`
(registry cap 10 gwei; boundary `run(0)` [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0, control
`run(1)` [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1, sender delta 0 both; extended 2026-12-15 first to 8 sponsored txs (2 + 6 M sequence),
then to 13 sponsored txs (5 F sequence), then 2026-12-16
round-3 to 21 sponsored txs (8 round-3; 2 + 6 M + 5 F +
8 round-3), sender delta 0 on all 21, locked 204.997850804
PROS, budgets back to 0/0 fail-closed, config restored; vault remainder returns to Event Treasury
`0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B` after judging). The ERC-4337 path is also proven live
(op1–op6, I1 wei-exact on successes) (`docs/NATIVE_WILLPAY_ADAPTER.md`,
`docs/BOUNDARY_PROOF.md` §3).

## There is no public bundler — how does anything get submitted?

op1–op5 were submitted by direct EntryPoint `handleOps` calls, and
the docs say so wherever that proof is cited. op6 (2026-12-13) was
submitted through a **self-hosted loopback bundler** (bundle tx
`0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
sender spent 0; `evidence/bundler-live/RESULT.md`) — that proves
bundler transport against our own shim, **not** a public service:
no public Atlantic bundler exists, no ERC-7562/mempool simulation
is claimed, and safe-mode bundling needs a Debug-API RPC the public
endpoint lacks. The SDK client is also proven against a local mock
(32 transport tests) and an unreachable-bundler failure path.
Running your own bundler (Rundler/Alto) is documented in
`docs/BUNDLER.md`; the SDK never invents a bundler URL and never
silently falls back to `handleOps`.

## What is agent-scoped sponsorship, and where is it enforced?

A sponsor signs a grant that bounds one agent account to named
targets/selectors with an expiry; sponsorship is then granted only
when every call in the operation matches that signed scope
(per-operation check, fail-closed on empty/malformed call lists).
It is enforced live on the scoped proof unit and the full-stack unit
(op5: in-scope accepted, out-of-scope reverted, then a sponsored
`run(1)` settled I1 wei-exact). The singleton and per-policy unit
remain **scope-blind** — authorization there is existence/expiry
only — and that asymmetry is disclosed wherever topologies are
listed (`docs/AGENT_SCOPED_SPONSORSHIP.md`, `sdk/examples/scoped-grant.ts`).

## What if a sponsor key is compromised?

Bounded, not eliminated (MED-1, owner-accepted): in the per-policy
unit (B-1:1) topology a compromised sponsor can drain at most its
own policy's deposit, not other policies'. Policy caps, quota
dimensions, allowlists, pause/circuit-breaker, and reservations
still apply to every sponsored operation. There is no claim that a
compromised sponsor loses nothing.

## Why are streams OFF on the old units if stream code exists?

R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`. The F-A latch is opt-in per unit, so the old
singleton/unit/proof/full-stack units keep streams OFF and any
legacy/unlatched unit must not enable streams. Live proof on the
closure unit (direct `handleOps`, bundler unproven): op1
stream-settled I1 wei-exact, op2 pause-fallback debited exactly the
settled amount (`evidence/r23-closure/RESULT.md`).

## Has it been audited? What did Slither find?

No independent external audit exists; audits in the repo are
agent/model audits, labelled as such. A real Slither 0.11.6 run
(2026-12-12, 80 contracts) reported 22 findings — 1 High
(arbitrary-send-eth, false positive in context: the paymaster
depositing into its own EntryPoint deposit) and 21 Medium, each
triaged in `docs/STATIC_ANALYSIS_REPORT.md`; no finding required a
contract change. `npm audit` status is unverified (registry audit
endpoint policy-blocked in this environment), not clean; the OSV
lockfile query found 1 remaining transitive dev-only vulnerable
package (`@openzeppelin/contracts` 3.4.2-solc-0.7, never compiled
against or deployed — `docs/LIMITATIONS.md` #8).

## What do I get from `npm install gaspass-sdk`?

The compiled SDK (`dist/`), the `gaspass-preflight` CLI
(`npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02`;
exit 0 accept / 2 reject / 3 limited / 1 usage error; offline, sends
no transaction), and the SDK guides (preflight, reconcile, simulation,
explainability, integration, forecast, policy optimizer, and
ERC-7677 paymaster RPC — `PAYMASTER_RPC.md`).
Registry/paymaster addresses are config, never hardcoded defaults;
the SDK never takes a raw private key. v0.1.35 is the published
version (latest on the registry, published 2026-12-16, published suite 1,030/1,030; repo suite 1,091/1,091, +61 repo-only; previous v0.1.31 clean-install + `npx
gaspass-sdk` Decision 0 verified 2026-12-14).

## Is this mainnet / production ready?

No. Pharos Atlantic **testnet** (chain 688689) only, no
production-ready or fully-secure claim, timelock undeployed with no
signers, single-operator interim. The value claimed is narrower and
checkable: bounded sponsorship with validation-time caps and
wei-exact, re-runnable evidence on Atlantic.

## What is the license?

MIT — see `LICENSE` (Copyright (c) 2026 Noman Siddik Arosh).
Third-party components retain their own licenses: vendored libraries
under `lib/` (forge-std, OpenZeppelin Contracts), npm dependencies in
`sdk/` and `app/`, and any file carrying its own
`SPDX-License-Identifier` header are governed by those terms, not by
the root MIT grant.

## Submission status and deadline

The submission form has **not** been submitted. Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native proof executed (21 sponsored txs: boundary+control + 6 M + 5 F on 2026-12-15 + 8 round-3 on 2026-12-16, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)), sender delta 0 on all 21, locked 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, config restored (Track 1 live-funded). Remaining organizer condition: final proof-pack form before
Dec 19 23:59 UTC+8 (21:59 Dhaka), vault active until judging ends.
The demo
video and hosted demo above are public; neither is a submission.
Deadline planning: ready-by 15 Dec (passed), submit 18 Dec, final deadline
**19 Dec 2026 21:59 Asia/Dhaka** (`docs/README.md`,
`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`, `SUBMISSION_CHECKLIST.md`).

## Where do I ask questions or report a bug?

Use the repository issues:
https://github.com/Nsarosh/gaspass/issues — templates are provided
for bug reports and evaluator questions. See `SECURITY.md` at the repository root for the honest
disclosure state: GitHub **Private Vulnerability Reporting is
enabled** (verified 2026-12-16) — use the repository **Security**
tab → **Report a vulnerability** for anything sensitive; no
security email is published, please do not invent one. Do not post
exploit details or any secret material in a public issue.
