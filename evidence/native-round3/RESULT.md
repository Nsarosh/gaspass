# Native round 3 — sponsored 21 total, declines 8 total (2026-12-16)

Owner-approved expansion. 8 sponsored landed in round 3 (S14 run(0) revert, S15 gas-300k max, S17 tight gas, S18 tip, S19 allowlist-on allowed target, S20 selector-cap exact edge, plus S17/S18 repeats after a service-restart resume rerun — disclosed, not hidden); 2 sponsored attempts rejected before inclusion (S16 maxFee-10 and S21 reserve-0.00150, node TX_OVER_SIZE, nothing landed, not retried). Sender delta 0 wei on every sponsored tx; locked delta = -fee each time.

Declines D4 PerTxCapExceeded and D7 NonceAlreadyConsumed broadcast and included (status 0, sender paid, locked delta 0), completing all 8 decision codes on-chain. D7 consumption was pre-recorded by a direct willPay call for the next nonce (parallel-submission/replay model), disclosed here.

Final: locked 204.997850804 PROS (204997850803999797148 wei), budgets 0/0 fail-closed, all config restored to baseline. Round-3 total actual cost 0.001362069 PROS (sponsored locked fees 0.000815944 + decline sender-paid 0.000092763 + config 0.000453362). Cumulative sponsored fees 0.002149196 PROS over 21 sponsored txs.

| Case | Tx | Status | Gas used | Fee wei |
|---|---|---|---|---|
| S14 (sponsored) | `0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6` | 0x0 | 101393 | 101393000000000 |
| S15 (sponsored) | `0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0` | 0x1 | 101426 | 101426000000000 |
| S17 (sponsored) | `0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4` | 0x1 | 101426 | 101426000000000 |
| S18 (sponsored) | `0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771` | 0x1 | 101426 | 101426000101426 |
| S19 (sponsored) | `0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29` | 0x1 | 103795 | 103795000000000 |
| S20 (sponsored) | `0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b` | 0x1 | 103626 | 103626000000000 |
| S17 (sponsored) | `0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd` | 0x1 | 101426 | 101426000000000 |
| S18 (sponsored) | `0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65` | 0x1 | 101426 | 101426000101426 |
| D4 (decline) | `0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0` | 0x0 | 49130 | 49130000000000 |
| D7 (decline) | `0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763` | 0x0 | 43633 | 43633000000000 |
