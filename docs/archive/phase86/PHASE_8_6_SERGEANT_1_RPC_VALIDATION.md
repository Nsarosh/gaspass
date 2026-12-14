# Phase 8.6 — Sergeant 1: Atlantic RPC Validation (Free Infrastructure)

**Role:** Blockchain Infrastructure Engineer
**Date:** 2026-12-07, probes 17:00:14–17:04:55 UTC (23:00–23:04 Dhaka)
**Budget:** $0 / ৳0 spent. No deployment, no broadcast, no wallet, no keys, no PHRS.
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689). No Mainnet touched.
**Repo state:** HEAD `05b7aef`, working tree clean except this new `phase86/` directory (probe scripts + logs, no application source modified).
**Raw evidence:** `~/workspace/pharos-gaspass/phase86/` — `probe_public.sh`, `probe_public2.sh`, `probe_part3.sh`, `probe_part4.sh`, `probe_part5.sh`, `probe_public_part1.log`, `probe_public_part2.log`, `probe_cosmostation.log`, `probe_part4.log`, `probe_part5.log` (probe 6–12 runs were inline Python, commands reproduced in §7).

---

## 1. Phase 8.5 Gate — VERIFIED, PASSES (CONDITIONAL PASS)

Verified from the files, not assumed:

- `PHASE_8_5_REAUDIT_VERDICT.md`: **"Verdict: CONDITIONAL PASS"**, audit date 2026-12-07, repo state HEAD `7305845`. "The re-audit found **no unresolved Critical or High findings**… The three Phase 8.5 blockers (CRIT-1, CRIT-2, HIGH-1) were each re-proven closed by independent reproduction against the real canonical EntryPoint v0.7.0 bytecode, with fail-on-old-code sensitivity checks." Full suite independently re-run three times with exact match (601/0/2).
- `PHASE_8_5_REAUDIT_FINDINGS.md`: CRIT-1 **CLOSED — re-proven**; CRIT-2 **CLOSED for arbitrary-attacker drain — re-proven** (residual = new 8.5.1-MED-1); HIGH-1 **CLOSED — re-proven** (thin, see NEW-LOW-1); MED-2/MED-3 closed; LOWs fixed or accepted-defensible; INFOs fixed/accepted.
- `git log` confirms HEAD `05b7aef` ("Phase 8.5 re-audit… verdict CONDITIONAL PASS") on top of `7305845` (fix pass) and `f630834` (Phase 8.5 FAIL).

**Gate result: PASS — conditional.** The FAIL is lifted at code level. The "conditional" part is real and must not be dropped:

- **8.5.1-MED-1 (Medium, confirmed):** one allowlisted (compromised / mistakenly approved) sponsor can still drain the entire shared deposit; the only bound (defender caps) defaults to OFF. Per-policy escrow not implemented.
- **8 deployment conditions** in the verdict (§4): close/accept MED-1, mandatory defender backstop, postOp floor re-measure (headroom 9.21% floor-relative, below the 10% bar), legacy-flag flip, stake floors, re-measure two postOp regimes, fix Informational items, obtain T13 live safe-mode verdict (still BLOCKED).
- **⚠️ New user order (2026-12-07 ~23:02 Dhaka, from MEMORY.md): 8.5.1-MED-1 MUST be fixed before the final submission** — per-policy escrow or mandatory non-zero defender cap. Do NOT submit without fixing it. (Flagged for the coordinator; it does not change this sergeant's RPC task, but it hardens verdict condition 1 into a user order.)

---

## 2. Endpoint inventory — how candidates were found

Sources searched 2026-12-07: official Pharos docs RPC page (`docs.pharos.xyz/tooling-and-infrastructure/rpc.md`, fetched live — lists exactly three providers: ZAN, Nirvana, Alchemy, no endpoint URLs), Chainlist (`chainlist.org/rpcs.json`, fetched live — 3,123 chains), `chainid.network/chains.json` (2,946 chains), Pharos gas-model docs, GetBlock docs, dRPC chainlist, plus web searches for free Atlantic endpoints (dRPC / Ankr / PublicNode / Cosmostation).

Findings:
- **Chainlist is the only registry listing Atlantic 688689, and it lists exactly 2 RPCs:** `https://atlantic.dplabs-internal.com` and `https://rpc.evm.pharos.testnet.cosmostation.io`.
- **chainid.network has NO entry for 688689 or 688688.**
- **No other free/keyless Atlantic endpoint exists in any source checked.** Every other provider (Alchemy, ZAN, Nirvana, GetBlock, dRPC, Ankr) either serves mainnet only, requires a key/account/credits, or has no Pharos Atlantic listing at all.
- The old testnet RPC `https://testnet.dplabs-internal.com` (chain 688688 per the known docs discrepancy) is dead from this VM (curl rc=52, empty reply) and is the wrong chain anyway.

---

## 3. Endpoint verdicts

| # | Endpoint | Verdict | JS tracer | callTracer | Block-hash objects | Notes |
|---|---|---|---|---|---|---|
| 1 | `https://atlantic.dplabs-internal.com` (public) | **VERIFIED** (standard RPC) / **BLOCKED** (safe mode) | ❌ absent | ❌ absent | ❌ rejected | Full `eth_*` surface works; `debug_*` entirely absent |
| 2 | `https://rpc.evm.pharos.testnet.cosmostation.io` | **UNVERIFIED** (unreachable) | — | — | — | DNS resolves (198.18.51.63); all HTTPS requests fail, curl rc=52 empty reply, https_code=000 |
| 3 | Alchemy Pharos | **UNVERIFIED** (needs key) | Unknown | Claimed "Debug API" | Unknown | Blog 2026-03-11 claims "Full API coverage including… Debug API"; JS tracer never stated; needs account + API key |
| 4 | ZAN | **UNVERIFIED** (needs credits) | Unknown | Plausible | Unknown | `debug_traceCall` priced (80 credits, Ethereum table), NOT in blocked-methods list; needs x402 credits/JWT |
| 5 | Nirvana | **UNVERIFIED** (needs account) | Unknown | Unknown | Unknown | Docs-listed only; no debug/trace documentation found |
| 6 | GetBlock | **BLOCKED** (Atlantic not served) | ❌ N/A | callTracer-only per their docs | Unknown | Serves Pharos **mainnet only** (their own FAQ); trace methods "currently support only the callTracer tracer"; token required, shared from $49/mo |
| 7 | dRPC | **NOT SERVED** (Atlantic) | — | — | — | Lists Pharos mainnet only (`https://pharos.drpc.org`, 1672); no Atlantic testnet endpoint |
| 8 | Ankr | **NOT SERVED** | — | — | — | No Pharos listing found; key required in any case |
| 9 | `https://testnet.dplabs-internal.com` (old testnet, 688688) | **UNVERIFIED** (dead) | — | — | — | curl rc=52 empty reply; wrong chain if alive |
| 10 | Self-hosted Pharos node | **UNVERIFIED** (evidence against) | ❌ per docs | callTracer-only per docs | Unknown | Public `full.conf` has zero debug/tracer keys; docs state `callTracer`-only where debug is enabled |

**Bottom line on the decisive question: NO endpoint is known that answers `debug_traceCall` with a JavaScript tracer on Atlantic. NO endpoint probed answers `debug_traceCall` with even `callTracer`. `callTracer`-only exists solely as a docs claim (Pharos docs, GetBlock docs), never as a live answer.**

---

## 4. Public RPC — per-method results (all live, 2026-12-07 17:00–17:05 UTC)

Endpoint: `https://atlantic.dplabs-internal.com`. Method: `curl` JSON-RPC POST, `Content-Type: application/json`. No auth, no key, read-only throughout.

| Method | Params (summary) | Result | Evidence |
|---|---|---|---|
| `eth_chainId` | — | ✅ `"0xa8231"` = **688689** | id=1, 17:00:14Z |
| `eth_blockNumber` | — | ✅ `"0x208e38f"` = 34,136,975; later reads 34,137,047 (17:01:58Z) and 34,137,078 (17:02:19Z) — chain advancing ~0.7 blocks/s | id=2 |
| `eth_getCode` | EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032`, latest | ✅ Full bytecode, **16,035 bytes** (exact match to Phase 8.2) | id=3 |
| `eth_getBlockByNumber` | `["latest", false]` | ✅ Block `0x208e392`: `gasLimit 0x3b9aca00` = **1,000,000,000**, `baseFeePerGas 0x3b9aca00` = **1 gwei**, `gasUsed 0x0`, empty tx list | id=4 |
| `eth_gasPrice` | — | ✅ `"0x2540be400"` = **10 gwei** | id=5 |
| `eth_maxPriorityFeePerGas` | — | ✅ `"0x0"` | id=6 |
| `eth_feeHistory` | 4 blocks, [25,50,75] | ✅ Flat 1 gwei base fee, rewards 0, `gasUsedRatio` 0.0 | id=7 |
| `eth_call` | EntryPoint `balanceOf(0x0)` | ✅ `"0x…0"` (0) | id=8 |
| `eth_estimateGas` | Simple transfer `0x0 → 0x01`, value 0 | ✅ `"0x7d35"` = **32,053** (see correction C2) | id=9 |
| `eth_getLogs` | Latest block, UserOperationEvent topic | ✅ `"result":[]` (0 events) | id=10 |
| `eth_getTransactionReceipt` | Real tx `0xd95c1836…00621c8` (PharosPay settlement) | ✅ Full receipt: block `0x169d434`, status `0x1`, `gasUsed 0x346bf` = **214,719**, `effectiveGasPrice 0x3b9aca00` = 1 gwei, type `0x2`, 3 logs | id=11 |
| `eth_getTransactionReceipt` | Zero hash | ✅ `"result":null` | id=12 |
| `eth_getBalance` | `0x0`, latest | ✅ `"0x335a41819417d9d129fda"` = **3,880,089.88 PHRS** (see correction C4) | id=13 |
| `eth_getTransactionCount` | `0x0`, latest | ✅ `"0x0"` | id=14 |
| `debug_traceCall` | `callTracer` | ❌ `{"code":-32012,"message":"Method \"debug_traceCall\" is not available on this public endpoint.","data":{"traceId":"1a251738cc8f2685"}}` | id=15 — **re-confirmed** (3rd independent probe series) |
| `debug_traceCall` | JS tracer `{fault,step,result}` string | ❌ Identical `-32012`, traceId `1a2517391eb7a2b1` | id=16 — **re-confirmed** |
| `debug_traceTransaction` | Real tx + `callTracer` | ❌ `-32012`, traceId `1a2517397a785bd9` | id=17 |
| `eth_getBlockByNumber` | EIP-1898 `{"blockHash":"0x6a09d59a…"}` object | ❌ `{"code":-32602,"message":"PARAM_VERIFY_ERROR: failed to parse block hash or number"}` | id=18 — **re-confirmed** (forge-script blocker stands) |
| `eth_getLogs` | 1000-block range (valid, below tip) | ✅ `"result":[]` — see correction C1 | id=31 |
| `eth_getLogs` | 999-block range | ✅ `"result":[]` | id=32 |
| `eth_getLogs` | 100-block range | ✅ `"result":[]` | id=33 |
| `eth_getLogs` | 1001-block range (inclusive) | ❌ `{"code":-32602,"message":"param error; The block range is too large. Consider narrowing it down to within 1,000 blocks.","data":{"traceId":"1a25174daa596579"}}` | id=41 |
| `eth_getLogs` | 2000-block range | ❌ Same `-32602` | id=42 |
| `eth_estimateGas` | PUSH0 init `0x5f60005260006000f3` | ✅ `"0x107df"` = 67,551 (accepted) | id=21 |
| `eth_estimateGas` | MCOPY init `0x5f5f5f2760006000f3` | ❌ `{"code":-32017,"message":"An undefined instruction has been encountered."}` | id=22 — AntChainBase re-confirmed |
| `eth_estimateGas` | TSTORE/TLOAD init `0x5f5f5d5f5c60006000f3` | ✅ `"0x108ef"` = 67,823 (accepted) | id=23 |
| `eth_call` | EntryPoint `balanceOf(0x0)`, `gas: 0x5f5e100` (100M) | ✅ Returns 0 | id=24 |
| `eth_call` | Same, `gas: 0x3b9aca00` (1B = block limit) | ✅ Returns 0 | id=25 |

**Known facts re-verified (not assumed):** EntryPoint v0.7.0 live at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (16,035 B code) ✅; `debug_traceCall` absent with `-32012` ✅ (fresh traceIds above); block gas limit 1,000,000,000 ✅; base fee 1 gwei ✅; AntChainBase (PUSH0 ✅, MCOPY `-32017` ❌, TSTORE/TLOAD ✅) ✅; block-hash objects rejected with `PARAM_VERIFY_ERROR` ✅.

---

## 5. Per-transaction gas limit — NEW: bracketed, not fully measured

Previously UNMEASURED. Method: `eth_estimateGas` on contract-creation init code containing a counting loop (JUMPDEST loop, ~35.3 gas/iteration, returns empty runtime). Read-only; nothing broadcast. Two early attempts failed on my own bytecode bugs (PUSH2 vs PUSH3 length error — misaligned tail executed `0x40` BLOCKHASH; and a wrong LT operand order); the corrected loop is `6000 5b 6001 01 62 <LIMIT:3 bytes BE> 81 10 6002 57 60006000f3`. All results below use the corrected bytecode.

| Loop iterations | `eth_estimateGas` result |
|---|---|
| 100,000 | ✅ `0x36f6d3` = **3,602,131** gas |
| 1,000,000 | ✅ `0x21c5632` = **35,411,506** gas |
| 1,020,000 | ✅ `0x2271f6d` = **36,103,533** gas |
| 1,050,000 (~37.13M extrapolated) | ❌ `{"code":-32015,"message":"The execution has run out of gas."}` |
| 1,100,000 (~38.95M) | ❌ `-32015` OOG |
| 1,200,000 / 1,400,000 / 2,000,000 / 3,000,000 | ❌ `-32015` OOG |
| 10,000,000 with explicit `"gas":"0x3b9aca00"` (1B) | ❌ `-32015` OOG — explicit gas param does **not** lift the cap |

**Result: an `eth_estimateGas` execution ceiling exists in the bracket (36,103,533 , ~37,130,000] gas.** The 1.02M-iteration estimate (36.10M) succeeds; the 1.05M-iteration estimate (~37.13M) runs out of gas even with `gas` set to the 1B block limit, so the ceiling is enforced by node execution, not by the estimator's default.

**Honest limit:** this brackets an *estimation/execution ceiling observed via `eth_estimateGas`*. It is **not proven to equal the consensus per-transaction gas limit** — proving that requires submitting a real transaction near the boundary, which is out of scope (no broadcast allowed). Candidates inside the bracket include round values such as 37,000,000, but no value is asserted. Practical consequence for GasPass is unchanged either way: the paymaster's 650k postOp floor and ~590k worst-case postOp are ~60× below this ceiling, so the ceiling does not constrain bundler operation; it matters only for the Rundler chain-spec `transaction_gas_limit` field, where a conservative value (e.g. 35,000,000, below the proven-good 36,103,533) can now be used instead of UNMEASURED.

---

## 6. Corrections to prior-phase claims (found by re-probing, not by re-reading)

- **C1 — `eth_getLogs` range cap is exactly 1,000 blocks inclusive, not "≥1,000 rejected".** Phase 8.1/8.2 reported a 1,000-block range rejected. Re-measured with a valid range below the chain tip: inclusive 1,000 blocks → OK (`[]`); inclusive 1,001 → `-32602 "block range is too large"`. (My own first attempt in this phase also failed, but only because `toBlock` exceeded the latest block — error `-32033 "to_block_number cannot be greater than last_block_number"` — a probe error, not a cap.) Bundler lookback guidance stands (keep ≤100 blocks), but the exact boundary is now 1,000 inclusive.
- **C2 — `eth_estimateGas` uplift is 1.526× for the probed call shape, not the carried ~1.272×.** Simple transfer `0x0 → 0x01`, value 0: 32,053 vs 21,000 baseline = 1.526×. (The ~1.272× figure was never re-verified in Phase 8.2 either; this 1.526× is for this specific call shape — zero-address sender to precompile address — and should not be generalized to all calls.)
- **C3 — Per-tx gas limit is no longer "UNMEASURED" but "bracketed (36.10M, ~37.13M] as an estimation ceiling"** — see §5. Consensus-limit proof still needs a live tx (out of scope).
- **C4 — Zero-address balance is 3,880,089.88 PHRS.** `eth_getBalance(0x000…0)` = `0x335a41819417d9d129fda` wei. Unexplained (likely a genesis/faucet allocation artifact); recorded as observed, no explanation asserted.
- **C5 — Docs gas-model page states no per-transaction gas limit.** Re-fetched `docs.pharos.xyz/getting-started/gas-model.md` 2026-12-07: confirms fee charged by `gas_limit` at inclusion, refund does not reduce charge, EIP-1559, opcode pricing aligned with Ethereum. No max-tx-gas value anywhere on the page.

---

## 7. Exact commands (reproducible)

All probes were read-only JSON-RPC POSTs. No `eth_sendRawTransaction`, no signing, no `cast send`, no `forge script`.

```bash
RPC=https://atlantic.dplabs-internal.com
EP=0x0000000071727De22E5E9d8BAf0edAc6f37da032
# basic surface
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":2,"method":"eth_blockNumber","params":[]}'
curl -s $RPC -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"eth_getCode\",\"params\":[\"$EP\",\"latest\"]}"
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":4,"method":"eth_getBlockByNumber","params":["latest",false]}'
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":8,"method":"eth_call","params":[{"to":"'$EP'","data":"0x70a082310000000000000000000000000000000000000000000000000000000000000000"},"latest"]}'
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":11,"method":"eth_getTransactionReceipt","params":["0xd95c1836af9e44fe9c5795bbf736548040ae2426742b7dd99572ba21200621c8"]}'
# decisive debug probes
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":15,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"'$EP'","data":"0x"},"latest",{"tracer":"callTracer"}]}'
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":16,"method":"debug_traceCall","params":[{"from":"0x0000000000000000000000000000000000000000","to":"'$EP'","data":"0x"},"latest",{"tracer":"{fault:function(){},step:function(){},result:function(){return {};}}"}]}'
# EIP-1898 block-hash object
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":18,"method":"eth_getBlockByNumber","params":[{"blockHash":"0x6a09d59a0567ba172b8c91df202d8270797adbcfff1c8dd33a297268dc339cd9"},false]}'
# opcode probes (eth_estimateGas, init code)
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":21,"method":"eth_estimateGas","params":[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f60005260006000f3"}]}'   # PUSH0
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":22,"method":"eth_estimateGas","params":[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f5f5f2760006000f3"}]}'   # MCOPY
curl -s $RPC -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":23,"method":"eth_estimateGas","params":[{"from":"0x0000000000000000000000000000000000000000","data":"0x5f5f5d5f5c60006000f3"}]}'   # TSTORE/TLOAD
# gas-limit bracket (corrected loop: 6000 5b 6001 01 62 <LIMIT 3B BE> 81 10 6002 57 60006000f3)
python3 -c "print('0x60005b60010162'+(1000000).to_bytes(3,'big').hex()+'811060025760006000f3')"
# cosmostation (chainlist's 2nd Atlantic RPC)
curl -s -m 20 https://rpc.evm.pharos.testnet.cosmostation.io -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'  # -> empty, curl rc=52
# endpoint discovery
curl -s -m 60 https://chainlist.org/rpcs.json -o /tmp/rpcs.json   # 3,123 chains; only 2 RPCs for 688689
curl -s -m 60 https://chainid.network/chains.json -o /tmp/chains.json  # 2,946 chains; NO 688689/688688 entry
```

Full scripts + raw logs: `~/workspace/pharos-gaspass/phase86/` (`probe_public.sh`, `probe_public2.sh`, `probe_part3.sh`, `probe_part4.sh`, `probe_part5.sh`, `probe_public_part1.log`, `probe_public_part2.log`, `probe_cosmostation.log`, `probe_part4.log`, `probe_part5.log`).

---

## 8. Verdicts

- **Phase 8.5 gate: PASS (CONDITIONAL PASS verified from the re-audit files; no unresolved Critical/High).** Conditions in the verdict stand, and user order 2026-12-07 ~23:02 Dhaka now requires 8.5.1-MED-1 to be fixed before final submission.
- **Public RPC `atlantic.dplabs-internal.com`: VERIFIED** for all standard read/write-path RPC methods probed; **BLOCKED for safe-mode bundling** — `debug_traceCall` entirely absent (`-32012`, fresh traceIds), for both `callTracer` and JS tracer.
- **JS-tracer support: NONE FOUND on any endpoint.** `callTracer`-only exists as a docs claim only; no live endpoint answers even `callTracer`.
- **Block-hash objects: REJECTED** (`-32602 PARAM_VERIFY_ERROR`) — forge-script/anvil-fork blocker stands.
- **Cosmostation: UNVERIFIED** (unreachable from this VM — DNS resolves, TLS/HTTP empty reply).
- **Alchemy / ZAN / Nirvana: UNVERIFIED** (key/credits/account required — cannot be probed under the $0 budget without user provisioning). ZAN remains the most promising unprobed candidate (`debug_traceCall` not blocked, Atlantic served); Alchemy second (Debug API claimed, JS tracer unstated).
- **GetBlock / dRPC / Ankr: NOT SERVED for Atlantic** (mainnet-only or no listing).
- **Per-tx gas limit: bracketed (36,103,533 , ~37,130,000] as an `eth_estimateGas` execution ceiling** — consensus-limit proof still needs a live tx (out of scope).
- **Safe-mode bundling on Atlantic remains NOT FEASIBLE on any known endpoint.** The single decisive gap is unchanged: no `debug_traceCall` with a JavaScript tracer anywhere. Unsafe/private-mempool mode remains the only available path (trusted-app UserOps only, per prior phases — not enabled or tested here).
- **No source code was modified. No transaction was sent. $0 spent.**
