# Debug RPC Requirements — Pharos Atlantic Testnet (Phase 8.1, Sergeant 3)

**Date:** 2026-12-07 · **Scope:** audit + research + read-only RPC verification. No deployment, no transactions, no private keys.
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689). Mainnet strictly prohibited.
**Blockers addressed:** B5 (public RPC does not expose `debug_traceCall`), B4 (bundler feasibility input).
**Companion docs:** `BUNDLER_COMPATIBILITY_MATRIX.md` (which bundler needs what), `ATLANTIC_BUNDLER_FEASIBILITY.md` (overall verdict), `ERC7562_COMPATIBILITY_REPORT.md` (what the tracer must enforce).

---

## 1. Verdict (one paragraph)

**The Debug API is the single capability that decides whether a standards-compliant bundler can run on Atlantic — and it is unavailable on the public RPC, restricted to `callTracer`-only where the Pharos docs say it exists at all, and unproven on every alternative endpoint and on the self-hosted node.** The exact requirement is not "`debug_traceCall` exists" but "`debug_traceCall` accepts a **JavaScript tracer**", because both Rundler and Alto enforce ERC-7562 with a JS tracer. Pharos's own JSON-RPC documentation states, for `debug_traceCall`, "Currently only `"callTracer"` is supported" — a JS tracer is by that statement unsupported. Until a live probe shows a JS tracer answering on some endpoint, every bundler plan for Atlantic must assume unsafe/private-mempool operation.

---

## 2. What the bundlers need from the Debug API

| Requirement | Why | Rundler v0.10.1 | Alto |
|---|---|---|---|
| `debug_traceCall` accepting a **JavaScript tracer** (tracer source passed as a string) | ERC-7562 simulation: the tracer records every opcode executed and every storage slot touched during the validation phase, so the bundler can reject banned opcodes and non-associated storage access before accepting a UserOp | **Required for safe mode.** Rundler embeds a TypeScript-authored tracer compiled to JavaScript and passes it to the node. Without it, Rundler cannot simulate safely; `ENABLE_UNSAFE_FALLBACK=true` is the only fallback | **Required for safe mode.** Alto traces every validation with a JS tracer in safe mode; `--safe-mode false` skips the checks |
| `debug_traceCall` with `callTracer` | Returns a nested call tree (calls, inputs, gas) — useful for debugging, **insufficient** for ERC-7562: it records calls, not opcodes executed inside each frame nor storage slots accessed | Not sufficient | Not sufficient |
| `debug_traceCall` with `prestateTracer` | Returns pre/post state diffs — useful for gas estimation in some stacks | Not required | Not required |
| `debug_traceTransaction` / `debug_traceBlockByHash` / `debug_traceBlockByNumber` | Post-inclusion forensics | Optional (debugging) | Optional |
| `trace_filter` / `trace_*` | Historical call traces | Not required | Not required |
| Tracer execution timeout | Rundler default `TRACER_TIMEOUT` 10 s — the node must execute the tracer within it | Required implicitly | Same class of requirement |

**The common misunderstanding to avoid:** "the endpoint has `debug_traceCall`" ≠ "the bundler works". The `callTracer` answers a different question (what calls happened) than the JS tracer answers (which opcodes ran, which storage slots were touched). A `callTracer`-only endpoint lets you *debug* a UserOp; it does not let a bundler *police* one.

---

## 3. Live status of `debug_traceCall` on the public RPC (measured 2026-12-07)

Read-only probe, `https://atlantic.dplabs-internal.com`:

```
Request:  debug_traceCall [{from: 0x0000…0000, to: EntryPoint, data: 0x}, "latest", {tracer: "callTracer"}]
Response: {"error": {"code": -32012,
           "message": "Method \"debug_traceCall\" is not available on this public endpoint.",
           "data": {"traceId": "1a250347df15b875"}}, "id": 6, "jsonrpc": "2.0"}
```

- **B5 re-confirmed live.** The method is absent entirely — not merely restricted to a tracer type.
- The same `-32012` was returned in the Phase 8 audit (traceId `1a2501551f33ad05`) and in `docs/BUNDLER.md` §3. Consistent across three independent probes.
- Adjacent limits measured on the same endpoint: `eth_getLogs` rejects ranges of ≥1,000 blocks (`param error; The block range is too large`); the docs cap `trace_filter` at 500 blocks. A bundler polling `UserOperationEvent` must keep its lookback window small (`USER_OPERATION_EVENT_BLOCK_DISTANCE=100` in the Rundler compose is consistent with this).

---

## 4. What the Pharos docs say the Debug API is (fetched 2026-12-07)

Source: `https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md` (3,507 lines, fetched in full for the debug/trace sections).

| Method | Docs statement | Note on public RPC |
|---|---|---|
| `debug_traceCall` | "Tracer options (optional). **Currently only `"callTracer"` is supported.**" | "This method is disabled by default and not available on the public RPC endpoint." |
| `debug_traceTransaction` | Only `callTracer` in the example | Disabled by default; not on public RPC |
| `debug_traceBlockByHash` | "Currently only `"callTracer"` is supported as the tracer type." | Disabled by default; not on public RPC |
| `debug_traceBlockByNumber` | Same | Disabled by default; not on public RPC |
| `debug_getRawBlock` / `debug_getRawHeader` / `debug_getRawReceipts` / `debug_getRawTransaction` | Raw RLP data, no tracer | Not stated as disabled; untested here (not needed by bundlers) |
| `debug_protocolVersion` | Version info | "Not available on the public RPC endpoint" |
| `trace_filter` | Block range limited to **500 blocks** | "Disabled by default and not available on the public RPC endpoint" |
| `txpool_nonceFrom` | — | "Not available on the public RPC endpoint" |
| Pharos extensions (`eth_getAccount`, `eth_getProposerByTxHash`, …) | EIP-7587 / proposer info | Mixed availability; irrelevant to bundlers |

**Two readings of "disabled by default":** the docs' phrasing ("disabled by default") implies the methods *can* be enabled on a node the operator controls. But the same page never names the switch, flag, or config key that enables them, and — critically — it states the tracer repertoire is `callTracer`-only *where enabled*. There is no documented path from "debug enabled" to "JS tracer accepted".

---

## 5. Can a self-hosted Pharos node expose the required Debug API?

**Short answer: UNVERIFIED, with the available evidence pointing to NO for the JS tracer.**

### 5.1 What is known about the node software

- The node is Pharos's own implementation (`pharos_light` per third-party node-operator documentation; the public `full.conf` references `pharos.conf` / `genesis.conf` and the image `public.ecr.aws/k2g7b7g1/pharos:pharos_community_v0.12.2_…`). It is **not** geth, reth, Nethermind, or Besu — so no Ethereum client's `--http.api debug` / JS-tracer behaviour can be assumed.
- Atlantic is a **permissioned testnet** for validators (validator onboarding requires sending node public keys to Pharos Labs and receiving staking tokens). Running a *full* (non-validating) node is the path relevant here, not validation.
- Official hardware guidance for a node (per the official validator-requirements docs as cited by node-operator guides): **32 CPU cores @ 2.8 GHz+, 256 GB RAM, 5 TB SSD (≥350 MB/s, 30,000 IOPS), 0.5 Gbps network, `ulimit -n` ≥ 10,000,000**. That is a heavy machine for a bundler sidecar — budget it as a dedicated host, not a container next to the bundler on a small VM.
- The public node configuration was fetched and inspected: `https://raw.githubusercontent.com/PharosNetwork/resources/refs/heads/main/conf/full.conf` (48 lines). It contains **only** chain keys, startup ports (`http 18100`, `rpc 20000`, `tcp 19000`, `ws 18200`), and storage paths. **It contains no debug, tracer, RPC-API, or `http.api` configuration keys at all.** There is no documented switch in the public config to enable the Debug API, let alone JS tracers.
- The public Atlantic genesis (`atlantic.genesis` in the same repo) was not parsed for a tracer/debug setting in this phase — the config file above is the operator-facing surface and it is silent. (A genesis-level setting would in any case be a chain constant, not an operator switch.)

### 5.2 What would settle it

Run a self-hosted Pharos full node (from the official image/config above), sync it, and probe — in order:

1. `debug_traceCall` with `{tracer: "callTracer"}` — does it answer at all?
2. `debug_traceCall` with a minimal JS tracer (e.g. `{fault(){}, step(){}, result(){}}` equivalent) — does it answer, error "tracer not supported", or error otherwise?
3. If (2) answers: run Rundler in safe mode against it and submit a GasPass UserOp; record the tracer verdict.

**Until step 2 is run, "self-hosted node" is not a solution to B5 — it is a hypothesis.** The docs' `callTracer`-only statement is positive evidence *against* step 2 succeeding, and it must be treated as the working assumption.

### 5.3 Cost/benefit note

A self-hosted node is the highest-ops-burden option (sync time from genesis or snapshot, the hardware above, upgrades tracking Pharos releases ~monthly) and it still does not promise the one capability needed. It should only be pursued if (a) the hosted-RPC probes in §6 all fail the JS-tracer test, **and** (b) the project needs safe mode rather than accepting private-mempool unsafe mode. For a testnet demo, unsafe mode against a hosted Debug-API RPC is strictly cheaper.

---

## 6. Alternative endpoints (read-only status — none provisioned or probed live)

| Endpoint | Claim | Status |
|---|---|---|
| **Alchemy Pharos RPC** | Alchemy blog (2026-03-11, "Pharos support is live"): "Full API coverage including WebSockets, RPC APIs, and **Debug API**" | **UNVERIFIED.** No API key was provisioned in this phase and no probe was run. The claim says "Debug API" without stating JS-tracer support; Alchemy's Debug API on other chains does support JS tracers, but that is not a Pharos fact. **First probe to run in Phase 2** (cheapest path to a possible safe mode). |
| **ZAN RPC** | Listed on the Pharos docs RPC page; the Jovay precedent uses a paid ZAN plan for Rundler because "the free tier has rate limits that are insufficient for running Rundler in a production environment" | **UNVERIFIED.** Debug-method availability on ZAN's Pharos endpoint is unknown. Probe `debug_traceCall` with a JS tracer before committing. |
| **Nirvana RPC** | Listed on the Pharos docs RPC page | **UNVERIFIED.** Same probe required. |
| **GetBlock Pharos** | GetBlock docs list a Pharos surface including "the `debug_*` trace namespace" | **UNVERIFIED, third-party.** A docs claim only; needs a provisioned endpoint + live JS-tracer probe. |
| **Third-party managed node (e.g. Argusnodes)** | Advertises Pharos full/archive nodes with "Debug and trace methods … on for full nodes too" | **UNVERIFIED, third-party, paid.** Same probe required; also a vendor dependency. |
| **Public RPC `https://atlantic.dplabs-internal.com`** | — | **VERIFIED ABSENT** (§3). Cannot be used by any bundler. |

**Probe procedure for any candidate endpoint (Phase 2, read-only, no key material in chat):**

```bash
# 1. callTracer — should answer if Debug API is on at all
curl -s <ENDPOINT> -H 'Content-Type: application/json' -d \
 '{"jsonrpc":"2.0","id":1,"method":"debug_traceCall","params":[{...},"latest",{"tracer":"callTracer"}]}'
# 2. Minimal JS tracer — the decisive test
curl -s <ENDPOINT> -H 'Content-Type: application/json' -d \
 '{"jsonrpc":"2.0","id":2,"method":"debug_traceCall","params":[{...},"latest",{"tracer":"{fault:function(){},step:function(){},result:function(){return {};}}"}]}'
# 3. Only if (2) answers: point Rundler (safe mode) at the endpoint and run the round-trip.
```

Record the exact error string for (2) if it fails — "tracer not supported" vs "method not available" vs rate-limit distinguishes a node limitation from a plan limitation.

---

## 7. Requirements checklist (for the Phase 2 operator)

| # | Requirement | Status today |
|---|---|---|
| R1 | An RPC endpoint that answers `debug_traceCall` with `callTracer` | ❌ Public RPC: no. ⏳ Alchemy/ZAN/Nirvana/GetBlock/self-hosted: unprobed |
| R2 | An RPC endpoint that answers `debug_traceCall` with a **JS tracer** | ❌ No known endpoint; Pharos docs state `callTracer`-only |
| R3 | Endpoint rate limits sufficient for Rundler polling + per-UserOp simulation (public RPC is 500 req / 5 min — far too low for a bundler) | ❌ Public RPC: insufficient by design. ⏳ Dedicated endpoint: to be confirmed with the vendor |
| R4 | `eth_getLogs` range adequate for `UserOperationEvent` tracking | ⚠️ Public RPC caps at <1,000 blocks; keep bundler lookback ≤100 blocks |
| R5 | Self-hosted node config exposing debug methods | ❌ No debug/tracer keys in the public `full.conf`; node binary behaviour untested |
| R6 | Bundler able to run without any Debug API (unsafe/private-mempool mode) | ✅ Rundler `ENABLE_UNSAFE_FALLBACK=true`; Alto `--safe-mode false` — available now, with the documented trust trade-off |

---

## 8. Sources

- Live probe §3 (this report, 2026-12-07, public RPC, read-only).
- Pharos JSON-RPC methods page, fetched 2026-12-07 (debug/trace sections, incl. `debug_traceCall` "Currently only `"callTracer"` is supported", `trace_filter` 500-block cap, "disabled by default" notes).
- PharosNetwork/resources `conf/full.conf` (fetched 2026-12-07, 48 lines, no debug/tracer keys) and node image `pharos_community_v0.12.2` (via Posthuman node guide).
- Node hardware guidance: official validator-requirements docs as cited by third-party operator guides (32 cores / 256 GB / 5 TB SSD / 0.5 Gbps / ulimit 10M).
- Alchemy blog 2026-03-11 (Debug API claim for Pharos — claim only, unprobed).
- Pimlico Alto self-host guide (safe mode needs `debug_traceCall` with JavaScript tracers).
- Rundler internals (JS tracer via `debug_traceCall`; `TRACER_TIMEOUT` 10 s default).
- `docs/BUNDLER.md` §3/§3.1, `PHASE_8_READINESS_AUDIT.md` §4 (prior probes).
