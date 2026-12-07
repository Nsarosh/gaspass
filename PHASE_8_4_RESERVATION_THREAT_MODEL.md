# Phase 8.4 Reservation Threat Model

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local analysis ONLY. No relayer code was written in this phase; no deployment, no broadcast, no wallet, no private keys.
- **Basis:** this report consolidates `RELAYER_THREAT_MODEL.md` (Sergeant 1's full analysis: 11 threats T1–T11, 6 invariants, failure-recovery table, options A–D) with the Phase 8.4 mandatory-reservation enforcement work. The full threat analysis lives in `RELAYER_THREAT_MODEL.md`; this document is the coordinator's consolidated deliverable.
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## 1. What the reservation system is (baseline, Phase 8.4)

A reservation commits a (policy, user) quota slice for one specific `userOpHash` before the UserOp is submitted. Properties established in Phase 8.3 and extended in Phase 8.4:

- **Hash-once-ever:** a reservation for a `userOpHash` can be created once, ever — including after terminal states (settled/released/failed). Duplicate → `ReservationAlreadyExists`.
- **Exact binding:** a reservation is bound to exactly (`policyId`, `user`, `userOpHash`, `amount`, `streamId`, `expiresAt`). Validation checks the binding; a mismatch → `ReservationRequired`.
- **Amount floor:** under mandatory reservation, the reservation must cover at least the op's worst-case cost — a 1-wei reservation does not satisfy the presence check.
- **Expiry:** judged by the stored hour epoch (`registry.currentHour() <= expiresEpoch`) — no TIMESTAMP in validation (ERC-7562-safe). Bounded fail-open ≤ 1 × `maxSpendPerTx` while rollover lags (F-EPOCH-1).
- **Settlement:** `settle()` is paymaster-only; `markFailed` is reserver-only; `release()` is reserver-or-own-user; `releaseExpired()` is a permissionless sweep. Reservations only ever *commit* quota; settlement follows the pinned stream/base ledgers.
- **Mandatory mode (Phase 8.4, NEW):** per-policy `requiresReservation` (default `false`). When true, the paymaster enforces a valid reservation at validation (check 10b) regardless of how the op was built — the SDK cannot bypass it, and a direct UserOperation cannot bypass it. 8/8 investigated bypasses closed at contract level (see implementation report §1.1). SDK defence-in-depth: `GasPass.execute()` refuses unreserved execution under a mandatory policy with `ReservationRequiredError`.

## 2. Threat model — mandatory reservation enforcement (Locally verified)

| # | Threat | Verdict | Evidence |
|---|---|---|---|
| 1 | Reservation contract address is zero | CLOSED | Mandatory policy + `reservation == address(0)` → `ReservationNotConfigured` |
| 2 | SDK execution uses `reserve: false` | CLOSED | Contract rejects (`ReservationRequired`); SDK refuses before submission |
| 3 | SDK `reservation.enabled = false` | CLOSED | Same as (2) |
| 4 | Reservation contract disconnected / misconfigured (codeless address) | CLOSED | Codeless → `ReservationNotConfigured`; unreadable → `ReservationReadFailed` |
| 5 | Policy requires reservation but the SDK skips it | CLOSED | Paymaster does not trust the SDK |
| 6 | Direct UserOperation submission bypassing the SDK | CLOSED | Direct `validatePaymasterUserOp` and direct `handleOps` through the real canonical EntryPoint both reject |
| 7 | Duplicate, replayed, expired, failed, settled reservations | CLOSED | Hash-once-ever; settled → second validation `ReservationRequired`; released/failed/expired → `ReservationRequired`; under-reserved (incl. 1 wei) → `ReservationRequired` |
| 8 | Concurrent operations, same policy + user | CLOSED (for reserved ops) | Two hashes, one reserved → reserved validates, unreserved `ReservationRequired`; both reserved → both validate. Unreserved-op race on non-mandatory policies remains the documented (N−1) × `maxSpendPerTx` bound |

**Residual (documented, bounded):** stored-epoch staleness (F-EPOCH-1) — a wall-clock-expired reservation whose epoch has not yet advanced can still read valid, bounded ≤ 1 × `maxSpendPerTx`, closing to fail-closed once `rolloverHour()` runs. `evaluateSponsorship` (advisory) does not reflect mandatory reservation (it has no `userOpHash`); validation is authoritative.

**Fail-on-old-code proof:** with ONLY the enforcement call disabled, 12/19 contract tests fail; on unmodified Phase 8.3 code the tests cannot compile (no `requiresReservation` field). See `PHASE_8_4_TEST_RESULTS.md` §2.1.

## 3. Threat model — gasless reservation relayer (analysis only; NOT implemented)

**Recommendation: DO NOT implement a permissionless gasless relayer in this phase. STOP.** No `reserveWithAuthorization` function, no EIP-712 verifier, no nonce store, no relayer role, and no SDK relayer client were added. Implementing any of it without the §5 decisions would be guessing at an authorization primitive, which the task explicitly forbids.

### 3.1 The problem

A gasless user cannot call `reserve()` themselves (it costs gas). A relayer must call it for them. The question is what authorizes the relayer — a standing role (trusted operator) or a per-op user signature (permissionless).

### 3.2 Threats T1–T11

**T1 — Replay of a signed authorization.** An attacker copies a user's signature from a public transaction and re-submits it. Mitigations required: per-user nonce (consumed on use), domain separator binding `chainId` + reservation contract address, `expiresAt` in the signed payload. The existing hash-once-ever rule is NOT sufficient alone: it blocks a second reservation for the same hash, but a replayed signature for a *different* (abandoned) op would still lock quota until expiry. Residual: none if nonce + domain + expiry are all enforced on-chain — all three must be new contract state/logic.

**T2 — Parameter substitution (signature malleability / field confusion).** An attacker takes a signature for `(amount=small, expiresAt=near)` and submits it with `(amount=maxSpendPerTx, expiresAt=now+3600)`. Mitigation: the signed payload must cover EVERY parameter the contract acts on (`policyId`, `user`, `userOpHash`, `amount`, `streamId`, `expiresAt`, `nonce`), verified over exactly the submitted parameters (EIP-712 typed data, versioned domain; `ECDSA.recover` rejects malleable `s`/`v`). Residual: none if the typed-data hash is computed on-chain from the submitted parameters. New code with a high review burden.

**T3 — Wrong policy/user binding. — RESIDUAL OPEN.** A signature for policy P submitted against policy Q, or for user A against user B. Mitigation: `policyId` and `user` are signed fields AND the contract must check `user == <signer>`. But the user is the smart-account address, not necessarily the EOA that signs: the authorization must be signed by the account's owner key (or the account itself via ERC-1271). Which key is authoritative is a design decision — the reservation contract currently has no notion of account ownership, so it cannot check it without a new registry/owner lookup.

**T4 — Front-running / griefing the relayer.** An attacker sees a relayer's pending `reserveWithAuthorization` tx and submits the same (signature, parameters) with higher gas, landing first. Effect: the attacker's tx creates the reservation (identical outcome for the user); the relayer's tx reverts (hash already exists) and the relayer loses gas. The user is unharmed; the relayer is griefed. No on-chain mitigation can distinguish "the intended relayer" from a copier — the signature is permissionless by design. Relayer griefing is inherent to a permissionless relayer; acceptable only if relayers are compensated off-chain or are trusted/allowlisted (i.e. not permissionless).

**T5 — Quota-lock griefing. — BOUNDED BUT REAL.** An attacker with a victim's signature (or with the standing reserver role) locks the victim's full remaining quota until expiry (up to 1 hour per reservation, repeatedly). Current design: a reserver can already do this — bounded by `amount <= available − alreadyReserved` and `<= maxSpendPerTx`, and by the 1-hour TTL. It locks the victim's OWN quota; it cannot spend it, move it, or lock anyone else's. The victim's own `release()` can free it early; anyone can sweep it after expiry. With a signed authorization, the attacker can only lock what the user signed for — the blast radius is the signed `amount` and `expiresAt` (SDK default: exact worst-case cost, TTL 900 s). Quota-locking is a denial-of-service on the victim's sponsorship, not a theft. Rate-limiting reservations per user per hour would narrow it but is new logic.

**T6 — Relayer as a standing authority (role creep).** If the relayer is granted the `reserver` role (the "easy" implementation), it can reserve for ANY user, ANY amount up to their remaining quota, with NO user signature at all. A compromised or malicious relayer locks every user's quota (up to 1 hour each, repeatable) and can front-run legitimate reservations to deny service. It still cannot spend funds. Mitigation: role grant is owner-controlled and revocable; per-relayer quotas are not implemented; monitoring of `ReservationCreated` events is the only tripwire. Verdict: the standing-role relayer is the correct interim model ONLY if the relayer is operated by the project itself (trusted operator). It must never be presented as a permissionless design.

**T7 — Expiry / TTL games.** A relayer submits an authorization with a long `expiresAt` (up to the 3600 s max) for an op the user abandoned. Mitigation: the signed `expiresAt` is user-chosen; the contract enforces `expiresAt <= now + MAX_RESERVATION_TTL` (as `reserve()` does). The user/SDK should sign short expiries (default 900 s). Residual: bounded by TTL; the user can `release()` early (if they hold gas) or wait for the permissionless sweep.

**T8 — Signature replay across chains / contracts.** The same signature valid on another chain or against another reservation deployment. Mitigation required: EIP-712 domain separator MUST include `chainId` and the reservation contract address (`verifyingContract`). Residual: none if the domain is enforced; catastrophic if omitted (cross-chain replay locks quota on every deployment).

**T9 — Relayer transaction failure / settlement mismatch.** The relayer's `reserve()` lands, but the UserOp is then never submitted (bundler drops it) or fails validation. Current handling: `markFailed` (reserver-only) frees the reservation; expiry + permissionless sweep is the backstop. A permissionless relayer cannot call `markFailed` (it is not a reserver), so a relayer-created reservation that never settles can only be freed by the user (`release`, needs gas — which a gasless user lacks) or by expiry + sweep. The lock lasts up to the TTL. Residual: bounded (TTL), but the gasless user cannot free it early. Acceptable; document it.

**T10 — Front-running the USER's own op.** Unchanged by the relayer question. Reservations deduct other ops' commitments at validation (`reservedForExcluding`), so a competing op cannot validate against quota already reserved for the user's hash. The residual race is the documented one for UNRESERVED ops, closed for reserved ops (Phase 8.3, R8/T11).

**T11 — Relayer-funded transaction costs / who pays. — RESIDUAL OPEN.** The relayer pays gas for `reserve()` (and possibly `markValidated`/`markFailed`). On Atlantic the base fee is 1 gwei (measured, Phase 8); a `reserve()` call is ~100–200k gas, i.e. ~0.0001–0.0002 PHRS per reservation at 1 gwei. Cheap per-op, but unbounded in aggregate for an open relayer (griefing vector T4/T5: attackers can force relayers to spend gas on reservations that never settle). A permissionless relayer needs an economic model (off-chain payment, allowlist, or per-user rate limits) — none exists in the contracts.

### 3.3 Invariants a relayer must NEVER break

1. Create a reservation for a user without that user's signature (or without holding the owner-granted reserver role).
2. Create a reservation with parameters different from what the user signed (amount, policy, user, hash, stream, expiry).
3. Settle, release (except its own role's `release` path), or `markFailed` a reservation it did not create — `settle()` stays paymaster-only; `markFailed` stays reserver-only.
4. Extend a reservation's expiry or amount after creation (no update path exists — keep it that way).
5. Spend, move, or redirect sponsor funds (reservations only ever *commit* quota; settlement is paymaster-only and follows the pinned stream/base ledgers).
6. Replay an authorization (nonce + domain + expiry).

### 3.4 Failure recovery and settlement (candidate flow)

| Failure | Recovery |
|---|---|
| Relayer tx reverts (bad signature, stale nonce, insufficient quota) | Nothing is created; the user/relayer retries with a fresh signature/nonce. No quota is locked. |
| Reservation created, UserOp never submitted | `markFailed` by a reserver, or `release()` by the user, or expiry + permissionless `releaseExpired()` sweep. Lock lasts at most the TTL. |
| Reservation created, UserOp fails validation | Same as above; the bundler's rejection is observed off-chain by the reserver/SDK, which calls `markFailed`. A permissionless relayer cannot do this step — the SDK operator (a reserver) must. |
| Reservation created, UserOp settles | `postOp` settles it (paymaster-only), exactly as today. The relayer is not involved. |
| Relayer goes offline mid-flow | The reservation (if created) expires within the TTL and is swept; the user retries with another relayer. No funds move. |
| Stream cancelled between reserve and settle | `settle()` reverts (R-1 defence in depth); `postOp` already reverted first. The reservation stays Reserved until expiry, then is swept. No silent fallback. |

## 4. Architecture recommendation

**Do NOT implement a permissionless gasless relayer in this phase. STOP.** Sequencing:

1. **Now (no code change): use the funded-relayer model.** A relayer operated by the project (or by the sponsor) holds the `reserver` role and pays `reserve()` gas itself. This covers the gasless-user case for the project's own app with zero new contract code, under the existing quota bounds and owner revocation. Document the relayer's EOA, its funding, and its monitoring (`ReservationCreated` events, quota-lock alerts) as ops runbook items. This is the only relayer model that is safe to run today.
2. **Next (design decision, needs coordinator/user sign-off): EIP-712 signed authorization** (`reserveWithAuthorization`) — only if a permissionless relayer is actually required. Preconditions before any implementation:
   - (a) Decide the signer-authority source of truth (T3): how the contract knows the signer is authorized for the smart account (EOA owner key? ERC-1271 account signature? registry owner mapping?).
   - (b) Decide the relayer economic model (T11): who pays gas, how griefing (T4) is compensated or prevented (allowlist vs permissionless vs off-chain payment).
   - (c) Specify the full EIP-712 type, domain (chainId + contract), nonce store (per-user nonce in the reservation contract), and replay rules, with tests mirroring §3.2 (replay, substitution, cross-chain, wrong binding, expired, unauthorized relayer).
   - (d) Decide `markFailed`/`release` for relayer-created reservations (T9): who may free them early, and whether the relayer gets a narrowly-scoped role for that.
3. **Never:** an unrestricted relayer (standing power to reserve for anyone without a signature and without a role grant), unlimited reservation authority, or a relayer that can settle/release other users' reservations.

## 5. Options for the coordinator/user (decision needed)

| Option | What it is | Cost / risk |
|---|---|---|
| **A (recommended). Funded project relayer, reserver role.** | Project-operated EOA holds `reserver`, pays `reserve()` gas. | No code. Trust in one operator EOA; owner-revocable; quota-lock griefing bounded by per-op caps + TTL. |
| **B. EIP-712 signed authorization (permissionless relayer).** | New `reserveWithAuthorization` + nonce store + domain; SDK signs authorizations. | New contract code + audit + tests; open questions T3 (signer authority) and T11 (relayer economics) must be decided first. |
| **C. User-funded only (no relayer).** | Gasless users must first obtain PHRS (faucet / sponsor-funded) before they can reserve. | No code, but mandatory-reservation policies are unusable for brand-new gasless users until funded. |
| **D. Mandatory reservation OFF for gasless onboarding policies.** | Onboarding policies keep `requiresReservation == false`; mandatory mode only for policies whose users are funded. | Policy design choice, no code; accepts the (N−1) × `maxSpendPerTx` race on those policies. |

**Recommendation: A now; B only after the T3/T11 decisions; C/D as policy fallbacks.** No implementation beyond A should start without the coordinator's explicit sign-off on B's preconditions.

## 6. What was deliberately NOT implemented

- No `reserveWithAuthorization` function, no EIP-712 verifier, no nonce store, no relayer role, and no SDK relayer client were added in this phase. The threat model above is the deliverable; implementing any of it without the §4 decisions would be guessing at an authorization primitive, which the task explicitly forbids.
- No existing check was weakened to make a relayer flow "work".
