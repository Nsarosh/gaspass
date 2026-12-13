# Live bundler transport on Atlantic — RESULT (2026-12-13)

Owner-approved (live bundler, minimal spend, cap 0.05 PHRS).
Executed 2026-12-13 ~09:13 Asia/Dhaka from HEAD `3069efa` on branch
`bundler-live-s1-20261213`. Machine records: `live.json`,
`dry-fork.json` (this directory). Runner:
`sdk/examples/atlantic-bundler-live.ts`.

## What ran

A self-hosted, loopback-only HTTP JSON-RPC bundler endpoint
(`http://127.0.0.1:<ephemeral>`) serving `eth_chainId`,
`eth_supportedEntryPoints`, `eth_estimateUserOperationGas`,
`eth_sendUserOperation`, `eth_getUserOperationReceipt`, and
`eth_getUserOperationByHash` against Pharos Atlantic (688689,
`https://atlantic.dplabs-internal.com`). `GasPass.execute()` drove
the full sequence over HTTP — identity → estimate → reserve → sign
→ `eth_sendUserOperation` → receipt poll — with **no gas limits
configured**, so limits came from the bundler estimate (the proven
live limits: call 100k / verification 100k / preVerification 20k /
paymasterVerification 300k / paymasterPostOp 650k). The SDK never
called `handleOps` directly; the bundler simulated `handleOps`
first (validation failure would be refused `-32501` + revert
data), then submitted the bundle from beneficiary wallet A
`0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` and built the UserOp
receipt from the mined `UserOperationEvent`.

Op: sender LiveAccount `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`
(EP nonce 6), `execute(ReferenceApp 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983, 0, run(1))`,
sponsored by the full-stack paymaster
`0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`, policy
`0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
(streams OFF, `requiresReservation=true`, registered grant).
LiveAccount signature is a raw userOpHash signature via the SDK's
`signUserOp` hook (proven shape, op5).

## Dry-run gate (before any live tx)

Full sequence on an anvil fork of Atlantic
(`--fork-state-by-number`, chain 688689): PASS — receipt
`success=true`, EP nonce 6 → 7, sender balance 0 → 0, deposit delta
== actualGasCost, bundler method order exactly
chainId → supportedEntryPoints → estimate → send → receipt →
byHash. Live state re-probed unchanged (A nonce 129, EP nonce 6)
before the live run. Record: `dry-fork.json` (fork hashes are not
Atlantic hashes).

## Live receipts

| Step | Tx | Block | Status | gasUsed |
|---|---|---:|---:|---:|
| reserve (A nonce 129) | `0x9209836d570806a0a3c6632c0e6d0bbaa6beca3870aa8a41c3bf6eb801c782ee` | 34,537,034 | 1 | 359,159 |
| bundle `handleOps` (A nonce 130) | `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c` | 34,537,038 | 1 | 493,652 |

- userOpHash `0x388ce2bb19e5bb156f6fc02c9942c1a23df68fb07db9384b8ddc8f97e34e744e`,
  EP nonce 6 → 7, `UserOperationEvent` exactly one in the bundle
  receipt (8 logs), **success=true**, actualGasUsed 541,843,
  actualGasCost 541,843,000,000,000 wei (541,843 gwei @ 1 gwei).
- Bundler receipt == independent on-chain read (UOE cost equal,
  `eth_getUserOperationByHash` returns the same bundle tx).
- **Sender spent 0**: LiveAccount balance 0 → 0 wei.
- Paymaster EP deposit 99,319,575,000,000,000 →
  98,777,732,000,000,000 wei; delta 541,843,000,000,000 wei ==
  actualGasCost exactly.
- Wallet A 1,886,725,817,887,586,308 → 1,886,414,849,887,092,656
  wei, nonce 129 → 131. **Net spend 310,968,000,493,652 wei =
  0.000310968 PHRS ≤ 0.05 cap** (reserve + bundle gas − beneficiary
  refund of actualGasCost reconciles).

## Honest scope

This is a **self-hosted bundler shim**, not Rundler/Alto: no
mempool, no ERC-7562 simulation/`debug_traceCall` (unavailable on
the public Atlantic RPC), no reputation/stake system, one op per
bundle, fixed-limit estimation instead of simulated estimation,
loopback-only, beneficiary = our own testnet wallet. It proves
the SDK `execute()` → `eth_sendUserOperation` transport path live
on Atlantic for our own ops. It does **not** prove a public or
production bundler exists for Atlantic (none does — `docs/BUNDLER.md`
§1), and safe-mode third-party bundling still needs a Debug-API
RPC. The test fixture `sdk/test/fixtures/local-bundler.ts` still
refuses non-anvil chains; the live runner is the separate example
above with its own chain/base-fee/cap gates. Key handling: wallet
A key read in-memory from the existing pack file, derived address
verified == A before signing, never printed/logged/committed.
No form/email, no push to main.
