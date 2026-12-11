# Pharos GasPass

Gas-sponsorship infrastructure for the Pharos Atlantic testnet
(chain ID **688689**), built on the canonical ERC-4337 EntryPoint
v0.7.0 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. A sponsor funds
a paymaster policy; user operations are sponsored under per-policy
caps, reservations, and a self-defending controller, with exact
reserve-inclusive postOp accounting. There is no Pharos-native
"willPay" mechanism in official sources — sponsorship is built on the
live EntryPoint (see `docs/PHAROS_COMPATIBILITY.md`).

**Start here:** `SUBMISSION_ROUTE_AND_READINESS.md` (route, deadlines,
required artifacts, judging, ChallengeSponsor Step 2, repo/LICENSE/
demo/hosted prep), `SUBMISSION_README.md` (status, deployment, live
proof, honest limitations), and `EVIDENCE_PACK_INDEX.md` (sourcing).
Announcement deadline Sat 19 Dec 2026 23:59 UTC+8 (21:59 Dhaka) vs
guide campaign 7–17 Dec — plan conservatively for 17 Dec pending
confirmation; submission requires the owner's final explicit go-ahead.

## Layout

```
contracts/   Solidity sources (paymaster, registry, defender, reservation,
             QuotaEngine, ScopedAuthorization, NFT, stream controller, …)
tests/       Foundry unit / integration / invariant / attack / quota-proof
scripts/     deployment & ops scripts (forge script, Atlantic-gated)
sdk/         TypeScript SDK (@pharos-gaspass/sdk) + templates + example DApp
app/         dashboard (Sponsor Intelligence, proof/evidence screens)
detector/    read-only Python detector + monitor service (never transacts)
docs/        architecture, deployment runbook, bundler notes, compatibility
deployments/ filled historical deployment record (Atlantic 688689,
             commit 91998ce — see SUBMISSION_README.md)
lib/         forge-std, openzeppelin-contracts (forge dependencies)
```

Foundry is wired via `foundry.toml` (`src = "contracts"`,
`test = "tests"`, `script = "scripts"`).

## Build & test

```shell
export PATH="$HOME/.foundry/bin:$PATH"
forge build
forge test            # measured at HEAD f56148a: 1,469 passed / 56 failed / 2 skipped —
                      # the 56 are the known baseline failing set
npm --prefix sdk test # SDK vitest suite (local anvil)
npm --prefix sdk run typecheck
npm --prefix sdk run typecheck:examples  # src + examples + templates + test
python3 -m unittest discover -s detector/tests
python3 -m unittest discover -s detector/monitor/tests
```

Network: Pharos Atlantic Testnet, chain ID **688689**,
RPC `https://atlantic.dplabs-internal.com` (configured as
`pharos_atlantic` in `foundry.toml`). One Pharos docs page cites
chain ID 688688 instead — verify with a live `eth_chainId` call
before any deployment. There is **no public ERC-4337 bundler** for
Atlantic; live UserOps were submitted via direct `handleOps`
(see `docs/BUNDLER.md`).

## Secrets

Never commit secrets. `.env`, `*.pem`, `*.key`, seed phrases and
wallet exports are git-ignored (see `.gitignore`). Copy
`.env.example` to `.env` and fill it in locally. No private key or
seed appears anywhere in this repo, including `foundry.toml`. This
repo has **no git remote** configured.
