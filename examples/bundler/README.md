# Self-hosted bundler for Pharos Atlantic — start here

**There is no public ERC-4337 bundler for Pharos Atlantic**
(chain ID 688689; evidence of absence: [`docs/BUNDLER.md`](../../docs/BUNDLER.md)
§1–§2). GasPass's native rail (Track 1) needs no bundler at all. The
ERC-4337 rail needs a bundler you run yourself. This folder is that
self-host path. Pick the row that matches who you are — most readers
should run nothing:

| You are… | Do this | What it proves |
|---|---|---|
| **A judge / reviewer** | Run nothing here. Read the live op6 record: [`evidence/bundler-live/RESULT.md`](../../evidence/bundler-live/RESULT.md) (self-hosted loopback bundler, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, sender spent 0), then [`docs/BOUNDARY_PROOF.md`](../../docs/BOUNDARY_PROOF.md). | Bundler transport (`execute()` → `eth_sendUserOperation` → receipt) live-proven on Atlantic for GasPass's own op (op6). Not a public bundler, no mempool, no ERC-7562 simulation. |
| **A developer on Atlantic testnet** | Run the read-only preflight, then Rundler (below). | Your own bundler endpoint for the SDK (`bundlerUrl: 'http://127.0.0.1:3000'`). |
| **Planning production / third-party ops** | Stop: safe-mode bundling needs a Debug-API RPC the public endpoint lacks, and this Rundler path is documented, **not yet run against Atlantic** ([`docs/BUNDLER.md`](../../docs/BUNDLER.md) §5, §7). | Nothing yet — the open items are listed, not hidden. |

## Developer path (Rundler, documented — not yet run on Atlantic)

Prerequisites, plainly: Docker with the Compose plugin; an Atlantic
RPC endpoint **with the Debug API** (`debug_traceCall` — the public
RPC `https://atlantic.dplabs-internal.com` does not expose it and a
bundler pointed there will not work in safe mode); a funded,
**testnet-only** builder EOA (faucet PHRS, never a mainnet or prize
key) that pays for bundle transactions and is reimbursed by the
EntryPoint; and a deployed, funded GasPass paymaster for the ops you
submit (the bundler alone sponsors nothing).

**Step 1 — preflight (read-only, no key, no transaction).** Catches
the wrong-chain and no-Debug-API failures in seconds, before Docker:

```bash
NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
  sh examples/bundler/preflight.sh
# PASS lines + VERDICT: PASS, or a FAIL naming the exact blocker.
# NODE_HTTP is never printed (it may carry an API key). A PASS only
# proves the endpoint answered the read-only checks (Docker absence
# is a warning, not a failure); Rundler simulation still needs the
# first smoke test below.
```

**Step 2 — start Rundler (safe mode, loopback only):**

```bash
NODE_HTTP='https://<pharos-atlantic-with-debug-api>/<key>' \
BUILDER_PRIVATE_KEY='0x<testnet-only-builder-key>' \
docker compose -f examples/bundler/compose.yml up -d
```

**Step 3 — smoke-test the endpoint:**

```bash
curl -s http://127.0.0.1:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}'
# must return ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]
curl -s http://127.0.0.1:3000 -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}'
# must return 0xa8231 (688689)
docker compose -f examples/bundler/compose.yml down   # stop
```

**First smoke test only:** if safe-mode simulation cannot run against
your endpoint yet, layer the explicit, time-boxed override
(`-f examples/bundler/compose.smoke.yml` after the base file). It
skips ERC-7562 simulation enforcement and disables the
stake/reputation gate; loopback-only, testnet-only, and dropped
before any use beyond the first smoke test
([`docs/BUNDLER.md`](../../docs/BUNDLER.md) §5.2 conditions).

## Files in this folder

- `preflight.sh` — read-only endpoint checks (chain ID, EntryPoint
  code, `debug_traceCall`, Docker presence). No key, no transaction.
- `compose.yml` — Rundler `v0.10.1`, safe mode, loopback-bound
  (`127.0.0.1:3000` RPC, `127.0.0.1:8080` metrics).
- `compose.smoke.yml` — the time-boxed unsafe override above.
- `pharos-atlantic.toml` — Rundler chain spec (chain 688689, measured
  block gas limit; per-transaction limit left unset until measured).

## Honest limits

This Rundler setup is documented from a published tutorial adapted to
Atlantic's measured values; it has **not been run against Atlantic**
yet — Debug-API tracer support, per-transaction gas limit, and
charge-by-`gas_limit` economics are open items
([`docs/BUNDLER.md`](../../docs/BUNDLER.md) §7). The bundler transport
that *is* live-proven is GasPass's own loopback shim (op6, above):
no mempool, no ERC-7562 simulation, one op per bundle, operator-run.
No public or production bundler path exists for Atlantic today, and
none is promised.
