# willPay exact-edge preview matrix (read-only)

Deployed adapter: `GasPassWillPayPolicy` ledger
`0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (Atlantic, chain 688689).
**Honest boundary:** this contract holds no funds and pays no gas; no
live native type-`0x53` sponsorship is claimed for this ledger;
`GasPassNativeSponsor` (`ISponsor.willPay`, deployed
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei)
is organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 21 sponsored txs (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16), sender delta 0 on all 21, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); locked 204.997850804 PROS after cumulative proof fees, wei-exact, budgets 0/0, config restored) (`docs/NATIVE_WILLPAY_ADAPTER.md`,
`docs/BOUNDARY_PROOF.md` §3).

`checkPayment(user,target,selector,gasLimit,maxFeePerGas)` is a view:
previewing it via `eth_call` moves nothing and needs no key.

| Case | Edge | Expected/recorded Decision | Evidence |
|---|---|---|---|
| exact-edge | 100,000 × 200 gwei = 0.02 PROS budget exactly | 0 Approved, shortfall 0 | recorded block 34,422,131 |
| over-edge +1 wei fee | fee 200,000,000,001 wei | 9 InsufficientBudget, shortfall 100,000 wei | recorded block 34,422,132 |
| gas bound +1 | gasLimit 300,001 | 8 GasLimitTooHigh | recorded block 34,422,133 |
| gas bound exact | gasLimit 300,000 | 0 Approved | recorded block 34,422,134 |
| zero-budget user C | no budget granted | 9 InsufficientBudget | recorded (`zero-budget-C`) |
| derived gas 299,999 | cap−1 | 0 predicted | prediction-only until re-read |
| derived budget edge −1 wei fee | reserve just under budget | 0 predicted | prediction-only until re-read |
| derived spoof/unknown user | ungranted address | 9 predicted | prediction-only until re-read |

Reproduce offline (re-derives encoder/decoder against recorded
calldata + returnData, byte-for-byte; no network is used and an
ambient `PHAROS_RPC_URL` in the shell environment is deliberately
ignored — only the explicit `--rpc` flag below enables live reads):

```bash
node scripts/willpay-preview-matrix.mjs
```

Re-read live state (read-only `eth_call`, nothing broadcast; state may
have moved since recording — mismatches are printed, not hidden):

```bash
node scripts/willpay-preview-matrix.mjs --rpc <atlantic-rpc-url>
```

Selector/value/paused branches beyond the recorded set are covered by
the 35 Foundry tests in `tests/unit/GasPassWillPayPolicy.t.sol`, not by
live previews — labelled as such rather than overstated.
