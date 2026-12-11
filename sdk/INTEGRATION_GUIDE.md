# GasPass Integration Guide — One-Time Activation & Reusable Integration Platform

Feature 2, Phase 8.5.78. This guide covers the whole workflow:

```
Sponsor activates ONCE  →  Developer integrates ONCE  →  Eligible users
perform REPEATED gasless transactions (zero gas to the user).
```

Code: `sdk/src/activation.ts` (`activateSponsorshipOnce`,
`POLICY_TEMPLATES`, `registerApplication`, `discoverEligiblePolicies`,
`requestSponsorship`). Templates: `sdk/templates/`. Example DApp:
`sdk/examples/gasless-dapp/` (run it: `npm run example:gasless-dapp`
from `sdk/`).

## 1. The workflow, and what each side pays

| Step | Who | How often | What it costs |
|---|---|---|---|
| Activation (`activateSponsorshipOnce`) | Sponsor | Once per policy | One-time gas fees for the setup transactions (paid by the sponsor wallet) + the funded deposit (see below) |
| Funding the deposit | Sponsor | Once (top up later if needed) | **NOT a cost**: the sponsor's own funds moved into the EntryPoint deposit. Still the sponsor's, backing future sponsorship, withdrawable by the owner (timelock is **not deployed** and has no
signers yet — single-operator interim; see `../SUBMISSION_README.md`). |
| Integration (`GasPass.init` + `registerApplication`) | Developer | Once per app | Reads only (no transactions) |
| Sponsored transaction (`requestSponsorship` → `execute`) | User | Repeated | **Zero gas to the user.** The sponsor's deposit is charged the settled cost at settlement. |
| `reserve()` / `markValidated()` / `markFailed()` | Reserver | Per UserOp (mandatory-reservation policies) | Gas for these small transactions, paid by the **reserver** role-holder — in production the sponsor/operator, not the user. |

The activation report (`ActivationReport`) prints this split
exactly: `activationGasFeesWei` (one-time), `fundedDepositWei`
(deposit, not a cost), `depositAfterWei` (the budget subsequent
transactions draw on). Measured on local anvil (example DApp run):
activation fees ≈ 0.00133 ETH, deposit 2 ETH, three sponsored
`foo()` calls settled ≈ 0.00328 ETH total from the deposit.

## 2. Prerequisites

- The GasPass system is deployed: registry + one per-policy paymaster
  unit + defender + reservation (see
  `scripts/DeployPerPolicyUnit.s.sol`, or the SDK's local fixture
  `sdk/examples/local-deploy.ts`).
- The activating wallet must be the registry admin/sponsor **and** the
  paymaster + defender owner (on a local dev chain: the deployer).
- A self-hosted bundler (Rundler/Alto) URL for production submissions.
  There is **no** public bundler for Pharos Atlantic; the SDK never
  claims otherwise.
- The SDK never holds a private key and never deploys contracts.

## 3. Sponsor: one-time activation

```ts
import { activateSponsorshipOnce } from '@pharos-gaspass/sdk';

const report = await activateSponsorshipOnce({
  publicClient, walletClient, chain,
  registryAddress, paymasterAddress,
  template: 'conservative',
  policyBindings: {
    sponsor, paymaster: paymasterAddress,
    allowedTargets: [myAppAddress],
    allowedSelectors: [fooSelector, barSelector],
  },
  feeCeiling: 5_000_000_000n,          // 5 gwei — the live deployment value
  fundingAmount: parseEther('2'),      // target EntryPoint deposit
  users: [userSmartAccountAddress],     // authorized under the policy
});
```

The steps mirror the production deployment procedure exactly
(`scripts/DeployPerPolicyUnit.s.sol` steps 6–11):

1. **create-policy** — from the template, or reuse an existing
   `policyId`. The registry assigns the ID
   (`keccak256(abi.encode(registry, nonce))`).
2. **set-fee-ceiling** — must precede the funding derivation, and is
   frozen once the unit is bound+funded, so it is set now.
3. **configure-defender** — the funding derivation reads the
   defender's spend-rate window (operator-chosen input, default
   3600 s) and derives (cap, threshold) from it; the helper sets all
   three. Nothing is guessed.
4. **allowlist-policy** — binds the policy to this paymaster unit
   (`boundPolicyId` is verified afterwards; a mis-bound unit is never
   funded).
5. **authorize-users** — `authorizeUser` per user (no expiry by
   default; pass `expiry` via `GasPass.activate` for a bounded grant).
6. **fund-deposit** — the shortfall is transferred to the paymaster,
   the funding gate is re-read at the exact new total, and
   `fundPolicy` moves it into the EntryPoint deposit. Funding **never**
   uses a direct EntryPoint `depositTo`: that would leave
   `fundedTotal` at 0 and trip `UnaccountedSurplus` on every
   validation (Phase 8.5.8, U-7 §7).
7. **activate-policy** — DRAFT → ACTIVE, verified afterwards with
   `isPolicyActive`.

Every step is **read-first and idempotent**: a step whose on-chain
state already matches is skipped and reported as such, so re-running
activation after a partial run (or on an already-active sponsorship)
is safe and never re-spends. A failed step throws a typed
`ActivationError` and stops — activation never proceeds past a failed
gate.

### Funding rule (FG-8) — read this first

The funding gate **requires a mandatory-reservation policy**
(`requiresReservation == true`). The `conservative` template sets it;
the `demo` template does not and **cannot** be funded through the
gated path — activation fails closed with a clear error naming FG-8
instead of a cryptic `FundingGateRejected` revert. An unfunded policy
activates fine but sponsors nothing (every op fails validation with
AA31 until funded). Other sizing rules (`GasPassPaymasterLib._derive`):
the deposit must cover holdback + worstPrime
(`maxSpendPerTx + 90,600 × feeCeiling + 0.0603 ether`, then doubled);
`feeCeiling` must exceed the base fee; the defender window must be
1 s…1 day. If funding is requested and the current fee ceiling is 0
with no `feeCeiling` given, activation refuses to guess one.

## 4. Reusable policy configuration

```ts
import { POLICY_TEMPLATES, buildPolicyFromTemplate } from '@pharos-gaspass/sdk';

const input = buildPolicyFromTemplate('conservative', {
  sponsor, paymaster,
  allowedTargets: [myAppAddress],
  allowedSelectors: [fooSelector],
  overrides: { perUserCap: parseEther('0.05') },  // tighten one cap
});
```

| Template | For | Spend caps | Reservation |
|---|---|---|---|
| `demo` | Local development only | Loose (1 ETH/tx, 10 ETH/user, 100 ETH budget) | Off — **cannot be funded via the gated path (FG-8)** |
| `conservative` | First live sponsorship | Tight (0.01 ETH/tx, 0.1 ETH/user, 1 ETH budget, daily limits) | **On** — fundable |
| `daily-allowance` | Recurring daily use | 0.05 ETH/tx, 1 ETH/user, 10 ETH budget, daily limits | Off (override `requiresReservation: true` to fund it) |

Templates carry **only** the numeric caps + flags; the bindings
(sponsor, paymaster, allowlist) are always caller-supplied, so a
template can never silently point sponsorship at the wrong contracts.
The builder validates: `maxGasPerTx > 0`, per-component caps ≤
`maxGasPerTx`, 4-byte selectors, valid addresses. Cap semantics
(registry): 0 = UNLIMITED for spend/count caps, 0 = no expiry, 0 =
use `maxGasPerTx` for per-component gas caps. Note the gas bound
must accommodate the SDK's standard UserOp limits (200k call + 500k
verification + 100k preVerification = 800k total) — the
`conservative` template's bound is 1,000,000 for exactly that reason;
its conservatism is in the **spend** caps.

## 5. Developer: integrate once

```ts
import { GasPass, GasPassInspector, registerApplication } from '@pharos-gaspass/sdk';

// Once, at startup:
const gasPass = await GasPass.init({
  walletClient,            // the SMART-ACCOUNT OWNER's wallet (signs UserOps)
  policyId, accountAddress,
  sponsorshipProvider: { bundlerUrl, registryAddress, paymasterAddress, rpcUrl, chainId },
  publicClient, initCode, gasLimits, /* … */
});
const inspector = new GasPassInspector(
  { registryAddress, paymasterAddress, entryPointAddress, rpcUrl, chainId },
  publicClient,
);

// Once, to validate the sponsorship is live and record the binding:
const registration = await registerApplication({
  inspector, appName: 'My Gasless App', policyId, accountAddress,
});
// Save it as gaspass-app.json; load it at startup with parseApplicationRegistration()
// (which validates the shape — a hand-edited file can never silently change
// the policy, paymaster, or allowlist the app runs against).
```

`registerApplication` validates on-chain first: the policy must exist
and be ACTIVE and the paymaster must be live — a registration is never
issued for a dead sponsorship. Registration is **off-chain
configuration**: there is no on-chain app registry contract, and this
module never claims otherwise.

## 6. Sponsorship eligibility discovery

```ts
import { discoverEligiblePolicies, listPolicyIds } from '@pharos-gaspass/sdk';

// Which policies in the registry can sponsor THIS user for THIS call?
const eligible = await discoverEligiblePolicies(inspector, {
  user, target, selector, maxGasLimit: 800_000n,
});
// → [{ policyId, evaluation }] — only the eligible ones, each with its
//   full evaluation (worst-case cost, per-check breakdown).

// Or enumerate the registry yourself:
const ids = await listPolicyIds(publicClient, registryAddress);
```

Policy IDs are `keccak256(abi.encode(registry, nonce))` with dense
nonces from 1, so enumeration is a sequential probe that stops at the
first missing nonce. It is bounded by `maxPolicies` (default 100);
hitting the bound throws rather than silently truncating. The
inspector is bound to ONE paymaster, so a policy bound to a different
paymaster evaluates ineligible (paymaster-mismatch check) —
discovery answers "which policies can sponsor this user through this
paymaster". Evaluations are **advisory**: the paymaster remains the
enforcement point, and a concurrent spend can still make validation
reject at inclusion time.

## 7. Quota-aware sponsorship requests (per call)

```ts
import { requestSponsorship } from '@pharos-gaspass/sdk';

const { evaluation, result } = await requestSponsorship({
  inspector, gasPass,
  call: { to: targetAddress, data: fooCalldata },
  target: targetAddress,
  selector: fooSelector,
  maxGasLimit: 800_000n,
});
// result.userOpHash, result.transactionHash — sponsored.
```

`requestSponsorship` evaluates eligibility (quota, budget, caps,
allowlist, liveness) **before** submitting anything, and submits only
when eligible. An ineligible request throws the evaluation's typed
rejection (code + message + full evaluation in `details`) — no UserOp
is built, no bundler is contacted, no quota is consumed. The default
submit path is `gasPass.execute()` (bundler); pass a custom `submit`
for local development or tests (the example DApp does this — see §8).

## 8. Example DApp walkthrough

`sdk/examples/gasless-dapp/demo.ts` — run it from `sdk/`:

```sh
npm run example:gasless-dapp
```

It runs the whole workflow on a local anvil chain against the real
contracts: deploy base system + a bare per-policy unit → sponsor
activates once (conservative template, 2 ETH funded) → developer
integrates once (registers the app, writes `web/config.json`) →
eligibility discovery finds exactly the DApp's policy → three
repeated `foo()` calls through `requestSponsorship`. The local submit
function pre-reserves the worst-case cost (mandatory-reservation
policy), submits via direct `handleOps` (the documented local
stopgap — no bundler runs locally), and verifies the reservation
settled in postOp. Verified output (local run): activation fees
≈ 0.00133 ETH, deposit 2 ETH, three calls settled ≈ 0.00328 ETH
total from the deposit, target `value()` = 3, the user's smart
account paid zero gas.

Notes on the local submit path (it differs from production on
purpose, and the demo says so in its comments):

- `markValidated` is **not** called: it belongs to the bundler path,
  where it runs after the bundler *accepts* the op (mempool) and
  *before* inclusion. Direct `handleOps` has no acceptance stage —
  submission *is* inclusion, so postOp already settles the
  reservation while the bundle tx mines, and `markValidated` would
  refuse it (needs Pending). The demo verifies the reservation is
  `Settled` instead.
- The first call costs more than the rest (the smart account is
  deployed by the first UserOp's initCode).
- The settled (quota-debited) cost per call exceeds the
  `UserOperationEvent.actualGasCost`: the settlement is
  `actualGasCost + postOpGasReserveCost` (Finding 1) — postOp gas is
  charged to the paymaster deposit but never recorded in the quota
  ledgers (see `sdk/README.md`).

`web/index.html` is the companion read-only status UI: run the demo
with `--keep-anvil` to leave anvil running, then open the page — it
reads `web/config.json` and shows the live policy, deposit, quota,
and a simplified eligibility check from the local chain. It sends
nothing; sends happen in the CLI demo.

## 9. Templates

`sdk/templates/` — copy-pasteable starting points (typechecked with
`npm run typecheck:examples`):

- `sponsor-activation.ts` — the one-time activation script.
- `user-sponsored-call.ts` — integrate once + one sponsored call.
- `policy-config.ts` — reusable policy configuration from presets.

## 10. Security considerations

- **Fail-closed everywhere.** Activation stops at the first failed
  gate; eligibility failures never submit; the paymaster (not the
  SDK) enforces every validation. The SDK is defence-in-depth, never
  the enforcement point.
- **No key material.** The SDK never accepts a raw private key; the
  activation wallet and the account-owner wallet are viem
  `WalletClient`s supplied by the caller.
- **Funding is gated and mediated.** Only `fundPolicy` (gate-checked,
  `fundedTotal`-coherent) moves funds into the deposit; direct
  EntryPoint deposits are never used. The helper never withdraws or
  transfers funds anywhere except the sponsor's own paymaster.
- **Templates cannot cross-bind.** Bindings are always
  caller-supplied; activation verifies `boundPolicyId` after
  allowlisting and refuses to fund a mis-bound unit; `registerApplication`
  verifies liveness before issuing a record.
- **R-23 remains OPEN (disclosed).** This feature adds no new
  value-moving path and touches no contract. R-23's cancel/revoke
  halves are mechanism-safe only and cumulative loss is unbounded —
  a known residual for the owner to weigh, not a hidden defect (see
  `../SUBMISSION_README.md`).
- **Reservation race.** `requestSponsorship` evaluates, then submits;
  a concurrent spend between the two can still make validation
  reject. Under a mandatory-reservation policy the pre-reservation
  (default in `execute()`) closes that race for the reserved op.
