# Topology protection matrix, owner-key risk, and size/RPC runbooks

Canonical answer to "which unit has which protection?" The machine-readable
source of truth is `TOPOLOGY_PROTECTION_MATRIX` + `topologyUseWarnings()` in
`sdk/src/topology.ts` (exported from `gaspass-sdk`); this page renders it.
If the two disagree, the code table wins and this page is the bug.
Presets carry **no addresses** — a preset names a topology, never a live
deployment. `verify-wiring` means: the layer exists in the contracts, but
whether *your* deployment wired it must be read on-chain
(`defender()` / `reservation()` / `streamController()` pointers and role
grants) before relying on it. It is deliberately not a "yes".

## 1. Protection matrix

| Topology | Deposit isolation (B-1:1) | Per-operation scoped-grant scope | Defender | Reservation | Streams | Legacy 84-byte paymasterData |
|---|---|---|---|---|---|---|
| `per-policy-unit` | yes | **no — scope-blind legacy** | verify-wiring | verify-wiring | no (latched unit only) | no |
| `singleton` | **no — shared deposit** | **no — scope-blind legacy** | verify-wiring | verify-wiring | no (latched unit only) | no |
| `scoped-proof-unit` | yes | yes | no (minimal proof) | no (minimal proof) | no | no |
| `full-stack-unit` | yes | yes | yes | yes | verify-wiring (latched only) | no |
| `native-sponsor` | n/a (native locked balance) | n/a (willPay model) | n/a | n/a | n/a | no |

Scope of this table: it renders the SDK topology *presets*
(`sdk/src/topology.ts`), which carry no addresses. It is not the list
of deployed units — the six deployed ERC-4337 topologies (including
the R-23 closure unit, streams ON there only, and the quota unit,
QuotaEngine maximal live there only) are in
[`TOPOLOGY_MATRIX.md`](TOPOLOGY_MATRIX.md), which also states the
fragmentation plainly: no single deployed unit combines scoped
grants, streams/R-23 closure, and QuotaEngine maximal.

Reading rules:

- **Scope-blind legacy** (`per-policy-unit`, `singleton`): a scoped grant
  authorizes the *whole policy allowlist* up to `maxCost`, not just its
  signed target/selector. Mitigation until migration: dedicate one policy
  per scope. The SDK reads `getAuthorization()` / `isAuthorized()` are
  scope-blind existence checks, are `@deprecated`, and emit a once-per-process
  runtime warning (`LEGACY_SCOPE_BLIND_DEPRECATION`); gate on
  `getAuthorizationForCalls(policyId, user, calls)` instead — and note that
  read only *enforces* per-operation scope on a per-operation topology.
- **Shared deposit** (`singleton`): no B-1:1 bound; a compromised sponsor is
  bounded only by policy caps and, if wired and enabled, defender caps
  (which default OFF — turning them on is an operator decision with
  false-halt risk, see `LIMITATIONS.md` item 2).
- **Streams** are safe only on a stream-bound latched unit
  (`enableStreamBounds`); everywhere else keep them OFF.
- Before integrating, call
  `topologyUseWarnings(name, { scopedGrants, streams, sharedDepositOk })`
  and treat every returned warning as a decision to record, not noise.

## 2. Single-key owner risk — guardian/timelock runbook (undeployed)

**Honest state: one operator key administers the deployed units; no
separate guardian is appointed on the live units (guardian = none),
and multisig/timelock are undeployed with no signers and roles not
renounced** (`LIMITATIONS.md` item 9). That key is today a single
point of compromise for admin actions (pause/unpause, guardian and
pointer changes, cap loosening via re-activation). The guardian role
exists in the contracts as pause/freeze-only — it cannot
unpause/unfreeze, loosen caps, or move deposits/budgets — but
appointing a distinct guardian is step 1 of the runbook below, a
future step, not the current state; no second key can halt
sponsorship independently today. Drain bound: on a per-policy unit a
compromised sponsor/operator is confined to that policy's deposit
(MED-1 B-1:1); the singleton's shared deposit is the exception,
bounded only by policy caps and any defender caps actually enabled
(they default OFF). Nothing in this repo should be read as governance. The runbook below is a *plan*, each step
needs explicit owner authorization and its own deployment record; no step
has been executed by writing this page.

1. **Separate the guardian first (cheapest, no timelock needed).** Set a
   guardian address distinct from the owner (`setGuardian(...)` /
   deploy-time `GASPASS_GUARDIAN`; defender `GUARDIAN_ROLE` likewise).
   The guardian can pause but cannot unpause — a compromised guardian can
   halt sponsorship, it cannot loosen caps or move deposits. Verify by
   reading `guardian()` back and recording it in the deployment record.
2. **Move loosening actions behind a timelock.** Deploy a timelock
   (e.g. OpenZeppelin `TimelockController`, already in the pinned
   submodule) with a delay long enough for the monitor (§4) to alert and
   a human to react (testnet: hours; any value-bearing deployment: days).
   Transfer ownership of registry/paymaster/defender to the timelock;
   keep the guardian *outside* the timelock so emergency pause stays
   instant. Proposers = multisig, executors = multisig or open-after-delay,
   canceller = guardian. Until signers exist, do not deploy a timelock
   controlled by the same single key and call it decentralization — that
   adds delay, not safety, and is worse than honest single-operator.
3. **Rotate the operator key** after any suspected exposure, and after
   the timelock transfer re-verify every pointer/role by read-back.
   Key rotation remains the owner's outstanding action.
4. **What a compromised owner key can/cannot reach today:** it can pause,
   re-point layers on units whose pointers are not frozen, and loosen
   policy caps; on a per-policy unit the loss is bounded by that policy's
   deposit (B-1:1), on the singleton by the shared deposit and any caps
   actually enabled. It cannot spend another policy's isolated deposit
   on a per-policy unit, and it cannot make a scope-blind unit enforce
   per-operation scope — that requires migrating to a per-operation
   topology, not a key change.

## 3. EIP-170 size alarm and migration playbook

Runtime limit is 24,576 B. Current tight margins (HEAD, `LIMITATIONS.md`):
paymaster **lib 24,498 B (78 B margin — the tightest contract in the
repo)**, paymaster 24,281 B (295 B margin), QuotaEngine 23,764 B
(812 B margin), verified by re-running the size gate at this HEAD.
Gates already in CI: the SDK job runs
`node scripts/check-contract-sizes.mjs` (fails over limit, WARN under
1,000 B margin); the report-only job re-runs it with `--warn-margin=2000`
so growth is visible a release earlier. Neither gate deploys anything.

When a change would cross (or nearly cross) the limit, in order:

1. **Do not** raise optimizer runs / change compiler settings silently —
   the stream-controller codehash pin is per-exact-build; any build change
   requires recomputing the pin from the exact deployed artifact and
   re-running the clone-smoke pin tests.
2. Move cold code behind the existing library/external-call seams
   (paymaster lib, registry forward) before adding features to the
   paymaster itself; measure with the size script after each move.
3. Prefer new *units* over growing live contracts: contracts here are
   non-upgradeable, so "migration" = deploy a fresh unit, wire pointers,
   register policies/grants, prove with a sponsored op, then drain/retire
   the old unit. Pointers on funded legacy units are frozen — a size fix
   never edits a live unit in place.
4. Any redeploy needs its own owner-approved plan with a spend cap,
   read-back verification, and an evidence record; this playbook
   authorizes none of that.

## 4. RPC fallback and hosted monitor — honest state

- **SDK reads:** `sponsorshipProvider.rpcFallbackUrls` (max 4) adds ordered
  read fallbacks after `rpcUrl` via viem's `fallback` transport; duplicates
  are dropped and every URL is validated at `init()`. Reads only — it never
  changes the bundler URL and never replays a submission. **Same-chain
  warning:** the init chain-id check sees whichever endpoint answers; a
  fallback serving a different chain is a config bug the SDK cannot detect
  per-endpoint. Only list endpoints you have verified serve your `chainId`.
  With no fallbacks configured, behaviour is unchanged (single `http`).
- **No hosted monitor exists.** The detector feed is browser-local and
  bounded (10,000-block window), and the daemon
  (`detector/monitor/gaspass_pipeline.py`) is operator-run with persistent
  cursor/reorg retraction/backoff. RPC failure renders UNKNOWN, never
  zero-as-live; no uptime claim is made (`LIMITATIONS.md` item 7). A hosted
  monitor would need an operator, a persistence/alerting story, and its own
  honesty labels — it is future work, not a feature to imply.

## 5. Report-only CI (coverage / fuzz / size alarm; Slither skipped)

`.github/workflows/ci.yml` has a `report-only` job (coverage summary,
deeper fuzz at 2,000 runs, 2,000 B size alarm; the Slither step is
labelled SKIPPED — not pinned/installed, so it reports a skip unless a
binary happens to be preinstalled). Every
step is `continue-on-error`; it never gates merges — the exact-green
Foundry job is the gate. Slither is **not** pinned into the supply chain:
the step reports a plain skip when the binary is absent rather than
installing an unpinned package. Promoting any report-only signal to a
gate is a separate reviewed change: baseline first, then enforce.
