// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IGasPassRegistry} from "./GasPassRegistry.sol";
import {SponsorshipPolicy, PolicyStatus} from "./SponsorshipPolicy.sol";

/// @notice Minimal view of the policy's paymaster stream wiring
///         (Phase 8.4 follow-up, F-8.4-1): the defender reads the SAME
///         stream link and controller the paymaster's own quota check
///         uses, so the two views can never diverge. Resolved through
///         the policy's paymaster — never a second copy of the wiring.
/// @dev `streamOf` is the paymaster's public link mapping
///      (`policyId`, `user`) => `streamId`; `streamController` is its
///      public controller pointer.
interface IPaymasterStreamLink {
    function streamOf(bytes32 policyId, address user) external view returns (bytes32 streamId);
    function streamController() external view returns (address controller);
}

/// @notice Minimal view of the stream controller's checkpointed quota
///         (Phase 8.4 follow-up, F-8.4-1).
interface IStreamAccruedQuota {
    function accruedQuota(bytes32 streamId) external view returns (uint256 available);
    /// @notice Cancelled OR paused (R-23 D1). Bug hunt 2026-12-12:
    ///         `accruedQuota` still reports a paused stream's
    ///         checkpoint, so without this read `checkQuota` counted
    ///         quota the paymaster treats as 0 — admitting (in this
    ///         advisory re-check) what validation denies.
    function isStreamInactive(bytes32 streamId) external view returns (bool inactive);
}

/// @notice Minimal view of the hierarchical quota engine (Phase 8.5.78,
///         Feature 1). The defender consults it on the validation path
///         (`checkQuota`) ONLY. The settlement feed lives in the
///         registry's `recordSpend`, not here (see `recordSpend`): the
///         engine's `consume` cannot fit the lib's 60k recordSpend
///         stipend. Only `check` is needed here; the engine's full
///         surface lives in `contracts/QuotaEngine.sol`.
interface IQuotaEngineMinimal {
    function check(bytes32 policyId, address user, uint256 worstCaseCost)
        external
        view
        returns (bool allowed, bytes32 reason);
}

/// @title ISelfDefendingController
/// @notice Interface of the GasPass defensive layer (ARCHITECTURE.md §3.5).
/// @dev The controller holds no funds and no policy logic. It enforces
///      limits, detects abuse, and provides the single kill-switch. It is
///      defence-in-depth: the paymaster and registry remain the primary
///      enforcers of quota, budgets and gas bounds. If this controller is
///      unreachable or its view is stale, the paymaster must FAIL CLOSED
///      (deny) rather than fail open.
interface ISelfDefendingController {
    // --- Rate limiting ---
    function checkRateLimit(bytes32 policyId, address user) external view returns (bool allowed);
    function recordAttempt(bytes32 policyId, address user) external;

    // --- Quota enforcement (defence in depth) ---
    function checkQuota(bytes32 policyId, address user, uint256 worstCaseCost)
        external
        view
        returns (bool allowed);

    // --- Replay protection ---
    function isReplayed(bytes32 paymasterDataHash) external view returns (bool);
    function markUsed(bytes32 paymasterDataHash) external;

    // --- Global caps ---
    function checkGlobalCaps(uint256 worstCaseCost) external view returns (bool allowed);

    // --- Emergency pause / circuit breaker ---
    function pauseAll() external;
    function unpauseAll() external;
    function tripCircuitBreaker(string calldata reason) external;
    function isPaused() external view returns (bool);
    function isCircuitBreakerTripped() external view returns (bool);

    // --- Hierarchical quota engine (Phase 8.5.78, Feature 1) ---
    function quotaEngine() external view returns (address);
    function setQuotaEngine(address engine) external;

    // --- Monitoring hooks ---
    function getSpendRate(uint256 windowSeconds) external view returns (uint256 spentPerSecond);
    function getFailureRate(bytes32 policyId, uint256 windowSeconds)
        external
        view
        returns (uint256 failuresPerSecond);
}

/// @title SelfDefendingController
/// @notice Rate limiting, quota re-checks, replay protection, global
///      spending caps, emergency pause and a latching circuit breaker.
/// @dev Implements ARCHITECTURE.md §3.5, plus the small set of extra
///      functions the design needs to actually work (marked EXTRA below).
///
///      PAYMASTER INTEGRATION CONTRACT — Sergeant 2, read this:
///      The paymaster MUST call, per ARCHITECTURE.md §2.2:
///        1. FIRST check in validatePaymasterUserOp: `isHalted()` — if
///           true, reject the UserOp before any other check.
///        2. `recordAttempt(policyId, sender)` in `postOp` for every
///           INCLUDED UserOp — NOT on every validation: validation is
///           `view`-only and a failed validation rolls back all state
///           changes, so attempts/failures can never be recorded for
///           failed validations on-chain (GasPassPaymaster header
///           decision 6). The attempt ledger counts executed ops;
///           validation-failure floods are visible only off-chain
///           (bundler logs) — a monitoring gap, recorded, not hidden.
///        3. `recordFailure(policyId)` — called by the paymaster in
///           `postOp` for every INCLUDED UserOp whose target call
///           REVERTED (`PostOpMode.opReverted`; Phase 8.4 follow-up,
///           F-DEF-1). That is the on-chain failure feed:
///           `getFailureRate` now reflects real included-but-reverted
///           ops instead of reading 0 forever. It still cannot cover
///           FAILED VALIDATIONS (same reason as 2 — a failed validation
///           rolls back all state changes), so do not read
///           `getFailureRate` as a validation-failure signal; validation
///           floods remain visible only off-chain (bundler logs).
///        4. `recordSpend(policyId, sender, actualGasCost)` in `postOp`
///           for every executed UserOp (success or revert — Invariant
///           VIII). WITHOUT this call the spend-rate metric, the
///           failure-driven auto-trip and `totalSpent` in THIS contract
///           are blind (they read zero). The registry's own accounting
///           (`recordSpend` there) still holds, and `checkGlobalCaps`
///           reads the REGISTRY's PER-POLICY total for THIS defender's
///           bound policy (`getPolicySpent(policyId)`, Phase 8.5.9
///           M-A rewire — never the shared `getTotalSpent()`) — so the
///           global cap keeps working even if this call is missed — but
///           the rate-based defences do not. Do not skip it.
///        5. `markUsed(paymasterDataHash)` / `isReplayed(...)` IF the
///           paymaster uses signed `paymasterData`. If the design is
///           registry-only (no signed blobs), replay protection rests on
///           ERC-4337 nonces + per-validation registry re-checks, and
///           this marking is a no-op BY EXPLICIT DECISION
///           (ARCHITECTURE.md §3.5, §4 Invariant VI, §7 Q2 — the
///           signed-vs-registry-only question is still open; this
///           contract implements the marking so either answer works).
///           A blob must bind policy ID, sender, gas bound and expiry,
///           or marking is meaningless. The paymaster address must be
///           allowlisted via `setPaymasterCaller` (admin) to call it.
///
///      FAIL-CLOSED RULES
///      - Halted (paused OR breaker tripped) => every check returns false.
///      - Registry unset (address(0)) => every registry-backed check
///        returns false. There is no "assume OK" path.
///      - Unknown policy => false. Unknown paymaster caller => revert.
///      - Circuit breaker is LATCHING and MANUAL-RESET ONLY
///        (ARCHITECTURE.md §3.5): it never auto-resets on a timer, so an
///        attacker cannot wait it out. Reset is admin-only.
///      - `pauseAll` may be triggered by a guardian; `unpauseAll` and
///        breaker reset are ADMIN-ONLY, so the pause role cannot unpause
///        its own trip. Guardian and admin SHOULD be different parties
///        (ARCHITECTURE.md §7 Q7 — ops decision, enforced by roles here).
///
///      RATE / FAILURE WINDOWS
///      - Spend and failure rates use 1-minute buckets. `getSpendRate` /
///        `getFailureRate` cap the query window at 1 day to bound the
///        summation loop; longer windows revert.
///      - Attempt rate limiting uses the POLICY's own window
///        (`windowSeconds`); if the policy sets no window, attempts fall
///        back to a 1-day window.
///
///      THRESHOLDS: `spendRateThreshold`, `spendRateWindow`,
///      `maxAttemptsPerWindow` and `globalSpendCap` default to 0 =
///      DISABLED / UNLIMITED. They cannot be set from first principles —
///      ARCHITECTURE.md §7 Q5 says they need Phase 2 load-test data.
///      An admin must set them deliberately; until then the hard defences
///      are the registry's per-user quota, the per-policy sponsor budget,
///      and manual pause/trip. This is documented, not hidden.
contract SelfDefendingController is ISelfDefendingController, AccessControl, Pausable, ReentrancyGuard {
    // ---- Roles ----
    /// @notice Guardian: may pause everything and trip the circuit
    ///      breaker, but may NOT unpause or reset (admin-only).
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // ---- Errors ----
    error RegistryNotSet();
    error PolicyNotFound(bytes32 policyId);
    error NotPolicyPaymaster(address caller, bytes32 policyId);
    error NotAuthorizedPaymaster(address caller);
    error NotAdmin(address caller);
    error NotGuardianOrAdmin(address caller);
    /// @notice Phase 8.5.81 (S1): `setQuotaEngine` named a codeless
    ///         address. Mirrors the registry's setter: address(0)
    ///         unwires, a contract wires, an EOA reverts instead of
    ///         silently denying every validation via the fail-closed
    ///         `checkQuota` codeless branch.
    error QuotaEngineNotContract(address attempted);
    error CircuitBreakerAlreadyTripped();
    error CircuitBreakerNotTripped();
    error WindowTooLong(uint256 windowSeconds);
    error ZeroWindow();
    error ZeroRegistry();
    /// @notice Phase 8.5.9 (M-A rewire, Sergeant 2): the defender was
    ///      deployed with `policyId == bytes32(0)`. A zero policy ID
    ///      would read `getPolicySpent(0) == 0` forever, so the cap
    ///      would never bind — fail-OPEN. The ID is mandatory at
    ///      deploy time (previewed via `registry.previewNextPolicyId()`).
    error ZeroPolicyId();
    /// @notice Phase 8.5.10 (CH-42, Sergeant 1): a record* call named
    ///      a policy other than this defender's immutable bound id.
    ///      The defender serves exactly one policy; its spend/attempt/
    ///      failure ledgers are that policy's ledgers, so a write under
    ///      any other id is rejected outright (previously the gate
    ///      checked only "caller is the paymaster bound to the ARG
    ///      policy", letting a foreign paymaster inflate this
    ///      defender's spend rate and trip it via permissionless
    ///      `evaluateAndTrip`).
    error NotBoundPolicy(bytes32 policyId);
    /// @notice Phase 8.5.9 (CH-29, Sergeant 2): a defender parameter
    ///      was lowered from nonzero to 0 (disabled) while the bound
    ///      policy is ACTIVE or PAUSED. Pause → remove → reactivate
    ///      must not delete a bound over live funds (FG-7 analogue
    ///      for the defender's own params). Removal is allowed while
    ///      the policy is DRAFT, REVOKED, or not yet created.
    error CapRemovalWhilePolicyLive(bytes32 policyId);

    // ---- Events (every state change) ----
    event GlobalPaused(address indexed by);
    event GlobalUnpaused(address indexed by);
    event CircuitBreakerTripped(address indexed by, string reason);
    event CircuitBreakerReset(address indexed by);
    event AttemptRecorded(bytes32 indexed policyId, address indexed user, uint256 countInWindow);
    event FailureRecorded(bytes32 indexed policyId, uint256 failuresInWindow);
    event SpendRecorded(bytes32 indexed policyId, address indexed user, uint256 amount, uint256 totalSpent);
    event AuthorizedPaymasterCallerUpdated(address indexed paymaster, bool allowed);
    event GlobalSpendCapUpdated(uint256 oldCap, uint256 newCap);
    event SpendRateThresholdUpdated(uint256 oldThresholdWeiPerSecond, uint256 newThresholdWeiPerSecond);
    event SpendRateWindowUpdated(uint256 oldWindowSeconds, uint256 newWindowSeconds);
    event MaxAttemptsPerWindowUpdated(uint256 oldMax, uint256 newMax);
    /// @notice Phase 8.5.78 (Feature 1): the hierarchical quota engine
    ///         pointer changed (address(0) = engine not wired).
    event QuotaEngineUpdated(address indexed oldEngine, address indexed newEngine);
    // ---- Constants ----
    /// @notice Maximum query window for spend/failure rates (1 day).
    ///      Bounds the bucket-summation loop in the view functions.
    uint256 public constant MAX_RATE_WINDOW = 1 days;
    /// @notice Bucket width for spend/failure rates (1 minute).
    uint256 public constant RATE_BUCKET = 60;
    /// @notice Phase 8.5.78 (Feature 1): gas stipend for the quota
    ///         engine's validation-time `check` call (inside
    ///         `checkQuota`, itself called with the lib's 100k
    ///         `VALIDATION_DEFENDER_CALL_GAS` stipend). MEASURED
    ///         2026-12-11: a FULLY configured engine check costs
    ///         107,855 gas cold and does NOT fit this 60k stipend —
    ///         a fully configured engine denies every validation
    ///         (fail-closed). REALISTIC configurations (sponsor
    ///         budget + a window or two) cost ~46-59k and fit. The
    ///         stipend CANNOT be raised without raising the lib's
    ///         100k defender stipend, and raising the lib's postOp
    ///         stipend breaks the CH-48 burning-defender bound
    ///         (measured: postOp 730,821 > 650,000 with a 350k
    ///         recordSpend stipend) — so the stipends stay at their
    ///         8.5.76 values and the fully-configured extreme is a
    ///         documented limitation (QUOTA_ENGINE_SPEC.md §9/§10).
    ///         Exhaustion fails closed (`checkQuota` returns false)
    ///         — a slow/burning engine can only deny.
    uint256 internal constant QUOTA_ENGINE_CHECK_CALL_GAS = 60_000;

    // ---- State ----
    /// @notice The registry this controller reads. Constructor-fixed
    ///         (Phase 8.5.9, change 16: `setRegistry` DELETED) — a
    ///         redeployed registry means a new unit, never a re-point.
    IGasPassRegistry public immutable registry;

    /// @notice Phase 8.5.9 (M-A rewire, Sergeant 2): the ONE policy
    ///         this defender serves. Constructor-fixed, immutable.
    ///         `checkGlobalCaps` reads ONLY this policy's spend
    ///         (`registry.getPolicySpent(policyId)`); a compromised
    ///         paymaster fabricating `recordSpend` under another
    ///         policy can no longer halt this policy (CH-1/CH-20/
    ///         CH-32 cross-policy halt, closed). Phase 8.5.10
    ///         (CH-42): the same holds for the defender's OWN
    ///         spend-rate ledger — `recordSpend` / `recordAttempt` /
    ///         `recordFailure` now require the named policy to be
    ///         this immutable id, so a foreign paymaster cannot
    ///         inflate this defender's buckets and trip it. The ID is
    ///         previewed at deploy time via
    ///         `registry.previewNextPolicyId()` and asserted at
    ///         `createPolicy`.
    bytes32 public immutable policyId;

    /// @notice Spend cap for THIS defender's bound policy (wei).
    ///      0 = unlimited (disabled until an admin sets it). The name
    ///      is historic (Phase 8.5.9 M-A rewire): under B-1:1 one
    ///      defender serves one policy, so this is a per-policy cap
    ///      in effect; the funding gate (FG-5) derives its value
    ///      per policy (C_p).
    uint256 public globalSpendCap;

    /// @notice Spend-rate trip threshold (wei per second). 0 = disabled.
    uint256 public spendRateThreshold;
    /// @notice Window over which the spend rate is measured (seconds).
    uint256 public spendRateWindow;

    /// @notice Phase 8.5.78 (Feature 1): the hierarchical quota engine
    ///         this defender consults (validation) and feeds
    ///         (settlement). address(0) = not wired (the defender's
    ///         own checks are the only hierarchical layer, as before).
    ///         Admin-settable; the engine holds no funds and can only
    ///         DENY (check) or record (consume) — it can never admit
    ///         an op the defender's own checks reject.
    address public quotaEngine;

    /// @notice Phase 8.5.10 (CH-29, Sergeant 2): latched true the first
    ///      time ALL THREE funding-gate defender params (cap /
    ///      threshold / window) are nonzero AT ONCE, and NEVER reset.
    ///      It distinguishes the two zero-param states the shipped
    ///      semantics conflate:
    ///        - never-configured (false): zero params are the legitimate
    ///          DISABLED decision — the harness and the bootstrap flow
    ///          run with zero caps from birth and must keep working.
    ///          PARTIAL configuration is also unlatched: the
    ///          deployment procedure sets the window FIRST and derives
    ///          cap/threshold afterwards (and deploy-only mode sets
    ///          the window alone), so a single nonzero param must NOT
    ///          count as "configured" — only the fully-configured
    ///          state does.
    ///        - configured-then-removed (true + a param now 0): the
    ///          demonstrated Gate D hole — params zeroed in DRAFT
    ///          AFTER full configuration, then activation / legacy
    ///          funding / binding all succeed ungated.
    ///          `paramsRemovedAfterConfiguration()` reports it; the
    ///          registry, the paymaster and the funding library
    ///          enforce on it. Re-setting the params nonzero clears
    ///          the REPORT (the params are present again) but not the
    ///          latch — the fact of full configuration is permanent.
    bool public defenderParamsConfigured;

    /// @notice Max validation attempts per user per policy window.
    ///      0 = disabled (attempts are still counted, just not capped).
    uint256 public maxAttemptsPerWindow;

    /// @notice Latching circuit breaker. Once true, stays true until an
    ///      admin explicitly resets it. Never auto-resets.
    bool private _circuitBreakerTripped;
    string private _circuitBreakerReason;
    uint256 private _circuitBreakerTrippedAt;

    // Attempt accounting: policy => user => windowIndex => attempts.
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _attempts;
    // Spend buckets: minuteBucket => wei spent (all policies).
    mapping(uint256 => uint256) private _spendPerMinute;
    // Failure buckets: policy => minuteBucket => failures.
    mapping(bytes32 => mapping(uint256 => uint256)) private _failuresPerMinute;
    // Controller-side total spend (fed by recordSpend from paymaster
    // postOp; the REGISTRY's total is authoritative for the global cap).
    uint256 private _totalSpent;

    // Replay marking: paymasterData hash => consumed.
    mapping(bytes32 => bool) private _usedHashes;

    /// @notice Paymasters allowed to call `markUsed` (replay marking).
    /// @dev Gated by allowlist because `markUsed` carries no policy
    ///      context to check against the registry. Admin-managed.
    ///      Private mapping with an explicit getter (rather than a public
    ///      mapping) so access-control changes are only ever made in
    ///      `setPaymasterCaller`, which emits `AuthorizedPaymasterCallerUpdated`.
    mapping(address => bool) private _authorizedPaymasterCallers;

    /// @notice True if `paymaster` may call `markUsed`.
    function isPaymasterCaller(address paymaster) external view returns (bool) {
        return _authorizedPaymasterCallers[paymaster];
    }

    constructor(address registry_, bytes32 policyId_) {
        if (registry_ == address(0)) revert ZeroRegistry();
        if (policyId_ == bytes32(0)) revert ZeroPolicyId();
        registry = IGasPassRegistry(registry_);
        policyId = policyId_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        // NOTE: GUARDIAN_ROLE is intentionally NOT granted here. An admin
        // must grant it deliberately to a distinct guardian address.
    }

    // ============ Rate limiting ============

    /// @notice True if the user is within every applicable rate limit.
    /// @dev Checks, in order: not halted; registry set; policy exists;
    ///      per-user lifetime tx count < txCountCap; daily tx count <
    ///      dailyTxLimit; current-window tx count < maxTxPerWindow;
    ///      validation attempts in the current window <
    ///      maxAttemptsPerWindow (if configured). All counts come from
    ///      the REGISTRY's recorded spends (successful executions) plus
    ///      this controller's attempt ledger (validations, pass or fail).
    ///      Returns false (never reverts) on any missing input — the
    ///      paymaster treats false as "reject the UserOp".
    function checkRateLimit(bytes32 policyId_, address user) external view returns (bool allowed) {
        // Round 8 (S1, closes deferred S1-8584-5): this defender serves
        // exactly ONE policy (immutable `policyId`); a check naming any
        // other policy is a miswire and denies, exactly like the write
        // paths' `NotBoundPolicy` (CH-42). Before this guard a paymaster
        // wired to another policy's defender validated against that
        // defender's halt state / attempt ledger while postOp reporting
        // reverted. The parameter is renamed `policyId_` so it no
        // longer shadows the immutable.
        if (policyId_ != policyId) return false;
        if (isHalted()) return false;
        if (address(registry) == address(0)) return false;
        // Unknown policy: the registry returns zeroed policy fields, so
        // all caps read as unlimited — guard explicitly instead.
        if (registry.getPolicyPaymaster(policyId_) == address(0)) return false;
        return _checkRateLimit(policyId_, user);
    }

    /// @dev checkRateLimit body, kept separate so the view stays readable.
    ///      Reads the policy struct ONCE and checks every cap against it.
    function _checkRateLimit(bytes32 policyId, address user) private view returns (bool) {
        SponsorshipPolicy memory policy = registry.getPolicy(policyId);
        // Lifetime tx count cap (0 = unlimited).
        if (policy.txCountCap != 0 && registry.getUserTxCount(policyId, user) >= policy.txCountCap) return false;
        // Daily tx count cap (0 = unlimited).
        if (policy.dailyTxLimit != 0 && registry.getDailyTxCount(policyId, user) >= policy.dailyTxLimit) {
            return false;
        }
        // Per-window tx count cap (0 = unlimited).
        if (
            policy.maxTxPerWindow != 0 && registry.getWindowTxCount(policyId, user) >= policy.maxTxPerWindow
        ) return false;
        // Validation-attempt cap in the current window (0 = disabled).
        // Phase 8.3 (R5): the attempt bucket is indexed by the STORED
        // epoch (registry `currentDay` when the policy has no window,
        // the policy's stored window epoch otherwise) — never by
        // `block.timestamp / windowSeconds` — so this validation-path
        // read executes no TIMESTAMP. The bucket advances only via
        // the registry's `rollover()` / `rolloverWindow()`, and
        // `recordAttempt` writes into the same stored bucket, so
        // validation and recording agree by construction. Staleness
        // is fail-closed (attempts accumulate in the old bucket; ops
        // are eventually rejected, never over-admitted).
        if (maxAttemptsPerWindow != 0) {
            uint256 windowIndex = _storedWindowIndex(policyId, policy.windowSeconds);
            if (_attempts[policyId][user][windowIndex] >= maxAttemptsPerWindow) return false;
        }
        return true;
    }

    /// @notice Stored-epoch index for the attempt ledger (Phase 8.3,
    ///         R5): the policy's stored window epoch when it has a
    ///         window, the stored day epoch otherwise (a policy with no
    ///         window uses 1-day attempt buckets). Single source of
    ///         truth for `_checkRateLimit` and `recordAttempt` so the
    ///         two can never disagree about which bucket an attempt
    ///         belongs to.
    function _storedWindowIndex(bytes32 policyId, uint256 windowSeconds)
        private
        view
        returns (uint256)
    {
        if (windowSeconds == 0) return registry.currentDay();
        return registry.currentWindowEpoch(policyId);
    }

    /// @notice Record a validation attempt (pass or fail) for rate-limit
    ///      accounting. Called by the paymaster in `postOp` for every
    ///      INCLUDED UserOp — NOT on every validation: validation is
    ///      `view`-only, so a failed validation rolls back all of its
    ///      state changes (EntryPoint wraps each op in try/catch) and
    ///      can never be recorded on-chain (see GasPassPaymaster
    ///      header decision 6). The attempt ledger therefore counts
    ///      executed UserOps; validation-failure floods are visible
    ///      only off-chain (bundler logs).
    /// @dev Only the paymaster bound to the policy (or an admin, for ops
    ///      / testing) may call this. Anyone else calling it could inflate
    ///      a victim's attempt count and throttle them — hence the gate.
    ///      Attempts are bucketed by the policy's window; a policy with no
    ///      window uses 1-day buckets.
    function recordAttempt(bytes32 policyId, address user) external nonReentrant {
        _requirePolicyPaymasterOrAdmin(policyId);
        // Phase 8.3 (R5): write into the STORED epoch bucket — the same
        // index `_checkRateLimit` reads — never the live wall-clock
        // bucket. TIMESTAMP is allowed in this execution-phase
        // function, but the index must agree with validation.
        // Phase 8.5.81 (S1): single-slot windowSeconds read — the
        // full getPolicy copy pushed this call over its 47k postOp
        // stipend (measured 46,384 gas and OOG at the tail).
        uint256 windowIndex = _storedWindowIndex(policyId, registry.getPolicyWindowSeconds(policyId));
        _attempts[policyId][user][windowIndex] += 1;
        emit AttemptRecorded(policyId, user, _attempts[policyId][user][windowIndex]);
    }

    /// @notice Record a validation FAILURE for a policy (EXTRA — not in
    ///         the doc's interface; needed to make `getFailureRate` real).
    /// @dev Same caller gate as `recordAttempt`. Phase 8.4 follow-up
    ///      (F-DEF-1): the paymaster calls this from `postOp` for every
    ///      INCLUDED op whose target call reverted
    ///      (`PostOpMode.opReverted`) — the on-chain failure feed for
    ///      included-but-reverted ops. A failed VALIDATION still cannot
    ///      be recorded on-chain (see `recordAttempt` above and
    ///      GasPassPaymaster header decision 6), so `getFailureRate`
    ///      is a reverted-execution rate, not a validation-failure
    ///      rate; do not wire an auto-trip to it as the latter. An
    ///      admin may still record failures manually (ops/testing).
    function recordFailure(bytes32 policyId) external nonReentrant {
        _requirePolicyPaymasterOrAdmin(policyId);
        uint256 bucket = block.timestamp / RATE_BUCKET;
        _failuresPerMinute[policyId][bucket] += 1;
        emit FailureRecorded(policyId, _failuresPerMinute[policyId][bucket]);
    }

    // ============ Quota enforcement (defence in depth) ============

    /// @notice Second, independent check of the registry's quota numbers.
    /// @dev Re-reads `getRemainingQuota` live and compares against the
    ///      worst-case cost (limit-based: totalGasLimit x maxFeePerGas,
    ///      as computed by the paymaster). If the registry and this
    ///      controller disagree — or anything is halted/unset — deny.
    ///      This does not hold its own quota ledger; the registry is the
    ///      source of truth. Its value is catching a paymaster that
    ///      skipped the registry check or read stale data.
    ///      Phase 8.4 follow-up (F-8.4-1): the check ALSO counts the
    ///      checkpointed quota of the stream linked to (policy, user) —
    ///      the SAME combined view (`base + stream`, saturating) the
    ///      paymaster's own `_availableQuota` uses. Before this fix the
    ///      defender re-checked ONLY the base remaining quota, so a
    ///      stream-load-bearing op (base < worst-case, stream covering
    ///      the gap) failed validation with `DefenderQuotaCheckFailed`
    ///      even though the paymaster's own quota check passed. The
    ///      stream is resolved through the policy's paymaster
    ///      (`streamOf` + `streamController`), never a second copy of
    ///      the wiring, so the two views agree by construction — and
    ///      because the paymaster's own check is strictly at least as
    ///      tight (it also deducts committed reservations, which the
    ///      defender cannot see), this re-check can only deny an op
    ///      the paymaster would also deny, never admit one it rejects.
    ///      TIMESTAMP-free: `accruedQuota` reads stored checkpoint
    ///      state only (Phase 8.4 checkpoint accrual), and the link /
    ///      controller reads are plain storage.
    function checkQuota(bytes32 policyId_, address user, uint256 worstCaseCost)
        external
        view
        returns (bool allowed)
    {
        // Round 8 (S1, S1-8584-5): foreign-policy guard — see
        // `checkRateLimit`. Runs before the quota-engine consult so a
        // miswired paymaster cannot borrow another policy's engine
        // verdict either.
        if (policyId_ != policyId) return false;
        if (isHalted()) return false;
        if (address(registry) == address(0)) return false;
        address paymaster = registry.getPolicyPaymaster(policyId_);
        if (paymaster == address(0)) return false;
        // Phase 8.5.78 (Feature 1): hierarchical quota engine (fail-
        // closed). Runs FIRST, before the base/stream reads below, so
        // a frozen sponsor / exhausted sponsor budget / blown window
        // denies even when the per-user quota is unlimited (the old
        // `base == type(uint256).max` early-return below must not skip
        // it). A codeless engine, a reverted read, or a stipend
        // exhaustion denies — the engine can only deny, never admit.
        if (quotaEngine != address(0)) {
            if (quotaEngine.code.length == 0) return false;
            try IQuotaEngineMinimal(quotaEngine).check{gas: QUOTA_ENGINE_CHECK_CALL_GAS}(
                policyId_, user, worstCaseCost
            ) returns (bool ok, bytes32) {
                if (!ok) return false;
            } catch {
                return false;
            }
        }
        uint256 base = registry.getRemainingQuota(policyId_, user);
        if (base == type(uint256).max) return true;
        uint256 streamAvailable = _streamAvailableFor(paymaster, policyId_, user);
        // Phase 8.5.81 (S1): genuinely saturating — the checked add
        // panicked on overflow (base near uint256.max + any stream
        // quota) before the saturation test could run, reverting
        // validation instead of admitting against effectively
        // unlimited quota.
        unchecked {
            uint256 total = base + streamAvailable;
            if (total < base) return true; // overflow: effectively unlimited
            return total >= worstCaseCost;
        }
    }

    /// @notice Checkpointed stream quota linked to (policy, user), or 0.
    /// @dev Fail-closed on the stream component only: any unreadable
    ///      link, controller, or quota read contributes 0; the base
    ///      quota still applies, so a broken stream read can only deny,
    ///      never admit. A cancelled stream contributes 0
    ///      (`accruedQuota` reads 0 for it), matching the paymaster.
    function _streamAvailableFor(address paymaster, bytes32 policyId, address user)
        private
        view
        returns (uint256)
    {
        if (paymaster.code.length == 0) return 0;
        bytes32 streamId;
        try IPaymasterStreamLink(paymaster).streamOf(policyId, user) returns (bytes32 sid) {
            streamId = sid;
        } catch {
            return 0;
        }
        if (streamId == bytes32(0)) return 0;
        address controller;
        try IPaymasterStreamLink(paymaster).streamController() returns (address c) {
            controller = c;
        } catch {
            return 0;
        }
        if (controller == address(0) || controller.code.length == 0) return 0;
        // Bug hunt 2026-12-12 (B1): paused stream contributes 0,
        // matching the paymaster. An unreadable inactive read
        // (legacy mock controller) falls through to accruedQuota,
        // as before; the honest controller always answers.
        try IStreamAccruedQuota(controller).isStreamInactive(streamId) returns (bool inactive) {
            if (inactive) return 0;
        } catch {}
        try IStreamAccruedQuota(controller).accruedQuota(streamId) returns (uint256 available) {
            return available;
        } catch {
            return 0;
        }
    }

    // ============ Replay protection ============

    /// @notice True if this `paymasterData` hash (or its signature) has
    ///      already been consumed.
    function isReplayed(bytes32 paymasterDataHash) external view returns (bool) {
        return _usedHashes[paymasterDataHash];
    }

    /// @notice Mark a `paymasterData` blob as consumed. A second
    ///      validation attempt with the same blob is rejected.
    /// @dev Only allowlisted paymasters (set by admin via
    ///      `setPaymasterCaller`) or an admin may call this — the hash
    ///      alone carries no policy context to gate on. The paymaster
    ///      MUST bind the blob to policy ID, sender, gas bound and expiry
    ///      before hashing, or marking is meaningless (a blob valid for
    ///      user A must not validate for user B — Invariant VI).
    ///      If the design uses no signed `paymasterData` (registry-only),
    ///      this is a no-op by explicit decision (see contract header).
    function markUsed(bytes32 paymasterDataHash) external nonReentrant {
        if (!_authorizedPaymasterCallers[msg.sender] && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotAuthorizedPaymaster(msg.sender);
        }
        _usedHashes[paymasterDataHash] = true;
    }

    // ============ Global caps ============

    /// @notice True if the system-wide spend cap covers this worst-case
    ///      cost and the system is not halted.
    /// @dev Phase 8.5.9 (M-A rewire, Sergeant 2): reads the REGISTRY's
    ///      PER-POLICY total for THIS defender's bound policy
    ///      (`getPolicySpent(policyId)`), NOT the shared
    ///      `getTotalSpent()` (CH-1 read side, CLOSED). A compromised
    ///      paymaster fabricating `recordSpend` under another policy
    ///      inflates only that policy's total, so this check is
    ///      unaffected (CH-32 cross-policy halt, CLOSED — see
    ///      Phase859Sergeant2). The total is the paymaster's mandatory
    ///      `recordSpend` accounting, NOT this controller's own ledger —
    ///      so the cap keeps working even if the paymaster forgets the
    ///      controller's `recordSpend` call.
    ///      `globalSpendCap == 0` means unlimited (disabled until set).
    ///      NOTE: `globalSpendCap` is now a PER-POLICY cap in effect
    ///      (one defender per policy under B-1:1); the name is kept
    ///      for ABI compatibility, and the funding gate (FG-5) derives
    ///      its value per policy (C_p).
    function checkGlobalCaps(uint256 worstCaseCost) external view returns (bool allowed) {
        if (isHalted()) return false;
        if (address(registry) == address(0)) return false;
        if (globalSpendCap == 0) return true;
        // Phase 8.5.81 (S1): overflow-safe comparison (a pathological
        // worstCaseCost must read as cap-exceeded, never panic).
        uint256 spent = registry.getPolicySpent(policyId);
        return spent <= globalSpendCap && worstCaseCost <= globalSpendCap - spent;
    }

    /// @notice Record a charged spend (EXTRA — not in the doc's
    ///      interface; feeds `getSpendRate`, the auto-trip check, and
    ///      this controller's own total). Called by the paymaster in
    ///      `postOp` for every executed UserOp, success or revert.
    ///      Same caller gate as `recordAttempt`.
    function recordSpend(bytes32 policyId, address user, uint256 amount) external nonReentrant {
        _requirePolicyPaymasterOrAdmin(policyId);
        _totalSpent += amount;
        _spendPerMinute[block.timestamp / RATE_BUCKET] += amount;
        emit SpendRecorded(policyId, user, amount, _totalSpent);
        // NOTE (Phase 8.5.78, Feature 1): this function does NOT forward
        // settled spend to the quota engine. The engine's `consume`
        // costs 64.5k gas sponsor-only steady-state (243k fully-
        // configured first-write) and cannot fit inside the lib's 60k
        // `POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS` stipend for this
        // call — the forward OOG'd on every postOp when it lived here.
        // The settlement feed lives in the REGISTRY's `recordSpend`
        // instead (lib stipend 250k), which the lib calls before this
        // function; see QUOTA_ENGINE_SPEC.md §8. The engine's consumer
        // is therefore the REGISTRY, not the defender.
    }

    // ============ Emergency pause / circuit breaker ============

    /// @notice Halt ALL sponsorship immediately. Guardian or admin.
    /// @dev OpenZeppelin Pausable: reverts if already paused.
    function pauseAll() external {
        if (!hasRole(GUARDIAN_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotGuardianOrAdmin(msg.sender);
        }
        _pause();
        emit GlobalPaused(msg.sender);
    }

    /// @notice Resume sponsorship after a pause. ADMIN-ONLY (a guardian
    ///      cannot unpause its own trip).
    function unpauseAll() external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        _unpause();
        emit GlobalUnpaused(msg.sender);
    }

    /// @notice Trip the latching circuit breaker with a reason. Guardian
    ///      or admin. Latching: reverts if already tripped — use
    ///      `resetCircuitBreaker` (admin-only) after review.
    /// @dev Trip conditions per ARCHITECTURE.md §3.5: spend-rate anomaly,
    ///      repeated validation failures, paymaster balance below a floor,
    ///      or manual trigger. The on-chain auto-trip
    ///      (`evaluateAndTrip`) covers the spend-rate condition; the
    ///      others are manual via this function.
    function tripCircuitBreaker(string calldata reason) external {
        if (!hasRole(GUARDIAN_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotGuardianOrAdmin(msg.sender);
        }
        if (_circuitBreakerTripped) revert CircuitBreakerAlreadyTripped();
        _trip(msg.sender, reason);
    }

    /// @notice Reset the circuit breaker after review. ADMIN-ONLY.
    ///      Does NOT unpause: if the system was also paused, `unpauseAll`
    ///      is a separate, deliberate step.
    function resetCircuitBreaker() external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        if (!_circuitBreakerTripped) revert CircuitBreakerNotTripped();
        _circuitBreakerTripped = false;
        _circuitBreakerReason = "";
        _circuitBreakerTrippedAt = 0;
        emit CircuitBreakerReset(msg.sender);
    }

    /// @notice True if the circuit breaker is currently tripped.
    function isCircuitBreakerTripped() external view returns (bool) {
        return _circuitBreakerTripped;
    }

    /// @notice True if the global pause is active (OpenZeppelin Pausable).
    /// @dev The interface names this `isPaused()` (ARCHITECTURE.md
    ///      §3.6); OpenZeppelin exposes it as `paused()`. This is the
    ///      same flag — the paymaster's step-1 check uses `isHalted()`,
    ///      which covers both pause and breaker.
    function isPaused() external view returns (bool) {
        return paused();
    }

    /// @notice True if ALL sponsorship must stop: global pause OR
    ///      circuit breaker tripped. This is the paymaster's FIRST
    ///      validation check (ARCHITECTURE.md §2.2 step 1).
    function isHalted() public view returns (bool) {
        return paused() || _circuitBreakerTripped;
    }

    /// @notice Permissionless auto-trip: if the spend rate over
    ///      `spendRateWindow` exceeds `spendRateThreshold`, trip the
    ///      breaker. Anyone may call it — tripping is fail-closed and
    ///      safe; only the reset is privileged. Returns true if it
    ///      tripped the breaker on this call.
    /// @dev No-op (returns false) when the threshold is 0 (disabled) or
    ///      the breaker is already tripped.
    function evaluateAndTrip() external returns (bool tripped) {
        if (_circuitBreakerTripped) return false;
        if (spendRateThreshold == 0 || spendRateWindow == 0) return false;
        if (getSpendRate(spendRateWindow) > spendRateThreshold) {
            _trip(msg.sender, "spend-rate threshold exceeded");
            return true;
        }
        return false;
    }

    // ============ Monitoring hooks ============

    /// @notice Spend rate (wei per second) over the trailing window.
    /// @dev Sums 1-minute buckets; `windowSeconds` must be > 0 and
    ///      <= 1 day (bounds the loop). Rounding is DOWN — the sponsor is
    ///      never charged for a rounding-up, and the rate is never
    ///      overstated for tripping purposes... (note: rounding down
    ///      slightly UNDERSTATES the rate; the threshold comparison in
    ///      `evaluateAndTrip` therefore trips marginally late, never
    ///      early — the conservative direction for availability, and the
    ///      hard caps still bind regardless).
    ///      FLOOR: buckets before genesis do not exist. When
    ///      `currentBucket < buckets - 1` (small `block.timestamp`, e.g.
    ///      a fresh chain or a test warp), the loop stops at bucket 0
    ///      instead of underflowing (`currentBucket - i` panicked with
    ///      0x11 before this fix). Missing buckets contribute 0.
    function getSpendRate(uint256 windowSeconds) public view returns (uint256 spentPerSecond) {
        if (windowSeconds == 0) revert ZeroWindow();
        if (windowSeconds > MAX_RATE_WINDOW) revert WindowTooLong(windowSeconds);
        uint256 buckets = windowSeconds / RATE_BUCKET + 1;
        uint256 currentBucket = block.timestamp / RATE_BUCKET;
        uint256 total = 0;
        for (uint256 i = 0; i < buckets; i++) {
            // Buckets below 0 do not exist: stop instead of underflowing.
            if (i > currentBucket) break;
            total = _addCapped(total, _spendPerMinute[currentBucket - i]);
        }
        return total / windowSeconds;
    }

    /// @notice Validation-failure rate (failures per second) for one
    ///      policy over the trailing window. Same bucketing and bounds
    ///      as `getSpendRate` (including the bucket-0 floor: at small
    ///      `block.timestamp` the loop stops instead of underflowing).
    function getFailureRate(bytes32 policyId, uint256 windowSeconds)
        public
        view
        returns (uint256 failuresPerSecond)
    {
        if (windowSeconds == 0) revert ZeroWindow();
        if (windowSeconds > MAX_RATE_WINDOW) revert WindowTooLong(windowSeconds);
        uint256 buckets = windowSeconds / RATE_BUCKET + 1;
        uint256 currentBucket = block.timestamp / RATE_BUCKET;
        uint256 total = 0;
        for (uint256 i = 0; i < buckets; i++) {
            // Buckets below 0 do not exist: stop instead of underflowing.
            if (i > currentBucket) break;
            total = _addCapped(total, _failuresPerMinute[policyId][currentBucket - i]);
        }
        return total / windowSeconds;
    }

    // ============ Admin configuration ============

    /// @notice Allowlist a paymaster to call `markUsed` (replay marking).
    function setPaymasterCaller(address paymaster, bool allowed) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        _authorizedPaymasterCallers[paymaster] = allowed;
        emit AuthorizedPaymasterCallerUpdated(paymaster, allowed);
    }

    /// @notice Phase 8.5.78 (Feature 1): wire (or unwire, with
    ///         address(0)) the hierarchical quota engine. ADMIN-ONLY.
    ///         Unwiring disables hierarchical enforcement (the
    ///         defender's own checks keep working); wiring an engine
    ///         that later becomes codeless fails CLOSED in `checkQuota`
    ///         (every op denied) rather than failing open.
    function setQuotaEngine(address engine) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        if (engine != address(0) && engine.code.length == 0) revert QuotaEngineNotContract(engine);
        address oldEngine = quotaEngine;
        quotaEngine = engine;
        emit QuotaEngineUpdated(oldEngine, engine);
    }

    /// @notice Set the system-wide spend cap (wei). 0 = unlimited.
    /// @dev Phase 8.5.9 (CH-29, Sergeant 2): lowering a NONZERO cap
    ///      to 0 while the bound policy is ACTIVE or PAUSED reverts
    ///      (`CapRemovalWhilePolicyLive`) — the FG-7 analogue for the
    ///      defender's own params. See `_requireCapRemovalAllowed`.
    function setGlobalSpendCap(uint256 newCap) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        uint256 oldCap = globalSpendCap;
        _requireCapRemovalAllowed(oldCap, newCap);
        globalSpendCap = newCap;
        if (globalSpendCap != 0 && spendRateThreshold != 0 && spendRateWindow != 0) {
            defenderParamsConfigured = true;
        }
        emit GlobalSpendCapUpdated(oldCap, newCap);
    }

    /// @notice Set the spend-rate trip threshold (wei/second). 0 = off.
    /// @dev Phase 8.5.9 (CH-29): same nonzero→0 guard as
    ///      `setGlobalSpendCap` (see `_requireCapRemovalAllowed`).
    function setSpendRateThreshold(uint256 newThreshold) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        uint256 oldThreshold = spendRateThreshold;
        _requireCapRemovalAllowed(oldThreshold, newThreshold);
        spendRateThreshold = newThreshold;
        if (globalSpendCap != 0 && spendRateThreshold != 0 && spendRateWindow != 0) {
            defenderParamsConfigured = true;
        }
        emit SpendRateThresholdUpdated(oldThreshold, newThreshold);
    }

    /// @notice Set the window the spend rate is measured over (seconds).
    /// @dev Phase 8.5.9 (CH-29): same nonzero→0 guard as
    ///      `setGlobalSpendCap` (see `_requireCapRemovalAllowed`).
    function setSpendRateWindow(uint256 newWindow) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        uint256 oldWindow = spendRateWindow;
        _requireCapRemovalAllowed(oldWindow, newWindow);
        spendRateWindow = newWindow;
        if (globalSpendCap != 0 && spendRateThreshold != 0 && spendRateWindow != 0) {
            defenderParamsConfigured = true;
        }
        emit SpendRateWindowUpdated(oldWindow, newWindow);
    }

    /// @notice Set the max validation attempts per user per policy window.
    ///      0 = disabled (attempts still counted, never capped).
    /// @dev Phase 8.5.9 (CH-29): same nonzero→0 guard as
    ///      `setGlobalSpendCap` (see `_requireCapRemovalAllowed`).
    function setMaxAttemptsPerWindow(uint256 newMax) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAdmin(msg.sender);
        uint256 oldMax = maxAttemptsPerWindow;
        _requireCapRemovalAllowed(oldMax, newMax);
        maxAttemptsPerWindow = newMax;
        emit MaxAttemptsPerWindowUpdated(oldMax, newMax);
    }

    /// @notice Phase 8.5.10 (CH-29, Sergeant 2): true iff the defender
    ///      params were FULLY configured at least once (all three
    ///      nonzero at once — see `defenderParamsConfigured`) AND at
    ///      least one of the three funding-gate params (cap /
    ///      threshold / window) is now 0. That is the
    ///      configured-then-removed state Gate D proved lets
    ///      DRAFT-zeroed params through activation, legacy funding
    ///      and binding ungated. False in the never-configured state
    ///      (zero params are the legitimate DISABLED decision), false
    ///      in a PARTIALLY-configured state (window set first, cap /
    ///      threshold derived afterwards — the deployment procedure's
    ///      staged flow), and false again once all three params are
    ///      nonzero (re-setting
    ///      recovers the unit). Read by the registry (`activatePolicy`),
    ///      the paymaster (`setPolicyAllowed`) and the funding library
    ///      (`depositToEntryPoint` / `rebaselinePrechecks`); a missing
    ///      or unreadable function is treated as "not removed" by the
    ///      callers' try/catch (a pre-8.5.10 defender has no latch).
    function paramsRemovedAfterConfiguration() external view returns (bool) {
        return defenderParamsConfigured
            && (globalSpendCap == 0 || spendRateThreshold == 0 || spendRateWindow == 0);
    }

    // ============ Extra reads ============

    function getTotalSpent() external view returns (uint256) {
        return _totalSpent;
    }

    /// @notice Attempts recorded for (policy, user) in the CURRENT
    ///         bucket. Phase 8.3 (R5): the CURRENT bucket is the STORED
    ///         epoch (same index `recordAttempt` writes and
    ///         `_checkRateLimit` reads) — not the wall-clock bucket.
    function getAttempts(bytes32 policyId, address user) external view returns (uint256) {
        return _attempts[policyId][user][
            _storedWindowIndex(policyId, registry.getPolicyWindowSeconds(policyId))
        ];
    }

    function getCircuitBreakerReason() external view returns (string memory) {
        return _circuitBreakerReason;
    }

    function getCircuitBreakerTrippedAt() external view returns (uint256) {
        return _circuitBreakerTrippedAt;
    }

    // ============ Internal helpers ============

    /// @notice Saturating add (Phase 8.5.81, S1): rate sums must
    ///         never panic `evaluateAndTrip` — a saturated rate trips
    ///         the breaker, which is the fail-closed direction.
    function _addCapped(uint256 a, uint256 b) private pure returns (uint256) {
        unchecked {
            uint256 c = a + b;
            return c < a ? type(uint256).max : c;
        }
    }

    function _trip(address by, string memory reason) private {
        _circuitBreakerTripped = true;
        _circuitBreakerReason = reason;
        _circuitBreakerTrippedAt = block.timestamp;
        emit CircuitBreakerTripped(by, reason);
    }

    /// @dev Phase 8.5.9 (CH-29): guard for the four parameter setters.
    ///      Removing a bound (nonzero → 0) is allowed only while the
    ///      bound policy can never sponsor: DRAFT (never sponsored),
    ///      REVOKED (terminal), or not yet created (pre-creation
    ///      configuration — the funding gate enforces nonzero values
    ///      at funding time, FG-5). While the policy is ACTIVE or
    ///      PAUSED the removal reverts: pause → remove → reactivate
    ///      must not delete a bound over live funds. The defender
    ///      cannot read the paymaster's EntryPoint deposit (it holds
    ///      no EntryPoint address), so liveness is keyed on policy
    ///      status, not on the deposit — stricter than FG-7 in one
    ///      respect: a drained-but-live policy's bound still cannot
    ///      be removed without revoking the policy. Tightening
    ///      (nonzero → nonzero, or 0 → nonzero) is always allowed.
    ///      Phase 8.5.10 (CH-29 residual, ACCEPTED by design — see
    ///      the 8.5.10 fix report and ledger): nonzero → 1-wei
    ///      tightening while live is NOT gated. It halts the policy
    ///      immediately (availability effect only, admin-only), the
    ///      same acceptance class as CH-30/CH-33. Gating every
    ///      reduction would block legitimate cap tuning with no
    ///      principled threshold; the zero-removal guard above
    ///      already covers the unlimited case. Pinned by
    ///      `test_8510_CH29_tighteningWhileLiveAccepted`.
    function _requireCapRemovalAllowed(uint256 oldValue, uint256 newValue) private view {
        if (oldValue == 0 || newValue != 0) return;
        if (!registry.policyExists(policyId)) return;
        SponsorshipPolicy memory policy = registry.getPolicy(policyId);
        if (policy.status == PolicyStatus.ACTIVE || policy.status == PolicyStatus.PAUSED) {
            revert CapRemovalWhilePolicyLive(policyId);
        }
    }

    /// @dev Gate for recordAttempt / recordFailure / recordSpend: the
    ///      caller must be the paymaster bound to the policy, or an admin.
    ///      A nonexistent policy has paymaster address(0), so the check
    ///      fails closed for unknown policies.
    ///      Phase 8.5.10 (CH-42, Sergeant 1): the named policy MUST be
    ///      this defender's immutable bound id. The old gate checked
    ///      only "caller is the paymaster bound to the ARG policy", so
    ///      a compromised paymaster Q could write into defender P under
    ///      Q's own id and trip P via permissionless `evaluateAndTrip`
    ///      (Gate D, TESTED). The defender serves exactly one policy;
    ///      its spend/attempt/failure ledgers are that policy's ledgers.
    ///      An admin is bound by the same rule — there is no legitimate
    ///      reason to record another policy's spend here.
    function _requirePolicyPaymasterOrAdmin(bytes32 policyId_) private view {
        if (policyId_ != policyId) revert NotBoundPolicy(policyId_);
        if (address(registry) == address(0)) revert RegistryNotSet();
        address paymaster = registry.getPolicyPaymaster(policyId_);
        if (paymaster == address(0)) revert PolicyNotFound(policyId_);
        if (msg.sender != paymaster && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotPolicyPaymaster(msg.sender, policyId_);
        }
    }

    // Policy-field readers (single source: the registry's stored policy).
    // NOTE (Phase 8.3, R5): the attempt-bucket index helper
    // `_storedWindowIndex` reads the policy struct directly; the old
    // `_policyWindowSeconds` helper was removed with it — wall-clock
    // window arithmetic no longer exists anywhere on the validation
    // path of this contract.
}
