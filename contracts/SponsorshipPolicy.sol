// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SponsorshipPolicy
/// @notice Policy definition and helpers for GasPass (Phase 3, Sergeant 1).
/// @dev Implements ARCHITECTURE.md §3.4 (the policy struct) and the
///      lifecycle rules of §3.1 (DRAFT → ACTIVE ⇄ PAUSED → REVOKED, with
///      EXPIRED derived from block.timestamp, never stored).
///
///      DESIGN CHOICES / DEVIATIONS from ARCHITECTURE.md §3.4 — read first:
///      1. The doc's struct lists `bool active; bool paused;` alongside a
///         DRAFT → ACTIVE ⇄ PAUSED → REVOKED lifecycle (§3.1). Two bools
///         admit invalid states (active && paused, or neither after
///         activation). This file uses a single `PolicyStatus status`
///         enum instead. It is the literal representation of the §3.1
///         state machine; `isPolicyActive()` in the registry is the
///         authoritative "does this policy sponsor right now?" check.
///      2. Zero-value semantics (the doc defines this only for the
///         per-component gas caps, where 0 = "use maxGasPerTx"). The
///         convention adopted here, documented on every field below:
///         for SPENDING and COUNT caps, 0 = UNLIMITED; for `expiry`,
///         0 = NO EXPIRY; for per-component gas caps, 0 = use
///         `maxGasPerTx`. `maxGasPerTx` itself must be > 0 — a policy
///         with no gas bound is meaningless on Pharos, where the sponsor
///         is charged by gas_limit at inclusion (ARCHITECTURE.md §0).
///      3. All amounts are wei (PHRS, 18 decimals); all gas is in gas
///         units; all time bounds are `block.timestamp` seconds.
///         (ARCHITECTURE.md §3.4, §3.1: expiry is a wall-clock bound.
///         A5 in §6.2 — `block.timestamp` behaving as on standard EVM
///         chains — is still an unverified assumption for Pharos.)
///      4. `allowedTargets` and `allowedSelectors` are INDEPENDENT lists:
///         a call is allowed only if its target is in `allowedTargets`
///         AND its selector is in `allowedSelectors`. An empty list
///         means "nothing allowed" (deny-by-default), never "everything
///         allowed" (ARCHITECTURE.md §3.4).
///
///      No deployment, no private keys, no secrets in this file. The
///      struct is pure data; it executes nothing.

/// @notice Lifecycle states of a sponsorship policy (ARCHITECTURE.md §3.1).
/// @dev EXPIRED is NOT a stored state: a policy whose `expiry` has passed
///      is inactive by derivation (`SponsorshipPolicyLib.isExpired`).
///      REVOKED is terminal — a revoked policy can never be re-activated.
enum PolicyStatus {
    DRAFT, // created, sponsors nothing yet
    ACTIVE, // sponsors transactions (unless expired)
    PAUSED, // temporarily sponsors nothing; may be re-activated
    REVOKED // terminal; sponsors nothing, forever
}

/// @notice A sponsor's complete statement of what they will pay for.
/// @dev Stored in GasPassRegistry; enforced by the paymaster. Field order
///      and meaning follow ARCHITECTURE.md §3.4, except `status` replaces
///      the doc's `active`/`paused` bools (see file header, choice 1).
struct SponsorshipPolicy {
    bytes32 policyId; // assigned by the registry at creation; input must be 0
    address sponsor; // who funds and administers the policy
    address paymaster; // the ONE paymaster contract bound to this policy
    uint256 entitlementTokenId; // GasPassNFT token ID required (0 = none)
    // Per-policy entitlement-token contract (Phase 8.5.8, N5). When
    // nonzero it is the ONLY token contract this policy's entitlement
    // check reads; the registry-global `entitlementToken` is then a
    // fallback for legacy policies whose field is still address(0).
    // A nonzero value here makes the policy immune to the global
    // `setEntitlementToken` swap (CH-34/N5). Changing it is loosening
    // (see isLoosening) and requires PAUSED first when funded.
    // address(0) = no per-policy pointer (use the registry-global token).
    address entitlementToken;
    // --- Gas bounds (Pharos charge-by-limit semantics, ARCHITECTURE.md §2.3) ---
    uint256 maxGasPerTx; // HARD bound: callGasLimit + verificationGasLimit
        // + preVerificationGas must be <= this. MUST be > 0.
    uint256 maxCallGasLimit; // per-component cap (0 = use maxGasPerTx)
    uint256 maxVerificationGasLimit; // per-component cap (0 = use maxGasPerTx)
    uint256 maxPreVerificationGas; // per-component cap (0 = use maxGasPerTx)
    // --- Spending bounds (wei; 0 = unlimited) ---
    uint256 maxSpendPerTx; // max PHRS (wei) the sponsor pays per tx
    uint256 perUserCap; // max total PHRS (wei) a single user may consume
    uint256 sponsorBudget; // global PHRS (wei) budget for the whole policy
    // --- Time-window / rate bounds (counts; 0 = unlimited) ---
    uint256 txCountCap; // max transactions per user under this policy, ever
    uint256 dailyTxLimit; // max transactions per user per day
    uint256 dailySpendLimit; // max PHRS (wei) per user per day
    uint256 windowSeconds; // window for the time-window limit (0 = none)
    uint256 maxTxPerWindow; // max transactions per user per window
    // --- Target restrictions (deny-by-default; empty = nothing allowed) ---
    address[] allowedTargets; // contracts the sponsored call may target
    bytes4[] allowedSelectors; // function selectors allowed on those targets
    // --- Lifecycle ---
    uint256 expiry; // block.timestamp after which the policy is dead (0 = none)
    PolicyStatus status; // lifecycle state (see PolicyStatus)
    // --- Mandatory reservation (Phase 8.4) ---
    // When true, the paymaster REJECTS every UserOp under this policy
    // unless a valid pre-reservation exists for its exact userOpHash
    // (see GasPassPaymaster._requireReservationIfMandatory). Default
    // false: existing policies keep the opt-in reservation behaviour
    // (unreserved ops race, bounded by (N-1) x maxSpendPerTx). Turning
    // this ON is tightening (immediate); turning it OFF is loosening
    // (requires the policy to be PAUSED first — see isLoosening).
    bool requiresReservation;
}

/// @notice Pure helpers over `SponsorshipPolicy`: validation, expiry,
///      activity, and the tightening-vs-loosening test that governs
///      ARCHITECTURE.md §3.1 policy updates.
library SponsorshipPolicyLib {
    // ---- Errors ----
    error InvalidPolicy(string reason);
    error ZeroSponsor();
    error ZeroPaymaster();
    error ZeroMaxGasPerTx();
    error ComponentCapExceedsMaxGas();
    error WindowWithoutLimit();
    error ExpiryInPast();
    /// @notice Round 8 (S1) allowlist scope hardening: a zero target
    ///         can never be called, so its presence is always a
    ///         sponsor error (the SDK already rejects it client-side).
    error ZeroAllowedTarget();
    /// @notice Round 8 (S1): duplicate targets only grow the per-call
    ///         validation loop; they widen nothing.
    error DuplicateAllowedTarget(address target);
    /// @notice Round 8 (S1): the zero selector is the fallback /
    ///         receive selector — allowlisting it would sponsor
    ///         selector-less calls the paymaster cannot scope.
    error ZeroAllowedSelector();
    /// @notice Round 8 (S1): duplicate selectors, as targets above.
    error DuplicateAllowedSelector(bytes4 selector);
    /// @notice Round 8 (S1): either allowlist exceeds the entry cap,
    ///         so the validation loop is bounded by construction.
    error AllowlistTooLarge(uint256 targets, uint256 selectors);

    /// @notice Round 8 (S1): per-list allowlist entry cap. Validation
    ///         scans both lists for EVERY decoded call in a batch, so
    ///         an unbounded list is a validation-gas griefing surface
    ///         (S1-8584-3 closed the ACTIVE-policy growth path; this
    ///         bounds the creation-time size too). 64 + 64 is far
    ///         above any shipped policy (live policies use 1 + 1) and
    ///         keeps the worst-case scan at 128 comparisons per call.
    uint256 internal constant MAX_ALLOWED_TARGETS = 64;
    uint256 internal constant MAX_ALLOWED_SELECTORS = 64;

    /// @notice True if the policy's wall-clock expiry has passed.
    /// @dev `expiry == 0` means "no expiry" and never expires.
    function isExpired(SponsorshipPolicy memory policy, uint256 timestamp) internal pure returns (bool) {
        return policy.expiry != 0 && timestamp > policy.expiry;
    }

    /// @notice True if the policy sponsors transactions right now.
    /// @dev Status must be ACTIVE and the policy must not be expired.
    ///      This is the check behind the paymaster's validation step 3
    ///      (ARCHITECTURE.md §2.2) and Invariant VII.
    function isActive(SponsorshipPolicy memory policy, uint256 timestamp) internal pure returns (bool) {
        return policy.status == PolicyStatus.ACTIVE && !isExpired(policy, timestamp);
    }

    /// @notice Effective value of a cap where 0 means "unlimited".
    /// @dev Used only for comparisons; never stored back into a policy.
    function effectiveCap(uint256 cap) internal pure returns (uint256) {
        return cap == 0 ? type(uint256).max : cap;
    }

    /// @notice Sanity-check a policy's parameters. Reverts on any defect.
    /// @dev Called by the registry on creation and on every update.
    ///      Checks are fail-closed: a policy that cannot be enforced
    ///      safely is rejected rather than stored.
    function validate(SponsorshipPolicy memory policy, uint256 timestamp) internal pure {
        if (policy.sponsor == address(0)) revert ZeroSponsor();
        if (policy.paymaster == address(0)) revert ZeroPaymaster();
        // A policy with no gas bound is unbounded sponsor exposure on
        // Pharos (charge by gas_limit) — never allow it.
        if (policy.maxGasPerTx == 0) revert ZeroMaxGasPerTx();
        // A per-component cap above the total bound is incoherent.
        if (policy.maxCallGasLimit > policy.maxGasPerTx) revert ComponentCapExceedsMaxGas();
        if (policy.maxVerificationGasLimit > policy.maxGasPerTx) revert ComponentCapExceedsMaxGas();
        if (policy.maxPreVerificationGas > policy.maxGasPerTx) revert ComponentCapExceedsMaxGas();
        // A window limit without a window length cannot be evaluated.
        if (policy.maxTxPerWindow > 0 && policy.windowSeconds == 0) revert WindowWithoutLimit();
        // An expiry in the past would create a policy that is dead on
        // arrival; the sponsor should set a future expiry or none.
        if (policy.expiry != 0 && policy.expiry <= timestamp) revert ExpiryInPast();
        _validateAllowlist(policy);
    }

    /// @notice Round 8 (S1) allowlist scope hardening, run on every
    ///         create and update (both call `validate`): bounded
    ///         length, no zero entries, no duplicates. This mirrors
    ///         the SDK's client-side checks on-chain, so a policy
    ///         created outside the SDK cannot carry a scope the SDK
    ///         would have refused. Cross-product semantics (any
    ///         allowed selector on any allowed target, 8.5-LOW-9) are
    ///         deliberately UNCHANGED: paired allowlists are a
    ///         protocol/interface decision for the owner, and the
    ///         scoped-grant per-op binding already narrows grant
    ///         scope to a signed (target, selector) pair.
    /// @dev O(n^2) duplicate scan, n <= 64 by the cap check first —
    ///      creation/update only, never the validation hot path.
    function _validateAllowlist(SponsorshipPolicy memory policy) private pure {
        uint256 targetCount = policy.allowedTargets.length;
        uint256 selectorCount = policy.allowedSelectors.length;
        if (targetCount > MAX_ALLOWED_TARGETS || selectorCount > MAX_ALLOWED_SELECTORS) {
            revert AllowlistTooLarge(targetCount, selectorCount);
        }
        for (uint256 i = 0; i < targetCount; i++) {
            address target = policy.allowedTargets[i];
            if (target == address(0)) revert ZeroAllowedTarget();
            for (uint256 j = i + 1; j < targetCount; j++) {
                if (policy.allowedTargets[j] == target) revert DuplicateAllowedTarget(target);
            }
        }
        for (uint256 i = 0; i < selectorCount; i++) {
            bytes4 selector = policy.allowedSelectors[i];
            if (selector == bytes4(0)) revert ZeroAllowedSelector();
            for (uint256 j = i + 1; j < selectorCount; j++) {
                if (policy.allowedSelectors[j] == selector) {
                    revert DuplicateAllowedSelector(selector);
                }
            }
        }
    }

    /// @notice True if moving from `oldPolicy` to `newPolicy` LOOSENS the
    ///      policy in any way (ARCHITECTURE.md §3.1).
    /// @dev Loosening requires the policy to be PAUSED first, then
    ///      re-activated — it must never take effect silently on a live
    ///      policy. Tightening (lower caps, removing targets, shortening
    ///      expiry) takes effect immediately.
    ///      Loosening is defined as ANY of:
    ///      - any spending/count cap raised (0 = unlimited counts as the
    ///        largest possible cap, so removing a cap is loosening);
    ///      - `maxGasPerTx` or any per-component gas cap raised;
    ///      - the time window shortened while a per-window count cap is set
    ///        (same count over a shorter window = more tx per unit time);
    ///      - expiry extended or removed;
    ///      - the bound paymaster changed (a new paymaster is unaudited
    ///        exposure until re-activated deliberately);
    ///      - the sponsor changed;
    ///      - the entitlement token ID changed;
    ///      - any target/selector ADDED to the allowlists (pure removals
    ///        are tightening and are allowed immediately).
    function isLoosening(SponsorshipPolicy memory oldPolicy, SponsorshipPolicy memory newPolicy)
        internal
        pure
        returns (bool)
    {
        // Gas bounds: raising either the total or any component cap.
        // Phase 8.5.84 (S1): component caps use EFFECTIVE values —
        // 0 means "use maxGasPerTx" at validation, so zeroing an
        // explicit component cap WIDENS it to the total bound and
        // must require PAUSED like any other loosening. Comparing
        // raw values treated that widening as tightening (and,
        // conversely, replacing 0 with an explicit cap equal to
        // the effective bound as loosening).
        if (newPolicy.maxGasPerTx > oldPolicy.maxGasPerTx) return true;
        if (
            _effectiveComponentCap(newPolicy.maxCallGasLimit, newPolicy.maxGasPerTx)
                > _effectiveComponentCap(oldPolicy.maxCallGasLimit, oldPolicy.maxGasPerTx)
        ) return true;
        if (
            _effectiveComponentCap(newPolicy.maxVerificationGasLimit, newPolicy.maxGasPerTx)
                > _effectiveComponentCap(oldPolicy.maxVerificationGasLimit, oldPolicy.maxGasPerTx)
        ) return true;
        if (
            _effectiveComponentCap(newPolicy.maxPreVerificationGas, newPolicy.maxGasPerTx)
                > _effectiveComponentCap(oldPolicy.maxPreVerificationGas, oldPolicy.maxGasPerTx)
        ) return true;

        // Spending / count caps: compare effective caps (0 = unlimited).
        if (effectiveCap(newPolicy.maxSpendPerTx) > effectiveCap(oldPolicy.maxSpendPerTx)) return true;
        if (effectiveCap(newPolicy.perUserCap) > effectiveCap(oldPolicy.perUserCap)) return true;
        if (effectiveCap(newPolicy.sponsorBudget) > effectiveCap(oldPolicy.sponsorBudget)) return true;
        if (effectiveCap(newPolicy.txCountCap) > effectiveCap(oldPolicy.txCountCap)) return true;
        if (effectiveCap(newPolicy.dailyTxLimit) > effectiveCap(oldPolicy.dailyTxLimit)) return true;
        if (effectiveCap(newPolicy.dailySpendLimit) > effectiveCap(oldPolicy.dailySpendLimit)) return true;
        if (effectiveCap(newPolicy.maxTxPerWindow) > effectiveCap(oldPolicy.maxTxPerWindow)) return true;

        // Window: a shorter window with a live per-window cap lets the
        // same count through in less time.
        if (newPolicy.maxTxPerWindow > 0 && newPolicy.windowSeconds < oldPolicy.windowSeconds) return true;

        // Expiry: extending it, or removing it, widens the policy's life.
        if (newPolicy.expiry == 0 && oldPolicy.expiry != 0) return true;
        if (newPolicy.expiry > oldPolicy.expiry) return true;

        // Binding / identity changes are always treated as loosening.
        if (newPolicy.paymaster != oldPolicy.paymaster) return true;
        if (newPolicy.sponsor != oldPolicy.sponsor) return true;
        if (newPolicy.entitlementTokenId != oldPolicy.entitlementTokenId) return true;
        // Per-policy entitlement-token pointer (Phase 8.5.8, N5): any
        // change re-points the policy's entitlement gate, so it is
        // loosening exactly like an entitlementTokenId change.
        if (newPolicy.entitlementToken != oldPolicy.entitlementToken) return true;

        // Allowlists: only pure removals are tightening. Any addition —
        // or any replacement that is not a strict subset — is loosening.
        // Phase 8.5.84 (S1): length growth is loosening even when
        // every added entry duplicates an existing one — subset
        // membership alone let a sponsor expand the validation
        // allowlist loop without bound on an ACTIVE policy
        // (gas-griefing / validation DoS), which is not a pure
        // removal in any sense that matters.
        if (newPolicy.allowedTargets.length > oldPolicy.allowedTargets.length) return true;
        if (newPolicy.allowedSelectors.length > oldPolicy.allowedSelectors.length) return true;
        if (!_isSubset(newPolicy.allowedTargets, oldPolicy.allowedTargets)) return true;
        if (!_isSubset(newPolicy.allowedSelectors, oldPolicy.allowedSelectors)) return true;

        // Mandatory reservation: turning it OFF re-opens the
        // validation-vs-inclusion race for unreserved ops, so it is
        // loosening (requires PAUSED first). Turning it ON is
        // tightening (immediate).
        if (oldPolicy.requiresReservation && !newPolicy.requiresReservation) return true;

        return false;
    }

    /// @notice Effective per-component gas cap: 0 means the total bound.
    function _effectiveComponentCap(uint256 cap, uint256 maxGasPerTx) private pure returns (uint256) {
        return cap == 0 ? maxGasPerTx : cap;
    }

    /// @notice True if every element of `candidate` appears in `superset`.
    /// @dev O(n*m) but allowlists are admin-sized, not attacker-sized, and
    ///      this runs only on policy updates — never on the hot path.
    function _isSubset(address[] memory candidate, address[] memory superset) private pure returns (bool) {
        for (uint256 i = 0; i < candidate.length; i++) {
            bool found = false;
            for (uint256 j = 0; j < superset.length; j++) {
                if (candidate[i] == superset[j]) {
                    found = true;
                    break;
                }
            }
            if (!found) return false;
        }
        return true;
    }

    /// @notice True if every element of `candidate` appears in `superset`.
    function _isSubset(bytes4[] memory candidate, bytes4[] memory superset) private pure returns (bool) {
        for (uint256 i = 0; i < candidate.length; i++) {
            bool found = false;
            for (uint256 j = 0; j < superset.length; j++) {
                if (candidate[i] == superset[j]) {
                    found = true;
                    break;
                }
            }
            if (!found) return false;
        }
        return true;
    }
}
