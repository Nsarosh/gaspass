# GasPass SDK examples

Every example in this directory, labelled by what it actually needs
and what it actually proves. The labels are load-bearing:

- **OFFLINE** — no network, no wallet, no signing, no transaction.
  Runs anywhere Node runs, after the one-time dependency install.
- **OFFLINE by default / LIVE-READ opt-in** — offline unless you pass
  an explicit flag; the live mode is read-only RPC (`eth_call`), still
  no wallet, signing, or transaction.
- **LOCAL ANVIL** — starts a local anvil chain (31337) and deploys
  the real contracts there. Needs Foundry (`anvil` on `PATH`) and the
  `forge build` artifacts in `../../out/`. Nothing touches Pharos
  Atlantic or any live network; the only keys are anvil's public,
  well-known test keys.
- **LOCAL SERVER** — starts a loopback HTTP server you configure
  via environment variables. No chain access, no key, no transaction;
  it answers ERC-7677 requests from wallets/apps you point at it.
- **HELPER** — a library the other examples and the test suite
  import. Not a standalone program; there is deliberately no npm
  script for it.
- **LIVE OPERATOR** — an operator tool, not an evaluator example:
  it reads a real private key from a key file you supply, signs,
  and (in live mode) submits a real transaction to Pharos Atlantic
  that spends real testnet funds. There is deliberately no npm
  script for it, so it can never be run by accident from the index
  commands above; read its header before touching it.

Setup once, from the repo root (the install may need network access;
the offline runs after it do not):

```bash
npm --prefix sdk ci
```

## Index

| Example | Label | Run (from repo root) | What it shows |
|---|---|---|---|
| [`quickstart.ts`](quickstart.ts) | **OFFLINE** | `npm --prefix sdk run example:quickstart` | Policy simulation at the exact quota edge (Approved) and +1 wei over it (rejected), wei-exact receipt reconciliation of the two recorded ChallengeSponsor transactions, and a 1-wei tamper flipping the verdict to `mismatch`. Pinned by `../test/quickstart.test.ts`. |
| [`preflight-cli.ts`](preflight-cli.ts) | **OFFLINE by default / LIVE-READ subcommands opt-in** | `npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02` | The preflight guard CLI: the default guard predicts sponsor approval against caller-supplied snapshot values, fully offline. Exit codes: 0 accept, 2 reject, 3 limited, 1 usage error — a reject/limited exit is the guard working, not a crash. The same bin also carries explicit live read-only subcommands (`doctor`, `audit`) that read Atlantic state over RPC when you invoke them by name; they sign and send nothing. Full reference: [`../PREFLIGHT_CLI.md`](../PREFLIGHT_CLI.md). Also published as `npx gaspass-sdk` via the `gaspass-sdk` npm package. |
| [`ai-agent-dapp.ts`](ai-agent-dapp.ts) | **OFFLINE** | `npm --prefix sdk run example:ai-agent` | Agent-scoped sponsorship end to end in pure local code: agent identity, sponsor permission envelope, dedicated per-agent policy, EIP-712 scoped grant, budget view, lifecycle plans, audit record. Fixed placeholder addresses and clock; the figures are illustrative arithmetic inputs, not observed chain activity. Background: [`../../docs/AGENT_SCOPED_SPONSORSHIP.md`](../../docs/AGENT_SCOPED_SPONSORSHIP.md). |
| [`scoped-grant.ts`](scoped-grant.ts) | **OFFLINE by default / LIVE-READ opt-in** | `npm --prefix sdk run example:scoped-grant` (add `-- --live` for read-only Atlantic RPC) | Per-operation scoped-authorization reads (`getAuthorizationForCalls`) for the two live Atlantic units carrying a registered sponsor-signed grant, and why scope-blind existence reads must never gate sponsorship advice. Offline mode uses a recorded-response client and proves the SDK call shape, not current chain state; `--live` asserts the same discrimination against the public RPC and fails loudly if a grant has expired or been revoked. |
| [`sponsored-call.ts`](sponsored-call.ts) | **LOCAL ANVIL** | `npm --prefix sdk run example` | Minimal end-to-end sponsored call against the real contracts on a local chain: deploy → `GasPass.init` → `activate` → inspect → evaluate → build/sign UserOp → submit via direct EntryPoint `handleOps` → settlement. Proves the SDK + contracts locally; does **not** prove the bundler transport (no public bundler exists for Pharos Atlantic — see [`../../docs/BUNDLER.md`](../../docs/BUNDLER.md)) or anything about Atlantic itself. |
| [`gasless-dapp/`](gasless-dapp/README.md) | **LOCAL ANVIL** | `npm --prefix sdk run example:gasless-dapp` | The complete example DApp: sponsor activates once, developer integrates once, an eligible user makes repeated gasless calls, with the cost split printed. Includes a reference browser UI (`gasless-dapp/web/`). Same local-only limits as `sponsored-call.ts`; details in [`gasless-dapp/README.md`](gasless-dapp/README.md). |
| [`wallet-send-calls.ts`](wallet-send-calls.ts) | **OFFLINE** (simulation) | `npm --prefix sdk run example:wallet-send-calls` | EIP-5792 + ERC-7677 flow end to end: scripted wallet checks capabilities, receives `wallet_sendCalls` with the `paymasterService` capability, calls the real `createPaymasterRpcHandler` for stub data (`isFinal`), and status polling reaches success. Proves message shapes only — no real wallet, bundler, chain, or transaction; the tx hash is a fixture. Pinned by `../test/wallet-send-calls.test.ts`. |
| [`paymaster-rpc-server.ts`](paymaster-rpc-server.ts) | **LOCAL SERVER** | `GASPASS_PAYMASTER_ADDRESS=0x… GASPASS_POLICY_ID=0x… npm --prefix sdk run example:paymaster-server` | Runnable ERC-7677 paymaster RPC server (Node HTTP, no framework): `POST /rpc` + `GET /healthz`, loopback by default, body cap, per-IP rate limit, exact-origin CORS, optional sender allowlist. Holds no key, signs nothing, no chain access; production needs HTTPS in front. |
| [`local-deploy.ts`](local-deploy.ts) | **HELPER** | — (imported by `sponsored-call.ts`, `gasless-dapp/demo.ts`, and the vitest suite) | Deploys the whole GasPass system plus the canonical EntryPoint v0.7.0 on a local anvil chain for the examples/tests above. Local development only; loose policy caps by design. Not runnable on its own, so no npm script exists for it. |
| [`atlantic-bundler-live.ts`](atlantic-bundler-live.ts) | **LIVE OPERATOR — signs and spends** | — (no npm script, deliberately; usage is in the file header) | Self-hosted ERC-4337 bundler transport against Pharos Atlantic (688689): a loopback-only JSON-RPC bundler endpoint whose `eth_sendUserOperation` simulates `EntryPoint.handleOps`, then submits the bundle transaction from the beneficiary EOA. It reads the beneficiary/signer private key in-memory from `GASPASS_KEY_FILE` (the derived address must equal wallet A) and signs with it. `MODE=dry` runs against a local anvil fork of Atlantic (`RPC_URL` required, live Atlantic refused); `MODE=live` runs against Atlantic itself and **spends real testnet funds** (projected net spend gated under a 0.05 PHRS cap, base-fee gate 1.5 gwei, chain 688689 only). This is the operator tool behind the recorded bundler-live evidence (`../../evidence/bundler-live/`), not an evaluator example: do not run it without reading the header and understanding that live mode broadcasts a transaction. |

## Which one should I run first?

`example:quickstart` — it is the evaluator path, asserts every value
it prints, and exits non-zero if any check fails. Then
`example:ai-agent` for the agent-scoped workflow, and the
LOCAL ANVIL pair once you have Foundry installed and have run
`forge build` at the repo root.

## What the evaluator examples do not prove

With one labelled exception, no example here submits a UserOperation
through a bundler or spends real funds: the OFFLINE, LOCAL ANVIL,
LOCAL SERVER, and HELPER examples never touch a live network with a
key, and the only live behaviour among them is read-only RPC (the
`--live` mode of `scoped-grant.ts` and the `doctor`/`audit`
subcommands of `preflight-cli.ts`, each invoked explicitly). The
exception is `atlantic-bundler-live.ts` (**LIVE OPERATOR** above):
in `MODE=live` it does submit a UserOperation through its
self-hosted bundler endpoint and does spend real testnet funds from
the beneficiary key in `GASPASS_KEY_FILE`, under the caps stated in
its row. It is an operator tool with no npm script, not part of the
evaluator path. Live-testnet proof is recorded evidence, not an
example run: see `../../evidence/` and the deployment records in
`../../deployments/`, with limits stated in
[`../../docs/LIMITATIONS.md`](../../docs/LIMITATIONS.md).
Copy-paste integration starting points (as opposed to runnable
examples) live in [`../templates/`](../templates/).

## Troubleshooting

Compile-check all examples + templates without running them:
`npm --prefix sdk run typecheck:examples` (exit 0 re-verified
2026-12-12 Round 6, together with offline runs of
`example:quickstart`, `example:ai-agent`, `example:scoped-grant`
(default offline mode), and the preflight CLI accept case — all
exit 0, no network, wallet, or transaction. The two LOCAL ANVIL
examples were compile-checked only in that pass; running them
needs Foundry + `forge build` artifacts as labelled above).
Common failures — missing `out/` artifacts (`ENOENT`), anvil not
found, preflight exit codes 2/3, FG-8/`AA31` funding, `AA95` bundle
gas, no public Atlantic bundler, Node version — are tabulated with
fixes in [`../../docs/QUICKSTART.md`](../../docs/QUICKSTART.md) §5.
