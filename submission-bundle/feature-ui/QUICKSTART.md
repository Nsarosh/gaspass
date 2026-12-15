# GasPass — Developer Quickstart

Two paths: (1) an offline evaluator quickstart that runs in seconds
with no wallet, network, signing, or secrets; (2) the integration path
for sponsoring real calls. Prerequisites: Node ≥ 20.19 (the dashboard
app in §3 declares Node ≥ 22.18). Installing
dependencies once (`npm install`) may need network access; after that
install, the quickstart run itself is offline. Foundry
(`forge`/`anvil`) is needed for the contract tests, the SDK test suite
(it starts a local Anvil and reads the `forge build` artifacts in
`out/`), and the local end-to-end example, not for
path 1. Python 3 is needed only for the detector tests (§3).

Cloning: use a recursive clone so the Foundry submodule
(`lib/openzeppelin-contracts`) is present for the contract path, e.g.
`git clone --recursive <repo-url>`; in an existing checkout run
`git submodule update --init --recursive` before `forge build` /
`forge test`. The offline quickstart (path 1) does not need the
submodule.

## 0. One-command judge repro

From a fresh clone, at the repo root — no Foundry, no submodule, no
wallet/signing/secrets, no transaction sent:

```bash
./judge-repro.sh
```

It checks Node ≥ 20.19, installs the SDK dependencies if needed
(`npm --prefix sdk ci` — the one step that may need network access;
everything after it runs offline), runs the offline quickstart
below, a curated fast test subset (simulation / explainability /
reconcile / quickstart / preflight-CLI suites, via
`sdk/vitest.judge.config.ts` — no Anvil, no `forge build` artifacts),
the recorded ChallengeSponsor Decision-parity cases (A/B/C,
exact edge, over edge, gas-limit cap) through the preflight CLI
(`sdk/PREFLIGHT_CLI.md`), the claims + willPay preview matrix
(`claims: 99 pass, 0 fail (20 claims)`), and the boundary-proof
pins + doc-claims gate — 7 steps in total. Expect `VERDICT: PASS`
and exit 0. Every step reports PASS/FAIL; any failure
makes the final verdict FAIL with a non-zero exit — nothing is
skipped silently. Target runtime is under 5 minutes including a
cold install. It does not replace the full suites in §3.

Pinned runtime, so "works on my Node" is never the question:

| Path | Exact pin |
|---|---|
| Host (recommended) | Node **22** — `.nvmrc` at the repo root (`nvm use`), the same major CI's judge-repro job runs (`node-version: "22"`) |
| Host floor | Node **≥ 20.19** (`sdk/package.json` engines) is enough for `./judge-repro.sh` alone; the dashboard app in §3 needs Node ≥ 22.18 (`app/package.json` engines), which is why 22 is the pin |
| Dependencies | `npm --prefix sdk ci` from the committed `sdk/package-lock.json` — the script does this itself, once; that install is the only step that may need network |
| Offline re-run | `JUDGE_REPRO_OFFLINE=1 ./judge-repro.sh` fails fast with a clear message instead of attempting an install when dependencies are absent |
| Container | `docker build -f Dockerfile.judge-repro -t gaspass-judge-repro . && docker run --rm gaspass-judge-repro` — `node:22-bookworm-slim` + `python3` (for the doc-claims gate), SDK dependencies installed from the lockfile at build time, so the run itself is offline |

Honest scope of the container path: it runs the identical
`./judge-repro.sh` and nothing else — no Foundry, no app suite, no
wallet — and it is provided for judges who do not want a host Node
install; the CI-gated path is the host one above (Node 22), and the
container is not itself a CI job. Either way the verdict line and
exit code mean the same thing.

Try the preflight guard directly (preflight only — no transaction
sent; exit 0 accept / 2 reject / 3 limited / 1 usage error):

```bash
npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# Verdict: accept  Decision 0 (Approved), quota after 0.01985 PROS
npm --prefix sdk run preflight -- --gas-limit 100000 --max-fee-per-gas-wei 200000000001 --quota-pros 0.02 --json
# Verdict: reject  Decision 9 (InsufficientBudget), shortfall 100000 wei
```

Full CLI reference and evidence-parity examples: `sdk/PREFLIGHT_CLI.md`.

## 1. Offline quickstart (simulation + receipt reconciliation)

From the repo root:

```bash
npm --prefix sdk install   # once; may need network access
npm --prefix sdk run example:quickstart   # runs offline
```

Expected output (exact; the example asserts every value and exits
non-zero if any check fails):

```text
GasPass quickstart — offline simulation + receipt reconciliation
No network, no wallet, no signing, no transaction sent.

1. Simulate exact edge  100,000 gas x 200 gwei = 0.02 PROS reserve, quota 0.02 PROS
   verdict=accept decision=0 (Approved) quotaAfter=0 wei
2. Simulate over edge   same call at +1 wei of fee (reserve exceeds quota by 100,000 wei)
   verdict=reject decision=9 (InsufficientBudget) quotaAfter=-100000 wei
   remediation: Lower gasLimit to at most 99999 at this fee, or maxFeePerGas to at most 200000000000 wei at this gasLimit, or ask the sponsor for more quota.

3. Reconcile boundary A run(0)  tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d
   receipt status 0 (target reverted), quota 0.02 -> 0.01985 PROS, sender delta 0
   verdict=reconciled checks: 23 pass, 0 fail, 0 unknown
4. Reconcile control B run(1)   tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61
   receipt status 1, quota 0.01 -> 0.00985 PROS, sender delta 0
   verdict=reconciled checks: 21 pass, 0 fail, 0 unknown

5. Tamper check: quota-after +1 wei -> verdict=mismatch (failed: accounting.quota-delta, accounting.reserve-remaining)

Quickstart OK: simulation boundary parity + wei-exact receipt reconciliation.
Next: sdk/SIMULATION.md, sdk/RECONCILE.md, docs/QUICKSTART.md.
```

What each step proves — and what it does not:

- **Steps 1–2** run `simulatePolicy` (`sdk/src/simulate.ts`,
  `sdk/SIMULATION.md`) against the recorded ChallengeSponsor snapshot
  (block 34,405,378, wallet A quota 0.02 PROS). The exact quota edge is
  Approved (Decision 0); +1 wei of fee crosses it and is rejected
  (Decision 9), matching the recorded on-chain `checkPayment`
  outcomes. Simulation is a local dry-run: it sends nothing, consumes
  no quota, and labels snapshot provenance/age; a stale or partial
  snapshot downgrades an accept to `limited`, never silently passes.
  It predicts sponsor approval at the snapshot, not target execution
  success or inclusion.
- **Steps 3–4** run `reconcileReceipt` (`sdk/src/reconcile.ts`,
  `sdk/RECONCILE.md`) over the two real Atlantic transactions recorded
  in `evidence/challenge-sponsor/`: boundary A `run(0)` (status 0 —
  the target reverted, yet the 0.00015 PROS quota reserve was kept and
  the sender paid 0) and control B `run(1)` (status 1, same reserve,
  sender paid 0). Both reconcile wei-exactly: quota delta = reserve,
  sender delta = 0, sponsor vault delta = −fee.
- **Step 5** mutates one recorded value by 1 wei and the verdict flips
  to `mismatch`. Reconciliation has no tolerances. It proves the
  supplied evidence pieces are mutually consistent; it does not prove
  a supplied receipt is genuine — fetch receipts from an RPC/explorer
  you trust and feed those values in (steps in `sdk/RECONCILE.md`,
  "How a judge independently verifies").

The example source is `sdk/examples/quickstart.ts`; it is pinned by
`sdk/test/quickstart.test.ts` so the printed claims cannot drift.

## 2. Integrate: sponsor a call with the SDK

Full reference: `sdk/README.md` and `sdk/INTEGRATION_GUIDE.md`;
copy-pasteable starting points: `sdk/templates/`
(sponsor activation, user sponsored call, policy config) and the
example DApp in `sdk/examples/gasless-dapp/` (activate once, then
repeated gasless calls).

```ts
import { GasPass } from 'gaspass-sdk';

const gasPass = await GasPass.init({
  walletClient, // viem WalletClient — the SDK never takes a raw private key
  policyId: '0x…', // bytes32, from registry.createPolicy
  accountAddress: '0x…', // the user's ERC-4337 smart account (UserOp sender)
  sponsorshipProvider: {
    bundlerUrl: 'http://127.0.0.1:3000', // YOUR self-hosted bundler — see below
    registryAddress: '0x…', // required, no default
    paymasterAddress: '0x…', // required, no default
    // defaults: EntryPoint v0.7.0 0x0000000071727De22E5E9d8BAf0edAc6f37da032,
    // RPC https://atlantic.dplabs-internal.com, chainId 688689
  },
});

// Sponsor/admin only, once: authorize the account under the policy.
await gasPass.activate({ user: accountAddress });

// One sponsored call: pre-reserves the worst-case cost, builds and
// signs the UserOp, submits via the bundler, waits for the receipt.
const { userOpHash, transactionHash } = await gasPass.execute({
  to: '0x…', // must be allowlisted under the policy
  data: '0x…', // at least a 4-byte selector
  value: 0n,
});
```

Live Atlantic units with a registered scoped grant (read-only
inspection targets; records in `deployments/`):

| Unit | Registry | Paymaster | Policy |
|---|---|---|---|
| Full-stack (defender + reservation, streams OFF; grant + op5 direct-`handleOps` proof, bundler unproven) | `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878` | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` | `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3` |
| Minimal proof (no defender/reservation; no sponsored UserOp claimed) | `0x45fE53C26ded609f1F8d240270d303e99555096e` | `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` | `0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f` |

Scoped-grant reads, runnable offline (recorded live-verified
responses) or read-only against Atlantic (`--live`, `eth_call` only —
no wallet, signing, or transaction either way):

```bash
npm --prefix sdk run example:scoped-grant            # offline
npm --prefix sdk run example:scoped-grant -- --live  # read-only RPC
```

It exercises `GasPassInspector.getAuthorizationForCalls` — the
per-operation read that binds a scoped grant to the operation's actual
target/selector pairs — for both units above: in-scope granted;
out-of-scope target/selector, mixed batch, and empty call list denied
(empty is rejected locally before any RPC). Never gate sponsorship on
the scope-blind `getAuthorization`/`isAuthorized` existence reads.

Honest constraints on this path:

- **No public bundler exists for Pharos Atlantic.** `execute()` needs
  a self-hosted bundler URL (`docs/BUNDLER.md`); bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool. op1–op5 were
  submitted via direct EntryPoint `handleOps` (historical). Safe-mode
  bundling needs a Debug-API RPC the public endpoint does not expose.
  Do not invent a bundler URL. Self-host in one command:
  `docker compose -f examples/bundler/compose.yml up -d` with
  `NODE_HTTP` (Debug-API RPC) + `BUILDER_PRIVATE_KEY` (testnet-only)
  set — prerequisites and honest limits in `docs/BUNDLER.md` §0
  (Rundler path documented, not yet run against Atlantic; the
  live-proven path is the loopback shim, §11).
- Registry/paymaster addresses have no SDK defaults — pass the
  deployment's addresses explicitly (`SUBMISSION_README.md`).
- Before sending, dry-run with `simulatePolicy`; after inclusion,
  verify with `reconcileReceipt` instead of trusting a success claim.
- Local end-to-end without Atlantic: `npm --prefix sdk run example`
  deploys the real contracts + EntryPoint v0.7.0 on a local anvil and
  runs init → activate → inspect → evaluate → sponsored call →
  settlement via direct `handleOps` (anvil test keys only; proves the
  SDK/contract path locally, not Atlantic behaviour or bundler
  transport).

## 3. Run the tests

Install dependencies once first (may need network access); the test
runs themselves are local/offline. Prerequisites per suite: SDK tests
need Anvil on PATH (Foundry; the suite starts a local Anvil) **and**
the compiled contract artifacts in `out/` — run `forge build` (with
the git submodule initialized, see top of this file) before
`npm --prefix sdk test`, or the Anvil-backed suites fail with
`ENOENT … out/GasPassRegistry.sol/GasPassRegistry.json`; the app
declares Node ≥ 22.18; detector tests need Python 3.

```bash
npm --prefix sdk install               # once; may need network
npm --prefix app install               # once; may need network; Node >= 22.18
export PATH="$HOME/.foundry/bin:$PATH"
git submodule update --init --recursive   # once; may need network
forge build                            # artifacts in out/ — SDK tests read them
npm --prefix sdk test                  # SDK vitest suite, 981/981 (needs Anvil + out/)
npm --prefix sdk run test:coverage     # same suite + coverage ratchet (CI gate)
npm --prefix sdk run lint              # ESLint (typescript-eslint recommended)
npm --prefix sdk run typecheck
npm --prefix sdk run typecheck:examples
npm --prefix sdk run build
npm --prefix app test                  # dashboard battery, 2,078/2,078 (36 suites)
npm --prefix app run lint              # ESLint + classic React Hooks rules
npm --prefix app run typecheck && npm --prefix app run build
forge test                             # 1,954 passed / 0 failed / 0 skipped —
                                       # fully green since 8.5.96 (+35 native
                                       # adapter tests 8.5.97, +37 ScopedAuthorization
                                       # scope-enforcement tests), exits 0
node scripts/check-abi-drift.mjs       # committed SDK/app ABIs == out/ artifacts
node scripts/check-forge-lint-baseline.mjs  # forge lint contracts/ vs triaged 130-warning baseline
node scripts/check-csp.mjs             # CSP in the built app shell (after app build)
node scripts/check-bundle-budget.mjs   # initial-load gzip budget (after app build)
python3 scripts/check_evidence_index.py  # every path cited in EVIDENCE_PACK_INDEX.md exists
python3 -m unittest discover -s detector/tests   # needs Python 3 (420 tests)
python3 -m unittest discover -s detector/intelligence/tests  # 59 tests
python3 -m unittest discover -s detector/monitor/tests       # 72 tests
python3 scripts/check_adversarial_gate.py  # 85 tests, 83 pass, F3/F7 expected-fail
                                       # (needs forge/anvil/cast on PATH)
```

Measured results and their provenance are in the root `README.md`
("Test evidence") and `SUBMISSION_README.md`.

## 4. Developer playground: minimal vs complete example

Two runnable local examples, both against the real contracts on a
local anvil (chain 31337, anvil's public test keys only — nothing
touches Atlantic, no real funds). Index with honest labels for every
example: `sdk/examples/README.md`.

| | Minimal | Complete |
|---|---|---|
| Example | `sdk/examples/sponsored-call.ts` | `sdk/examples/gasless-dapp/` (`demo.ts` + reference browser UI in `web/`) |
| Run | `npm --prefix sdk run example` | `npm --prefix sdk run example:gasless-dapp` |
| Flow | deploy → `GasPass.init` → `activate` → inspect → `evaluateSponsorship` → build/sign UserOp → direct EntryPoint `handleOps` → settlement printout | sponsor activates once → developer integrates once → eligible user makes repeated gasless calls, cost split printed per call |
| Use it to | read one sponsored call end to end | copy the integration shape into a DApp |
| Proves | SDK + contracts locally | same, plus the repeated-call DApp pattern |
| Does not prove | bundler transport or Atlantic behaviour (direct `handleOps` is the documented stopgap, `docs/BUNDLER.md`) | same |

Compile-check every example and template without running them
(covers `src/`, `examples/`, `templates/`, `test/`; verified exit 0
2026-12-12, as was the offline `example:quickstart` run in §1):

```bash
npm --prefix sdk run typecheck:examples
npm --prefix sdk run typecheck
```

Copy-paste starting points for your own integration (sponsor
activation, user sponsored call, policy config) live in
`sdk/templates/` — read its FG-8 funding rule before choosing a
policy preset.

## 5. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `ENOENT … out/GasPassRegistry.sol/GasPassRegistry.json` in SDK tests or the local examples | Contract artifacts not built in this checkout | `git submodule update --init --recursive && forge build` at the repo root, then re-run (§3 order) |
| `forge build` fails on missing OpenZeppelin imports | Non-recursive clone; `lib/openzeppelin-contracts` submodule absent | `git submodule update --init --recursive` (the offline quickstart in §1 does not need it) |
| `anvil … did not answer … within 20s` | Foundry not installed, or `anvil` not on PATH and not in `~/.foundry/bin` | Install Foundry, or set `ANVIL_BIN` to the anvil binary (`sdk/examples/local-deploy.ts` resolution order: `$ANVIL_BIN`, `~/.foundry/bin/anvil`, PATH) |
| Preflight CLI exits 2 or 3 | The guard working: 2 = reject, 3 = limited (stale/partial snapshot), 1 = usage error, 0 = accept | Read the printed Decision/remediation; do not treat 2/3 as a crash (`sdk/PREFLIGHT_CLI.md`) |
| Activation fails naming FG-8, or sponsored ops fail `AA31` | Policy preset without `requiresReservation` (e.g. `demo`) cannot be funded via the gated `fundPolicy` path; an unfunded deposit fails validation | Use a preset with `requiresReservation: true` (e.g. `conservative`) and fund the deposit before sponsoring (`sdk/templates/README.md`) |
| Bundle reverts `FailedOp(0, "AA95 out of gas")` | `handleOps` transaction gas limit below the UserOp's declared total gas — this exact failure is live op1, diagnosed by replay (`SUBMISSION_PROOF.md` §4) | Raise the bundle gas limit above the declared total; do not trust a bare `eth_estimateGas` of the bundle |
| `execute()` cannot reach a bundler on Atlantic | No public ERC-4337 bundler exists for Pharos Atlantic; the SDK has no default bundler/registry/paymaster addresses by design | Self-host per `docs/BUNDLER.md` §11 (live-proven 2026-12-13, op6 tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`) and pass addresses explicitly; never invent a bundler URL. Offline simulation/reconciliation (§1) needs no bundler |
| `example:scoped-grant -- --live` fails loudly | A recorded grant has expired/been revoked, or the RPC is unreachable — the live mode asserts current chain state | Re-run without `--live` for the offline recorded-response check; treat a live failure as state information, not an SDK bug, until the grant/RPC is checked |
| App tests/build fail on an old Node | Dashboard declares Node ≥ 22.18 (SDK needs Node ≥ 20.19) | Upgrade Node; check with `node --version` before installing |
| Simulation returns `limited` instead of `accept` | Snapshot is stale or partial; the simulator downgrades rather than silently passing | Refresh the snapshot values; `limited` is a deliberate fail-closed label, not a pass (`sdk/SIMULATION.md`) |
