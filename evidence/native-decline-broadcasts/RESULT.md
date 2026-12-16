# Native decline broadcasts — RESULT (2026-12-16)

> Forward pointer (2026-12-16): this file is the first-6 decline
> sequence record (Decisions 9/6/8/3/2/1, sponsored count then 13).
> Round 3 completed the set: 8/8 declines (adding Decisions 4/7)
> and 21 sponsored total — see `evidence/native-round3/RESULT.md`.
> The record below is unchanged history.

Six decline transactions were broadcast and included on Pharos
Atlantic (chain 688689) against sponsor
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, target ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, sender/owner
`0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`. Every decline was
predicted before broadcast: `checkPayment` preview first (decision
must match), expected outcome INCLUDED_SENDER_PAYS — type `0x53`,
status 0, sender pays the fee, locked delta 0, budgets stay 0/0, no
consumption recorded — or rejection before inclusion. Sponsor-pays
or status 1 would have stopped the sequence. No retries.

**Result: decline 6/6 landed**, all type `0x53`, status 0, sender
paid each time, locked delta **0 wei on all six**. Total decline
cost **0.000264732 PROS** paid by the sender, not from the lock;
locked balance unchanged at **204.998666748 PROS**, budgets **0/0
fail-closed**. These are decline broadcasts, **not** sponsored
transactions: the sponsored count stays **13**.

| Decision | Why it declines | Tx | Block | Status | gasUsed | Sender paid (PROS) | Locked delta (wei) |
|---|---|---|---:|---:|---:|---:|---:|
| 9 `InsufficientBudget` | zero budget (budgets 0/0, fail-closed) | [`0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091`](https://atlantic.pharosscan.xyz/tx/0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091) | not recorded in journal summary | 0 | 49,145 | 0.000049145 | 0 |
| 6 `InvalidRequest` | value 1 wei > perTxValueCap 0 (check order: 6 first) | [`0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0`](https://atlantic.pharosscan.xyz/tx/0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0) | 34,734,315 | 0 | 38,210 | 0.00003821 | 0 |
| 8 `GasLimitTooHigh` | gasLimit 300,001 > MAX_NATIVE_GAS_LIMIT 300,000 | [`0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a`](https://atlantic.pharosscan.xyz/tx/0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a) | 34,734,354 | 0 | 40,952 | 0.000040952 | 0 |
| 3 `SelectorCapExceeded` | selectorCap[run(1)] = 1 wei < reserve 0.00015 PROS | [`0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701`](https://atlantic.pharosscan.xyz/tx/0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701) | 34,734,414 | 0 | 49,124 | 0.000049124 | 0 |
| 2 `TargetNotAllowed` | allowlist enabled, ReferenceApp not allowlisted | [`0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d`](https://atlantic.pharosscan.xyz/tx/0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d) | 34,734,477 | 0 | 46,560 | 0.00004656 | 0 |
| 1 `Frozen` | senderFrozen[A] = true (global frozen stays false) | [`0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5`](https://atlantic.pharosscan.xyz/tx/0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5) | 34,734,537 | 0 | 40,741 | 0.000040741 | 0 |

Decisions **4** (`PerTxCapExceeded`) and **7**
(`NonceAlreadyConsumed`) were not broadcast and **remain
preview-only** — stated plainly, not upgraded.

## Config set/restore (owner type-2, paid by owner)

Decisions 3/2/1 needed temporary config. Six owner config
transactions (set + restore each) landed, total
**0.000228423000228423 PROS** paid by the owner, not from the lock.
Restore verified after each case and at the end: `frozen` false,
sender frozen false, target allowlist off, selector cap cleared
(`selectorCapSet` false, cap 0), budgets 0/0, locked exactly
204.998666748 PROS.

| Case | Tx | Block | Status | gasUsed | Owner paid (PROS) |
|---|---|---:|---:|---:|---:|
| D3 set `setSelectorCap` | [`0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1`](https://atlantic.pharosscan.xyz/tx/0x5ca9242f90b6f4fec58eeb6e3b34f6304e51c0bce222974fc06be66c710a1fe1) | 34,734,400 | 1 | 69,810 | 0.00006981000006981 |
| D3 restore `clearSelectorCap` | [`0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076`](https://atlantic.pharosscan.xyz/tx/0x97b40450dc3632315f13d22066961ae29cc99826ec67cd86aec428ede34b0076) | 34,734,426 | 1 | 28,093 | 0.000028093000028093 |
| D2 set `setTargetAllowlistEnabled` | [`0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0`](https://atlantic.pharosscan.xyz/tx/0x02be9a701db2673d4f7238cc67d75f36125ccc88153735f105348544f7f6a4e0) | 34,734,455 | 1 | 27,838 | 0.000027838000027838 |
| D2 restore `setTargetAllowlistEnabled` | [`0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124`](https://atlantic.pharosscan.xyz/tx/0x3c841f9acd4e1028fd10ceedcfcbfc640a090f4bb978af648dc70ddb607e3124) | 34,734,490 | 1 | 27,826 | 0.000027826000027826 |
| D1 set `setSenderFrozen` | [`0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e`](https://atlantic.pharosscan.xyz/tx/0xd487cdb7c4dcfe8f44330dc15245430345fd776a3df344a053c57b96840b1c6e) | 34,734,519 | 1 | 48,319 | 0.000048319000048319 |
| D1 restore `setSenderFrozen` | [`0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd`](https://atlantic.pharosscan.xyz/tx/0xfaa32ecfd71f745f9375cd1f8382cce48ded0d24094259821324b1b1e3a7b8dd) | 34,734,553 | 1 | 26,537 | 0.000026537000026537 |

## Attempts accounting (separate lines, do not merge)

- Extended sponsored sequences (2026-12-15, historical):
  **38 attempts / 36 landed** (M 18/18; F 18 landed of 20 attempts,
  two FC10 pre-landing rejects + FC3 post-verify runner crash
  disclosed in `evidence/native-proof-extended-f/RESULT.md`).
- Decline broadcasts (2026-12-16): **6/6 landed**, plus **6 config**
  set/restore broadcasts landed. Declines are not counted in the
  13 sponsored transactions and not merged into the 38/36 line.

Machine-readable record: `results.json` beside this file (summary
of the operator journal + pre-broadcast prediction; no secrets).
