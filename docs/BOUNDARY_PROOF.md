# Boundary Proof — GasPass (one page, reviewer-proof)

The on-chain boundary transactions, the wei-exact settlement
identity, and the native-sponsor status — exact values, direct
explorer links, what each item proves and what it does **not** prove.
State as of 2026-12-16, Pharos Atlantic testnet (chain ID 688689).
Organizer funding landed 2026-12-13 (205 PROS locked); the live
native proof is **21 sponsored transactions** (2 on 2026-12-13 +
6 M-sequence + 5 F-sequence on 2026-12-15 + 8 round-3 on 2026-12-16, §3), plus **8 decline
broadcasts landed 2026-12-16** (Decisions 9/6/8/3/2/1/4/7, status 0,
sender paid, locked delta 0, §3); present-day locked balance beyond the last
recorded proof block is UNKNOWN without a fresh RPC read — never
restated as live.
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

**What each check costs you** — the native live proof is still
short (21 sponsored transactions, §3; conceded in full under
"Boundary density" below), so the design goal is that falsifying
it is cheap. Every
row needs no wallet, no signing, and sends no transaction:

| Check | Cost | Network | What a failure would falsify |
|---|---|---|---|
| Judge Verify-All + tamper test (§"Boundary density") | ~1 min, browser only | Hosted page | Recorded values disagree wei-exactly; tamper not flipping exactly 3 checks would mean the PASSes are decorative |
| `lockedBalanceOf` read (`EVALUATOR_CHECKLIST.md` 5-minute path, step 2) | ~1 min, one `eth_call` | Any Atlantic RPC | The 205 PROS lock / 204.997850804 PROS remainder claim |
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
overcharged for unused declared gas. The *quota accounting* is
kept on *every* approved transaction, success or revert: the sender
budget ledger deducts the full reserve `gasLimit × maxFeePerGas`
and never refunds the unused part (here 0.02 → 0.01985 PROS), a
documented fail-closed budget rule — not an extra payment, and not
a revert-only exception. Only the locked balance settles at
`gasUsed × fee`. The same split holds on GasPass's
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
| Locked-balance delta | −fee exactly (sender quota reserve consumed in full, no refund — as on success) | −fee exactly (sender quota reserve consumed in full, no refund) |

Budget-grant tx (owner config, normal type-2, paid by wallet A):
[`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740) (block 34,575,484, status 1). After the proof the locked
balance was **204.999772581 PROS** (= 205 − 0.000227419 proof
fees, wei-exact), registry cap still 10 gwei, and both sender budgets
were back to **0 (fail-closed)**. That was the state after the
2026-12-13 pair; the 2026-12-15 extension below supersedes it as
current state. The older deployed willPay ledger remains
Decision-parity evidence only ([`LIMITATIONS.md`](LIMITATIONS.md)
item 11). Re-check at review time with a SponsorRegistry
`lockedBalanceOf` read on any Atlantic RPC.

### Extension, 2026-12-15 — 6 more sponsored transactions (M sequence)

An 18-step live sequence (12 owner config transactions + 6
sponsored type-`0x53` transactions, every step PASS) extended the
proof. Sponsored steps (payer = `GasPassNativeSponsor`, sender
balance delta **0 wei on each**):

| Step | Sender | Status | gasUsed | What it exercised | Tx |
|---|---|---:|---:|---|---|
| S1 | A | 1 | 101,426 | partial consumption: A budget 0.00075 → 0.00060 PROS | [`0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa`](https://atlantic.pharosscan.xyz/tx/0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa) |
| S2 | A | 0 | 101,393 | approved-then-revert at 2 gwei maxFee, tip 0; 0.00030 reserve kept | [`0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0`](https://atlantic.pharosscan.xyz/tx/0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0) |
| S3 | B | 1 | 101,426 | exact 300,000 gas bound (300,001 preview = Decision 8); B budget 0.00060 → 0.00030 | [`0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36`](https://atlantic.pharosscan.xyz/tx/0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36) |
| S5 | A | 1 | 103,795 | success with target allowlist enabled; A budget → 0.00015 | [`0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953`](https://atlantic.pharosscan.xyz/tx/0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953) |
| S8 | B | 1 | 101,426 | freeze-recovery success; B budget → 0.00015 | [`0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548`](https://atlantic.pharosscan.xyz/tx/0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548) |
| M6 | B | 1 | 96,626 | final sponsored tx; B budget exactly 0 (fail-closed) | [`0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9`](https://atlantic.pharosscan.xyz/tx/0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9) |

Config steps (owner wallet A, normal type-2, paid by A — not
sponsored, not counted in the 13): C1 [`0x5b09e955…`](https://atlantic.pharosscan.xyz/tx/0x5b09e955c9153ed896351c05645b840a625c3215d82dca4146d84e239c7a4c74), C2 [`0x4ae9b9c6…`](https://atlantic.pharosscan.xyz/tx/0x4ae9b9c6d178e6d9d30d7c7c8386d40830edbd94b48272ed30ff72b4f01ecc9a), C3 [`0x37668b6f…`](https://atlantic.pharosscan.xyz/tx/0x37668b6f7d4f7989f8ec64bbd684a0d0b6462fe4945f2cf46a0db35e4634eebe), C4 [`0x586adada…`](https://atlantic.pharosscan.xyz/tx/0x586adadae0b0fe68bdfa08c4116d26c11e815cfbc41550c70fdb057fab242451), C5 [`0x5cdae467…`](https://atlantic.pharosscan.xyz/tx/0x5cdae467027d84dad8a2f73d5c7bdd8d9fbc3659ec2d2b6419addc8c5ef78858), C5b [`0xe3550321…`](https://atlantic.pharosscan.xyz/tx/0xe355032155e18a36c1a5b252feb101697daab4292e7fbed76501682a7ad116dc), C6 [`0x96bc2fe3…`](https://atlantic.pharosscan.xyz/tx/0x96bc2fe3ef94e46737b8ba3d91a8e04383f1d0a39c59c33f0d090413657f8aeb), C7 [`0xdedd3280…`](https://atlantic.pharosscan.xyz/tx/0xdedd328048dfa83e388f5cf5d9861f927945a6f17e4b607d08c48dd0064db725), C8 [`0xfc1cb8b8…`](https://atlantic.pharosscan.xyz/tx/0xfc1cb8b80a351174a5cb99d1724498ee201c1f64ae3866fb23e0b1dc9d9e0b30), C9 [`0xb361acf4…`](https://atlantic.pharosscan.xyz/tx/0xb361acf49a6463ca4be2d188ba69aef897fe5ea01a651d89a143484ad2f20346), C10 [`0xe7f3c88e…`](https://atlantic.pharosscan.xyz/tx/0xe7f3c88e7c5f2ce747fcbab57df3ddd882e3ed8f131933ecd4cd65552a094024), C11 [`0x8a1908e0…`](https://atlantic.pharosscan.xyz/tx/0x8a1908e003831356c81134bba51b8830e72fa0cfdde1b840e0dedd766ec98069). In order they set
operator = A, granted budgets (A 0.00075 + B 0.00060 PROS, ledger
only), enabled the target allowlist, allowed ReferenceApp,
disabled and cleared the allowlist, froze and unfroze globally,
revoked A's leftover 0.00015 PROS budget, settled the two
2026-12-13 consumptions, and removed the operator.

**Declines were preview-only in that Dec-15 M sequence.** The
decline cases — target not allowlisted (Decision 2), frozen
(Decision 1 for both senders), revoked/zero budget (Decision 9),
and gasLimit 300,001 (Decision 8) — were read-only `checkPayment`
previews there. **None was broadcast in that sequence**; six
decline broadcasts later landed 2026-12-16 (decline subsection
below), proving on-chain decline inclusion for Decisions
9/6/8/3/2/1.

**Settle honesty.** The two settle calls (C9/C10) recorded the
2026-12-13 boundary/control consumptions; settle is
**accounting-only** and moves no funds. They were called with
operator = wallet A (the owner/sender), so **role separation for
settle is weak** — disclosed here, not presented as
independent-operator evidence.

**M end state (historical, superseded by F below).** New sponsored
fees **0.000606092 PROS**; cumulative sponsored fees then
**0.000833511 PROS** (0.000227419 + 0.000606092); locked balance
then **204.999166489 PROS** (= 205 − 0.000833511, wei-exact);
sender budgets **0/0 (fail-closed)**; sponsor config restored to
its pre-sequence state (allowlist off and cleared, unfrozen,
operator removed).

### Extension, 2026-12-15 — 5 more sponsored transactions (F sequence)

A later live sequence landed 18 transactions (13 owner config +
5 sponsored type-`0x53`, every landed step PASS), taking the
cumulative native sponsored count to **13**. Sponsored steps
(payer = `GasPassNativeSponsor`, sender balance delta **0 wei on
each**):

| Step | Sender | Status | gasUsed | What it exercised | Tx |
|---|---|---:|---:|---|---|
| S4 | B | 1 | 101,426 | registry cap exact edge: maxFee 10 gwei = cap, reserve 0.00150, B budget 12->2 units | [`0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744`](https://atlantic.pharosscan.xyz/tx/0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744) |
| S6 | B | 1 | 103,626 | selector cap exact edge live pass; B budget 2->1 units | [`0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596`](https://atlantic.pharosscan.xyz/tx/0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596) |
| S7 | A | 1 | 101,437 | per-tx cap exact edge live pass; A budget 2->1 units | [`0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5`](https://atlantic.pharosscan.xyz/tx/0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5) |
| S9 | A | 1 | 96,626 | isolation live: A succeeds while B frozen; A budget exact 0 | [`0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd`](https://atlantic.pharosscan.xyz/tx/0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd) |
| S10 | B | 1 | 96,626 | per-sender freeze recovery live; B budget exact 0 (fail-closed) | [`0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765`](https://atlantic.pharosscan.xyz/tx/0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765) |

Config steps (owner wallet A, normal type-2, paid by A — not
sponsored, not counted in the 13; owner config cost
0.000545279000545279 PROS total, not from the locked balance) set
and cleared the selector cap and per-tx reserve cap at their exact
edges, froze/unfroze sender B only, settled the M-sequence S2/M6
consumptions (accounting-only, operator = wallet A, weak role
separation disclosed), and removed the operator. Full hashes:
`../evidence/native-proof-extended-f/RESULT.md`.

**Declines were preview-only in that Dec-15 F sequence.**
Selector-cap Decision 3, per-tx-cap Decision 4, frozen-sender
Decision 1, and zero-budget Decision 9 were read-only
`checkPayment` previews there. **None was broadcast in that
sequence**; Decisions 3/1/9 (with 6/8/2) were broadcast
2026-12-16 (below), and Decision 4 was broadcast in round 3 the
same day — all 8 decision codes are on-chain (below).
Disclosed gap: a cap+1-wei preview still returns Decision 0 — the
sponsor itself does not enforce the registry cap (preview only,
never broadcast).

**Incidents, disclosed.** Attempts were 20, landed 18: two FC10
(unfreeze B) broadcasts were rejected `TX_OVER_SIZE` before
inclusion — no transaction/receipt on chain, nonce unchanged — and
a later FC10 landed. The runner also crashed after the FC3
broadcast had landed; FC3 was not retried and its PASS was
recovered read-only from receipt + post-state (reconcile PASS).
Neither incident is counted as a landed transaction.

**F end state (2026-12-15).** New sponsored fees **0.000499741 PROS**;
cumulative sponsored fees **0.002149196 PROS**
(0.000227419 + 0.000606092 + 0.000499741 + 0.000815944 round-3); locked balance
**204.997850804 PROS** (= 205 − 0.002149196, wei-exact); sender
budgets **0/0 (fail-closed)**; registry cap 10 gwei; sponsor config
restored to its exact original. No residual sponsored-spend
exposure is left open.

### Decline broadcasts, 2026-12-16 — 8/8 landed (not sponsored)

Eight decline transactions were predicted (`checkPayment` preview
first), broadcast as type `0x53`, and included with **status 0**:
the sponsor declined, the **sender paid** each fee, **locked delta
0 wei on all eight**, budgets stayed **0/0**, no consumption was
recorded. Total decline cost **0.000357495 PROS** (sender-paid, not
from the lock); locked balance unchanged at **204.997850804 PROS**.
Declines are **not** sponsored transactions — the sponsored count
stays **21** (2 + 6 M + 5 F + 8 round-3).

| Decision | Tx | Block | Status | gasUsed | Sender paid (PROS) |
|---|---|---:|---:|---:|---:|
| 9 `InsufficientBudget` | [`0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091`](https://atlantic.pharosscan.xyz/tx/0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091) | — (not in journal summary) | 0 | 49,145 | 0.000049145 |
| 6 `InvalidRequest` | [`0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0`](https://atlantic.pharosscan.xyz/tx/0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0) | 34,734,315 | 0 | 38,210 | 0.000038210 |
| 8 `GasLimitTooHigh` | [`0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a`](https://atlantic.pharosscan.xyz/tx/0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a) | 34,734,354 | 0 | 40,952 | 0.000040952 |
| 3 `SelectorCapExceeded` | [`0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701`](https://atlantic.pharosscan.xyz/tx/0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701) | 34,734,414 | 0 | 49,124 | 0.000049124 |
| 2 `TargetNotAllowed` | [`0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d`](https://atlantic.pharosscan.xyz/tx/0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d) | 34,734,477 | 0 | 46,560 | 0.000046560 |
| 1 `Frozen` | [`0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5`](https://atlantic.pharosscan.xyz/tx/0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5) | 34,734,537 | 0 | 40,741 | 0.000040741 |
| 4 `PerTxCapExceeded` | [`0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0`](https://atlantic.pharosscan.xyz/tx/0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0) | — (round-3 journal) | 0 | 49,130 | 0.000049130 |
| 7 `NonceAlreadyConsumed` | [`0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763`](https://atlantic.pharosscan.xyz/tx/0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763) | — (round-3 journal) | 0 | 43,633 | 0.000043633 |

Decisions **4** (`PerTxCapExceeded`) and **7**
(`NonceAlreadyConsumed`) were broadcast in round 3 (2026-12-16,
status 0, sender paid, locked delta 0), completing all 8 decision
codes on-chain; D7 consumption was pre-recorded via a direct
`willPay` call (replay model disclosed in
`../evidence/native-round3/RESULT.md`). Decisions 3/2/1 needed temporary config: 6 owner
config set/restore broadcasts landed (total
0.000228423000228423 PROS, owner-paid; D3-set [`0x5ca9242f…`](https://atlantic.pharosscan.xyz/tx/0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1), D3-restore [`0x97b40450…`](https://atlantic.pharosscan.xyz/tx/0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076), D2-set [`0x02be9a70…`](https://atlantic.pharosscan.xyz/tx/0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0), D2-restore [`0x3c841f9a…`](https://atlantic.pharosscan.xyz/tx/0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124), D1-set [`0xd487cdb7…`](https://atlantic.pharosscan.xyz/tx/0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e), D1-restore [`0xfaa32ecf…`](https://atlantic.pharosscan.xyz/tx/0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd)); restore verified —
frozen false, sender frozen false, allowlist off, selector cap
cleared, budgets 0/0, locked exactly 204.997850804 PROS. Full
record: `../evidence/native-decline-broadcasts/RESULT.md` +
`results.json`.

**Attempts, separate lines:** extended sponsored sequences
**38 attempts / 36 landed** (2026-12-15 historical: M 18/18, F 18
landed of 20); decline broadcasts **8/8 landed + 6 config**
(2026-12-16). The two lines are not merged.

**Why 205 PROS locked — locked is not spent.** 205 PROS was the
organizer's chosen lock amount after source/bytecode review, not a
GasPass funding requirement and not capital GasPass raised or
consumed. The proofs spent **0.002149196 PROS** in fees
cumulatively (0.00065% of the lock); **204.997850804 PROS**
(99.99935%, wei-exact) stayed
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
reserve on revert, charges the sender nothing, and — across the
2026-12-15 extension — consumes partial budgets, honours the exact
300,000 gas bound and an enabled allowlist, recovers from a global
freeze, and fails closed at exactly-zero budget.
**Does not prove:** decline behaviour beyond the 8 broadcast
decision codes (Decisions 9/6/8/3/2/1/4/7 landed 2026-12-16,
status 0, sender paid, locked delta 0),
independent-operator settle (operator = wallet A),
behaviour at other gas prices/targets/budgets beyond those
exercised, public-bundler availability, or production readiness
(single-operator owner key, no external audit —
[`LIMITATIONS.md`](LIMITATIONS.md)).

## Boundary density — what 21 transactions do and do not cover

Stated plainly, because a judge comparing entries will count: the
live native proof in §3 is **21 sponsored transactions**
(`run(0)` boundary + `run(1)` control on 2026-12-13, then 6 M-sequence
+ 5 F-sequence more on 2026-12-15 and 8 round-3 more on 2026-12-16), and the ChallengeSponsor proof in §1 is 2
broadcast transactions. GasPass does not claim that 21 transactions
equal a longer multi-step live sequence: a competitor's reported
15-step native sequence — later claimed as a 46-step campaign
(own tracking, competitor claims not rerun by us) — may exercise
more distinct live state transitions than 21 sponsored
transactions plus 8 decline broadcasts (all 8 decision codes),
and on that axis
GasPass's native live run is still short. That is a real
limitation of the native evidence, recorded here rather than
argued away.

What the 21 transactions are wrapped in is verification density —
independent checks around the same boundary, each re-runnable by a
judge in minutes, none requiring trust in this page:

| Layer | Count | How a judge re-checks it |
|---|---:|---|
| Live native sponsored proof (§3) | 13 tx (2 + 6 + 5) | Explorer links above; sender delta 0 on all 21, locked delta = −fee exactly |
| Live native decline broadcasts (§3) | 6 tx (Decisions 9/6/8/3/2/1/4/7) | Explorer links above; type `0x53`, status 0, sender paid 0.000357495 PROS total, locked delta 0 on all 6; all 8 decisions broadcast; decline 6/6 + 6 config, separate from extended 38/36 |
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
  value inconsistent with 204.997850804 PROS minus any later disclosed
  sponsored fees), or any §3 sponsored tx showing sender delta ≠ 0.
- Any surface in this repo claiming a public bundler, an external
  audit, or a screen-reader session: none of those exist
  ([`LIMITATIONS.md`](LIMITATIONS.md)).
