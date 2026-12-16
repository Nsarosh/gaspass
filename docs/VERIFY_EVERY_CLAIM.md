# Verify every claim — one page, every hash and address

For a manual reviewer with no prior context. Every transaction hash,
policy ID, UserOp hash, codehash and contract address that appears in the
judge-facing docs (`README.md`, `SUBMISSION_*.md`,
`FINAL_SUBMISSION_SUMMARY.md`, `EVIDENCE_PACK_INDEX.md`,
`docs/QUICKSTART.md`, `docs/EVALUATOR_CHECKLIST.md`, `docs/FAQ.md`,
`docs/LIMITATIONS.md`, `docs/CI.md`, `sdk/README.md`,
`docs/submission/FINAL_FORM_DRAFT.md`, `docs/submission/README.md`,
`docs/submission/FORM_TRACK1_FROZEN.md`,
`docs/submission/FORM_TRACK2_FROZEN.md`, `docs/EVIDENCE_MAP.md`,
`SECURITY.md`, `docs/REVIEWER_MANUAL.md`) is listed below with what it is
and the in-repo evidence file that records it. This completeness is not
asserted by hand: `node scripts/verify-claims.mjs` fails if any
judge-facing hash/address is missing from this page or from the evidence
corpus (`evidence/`, `deployments/`, `app/src/data/`,
`docs/archive/SECURITY_REPORT.md`, `TEST_EVIDENCE.md`).

**Kind matters:** only rows marked `tx` are transactions. `policyId`,
`userOpHash` and `codehash` rows are 32-byte identifiers that will *not*
resolve as explorer transactions — do not paste them into a tx search.

## One command (offline)

```bash
git clone https://github.com/Nsarosh/gaspass && cd gaspass
node scripts/verify-claims.mjs          # wei identities + coverage below
node scripts/verify-claims.mjs --list   # same, plus this table printed
./judge-repro.sh                        # full judge reproduction
```

## Check a transaction yourself (read-only)

Explorer: `https://atlantic.pharosscan.xyz/tx/<hash>` (linked per row), or
any Atlantic RPC (chain 688689; the dashboard uses
`https://atlantic.dplabs-internal.com`):

```bash
curl -s https://atlantic.dplabs-internal.com -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_getTransactionReceipt","params":["<tx-hash>"]}'
# Compare: status, blockNumber, gasUsed, logs (QuotaReserved /
# UserOperationEvent / SpendSettled) against the evidence file in the row.
```

Historical-evidence honesty: receipts prove what happened at those
blocks. They do not prove current balances, RPC health, or that a unit is
still funded/live today. Native type-`0x53` sponsorship through GasPass's own sponsor **is**
claimed and proven (205 PROS locked 2026-12-13, lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8);
boundary [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0; control [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1; sender delta 0
both; extended 2026-12-15 by 6 M-sequence + 5 F-sequence sponsored txs — 13 total,
then +8 round-3 on 2026-12-16 to 21 total, sender delta 0 on all 21, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7), settle operator
= wallet A accounting-only; cumulative fees 0.002149196 PROS,
locked 204.997850804 PROS wei-exact; budgets 0/0 fail-closed,
config restored).
No public Atlantic bundler exists; op6 used a
self-hosted loopback bundler. Limits: `docs/LIMITATIONS.md`.

## Live demo deep links (read-only, no wallet)

- Overview (live Atlantic reads; UNKNOWN on RPC failure, never fake):
  https://nsarosh.github.io/gaspass/
- Proof & Verification: https://nsarosh.github.io/gaspass/#/proof
- Proof, UserOps tab: https://nsarosh.github.io/gaspass/#/proof?tab=userops
- Transaction lookup by hash: https://nsarosh.github.io/gaspass/#/transactions
- Demo video v13 (2:51; predates the 21-tx native proof and the 2026-12-16 decline broadcasts, 171 s, 7,912,987 bytes, English voiceover +
  captions; current demo — royal blue + white UI, 205 PROS locked,
  sender delta 0 wei on boundary/control, Judge Verify-All
  17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly
  3 checks to FAIL):
  https://github.com/Nsarosh/gaspass/releases/tag/demo-v13
- SDK on npm: https://www.npmjs.com/package/gaspass-sdk
- Repo: https://github.com/Nsarosh/gaspass

Sample data in the dashboard appears only via the Settings toggle and is
labelled DEMO; LIVE labels appear only where a value was actually read.

## Hashes (transactions and 32-byte identifiers)

| Kind | Hash | What it is | Evidence in repo |
|---|---|---|---|
| tx | [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8) | Native sponsor lock: 205 PROS organizer-funded, cap 10 gwei (block 34,574,573) | `evidence/claims.json`, `evidence/native-funding-live/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740) | Native proof budget grant, owner config (block 34,575,484, status 1) | `deployments/native-sponsor.json` |
| tx | [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) | Native boundary run(0) via GasPassNativeSponsor (block 34,575,495, status 0, gasUsed 113,693, sender delta 0) | `evidence/claims.json`, `evidence/native-funding-live/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) | Native control run(1) via GasPassNativeSponsor (block 34,575,506, status 1, gasUsed 113,726, sender delta 0) | `evidence/claims.json`, `evidence/native-funding-live/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x5b09e955c9153ed896351c05645b840a625c3215d82dca4146d84e239c7a4c74`](https://atlantic.pharosscan.xyz/tx/0x5b09e955c9153ed896351c05645b840a625c3215d82dca4146d84e239c7a4c74) | M-sequence config: operator = A (weak settle role separation, disclosed) (block 34,682,751, status 1, gasUsed 47,880) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x4ae9b9c6d178e6d9d30d7c7c8386d40830edbd94b48272ed30ff72b4f01ecc9a`](https://atlantic.pharosscan.xyz/tx/0x4ae9b9c6d178e6d9d30d7c7c8386d40830edbd94b48272ed30ff72b4f01ecc9a) | M-sequence config: grant A 0.00075 + B 0.00060 PROS budgets (ledger only) (block 34,682,772, status 1, gasUsed 85,057) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa`](https://atlantic.pharosscan.xyz/tx/0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa) | M-sequence sponsored: partial consumption, A budget 0.00075 → 0.00060 (block 34,682,791, status 1, gasUsed 101,426, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0`](https://atlantic.pharosscan.xyz/tx/0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0) | M-sequence sponsored: approved-then-revert, 2 gwei maxFee, reserve kept (block 34,682,823, status 0, gasUsed 101,393, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36`](https://atlantic.pharosscan.xyz/tx/0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36) | M-sequence sponsored: exact 300,000 gas bound (block 34,682,850, status 1, gasUsed 101,426, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x37668b6f7d4f7989f8ec64bbd684a0d0b6462fe4945f2cf46a0db35e4634eebe`](https://atlantic.pharosscan.xyz/tx/0x37668b6f7d4f7989f8ec64bbd684a0d0b6462fe4945f2cf46a0db35e4634eebe) | M-sequence config: allowlist on (preview Decision 2, not broadcast) (block 34,682,882, status 1, gasUsed 27,838) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x586adadae0b0fe68bdfa08c4116d26c11e815cfbc41550c70fdb057fab242451`](https://atlantic.pharosscan.xyz/tx/0x586adadae0b0fe68bdfa08c4116d26c11e815cfbc41550c70fdb057fab242451) | M-sequence config: allow ReferenceApp (preview Decision 0) (block 34,682,898, status 1, gasUsed 47,880) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953`](https://atlantic.pharosscan.xyz/tx/0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953) | M-sequence sponsored: allowlist-on success (block 34,682,925, status 1, gasUsed 103,795, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x5cdae467027d84dad8a2f73d5c7bdd8d9fbc3659ec2d2b6419addc8c5ef78858`](https://atlantic.pharosscan.xyz/tx/0x5cdae467027d84dad8a2f73d5c7bdd8d9fbc3659ec2d2b6419addc8c5ef78858) | M-sequence config: allowlist off (block 34,682,949, status 1, gasUsed 27,826) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xe355032155e18a36c1a5b252feb101697daab4292e7fbed76501682a7ad116dc`](https://atlantic.pharosscan.xyz/tx/0xe355032155e18a36c1a5b252feb101697daab4292e7fbed76501682a7ad116dc) | M-sequence config: clear target allowlist entry (block 34,682,973, status 1, gasUsed 25,968) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x96bc2fe3ef94e46737b8ba3d91a8e04383f1d0a39c59c33f0d090413657f8aeb`](https://atlantic.pharosscan.xyz/tx/0x96bc2fe3ef94e46737b8ba3d91a8e04383f1d0a39c59c33f0d090413657f8aeb) | M-sequence config: global freeze (preview Decision 1, not broadcast) (block 34,682,991, status 1, gasUsed 28,352) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xdedd328048dfa83e388f5cf5d9861f927945a6f17e4b607d08c48dd0064db725`](https://atlantic.pharosscan.xyz/tx/0xdedd328048dfa83e388f5cf5d9861f927945a6f17e4b607d08c48dd0064db725) | M-sequence config: unfreeze (block 34,683,013, status 1, gasUsed 28,470) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548`](https://atlantic.pharosscan.xyz/tx/0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548) | M-sequence sponsored: freeze-recovery success (block 34,683,038, status 1, gasUsed 101,426, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9`](https://atlantic.pharosscan.xyz/tx/0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9) | M-sequence sponsored: final, B budget exactly 0 (block 34,683,055, status 1, gasUsed 96,626, sender delta 0) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xfc1cb8b80a351174a5cb99d1724498ee201c1f64ae3866fb23e0b1dc9d9e0b30`](https://atlantic.pharosscan.xyz/tx/0xfc1cb8b80a351174a5cb99d1724498ee201c1f64ae3866fb23e0b1dc9d9e0b30) | M-sequence config: revoke A leftover budget (preview Decision 9) (block 34,683,088, status 1, gasUsed 25,752) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xb361acf49a6463ca4be2d188ba69aef897fe5ea01a651d89a143484ad2f20346`](https://atlantic.pharosscan.xyz/tx/0xb361acf49a6463ca4be2d188ba69aef897fe5ea01a651d89a143484ad2f20346) | M-sequence config: settle 2026-12-13 boundary consumption (accounting-only) (block 34,683,110, status 1, gasUsed 56,640) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xe7f3c88e7c5f2ce747fcbab57df3ddd882e3ed8f131933ecd4cd65552a094024`](https://atlantic.pharosscan.xyz/tx/0xe7f3c88e7c5f2ce747fcbab57df3ddd882e3ed8f131933ecd4cd65552a094024) | M-sequence config: settle 2026-12-13 control consumption (accounting-only) (block 34,683,138, status 1, gasUsed 56,665) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x8a1908e003831356c81134bba51b8830e72fa0cfdde1b840e0dedd766ec98069`](https://atlantic.pharosscan.xyz/tx/0x8a1908e003831356c81134bba51b8830e72fa0cfdde1b840e0dedd766ec98069) | M-sequence config: operator off, config restored, budgets 0/0 (block 34,683,155, status 1, gasUsed 25,968) | `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744`](https://atlantic.pharosscan.xyz/tx/0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744) | F-sequence sponsored S4: registry-cap exact edge, maxFee 10 gwei = cap (block 34,687,990, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-proof-extended-f/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596`](https://atlantic.pharosscan.xyz/tx/0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596) | F-sequence sponsored S6: selector-cap exact edge (block 34,688,102, status 1, gasUsed 103,626, sender delta 0) | `evidence/native-proof-extended-f/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5`](https://atlantic.pharosscan.xyz/tx/0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5) | F-sequence sponsored S7: per-tx reserve-cap exact edge (block 34,688,208, status 1, gasUsed 101,437, sender delta 0) | `evidence/native-proof-extended-f/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd`](https://atlantic.pharosscan.xyz/tx/0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd) | F-sequence sponsored S9: per-sender freeze isolation, A succeeds while B frozen, A budget to 0 (block 34,688,288, status 1, gasUsed 96,626, sender delta 0) | `evidence/native-proof-extended-f/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765`](https://atlantic.pharosscan.xyz/tx/0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765) | F-sequence sponsored S10: freeze recovery, B budget to exactly 0, fail-closed (block 34,688,430, status 1, gasUsed 96,626, sender delta 0) | `evidence/native-proof-extended-f/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6`](https://atlantic.pharosscan.xyz/tx/0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6) | Round-3 sponsored S14: run(0) revert (2026-12-16, status 0, gasUsed 101,393, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0`](https://atlantic.pharosscan.xyz/tx/0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0) | Round-3 sponsored S15: gas-300k max (2026-12-16, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4`](https://atlantic.pharosscan.xyz/tx/0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4) | Round-3 sponsored S17: tight gas (2026-12-16, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771`](https://atlantic.pharosscan.xyz/tx/0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771) | Round-3 sponsored S18: tip (2026-12-16, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29`](https://atlantic.pharosscan.xyz/tx/0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29) | Round-3 sponsored S19: allowlist-on allowed target (2026-12-16, status 1, gasUsed 103,795, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b`](https://atlantic.pharosscan.xyz/tx/0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b) | Round-3 sponsored S20: selector-cap exact edge (2026-12-16, status 1, gasUsed 103,626, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd`](https://atlantic.pharosscan.xyz/tx/0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd) | Round-3 sponsored S17 repeat after service-restart resume, disclosed (2026-12-16, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65`](https://atlantic.pharosscan.xyz/tx/0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65) | Round-3 sponsored S18 repeat after service-restart resume, disclosed (2026-12-16, status 1, gasUsed 101,426, sender delta 0) | `evidence/native-round3/RESULT.md` |
| tx | [`0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091`](https://atlantic.pharosscan.xyz/tx/0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091) | Decline broadcast Decision 9 InsufficientBudget (type 0x53, status 0, gasUsed 49,145, sender paid 0.000049145 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0`](https://atlantic.pharosscan.xyz/tx/0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0) | Decline broadcast Decision 6 InvalidRequest (block 34,734,315, type 0x53, status 0, gasUsed 38,210, sender paid 0.000038210 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a`](https://atlantic.pharosscan.xyz/tx/0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a) | Decline broadcast Decision 8 GasLimitTooHigh (block 34,734,354, type 0x53, status 0, gasUsed 40,952, sender paid 0.000040952 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701`](https://atlantic.pharosscan.xyz/tx/0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701) | Decline broadcast Decision 3 SelectorCapExceeded (block 34,734,414, type 0x53, status 0, gasUsed 49,124, sender paid 0.000049124 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d`](https://atlantic.pharosscan.xyz/tx/0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d) | Decline broadcast Decision 2 TargetNotAllowed (block 34,734,477, type 0x53, status 0, gasUsed 46,560, sender paid 0.000046560 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5`](https://atlantic.pharosscan.xyz/tx/0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5) | Decline broadcast Decision 1 Frozen (block 34,734,537, type 0x53, status 0, gasUsed 40,741, sender paid 0.000040741 PROS, locked delta 0) | `evidence/native-decline-broadcasts/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0`](https://atlantic.pharosscan.xyz/tx/0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0) | Decline broadcast Decision 4 PerTxCapExceeded (round-3, 2026-12-16, type 0x53, status 0, gasUsed 49,130, sender paid 0.000049130 PROS, locked delta 0) | `evidence/native-round3/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763`](https://atlantic.pharosscan.xyz/tx/0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763) | Decline broadcast Decision 7 NonceAlreadyConsumed (round-3, 2026-12-16, type 0x53, status 0, gasUsed 43,633, sender paid 0.000043633 PROS, locked delta 0; consumption pre-recorded via direct willPay, disclosed) | `evidence/native-round3/RESULT.md`, `docs/BOUNDARY_PROOF.md` §3 |
| tx | [`0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1`](https://atlantic.pharosscan.xyz/tx/0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1) | Decline config D3 set setSelectorCap (block 34,734,400, status 1, gasUsed 69,810, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [`0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076`](https://atlantic.pharosscan.xyz/tx/0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076) | Decline config D3 restore clearSelectorCap (block 34,734,426, status 1, gasUsed 28,093, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [`0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0`](https://atlantic.pharosscan.xyz/tx/0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0) | Decline config D2 set setTargetAllowlistEnabled (block 34,734,455, status 1, gasUsed 27,838, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [`0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124`](https://atlantic.pharosscan.xyz/tx/0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124) | Decline config D2 restore setTargetAllowlistEnabled (block 34,734,490, status 1, gasUsed 27,826, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [`0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e`](https://atlantic.pharosscan.xyz/tx/0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e) | Decline config D1 set setSenderFrozen (block 34,734,519, status 1, gasUsed 48,319, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [`0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd`](https://atlantic.pharosscan.xyz/tx/0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd) | Decline config D1 restore setSenderFrozen (block 34,734,553, status 1, gasUsed 26,537, owner paid) | `evidence/native-decline-broadcasts/RESULT.md` |
| tx | [0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d](https://atlantic.pharosscan.xyz/tx/0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d) | ChallengeSponsor boundary A run(0) approved-then-reverted (block 34,405,531, status 0, reserve kept, sender delta 0) | `evidence/claims.json`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| tx | [0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61](https://atlantic.pharosscan.xyz/tx/0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61) | ChallengeSponsor control B run(1) (block 34,405,552, status 1, sender delta 0) | `evidence/claims.json`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| tx | [0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c](https://atlantic.pharosscan.xyz/tx/0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c) | GasPassWillPayPolicy ledger deploy (block 34,422,035, status 1) | `evidence/claims.json`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| tx | [0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f](https://atlantic.pharosscan.xyz/tx/0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f) | full-stack scoped grant registration, step 19 (block 34,439,906, status 1) | `evidence/full-stack-redeploy/GRANT_STEP19_S1.md`, `evidence/full-stack-redeploy/RESULT.md` |
| tx | [0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda](https://atlantic.pharosscan.xyz/tx/0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda) | op1 handleOps FAILED AA95 (block 34,355,831, status 0) — disclosed, not a success | `evidence/claims.json`, `app/src/data/liveEvidence.ts` |
| tx | [0x55c59e0c84397eb83bc5aa72ec7f5f4f00d633a99986d12cdcc1ca612d3bccfc](https://atlantic.pharosscan.xyz/tx/0x55c59e0c84397eb83bc5aa72ec7f5f4f00d633a99986d12cdcc1ca612d3bccfc) | op1 reserve (block 34,355,830) | `app/src/data/liveEvidence.ts` |
| tx | [0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084](https://atlantic.pharosscan.xyz/tx/0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084) | op2 handleOps, unit (block 34,356,572, status 1) | `evidence/claims.json`, `app/src/data/liveEvidence.ts` |
| tx | [0xf2bc41621b4bfba4b42d77a7f1ee38bba57535f13f7d5ba82e357a92033b0263](https://atlantic.pharosscan.xyz/tx/0xf2bc41621b4bfba4b42d77a7f1ee38bba57535f13f7d5ba82e357a92033b0263) | op2 reserve (block 34,356,572) | `app/src/data/liveEvidence.ts` |
| tx | [0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195](https://atlantic.pharosscan.xyz/tx/0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195) | op3 handleOps, singleton (block 34,356,647, status 1) | `evidence/claims.json`, `app/src/data/liveEvidence.ts` |
| tx | [0x5975a862bb4595c42914da54a1815c59cb44eb887d5a5e5ff691e074094fa1a1](https://atlantic.pharosscan.xyz/tx/0x5975a862bb4595c42914da54a1815c59cb44eb887d5a5e5ff691e074094fa1a1) | op3 reserve (block 34,356,647) | `app/src/data/liveEvidence.ts` |
| tx | [0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168](https://atlantic.pharosscan.xyz/tx/0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168) | op4 handleOps, real ReferenceApp run(1) (block 34,421,761, status 1) | `evidence/claims.json`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| tx | [0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d](https://atlantic.pharosscan.xyz/tx/0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d) | op4 reserve (block 34,421,726, status 1) | `evidence/live-target-call/RESULT.md`, `evidence/live-target-call/results.json` |
| tx | [0x68091f51743e7a2774a5a8279bee59da296f20cac0c80de11c5edcd2982c231a](https://atlantic.pharosscan.xyz/tx/0x68091f51743e7a2774a5a8279bee59da296f20cac0c80de11c5edcd2982c231a) | op4 setup: activate (block 34,421,678, status 1) | `evidence/live-target-call/RESULT.md`, `evidence/live-target-call/results.json` |
| tx | [0x603d1a939e21bd391d31ee0614b5be7d46b6ce78825d24791ac078f0a6513edf](https://atlantic.pharosscan.xyz/tx/0x603d1a939e21bd391d31ee0614b5be7d46b6ce78825d24791ac078f0a6513edf) | op4 setup: allowlist update (block 34,421,654, status 1) | `evidence/live-target-call/RESULT.md`, `evidence/live-target-call/results.json` |
| tx | [0x021ac05769ce6cc2737fe56f3507cbadcb756e1a239b4e9008f00a401ec39601](https://atlantic.pharosscan.xyz/tx/0x021ac05769ce6cc2737fe56f3507cbadcb756e1a239b4e9008f00a401ec39601) | op4 setup: pause (block 34,421,641, status 1) | `evidence/live-target-call/RESULT.md`, `evidence/live-target-call/results.json` |
| tx | [0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1](https://atlantic.pharosscan.xyz/tx/0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1) | op5 handleOps, full-stack unit (block 34,440,348, status 1, success=true) | `evidence/claims.json`, `evidence/full-stack-redeploy/HANDLEOPS_S2.md` |
| tx | [0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f](https://atlantic.pharosscan.xyz/tx/0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f) | op5 reserve (block 34,440,315) | `evidence/full-stack-redeploy/HANDLEOPS_S2.md`, `evidence/full-stack-redeploy/RESULT.md` |
| tx | [0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c](https://atlantic.pharosscan.xyz/tx/0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c) | op6 bundle via self-hosted bundler (block 34,537,038, status 1, sender spent 0) | `evidence/claims.json`, `evidence/bundler-live/RESULT.md` |
| tx | [0x2a3170a46284ec0d7b35be110d475562405d02cb9a2426e73cfa4cc39994a2a9](https://atlantic.pharosscan.xyz/tx/0x2a3170a46284ec0d7b35be110d475562405d02cb9a2426e73cfa4cc39994a2a9) | quota-unit proof handleOps (status 1, success=true) | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| tx | [0xbe658ea7326d5b576631bf66d8698b6f1f5fd86eeb195e5deda9f376e343b856](https://atlantic.pharosscan.xyz/tx/0xbe658ea7326d5b576631bf66d8698b6f1f5fd86eeb195e5deda9f376e343b856) | quota-unit proof reserve (status 1) | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| codehash | `0x58d3481583d8967ff24eddb142e1fea94a51c9fcffe14fbd2a4cb591a2231e27` | R-23 closure controller codehash pin (not a transaction) | `evidence/r23-closure/RESULT.md`, `evidence/r23-closure/results-dry.json` |
| policyId | `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3` | full-stack unit policy | `evidence/bundler-live/RESULT.md`, `evidence/full-stack-redeploy/GRANT_STEP19_S1.md` |
| policyId | `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e` | per-policy unit policy | `evidence/live-target-call/PREDICTION.md`, `evidence/live-target-call/RESULT.md` |
| policyId | `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937` | quota-unit policy | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| userOpHash | `0xb7cfb996dca95faeb9d3cdb1efe4778c689a52e82b954fddc39271e2148a3e07` | quota-unit proof UserOp hash (not a transaction) | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| policyId | `0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f` | scoped-enforcement proof-unit policy | `evidence/scoped-authorization-deploy/RESULT.md`, `deployments/atlantic-scoped-proof-unit.json` |
| policyId | `0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3` | singleton policy | `deployments/atlantic-testnet.json`, `app/src/data/liveEvidence.ts` |

## Addresses

| Address | What it is | Evidence in repo |
|---|---|---|
| [0xfa219f1493d5ee63cebc266327e40f0a299d431b](https://atlantic.pharosscan.xyz/address/0xfa219f1493d5ee63cebc266327e40f0a299d431b) | ChallengeSponsor (challenge contract, not GasPass) | `evidence/challenge-sponsor/KATA_EVIDENCE.md`, `evidence/challenge-sponsor/README.md` |
| [0x0000000071727de22e5e9d8baf0edac6f37da032](https://atlantic.pharosscan.xyz/address/0x0000000071727de22e5e9d8baf0edac6f37da032) | EntryPoint v0.7.0 (canonical, not a GasPass contract) | `evidence/full-stack-redeploy/GRANT_STEP19_S1.md`, `evidence/full-stack-redeploy/PREFLIGHT.md` |
| [0xe87176463ce09285a129d05a7eacca053b15d739](https://atlantic.pharosscan.xyz/address/0xe87176463ce09285a129d05a7eacca053b15d739) | GasPassNFT (ERC-1155 entitlement) | `deployments/atlantic-testnet.json`, `app/src/data/liveEvidence.test.ts` |
| [0x1f875f066c88ae71d2a1dd69f49babc75cf32db3](https://atlantic.pharosscan.xyz/address/0x1f875f066c88ae71d2a1dd69f49babc75cf32db3) | GasPassNativeSponsor, Track 1 (205 PROS locked 2026-12-13, cap 10 gwei, locked 204.997850804 PROS after cumulative proof fees, 21 sponsored txs) | `evidence/claims.json`, `evidence/native-funding-live/RESULT.md`, `deployments/native-sponsor.json` |
| [0xad03fe9b8b61a5b8a840f092e993370e214cec6b](https://atlantic.pharosscan.xyz/address/0xad03fe9b8b61a5b8a840f092e993370e214cec6b) | Event Treasury (vault remainder returns here after judging) | `deployments/native-sponsor.json` |
| [0x044636d5c9c8c1d8061facbba4722183f3242dfa](https://atlantic.pharosscan.xyz/address/0x044636d5c9c8c1d8061facbba4722183f3242dfa) | GasPassWillPayPolicy ledger (holds no funds) | `evidence/claims.json`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| [0xc4bea0629fe24b7d04c597f978745420d0801043](https://atlantic.pharosscan.xyz/address/0xc4bea0629fe24b7d04c597f978745420d0801043) | R-23 closure stream controller | `evidence/r23-closure/RESULT.md`, `evidence/r23-closure/results-dry.json` |
| [0x810e992d7ed36b8f39c9e1896259a7fbe792454b](https://atlantic.pharosscan.xyz/address/0x810e992d7ed36b8f39c9e1896259a7fbe792454b) | R-23 closure-unit paymaster | `evidence/quota-redeploy/RESULT.md`, `evidence/quota-redeploy/results-live.json` |
| [0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983](https://atlantic.pharosscan.xyz/address/0x8c8bd92385a2945b1c9dc3e6e33b4b24e09c0983) | ReferenceApp (challenge contract, not GasPass) | `evidence/bundler-live/RESULT.md`, `evidence/challenge-sponsor/KATA_EVIDENCE.md` |
| [0x6971878d08a820dcd2ac83a879752788ade4f6c5](https://atlantic.pharosscan.xyz/address/0x6971878d08a820dcd2ac83a879752788ade4f6c5) | SponsorRegistry (organizer contract, not GasPass) | `evidence/challenge-sponsor/README.md`, `evidence/challenge-sponsor/STEP0_GATE.md` |
| [0xa6b9fe4383bd81339371ba15f41839c2ff1d38c1](https://atlantic.pharosscan.xyz/address/0xa6b9fe4383bd81339371ba15f41839c2ff1d38c1) | full-stack ScopedAuthorization | `evidence/full-stack-redeploy/GRANT_STEP19_S1.md`, `evidence/full-stack-redeploy/HANDLEOPS_S2.md` |
| [0x56de1710bdd9f186f3355307617e333ae3f80f7e](https://atlantic.pharosscan.xyz/address/0x56de1710bdd9f186f3355307617e333ae3f80f7e) | full-stack defender | `evidence/full-stack-redeploy/PREFLIGHT.md`, `evidence/full-stack-redeploy/RESULT.md` |
| [0xe99ebb90b55ccd63de0c5e9942809c388f8d81b7](https://atlantic.pharosscan.xyz/address/0xe99ebb90b55ccd63de0c5e9942809c388f8d81b7) | full-stack paymaster | `evidence/claims.json`, `evidence/bundler-live/RESULT.md` |
| [0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9](https://atlantic.pharosscan.xyz/address/0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9) | full-stack paymaster library | `evidence/full-stack-redeploy/PREFLIGHT.md`, `evidence/full-stack-redeploy/RESULT.md` |
| [0x229470a14bb09bbc1f8830d8f1a1e5713ff47878](https://atlantic.pharosscan.xyz/address/0x229470a14bb09bbc1f8830d8f1a1e5713ff47878) | full-stack registry | `evidence/full-stack-redeploy/HANDLEOPS_S2.md`, `evidence/full-stack-redeploy/PREFLIGHT.md` |
| [0x61faa2e4716d2d1270f360ad1bdcd62066f49ba6](https://atlantic.pharosscan.xyz/address/0x61faa2e4716d2d1270f360ad1bdcd62066f49ba6) | full-stack reservation | `evidence/full-stack-redeploy/HANDLEOPS_S2.md`, `evidence/full-stack-redeploy/PREFLIGHT.md` |
| [0x715e18f252cbc78b4855a0b01e6e7aec648fbdda](https://atlantic.pharosscan.xyz/address/0x715e18f252cbc78b4855a0b01e6e7aec648fbdda) | live smart account (UserOp sender) | `evidence/bundler-live/RESULT.md`, `evidence/full-stack-redeploy/GRANT_STEP19_S1.md` |
| [0x083fc6dc720bc3db8912815619433bbc27defaa7](https://atlantic.pharosscan.xyz/address/0x083fc6dc720bc3db8912815619433bbc27defaa7) | per-policy unit defender | `evidence/r23-redeploy-prep/snapshot-2026-12-12.json` |
| [0x0430bd041cfdc7b151b306644afcc7a9af0af5fc](https://atlantic.pharosscan.xyz/address/0x0430bd041cfdc7b151b306644afcc7a9af0af5fc) | per-policy unit paymaster | `evidence/full-stack-redeploy/PREFLIGHT.md`, `evidence/full-stack-redeploy/RESULT.md` |
| [0x1d603ad7974c8caba5ac6e422918ca2f6c646c92](https://atlantic.pharosscan.xyz/address/0x1d603ad7974c8caba5ac6e422918ca2f6c646c92) | per-policy unit reservation | `evidence/live-target-call/results.json`, `evidence/r23-redeploy-prep/snapshot-2026-12-12.json` |
| [0x6bd64643d244386462becdbd4a90bf62c60e7e7f](https://atlantic.pharosscan.xyz/address/0x6bd64643d244386462becdbd4a90bf62c60e7e7f) | proof-unit ScopedAuthorization | `evidence/scoped-authorization-deploy/RESULT.md`, `deployments/atlantic-scoped-proof-unit.json` |
| [0x387c14405fb61e42379abd7e9273cc50e78c9160](https://atlantic.pharosscan.xyz/address/0x387c14405fb61e42379abd7e9273cc50e78c9160) | proof-unit paymaster library | `evidence/scoped-authorization-deploy/RESULT.md`, `deployments/atlantic-scoped-proof-unit.json` |
| [0x45fe53c26ded609f1f8d240270d303e99555096e](https://atlantic.pharosscan.xyz/address/0x45fe53c26ded609f1f8d240270d303e99555096e) | proof-unit registry | `evidence/r23-redeploy-prep/snapshot-2026-12-12.json`, `evidence/scoped-authorization-deploy/RESULT.md` |
| [0x9dbc2cf39843d5b6619284984bda8e80dabdd4fe](https://atlantic.pharosscan.xyz/address/0x9dbc2cf39843d5b6619284984bda8e80dabdd4fe) | quota-unit QuotaEngine | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| [0x84fc1b34c17c5e561eb983a0bf2b063c89aa550c](https://atlantic.pharosscan.xyz/address/0x84fc1b34c17c5e561eb983a0bf2b063c89aa550c) | quota-unit defender | `evidence/quota-redeploy/RESULT.md`, `evidence/quota-redeploy/results-dry.json` |
| [0x73570ec757e9d7a717e1f5b485874c8146299d2a](https://atlantic.pharosscan.xyz/address/0x73570ec757e9d7a717e1f5b485874c8146299d2a) | quota-unit paymaster | `evidence/claims.json`, `evidence/quota-redeploy/RESULT.md` |
| [0xe2de3fe9587cd6cdd3ddc8cc100b186f61c62ed8](https://atlantic.pharosscan.xyz/address/0xe2de3fe9587cd6cdd3ddc8cc100b186f61c62ed8) | quota-unit registry | `evidence/quota-redeploy/RESULT.md`, `evidence/quota-redeploy/results-dry.json` |
| [0x39786a85eb2a5f5199b6d8423ca9f16e26c178e4](https://atlantic.pharosscan.xyz/address/0x39786a85eb2a5f5199b6d8423ca9f16e26c178e4) | scoped-enforcement proof-unit paymaster | `evidence/full-stack-redeploy/PREFLIGHT.md`, `evidence/full-stack-redeploy/RESULT.md` |
| [0x11b6d8c46f3ea863bd29415f96f19d58d59fc68b](https://atlantic.pharosscan.xyz/address/0x11b6d8c46f3ea863bd29415f96f19d58d59fc68b) | singleton defender | `evidence/r23-redeploy-prep/snapshot-2026-12-12.json`, `deployments/atlantic-testnet.json` |
| [0x1cd0503bacfa3de01239c38987308c718a67e50e](https://atlantic.pharosscan.xyz/address/0x1cd0503bacfa3de01239c38987308c718a67e50e) | singleton paymaster | `evidence/full-stack-redeploy/PREFLIGHT.md`, `evidence/full-stack-redeploy/RESULT.md` |
| [0xdbd83852f3f4d5bd674655b4f93d8a638bb014f0](https://atlantic.pharosscan.xyz/address/0xdbd83852f3f4d5bd674655b4f93d8a638bb014f0) | singleton paymaster library (GasPassPaymasterLib) | `docs/archive/SECURITY_REPORT.md`, `TEST_EVIDENCE.md` |
| [0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e](https://atlantic.pharosscan.xyz/address/0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e) | singleton registry | `evidence/live-target-call/results.json`, `evidence/r23-redeploy-prep/snapshot-2026-12-12.json` |
| [0xc65bee0c4c8a5a359270c987acc6b3c43ddee493](https://atlantic.pharosscan.xyz/address/0xc65bee0c4c8a5a359270c987acc6b3c43ddee493) | singleton reservation | `evidence/r23-redeploy-prep/snapshot-2026-12-12.json`, `deployments/atlantic-testnet.json` |

## Counts cited in judge-facing docs

Foundry 1,954/0/0 · SDK 1,083/1,083 · app 1,911/1,911 · detector 404/404 ·
monitor 76/76 · claims 99/99 (20 claims, see
`evidence/claims.json`). These are the **current** counts; any
different count cited in this repo is labelled **historical**
(recording/deployment time), not current. Two different check
sets, do not add them together: claims **99/99** is the offline
verifier (99 checks over 20 claims); Judge Verify-All
**17 PASS / 0 FAIL / 1 N/A** is the hosted proof screen's panel
(18 UI checks) — same subject, different checks, different
counts. `verify-claims.mjs` checks these headline counts
agree across `README.md`, `docs/submission/FINAL_FORM_DRAFT.md` and
`docs/EVIDENCE_MAP.md`; re-running the suites themselves is
`docs/QUICKSTART.md` §3. Current demo is v13 (above); superseded v9 states its recording-time counts
(claims 77/77, SDK 856/856, app 1,744/1,744) and predates the
2026-12-13 native funding (historical recording); the superseded
v8 shows recording-time counts (1,942 / 808 / 1,696 at `23c0949`)
— labelled as such wherever cited, never as current.

| Hash / address | What it is | Evidence in repo |
|---|---|---|
| `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8` | Native lock tx, 205 PROS, block 34,574,573 | `evidence/native-sponsor-live/RESULT.md` |
| `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740` | Native grant tx (exact-edge budgets) | `evidence/native-sponsor-live/RESULT.md` |
| `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992` | Native boundary A run(0) type 0x53 status 0, sender delta 0 | `evidence/native-sponsor-live/RESULT.md` |
| `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af` | Native control B run(1) type 0x53 status 1, sender delta 0 | `evidence/native-sponsor-live/RESULT.md` |
| `0xad03fe9b8b61a5b8a840f092e993370e214cec6b` | Organizer funding sender (205 PROS lock) | `evidence/native-sponsor-live/RESULT.md` |
