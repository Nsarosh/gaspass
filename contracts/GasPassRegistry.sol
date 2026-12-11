// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {SponsorshipPolicy, PolicyStatus, SponsorshipPolicyLib} from "./SponsorshipPolicy.sol";

/// @notice Minimal view of a paymaster's live EntryPoint deposit, used
///      only by the registry's FG-7 update-time check (Phase 8.5.8,
///      B-CONFIGURE). The registry never moves funds; it only reads the
///      deposit to decide whether a cap may be removed (set to 0) while
///      the policy is funded.
interface IPaymasterDepositView {
    function getDeposit() external view returns (uint256);
}

/// @notice Minimal view of a paymaster's defender pointer, used only
///      by the registry's CH-29 activation check (Phase 8.5.10).
///      The paymaster exposes `defender()` as a public state variable
///      (type `ISelfDefendingControllerExtended`); the ABI is a plain
///      address return, so this interface reads it directly.
interface IPaymasterDefenderView {
    function defender() external view returns (address);
}

/// @notice Minimal view of a defender's CH-29 latch (Phase 8.5.10):
///      true iff the defender's funding-gate params were configured
///      at least once and at least one of them is now 0
///      (configured-then-removed). A defender that predates 8.5.10
///      has no such function — the caller's try/catch treats that as
///      "not removed", so an old defender cannot brick activation.
interface IDefenderLatchView {
    function paramsRemovedAfterConfiguration() external view returns (bool);
}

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
    /// @notice Stored-status policy check (Phase 8.3, R3): true only if
    ///         the policy exists and its stored status is ACTIVE. Unlike
    ///         `isPolicyActive` this executes NO `block.timestamp` —
    ///         policy expiry is enforced by the paymaster's `validUntil`
    ///         clamp (EntryPoint AA32 at inclusion), not by a
    ///         validation-time comparison. Use this on the validation
    ///         path; `isPolicyActive` remains for admin/dashboard reads.
    function isPolicyActiveStored(bytes32 policyId) external view returns (bool);
    function getRemainingQuota(bytes32 policyId, address user) external view returns (uint256);
    function getRemainingBudget(bytes32 policyId) external view returns (uint256);

    // --- Entitlement re-check (hot path) ---
    function checkEntitlement(bytes32 policyId, address user) external view returns (bool valid);
    /// @notice Entitlement check PLUS the token type's expiry (Phase 8.3,
    ///         R2): `(valid, tokenExpiry)` where `tokenExpiry == 0`
    ///         means the token type never expires. The boolean is
    ///         TIMESTAMP-free (stored status + current balance only);
    ///         the paymaster enforces the expiry by clamping
    ///         `validUntil` to `tokenExpiry` (EntryPoint AA32 at
    ///         inclusion). A `false` valid with any expiry means the
    ///         entitlement cannot sponsor at all (fail-closed).
    function checkEntitlementWithExpiry(bytes32 policyId, address user)
        external
        view
        returns (bool valid, uint256 tokenExpiry);

    // --- Stored time epochs (Phase 8.3, R5) ---
    /// @notice Stored day epoch (`block.timestamp / 1 days` as of the
    ///         last `rollover()`). Validation and settlement index the
    ///         daily buckets by THIS value, never by `block.timestamp`,
    ///         so no validation read executes TIMESTAMP.
    function currentDay() external view returns (uint256);
    /// @notice Stored hour epoch (`block.timestamp / 1 hours` as of the
    ///         last `rolloverHour()`). The reservation ledger indexes
    ///         own-reservation expiry by THIS value (Phase 8.3, R6).
    function currentHour() external view returns (uint256);
    /// @notice Stored window epoch for one policy (`block.timestamp /
    ///         policy.windowSeconds` as of the last `rolloverWindow()`).
    ///         0 until the first rollover for that policy. Policies with
    ///         `windowSeconds == 0` have no window epoch (unlimited).
    function currentWindowEpoch(bytes32 policyId) external view returns (uint256);
    /// @notice Advance the stored day epoch to the true current day
    ///         (permissionless, execution-phase, monotone-forward-only).
    function rollover() external;
    /// @notice Advance the stored hour epoch to the true current hour
    ///         (permissionless, execution-phase, monotone-forward-only).
    function rolloverHour() external;
    /// @notice Advance one policy's stored window epoch to the true
    ///         current window (permissionless, execution-phase,
    ///         monotone-forward-only).
    function rolloverWindow(bytes32 policyId) external;

    // --- Accounting (called by paymaster postOp) ---
    function recordSpend(bytes32 policyId, address user, uint256 amount) external;
    /// @notice Phase 8.5 (8.5-LOW-10): record the STREAM portion of a
    ///         settled spend against the DAILY ledger only. The
    ///         stream portion previously consumed no daily ledger at
    ///         all, so a stream-backed user could exceed
    ///         `dailySpendLimit` by the stream amount (bounded by the
    ///         accrual rate/cap). The paymaster calls this from
    ///         `postOp` with the settled stream portion, AFTER the
    ///         base `recordSpend` — it increments ONLY the stored-day
    ///         `_dailySpent` bucket (no quota counters, no tx counts:
    ///         `recordSpend` already counted the tx exactly once).
    ///         Same paymaster-only gate as `recordSpend`.
    function recordStreamDailySpend(bytes32 policyId, address user, uint256 amount) external;

    // --- Extra reads (dashboard / SDK / SelfDefendingController) ---
    function policyExists(bytes32 policyId) external view returns (bool);
    function getPolicyPaymaster(bytes32 policyId) external view returns (address);
    /// @notice First policy ever bound to a paymaster (Phase 8.5.8,
    ///         B-1:1 record). Set by `createPolicy`; a second policy
    ///         bound to the same paymaster REVERTS
    ///         (`PaymasterAlreadyBound` — F-U7-3 enforcement, Sergeant
    ///         2), so at most one policy is ever bound per paymaster.
    ///         The binding is NEVER cleared (8.5.6 §9 change 1: bound
    ///         once, forever) — revocation does NOT release it, and a
    ///         paymaster change does NOT move it. A revoked policy's
    ///         paymaster can never host another policy; a replacement
    ///         policy needs a fresh per-policy unit (8.5.6 §5).
    ///         `bytes32(0)` = no policy bound yet.
    function paymasterPolicy(address paymaster) external view returns (bytes32 policyId);
    /// @notice Explicit view for the 1:1 binding (8.5.6 §9 change 6).
    ///         Same record as `paymasterPolicy`; the named getter is
    ///         the stable ABI the deployment procedure reads.
    function getPolicyOfPaymaster(address paymaster) external view returns (bytes32 policyId);
    /// @notice Phase 8.5.9 (M-A rewire, Sergeant 2): the policy ID the
    ///         NEXT `createPolicy` call will assign —
    ///         `keccak256(abi.encode(address(this), _policyNonce + 1))`.
    ///         The per-policy defender is deployed BEFORE its policy
    ///         exists (procedure step 1 vs step 6), so its constructor
    ///         takes this previewed ID; the procedure MUST assert the
    ///         created ID equals the preview (a policy created by
    ///         anyone else in between advances the nonce and the
    ///         preview is stale — abort the unit, never deploy on a
    ///         mismatched binding). The ID is predictable by
    ///         construction (sequential nonce), so exposing the preview
    ///         reveals nothing an observer could not compute from
    ///         `PolicyCreated` events.
    function previewNextPolicyId() external view returns (bytes32 policyId);
    function getUserSpent(bytes32 policyId, address user) external view returns (uint256);
    /// @notice Phase 8.5.81 (S1): single-slot `windowSeconds` read for
    ///         the defender's postOp `recordAttempt` (47k stipend) —
    ///         the full `getPolicy` struct copy (incl. allowlist
    ///         arrays) no longer fits that stipend reliably.
    function getPolicyWindowSeconds(bytes32 policyId) external view returns (uint256);
    function getPolicySpent(bytes32 policyId) external view returns (uint256);
    /// @notice R-23 F-A: the finite-bound fields of a policy in one
    ///         light read (no full-struct copy): mandatory-
    ///         reservation flag + the three spending caps where
    ///         0 = unlimited. Reverts for an unknown policy, like
    ///         `getPolicy`.
    function getPolicyBounds(bytes32 policyId)
        external
        view
        returns (bool requiresReservation, uint256 maxSpendPerTx, uint256 perUserCap, uint256 sponsorBudget);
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

    /// @notice Per-operation authorization (2026-12-11 High fix):
    ///         like `getAuthorization`, but a scoped-grant-only user
    ///         is granted only when EVERY actual call matches the
    ///         grant's signed target+selector. This is the read the
    ///         paymaster validation path uses.
    function getAuthorizationForCalls(
        bytes32 policyId,
        address user,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) external view returns (bool granted, uint256 expiry);

    /// @notice Phase 8.5.78 (Feature 3): the EIP-712 scoped
    ///         authorization contract (address(0) = disabled).
    function scopedAuthorization() external view returns (address);
    /// @notice Phase 8.5.78 (Feature 3): wire/unwire the scoped
    ///         authorization contract (admin-only).
    function setScopedAuthorization(address newAuth) external;
    /// @notice Phase 8.5.78 (Feature 1): the hierarchical quota engine
    ///         (address(0) = disabled). The registry forwards settled
    ///         spend to it from `recordSpend` (best-effort).
    function quotaEngine() external view returns (address);
    /// @notice Phase 8.5.78 (Feature 1): wire/unwire the quota engine
    ///         (admin-only).
    function setQuotaEngine(address newEngine) external;
}

/// @notice Minimal EIP-712 scoped-authorization surface the registry
///         needs (Phase 8.5.78, Feature 3). The full contract is
///         `contracts/ScopedAuthorization.sol`; the registry only ever
///         calls these two views. A codeless / reverting pointer is
///         treated as "no scoped grant" (fail-closed per call site —
///         see `getAuthorization` / `getRemainingQuota`).
interface IScopedAuthorizationRegistry {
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

/// @notice Minimal hierarchical-quota-engine surface the registry
///         needs (Phase 8.5.78, Feature 1). The full contract is
///         `contracts/QuotaEngine.sol`; the registry only ever calls
///         `consume` (best-effort, from `recordSpend`). The engine
///         must authorize the REGISTRY as a consumer
///         (`setConsumer(address(registry), true)`); a call from an
///         unauthorized registry reverts inside the try/catch and is
///         surfaced as `QuotaEngineConsumeFailed`, never as a
///         settlement revert.
interface IQuotaEngineConsume {
    function consume(bytes32 policyId, address user, uint256 amount, address target, bytes4 selector)
        external;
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
///      - Policy creation is ADMIN-ONLY (Phase 8.5, 8.5-CRIT-2):
///        `createPolicy` requires `DEFAULT_ADMIN_ROLE`. A sponsor
///        can NEVER self-create a policy: before this fix any address
///        could name itself sponsor of a policy bound to the live
///        paymaster, authorize itself, activate, and drain the
///        paymaster's SHARED EntryPoint deposit — `sponsorBudget` /
///        `perUserCap` / `maxSpendPerTx` are self-declared accounting
///        caps (0 = unlimited), not collateral, and the deposit is
///        per-paymaster, not per-policy. Admin-only creation is the
///        first gate; the paymaster's own policy allowlist
///        (`GasPassPaymaster.setPolicyAllowed`, default DENY) is the
///        second, independent gate — a policy spends the deposit
///        only if an admin created it AND the paymaster owner
///        allowlisted it. Sponsors still manage their OWN policies
///        once created (activate / pause / revoke / update /
///        authorize are sponsor-or-admin); only creation is
///        admin-only. There is intentionally no separate
///        SPONSOR_ROLE: sponsorship is per-policy (`policy.sponsor`),
///        not global — a self-service sponsor role would re-open
///        the CRIT-2 chain unless paired with the paymaster
///        allowlist, so it is NOT introduced here.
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
    /// @notice Phase 8.5.78 (Feature 3): `setScopedAuthorization`
    ///         named an address with no code (an EOA or an
    ///         undeployed contract). A scoped-auth pointer must name
    ///         a contract; address(0) disables scoped grants instead.
    error ScopedAuthorizationNotContract(address attempted);
    error QuotaEngineNotContract(address attempted);
    /// @notice Phase 8.5.8 (B-CONFIGURE FG-7, S3-N6 generalised): a
    ///         spending/count cap was lowered to 0 (unlimited) on a
    ///         non-DRAFT policy whose paymaster still holds a deposit.
    ///         Removing a bound while funds are live is loosening that
    ///         the PAUSED gate alone does not stop (pause → update →
    ///         reactivate). Drain the deposit to 0 first, then remove
    ///         the cap. DRAFT policies are exempt (they never sponsored).
    error CapRemovedWhileFunded(bytes32 policyId);
    /// @notice The policy's paymaster does not expose a readable
    ///         deposit, so the FG-7 check cannot be evaluated. Fails
    ///         closed: the update reverts instead of assuming unfunded.
    error PaymasterDepositReadFailed(address paymaster);
    /// @notice Phase 8.5.8 (U-7, F-U7-3, Sergeant 2): a second
    ///         policy was created (or re-pointed) at a paymaster
    ///         that is already bound to another policy. One paymaster
    ///         funds at most one policy — two policies would share
    ///         one EntryPoint deposit and double-count it (8.5.5
    ///         test 8). The binding is NEVER released, not even by
    ///         revocation (8.5.6 §9 change 1): a replacement policy
    ///         needs a fresh per-policy unit.
    error PaymasterAlreadyBound(address paymaster, bytes32 existingPolicyId);
    /// @notice Phase 8.5.9 (CH-26, Sergeant 2): `updatePolicy` tried to
    ///      move a policy from one (nonzero) paymaster to another. The
    ///      binding is set once, at creation, and can never be re-pointed
    ///      — not even while PAUSED. A policy created with
    ///      `paymaster == address(0)` may bind ONCE via `updatePolicy`;
    ///      anything else must abandon the policy and deploy a fresh
    ///      per-policy unit (8.5.6 §5).
    error PaymasterRepointForbidden(bytes32 policyId, address oldPaymaster, address newPaymaster);
    /// @notice Phase 8.5.9 (CH-34, Sergeant 2): `setEntitlementToken`
    ///      tried to move the registry-global entitlement token after it
    ///      was already set. The global pointer is set ONCE (at deploy
    ///      time) and then frozen: re-setting the SAME address is an
    ///      idempotent no-op, but any other value reverts. A policy
    ///      that must escape a bad global sets its own per-policy
    ///      `entitlementToken` via `updatePolicy` (loosening, PAUSED
    ///      first) instead of moving the global.
    error EntitlementTokenAlreadySet(address currentToken, address attemptedToken);
    /// @notice Phase 8.5.10 (CH-29, Sergeant 2): `activatePolicy` (or
    ///         a binding/funding re-check) found the policy's
    ///         paymaster defender in the configured-then-removed state
    ///         — its funding-gate params were set nonzero at least once
    ///         and at least one of them is now 0. Gate D proved that
    ///         state lets DRAFT-zeroed params through activation,
    ///         legacy funding and binding ungated. Re-set the params
    ///         nonzero (the latch reports false again) or revoke the
    ///         policy; never-configured zero params do NOT trigger
    ///         this (they are the legitimate DISABLED decision).
    error DefenderParamsRemoved(bytes32 policyId);
    /// @notice Phase 8.5.10 (CH-34, Sergeant 2): the FIRST
    ///         `setEntitlementToken` named an address that is not a
    ///         real ERC-1155 — no code (an EOA), or no ERC-165 support
    ///         for the ERC-1155 interface id (0xd9b67a26), or a
    ///         `supportsInterface` that reverts. The token pointer
    ///         gates legacy policies' entitlement checks, so a bad
    ///         first set must never land.
    error EntitlementTokenNotERC1155(address token);

    // ---- Events (every state change) ----
    event PolicyCreated(bytes32 indexed policyId, address indexed sponsor, address indexed paymaster);
    event PolicyActivated(bytes32 indexed policyId);
    event PolicyPaused(bytes32 indexed policyId);
    event PolicyRevoked(bytes32 indexed policyId);
    event PolicyUpdated(bytes32 indexed policyId, bool loosening);
    event UserAuthorized(bytes32 indexed policyId, address indexed user, uint256 expiry);
    event AuthorizationRevoked(bytes32 indexed policyId, address indexed user);
    event SpendRecorded(bytes32 indexed policyId, address indexed user, uint256 amount);
    /// @notice Phase 8.5 (8.5-LOW-10): the stream portion of a settled
    ///         spend was recorded against the daily ledger only (see
    ///         `recordStreamDailySpend`).
    event StreamDailySpendRecorded(bytes32 indexed policyId, address indexed user, uint256 amount);
    event EntitlementTokenUpdated(address indexed oldToken, address indexed newToken);
    /// @notice Phase 8.5.78 (Feature 3): the scoped-authorization
    ///         pointer changed (address(0) = scoped grants disabled).
    event ScopedAuthorizationUpdated(address indexed oldAuth, address indexed newAuth);
    event QuotaEngineUpdated(address indexed oldEngine, address indexed newEngine);
    /// @notice Phase 8.5.78 (Feature 1): the quota-engine settlement
    ///         feed failed (best-effort — the registry's own spend
    ///         recording above already succeeded). The engine's spent
    ///         ledgers lag until the next successful forward.
    event QuotaEngineConsumeFailed(bytes32 indexed policyId, address indexed user, uint256 amount, bytes reason);
    /// @notice The stored day epoch advanced (Phase 8.3, R5). Emitted
    ///         by `rollover()` when `currentDay` actually moves.
    event DayRolledOver(uint256 indexed newCurrentDay);
    /// @notice The stored hour epoch advanced (Phase 8.3, R6). Emitted
    ///         by `rolloverHour()` when `currentHour` actually moves.
    event HourRolledOver(uint256 indexed newCurrentHour);
    /// @notice One policy's stored window epoch advanced (Phase 8.3,
    ///         R5). Emitted by `rolloverWindow()` when the epoch moves.
    event WindowRolledOver(bytes32 indexed policyId, uint256 indexed newWindowEpoch);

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

    /// @notice First policy bound to each paymaster (Phase 8.5.8, see
    ///         `IGasPassRegistry.paymasterPolicy`). First binding wins.
    mapping(address => bytes32) public paymasterPolicy;
    mapping(bytes32 => mapping(address => uint256)) private _userTxCount; // per-user tx count
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _dailySpent; // day = ts / 1 days
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _dailyTxCount;
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _windowTxCount; // window = ts / windowSeconds

    uint256 private _policyNonce; // policy-ID entropy

    /// @notice Stored day epoch (Phase 8.3, R5): `block.timestamp /
    ///         1 days` as of the last `rollover()`. Starts at 0 (never
    ///         rolled over) — validation and settlement both index the
    ///         daily buckets by this value, so a 0 epoch is consistent
    ///         (all spends land in bucket 0 until the first rollover),
    ///         never a mismatch. The epoch can only move FORWARD, to the
    ///         true current day; it can never move backward or ahead of
    ///         wall-clock time, so `rollover()` cannot be griefed.
    ///         FAIL-CLOSED staleness: if nobody rolls over, yesterday's
    ///         bucket keeps being charged (ops are rejected once it is
    ///         exhausted — availability loss, never over-admission).
    uint256 public currentDay;

    /// @notice Stored hour epoch (Phase 8.3, R6): `block.timestamp /
    ///         1 hours` as of the last `rolloverHour()`. Same
    ///         monotone-forward-only, fail-closed semantics as
    ///         `currentDay`. The reservation ledger indexes own-
    ///         reservation expiry by this epoch (hour granularity):
    ///         reservations live at most 1 hour (`MAX_RESERVATION_TTL`
    ///         in `SponsorshipReservation`), so an hour bucket bounds
    ///         the stale-exclusion window to ~1h past expiry instead
    ///         of ~1 day for a day bucket. The monitor calls
    ///         `rolloverHour()` on its reservation-sweep cadence.
    uint256 public currentHour;

    /// @notice Stored window epoch per policy (Phase 8.3, R5):
    ///         `block.timestamp / policy.windowSeconds` as of the last
    ///         `rolloverWindow(policyId)`. Same monotone-forward-only,
    ///         fail-closed semantics as `currentDay`. A policy whose
    ///         `windowSeconds` changes via `updatePolicy` keeps its
    ///         stored epoch until a rollover with the new divisor
    ///         exceeds it — the bucket then stays frozen (attempts
    ///         accumulate, ops eventually rejected) rather than
    ///         jumping to a wrong bucket: fail-closed, never over-admission.
    mapping(bytes32 => uint256) private _currentWindowEpoch;

    /// @notice The GasPassNFT (ERC-1155) contract, if deployed.
    /// @dev Address(0) until an admin wires it. Policies with a nonzero
    ///      `entitlementTokenId` fail closed while this is unset.
    IERC1155 public entitlementToken;

    /// @notice Phase 8.5.78 (Feature 3): the EIP-712 scoped
    ///         authorization contract, if deployed. Address(0) until an
    ///         admin wires it; address(0) disables scoped grants
    ///         (registry-only authorization, as before). The pointer is
    ///         trusted (admin-set): a scoped-auth contract can only
    ///         GRANT authorization, never revoke a registry grant, and
    ///         its grants are verified against the registry's own
    ///         policy data at registration time.
    address public scopedAuthorization;

    /// @notice Phase 8.5.78 (Feature 1): the hierarchical quota engine,
    ///         if deployed. Address(0) until an admin wires it;
    ///         address(0) disables the engine settlement feed (the
    ///         registry's own spend recording is unaffected). The
    ///         pointer is trusted (admin-set). The engine must
    ///         authorize the REGISTRY as a consumer
    ///         (`setConsumer(address(registry), true)`); the forward
    ///         in `recordSpend` is best-effort and a missing consumer
    ///         authorization surfaces as `QuotaEngineConsumeFailed`,
    ///         never as a settlement revert.
    address public quotaEngine;

    /// @notice Phase 8.5.78 (Feature 3): gas stipend for the scoped-
    ///         authorization view calls inside `getAuthorization` /
    ///         `getRemainingQuota` (themselves called with the
    ///         paymaster/lib 100k registry stipend). The scoped reads
    ///         are 2-3 cold SLOADs plus call overhead (~10k honest);
    ///         30k bounds a slow/burning pointer. Exhaustion fails
    ///         closed at the call site (see those functions).
    uint256 internal constant SCOPED_AUTH_CALL_GAS = 30_000;
    /// @notice Phase 8.5.78 (Feature 1): gas stipend for the quota
    ///         engine's settlement-time `consume` call, forwarded
    ///         from `recordSpend` (itself called with the lib's 400k
    ///         `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` stipend).
    ///         MEASURED 2026-12-11: sponsor-only consume costs
    ///         88,010 gas first-write / 64,514 steady-state;
    ///         fully configured costs 243,164 / 123,464. 150k covers
    ///         the fully-configured STEADY state and every realistic
    ///         first-write. A fully-configured FIRST-write forward
    ///         needs 243k and can NEVER succeed through this stipend:
    ///         every forward OOGs and rolls back, so a fully
    ///         configured engine's spent ledgers are never fed (the
    ///         check still works via the registry-derived levels and
    ///         via reservations — see QUOTA_ENGINE_SPEC.md §9/§10).
    ///         Raising the stipend to cover it would need a lib
    ///         stipend above ~470k, pushing worst-case postOp over
    ///         the 650k allocation — not done. The forward is
    ///         best-effort (try/catch + `QuotaEngineConsumeFailed`):
    ///         a failed forward never breaks settlement, and the
    ///         registry's own recording is protected because the
    ///         forward's OOG is contained by this stipend (the total
    ///         recordSpend call stays under the lib's 400k stipend).
    uint256 internal constant QUOTA_ENGINE_CONSUME_CALL_GAS = 150_000;

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // ============ Policy lifecycle (ARCHITECTURE.md §3.1) ============

    /// @notice Create a policy. ADMIN-ONLY (Phase 8.5, 8.5-CRIT-2).
    /// @dev The policy ID is assigned by the registry (the input struct's
    ///      `policyId` must be 0). Status is forced to DRAFT regardless
    ///      of the input — a policy sponsors nothing until explicitly
    ///      activated. `expiry` and caps follow the zero-semantics in
    ///      SponsorshipPolicy.sol (0 = unlimited / no expiry).
    ///      Only a `DEFAULT_ADMIN_ROLE` holder may create a policy.
    ///      A sponsor CANNOT self-create: any address naming itself
    ///      sponsor of a policy bound to the live paymaster could
    ///      authorize itself, activate, and drain the paymaster's
    ///      shared EntryPoint deposit, because the caps are
    ///      self-declared accounting (0 = unlimited), not collateral,
    ///      and the deposit is per-paymaster, not per-policy. The
    ///      sponsor named in the policy still manages it afterwards
    ///      (activate / pause / revoke / update / authorize are
    ///      sponsor-or-admin); creation is the admin gate. The
    ///      paymaster's policy allowlist (default DENY) is the
    ///      second, independent gate: even an admin-created policy
    ///      spends nothing until the paymaster owner allowlists it.
    function createPolicy(SponsorshipPolicy calldata policy) external returns (bytes32 policyId) {
        if (policy.policyId != bytes32(0)) revert PolicyIdMustBeZero();
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        SponsorshipPolicy memory stored = policy;
        stored.validate(block.timestamp);
        stored.status = PolicyStatus.DRAFT;

        policyId = keccak256(abi.encode(address(this), ++_policyNonce));
        stored.policyId = policyId;
        _policies[policyId] = stored;
        _policyExists[policyId] = true;
        // Phase 8.5.8 (U-7, F-U7-3, Sergeant 2): 1:1 topology,
        // ENFORCED at creation — one paymaster funds at most one
        // policy. (Sergeant 3 recorded the first binding here;
        // this change turns the record into the enforcement.)
        // A second policy bound to the same paymaster would share
        // its EntryPoint deposit and the per-policy floats would
        // double-count it (8.5.5 test 8: F_p + F_q = 20 ether
        // claimed vs 10 real). DRAFT status is NOT an exemption:
        // the binding is the paymaster identity, and a DRAFT that
        // later activates must not discover at activation time
        // that its paymaster is already spent. Deliberate tradeoff,
        // recorded (8.5.6 §9 change 1: bound once, forever — the
        // record is NEVER cleared, not on revoke and not on a
        // paymaster change): a replacement policy for a live
        // paymaster cannot even be drafted — it needs a fresh
        // per-policy unit (8.5.6 §5 procedure).
        // The paymaster's own allowlist enforces the same 1:1
        // independently, so a registry-level slip would still be
        // caught at allowlist time.
        if (stored.paymaster != address(0)) {
            bytes32 existing = paymasterPolicy[stored.paymaster];
            if (existing != bytes32(0)) {
                revert PaymasterAlreadyBound(stored.paymaster, existing);
            }
            paymasterPolicy[stored.paymaster] = policyId;
        }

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
        // Phase 8.5.10 (CH-29): activation is a re-gating point. A
        // defender whose funding-gate params were configured and then
        // removed (DRAFT zeroing) must not activate — Gate D proved
        // activation imposed NO defender-param check, so the zeroed
        // unit funded and bound ungated. Never-configured zero params
        // (the legitimate DISABLED decision) still activate; an
        // unreadable/missing defender is treated as "not removed"
        // (see `_requireDefenderParamsNotRemoved`).
        _requireDefenderParamsNotRemoved(policyId, policy.paymaster);
        policy.status = PolicyStatus.ACTIVE;
        emit PolicyActivated(policyId);
    }

    /// @notice Phase 8.5.10 (CH-29): revert `DefenderParamsRemoved`
    ///         iff the policy's paymaster defender reports
    ///         configured-then-removed params. Every read is
    ///         try/catch and every missing/codeless pointer is a
    ///         pass-through, so a pre-8.5.10 defender, a paymaster
    ///         without a defender, or a non-conforming pointer can
    ///         never brick activation — the check only fires on a
    ///         POSITIVE latch report from a readable defender. (The
    ///         bool is captured OUTSIDE the try block: a revert inside
    ///         a try body would be swallowed by its own catch.)
    function _requireDefenderParamsNotRemoved(bytes32 policyId, address paymasterAddr) private view {
        if (paymasterAddr == address(0) || paymasterAddr.code.length == 0) return;
        address defenderAddr = address(0);
        try IPaymasterDefenderView(paymasterAddr).defender() returns (address d) {
            defenderAddr = d;
        } catch {
            return;
        }
        if (defenderAddr == address(0) || defenderAddr.code.length == 0) return;
        bool removed = false;
        bool readable = false;
        try IDefenderLatchView(defenderAddr).paramsRemovedAfterConfiguration() returns (bool r) {
            removed = r;
            readable = true;
        } catch {
            return;
        }
        if (readable && removed) revert DefenderParamsRemoved(policyId);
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
        // Phase 8.5.8 (U-7, F-U7-3; 8.5.6 §9 change 1): revocation
        // does NOT release the 1:1 binding — a paymaster is bound
        // once, forever. The record above stays pointing at this
        // (revoked) policy, so the paymaster can never host a
        // replacement policy; a replacement needs a fresh unit.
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
        // Phase 8.5.8 (B-CONFIGURE FG-7, S3-N6 generalised): lowering
        // ANY spending/count cap to 0 (unlimited) on a non-DRAFT policy
        // whose paymaster still holds a deposit reverts, even when the
        // policy is PAUSED — pause → update → reactivate must not be
        // able to delete a bound over live funds. The caller must drain
        // the deposit to 0 first (withdrawFromEntryPoint), then remove
        // the cap. DRAFT policies are exempt: they never sponsored, so
        // a cap removal before first activation cannot expose funds
        // that were already at risk (the funding gate still applies
        // FG-1 at funding/allowlist time).
        // Phase 8.5.15 (CH-50): the exemption above is FALSE for the
        // maxSpendPerTx leg, and the FG-7 comment's last sentence is
        // struck for it. Closer 13 proved: bind-nonzero DRAFT ->
        // zero the cap while DRAFT -> activate -> fund reaches a
        // bound + ACTIVE zero-cap policy, and one op then spends
        // 0.307 ether, 30x the original cap. The funding gate does
        // NOT still apply on the pre-funded path (the deposit
        // pre-dates binding) nor on the legacy path (the gate is
        // skipped while the defender is unconfigured). Only
        // maxSpendPerTx loses the DRAFT exemption: it is the one cap
        // check 8 skips when zero (P-FLOAT-1) and the one the binding
        // gate re-checks — the other caps keep the exemption. A DRAFT
        // zeroing over a zero deposit still passes, and is closed
        // downstream by the legacy funding gate's cap check in
        // Lib.depositToEntryPoint (a zero-cap bound policy can never
        // be funded, so it can never sponsor).
        if (stored.status == PolicyStatus.DRAFT && stored.maxSpendPerTx != 0 && updated.maxSpendPerTx == 0) {
            _requirePaymasterDepositZero(stored.paymaster, policyId);
        }
        if (stored.status != PolicyStatus.DRAFT && _anyCapRemovedToZero(stored, updated)) {
            _requirePaymasterDepositZero(stored.paymaster, policyId);
        }
        // Phase 8.5.8 (U-7, F-U7-3; 8.5.6 §9 change 1): the policy→
        // paymaster binding is set ONCE, at creation. Phase 8.5.9
        // (CH-26, Sergeant 2): re-pointing a bound policy at a
        // different paymaster REVERTS — the old code bound the NEW
        // paymaster here (keeping the old record), so sponsor-or-admin
        // could pause → re-point at an unaudited paymaster → reactivate,
        // redirecting future recordSpend gating, the defender paymaster
        // gate, and validation binding. The OLD paymaster's record is
        // NOT released (bound once, forever): it keeps pointing at this
        // policy, so it can never host another policy. There is no
        // first-binding exception: `createPolicy` (via
        // `SponsorshipPolicyLib.validate`) already rejects
        // `paymaster == address(0)`, so every stored policy has a
        // nonzero paymaster and any change is a re-point.
        if (updated.paymaster != stored.paymaster) {
            revert PaymasterRepointForbidden(policyId, stored.paymaster, updated.paymaster);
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
    ///      Phase 8.5.78 (Feature 3): a live EIP-712 scoped grant ALSO
    ///      authorizes (the registry ORs the two sources); the expiry
    ///      comparison below applies to whichever source granted.
    function isAuthorized(bytes32 policyId, address user) public view returns (bool) {
        (bool granted, uint256 expiry) = _authorization(policyId, user);
        if (!granted) return false;
        // Wall-clock expiry is the design (ARCHITECTURE.md §3.1); see the
        // note on `authorizeUser` above.
        // forge-lint: disable-next-line(block-timestamp)
        if (expiry != 0 && block.timestamp > expiry) return false;
        return true;
    }

    /// @notice The authorization decision + expiry for (policyId, user),
    ///         from EITHER source (merged, S1-03): the registry grant or a live
    ///         EIP-712 scoped grant (Phase 8.5.78, Feature 3).
    /// @dev Stored-state ONLY (Phase 8.3 R2/R3 pattern): the wall-clock
    ///      expiry is NOT compared here — it is RETURNED so the
    ///      paymaster clamps `validUntil` to it and the EntryPoint
    ///      enforces it at inclusion (AA32). A codeless / reverting /
    ///      gas-exhausted scoped-auth pointer reads as "no scoped
    ///      grant" (fail-closed for grant-dependent users: they get
    ///      `(false, 0)` and the paymaster reverts `UserNotAuthorized`).
    function _authorization(bytes32 policyId, address user)
        internal
        view
        returns (bool granted, uint256 expiry)
    {
        // Phase 8.5.81 (S1): field reads (validation hot path).
        Authorization storage auth = _authorizations[policyId][user];
        bool regGranted = auth.granted;
        uint256 regExpiry = auth.expiry;
        // S1-03 fix (Day 1 hardening): a FINITE registry expiry must
        // not shadow a valid scoped grant. The old code returned the
        // registry grant immediately, so once it expired the user
        // was AA32-rejected even with a live scoped grant, until a
        // manual revoke. Both sources are now consulted and merged
        // (`_mergeAuthorization`): expiry is the LATER of the two,
        // with 0 (never expires) dominating. The scoped read is
        // skipped only when it cannot change the answer: a
        // never-expiring registry grant.
        if (regGranted && regExpiry == 0) return (true, 0);
        address sa = scopedAuthorization;
        if (sa == address(0) || sa.code.length == 0) return (regGranted, regExpiry);
        try IScopedAuthorizationRegistry(sa).isAuthorizedScoped{gas: SCOPED_AUTH_CALL_GAS}(policyId, user) returns (
            bool g, uint256 e
        ) {
            return _mergeAuthorization(regGranted, regExpiry, g, e);
        } catch {
            // Scoped pointer failure degrades to the registry grant
            // alone (never worse than the pre-fix behaviour for
            // registry-authorized users; fail-closed for
            // grant-dependent users).
            return (regGranted, regExpiry);
        }
    }

    /// @notice Merge the two authorization sources (S1-03): granted
    ///         if EITHER source grants; expiry is 0 if either
    ///         granting source never expires, else the later expiry.
    ///         A non-granting source's expiry never extends the
    ///         other source (an out-of-scope scoped grant cannot
    ///         lengthen a registry grant on the ForCalls path, where
    ///         the scoped read already returns granted=false).
    function _mergeAuthorization(bool regGranted, uint256 regExpiry, bool scopedGranted, uint256 scopedExpiry)
        internal
        pure
        returns (bool granted, uint256 expiry)
    {
        if (!regGranted) return (scopedGranted, scopedGranted ? scopedExpiry : 0);
        if (!scopedGranted) return (true, regExpiry);
        if (regExpiry == 0 || scopedExpiry == 0) return (true, 0);
        return (true, regExpiry > scopedExpiry ? regExpiry : scopedExpiry);
    }

    /// @notice Per-operation authorization decision (2026-12-11 High
    ///         fix, formerly LIMITATIONS.md #13): the registry grant
    ///         (first, unchanged OR semantics — an independent broader
    ///         grant authorizes any policy-allowlisted call) or a live
    ///         EIP-712 scoped grant whose signed target+selector match
    ///         EVERY actual call in the operation.
    /// @dev Same stored-state / expiry-returned / fail-closed pointer
    ///      rules as `_authorization`. The scoped read forwards the
    ///      decoded call list under the same 30k stipend: an
    ///      oversized batch that exhausts it reads as "no scoped
    ///      grant" (fail-closed for grant-dependent users; registry
    ///      users short-circuit before the call and are unaffected).
    ///      An empty call list can never be scoped-authorized (the
    ///      scoped contract denies it).
    function _authorizationForCalls(
        bytes32 policyId,
        address user,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) internal view returns (bool granted, uint256 expiry) {
        // S1-03 fix: same merge as `_authorization`. The scoped read
        // returns granted=false for out-of-scope calls, so a scoped
        // grant can only extend the expiry of an operation it
        // actually authorizes; the registry grant alone still
        // authorizes any policy-allowlisted call until its expiry.
        Authorization storage auth = _authorizations[policyId][user];
        bool regGranted = auth.granted;
        uint256 regExpiry = auth.expiry;
        if (regGranted && regExpiry == 0) return (true, 0);
        address sa = scopedAuthorization;
        if (sa == address(0) || sa.code.length == 0) return (regGranted, regExpiry);
        try IScopedAuthorizationRegistry(sa).isAuthorizedScopedForCalls{gas: SCOPED_AUTH_CALL_GAS}(
            policyId, user, targets, selectors
        ) returns (bool g, uint256 e) {
            return _mergeAuthorization(regGranted, regExpiry, g, e);
        } catch {
            return (regGranted, regExpiry);
        }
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
        // Phase 8.5.81 (S1): status + expiry slot reads instead of a
        // full-struct copy (incl. both allowlist arrays). Semantics
        // identical to `SponsorshipPolicyLib.isActive`.
        SponsorshipPolicy storage policy = _policies[policyId];
        if (policy.status != PolicyStatus.ACTIVE) return false;
        uint256 expiry = policy.expiry;
        // forge-lint: disable-next-line(block-timestamp)
        return expiry == 0 || block.timestamp <= expiry;
    }

    /// @notice Stored-status policy check (Phase 8.3, R3): true only if
    ///      the policy exists and its stored status is ACTIVE. Executes
    ///      NO `block.timestamp` — the validation path uses this and
    ///      enforces expiry via the paymaster's `validUntil` clamp
    ///      (EntryPoint AA32 at inclusion). A policy whose expiry has
    ///      passed but whose status is still ACTIVE returns true here
    ///      BY DESIGN: the clamp is the enforcement point, and an op
    ///      validated against it gets `validUntil <= policy.expiry`,
    ///      so the EntryPoint rejects it at inclusion past expiry.
    function isPolicyActiveStored(bytes32 policyId) public view returns (bool) {
        if (!_policyExists[policyId]) return false;
        return _policies[policyId].status == PolicyStatus.ACTIVE;
    }

    // ============ Stored time epochs (Phase 8.3, R5) ============

    /// @notice Stored window epoch for one policy (see `currentDay`).
    function currentWindowEpoch(bytes32 policyId) external view returns (uint256) {
        return _currentWindowEpoch[policyId];
    }

    /// @notice Advance the stored day epoch to the true current day.
    /// @dev Permissionless, execution-phase (TIMESTAMP allowed here),
    ///      monotone-forward-only: sets `currentDay = block.timestamp /
    ///      1 days` only when that exceeds the stored value, else
    ///      no-ops (a second call in the same bucket changes nothing).
    ///      It can only set the TRUE current bucket — never ahead,
    ///      never backward — so it cannot be griefed. The SDK/monitor
    ///      calls this before submitting ops near a day boundary,
    ///      exactly as it already sweeps expired reservations
    ///      (`releaseExpired`, permissionless, same pattern). Monitor
    ///      liveness is an ops dependency: if no rollover lands,
    ///      buckets do not advance and ops are rejected once the old
    ///      bucket is exhausted (fail-closed).
    function rollover() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 today = block.timestamp / 1 days;
        if (today > currentDay) {
            currentDay = today;
            emit DayRolledOver(today);
        }
    }

    /// @notice Advance one policy's stored window epoch to the true
    ///         current window. Same permissionless, monotone-forward-only
    ///         semantics as `rollover()`. No-ops for an unknown policy
    ///         or a policy with `windowSeconds == 0` (no window).
    function rolloverWindow(bytes32 policyId) external {
        // Phase 8.5.81 (S1): single-slot read (see `isPolicyActive`).
        uint256 windowSeconds = _policies[policyId].windowSeconds;
        if (windowSeconds == 0) return;
        // forge-lint: disable-next-line(block-timestamp)
        uint256 window = block.timestamp / windowSeconds;
        if (window > _currentWindowEpoch[policyId]) {
            _currentWindowEpoch[policyId] = window;
            emit WindowRolledOver(policyId, window);
        }
    }

    /// @notice Advance the stored hour epoch to the true current hour
    ///         (Phase 8.3, R6). Permissionless, execution-phase,
    ///         monotone-forward-only — same semantics as `rollover()`.
    ///         The reservation ledger's own-reservation exclusion uses
    ///         this epoch; the monitor calls it on its sweep cadence.
    function rolloverHour() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 hour = block.timestamp / 1 hours;
        if (hour > currentHour) {
            currentHour = hour;
            emit HourRolledOver(hour);
        }
    }

    /// @notice Remaining per-user quota: `perUserCap - spent`, saturating
    ///      at zero. `perUserCap == 0` means unlimited.
    /// @dev This is the BASE cap only — see the contract header note on
    ///      GasStreamController accrual (to be added by the paymaster).
    ///      Phase 8.5.78 (Feature 3): when a live EIP-712 scoped grant
    ///      exists for (policyId, user) with a nonzero `maxCost`, the
    ///      return is min'd with the grant's remaining allowance
    ///      (`maxCost - userSpent`, where `userSpent` is this
    ///      registry's authoritative total settled spend for the user
    ///      under the policy — see AUTHORIZATION_SPEC.md §5). A grant
    ///      therefore bounds the user's TOTAL settled spend under the
    ///      policy, never more than the policy quota allows. A failed
    ///      grant read fails closed ONLY for users who depend on the
    ///      grant (no registry grant): they get 0. Registry-authorized
    ///      users keep the policy remaining (the grant is an additional
    ///      constraint that cannot be evaluated; the policy caps still
    ///      bind).
    function getRemainingQuota(bytes32 policyId, address user) public view returns (uint256) {
        // Phase 8.5.15 (CH-51): single-slot `perUserCap` read — the
        // full-struct copy cost ~4k gas on the validation hot path
        // and this getter needs nothing else. Behaviour identical: a
        // missing policy reads `perUserCap == 0` (unlimited).
        uint256 perUserCap = _policies[policyId].perUserCap;
        uint256 remaining;
        if (perUserCap == 0) {
            remaining = type(uint256).max;
        } else {
            uint256 spent = _userSpent[policyId][user];
            remaining = spent >= perUserCap ? 0 : perUserCap - spent;
        }
        address sa = scopedAuthorization;
        if (sa != address(0) && sa.code.length != 0) {
            try IScopedAuthorizationRegistry(sa).grantMaxCost{gas: SCOPED_AUTH_CALL_GAS}(policyId, user) returns (
                bool active, uint256 maxCost, uint256
            ) {
                if (active && maxCost != 0) {
                    uint256 spent = _userSpent[policyId][user];
                    uint256 grantRemaining = spent >= maxCost ? 0 : maxCost - spent;
                    if (grantRemaining < remaining) remaining = grantRemaining;
                }
            } catch {
                if (!_authorizations[policyId][user].granted) return 0;
            }
        }
        return remaining;
    }

    /// @notice Remaining sponsor global budget: `sponsorBudget - spent`,
    ///      saturating at zero. `sponsorBudget == 0` means unlimited.
    /// @dev The paymaster's actual EntryPoint deposit is a SEPARATE,
    ///      physical backstop (ARCHITECTURE.md §3.4): if the deposit is
    ///      lower than this budget, the EntryPoint itself rejects UserOps
    ///      for insufficient funds. Ops must reconcile the two.
    function getRemainingBudget(bytes32 policyId) public view returns (uint256) {
        // Phase 8.5.15 (CH-51): single-slot `sponsorBudget` read (see
        // `getRemainingQuota` above).
        uint256 sponsorBudget = _policies[policyId].sponsorBudget;
        if (sponsorBudget == 0) return type(uint256).max;
        uint256 spent = _policySpent[policyId];
        return spent >= sponsorBudget ? 0 : sponsorBudget - spent;
    }

    /// @notice Remaining per-user DAILY spend under a policy (wei).
    ///      `dailySpendLimit == 0` means unlimited.
    /// @dev Phase 8.3 (R5): indexed by the STORED day epoch
    ///      (`currentDay`), never by `block.timestamp` — the bucket
    ///      advances only via `rollover()`, so this read executes no
    ///      TIMESTAMP on the validation path. `recordSpend` writes into
    ///      the same stored bucket, so validation and settlement agree
    ///      by construction.
    function getRemainingDailySpend(bytes32 policyId, address user) external view returns (uint256) {
        // Phase 8.5.15 (CH-51): single-slot `dailySpendLimit` read
        // (see `getRemainingQuota` above).
        uint256 dailySpendLimit = _policies[policyId].dailySpendLimit;
        if (dailySpendLimit == 0) return type(uint256).max;
        uint256 spentToday = _dailySpent[policyId][user][currentDay];
        return spentToday >= dailySpendLimit ? 0 : dailySpendLimit - spentToday;
    }

    /// @notice Remaining per-user DAILY tx count under a policy.
    ///      `dailyTxLimit == 0` means unlimited.
    /// @dev Phase 8.3 (R5): stored day epoch (see
    ///      `getRemainingDailySpend`).
    function getRemainingDailyTx(bytes32 policyId, address user) external view returns (uint256) {
        // Phase 8.5.15 (CH-51): single-slot `dailyTxLimit` read (see
        // `getRemainingQuota` above).
        uint256 dailyTxLimit = _policies[policyId].dailyTxLimit;
        if (dailyTxLimit == 0) return type(uint256).max;
        uint256 countToday = _dailyTxCount[policyId][user][currentDay];
        return countToday >= dailyTxLimit ? 0 : dailyTxLimit - countToday;
    }

    /// @notice Remaining per-user tx count in the CURRENT time window.
    ///      `maxTxPerWindow == 0` (or `windowSeconds == 0`) = unlimited.
    /// @dev Phase 8.3 (R5): indexed by the STORED window epoch for
    ///      this policy (see `getRemainingDailySpend`).
    ///      Phase 8.5.15 (CH-51): reads ONLY the two cap slots
    ///      instead of copying the whole policy struct (same
    ///      rationale as `getWindowTxCount` above).
    function getRemainingWindowTx(bytes32 policyId, address user) external view returns (uint256) {
        uint256 maxTxPerWindow = _policies[policyId].maxTxPerWindow;
        if (maxTxPerWindow == 0 || _policies[policyId].windowSeconds == 0) return type(uint256).max;
        uint256 countInWindow = _windowTxCount[policyId][user][_currentWindowEpoch[policyId]];
        return countInWindow >= maxTxPerWindow ? 0 : maxTxPerWindow - countInWindow;
    }

    // ============ Entitlement re-check (hot path) ============

    /// @notice Re-verify at call time that the user currently holds the
    ///      required entitlement AND is authorized under an active policy.
    /// @dev Paymaster validation step 5 (ARCHITECTURE.md §2.2),
    ///      Invariant V. Reads the CURRENT NFT balance AND the token
    ///      type's expiry: a user who transferred their entitlement away
    ///      fails here immediately.
    ///      Phase 8.3 (R2/R3) — TIMESTAMP-FREE: this function no longer
    ///      branches on `block.timestamp`. It checks stored status
    ///      (policy ACTIVE, authorization granted) and the CURRENT
    ///      balance only, and returns the token type's expiry alongside
    ///      the boolean via `checkEntitlementWithExpiry`. The paymaster
    ///      enforces the expiry by clamping `validationData.validUntil`
    ///      to `tokenExpiry` (EntryPoint AA32 at inclusion) — so an
    ///      expired entitlement still cannot sponsor: validation
    ///      returns a `validUntil` at or before the expiry, and the
    ///      EntryPoint rejects inclusion past it. The boundary
    ///      convention is preserved by the clamp: `validUntil ==
    ///      tokenExpiry` means inclusion at exactly `tokenExpiry`
    ///      still passes AA32, matching the old "valid THROUGH the
    ///      expiry second" rule.
    ///      Fail-closed: unknown policy, inactive policy,
    ///      unauthorized user, unset NFT contract, codeless or
    ///      non-ERC-1155 token, a token that does not expose
    ///      `tokenExpiry`, or a reverting read all return false — never
    ///      revert, never true.
    ///      A policy with `entitlementTokenId == 0` requires no token:
    ///      authorization alone is sufficient.
    ///      NOTE for dashboard/SDK callers: this boolean alone does NOT
    ///      tell you whether the entitlement is expired — use
    ///      `checkEntitlementWithExpiry` and compare `tokenExpiry`
    ///      against the wall clock off-chain (or the advisory
    ///      `GasPassPaymaster.evaluateSponsorship`, which still applies
    ///      the wall-clock expiry check).
    function checkEntitlement(bytes32 policyId, address user) external view returns (bool valid) {
        (valid,) = _entitlementStatus(policyId, user);
    }

    /// @notice Entitlement check PLUS the token type's expiry
    ///         (Phase 8.3, R2). Returns `(valid, tokenExpiry)` where
    ///         `tokenExpiry == 0` means the token type never expires
    ///         (or no token is required). The boolean is TIMESTAMP-free
    ///         (see `checkEntitlement`); the paymaster clamps
    ///         `validUntil` to the returned expiry.
    function checkEntitlementWithExpiry(bytes32 policyId, address user)
        external
        view
        returns (bool valid, uint256 tokenExpiry)
    {
        return _entitlementStatus(policyId, user);
    }

    /// @notice Shared entitlement logic for `checkEntitlement` and
    ///         `checkEntitlementWithExpiry` (single source of truth so
    ///         the two can never drift apart).
    /// @dev TIMESTAMP-free by construction: stored status + balance +
    ///      expiry READ only. No comparison against `block.timestamp`
    ///      happens here — the caller enforces the expiry (paymaster
    ///      via the `validUntil` clamp; advisory callers off-chain).
    function _entitlementStatus(bytes32 policyId, address user)
        internal
        view
        returns (bool valid, uint256 tokenExpiry)
    {
        if (!isPolicyActiveStored(policyId)) return (false, 0);
        // Phase 8.5.81 (S1): authorization from EITHER source — a
        // scoped-grant-only user previously failed every entitlement
        // policy here even though `getAuthorization` admitted them,
        // making scoped grants unusable with entitlement policies.
        // The OR now matches `_authorization` exactly.
        (bool granted,) = _authorization(policyId, user);
        if (!granted) return (false, 0);
        // Field reads instead of a full-struct copy (hot path).
        SponsorshipPolicy storage policy = _policies[policyId];
        if (policy.entitlementTokenId == 0) return (true, 0);
        // Phase 8.5.8 (N5): a per-policy token pointer wins over the
        // registry-global pointer. Policies created by the per-policy
        // deployment procedure carry their own token address, so a
        // later global `setEntitlementToken` swap cannot change their
        // entitlement gate. Legacy policies (field == address(0)) keep
        // reading the global pointer — they remain exposed to a global
        // swap until migrated via `updatePolicy` (a loosening update:
        // set the per-policy pointer while PAUSED).
        address token = policy.entitlementToken != address(0)
            ? policy.entitlementToken
            : address(entitlementToken);
        if (token == address(0)) return (false, 0); // NFT not wired yet: fail closed
        // Defect 3: a high-level call to an address WITHOUT CODE reverts
        // and is NOT caught by try/catch (solc emits the extcodesize
        // check outside the try region — see GasPassPaymaster header 9).
        // Guard first, mirroring the paymaster's codeless-dependency
        // pattern, so a misconfigured / EOA token address returns false
        // instead of reverting the caller.
        if (token.code.length == 0) return (false, 0);
        try IERC1155(token).balanceOf(user, policy.entitlementTokenId) returns (uint256 balance) {
            if (balance == 0) return (false, 0);
        } catch {
            return (false, 0); // non-ERC-1155 contract, or any read failure: fail closed
        }
        // Defect 4: balance alone is not enough — the token type must
        // also be unexpired at call time. The expiry VALUE is returned
        // here; enforcement is the caller's job (paymaster clamp, R2).
        // `tokenExpiry == 0` means no expiry. A token that does not
        // expose `tokenExpiry` cannot prove it is unexpired, so it is
        // unsupported: fail closed.
        try IGasPassEntitlementToken(token).tokenExpiry(policy.entitlementTokenId) returns (
            uint256 expiry
        ) {
            return (true, expiry);
        } catch {
            return (false, 0);
        }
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
        // Phase 8.5.81 (S1): paymaster + windowSeconds slot reads
        // instead of a full-struct copy incl. both allowlist arrays —
        // this runs in postOp inside the lib's 400k stipend, and the
        // copy cost grew with allowlist size. Same reverts.
        if (!_policyExists[policyId]) revert PolicyNotFound(policyId);
        SponsorshipPolicy storage policy = _policies[policyId];
        if (msg.sender != policy.paymaster) revert NotPolicyPaymaster(msg.sender, policyId);

        _userSpent[policyId][user] += amount;
        _policySpent[policyId] += amount;
        _totalSpent += amount;

        _userTxCount[policyId][user] += 1;
        // Phase 8.3 (R5): settlement writes into the STORED buckets —
        // `currentDay` / the policy's stored window epoch — never the
        // live wall-clock bucket. Validation reads the same stored
        // buckets, so the two agree by construction: an op validated
        // against bucket N settles into bucket N even if wall-clock
        // time crossed a boundary in between. No TIMESTAMP is needed
        // for the index here (stored state only); `rollover()` /
        // `rolloverWindow()` are what move spends into a new bucket.
        uint256 day = currentDay;
        _dailySpent[policyId][user][day] += amount;
        _dailyTxCount[policyId][user][day] += 1;
        if (policy.windowSeconds > 0) {
            _windowTxCount[policyId][user][_currentWindowEpoch[policyId]] += 1;
        }

        emit SpendRecorded(policyId, user, amount);

        // Phase 8.5.78 (Feature 1): forward the BASE portion of the
        // settled spend to the hierarchical quota engine (best-effort,
        // never breaks settlement — the registry's own recording above
        // is authoritative and already succeeded). WHY HERE and not
        // the defender: the defender's `recordSpend` is called with
        // the lib's 60k stipend and the engine's consume costs 64.5k
        // sponsor-only steady-state (243k fully-configured first-write)
        // — the forward OOG'd on EVERY postOp there (caught + loud
        // event, but the engine never learned about settled spend).
        // Raising the lib's defender stipend breaks the CH-48
        // burning-defender bound (measured postOp 730,821 > 650,000),
        // so the feed lives here, inside the lib's 250k registry
        // stipend, where it fits. The stream portion is NOT forwarded
        // (it is debited from the stream, not recorded here — the
        // engine's spent stays consistent with the registry's own
        // base-only ledgers). Target/selector are NOT available on
        // this path (`recordSpend` carries no callData), so
        // per-target/selector spent is NOT updated here — those caps
        // bind at reservation time (see QUOTA_ENGINE_SPEC.md §2/§10).
        address qe = quotaEngine;
        if (qe != address(0) && qe.code.length != 0) {
            try IQuotaEngineConsume(qe).consume{gas: QUOTA_ENGINE_CONSUME_CALL_GAS}(
                policyId, user, amount, address(0), bytes4(0)
            ) {} catch (bytes memory reason) {
                emit QuotaEngineConsumeFailed(policyId, user, amount, reason);
            }
        }
    }

    /// @notice Record the STREAM portion of a settled spend against
    ///         the daily ledger only (Phase 8.5, 8.5-LOW-10).
    /// @dev ONLY the paymaster bound to this policy may call this
    ///      (same gate as `recordSpend`). Increments ONLY the
    ///      stored-day `_dailySpent` bucket — no quota counters, no
    ///      tx counts, no policy/total spent: the base `recordSpend`
    ///      for the same op already counted the tx exactly once and
    ///      the stream portion in the quota ledgers. Deliberately
    ///      does NOT revert if the policy is paused/revoked/expired
    ///      or the daily limit is already exceeded (same reasoning
    ///      as `recordSpend`): the spend already happened and must
    ///      be recorded, not hidden.
    function recordStreamDailySpend(bytes32 policyId, address user, uint256 amount) external {
        // Phase 8.5.81 (S1): slot reads (see `recordSpend`).
        if (!_policyExists[policyId]) revert PolicyNotFound(policyId);
        if (msg.sender != _policies[policyId].paymaster) revert NotPolicyPaymaster(msg.sender, policyId);

        _dailySpent[policyId][user][currentDay] += amount;

        emit StreamDailySpendRecorded(policyId, user, amount);
    }

    // ============ Admin: entitlement-token wiring ============

    /// @notice Set (or replace) the GasPassNFT contract address.
    /// @dev Admin-only. Changing this affects every policy with a
    ///      nonzero `entitlementTokenId` AND no per-policy pointer
    ///      (`policy.entitlementToken == address(0)`) — it is an
    ///      ops-level event, not a per-policy change, so it is logged,
    ///      not gated per policy. Setting address(0) unwires the NFT:
    ///      token-gated policies without a per-policy pointer then fail
    ///      closed until a token is wired again. Phase 8.5.8 (N5):
    ///      this global pointer is a LEGACY fallback. New deployments
    ///      must set `policy.entitlementToken` per policy (the
    ///      per-policy deployment procedure does); the global swap
    ///      cannot be frozen without breaking the existing fail-closed
    ///      tests that deliberately swap it, so the closure for live
    ///      policies is the per-policy pointer, not a freeze here.
    ///      Phase 8.5.9 (CH-34, Sergeant 2): that 8.5.8 note is
    ///      SUPERSEDED — the freeze IS shipped now, and the swap-based
    ///      tests were migrated to per-policy pointers. The global is
    ///      set ONCE (first nonzero set, normally at deploy time) and
    ///      then frozen: re-setting the SAME address is an idempotent
    ///      no-op (deploy/configure scripts re-run safely), any other
    ///      value reverts `EntitlementTokenAlreadySet`. A policy that
    ///      must escape a bad global sets its own per-policy pointer
    ///      via `updatePolicy` (loosening, PAUSED first).
    function setEntitlementToken(address newToken) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        address oldToken = address(entitlementToken);
        if (oldToken != address(0) && newToken != oldToken) {
            revert EntitlementTokenAlreadySet(oldToken, newToken);
        }
        if (newToken == oldToken) return; // idempotent no-op
        // Phase 8.5.10 (CH-34): the FIRST set is constrained — the
        // token pointer gates legacy policies' entitlement checks, so
        // it must be a real ERC-1155: nonzero code AND ERC-165
        // support for the ERC-1155 interface id (0xd9b67a26). A
        // reverting/missing `supportsInterface` fails closed. No
        // unwire-to-0 recovery is added: any recovery would let a
        // compromised admin swap the pointer after first set,
        // weakening the 8.5.9 one-time closure; a bad first set to a
        // REAL ERC-1155 still escapes per-policy via `updatePolicy`
        // (loosening, PAUSED first). Trade-off recorded in the 8.5.10
        // fix report.
        if (newToken.code.length == 0) revert EntitlementTokenNotERC1155(newToken);
        bool is1155 = false;
        bool answered = false;
        try IERC165(newToken).supportsInterface(0xd9b67a26) returns (bool ok) {
            is1155 = ok;
            answered = true;
        } catch {}
        if (!answered || !is1155) revert EntitlementTokenNotERC1155(newToken);
        entitlementToken = IERC1155(newToken);
        emit EntitlementTokenUpdated(oldToken, newToken);
    }

    /// @notice Phase 8.5.78 (Feature 3): wire (or unwire, with
    ///         address(0)) the EIP-712 scoped authorization contract.
    ///         ADMIN-ONLY. A codeless address reverts (a scoped-auth
    ///         pointer must name a contract); address(0) disables
    ///         scoped grants. Emitted for audit; the pointer is read
    ///         live by `getAuthorization` / `isAuthorized` /
    ///         `getRemainingQuota`.
    function setScopedAuthorization(address newAuth) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        if (newAuth != address(0) && newAuth.code.length == 0) revert ScopedAuthorizationNotContract(newAuth);
        address oldAuth = scopedAuthorization;
        scopedAuthorization = newAuth;
        emit ScopedAuthorizationUpdated(oldAuth, newAuth);
    }

    /// @notice Phase 8.5.78 (Feature 1): wire (or unwire, with
    ///         address(0)) the hierarchical quota engine. ADMIN-ONLY.
    ///         A codeless address reverts (the engine pointer must name
    ///         a contract); address(0) disables the settlement feed.
    ///         Emitted for audit; the pointer is read live by
    ///         `recordSpend`.
    function setQuotaEngine(address newEngine) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        if (newEngine != address(0) && newEngine.code.length == 0) {
            revert QuotaEngineNotContract(newEngine);
        }
        address oldEngine = quotaEngine;
        quotaEngine = newEngine;
        emit QuotaEngineUpdated(oldEngine, newEngine);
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

    function getPolicyWindowSeconds(bytes32 policyId) external view returns (uint256) {
        return _policies[policyId].windowSeconds;
    }

    function getPolicySpent(bytes32 policyId) external view returns (uint256) {
        return _policySpent[policyId];
    }

    /// @notice R-23 F-A bounds read (see interface). Field reads
    ///         only; reverts `PolicyNotFound` via `_requirePolicyView`
    ///         for an unknown id so callers fail closed.
    function getPolicyBounds(bytes32 policyId)
        external
        view
        returns (bool requiresReservation, uint256 maxSpendPerTx, uint256 perUserCap, uint256 sponsorBudget)
    {
        SponsorshipPolicy storage policy = _policies[policyId];
        if (!_policyExists[policyId]) revert PolicyNotFound(policyId);
        return (policy.requiresReservation, policy.maxSpendPerTx, policy.perUserCap, policy.sponsorBudget);
    }

    /// @notice Policy bound to a paymaster, or `bytes32(0)` if none
    ///         (8.5.6 §9 change 6). Same record as the public
    ///         `paymasterPolicy` mapping.
    function getPolicyOfPaymaster(address paymaster) external view returns (bytes32) {
        return paymasterPolicy[paymaster];
    }

    /// @notice Phase 8.5.9 (M-A rewire): the policy ID the NEXT
    ///         `createPolicy` call will assign. See the interface doc
    ///         for the deployment-procedure contract (preview, then
    ///         assert equality at creation).
    function previewNextPolicyId() external view returns (bytes32) {
        return keccak256(abi.encode(address(this), _policyNonce + 1));
    }

    function getTotalSpent() external view returns (uint256) {
        return _totalSpent;
    }

    function getUserTxCount(bytes32 policyId, address user) external view returns (uint256) {
        return _userTxCount[policyId][user];
    }

    /// @notice Spent in the CURRENT (stored) day bucket (Phase 8.3, R5).
    function getDailySpent(bytes32 policyId, address user) external view returns (uint256) {
        return _dailySpent[policyId][user][currentDay];
    }

    /// @notice Tx count in the CURRENT (stored) day bucket (Phase 8.3, R5).
    function getDailyTxCount(bytes32 policyId, address user) external view returns (uint256) {
        return _dailyTxCount[policyId][user][currentDay];
    }

    /// @notice Tx count in the CURRENT (stored) window bucket
    ///         (Phase 8.3, R5).
    /// @dev Phase 8.5.15 (CH-51): reads ONLY the `windowSeconds`
    ///      slot instead of copying the whole policy struct — the
    ///      guard needs nothing else, and the full copy cost ~4.6k
    ///      gas on the validation hot path (the defender's
    ///      `checkRateLimit` already holds the policy). Behaviour
    ///      identical: a missing policy reads `windowSeconds == 0`.
    function getWindowTxCount(bytes32 policyId, address user) external view returns (uint256) {
        if (_policies[policyId].windowSeconds == 0) return 0;
        return _windowTxCount[policyId][user][_currentWindowEpoch[policyId]];
    }

    /// @dev SCOPE-BLIND existence read (kept for SDK/audit and the
    ///      postOp revocation detector): it cannot enforce a scoped
    ///      grant's signed target/selector. Sponsorship gating MUST
    ///      use `getAuthorizationForCalls` with the operation's
    ///      actual calls, as the paymaster validation path does.
    function getAuthorization(bytes32 policyId, address user)
        external
        view
        returns (bool granted, uint256 expiry)
    {
        return _authorization(policyId, user);
    }

    /// @notice Per-operation authorization: see
    ///         `_authorizationForCalls`. The paymaster validation and
    ///         advisory paths call this with the decoded
    ///         (target, selector) pairs of the operation.
    function getAuthorizationForCalls(
        bytes32 policyId,
        address user,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) external view returns (bool granted, uint256 expiry) {
        return _authorizationForCalls(policyId, user, targets, selectors);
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

    /// @notice Phase 8.5.8 (FG-7): true if the update lowers ANY
    ///         spending/count cap from a nonzero value to 0 (unlimited).
    ///         Pure comparison on the two structs; reads nothing.
    ///         NOTE (S856-CAUTION-1): this compares the caller-supplied
    ///         structs without mutating either copy — no aliased-copy
    ///         write happens here.
    function _anyCapRemovedToZero(SponsorshipPolicy storage oldPolicy, SponsorshipPolicy memory newPolicy)
        private
        view
        returns (bool)
    {
        if (oldPolicy.maxSpendPerTx != 0 && newPolicy.maxSpendPerTx == 0) return true;
        if (oldPolicy.perUserCap != 0 && newPolicy.perUserCap == 0) return true;
        if (oldPolicy.sponsorBudget != 0 && newPolicy.sponsorBudget == 0) return true;
        if (oldPolicy.txCountCap != 0 && newPolicy.txCountCap == 0) return true;
        if (oldPolicy.dailyTxLimit != 0 && newPolicy.dailyTxLimit == 0) return true;
        if (oldPolicy.dailySpendLimit != 0 && newPolicy.dailySpendLimit == 0) return true;
        if (oldPolicy.maxTxPerWindow != 0 && newPolicy.maxTxPerWindow == 0) return true;
        return false;
    }

    /// @notice Phase 8.5.8 (FG-7): revert unless the policy's
    ///         paymaster holds a zero EntryPoint deposit. An unreadable
    ///         deposit (paymaster without `getDeposit`, or a reverting
    ///         read) reverts with `PaymasterDepositReadFailed` — the
    ///         update fails closed instead of assuming unfunded.
    function _requirePaymasterDepositZero(address paymaster, bytes32 policyId) private view {
        uint256 deposit;
        try IPaymasterDepositView(paymaster).getDeposit() returns (uint256 d) {
            deposit = d;
        } catch {
            revert PaymasterDepositReadFailed(paymaster);
        }
        if (deposit != 0) revert CapRemovedWhileFunded(policyId);
    }
}
