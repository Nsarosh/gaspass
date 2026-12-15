# Incident / freeze runbook — GasPass (Pharos Atlantic, testnet)

What an operator does when something looks wrong, using only controls
that already exist in the deployed contracts. This page adds no new
control and claims no new protection: it writes down the order, the
scope, and — just as important — what each freeze does **not** stop.
It is the operator procedure behind threat T-17 in
`docs/THREAT_MODEL.md`.

Posture, stated plainly: one operator key, no multisig, no timelock,
no separate guardian appointed on the live units (guardian = none),
no independent external audit, no public ERC-4337 bundler. A freeze
is a brake, not a cure. If the owner key itself is compromised, the
attacker can also unfreeze; the bounds that still hold are the ones
that do not need that key — per-policy deposit confinement on
per-policy units (a compromised sponsor/operator is confined to that
policy's deposit, MED-1; the singleton shared deposit is the
exception, caps/defender-if-enabled only — `docs/LIMITATIONS.md`)
and the SponsorRegistry lock on the organizer's PROS.

## The brakes that exist, per rail

Roles below are read from the contract source in this repo
(`contracts/native/GasPassNativeSponsor.sol`,
`contracts/GasPassPaymaster.sol`, `contracts/QuotaEngine.sol`,
`contracts/GasPassRegistry.sol`, `contracts/GasStreamController.sol`,
`contracts/SelfDefendingController.sol`).

| Brake | Who can apply | Who can release | Stops | Does NOT stop |
|---|---|---|---|---|
| Native sponsor `setFrozen(true)` | owner or guardian | owner only | new native (type `0x53`) consumption approvals | settlement recording of already-consumed nonces (accounting only); the vault exit path; the ERC-4337 rail |
| Native sponsor `setSenderFrozen(sender, true)` | owner or guardian | owner only | that sender's native approvals | every other sender; the ERC-4337 rail |
| Paymaster `pause()` | owner or guardian | owner only (F-GUARD-1) | all UserOp validation on that unit (step 1) | other units; the native rail; EntryPoint deposit already placed; in-flight validated ops settling under validation-time context |
| Defender `pauseAll()` / `tripCircuitBreaker(reason)` | guardian role or admin | admin only (`unpauseAll()` / `resetCircuitBreaker()`) | sponsorship governed by that unit's defender | other units; the native rail; units without that defender wired |
| QuotaEngine `freezeGlobal()` | admin only | admin only (`unfreezeGlobal()`) | all engine-governed sponsorship checks | units/policies not governed by that engine; the native rail |
| QuotaEngine `freezeSponsor(sponsor)` | that sponsor or admin | same roles (`unfreezeSponsor`) | that sponsor's engine-governed policies | other sponsors; the native rail |
| QuotaEngine `freezePolicy(policyId)` | policy sponsor or admin | same roles (`unfreezePolicy`) | that policy's engine-governed checks | other policies; the native rail |
| Registry `pausePolicy(policyId)` | policy sponsor or admin | `activatePolicy` by sponsor or admin (PAUSED → ACTIVE; an expired policy cannot be activated until its expiry is extended) | that policy sponsoring anything new (Invariant VII) | other policies; settlement of already-validated ops |
| Registry `revokePolicy(policyId)` | policy sponsor or admin | nobody — terminal, never re-activatable | that policy, permanently | other policies; the paymaster's 1:1 binding record stays, so a replacement needs a fresh unit |
| Stream `pauseStream(streamId)` | stream controller owner | owner (`unpauseStream`; paused time never accrues) | that stream's accrual and spending | non-stream sponsorship. Streams are ON only on the latched R-23 closure unit and OFF on the old units, so this brake matters only where streams run |

Guardian asymmetry is deliberate and mirrors on both rails: a
guardian can freeze/pause but can never unfreeze/unpause, so a
compromised guardian cannot undo an owner-placed freeze. On the
live units today no guardian is appointed (single operator key) —
this runbook does not claim otherwise; appointing a guardian is an
owner decision, not something this page performs.

## Procedure

1. **Stop the bleeding at the narrowest scope that covers the
   symptom.** One sender misbehaving → `setSenderFrozen`. One
   policy → `freezePolicy` / `pausePolicy`. One unit →
   paymaster `pause()` or defender `pauseAll()`. Whole native
   rail → native `setFrozen`. Both rails only if the symptom is
   on both — freezing one rail never freezes the other.
2. **Expect in-flight behaviour, do not mistake it for a failed
   freeze.** Already-validated UserOps settle under
   validation-time context; a freeze does not claw back
   EntryPoint charges already incurred. On the native rail,
   settlement of already-consumed nonces still records
   (accounting only) while new consumption is blocked.
3. **Record before you touch anything else.** Block number, tx
   hashes observed, which brake was applied by whom and when.
   Evidence first; the freeze events (`FrozenSet`,
   `SenderFrozenSet`, `FrozenGlobal`, `FrozenSponsor`,
   `FrozenPolicy`, `PolicyPaused`, `PolicyRevoked`,
   `StreamPaused`, `GlobalPaused`) are the on-chain record —
   keep the hashes with the incident note.
4. **Do not unfreeze to "test if it is fixed".** Reproduce
   offline (`./judge-repro.sh` / Foundry) or on a fresh unit.
   Unfreeze is owner/admin-only on both rails by design; treat
   every unfreeze as a release decision.
5. **If the owner key may be compromised:** freeze everything
   reachable, assume unfreeze is also attacker-reachable, and
   rely on the bounds that do not need the key — per-policy
   deposit confinement and the SponsorRegistry lock. Rotate by
   redeploying a fresh unit; there is no in-place key rotation
   on a live unit, and this page does not invent one.
6. **Organizer funds.** 205 PROS was originally locked for the
   native sponsor under the registry cap (current locked
   balance is stated wei-exact in `README.md` /
   `docs/BOUNDARY_PROOF.md`, not repeated here so this page
   cannot go stale); it is not operator-spendable beyond
   sponsored gas under that cap. The exit path is owner-only:
   `requestVaultExit()` withdraws the full locked balance from
   the registry and freezes the sponsor locally, and after the
   registry delay `claimVaultExit()` sweeps the proceeds to the
   **owner** — the contract does not pay the Event Treasury
   directly. Returning the remainder to the Event Treasury
   after judging, per the organizer's conditions, is therefore
   an owner step after claiming, and an incident does not
   change that destination.
7. **Tell people.** There is currently no private disclosure
   channel (`SECURITY.md` states this plainly). Until the owner
   enables one, a high-level public note — component, impact
   class, brake applied, no exploit detail — is the honest
   maximum, and this runbook does not pretend otherwise.
8. **After:** write the incident note next to the evidence it
   cites, re-run claims + judge-repro before any unfreeze, and
   only then release brakes narrowest-first, watching the same
   symptom that triggered the freeze.

## What this runbook is not

- Not a multisig, timelock, guardian appointment, or external
  audit — none of those exists today.
- Not a guarantee that freezing is fast: it needs a live
  operator with the key and gas. An unattended incident drains
  to the per-policy bound, not to zero.
- Not tested by a live fire drill on the funded sponsor. The
  brakes are covered by the Foundry suite; a drill on the
  organizer-funded unit would need organizer notification and
  separate owner approval, and has not been run.
