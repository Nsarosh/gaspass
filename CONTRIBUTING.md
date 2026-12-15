# Contributing to GasPass

Thanks for your interest. GasPass is ERC-4337 gas-sponsorship
infrastructure for the Pharos Atlantic **testnet** (chain ID 688689).
There is no mainnet deployment. Contributions are welcome under the
MIT [LICENSE](LICENSE); by contributing you agree your contribution is
licensed the same way. Please also follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Security issues do not belong in a public PR or issue with
  details.** Read [SECURITY.md](SECURITY.md) first: report privately
  via GitHub Private Vulnerability Reporting (Security tab → Report a
  vulnerability), and never post exploit details, keys, seed phrases,
  or `.env` contents anywhere public.
- **Never commit secrets.** No private keys, mnemonics, API keys, or
  real `.env` files — `.gitignore` blocks the common shapes, but the
  responsibility is yours. The only keys in this repo are the public,
  well-known anvil/Hardhat test keys used on a local chain (31337);
  they must never be used on any live network.
- **Honesty labels are part of the product.** Live, offline, local,
  mock, recorded, and unknown states are labelled as what they are,
  everywhere. A change that presents simulated, recorded, or stale
  data as live — or claims a proof the code does not provide — will
  not be merged, however good the code is. Known limits live in
  [docs/LIMITATIONS.md](docs/LIMITATIONS.md); if your change moves
  one, update that file in the same PR.
- For anything beyond a small fix, open an issue first describing the
  problem and the proposed approach, so effort is not spent on a
  direction the project cannot take (for example, anything that needs
  a public bundler on Pharos Atlantic — none exists; see
  [docs/BUNDLER.md](docs/BUNDLER.md)).

## Repository layout

| Path | What it is |
|---|---|
| `contracts/` | Solidity contracts (Foundry) |
| `sdk/` | TypeScript SDK, published on npm as `gaspass-sdk` |
| `sdk/examples/` | Runnable examples — start with [sdk/examples/README.md](sdk/examples/README.md) |
| `sdk/templates/` | Copy-paste integration starting points |
| `app/` | Read-only dashboard (hosted demo) |
| `detector/` | Deterministic detector / intelligence code |
| `docs/` | Architecture, quickstart, limitations, threat model |
| `evidence/`, `deployments/` | Recorded live-testnet evidence and deployment records — provenance, not scratch space |
| `scripts/` | Repo tooling (checks, social preview, claim verification) |

The many dated `PHASE_*.md` files at the root are an audit/evidence
trail kept deliberately. They are not entry points and are not edited
retroactively; new work gets its own dated note when it needs one.

## Setup

Prerequisites: Node ≥ 20.19 (the dashboard app declares Node ≥ 22.18),
Foundry (`forge`/`anvil`) for contract tests and the local-anvil SDK
suites, Python 3 for the detector tests.

```bash
git clone --recursive https://github.com/Nsarosh/gaspass
cd gaspass
./judge-repro.sh        # offline evaluator path; one SDK install may need network
```

The recursive clone matters for the contract path (the
`lib/openzeppelin-contracts` submodule); in an existing checkout run
`git submodule update --init --recursive` before `forge build`.
Full setup and expected outputs: [docs/QUICKSTART.md](docs/QUICKSTART.md).

## Running the tests

Run the suites for every area you touched; CI runs all of them and a
red suite blocks merge. Current headline counts are in the root
[README.md](README.md) — if your change moves a count, update the
places that cite it in the same PR rather than letting them drift.

```bash
# Contracts (Foundry)
forge build
node scripts/check-forge-lint-baseline.mjs
forge test

# SDK (lint, typecheck, examples typecheck, API reference, tests, build)
npm --prefix sdk ci
npm --prefix sdk run lint
npm --prefix sdk run typecheck
npm --prefix sdk run typecheck:examples
npm --prefix sdk run docs:api:check
npm --prefix sdk test            # or test:coverage for the CI coverage ratchet
npm --prefix sdk run build

# Dashboard app
npm --prefix app ci
npm --prefix app run lint
npm --prefix app test
npm --prefix app run typecheck
npm --prefix app run build
```

Notes:

- The SDK test suite starts a local anvil and reads the `forge build`
  artifacts in `out/`, so run `forge build` first and have `anvil` on
  `PATH`. The offline examples in
  [sdk/examples/README.md](sdk/examples/README.md) need neither.
- A skipped or silently-dropped test is a failure, not a pass. If a
  test genuinely cannot run in some environment, say so in the test
  and in the PR, with the reason.
- New behaviour needs a test that fails without your change. Boundary
  behaviour (exact edge, +1 wei, cap, expiry) needs the boundary
  cases, not just the happy path — wei-exactness is the point of this
  codebase.

## Making a change

1. Branch from `main`; keep the PR scoped to one concern.
2. Match the surrounding code style. TypeScript is strict; Solidity
   follows the existing contracts' conventions (NatSpec on public
   surfaces, explicit bounds, no unchecked arithmetic without a
   comment proving safety).
3. Update docs in the same PR when behaviour, counts, addresses, or
   limitations change. If you change the SDK public surface
   (`sdk/src/index.ts` exports or their JSDoc), regenerate the API
   reference with `npm --prefix sdk run docs:api` and commit the
   result — `sdk/API_REFERENCE.md` is generated, never hand-edited,
   and CI (`docs:api:check`) fails when it is stale. New examples
   must compile under `npm --prefix sdk run typecheck:examples` and
   be indexed, with an honest OFFLINE / LOCAL ANVIL / HELPER label,
   in `sdk/examples/README.md`. Do not edit recorded evidence under
   `evidence/` or `deployments/` to match new code — evidence is a
   historical record; add a new record instead.
4. Write a commit message that says what changed and why, in the
   style of the existing history (short imperative summary, details
   in the body when needed).
5. In the PR description, state plainly: what you ran, what passed,
   what you did **not** verify, and any live-network interaction
   (there should normally be none — testnet deployments and
   transactions are owner actions, not contributor actions).

## What not to do

- Do not deploy to, transact on, or fund anything on Pharos Atlantic
  (or any network) as part of a contribution, and do not ask anyone
  for keys or funds.
- Do not publish the npm package, cut a release, or change repository
  settings; those are owner actions.
- Do not weaken a safety bound, cap, or check to make a test pass.
  If a bound is wrong, argue it in the issue with numbers.
