# Live snapshot (read-only) — 2026-12-12 ~03:11 Dhaka

Method: public RPC `https://atlantic.dplabs-internal.com`, `eth_call` /
`eth_getBalance` / `eth_getTransactionCount` / `eth_getCode` only.
Machine record: `snapshot-2026-12-12.json` (same directory).
Block 34,445,287, base fee 1,000,000,000 wei (1 gwei), chain 688689.

| Unit | Paymaster | EP deposit (wei) | isLive | feeCeiling | paused | streamController | code |
|---|---|---:|---|---|---|---|---:|
| Full-stack | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` | 99,319,575,000,000,000 | true | 5 gwei | false | `address(0)` | 23,719 B |
| Singleton | `0x1CD0503bacfa3De01239C38987308c718A67e50E` | 4,999,355,403,000,000,000 | true | 5 gwei | false | `address(0)` | 23,520 B |
| Per-policy unit | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` | 1,998,788,892,000,000,000 | true | 5 gwei | false | `address(0)` | 23,520 B |
| Scoped proof | `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` | 45,000,000,000,000,000 | true | 5 gwei | false | `address(0)` | 23,719 B |

Full-stack wiring read-back: registry
`0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, SA
`0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender
`0x56DE1710Bdd9f186f3355307617E333ae3F80F7E` (cap
29,247,000,000,000,000 wei, threshold 6,499,333,333,333 wei, window
3600, not paused/tripped), reservation
`0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, lib
`0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9`; policy
`0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
ACTIVE. All code sha256 values match `evidence/full-stack-redeploy/`
records; deposits match post-op5 values exactly — nothing has moved.

Wallets: A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` balance
**2,016,174,751,918,422,267 wei (2.016175 PHRS)**, nonce 95 — exactly
2 PHRS above the 16,174,751,918,422,267 wei recorded after op5, with
no nonce change: an inbound top-up landed outside this prep, so the
planned D→A ~0.115 PHRS top-up is currently unnecessary (re-derive at
execution gate). D `0xa072c6113B684208d13Fa257b9a732d4a710d0cD`
balance 1,819,957,999,999,958,000 wei (1.819958 PHRS), nonce 2.
LiveAccount `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa` balance 0,
code 4,614 B. ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` code 219 B.
