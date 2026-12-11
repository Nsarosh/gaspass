# Agent-Scoped Sponsorship

How an AI agent gets sponsored gas without getting a blank cheque:
**one dedicated policy per agent, one distinct agent account, one
sponsor-signed scoped grant** that narrows the policy to a single
target + selector under a finite cumulative budget and a finite
expiry. SDK surface: `sdk/src/agentSponsorship.ts`; runnable offline
walkthrough: `sdk/examples/ai-agent-dapp.ts`.

Everything in this workflow is pure/offline in the SDK: it validates,
builds, checks, plans, and records. It never holds a key, signs, or
sends a transaction. Signing is the sponsor wallet's job; registration
and revocation are transactions the sponsor/operator submits through
their own wallet using the call descriptors the SDK returns;
sponsorship itself runs through the existing client/inspector paths.

## The model

| Role | Account | Holds |
|---|---|---|
| Sponsor | pays | Policy ownership, grant signing key, revocation |
| Operator | runs the agent runtime | Deployment/control of the agent process |
| Agent | its **own** smart account | Only the scoped grant below |

`registerAgentIdentity` enforces the separation: the agent account
must differ from both sponsor and operator, one identity per
`agentId`, one agent account per sponsor. An agent spending under its
sponsor's own account has no separable budget, scope, or revocation —
that configuration is rejected, not warned about. Identity
registration is an off-chain record (there is no on-chain agent
registry); `identityDigest` deterministically binds
`(agentId, sponsor, agent account)` for audit records.

## Step 1 — Sponsor permission envelope

The envelope is the outer bound of what the sponsor will ever let an
agent do: allowlisted targets/selectors, a finite cumulative ceiling,
per-tx/daily/tx-count caps, and a latest expiry.
`checkAgentPermissionSubset` / `assertAgentPermissionSubset` enforce
**agent ≤ sponsor** on every dimension: target and selector inside
the allowlists, cumulative budget inside the ceiling, every cap at or
below the sponsor's (an unlimited agent cap under a finite envelope
is a violation), expiry no later than the envelope bound. A grant can
only narrow; it can never widen.

## Step 2 — Dedicated policy for the agent

`buildDedicatedAgentPolicy` builds the `createPolicy` input from the
existing activation templates (`sdk/src/activation.ts`) with agent
narrowing enforced:

- finite `maxSpendPerTx`, `perUserCap`, `sponsorBudget`, and expiry
  (0 = unlimited/never-expires is a registry convention an autonomous
  agent must never hold);
- `requiresReservation: true`, always — concurrent agent operations
  reserve worst-case cost instead of racing the cumulative budget;
- allowlist targets are never the agent, sponsor, paymaster, or
  EntryPoint;
- when a cumulative budget is declared, the policy must be able to
  register it (see the registration bound below) and cover it in
  `perUserCap`/`sponsorBudget`;
- when an envelope is supplied, every allowlisted pair and cap must
  fit inside it.

Feed the plan to the existing activation flow
(`activateSponsorshipOnce`), then authorize **exactly**
`plan.authorizeUsers` — the agent, nobody else. Authorizing a second
user under the agent's policy breaks the isolation (shared budget,
shared audit trail) the dedicated policy exists to provide; give that
user/agent its own policy instead.

## Step 3 — Sponsor → agent scoped grant

`buildAgentScopedGrant` builds the exact EIP-712 payload of
`contracts/ScopedAuthorization.sol`:

```
ScopedSponsorship(sponsor, user, policyId, target, selector,
                  maxCost, nonce, expiry, entryPoint, paymaster)
domain: ("GasPass Scoped Authorization", "1", chainId,
         verifyingContract = ScopedAuthorization deployment)
```

The grant therefore binds **chain** (via the domain), EntryPoint,
paymaster, policy, target, selector, expiry, single-use nonce, and
cumulative `maxCost` to this one agent account. The sponsor signs
`grant.typedData` with their wallet; anyone may then relay
`registerAuthorization(message, signature)`. Until that transaction
lands the grant authorizes nothing; the `(sponsor, nonce)` pair is
consumed at registration and can never register twice.

Agent narrowing on top of the contract rules: `maxCost` must be
finite and positive, expiry finite and in the future. When the
dedicated policy (as read on-chain) is supplied, binding is verified
against it at build time, mirroring the registration reverts:
sponsor/paymaster mismatch, target/selector outside the policy
allowlists (`ScopeOutsidePolicy`), grant expiry outliving the policy.

### The cumulative-budget registration bound (read this)

On-chain, `maxCost` is a **cumulative** ceiling: it bounds the
agent's total settled spend under the policy (all authorization
sources), and remaining allowance is `maxCost − userSpent` from the
registry ledger. It does not reset per operation.

Registration additionally bounds `maxCost ≤ policy.maxSpendPerTx`
(the per-tx cap). Consequences, both enforced fail-closed by the SDK
instead of reverting on-chain:

- a dedicated agent policy must set `maxSpendPerTx ≥` the intended
  cumulative budget (the effective per-operation bound is then the
  remaining cumulative allowance);
- a policy with `maxSpendPerTx = 0` (unlimited) cannot register a
  capped grant at all.

### Per-operation enforcement

A scoped-grant-only agent validates only when **every** call in the
UserOperation matches the signed target + selector. Gate sponsorship
advice on `GasPassInspector.getAuthorizationForCalls` with the
operation's actual calls — never on the scope-blind
`getAuthorization`/`isAuthorized` existence reads. (A user who also
holds a registry grant is authorized by that independent, broader
grant; under a dedicated agent policy, do not issue one.)

`verifyAgentGrantBinding` / `assertAgentGrantBinding` re-check a
built grant against expected chain/deployment/EntryPoint/paymaster/
policy/sponsor/agent/target/selector/nonce/expiry/maxCost before
signing or submitting, naming every drifted field. A grant replayed
against another chain, deployment, or policy is a different grant.

## Step 4 — Budget & permission view

`buildAgentBudgetView` derives the view model from caller-supplied
reads (inspector quota, registry ledgers, live reservations):

- status: `not-registered` / `revoked` / `expired` / `exhausted` /
  `active` (expiry is valid through the expiry second, dead after);
- cumulative cap / spent / remaining, live reserved worst-case cost,
  and `availableAfterReservationsWei` — the headroom a **new**
  operation must fit;
- `effectiveMaxNextOperationWei`: the minimum of every known bound
  (grant headroom, policy per-tx/per-user/sponsor-budget, daily
  remaining). Bounds that were not supplied are listed in
  `unknownBounds`, never invented as zero or unlimited;
- concurrency posture: with `requiresReservation` on, parallel
  operations reserve worst-case cost against the exact `userOpHash`
  and cannot collectively overspend the cumulative ceiling. Without
  it, N parallel operations each validate against the same remaining
  budget and can collectively settle up to roughly N × the per-tx cap
  before the ledger catches up — the view says so in a warning, and
  the dedicated-policy builder refuses that configuration. When the
  policy was not supplied, the posture is reported as unknown, not
  safe;
- an exhausted budget carries a structured explanation from the
  existing explainability layer (`explainGasPassRejection`).

## Step 5 — Revoke / expiry

`planAgentGrantRevocation` returns the exact call descriptor
(contract, function, args, required caller, effect, caveats) for:

- `revokeGrant(policyId, agent)` — sponsor/admin. Marks the grant
  revoked (record kept for audit, nonce stays consumed) and blocks
  relayer registration of still-unused pre-signed grants for the
  pair; only sponsor/admin submission can re-grant.
- `preRevokeGrant(policyId, agent)` — sponsor/admin, before any grant
  registers: a pre-signed grant the sponsor no longer wants honoured
  cannot be registered by a relayer or the agent.
- `cancelNonce(nonce)` / `cancelNonceFor(sponsor, nonce)` — kills one
  specific pre-signed grant outright, by anyone's submission. Does
  not revoke an already-registered grant.

Caveat carried in every plan: operations already validated/included
before a revocation lands can still settle and be charged; revocation
binds the next validation. Check live reservations and recent UserOps
after revoking.

`planAgentGrantExpiry` reports `active` / `renew-soon` / `expired`.
Renewal is a **new** grant — fresh nonce, sponsor re-signs,
registration replaces the old record. Never reuse a nonce, and never
treat renewal as extending the old signature. An expired grant's
`maxCost` still binds quota reads until revoked/replaced (the
fail-closed direction).

## Audit trail

`buildAgentAuditRecord` emits one JSON-serializable record per event
(`identity-registered`, `policy-planned`, `grant-built`,
`grant-registered`, `operation-submitted`, `operation-settled`,
`operation-rejected`, `budget-checked`, `grant-revoked`,
`grant-expired`) chaining **sponsor → agent → grant → operation**:
identity digest, grant digest and full binding, operation
target/selector/costs, and `scopeMatch` against the grant. Absent
evidence (tx hash, block, settled cost) is `null`, never invented;
provenance is `caller-supplied` — the SDK records what the caller
observed, it does not observe the chain itself. An out-of-scope
operation is recorded with `scopeMatch: false`, not refused: an audit
trail that will not record violations records nothing when it matters
most. A record refuses to chain an identity to another agent's grant.

## Example

`sdk/examples/ai-agent-dapp.ts` walks the whole workflow offline with
placeholder addresses and a fixed clock: identity, envelope,
dedicated policy, scoped grant, budget view over explicitly
illustrative arithmetic inputs, lifecycle plans, and an audit record.
No network, no keys, no signing, no transaction, and no activity
presented as real. Tests: `sdk/test/agent-sponsorship.test.ts`.
