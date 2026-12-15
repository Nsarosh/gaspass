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
evening (boundary/control below), extended 2026-12-15 in two sequences (M: 6 more sponsored; F: 5 more sponsored) to 13 sponsored cumulative, sender delta 0 on all 13, cumulative fees 0.001333252 PROS, locked 204.998666748 PROS, budgets 0/0 fail-closed; evidence/native-proof-extended/ for the M sequence, F hashes in the key-evidence block below). Conditions: final proof-pack form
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
Native Pharos gas sponsorship with policy caps and wei-exact settlement: 205 PROS locked, 13 sponsored transactions, sender paid 0 wei on every one.
```

Short description:

```
GasPass is gas-sponsorship policy infrastructure for the Pharos Atlantic
testnet (chain ID 688689). For the native sponsored-transaction path it
provides GasPassNativeSponsor
(0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3), an ISponsor.willPay
(PaymentContext) policy contract with per-sender caps, target/selector
allowlist (deny by default), replay protection, freeze, and
reserve-kept-on-revert settlement matching the observed native
semantics, deployed 2026-12-12 with SponsorRegistry cap 10 gwei and
source verified, organizer-funded with 205 PROS locked 2026-12-13
(lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8,
block 34,574,573) and live native proof executed: boundary run(0)
tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992
status 0, control run(1) tx
0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af
status 1 (Dec-13), then 11 more sponsored 2026-12-15 (M sequence 6 + F sequence 5) — 13 sponsored cumulative, sender balance delta 0 on all 13, cumulative fees 0.001333252 PROS, locked balance 204.998666748 PROS after proof
fees (wei-exact), budgets 0/0 (fail-closed). [FILL-TIME FACT — re-verify on-chain at
submission: "Locked balance at submission: <amount> PROS at block
<height>."] Policy behaviour is also proven against the challenge
ChallengeSponsor boundaries (exact-edge approve Decision 0, +1-wei
reject Decision 9, gasLimit 300,001 reject Decision 8, zero-quota
reject Decision 9; kata-format evidence pack in repo) and by a deployed
parity policy ledger (0x044636D5c9C8c1d8061FACBBa4722183f3242DfA).
The same policy engine also runs as an ERC-4337 paymaster system
(EntryPoint v0.7.0) with per-policy caps, 15-dimension quotas,
reservations and a self-defending controller: six live UserOps
(op1-op6), I1 wei-exact settlement on the successes, op6 via a
self-hosted bundler with sender spent 0. A TypeScript SDK (npm
gaspass-sdk v0.1.31) provides offline policy simulation, quota
explainability, a preflight-guard CLI (npx gaspass-sdk) and wei-exact
receipt reconciliation; ./judge-repro.sh reproduces the core claims
from a fresh clone in one command.
```

Repository / demo / hosted:

```
https://github.com/Nsarosh/gaspass
Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (2:51, 7,912,987 bytes, English voiceover + captions; current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control (recording-time: v13 predates the Dec-15 extensions to 13 sponsored), Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL; superseded v9 states recording-time counts SDK 856/856, app 1,744/1,744 and predates native funding — history)
Hosted demo (read-only, live Atlantic reads): https://nsarosh.github.io/gaspass/ — judge path: 1 Overview https://nsarosh.github.io/gaspass/#/overview -> 2 Proof & Verification / Verify-All https://nsarosh.github.io/gaspass/#/proof (17 PASS / 0 FAIL / 1 N/A Op1) -> 3 Developer Hub https://nsarosh.github.io/gaspass/#/developer
npm: npm install gaspass-sdk (v0.1.31); preflight CLI: npx gaspass-sdk
Chain: Pharos Atlantic testnet, chain ID 688689
Native sponsor: 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 (cap 10 gwei; 205 PROS locked 2026-12-13, 13 sponsored cumulative, locked 204.998666748 PROS after proof, budgets 0/0; re-verify at fill time)
Submitted commit: [OWNER: record exact HEAD at submission time]
```

Key evidence (tx hashes):

```
Native sponsor lock (organizer, 205 PROS, cap 10 gwei): tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8 block 34,574,573 (https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8); budget grant tx 0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740; boundary run(0) tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 status 0 gasUsed 113693 sender delta 0; control run(1) tx 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af status 1 gasUsed 113726 sender delta 0; then 6 more sponsored 2026-12-15 (S1 0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa, S2 revert 0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0, S3 gas-edge 0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36, S5 allowlist 0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953, S8 freeze-recovery 0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548, M6 final 0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9; 18/18 M-sequence PASS, declines preview-only); then 5 more sponsored in the F sequence 2026-12-15 (F-S4 registry-cap exact edge (maxFee 10 gwei = cap) 0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744, F-S6 selector-cap exact edge 0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596, F-S7 per-tx reserve-cap exact edge 0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5, F-S9 per-sender freeze isolation (A succeeds while B frozen) 0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd, F-S10 freeze recovery (B budget to exactly 0) 0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765). F sequence (2026-12-15, later same day): 20 broadcast attempts, 18 landed (13 owner config + 5 sponsored); decline cases preview-only, not broadcast. Disclosed: two FC10 unfreeze attempts were rejected before landing (TX_OVER_SIZE, not on-chain, no nonce consumed) before the corrected FC10 landed; and the runner crashed in post-verify after FC3 had already landed (snapshot omitted selectorCapRunWei, since fixed) — FC3's verdict was recovered read-only from its receipt + post-state and the step was not retried. F sponsored fees 0.000499741 PROS; F owner config cost 0.000545279 PROS (paid by the owner, not from the lock); end state config restored, operator off, budgets 0/0 fail-closed. — 13 sponsored cumulative, sender delta 0 on all 13, cumulative fees 0.001333252 PROS (0.000227419 Dec-13 + 0.000606092 M + 0.000499741 F), locked now 204.998666748 PROS wei-exact, budgets 0/0 fail-closed
ChallengeSponsor boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
ChallengeSponsor control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
Zero-spend checks: reserve == remaining quota approves (Decision 0); +1 wei rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero quota rejects (Decision 9)
Verification density, honestly (boundary density): live native proof is exactly 13 sponsored transactions (Dec-13 run(0)/run(1) + 6 Dec-15 M-sequence + 5 Dec-15 F-sequence above; M 18/18 landed, F 18 landed of 20 attempts with the two rejected FC10 attempts and the FC3 post-verify runner crash disclosed above; declines preview-only in both sequences) — not presented as more than it is; a longer multi-step live run would exercise still more distinct live transitions and that remaining gap is conceded. Verification density around them, judge-re-runnable: 4 zero-spend edges, 6-case kata pack, Judge Verify-All 18 checks 17 PASS / 0 FAIL / 1 N/A (Op1) at https://nsarosh.github.io/gaspass/#/proof with +1 gwei tamper flipping exactly 3 checks to FAIL, claims 99/99, ./judge-repro.sh 7/7. ERC-4337 op2-op6 not counted as native density. Detail: docs/BOUNDARY_PROOF.md
op4/op5 real target calls, I1 wei-exact: tx 0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168 / 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1
op6 self-hosted bundler (2026-12-13): bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, sender spent 0; no public Atlantic bundler
Counts: Foundry 1,954/0/0, SDK 939/939, app 2,050/2,050, detector 420/420, intelligence 59/59, monitor 72/72. Verify: ./judge-repro.sh (Node >= 20.19); one-page map docs/EVIDENCE_MAP.md; limits docs/LIMITATIONS.md
```

Limitations (short):

```
Disclosed: willPay ABI provenance is repo research plus the evidenced
PaymentContext tuple, not a primary Pharos source in the repo
(docs/NATIVE_WILLPAY_ADAPTER.md). Native budgets are 0/0
(fail-closed) after the proof (13 sponsored, locked 204.998666748 PROS); single-operator owner key; vault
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

This amendment supersedes every earlier "8 sponsored / 204.999166489 PROS" figure in this file's history: the F sequence added 5 sponsored transactions (F-S4 registry-cap exact edge (maxFee 10 gwei = cap) 0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744, F-S6 selector-cap exact edge 0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596, F-S7 per-tx reserve-cap exact edge 0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5, F-S9 per-sender freeze isolation (A succeeds while B frozen) 0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd, F-S10 freeze recovery (B budget to exactly 0) 0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765), taking the cumulative total to **13 sponsored, sender delta 0 wei on all 13, cumulative fees 0.001333252 PROS, locked 204.998666748 PROS wei-exact, budgets 0/0 fail-closed**. F sequence (2026-12-15, later same day): 20 broadcast attempts, 18 landed (13 owner config + 5 sponsored); decline cases preview-only, not broadcast. Disclosed: two FC10 unfreeze attempts were rejected before landing (TX_OVER_SIZE, not on-chain, no nonce consumed) before the corrected FC10 landed; and the runner crashed in post-verify after FC3 had already landed (snapshot omitted selectorCapRunWei, since fixed) — FC3's verdict was recovered read-only from its receipt + post-state and the step was not retried. F sponsored fees 0.000499741 PROS; F owner config cost 0.000545279 PROS (paid by the owner, not from the lock); end state config restored, operator off, budgets 0/0 fail-closed. The paste blocks above already carry the amended figures; paste them, not any earlier copy.
