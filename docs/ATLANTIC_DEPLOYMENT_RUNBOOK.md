# GasPass — Atlantic Testnet Deployment Runbook

**Network:** Pharos Atlantic Testnet ONLY — chain ID **688689**.
**Mainnet is NEVER a deployment target for these scripts.** The network
safety gate rejects chain ID 1 (Ethereum mainnet), chain ID 1672 (Pharos
Pacific Mainnet), and every other chain ID. There is no override.

**Status (8.5.81, 2026-12-11):** this procedure **has been executed**
— the singleton and per-policy unit deployments are live on Atlantic
(VerifyDeployment 24/0/0; three successful sponsored UserOps via direct
`handleOps` (op2/op3 empty-batch, op4 real ReferenceApp target call); see `../SUBMISSION_README.md`). The filled deployment
record is in the main repo (`verified: true`, commit `91998ce`); the
worktree `deployments/atlantic-testnet.json` is the unfilled template
and is **not** the record. The prerequisite table in §1 and the
blocker labels below are the pre-deployment record, preserved as
history; they no longer describe the current state. For any future
redeployment the safety rules still apply in full: every step starts
with a dry run, broadcast only after a clean dry run and operator
review, and live UserOp submission must use the AA95 fix
(`forge -g 250`, §3 Step 5). No public bundler exists for Atlantic;
streams are OFF; the timelock is undeployed with no signers
(single-operator interim).

**Scripts:** `scripts/DeployGasPass.s.sol`, `scripts/ConfigureGasPass.s.sol`,
`scripts/FundPaymaster.s.sol`, `scripts/VerifyDeployment.s.sol`, all built
on `scripts/GasPassDeployBase.s.sol` and the safety gate in
`scripts/NetworkSafetyGate.s.sol`. `scripts/Deploy.s.sol` is the same
deployment under its original name. See `scripts/README.md` for the
per-script reference.

---

## 0. Safety rules (read first — these are enforced in code)

1. **Atlantic Testnet only.** The gate checks three independent
   chain-identity reads (`eth_chainId`, `net_version`, `block.chainid`)
   plus the canonical EntryPoint v0.7.0 codehash and the SenderCreator
   marker, on two read paths each. Any failure aborts before any
   transaction. `CHAIN_ID` env is deliberately ignored by the gate.
2. **Gate first, always.** Every script calls `runFullGate()` before any
   deployment/config/funding step. A non-zero exit means DO NOT DEPLOY.
3. **No secrets in files, chat, or shell history.** The deployer key is
   used through Foundry's `--account` (encrypted keystore) or `--sender`
   with a hardware/externally-managed signer. Never paste a private key
   or seed phrase anywhere. The scripts only ever read *addresses*.
4. **Dry run before broadcast, every step, every time.** `forge script`
   without `--broadcast` simulates. Review the simulation output, then
   broadcast with the identical command plus `--broadcast`.
5. **Idempotency is real but bounded.** Re-running a script with the same
   env reuses existing deployments and skips already-correct values.
   Funding is the exception: every FundPaymaster run moves exactly the
   amount in `GASPASS_FUND_AMOUNT_WEI` again — that is deliberate, and
   the pre/post balances are printed.
6. **Never silently redeploy.** If `deployments/atlantic-testnet.json`
   already records addresses, a fresh deployment over them reverts
   (`DeploymentRecordConflict`) before any broadcast. Reuse the recorded
   addresses (via the `GASPASS_*_ADDRESS` env vars) or deliberately
   replace the record file first.
7. **The record is written only on broadcast.** A dry run never writes
   `deployments/atlantic-testnet.json`, so simulated addresses can never
   be mistaken for a real deployment. The file's `verified` field stays
   `false` until VerifyDeployment passes.
8. **No fabricated results.** Addresses and transaction hashes come only
   from script output and the broadcast artifacts
   (`broadcast/<Script>.s.sol/688689/run-latest.json`), cross-checked on
   the explorer. Never hand-fill them.

---

## 1. Prerequisites — do not start §3 until all of these hold

| # | Item | Status / how to clear |
|---|---|---|
| P1 | Official competition source (blocker B1) | UNVERIFIED — no official "Gasless Sponsorship competition" was found (Phase 8 audit §4.2). The user supplies the official link/source, or confirms a standalone build. Determines whether submission artifacts matter; does not block a testnet technical deploy. |
| P2 | Testnet-only deployer wallet (blocker B2) | REQUIRED — a fresh testnet-only account, funded with PHRS, used ONLY on Atlantic. Import it into Foundry with `cast wallet import <name> --interactive` (encrypted keystore, never a plaintext file). The account must hold enough PHRS for 7 deployments + wiring + funding + gas. |
| P3 | PHRS funding (blocker B3, B16) | REQUIRED — faucet amount/cooldown/availability are UNVERIFIED (Phase 1 §1: the faucet portal returned no extractable text). Probe the faucet first and record the outcome here before relying on it. Deployment + paymaster deposit both need PHRS. |
| P4 | PUSH0 live probe (blocker B6) | REQUIRED before deploying the real contracts — the paymaster alone contains 454 PUSH0 opcodes (1,450 across all 7 contracts). Deploy a minimal PUSH0-using contract on Atlantic and call it first. If PUSH0 does not execute, STOP: the contracts cannot deploy as compiled. |
| P5 | ERC-1155 live probe (blocker B7) | REQUIRED before deploying the real contracts — deploy a minimal ERC-1155 on Atlantic; mint/transfer/burn. Fallback if it fails: ERC-721 or registry-only entitlement (a design change, not a flag flip). |
| P6 | RPC endpoint that accepts block-hash objects (§2) | REQUIRED for `forge script` — the public RPC rejects them (see §2). |
| P7 | Repo state (blocker B14) | The initial commit exists (see `PHASE_8_1_GIT_SAFETY_REPORT.md`). Record the commit hash in the deployment record (`commit` field) at deploy time. No remote exists yet — the owner must provide one for off-machine backup. |
| P8 | Bundler (blocker B4, B5) | NOT required for deployment itself, but required before any UserOp round-trip (B8/B9). Self-host Rundler v0.10.1 or Alto against a Debug-API endpoint; see `docs/BUNDLER.md`. Do not confuse "contracts deployed" with "system live". |

---

## 2. RPC endpoint — the known `forge script` limitation

`forge script --rpc-url pharos_atlantic` **cannot run against the public
Atlantic RPC** (`https://atlantic.dplabs-internal.com`) today. The node
rejects block-identifier *objects* (`{"blockHash": "0x…"}`) with
`PARAM_VERIFY_ERROR: failed to parse block hash or number` (verified with
raw curl, Phase 8 audit §4 / scripts/README.md). Foundry's fork setup
queries the sender nonce via `eth_getTransactionCount` with a block-hash
object, so even an empty script fails before `run()` executes; `anvil
--fork-url` fails the same way.

**Unblocker:** an alternate Atlantic RPC endpoint that accepts block-hash
objects — e.g. a free Alchemy / dRPC / ZAN / Nirvana Labs account. The
official Pharos docs list only provider names, no public URLs, so this
needs an account key from the user; no URL is invented here. Set it as
`PHAROS_RPC_URL` (or a `foundry.toml` `[rpc_endpoints]` entry) and verify
it with the standalone gate first (§3, step 0). The gate itself is
unaffected — its live checks use only string block tags (`"latest"`).

Until the unblocker lands, the scripts can be rehearsed end-to-end
locally (Appendix A) but cannot be broadcast to Atlantic. **Do not work
around this by pointing the scripts at an untrusted endpoint**: the gate
trusts the RPC it is pointed at (a malicious RPC could fake the identity
reads; the codehash checks raise the bar but do not remove it). Cross-check
the chain ID out of band (explorer, second RPC) before any broadcast.

---

## 3. Deployment sequence

All commands run from the repo root (`~/workspace/pharos-gaspass/`).
Set the environment per step from a local `.env` (git-ignored; never
commit it) — see `.env.example` for the full variable list. The two
values that never change:

```sh
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032
GASPASS_ADMIN=<admin address>   # registry/defender/trust admin, default owner
```

**`PHAROS_RPC_URL` must match `--rpc-url`.** The gate performs its live
reads (`eth_chainId`, `net_version`, `eth_getCode`, `eth_call`) via
`vm.rpc` against `PHAROS_RPC_URL` when set, otherwise the
`pharos_atlantic` endpoint from `foundry.toml` — NOT against the
`--rpc-url` fork. If the two differ, the gate verifies a different
endpoint than the deployment targets. It fails closed (a mismatch is
caught — e.g. the paymaster check fails when the paymaster does not
exist on the gate's endpoint), but the run aborts. Always export
`PHAROS_RPC_URL` to the same endpoint you pass to `--rpc-url`.

**Dry runs need `--sender` too.** The scripts check `msg.sender`
against admin/owner roles in their pre-checks. Without `--sender`,
Foundry uses its default sender (`0x1804c8AB…`), which holds no role,
and Configure/Fund abort with `NotAuthorizedForStep` /
`NotPaymasterOwner` before broadcasting — correctly, but confusingly if
you expected a clean dry run. Pass `--sender <admin>` (Configure) or
`--sender <paymaster-owner>` (Fund) on dry runs as well.

### Step 0 — Standalone gate (no transaction, no key)

```sh
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=<admin address> \
forge script scripts/NetworkSafetyGate.s.sol:NetworkSafetyGateScript \
  --rpc-url pharos_atlantic -vvv
```

Expected: `[GATE] === Network safety gate PASSED ===`, chain ID 688689,
EntryPoint + SenderCreator codehashes matching. **Any failure means STOP:
do not proceed to any later step.** (Against the public RPC today this
fails at fork setup, not at the gate — see §2. That failure is also a
stop: it means the RPC unblocker is not in place.) When using an
alternate RPC endpoint (§2), set `PHAROS_RPC_URL` to it and pass the
same endpoint to `--rpc-url` (see §3).

### Step 1 — Deploy the contracts

```sh
export PHAROS_RPC_URL=<same endpoint as --rpc-url>   # see §3
# Dry run (required first):
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=<admin address> \
forge script scripts/DeployGasPass.s.sol --rpc-url pharos_atlantic -vvv

# Broadcast (identical command + --broadcast, testnet-only account):
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=<admin address> \
forge script scripts/DeployGasPass.s.sol --rpc-url pharos_atlantic \
  --broadcast --account <testnet-only-account> --sender <deployer>
```

What it does, in order: Registry → Defender → StreamController → NFT →
Paymaster → Reservation → TrustRegistry (reservation/trust skippable with
`GASPASS_DEPLOY_RESERVATION=0` / `GASPASS_DEPLOY_TRUST=0`). Then, when
`GASPASS_ADMIN` differs from the deployer, grants `DEFAULT_ADMIN_ROLE` to
the admin on the Registry / Defender / TrustRegistry. Then verifies every
wiring getter on-chain, and writes `deployments/atlantic-testnet.json`
(**broadcast only** — the dry run prints the record it *would* write).

After the broadcast:
1. Copy the addresses from the output into your notes (they are also in
   the record file and in `broadcast/DeployGasPass.s.sol/688689/run-latest.json`).
2. Fill the record's `commit` field with the git commit the deployment
   was built from (`git rev-parse HEAD`).
3. Cross-check each address on the explorer (code present, creation tx
   matches the broadcast artifact).
4. If the deployer and the admin differ, note §7 (the deployer still
   holds `DEFAULT_ADMIN_ROLE` on three contracts — deliberate, to be
   removed deliberately).

Re-running with the same env reuses the deployed contracts (idempotent).
Re-running with `GASPASS_*_ADDRESS` set to an address with no code
reverts. Deploying fresh over a recorded deployment reverts.

### Step 2 — Configure (wire + optional initial policy)

```sh
# All addresses from the record (or the Step 1 output):
export GASPASS_REGISTRY_ADDRESS=<...> GASPASS_DEFENDER_ADDRESS=<...>
export GASPASS_STREAM_ADDRESS=<...> GASPASS_NFT_ADDRESS=<...>
export GASPASS_PAYMASTER_ADDRESS=<...>
export GASPASS_RESERVATION_ADDRESS=<...>   # if deployed
export GASPASS_TRUST_ADDRESS=<...>         # if deployed

# Dry run, then broadcast (same pattern as Step 1; dry run needs
# --sender <admin> too — see §3):
forge script scripts/ConfigureGasPass.s.sol --rpc-url pharos_atlantic \
  --sender <admin> -vvv
forge script scripts/ConfigureGasPass.s.sol --rpc-url pharos_atlantic \
  --broadcast --account <testnet-only-account> --sender <admin>
```

What it does:
1. `registry.setEntitlementToken(nft)` (skipped when already set).
2. `paymaster.setReservation(reservation)` when a reservation is
   configured (skipped when already set; unset = reservation layer
   stays disabled by design).
3. Defender backstop — REQUIRED, not optional (Phase 8.5, 8.5-CRIT-2):
   set ALL THREE env vars before running this step, or the backstop
   stays disabled and the script warns loudly for each missing one:
   - `GASPASS_GLOBAL_SPEND_CAP` — set to the funded EntryPoint deposit
     (Step 3 amount, in wei). The cap is cumulative across ALL policies
     and reads the registry's authoritative total spend: once cumulative
     recorded spend reaches the deposit, no further op validates.
   - `GASPASS_SPEND_RATE_WINDOW` — start: `3600` (seconds). WITHOUT a
     window, `evaluateAndTrip()` can never fire even with a threshold.
   - `GASPASS_SPEND_RATE_THRESHOLD` — set to `globalSpendCap / window`
     (wei/second). The breaker trips when the trailing-window spend rate
     implies the whole cap would drain within one window.
   These are env-driven, not constructor defaults, because they must
   derive from this deployment's own funding (which the contracts cannot
   know). Re-tune after load-test data; until then these starting values
   are the backstop, not a performance claim. The monitor MUST call
   `defender.evaluateAndTrip()` on its cadence — the trip is
   permissionless, but nothing calls it automatically.
4. Defender `GUARDIAN_ROLE` grant, only when `GASPASS_DEFENDER_GUARDIAN`
   is set (deliberate; the role is NOT granted at deployment by design).
5. Optional initial policy (`GASPASS_CREATE_POLICY=1`): creates a
   **DENY-BY-DEFAULT** policy (empty `allowedTargets`/`allowedSelectors`
   — it sponsors nothing) in DRAFT, with the tested harness caps
   (maxGasPerTx 500,000; call 300,000; verification 150,000;
   pre-verification 50,000; maxSpendPerTx 1 ether; perUserCap 10 ether;
   sponsorBudget 100 ether). Optionally authorizes a user
   (`GASPASS_POLICY_USER`) and activates it (`GASPASS_ACTIVATE_POLICY=1`).
   **Record the printed policyId in the deployment record.**
   Targets are added later with `registry.updatePolicy` as a deliberate
   step — never by editing the record.
   Phase 8.5 (8.5-CRIT-2): policy creation is ADMIN-ONLY — the
   operator runs this script as the admin, so creation here is
   unaffected, but NO sponsor can self-create a policy. A created
   policy still sponsors NOTHING until the paymaster owner allowlists
   it: set `GASPASS_ALLOWLIST_POLICY=1` together with
   `GASPASS_ACTIVATE_POLICY=1` for a policy that must sponsor
   immediately (the script calls `paymaster.setPolicyAllowed` and
   post-checks it); leave it 0 and allowlist later as a deliberate
   owner step (`cast send <paymaster> "setPolicyAllowed(bytes32,bool)"
   <policyId> true --account <owner>`). Policies created before the
   allowlist gate existed are DENIED until explicitly allowlisted —
   run the allowlist step for every pre-existing policy at upgrade time.
6. Optional trust rules (`GASPASS_TRUST_POLICY_ID` + `GASPASS_TRUST_*`):
   thresholds default to 0 (disabled), unknown targets fail closed.
   Trust is NOT wired into the paymaster (by design, B12).

The operator must be the registry/defender/trust admin AND the
paymaster/stream owner; otherwise the script reverts before broadcasting.
Post-checks re-read every value and assert the final state.

### Step 2b — REQUIRED: one reservation per paymaster unit (CH-27 residual)

**Do not share one `SponsorshipReservation` across two paymaster
units.** The reservation's pointers are immutable (Phase 8.5.9 deleted
its `setRegistry` / `setStreamController` / `setPaymaster`), and
`settle()` accepts the live policy paymaster **or** the immutable
stored paymaster (`SponsorshipReservation.sol:671-682`) — so one
reservation serving two units lets the stored paymaster settle the
other policy's reservation (Gate D §1 CH-27; demonstrated by
`test_GD_CH27_sharedReservationSettleByStoredPaymaster`). No on-chain
check prevents sharing; the fix is procedural, and this step is
REQUIRED, not advisory.

1. **Deploy one fresh reservation per policy unit.** Use
   `scripts/DeployPerPolicyUnit.s.sol`, which deploys a fresh
   `SponsorshipReservation` per unit (own registry pointer, unit
   stream, unit paymaster) and wires
   `paymaster.setReservation(unit reservation)`. Do NOT point a
   second unit's paymaster at the single shared reservation deployed
   by `DeployGasPass.s.sol`.
2. **Wire before binding and funding.** `setReservation` is one of
   the four Change 8 frozen setters: once a policy is bound AND the
   unit is funded it reverts `PointersFrozenWhileFunded`, so a
   shared reservation wired onto a live unit **cannot be unwired in
   place** — the unit must be abandoned and replaced by a fresh unit
   (same recovery as F-S1-1).
3. **Verify per unit, before Step 3:** for every unit,
   `paymaster.reservation()` equals that unit's reservation address,
   the reservation's stored paymaster equals the unit paymaster, and
   no two units' `paymaster.reservation()` return the same address.
   Record each unit's reservation address in the deployment record
   next to its paymaster.
4. **If a shared reservation is found in an existing deployment:**
   stop, deploy fresh per-unit reservations via
   `DeployPerPolicyUnit.s.sol`, and migrate each policy to a fresh
   unit (a fresh paymaster needs a fresh policy — the 1:1 binding
   forbids re-pointing a policy at another paymaster, CH-26). Never
   fund a unit further while it shares a reservation.

### Step 2c — REQUIRED: wiring attestation (CH-43)

**Do not treat a deployed unit as deployable until its wiring has been
attested.** The Change 8 freeze makes pre-binding pointer choices
permanent once the unit is bound+funded, and a funded-but-unbound unit
can hold live funds — so a wrong pre-binding choice (a foreign
reservation, a defender on a different registry, a codeless pointer)
would be locked in forever if it reached funding.

1. **The per-policy procedure enforces it.** `DeployPerPolicyUnit`
   runs `VerifyWiringLib.verify` TWICE per deploy: after wiring
   (step 5, pre-binding) and after binding (step 8, pre-funding).
   Either failure aborts the procedure — a deploy cannot complete
   without a wiring verification pass. The on-chain setters enforce
   the other half: `setRegistry` / `setDefender` /
   `setStreamController` / `setReservation` reject codeless addresses
   (`PointerHasNoCode`); `address(0)` stays allowed for the three
   optional pointers ("not configured").
2. **Standalone attestation (any unit, any time):**
   ```sh
   GASPASS_PAYMASTER=<paymaster> \
   forge script scripts/VerifyWiring.s.sol --rpc-url pharos_atlantic -vvv
   ```
   Read-only; reverts `WiringCheckFailed(reason)` on any failure.
   What it checks: (1) every configured pointer has code; (2) the
   defender reads the SAME registry as the paymaster; (3) the stream
   controller reads the SAME registry; (4) the reservation (if any)
   reads the same registry and names THIS paymaster (and the same
   stream controller); (5) if a policy is bound, the registry knows
   it AND names this paymaster, and the defender is bound to it.
3. **What it cannot check:** two distinct deployments of the SAME
   audited bytecode are indistinguishable on-chain. A re-point to an
   identical-but-wrong registry is caught only by the consistency
   checks above — so the deployment record must additionally pin the
   INTENDED registry address per unit; this script verifies the unit
   is self-consistent, the record verifies it is the INTENDED unit.
4. **On failure: abandon the unit, never repair it in place.** A
   mis-wired unit holds no deposit yet if the failure is at deploy
   time; if it already holds funds, drain it via the Step 2
   withdrawal procedure and abandon it (same recovery as F-S1-1).

### Step 2d — Fee ceiling is irreversible after first funding (C12-01)

**Decide `FEE_CEILING` before the first funding — there is no way to
change it on a live unit.** `setFeeCeiling` is frozen once a policy is
bound AND the unit holds a deposit (`PointersFrozenWhileFunded`), and
no in-place re-setting path exists:

- Pausing does NOT unfreeze it (the freeze does not read `paused`).
- Draining does NOT unfreeze it: the withdrawal gate always leaves
  `H` (0.0406286 ether) plus live reservations behind, so the deposit
  can never reach 0 — verified by
  `test_8513_C1201_maxWithdrawalCannotReachZeroDeposit`.
- A ceiling change without a coordinated defender re-derivation
  would not help anyway: the funding gate compares the derived cap /
  threshold against the defender's stored values, so a new ceiling
  makes the next funding/rebaseline fail with
  `defender-cap-mismatch` until the defender is re-derived — verified
  by `test_8513_C1201_ceilingChangeWithoutDefenderRederivationBricksFunding`.
  That coordinated re-set is only possible while the unit is
  unfunded, because `setFeeCeiling` itself is frozen once funded.

Procedure (per-policy units, `GASPASS_UNIT_FEE_CEILING_WEI`):

1. Before the first funding run, read the LIVE Atlantic base fee and
   set the ceiling to base fee plus a safety multiple. Record all
   three — the live base fee, the multiple, and the resulting ceiling
   — in the deployment record next to the unit. Never copy the 1 gwei
   test fixture into a deployment.
2. If the live base fee later rises above a unit's ceiling, new
   fundings and rebaselines on that unit revert fail-closed
   (`basefee-above-feeCeiling`); already-funded policies keep
   validating. **Do not fund that unit further.**
3. To change the ceiling, deploy a FRESH unit with the new ceiling
   (`scripts/DeployPerPolicyUnit.s.sol`, same procedure as a normal
   per-policy deployment — see `docs/F_S1_1_REDEPLOY_RECOVERY.md`
   Steps 4–6), migrate users/reserver to the new policy, drain the
   old unit via its withdrawal allowance, and abandon the old unit.
   A fresh policy is required — the 1:1 binding forbids re-pointing
   a policy at another paymaster (CH-26).

This corrects the adoption record's D-6 line ("re-setting it after a
base-fee breach is an owner action", `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`
§D-6): re-setting is an owner action ONLY for units that were never
funded. That file is audit evidence and is not rewritten; the
correction lives here and in the Phase 8.5.13 report.

### Step 3 — Fund the paymaster

```sh
export PAYMASTER_ADDRESS=<paymaster from the record>

# Dry run, then broadcast (sender MUST be the paymaster owner, including
# on the dry run — see §3):
GASPASS_FUND_AMOUNT_WEI=<amount in wei> \
forge script scripts/FundPaymaster.s.sol --rpc-url pharos_atlantic \
  --sender <paymaster-owner> -vvv

GASPASS_FUND_AMOUNT_WEI=<amount in wei> \
forge script scripts/FundPaymaster.s.sol --rpc-url pharos_atlantic \
  --broadcast --account <testnet-only-account> --sender <paymaster-owner>
```

What it does: transfers the amount to the paymaster, calls
`paymaster.depositToEntryPoint(amount)` (the project's own funding path —
the EntryPoint deposit is the only balance the EntryPoint charges), then
verifies `entryPoint.balanceOf(paymaster)` increased by EXACTLY the
amount. Optional stake: `GASPASS_STAKE_AMOUNT_WEI` + required
`GASPASS_UNSTAKE_DELAY_SEC` (verified via `getDepositInfo`).

Funding is additive and explicit — every run moves the full amount again.
**Record the printed deposit in the record's
`entryPointDepositWei` field.** Decide the amount from the faucet balance
and the expected test volume; there is no recommended production amount
yet (the economics of Pharos charge-by-`gas_limit` vs bundler
reimbursement are still unmeasured live — see `docs/BUNDLER.md` §6.1).

### Step 4 — Verify the deployment

```sh
forge script scripts/VerifyDeployment.s.sol --rpc-url pharos_atlantic -vvv
```

Sends no transaction. Checks, against `deployments/atlantic-testnet.json`:
code present at every recorded address; on-chain codehash == the local
build artifact's codehash for every contract **except the paymaster**
(its `entryPoint`/`validityWindow` are immutables embedded in runtime
code, so the artifact hash can never match — the paymaster is verified
by its getters instead); paymaster/stream/defender/reservation getters;
registry/defender/trust admin roles; NFT admin + minter roles. All
failures are printed before the final revert, so one run shows the whole
picture.

Configuration state (entitlement token wired? reservation wired? policy
exists? deposit > 0?) is reported as **warnings, not failures** — the
script is valid right after Step 1 too, before Configure/Fund have run.

When it prints `DEPLOYMENT VERIFIED` with zero failures, set
`"verified": true` in the record and commit the record:

```sh
git add deployments/atlantic-testnet.json broadcast/DeployGasPass.s.sol/688689/run-latest.json
git commit -m "record Atlantic testnet deployment (<date>, <commit>)"
```

(Dry-run broadcast artifacts live under `broadcast/*/dry-run/` and are
git-ignored — they hold simulated addresses, never commit them.)

### Step 5 — First live checks (after verification)

1. Confirm the paymaster's EntryPoint deposit on the explorer.
2. Confirm `paymaster.isLive()` reads true (funded + unpaused + valid
   wiring) — via `cast call` (see Appendix B) or the SDK once it is
   pointed at the deployment.
3. Live UserOps have since been submitted via direct `handleOps`
   (op2/op3 succeeded; op1 failed AA95 — see the `forge -g 250` fix
   below). There is still **no public bundler** and no Debug-API
   safe-mode path: self-hosted round-trip proven 2026-12-13
   (bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool; `docs/BUNDLER.md` §11) — do not claim a public endpoint or
   safe-mode compliance.

### Live UserOp submission — AA95 out-of-gas fix (`forge -g 250`)

**Evidence (live proof, Phase 8.5.76):** the first live sponsored UserOp
(op1) failed with **AA95 (out of gas)** at a 650,378 gas limit; re-submitting
with a 1,500,000 gas limit succeeded cleanly (op2/op3). The recorded fix is
to pass a generous gas multiplier to Foundry when scripting live UserOp /
`handleOps` submissions:

```sh
forge script <LiveUserOpScript> --rpc-url <atlantic-rpc> -g 250 --broadcast ...
```

`-g 250` sets the gas estimate multiplier to 250%, so the transaction gas
limit is padded well above the raw estimate instead of landing near the
650k level that produced AA95. Do not submit live UserOps with default gas
estimation on Atlantic; if AA95 recurs, raise the explicit gas limit toward
the proven-clean 1,500,000 rather than retrying at the same limit.

---

## 4. Re-running, upgrading, and re-deploying

- **Re-run any step** with the same env: deployments are reused,
  correct values are skipped, funding moves the stated amount again.
- **Redeploy ONE contract**: set its `GASPASS_*_ADDRESS` to the OLD
  address for the others and leave the redeployed one unset — but note
  the dependents: a new Registry requires re-wiring the Defender /
  Stream / Paymaster / Reservation (their registry pointers) via
  ConfigureGasPass or the contracts' own setters, and a new Paymaster
  requires re-funding (deposits do not move). Prefer a full fresh
  deployment over a partial one unless the dependency is understood.
- **A redeployed contract gets a NEW address**: update the record, the
  SDK config (`registryAddress` / `paymasterAddress` — required, no
  defaults), and the dashboard env (`VITE_*_ADDRESS`) together.
- **Never edit the record by hand** except the `commit`, `policyId`,
  `entryPointDepositWei`, and `verified` fields, which are operator-filled
  from script output.

---

## 5. Rollback / pause (no redeploy needed)

- **Pause the paymaster** (owner or guardian): `paymaster.pause()` —
  validation rejects while paused; `unpause()` resumes (owner only —
  the guardian can pause but cannot unpause). The guardian can ONLY
  pause, never unpause or change config.
- **Pause a policy**: `registry.pausePolicy(policyId)` (sponsor or admin);
  `activatePolicy` resumes. A revoked policy can never be re-activated.
- **Revoke a user**: `registry.revokeUser(policyId, user)`.
- **Withdraw the deposit**: `paymaster.withdrawFromEntryPoint(to, amount)`
  (owner only). The EntryPoint deposit is recoverable; nothing is burned.
- **Unstake**: `paymaster.unlockStake()`, wait out the delay, then
  `paymaster.withdrawStake(to)` (owner only).
- **Disable the reservation layer**: `paymaster.setReservation(address(0))`
  (owner only) — validation/settlement behave exactly as before the layer
  existed.
- There is no "undeploy": contracts are immutable once deployed. Rollback
  means pause → fix → redeploy at a new address → re-wire → re-verify.

---

## 6. What this procedure does NOT do

- It does not prove PUSH0 executes on Atlantic (B6) or ERC-1155 works
  there (B7) — run those probes FIRST (§1, P4/P5). If either fails, STOP.
- It does not set up a bundler (B4), a Debug-API endpoint (B5), or a live
  EntryPoint round-trip (B8/B9). Those are separate work items; see
  `docs/BUNDLER.md`.
- It does not create a funded policy that sponsors real traffic: the
  initial policy is deny-by-default, and targets must be added with
  `updatePolicy` deliberately.
- It does not wire trust into the paymaster (B12, by design).
- It does not touch Mainnet, ever.
- It does not manage keys: key creation, storage, and rotation are the
  operator's job (Foundry keystore / hardware signer; testnet-only keys).

---

## 7. Post-deploy hardening (do deliberately, after verification)

1. **Deployer admin roles**: the deployer holds `DEFAULT_ADMIN_ROLE` on
   the Registry, Defender, and TrustRegistry by construction. If the
   deployer is a throwaway deployment account, grant the role to the
   long-lived admin (DeployGasPass already does this when
   `GASPASS_ADMIN != deployer`) and then have the deployer call
   `renounceRole(DEFAULT_ADMIN_ROLE, deployer)` on each — only after
   confirming the admin can operate everything (a wrong renounce locks
   the contract's admin functions).
2. **Guardian** (future hardening step — not done on the live units,
   where guardian = none and one operator key administers everything;
   multisig/timelock undeployed, `LIMITATIONS.md` item 9): set a
   distinct guardian address (`GASPASS_GUARDIAN` at deploy time, or
   `paymaster.setGuardian(...)` later) so emergency *pause* does not
   depend on the owner key alone. The guardian is pause/freeze-only:
   it cannot unpause/unfreeze, loosen caps, or move deposits/budgets;
   unpause stays owner-only. Same for the defender's `GUARDIAN_ROLE`
   (ConfigureGasPass step 4).
3. **Ownership transfer**: if the long-lived owner differs from the
   deployer, transfer ownership (`transferOwnership`) on the Paymaster /
   Stream / Reservation only after the new owner is verified to act.
4. **Record the admin/owner/guardian set** in the deployment record's
   notes and in the repo's ops notes.

## 8. Phase 8.5 hardening (stake floors, legacy-flag flip, SPOF pinning, settlement reconciliation)

Added by the Phase 8.5 remediation fix pass (Sergeant 3). All of
this is deployment-time procedure, not code — except where noted.

### 8.1 Stake floors (8.5-MED-1)

`addStake` enforces on-chain floors: `MIN_STAKE_WEI = 0.1 ether`
(0.1 PHRS) and `MIN_UNSTAKE_DELAY_SEC = 3600` (1 h) — below either,
the call reverts (`StakeBelowMinimum` /
`UnstakeDelayBelowMinimum`). The on-chain floor blocks only the
degenerate zero-stake case; the RECOMMENDED deployment values are
stronger — **stake ≥ 1 PHRS, unstake delay ≥ 24 h (86,400 s)** — set
them via `FundPaymaster` (`GASPASS_STAKE_AMOUNT_WEI` in wei,
`GASPASS_UNSTAKE_DELAY_SEC` in seconds; a stake without a delay, or
a delay without a stake, reverts script-side). Before the first
UserOp, verify on-chain:

```sh
cast call <paymaster> "getDepositInfo()" --rpc-url "$PHAROS_RPC_URL"
# stake >= 1 PHRS and unstakeDelaySec >= 86400
```

The floor is necessary, NOT sufficient, for ERC-7562 safe-mode
compliance: the live T13 tracer verdict is still blocked (needs a
Debug-API endpoint + a testnet wallet + PHRS) and is still required
before claiming safe-mode compliance.

### 8.2 Legacy-flag flip plan (8.5-MED-1, 8.5-LOW-11)

The paymaster accepts legacy 84-byte `paymasterAndData` while
`legacyPaymasterDataAllowed` is true (deployed default). After the
SDK 116-byte migration is confirmed — no 84-byte ops in the
monitoring window — the owner flips it off in a DEDICATED
transaction (never bundled with other config changes, so a failure
is unambiguous):

```sh
cast send <paymaster> "setLegacyPaymasterDataAllowed(bool)" false \
  --private-key "$ADMIN_KEY" --rpc-url "$PHAROS_RPC_URL"
cast call <paymaster> "legacyPaymasterDataAllowed()" --rpc-url "$PHAROS_RPC_URL"
# must print false; a legacy 84-byte op must now revert InvalidPaymasterData
```

The flip closes LOW-11 (legacy context fallback) and the legacy
TIMESTAMP validation path (the 96-byte context settles against the
current `streamOf`, the 128-byte fallback substitutes the floor —
both bounded to pre-upgrade ops inside the ≤15 min validity window,
and both die with the flip).

### 8.3 Defender / registry SPOF pinning (8.5-MED-2)

Defender reads on the validation path are fail-closed try/catch
(a reverting defender halts validation; a codeless defender
address halts it too). The registry is NOT wrapped — a reverting
registry already fails validation closed — so the registry remains
a liveness single point of failure by design. Mitigation is
procedural: record the deployed defender and registry addresses
**and their codehashes** in the deployment record; `VerifyDeployment`
already checks `paymaster.registry == record` and
`paymaster.defender == record` plus the registry/defender
codehashes — confirm those checks pass after any rotation, and run
a dry-run validation probe (one sponsored op on testnet, or a
`cast call` simulation of `validatePaymasterUserOp`) before the
rotated wiring serves traffic. Never rotate defender and registry
in the same transaction.

### 8.4 Settlement reconciliation (8.5-LOW-8)

The monitor MUST reconcile the EntryPoint deposit against
`SpendSettled` + `SpendRecordFailed` +
`StreamDailySpendRecordFailed` + `PostOpReverted` events. There is
NO on-chain repair path for an unrecorded base portion:
re-recording it would double-count tx counts, so the residual is
accepted and reconciled off-chain. A stream **pause** between
validation and inclusion is a second trigger for the same
double-revert unrecorded-spend residual as a cancellation (pause
is owner-only, not attacker-reachable).

### 8.5 Sponsor allowlist warning (8.5-LOW-9)

The allowlist is CROSS-PRODUCT by design: any allowed selector is
usable on any allowed target (per-(target, selector) pairs would be
a breaking policy-struct change). Sponsors must only allowlist a
selector that is safe on EVERY allowlisted target. In particular,
never allowlist a target whose ABI includes a selector that is also
allowlisted for a different, sensitive target.

### 8.6 Entitlement-token checklist (8.5-LOW-12)

`setEntitlementToken` deliberately accepts `address(0)` (the
fail-closed unwire escape hatch) and any token code — the read path
fails closed on an unwired or non-contract token. Before wiring a
token, verify it is the deployed GasPassNFT address **and**
codehash (`cast code <token>` against the deployment record); never
wire an unverified token. `setTokenExpiry` accepts any timestamp —
a past expiry is a deliberate immediate expiry.

### 8.7 Reservation griefing bound, corrected (8.5-LOW-4/5/6)

The pre-8.5 bound ("at worst lock a user's OWN remaining quota")
understated the grief: N distinct hashes could lock a victim's
FULL available quota. Current mitigations: at most **10 live
reservations per (policy, user)** (`TooManyLiveReservations`
beyond that); `reserve()` checks stream ownership, per-policy
budget, and the user's daily spend at reserve time; a victim can
free all their live reservations in one transaction
(`releaseAll`). Exposure is now bounded to ≤1 h (the reservation
TTL) and remediable by the victim without sponsor help.

---

## Appendix A — Local rehearsal (proves script mechanics, NOT Atlantic)

The full sequence can be rehearsed against a local anvil node. This
exercises the gate, the deploy order, the wiring, the funding math, and
the record write — it proves nothing about Atlantic (PUSH0, ERC-1155,
the real EntryPoint, the real RPC).

```sh
# 1. Fetch the canonical bytecode from the live RPC (read-only):
cast code 0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
  --rpc-url https://atlantic.dplabs-internal.com > /tmp/entrypoint.hex
cast code 0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C \
  --rpc-url https://atlantic.dplabs-internal.com > /tmp/sendercreator.hex

# 2. Start anvil with Atlantic's chain ID:
anvil --chain-id 688689 --port 8545 &

# 3. Etch the canonical code at the canonical addresses (anvil cheatcode):
cast rpc anvil_setCode 0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
  "$(cat /tmp/entrypoint.hex)" --rpc-url http://127.0.0.1:8545
cast rpc anvil_setCode 0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C \
  "$(cat /tmp/sendercreator.hex)" --rpc-url http://127.0.0.1:8545

# 4. Dry run, then broadcast against the local node (anvil account #0).
#    NOTE: PHAROS_RPC_URL must match --rpc-url (see §3) — the gate's live
#    reads go to PHAROS_RPC_URL, not to the --rpc-url fork.
export PHAROS_RPC_URL=http://127.0.0.1:8545
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
forge script scripts/DeployGasPass.s.sol --rpc-url http://127.0.0.1:8545 -vvv

GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
forge script scripts/DeployGasPass.s.sol --rpc-url http://127.0.0.1:8545 \
  --broadcast --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 \
  --unlocked
```

Expected: the dry run passes the gate and prints the record it *would*
write; the broadcast writes `deployments/atlantic-testnet.json` with the
locally-deployed addresses. **After a rehearsal, restore the template**
(`git checkout -- deployments/atlantic-testnet.json`) and delete the
`broadcast/` dry-run artifacts — rehearsal addresses are NOT an Atlantic
deployment and must never be recorded as one. The rehearsal also proves
the negative case: point any script at a plain anvil node (chain ID
31337) and the gate aborts with
`WrongChainId(31337, 688689)`. (A brand-new anvil at block 0 fails
earlier, with `RpcUnreachable` — the gate's liveness check requires a
nonzero latest block; send any transaction first.)

Rehearsal results (2026-12-07, Foundry 1.10.1, this checkout): dry run
and broadcast both pass the gate; all 7 contracts deploy; Configure
wires the NFT + reservation, creates/activates a deny-by-default policy
and configures trust rules; Fund deposits exactly 5 ether and stakes 1
ether with the requested delay; VerifyDeployment passes with 0 failures
(6 exact codehash matches + paymaster getter/role checks); a fresh
deploy over the record reverts with `DeploymentRecordConflict`; a
reuse-only re-run reuses all 7 addresses and preserves the recorded
policyId/deposit/commit/verified/notes.

## Appendix B — `cast` equivalents (read-only spot checks)

```sh
RPC=https://atlantic.dplabs-internal.com
EP=0x0000000071727De22E5E9d8BAf0edAc6f37da032
PM=<paymaster>

cast chain-id --rpc-url $RPC
cast code $EP --rpc-url $RPC | wc -c            # expect 16035 bytes
cast call $EP "balanceOf(address)(uint256)" $PM --rpc-url $RPC
cast call $PM "entryPoint()(address)" --rpc-url $RPC
cast call $PM "isLive()(bool)" --rpc-url $RPC
cast call $PM "owner()(address)" --rpc-url $RPC
```

## Appendix C — Environment variable reference

| Variable | Required by | Purpose |
|---|---|---|
| `GASPASS_ENTRYPOINT` | all scripts (gate) | Canonical EntryPoint v0.7.0 address; must equal `0x0000000071727De22E5E9d8BAf0edAc6f37da032` |
| `GASPASS_ADMIN` | Deploy, Configure (gate) | Admin address; default owner |
| `PHAROS_RPC_URL` | all scripts (optional) | Which RPC to query; chain identity is still verified against hardcoded constants |
| `PAYMASTER_ADDRESS` | Fund, gate check [7] | Deployed paymaster (set by Deploy/Configure from `GASPASS_PAYMASTER_ADDRESS`) |
| `GASPASS_OWNER` | Deploy | Owner of NFT / stream / paymaster / reservation (default: admin) |
| `GASPASS_GUARDIAN` | Deploy | Paymaster guardian (default: none) |
| `GASPASS_NFT_BASE_URI` | Deploy | NFT metadata base URI (default: empty) |
| `GASPASS_VALIDITY_WINDOW` | Deploy | Paymaster validity window, seconds, 60–3600 (default: 900) |
| `GASPASS_DEPLOY_RESERVATION` / `GASPASS_DEPLOY_TRUST` | Deploy | Deploy the optional contracts (default: 1) |
| `GASPASS_REGISTRY_ADDRESS` etc. | Deploy, Configure | Reuse an existing deployment instead of deploying fresh |
| `GASPASS_FUND_AMOUNT_WEI` | Fund | PHRS to deposit, wei (> 0) |
| `GASPASS_STAKE_AMOUNT_WEI` / `GASPASS_UNSTAKE_DELAY_SEC` | Fund | Optional stake (delay required when staking) |
| `GASPASS_CREATE_POLICY` / `GASPASS_POLICY_ID` | Configure | Create vs reuse the initial policy (mutually exclusive) |
| `GASPASS_POLICY_*` | Configure | Initial-policy caps (defaults = tested harness defaults) |
| `GASPASS_POLICY_USER` / `GASPASS_ACTIVATE_POLICY` | Configure | Authorize a user / activate the policy |
| `GASPASS_ALLOWLIST_POLICY` | Configure | Allowlist the policy on the paymaster (Phase 8.5, 8.5-CRIT-2; default DENY — a policy spends nothing until allowlisted) |
| `GASPASS_GLOBAL_SPEND_CAP` / `GASPASS_SPEND_RATE_THRESHOLD` / `GASPASS_SPEND_RATE_WINDOW` | Configure | Defender backstop (Phase 8.5, 8.5-CRIT-2) — REQUIRED at deployment: cap = funded deposit; window = 3600 s; threshold = cap / window. All three default to 0 = disabled in the contracts. |
| `GASPASS_TRUST_POLICY_ID` / `GASPASS_TRUST_*` | Configure | Trust rules for a policy (trust registry required) |
