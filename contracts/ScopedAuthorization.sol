// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IGasPassRegistry} from "./GasPassRegistry.sol";
import {SponsorshipPolicy} from "./SponsorshipPolicy.sol";

/// @title IScopedAuthorization
/// @notice Minimal view of the EIP-712 scoped authorization registry,
///         consumed by `GasPassRegistry` (authorization + quota reads).
interface IScopedAuthorization {
    function isAuthorizedScoped(bytes32 policyId, address user)
        external
        view
        returns (bool granted, uint256 expiry);
    function isAuthorizedScopedForCalls(
        bytes32 policyId,
        address user,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) external view returns (bool granted, uint256 expiry);
    function grantMaxCost(bytes32 policyId, address user)
        external
        view
        returns (bool active, uint256 maxCost, uint256 expiry);
}

/// @title ScopedAuthorization
/// @notice EIP-712 Scoped Sponsorship Authorization (Phase 8.5.78, Feature 3).
/// @dev Standalone contract. NO EIP-712 functionality existed anywhere in
///      GasPass before this file (verified in Phase 0: no EIP712 /
///      DOMAIN_SEPARATOR / ECDSA usage in any production contract;
///      authorization was registry-only by explicit design, paymaster
///      header decision 2 / ARCHITECTURE.md §7 Q2). This contract is the
///      first signed-authorization source, and it reuses the existing
///      architecture instead of redesigning it:
///
///      - The sponsor signs a SCOPED grant off-chain (EIP-712). Anyone
///        may submit the signature on-chain via `registerAuthorization`
///        (the signature is verified ONCE, at registration). The grant
///        then lives in this contract's storage.
///      - The REGISTRY consults this contract as an ADDITIONAL
///        authorization source and mins the policy quota by the
///        grant's remaining allowance (`getRemainingQuota`). The
///        paymaster's validation path calls the registry's
///        `getAuthorizationForCalls` with the op's decoded calls (see
///        the per-operation bullet below); NO new paymasterData format
///        (a signature-in-paymasterData design would cost paymaster
///        bytes that do not exist at the EIP-170 limit). Consequence,
///        documented: a grant is usable only AFTER its registration
///        transaction lands; the SDK flow is
///        sign -> register -> submit op.
///      - The grant's target / selector / maxCost are enforced at
///        REGISTRATION to be a SUBSET of the policy (target and selector
///        must be in the policy allowlists; maxCost must be <= the
///        policy's maxSpendPerTx). A grant can therefore only NARROW a
///        policy, never widen it.
///      - The grant's target / selector are ALSO enforced PER
///        OPERATION (2026-12-11 High fix, formerly LIMITATIONS.md
///        #13): the paymaster decodes the UserOp's execute /
///        executeBatch callData and the registry consults
///        `isAuthorizedScopedForCalls` with the ACTUAL (target,
///        selector) pairs. A scoped-grant-only user validates only
///        when EVERY call in the op matches the grant's signed
///        target+selector; an empty or length-mismatched call list
///        fails closed. (A user who ALSO holds a registry grant is
///        authorized by that independent, broader grant — the OR
///        semantics are unchanged; the grant's maxCost still mins
///        their quota.)
///      - The grant's maxCost bounds the user's TOTAL settled spend under
///        the policy (all authorization sources), derived from the
///        registry's authoritative `_userSpent` ledger — see
///        AUTHORIZATION_SPEC.md §5 for the exact rule and its rationale
///        (per-op attribution is impossible in `recordSpend`, which
///        cannot tell which authorization source an op used; the
///        conservative total-spend rule is exact, consistent, and needs
///        no new write path on the gas-capped postOp path).
///
///      SECURITY PROPERTIES
///      - Domain separation: OZ EIP712 domain (name, version, chainId,
///        verifyingContract). A signature is valid on exactly one chain
///        and one deployment.
///      - Replay protection: the (sponsor, nonce) pair is consumed at
///        registration — a signed grant registers at most once. Nonces
///        are arbitrary uint256 values (concurrent signing supported);
///        there is no sequential-nonce requirement.
///      - Expiry: wall-clock, enforced via the paymaster's existing
///        `validUntil` clamp (the grant expiry is returned by the
///        registry's `getAuthorization`, exactly like a registry
///        authorization's expiry).
///      - Signature malleability: OZ `ECDSA.recover` REVERTS on
///        malleable (high-s) signatures — a malleated signature can
///        never register a grant.
///      - Revocation: the sponsor may revoke; an admin may revoke; a
///        policy pause / revoke / expiry kills the grant's effect via
///        the paymaster's independent policy-active check (the grant
///        itself is policy-agnostic storage, like a registry
///        authorization record). S1-04 fix: revocation (or
///        `preRevokeGrant` before any registration) also blocks
///        relayer registration of still-unused pre-signed grants for
///        the pair — only sponsor/admin submission re-grants — and
///        `cancelNonce` kills a specific pre-signed grant outright.
///      - Binding: the signed struct binds sponsor, user, policyId,
///        target, selector, maxCost, nonce, expiry, entryPoint and
///        paymaster. A grant cannot validate for another user, policy,
///        target, selector, paymaster or EntryPoint.
///      - The EntryPoint address is immutable (constructor): the
///        deployment's canonical EntryPoint. A grant naming any other
///        EntryPoint is rejected at registration.
contract ScopedAuthorization is IScopedAuthorization, EIP712, AccessControl {
    // ---- Errors ----
    error ZeroRegistry();
    error ZeroEntryPoint();
    error ExpiredGrant(uint256 expiry);
    error NonceAlreadyUsed(address sponsor, uint256 nonce);
    error InvalidSignature(address signer, address sponsor);
    error SponsorMismatch(address signer, address policySponsor);
    error PaymasterMismatch(address authPaymaster, address policyPaymaster);
    error EntryPointMismatch(address authEntryPoint, address entryPoint);
    error ScopeOutsidePolicy(address target, bytes4 selector);
    error MaxCostExceedsPolicy(uint256 maxCost, uint256 policyMaxSpendPerTx);
    error GrantNotFound(bytes32 policyId, address user);
    error NotSponsorOrAdmin(address caller, bytes32 policyId);
    /// @notice S1-04 fix: a grant for this (policyId, user) pair was
    ///         revoked (or pre-revoked), so a pre-signed grant held
    ///         by a relayer/user can no longer revive authorization
    ///         by registering it. Only the sponsor or an admin may
    ///         register the next grant for a revoked pair (an
    ///         intentional re-grant).
    error RegistrationBlockedAfterRevoke(bytes32 policyId, address user, address caller);
    /// @notice S1-04 fix: `preRevokeGrant` was called for a pair
    ///         that already has a LIVE grant — use `revokeGrant`.
    error GrantAlreadyRegistered(bytes32 policyId, address user);

    // ---- Events (every state change) ----
    event GrantRegistered(
        bytes32 indexed policyId,
        address indexed user,
        address indexed sponsor,
        address target,
        bytes4 selector,
        uint256 maxCost,
        uint256 nonce,
        uint256 expiry
    );
    event GrantRevoked(bytes32 indexed policyId, address indexed user, address indexed by);
    /// @notice S1-04 fix: a sponsor nonce was cancelled before any
    ///         grant using it registered; a pre-signed grant carrying
    ///         it can never register.
    event NonceCancelled(address indexed sponsor, uint256 nonce, address indexed by);
    /// @notice S1-04 fix: a (policyId, user) pair was pre-revoked
    ///         before any grant registered, blocking relayer
    ///         registration of pre-signed grants for the pair.
    event GrantPreRevoked(bytes32 indexed policyId, address indexed user, address indexed by);
    event GrantReplaced(
        bytes32 indexed policyId,
        address indexed user,
        address indexed sponsor,
        uint256 nonce,
        uint256 expiry,
        uint256 oldNonce,
        uint256 oldExpiry
    );

    /// @notice The signed struct. Field order is part of the typehash —
    ///         NEVER reorder fields (it would invalidate all signatures).
    ///         `expiry == 0` means "never expires" (same convention as
    ///         policy / registry-authorization expiry).
    struct ScopedSponsorship {
        address sponsor;
        address user;
        bytes32 policyId;
        address target;
        bytes4 selector;
        uint256 maxCost;
        uint256 nonce;
        uint256 expiry;
        address entryPoint;
        address paymaster;
    }

    /// @notice EIP-712 typehash for `ScopedSponsorship`.
    bytes32 public constant SCOPED_SPONSORSHIP_TYPEHASH = keccak256(
        "ScopedSponsorship(address sponsor,address user,bytes32 policyId,address target,bytes4 selector,uint256 maxCost,uint256 nonce,uint256 expiry,address entryPoint,address paymaster)"
    );

    /// @notice A stored, registered grant. `spent` is NOT tracked here:
    ///         the grant's remaining allowance is derived from the
    ///         registry's authoritative user-spent ledger (see the file
    ///         header and AUTHORIZATION_SPEC.md §5).
    struct Grant {
        address sponsor;
        address target;
        bytes4 selector;
        uint256 maxCost; // 0 = no grant-level cap (policy caps apply)
        uint256 nonce;
        uint256 expiry; // 0 = never expires
        bool revoked;
        bool exists;
    }

    /// @notice Registry the grants are validated against (one-time reads
    ///         at registration; the paymaster path reads the registry,
    ///         never this contract directly except via the registry).
    IGasPassRegistry public immutable registry;
    /// @notice The deployment's canonical EntryPoint. Immutable.
    address public immutable entryPoint;

    /// @notice Active grant per (policyId, user). One grant per pair;
    ///         re-registration replaces it (with a fresh nonce).
    mapping(bytes32 => mapping(address => Grant)) private _grants;
    /// @notice Consumed nonces per sponsor.
    mapping(address => mapping(uint256 => bool)) public usedNonces;

    constructor(address registry_, address entryPoint_)
        EIP712("GasPass Scoped Authorization", "1")
    {
        if (registry_ == address(0)) revert ZeroRegistry();
        if (entryPoint_ == address(0)) revert ZeroEntryPoint();
        registry = IGasPassRegistry(registry_);
        entryPoint = entryPoint_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // ============ Registration ============

    /// @notice Register a sponsor-signed scoped grant. Permissionless
    ///         submission (anyone may relay the signature — the
    ///         SIGNER is authenticated, not the submitter).
    /// @dev Verification order (fail-closed, cheapest checks first):
    ///      expiry -> nonce unused -> signature recovers to sponsor ->
    ///      policy binding (sponsor / paymaster / entryPoint) -> scope
    ///      subset of the policy -> maxCost bound. The nonce is marked
    ///      used BEFORE any external call (the registry read) so a
    ///      re-entrant re-registration is impossible.
    function registerAuthorization(ScopedSponsorship calldata auth, bytes calldata signature) external {
        // forge-lint: disable-next-line(block-timestamp)
        if (auth.expiry != 0 && auth.expiry <= block.timestamp) revert ExpiredGrant(auth.expiry);
        if (usedNonces[auth.sponsor][auth.nonce]) revert NonceAlreadyUsed(auth.sponsor, auth.nonce);

        bytes32 structHash = keccak256(
            abi.encode(
                SCOPED_SPONSORSHIP_TYPEHASH,
                auth.sponsor,
                auth.user,
                auth.policyId,
                auth.target,
                auth.selector,
                auth.maxCost,
                auth.nonce,
                auth.expiry,
                auth.entryPoint,
                auth.paymaster
            )
        );
        address signer = ECDSA.recover(_hashTypedDataV4(structHash), signature);
        if (signer != auth.sponsor) revert InvalidSignature(signer, auth.sponsor);

        // S1-04 fix: if this pair's grant was revoked (or
        // pre-revoked before any registration), a still-unused
        // pre-signed grant must not revive authorization when a
        // relayer/user registers it after the revoke. Only the
        // sponsor or an admin may register the next grant for a
        // revoked pair — that submission IS the intentional
        // re-grant. The signed struct/typehash is unchanged, so
        // existing signatures stay valid for sponsor/admin
        // submission; `cancelNonce` additionally kills a specific
        // pre-signed grant outright. Checked after signature
        // verification so a forged grant cannot probe pair state,
        // and before the nonce is consumed.
        if (_registrationBlocked(auth.policyId, auth.user, auth.sponsor)) {
            revert RegistrationBlockedAfterRevoke(auth.policyId, auth.user, msg.sender);
        }

        // Mark the nonce consumed before the external registry read.
        usedNonces[auth.sponsor][auth.nonce] = true;

        // One-time registry read: the policy must exist (`getPolicy`
        // reverts for unknown policies) and the grant must bind to it.
        SponsorshipPolicy memory policy = registry.getPolicy(auth.policyId);
        if (policy.sponsor != auth.sponsor) revert SponsorMismatch(auth.sponsor, policy.sponsor);
        if (policy.paymaster != auth.paymaster) revert PaymasterMismatch(auth.paymaster, policy.paymaster);
        if (auth.entryPoint != entryPoint) revert EntryPointMismatch(auth.entryPoint, entryPoint);

        // Scope must be a SUBSET of the policy: the grant narrows,
        // never widens. (Empty allowlists mean "nothing allowed", so a
        // grant under an empty-allowlist policy can never register —
        // deny-by-default is preserved.)
        if (!_isAllowed(policy.allowedTargets, auth.target)) revert ScopeOutsidePolicy(auth.target, auth.selector);
        if (!_isAllowedSelector(policy.allowedSelectors, auth.selector)) {
            revert ScopeOutsidePolicy(auth.target, auth.selector);
        }
        // maxCost 0 = no grant-level cap; otherwise bounded by the
        // policy's own per-tx cap. Bug hunt 2026-12-12 (B2): policy
        // maxSpendPerTx 0 means UNLIMITED (SponsorshipPolicyLib), so
        // it must not reject every positive grant maxCost — that made
        // narrowing an unlimited policy by grant impossible.
        if (auth.maxCost != 0 && policy.maxSpendPerTx != 0 && auth.maxCost > policy.maxSpendPerTx) {
            revert MaxCostExceedsPolicy(auth.maxCost, policy.maxSpendPerTx);
        }

        // Phase 8.5.77 (SA-5): the replaced grant's nonce/expiry are
        // carried in the event so off-chain indexers can close the old
        // grant's audit trail (previously only the new values were
        // emitted, and the old grant's `revoked` flag was never set).
        Grant memory oldGrant = _grants[auth.policyId][auth.user];
        bool replaced = oldGrant.exists;
        _grants[auth.policyId][auth.user] = Grant({
            sponsor: auth.sponsor,
            target: auth.target,
            selector: auth.selector,
            maxCost: auth.maxCost,
            nonce: auth.nonce,
            expiry: auth.expiry,
            revoked: false,
            exists: true
        });
        if (replaced) {
            emit GrantReplaced(
                auth.policyId, auth.user, auth.sponsor, auth.nonce, auth.expiry, oldGrant.nonce, oldGrant.expiry
            );
        }
        emit GrantRegistered(
            auth.policyId, auth.user, auth.sponsor, auth.target, auth.selector, auth.maxCost, auth.nonce, auth.expiry
        );
    }

    /// @notice Revoke a grant. Caller must be the grant's sponsor or an
    ///         admin. Takes effect on the next paymaster validation (the
    ///         registry reads this contract live). The record is kept
    ///         (`revoked = true`) for audit; the nonce stays consumed.
    /// @dev S1-04 fix: revocation also blocks relayer registration of
    ///      any still-unused PRE-SIGNED grant for this pair (see
    ///      `registerAuthorization`): after a revoke, only the
    ///      sponsor or an admin can register the next grant. To kill
    ///      a specific pre-signed grant outright (including for
    ///      sponsor submission), use `cancelNonce`. To block a pair
    ///      before ANY grant has registered, use `preRevokeGrant`.
    function revokeGrant(bytes32 policyId, address user) external {
        Grant storage g = _grants[policyId][user];
        if (!g.exists) revert GrantNotFound(policyId, user);
        if (msg.sender != g.sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
        g.revoked = true;
        emit GrantRevoked(policyId, user, msg.sender);
    }

    /// @notice S1-04 fix: pre-revoke a (policyId, user) pair before
    ///         any grant has registered, so a pre-signed grant the
    ///         sponsor no longer wants honoured cannot be registered
    ///         by a relayer/user. Caller must be the policy's sponsor
    ///         (read live from the registry; unknown policies revert
    ///         there) or an admin. Stores a revoked tombstone; the
    ///         pair can still be re-granted by sponsor/admin
    ///         submission (see `registerAuthorization`). Idempotent
    ///         for an already-revoked pair; reverts for a live grant
    ///         (use `revokeGrant`).
    function preRevokeGrant(bytes32 policyId, address user) external {
        Grant storage g = _grants[policyId][user];
        if (g.exists && !g.revoked) revert GrantAlreadyRegistered(policyId, user);
        if (g.exists) return; // already revoked / pre-revoked: blocked
        SponsorshipPolicy memory policy = registry.getPolicy(policyId);
        if (msg.sender != policy.sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
        _grants[policyId][user] = Grant({
            sponsor: policy.sponsor,
            target: address(0),
            selector: bytes4(0),
            maxCost: 0,
            nonce: 0,
            expiry: 0,
            revoked: true,
            exists: true
        });
        emit GrantPreRevoked(policyId, user, msg.sender);
    }

    /// @notice S1-04 fix: cancel one of the caller's own sponsor
    ///         nonces before any grant using it registers. A
    ///         pre-signed grant carrying a cancelled nonce can never
    ///         register (by anyone, including the sponsor) — this is
    ///         the precise kill switch for a leaked/superseded
    ///         signature whose nonce the sponsor knows.
    function cancelNonce(uint256 nonce) external {
        _cancelNonce(msg.sender, nonce);
    }

    /// @notice S1-04 fix: admin variant of `cancelNonce` (e.g. the
    ///         sponsor key is unavailable but a leaked grant's nonce
    ///         is known).
    function cancelNonceFor(address sponsor, uint256 nonce) external {
        _checkRole(DEFAULT_ADMIN_ROLE);
        _cancelNonce(sponsor, nonce);
    }

    function _cancelNonce(address sponsor, uint256 nonce) internal {
        if (usedNonces[sponsor][nonce]) revert NonceAlreadyUsed(sponsor, nonce);
        usedNonces[sponsor][nonce] = true;
        emit NonceCancelled(sponsor, nonce, msg.sender);
    }

    // ============ Reads (registry integration) ============

    /// @notice True if a live (existing, unrevoked) grant EXISTS for
    ///         `user` under `policyId`, with its expiry.
    /// @dev SCOPE-BLIND existence read — it takes no target/selector
    ///      and therefore CANNOT enforce the grant's signed scope.
    ///      Per-operation enforcement MUST use
    ///      `isAuthorizedScopedForCalls` (the paymaster validation
    ///      path does, via the registry). Kept for audit/SDK reads
    ///      and the registry's scope-blind `getAuthorization` /
    ///      `isAuthorized` views; never gate sponsorship on this
    ///      alone.
    /// @dev Stored-state ONLY (Phase 8.3 R2/R3 pattern): the
    ///         wall-clock expiry is NOT compared here — it is RETURNED
    ///         so the paymaster clamps `validUntil` to it and the
    ///         EntryPoint enforces it at inclusion (AA32). No
    ///         `block.timestamp` executes on this validation-path read.
    ///         An expired grant therefore still reports granted=true
    ///         with a past expiry (the op is rejected at inclusion);
    ///         revocation is the stored-state kill switch.
    function isAuthorizedScoped(bytes32 policyId, address user)
        external
        view
        returns (bool granted, uint256 expiry)
    {
        // Phase 8.5.81 (S1): field reads, not a full-struct copy —
        // this is a validation hot-path read inside the registry's
        // 30k stipend; `exists`/`revoked` share one slot and `expiry`
        // is one more (2 cold SLOADs instead of 6).
        Grant storage g = _grants[policyId][user];
        if (!g.exists || g.revoked) return (false, 0);
        return (true, g.expiry);
    }

    /// @notice Per-operation scope enforcement (2026-12-11 High fix):
    ///         true only if a live grant exists for (policyId, user)
    ///         AND every actual call the operation will make matches
    ///         the grant's signed target AND selector.
    /// @dev Fail-closed on every malformed input: no/revoked grant,
    ///      empty call list (an op that calls nothing must not ride
    ///      a scoped grant), or targets/selectors length mismatch
    ///      all return `(false, 0)`. A batch is authorized only if
    ///      ALL its calls match the single signed scope — one
    ///      out-of-scope call denies the whole operation. Stored
    ///      state only, like `isAuthorizedScoped`: expiry is RETURNED
    ///      for the paymaster's `validUntil` clamp, never compared
    ///      against `block.timestamp` here.
    function isAuthorizedScopedForCalls(
        bytes32 policyId,
        address user,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) external view returns (bool granted, uint256 expiry) {
        if (targets.length == 0 || targets.length != selectors.length) return (false, 0);
        Grant storage g = _grants[policyId][user];
        if (!g.exists || g.revoked) return (false, 0);
        address grantTarget = g.target;
        bytes4 grantSelector = g.selector;
        for (uint256 i = 0; i < targets.length; i++) {
            if (targets[i] != grantTarget || selectors[i] != grantSelector) return (false, 0);
        }
        return (true, g.expiry);
    }

    /// @notice The grant's maxCost bound for (policyId, user), if a live
    ///         grant exists. `active` is false when there is no live
    ///         grant (revoked / absent). `maxCost == 0` means the grant
    ///         sets no cost bound (policy caps apply).
    ///         The registry mins the policy quota by
    ///         `maxCost - registry.userSpent` (see file header).
    /// @dev Stored-state only, like `isAuthorizedScoped` (no
    ///         `block.timestamp`): an expired grant's maxCost still
    ///         binds the quota (fail-closed direction — it can only
    ///         deny); revocation clears it.
    function grantMaxCost(bytes32 policyId, address user)
        external
        view
        returns (bool active, uint256 maxCost, uint256 expiry)
    {
        // Phase 8.5.81 (S1): field reads (see `isAuthorizedScoped`).
        Grant storage g = _grants[policyId][user];
        if (!g.exists || g.revoked) return (false, 0, 0);
        return (true, g.maxCost, g.expiry);
    }

    /// @notice The stored grant (audit / SDK read). `exists` is false
    ///         when no grant was ever registered for the pair.
    function getGrant(bytes32 policyId, address user) external view returns (Grant memory) {
        return _grants[policyId][user];
    }

    /// @notice EIP-712 domain separator (OZ EIP712; exposes the
    ///         chainId + verifyingContract binding for off-chain
    ///         signers and tests).
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @notice The struct hash for a grant (off-chain signing helper /
    ///         test oracle). The full EIP-712 digest is
    ///         `_hashTypedDataV4(structHash)`.
    function structHash(ScopedSponsorship calldata auth) external pure returns (bytes32) {
        return keccak256(
            abi.encode(
                SCOPED_SPONSORSHIP_TYPEHASH,
                auth.sponsor,
                auth.user,
                auth.policyId,
                auth.target,
                auth.selector,
                auth.maxCost,
                auth.nonce,
                auth.expiry,
                auth.entryPoint,
                auth.paymaster
            )
        );
    }

    // ============ Internal helpers ============

    /// @notice S1-04 gate (see `registerAuthorization`): true when
    ///         the pair's grant was revoked/pre-revoked and the
    ///         caller is neither the sponsor nor an admin.
    function _registrationBlocked(bytes32 policyId, address user, address sponsor)
        internal
        view
        returns (bool)
    {
        Grant storage g = _grants[policyId][user];
        if (!g.exists || !g.revoked) return false;
        return msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function _isAllowed(address[] memory allowed, address target) internal pure returns (bool) {
        for (uint256 i = 0; i < allowed.length; i++) {
            if (allowed[i] == target) return true;
        }
        return false;
    }

    function _isAllowedSelector(bytes4[] memory allowed, bytes4 selector) internal pure returns (bool) {
        for (uint256 i = 0; i < allowed.length; i++) {
            if (allowed[i] == selector) return true;
        }
        return false;
    }
}
