# Bundler Compatibility Matrix — Pharos Atlantic Testnet (Phase 8.1, Sergeant 3)

**Date:** 2026-12-07 · **Scope:** audit + research + read-only RPC verification. No deployment, no transactions, no private keys, no code changes to contracts or SDK.
**Network:** Pharos Atlantic Testnet ONLY (chain ID 688689). Mainnet strictly prohibited.
**Blockers addressed:** B4 (no public bundler), B5 (no `debug_traceCall` on public RPC).
**Supersedes:** `docs/BUNDLER.md` §5.1 chain-spec values (the `block_gas_limit = 80000000` placeholder is contradicted by live measurement — see §2).

---

## 1. Verdict (one paragraph)

**No bundler runs in ERC-7562 safe mode against any currently known Pharos Atlantic endpoint, because both candidate bundlers enforce the validation rules with a JavaScript tracer passed to `debug_traceCall`, and Pharos documents — and the live public endpoint confirms by absence — that only the `callTracer` is supported.** Rundler v0.10.1 and Alto are both *feasible* as self-hosted bundlers on Atlantic **only in unsafe / private-mempool mode** (Rundler `ENABLE_UNSAFE_FALLBACK=true`, Alto `--safe-mode false`), where the operator accepts UserOps solely from its own trusted app and forgoes tracer-enforced opcode/storage checks. Safe mode becomes possible only if an RPC endpoint is found or built that accepts a JavaScript tracer — today that is an open, unverified item, not a capability. Do **not** assume an Ethereum bundler works on Pharos without the live test in §7.

---

## 2. Measured chain facts (live read-only probes, 2026-12-07)

All calls are read-only JSON-RPC `POST`s to `https://atlantic.dplabs-internal.com`. No transaction was sent, no key was used.

> **Re-verification note (2026-12-12):** a read-only probe on chain
> 688689 at block 34,494,866 again measured `eth_gasPrice` 10 gwei
> against a 1 gwei base fee — the same 10× divergence recorded in
> M3/M5 below. No transaction was sent and no key was used; the
> 2026-12-07 measurements below remain the dated record.

| # | Probe | Result |
|---|---|---|
| M1 | `eth_chainId` | `"0xa8231"` = **688689** ✅ (re-confirms Phase 8 audit C1) |
| M2 | `eth_blockNumber` | `0x208a7d0` = **34,121,680** at probe time; chain live, producing blocks |
| M3 | `eth_getBlockByNumber` `latest` | `gasLimit 0x3b9aca00` = **1,000,000,000**; `gasUsed 0x0`; `baseFeePerGas 0x3b9aca00` = **1 gwei**; `timestamp 0x6b169497` |
| M4 | `eth_maxPriorityFeePerGas` | `0x0` — priority fee is zero at probe time |
| M5 | `eth_gasPrice` | `0x2540be400` = **10 gwei** (note: 10× the measured base fee; the docs' own example shows the same `0x2540be400` value — do not treat `eth_gasPrice` as the base fee) |
| M6 | `eth_feeHistory` 4 blocks | baseFee flat `0x3b9aca00` (1 gwei), rewards all `0x0`, `gasUsedRatio` all `0.0` — empty blocks at probe time |
| M7 | `debug_traceCall` (`callTracer`) | Error **`-32012`: `Method "debug_traceCall" is not available on this public endpoint.`** (traceId `1a250347df15b875`) — B5 re-confirmed live |
| M8 | `eth_getCode` EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | **16,035 bytes** ✅ |
| M9 | `eth_getCode` SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` | **451 bytes** ✅ |
| M10 | `eth_getLogs` UserOperationEvent, last 500 blocks (correct topic `0x49628fd1…1419f`, blocks 34,121,237–34,121,736) | **0 events** — EntryPoint deployed but idle recently (re-confirms the 999-block finding; note the public RPC rejects log ranges of ≥1,000 blocks with `param error; The block range is too large`, and the docs cap `trace_filter` at 500 blocks) |
| M11 | Last 10 blocks `gasUsed` | All `0`, all 0 transactions — the chain was idle at probe time; no non-empty block was available to measure a real-world max `gasUsed` |

### 2.1 Corrected Rundler chain-spec values (measured only)

`docs/BUNDLER.md` §5.1 carried Jovay-tutorial placeholders. The corrected file — **measured values only; anything unmeasured is marked, not guessed**:

```toml
name = "PharosAtlantic"
id = 688689
# MEASURED live 2026-12-07 (M3): eth_getBlockByNumber latest gasLimit 0x3b9aca00.
block_gas_limit = 1000000000
# UNMEASURED — DO NOT DEPLOY with a copied value. The Jovay tutorial's
# 16777216 is a Jovay value, not a Pharos measurement. Rundler >= v0.10.0
# uses transaction_gas_limit for bundle limits (release v0.10.0, #1193),
# so this field must be filled from a measurement before any bundler runs.
# See ATLANTIC_BUNDLER_FEASIBILITY.md §4 for how it can be measured.
transaction_gas_limit = <UNMEASURED — fill from measurement, never copy>
chain_history_size = 1   # tutorial value; remove/raise for production (see §5)
```

**Why the block limit alone does not settle bundling:** a bundle is a *single transaction*. Rundler's default bundle caps are ratios of the block limit (`TARGET_BUNDLE_BLOCK_GAS_LIMIT_RATIO` 0.5, `MAX_BUNDLE_BLOCK_GAS_LIMIT_RATIO` 0.9) — against a 1e9 block limit that would allow bundles up to 900M gas. If Atlantic's per-transaction limit is far below that (the Jovay value 16,777,216 is the only neighbouring data point, and it is *not* a Pharos fact), every such bundle would be rejected at submission. Until the per-tx limit is measured, bundle gas must be capped far below the block limit (Rundler's own default `max_bundle_execution_gas` is 10,000,000 — a Rundler default, not a Pharos measurement — is the sane interim test-only ceiling).

### 2.2 Per-transaction gas limit — measurement status: UNMEASURED

What was tried, honestly:

| Attempt | Result |
|---|---|
| `eth_estimateGas` simple transfer with `gas: 0x3b9aca00` (1e9) | Returned `0x6f36` (28,454) — an *estimate*, not a limit test; it says nothing about the max tx gas. (The 28,454 figure for a nominally 21,000-gas transfer is itself unexplained and is not relied on.) |
| `eth_call` with `gas: 0x35a4e900` (900M) and `gas: 0x47868c00` (1.2e9, above the block limit) | Both returned normally (`balanceOf` = 0). `eth_call` gas is a *simulation* cap, not a transaction limit — **this proves nothing about the per-tx limit** and must not be cited as proof. |
| Max `gasUsed` over recent blocks | All sampled blocks empty (M11) — no signal. |
| Pharos docs (gas-model page, JSON-RPC page) | No per-transaction gas limit is published in any official doc read. |

**How it can be measured (Phase 2 live test, requires an authorized funded testnet key — NOT this phase):** submit a real transaction whose gas limit is stepped upward (or a bundle whose gas is stepped upward) and observe the first rejection; the boundary is the per-tx limit. No read-only method settles it. Any chain-spec value used before that measurement is an assumption and must be labelled as such.

---

## 3. Bundler candidates — compatibility matrix

### 3.1 Head-to-head

| Item | Rundler v0.10.1 (Alchemy, Rust) | Alto (Pimlico, TypeScript) |
|---|---|---|
| Repo | `github.com/alchemyplatform/rundler` | `github.com/pimlicolabs/alto` |
| Image / install | Docker `alchemyplatform/rundler:v0.10.1` | Build from source (Node.js 24, pnpm, Foundry) or Docker; no pinned version is prescribed here — verify at install time (Pimlico docs self-host guide is current; third-party guides cite Alto 1.2.8; an older npm `0.0.21` line is reported to have a safe-mode simulation bug — do not pin to it without checking) |
| Licence | LGPL-3.0 (library) / GPL-3.0 (binaries) — RESOLVED Phase 8.3 (Phase 8.2 finding N1: GitHub repo page lists LGPL-3.0; README states library = LGPL-3.0, binaries = GPL-3.0). The earlier "Apache-2.0" in `docs/BUNDLER.md` §5 was wrong and is corrected there. | GPL-3.0 |
| EntryPoint versions | v0.6 / v0.7 only (v0.10.1 README — the "v0.6–v0.9" claim traces to a secondary article and is NOT reproduced for the pinned version, Phase 8.2 finding N4). v0.7 supported; disable v0.6 (`DISABLE_ENTRY_POINT_V0_6=true`) | v0.6, v0.7, v0.8, v0.9 + EIP-7702 UserOps (EIP-7702 on by default; `--eip-7702-support false` to reject — **EIP-7702 support on Pharos itself is UNVERIFIED**, so the flag should be off until proven) |
| Bundler JSON-RPC served | `eth_sendUserOperation`, `eth_estimateUserOperationGas`, `eth_getUserOperationByHash`, `eth_getUserOperationReceipt`, `eth_supportedEntryPoints`, `eth_chainId` (Rundler default port 3000; metrics 8080) | Same ERC-4337 bundler JSON-RPC surface, plus `pimlico_*` and `debug_bundler_*` methods |
| Simulation mechanism | `debug_traceCall` with a **JavaScript tracer** compiled into the binary (TypeScript-authored, passed as a string parameter) | Safe mode: `debug_traceCall` with a **JavaScript tracer**; unsafe mode: no tracer |
| Safe-mode requirement | JS-tracer `debug_traceCall` | JS-tracer `debug_traceCall` |
| Pharos public RPC | ❌ FAILS safe mode (no `debug_traceCall` at all, M7) | ❌ FAILS safe mode (no `debug_traceCall` at all, M7) |
| Pharos node with debug enabled (docs) | ❌ FAILS safe mode — docs state **only `callTracer` is supported** where debug is enabled (JSON-RPC methods page, `debug_traceCall` §: "Currently only `"callTracer"` is supported"); a JS tracer is not a `callTracer` | ❌ FAILS safe mode for the same reason |
| Self-hosted Pharos node (actual binary) | **UNVERIFIED** — the node's JS-tracer support has not been tested; the public `full.conf` (PharosNetwork/resources) contains **no debug/tracer configuration keys at all**, so there is no documented switch to enable it (see `DEBUG_RPC_REQUIREMENTS.md` §4) | **UNVERIFIED** — same |
| Alchemy Pharos RPC (Debug API claim) | **UNVERIFIED** — Alchemy blog (2026-03-11) claims "Full API coverage including WebSockets, RPC APIs, and **Debug API**" for Pharos; no provisioned endpoint has been tested, and the claim does not state JS-tracer support | **UNVERIFIED** — same |
| Unsafe / private-mempool mode | ✅ `ENABLE_UNSAFE_FALLBACK=true` — falls back to unsafe simulation when the tracer fails; usable only when all UserOps come from trusted sources | ✅ `--safe-mode false` — skips ERC-7562 checks; Pimlico docs state this explicitly for RPCs without `debug_traceCall` and only when the bundler accepts UserOps from trusted sources |
| Reputation / stake defaults | `MIN_STAKE_VALUE` default **1 ETH**, `MIN_UNSTAKE_DELAY` default **1 day (86,400 s)** (v0.10.0 adjusted the default to 1 day); the Jovay tutorial sets both to `0` and its own production note says to **remove** them before production | Reputation manager per ERC-7562; safe-mode-off removes the tracer check but reputation/throttling still apply per config |
| Chain-spec needed | Yes — custom TOML (Atlantic is not a hardcoded network) | Chain config via CLI flags / config file; no hardcoded Atlantic support |
| P2P mempool | No other Atlantic bundlers exist — effectively a **private mempool**; UserOps must be submitted directly to this instance; no redundancy unless a second instance is run | Same |
| Verdict for Atlantic | **Feasible only in unsafe/private-mempool mode** until a JS-tracer endpoint exists | **Feasible only in unsafe/private-mempool mode** until a JS-tracer endpoint exists |

### 3.2 Recommendation

**Rundler v0.10.1 is the default choice** (same as `docs/BUNDLER.md` §5): it is the bundler behind Alchemy's hosted service, whose Pharos RPC is also the most plausible Debug-API endpoint, keeping the stack to one vendor; it is a single static binary (no Node toolchain at runtime); and its chain-spec + env-var configuration is fully file-driven. **Choose Alto only if** the team prefers a TypeScript codebase it can patch for Pharos-specific behaviour (e.g. the charge-by-`gas_limit` economics, or a custom tracer shim) — that patchability is Alto's only material advantage here, and it does not remove the JS-tracer blocker.

**Not recommended:** Stackup-bundler (v0.6-era, unmaintained for this purpose), Etherspot Skandha (no Pharos support, no advantage), direct `handleOps` as a delivery path (bypasses simulation, estimation and reputation; one-off diagnostic only — see `ENTRYPOINT_INTEGRATION_READINESS.md` §7).

---

## 4. Exact RPC methods each bundler requires from its node

"Required" = the bundler cannot operate without it. "Safe-mode only" = needed only for ERC-7562 simulation. Status is against the **public** Atlantic RPC (measured M7 + docs) and against a **hypothetical debug-enabled Pharos node** (docs only).

| Node method | Rundler | Alto | Public RPC | Debug-enabled Pharos node (docs) |
|---|---|---|---|---|
| `eth_chainId` | Required | Required | ✅ (`0xa8231`) | ✅ |
| `eth_blockNumber` | Required (polling) | Required | ✅ | ✅ |
| `eth_getBlockByNumber` | Required | Required | ✅ | ✅ |
| `eth_getCode` | Required | Required | ✅ | ✅ |
| `eth_call` | Required (`simulateValidation` via EntryPoint) | Required | ✅ | ✅ |
| `eth_estimateGas` | Required (preVerification / bundle gas) | Required | ✅ | ✅ |
| `eth_gasPrice` | Required | Required | ✅ (10 gwei measured) | ✅ |
| `eth_maxPriorityFeePerGas` | Required | Required | ✅ (`0x0`) | ✅ |
| `eth_feeHistory` | Required (fee estimation) | Required | ✅ | ✅ |
| `eth_getBalance` | Required (paymaster/builder balances) | Required | ✅ | ✅ |
| `eth_getTransactionCount` | Required (builder nonce) | Required | ✅ | ✅ |
| `eth_getLogs` | Required (UserOperationEvent tracking) | Required | ✅ but range-capped (<1,000 blocks; `trace_filter` capped at 500) | ✅ |
| `eth_getTransactionByHash` / `eth_getTransactionReceipt` | Required (bundle tracking) | Required | ✅ | ✅ |
| `eth_sendRawTransaction` | Required (submit bundles) | Required | ✅ (method exists; **not tested — sending a tx is out of scope for this phase**) | ✅ |
| `eth_getStorageAt` | Used (reputation / stake reads) | Used | ✅ | ✅ |
| `debug_traceCall` + `callTracer` | Not sufficient | Not sufficient | ❌ `-32012` not available | ✅ (only tracer supported) |
| `debug_traceCall` + **JS tracer** | **Required for safe mode** | **Required for safe mode** | ❌ | ❌ **docs: only `callTracer` supported** |
| `debug_traceCall` + `prestateTracer` | Not required by either bundler | Not required | ❌ | ❌ (not listed as supported) |
| `trace_*` (`trace_filter` etc.) | Not required | Not required | ❌ disabled on public RPC | Docs list `trace_filter` (500-block cap) — availability on a self-hosted node unverified |
| `txpool_*` | Not required | Not required | ❌ not on public RPC | Unverified |
| `eth_subscribe` / websockets | Optional (block stream; polling fallback exists) | Optional | WSS endpoint exists (`wss://atlantic.dplabs-internal.com`) — subscription behaviour untested | Unverified |

**The decisive row is `debug_traceCall` + JS tracer.** Everything else the bundlers need is ordinary `eth_*` surface that Pharos serves. The blocker is exactly one capability, and it is the capability the Pharos docs explicitly withhold ("Currently only `callTracer` is supported").

---

## 5. Rundler configuration for Atlantic (corrected, test-only)

Docker Compose adapted from `docs/BUNDLER.md` §5.2, with the corrections from this phase. **Test-only values are labelled; nothing here is production config.**

```yaml
services:
  rundler:
    image: alchemyplatform/rundler:v0.10.1
    command: node
    ports:
      - "3000:3000"   # bundler JSON-RPC
      - "8080:8080"   # metrics
    volumes:
      - /path/to/pharos-atlantic.toml:/chain.toml
    environment:
      - RUST_LOG=INFO
      - CHAIN_SPEC=/chain.toml
      # *** MUST be an RPC endpoint with the Debug API enabled ***
      # NOT the public RPC (M7: -32012). Candidates: Alchemy Pharos
      # endpoint (Debug API claimed, UNVERIFIED) or a self-hosted
      # Pharos node (JS-tracer support UNVERIFIED).
      - NODE_HTTP=https://<pharos-atlantic-with-debug-api>/<key>
      # Builder EOA key — testnet-only, faucet-funded PHRS.
      # NEVER a mainnet key, NEVER the prize/claim key.
      - BUILDER_PRIVATE_KEY=${BUILDER_PRIVATE_KEY}
      - DISABLE_ENTRY_POINT_V0_6=true
      - SIGNER_PRIVATE_KEYS=${BUILDER_PRIVATE_KEY}
      # UNSAFE FALLBACK IS REQUIRED on Pharos today (no JS tracer
      # anywhere known). This is a conscious, documented weakening:
      # it is acceptable ONLY for a private mempool whose UserOps all
      # come from the project's own trusted app. Remove it the day a
      # JS-tracer endpoint exists, and re-enable safe mode then.
      - ENABLE_UNSAFE_FALLBACK=true
      - USER_OPERATION_EVENT_BLOCK_DISTANCE=100
      - USER_OPERATION_EVENT_BLOCK_DISTANCE_FALLBACK=100
      # TEST-ONLY weakenings carried from the Jovay tutorial. Remove
      # all three before any production use; with them removed the
      # defaults apply (min stake 1 ETH, min unstake delay 1 day) and
      # the GasPass paymaster MUST be staked (see
      # ERC7562_COMPATIBILITY_REPORT.md §5).
      - MIN_STAKE_VALUE=0
      - MIN_UNSTAKE_DELAY=0
      - POOL_CHAIN_POLL_INTERVAL_MILLIS=1000
      # INTERIM bundle cap until the per-tx gas limit is measured
      # (§2.2): keep bundles small. 10,000,000 is Rundler's own
      # default max_bundle_execution_gas — a Rundler default, NOT a
      # Pharos measurement. Do not raise it without the §2.2 measurement.
      - BUILDER_MAX_BUNDLE_EXECUTION_GAS=10000000
```

Alto equivalent (for the record; Rundler remains the default):

```bash
alto \
  --entrypoints 0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
  --rpc-url https://<pharos-atlantic-with-debug-api>/<key> \
  --executor-private-keys ${EXECUTOR_PRIVATE_KEY} \
  --utility-private-key ${UTILITY_PRIVATE_KEY} \
  --safe-mode false \
  --eip-7702-support false
# --safe-mode false is required on Pharos today (no JS tracer anywhere
# known) and is acceptable ONLY for a private mempool. Re-enable safe
# mode the day a JS-tracer endpoint exists.
```

---

## 6. SDK bundler interface — what it assumes, and where it breaks

`sdk/src/bundler.ts` implements exactly four methods: `eth_supportedEntryPoints`, `eth_estimateUserOperationGas`, `eth_sendUserOperation`, `eth_getUserOperationReceipt`. That surface matches what Rundler/Alto serve, and the client correctly refuses to invent a bundler URL and never falls back to direct `handleOps` — **no change needed to the interface**.

Two SDK findings that belong to the bundler story (full detail in `ENTRYPOINT_INTEGRATION_READINESS.md` §6; reported here because they decide whether the first live UserOp can even be built):

1. **Estimation placeholders are below the paymaster floors.** `sdk/src/userOp.ts` substitutes `paymasterVerificationGasLimit = 100,000` / `paymasterPostOpGasLimit = 50,000` into the *estimation request*, and falls back to the same 100k/50k if estimation returns nothing. The paymaster rejects anything below `VALIDATION_GAS_FLOOR` 300,000 / `POST_OP_GAS_FLOOR` 500,000 (`PmVerificationGasTooLow` / `PmPostOpGasTooLow`). A bundler estimating against 100k/50k placeholders will simulate a validation that cannot fit in 100k gas (measured validation alone is 155,790–218,488 gas) and fail the estimate. **Fix required before the first live round-trip:** estimation placeholders and fallbacks must be ≥ 300,000 / 500,000. (Finding, not a fix in this phase — no SDK code was changed here.)
2. **No padding is correct on Pharos** — the SDK uses bundler estimates verbatim (`userOp.ts`: "never padded, the sponsor is charged by gas_limit"). Keep it that way; any bundler-side estimation margin must be tight, and policy `maxGasPerTx` caps must admit the estimated limits.

---

## 7. Live test that would settle the remaining questions (Phase 2, not this phase)

1. Provision an Alchemy Pharos Atlantic endpoint (or ZAN/Nirvana/GetBlock) and probe `debug_traceCall` with (a) `callTracer` and (b) a minimal JS tracer. Record which answers.
2. If (b) answers anywhere: run Rundler v0.10.1 in **safe mode** against it and submit a GasPass UserOp; record acceptance/rejection and the tracer verdict.
3. If (b) answers nowhere: run Rundler in unsafe-fallback mode as a **private** mempool; record the round-trip and the exact `ENABLE_UNSAFE_FALLBACK` behaviour on the GasPass validation path.
4. Measure the per-transaction gas limit (§2.2 method) and fill `transaction_gas_limit` from the measurement.
5. Measure paymaster charge vs bundler reimbursement on a real bundle (charge-by-limit economics, `docs/BUNDLER.md` §6.1) and on a reverting UserOp.
6. Measure inclusion latency to set `validationData.validUntil` (design starting point 900 s; Rundler rejects `validUntil` < 60 s away).

**Until steps 1–4 are done, no claim of "bundler works on Pharos" may be made.** The feasibility verdict in §1 is the ceiling of what the current evidence supports.

---

## 8. Sources

- Live probes M1–M11 (this report, 2026-12-07, public RPC only, read-only).
- Pharos JSON-RPC methods page (fetched 2026-12-07): `debug_traceCall` — "Currently only `"callTracer"` is supported"; "disabled by default and not available on the public RPC endpoint". `trace_filter` block range limited to 500 blocks.
- Rundler repo / Jovay tutorial (`docs.jovay.io/developer/jovay-erc4337-tutorial`): image `v0.10.1`, chain-spec fields, compose env vars, production note on removing `MIN_STAKE_VALUE` / `MIN_UNSTAKE_DELAY` / `POOL_CHAIN_POLL_INTERVAL_MILLIS` / `chain_history_size`.
- Rundler v0.10.0 release notes: "add transaction gas limit and modify CLI to use it for bundle limits" (#1193); "adjust default min_unstake_delay to 1 day (86400s)" (#1215); Monad "charge total gas limit" flag (#1191) — a neighbouring precedent for charge-by-limit chains, not a Pharos fact.
- Rundler internals (secondary analysis + DeepWiki CLI docs): JS tracer via `debug_traceCall`; defaults `MIN_STAKE_VALUE` 1 ETH, `TRACER_TIMEOUT` 10 s, `ENABLE_UNSAFE_FALLBACK` false, `max_verification_gas` 5,000,000, `max_bundle_execution_gas` 10,000,000, bundle ratios 0.5 / 0.9.
- Pimlico Alto self-host guide (`docs.pimlico.io/references/bundler/self-host`): safe mode needs `debug_traceCall` with JavaScript tracers; `--safe-mode false` when the RPC lacks it and UserOps come only from trusted sources; supports EntryPoint v0.6–v0.9 and EIP-7702.
- Alchemy blog (2026-03-11): "Pharos support is live … Full API coverage including WebSockets, RPC APIs, and Debug API" — **claim only; no endpoint provisioned or probed in this phase**.
- `docs/BUNDLER.md`, `docs/PHAROS_COMPATIBILITY.md`, `PHASE_8_READINESS_AUDIT.md` (prior phases).
