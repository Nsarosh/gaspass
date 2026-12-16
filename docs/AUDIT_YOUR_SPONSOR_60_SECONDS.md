# Audit your sponsor in 60 seconds

A short, read-only path for a judge or developer who wants to check a
GasPass sponsor before trusting it — and to re-check afterwards that
the sender really paid nothing. Nothing on this page signs, sends, or
spends: no wallet, no keys, no transaction, no quota consumed.

This is a self-check guide, **not an external audit**. No external
audit of GasPass has been performed; the standing limits at the end
of this page apply to everything above them.

The loop is the same one the SDK is built around:

0. **Audit** (read-only chain reads) — does the sponsor itself look
   funded, capped and unhalted, from its address alone?
1. **Preflight** (offline) — would this call fit the budget at all?
2. **Doctor** (read-only chain reads) — is the live sponsor ready for
   this sender, right now?
3. **Verify** (offline, after the fact) — did the sender delta really
   come out at exactly 0 wei?
4. **Claims gate** — do the numbers in the docs still re-derive?

Clone/install time is not part of the 60 seconds; the commands below
assume a clone with dependencies present (see "Before you start").

## Before you start

```bash
git clone https://github.com/Nsarosh/gaspass && cd gaspass
npm --prefix sdk ci          # once; may need network
npm --prefix sdk run build   # once; the bin imports sdk/dist/
```

Node >= 20.19. The published npm package `gaspass-sdk` v0.1.35
carries the basic offline preflight plus the audit, native doctor
and verify tools below (`npx gaspass-sdk audit ...`); from a clone,
after the build above, the same command is
`node sdk/bin/preflight.js audit ...`. Full reference:
[`../sdk/NATIVE_DOCTOR.md`](../sdk/NATIVE_DOCTOR.md) ·
[`../sdk/PREFLIGHT_CLI.md`](../sdk/PREFLIGHT_CLI.md).

## 0. Audit: does the sponsor itself look sound? (read-only, ~10 seconds)

One command, sponsor address alone — no sender, target, gas limit
or fee:

```bash
node sdk/bin/preflight.js audit --sponsor 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3
node sdk/bin/preflight.js audit --sponsor 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 --json
# READ-ONLY: eth_chainId / eth_getCode / eth_call only, every state
# read pinned to one fetched block. No signing, no transaction,
# no quota consumed, no config changed.
# exit 0 = healthy / healthy-with-warnings, 2 = blocked (named
# check + fix), 3 = unknown (a read failed), 1 = usage error.
```

Checks, each `pass` / `warn` / `fail` / `unknown` with a fix when
it does not pass: chain (688689), sponsor code present, locked
balance, registry cap, vault exit state, frozen, paused, and
target-allowlist enabled; the report also states the locked
balance and registry cap, pending-exit amount, owner,
SponsorRegistry address and per-tx reserve cap when those reads
succeed. Two warnings are deliberate, never silent passes: the
registry exposes no water-level view, so without
`--water-level-wei` / `--water-level-pros` the locked-balance
check is `warn` (a positive lock alone does not prove it stays
above the water level for its cap; supply the level and the check
passes only when the lock stays strictly above it); and the
native sponsor halts via `frozen` with no `paused()` view, so an
unreadable `paused()` is `unknown` with a warning, never assumed
`false`. On the recorded deployment this currently reports
`healthy-with-warnings` — locked 204.997850804 PROS, cap 10 gwei —
the warnings being exactly those two unknowns. Sponsor-level
only: no sender budget, target or `checkPayment` preview is
audited (that is doctor, step 2), and a healthy verdict is a
point-in-time read at the reported block, not a reservation.

The same sponsor-level verdict is in the dashboard as the
**Sponsor Inspector** tab (`#/intelligence?tab=inspector`, alias
`#/inspector`): read-only RPC, verdict READY / BLOCKED with the
named decline / UNKNOWN, and the same water-level WARN — a failed
read renders UNKNOWN, never an assumed pass.

## 1. Preflight: would it fit? (offline, ~15 seconds)

```bash
node sdk/bin/preflight.js --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# expect: accept, Decision 0 (Approved), exit 0
node sdk/bin/preflight.js --gas-limit 150000 --fee-gwei 1 --quota-pros 0
# expect: reject, Decision 9 (InsufficientBudget), exit 2, with the
# exact shortfall and what would fix it
```

What you are checking: the reserve is exact —
`gasLimit × maxFeePerGas`, no buffer, no rounding — and a reject
names the boundary that decided (budget, gas-limit cap, allowlist,
stale snapshot) instead of failing silently. Exit codes are part of
the contract: `0` accept, `2` reject, `3` limited (stale/partial
snapshot), `1` usage error. A reject is the guard working, not a
crash. The snapshot is exactly what you pass on the command line;
preflight predicts against those values and does not prove they are
current chain state.

## 2. Doctor: is the live sponsor ready? (read-only, ~20 seconds)

```bash
node sdk/bin/preflight.js doctor \
  --sender 0xYourWallet \
  --gas-limit 150000 --fee-gwei 1
# READ-ONLY: eth_chainId / eth_getCode / eth_call only.
# exit 0 = ready, 2 = blocked (named check + fix),
# 3 = unknown (a read failed), 1 = usage error.
```

Defaults are the recorded Atlantic deployment (native sponsor
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, ReferenceApp target,
Atlantic public RPC, chain 688689); `--sponsor`, `--target` and
`--rpc-url` point the same checks at your own deployment, and
`--json` emits the report for CI gating.

Nine named checks, each `pass` / `warn` / `fail` / `unknown` with a
fix when it does not pass: chain, sponsor code present, locked
balance against the exact reserve, fee against the registry cap
(10 gwei on the recorded deployment), vault not exiting, not frozen
(global or per-sender), sender budget against the reserve, target
allowlist, and the sponsor's own `checkPayment` preview — whose
returned reserve and remaining budget are cross-checked against
the exact reserve and the `remainingBudget` read at the same
pinned block, so an approval that disagrees on either blocks
instead of reading ready. Two honesty
rules to look for in the output:

- A failed, malformed, or timed-out read is `unknown`, never an
  assumed pass, and every state read is pinned to one fetched block
  number, so a verdict never mixes state from two blocks.
- The registry exposes no water-level getter, so when the lock
  covers the reserve and no water level is supplied, the
  locked-balance check reports `warn` — visible, not silent. Supply
  `waterLevelWei` programmatically and the check passes only when
  the lock stays above it.

A `ready` verdict is a point-in-time diagnosis, not a reservation:
budget and lock can change before inclusion, and final approval is
the protocol's `willPay` at inclusion. Doctor never claims
otherwise.

Current recorded state to compare against (2026-12-16): 21 sponsored
native transactions, sender delta 0 wei on all 21, cumulative fees
0.002149196 PROS, 204.997850804 PROS still locked, sender budgets
0/0 and fail-closed. Extended-sequence attempts are disclosed
with scope: M sequence 18 attempted / 18 landed and F sequence
20 attempted / 18 landed, 38 attempted / 36 landed in total;
the two F attempts that never landed and the one runner crash are
recorded, not hidden — see [`BOUNDARY_PROOF.md`](BOUNDARY_PROOF.md).

## 3. Verify: did the sender really pay 0? (offline, ~15 seconds)

After a sponsored transaction, re-derive the headline claim from
evidence instead of trusting a table:

```ts
import { verifyNativeSponsoredTx } from 'gaspass-sdk';

const result = verifyNativeSponsoredTx({
  txType: '0x53',
  txSponsor, expectedSponsor,
  status: '0x0', // a reverted target call can still be sponsored
  valueWei: 0n,
  senderBalanceBeforeWei, senderBalanceAfterWei,
  reserveWei, gasLimit, maxFeePerGasWei,
  willPayApproved: true, // WillPayApproved log or Decision 0 preview
});
// result.verdict: 'verified' | 'mismatch' | 'inconclusive'
// result.senderDeltaWei: exact value-adjusted delta (0 = no gas paid)
```

Checks: transaction type `0x53`, sponsor match, value-adjusted
sender delta **exactly 0 wei**, exact reserve arithmetic, and
approval evidence. Execution status is reported, never required to
be success — the recorded boundary transaction reverts yet is
correctly sponsored, so status 0 is not a sponsorship failure.
Missing evidence is `inconclusive`, never `verified`; and if the
sender had other activity in the same block, the balance delta is
contaminated and cannot prove the claim from balances alone.

## 4. Claims gate: do the docs still add up? (~10 seconds)

```bash
node scripts/verify-claims.mjs   # expect 99/99
./judge-repro.sh                 # fuller offline path, expect 7/7
```

`verify-claims` re-derives the documented numbers (wei identities,
counts, hashes) from the evidence files and fails if a doc figure
drifts. `judge-repro.sh` is the longer version of this page:
environment, one-time install if needed, offline quickstart,
curated tests, preflight evidence parity, claims, and boundary
pins — every step reported PASS/FAIL, nothing skipped silently.

## Limits, stated plainly

- **Single operator key.** No multisig, no timelock. Owner-key
  compromise is the largest standing risk, and no tool on this page
  changes that.
- **No external audit.** This guide, the internal reviews, and the
  static-analysis triage are self-checks, labelled as such.
- **No public ERC-4337 bundler on Atlantic yet.** That rail is
  proven live only through a self-hosted loopback bundler; the
  native rail above is the primary one.
- **Declines: 8/8 broadcast, all 8 decision codes on-chain.**
  Decisions 9/6/8/3/2/1/4/7 landed 2026-12-16 (type `0x53`, status 0,
  sender paid, locked delta 0; `evidence/native-decline-broadcasts/RESULT.md`
  + D4/D7 in `evidence/native-round3/RESULT.md`); declines are
  not counted in the 21 sponsored.
- **Doctor is a diagnosis, verify needs clean evidence.** Neither
  reserves budget, and neither replaces reading
  [`LIMITATIONS.md`](LIMITATIONS.md) and
  [`THREAT_MODEL.md`](THREAT_MODEL.md) before putting real funds
  behind a sponsor.

Deeper paths: [`VERIFY_EVERY_CLAIM.md`](VERIFY_EVERY_CLAIM.md)
(every hash and address on one page) ·
[`AUDIT_READY_PACK.md`](AUDIT_READY_PACK.md) (reviewer scope) ·
[`QUICKSTART.md`](QUICKSTART.md) (full-suite commands).
