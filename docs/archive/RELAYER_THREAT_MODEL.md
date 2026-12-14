# Gasless Reservation — Relayer Flow: Threat Model & Architecture Recommendation

- **Phase:** 8.4 (Sergeant 1)
- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local analysis + recommendation ONLY. **No relayer code was written, no
  contract was changed for this section, no relayer was deployed, no transaction
  was sent.** This document is the deliverable the task asked for BEFORE any
  design change.
- **Status:** **RECOMMENDATION: DO NOT IMPLEMENT a gasless relayer in this phase.
  STOP — report the options (see §8).** The existing `reserver` role already
  covers the *funded* relayer case; the *gasless* case (user holds no PHRS to
  pay the `reserve()` transaction) needs a new on-chain authorization
  primitive that does not exist yet, and every design that adds it expands
  the trust surface in ways that must be decided by the coordinator/user,
  not by this sergeant.

---

## 1. Problem statement

Pre-reservation (`SponsorshipReservation.reserve()`) is a separate on-chain
transaction paid by whoever sends it. Today that is:

- the **user themself** (self-reserve: `msg.sender == user`, no role needed),
  or
- an **owner-authorized reserver** (SDK / bundler operator EOA, granted via
  `setReserver`), paying gas from its own balance.

Both cases assume the sender holds PHRS for gas. A *gasless* user — a new
smart-account holder with zero PHRS — cannot self-reserve, so under a
mandatory-reservation policy (`requiresReservation == true`, Phase 8.4) they
cannot sponsor anything at all until someone funds them. A relayer flow
would let a third party pay the `reserve()` gas on the user's behalf.

The question is not whether a relayer *can* submit `reserve()` — any
authorized reserver already can. The question is whether a relayer can do
so **on the strength of the user's authorization alone, without holding a
standing role that lets it lock anyone's quota at will**, and what breaks
if that authorization is mis-designed.

## 2. Current state (what already exists — the baseline)

| Mechanism | Where | What it enforces |
|---|---|---|
| `reserve()` caller gate | `SponsorshipReservation.sol`, `onlyReserverOrSelf(user)` | Caller must be an owner-authorized reserver OR the user themself (`msg.sender == user`). |
| Quota bound | `reserve()` | `amount <= maxSpendPerTx` and `amount <= available - alreadyReserved`. A reserver can lock at most the user's own remaining quota. |
| Hash-once-ever | `reserve()` / `ReservationAlreadyExists` | One reservation per `userOpHash`, ever (terminal states included). |
| Expiry | `reserve()` / `MAX_RESERVATION_TTL = 3600` | Every reservation expires within 1 hour; `releaseExpired()` is permissionless. |
| `settle()` | paymaster-only | No reserver can fake a settlement. |
| Revocation | `setReserver(reserver, false)` | Owner revokes a reserver at any time (takes effect at the next `reserve()`). |
| SDK pre-reservation | `sdk/src/reservation.ts`, `sdk/src/client.ts` | Default path; wallet account must be a reserver or the reserve reverts `CallerNotReserver`. |
| Mandatory mode | Phase 8.4, paymaster check 10b | A policy with `requiresReservation == true` rejects ops without a valid reservation for their exact hash — at the contract, not the SDK. |

**Consequence:** a *funded* relayer is already possible today: grant the
relayer's EOA the reserver role and it can reserve for any user, paying gas
itself. No new code is needed for that case. What is NOT possible today is
a *permissionless, user-authorized* relayer: anyone who can call `reserve()`
for a user must either be the user or hold the standing role.

## 3. Proposed relayer flow (the design under evaluation)

For analysis, the candidate flow is:

1. The user builds the UserOp off-chain and computes its `userOpHash`.
2. The user signs an **EIP-712 authorization** over
   `(chainId, reservationContract, policyId, user, userOpHash, amount,
   streamId, expiresAt, nonce)` — the exact reservation parameters plus a
   per-user nonce.
3. The user hands the signature to a relayer (any party; no standing role).
4. The relayer submits `reserveWithAuthorization(...)` + signature, paying
   gas. The contract verifies the signature (EIP-712 `ecrecover`), checks
   the nonce (replay protection), checks the parameters against the same
   quota/maxSpend/stream rules as `reserve()`, then creates the reservation.
5. The SDK/bundler proceeds as today (`markValidated` / `markFailed` /
   settlement unchanged).

The rest of this document evaluates THAT flow. No other flow was assumed.

## 4. Threat model

### 4.1 Assets

| Asset | Why it matters |
|---|---|
| Sponsor quota / budget (per-user cap, daily spend, sponsor budget) | Money. A reservation commits quota; a bad one locks or drains it. |
| Reservation aggregate (`_reservedByUser`) | Availability accounting. Overstating it denies service; understating it over-admits spend. |
| The user's UserOp (its hash, its validity window) | A reservation binds a hash. A reservation for a hash the user never built is a lock on quota the user never asked to commit. |
| Relayer gas funds | The relayer pays; griefing can drain the relayer. |
| The `reserver` role list | Standing authority. Whoever holds it can lock any user's quota at will (bounded per-op, see §4.3). |

### 4.2 Actors

| Actor | Capability | Trust |
|---|---|---|
| User (smart-account holder) | Signs authorizations; may hold zero PHRS. | Trusted for their own quota only. |
| Authorized reserver (SDK/bundler operator) | Calls `reserve()` for any user; pays gas. | Trusted by the owner (role grant); bounded by quota checks. |
| **Relayer (candidate, permissionless)** | Submits `reserveWithAuthorization` with a user signature; pays gas. | **Untrusted.** Must not gain authority beyond the signed parameters. |
| Attacker (any chain observer) | Sees pending `reserve()` / authorization transactions in the mempool; can front-run, copy, and replay signatures. | Untrusted. |
| Sponsor / owner | Grants/revokes reserver role; sets policies. | Trusted (admin). |
| Bundler | Simulates and submits UserOps. | Semi-trusted (as today). |

### 4.3 Threats and analysis

**T1 — Replay of a signed authorization.** An attacker copies a
user's signature from a public transaction (or a leaked off-chain message)
and re-submits it.
- *Mitigations required:* per-user nonce, consumed on use (nonce increments
  even if the reservation later fails/expires, or the nonce is bound to the
  hash); domain separator binding `chainId` + reservation contract address;
  `expiresAt` in the signed payload. The existing hash-once-ever rule
  (`ReservationAlreadyExists`) is NOT sufficient alone: it blocks a second
  reservation for the same hash, but a replayed signature for a *different*
  (abandoned) op would still lock quota until expiry.
- *Residual:* none if nonce + domain + expiry are all enforced on-chain.
  All three must be new contract state/logic — this is the core new
  primitive.

**T2 — Parameter substitution (signature malleability / field confusion).**
An attacker takes a signature for `(amount=small, expiresAt=near)` and
submits it with `(amount=maxSpendPerTx, expiresAt=now+3600)`.
- *Mitigation required:* the signed payload must cover EVERY parameter the
  contract acts on (`policyId`, `user`, `userOpHash`, `amount`, `streamId`,
  `expiresAt`, `nonce`), and the contract must verify the signature over
  exactly the submitted parameters (no unsigned defaults filled in
  server-side). EIP-712 typed data with a versioned domain is the standard
  form; `ecrecover` malleability (malleable `s`, `v` 27/28) must be rejected
  (OpenZeppelin `ECDSA.recover` does this).
- *Residual:* none if the typed-data hash is computed on-chain from the
  submitted parameters. This is new code with a high review burden.

**T3 — Wrong policy/user binding.** A signature for policy P is submitted
against policy Q, or for user A against user B.
- *Mitigation required:* `policyId` and `user` are signed fields AND the
  contract must check `user == <signer>` (the recovered signer must equal
  the `user` field) and the reservation is created for exactly that pair.
  Note the user here is the smart-account address, not necessarily the EOA
  that signs: the authorization must be signed by the account's owner key
  (or the account itself via ERC-1271). Which key is authoritative is a
  design decision (§8, option B) — the reservation contract currently has
  no notion of account ownership, so it cannot check it without a new
  registry/owner lookup.
- *Residual:* **OPEN.** Binding "the signer is authorized for this smart
  account" needs an ownership source of truth that does not exist in the
  reservation contract today.

**T4 — Front-running / griefing the relayer.** An attacker sees a
relayer's pending `reserveWithAuthorization` tx and submits the same
(signature, parameters) with higher gas, landing first.
- *Effect:* the attacker's tx creates the reservation (identical outcome
  for the user); the relayer's tx then reverts (hash already exists) and
  the relayer loses gas. The user is unharmed; the relayer is griefed.
- *Mitigations:* none on-chain can distinguish "the intended relayer"
  from a copier — the signature is permissionless by design. Relayer
  compensation would have to come off-chain (e.g. the app pays relayers
  out of band) or via a relayer allowlist (which re-introduces the
  standing-role model).
- *Residual:* relayer griefing is inherent to a permissionless relayer.
  Acceptable only if relayers are compensated off-chain or are
  trusted/allowlisted (i.e. not permissionless).

**T5 — Quota-lock griefing (locking a victim's quota).** An attacker with
a victim's signature (or with the standing reserver role) locks the
victim's full remaining quota until expiry (up to 1 hour per reservation,
repeatedly).
- *Current design:* a reserver can already do this — bounded by
  `amount <= available - alreadyReserved` and `<= maxSpendPerTx`, and by
  the 1-hour TTL. It locks the victim's OWN quota; it cannot spend it,
  move it, or lock anyone else's. The victim's own `release()` (user or
  reserver) can free it early; anyone can sweep it after expiry.
- *With a signed authorization:* the attacker can only lock what the
  user signed for. The blast radius is therefore the signed `amount`
  and `expiresAt` — the user must be taught to sign small amounts and
  short expiries (SDK default: exact worst-case cost, TTL 900 s).
- *Residual:* **bounded but real.** Quota-locking is a denial-of-service
  on the victim's sponsorship, not a theft. Rate-limiting reservations
  per user per hour would narrow it but is new logic.

**T6 — Relayer as a standing authority (role creep).** If the relayer is
instead granted the `reserver` role (the "easy" implementation), it can
reserve for ANY user, ANY amount up to their remaining quota, with NO
user signature at all.
- *Effect:* a compromised or malicious relayer locks every user's quota
  (up to 1 hour each, repeatable) and can front-run legitimate
  reservations to deny service. It still cannot spend funds.
- *Mitigation:* role grant is owner-controlled and revocable; per-relayer
  quotas are not implemented; monitoring of `ReservationCreated` events
  is the only tripwire.
- *Verdict:* the standing-role relayer is the correct interim model ONLY
  if the relayer is operated by the project itself (trusted operator).
  It must never be presented as a permissionless design.

**T7 — Expiry / TTL games.** A relayer submits an authorization with a
long `expiresAt` (up to the 3600 s max) for an op the user abandoned.
- *Mitigation:* the signed `expiresAt` is user-chosen; the contract
  enforces `expiresAt <= now + MAX_RESERVATION_TTL` (as `reserve()`
  does). The user/SDK should sign short expiries (default 900 s).
- *Residual:* bounded by TTL; the user can `release()` early (if they
  hold gas) or wait for the permissionless sweep.

**T8 — Signature replay across chains / contracts.** The same signature
is valid on another chain or against another reservation deployment.
- *Mitigation required:* EIP-712 domain separator MUST include
  `chainId` and the reservation contract address (`verifyingContract`).
  A signature for Atlantic must not work on any other chain or
  deployment.
- *Residual:* none if the domain is enforced; catastrophic if it is
  omitted (cross-chain replay locks quota on every deployment).

**T9 — Relayer transaction failure / settlement mismatch.** The relayer's
`reserve()` lands, but the UserOp is then never submitted (bundler drops
it) or fails validation.
- *Current handling:* `markFailed` (reserver-only) frees the reservation;
  expiry + permissionless sweep is the backstop. A permissionless
  relayer cannot call `markFailed` (it is not a reserver), so a
  relayer-created reservation that never settles can only be freed by
  the user (`release`, needs gas — which a gasless user lacks) or by
  expiry + sweep. The lock lasts up to the TTL.
- *Residual:* **bounded (TTL), but the gasless user cannot free it
  early.** Acceptable; document it.

**T10 — Front-running the USER's own op.** An attacker sees a reservation
and the pending UserOp and submits a competing op to consume the same
quota first.
- *Analysis:* unchanged by the relayer question. Reservations deduct
  other ops' commitments at validation (`reservedForExcluding`), so a
  competing op cannot validate against quota already reserved for the
  user's hash. The residual race is the documented one for UNRESERVED
  ops, closed for reserved ops (Phase 8.3, R8/T11).

**T11 — Relayer-funded transaction costs / who pays.** The relayer pays
gas for `reserve()` (and possibly for `markValidated`/`markFailed`).
- *Analysis:* on Atlantic the base fee is 1 gwei (measured, Phase 8);
  a `reserve()` call is ~100–200k gas, i.e. ~0.0001–0.0002 PHRS per
  reservation at 1 gwei. Cheap per-op, but unbounded in aggregate for
  an open relayer (griefing vector T4/T5: attackers can force relayers
  to spend gas on reservations that never settle). A permissionless
  relayer needs an economic model (off-chain payment, allowlist, or
  per-user rate limits) — none exists in the contracts.
- *Residual:* **OPEN.** No on-chain compensation mechanism is designed.

### 4.4 What the relayer must NEVER be able to do (invariants)

1. Create a reservation for a user without that user's signature (or
   without holding the owner-granted reserver role).
2. Create a reservation with parameters different from what the user
   signed (amount, policy, user, hash, stream, expiry).
3. Settle, release (except its own role's `release` path), or
   `markFailed` a reservation it did not create — `settle()` stays
   paymaster-only; `markFailed` stays reserver-only.
4. Extend a reservation's expiry or amount after creation (no update
   path exists — keep it that way).
5. Spend, move, or redirect sponsor funds (reservations only ever
   *commit* quota; settlement is paymaster-only and follows the pinned
   stream/base ledgers).
6. Replay an authorization (nonce + domain + expiry).

## 5. Failure recovery and settlement (candidate flow)

| Failure | Recovery |
|---|---|
| Relayer tx reverts (bad signature, stale nonce, insufficient quota) | Nothing is created; the user/relayer retries with a fresh signature/nonce. No quota is locked. |
| Reservation created, UserOp never submitted | `markFailed` by a reserver, or `release()` by the user, or expiry + permissionless `releaseExpired()` sweep. Lock lasts at most the TTL. |
| Reservation created, UserOp fails validation | Same as above; the bundler's rejection is observed off-chain by the reserver/SDK, which calls `markFailed`. A permissionless relayer cannot do this step — the SDK operator (a reserver) must. |
| Reservation created, UserOp settles | `postOp` settles it (paymaster-only), exactly as today. The relayer is not involved. |
| Relayer goes offline mid-flow | The reservation (if created) expires within the TTL and is swept; the user retries with another relayer. No funds move. |
| Stream cancelled between reserve and settle | `settle()` reverts (R-1 defence in depth); `postOp` already reverted first. The reservation stays Reserved until expiry, then is swept. No silent fallback. |

## 6. Architecture recommendation

**Do NOT implement a permissionless gasless relayer in this phase. STOP.**

The recommended sequencing is:

1. **Now (no code change): use the funded-relayer model.** A relayer
   operated by the project (or by the sponsor) holds the `reserver`
   role and pays `reserve()` gas itself. This covers the gasless-user
   case for the project's own app with zero new contract code, under
   the existing quota bounds and owner revocation. Document the
   relayer's EOA, its funding, and its monitoring (`ReservationCreated`
   events, quota-lock alerts) as ops runbook items. This is the only
   relayer model that is safe to run today.
2. **Next (design decision, needs coordinator/user sign-off): EIP-712
   signed authorization** (`reserveWithAuthorization`) — only if a
   permissionless relayer is actually required. Preconditions before
   any implementation:
   - (a) Decide the signer-authority source of truth (T3): how the
     contract knows the signer is authorized for the smart account
     (EOA owner key? ERC-1271 account signature? registry owner
     mapping?). This is the open design question.
   - (b) Decide the relayer economic model (T11): who pays gas, how
     griefing (T4) is compensated or prevented (allowlist vs
     permissionless vs off-chain payment).
   - (c) Specify the full EIP-712 type, domain (chainId + contract),
     nonce store (per-user nonce in the reservation contract), and
     replay rules, with tests mirroring §4.3 (replay, substitution,
     cross-chain, wrong binding, expired, unauthorized relayer).
   - (d) Decide `markFailed`/`release` for relayer-created reservations
     (T9): who may free them early, and whether the relayer gets a
     narrowly-scoped role for that.
3. **Never:** an unrestricted relayer (standing power to reserve for
   anyone without a signature and without a role grant), unlimited
   reservation authority, or a relayer that can settle/release other
   users' reservations.

## 7. What was deliberately NOT implemented

- No `reserveWithAuthorization` function, no EIP-712 verifier, no nonce
  store, no relayer role, and no SDK relayer client were added in this
  phase. The threat model above is the deliverable; implementing any of
  it without the §6 decisions would be guessing at an authorization
  primitive, which the task explicitly forbids.
- No existing check was weakened to make a relayer flow "work".

## 8. Options for the coordinator/user (decision needed)

| Option | What it is | Cost / risk |
|---|---|---|
| **A (recommended). Funded project relayer, reserver role.** | Project-operated EOA holds `reserver`, pays `reserve()` gas. | No code. Trust in one operator EOA; owner-revocable; quota-lock griefing bounded by per-op caps + TTL. |
| **B. EIP-712 signed authorization (permissionless relayer).** | New `reserveWithAuthorization` + nonce store + domain; SDK signs authorizations. | New contract code + audit + tests; open questions T3 (signer authority) and T11 (relayer economics) must be decided first. |
| **C. User-funded only (no relayer).** | Gasless users must first obtain PHRS (faucet / sponsor-funded) before they can reserve. | No code, but mandatory-reservation policies are unusable for brand-new gasless users until funded. |
| **D. Mandatory reservation OFF for gasless onboarding policies.** | Onboarding policies keep `requiresReservation == false`; mandatory mode only for policies whose users are funded. | Policy design choice, no code; accepts the (N−1) × `maxSpendPerTx` race on those policies. |

**Recommendation: A now; B only after the T3/T11 decisions; C/D as policy
fallbacks.** No implementation beyond A should start without the
coordinator's explicit sign-off on B's preconditions.
