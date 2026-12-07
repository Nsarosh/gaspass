// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {SponsorshipPolicy, PolicyStatus, SponsorshipPolicyLib} from "./SponsorshipPolicy.sol";

/// @title IGasPassRegistry
/// @notice Interface of the GasPass registry (ARCHITECTURE.md §3.1).
/// @dev The registry is the SINGLE SOURCE OF TRUTH for sponsorship
///      decisions. The paymaster, SDK and dashboard read from it; only
///      the registry (and its sponsor/admin flows) writes policy state.
///      The registry never holds user funds — the paymaster holds PHRS.
interface IGasPassRegistry {
    // --- Policy lifecycle ---
    function createPolicy(SponsorshipPolicy calldata policy) external returns (bytes32 policyId);
    function activatePolicy(bytes32 policyId) external;
    function pausePolicy(bytes32 policyId) external;
    function revokePolicy(bytes32 policyId) external;
    function updatePolicy(bytes32 policyId, SponsorshipPolicy calldata policy) external;

    // --- Authorization ---
    function authorizeUser(bytes32 policyId, address user, uint256 expiry) external;
    function revokeAuthorization(bytes32 policyId, address user) external;
    function isAuthorized(bytes32 policyId, address user) external view returns (bool);

    // --- Reads used by the paymaster (hot path) ---
    function getPolicy(bytes32 policyId) external view returns (SponsorshipPolicy memory);
    function isPolicyActive(bytes32 policyId) external view returns (bool);
    function getRemainingQuota(bytes32 policyId, address user) external view returns (uint256);
    function getRemainingBudget(bytes32 policyId) external view returns (uint256);

    // --- Entitlement re-check (hot path) ---
    function checkEntitlement(bytes32 policyId, address user) external view returns (bool valid);

    // --- Accounting (called by paymaster postOp) ---
    function recordSpend(bytes32 policyId, address user, uint256 amount) external;

    // --- Extra reads (dashboard / SDK / SelfDefendingController) ---
    function policyExists(bytes32 policyId) external view returns (bool);
    function getPolicyPaymaster(bytes32 policyId) external view returns (address);
    function getUserSpent(bytes32 policyId, address user) external view returns (uint256);
    function getPolicySpent(bytes32 policyId) external view returns (uint256);
    function getTotalSpent() external view returns (uint256);
    function getUserTxCount(bytes32 policyId, address user) external view returns (uint256);
    function getDailySpent(bytes32 policyId, address user) external view returns (uint256);
    function getDailyTxCount(bytes32 policyId, address user) external view returns (uint256);
    function getWindowTxCount(bytes32 policyId, address user) external view returns (uint256);
    function getRemainingDailySpend(bytes32 policyId, address user) external view returns (uint256);
    function getRemainingDailyTx(bytes32 policyId, address user) external view returns (uint256);
    function getRemainingWindowTx(bytes32 policyId, address user) external view returns (uint256);
    function getAuthorization(bytes32 policyId, address user)
        external
        view
        returns (bool granted, uint256 expiry);
}

/// @notice Minimal entitlement-token surface the registry needs beyond
///         ERC-1155: the per-token-type expiry (`GasPassNFT.tokenExpiry`).
/// @dev The registry's `entitlementToken` is expected to be a GasPassNFT.
///      A token that does not expose `tokenExpiry` is UNSUPPORTED: the
///      expiry check cannot be performed, so `checkEntitlement` fails
///      closed (returns false) rather than treating the token as
///      never-expiring.
interface IGasPassEntitlementToken {
    function tokenExpiry(uint256 tokenId) external view returns (uint256);
}

/// @title GasPassRegistry
/// @notice Policy registration, user activation, authorization,
///      revocation/expiration, and spend accounting for GasPass.
/// @dev Implements ARCHITECTURE.md §3.1 exactly, plus the read helpers the
///      paymaster and the SelfDefendingController need (quota, budgets,
///      daily/window spend and tx counts, paymaster binding).
///
///      SECURITY MODEL
///      - Policy admin is the policy's `sponsor` (named in the policy) or
///        a registry admin (DEFAULT_ADMIN_ROLE). Sponsors manage only
///        their own policies; admins can manage any policy (emergency).
///      - `recordSpend` may be called ONLY by the paymaster bound to that
///        policy (`policy.paymaster`). Nothing else may write accounting.
///      - Spend is MONOTONIC: `recordSpend` only ever increases spent
///        counters. There is no refund / un-spend path (Invariant VIII:
///        a reverted sponsored UserOp still costs the sponsor gas, and
///        the spend is still recorded). Even if a policy is paused,
///        revoked or expired AFTER validation, `recordSpend` still records
///        the spend — the EntryPoint already charged the sponsor, and
///        failing to record it would understate exposure.
///      - Quota/budget reads saturate at zero; they never underflow.
///      - Entitlement re-check (Invariant V): `checkEntitlement` reads
///        the CURRENT NFT balance AND the token type's expiry at call
///        time, so a transferred entitlement stops working for the
///        previous owner immediately, and an EXPIRED entitlement stops
///        working for EVERY holder immediately — expiry is enforced at
///        sponsorship time, not only at mint/transfer (Phase 3.1
///        remediation, Defect 4). Token possession is necessary, never
///        sufficient: the caller must ALSO be authorized under the policy
///        and the policy must be active. The token NEVER independently
///        authorizes sponsorship.
///      - ERC-1155 status: NOT proven live on Atlantic (Phase 1 §6).
///        Until the GasPassNFT address is set by an admin, any policy
///        requiring an entitlement token FAILS CLOSED (`checkEntitlement`
///        returns false). A balanceOf call that reverts (non-ERC-1155
///        contract, etc.) also fails closed. The registry never reverts
///        from `checkEntitlement` for NFT reasons — it returns false.
///        That includes a token address with NO CODE (EOA /
///        not-yet-deployed): a high-level call to a codeless address
///        REVERTS and is NOT caught by try/catch (solc emits the
///        extcodesize check outside the try region — same finding as
///        GasPassPaymaster header 9), so `checkEntitlement` guards with
///        an explicit `address.code.length` check first (Phase 3.1
///        remediation, Defect 3). A token that does not expose
///        `tokenExpiry` is likewise unsupported and fails closed.
///      - The validation-vs-inclusion race (ARCHITECTURE.md §2.5, §4):
///        quota is CHECKED at validation and DEDUCTED in `postOp`, so two
///        concurrently validated UserOps can overshoot a quota/budget by
///        up to one `maxSpendPerTx`. This is a known, bounded, accepted
///        race — sponsors must size caps with it in mind. Accounting here
///        is exact after the fact; it cannot prevent the race.
///
///      GAS STREAMS: `getRemainingQuota` reflects the base per-user cap
///      only. If a GasStreamController stream exists for the user, the
///      paymaster must ADD the stream's accrued quota (see
///      ARCHITECTURE.md §3.3) — the registry does not know about streams.
///      This integration point is for Sergeant 2 / the stream contract.
contract GasPassRegistry is IGasPassRegistry, AccessControl {
    using SponsorshipPolicyLib for SponsorshipPolicy;

    // ---- Roles ----
    // DEFAULT_ADMIN_ROLE (OpenZeppelin): registry admin — emergency
    // management of any policy, entitlement-token wiring. Granted to the
    // deployer at construction; transfer/renounce via AccessControl.
    // There is intentionally no separate SPONSOR_ROLE: sponsorship is
    // per-policy (`policy.sponsor`), not global.

    // ---- Errors ----
    error PolicyNotFound(bytes32 policyId);
    error PolicyIdMustBeZero();
    error PolicyIdMismatch(bytes32 expected, bytes32 provided);
    error InvalidStatusTransition(bytes32 policyId, PolicyStatus from, string action);
    error PolicyExpired(bytes32 policyId);
    error PolicyMustBePausedForLoosening(bytes32 policyId);
    error NotSponsorOrAdmin(address caller, bytes32 policyId);
    error NotPolicyPaymaster(address caller, bytes32 policyId);
    error NotAdmin(address caller);
    error ZeroUser();
    error AuthorizationExpiryInPast();
    error SponsorChangeRequiresAdmin(address caller);
    error ZeroEntitlementToken();

    // ---- Events (every state change) ----
    event PolicyCreated(bytes32 indexed policyId, address indexed sponsor, address indexed paymaster);
    event PolicyActivated(bytes32 indexed policyId);
    event PolicyPaused(bytes32 indexed policyId);
    event PolicyRevoked(bytes32 indexed policyId);
    event PolicyUpdated(bytes32 indexed policyId, bool loosening);
    event UserAuthorized(bytes32 indexed policyId, address indexed user, uint256 expiry);
    event AuthorizationRevoked(bytes32 indexed policyId, address indexed user);
    event SpendRecorded(bytes32 indexed policyId, address indexed user, uint256 amount);
    event EntitlementTokenUpdated(address indexed oldToken, address indexed newToken);

    // ---- Authorization record ----
    struct Authorization {
        bool granted; // true once authorized; false after revocation
        uint256 expiry; // 0 = never expires; otherwise block.timestamp bound
    }

    // ---- State ----
    mapping(bytes32 => SponsorshipPolicy) private _policies;
    mapping(bytes32 => bool) private _policyExists;
    mapping(bytes32 => mapping(address => Authorization)) private _authorizations;

    // Spend accounting (all monotonic — only ever increases).
    mapping(bytes32 => mapping(address => uint256)) private _userSpent; // per-user total under a policy
    mapping(bytes32 => uint256) private _policySpent; // per-policy total
    uint256 private _totalSpent; // across ALL policies (global-cap input)
    mapping(bytes32 => mapping(address => uint256)) private _userTxCount; // per-user tx count
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _dailySpent; // day = ts / 1 days
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _dailyTxCount;
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _windowTxCount; // window = ts / windowSeconds

    uint256 private _policyNonce; // policy-ID entropy

    /// @notice The GasPassNFT (ERC-1155) contract, if deployed.
    /// @dev Address(0) until an admin wires it. Policies with a nonzero
    ///      `entitlementTokenId` fail closed while this is unset.
    IERC1155 public entitlementToken;

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // ============ Policy lifecycle (ARCHITECTURE.md §3.1) ============

    /// @notice Create a policy. Caller must be an admin, or the sponsor
    ///      named in the policy itself.
    /// @dev The policy ID is assigned by the registry (the input struct's
    ///      `policyId` must be 0). Status is forced to DRAFT regardless
    ///      of the input — a policy sponsors nothing until explicitly
    ///      activated. `expiry` and caps follow the zero-semantics in
    ///      SponsorshipPolicy.sol (0 = unlimited / no expiry).
    function createPolicy(SponsorshipPolicy calldata policy) external returns (bytes32 policyId) {
        if (policy.policyId != bytes32(0)) revert PolicyIdMustBeZero();
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && msg.sender != policy.sponsor) {
            revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        }
        SponsorshipPolicy memory stored = policy;
        stored.validate(block.timestamp);
        stored.status = PolicyStatus.DRAFT;

        policyId = keccak256(abi.encode(address(this), ++_policyNonce));
        stored.policyId = policyId;
        _policies[policyId] = stored;
        _policyExists[policyId] = true;

        emit PolicyCreated(policyId, stored.sponsor, stored.paymaster);
    }

    /// @notice DRAFT → ACTIVE, or PAUSED → ACTIVE (re-activation).
    /// @dev A revoked policy can never be re-activated (terminal). An
    ///      expired policy cannot be activated — extend its expiry first
    ///      via `updatePolicy` (a loosening update, so it must be PAUSED;
    ///      an expired DRAFT policy can be updated directly since it was
    ///      never live... see updatePolicy: loosening requires PAUSED
    ///      unless the policy is still DRAFT, which never sponsored).
    function activatePolicy(bytes32 policyId) external {
        SponsorshipPolicy storage policy = _requirePolicy(policyId);
        _requireSponsorOrAdmin(policyId, policy.sponsor);
        if (policy.status == PolicyStatus.REVOKED) {
            revert InvalidStatusTransition(policyId, policy.status, "activate revoked policy");
        }
        if (policy.status == PolicyStatus.ACTIVE) {
            revert InvalidStatusTransition(policyId, policy.status, "activate already-active policy");
        }
        if (policy.isExpired(block.timestamp)) revert PolicyExpired(policyId);
        policy.status = PolicyStatus.ACTIVE;
        emit PolicyActivated(policyId);
    }

    /// @notice ACTIVE → PAUSED. A paused policy sponsors nothing
    ///      (Invariant VII) until re-activated.
    function pausePolicy(bytes32 policyId) external {
        SponsorshipPolicy storage policy = _requirePolicy(policyId);
        _requireSponsorOrAdmin(policyId, policy.sponsor);
        if (policy.status != PolicyStatus.ACTIVE) {
            revert InvalidStatusTransition(policyId, policy.status, "pause non-active policy");
        }
        policy.status = PolicyStatus.PAUSED;
        emit PolicyPaused(policyId);
    }

    /// @notice Any non-revoked state → REVOKED. Terminal: a revoked
    ///      policy can never be re-activated and `updatePolicy` refuses it.
    function revokePolicy(bytes32 policyId) external {
        SponsorshipPolicy storage policy = _requirePolicy(policyId);
        _requireSponsorOrAdmin(policyId, policy.sponsor);
        if (policy.status == PolicyStatus.REVOKED) {
            revert InvalidStatusTransition(policyId, policy.status, "revoke already-revoked policy");
        }
        policy.status = PolicyStatus.REVOKED;
        emit PolicyRevoked(policyId);
    }

    /// @notice Replace a policy's parameters.
    /// @dev Rules (ARCHITECTURE.md §3.1):
    ///      - Never allowed on a REVOKED policy.
    ///      - TIGHTENING (lower caps, remove targets, shorten expiry)
    ///        takes effect immediately, in any non-revoked state.
    ///      - LOOSENING (raise caps, add targets, extend/remove expiry,
    ///        change paymaster/sponsor/entitlement token) requires the
    ///        policy to be PAUSED — EXCEPT a DRAFT policy, which never
    ///        sponsored anything, so loosening it before first activation
    ///        is harmless. After a loosening update the policy stays
    ///        PAUSED and must be explicitly re-activated.
    ///      - The stored `status` is never changed by this function; only
    ///        activate/pause/revoke move the lifecycle.
    ///      - Changing `sponsor` is admin-only (a sponsor cannot hand
    ///        their policy to someone else unilaterally).
    function updatePolicy(bytes32 policyId, SponsorshipPolicy calldata policy) external {
        SponsorshipPolicy storage stored = _requirePolicy(policyId);
        if (stored.status == PolicyStatus.REVOKED) {
            revert InvalidStatusTransition(policyId, stored.status, "update revoked policy");
        }
        if (policy.policyId != bytes32(0) && policy.policyId != policyId) {
            revert PolicyIdMismatch(policyId, policy.policyId);
        }
        // Sponsor reassignment is an admin-only operation.
        if (policy.sponsor != stored.sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert SponsorChangeRequiresAdmin(msg.sender);
        }
        _requireSponsorOrAdmin(policyId, stored.sponsor);

        SponsorshipPolicy memory updated = policy;
        updated.policyId = policyId;
        updated.status = stored.status; // lifecycle moves only via activate/pause/revoke
        updated.validate(block.timestamp);

        bool loosening = SponsorshipPolicyLib.isLoosening(stored, updated);
        if (loosening && stored.status != PolicyStatus.PAUSED && stored.status != PolicyStatus.DRAFT) {
            revert PolicyMustBePausedForLoosening(policyId);
        }
        _policies[policyId] = updated;
        emit PolicyUpdated(policyId, loosening);
    }

    // ============ Authorization ============

    /// @notice Authorize a user under a policy, optionally with an expiry.
    /// @dev `expiry == 0` means the authorization never expires. A
    ///      nonzero expiry must be in the future. Authorization is
    ///      checked AT VALIDATION TIME by the paymaster, not at issuance
    ///      (ARCHITECTURE.md §2.2 step 4) — revoking here takes effect on
    ///      the next validation (modulo the validation-vs-inclusion
    ///      window). Re-authorizing a revoked user simply grants again.
    function authorizeUser(bytes32 policyId, address user, uint256 expiry) external {
        SponsorshipPolicy storage policy = _requirePolicy(policyId);
        _requireSponsorOrAdmin(policyId, policy.sponsor);
        if (user == address(0)) revert ZeroUser();
        if (policy.status == PolicyStatus.REVOKED) {
            revert InvalidStatusTransition(policyId, policy.status, "authorize under revoked policy");
        }
        // Wall-clock expiry is the design (ARCHITECTURE.md §3.1): an
        // authorization expiry is a block.timestamp bound, not a block
        // count. Validator timestamp manipulation is bounded to seconds
        // and cannot extend an authorization past its expiry by more
        // than that.
        // forge-lint: disable-next-line(block-timestamp)
        if (expiry != 0 && expiry <= block.timestamp) revert AuthorizationExpiryInPast();
        _authorizations[policyId][user] = Authorization({granted: true, expiry: expiry});
        emit UserAuthorized(policyId, user, expiry);
    }

    /// @notice Revoke a user's authorization under a policy.
    /// @dev Takes effect on the next paymaster validation. The
    ///      authorization record is kept (granted = false) for audit.
    function revokeAuthorization(bytes32 policyId, address user) external {
        SponsorshipPolicy storage policy = _requirePolicy(policyId);
        _requireSponsorOrAdmin(policyId, policy.sponsor);
        if (user == address(0)) revert ZeroUser();
        _authorizations[policyId][user].granted = false;
        emit AuthorizationRevoked(policyId, user);
    }

    /// @notice True if the user is currently authorized under the policy.
    /// @dev Granted, not revoked, and (if set) not expired. Wall-clock
    ///      expiry is derived from `block.timestamp`, never stored state.
    function isAuthorized(bytes32 policyId, address user) public view returns (bool) {
        Authorization memory auth = _authorizations[policyId][user];
        if (!auth.granted) return false;
        // Wall-clock expiry is the design (ARCHITECTURE.md §3.1); see the
        // note on `authorizeUser` above.
        // forge-lint: disable-next-line(block-timestamp)
        if (auth.expiry != 0 && block.timestamp > auth.expiry) return false;
        return true;
    }

    // ============ Reads used by the paymaster (hot path) ============

    function getPolicy(bytes32 policyId) external view returns (SponsorshipPolicy memory) {
        return _requirePolicyView(policyId);
    }

    /// @notice True only if the policy exists, is ACTIVE, and has not
    ///      expired. This is the paymaster's validation step 3 and the
    ///      enforcement point of Invariant VII.
    function isPolicyActive(bytes32 policyId) public view returns (bool) {
        if (!_policyExists[policyId]) return false;
        return _policies[policyId].isActive(block.timestamp);
    }

    /// @notice Remaining per-user quota: `perUserCap - spent`, saturating
    ///      at zero. `perUserCap == 0` means unlimited.
    /// @dev This is the BASE cap only — see the contract header note on
    ///      GasStreamController accrual (to be added by the paymaster).
    function getRemainingQuota(bytes32 policyId, address user) public view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.perUserCap == 0) return type(uint256).max;
        uint256 spent = _userSpent[policyId][user];
        return spent >= policy.perUserCap ? 0 : policy.perUserCap - spent;
    }

    /// @notice Remaining sponsor global budget: `sponsorBudget - spent`,
    ///      saturating at zero. `sponsorBudget == 0` means unlimited.
    /// @dev The paymaster's actual EntryPoint deposit is a SEPARATE,
    ///      physical backstop (ARCHITECTURE.md §3.4): if the deposit is
    ///      lower than this budget, the EntryPoint itself rejects UserOps
    ///      for insufficient funds. Ops must reconcile the two.
    function getRemainingBudget(bytes32 policyId) public view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.sponsorBudget == 0) return type(uint256).max;
        uint256 spent = _policySpent[policyId];
        return spent >= policy.sponsorBudget ? 0 : policy.sponsorBudget - spent;
    }

    /// @notice Remaining per-user DAILY spend under a policy (wei).
    ///      `dailySpendLimit == 0` means unlimited.
    function getRemainingDailySpend(bytes32 policyId, address user) external view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.dailySpendLimit == 0) return type(uint256).max;
        uint256 spentToday = _dailySpent[policyId][user][block.timestamp / 1 days];
        return spentToday >= policy.dailySpendLimit ? 0 : policy.dailySpendLimit - spentToday;
    }

    /// @notice Remaining per-user DAILY tx count under a policy.
    ///      `dailyTxLimit == 0` means unlimited.
    function getRemainingDailyTx(bytes32 policyId, address user) external view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.dailyTxLimit == 0) return type(uint256).max;
        uint256 countToday = _dailyTxCount[policyId][user][block.timestamp / 1 days];
        return countToday >= policy.dailyTxLimit ? 0 : policy.dailyTxLimit - countToday;
    }

    /// @notice Remaining per-user tx count in the CURRENT time window.
    ///      `maxTxPerWindow == 0` (or `windowSeconds == 0`) = unlimited.
    function getRemainingWindowTx(bytes32 policyId, address user) external view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.maxTxPerWindow == 0 || policy.windowSeconds == 0) return type(uint256).max;
        uint256 countInWindow = _windowTxCount[policyId][user][block.timestamp / policy.windowSeconds];
        return countInWindow >= policy.maxTxPerWindow ? 0 : policy.maxTxPerWindow - countInWindow;
    }

    // ============ Entitlement re-check (hot path) ============

    /// @notice Re-verify at call time that the user currently holds the
    ///      required entitlement AND is authorized under an active policy.
    /// @dev Paymaster validation step 5 (ARCHITECTURE.md §2.2),
    ///      Invariant V. Reads the CURRENT NFT balance AND the token
    ///      type's expiry: a user who transferred their entitlement away
    ///      fails here immediately, and a user whose entitlement has
    ///      EXPIRED fails here immediately — expiry is enforced at
    ///      sponsorship time, not only at mint/transfer (Phase 3.1
    ///      remediation, Defect 4).
    ///      Fail-closed: unknown policy, inactive/expired policy,
    ///      unauthorized user, unset NFT contract, codeless or
    ///      non-ERC-1155 token, a token that does not expose
    ///      `tokenExpiry`, or a reverting read all return false — never
    ///      revert, never true.
    ///      BOUNDARY (expiry): the entitlement is valid THROUGH its
    ///      expiry timestamp — `block.timestamp == tokenExpiry` is still
    ///      valid; it expires at `tokenExpiry + 1`. This is the same
    ///      exclusive convention as policy expiry
    ///      (`SponsorshipPolicyLib.isExpired`), authorization expiry
    ///      (`isAuthorized`), and `GasPassNFT.isExpired`, so all three
    ///      expiry kinds agree at the boundary second.
    ///      A policy with `entitlementTokenId == 0` requires no token:
    ///      authorization alone is sufficient.
    function checkEntitlement(bytes32 policyId, address user) external view returns (bool valid) {
        if (!isPolicyActive(policyId)) return false;
        if (!isAuthorized(policyId, user)) return false;
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.entitlementTokenId == 0) return true;
        address token = address(entitlementToken);
        if (token == address(0)) return false; // NFT not wired yet: fail closed
        // Defect 3: a high-level call to an address WITHOUT CODE reverts
        // and is NOT caught by try/catch (solc emits the extcodesize
        // check outside the try region — see GasPassPaymaster header 9).
        // Guard first, mirroring the paymaster's codeless-dependency
        // pattern, so a misconfigured / EOA token address returns false
        // instead of reverting the caller.
        if (token.code.length == 0) return false;
        try IERC1155(token).balanceOf(user, policy.entitlementTokenId) returns (uint256 balance) {
            if (balance == 0) return false;
        } catch {
            return false; // non-ERC-1155 contract, or any read failure: fail closed
        }
        // Defect 4: balance alone is not enough — the token type must
        // also be unexpired at call time. `tokenExpiry == 0` means no
        // expiry. A token that does not expose `tokenExpiry` cannot
        // prove it is unexpired, so it is unsupported: fail closed.
        // Boundary: valid through the expiry second itself (see above).
        try IGasPassEntitlementToken(token).tokenExpiry(policy.entitlementTokenId) returns (
            uint256 expiry
        ) {
            // Wall-clock expiry is the design (ARCHITECTURE.md §3.1/§3.2).
            // forge-lint: disable-next-line(block-timestamp)
            if (expiry != 0 && block.timestamp > expiry) return false;
        } catch {
            return false;
        }
        return true;
    }

    // ============ Accounting (called by paymaster postOp) ============

    /// @notice Record a charged spend against a user and a policy.
    /// @dev ONLY the paymaster bound to this policy may call this
    ///      (ARCHITECTURE.md §3.1: "the paymaster address is allowlisted
    ///      for recordSpend and for nothing else"). Called from the
    ///      paymaster's `postOp` with the ACTUAL charged cost — on Pharos
    ///      that is the limit-based charge, for successful AND reverted
    ///      UserOps alike (Invariant VIII). One call = one sponsored tx:
    ///      tx counts (total, daily, window) increment here.
    ///      Deliberately does NOT revert if the policy is paused/revoked/
    ///      expired or the quota is already exceeded: the spend already
    ///      happened on-chain and must be recorded, not hidden. Spend
    ///      counters are monotonic; overflow reverts via Solidity 0.8.24
    ///      checked arithmetic (practically unreachable at uint256).
    function recordSpend(bytes32 policyId, address user, uint256 amount) external {
        SponsorshipPolicy memory policy = _requirePolicyView(policyId);
        if (msg.sender != policy.paymaster) revert NotPolicyPaymaster(msg.sender, policyId);

        _userSpent[policyId][user] += amount;
        _policySpent[policyId] += amount;
        _totalSpent += amount;

        _userTxCount[policyId][user] += 1;
        uint256 day = block.timestamp / 1 days;
        _dailySpent[policyId][user][day] += amount;
        _dailyTxCount[policyId][user][day] += 1;
        if (policy.windowSeconds > 0) {
            _windowTxCount[policyId][user][block.timestamp / policy.windowSeconds] += 1;
        }

        emit SpendRecorded(policyId, user, amount);
    }

    // ============ Admin: entitlement-token wiring ============

    /// @notice Set (or replace) the GasPassNFT contract address.
    /// @dev Admin-only. Changing this affects every policy with a
    ///      nonzero `entitlementTokenId` — it is an ops-level event, not
    ///      a per-policy change, so it is logged, not gated per policy.
    ///      Setting address(0) unwires the NFT: token-gated policies then
    ///      fail closed until a token is wired again.
    function setEntitlementToken(address newToken) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        address oldToken = address(entitlementToken);
        entitlementToken = IERC1155(newToken);
        emit EntitlementTokenUpdated(oldToken, newToken);
    }

    // ============ Extra reads (dashboard / SDK / controller) ============

    function policyExists(bytes32 policyId) external view returns (bool) {
        return _policyExists[policyId];
    }

    function getPolicyPaymaster(bytes32 policyId) external view returns (address) {
        if (!_policyExists[policyId]) return address(0);
        return _policies[policyId].paymaster;
    }

    function getUserSpent(bytes32 policyId, address user) external view returns (uint256) {
        return _userSpent[policyId][user];
    }

    function getPolicySpent(bytes32 policyId) external view returns (uint256) {
        return _policySpent[policyId];
    }

    function getTotalSpent() external view returns (uint256) {
        return _totalSpent;
    }

    function getUserTxCount(bytes32 policyId, address user) external view returns (uint256) {
        return _userTxCount[policyId][user];
    }

    function getDailySpent(bytes32 policyId, address user) external view returns (uint256) {
        return _dailySpent[policyId][user][block.timestamp / 1 days];
    }

    function getDailyTxCount(bytes32 policyId, address user) external view returns (uint256) {
        return _dailyTxCount[policyId][user][block.timestamp / 1 days];
    }

    function getWindowTxCount(bytes32 policyId, address user) external view returns (uint256) {
        SponsorshipPolicy memory policy = _policies[policyId];
        if (policy.windowSeconds == 0) return 0;
        return _windowTxCount[policyId][user][block.timestamp / policy.windowSeconds];
    }

    function getAuthorization(bytes32 policyId, address user)
        external
        view
        returns (bool granted, uint256 expiry)
    {
        Authorization memory auth = _authorizations[policyId][user];
        return (auth.granted, auth.expiry);
    }

    // ============ Internal helpers ============

    function _requirePolicy(bytes32 policyId) private view returns (SponsorshipPolicy storage policy) {
        if (!_policyExists[policyId]) revert PolicyNotFound(policyId);
        return _policies[policyId];
    }

    function _requirePolicyView(bytes32 policyId) private view returns (SponsorshipPolicy memory policy) {
        if (!_policyExists[policyId]) revert PolicyNotFound(policyId);
        return _policies[policyId];
    }

    function _requireSponsorOrAdmin(bytes32 policyId, address sponsor) private view {
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
    }
}
