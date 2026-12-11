# Authorization Spec — EIP-712 Scoped Sponsorship Authorization

Phase 8.5.78, Feature 3 — Sergeant S1. Implementation:
`contracts/ScopedAuthorization.sol`. Integration:
`contracts/GasPassRegistry.sol` (`scopedAuthorization` pointer).
Tests: `tests/unit/ScopedAuthorization.t.sol`,
`tests/integration/ScopedAuthorizationIntegration.t.sol`,
`tests/attacks/QuotaEngineAdversarial.t.sol` (grant replay/binding abuse).

## 1. What existed before (verified, not duplicated)

Before this phase there was NO EIP-712 authorization anywhere in the
production contracts (verified by grep: no `EIP712`, `DOMAIN_SEPARATOR`,
or `ECDSA` usage). Authorization was registry-only by explicit design:
`authorizeUser` / `revokeAuthorization` / `isAuthorized` /
`getAuthorization`, with the registry as the single authorization source,
and `paymasterData` carried only `(policyId, validUntil)` (116-byte) or
`(policyId)` (84-byte legacy) — no signature field. This feature ADDS a
second authorization source alongside the registry; it does not replace
it, and it adds NO new `paymasterData` format: the grant is registered
on-chain BEFORE the op (sign → register → submit op).

## 2. EIP-712 domain and struct

  NOTE: the domain name is `"GasPass Scoped Authorization"` (28 bytes),
  not the longer `"GasPass Scoped Sponsorship Authorization"` — OpenZeppelin's
  `ShortStrings` (used by `EIP712`) reverts `StringTooLong` for names over
  31 bytes, and the 40-byte name failed deployment. The shorter name is
  the shipped domain name.
- Domain (OpenZeppelin `EIP712`): name **`"GasPass Scoped Authorization"`**,
  version **`"1"`**, chainId + verifyingContract
  (the deployed `ScopedAuthorization` address). `domainSeparator()` and
  `structHash(auth)` are exposed as views so off-chain signers and tests
  can compute the exact digest: `keccak256("\x19\x01" || domainSeparator
  || structHash)`.
- Struct `ScopedSponsorship` (all ten required fields bound; field order
  is part of the typehash — never reorder):

```
struct ScopedSponsorship {
    address sponsor;     // must equal the policy's sponsor
    address user;        // the sponsored user
    bytes32 policyId;    // the policy the grant is scoped to
    address target;      // allowed call target (subset of policy allowlist)
    bytes4  selector;    // allowed function selector (subset of policy allowlist)
    uint256 maxCost;     // max TOTAL settled spend under the policy (0 = no grant-level cap)
    uint256 nonce;       // per-sponsor replay nonce, arbitrary uint256
    uint256 expiry;      // grant expiry (unix seconds; 0 is rejected at registration)
    address entryPoint;  // must equal the deployment's EntryPoint
    address paymaster;   // must equal the policy's bound paymaster
}
```

## 3. Registration (`registerAuthorization(auth, signature)`)

Permissionless submission of a sponsor-signed grant (anyone may relay;
the SIGNER is authenticated, not the submitter). Checks, in order:

1. **Expiry**: `expiry == 0` or `expiry <= block.timestamp` reverts
   `ExpiredGrant(expiry)`.
2. **Nonce**: `usedNonces[sponsor][nonce]` already set reverts
   `NonceAlreadyUsed(sponsor, nonce)`. The nonce is marked used BEFORE
   any external call (the registry read), so a re-entrant re-registration
   is impossible. (Phase 8.5.77 note: if the registration REVERTS —
   e.g. the registry read fails — the EVM rolls the mark back with
   everything else, so a failed registration never burns a nonce.)
3. **Signature**: `ECDSA.recover(digest, signature)` — OpenZeppelin,
   which reverts on malleable (high-s) signatures. `signer != sponsor`
   reverts `InvalidSignature(signer, sponsor)`.
4. **Policy binding**: the policy is read from the registry (one-time;
   unknown policy reverts with the registry's `PolicyNotFound`).
   `sponsor != policy.sponsor` reverts `SponsorMismatch`.
5. **EntryPoint binding**: `auth.entryPoint != <immutable EntryPoint>`
   reverts `EntryPointMismatch`. The EntryPoint is IMMUTABLE
   (constructor-set): the deployment's canonical EntryPoint.
6. **Paymaster binding**: `auth.paymaster != policy.paymaster` reverts
   `PaymasterMismatch`.
7. **Scope subset**: `target` must be in the policy's `allowedTargets`
   AND `selector` in its `allowedSelectors`, else
   `ScopeOutsidePolicy(target, selector)`. A grant can only NARROW a
   policy, never widen it. (Corollary: a policy with EMPTY allowlists —
   deny-by-default — can never receive a grant.)
   **Per-field, not per-pair (Phase 8.5.77 note):** the subset check —
   like the paymaster's own check 6 — tests the target and the
   selector INDEPENDENTLY against their allowlists; it does not check
   that the (target, selector) PAIR was jointly authorized. That is the
   policy model's own semantics (the paymaster admits any allowlisted
   target with any allowlisted selector), not a grant-introduced
   widening: a grant can never admit a (target, selector) the paymaster
   would reject. Pair-binding is not expressible in the policy model;
   a sponsor who needs it must use separate policies per pair.
8. **maxCost bound**: `maxCost > policy.maxSpendPerTx` reverts
   `MaxCostExceedsPolicy(maxCost, maxSpendPerTx)`. `maxCost == 0` means
   "no grant-level cap beyond the policy".

On success exactly ONE active grant per `(policyId, user)` is stored.
Re-registration with a FRESH nonce replaces the grant (`GrantReplaced`
event); the old nonce stays consumed forever. (Phase 8.5.77, SA-5: the
event now also carries the replaced grant's `oldNonce` / `oldExpiry`,
so indexers can close the old grant's audit trail.)

## 4. Revocation

- `revokeGrant(policyId, user)`: the policy's sponsor or a registry
  admin. Reverts `GrantNotFound` when no grant is stored and
  `NotSponsorOrAdmin(caller, policyId)` for anyone else.
- Revocation is immediate: the next validation reads the stored grant
  state. A policy pause/revoke also kills the grant path, because the
  paymaster checks policy liveness before authorization (existing
  checks 3–5).
- A revoked grant's nonce stays consumed: re-registering the same signed
  grant reverts `NonceAlreadyUsed` (proven in the adversarial tests).

## 5. Replay protection

- **Nonce**: consumed at registration; a signed grant registers at most
  once. Nonces are arbitrary uint256 per sponsor (concurrent signing
  supported — signers need no sequence).
- **Cross-chain**: the EIP-712 domain binds `chainId`; a signature from
  another chain recovers a different signer and reverts
  `InvalidSignature` (proven by a `vm.chainId` test).
- **Cross-deployment**: the domain binds `verifyingContract`; a grant
  signed for one `ScopedAuthorization` instance cannot register on
  another (proven with a second deployment).
- **Cross-policy / cross-user / cross-paymaster / cross-EntryPoint**:
  every one of those fields is in the struct hash; changing any of them
  changes the digest and the recovered signer (proven in the adversarial
  tests).
- **Malleability**: OZ `ECDSA.recover` reverts on high-s signatures
  (proven by flipping `s` to `n - s`).

## 6. Quota consistency — the derived rule (as built)

A grant's `maxCost` bounds the user's TOTAL settled spend under the
policy (across ALL authorization sources), derived from the registry's
authoritative `_userSpent` ledger — NOT from a separate per-grant spent
counter. `registry.getRemainingQuota(policyId, user)` returns
`min(policyRemaining, grantRemaining)` where
`grantRemaining = maxCost - _userSpent` (saturating at 0; skipped when
`maxCost == 0` or no grant is active). The paymaster's existing quota
check then enforces it with zero new paymaster bytes.

Why derived, not counted: `recordSpend` cannot attribute a settled op to
one authorization source — an op's authorization may come from the
registry, from a grant, or from both at once, and the postOp path has no
record of which source admitted it. A separate grant-spent counter would
therefore be unattributable (it would either double-count or miss
spend). The derived rule is conservative and exact: it can only make the
grant bind EARLIER (registry-authorized spend also depletes the grant's
headroom), never later. This replaced the Phase 0 plan's "grant spent
counter + recordSpend forward", which was rejected during implementation
for exactly this reason — and for stipend safety (the registry's postOp
`recordSpend` stipend is 196k, but no new write path on the gas-capped
postOp path is needed at all with the derived rule).

Failure semantics in `getRemainingQuota`: if the scoped-grant read
reverts, a user with NO registry grant gets 0 (fail-closed); a user WITH
a registry grant keeps the policy remaining. The grant read is gas-capped
at 30,000 (`SCOPED_AUTH_CALL_GAS`).

## 7. Expiry enforcement (two layers)

1. **Registration-time**: expired grants cannot be registered (§3.1).
2. **Validation-time**: the grant is a STORED-STATE read only —
   `isAuthorizedScoped` / `grantMaxCost` return `(granted, expiry)` with
   NO `block.timestamp` comparison on the validation path (Phase 8.3
   R2/R3 pattern). The registry's `getAuthorization` returns the
   granting source's expiry, and the paymaster's EXISTING `validUntil`
   clamp enforces it: `validUntil = min(policyValidUntil, grantExpiry, ...)`,
   and the EntryPoint rejects inclusion past `validUntil` (AA32). The
   advisory `registry.isAuthorized` DOES apply the wall-clock expiry
   comparison (existing behaviour for registry grants, preserved).
   Proven end to end: a grant expiring in 100s clamps `validUntil` to
   exactly that expiry (`test_grantExpiry_clampsValidUntil`).

## 8. Registry integration

- `setScopedAuthorization(address)` — admin only; a codeless non-zero
  address reverts `ScopedAuthorizationNotContract`; `address(0)`
  disables the scoped source entirely (proven by
  `test_unwire_disablesScopedGrants`).
- `_authorization(policyId, user)` (internal): registry grant first;
  otherwise the scoped grant via a gas-capped (30k) try/catch —
  `(false, 0)` on failure. Granted if EITHER source grants; expiry =
  the granting source's expiry.
- `isAuthorized` = `_authorization` + the existing wall-clock expiry
  comparison. `getAuthorization` returns `_authorization` directly
  (stored-state only, as before).
- The scoped pointer is consulted by `isAuthorized` /
  `getAuthorization` (scope-blind existence reads, kept for SDK/audit),
  `getAuthorizationForCalls` (per-operation enforcement, below) and
  `getRemainingQuota`. Unwiring disables the scoped source entirely.
- **Per-operation scope enforcement (2026-12-11 High fix, formerly
  LIMITATIONS.md #13):** the paymaster decodes the UserOp's
  execute/executeBatch callData once and calls
  `getAuthorizationForCalls(policyId, user, targets, selectors)`. A
  registry grant authorizes as before (independent broader grant, OR
  semantics unchanged); a scoped-grant-only user is authorized only
  when EVERY decoded call matches the grant's signed target AND
  selector (`isAuthorizedScopedForCalls`). Empty/mismatched call
  lists, undecodable callData and unknown execution shapes fail
  closed. The advisory `evaluateSponsorship` mirrors this for its
  single judged call. `getAuthorization`/`isAuthorized`/
  `isAuthorizedScoped` remain scope-blind and must never gate
  sponsorship alone.

## 9. What a grant does NOT do (limitations, honest)

1. **A grant does not widen anything.** Target/selector must already be
   in the policy allowlists and `maxCost <= maxSpendPerTx`. A grant for
   a target outside the allowlist cannot be registered at all.
2. **A grant does not authorize the op's CALL.** The paymaster's own
   checks (target/selector allowlist, gas caps, quota, defender) still
   apply to every op. The grant is an AUTHORIZATION source, not a
   capability.
3. **The grant's target/selector ARE re-checked at validation**
   (2026-12-11 High fix): scope is enforced at REGISTRATION (subset
   rule, §3.7) AND per operation (§8). If a policy's allowlists change
   AFTER a grant is registered so the grant's stored target/selector
   leave the allowlist, the op cannot call it either way: the
   paymaster re-checks the CURRENT allowlist on every validation, and
   the scoped check binds the op to the signed scope. The grant can
   never admit a call the policy forbids, nor a call outside its own
   signed scope. (Exception by design: a user who ALSO holds a
   registry grant is authorized by that broader grant; the scoped
   grant's maxCost still mins their quota.)
4. **Grant spend is shared, not per-grant** (§6): registry-authorized
   spend depletes the grant's headroom. One active grant per
   (policy, user); re-registration replaces it.
5. **No `paymasterData` signature flow.** Grants must be registered
   on-chain before the op. An off-chain-only (submit-time) signature
   flow would need a new `paymasterData` format and paymaster changes —
   deliberately NOT built (EIP-170 size constraint).
6. **Expiry is enforced via `validUntil`, not by a validation-time
   timestamp comparison** (§7). An expired-but-stored grant still
   reports `granted=true` from the stored-state views; it can never
   sponsor an op because `validUntil` is clamped to its (past) expiry.

## 10. Access control summary

| Function | Who |
|----------|-----|
| `registerAuthorization(auth, signature)` | anyone (the SIGNER must be the policy sponsor) |
| `revokeGrant(policyId, user)` | policy sponsor or registry admin |
| `setScopedAuthorization(address)` (registry) | registry admin only |
| `isAuthorizedScoped` / `grantMaxCost` / `getGrant` / `domainSeparator` / `structHash` | anyone (views) |
