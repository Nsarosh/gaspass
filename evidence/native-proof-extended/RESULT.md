# GasPassNativeSponsor — extended live native (type 0x53) proof, M sequence (2026-12-15)

The Dec-13 proof (`evidence/native-funding-live/`) showed 2 sponsored
transactions. This pack records the Dec-15 extension: an 18-broadcast
sequence (12 owner config + **6 new sponsored**) against the same
organizer-funded sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`
on Pharos Atlantic (chainId 688689), SponsorRegistry
`0x6971878D08a820dCd2ac83a879752788aDE4F6C5`, cap 10 gwei, target
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`.
**All 18 steps PASS; sender balance delta 0 wei on all 6 new sponsored
transactions.** Cumulative native sponsored count is now **8**
(2 on 2026-12-13 + 6 on 2026-12-15).

## Organizer disclosure (locked funds)

The locked balance is the organizer's money, not ours: 205 PROS was
locked by the Event Treasury on 2026-12-13 for this sponsor. This
extended proof spent **0.000606092 PROS** of that locked balance on
sponsored gas fees (cumulative sponsored fees across both proofs:
0.000833511 PROS), leaving **204.999166489 PROS** locked. The vault
stays active until judging ends; the remaining locked balance then
returns to the Event Treasury
`0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`. Owner config transactions
in this sequence were paid separately by the owner wallet
(0.000484296000484296 PROS total), not from the locked balance.

## What the 6 new sponsored transactions prove

| Step | Behaviour proven live |
|---|---|
| S1 | Partial budget consumption: A budget 0.00075 → 0.00060 PROS, reserve 0.00015 kept, fee = gasUsed × 1 gwei from locked balance |
| S2 | Approved-then-revert at 2 gwei maxFee (tip 0): receipt status 0 as expected, reserve 0.00030 PROS kept, sender still pays 0 |
| S3 | Gas bound exact edge: gasLimit 300,000 approved live (300,001 preview = decision 8 GasLimitTooHigh) |
| S5 | Success with target allowlist enabled (after decision 2 → allow → decision 0 previews) |
| S8 | Freeze recovery: after global freeze (preview decision 1 for A and B) and unfreeze (decision 0), sponsored tx succeeds live |
| M6 | Final sponsored tx takes B budget to exactly 0 — fail-closed end state, no residual sponsored-spend exposure |

Decline paths (allowlist decision 2, freeze decision 1, revoked-budget
decision 9, gas-bound decision 8) were exercised as read-only
`checkPayment` previews recorded in `results.json`, not as broadcasts —
no decline transaction was sent, and none is claimed.

## Full sequence (18/18 PASS)

Fee column: locked-balance fee for sponsored rows, owner-paid cost for
config rows (wei).

| Step | Kind | Note | Tx | Block | Status | gasUsed | Fee/cost (wei) | Sender delta (wei) | Verdict |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| C1 | config | operator=A for settle (role separation weak, disclose) | `0x5b09e955c9153ed896351c05645b840a625c3215d82dca4146d84e239c7a4c74` | 34,682,751 | 1 | 47,880 | 47880000047880 | — (owner config) | PASS |
| C2 | config | grant A 0.00075 + B 0.00060 PROS budget (ledger only, no transfer) | `0x4ae9b9c6d178e6d9d30d7c7c8386d40830edbd94b48272ed30ff72b4f01ecc9a` | 34,682,772 | 1 | 85,057 | 85057000085057 | — (owner config) | PASS |
| S1 | sponsored | partial consumption: A budget 0.00075 -> 0.00060 | `0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa` | 34,682,791 | 1 | 101,426 | 101426000000000 | 0 | PASS |
| S2 | sponsored | approved-then-revert at 2 gwei maxFee, tip 0; reserve 0.00030 kept | `0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0` | 34,682,823 | 0 | 101,393 | 101393000000000 | 0 | PASS |
| S3 | sponsored | gas bound exact edge: 300,000 live pass (300,001 preview = decision 8) | `0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36` | 34,682,850 | 1 | 101,426 | 101426000000000 | 0 | PASS |
| C3 | config | allowlist on, ReferenceApp not yet allowed -> preview decision 2 | `0x37668b6f7d4f7989f8ec64bbd684a0d0b6462fe4945f2cf46a0db35e4634eebe` | 34,682,882 | 1 | 27,838 | 27838000027838 | — (owner config) | PASS |
| C4 | config | allow ReferenceApp -> preview decision 0 | `0x586adadae0b0fe68bdfa08c4116d26c11e815cfbc41550c70fdb057fab242451` | 34,682,898 | 1 | 47,880 | 47880000047880 | — (owner config) | PASS |
| S5 | sponsored | success with allowlist enabled; A budget -> 0.00015 leftover | `0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953` | 34,682,925 | 1 | 103,795 | 103795000000000 | 0 | PASS |
| C5 | config | allowlist off (restore) | `0x5cdae467027d84dad8a2f73d5c7bdd8d9fbc3659ec2d2b6419addc8c5ef78858` | 34,682,949 | 1 | 27,826 | 27826000027826 | — (owner config) | PASS |
| C5b | config | clear targetAllowed too, so end config == original exactly | `0xe355032155e18a36c1a5b252feb101697daab4292e7fbed76501682a7ad116dc` | 34,682,973 | 1 | 25,968 | 25968000025968 | — (owner config) | PASS |
| C6 | config | global freeze -> preview decision 1 for A and B (no decline broadcast) | `0x96bc2fe3ef94e46737b8ba3d91a8e04383f1d0a39c59c33f0d090413657f8aeb` | 34,682,991 | 1 | 28,352 | 28352000028352 | — (owner config) | PASS |
| C7 | config | unfreeze -> preview decision 0 | `0xdedd328048dfa83e388f5cf5d9861f927945a6f17e4b607d08c48dd0064db725` | 34,683,013 | 1 | 28,470 | 28470000028470 | — (owner config) | PASS |
| S8 | sponsored | freeze recovery live; B budget -> 0.00015 | `0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548` | 34,683,038 | 1 | 101,426 | 101426000000000 | 0 | PASS |
| M6 | sponsored | final sponsored; B budget exact 0 (fail-closed) | `0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9` | 34,683,055 | 1 | 96,626 | 96626000000000 | 0 | PASS |
| C8 | config | revoke A leftover 0.00015 -> 0; preview decision 9 after | `0xfc1cb8b80a351174a5cb99d1724498ee201c1f64ae3866fb23e0b1dc9d9e0b30` | 34,683,088 | 1 | 25,752 | 25752000025752 | — (owner config) | PASS |
| C9 | config | settle Dec-13 boundary consumption (revert), accounting only | `0xb361acf49a6463ca4be2d188ba69aef897fe5ea01a651d89a143484ad2f20346` | 34,683,110 | 1 | 56,640 | 56640000056640 | — (owner config) | PASS |
| C10 | config | settle Dec-13 control consumption (success), accounting only | `0xe7f3c88e7c5f2ce747fcbab57df3ddd882e3ed8f131933ecd4cd65552a094024` | 34,683,138 | 1 | 56,665 | 56665000056665 | — (owner config) | PASS |
| C11 | config | operator off; end config == original, budgets 0/0 fail-closed | `0x8a1908e003831356c81134bba51b8830e72fa0cfdde1b840e0dedd766ec98069` | 34,683,155 | 1 | 25,968 | 25968000025968 | — (owner config) | PASS |

## Wei reconciliation (exact)

- Locked before extension: 204,999,772,581,000,000,000 wei
  (204.999772581 PROS, after the Dec-13 proof).
- New sponsored fees: 101,426 + 101,393 + 101,426 + 103,795 + 101,426
  + 96,626 gas × 1 gwei = 606,092,000,000,000 wei (**0.000606092 PROS**).
- Locked after: **204,999,166,489,000,000,000 wei
  (204.999166489 PROS)** = 205 PROS − 0.000227419 (Dec-13 fees)
  − 0.000606092 (Dec-15 fees); cumulative sponsored fees
  **0.000833511 PROS**, wei-exact.
- Owner config cost (12 txs, normal type-2, paid by owner wallet A):
  484,296,000,484,296 wei (**0.000484296000484296 PROS**, includes the
  1-wei priority tip per gas).
- Reserve is `gasLimit × maxFeePerGas`; settlement charges only
  `gasUsed × effectiveGasPrice` — the sponsor is not overcharged for
  unused gas, and the budget reserve is kept in full on revert (S2).

## Final state (block 34,683,160)

Budgets A/B = 0/0 (fail-closed), registry cap still 10 gwei, locked
204.999166489 PROS, and the sponsor configuration is restored to the
exact original: not frozen, target allowlist off and target not
allowed, per-tx reserve/value caps 0, maxCalls 1, payerData not
allowed, no selector cap, operator/guardian roles off, protocolCaller
zero, senderCallerAllowed true. The Dec-13 boundary/control
consumptions were settled during this sequence (C9/C10, accounting
only — no locked-balance movement). Nonces: A 186, B 7.

## Honest limits

- Operator for the settle steps (C1–C11) was wallet A, which is also
  the owner and a sponsored sender — role separation is weak in this
  proof and is disclosed, not hidden. A production deployment should
  separate owner/operator/guardian keys.
- Decline decisions are preview-proven (`checkPayment`), not
  broadcast-proven; only approved sponsored transactions were sent.
- This is still a single-operator-key sponsor with no external audit
  and no public ERC-4337 bundler on Atlantic; those limits are
  unchanged by this proof.

## Files / re-verify

- `results.json` — full recorded evidence (previews, budgets, locked
  balances, receipts summary, verdict) for all 18 steps.
- `verify-receipts.mjs` / `verification.json` — independent read-only
  re-verification, fresh RPC, no keys: every tx/receipt, sender delta
  across the receipt block (0 for sponsored, exact owner cost for
  config), type 0x53 + payer = sponsor, and historical final-state
  reads (locked / cap / budgets). Re-run any time:
  `node evidence/native-proof-extended/verify-receipts.mjs`.
- Claims: folded into the existing `native-live-locked-reconciliation`
  claim in `evidence/claims.json` (cumulative 8 sponsored txs),
  recomputed offline by `node scripts/verify-claims.mjs`.
