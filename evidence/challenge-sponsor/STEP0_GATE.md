# Step 0 Read-Only Verification + Gate Decision (Phase 8.5.87 Session 2, S1)

Executed 2026-12-11 ~16:21 Dhaka under user authorization (direct read-only RPC
Step 0, then boundary/control broadcasts only if Step 0 confirms expected state;
≤3 broadcasts, reserve/tx ≤0.001 PROS, wallet C broadcast excluded, no
starter-kit code run). Own script: `scripts/step0-readonly.mjs`; raw output:
`step0-results.json` (exact calldata/raw/decoded per call).

## Live state at block 34,405,378 (hash 0xe5b7cc3d…b82f3f)
- chainId 688689; baseFeePerGas 1 gwei; eth_gasPrice 10 gwei; block gasLimit 1e9.
- ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`: 6,483 B code,
  codeHash `0xf40898d6…52692e`, balance 0.
- ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`: 219 B, codeHash
  `0xf32c3304…bf2c21`. `run(1)` eth_call returns 1; `run(0)` reverts
  `0xaf458c07` (ZeroInput). Plain `run(1)` estimateGas 29,022.
- SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`: 268 B, codeHash
  `0xd8684c6f…5c169`, balance 2,886.153 PROS.
- Config: paused=false, allowedTarget=ReferenceApp, allowedSelector=0xa444f5e9
  (`run(uint256)`), maxGasLimitPerTx=300,000, owner=operator=
  `0x281bB93bCC7D529d792aC557F4FE3f36813F2dD7`, registry matches.
- Vault: locked 409.995752502 PROS (410 PROS deployment record minus prior
  pilot/participant reserves), maxGasPrice cap 20 gwei, pendingExit 0.

## Wallets (quota = remainingBudgetWei)
| Wallet | Address | Balance (PROS) | Nonce | Remaining quota | Granted |
|---|---|---|---|---|---|
| A | 0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 | 0.024613113963075105 | 46 | 0.02 PROS exactly | true |
| B | 0xEf2a814B2e8Ac9343A641f81C66622C826a256eF | 0.000057999999979 | 2 | 0.01 PROS exactly | true |
| C | 0x2562062283089520b89c9D62401B26e9D5C4E375 | 0.000036999999958 | 3 | 0 | false |

All match Session 1 plan assumptions exactly (A 0.02 / B 0.01 / C 0, untouched).

## Read-only boundary evidence (checkPayment, same block, zero spend)
Context: chainId 688689, single call ReferenceApp `run(n)` value 0, tip 0,
payerData 0x. Full calldata/raw in `step0-results.json`.
| Case | gasLimit | maxFeePerGas | Reserve | Decision |
|---|---|---|---|---|
| Planned A run(0) | 150,000 | 1 gwei | 0.00015 PROS | 0 Approved |
| Planned B run(1) | 150,000 | 1 gwei | 0.00015 PROS | 0 Approved |
| C run(1) zero-quota | 150,000 | 1 gwei | 0.00015 PROS | 9 InsufficientBudget |
| A gasLimit 300,001 | 300,001 | 1 gwei | — | 8 GasLimitTooHigh |
| A exact edge (reserve == remaining 0.02) | 100,000 | 200 gwei | 0.02 PROS | 0 Approved |
| A over edge (fee +1 wei) | 100,000 | 200 gwei + 1 wei | 0.02 PROS + 100,000 wei | 9 InsufficientBudget |

## 0x53 encoding (derived without starter-kit code)
Prior on-chain `QuotaReserved` txs located via eth_getLogs (127 logs / 78
senders since deployment block 34,256,218). Encoding proven by reconstructing
tx `0x8e1b1529…116123`: `0x53 || RLP([chainId, nonce, maxPriorityFeePerGas,
maxFeePerGas, gasLimit, to, value, data, accessList, payer, payerData,
yParity, r, s])` reproduces both the tx hash and signer recovery. On-chain
precedent: gasUsed ≈34,266 (run(1)) / 34,233 (run(0)); maxFee 1 gwei txs at
gasLimit 100k–150k are included (e.g. block 34,393,883). eth_estimateGas with
a payer field reverts, so sizing uses the plan fallback: gasLimit 150,000,
maxFeePerGas 1 gwei, tip 0 → reserve 0.00015 PROS/tx (≤0.001 hard stop).

## GATE: PASS
Quotas/config/decisions all match plan assumptions and are explainable.
Proceed: Boundary 1 = A run(0), then Control = B run(1), exactly once each.
Wallet C broadcast excluded. No retry on failure.
