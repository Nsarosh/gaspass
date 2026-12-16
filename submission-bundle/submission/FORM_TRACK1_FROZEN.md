# GasPass — Form Variant, Track 1 (**PRIMARY**, funded 2026-12-13, NOT submitted)

Track: **Custom willPay Policy Contract**. **Primary variant** —
the funding gate below **passed on-chain 2026-12-13**. At fill time,
paste these blocks unchanged except owner placeholders, the
submitted-commit line, and the locked-balance fact line, which must
be re-verified on-chain at fill time (record block + balance in the
runbook log). Full-length source: `FINAL_FORM_DRAFT.md`. Owner final
go + live-form screenshot remain hard gates. Nothing here has been
submitted or emailed. **This file is the only paste source for the
form; the track block below must paste as
`Custom willPay Policy Contract` — if the live form shows anything
else selected, stop and fix it before the screenshot.** Freeze +
pre-submit checklist: `FEATURE_FREEZE_CHECKLIST.md`.

## Gate — PASSED 2026-12-13

Organizer Code Cao confirmed sponsor source/bytecode review passed (funding review, not an external audit)
and **205 PROS locked** in SponsorRegistry for
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (cap 10 gwei, lock tx
[`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573). Live native proof executed the same
evening (boundary/control below), extended 2026-12-15 in two sequences (M: 6 more sponsored; F: 5 more sponsored) and 2026-12-16 round-3 (8 more sponsored) to 21 sponsored cumulative, sender delta 0 on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS, budgets 0/0 fail-closed; evidence/native-proof-extended/ for the M sequence, evidence/native-proof-extended-f/ for the F sequence, evidence/native-decline-broadcasts/ + evidence/native-round3/ for the 2026-12-16 decline broadcasts; hashes in the key-evidence block below). Conditions: final proof-pack form
submitted before **Dec 19 23:59 UTC+8 (21:59 Dhaka)**; vault active
until judging ends; remaining PROS then return to Event Treasury
`0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`. `FORM_TRACK2_FROZEN.md` is superseded-but-kept.

## Paste blocks

Project name:

```
GasPass
```

Track:

```
Custom willPay Policy Contract
```

Tagline:

```
Native Pharos gas sponsorship with policy caps and wei-exact settlement: 205 PROS locked, 21 sponsored transactions, sender paid 0 wei on every one.
```

Short description (native-first; re-verify the locked balance
on-chain at fill time and record amount + block in the runbook
log — that fill-time fact line is not part of the paste block):

```
GasPass is native-first gas-sponsorship policy infrastructure for
Pharos Atlantic (chain ID 688689), entered as a Custom willPay Policy
Contract: GasPassNativeSponsor enforces per-sender caps,
deny-by-default target/selector allowlists, replay protection and
freeze on native sponsored transactions (type 0x53), with
reserve-kept-on-revert quota settlement and locked funds paying only
the actual fee. The organizer locked 205 PROS for it, and the live
proof is 21 sponsored transactions (2 + 6 + 5 + 8 round-3) with
sender delta 0 wei on every one plus 8 decline broadcasts covering
all 8 decision codes on-chain, leaving 204.997850804 PROS locked
wei-exact and budgets 0/0 fail-closed. The same policy layer ships
as an ERC-4337 paymaster system with a TypeScript SDK + CLI on npm
(gaspass-sdk v0.1.35: audit, doctor and preflight commands) for
offline policy simulation and wei-exact receipt reconciliation,
reproducible from the public repo with Verify-All 17 PASS / 0 FAIL /
1 N/A, ./judge-repro.sh 7/7 and claims 99/99.
```

Repository / demo / hosted:

```
https://github.com/Nsarosh/gaspass
Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (2:51, 7,912,987 bytes, English voiceover + captions; current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control (recording-time: v13 predates the Dec-15 extensions to 13 sponsored and the Dec-16 round-3 extension to 21 sponsored), Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL; superseded v9 states recording-time counts SDK 856/856, app 1,744/1,744 and predates native funding — history)
Hosted demo (read-only, live Atlantic reads): https://nsarosh.github.io/gaspass/ — judge path: 1 Overview https://nsarosh.github.io/gaspass/#/overview -> 2 Proof & Verification / Verify-All https://nsarosh.github.io/gaspass/#/proof (17 PASS / 0 FAIL / 1 N/A Op1) -> 3 Developer Hub https://nsarosh.github.io/gaspass/#/developer
npm: npm install gaspass-sdk (v0.1.35); preflight CLI: npx gaspass-sdk
Chain: Pharos Atlantic testnet, chain ID 688689
Native sponsor: 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 (cap 10 gwei; 205 PROS locked 2026-12-13, 21 sponsored cumulative, locked 204.997850804 PROS after proof, budgets 0/0; re-verify at fill time)
Submitted commit: [OWNER: record exact HEAD at submission time]
```

Key evidence (tx hashes):

```
Native sponsor lock (organizer, 205 PROS, cap 10 gwei): tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8 block 34,574,573 (https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8); budget grant tx 0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740; boundary run(0) tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 status 0 gasUsed 113693 sender delta 0; control run(1) tx 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af status 1 gasUsed 113726 sender delta 0; then 6 more sponsored 2026-12-15 (S1 0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa, S2 revert 0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0, S3 gas-edge 0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36, S5 allowlist 0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953, S8 freeze-recovery 0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548, M6 final 0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9; 18/18 M-sequence PASS, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)); then 5 more sponsored in the F sequence 2026-12-15 (F-S4 registry-cap exact edge (maxFee 10 gwei = cap) 0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744, F-S6 selector-cap exact edge 0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596, F-S7 per-tx reserve-cap exact edge 0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5, F-S9 per-sender freeze isolation (A succeeds while B frozen) 0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd, F-S10 freeze recovery (B budget to exactly 0) 0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765). then 8 more sponsored in round-3 2026-12-16 (S14 run(0) revert 0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6, S15 gas-300k max 0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0, S17 tight gas 0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4, S18 tip 0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771, S19 allowlist-on allowed target 0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29, S20 selector-cap exact edge 0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b, S17 repeat after service-restart resume 0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd, S18 repeat after service-restart resume 0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65; 2 further sponsored attempts rejected before inclusion, node TX_OVER_SIZE, not landed/not retried; evidence/native-round3/RESULT.md). F sequence (2026-12-15, later same day): 20 broadcast attempts, 18 landed (13 owner config + 5 sponsored); 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0). Disclosed: two FC10 unfreeze attempts were rejected before landing (TX_OVER_SIZE, not on-chain, no nonce consumed) before the corrected FC10 landed; and the runner crashed in post-verify after FC3 had already landed (snapshot omitted selectorCapRunWei, since fixed) — FC3's verdict was recovered read-only from its receipt + post-state and the step was not retried. F sponsored fees 0.000499741 PROS; F owner config cost 0.000545279 PROS (paid by the owner, not from the lock); end state config restored, operator off, budgets 0/0 fail-closed. — 21 sponsored cumulative, sender delta 0 on all 21, cumulative fees 0.002149196 PROS (0.000227419 Dec-13 + 0.000606092 M + 0.000499741 F + 0.000815944 round-3), locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed
Decline broadcasts 2026-12-16 (8/8 landed, type 0x53, status 0, sender paid, locked delta 0 on all eight, total 0.000357495 PROS, locked unchanged 204.997850804 PROS, budgets 0/0; not sponsored; sponsored total is 21 with round-3): Decision 9 InsufficientBudget 0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091 status 0 gasUsed 49145 sender paid 0.000049145 PROS locked delta 0; Decision 6 InvalidRequest 0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0 status 0 gasUsed 38210 sender paid 0.000038210 PROS locked delta 0; Decision 8 GasLimitTooHigh 0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a status 0 gasUsed 40952 sender paid 0.000040952 PROS locked delta 0; Decision 3 SelectorCapExceeded 0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701 status 0 gasUsed 49124 sender paid 0.000049124 PROS locked delta 0; Decision 2 TargetNotAllowed 0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d status 0 gasUsed 46560 sender paid 0.000046560 PROS locked delta 0; Decision 1 Frozen 0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5 status 0 gasUsed 40741 sender paid 0.000040741 PROS locked delta 0; Decision 4 PerTxCapExceeded 0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0 status 0 gasUsed 49130 sender paid 0.000049130 PROS locked delta 0; Decision 7 NonceAlreadyConsumed 0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763 status 0 gasUsed 43633 sender paid 0.000043633 PROS locked delta 0 (D7 consumption pre-recorded via a direct willPay call for the next nonce, parallel-submission/replay model disclosed in evidence/native-round3/RESULT.md). Config set/restore for the decline batch (6 owner type-2, total 0.000228423000228423 PROS owner-paid for these 6, restore verified frozen false/allowlist off/selector cap cleared; round-3 added a further 10 config broadcasts, hashes not recorded in evidence, config cost 0.000453362 PROS owner-paid per evidence/native-round3/RESULT.md): D3-set setSelectorCap 0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1; D3-restore clearSelectorCap 0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076; D2-set setTargetAllowlistEnabled 0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0; D2-restore setTargetAllowlistEnabled 0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124; D1-set setSenderFrozen 0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e; D1-restore setSenderFrozen 0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd. Evidence evidence/native-decline-broadcasts/RESULT.md + results.json (Decisions 9/6/8/3/2/1) and evidence/native-round3/RESULT.md (Decisions 4/7). Attempts accounting: extended sponsored sequences 38 attempts / 36 landed (M 18/18 + F 18 of 20, historical) — separate line from decline 8/8 landed + 6 config for the decline batch (round-3 added a further 10 config broadcasts, hashes not recorded in evidence).
ChallengeSponsor boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
ChallengeSponsor control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
Zero-spend checks: reserve == remaining quota approves (Decision 0); +1 wei rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero quota rejects (Decision 9)
Verification density, honestly (boundary density): live native proof is exactly 21 sponsored transactions (Dec-13 run(0)/run(1) + 6 Dec-15 M-sequence + 5 Dec-15 F-sequence + 8 Dec-16 round-3 above; M 18/18 landed, F 18 landed of 20 attempts with the two rejected FC10 attempts and the FC3 post-verify runner crash disclosed above; extended total 38 attempts / 36 landed historical; separately decline 8/8 landed + 6 config for the decline batch 2026-12-16 (round-3 added a further 10 config broadcasts, hashes not recorded in evidence) (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0; declines not in the 21)) — not presented as more than it is; a longer multi-step live run would exercise still more distinct live transitions and that remaining gap is conceded. Verification density around them, judge-re-runnable: 4 zero-spend edges, 6-case kata pack, Judge Verify-All 18 checks 17 PASS / 0 FAIL / 1 N/A (Op1) at https://nsarosh.github.io/gaspass/#/proof with +1 gwei tamper flipping exactly 3 checks to FAIL, claims 99/99, ./judge-repro.sh 7/7. ERC-4337 op2-op6 not counted as native density. Detail: docs/BOUNDARY_PROOF.md
op4/op5 real target calls, I1 wei-exact: tx 0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168 / 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1
op6 self-hosted bundler (2026-12-13): bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, sender spent 0; no public Atlantic bundler
Counts: Foundry 1,954/0/0, SDK 1,077/1,077 in repo (published npm gaspass-sdk@0.1.35 suite 1,030/1,030, +47 repo-only regression tests not yet published), app 1,911/1,911, detector 404/404, monitor 76/76. Verify: ./judge-repro.sh (Node >= 20.19); one-page map docs/EVIDENCE_MAP.md; limits docs/LIMITATIONS.md
```

Limitations (short):

```
Disclosed: willPay ABI provenance is repo research plus the evidenced
PaymentContext tuple, not a primary Pharos source in the repo
(docs/NATIVE_WILLPAY_ADAPTER.md). Native budgets are 0/0
(fail-closed) after the proof (21 sponsored, locked 204.997850804 PROS); single-operator owner key; vault
remainder returns to Event Treasury 0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B after judging.
No public ERC-4337 bundler for
Atlantic. R-23 closed only on the latched closure unit, residual on
legacy units with streams OFF. QuotaEngine maximal configuration
live only on the quota unit
0x73570EC757E9d7a717E1f5B485874C8146299D2A, advisory-only on legacy
units. In-repo audits are agent/model audits, not an independent
external audit; no production-ready claim. Full list:
docs/LIMITATIONS.md.
```

Owner placeholders: team/name, contact email, GitHub profile,
Discord, Telegram, registration status — fill at submission, never
guess. Never fill any field asking for a private key/seed/password.

## Amendment — F sequence (2026-12-15)

This amendment supersedes every earlier "8 sponsored / 204.999166489 PROS" figure in this file's history: the F sequence added 5 sponsored transactions (F-S4 registry-cap exact edge (maxFee 10 gwei = cap) 0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744, F-S6 selector-cap exact edge 0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596, F-S7 per-tx reserve-cap exact edge 0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5, F-S9 per-sender freeze isolation (A succeeds while B frozen) 0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd, F-S10 freeze recovery (B budget to exactly 0) 0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765), taking the cumulative total then to 13 sponsored (2 + 6 M + 5 F); the 2026-12-16 round-3 amendment below then took it to **21 sponsored (2 + 6 M + 5 F + 8 round-3), sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked 204.997850804 PROS wei-exact, budgets 0/0 fail-closed**. F sequence (2026-12-15, later same day): 20 broadcast attempts, 18 landed (13 owner config + 5 sponsored); decline cases were preview-only in that Dec-15 F sequence (superseded for all Decisions 9/6/8/3/2/1/4/7 by the 2026-12-16 decline broadcasts below). Disclosed: two FC10 unfreeze attempts were rejected before landing (TX_OVER_SIZE, not on-chain, no nonce consumed) before the corrected FC10 landed; and the runner crashed in post-verify after FC3 had already landed (snapshot omitted selectorCapRunWei, since fixed) — FC3's verdict was recovered read-only from its receipt + post-state and the step was not retried. F sponsored fees 0.000499741 PROS; F owner config cost 0.000545279 PROS (paid by the owner, not from the lock); end state config restored, operator off, budgets 0/0 fail-closed. The paste blocks above already carry the amended figures; paste them, not any earlier copy.

## Amendment — decline broadcasts (2026-12-16)

Eight decline broadcasts landed 2026-12-16 (Decisions
9/6/8/3/2/1/4/7 — all 8 decision codes on-chain, type `0x53`,
status 0, sender paid 0.000357495 PROS total, locked delta 0 on all
eight, locked unchanged 204.997850804 PROS, budgets 0/0
fail-closed), plus 6 owner config set/restore broadcasts for
the decline batch (round-3 added a further 10 config
broadcasts, hashes not recorded in evidence;
0.000228423000228423 PROS owner-paid for the 6, restore verified frozen
false / allowlist off / selector cap cleared). Declines are not
sponsored transactions: the sponsored total is **21** with the
round-3 extension, and the extended sequences' **38 attempts / 36
landed** historical line is separate from decline **8/8 landed +
6 config** (decline batch only; round-3 config is a further
10 broadcasts, hashes not recorded). No decision code is preview-only. Hashes are in the
key-evidence paste block above; full record
`evidence/native-decline-broadcasts/RESULT.md` (Decisions
9/6/8/3/2/1) and `evidence/native-round3/RESULT.md` (Decisions 4/7,
D7 consumption pre-recorded via a direct willPay call, disclosed
there).
Paste the blocks above, not any earlier copy.
