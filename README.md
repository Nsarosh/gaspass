# Pharos GasPass

Gas sponsorship infrastructure for Pharos Atlantic Testnet: an ERC-4337
paymaster plus registry / policy / NFT contracts. See
`docs/PHAROS_COMPATIBILITY.md` (Phase 1) for what is verified about Pharos
and what is not — notably, sponsorship is built on the live EntryPoint
v0.7.0, not on any Pharos-native "willPay" mechanism (none exists in
official sources).

## Layout (decided Phase 2)

The brief's directories are the source of truth, wired into Foundry via
`foundry.toml` (`src = "contracts"`, `test = "tests"`,
`script = "scripts"`). Foundry supports this cleanly, so there is exactly
one layout — the default `src/` / `test/` / `script/` scaffold created by
`forge init` was deleted (including the sample `Counter` contracts).

```
contracts/   Solidity sources (registry, policy, paymaster, NFT, …)
tests/       unit/  integration/  invariants/  attacks/
scripts/     deployment & ops scripts (forge script)
sdk/         TypeScript SDK (later phase)
app/         dashboard app (later phase)
docs/        compatibility report, setup notes
lib/         forge-std, openzeppelin-contracts (forge dependencies)
```

## Setup

```shell
export PATH="$HOME/.foundry/bin:$PATH"   # forge 1.10.1
forge build
forge test
```

Network: Pharos Atlantic Testnet, chain ID **688689**,
RPC `https://atlantic.dplabs-internal.com`
(configured as `pharos_atlantic` in `foundry.toml`).
⚠️ One Pharos docs page cites chain ID 688688 instead — verify with a
live `eth_chainId` call before any deployment.

## Secrets

Never commit secrets. `.env`, `*.pem`, `*.key`, seed phrases and wallet
exports are git-ignored (see `.gitignore`). Copy `.env.example` to `.env`
and fill it in locally. No private key or seed appears anywhere in this
repo, including `foundry.toml`.

## Status

Phase 2 (project setup) only: config, layout, dependencies, and a
compiling placeholder (`contracts/Placeholder.sol`). No business-logic
contracts yet, nothing deployed, no funds spent.
