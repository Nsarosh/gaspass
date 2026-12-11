# scripts/ — GasPass deployment tooling

## Network safety gate (the only thing in here that matters right now)

**File:** `NetworkSafetyGate.s.sol`
**Deploy skeleton:** `Deploy.s.sol`

### Why this form

The deployment tooling is Foundry scripts (`foundry.toml` sets
`script = "scripts"`), so the gate is a Foundry script module: a pure
decision library (`NetworkSafetyGate`) plus a script base
(`NetworkSafetyGateLive`) that performs the live, read-only RPC checks and
feeds their results to the library. No new toolchain, no shelling out, no
FFI — and because the gate runs inside the same `forge script` process as
the deployment, a deployment through the project's own scripts cannot
bypass it: `Deploy.run()` calls `runFullGate()` first and aborts on any
failure.

Sergeant 3 (Phase 1 tests) wrote the first version of this file
(`decide()` / `verifyLive()` + `NetworkSafetyGateScript`). Sergeant 2
extended it in place — live RPC multi-read identity, the SenderCreator
marker, the paymaster check, and the deploy skeleton — rather than writing
a competing implementation. The original interface and its tests are
untouched; the reconciliation is recorded in the file header.

### What the gate checks (in order — first failure aborts)

| # | Check | Rejects |
|---|-------|---------|
| 0 | RPC URL config sane (non-empty, `http(s)://`) | Missing/malformed configuration (`MalformedConfiguration`). A non-canonical URL only warns; the chain checks below are authoritative. |
| 1 | RPC liveness — `eth_blockNumber` returns a nonzero block | Any RPC error, timeout, or empty response (`RpcUnreachable`). Uncertainty fails closed. |
| 2 | `eth_chainId` == 688689 | Mainnet (1) explicitly (`MainnetRejected`); any other chain ID (`WrongChainId`), including the docs-typo 688688 and Pharos Pacific Mainnet 1672. |
| 3 | `net_version` == `"688689"` | Any disagreement with the expected chain ID (`ChainIdMismatch`). Independent of `eth_chainId`. |
| 4 | `block.chainid` (script fork) == 688689 | Any disagreement (`ChainIdMismatch`). Catches running a deploy script without `--rpc-url` (fork defaults to 31337). |
| 5 | EntryPoint `0x0000000071727De22E5E9d8BAf0edAc6f37da032` — fork `codehash` AND raw `eth_getCode` hash both equal the measured-live codehash `0x8db5ff…582fc58` (16,035 bytes) | Wrong configured address (`WrongEntryPoint`), no code (`EntryPointHasNoCode`), foreign code (`EntryPointCodeMismatch` / `MarkerCodeMismatch`). |
| 6 | SenderCreator `0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C` — same dual codehash check against `0x283c9d…a7689` (451 bytes) | No code (`MarkerHasNoCode`), foreign code (`MarkerCodeMismatch`). |
| 7 | Paymaster, **only if `PAYMASTER_ADDRESS` is set**: code exists AND `eth_call entryPoint()` returns the canonical EntryPoint AND `eth_call isLive()` is callable | No code (`MarkerHasNoCode`), wrong binding or uncallable interface (`PaymasterInterfaceMismatch`). `isLive()` returning `false` is NOT a failure (legitimate for an unfunded/paused paymaster); only a reverted/undecodable call fails. If unset, this step is skipped with a warning — nothing is deployed yet. |

Hardcoded constants (never from env vars): chain ID **688689**,
EntryPoint **`0x0000000071727De22E5E9d8BAf0edAc6f37da032`**,
SenderCreator **`0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C`**, and both
codehashes (measured live 2026-12-07; the EntryPoint codehash was
independently re-measured with `cast code … | cast keccak`).

Env vars only *select inputs* — they never *declare identity*:
- `PHAROS_RPC_URL` (optional): which RPC endpoint to query. Default is the
  `pharos_atlantic` endpoint from `foundry.toml`. The chain that endpoint
  reports is still verified against the hardcoded constants.
- `GASPASS_ENTRYPOINT` (required): the EntryPoint address the deploy uses;
  the gate checks it equals the hardcoded canonical address.
- `GASPASS_ADMIN` (required by the gate script): deploy admin address.
- `PAYMASTER_ADDRESS` (optional): enables check [7] once a paymaster exists.
- `CHAIN_ID` is **deliberately ignored** by the gate.

The paymaster interface probed (`entryPoint()` / `isLive()`) is the
project's own `GasPassPaymaster` / `ISponsorshipAdapter` interface —
nothing is invented. There is no official Pharos paymaster to check
against (see `docs/PHAROS_COMPATIBILITY.md` §6).

### Usage

```sh
# Standalone gate (sends no transaction, reads no private key):
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=<admin address> \
forge script scripts/NetworkSafetyGate.s.sol:NetworkSafetyGateScript \
  --rpc-url pharos_atlantic -vvv

# Deploy skeleton (gate first, then a deliberate revert — see below):
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
forge script scripts/Deploy.s.sol --rpc-url pharos_atlantic -vvv
```

A non-zero exit means **DO NOT DEPLOY**. Every failure mode above aborts
before any deployment step.

### `Deploy.s.sol` — deployment entry point (was a skeleton)

`Deploy.run()` delegates to `DeployGasPass` (same file set, original name
kept so `forge script scripts/Deploy.s.sol` keeps working). The old
deliberate revert ("Deploy.s.sol is a skeleton…") was removed when the
real deployment steps landed in Phase 8.1 — the condition the skeleton
itself named. The gate still runs first inside `DeployGasPass.run()`.

## Deployment scripts (Phase 8.1, blocker B10)

Four reviewed, deterministic scripts — **DO NOT EXECUTE THEM against a
live network until the runbook prerequisites hold**
(`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` §1). All four inherit
`GasPassDeployBase` (and through it the safety gate), so the gate runs
FIRST in every script and Mainnet/unknown networks are rejected. None of
them prints, reads, or embeds a private key; signing uses Foundry's
standard `--account` / `--sender` flow.

| Script | Runs | Purpose |
|---|---|---|
| `DeployGasPass.s.sol` | after the gate passes | Deploy the 7 contracts in dependency order (Registry → Defender → Stream → NFT → Paymaster → Reservation → TrustRegistry; reservation optional, default on; TrustRegistry optional, default off — Change 20, Phase 8.5.9). Grants `DEFAULT_ADMIN_ROLE` to `GASPASS_ADMIN` when it differs from the deployer. Verifies every wiring getter on-chain. Writes `deployments/atlantic-testnet.json` **on `--broadcast` only** — a dry run never writes it. |
| `ConfigureGasPass.s.sol` | after Deploy | Wire `registry.setEntitlementToken(nft)` and `paymaster.setReservation(reservation)`; defender caps / guardian grant (only when env-set and different); optional deny-by-default initial policy (create or reuse, authorize, activate); optional trust rules. Every step is idempotent. |
| `FundPaymaster.s.sol` | after Configure | Transfer `GASPASS_FUND_AMOUNT_WEI` to the paymaster, call `paymaster.depositToEntryPoint(amount)`, verify the EntryPoint deposit increased by exactly that amount. Optional stake (`GASPASS_STAKE_AMOUNT_WEI` + `GASPASS_UNSTAKE_DELAY_SEC`, verified via `getDepositInfo`). Funding is additive and explicit — every run moves the full amount again. |
| `DeployFullStackUnit.s.sol` | owner-gated, never broadcast | Full-stack redeploy procedure (plan gap G-1, `docs/submission/FULL_STACK_REDEPLOY_PLAN.md`): fresh registry + ScopedAuthorization deployed AND wired (`setScopedAuthorization`) + defender + paymaster + reservation, streams OFF enforced, `requiresReservation` policy, derived defender cap/threshold, gated funding, activation, optional sponsor-signed grant registration. Predicted CREATE addresses from the operator starting nonce are logged and enforced (occupied/mismatch stops). Rehearsed locally by `tests/security/DeployFullStackUnit.t.sol` (15 tests); a live run needs explicit owner approval with cap + wallet. |
| `VerifyDeployment.s.sol` | after Deploy / Configure / Fund | Read-only verification against the deployment record: code present, on-chain codehash == local build artifact (all contracts **except** the paymaster, whose immutables make its codehash unmatchable — verified by getters instead), getters, roles. Configuration state (entitlement token, reservation, policy, deposit) is reported as warnings, not failures. Sends no transaction. |

Shared rules (`GasPassDeployBase.s.sol`):
- **Reuse, not redeploy:** a `GASPASS_*_ADDRESS` env var naming an
  address with code reuses that deployment; naming an address with no
  code reverts (fail closed).
- **Never silently redeploy over a record:** a fresh deployment planned
  over an already-recorded address reverts *before any broadcast*
  (`DeploymentRecordConflict`); the write-time check re-verifies with the
  final addresses.
- **Record discipline:** the record is written only from a real
  `--broadcast` execution (`vm.isContext(ScriptBroadcast)`). Dry runs
  print the record they *would* write. The record's `verified` field
  stays `false` until VerifyDeployment passes.
- **Env vars only select inputs** (addresses, caps, amounts) — they never
  declare network identity. `CHAIN_ID` is ignored by the gate.

Full procedure, prerequisites, env reference, rollback, and the local
anvil rehearsal: `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`. Deployment
record template: `deployments/atlantic-testnet.json` (all-null until a
real deployment; never hand-fill addresses or tx hashes).

### Tests

- `tests/security/NetworkSafetyGate.t.sol` (Sergeant 3, 19 tests): the
  original `decide()` / `verifyLive()` interface — mainnet, unknown and
  typo chain IDs, RPC failure, wrong/no/wrong-code EntryPoint, missing
  config. Offline.
- `tests/security/NetworkSafetyGateRpc.t.sol` (Sergeant 2, 20 tests): the
  extension — multi-read identity, SenderCreator marker, paymaster binding
  (offline), plus live tests gated by `GASPASS_LIVE_GATE_TEST=1`:
  - `test_liveFullGatePassesAgainstAtlantic` — the full gate against the
    live Atlantic RPC (fork-path reads seeded with the real live bytecode).
  - `test_livePaymasterWithoutCodeRejected` — a configured paymaster with
    no code is rejected live.

```sh
forge test --match-contract NetworkSafetyGate        # offline only
GASPASS_LIVE_GATE_TEST=1 forge test --match-contract NetworkSafetyGateRpcTest  # + live
```

### Known limitations (verified 2026-12-07)

1. **`forge script --rpc-url pharos_atlantic` cannot run at all against the
   default public RPC — this is a pre-existing environment problem, not a
   gate bug.** The Atlantic public RPC
   (`https://atlantic.dplabs-internal.com`) rejects block-identifier
   *objects* (`{"blockHash": "0x…"}`) with
   `PARAM_VERIFY_ERROR: failed to parse block hash or number` (verified
   with raw curl: the same call with the `"latest"` string works). Foundry's
   fork setup queries the sender nonce via `eth_getTransactionCount` with a
   block-hash object, so even an empty script fails before `run()` executes;
   `anvil --fork-url` fails the same way at genesis ("failed to get
   account …"). The gate's own live checks are unaffected — they use only
   string block tags (`"latest"`) via `vm.rpc`, which the node accepts
   (proven by the live tests above). Unblocker for a full `forge script`
   end-to-end run: an alternate Atlantic RPC endpoint that accepts
   block-hash objects (e.g. a free Alchemy / dRPC / ZAN / Nirvana account —
   the official docs list only provider names, no public URLs, so this
   needs an account key from the user; no URL was invented). Until then,
   the live end-to-end proof is the `forge test` live gate (above) plus the
   fail-closed `forge script` run without `--rpc-url`, which aborts with
   `ChainIdMismatch("block.chainid", 31337, 688689)`.
2. **Paymaster positive check is untestable until a paymaster is deployed.**
   The code-exists + `entryPoint()` + `isLive()` probes are implemented and
   the no-code rejection is proven live, but a positive pass needs a real
   deployed `GasPassPaymaster` and `PAYMASTER_ADDRESS` set. (Also: if the
   paymaster is ever redeployed at a new address, update `PAYMASTER_ADDRESS`
   — the gate checks the configured address, it does not discover one.)
3. **The gate trusts the RPC it is pointed at.** A malicious or
   compromised RPC could fake `eth_chainId` / `net_version` / `eth_getCode`
   responses. The codehash checks raise the bar (the attacker must serve
   the real 16 KB EntryPoint bytecode), but they do not remove it: for a
   real deployment, point the gate at a trusted endpoint (your own node or
   a provider account) and cross-check the chain ID out of band
   (explorer, second RPC).
4. **No private-key handling exists in this tooling yet** — by design.
   Deployment steps (Phase 3) must keep keys out of files/chat and use the
   standard Foundry `--account` / `--interactive` signing flow.
