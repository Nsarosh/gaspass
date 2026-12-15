# GasPass — Gas Sponsorship Infrastructure for Pharos Atlantic

**Your users transact. Sponsors cover the gas, within limits they set.** For **Pharos Atlantic** (chain `688689`), *Build Gasless on Pharos* Track 1. Sponsors lock funds once; GasPass decides per policy/quota/cap — native quota keeps the worst-case reserve (no refund), locked funds pay only gas used, wei-exactly.

[Live dashboard](https://nsarosh.github.io/gaspass/) · [Demo video v13 (2:51; predates the 13-tx native proof)](https://github.com/Nsarosh/gaspass/releases/tag/demo-v13) · [npm: gaspass-sdk](https://www.npmjs.com/package/gaspass-sdk) · [Limitations](https://github.com/Nsarosh/gaspass/blob/main/docs/LIMITATIONS.md)

## Why it is different

- **Native first, portable second (innovation).** Live proof on Pharos native sponsored txs (type `0x53`); same policy/quota/accounting on ERC-4337 EntryPoint v0.7.0.
- **Quota worst-case, fee actual.** Native sender quota keeps `gasLimit × maxFeePerGas` (success/revert, no refund); locked funds pay only `gasUsed × fee`.
- **Verified, not trusted.** Verify-All **17 PASS / 0 FAIL / 1 N/A** (N/A = historical failed Op1); +1 gwei tamper flips exactly 3 checks to FAIL; verify-claims passes **99/99**.
- **Counts:** Foundry **1,954** · SDK **981/981** (npm v0.1.32, same suite) · app **2,100/2,100 (36 suites)** · detector 420/420 · intelligence 59/59 · monitor 72/72.

## Verify in 60 seconds (no wallet, no keys, no transaction)

```bash
npm install gaspass-sdk   # v0.1.32
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02  # accept (Decision 0)
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0     # reject (Decision 9)
git clone https://github.com/Nsarosh/gaspass && cd gaspass
./judge-repro.sh                 # Node >= 20.19, expect 7/7 PASS
node scripts/verify-claims.mjs   # expect 99/99
```

## Live native proof (type `0x53`, Atlantic)

Sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`: **205 PROS locked**, cap 10 gwei ([lock tx](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573). Sender delta 0 wei on all 13 sponsored cases (first 2 below).

| Case | Result | Sender delta |
|---|---|---|
| Boundary A: `run(0)`, approved, target reverts | status 0, gasUsed 113,693: [tx](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) | **0 wei** |
| Control B: `run(1)`, clean success | status 1, gasUsed 113,726: [tx](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) | **0 wei** |

Spent **0.001333252 PROS** over **13 sponsored txs** (2 on 2026-12-13 + 6 M + 5 F on 2026-12-15); **204.998666748 PROS** locked, budgets 0/0. Declines **6/6 landed** 2026-12-16 (sender paid 0.000264732 PROS, locked delta 0; [`evidence/native-decline-broadcasts/RESULT.md`](https://github.com/Nsarosh/gaspass/blob/main/evidence/native-decline-broadcasts/RESULT.md)) ([`docs/BOUNDARY_PROOF.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/BOUNDARY_PROOF.md) §3).

## How funds are protected (security mechanism)

- **Authorization first.** Budget consumable only by its sender; allowlist/selector caps check every call; EIP-712 grants bind sponsor/user/policy/target/selector/`maxCost`/expiry.
- **No replay.** Consumed `(sender, nonce)` / `(sponsor, nonce)` pairs never reusable.
- **Bounded drain.** Budgets/quotas, 300,000 gas bound, 10 gwei cap, freeze.
- **Fail-closed.** No grant/budget, frozen or out-of-scope = no sponsorship. Exact edge approves; +1 wei rejects.

## Limits, stated first

- Native proof: **13 sponsored** (2+6+5) + **6 decline broadcasts** (Decisions 9/6/8/3/2/1, status 0, sender paid, locked delta 0; 4/7 preview-only) — still short vs a claimed 15/46-step run.
- **No public ERC-4337 bundler on Atlantic yet**; that rail is proven live only through a self-hosted loopback bundler.
- **Single operator key**: no multisig, no timelock, **no external audit yet**. Owner-key compromise is the largest standing risk.

Full list: [`docs/LIMITATIONS.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/LIMITATIONS.md) · [`docs/THREAT_MODEL.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/THREAT_MODEL.md)

[![GasPass Overview — current royal blue (#2b4bff) + white full website, LIVE Pharos Atlantic read-only capture 2026-12-14, 205 PROS locked hero with HISTORICAL boundary/control proof card (sender delta 0 wei)](https://github.com/Nsarosh/gaspass/blob/main/docs/screenshots/royal-2026-12-14/overview-desktop-royal-live.png)](https://nsarosh.github.io/gaspass/)

*Dashboard capture above: HISTORICAL dated capture (2026-12-14) of the royal blue + white UI — a dated record, not a live-state claim; open https://nsarosh.github.io/gaspass/ for current read-only reads. Full capture context: `docs/SCREENSHOTS.md`.*

Starter-kit interface crosscheck: [`docs/NATIVE_WILLPAY_ADAPTER.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/NATIVE_WILLPAY_ADAPTER.md) · Native doctor water-level warning: [`sdk/NATIVE_DOCTOR.md`](https://github.com/Nsarosh/gaspass/blob/main/sdk/NATIVE_DOCTOR.md)

Audit your sponsor in 60 seconds: [`docs/AUDIT_YOUR_SPONSOR_60_SECONDS.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/AUDIT_YOUR_SPONSOR_60_SECONDS.md) — offline preflight, read-only doctor, verify-after; no wallet, no transaction. Sponsor-level audit CLI (step 0) and the dashboard Sponsor Inspector tab (`#/inspector`) are covered in the guide.

### Three ways to check GasPass — pick one

| If you have… | Start here | What it shows |
|---|---|---|
| **60 seconds, no clone** | [Live dashboard](https://nsarosh.github.io/gaspass/), Sponsor Inspector tab (`#/inspector`) | A read-only view of a sponsor; unavailable data is shown as UNKNOWN, not guessed. |
| **60 seconds, in a clone** | [`docs/AUDIT_YOUR_SPONSOR_60_SECONDS.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/AUDIT_YOUR_SPONSOR_60_SECONDS.md), then `gaspass-sdk audit --sponsor <addr>` (in npm v0.1.32) | Offline preflight, read-only doctor checks, and verify-after steps — no wallet and no transaction. |
| **A few minutes** | `./judge-repro.sh` (7/7) and `node scripts/verify-claims.mjs` (99/99) | The documented claims re-checked from the repository itself. |

Honesty note on timing: the clone-and-repro path (`git clone` + `./judge-repro.sh`, listed in the "Verify in 60 seconds" block above) is not a 60-second path on a cold machine — cloning plus the first SDK install can take a few minutes; the 60-second paths are the no-clone dashboard and, once installed, the npm preflight commands.

The live native proof behind these paths is 13 sponsored transactions with sender delta 0 wei on each, and 204.998666748 PROS still locked. The limits are part of the same picture: a single operator key (no multisig or timelock), no external audit yet, no public ERC-4337 bundler, and Decisions 4/7 decline cases still preview-only (6 others broadcast 2026-12-16, sender paid, locked delta 0).

Disclosure, up front: the extended native sequences took 38 attempts for 36 landed broadcasts in total (M sequence 18 attempts / 18 landed; F sequence 20 attempts / 18 landed — two FC10 attempts rejected before landing, one FC3 runner crash after broadcast, reconciled read-only and not retried) — full detail below. Separately, decline broadcasts 2026-12-16: **6/6 landed + 6 config** set/restore, not counted in the 13 sponsored or the 38/36 line. SDK surface: 357 exports.

**Judge map (read in this order):** [`docs/README.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/README.md) (docs index) → [`docs/REVIEWER_MANUAL.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/REVIEWER_MANUAL.md) (5/15/60-minute paths) → [`docs/EVIDENCE_MAP.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/EVIDENCE_MAP.md) (claim → evidence → re-check) → [`docs/EVALUATOR_CHECKLIST.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/EVALUATOR_CHECKLIST.md) (criterion → evidence) → [`docs/VERIFY_EVERY_CLAIM.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/VERIFY_EVERY_CLAIM.md) (hashes + one-command check). Developer entry: [`docs/QUICKSTART.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/QUICKSTART.md).

---

## Full submission record

Detailed record below — hashes, accounting, security mechanism and
limits in fuller form than the headline summary above. Current
numbers match the summary; older figures are labelled historical.

### How to read the rest of this README

The Track 1 story is the summary above plus three sections below:
the [native proof hashes](#track-1-native-proof--hashes), the
[named-decision rule menu](#named-decisions-and-sponsor-intelligence),
and [Limitations](#limitations-disclosed-not-hidden). Everything
else in this file is the supporting record, kept in full so any
claim can be traced, and it is secondary to that story: the
ERC-4337 deployment history and unit-by-unit proof
([Deployment and live proof](#deployment-and-live-proof), canonical
matrix in `docs/TOPOLOGY_MATRIX.md`), the
[test-evidence recounts](#test-evidence), and the advisory
[AI Sponsorship Intelligence Suite](#ai-sponsorship-intelligence-suite-deterministic-advisory-only).
Dated audit reports are already archived under `docs/archive/`
(index: `docs/REPORT_ARCHIVE_INDEX.md`) and are evidence, not
entry points. Nothing below is removed or summarised away; this
note only states the reading order.

**Dual-rail, native first** reusable infrastructure (Pharos
Atlantic testnet, chain **688689**): **(1) Native (Track 1,
primary)** — sponsored transactions (type `0x53`) via GasPass's
own organizer-funded sponsor: **205 PROS locked**, live
boundary + control plus 6 M-sequence and 5 F-sequence
sponsored txs on 2026-12-15 (**13 sponsored txs** total), **sender delta 0 wei**
on all 13 (judge box
below; `docs/BOUNDARY_PROOF.md` §3). **(2) ERC-4337
fallback/portability** — same policy/quota/accounting on
canonical EntryPoint v0.7.0
`0x0000000071727De22E5E9d8BAf0edAc6f37da032` (smart accounts / chains
without a native sponsored type): per-policy caps, quota dimensions,
reservations, self-defending controller, reserve-inclusive
postOp accounting (wei-exact, offline).

## Security mechanism

- **Authorization before payment.** Native: owner-granted budget
  consumable only by its sender (itself or an owner-confirmed
  protocol caller); enabled allowlist/selector caps check calls.
  ERC-4337: policy allowlist + registry/scoped grant; EIP-712 grant
  binds sponsor, user, policy, target, selector, `maxCost`, expiry,
  EntryPoint, paymaster; proof/full-stack units require decoded
  calls to match signed target + selector (singleton/unit
  scope-blind: `docs/LIMITATIONS.md` 13).
- **Replay cannot re-spend.** Consumed native `(sender, nonce)` /
  scoped-grant `(sponsor, nonce)` pairs are never reusable; EIP-712
  domain binds chain ID + verifying contract; ERC-4337 adds account
  nonce + idempotent `settled[userOpHash]` postOp.
- **Quota/caps/freeze bound the drain.** Worst-case reserve
  `gasLimit × maxFeePerGas` up front: native sender quota keeps it
  on success or revert (no refund; owner can re-grant), while
  locked native funds pay, and ERC-4337 quota settles, actual
  `gasUsed × fee` only.
  Bounds: per-sender budgets, per-policy/user quotas, per-tx/
  selector caps where configured, native 300,000 gas bound, 10 gwei
  registry cap, freeze (native global/per-sender; ERC-4337 global/
  sponsor/policy + defender pause/circuit breaker where wired;
  QuotaEngine maximal config on quota unit only, advisory-only on
  legacy units). A compromised per-policy sponsor is confined to
  its deposit (MED-1); singleton shared deposit: disclosed exception.
- **Fail-closed.** No grant, insufficient budget/quota, frozen
  sender/policy, out-of-scope/undecodable call = no sponsorship,
  never partial. Exact-edge approves; +1 wei reserve rejects
  (Decision 9). Sender budgets 0 after the proof.
- **Trust boundary.** Single operator key administers the units:
  no multisig/timelock, no separate guardian (guardian = none;
  pause/freeze-only role exists, cannot unfreeze/move funds).
  Owner-key compromise = largest standing risk; no external audit
  yet ([threat model](https://github.com/Nsarosh/gaspass/blob/main/docs/THREAT_MODEL.md),
  [limitations](https://github.com/Nsarosh/gaspass/blob/main/docs/LIMITATIONS.md), [security](https://github.com/Nsarosh/gaspass/blob/main/SECURITY.md)).

## Proof, counts, limits

- **Innovation:** dual-rail native-first; **native quota keeps the
  worst-case reserve (no refund), locked funds pay actual
  `gasUsed` fee**; **wei-exact re-verification**, not
  trust: Verify-All **17 PASS / 0 FAIL / 1 N/A** (historical failed
  Op1); **+1 gwei tamper flips exactly 3 checks to FAIL**;
  `node scripts/verify-claims.mjs` **99/99**; offline
  `./judge-repro.sh` (`docs/VERIFY_EVERY_CLAIM.md`).
- **Counts:** Foundry **1,954** · SDK **981/981** (published
  npm v0.1.32, same suite) · app **2,100/2,100
  (36 suites)**.
- **Limits:** native proof **13 sponsored transactions**
  (2 on 2026-12-13 + 6 M-sequence + 5 F-sequence on 2026-12-15;
  6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1, type 0x53, status 0, sender paid, locked delta 0; Decisions 4/7 remain preview-only));
  **no public ERC-4337 bundler on Atlantic yet**
  (self-hosted needed, `docs/BUNDLER.md`); native rail uses
  GasPass's own sponsor, not a public endpoint.

## Developer: 60 seconds, offline

```bash
npm install gaspass-sdk   # v0.1.32
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02  # accept
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0     # reject
```

Accept = Decision 0 (exit 0); reject = Decision 9, quota shortfall
(exit 2). No wallet/keys/transaction to start. Then: live demo
https://nsarosh.github.io/gaspass/ · examples `sdk/examples/`,
templates `sdk/templates/`, guide `sdk/INTEGRATION_GUIDE.md`.
SDK `reconcileReceipt`: 1-wei tamper → `mismatch`. Public repo:
https://github.com/Nsarosh/gaspass (`main`, MIT).

[![CI](https://github.com/Nsarosh/gaspass/actions/workflows/ci.yml/badge.svg)](https://github.com/Nsarosh/gaspass/actions/workflows/ci.yml)
[![npm: gaspass-sdk](https://img.shields.io/npm/v/gaspass-sdk)](https://www.npmjs.com/package/gaspass-sdk)
[![License: MIT](https://img.shields.io/github/license/Nsarosh/gaspass)](https://github.com/Nsarosh/gaspass/blob/main/LICENSE)
[![Pharos Atlantic chain 688689](https://img.shields.io/badge/Pharos%20Atlantic-chain%20688689-blue)](https://github.com/Nsarosh/gaspass/blob/main/docs/PHAROS_COMPATIBILITY.md)

**The human version.** A new user arrives with an empty wallet —
no PROS, no way to pay a first fee — and that is where most apps
lose them: "come back after you buy gas." With GasPass the app
that invited them sponsors that first action instead, inside
limits it sets itself: this user, this contract, this much per
day, no more — and can prove afterwards, to the wei, what it
paid for. Same shape: a team paying members, a game admitting first
players, an agent with no gas balance. (Illustrative testnet use
cases, not live production users; proof below.)

> **Submission status (2026-12-15): NOT submitted yet** — final
> proof-pack form due before 19 Dec 2026, 21:59 Asia/Dhaka
> (23:59 UTC+8); owner go + live-form screenshot first.
> Sync note (2026-12-16): the counts in this document were synced on 2026-12-16 (app 2,100/2,100; npm `gaspass-sdk` v0.1.32, published suite 981/981, same as the repo); the 2026-12-15 date above is the native-proof/status date, not the count-sync date.
> **More current counts:** detector 420/420 · intelligence 59/59 ·
> monitor 72/72 · claims 99/99 · npm `gaspass-sdk` v0.1.32
> (published suite 981/981, same as repo; previous v0.1.31 suite
> was 866) · demo v13. Foundry/app counts above.
> Node floors: judge-repro/SDK ≥ 20.19, dashboard app ≥ 22.18.
> Any different count in this repo is labelled **historical**
> (recording/deployment time) — not current.

> **60-second judge box — evidence first.**
>
> | First minute | Do this | What you should see |
> |---|---|---|
> | 0:00–0:20 | Open the [live dashboard](https://nsarosh.github.io/gaspass/) | Live Pharos Atlantic reads: **205 PROS** organizer-locked for the native sponsor; unavailable data shows UNKNOWN, never fabricated |
> | 0:20–0:40 | Open **Verify-All** (`#/proof`) | **17 PASS / 0 FAIL / 1 N/A**; the +1 gwei tamper test flips exactly **3** checks to FAIL — the proof re-derives live, it is not hard-coded |
> | 0:40–1:00 | Read the native proof below | **13** sponsored transactions (2 + 6 + 5), **sender delta 0 wei on all 13**; spent **0.001333252 PROS** cumulative, **204.998666748 PROS** still locked |
>
> Then, at your own pace (outside the timed minute): `./judge-repro.sh` from a fresh clone
> re-derives the claims (**7/7 PASS**, no wallet or keys;
> a first run may need network for one SDK install), the
> [demo video (2:51)](https://github.com/Nsarosh/gaspass/releases/tag/demo-v13)
> shows the same proof in its first 30 seconds, and
> `npm install gaspass-sdk` (v0.1.32) gives the offline preflight.
> Dual-rail (native `0x53` first, ERC-4337 EntryPoint v0.7 fallback)
> + published SDK + live dashboard + 1,954 Foundry / 981 SDK (repo)
> / 2,100 app tests, **99/99** claims machine-checked — details and
> honest limits in the bullets below.
>
> - **Live native proof (Track 1).** Organizer reply received
>   2026-12-12; after source/bytecode review (a funding review, not
>   an external audit), **205 PROS locked** in SponsorRegistry for
>   sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (cap 10 gwei,
>   lock tx [`0xf0743e58…850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8),
>   block 34,574,573). Through that sponsor, boundary `run(0)`
>   (status 0, gasUsed 113,693) and control `run(1)` (status 1,
>   gasUsed 113,726) both left the **sender balance delta at 0 wei**.
>   On 2026-12-15 a further **11 sponsored transactions** ran live
>   (M sequence, 6 sponsored, 18/18 landed: partial-budget
>   consumption, approved-then-revert at a 2 gwei maxFee, exact
>   300,000 gas bound, allowlist-on success, freeze recovery,
>   budget-exhausting final; then F sequence, 5 sponsored, 18
>   landed of 20 attempts — two FC10 pre-landing TX_OVER_SIZE
>   rejects and an FC3 post-verify runner crash, disclosed in
>   `docs/BOUNDARY_PROOF.md` §3), again sender delta 0 wei
>   on each — **13 sponsored txs in total**. Separately, **6 decline
>   broadcasts landed 2026-12-16** (Decisions 9/6/8/3/2/1, type `0x53`,
>   status 0, sender paid 0.000264732 PROS, locked delta 0; Decisions
>   4/7 remain preview-only; decline 6/6 + 6 config, not in the 13 or
>   the extended 38 attempts / 36 landed historical line). Cumulative fees
>   0.001333252 PROS (0.000227419 + 0.000606092 + 0.000499741);
>   204.998666748 PROS remains locked, sender budgets 0/0
>   (fail-closed), sponsor config restored to its pre-sequence
>   state. Settle calls in that sequence used operator = wallet A
>   (owner/sender), so settle role separation is weak — disclosed;
>   settle is accounting-only and moves no funds. Hashes and the
>   full accounting: `docs/BOUNDARY_PROOF.md` §3 and the hash list
>   directly below this box. The vault stays active until judging
>   ends; the remainder then returns to the Event Treasury
>   `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.
> - **Check it without trusting this page.** Live read-only demo:
>   https://nsarosh.github.io/gaspass/ — start at
>   [Overview](https://nsarosh.github.io/gaspass/#/overview), then
>   [Proof & Verification](https://nsarosh.github.io/gaspass/#/proof)
>   (Verify-All: **17 PASS / 0 FAIL / 1 N/A** for the historical
>   failed Op1; a +1 gwei tamper flips exactly 3 checks to FAIL),
>   then [Developer Hub](https://nsarosh.github.io/gaspass/#/developer).
>   RPC failure shows UNKNOWN, never simulated live data. From a
>   fresh clone, `./judge-repro.sh` re-derives the claims offline
>   (Node ≥ 20.19; one SDK install may need network, then offline;
>   expect 7/7 PASS, exit 0, no wallet or keys), and
>   `node scripts/verify-claims.mjs` checks **99/99** (99 checks over
>   20 claims — a different set from the 18 Verify-All UI checks;
>   the two are not added together). Every judge-facing hash and
>   address, with explorer links and evidence files, is listed in
>   `docs/VERIFY_EVERY_CLAIM.md`.
> - **Demo and SDK.** Demo video v13 (2:51, English voiceover +
>   captions, current royal blue + white UI):
>   https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
>   (the superseded v9 recording predates the 2026-12-13 native
>   funding and states recording-time counts only). SDK:
>   https://www.npmjs.com/package/gaspass-sdk — try the offline
>   preflight with no clone and no transaction:
>   `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02`
>   accepts (Decision 0); `--quota-pros 0` rejects (Decision 9).
> - **ERC-4337 rail and settlement.** Six live UserOps (op1–op6):
>   op1 failed AA95 and is disclosed; op2–op5 settled wei-exactly
>   via direct `EntryPoint.handleOps` (realised 2,536,130 gwei +
>   unspent 1,119,249 gwei = settled 3,655,379 gwei, 0 unexplained);
>   op6 ran through a self-hosted loopback bundler with the sender
>   spending 0 (`evidence/bundler-live/RESULT.md`). ERC-4337 quota is
>   *reserved* at the worst case `gasLimit × maxFeePerGas`, but the
>   sponsor is *settled* on actual `gasUsed × fee` only, so a large
>   declared limit never overcharges the sponsor. The native
>   sender-quota ledger is the other layer: it keeps the full
>   reserve consumed on success or revert (fail-closed, no
>   refund; the owner can re-grant), while the locked funds pay
>   only the actual `gasUsed × fee`
>   (`docs/BOUNDARY_PROOF.md` §1/§3).
> - **About the 205 PROS lock.** 205 was the organizer's lock
>   amount, not a GasPass requirement and not an amount spent: the
>   proofs spent 0.001333252 PROS in total (0.00065% of the
>   lock). The larger lock buys a
>   higher per-transaction fee ceiling and absolute fee budget; it
>   is not claimed to be more capital-efficient per transaction
>   than a smaller lock, and the unspent balance returns after
>   judging (`docs/BOUNDARY_PROOF.md` §3).
> - **Limits, plainly.** The live native proof is **13 sponsored
>   transactions** (boundary + control on 2026-12-13; 11 more on
>   2026-12-15: 6 M + 5 F), plus 6 decline broadcasts landed 2026-12-16
>   (Decisions 9/6/8/3/2/1; 4/7 preview-only) and the
>   re-runnable checks above — it is still not a long live
>   sequence, and a competitor's claimed 15-step (later claimed
>   46-step) native run, not rerun by us, may exercise more
>   distinct live transitions. The ERC-4337 op2–op6 coverage is
>   not counted as native proof.
>   There is **no public ERC-4337 bundler on Atlantic yet** and
>   **no external audit yet**; QuotaEngine's maximal configuration
>   is live on the quota unit only and advisory-only on legacy
>   units. Full list: `docs/LIMITATIONS.md`.
>
> Reading path: `docs/REVIEWER_MANUAL.md` ·
> `docs/BOUNDARY_PROOF.md` (one-page boundary proof) ·
> `docs/EVIDENCE_MAP.md` (criterion → command → expected result) ·
> `docs/EVALUATOR_CHECKLIST.md`.

### Track 1 native proof — hashes

**Track 1 native sponsorship funded + live-proven (2026-12-13):** organizer locked 205 PROS (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573, from `0xad03fe9b8b61a5b8a840f092e993370e214cec6b`); grant tx `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`; boundary A `run(0)` type-0x53 status 0 tx `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`; control B `run(1)` status 1 tx `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`; sender delta 0 wei both; locked then 204.999772581 PROS. **Extensions (2026-12-15):** M sequence 6 further sponsored txs (18 landed, all PASS; new fees 0.000606092 PROS; locked then 204.999166489 PROS, historical M end state), then F sequence 5 further sponsored txs (18 landed of 20 attempts — two FC10 broadcasts rejected TX_OVER_SIZE before inclusion, never landed; one FC3 runner crash after broadcast, reconciled read-only, not retried; new fees 0.000499741 PROS, owner config cost 0.000545279 PROS paid separately). Cumulative fees 0.001333252 PROS, locked now 204.998666748 PROS wei-exact, cap 10 gwei, budgets 0/0 fail-closed, config restored, 6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1, type 0x53, status 0, sender paid, locked delta 0; Decisions 4/7 remain preview-only). Evidence `evidence/native-proof-extended/RESULT.md` + `evidence/native-proof-extended-f/RESULT.md`; hashes in `docs/BOUNDARY_PROOF.md` §3. Demo v9 and v13 both predate the F sequence (v13 is the current public recording but stale for native counts — it does not show 13 sponsored txs); no demo v14 is uploaded as current.
**Foundry 1,954 · SDK 981/981 (published npm v0.1.32, same suite) · app 2,100/2,100 (36 suites) · detector 420 · intelligence 59 · monitor 72** (all green; docs-only commits do not move these counts) ·
**[Demo video v13 (2:51, English voiceover + captions)](https://github.com/Nsarosh/gaspass/releases/tag/demo-v13)**
(current demo; superseded v9 stated recording-time counts claims 77/77, SDK 856/856, app 1,744/1,744 — historical, predates native funding) · **npm `gaspass-sdk` v0.1.32**.

[![GasPass Overview — current royal blue (#2b4bff) + white full website, LIVE Pharos Atlantic read-only capture 2026-12-14, 205 PROS locked hero with HISTORICAL boundary/control proof card (sender delta 0 wei)](https://github.com/Nsarosh/gaspass/blob/main/docs/screenshots/royal-2026-12-14/overview-desktop-royal-live.png)](https://nsarosh.github.io/gaspass/)

*Dashboard capture above: HISTORICAL dated capture (2026-12-14) of the
current royal blue (`#2b4bff`) + white UI — the same UI served at
https://nsarosh.github.io/gaspass/. Captured from a local production
build of this repo with `VITE_RPC_URL` pointed at a local read-only
forwarder to the public Atlantic RPC (the capture sandbox's egress
proxy CA is not in headless Chrome's trust store, so the hosted page
itself could not be screenshotted directly); the LIVE values in frame
are genuine Atlantic reads at capture time, nothing retouched, and
the in-frame proof card is labelled HISTORICAL in the UI itself.
Like every screenshot it is a dated record, not a live-state claim —
open the hosted site for current read-only reads (UNKNOWN on RPC
failure, never fake live). Earlier identities (Carbon Mint DEMO set,
Frost Blue live capture 2026-12-12) are kept as HISTORICAL records in
`docs/SCREENSHOTS.md`.*

## Named decisions and sponsor intelligence

- **Every documented decline has a name and a next step.**
  Sponsorship is a decision, not a silent yes/no: the offline
  preflight preview (`npx gaspass-sdk`, below) answers before
  anything is sent — Decision 0 accept, Decision 9 quota
  shortfall — and the SDK's explainability layer
  (`explainGasPassRejection`, `explainChallengeSponsorDecision`,
  `sdk/EXPLAINABILITY.md`) maps each documented rejection to its
  boundary and a concrete remediation (the exact `maxGasLimit` /
  `maxFeePerGasWei` that would pass, when the inputs are
  supplied), so a sponsor or user fixes the cause instead of
  guessing.
- **The rule menu a sponsor composes (native rail).** Sponsorship is
  not one switch; the sponsor turns rules on and tunes each bound, and
  `checkPayment` evaluates them in a fixed order — first match wins —
  returning a named Decision, the worst-case reserve, and the sender's
  remaining budget, so a decline says which rule bound and what to
  change:

  | Order | Rule the sponsor sets | Decline (named) | Next step |
  |---|---|---|---|
  | 1 | Well-formed request: right chain, non-zero sender/gas/fee, call count and per-tx value within caps (value cap defaults to 0), `payerData` only if explicitly allowed | Decision 6 `InvalidRequest` (local) | Fix the request shape; nothing was reserved |
  | 2 | Freeze: global or per-sender (guardian can freeze, cannot unfreeze or move funds) | Decision 1 `Frozen` (local) | Wait for the owner to unfreeze |
  | 3 | Native gas bound: `gasLimit` ≤ 300,000 | Decision 8 `GasLimitTooHigh` | Lower `gasLimit` to at most 300,000 |
  | 4 | Replay: each `(sender, nonce)` consumable exactly once | Decision 7 `NonceAlreadyConsumed` (local) | Use a fresh nonce |
  | 5 | Target allowlist (deny-by-default when enabled; off = this rule does not bind) | Decision 2 `TargetNotAllowed` (local) | Call an allowlisted target, or ask the sponsor to allowlist it |
  | 6 | Per-selector reserve cap (binds only where the sponsor set a cap for that selector) | Decision 3 `SelectorCapExceeded` (local) | Lower `gasLimit × maxFeePerGas` to fit that selector's cap |
  | 7 | Per-transaction reserve cap (0 = no cap beyond the gas bound and budgets) | Decision 4 `PerTxCapExceeded` (local) | Lower the reserve, or ask the sponsor to raise the cap |
  | 8 | Per-sender budget (no grant = zero budget = decline; exact edge approves, +1 wei of reserve rejects) | Decision 9 `InsufficientBudget` | Lower the reserve, or ask the sponsor for budget |
  | — | All rules pass | Decision 0 `Approved` | Sender quota: full reserve deducted upfront and kept on success or revert (no refund; owner can re-grant); locked funds pay only actual `gasUsed × fee` |

  Codes 0/8/9 are the observed ChallengeSponsor parity codes; codes
  1/2/3/4/6/7 are GasPass-local extensions, labelled local everywhere
  (code 5 is reserved and unused) — they are not claimed as protocol
  codes. The live native proof is 13 sponsored transactions
  (boundary + control on 2026-12-13, 11 more on 2026-12-15
  (6 M + 5 F) —
  partial-budget consumption, approved-then-revert at 2 gwei,
  exact 300,000 gas bound, allowlist-on success, freeze recovery,
  budget-exhausting final; sender delta 0 wei on all 13,
  `docs/BOUNDARY_PROOF.md` §3); the decline edges (Decisions
  1/2/3/6/8/9) were broadcast 2026-12-16 and landed status 0 with
  sender paying and locked delta 0 (`evidence/native-decline-broadcasts/`);
  Decisions 4/7 remain preview-only, pinned by the Foundry suite.
- **Same menu, ERC-4337 rail.** The paymaster composes the equivalent
  rules as policy: liveness/pause and defender circuit breaker, policy
  active and allowlisted on the paymaster, user authorization
  (registry grant and/or EIP-712 scoped grant bound to
  target/selector/`maxCost`/expiry), entitlement re-check,
  target/selector allowlists (empty = deny), declared-gas bound and
  per-component caps, `maxSpendPerTx`, per-user quota and daily
  limits, sponsor budget and global caps, window rate limits, and
  mandatory pre-reservation where the policy requires it — with
  QuotaEngine's 15 quota dimensions and freeze on the quota unit
  (advisory-only on legacy units). Declines here are typed errors, not
  Decision codes: `explainGasPassRejection` maps every SDK error code
  to its rule, boundary and remediation (exhaustive by construction —
  a code without an explanation does not compile), and anything
  undecodable or timed out is reported `inconclusive`, never guessed
  as a decline or an approval. `simulatePolicy` previews the same
  rules offline as per-boundary pass/fail/unknown checks before
  anything is sent.
- **Sponsor intelligence, advisory-only.** A deterministic
  risk/attack-pattern suite over observed sponsorship events
  (burn-rate exhaustion projection, quota proximity,
  repeated-attempt correlation; section below) explains *why*
  spend is moving and what to review — it never signs, freezes or
  overrides policy, and missing data reports UNKNOWN, never a
  fabricated zero.

## Try it — no clone, no keys, no transaction (30 seconds)

**Preview before you sponsor.** Sponsorship is decided before anything is
sent, so you can ask the same question offline first: would this declared
gas limit, at this fee, fit inside this quota? The preview reserves the
worst case (`gasLimit x fee`) exactly as the on-chain decision does, and
sends nothing.

```bash
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# Decision 0 (accept), exit 0. Worst-case reserve is
# 150,000 x 1 gwei = 0.00015 PROS, inside the 0.02 PROS quota.
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0
# Decision 9 (reject, quota shortfall), exit 2 — the guard doing its job.
```

Reading the answer: Decision 0 means the reserve fits; Decision 9 means
quota is short, and the remediation names the exact `maxGasLimit` /
`maxFeePerGasWei` that would pass (`sdk/EXPLAINABILITY.md`). Change the
three numbers to your own policy shape — that is the trial: your gas limit,
your fee ceiling, your quota, no wallet, no keys, no transaction.

The boundary itself, not just headroom: `--gas-limit 100000 --fee-gwei 200
--quota-pros 0.02` accepts at reserve == quota; one wei of fee more rejects
(`sdk/PREFLIGHT_CLI.md`).

What preview does not do: it is offline arithmetic on the numbers you give
it. It does not read live quota or budget state, freeze state, or
allowlist/selector scope, and it is not a promise that a transaction will
be sponsored. There is no public ERC-4337 bundler on Atlantic yet;
`execute()` needs a self-hosted bundler (`docs/BUNDLER.md`).

Next rungs, in order: (1) your own numbers above; (2) clone and run
`npm --prefix sdk run example:quickstart` for the exact-edge accept,
+1-wei reject with remediation, and wei-exact receipt reconciliation;
(3) `sdk/INTEGRATION_GUIDE.md` to sponsor a real call. Policy-level
preview in code: `simulatePolicy` + `explainSimulation`
(`sdk/EXPLAINABILITY.md`).

**What GasPass proved on Atlantic (evidence, not adjectives):**
(1) ChallengeSponsor boundaries predicted before broadcast — exact-edge
approve, +1-wei reject, gas-cap and zero-quota rejects,
approved-then-revert reserve accounting
(`evidence/challenge-sponsor/KATA_EVIDENCE.md`);
(2) six live ERC-4337 UserOps (op1–op6): op1 failed AA95 (diagnosed,
disclosed), op2–op5 I1 wei-exact via direct `handleOps`, op6 via a
self-hosted bundler with sender spent 0;
(3) scoped-authorization target/selector enforcement live on proof and
full-stack units with a registered grant;
(4) R-23 stream bounds closed on the latched closure unit only,
residual on legacy units disclosed;
(5) QuotaEngine maximal configuration live on the quota unit only.
Criterion → command → expected result: `docs/EVIDENCE_MAP.md` and
`docs/EVALUATOR_CHECKLIST.md`; limits first in `docs/LIMITATIONS.md`.

**Verify in one command** — fresh clone, repo root: `./judge-repro.sh`
(Node ≥ 20.19; installs SDK dependencies once if needed — the one step
that may need network — then runs offline with an honest PASS/FAIL
verdict; no wallet, signing, secrets, or transaction). Quickstart:
`docs/QUICKSTART.md`. SDK: [`gaspass-sdk`](https://www.npmjs.com/package/gaspass-sdk)
v0.1.32 (`npm install gaspass-sdk`; API reference `sdk/API_REFERENCE.md`,
357 exports). Native-rail developer loop in npm v0.1.32:
`gaspass-sdk doctor` read-only diagnosis + `verifyNativeSponsoredTx`
sender-delta-0 verification (`sdk/NATIVE_DOCTOR.md`). Architecture:
`docs/ARCHITECTURE_OVERVIEW.md`. FAQ:
`docs/FAQ.md`. Full status: `SUBMISSION_README.md`; evidence index:
`EVIDENCE_PACK_INDEX.md`.

**Demo/hosted currency, stated plainly:** demo v13 (2:51, 171 s; **stale for native-proof counts** — recorded before the 2026-12-15 M/F extensions to 13 sponsored txs, so its native numbers are recording-time, not current; no demo v14 is uploaded as current),
English voiceover + captions track `captions-v13.srt`, asset
`gaspass-demo-v13.mp4`, 7,912,987 bytes) is the current public demo:
current royal blue + white UI as live on the hosted dashboard, 205 PROS
locked in the SponsorRegistry for the native sponsor, sender delta 0 wei on the sponsored boundary and control runs, Judge Verify-All
17 PASS / 0 FAIL / 1 N/A (Op1, the historical failed UserOp), and the
tamper test (+1 gwei flips exactly 3 checks to FAIL); it discloses no
public ERC-4337 bundler on Pharos Atlantic yet and no external audit
yet — bundler transport is live-proven (2026-12-13) via a self-hosted
loopback shim (op6), with no public/production bundler. The
superseded v9 (2:57, 177 s)
states recording-time counts (claims 77/77, SDK 856/856, app 1,744/1,744,
npm `gaspass-sdk` v0.1.30 recording-time), predates the 2026-12-13
native funding, and remains history only — its counts are not current.
Script record: `docs/DEMO_SCRIPT.md`. The hosted demo
opens with live read-only Atlantic RPC reads (chain 688689; no wallet
connect, signing, or transactions in the app); LIVE labels appear only
where a value was actually read, RPC failure shows NOT CONNECTED /
UNKNOWN, and sample data is available only via the Settings toggle,
labelled DEMO. It is not a live-health guarantee.

## Judging criteria → verify in minutes (bare clone)

```bash
git clone https://github.com/Nsarosh/gaspass && cd gaspass
./judge-repro.sh   # Node >= 20.19; one install may need network, then offline
node scripts/verify-claims.mjs            # claims: 99 pass, 0 fail (20 claims)
node scripts/willpay-preview-matrix.mjs   # willPay exact-edge previews (offline)
```

| Criterion | GasPass evidence | Verify |
|---|---|---|
| Practical usefulness | Preflight CLI + SDK simulate/explain/reconcile; hosted LIVE dashboard with water-level/runway panel; demo v13 | `npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02`; https://nsarosh.github.io/gaspass/ |
| Boundary verification | ChallengeSponsor A/B + exact/+1-wei edges; op2–op5 I1 wei-exact; willPay preview matrix | `SUBMISSION_PROOF.md` (claim → evidence map); `evidence/claims.json` + `node scripts/verify-claims.mjs`; `docs/WILLPAY_PREVIEW_MATRIX.md` |
| Independent reproducibility | One-command judge repro (incl. claims step), CI 7 jobs (6 gating + 1 report-only), Foundry 1,954 / SDK 981 / app 2,100 | `./judge-repro.sh`; CI badge above |
| Honest limits | Native 0x53 own-sponsor live-funded Track 1 (sponsor deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei, organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 13 sponsored txs (2 on 2026-12-13 + 6 M-sequence + 5 F-sequence on 2026-12-15), sender delta 0 on all 13; locked 204.998666748 PROS after cumulative proof fees, wei-exact); budgets 0 fail-closed, vault remainder returns to Event Treasury after judging; the older parity ledger remains parity-only); R-23 closed on the latched closure unit only (residual on legacy units); bundler proven via self-hosted loopback only (no public Atlantic bundler, no ERC-7562/mempool); QuotaEngine maximal on the quota unit only (advisory-only on legacy units) — full scoped statements in Limitations below and `docs/LIMITATIONS.md` | `docs/LIMITATIONS.md`; `docs/FAIRNESS_PARALLEL_SAFETY.md` |

## Evaluator paths — pick your time budget

| Time | Do this | You will have verified |
|---|---|---|
| **5 min** | `docs/EVALUATOR_CHECKLIST.md` §"5-minute judge path": boundary table below → `./judge-repro.sh` → spot-check one tx hash → `docs/LIMITATIONS.md` | Exact-edge / +1-wei boundary behaviour, wei-exact reconciliation (and 1-wei tamper → `mismatch`), and the disclosed limits (R-23 / bundler / quota scopes — Limitations below) |
| **15 min** | 5-min path + hosted demo https://nsarosh.github.io/gaspass/ (read-only, LIVE-default, UNKNOWN on RPC failure) + `docs/ARCHITECTURE_OVERVIEW.md` + "Deployment and live proof" and "AI Sponsorship Intelligence Suite" below | Live-read trust labelling, singleton/unit/proof/full-stack/quota topologies, op1–op6 accounting, deterministic AI suite (no LLM) |
| **60 min** | 15-min path + full suites (`docs/QUICKSTART.md` §3: Foundry 1,954/0/0, SDK 981/981, app 2,100/2,100, detector 420/420, intelligence 59/59, monitor 72/72) + `evidence/` packs + `docs/THREAT_MODEL.md` | Every headline number re-run locally; claim-to-source mapping in `EVIDENCE_PACK_INDEX.md` |
**Demo video currency, stated plainly:** the public demo is v13
(2:51, 171 s, English voiceover + captions, linked above) — current
royal blue + white UI, 205 PROS locked, sender delta 0 wei on
boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1),
+1 gwei tamper flips exactly 3 checks to FAIL. The superseded v9
(2:57, 177 s) states recording-time counts (claims 77/77, Foundry
1,954/0/0, SDK 856/856, app 1,744/1,744, npm
`gaspass-sdk` v0.1.30 recording-time) and predates the 2026-12-13 native funding; v8 and
earlier likewise remain history only — cite their counts only as
recording-time counts, never as current.

**Finding your way around:** the repo root carries 11 Markdown
documents (this README plus submission/evidence summaries); the
dated audit reports that used to sit at the root were archived under
`docs/archive/` in the 2026-12-14 cleanup and are evidence, not entry
points. Start from this README, `docs/REVIEWER_MANUAL.md`,
`docs/EVALUATOR_CHECKLIST.md`,
`docs/QUICKSTART.md`, `docs/LIMITATIONS.md`, `docs/FAQ.md`, and
`EVIDENCE_PACK_INDEX.md`; `docs/README.md` indexes the `docs/` folder,
`docs/TOPOLOGY_MATRIX.md` is the canonical six-topology matrix, and
`docs/REPORT_ARCHIVE_INDEX.md` indexes the archived dated reports.

## How GasPass compares — and what to verify in any entry

GasPass does not ask to be taken on trust. The right-hand column is
the checklist we would apply to **any** Track 1 or Track 2 entry,
including this one; the middle column is what GasPass can show
today, each number checkable from this repo or the live
dashboard. Where GasPass is limited, the table says so.

| Capability | GasPass (checkable) | What to verify in any entry |
|---|---|---|
| Native Pharos sponsorship | Yes — native type `0x53` rail is the primary path (Track 1) | Is sponsorship native to Pharos, or only ERC-4337? |
| ERC-4337 fallback | Yes — canonical EntryPoint v0.7 rail as fallback; **no public Atlantic bundler exists yet**, self-hosted loopback only (stated honestly) | Is there a fallback rail, and is bundler availability stated honestly? |
| Real locked funding | **205 PROS** organizer-locked in SponsorRegistry, 10 gwei cap | Is funding actually locked on-chain, and how much? |
| Live proof the sender paid nothing | **13** native sponsored transactions (2 + 6 + 5), **sender delta 0 wei on all 13**; spent 0.001333252 PROS cumulative, 204.998666748 PROS remaining | Can you see a live transaction where the sender's balance did not move? |
| Named decline decisions | Every documented decline has a name and a next step (e.g. Decision 0 accept, Decision 9 quota shortfall, with remediation) | Does a declined transaction say *why*, and what would make it pass? |
| Fairness bound, stated honestly | Per-sender budget isolation on the native rail (nobody can spend another sender's grant) + per-user caps and in-flight reservation protection on ERC-4337; **no guaranteed floor / no-starvation claim** — allocation is operator policy, gap and roadmap named in [`docs/FAIRNESS_PARALLEL_SAFETY.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/FAIRNESS_PARALLEL_SAFETY.md) | Does the entry claim a fairness floor? Is it enforced by contract, or is allocation operator policy? |
| willPay determinism / parallel-safety | Native `willPay` decision reads no block timestamp/number, makes no external calls, and writes only per-sender slots (no global counter); source-verifiable, **no throughput benchmark claimed** | Can you verify the decision path in source — block-env reads, external calls, shared hot slots? |
| Judge self-verification | Verify-All **17 PASS / 0 FAIL / 1 N/A**, +1 gwei tamper → exactly **3 FAIL**; `./judge-repro.sh` **7/7** from a fresh clone | Can a judge re-check the claims without trusting the README? |
| Claims discipline | **99/99** documented claims machine-checked (`node scripts/verify-claims.mjs`) | Are the numbers in the docs checked by a gate, or hand-typed? |
| Published SDK | `gaspass-sdk@0.1.32` on npm (published suite 981 tests, same suite as the repo) | Can a developer `npm install` it today? |
| Live dashboard | [nsarosh.github.io/gaspass](https://nsarosh.github.io/gaspass/) with live Atlantic reads; unavailable data shows UNKNOWN, never fabricated | Is there a live surface, and does it admit what it cannot read? |
| Test surface | 1,954 Foundry + 981 SDK (repo) + 2,100/2,100 app tests | How deep is the test surface behind the claims? |
| Demo | [2:51 video](https://github.com/Nsarosh/gaspass/releases/tag/demo-v13), proof shown in the first 30 seconds | Does the demo show proof early, or only slides? |

## Problem

Picture the first minute of a Pharos app (an example scenario, not a
claimed deployment): a new user arrives with no PROS, so their very
first action — the one that decides whether they stay — cannot pay
its own gas. The app wants to cover that first action, and the next
few, without handing an open-ended budget to anyone who shows up.
That is the gap GasPass fills: the sponsor pre-funds a bounded
budget, each user action is checked against policy/quota/caps
before it is paid for, and the sponsor can afterwards prove, to the
wei, what was spent and why anything else was declined.

Sponsoring another user's gas means underwriting whatever their
transaction declares. On Pharos this is sharper than on stock EVM
chains, and the scope matters: **native sender quota keeps the declared
`gasLimit × maxFeePerGas` reserve, while locked funds are
charged only the actual `gasUsed × fee`**
(measured in the boundary/control evidence below — reserve
150,000 × 1 gwei, vault charged exactly the ~34k-gas fee). So a
transaction that declares a huge limit does not cost the sponsor
the full declared amount in fees, but it does consume that much
sender *quota/budget* — kept on success or revert, with no
refund (the owner can re-grant). Without validation-time
bounds, declared limits alone can exhaust a sponsor's budget
headroom and crowd out legitimate users, even though the
locked-funds fee itself is gasUsed-based. Pharos has a native
sponsored-transaction path (type `0x53`, exercised by the
ChallengeSponsor evidence below), but no published "willPay"
contract, RPC method, or interface in official sources
(`docs/PHAROS_COMPATIBILITY.md`; "willPay" is GasPass terminology —
see the native adapter section below — deployed as a parity-only policy ledger),
and no public ERC-4337 bundler for Atlantic (`docs/BUNDLER.md`).
A sponsor therefore needs, and cannot buy off the shelf here:
validation-time bounds on declared gas and spend, quota/budget
accounting that cannot be raced or silently under-recorded, and a way
to prove afterwards that settlement happened exactly as claimed.

## Solution

GasPass is that layer, as contracts + SDK + read-only dashboard:

- **Contracts** (`contracts/`): `GasPassRegistry` (policies,
  authorization, quota/budget ledgers), `GasPassPaymaster` +
  library (validation bounds, postOp settlement), `QuotaEngine`
  (15 hierarchical quota dimensions, reservations, freeze),
  `ScopedAuthorization` (EIP-712 scoped authorizations),
  `SelfDefendingController` (rate limits, global caps, circuit
  breaker), `SponsorshipReservation` (pre-reservation),
  `GasPassNFT` (ERC-1155 entitlement), `GasStreamController`
  (time-accrued quota; **streams OFF on the old live units, ON only on the latched R-23 closure unit**),
  `TrustRegistry`.
- **SDK** (`sdk/`, published on npm as `gaspass-sdk`): init / activate / execute,
  read-only inspector, reservation client, one-time activation with
  templates and an example DApp, policy simulation
  (`simulatePolicy`), quota explainability
  (`explainChallengeSponsorDecision`, `explainGasPassRejection`,
  `explainSimulation` (start from the preview path above); `sdk/EXPLAINABILITY.md`), and receipt
  reconciliation (`reconcileReceipt`). Never takes a raw private key.
- **Dashboard** (`app/`): read-only Sponsor Intelligence, policy
  engine + simulator, proof/evidence screens, with a trust model in
  which demo/disconnected/unverified states can never render HEALTHY
  and every metric carries provenance.
- **Detector** (`detector/`): read-only Python detector + monitor;
  never transacts. The AI Intelligence screen wires a live detector
  feed (browser read-only `eth_getLogs` scan over a labelled block
  window; UNKNOWN on RPC failure/empty window — see Limitations #7);
  the Python monitor daemon remains operator-run, no hosted service.

```mermaid
flowchart LR
    SP["Sponsor<br/>funds EntryPoint deposit,<br/>owns policy"] --> REG["GasPassRegistry<br/>policies · authorization<br/>quota/budget ledgers"]
    SDK["SDK (gaspass-sdk)<br/>init / activate / execute<br/>simulate · explain · reconcile"] -->|"activate user"| REG
    SDK -->|"build + sign UserOp,<br/>pre-reserve worst case"| RES["SponsorshipReservation"]
    USER["User smart account"] -->|"UserOp + paymasterAndData"| EP["EntryPoint v0.7.0<br/>canonical, chain 688689"]
    EP -->|"validatePaymasterUserOp:<br/>gas bound · quota · allowlists"| PM["GasPassPaymaster<br/>+ QuotaEngine · defender<br/>scoped auth · NFT · streams"]
    PM --> REG
    EP -->|"execute"| TGT["Allowlisted target<br/>contract + selector"]
    EP -->|"postOp settle (I1 identity)"| PM
    APP["Dashboard (read-only)<br/>LIVE reads, UNKNOWN on failure"] -.->|"eth_call / eth_getLogs"| REG
    DET["Detector + monitor<br/>read-only, never transacts"] -.-> PM
```

*Reading the diagram: solid arrows move value or authorization; dotted
arrows are read-only observation. There is no public ERC-4337 bundler
for Pharos Atlantic — op1–op5 used direct `handleOps`, op6 proved the
self-hosted bundler path live (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`), and the
SDK expects a self-hosted bundler URL (see Limitations). Full component
detail: `docs/ARCHITECTURE_OVERVIEW.md`.*

Six topologies are deployed on Atlantic testnet. The original
two (historical record below): a singleton paymaster, and a
per-policy unit paymaster (B-1:1 — a
compromised sponsor is bounded to its own policy's deposit;
owner-accepted bound for MED-1). A third, minimal
scoped-enforcement **proof unit** (paymaster
`0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, defender/stream/
reservation absent by design, no sponsored UserOp claimed) carries
the live ScopedAuthorization scope enforcement with a registered
grant. A fourth, **full-stack unit** (2026-12-12: HEAD contracts —
per-op scope + S1-02/03/04 — with defender + reservation, streams
OFF; paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, EP deposit
0.1 PHRS initially, `isLive=true`) carries a registered sponsor-signed
grant (step 19, 2026-12-12) with live in-scope/out-of-scope
discrimination, and one sponsored UserOp (op5, real ReferenceApp
`run(1)` target call) proven through it via direct `handleOps`
(op5 itself used no bundler). The same unit then carried op6,
the live self-hosted bundler proof: **bundler transport live-proven via the self-hosted loopback shim (2026-12-13, sender spent 0; no public Atlantic bundler)** — see Limitations and
`evidence/full-stack-redeploy/`. A fifth, **R-23 closure unit**
(2026-12-12, stream-bounds latch on, streams ON there only;
paymaster `0x810E992D7ED36b8F39C9e1896259A7fBe792454b`) closes
R-23 on that unit only — legacy/unlatched units keep the residual
(`evidence/r23-closure/RESULT.md`). A sixth, **quota unit**
(2026-12-13, streams OFF): **QuotaEngine maximal configuration live on that unit only (streams OFF; legacy units advisory-only)** (`deployments/atlantic-quota-unit.json`, `evidence/quota-redeploy/RESULT.md`).

## How sponsorship works

1. An admin creates a policy (caps, budgets, target/selector
   allowlists, expiry); the sponsor funds the paymaster's EntryPoint
   deposit. A policy spends the deposit only while also allowlisted
   on the paymaster (default deny) — two independent gates.
2. The sponsor/admin authorizes the user's smart account once
   (`activate()`); repeated sponsored calls then need no sponsor
   action.
3. The SDK pre-reserves the worst-case cost
   (`sum of gas limits × maxFeePerGas`) against the UserOp hash
   before signing (default; closes the validation-to-inclusion race
   exactly — without it, N concurrent ops can overshoot by
   (N−1) × `maxSpendPerTx`).
4. `validatePaymasterUserOp` enforces, in order: liveness/pause and
   circuit breaker; caller is the EntryPoint; policy active;
   user authorized; entitlement re-checked in the registry (holding
   the NFT alone never authorizes); target/selector allowlist
   (empty = deny); **the gas bound**
   `callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx`
   plus per-component caps and paymaster gas floors; worst-case cost
   vs `maxSpendPerTx`; per-user quota/daily limits; sponsor budget
   and global caps; rate limits; reservation validity. `validUntil`
   is clamped to policy/authorization/token/stream expiries and
   enforced by the EntryPoint at inclusion.
5. The EntryPoint executes and charges the deposit; `postOp` settles
   reserve-inclusively (`actualGasCost + postOpGasReserveCost`,
   stream/base split in the `SpendSettled` event). A reverted inner
   call still settles — the sponsor paid, and the spend is recorded.
   A stream cancelled mid-flight makes `postOp` revert rather than
   fall back to the base ledger (fail-closed).

Diagram and component detail: `docs/ARCHITECTURE_OVERVIEW.md`;
design/threat model: `docs/ARCHITECTURE.md`.

## How sponsor funds are protected

- **Per op:** declared-gas bound + `maxSpendPerTx` + fee ceiling,
  enforced at validation — the last point an oversized charge can be
  refused, since ERC-4337 quota is reserved at the declared
  `gasLimit × maxFeePerGas` and settles measured `gasUsed × fee`
  only. That is the ERC-4337 layer: native sender quota instead
  keeps the full reserve on success or revert (no refund), while
  locked native funds pay only the actual fee (judge box above).
- **Per user/policy:** per-user cap, daily spend/tx limits, window
  rate limits, sponsor budget, defender global spend cap and
  spend-rate circuit breaker, emergency pause.
- **Quota dimensions:** QuotaEngine's 15 dimensions with reservations
  and freeze. The maximal fully-configured configuration deadlocked
  against the old stipends; a later fix (sentinel warm-up,
  reservations-never flag, measured stipend raises) resolves it in-repo
  with tests, and the fix is now deployed on the new quota unit:
  **QuotaEngine maximal live on the quota unit only (2026-12-13, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there**.
- **Scoped authorization (scope enforced per operation; live with a
  registered grants on the minimal proof unit and the full-stack
  unit — Limitations #13/#14):** EIP-712 grants whose
  target/selector/maxCost are subset-checked against the policy at
  registration **and** bound per operation: the paymaster decodes the
  UserOp's calls and a scoped-grant-only user validates only when
  every call matches the grant's signed target+selector
  (`getAuthorizationForCalls` / `isAuthorizedScopedForCalls`;
  29-test enforcement suite). Deployed 2026-12-11 on Atlantic as a
  scoped-enforcement proof unit (registry
  `0x45fE53C26ded609f1F8d240270d303e99555096e`, ScopedAuthorization
  `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, paymaster
  `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, EP deposit 0.045 PHRS,
  `isLive=true`; defender/stream/reservation absent by design — not a
  full production unit; singleton/unit unchanged and still
  scope-blind; verified in/out-of-scope validation behaviour,
  `evidence/scoped-authorization-deploy/RESULT.md`). The full-stack
  unit (2026-12-12, registry `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`,
  ScopedAuthorization `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
  `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, paymaster
  `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, reservation
  `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, policy
  `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`,
  EP deposit 0.1 PHRS, `isLive=true`, streams OFF, 18/18 txs status 1,
  outlay 0.122674281 PHRS ≤ 0.13 cap, verification 67/67) carries the
  same enforcement plus S1-02/03/04, and its sponsor-signed grant
  **is registered** (step 19, 2026-12-12, grant tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` block 34,439,906,
  maxCost 0.005 PHRS, expiry 1799609177): live discrimination verified
  read-only (in-scope `(true, expiry)`; out-target/out-selector/mixed/
  empty `(false, 0)`; out-of-scope `validatePaymasterUserOp` reverts
  `UserNotAuthorized`), and op5 — a sponsored `run(1)` UserOp via
  direct `handleOps` (bundler unproven), `success=true`,
  actualGasCost 680,425 gwei, I1 wei-exact (settled 923,845 =
  273,845 + 650,000; 680,425 + 243,420 = 923,845 gwei) — is proven
  through it (`evidence/full-stack-redeploy/GRANT_STEP19_S1.md`,
  `HANDLEOPS_S2.md`, `deployments/atlantic-full-stack-unit.json`) —
  and a user who also holds a registry grant keeps that independent
  broader grant.
- **Topology bound:** unit topology confines a compromised sponsor to
  its own policy's deposit (MED-1 B-1:1, owner-accepted).
- **Fail-closed defaults:** empty allowlist denies; unavailable data
  is shown as unavailable, never zero/healthy; validation read
  failures revert instead of overstating quota.

Residual risk is disclosed, not hidden: **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`**.
The ScopedAuthorization per-operation scope High is **fixed, live
with a registered grant on the minimal proof unit, and deployed in
the full-stack unit** (grant registered, op5 sponsored UserOp proven
via direct `handleOps`, bundler unproven; singleton/unit unchanged
and scope-blind) — see
[Limitations](#limitations-disclosed-not-hidden).

## Quota boundaries — proven on-chain (ChallengeSponsor)

Sponsorship boundary behaviour was verified directly against the
challenge's official `ChallengeSponsor`
(`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`; quotas A 0.02 / B 0.01 /
C 0 PROS). This contract is not a GasPass contract; the evidence is
about boundary behaviour an evaluator can re-check. Full records:
`evidence/challenge-sponsor/RESULTS.md` + JSON beside it. Per-case
kata-format pack (boundary → prediction → receipt →
`remainingBudgetWei` before/after → verdict):
`evidence/challenge-sponsor/KATA_EVIDENCE.md`. Criterion-by-criterion
evidence map with a 5-minute judge path: `docs/EVALUATOR_CHECKLIST.md`.

| Case | Result | Evidence |
|---|---|---|
| Boundary A `run(0)` — approved, target reverted | Receipt status **0**, `QuotaReserved` present, quota 0.02 → **0.01985 PROS** (reserve 0.00015 kept despite revert), **sender delta 0**, vault delta = −fee exactly | tx [`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`](https://atlantic.pharosscan.xyz/tx/0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d), block 34,405,531 |
| Control B `run(1)` — clean success | Receipt status **1**, quota 0.01 → **0.00985 PROS**, **sender delta 0**, vault delta = −fee exactly | tx [`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`](https://atlantic.pharosscan.xyz/tx/0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61), block 34,405,552 |
| Exact edge (read-only, zero spend) | Reserve == remaining quota (100,000 × 200 gwei = 0.02 PROS) → **Decision 0 Approved** | block 34,405,378, `evidence/challenge-sponsor/STEP0_GATE.md` |
| Over edge (read-only) | Same at +1 wei fee → **Decision 9 InsufficientBudget** | same |
| Gas bound (read-only) | `gasLimit` 300,001 → **Decision 8 GasLimitTooHigh** | same |
| Zero quota (read-only) | Wallet C, quota 0, not granted → **Decision 9 InsufficientBudget** | same |

The SDK simulator reproduces every row offline
(`sdk/SIMULATION.md`, pinned in `sdk/test/simulate.test.ts` and
`app/src/policySimulation.test.ts`), including the exact-edge /
over-edge pair in the quickstart below. The explainability layer
(`sdk/EXPLAINABILITY.md`) turns the same outcomes into structured
boundary/current/limit/remaining/remediation records; undocumented
Decision codes and missing data remain explicitly inconclusive.

## Native willPay adapter (deployed policy ledger, parity only)

GasPass's core is the ERC-4337 paymaster above; Pharos also has a
native sponsored-transaction path (type `0x53`). GasPass adds an
original, isolated policy adapter for that path —
`contracts/native/GasPassWillPayPolicy.sol` (+
`IGasPassWillPayPolicy.sol`), full design in
`docs/NATIVE_WILLPAY_ADAPTER.md` — applying GasPass quota concepts to
native sponsorship: per-user budget, per-selector reserve caps, target
allowlist (deny-by-default when enabled), per-transaction reserve cap,
sponsor-wide global cap (`min(user, global)` binds), global/per-user
freeze, and owner/operator/guardian roles. `checkPayment` is a pure
view returning an explanation-friendly `Decision` (reserve, exact
shortfall, remaining budgets, effective cap); `consumeReserve` deducts
`gasLimit × maxFeePerGas` upfront and `settleReservation` records
success/revert with **no refund**, modelling the observed native
semantics (reserve kept on success or revert, boundary tx above). Decision codes
`0` Approved / `8` GasLimitTooHigh (>300,000) / `9` InsufficientBudget
match the ChallengeSponsor behaviour proven in the table above —
including exact-edge approve leaving zero and +1-wei-fee reject with
shortfall exactly 100,000 wei; codes 1/2/3/4/6 are GasPass-local
extensions, labelled as such. "willPay" is GasPass terminology, not a
published Pharos interface, and the adapter claims no official
interface. It holds no funds and pays no gas — it is the policy gate a
sponsor/relayer/preflight consults before submitting a type-`0x53`
transaction. **Deployed 2026-12-11 (Option B): `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (deploy tx `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`, block 34,422,035, code 6,438 B) as an **own-funded, self-administered policy ledger**: its budgets are accounting units granted by its owner; the contract holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9 **parity of policy behaviour** only. The ledger itself still claims no sponsorship; live native type-0x53 sponsorship runs through the separate lifecycle sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (organizer reply received 2026-12-12; organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 13 sponsored txs (2 on 2026-12-13 + 6 M-sequence + 5 F-sequence on 2026-12-15), sender delta 0 on all 13; locked 204.998666748 PROS after cumulative proof fees, wei-exact); lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8)). ABI mismatch, stated plainly: our `checkPayment(address,address,bytes4,uint256,uint256) -> Decision` differs from ChallengeSponsor's `checkPayment(PaymentContext) -> (uint8,uint256,uint256)`; if the protocol calls the payer contract, this adapter as-is cannot answer. Full record: `evidence/native-willpay-adapter/`.**
Boundary checks 6/6 matched prediction (Decision 0 exact-edge; 9
over-edge, shortfall exactly 100,000 wei; 8 at gasLimit 300,001; 9
zero-budget), and one consume (remaining 0.02 -> 0.01985) +
`settleReservation(1, false)` kept the reserve with no refund.
Deviation disclosed in the evidence: the first run stopped after the
deploy mined (Atlantic estimate above the script's self-imposed limit
cap) and resumed once with an adjusted limit; no tx failed or was
resent. Zero changes to existing production contracts. Evidence:
35 new Foundry tests (`tests/unit/GasPassWillPayPolicy.t.sol`, boundary
parity + adversarial roles/overflow/freeze + fuzz), full suite
**1,680 passed / 0 failed / 0 skipped (109 suites, at that measurement; current 1,954/0/0, 124 suites)**; contract runtime
6,438 B (initcode 6,698 B); measured `checkPayment` 25,229 gas cold,
`consumeReserve` 154,885 gas (local Foundry measurement).

## Verify receipts independently

An SDK/bundler "success" is a claim, not proof. `reconcileReceipt`
(`sdk/src/reconcile.ts`, `sdk/RECONCILE.md`) checks submission,
bundler claim, chain receipt/logs, and quota/balance accounting
against each other **wei-exactly, with no tolerances**, and returns
`reconciled` / `mismatch` / `ambiguous` / `inconclusive`. A bundler
claim alone can never produce `reconciled`; missing evidence is
`inconclusive`, never success; a timed-out submission with no chain
receipt is `ambiguous`, not safe to re-submit.

To verify the boundary/control evidence yourself:

1. Run the quickstart (below) — both transactions reconcile, and a
   1-wei tamper flips the verdict to `mismatch`.
2. Re-run the pinned tests: `npm --prefix sdk test` (fixtures in
   `sdk/test/reconcile.test.ts`: real boundary/control, op2/op3 I1 fixtures (op4 I1 in app live-evidence tests + `evidence/live-target-call/`)
   identities, adversarial malformed receipts). The full SDK suite
   needs Anvil on PATH and the `forge build` artifacts in `out/`
   first — see `docs/QUICKSTART.md` §3 for the exact order.
3. Check on-chain independently: fetch each tx hash from an Atlantic
   RPC/explorer (`eth_getTransactionReceipt`), confirm status, the
   `QuotaReserved` log, and quota/balance state at block−1 vs the
   receipt block; feed those values into `reconcileReceipt`.
   Reconciliation proves supplied pieces agree; chain truth requires
   a receipt source you trust — that boundary is stated in
   `sdk/RECONCILE.md`, not papered over.

## Quickstart (offline, no transaction)

```bash
npm --prefix sdk install   # once; Node >= 20.19; may need network
npm --prefix sdk run example:quickstart   # runs offline
```

Simulates the exact quota edge (accept, Decision 0) and the
+1-wei-fee over-edge (reject, Decision 9, with remediation),
reconciles boundary A and control B wei-exactly, then shows a 1-wei
tamper flipping the verdict to `mismatch`. Exact expected output and
what each step does/does not prove: `docs/QUICKSTART.md`. Source:
`sdk/examples/quickstart.ts`, pinned by `sdk/test/quickstart.test.ts`.

One-command judge repro (quickstart + curated fast tests + Decision
parity, honest PASS/FAIL verdict): `./judge-repro.sh` from the repo
root (`docs/QUICKSTART.md` §0). Preflight-guard CLI (accept/reject/
limited verdict + Decision code + remediation, `--json` mode;
preflight only — no transaction sent):
`npm --prefix sdk run preflight -- --help`; reference and
evidence-parity examples in `sdk/PREFLIGHT_CLI.md`.

### Integrate (sponsor a real call)

```ts
import { GasPass } from 'gaspass-sdk';

const gasPass = await GasPass.init({
  walletClient, // viem WalletClient — never a raw private key
  policyId: '0x…',
  accountAddress: '0x…', // user's ERC-4337 smart account
  sponsorshipProvider: {
    bundlerUrl: 'http://127.0.0.1:3000', // YOUR self-hosted bundler
    registryAddress: '0x…', // required, no default
    paymasterAddress: '0x…', // required, no default
  },
});
await gasPass.activate({ user: accountAddress }); // sponsor/admin, once
const { userOpHash, transactionHash } = await gasPass.execute({
  to: '0x…', // allowlisted target
  data: '0x…',
  value: 0n,
});
```

Full guide: `sdk/README.md`, `sdk/INTEGRATION_GUIDE.md`, templates in
`sdk/templates/`, example DApp in `sdk/examples/gasless-dapp/`.
**No public bundler exists for Atlantic** — `execute()` needs a
self-hosted bundler URL (`docs/BUNDLER.md` §0: one command,
`docker compose -f examples/bundler/compose.yml up -d`, given a
Debug-API RPC + testnet-only builder key; Rundler path documented,
not yet run against Atlantic); bundler transport is live-proven via the self-hosted loopback shim (2026-12-13, sender spent 0), but no public Atlantic bundler exists. op1–op5 used
direct `handleOps` (historical). Local
end-to-end on anvil (real contracts + EntryPoint, direct `handleOps`):
`npm --prefix sdk run example`.

## Deployment and live proof

Historical evidence (Atlantic 688689, deployment commit `91998ce`,
`deployments/atlantic-testnet.json`, `verified: true`) — it does not
claim current RPC health, balances, or connectivity.
**VerifyDeployment 24 passed / 0 failed / 0 warnings**; bytecode
provenance B2 P3 PASS, P4 9/9 MATCH; paymaster 23,520 B (1,056 B
under EIP-170).

| | Singleton | Per-policy unit |
|---|---|---|
| Paymaster | `0x1CD0503bacfa3De01239C38987308c718A67e50E` | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` |
| Registry | `0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e` | (shared record in `SUBMISSION_README.md`) |
| Defender | `0x11B6d8C46F3EA863Bd29415F96F19D58D59fC68b` | `0x083fc6dc720bc3Db8912815619433Bbc27DefAA7` |
| Reservation | `0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493` | `0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92` |
| EntryPoint deposit | 5 ether; stake 1 ether / 86,400 s | 2 ether |
| Streams | disabled | disabled |

Plus the scoped-enforcement proof unit (2026-12-11, not a full
production unit): paymaster
`0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`, registry
`0x45fE53C26ded609f1F8d240270d303e99555096e`, ScopedAuthorization
`0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, EP deposit 0.045 PHRS,
`isLive=true`, defender/stream/reservation = `address(0)`, no
sponsored UserOp/`handleOps` through it claimed; singleton/unit above
remain scope-blind. S1-02/03/04 fixes are **not** live on the proof
unit (pre-fix pinned deploy) — Limitations #13/#14,
`evidence/scoped-authorization-deploy/RESULT.md`.

Plus the full-stack unit (2026-12-12, steps 1–19 of
`docs/submission/FULL_STACK_REDEPLOY_PLAN.md` executed):
paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, registry
`0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization
`0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
`0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, reservation
`0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, lib
`0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9`, policy
`0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
(ACTIVE, allowlist ReferenceApp / `run(uint256)`,
`requiresReservation=true`), EP deposit 0.1 PHRS, `isLive=true`,
streams OFF, fee ceiling 5 gwei; 18/18 txs status 1 (blocks
34,438,429–34,438,529), outlay 0.122674281 PHRS ≤ 0.13 owner cap,
read-only verification 67/67 (fail-closed before the grant). **Grant
registered** (step 19, grant tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` block 34,439,906, gasUsed 256,873) with live
scope discrimination; op5 sponsored UserOp proven via direct
`handleOps` (op5 handleOps tx `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` block 34,440,348, `success=true`, actualGasCost 680,425 gwei,
EP deposit 0.1 → 99,319,575,000,000,000 wei, I1 wei-exact; bundler
unproven); singleton/unit/proof unchanged. Record
`deployments/atlantic-full-stack-unit.json`, evidence
`evidence/full-stack-redeploy/`.

Live proof is six UserOps (op1–op6; op1–op5 in `app/src/data/liveEvidence.ts`, op6 in `evidence/bundler-live/RESULT.md`;
op4 record also in `evidence/live-target-call/`, op5 in
`evidence/full-stack-redeploy/HANDLEOPS_S2.md`):

- **op1 (singleton) — FAILED** on-chain, `FailedOp(0, "AA95 out of
  gas")`, block 34,355,831; diagnosed by `eth_call` replay, fix
  (`forge -g 250`) recorded in `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`.
- **op2 (unit) — SUCCESS**, tx
  `0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
  block 34,356,572, actual gas cost 677,057 gwei.
- **op3 (singleton) — SUCCESS**, tx
  `0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`,
  block 34,356,647, actual gas cost 644,597 gwei.

- **op4 (unit) — SUCCESS, real target call** (2026-12-11): after
  pause -> allowlist update -> activate (policy ends ACTIVE with the
  single allowlist ReferenceApp / `0xa444f5e9`), one sponsored UserOp
  executed `execute(ReferenceApp, 0, run(1))`; all 5 txs status 1
  (pause `0x021ac05769ce6cc2737fe56f3507cbadcb756e1a239b4e9008f00a401ec39601`
  block 34,421,641; update
  `0x603d1a939e21bd391d31ee0614b5be7d46b6ce78825d24791ac078f0a6513edf`
  block 34,421,654; activate
  `0x68091f51743e7a2774a5a8279bee59da296f20cac0c80de11c5edcd2982c231a`
  block 34,421,678; reserve
  `0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d`
  block 34,421,726; handleOps
  `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`
  block 34,421,761). `success=true`, actualGasCost 534,051 gwei;
  SpendSettled base 912,122 / stream 0. Net Option A spend
  0.000598683 PHRS (cap 0.0010). Transport was direct `handleOps` —
  **no bundler claim**. Deviation disclosed: the handleOps tx
  gasLimit (1,104,170) was below the declared 1,170,000 plan check;
  it succeeded, and the process miss is recorded in
  `evidence/live-target-call/RESULT.md`.

**I1 identity (realised + unspent reserve = settled), wei-exact:**
op2: 677,057 + 241,184 = **918,241 gwei**;
op3: 644,597 + 256,574 = **901,171 gwei**;
op4: settled 912,122 = 262,122 + 650,000 and
534,051 + 378,071 = **912,122 gwei** (EP deposit delta 534,051,
userSpent delta 912,122, settledSpent residue -826 gwei observed);
op5 (full-stack unit): settled 923,845 = 273,845 + 650,000 and
680,425 + 243,420 = **923,845 gwei** (EP deposit delta 680,425,
userSpent delta 923,845, settledSpent residue -878 gwei observed).
Honest scope: op2/op3 were empty-batch no-ops under empty allowlists;
op4/op5 prove real target calls through the unit/full-stack paymasters
via direct `handleOps` (historical labels unchanged); op6 (2026-12-13)
proves the same full-stack unit through a self-hosted bundler (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`; no public Atlantic bundler, no ERC-7562/mempool). The quota-unit proof op (direct `handleOps`, success=true,
consumed 1,018,738,000,000,000 wei) is in `evidence/quota-redeploy/RESULT.md`.

## Test evidence

Current counts (2026-12-14, incl. native adapter, ScopedAuthorization
enforcement, and Day 1 S1-02/03/04 fixes) unless labelled with an
older measurement point; commands in `docs/QUICKSTART.md` §3. CI
(`.github/workflows/ci.yml`, 7 jobs (6 gating: SDK, judge repro, app,
clone smoke, detector+monitor, Foundry exact green gate; + 1 report-only)) runs the same suites —
the badge above reflects the latest `main` run.

| Suite | Result |
|---|---|
| SDK (vitest) | **981/981** (53 files, 2026-12-15 recount: 884 + 27 native doctor/verify tests in 2 new files + 8 A-Z S1 SDK/security regression tests + 20 bug-hunt S1 code/SDK/security regression tests in 1 new file + 22 deep bug-hunt regression tests in 1 new file + 7 native-doctor water-level tests (warn + supplied-level verify) + 5 sponsor-audit CLI tests + 3 doctor preview-parity tests + 5 audit-fix S3 gate/script regression tests in 1 new file; published npm v0.1.32 suite is 981/981, the same suite (previous v0.1.31 suite was 866; the +115 were repo-only until this publish); recount arithmetic in `SUBMISSION_PROOF.md` §6); typecheck, typecheck:examples, build exit 0 |
| Dashboard app | **2,100/2,100** (36 suites, 2026-12-16 recount: 2,050 + 21 sponsorInspector checks (new 36th suite; health-gauge 35th suite before it) + 7 audit-fix S3 RPC-persistence hardening checks + 5 supplied-brief S2 claim-search/Inspector-stale/table-landmark/health-gauge regression checks + 7 website-improve regression checks (Inspector stale sub-line/copy, Explorer UNKNOWN, Reservations Failed/Released, DEMO contrast/touch-target/aria/dvh) + 10 improve2 palette/a11y regression checks (command-palette Inspector/Verify-All actions, dead dark CSS removal, Risk Signals rename, aria-label/focus/table-scroll fixes); recount arithmetic in `SUBMISSION_PROOF.md` §6); typecheck and production build exit 0; WCAG 2.2 AA on contrast recomputation (no screen-reader session run) |
| Foundry | **1,954 passed / 0 failed / 0 skipped** (1,954 total, 124 suites, exit 0 — fully green, +34 Gap 4 GasPassNativeSponsor tests and +48 Gap 2 R-23/streams hardening tests 2026-12-12, +35 native-adapter tests, +29 Day 1 S1-02/03/04 security-fix tests 2026-12-11, +26 Round 4 contracts-deepening tests incl. 4 willPay/native invariants, +13 Round 6 quota-retroactive, +22 Round 8 defender/allowlist/timelock-readiness tests 2026-12-12 (`docs/ROUND4_CONTRACTS_SECURITY.md`, `docs/ROUND8_S1_CONTRACTS.md`); the former 56 failures + 2 skips were test-rig setup and outdated expectations, zero contract bugs — see `docs/FAQ.md`). The slim example in `examples/pharos-gaspass-0x53/` carries its own **6 Foundry boundary tests, counted separately and NOT included in this root 1,954** (`cd examples/pharos-gaspass-0x53 && forge test`) |
| Detector (Python) | 420/420 (395 + 15 risk-predictor + 10 score-transparency), intelligence correlation 59/59 (40 + 19 Round 7 adversarial), monitor 72/72 (Candidate B cursor pipeline, 2026-12-11; +2 Day-1 hardening, +11 Round 7 alert-dedupe); adversarial 83/85 with 2 documented expected-fail findings (F3, F7) |
| Quota proof / adversarial | 16/16 scenarios PASS (53 tests + Anvil real-transaction evidence for 8) |

Audits in this repo (Nemotron review; elite hardening review:
42 findings, 34 fixed, 0 CRITICAL) are **agent/model audits, not an
independent external audit**. No external-audit, production-ready, or
fully-secure claim is made.

## AI Sponsorship Intelligence Suite (deterministic, advisory-only)

Three integrated capabilities, built 2026-12-11 after an initial audit
that classified existing features so
nothing was rebuilt under a new name:

1. **Risk Predictor** (`detector/intelligence/risk_predictor.py`) —
   deterministic statistical/rule-based signals over observed sponsorship
   events: frequency vs baseline, gas median/MAD outliers, repeated
   failures, quota utilization + burn-rate exhaustion projection, spend
   deviation, wallet-cluster hypothesis. Shared evidence contracts in
   `detector/intelligence/contracts.py` (schema `ai-intelligence/1`):
   every finding carries score 0–100, severity, category, claim type
   (fact / anomaly / hypothesis / inference), confidence, evidence refs,
   recommended action, and explanation. Missing data yields UNKNOWN with
   `overallScore: null`, never a fabricated zero.
2. **Attack Pattern Intelligence**
   (`detector/intelligence/attack_patterns.py`,
   `detector/intelligence/ATTACK_PATTERNS.md`) — cross-event correlation
   reusing the Live Monitor pipeline and detector reports (no duplicate
   ingestion): repeated attempts, quota-exhaustion patterns, policy-bypass
   hypotheses, failure correlation, coordinated-wallet hypotheses,
   linked-entity clusters, chronological investigation timeline. Facts and
   hypotheses are counted separately; demo/simulated sources can never
   become confirmed facts.
3. **Sponsorship Copilot + AI Intelligence UI** (`app/src/copilot.ts`,
   `app/src/aiIntelligence.ts`, route `#/ai`) — deterministic,
   evidence-linked answers over actual dashboard/explainability data
   (rejection reasons, policy cause, quota proximity, unusual activity,
   incident summary, cost/config review), risk overview, anomalies,
   quota-exhaustion forecast, attack investigation with exportable incident
   report.

Safety boundaries (`docs/AI_SAFETY_BOUNDARIES.md`): **no LLM is connected**
(the UI badge says so); detection is deterministic, an optional future LLM
may only rephrase server-side with deterministic fallback. AI never signs,
transfers, changes quotas, freezes funds, or overrides policy — analyze,
explain, recommend only. Untrusted chain/user text is sanitized
(prompt-injection defence, secret/URL-credential redaction). No fake live
data, accuracy metrics, or attack claims; scores are rule mappings, not
probabilities. **Score transparency:** every finding (schema
`ai-intelligence/1`, additive fields) carries the label "rule-based
risk score, not a probability; no labelled attack corpus, accuracy
unmeasured", a per-signal `scoreBreakdown` (signal, observed value,
baseline/threshold, points, weight, derivation) summing exactly to
the 0–100 score — including an explicit clamp/rounding adjustment —
a `confidenceDerivation` (formula + evidence count, window, baseline
sample size, data completeness), and a `baselineComparison`
(observed vs baseline median/MAD with sample sizes, or an honest
`insufficient_baseline`/`not_applicable` status). The AI Intelligence
screen and incident report display the same basis label per signal.
There is no labelled attack corpus, so no probability or accuracy
figure exists to report; calibration against real attacks remains
unmeasured (see `docs/LIMITATIONS.md` #12). The AI screen now wires a live detector feed: browser read-only `eth_getLogs` over a bounded 10,000-block window (tiles ≤999 blocks, localStorage cursor checkpoint, `(blockHash, logIndex)` dedupe, per-event provenance), feeding trend/forecast/findings from observed events only; RPC failure or an empty window shows UNKNOWN with the window labelled, never fake live. No hosted backend/indexer exists; the scan is browser-local (singleton paymaster, plus the per-policy unit and ScopedAuthorization proof paymasters when configured).

Reproduce: `python3 -m unittest discover -s detector/tests`,
`python3 -m unittest discover -s detector/intelligence/tests`,
`python3 -m unittest discover -s detector/monitor/tests`,
`npm --prefix app test`.

## Complete today — the full loop, end to end

Each stage of the sponsorship loop exists today as a shipped,
checkable artifact (not a roadmap item):

| Stage | Shipped artifact | Check it |
|---|---|---|
| Sponsor funds a bounded budget | Native sponsor, 205 PROS locked, 10 gwei cap | Judge box above; `docs/BOUNDARY_PROOF.md` §3 |
| Policy decides per transaction | Registry/policy/QuotaEngine, scoped EIP-712 grants, freeze controls | Security mechanism section above |
| Preview before sending | Offline preflight + named decisions with remediation | `npx gaspass-sdk` (Developer section); `sdk/EXPLAINABILITY.md` |
| User transacts paying 0 | Native boundary + control + 6 M-sequence + 5 F-sequence txs (13 total), sender delta 0 wei on all 13; ERC-4337 UserOps via direct `handleOps` and self-hosted bundler | Judge box; Deployment and live proof above |
| Pay only actual gas from locked funds | Native quota keeps the worst-case reserve (no refund); locked funds pay, and ERC-4337 quota settles, `gasUsed × fee` only | `docs/VERIFY_EVERY_CLAIM.md` |
| Re-verify afterwards | Verify-All, claims check, judge-repro, `reconcileReceipt` | Try it / Evaluator paths above |
| Watch spend and abuse | Dashboard (LIVE reads, UNKNOWN on failure) + deterministic intelligence suite | Live demo; AI section above |
| Integrate as a developer | Published `gaspass-sdk` on npm, examples, templates, integration guide | Developer section; `sdk/INTEGRATION_GUIDE.md` |

What is deliberately *not* claimed is listed next, with impact and
mitigation — the boundary of the submission, stated up front rather
than discovered later.

## Limitations (disclosed, not hidden)

**Residual risk, stated plainly.** The mitigations in this
repository bound loss; they do not remove the largest risks. One
operator/owner key administers the units — no multisig, no
timelock, and no separate guardian appointed (guardian = none; the
pause/freeze-only guardian role exists in the contracts but is
unappointed, so there is no independent halt today). Owner-key
compromise is therefore the largest standing risk: for a paymaster
it means approximately total loss of that paymaster's funds
(`docs/THREAT_MODEL.md` T-02). Per-policy units confine a
compromised *sponsor* to that policy's deposit (MED-1); they do not
confine the owner. Native live proof is 13 sponsored
transactions (boundary + control, then 11 more on 2026-12-15;
6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1; 4/7 preview-only)), there is no public ERC-4337 bundler on
Atlantic yet (self-hosted transport only), and there has been no
independent external audit. The two rails also settle differently,
and the distinction matters: native `willPay` deducts the full
worst-case reserve (`gasLimit × maxFeePerGas`) from the sender's
budget upfront and keeps that deduction on success or revert —
there is no refund path (the owner can re-grant quota), native
`settle` only records the outcome, and the locked funds pay
only the actual `gasUsed × fee`; the
ERC-4337 rail reserves worst-case quota and settles actual
`gasUsed × fee` (the wei-exact I1 identity). Full limitation /
impact / mitigation table: [`docs/LIMITATIONS.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/LIMITATIONS.md);
threat-by-threat detail: [`docs/THREAT_MODEL.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/THREAT_MODEL.md);
operator incident procedure (per-rail freeze scope, incl. what each
brake does not stop): [`docs/INCIDENT_FREEZE_RUNBOOK.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/INCIDENT_FREEZE_RUNBOOK.md);
property tests in plain English, drift-gated against the test files:
[`docs/INVARIANT_CATALOGUE.md`](https://github.com/Nsarosh/gaspass/blob/main/docs/INVARIANT_CATALOGUE.md)
(`node scripts/check-invariant-catalogue.mjs`).

- **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`.**
- **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there** (fix: maximal `check()` 111,476 / 125,000
  stipend, first-write `consume` ~122k / 210,000 forward stipend, both
  modes pinned by `tests/regression/QuotaMaximalConfig.t.sol`). This
  dashboard still reads the legacy singleton/unit/proof paymasters,
  where maximal QuotaEngine remains advisory-only; the quota unit is
  not dashboard-read.
- **Real target call proven live via direct `handleOps`** (op4/op5
  above, historical labels unchanged); op6 proved the self-hosted
  bundler path live (below). **Streams ON only on the
  latched R-23 closure unit** (stream-settled I1 proven live there,
  op1/op2 in `evidence/r23-closure/RESULT.md`); OFF on all old units.
  `PostOpRevertReason` live decoding unproven (no live instance).
- **No public bundler**; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool;
  safe-mode bundling needs a Debug-API RPC the public endpoint lacks.
- **Detector feed browser-local by default, monitor snapshot dated**: the AI screen scans a
  bounded 10,000-block Atlantic window in-browser (singleton, plus unit/proof paymasters when configured;
  UNKNOWN on RPC failure/empty window; compact 4,000-event checkpoint).
  An optional operator indexer checkpoint seam exists
  (`VITE_DETECTOR_INDEXER_URL`, hash-verified, completeness labelled
  indexer-attested) but no indexer is configured/hosted; daemon
  monitor figures elsewhere remain a dated snapshot (pinned block
  34,357,252), and no hosted detector service/uptime is claimed.
- **Single operator key; multisig/timelock undeployed**, no signers, no separate guardian appointed (guardian = none on the live units; the contract guardian role is pause/freeze-only — cannot unpause/unfreeze or move funds — but unappointed today). Drain bound: per-policy units confine a compromised sponsor/operator to that policy's deposit (MED-1 B-1:1); the singleton shared deposit is the exception (caps/defender-if-enabled only).
  Rig pin is rehearsal-only, not live evidence.
- **Native willPay adapter deployed as a policy ledger only**
  (`0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`): holds no funds, pays
  no gas, Decision 0/8/9 parity only, no live-native type-0x53
  sponsorship claimed for the ledger; organizer reply received
  2026-12-12 and the registration-ready sponsor
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` deployed with registry
  cap 10 gwei, then organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 13 sponsored txs (2 on 2026-12-13 + 6 M-sequence + 5 F-sequence on 2026-12-15), sender delta 0 on all 13; locked 204.998666748 PROS after cumulative proof fees, wei-exact); the ledger's ABI differs from
  ChallengeSponsor's (see
  `docs/NATIVE_WILLPAY_ADAPTER.md`,
  `evidence/native-willpay-adapter/`).
- **Public repo live: https://github.com/Nsarosh/gaspass** (`main`, MIT; clean-clone gate
  PASSED 2026-12-11; initial push and public
  verification 2026-12-11); dependency audit:
  `npm audit` is policy-blocked in this environment (unknown, not a pass);
  an OSV lockfile query (2026-12-12) found 1 remaining vulnerable package,
  a transitive dev-only `@openzeppelin/contracts` 3.4.2-solc-0.7 copy
  (never compiled against or deployed; see `docs/LIMITATIONS.md` #8).
  CI workflow (`.github/workflows/ci.yml`, now 7 jobs (6 gating incl. clone smoke + 1 report-only)) added 2026-12-11;
  the badge above reflects the latest `main` run (exact green gate:
  Foundry passed ≥ 1,954, failed = 0, skipped = 0; `docs/CI.md`).
  Key rotation remains the owner's outstanding action.
- Submission route/deadline: owner-confirmed binding deadline
  **19 Dec 2026 21:59 Asia/Dhaka** (guide campaign window ends 17 Dec;
  plan ready 15 Dec, submit 18 Dec with 19 Dec buffer); organizer reply
  received 2026-12-12 (cohort active, Track 1 lifecycle-sponsor path);
  sponsor deployed and address + funding request sent the same day;
  organizer funding landed 2026-12-13 (205 PROS locked, Track 1
  live-funded, proof in judge box above); final proof-pack form must be
  submitted before Dec 19 23:59 UTC+8 (21:59 Dhaka) and has not been
  sent yet (`docs/archive/SUBMISSION_ROUTE_AND_READINESS.md`).

Full list with sources: `SUBMISSION_README.md` ("Honest limitations").
One-page version (limitation / impact / mitigation / why the submitted
configuration still stands): `docs/LIMITATIONS.md`.

## Repository layout

```
contracts/   Solidity sources (paymaster, registry, QuotaEngine,
             ScopedAuthorization, defender, reservation, NFT, streams, …)
tests/       Foundry unit / integration / invariant / attack / quota-proof
scripts/     deployment & ops scripts (forge script, Atlantic-gated)
sdk/         TypeScript SDK + templates + examples (incl. quickstart)
app/         dashboard (Sponsor Intelligence, proof/evidence, trust UI)
detector/    read-only Python detector + monitor (never transacts)
docs/        architecture overview, quickstart, FAQ, demo script, runbooks
evidence/    ChallengeSponsor boundary/control + live target-call +
             native willPay adapter records
deployments/ historical Atlantic deployment record (commit 91998ce)
lib/         forge-std, openzeppelin-contracts
```

## Secrets

Never commit secrets. `.env`, `*.pem`, `*.key`, seed phrases and
wallet exports are git-ignored; copy `.env.example` to `.env` locally.
No private key or seed appears anywhere in this repo.

## Contributing

See [CONTRIBUTING.md](https://github.com/Nsarosh/gaspass/blob/main/CONTRIBUTING.md) (setup, test suites, honesty
labels, what not to do) and [CODE_OF_CONDUCT.md](https://github.com/Nsarosh/gaspass/blob/main/CODE_OF_CONDUCT.md).
Security reports: [SECURITY.md](https://github.com/Nsarosh/gaspass/blob/main/SECURITY.md) — read it before posting
anything public.

## License

MIT — see `LICENSE` (Copyright (c) 2026 Noman Siddik Arosh).
Public repository: https://github.com/Nsarosh/gaspass (default branch
`main`); clean-clone gate and logged-out public verification (fresh
unauthenticated clone + offline quickstart) passed 2026-12-11.
Third-party components retain their own licenses: vendored libraries
under `lib/` (forge-std, OpenZeppelin Contracts), npm dependencies in
`sdk/` and `app/`, and any file carrying its own
`SPDX-License-Identifier` header are governed by those terms, not by
the root MIT grant.
