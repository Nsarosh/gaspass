# Boundary Proof — GasPass (one page, reviewer-proof)

The two on-chain boundary transactions, the wei-exact settlement
identity, and the native-sponsor status — exact values, direct
explorer links, what each item proves and what it does **not** prove.
State as of 2026-12-13, Pharos Atlantic testnet (chain ID 688689).
Organizer funding landed 2026-12-13 (205 PROS locked, live native
proof below); present-day locked balance beyond the recorded proof
block is UNKNOWN without a fresh RPC read — never restated as live.
This page is a reading guide, not new evidence: if it ever disagrees
with a primary record linked below, the primary record wins and this
page is the bug. Limits: [`LIMITATIONS.md`](LIMITATIONS.md) ·
reproduce: [`QUICKSTART.md`](QUICKSTART.md) · full map:
[`EVIDENCE_MAP.md`](EVIDENCE_MAP.md).

**Verify in ~2 minutes, no wallet, no transaction sent:**

```bash
git clone https://github.com/Nsarosh/gaspass && cd gaspass
./judge-repro.sh                 # honest PASS/FAIL, exit 0 only if all pass
node scripts/verify-claims.mjs   # claims: 99 pass, 0 fail (20 claims)
```

`judge-repro.sh` needs Node ≥ 20.19; its one SDK dependency install
may need network, everything after runs offline. Cold run measured
29 s on the authoring machine (2026-12-13); budget under 5 minutes.
Then spot-check either hash below on the explorer — status and quota
movement must match this page exactly.

**What each check costs you** — the native live proof is short
(2 transactions, §3; conceded in full under "Boundary density"
below), so the design goal is that falsifying it is cheap. Every
row needs no wallet, no signing, and sends no transaction:

| Check | Cost | Network | What a failure would falsify |
|---|---|---|---|
| Judge Verify-All + tamper test (§"Boundary density") | ~1 min, browser only | Hosted page | Recorded values disagree wei-exactly; tamper not flipping exactly 3 checks would mean the PASSes are decorative |
| `lockedBalanceOf` read (`EVALUATOR_CHECKLIST.md` 5-minute path, step 2) | ~1 min, one `eth_call` | Any Atlantic RPC | The 205 PROS lock / 204.999772581 PROS remainder claim |
| Explorer spot-check of §1 or §3 hash | ~1 min | Explorer | Status, quota movement, or sender delta ≠ 0 |
| `./judge-repro.sh` (7/7) | 29 s cold measured; budget < 5 min | Once, for the SDK install; then offline | Exact-edge / +1-wei Decision behaviour, boundary reconciliation, 1-wei tamper → `mismatch` |
| `node scripts/verify-claims.mjs` (99/99) | Seconds | Offline | Any headline value recomputed from `../evidence/claims.json`, incl. the op2–op5 I1 aggregate (§2) |

What this does **not** do: offline and read-only checks verify that
recorded values agree and that the guard behaves at the edges — they
do not add live transitions that never happened. A judge who weights
distinct live native transitions above re-runnable verification will
find GasPass thinner on that axis; "Boundary density" below says so
plainly.

## 1. ChallengeSponsor boundary A vs control B (native type `0x53`)

Both transactions were predicted before broadcast
(`../evidence/challenge-sponsor/TX_PLAN.md`) and verified afterwards
by direct RPC reads, not by the SDK's own say-so
(`../evidence/challenge-sponsor/RESULTS.md`,
`../evidence/challenge-sponsor/KATA_EVIDENCE.md`). Common shape:
type `0x53`, payer = ChallengeSponsor
`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, target = ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, gasLimit 150,000,
maxFeePerGas 1 gwei, reserve = 150,000 × 1 gwei =
150,000,000,000,000 wei (0.00015 PROS).

| | A `run(0)` — approved, then reverted | B `run(1)` — clean control |
|---|---|---|
| Tx | [`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`](https://atlantic.pharosscan.xyz/tx/0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d) | [`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`](https://atlantic.pharosscan.xyz/tx/0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61) |
| Block / receipt status | 34,405,531 / **0** (target reverted) | 34,405,552 / **1** |
| `QuotaReserved` log | present, 150,000,000,000,000 wei | present, 150,000,000,000,000 wei |
| Quota before → after | 0.02 → **0.01985 PROS** (reserve kept despite revert) | 0.01 → **0.00985 PROS** |
| Sender balance delta | **0 wei** | **0 wei** |
| gasUsed / fee | 34,233 / 34,233,000,000,000 wei | 34,266 / 34,266,000,000,000 wei |
| Sponsor vault locked delta | −fee exactly | −fee exactly |
| Raw record | `../evidence/challenge-sponsor/boundary1-a-run0.json` | `../evidence/challenge-sponsor/control-b-run1.json` |

Read-only edges at block 34,405,378 (zero spend, `checkPayment`):
reserve exactly equal to quota (100,000 × 200 gwei = 0.02 PROS) →
Decision **0 Approved**; the same with fee +1 wei → Decision **9
InsufficientBudget**, shortfall exactly 100,000 wei; gasLimit
300,001 → Decision **8 GasLimitTooHigh**; zero quota → Decision
**9**. The preflight guard reproduces all four offline
(`./judge-repro.sh` step 5), and tampering with a recorded receipt by
1 wei flips reconciliation to `mismatch` (step 3).

**Reserve vs settlement — read the table's two money columns
separately.** The *quota reserve* is `gasLimit × maxFeePerGas`
(150,000 × 1 gwei = 0.00015 PROS) and is what approval compares
against remaining quota — hence the exact-edge / +1-wei Decision
behaviour. The *fee settled* is `gasUsed × fee` only (34,233 and
34,266 gas above): the sponsor vault's locked balance fell by the
fee exactly, not by the reserve, so the sponsor is **not**
overcharged for unused declared gas. What is kept on revert is
the *quota accounting* (0.02 → 0.01985 PROS), a fail-closed budget
rule — not an extra payment. The same split holds on GasPass's
own sponsor in §3 (reserve 0.00015 PROS at the exact budget edge;
locked balance fell by the 113,693 / 113,726-gas fees only).
GasPass's ERC-4337 rail (§2) mirrors it: worst-case
`sum of gas limits × maxFeePerGas` is pre-reserved for quota,
postOp settlement is the realised `actualGasCost` plus the
disclosed postOp reserve, reconciled wei-exactly by the I1
identity.

**Proves:** the guard's Decision behaviour matches the challenge
contract at the wei edge, predicted before broadcast; an approved
transaction keeps its quota reserve even when the target reverts;
the sender paid nothing in both cases.
**Does not prove:** anything about GasPass's own paymaster (that is
§2) or its own funded sponsor (§3 is that proof, separately), or
behaviour at any other gas price, quota, or payer configuration.

## 2. I1 settlement identity — wei-exact across op2–op5

For each successful live UserOp: **realised + unspent = settled**
(gwei), where settled includes the 650,000 gwei postOp reserve.
op1 failed on-chain (`AA95 out of gas`, tx
[`0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda`](https://atlantic.pharosscan.xyz/tx/0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda),
block 34,355,831) and is disclosed, never counted as a success.
op2–op5 went via direct `EntryPoint.handleOps` (historical label);
op6 is the separate self-hosted-bundler proof
([`LIMITATIONS.md`](LIMITATIONS.md) item 6). Note the naming
collision: "R-23 closure op1/op2" in
`../evidence/r23-closure/RESULT.md` are different operations on the
closure unit, not live-UserOp op1/op2 below.

| Op | Tx (block) | Realised | + Unspent | = Settled (gwei) |
|---|---|---:|---:|---:|
| op2 unit | [`0xa2015281…18084`](https://atlantic.pharosscan.xyz/tx/0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084) (34,356,572) | 677,057 | 241,184 | 918,241 |
| op3 singleton | [`0xe929c876…dd4f195`](https://atlantic.pharosscan.xyz/tx/0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195) (34,356,647) | 644,597 | 256,574 | 901,171 |
| op4 unit, real target | [`0x78f75f25…dd168`](https://atlantic.pharosscan.xyz/tx/0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168) (34,421,761) | 534,051 | 378,071 | 912,122 |
| op5 full-stack, real target | [`0x1e3ae633…a7a6d1`](https://atlantic.pharosscan.xyz/tx/0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1) (34,440,348) | 680,425 | 243,420 | 923,845 |
| **Total op2–op5** | | **2,536,130** | **1,119,249** | **3,655,379** |

2,536,130 + 1,119,249 = 3,655,379 gwei, exact. This aggregate is
machine-checked offline: `node scripts/verify-claims.mjs` recomputes
it from `../evidence/claims.json` (and each row's EntryPoint deposit
delta = realised wei). Missing evidence yields `inconclusive` in the
reconciler, never success.

**Proves:** validation → allowlist → reservation → target execution
→ settlement accounting exact to the wei on these four operations.
**Does not prove:** bundler transport for op2–op5 (direct
`handleOps`), public-bundler availability, ERC-7562/mempool
simulation, or correctness under configurations not exercised live
(see [`LIMITATIONS.md`](LIMITATIONS.md) items 1, 3, 5, 13).

## 3. Native sponsor — organizer-funded, live type-`0x53` proof (Track 1)

`GasPassNativeSponsor` is deployed at
[`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`](https://atlantic.pharosscan.xyz/address/0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3)
(source verified, SponsorRegistry cap **10 gwei**, deploy cost
0.003111988 PROS; `../evidence/native-sponsor-deploy/RESULT.md`).
Organizer Code Cao confirmed the sponsor source/bytecode review
passed (funding review, not an external audit) and **205 PROS were locked** in SponsorRegistry for this
sponsor on 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573).
Conditions: final proof-pack form submitted before Dec 19 23:59
UTC+8 (21:59 Dhaka); vault active until judging ends; remaining PROS
then return to the Event Treasury `0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`.

Live native proof through GasPass's own sponsor (type `0x53`, payer =
`GasPassNativeSponsor`, target ReferenceApp, gasLimit 150,000 ×
1 gwei, exact-edge sender budgets of 0.00015 PROS granted first):

| | Boundary A `run(0)` | Control B `run(1)` |
|---|---|---|
| Tx | [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) | [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) |
| Block / receipt status | 34,575,495 / **0** (approved, then reverted) | 34,575,506 / **1** |
| gasUsed / fee | 113,693 / 113,693,000,000,000 wei | 113,726 / 113,726,000,000,000 wei |
| Sender balance delta | **0 wei** | **0 wei** |
| Locked-balance delta | −fee exactly (reserve kept on revert) | −fee exactly |

Budget-grant tx (owner config, normal type-2, paid by wallet A):
[`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740) (block 34,575,484, status 1). After the proof the locked
balance is **204.999772581 PROS** (= 205 − 0.000227419 total proof
fees, wei-exact), registry cap still 10 gwei, and both sender budgets
are back to **0 (fail-closed)** — no residual sponsored-spend exposure
is left open. The older deployed willPay ledger remains
Decision-parity evidence only ([`LIMITATIONS.md`](LIMITATIONS.md)
item 11). Re-check at review time with a SponsorRegistry
`lockedBalanceOf` read on any Atlantic RPC.

**Why 205 PROS locked — locked is not spent.** 205 PROS was the
organizer's chosen lock amount after source/bytecode review, not a
GasPass funding requirement and not capital GasPass raised or
consumed. The proof spent **0.000227419 PROS** in fees (0.00011% of
the lock); **204.999772581 PROS** (99.99989%, wei-exact) stayed
locked and returns to the Event Treasury after judging, and both
sender budgets are back to 0 (fail-closed). Comparable Track 1
entries cite smaller locks (~45 PROS at a 2 gwei cap); a lock of
that size would also have covered this proof, and GasPass does not
claim otherwise. The honest comparison is therefore not "205 vs 45
spent" — almost none of either lock is spent by a boundary proof.
Nor is the larger lock more capital-efficient per concurrent
transaction, and we concede that plainly: at GasPass's 10 gwei
registry cap, a maximum-size 300,000-gasLimit transaction reserves
0.003 PROS of quota, so 205 PROS underwrites ~68,333 such reserves,
while ~45 PROS at a 2 gwei cap (0.0006 PROS per max-size reserve)
underwrites ~75,000 — comparable, slightly more. What the
205 PROS / 10 gwei configuration buys is a higher per-transaction
fee ceiling and a larger absolute fee budget, not efficiency.
Whether that headroom matters depends on judging-period traffic,
which is UNKNOWN. Per-transaction cost is the same on either lock
size: settlement is `gasUsed × fee` (above), so locked-but-unused
capital is returnable rather than spent.

**Proves:** GasPass's own funded sponsor approves and pays for live
native type-`0x53` transactions at the exact budget edge, keeps the
reserve on revert, and charges the sender nothing.
**Does not prove:** behaviour at other gas prices/targets/budgets,
public-bundler availability, or production readiness (single-operator
owner key, no external audit — [`LIMITATIONS.md`](LIMITATIONS.md)).

## Boundary density — what 2 transactions do and do not cover

Stated plainly, because a judge comparing entries will count: the
live native proof in §3 is **2 transactions** (`run(0)` boundary,
`run(1)` control), and the ChallengeSponsor proof in §1 is likewise
2 broadcast transactions. GasPass does not claim that 2 transactions
equal a longer multi-step live sequence: a sequence with more steps
exercises more distinct live state transitions (repeated grants,
mid-sequence budget changes, successive settles), and on that axis
GasPass's native live run is short. That is a real limitation of
the native evidence, recorded here rather than argued away.

What the 2 transactions are wrapped in is verification density —
independent checks around the same boundary, each re-runnable by a
judge in minutes, none requiring trust in this page:

| Layer | Count | How a judge re-checks it |
|---|---:|---|
| Live native boundary + control (§3) | 2 tx | Explorer links above; sender delta 0, locked delta = −fee exactly |
| Zero-spend `checkPayment` edges (§1) | 4 cases | Exact-edge Decision 0, +1 wei Decision 9, gasLimit 300,001 Decision 8, zero quota Decision 9 — reproduced offline by `./judge-repro.sh` step 5 and the preflight CLI |
| Kata evidence pack | 6 cases | `../evidence/challenge-sponsor/KATA_EVIDENCE.md` — prediction → receipt → quota before/after → verdict, per case |
| Judge Verify-All (proof screen) | 18 checks: 17 PASS / 0 FAIL / 1 N/A | https://nsarosh.github.io/gaspass/#/proof — one click, read-only; the 1 N/A is Op1, the historical failed UserOp, disclosed not hidden |
| Tamper test | +1 gwei → exactly 3 checks FAIL | Same proof screen; proves Verify-All can fail, i.e. its PASSes are falsifiable (a 1-wei receipt tamper likewise flips offline reconciliation to `mismatch`, §1) |
| Machine-checked claims | 99/99 | `node scripts/verify-claims.mjs` — recomputes headline values from `../evidence/claims.json` |
| One-command repro | judge-repro 7/7 | `./judge-repro.sh` from a fresh clone; honest PASS/FAIL, no wallet/keys/transaction |

**Two different check sets in the table above — do not add them
together.** Claims **99/99** is the offline verifier (99 checks
over 20 claims in `../evidence/claims.json`); Verify-All
**17 PASS / 0 FAIL / 1 N/A** is the hosted proof screen's panel
(18 UI checks). They cover the same subject with different
checks and different counts; neither is a subset total of the
other.

Two counting rules we hold ourselves to: (1) the ERC-4337 live
operations op2–op6 (§2) are a different rail and are **not**
counted toward native boundary density; (2) offline checks
(Verify-All, claims, judge-repro) verify that recorded values
agree wei-exactly and that the guard's Decision behaviour matches
at the edges — they do not manufacture additional live transitions
that never happened. If a judge weights distinct live native
transitions above re-runnable verification, GasPass is thinner
there and this page says so; if a judge weights "can I falsify
this myself in minutes", the table above is the answer.

## What would falsify this page

- Explorer/RPC shows A status ≠ 0, B status ≠ 1, or quota movement
  ≠ 0.00015 PROS on either transaction.
- `./judge-repro.sh` exits non-zero, or any step reports FAIL.
- `node scripts/verify-claims.mjs` reports any fail — including the
  op2–op5 aggregate above.
- SponsorRegistry `lockedBalanceOf` for the sponsor reading 0 (or a
  value inconsistent with 204.999772581 PROS minus any later disclosed
  sponsored fees), or either §3 tx showing sender delta ≠ 0.
- Any surface in this repo claiming a public bundler, an external
  audit, or a screen-reader session: none of those exist
  ([`LIMITATIONS.md`](LIMITATIONS.md)).
