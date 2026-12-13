# GasPassNativeSponsor — Atlantic deploy + registry cap (2026-12-12)

Owner-approved (2026-12-12 ~22:13 Dhaka) Track 1 path per organizer
Code Cao's reply: wire SponsorRegistry lifecycle, deploy, set registry
cap, verify on pharosscan, reply with address before Dec 16 23:59 UTC+8.
**Funding is organizer-side and still pending: locked balance is 0 and
live native (type 0x53) sponsorship is NOT proven or claimed.**

## Contract

- `GasPassNativeSponsor`: `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`
  (Pharos Atlantic, chain 688689; runtime 13,286 B)
- Owner: `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` (deployer, wallet A)
- SponsorRegistry: `0x6971878D08a820dCd2ac83a879752788aDE4F6C5`
- Registry cap `maxGasPriceOf(sponsor)` = **10,000,000,000 wei (10 gwei)**,
  set before any funding (starter-kit order)
- `lockedBalanceOf(sponsor)` = **0**; sponsor balance 0; no PROS sent to
  the registry or sponsor beyond deploy/config gas; no self-lock/fund
- `senderCallerAllowed = true` (node calls willPay as sender),
  `expectedChainId = 688689`, `frozen = false`, per-tx caps unset (0),
  maxCalls 1, no guardian/operator/protocolCaller
- Explorer: https://atlantic.pharosscan.xyz/address/0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3
  — source **verified** via SocialScan/Blockscout API
  (`Pass - Verified`, GUID `34c04f727d249368118df022a8cd1f7ffeded8dfc33c4d2fccc8ab1ee0a43f1c`);
  constructor args `(0xbFF6…9E54, 688689, 0)`
- Live runtime bytecode equals the compiled artifact except the two
  immutable slots (expectedChainId = 688689); metadata hash identical

## Transactions (type-2, maxFeePerGas 2 gwei, priority 1 wei)

| Step | Tx | Block | gasUsed | Cost (wei) |
|---|---|---:|---:|---:|
| Deploy | `0x8cb450ea7f78129fb3f708d4d6d93925bdaf4988cdc94abd505700e52ae79b58` | 34,505,209 | 3,001,620 | 3,001,620,003,001,620 |
| setSponsorRegistry | `0xfe1fb4a63bded409c8e76b4550510dd9fe0031c8f6462865073c3138874984ef` | 34,505,212 | 47,495 | 47,495,000,047,495 |
| setVaultMaxGasPrice(10 gwei) | `0x68d7ed09c33defe5c0d82e7906f86bbc54791c7d001e58670de7d49092c9585b` | 34,505,215 | 62,873 | 62,873,000,062,873 |

All status 1. Effective gas price 1,000,000,001 wei each.
**Total cost 3,111,988,003,111,988 wei = 0.003111988 PROS** (hard cap
0.08 PROS). Wallet A nonce 126 -> 129; balance
1.889837805890698296 -> 1.886725817887586308 PROS (delta = total cost,
exact). Signing key used in-memory only; derived address verified
against wallet A before sending.

## Method / rehearsal

Public Atlantic RPC rejects block-identifier objects, so
`forge script --rpc-url` cannot fork it (known limitation). Rehearsal:
local anvil (chain 688689) with the real SponsorRegistry proxy +
implementation code etched, wallet A impersonated at nonce 126;
`scripts/DeployNativeSponsor.s.sol` broadcast to anvil only — 3/3 tx
status 1, config read-back + boundary previews (Decision 9/8/6) OK,
gas 3,001,620 / 47,495 / 62,873, identical to the live receipts.
Live sequence sent the same three calls in the same order.

## Read-backs (independent RPC, post-deploy)

owner = wallet A; sponsorRegistry = registry above;
senderCallerAllowed = true; expectedChainId = 688689; frozen = false;
registry maxGasPriceOf = 10,000,000,000; lockedBalanceOf = 0;
vaultStatus = (0, 10000000000, 0, 0, true); sponsor balance 0.

## Not done / pending

- Organizer funding (~200 PROS water level at 10 gwei cap; 210-220
  requested) — organizer decides; address/funding-request reply email
  was **sent 2026-12-12 22:42 Asia/Dhaka** on owner approval;
  funding/activation reply still pending, locked balance still 0.
- No budget grants, no allowlist entries, no live type-0x53
  transaction; willPay behaviour proven by Foundry 1,942/0/0 only.
