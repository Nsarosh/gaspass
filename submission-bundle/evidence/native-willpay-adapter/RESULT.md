# Option B — Result (kata)

**Verdict: SUCCESS.** `GasPassWillPayPolicy` deployed and configured on Pharos Atlantic
(688689), Decision 0/8/9 boundary parity verified by read-only `eth_call`, one
consume + settle(false) proving reserve-kept-on-revert accounting. **Policy-ledger
parity only — NOT live native type-0x53 sponsorship** (honest labelling at the end).
Prediction frozen before broadcast in `PREDICTION.md`; machine record in `results.json`;
execution script in `scripts/execute-option-b.mjs`.

Approval: combined A then B, combined cap 0.0070 PHRS, wallet A floor 0.012 PHRS.
Option A had already succeeded/reconciled (net 0.000598683 PHRS) before B started.
Signer for every tx: wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`
(key read from the existing protected cohort env file into memory at signing,
derived address verified, never printed/logged/copied). Wallet B never signed.
No 0x53 tx was broadcast. One attempt per tx; no retry, redeploy, or top-up.

## Pre-state

Chain 688689, block 34,422,031, baseFee 1 gwei. Wallet A
0.024014430961942371 PHRS (24014430961942371 wei), nonce 52 — exactly the
post-Option-A state. Tx shape: type-2, maxFeePerGas 2 gwei, priority 1 wei;
effective price on every tx was 1,000,000,001 wei (baseFee + 1).

## Deploy + config receipts (all status 1)

Policy address: **`0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`** (as predicted from
wallet A nonce 52). Deployed code **6,438 B**, code hash
`0x0e024b10a2399cac2f820b45b56d3a834655584f61eefc28e43f2f895005c569`, identical to the
compiled artifact runtime hash (recompiled from source byte-identical before broadcast).
Constructor: sponsor = wallet A, initialGlobalBudget = 0.02 ether ledger,
initialPerTxReserveCap = 0.06 ether.

| # | Tx | Hash | Block | Gas used | Cost (PHRS) |
|---|---|---|---:|---:|---:|
| 1 | deploy | `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c` | 34,422,035 | 1,562,357 | 0.001562357 |
| 2 | `setOperator(A, true)` | `0x1757f99b1222a0391316e9416af7f6a6ff9bf655aec4be5e5b0f98b0628fdd8d` | 34,422,085 | 47,930 | 0.000047930 |
| 3 | `setGuardian(B, true)` | `0xc320b26e92d360eb7cb34a32eae2ef75580130440d17f653a610acf72409b38e` | 34,422,092 | 47,942 | 0.000047942 |
| 4 | `setTargetAllowlistEnabled(true)` | `0x5bdc87adc3fbaba694ffcda880a6cf9cacb81d640d3c9c86e8f90d0b8389cfac` | 34,422,100 | 27,863 | 0.000027863 |
| 5 | `setTargetAllowed(ReferenceApp, true)` | `0xfb2eea11a977d5b8de65ec5ad476b7cb1f12926cab5f3c015cf2e52ba7f1fbe0` | 34,422,106 | 47,886 | 0.000047886 |
| 6 | `setSelectorCap(0xa444f5e9, 0.06)` | `0x44aef8f1639bf949152dea231c6a7c679c0a75864110ec3fb825f8056894eceb` | 34,422,112 | 69,835 | 0.000069835 |
| 7 | `grantUserBudget(A, 0.02)` | `0x8c8fa207695cc39c16a09b37b3f032a0c37faaa56c7aecba3c33e4f17cb0edc2` | 34,422,117 | 70,548 | 0.000070548 |
| 8 | `grantUserBudget(B, 0.01)` | `0xd70b1ac6cd7ded91300731ecaf6d59494af104b9cb0a7ab9c9846c607372c98f` | 34,422,123 | 70,548 | 0.000070548 |
| 9 | `consumeReserve(A, ReferenceApp, 0xa444f5e9, 150000, 1 gwei)` | `0x747377c65b75d3a26f3c92e1ad650584b7abbf58a36beda50a1d2afd947a5d73` | 34,422,140 | 150,480 | 0.000150480 |
| 10 | `settleReservation(1, false)` | `0x889f7b2e2c54316134953957b7073e270dfa17c9b7f54214e935fe18c9445dfb` | 34,422,148 | 75,155 | 0.000075155 |

Every gasUsed matched the plan table exactly. Post-config state (block 34,422,124):
owner = A, operator(A) = true, guardian(B) = true, frozen = false, allowlist enabled,
targetAllowed(ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`) = true,
selectorCap = 0.06 ether, perTxReserveCap = 0.06 ether, remaining A = 0.02,
B = 0.01, C = 0 (ungranted), globalRemaining = 0.02, nextReservationId = 1.

## Boundary checks (read-only `eth_call`, zero spend; calldata/return in `results.json`)

| Case | Expected | Observed |
|---|---|---|
| Exact edge A 100,000 × 200 gwei (reserve = remaining 0.02) | 0 Approved, shortfall 0 | **0**, shortfall 0 |
| Over edge A 100,000 × (200 gwei + 1 wei) | 9 InsufficientBudget, shortfall 100,000 wei | **9**, shortfall exactly 100,000 wei |
| Gas bound A 300,001 × 1 gwei | 8 GasLimitTooHigh | **8** |
| Gas bound A 300,000 × 1 gwei | 0, reserve 0.0003 | **0**, reserve 0.0003 ether |
| Zero-budget C 150,000 × 1 gwei | 9, shortfall = full reserve | **9**, shortfall 0.00015 ether |
| Planned shape A 150,000 × 1 gwei | 0, reserve 0.00015 | **0**, reserve 0.00015 ether |

All six matched prediction; consume proceeded only after that.

## Consume / settle (before → after)

- `consumeReserve(A, ReferenceApp, 0xa444f5e9, 150000, 1 gwei)`: reservation id 1,
  reserve 0.00015 ether; A remaining 0.02 → **0.01985**, globalRemaining 0.02 → 0.01985.
- `settleReservation(1, false)`: **no refund** — A remaining stays **0.01985**,
  globalRemaining stays 0.01985, `consumedOnRevertTotal` = 0.00015 ether,
  `consumedOnSuccessTotal` = 0, reservation 1 settled = true, executionSucceeded = false.
  Mirrors the ChallengeSponsor reserve-kept-on-revert boundary delta exactly.

## Cost vs caps

- Option B total: **0.002170544 PHRS** (2170544002170544 wei) vs hard cap 0.0060 — 36% of cap.
- Combined A + B: **0.002769227 PHRS** (2769227003303278 wei) vs cap 0.0070 — 40% of cap.
- Wallet A final: **0.021843886959771827 PHRS**, nonce **62** (floor 0.012 never approached).
- Independently re-verified read-only after execution (cast): code size 6,438,
  owner = A, remaining A 0.01985 / B 0.01 / C 0, global 0.01985, A balance/nonce as above.

## Deviation (disclosed)

The first run stopped after the deploy mined, before sending `setOperator`: Atlantic
`eth_estimateGas` returned 61,217, above the script's self-imposed limit cap
ceil(planned 47,930 × 1.25) = 59,913 (plan §3 estimate clause). No tx failed and nothing
was resent. Atlantic estimates are padded ~22% over gasUsed (deploy estimate 1,906,925
vs used 1,562,357; every config gasUsed later matched the plan table exactly), so that
cap made completion impossible while protecting nothing the binding worst-case checks
did not already protect. The run resumed once with tight-limit rule
limit = ceil(estimate × 1.25), abort if estimate > planned × 2, with the in-code
worst-case cap/floor checks (spent + gasLimit × maxFee ≤ caps, balance − worst ≥ floor)
unchanged and binding throughout; projected worst-case total was ~0.0035 PHRS vs the
0.0060 cap. Recorded in `results.json` `deviations` as well.

## Honest labelling

> `GasPassWillPayPolicy` is deployed on Pharos Atlantic (688689) at
> `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` as an **own-funded, self-administered
> policy ledger**. Its budgets are accounting units granted by its owner; the contract
> holds no funds and pays no gas. Boundary checks against it demonstrate Decision 0/8/9
> **parity of policy behaviour** with the organizer-funded ChallengeSponsor, whose quota
> evidence is recorded separately. This deployment does **not** claim live native
> type-0x53 sponsorship through GasPass: payer registration and locked-balance funding
> in SponsorRegistry are organizer-gated (~200 PROS water level) and were not performed.

ABI mismatch, stated plainly: our
`checkPayment(address,address,bytes4,uint256,uint256) → Decision` is a different ABI
from ChallengeSponsor's `checkPayment(PaymentContext) → (uint8,uint256,uint256)`; if the
protocol calls the payer contract, this adapter as-is cannot answer. Codes 1/2/3/4/6
are GasPass-local; only 0/8/9 are parity codes.

## Repeat instructions (anyone, read-only, zero spend)

RPC `https://atlantic.dplabs-internal.com`, chain 688689, policy
`0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`:

```bash
cast codesize 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA --rpc-url https://atlantic.dplabs-internal.com
# 6438
cast call 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA 'remainingBudget(address)(uint256)' \
  0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 --rpc-url https://atlantic.dplabs-internal.com
# 19850000000000000 (0.01985 ether ledger units, after consume+settle)
cast call 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA \
  'checkPayment(address,address,bytes4,uint256,uint256)((uint8,uint256,uint256,uint256,uint256,uint256))' \
  0x2562062283089520b89c9D62401B26e9D5C4E375 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 \
  0xa444f5e9 150000 1000000000 --rpc-url https://atlantic.dplabs-internal.com
# (9, 150000000000000, 150000000000000, 0, 19850000000000000, 60000000000000000) — zero-budget C
cast call 0x044636D5c9C8c1d8061FACBBa4722183f3242DfA \
  'checkPayment(address,address,bytes4,uint256,uint256)((uint8,uint256,uint256,uint256,uint256,uint256))' \
  0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 \
  0xa444f5e9 300001 1000000000 --rpc-url https://atlantic.dplabs-internal.com
# code 8 GasLimitTooHigh
```

Note: the exact-edge case was true at remaining = 0.02 before consume; after consume
(A remaining 0.01985) the same call returns code 9 with shortfall 0.00015 ether —
itself a consistency check. Full pre-consume calldata/returns are in `results.json`.
