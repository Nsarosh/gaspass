# Bundler Investigation — Pharos Atlantic Testnet (Phase 3, Sergeant 3)

**Date:** 2026-12-07, updated through §11 (2026-12-13 live proof)
**Status:** Research + live read-only probes originally; §0 one-command self-hosted path and §11 live loopback-shim transport proof added 2026-12-13/14. No public bundler.
**Question:** Is there a public ERC-4337 bundler endpoint for Pharos Atlantic Testnet (chain ID 688689), and if not, how does the project run its own bundler?

---

## 0. Run a self-hosted bundler — one command

**There is no public ERC-4337 bundler for Pharos Atlantic** (§1–§2);
`execute()` needs a bundler you run yourself. Which path is yours —
stated before the commands, so the documented-but-unrun path is never
mistaken for the live-proven one:

- **Judge / reviewer:** run nothing. The live-proven transport is the
  self-hosted loopback shim, op6 (§11,
  `../evidence/bundler-live/RESULT.md`, sender spent 0) — no mempool,
  no ERC-7562 simulation, not a public bundler.
- **Developer on Atlantic testnet:** the Rundler setup below
  (`examples/bundler/`, landing page `../examples/bundler/README.md`).
  Documented and adapted to Atlantic's measured values, **not yet run
  against Atlantic** (§5, §7 open items).
- **Production / third-party ops:** not available today — safe mode
  needs a Debug-API RPC the public endpoint lacks (§3.1).

First, the read-only preflight — it catches the two failures that
otherwise surface only in container logs (wrong chain, no
`debug_traceCall`), in seconds, with no key and no transaction:

```bash
NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
  sh examples/bundler/preflight.sh
# checks eth_chainId = 0xa8231, EntryPoint code, debug_traceCall
# (callTracer), Docker presence (warning only, never a failure);
# NODE_HTTP is never printed.
```

A preflight PASS means only that the endpoint answered those
read-only checks; it does not by itself prove Rundler's simulation
tracer works on that endpoint (§3.1 caveat) — confirm in the first
smoke test. Then starting Rundler is a single command from the repo
root once you supply the two values only you can supply:

```bash
NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
BUILDER_PRIVATE_KEY='0x<testnet-only-builder-key>' \
docker compose -f examples/bundler/compose.yml up -d
```

Prerequisites, stated plainly — the command does not remove them:

1. **Docker** with the Compose plugin.
2. **`NODE_HTTP`: an Atlantic RPC endpoint with the Debug API**
   (`debug_traceCall`). The public RPC
   (`https://atlantic.dplabs-internal.com`) does not expose it (§3)
   and a bundler pointed there will not work in safe mode.
3. **`BUILDER_PRIVATE_KEY`: a funded, testnet-only builder EOA**
   (faucet PHRS) that pays for bundle transactions and is reimbursed
   by the EntryPoint. Never a mainnet key, never a prize/claim key.
4. A deployed, funded GasPass paymaster (EntryPoint deposit) for the
   ops you submit; the bundler alone sponsors nothing.

Then point the SDK at it (`bundlerUrl: 'http://127.0.0.1:3000'`; the
compose file binds loopback only) and smoke-test:

```bash
curl -s http://127.0.0.1:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'
# must return ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]
curl -s http://127.0.0.1:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
# must return 0xa8231 (688689)
docker compose -f examples/bundler/compose.yml down   # stop
```

First smoke test only: if safe-mode simulation cannot run against
your endpoint yet, layer the explicit, time-boxed override — still
one command, loopback-only, testnet-only:

```bash
NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
BUILDER_PRIVATE_KEY='0x<testnet-only-builder-key>' \
docker compose -f examples/bundler/compose.yml \
  -f examples/bundler/compose.smoke.yml up -d
```

That override skips ERC-7562 simulation enforcement and disables
the stake/reputation gate (§5.2 conditions); drop it before any use
beyond the first smoke test.

**Honest limits.** This Rundler path is documented, **not yet run
against Atlantic** (§5, §7 open items: Debug-API tracer support,
per-transaction gas limit, charge-by-`gas_limit` economics are
unmeasured). The bundler transport that *is* live-proven is our own
loopback shim (§11, op6, sender spent 0) — no mempool, no ERC-7562
simulation, one op per bundle, operator-run; it is not a public
bundler and not Rundler/Alto. No public/production bundler path
exists for Atlantic today, and none may be promised (§7 item 7).

## 1. Verdict (one paragraph)

**No public ERC-4337 bundler endpoint for Pharos Atlantic was found in any official or
third-party source checked on 2026-12-07.** The official Pharos docs contain no bundler,
account-abstraction, or paymaster page at all; Pimlico's full documentation (81,060 lines)
contains zero mentions of "Pharos" or "688689"; Alchemy's hosted Bundler API chain list does
not include Pharos; Stackup's and Etherspot/Skandha's published chain lists do not include
Pharos. The project must therefore **run its own bundler** (recommended: Alchemy's open-source
**Rundler**, or Pimlico's open-source **Alto**) against Atlantic. That is feasible — the
EntryPoint v0.7.0 is live and verified on-chain — but with one hard constraint proven live:
**the public Pharos RPC does not expose `debug_traceCall`**, which every ERC-4337 bundler
needs for ERC-7562 simulation. A self-hosted bundler must point at an RPC endpoint that
provides the Debug API (Alchemy's Pharos RPC advertises one) or at a self-hosted Pharos node
with debug methods enabled. It cannot run against `https://atlantic.dplabs-internal.com`.

---

## 2. What was checked (evidence of absence)

| # | Source checked | Result |
|---|---|---|
| 1 | Official Pharos docs index — https://docs.pharos.xyz/llms.txt (~180 pages, crawled 2026-12-07 03:21 UTC) | **No page** on bundlers, account abstraction, paymasters, sponsored transactions, or `eth_sendUserOperation`. The tooling section lists only RPC providers (ZAN, Alchemy, Nirvana), block explorers, indexers, oracles, wallets, and cross-chain infra. |
| 2 | Official Pharos JSON-RPC methods page — https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md (3,507 lines) | Documents standard `eth_*` methods plus `debug_*`/`trace_*` methods. **No `eth_sendUserOperation`, `eth_estimateUserOperationGas`, `eth_getUserOperationByHash`, or `eth_supportedEntryPoints`** anywhere on the page — those are bundler methods, not node methods, and no Pharos node exposes them. |
| 3 | Pimlico full documentation — https://docs.pimlico.io/llms-full.txt (81,060 lines, crawled 2026-12-07 03:46 UTC) | Text search for `Pharos` → **0 hits**. Text search for `688689` → **0 hits**. Pimlico's hosted bundler/paymaster does not list Pharos as a supported chain. |
| 4 | Alchemy hosted Bundler API / Account Kit chain coverage | Alchemy's Bundler (Rundler) hosted chain list, as published (SoftwareOne/Alchemy marketplace listing, crawled 2026-12-07): Ethereum, Optimism, Arbitrum, Polygon, Base, Zora, Frax, Polynomial, Shape — **Pharos is not listed**. Alchemy announces AA/gas-sponsorship support per chain in its changelog (e.g. Elysium Mainnet/Testnet, 2026-11-19); **no such announcement exists for Pharos**. Alchemy *does* support Pharos as an RPC chain (blog, 2026-03-11) — RPC support is not bundler support. |
| 5 | Stackup (Go bundler) and Etherspot Skandha (TypeScript bundler) hosted services | Published chain lists cover ~20 chains each (Ethereum, Polygon, Optimism, Arbitrum, Base, BNB, Gnosis, Avalanche, Linea, Fuse, Mantle, …). **Pharos appears in neither.** No Stackup/Skandha Pharos endpoint was found. |
| 6 | Web search — `"eth_sendUserOperation" Pharos`, `Pharos Atlantic ERC-4337 bundler public endpoint`, `Pharos bundler paymaster` | No public bundler endpoint, no hosted-bundler announcement, no community bundler URL. The only AA-related hit is a third-party explorer page (https://pharos.exploreme.pro/account-abstraction) that *indexes* UserOperations on Pharos — evidence that UserOps have been submitted on Atlantic (by someone's self-hosted bundler or by direct `handleOps` calls), **not** evidence of a public bundler endpoint. |
| 7 | Official Pharos GitHub org — https://github.com/PharosNetwork (examples repo checked in Phase 1) | No bundler, paymaster, or smart-account example or repository. The examples repo contains `block-bls-verification/`, `dapp/`, `interoperability/`, `nft/`, `skills/x402-pharos/`, `spv-verification/`, `token/`, `transaction/`, `uniswap/` only. |

**Bottom line:** the gap identified in Phase 1/2 is confirmed. There is no public bundler to
point the SDK at. The bundler is a scope item the project must operate itself.

---

## 3. Live read-only probes (2026-12-07, public RPC only)

All three calls are read-only JSON-RPC against `https://atlantic.dplabs-internal.com`.
No transaction was sent, no key was used.

| Probe | Request | Result |
|---|---|---|
| Chain ID | `eth_chainId` | `"0xa8231"` = **688689** — resolves the 688688 vs 688689 docs discrepancy in favour of **688689** (the Atlantic Testnet page value). |
| EntryPoint code | `eth_getCode` on `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | Returns full runtime bytecode (Solidity 0.8.23 build, `ipfs` metadata hash present). The bytecode contains the v0.7 error strings `AA31 paymaster deposit too low`, `AA32 paymaster expired or not due`, `AA33 reverted`, `AA34 signature error`, `AA36 over verificationGasLimit`, `AA21 didn't pay prefund`, `AA25 invalid account nonce`, `AA92 internal call only`, and references the canonical SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`. **EntryPoint v0.7.0 is live on Atlantic.** |
| `debug_traceCall` | `debug_traceCall` with `{tracer: "callTracer"}` | **Error `-32012`: `Method "debug_traceCall" is not available on this public endpoint.`** This matches the docs note on the JSON-RPC page ("This method is disabled by default and not available on the public RPC endpoint") and is now proven live. |

### 3.1 Why the `debug_traceCall` result decides the bundler setup

Every production ERC-4337 bundler simulates each incoming UserOp before accepting it into
its mempool, to enforce the ERC-7562 validation rules (banned opcodes, storage-access rules,
reputation). That simulation is done with `debug_traceCall` over the validation phase.
Without it a bundler cannot tell whether a UserOp's validation reads forbidden storage or
uses banned opcodes, and cannot safely accept UserOps at all:

- **Rundler** — requires an EVM RPC endpoint supporting trace calls ("Local operation
  requires an EVM RPC endpoint supporting trace calls", Rundler deployment notes).
- **Alto (Pimlico)** — requires `debug_traceCall` for simulation in safe mode.
- **Stackup-bundler / Skandha** — use `debug_traceCall` with a custom JS tracer to check
  forbidden opcodes during simulation.

The Pharos docs additionally state that where debug methods *are* enabled, **only the
`callTracer` is supported** — no custom JS tracer, no `prestateTracer`. Bundlers that rely
on a custom JS tracer for ERC-7562 opcode-level checks will need their simulation path
checked against this limitation (Rundler ships its own tracer logic; verify in the
Phase 2 live test that Rundler's simulation works against the chosen RPC — do not assume
it from this document).

**Consequence:** the bundler's `NODE_HTTP` must **not** be the public RPC. It must be an
endpoint with the Debug API enabled. Candidates, in order of preference:

1. **Alchemy Pharos RPC** — Alchemy's "Pharos support is live" post (2026-03-11,
   https://www.alchemy.com/blog/pharos-support-is-live-on-alchemy) states "Full API
   coverage including WebSockets, RPC APIs, and **Debug API**". An Alchemy API key gives a
   Pharos Atlantic endpoint with debug methods. This is the lowest-effort path and is
   consistent with the Jovay precedent (see §5), where the tutorial uses a ZAN RPC with a
   paid plan because "the free tier has rate limits that are insufficient for running
   Rundler in a production environment".
2. **ZAN / Nirvana RPC** — listed on the Pharos docs RPC page
   (https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md). Debug-method availability
   on their Pharos endpoints is **unverified** — check before committing to one.
3. **Self-hosted Pharos node** with debug methods enabled — full control, highest ops
   burden; the docs note debug methods are "disabled by default", so the node must be
   started with them explicitly enabled.

Whichever is chosen, the Phase 2 live test must confirm `debug_traceCall` (and the tracer
the bundler needs) actually answers on that endpoint before the bundler is relied on.

---

## 4. What a local bundler needs (Atlantic-specific checklist)

| Requirement | Value for Atlantic | Source |
|---|---|---|
| Chain ID | **688689** (`0xa8231`) | Live `eth_chainId` probe, §3; Atlantic Testnet page |
| EntryPoint v0.7.0 | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | Live `eth_getCode` probe, §3; Canonical Contracts page |
| SenderCreator v0.7.0 | `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` | Canonical Contracts page; referenced in EntryPoint bytecode (§3) |
| RPC (node) URL | An endpoint **with Debug API** — NOT the public `https://atlantic.dplabs-internal.com` (no `debug_traceCall`) | Live probe, §3; Alchemy blog for the Debug-API claim |
| Builder (bundle-submitter) key | A funded EOA holding PHRS, used only to pay for bundle transactions (`handleOps` calls). **Testnet-only key, funded from the faucet, never a mainnet or prize key.** The bundler pays the bundle gas up front and is reimbursed from the paymaster/account deposits by the EntryPoint. | Standard ERC-4337 bundler economics |
| EntryPoint version flag | v0.7 only — disable v0.6 (`DISABLE_ENTRY_POINT_V0_6=true` in Rundler) since Atlantic's canonical EntryPoint is v0.7.0 | Canonical Contracts page |
| Bundler RPC port | Local JSON-RPC on `http://localhost:3000` (Rundler default) exposing `eth_sendUserOperation`, `eth_estimateUserOperationGas`, `eth_getUserOperationByHash`, `eth_getUserOperationReceipt`, `eth_supportedEntryPoints`, `eth_chainId` | Rundler docs / Jovay tutorial |
| Chain spec (Rundler) | A chain-spec TOML naming the chain and its gas limits (see §5) | Rundler CLI docs |
| Paymaster | The project's own `GasPassPaymaster`, deployed and funded with PHRS via `EntryPoint.depositTo` (see ARCHITECTURE.md §1.3, §3.4) | Project design |

---

## 5. Recommended setup: Rundler (self-hosted, Docker)

Rundler is Alchemy's open-source ERC-4337 bundler (Rust, LGPL-3.0
library / GPL-3.0 binaries — see `COPYING.LESSER` / `COPYING` in the
Rundler repo; corrected Phase 8.3 from the earlier "Apache-2.0" claim,
Phase 8.2 finding N1),
https://github.com/alchemyplatform/rundler). It supports EntryPoint v0.6 and v0.7, runs as a
single `node` process (Pool + Builder + RPC) or as distributed services, and is the bundler
behind Alchemy's hosted Bundler API. The setup below is adapted from the published,
working Jovay tutorial for deploying Rundler on another chain that — like Pharos — has a
canonical EntryPoint v0.7.0 at the same address
(https://docs.jovay.io/developer/jovay-erc4337-tutorial). Only the chain-specific values
have been changed to Atlantic's; **nothing here has been run against Atlantic yet** — the
Phase 2 live test must execute it. Version note (Phase 8.2, N6): `v0.10.1` is one
minor behind the released `v0.11.0`; re-decide the pin (v0.10.1 vs v0.11.0) at install
time, and re-check EntryPoint compatibility then — v0.10.1 supports EP v0.6/v0.7 only
per its own README.

### 5.1 Chain configuration file — `pharos-atlantic.toml`

Shipped as `examples/bundler/pharos-atlantic.toml` (the §0 one-command
path mounts it read-only); reproduced here as the record of its values.

```toml
name = "PharosAtlantic"
id = 688689
# Block gas limit: MEASURED live on Atlantic (Phase 8.2, §1.1 #3):
# `eth_getBlockByNumber` returns gasLimit 0x3b9aca00 = 1,000,000,000.
# Per-transaction gas limit: UNMEASURED — no value is published in the
# official docs and none has been probed; do NOT copy the old Jovay
# placeholder (16,777,216) or any other unmeasured number here. Measure
# it in the Phase 2 live test before writing a chain-spec that uses it.
# (Corrected Phase 8.3 from the contradicted placeholders
# block_gas_limit = 80000000 / transaction_gas_limit = 16777216,
# Phase 8.2 finding N2.)
block_gas_limit = 1000000000
# transaction_gas_limit = UNMEASURED (see above — leave unset until measured)
chain_history_size = 1
```

> `chain_history_size = 1` limits how far back Rundler looks for on-chain events and
> reduces RPC request frequency; the Jovay tutorial recommends removing it (or raising it)
> for production. For Atlantic the public RPC's 500 req / 5 min limit is a further reason
> to keep RPC traffic low — and a further reason to use a dedicated (Alchemy/ZAN) endpoint
> rather than the public one.

### 5.2 Docker Compose — `compose.yml`

Shipped as `examples/bundler/compose.yml` (safe mode, loopback-only
binds, required `NODE_HTTP`/`BUILDER_PRIVATE_KEY` env) plus the
explicit smoke-test override `examples/bundler/compose.smoke.yml`;
the inline version below is the original record, including the
unsafe-fallback conditions that the override encodes.

```yaml
services:
  rundler:
    image: alchemyplatform/rundler:v0.10.1
    command: node
    ports:
      # Bundler JSON-RPC (eth_sendUserOperation, ...)
      - "3000:3000"
      # Metrics
      - "8080:8080"
    volumes:
      - ./pharos-atlantic.toml:/chain.toml:ro  # shipped: examples/bundler/
    environment:
      - RUST_LOG=INFO
      - CHAIN_SPEC=/chain.toml
      # *** MUST be an RPC endpoint with the Debug API enabled ***
      # (e.g. Alchemy Pharos Atlantic endpoint). NOT the public RPC.
      - NODE_HTTP=https://<pharos-atlantic-with-debug-api>/<key>
      # Builder EOA key — testnet-only, faucet-funded PHRS.
      # NEVER a mainnet key, NEVER the prize/claim key.
      - BUILDER_PRIVATE_KEY=${BUILDER_PRIVATE_KEY}
      - DISABLE_ENTRY_POINT_V0_6=true
      - SIGNER_PRIVATE_KEYS=${BUILDER_PRIVATE_KEY}
      # ⚠️ EXPERIMENTAL, TIME-BOXED TESTNET INTEGRATION-TEST MODE ONLY
      # (Phase 8.2 architecture decision §3; UNSAFE_MODE_THREAT_MODEL.md
      # §A.7): ENABLE_UNSAFE_FALLBACK=true skips ERC-7562 simulation
      # enforcement, and MIN_STAKE_VALUE=0 / MIN_UNSTAKE_DELAY=0 disable
      # the stake/reputation gate. This compose as shown is a documented,
      # time-boxed deviation for a first UserOp smoke test — NOT the
      # steady state, NOT a production design, and never to be presented
      # as one. Conditions: bundler reachable only from the trusted app
      # (localhost / firewall / private network); testnet-only key, small
      # float, small deposit sized to the demo; nonzero caps on every
      # policy axis; stake restored before any repeated use; bundler-log
      # monitoring + deposit reconciliation; safe mode re-tested the day
      # any endpoint answers `debug_traceCall` with a JavaScript tracer,
      # and unsafe mode retired that day. Remove the three lines above
      # (falling back to Rundler's defaults: stake ≥ 1 ETH-equivalent,
      # 1-day unstake delay, safe-mode simulation) before any use beyond
      # the first smoke test.
      - ENABLE_UNSAFE_FALLBACK=true
      - USER_OPERATION_EVENT_BLOCK_DISTANCE=100
      - USER_OPERATION_EVENT_BLOCK_DISTANCE_FALLBACK=100
      - MIN_STAKE_VALUE=0
      - MIN_UNSTAKE_DELAY=0
      - POOL_CHAIN_POLL_INTERVAL_MILLIS=1000
```

> **Production note (from the Jovay tutorial):** remove `MIN_STAKE_VALUE`,
> `MIN_UNSTAKE_DELAY`, `POOL_CHAIN_POLL_INTERVAL_MILLIS`, and `chain_history_size`
> before any production use — they weaken the ERC-7562 stake/reputation checks.

### 5.3 Start and smoke-test

```bash
# One command from the repo root (§0); NODE_HTTP + BUILDER_PRIVATE_KEY required:
docker compose -f examples/bundler/compose.yml up -d
docker compose -f examples/bundler/compose.yml logs -f   # confirm serving

# Smoke test — must return ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]
curl -s http://localhost:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'

# Chain ID must return 0xa8231 (688689)
curl -s http://localhost:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
```

A full end-to-end test (deploy a smart account via the SenderCreator, send a UserOp through
Rundler with the GasPassPaymaster sponsoring gas, confirm `postOp` accounting) is a Phase 2
live-test item, not something this document claims.

### 5.4 Alternative: Alto (Pimlico, TypeScript, GPL-3.0)

- Repo: https://github.com/pimlicolabs/alto. Self-host guide published by Pimlico.
- Same requirements as Rundler: EntryPoint v0.7.0, a debug-capable RPC, a funded executor
  wallet, safe-mode validation against ERC-7562 rules.
- Choose Alto over Rundler only if the team prefers a TypeScript codebase (easier to patch
  for Pharos-specific behaviour, e.g. the charge-by-`gas_limit` economics) — Rundler is the
  default recommendation because it is the bundler behind Alchemy's hosted service, whose
  Pharos RPC (with Debug API) is also the recommended node endpoint, keeping the stack to
  one vendor.

### 5.5 Not recommended for this project

- **Stackup-bundler (Go)** — the original Stackup bundler release (v0.1.0) targets the old
  EntryPoint v0.6 address `0x78d4f01f56b982a3B03C4E127A5D3aFa8EBee686` era and its hosted
  service does not cover Pharos; the project would be self-hosting a less-maintained
  implementation for no benefit over Rundler/Alto.
- **Etherspot Skandha** — solid and open-source, but its published chain list (Ethereum,
  Polygon, Optimism, Arbitrum, Fuse, Mantle, Gnosis, Base, Avalanche, BNB, Linea) does not
  include Pharos, and it is commonly chosen for Nethermind-node chains; no advantage here.
- **Direct `handleOps` submission (no bundler)** — possible as a stopgap (an EOA can call
  `EntryPoint.handleOps` directly), but it bypasses mempool simulation/reputation, the
  `eth_estimateUserOperationGas` flow, and the SDK's standard bundler interface. Only for
  a one-off smoke test, never as the delivery path.

---

## 6. Pharos-specific caveats for the bundler

1. **Fee charged by `gas_limit`, not gas used (verified, gas-model page).** The bundler's
   profitability check normally assumes the EntryPoint reimburses the *actual* gas the
   bundle consumed. On Pharos the sponsor (paymaster) is charged the full declared
   `gas_limit` at inclusion. The bundler itself is still reimbursed by the EntryPoint per
   ERC-4337 settlement, but the *paymaster's* exposure per UserOp is the limit, not the
   use — which is exactly why the GasPass paymaster enforces `policy.maxGasPerTx` on the
   declared limits (ARCHITECTURE.md §2.2 step 7, Invariant IX). The bundler must not be
   configured with generous gas-limit padding: keep Rundler's gas-estimation margins
   tight, and set the policy caps so that a UserOp at the bundler's estimated limits is
   still inside `maxGasPerTx`. **Open question for the Phase 2 live test:** measure what
   the bundler is actually reimbursed vs. what the paymaster is charged on a real Atlantic
   bundle, and confirm the two match ERC-4337 expectations on this chain.
2. **Public RPC rate limit: 500 requests / 5 min; max 64 pending txs per address**
   (Atlantic Testnet page). Rundler polls the chain and simulates every UserOp — against
   the public RPC it would burn the project's rate budget and hit the pending-tx cap with
   a single builder address under load. Use a dedicated RPC endpoint (Alchemy/ZAN) and,
   under load, more than one builder address. This is also why `chain_history_size = 1`
   and a 1 s poll interval are set in §5.2.
3. **`debug_traceCall` unavailable on the public RPC; only `callTracer` where enabled**
   (§3). The bundler cannot run against the public RPC at all. Verify the chosen
   endpoint answers `debug_traceCall` *with the tracer the bundler needs* before relying
   on it.
4. **Chain ID 688689 (live-verified, §3).** One Pharos docs page (NFT guide verify
   commands) uses 688688. Any bundler, wallet, or signing config using 688688 will fail
   or, worse, produce signatures for the wrong chain. The live `eth_chainId` probe settles
   this: **688689**.
5. **No public alt-mempool for Atlantic.** Rundler/Alto normally gossip UserOps over the
   ERC-4337 P2P mempool; with no other bundlers on Atlantic, the project's bundler is
   effectively a private mempool. UserOps must be submitted directly to its RPC
   (`http://localhost:3000` / the deployed URL). There is no redundancy: if the project's
   bundler is down, no UserOp is included. Plan a second bundler instance (or a
   direct-`handleOps` fallback) for any demo that must not fail on bundler downtime.
6. **Block time / finality for the validity window.** `validationData.validUntil`
   (ARCHITECTURE.md §2.4) must be long enough to survive bundler queueing on Atlantic but
   short enough to bound the validation-vs-inclusion window. Atlantic's average block time
   is not a documented constant — measure inclusion latency in the Phase 2 live test
   before fixing the window (starting point from the design: 5–15 minutes).
7. **Gas-price behaviour.** EIP-1559 is supported; the docs' `eth_maxPriorityFeePerGas`
   example returns `0x0`. The bundler's fee estimation must be checked live — a bundler
   that assumes a non-zero priority fee (or a specific base-fee dynamic) may over- or
   under-price bundles on Atlantic.

---

## 7. Open items (for Phase 2 live testing — not resolved by this document)

1. Run Rundler against an Alchemy Pharos Atlantic endpoint (Debug API) and confirm
   `eth_supportedEntryPoints`, `eth_estimateUserOperationGas`, and a full UserOp →
   bundle → `handleOps` → `postOp` round trip with the GasPassPaymaster.
2. Confirm which tracer(s) Rundler's simulation needs on Atlantic, given the docs say
   only `callTracer` is supported where debug methods are enabled.
3. Measure Atlantic's block gas limit and per-transaction gas limit and replace the
   placeholder values in `pharos-atlantic.toml` (§5.1).
4. Measure the paymaster's actual charge vs. the bundler's reimbursement on a real
   bundle (charge-by-limit economics, §6.1) and on a reverting UserOp (griefing cost).
5. Measure bundler inclusion latency to set `validationData.validUntil` (§6.6).
6. Confirm the 64-pending-tx cap semantics for bundle transactions (per sender address?
   bundle transactions counted?) — ARCHITECTURE.md §5.5.
7. Ask Alchemy / Pimlico whether hosted bundler support for Pharos Atlantic is on their
   roadmap — a hosted endpoint would remove the self-hosting burden, but **no such
   endpoint exists today and none may be promised**.

---

## 8. Sources

- Pharos docs index: https://docs.pharos.xyz/llms.txt
- Pharos JSON-RPC methods (incl. `debug_traceCall` note): https://docs.pharos.xyz/api-and-sdk/json-rpc-methods.md
- Pharos Atlantic Testnet page (chain ID, RPC, rate limits): https://docs.pharos.xyz/getting-started/network/atlantic-testnet.md
- Pharos Canonical Contracts (EntryPoint v0.7.0, SenderCreator): https://docs.pharos.xyz/getting-started/canonical-contracts.md
- Pharos gas model (charge by `gas_limit`): https://docs.pharos.xyz/getting-started/gas-model.md
- Pharos RPC providers page: https://docs.pharos.xyz/tooling-and-infrastructure/rpc.md
- Alchemy, "Pharos support is live" (RPC + Debug API, 2026-03-11): https://www.alchemy.com/blog/pharos-support-is-live-on-alchemy
- Alchemy changelog (2026-11-19; gas sponsorship announced per-chain, e.g. Elysium — none for Pharos): https://www.alchemy.com/docs/changelog/2026/11/19
- Pimlico full docs (searched: 0 hits for "Pharos" / "688689"): https://docs.pimlico.io/llms-full.txt
- Rundler repo: https://github.com/alchemyplatform/rundler
- Rundler on a new chain, worked tutorial (Jovay): https://docs.jovay.io/developer/jovay-erc4337-tutorial
- Alto bundler repo: https://github.com/pimlicolabs/alto
- Third-party AA explorer (UserOp indexing only, not a bundler): https://pharos.exploreme.pro/account-abstraction
- Live probes (2026-12-07): `eth_chainId` → `0xa8231`; `eth_getCode` (EntryPoint) → v0.7 bytecode;
  `debug_traceCall` → error `-32012` "not available on this public endpoint".

---

## 9. SDK bundler transport: local/mock evidence (Gap 3, 2026-12-12)

> Historical section — superseded by §11 (2026-12-13 live self-hosted
> loopback-shim transport, op6). Read §11 for the current state.

The SDK `BundlerClient` (`sdk/src/bundler.ts`) implements the ERC-4337
v0.7 bundler API — `eth_supportedEntryPoints`,
`eth_estimateUserOperationGas`, `eth_sendUserOperation`,
`eth_getUserOperationReceipt` — with strict response validation,
ambiguous-submission semantics on send timeouts, and (added
2026-12-12) an error taxonomy (`classifyBundlerError`: ERC-4337 RPC
codes -32500..-32508, EntryPoint `AAxx` ranges, JSON-RPC reserved
codes → category + retryable verdict, carried in `BundlerError`
details) and exponential receipt-poll backoff
(`waitForUserOperationReceipt(..., { maxPollMs, backoffMultiplier })`;
fixed cadence preserved by default).

Evidence is **local/mock only**: `sdk/test/bundler-transport.test.ts`
(36 tests: 13 plain + 23 taxonomy cases) runs the client over real HTTP against a scriptable local
mock bundler fixture (`sdk/test/fixtures/mock-bundler.ts`) — round-trip,
malformed/non-JSON/wrong-shape responses, HTTP 429/500, send-vs-estimate
timeout ambiguity, backoff timing, transient poll errors, and the full
AA/RPC taxonomy table. **No live or public bundler was contacted and
none exists for Pharos Atlantic**; live bundler transport remains
unproven (LIMITATIONS item 6, §7 open items above unchanged). The
remaining live step is owner-gated: self-host Rundler/Alto against a
Debug-API RPC and run the §7 round trip.

---

## 10. `execute()` through a local bundler shim: real-receipt evidence (2026-12-13)

§9 proved `BundlerClient` against a scriptable mock. It did not prove
`GasPass.execute()` itself: the only execute() success paths ran
against inline fake bundlers (reservation / mandatory-reservation /
stream-checkpoint tests) whose receipts were synthesized
(`actualGasCost = gasUsed * 1 gwei`, empty `logs`, `success` copied
from the bundle transaction status), always with explicit gas limits,
so the bundler-estimation branch never ran.

That gap is now closed locally. `sdk/test/fixtures/local-bundler.ts`
is a self-hosted bundler shim: a real HTTP JSON-RPC server on
127.0.0.1 serving `eth_chainId`, `eth_supportedEntryPoints`,
`eth_estimateUserOperationGas`, `eth_sendUserOperation`,
`eth_getUserOperationReceipt`, and `eth_getUserOperationByHash`
against local anvil. Send simulates `EntryPoint.handleOps` first (a
validation failure is refused with `-32501` plus the EntryPoint
revert data, so the SDK decodes it typed), then submits the real
bundle transaction and builds the receipt from the mined
`UserOperationEvent` — sender, nonce, success, actualGasCost,
actualGasUsed and the bundle logs are read off-chain, never
synthesized. `sdk/test/bundler-execute-proof.test.ts` (5 tests)
configures the client **without** gas limits, so `execute()` runs
the full sequence identity → estimate → reserve → sign → send →
receipt poll, lands two sponsored calls (nonce 0 and 1), and
cross-checks the bundler-reported cost against independent on-chain
reads (EntryPoint event, `SpendSettled`, reservation ledger, target
state); a non-allowlisted selector is refused at send time, decodes
to `SELECTOR_NOT_ALLOWED`, and frees its reservation.

**It found a real bug.** A genuine EntryPoint receipt reports
`actualGasUsed` **above** the bundle transaction's `gasUsed`
(measured: 870,886 vs 758,594 with 100,000 `preVerificationGas`),
because `preVerificationGas` is charged but never executed. The SDK
refused such receipts as contradictory, so `execute()` against any
honest bundler would have polled a landed op until timeout. The
check is removed (the meaningful bound, `actualGasCost` vs the op's
worst case, is enforced in `executeSponsoredCall`); a regression pin
lives in `sdk/test/bughunt-sdkapp-20261212.test.ts`.

**Scope, plainly:** the shim is not Rundler/Alto — no mempool, no
ERC-7562 simulation or `debug_traceCall`, no reputation system,
fixed-limit estimation instead of simulated estimation, one op per
bundle — and it refuses every chain except anvil's 31337. This
proves the SDK's execute() transport path end to end on a local
chain. It proves nothing about a production bundler. (Superseded
2026-12-13: live self-hosted transport proven, §11 — bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool;
§7 open items for a production/public bundler unchanged;
LIMITATIONS item 6.)

## 11. Live self-hosted bundler transport on Atlantic (2026-12-13)

The §10 shim path now has a live counterpart. A loopback-only
self-hosted bundler endpoint (`sdk/examples/atlantic-bundler-live.ts`)
served the six bundler methods against Atlantic (688689) and
`GasPass.execute()` ran identity → estimate → reserve → sign →
`eth_sendUserOperation` → receipt poll over HTTP, landing a
sponsored `run(1)` UserOp (EP nonce 6, success=true,
actualGasCost 541,843 gwei; bundle tx
`0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
block 34,537,038; sender balance 0 → 0; net spend 0.000310968 PHRS
vs 0.05 cap). Full record: `evidence/bundler-live/RESULT.md`.

Scope, plainly: this is our own shim (no mempool, no ERC-7562
simulation, fixed-limit estimation, one op per bundle,
loopback-only) — not Rundler/Alto and not a public bundler. §1's
verdict stands: no public ERC-4337 bundler exists for Atlantic,
and safe-mode third-party bundling still needs a Debug-API RPC
(§3.1, §7 items 1–2 remain open for a production bundler).
