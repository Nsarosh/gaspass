# Phase 8.2 — Bundler Feasibility Report (Safe-Mode)

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07.
**Mode:** Research, local experiments, read-only RPC. No deployment, no transactions, no private keys, no Mainnet.
**Status key:** VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED.

**Question answered:** can GasPass achieve genuine, secure ERC-4337 sponsorship on Pharos Atlantic Testnet using a safe-mode bundler?

**Verdict: BLOCKED.** Safe-mode bundling is not feasible on any currently known Atlantic endpoint. The single decisive gap is a `debug_traceCall` endpoint with JavaScript-tracer support. This was re-proven in this phase with fresh live probes and re-fetched primary docs, not carried assumptions.

---

## 1. Phase 1 — Reproduction of Phase 8.1 findings

All findings below were re-verified against source code and live RPC on 2026-12-07 (~11:47–11:52 UTC / ~17:47–17:52 Dhaka). Public RPC: `https://atlantic.dplabs-internal.com`.

### 1.1 VERIFIED

| # | Finding | Fresh evidence |
|---|---|---|
| 1 | `debug_traceCall` absent on public RPC (−32012) | Live: `callTracer` variant → `{"code":-32012,"message":"Method \"debug_traceCall\" is not available on this public endpoint."}`; JS-tracer variant (tracer = `{fault,step,result}` string) → identical −32012; `debug_traceTransaction` → −32012 |
| 2 | Pharos docs: debug = `callTracer`-only | Re-fetched `https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md`: `debug_traceCall` (L2420), `debug_traceTransaction` (L2337), `debug_traceBlockByHash` (L2531), `debug_traceBlockByNumber` (L2624) all state `Currently only "callTracer" is supported`, each `disabled by default and not available on the public RPC endpoint`. `trace_filter` 500-block cap (L2970) |
| 3 | Chain facts | Live: `eth_chainId` `0xa8231` (688689); block ~34,126,176; `gasLimit 0x3b9aca00` = 1,000,000,000; `baseFeePerGas` = 1 gwei; `eth_gasPrice` = 10 gwei; `eth_maxPriorityFeePerGas` = 0; `eth_feeHistory` flat 1 gwei, rewards 0, `gasUsedRatio` 0.0 |
| 4 | No public Atlantic bundler | Re-verified: `https://docs.pimlico.io/llms-full.txt` (81,060 lines, fetched live) — 0 hits for `Pharos`, 0 hits for `688689`. Alchemy hosted-bundler list absence carried from Phase 8.1, not re-crawled |
| 5 | Block-hash objects rejected | Live: `eth_getBlockByNumber [{"blockHash":"0x98ebdd40…"},false]` → `{"code":-32602,"message":"PARAM_VERIFY_ERROR: failed to parse block hash or number"}` — exactly the Foundry-fork failure mode |
| 6 | `eth_getLogs` ≥1,000-block range rejected | Live: 1,000-block range → `-32602 "param error; The block range is too large. Consider narrowing it down to within 1,000 blocks."` |
| 7 | 0 `UserOperationEvent` in last 500 blocks | Live with correct topic `0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f` (computed via `cast keccak "UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)"`, blocks `0x208ab70`–`0x208ad63`) → `"result":[]` |
| 8 | EntryPoint v0.7.0, 11 selectors, 16,035 B | Live `eth_getCode`: 16,035 bytes. Selectors present: `handleOps` `0x765e827f`, `getNonce` `0x35567e1a`, `getUserOpHash` `0x22cdde4c`, `getSenderAddress` `0x9b249f69`, `depositTo` `0xb760faf9`, `balanceOf` `0x70a08231`, `getDepositInfo` `0x5287ce12`, `addStake` `0x0396cb60`, `unlockStake` `0xbb9fe6bf`, `withdrawStake` `0xc23a5cea`, `withdrawTo` `0x205c2878`; `simulateValidation` `0xc3bce009` correctly ABSENT (lives in `EntryPointSimulations`). SenderCreator 451 bytes live |
| 9 | AntChainBase EVM: PUSH0 ✓, MCOPY ✗, TSTORE/TLOAD ✓, SELFDESTRUCT/CALLCODE ✗ | Live `eth_estimateGas` init-code probes: PUSH0 init `0x5f60005260006000f3` → `0x107df` (accepted); MCOPY init `0x5f5f5f2760006000f3` → `-32017 "An undefined instruction has been encountered."`; INVALID `0xfe` → `-32016 "encounter instruction INVALID or SELFDESTRUCT(not supported now) or CALLCODE(invalid in AntChainBase)"` — the error string itself names AntChainBase; TSTORE/TLOAD init `0x5f5f5d5f5c60006000f3` → `0x108ef` (accepted) |
| 10 | PUSH0 counts | `cast disassemble` on forge artifacts (deployed bytecode): paymaster 454 (exact match to claim), registry 270, NFT 160, stream 82, defender 199, reservation 127; paymaster deployed size 20,023 B (exact match) |
| 11 | `forge test` 434/0/2 | Re-run this phase: Foundry 1.10.1, `Ran 23 test suites: 434 tests passed, 0 failed, 2 skipped`, exit 0 |
| 12 | SDK vitest 83/83 | Re-run this phase: `Test Files 7 passed (7); Tests 83 passed (83)`, 6.61 s |
| 13 | ERC-7562 F1 — TIMESTAMP in validation | Verified in code: `GasPassPaymaster.sol:979` (auth-expiry check), `:1142` (`validUntil = block.timestamp + validityWindow`); `GasPassRegistry.sol:353,368,400,409,418,476`; `SelfDefendingController.sol:252,272,284,359,469,491,561`; `GasStreamController.sol:370–391`; `SponsorshipReservation.sol:372,448,546,559`; `GasPassNFT.sol:159`. Staking-does-not-lift-opcode-bans corroborated by three independent secondary sources (Orca, HackerNoon, KindaTechnical). Caveat: primary ERC-7562 text not fetched from `ethereum/ERCs` — open item |
| 14 | F2 — non-associated external storage reads | Verified in code: `_policies[policyId]`, `_policySpent[policyId]`, `_dailySpent[policyId][user][day]` (triple-nested, time-bucketed), defender global buckets, stream structs keyed by `streamId` — none matches `keccak(sender‖x)+n`. NFT `balanceOf` grey area confirmed: `GasPassRegistry.sol:461`, sender is the inner key |
| 15 | F3 — `tx.gasprice` advisory-only | Verified: only occurrence is `GasPassPaymaster.sol:777–779` inside `evaluateSponsorship`; `validatePaymasterUserOp` never calls it |
| 16 | F4 — time-bucketed storage | Verified: `GasPassRegistry.sol:400,409,418,560,564,570`; `SelfDefendingController.sol:252,284,469,491,561` |
| 17 | Token expiry NOT reflected in `validUntil` | Verified: `_packValidationData` (`GasPassPaymaster.sol:1135–1154`) clamps only `policy.expiry` and `authExpiry`; `checkEntitlement` enforces token expiry (`Registry:476`) but returns only `bool`, so the expiry value never reaches the clamp |
| 18 | No other banned opcodes; no writes in validation | Grep across all six validation-path contracts: zero hits for `block.number`, `tx.origin`, `block.coinbase`, `block.prevrandao`, `block.gaslimit`, `block.basefee`, `blockhash`, `SELFDESTRUCT`, `CREATE`. No `BALANCE`/`SELFBALANCE` in validation. `validatePaymasterUserOp` (`:857–861`) is `external view` |
| 19 | SDK P0 gas placeholders below paymaster floors | Verified: `sdk/src/userOp.ts:326–327,348–349` use `100_000n`/`50_000n`; `sdk/src/config.ts:109–111,158–160` document the same fallbacks. Paymaster floors verified: `GasPassPaymaster.sol:307` (`VALIDATION_GAS_FLOOR = 300_000`), `:323` (`POST_OP_GAS_FLOOR = 500_000`) |
| 20 | Local `IEntryPointV07.sol` lacks `getDepositInfo` | Verified: grep for `getDepositInfo` across `contracts/IEntryPointV07.sol` and `sdk/src/*.ts` returns zero hits |
| 21 | Rundler unsafe-fallback mechanism exists | Verified against primary/secondary sources: Jovay tutorial compose uses `ENABLE_UNSAFE_FALLBACK=true` with `alchemyplatform/rundler:v0.10.1`; DeepWiki CLI table confirms `--enable_unsafe_fallback` / `ENABLE_UNSAFE_FALLBACK`, default `false`, plus `--unsafe` / `UNSAFE`, `TRACER_TIMEOUT` 10 s, `MIN_STAKE_VALUE` default 1 ETH. Rundler v0.10.0 release notes verified live: #1193 (transaction gas limit for bundle limits), #1215 (default `min_unstake_delay` → 1 day / 86400 s) |
| 22 | Alto safe-mode mechanism | Verified against Pimlico's own self-host guide (`docs.pimlico.io/references/bundler/self-host`, updated 2026-11-10): safe mode traces every validation with a JavaScript tracer and needs an RPC supporting `debug_traceCall` with JS tracers; `--safe-mode false` is the documented fallback when the RPC lacks it, trusted sources only. Supports EntryPoint v0.6–v0.9 + EIP-7702; build needs Node.js 24, pnpm, Foundry |
| 23 | Self-hosted node: no debug/tracer config | Verified: `https://raw.githubusercontent.com/PharosNetwork/resources/refs/heads/main/conf/full.conf` fetched — JSON with only chain/startup/storage keys, zero debug/tracer keys. Hardware guidance (32 cores / 256 GB / 5 TB SSD / 0.5 Gbps / ulimit 10M) corroborated by the Posthuman node guide (third-party, not an official docs page) |
| 24 | Alchemy "Debug API" claim for Pharos | Verified as a published claim: Alchemy blog 2026-03-11 (`alchemy.com/blog/pharos-support-is-live-on-alchemy`, re-fetched live) states `Full API coverage including WebSockets, RPC APIs, and Debug API`, repeated in its FAQ. It does not state JS-tracer support |
| 25 | Git state (B14) | Verified: `git log` = 3 commits (`cfcede1`, `188c4b8`, `8725233`), working tree clean, `git remote -v` empty (no remote) |
| 26 | ZAN Pharos support | Verified: Pharos official RPC page (`docs.pharos.xyz/tooling-and-infrastructure/rpc.md`, re-fetched live) lists exactly three providers: ZAN, Nirvana, Alchemy. ZAN Node Service docs list `pharos` mainnet + atlantic; `debug_traceCall` priced at 80 credits (Ethereum representative table — Pharos pricing may differ); `debug_traceCall` is not in ZAN's blocked-methods list (blocked: `debug_traceTransaction`, `debug_traceBlockByHash/Number`, `eth_sign`, etc.) |

### 1.2 NOT REPRODUCED / CORRECTED

| # | Claim | Verdict + evidence |
|---|---|---|
| N1 | Rundler licence "Apache-2.0" (`docs/BUNDLER.md` §5, line 115) | **WRONG — resolved.** GitHub repo page lists LGPL-3.0; README states library = LGPL-3.0 (`COPYING.LESSER`), binaries = GPL-3.0 (`COPYING`). Fix `docs/BUNDLER.md:115` |
| N2 | "Chain-spec was rewritten from measured values" (8.1 report, B4/B5) | **NOT REPRODUCED as a repo change.** No chain-spec TOML file exists in the repo (`find *.toml` → only `foundry.toml`, `probe/foundry.toml`). `docs/BUNDLER.md:135–136` still carries the contradicted placeholders `block_gas_limit = 80000000` / `transaction_gas_limit = 16777216`. The corrected values (1,000,000,000 / UNMEASURED) exist only inline in `BUNDLER_COMPATIBILITY_MATRIX.md` §2.1. Doc drift — fix `docs/BUNDLER.md` §5.1 |
| N3 | "All 12 checked selectors present" (`ATLANTIC_BUNDLER_FEASIBILITY.md` §3) | **NOT REPRODUCED — miscount.** Only 11 EntryPoint v0.7 selectors exist in the list (verified live, §1.1 #8); `simulateValidation` is correctly absent. The 8.1 report's "11/11" is the correct figure |
| N4 | Rundler v0.10.1 supports EntryPoint v0.6–v0.9 (matrix §3.1) | **NOT REPRODUCED for the pinned version.** The v0.10.1-tag README (`raw.githubusercontent.com/alchemyplatform/rundler/v0.10.1/README.md`) lists only v0.6.0 and v0.7.0; current main README says the same. The "v0.6–v0.9" claim traces to a secondary article and conflicts with the repo's own README. Impact: none for Atlantic (v0.7 only), but the matrix overstates |
| N5 | "~1,450 PUSH0 opcodes" total | **PARTIALLY REPRODUCED.** Deployed-bytecode total across the 6 core contracts = 1,292 (paymaster 454 exact). The ~1,450 figure likely counts init code as well; per-contract deployed figures are exact. Not material — opcode acceptance is proven live by probes (§1.1 #9) |
| N6 | Rundler v0.10.1 as current default | **STALE, not wrong.** Docker Hub tag `alchemyplatform/rundler:v0.10.1` exists (amd64+arm64, last pushed 2026-01-12, last pulled 2026-12-02), but v0.11.0 is released (GitHub releases, changelog `v0.10.1...v0.11.0`). Also, Rundler's own README currently says "There is currently no pre-built image" — contradicted by Docker Hub; README is stale. Pin should be re-decided at install time (v0.10.1 vs v0.11.0) |
| N7 | "Unsafe/private-mempool mode IS feasible" | **PREDICTED, not tested — wording overstates.** The flags exist and the ordinary `eth_*` surface is live, but no bundler instance was run in this phase (correctly — task forbids running an untrusted bundler on a live network, and no Debug-API endpoint exists to point one at). Correct statement: *feasible in principle, untested*. Same caveat applies to "all other required node methods are served" — verified only for the methods probed (`eth_chainId/blockNumber/getBlockByNumber/getCode/gasPrice/maxPriorityFeePerGas/feeHistory/getLogs/estimateGas`); `eth_sendRawTransaction`, websockets, and `eth_subscribe` were not exercised (sending a tx is out of scope) |
| N8 | `eth_estimateGas` uplift ~1.272× | **NOT re-verified.** Probes returned absolute gas values but the ratio was not recomputed. Carry as Phase 8.1's figure, not this phase's |

### 1.3 Not re-checked (out of scope for this sergeant)

B10 anvil rehearsal (not re-run); B1 competition link / "willPay" absence; B2/B3 wallet/funding; faucet economics (~0.2 PHRS/24 h figure); public-RPC rate limit 500 req/5 min (not probed — would require hammering the endpoint); validation-gas measurements 155k–218k (carried from `docs/GAS_REPORT.md`); Alto 1.2.8 citation.

---

## 2. Phase 2 — Safe-mode infrastructure status

Status key: **documented** = stated in an official source fetched live; **verified** = confirmed by own live probe; **requires credentials** = cannot be probed without a key/account; **unavailable** = proven absent; **unknown** = no evidence either way.

### 2.1 Rundler v0.10.1

| Item | Status | Evidence |
|---|---|---|
| JS tracer via `debug_traceCall` required for safe mode | Documented + corroborated | Rundler design (secondary deep-dive + DeepWiki): "Simulation via `debug_traceCall`, with a TypeScript-authored tracer compiled to JavaScript, embedded in the binary and passed to the node as a string parameter"; `TRACER_TIMEOUT` 10 s default |
| Unsafe escape hatches | Documented | `--unsafe` (skips rule checks + trace entirely) and `--enable_unsafe_fallback` (same, only when the tracer errors); env `ENABLE_UNSAFE_FALLBACK`, default `false` |
| Docker image `v0.10.1` | Verified | Docker Hub API: tag exists, amd64+arm64, last pushed 2026-01-12 |
| EntryPoint v0.6–v0.9 | Not reproduced (see N4) | v0.10.1 README: v0.6 + v0.7 only |
| Licence | Verified (see N1) | LGPL-3.0 library / GPL-3.0 binaries |
| Latest version | Verified | v0.11.0 released; v0.10.1 is one minor behind (see N6) |
| `transaction_gas_limit` chain-spec field | Documented | v0.10.0 release notes #1193, verified live on the release page |
| `MIN_STAKE_VALUE` 1 ETH / `MIN_UNSTAKE_DELAY` 1 day defaults | Documented | DeepWiki CLI table; v0.10.0 release notes #1215, verified live |

### 2.2 Alto

| Item | Status | Evidence |
|---|---|---|
| JS tracer via `debug_traceCall` required for safe mode | Documented (official) | Pimlico self-host guide: "safe mode needs an RPC that supports `debug_traceCall` with JavaScript tracers" |
| `--safe-mode false` fallback | Documented (official) | Same guide: use when RPC lacks `debug_traceCall` and UserOps come only from trusted sources; "most hosted RPCs don't support `debug_traceCall`" |
| EntryPoint v0.6–v0.9 + EIP-7702 | Documented (official) | Self-host guide; `--eip-7702-support false` to reject 7702 ops |
| Version to pin | Unknown / conflicting | GitHub releases latest observed: `@pimlico/alto@0.0.19` (14 Jul). PEPU docs cite npm `0.0.21` as latest and report a safe-mode simulation bug in it. Tenderly cites "Alto 1.2.8", which matches neither version line. **Do not pin any Alto version without resolving this at install time** |
| Licence | Documented | GPL-3.0 (carried from Phase 8.1; not re-fetched) |

### 2.3 Pharos custom node

| Item | Status | Evidence |
|---|---|---|
| JS tracer support | Unavailable per docs; unverified on binary | Docs state `callTracer`-only where debug is enabled; `full.conf` contains no debug/tracer keys; binary behaviour untested (requires running a node — out of scope) |
| Node software | Documented (third-party) | `pharos_light`, image `public.ecr.aws/k2g7b7g1/pharos:pharos_community_v0.12.2_…` (Posthuman guide); not geth/reth — no Ethereum-client tracer behaviour may be assumed |
| Hardware | Documented (third-party) | 32 cores / 256 GB / 5 TB SSD / 0.5 Gbps / ulimit 10M (Posthuman guide) |

### 2.4 Atlantic RPC providers

| Provider | Debug API | JS tracer | Status / evidence |
|---|---|---|---|
| Public RPC `atlantic.dplabs-internal.com` | Unavailable (verified) | Unavailable (verified) | −32012 on `debug_traceCall` (both tracers) and `debug_traceTransaction`, fresh traceIds (§1.1 #1) |
| Alchemy | Documented (claim) | Unknown | Blog 2026-03-11 claims "Full API coverage including … Debug API"; JS tracer not stated; **requires API key** to probe |
| ZAN | Documented (plausible) | Unknown | Officially listed; `pharos` mainnet+atlantic served; `debug_traceCall` priced (80 credits, Ethereum table) and **not** in the blocked-methods list; **requires x402 credits/JWT** to probe |
| Nirvana | Unknown | Unknown | Officially listed on Pharos RPC page; no debug/trace documentation found |
| GetBlock | Documented, callTracer-only | Unavailable per their docs | Docs list `debug_*` incl. `debug_traceCall` for Pharos; their Pharos page states trace methods "currently support only the callTracer tracer"; debug methods are Dedicated-Node tier only (not shared endpoints); GetBlock "currently serves Pharos mainnet" — Atlantic serving unclear; **requires access token** |
| dRPC / SwiftNodes / Uniblock | Unknown | Unknown | Third-party listings show Atlantic served; debug/tracer support unknown; **require API keys** |
| Cosmostation public RPC `rpc.evm.pharos.testnet.cosmostation.io` (via chainindex.dev) | Unknown | Unknown | DNS resolves (198.18.4.125) but TCP/TLS connect fails from this VM (`curl` HTTP:000, 0.3 s) — unreachable here; cannot be used as evidence either way |

### 2.5 Debug API availability — summary

No endpoint known to this phase answers `debug_traceCall` at all on Atlantic, let alone with a JS tracer. The only documented Debug-API claims are Alchemy (unprobed, needs key) and GetBlock (callTracer-only by their own statement). **ZAN is the most promising unprobed candidate** (debug_traceCall not blocked, Pharos Atlantic served) — probe it first once credentials exist.

### 2.6 JavaScript tracer support

**Unavailable everywhere verified; unknown everywhere unprobed.** Pharos docs (`callTracer`-only) + GetBlock docs (`callTracer`-only) are positive evidence against JS tracers on the Pharos node software. No provider documents JS-tracer support for Pharos.

### 2.7 ERC-7562 validation requirements

Corroborated from secondary sources (primary ERC text not fetched — open item): banned validation opcodes include TIMESTAMP, NUMBER, BLOCKHASH, COINBASE, PREVRANDAO, GASLIMIT, BASEFEE, GASPRICE, ORIGIN, BLOBHASH, BLOBBASEFEE, CREATE, SELFDESTRUCT, INVALID; BALANCE/SELFBALANCE allowed only if staked; unstaked entities limited to own + sender-associated storage (`keccak(address‖x)+n`, n ≤ 128); staked entities may access any storage; stake is never slashed; `validUntil` must be > 60 s away (Rundler) — all consistent with the Phase 8.1 report's rule table. GasPass violates the TIMESTAMP ban directly and transitively (verified in code, §1.1 #13) and needs staking for its storage reads (verified in code, §1.1 #14).

### 2.8 Required node methods + block-hash-object support

- Bundler-required `eth_*` surface probed live and serving: `eth_chainId`, `eth_blockNumber`, `eth_getBlockByNumber`, `eth_getCode`, `eth_call` (not exercised with a payload in this phase — only `eth_estimateGas` creation probes), `eth_estimateGas`, `eth_gasPrice`, `eth_maxPriorityFeePerGas`, `eth_feeHistory`, `eth_getBalance` (not probed — trivial, carried), `eth_getLogs` (range-capped <1,000 blocks, verified).
- **Block-hash objects: REJECTED** — `eth_getBlockByNumber` with `{"blockHash": "0x…"}` → −32602 `PARAM_VERIFY_ERROR` (verified live). This is the environment blocker for `forge script`/`anvil --fork-url` and is independent of the Debug-API blocker.
- **Open check for the next phase:** whether an `EntryPointSimulations` (v0.7) contract is deployed on Atlantic — Rundler/Alto invoke `simulateValidation` via `eth_call`, and no deployment is known. (Alto is documented to deploy its own simulation contracts via CREATE2 on first run against a chain; Rundler's behaviour here was not verified.)

---

## 3. Reproducible verification methods (exact commands used)

```bash
# Chain + debug absence (public RPC)
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
curl -s https://atlantic.dplabs-internal.com -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":3,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"0x0000000071727De22E5E9d8BAf0edAc6f37da032","data":"0x"},"latest",{"tracer":"callTracer"}]}'
# JS-tracer variant: same call with "tracer":"{fault:function(){},step:function(){},result:function(){return {};}}"
# Block-hash object: {"jsonrpc":"2.0","id":8,"method":"eth_getBlockByNumber","params":[{"blockHash":"0x98ebdd40fb4dbf2e6f85206d91045c12de69dc9b8e837c7e760ee5aa66ff1f1b"},false]}
# Opcode probes (eth_estimateGas, data = init code): PUSH0 0x5f60005260006000f3 | MCOPY 0x5f5f5f2760006000f3 | INVALID 0xfe | TSTORE/TLOAD 0x5f5f5d5f5c60006000f3
# Correct UserOperationEvent topic: cast keccak "UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)"
# PUSH0 counts: cast disassemble <deployedBytecode> | grep -c PUSH0  (bytecode from out/<C>.sol/<C>.json)
# Test suites: export PATH="$HOME/.foundry/bin:$PATH"; forge test  (434/0/2, 23 suites); cd sdk && npx vitest run  (83/83, 7 files)
# Docker Hub: https://hub.docker.com/v2/repositories/alchemyplatform/rundler/tags/v0.10.1
# Docs re-fetched 2026-12-07: https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md ; https://docs.pimlico.io/references/bundler/self-host ; https://docs.pimlico.io/llms-full.txt (0× Pharos, 0× 688689) ; https://github.com/alchemyplatform/rundler (LGPL-3.0) ; https://github.com/alchemyplatform/rundler/releases/tag/v0.10.0 (#1193, #1215) ; https://www.alchemy.com/blog/pharos-support-is-live-on-alchemy ; https://docs.zan.top/docs/node-service ; https://docs.getblock.dev/api-reference/pharos/ ; https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md
```

---

## 4. Bottom line

Safe-mode bundling remains **not feasible on any known endpoint** — now re-proven with fresh live probes and re-fetched primary docs, not carried assumptions. The single decisive gap is still a JS-tracer `debug_traceCall`, and the two most promising leads are **ZAN** (debug_traceCall not blocked, Atlantic served — probe first once x402 credits exist) and **Alchemy** (Debug API claimed, JS tracer unstated — probe once an API key exists). GetBlock is effectively ruled out for safe mode by its own callTracer-only statement.

**Four corrections to fold into the project docs:** (N1) Rundler licence is LGPL-3.0/GPL-3.0, not Apache-2.0 — fix `docs/BUNDLER.md:115`; (N2) `docs/BUNDLER.md` §5.1 still carries the contradicted 80M/16.7M placeholders — fix from measured values; (N3) "12 selectors" is a miscount, it is 11; (N4) Rundler v0.10.1 supports EP v0.6/v0.7 only per its own README. Alto has no safely pinnable version yet (0.0.19 vs 0.0.21 vs "1.2.8" conflict). No files were modified in producing this report except this report itself; the repo remains at commit `8725233`, tree clean.
