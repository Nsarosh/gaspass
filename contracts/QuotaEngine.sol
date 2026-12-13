// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IGasPassRegistry} from "./GasPassRegistry.sol";

/// @title IQuotaEngine
/// @notice Minimal view of the hierarchical quota engine, consumed by the
///         SelfDefendingController (validation path) and by off-chain
///         pre-checks (SDK / monitor).
interface IQuotaEngine {
    function check(bytes32 policyId, address user, uint256 worstCaseCost)
        external
        view
        returns (bool allowed, bytes32 reason);
    function checkScoped(bytes32 policyId, address user, uint256 worstCaseCost, address target, bytes4 selector)
        external
        view
        returns (bool allowed, bytes32 reason);
    function consume(bytes32 policyId, address user, uint256 amount, address target, bytes4 selector) external;
}

/// @title QuotaEngine
/// @notice Hierarchical Sponsorship Quota Engine (Phase 8.5.78, Feature 1).
/// @dev Standalone contract — the GasPassPaymaster sits close to the
///      EIP-170 size limit (23,520 B, 1,056 B margin), so NO quota
///      logic is inlined into the paymaster. The engine is consulted by the
///      SelfDefendingController (`checkQuota`, validation path) and fed by
///      it (`recordSpend` -> `consume`, settlement path). Zero paymaster
///      bytes, zero library bytes.
///
///      HIERARCHY (narrowest binding wins; every level is independently
///      sufficient to deny):
///        sponsor-global budget -> application budget -> per-policy budget
///        -> per-user cap -> max spend per op
///        + daily / weekly / monthly SPEND windows (per policy-user and
///          per sponsor) + concurrent-reservation limits + per-target and
///          per-selector spend caps + emergency freeze (global / sponsor /
///          policy).
///
///      ACCOUNTING SEMANTICS (see contracts/QUOTA_ENGINE_SPEC.md for the
///      full spec; the rules below are normative):
///      - Policy spent, user spent and daily user spent are DERIVED from
///        the registry's authoritative ledgers (`getPolicySpent`,
///        `getUserSpent`, `getDailySpent`) — the registry's `recordSpend`
///        (called by the paymaster's postOp) is the single writer, so
///        there is exactly one source of truth per ledger and no
///        double counting. The engine NEVER writes those three.
///      - Sponsor spent, application spent, weekly/monthly window buckets,
///        per-target / per-selector spent, and committed-reservation
///        counters are ENGINE-OWNED and updated ONLY by `consume()` /
///        `reserve()` / `release()` / `consumeReservation()`.
///      - A cap of 0 means UNSET (that level does not bind), matching the
///        policy struct's zero semantics. A policy with NO engine
///        registration at all is NOT governed by the engine (`check`
///        returns true) — the engine is opt-in per policy.
///      - Validation (`check`) counts COMMITTED reservations as spent:
///        `spent + committed + worstCaseCost <= cap` must hold at every
///        configured level. A reservation commits the WORST-CASE amount
///        at reserve time, so concurrent validations cannot overspend
///        beyond committed totals; the residual race is exactly the
///        documented (N-1) x maxSpendPerTx bound for opt-in policies,
///        and exact for mandatory-reservation policies (same bound model
///        as the existing quota system).
///      - Settlement (`consume`) is BOOKKEEPING, not enforcement: it
///        never reverts for an in-range amount (checks happen at
///        validation). It auto-releases committed reservations for the
///        (policy, user) up to the settled amount, so a reserved op's
///        settlement converts committed -> spent instead of double
///        counting. Any leftover committed amount (settled < reserved,
///        i.e. the op cost less than its worst case) stays committed
///        in the AGGREGATE counters until the reservation expires or
///        is released — the fail-closed direction (it can only deny
///        later ops, never over-admit). The EXACT path,
///        `consumeReservation(reservationId, settledAmount)`, removes
///        the reservation's FULL commitment and adds the settled
///        spend: the unspent reservation headroom was never spent, so
///        releasing it is exact accounting, not a leak.
///        Phase 8.5.77 (QE-1): every reservation stores its
///        reservation-time sponsor + a cap bitmap, and `_uncommit` /
///        the `consumeReservation` spend path read that SNAPSHOT
///        (never the current caps) with saturating subtraction — so a
///        cap change, or another op's settlement drawing the shared
///        committed pool down, can never panic a release or leak a
///        commitment. See QUOTA_ENGINE_SPEC.md §10 items 9–12.
///        Round 6 (F-R4-1 fix): the stored bitmap is now EVERY
///        applicable level (all except a zero appId / target /
///        selector), NOT only the levels configured at reserve time.
///        A reservation therefore commits at every level and its
///        `consumeReservation` settlement records spent at every
///        level, so setting/tightening a cap AFTER reserve binds the
///        live reservation and its settlement retroactively instead
///        of leaving them invisible to the new cap. The aggregate
///        `consume()` feed deliberately keeps its current-cap bitmap:
///        it runs inside the registry's 150k forward stipend, and
///        writing every level there would push the realistic
///        configuration over the stipend (expanding the documented
///        fully-configured deadlock). Residual, documented: UNRESERVED
///        spend settled via `consume()` while a level is unconfigured
///        is not recorded at that level and a later cap does not
///        retro-count it — the SDK `assessQuotaCapChange` guard
///        surfaces exactly this before an operator sets a cap.
///      - Windows use STORED epochs (one global day/week/month epoch,
///        advanced only by the permissionless monotone `rollover*`
///        functions), exactly like `GasPassRegistry.currentDay`
///        (Phase 8.3 R5): validation reads stored buckets only, so a
///        validation and its settlement always agree on the bucket even
///        across a wall-clock boundary. A stale bucket fails closed
///        (spend accumulates in the old bucket; ops are eventually
///        denied, never over-admitted). A monitor/SDK must call the
///        rollovers — an ops dependency, documented, not hidden.
///      - "Monthly" is a CALENDAR month (UTC, civil-date conversion of
///        `block.timestamp`); "weekly" is a rolling 7-day epoch
///        (`timestamp / 7 days`); "daily" is a UTC day (`timestamp /
///        1 days`), aligned with the registry's `currentDay`.
///      - MAXIMAL CONFIGURATION (Sergeant 2b): every cap configured at
///        once used to deadlock against the stipends (first-write
///        `consume` ~241k > the registry's 150k forward stipend, so the
///        engine was never fed; `check` ~106k > the defender's 60k
///        consult stipend, so validation always denied). Three
///        accounting-neutral mechanisms close it: (1) SENTINEL WARM-UP
///        — engine-owned spent slots store `actual + 1` and are warmed
///        to the sentinel (stored 1 = actual 0) at cap-set time /
///        permissionless `warmUp`, moving the zero->nonzero SSTORE
///        premium out of the stipend-bound settlement path into the
///        (unstipended) configuration transaction; every read decodes,
///        so accounting is byte-identical. (2) RESERVATION-NEVER flag
///        per policy: a policy that declares it never uses engine
///        reservations (reserve() reverts while set; enabling requires
///        zero live reservations, which proves the policy-scoped
///        committed pools are zero) skips the policy-scoped committed
///        reads in `check` and the auto-release leg in `consume`.
///        Sponsor/app committed pools are ALWAYS read/released (other
///        policies may share them). (3) VALIDATION STIPEND: the
///        defender's engine-check stipend and the lib's checkQuota-only
///        stipend are raised to measured maximal cost + margin (see
///        SelfDefendingController / GasPassPaymasterLib). Epoch rollover
///        creates fresh window buckets: `warmUp` (permissionless, e.g.
///        by the monitor after rollover) re-warms them; an unwarmed
///        first consume of a new epoch still fits the forward stipend
///        in reservation-never mode (pinned by test), and in
///        reservation mode the reservation's own commit already paid
///        the cold writes for the committed pools.
///      - Freeze is a DENY, never a bypass: global, per-sponsor and
///        per-policy freezes all make `check` return false.
///      - Strict isolation: every ledger is keyed by its own scope
///        (sponsor / app / policy / user / target / selector). Spend
///        under policy A never changes policy B's remaining EXCEPT
///        through a SHARED ancestor (same sponsor, same app) — which is
///        the hierarchy working as designed, never a leak.
///      - No unbounded loops anywhere: `check` is a fixed number of
///        reads; `reserve` / `consume` / `release` are O(1).
contract QuotaEngine is IQuotaEngine, AccessControl {
    // ---- Roles ----
    // NOTE (Phase 8.5.77, S1 QE-16): an `ENGINE_ADMIN_ROLE` used to be
    // declared and granted here, but NOTHING ever checked it — every
    // admin gate uses `DEFAULT_ADMIN_ROLE`. The dead role was removed
    // rather than left to imply a second admin tier that does not
    // exist. The deployer holds DEFAULT_ADMIN_ROLE; sponsors manage
    // ONLY their own policies (enforced per-call against the
    // registry's stored sponsor, not by a global role).

    // ---- Errors ----
    error ZeroRegistry();
    error PolicyNotFound(bytes32 policyId);
    error NotSponsorOrAdmin(address caller, bytes32 policyId);
    error NotReserver(address caller);
    error NotConsumer(address caller);
    error PolicyNotRegistered(bytes32 policyId);
    error PolicyAlreadyRegistered(bytes32 policyId);
    error ReservationAlreadyExists(bytes32 reservationId);
    error ReservationNotFound(bytes32 reservationId);
    error ReservationNotActive(bytes32 reservationId);
    error ReservationExpiryInPast(bytes32 reservationId);
    error ReservationWrongOwner(bytes32 reservationId);
    error ConcurrentReservationsExceeded(bytes32 policyId, address user);
    error SponsorConcurrentReservationsExceeded(address sponsor);
    error AmountExceedsMaxSpendPerOp(uint256 amount, uint256 maxSpendPerOp);
    error SettledExceedsReserved(uint256 settledAmount, uint256 reservedAmount);
    error TargetCapExceeded(address target, uint256 amount, uint256 remaining);
    error SelectorCapExceeded(bytes4 selector, uint256 amount, uint256 remaining);
    error ZeroAddress();
    error ZeroAmount();
    /// @notice Sergeant 2b: `reserve` called for a policy whose sponsor
    ///         declared reservations-never (see header). Tightening only:
    ///         the flag can never admit spend, it only refuses commits.
    error ReservationsNever(bytes32 policyId);
    /// @notice Sergeant 2b: reservations-never cannot be enabled while
    ///         reservations are live — their committed pools are nonzero
    ///         and `check` would skip them (over-admission). Resolve
    ///         (release/expire/consume) every live reservation first.
    error ReservationsLive(bytes32 policyId, uint256 liveCount);
    error QuotaExceeded(bytes32 reason);

    // ---- Events (every state change) ----
    event PolicyRegistered(bytes32 indexed policyId, address indexed sponsor, bytes32 indexed appId);
    event SponsorBudgetSet(address indexed sponsor, uint256 oldCap, uint256 newCap);
    event AppBudgetSet(bytes32 indexed appId, uint256 oldCap, uint256 newCap);
    event PolicyCapsSet(
        bytes32 indexed policyId, uint256 oldCap, uint256 newCap, uint256 oldMaxSpendPerOp, uint256 newMaxSpendPerOp
    );
    event UserCapSet(bytes32 indexed policyId, address indexed user, uint256 oldCap, uint256 newCap);
    event WindowCapsSet(
        bytes32 indexed policyId,
        address indexed user,
        uint256 daily,
        uint256 weekly,
        uint256 monthly,
        uint256 sponsorDaily,
        uint256 sponsorWeekly,
        uint256 sponsorMonthly
    );
    event MaxConcurrentSet(bytes32 indexed policyId, uint256 oldMax, uint256 newMax);
    event SponsorMaxConcurrentSet(address indexed sponsor, uint256 oldMax, uint256 newMax);
    event TargetCapSet(bytes32 indexed policyId, address indexed target, uint256 oldCap, uint256 newCap);
    event SelectorCapSet(bytes32 indexed policyId, bytes4 indexed selector, uint256 oldCap, uint256 newCap);
    event Reserved(
        bytes32 indexed reservationId,
        bytes32 indexed policyId,
        address indexed user,
        uint256 amount,
        address target,
        bytes4 selector,
        uint256 expiresAt
    );
    event ReservationReleased(bytes32 indexed reservationId, bytes32 indexed policyId, address indexed user);
    event ReservationExpired(bytes32 indexed reservationId, bytes32 indexed policyId, address indexed user);
    event ReservationConsumed(bytes32 indexed reservationId, bytes32 indexed policyId, address indexed user, uint256 settledAmount);
    event Consumed(bytes32 indexed policyId, address indexed user, uint256 amount);
    event PolicySponsorResynced(bytes32 indexed policyId, address indexed oldSponsor, address indexed newSponsor);
    event FrozenGlobal(address indexed by);
    event UnfrozenGlobal(address indexed by);
    event FrozenSponsor(address indexed sponsor, address indexed by);
    event UnfrozenSponsor(address indexed sponsor, address indexed by);
    event FrozenPolicy(bytes32 indexed policyId, address indexed by);
    event UnfrozenPolicy(bytes32 indexed policyId, address indexed by);
    event DayRolledOver(uint256 indexed newCurrentDay);
    event WeekRolledOver(uint256 indexed newCurrentWeek);
    event MonthRolledOver(uint256 indexed newCurrentMonth);
    event ReserverUpdated(address indexed reserver, bool allowed);
    event ConsumerUpdated(address indexed consumer, bool allowed);
    event ReservationsNeverSet(bytes32 indexed policyId, bool never);
    /// @notice Sentinel warm-up touched engine-owned spent slots for a
    ///         policy/user (accounting-neutral; see header). `sponsor`
    ///         is the registration sponsor whose pools were warmed.
    event WarmedUp(bytes32 indexed policyId, address indexed user, address indexed sponsor);

    // ---- Check-failure reason codes (returned by check, never reverted) ----
    bytes32 public constant REASON_OK = bytes32("OK");
    bytes32 public constant REASON_FROZEN_GLOBAL = bytes32("FROZEN_GLOBAL");
    bytes32 public constant REASON_FROZEN_SPONSOR = bytes32("FROZEN_SPONSOR");
    bytes32 public constant REASON_FROZEN_POLICY = bytes32("FROZEN_POLICY");
    bytes32 public constant REASON_MAX_SPEND_PER_OP = bytes32("MAX_SPEND_PER_OP");
    bytes32 public constant REASON_SPONSOR_BUDGET = bytes32("SPONSOR_BUDGET");
    bytes32 public constant REASON_APP_BUDGET = bytes32("APP_BUDGET");
    bytes32 public constant REASON_POLICY_BUDGET = bytes32("POLICY_BUDGET");
    bytes32 public constant REASON_USER_CAP = bytes32("USER_CAP");
    bytes32 public constant REASON_DAILY_WINDOW = bytes32("DAILY_WINDOW");
    bytes32 public constant REASON_WEEKLY_WINDOW = bytes32("WEEKLY_WINDOW");
    bytes32 public constant REASON_MONTHLY_WINDOW = bytes32("MONTHLY_WINDOW");
    bytes32 public constant REASON_SPONSOR_DAILY_WINDOW = bytes32("SPONSOR_DAILY_WINDOW");
    bytes32 public constant REASON_SPONSOR_WEEKLY_WINDOW = bytes32("SPONSOR_WEEKLY_WINDOW");
    bytes32 public constant REASON_SPONSOR_MONTHLY_WINDOW = bytes32("SPONSOR_MONTHLY_WINDOW");
    bytes32 public constant REASON_CONCURRENT_RESERVATIONS = bytes32("CONCURRENT_RESERVATIONS");
    bytes32 public constant REASON_SPONSOR_CONCURRENT_RESERVATIONS = bytes32("SPONSOR_CONCURRENT_RESERVATIONS");
    bytes32 public constant REASON_TARGET_CAP = bytes32("TARGET_CAP");
    bytes32 public constant REASON_SELECTOR_CAP = bytes32("SELECTOR_CAP");

    // ---- Reservation-time level snapshot (QE-1; Round 6 F-R4-1) ----
    // One bit per accounting level. `_commit` records EVERY applicable
    // level (Round 6: regardless of whether its cap is configured yet,
    // so a cap set later binds the reservation retroactively);
    // `_uncommit` / the `consumeReservation` spend path read the
    // SNAPSHOT, never the current caps. Caps are mutable (sponsor/admin), so re-reading
    // them at release time desyncs the counters: a cap set after
    // reserve made `_uncommit` underflow-revert (reservation stuck
    // Active forever), and a cap unset after reserve leaked the
    // commitment permanently. A second desync source is the aggregate
    // `_autoRelease` in `consume()`: another op's settlement draws the
    // shared sponsor/app committed pool down, so a later full-amount
    // `_uncommit` could underflow even with caps untouched — hence
    // `_uncommit` also subtracts saturating (min(committed, amount)).
    uint256 internal constant CAP_SPONSOR_BUDGET = 1 << 0;
    uint256 internal constant CAP_APP_BUDGET = 1 << 1;
    uint256 internal constant CAP_POLICY_BUDGET = 1 << 2;
    uint256 internal constant CAP_USER = 1 << 3;
    uint256 internal constant CAP_USER_DAILY = 1 << 4;
    uint256 internal constant CAP_USER_WEEKLY = 1 << 5;
    uint256 internal constant CAP_USER_MONTHLY = 1 << 6;
    uint256 internal constant CAP_SPONSOR_DAILY = 1 << 7;
    uint256 internal constant CAP_SPONSOR_WEEKLY = 1 << 8;
    uint256 internal constant CAP_SPONSOR_MONTHLY = 1 << 9;
    uint256 internal constant CAP_TARGET = 1 << 10;
    uint256 internal constant CAP_SELECTOR = 1 << 11;

    // ---- Window kinds ----
    uint8 internal constant WINDOW_DAILY = 0;
    uint8 internal constant WINDOW_WEEKLY = 1;
    uint8 internal constant WINDOW_MONTHLY = 2;

    // ---- State ----
    /// @notice Registry the engine derives policy/user/daily spend from.
    ///      Constructor-fixed (same pattern as SelfDefendingController).
    IGasPassRegistry public immutable registry;

    /// @notice True while the global emergency freeze is active.
    bool public frozenGlobal;
    /// @notice Per-sponsor emergency freeze.
    mapping(address => bool) public frozenSponsor;
    /// @notice Per-policy emergency freeze.
    mapping(bytes32 => bool) public frozenPolicy;

    /// @notice Stored epochs (registry `currentDay` pattern, Phase 8.3 R5).
    uint256 public currentDay;
    uint256 public currentWeek;
    uint256 public currentMonth;

    /// @notice Engine registration for one policy: sponsor + app binding.
    struct PolicyRegistration {
        // Phase 8.5.81 (S1): `registered` packs into the sponsor slot
        // (20 + 1 bytes), so the hot-path registration read is 2 cold
        // SLOADs instead of 3. Sergeant 2b: `reservationsNever` and
        // `totalLive` pack into the same slot (20+1+1+8 = 30 bytes),
        // so the maximal-configuration flag/count cost no extra SLOAD
        // on the validation path and no extra mapping derivations
        // (contract-size budget). Internal struct only; the
        // `registration()` tuple ABI is unchanged, and
        // `reservationsNever(bytes32)` / `totalLiveReservations(bytes32)`
        // getters preserve the former public-mapping ABIs.
        address sponsor;
        bool registered;
        bool reservationsNever;
        uint64 totalLive;
        bytes32 appId;
    }
    mapping(bytes32 => PolicyRegistration) private _registrations;

    /// @notice Sponsor-global budget cap (wei). 0 = unset (no engine cap).
    mapping(address => uint256) public sponsorBudgetCap;
    /// @notice Sentinel-encoded spent slot (Sergeant 2b). A struct so
    ///         internal helpers can take a storage reference (Solidity
    ///         forbids `uint256 storage` parameters).
    struct SpentSlot {
        uint256 stored;
    }

    /// @notice Sponsor-global spent (wei), engine-owned (registry has no
    ///      per-sponsor counter). Updated only by `consume` /
    ///      `consumeReservation`. SENTINEL-ENCODED (Sergeant 2b): the
    ///      stored value is `actual + 1` once warmed (stored 0 = never
    ///      warmed, actual 0; stored 1 = warmed, actual 0). Read via
    ///      the `sponsorSpent(address)` getter — same ABI as the former
    ///      public mapping.
    mapping(address => SpentSlot) private _sponsorSpentStored;
    /// @notice Application budget cap (wei). 0 = unset.
    mapping(bytes32 => uint256) public appBudgetCap;
    /// @notice Application spent (wei), engine-owned, sentinel-encoded
    ///      (see `_sponsorSpentStored`). Getter: `appSpent(bytes32)`.
    mapping(bytes32 => SpentSlot) private _appSpentStored;

    /// @notice Engine-level per-policy budget cap (wei). 0 = unset (the
    ///      policy's own `sponsorBudget` still binds via the registry).
    mapping(bytes32 => uint256) public policyBudgetCap;
    /// @notice Engine-level per-policy max spend per op (wei). 0 = unset.
    mapping(bytes32 => uint256) public policyMaxSpendPerOp;
    /// @notice Engine-level per-user total cap (wei). 0 = unset (the
    ///      policy's own `perUserCap` still binds via the registry).
    mapping(bytes32 => mapping(address => uint256)) public userCap;

    /// @notice Window spend caps per (policy, user): [daily, weekly, monthly].
    ///      0 = unset.
    mapping(bytes32 => mapping(address => uint256[3])) public userWindowCaps;
    /// @notice Window spend caps per sponsor: [daily, weekly, monthly].
    mapping(address => uint256[3]) public sponsorWindowCaps;

    /// @notice Window spent per (policy, user): [kind] => [epoch] =>
    ///      sentinel-encoded wei (see `_sponsorSpentStored`).
    mapping(bytes32 => mapping(address => mapping(uint8 => mapping(uint256 => SpentSlot)))) private _userWindowSpent;
    /// @notice Window spent per sponsor: [kind] => [epoch] =>
    ///      sentinel-encoded wei (see `_sponsorSpentStored`).
    mapping(address => mapping(uint8 => mapping(uint256 => SpentSlot))) private _sponsorWindowSpent;

    /// @notice Max LIVE (active, unexpired) reservations per (policy, user).
    ///      0 = unset (unlimited).
    mapping(bytes32 => uint256) public maxConcurrentReservations;
    /// @notice Max LIVE reservations per sponsor. 0 = unset.
    mapping(address => uint256) public sponsorMaxConcurrentReservations;
    /// @notice Live reservation counts.
    mapping(bytes32 => mapping(address => uint256)) public liveReservations;
    mapping(address => uint256) public sponsorLiveReservations;
    /// @notice Per-target spend cap per policy (wei). 0 = unset.
    mapping(bytes32 => mapping(address => uint256)) public targetCap;
    /// @notice Per-target spent per policy (wei), engine-owned,
    ///      sentinel-encoded. Getter: `targetSpent(bytes32,address)`.
    mapping(bytes32 => mapping(address => SpentSlot)) private _targetSpentStored;
    /// @notice Per-selector spend cap per policy (wei). 0 = unset.
    mapping(bytes32 => mapping(bytes4 => uint256)) public selectorCap;
    /// @notice Per-selector spent per policy (wei), engine-owned,
    ///      sentinel-encoded. Getter: `selectorSpent(bytes32,bytes4)`.
    mapping(bytes32 => mapping(bytes4 => SpentSlot)) private _selectorSpentStored;

    /// @notice Committed (reserved, not yet settled) amounts. Every
    ///      `check` adds the applicable committed total to spent before
    ///      comparing against the cap.
    mapping(address => uint256) private _committedSponsor;
    mapping(bytes32 => uint256) private _committedApp;
    mapping(bytes32 => uint256) private _committedPolicy;
    mapping(bytes32 => mapping(address => uint256)) private _committedUser;
    mapping(bytes32 => mapping(address => mapping(uint8 => uint256))) private _committedUserWindow;
    mapping(address => mapping(uint8 => uint256)) private _committedSponsorWindow;
    mapping(bytes32 => mapping(address => uint256)) private _committedTarget;
    mapping(bytes32 => mapping(bytes4 => uint256)) private _committedSelector;

    enum ReservationStatus {
        None,
        Active,
        Consumed,
        Released,
        Expired
    }

    struct Reservation {
        bytes32 policyId;
        address user;
        address reserver;
        uint256 amount;
        address target;
        bytes4 selector;
        uint256 expiresAt;
        ReservationStatus status;
        // Phase 8.5.77 (QE-1): reservation-time snapshot. `sponsor` is
        // the registration sponsor at reserve time (sponsor-level
        // counters and live-reservation counts are decremented against
        // it, so a registry sponsor handover mid-reservation cannot
        // underflow the new sponsor's counters or strand the old
        // sponsor's); `capBitmap` is the set of levels this reservation
        // committed at (see the CAP_* constants above).
        address sponsor;
        uint256 capBitmap;
    }
    mapping(bytes32 => Reservation) private _reservations;

    /// @notice Addresses allowed to call `reserve` (besides sponsors /
    ///      admin). The policy's paymaster is the natural reserver for
    ///      SDK-driven flows; admin-managed.
    mapping(address => bool) public isReserver;
    /// @notice Addresses allowed to call `consume` (settlement feed).
    ///      The defender is the natural consumer; admin-managed.
    mapping(address => bool) public isConsumer;

    constructor(address registry_) {
        if (registry_ == address(0)) revert ZeroRegistry();
        registry = IGasPassRegistry(registry_);
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        // forge-lint: disable-next-line(block-timestamp)
        currentDay = block.timestamp / 1 days;
        // forge-lint: disable-next-line(block-timestamp)
        currentWeek = block.timestamp / 7 days;
        // forge-lint: disable-next-line(block-timestamp)
        currentMonth = _monthIndex(block.timestamp);
    }

    // ============ Registration & configuration ============

    /// @notice Register a policy with the engine (opt-in) and bind it to
    ///         an application. Caller must be the policy's sponsor (read
    ///         from the registry) or an admin. One-time: re-registration
    ///         reverts (unregistering is not offered — a registered policy
    ///         is governed until its caps are all unset / frozen; removing
    ///         governance silently would be a loosening).
    /// @param policyId The registry policy id.
    /// @param appId Application id (bytes32(0) = no application grouping).
    function registerPolicy(bytes32 policyId, bytes32 appId) external {
        if (_registrations[policyId].registered) revert PolicyAlreadyRegistered(policyId);
        // One-time registry read (NOT on the hot path): verify the policy
        // exists and learn its sponsor. `getPolicy` reverts for unknown
        // policies (fail-closed).
        address sponsor = registry.getPolicy(policyId).sponsor;
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
        _registrations[policyId] =
            PolicyRegistration({sponsor: sponsor, registered: true, reservationsNever: false, totalLive: 0, appId: appId});
        _warm(_sponsorSpentStored[sponsor]);
        if (appId != bytes32(0)) _warm(_appSpentStored[appId]);
        emit PolicyRegistered(policyId, sponsor, appId);
    }

    /// @notice Re-read the registry's current sponsor for a registered
    ///         policy and move engine governance to them (Phase 8.5.77,
    ///         S1 QE-5). Admin-only: the registry's own sponsor change
    ///         (`updatePolicy`) is admin-only, so the engine follows the
    ///         same gate. Without this, a sponsor handover left engine
    ///         configuration (caps, freeze, windows) with the OLD
    ///         sponsor while the NEW sponsor could not configure the
    ///         policy at all.
    /// @dev Only FUTURE governance moves: historical engine-owned
    ///      counters stay keyed by the sponsor address that accrued
    ///      them (`sponsorSpent` / sponsor windows of the old sponsor
    ///      are NOT migrated — the new sponsor's budget usage starts
    ///      at 0, which an admin must consider before handing a
    ///      nearly-exhausted budget over). Live reservations keep
    ///      their reservation-time sponsor (stored on the reservation),
    ///      so a handover with live reservations cannot underflow
    ///      either sponsor's counters; avoid resyncing while
    ///      reservations are live where possible.
    function resyncPolicySponsor(bytes32 policyId) external {
        PolicyRegistration storage r = _registrations[policyId];
        if (!r.registered) revert PolicyNotRegistered(policyId);
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
        address current = registry.getPolicy(policyId).sponsor;
        address old = r.sponsor;
        if (current != old) {
            r.sponsor = current;
            emit PolicySponsorResynced(policyId, old, current);
        }
    }

    /// @notice Sponsor / app binding of a registered policy (view).
    function registration(bytes32 policyId) external view returns (address sponsor, bytes32 appId, bool registered) {
        PolicyRegistration memory r = _registrations[policyId];
        return (r.sponsor, r.appId, r.registered);
    }

    function _requireRegistered(bytes32 policyId) private view returns (PolicyRegistration memory r) {
        r = _registrations[policyId];
        if (!r.registered) revert PolicyNotRegistered(policyId);
    }

    function _requireSponsorOrAdmin(bytes32 policyId) private view returns (PolicyRegistration memory r) {
        r = _requireRegistered(policyId);
        if (msg.sender != r.sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, policyId);
        }
    }

    /// @notice Set the sponsor-global budget cap (wei). 0 = unset.
    /// @dev Lowering a cap is tightening (immediate); RAISING it or
    ///      unsetting it (nonzero -> 0) while the sponsor has live
    ///      policies is a loosening — allowed here only for the sponsor
    ///      themself or an admin, and always evented. The registry's
    ///      FG-7 analogue (cap removal while funded) is NOT replicated:
    ///      the engine holds no funds; the binding constraint is the
    ///      EntryPoint deposit + the policy's own `sponsorBudget`.
    function setSponsorBudget(address sponsor, uint256 cap) external {
        if (sponsor == address(0)) revert ZeroAddress();
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        }
        uint256 old = sponsorBudgetCap[sponsor];
        sponsorBudgetCap[sponsor] = cap;
        _warm(_sponsorSpentStored[sponsor]);
        emit SponsorBudgetSet(sponsor, old, cap);
    }

    /// @notice Set an application's budget cap (wei). 0 = unset.
    /// @dev Caller must be an admin (applications span sponsors; no
    ///      single sponsor owns an app id).
    function setAppBudget(bytes32 appId, uint256 cap) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        uint256 old = appBudgetCap[appId];
        appBudgetCap[appId] = cap;
        _warm(_appSpentStored[appId]);
        emit AppBudgetSet(appId, old, cap);
    }

    /// @notice Set a policy's engine-level budget cap and max spend per
    ///         op (wei). 0 = unset for each.
    function setPolicyCaps(bytes32 policyId, uint256 budgetCap, uint256 maxSpendPerOp_) external {
        _requireSponsorOrAdmin(policyId);
        uint256 oldCap = policyBudgetCap[policyId];
        uint256 oldMax = policyMaxSpendPerOp[policyId];
        policyBudgetCap[policyId] = budgetCap;
        policyMaxSpendPerOp[policyId] = maxSpendPerOp_;
        emit PolicyCapsSet(policyId, oldCap, budgetCap, oldMax, maxSpendPerOp_);
    }

    /// @notice Set a per-user total cap under a policy (wei). 0 = unset.
    function setUserCap(bytes32 policyId, address user, uint256 cap) external {
        _requireSponsorOrAdmin(policyId);
        if (user == address(0)) revert ZeroAddress();
        uint256 old = userCap[policyId][user];
        userCap[policyId][user] = cap;
        emit UserCapSet(policyId, user, old, cap);
    }

    /// @notice Set daily / weekly / monthly spend caps (wei) for one
    ///         (policy, user) AND for the policy's sponsor. 0 = unset
    ///         per window. All six are set atomically so a window can
    ///         never be half-configured.
    function setWindowCaps(
        bytes32 policyId,
        address user,
        uint256 daily,
        uint256 weekly,
        uint256 monthly,
        uint256 sponsorDaily,
        uint256 sponsorWeekly,
        uint256 sponsorMonthly
    ) external {
        PolicyRegistration memory r = _requireSponsorOrAdmin(policyId);
        if (user == address(0)) revert ZeroAddress();
        userWindowCaps[policyId][user] = [daily, weekly, monthly];
        sponsorWindowCaps[r.sponsor] = [sponsorDaily, sponsorWeekly, sponsorMonthly];
        // Sentinel warm-up of the current-epoch window buckets the
        // settlement feed will write (daily user spend is
        // registry-derived; no engine slot to warm for it).
        _warm(_userWindowSpent[policyId][user][WINDOW_WEEKLY][currentWeek]);
        _warm(_userWindowSpent[policyId][user][WINDOW_MONTHLY][currentMonth]);
        _warm(_sponsorWindowSpent[r.sponsor][WINDOW_DAILY][currentDay]);
        _warm(_sponsorWindowSpent[r.sponsor][WINDOW_WEEKLY][currentWeek]);
        _warm(_sponsorWindowSpent[r.sponsor][WINDOW_MONTHLY][currentMonth]);
        emit WindowCapsSet(policyId, user, daily, weekly, monthly, sponsorDaily, sponsorWeekly, sponsorMonthly);
    }

    /// @notice Max live reservations per (policy, user). 0 = unlimited.
    function setMaxConcurrent(bytes32 policyId, uint256 max) external {
        _requireSponsorOrAdmin(policyId);
        uint256 old = maxConcurrentReservations[policyId];
        maxConcurrentReservations[policyId] = max;
        emit MaxConcurrentSet(policyId, old, max);
    }

    /// @notice Max live reservations per sponsor. 0 = unlimited.
    function setSponsorMaxConcurrent(address sponsor, uint256 max) external {
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        }
        uint256 old = sponsorMaxConcurrentReservations[sponsor];
        sponsorMaxConcurrentReservations[sponsor] = max;
        emit SponsorMaxConcurrentSet(sponsor, old, max);
    }

    /// @notice Per-target spend cap under a policy (wei). 0 = unset.
    /// @dev Enforced at `reserve()` / `checkScoped()` time (the caller
    ///      supplies the target) and accounted at `consume()` time.
    ///      The defender's `checkQuota` carries no target, so the
    ///      aggregate caps are the validation-path enforcement for it;
    ///      see QUOTA_ENGINE_SPEC.md §7.
    function setTargetCap(bytes32 policyId, address target, uint256 cap) external {
        _requireSponsorOrAdmin(policyId);
        if (target == address(0)) revert ZeroAddress();
        uint256 old = targetCap[policyId][target];
        targetCap[policyId][target] = cap;
        _warm(_targetSpentStored[policyId][target]);
        emit TargetCapSet(policyId, target, old, cap);
    }

    /// @notice Per-selector spend cap under a policy (wei). 0 = unset.
    function setSelectorCap(bytes32 policyId, bytes4 selector, uint256 cap) external {
        _requireSponsorOrAdmin(policyId);
        uint256 old = selectorCap[policyId][selector];
        selectorCap[policyId][selector] = cap;
        _warm(_selectorSpentStored[policyId][selector]);
        emit SelectorCapSet(policyId, selector, old, cap);
    }

    /// @notice Declare (or clear) reservations-never for a policy
    ///         (Sergeant 2b). Sponsor/admin only. Enabling requires
    ///         ZERO live reservations for the policy — with none live,
    ///         every policy-scoped committed pool is provably zero
    ///         (each commit is removed by its reservation's
    ///         release/expire/consume, saturating at zero), so skipping
    ///         those pools in `check`/`consume` cannot over-admit.
    ///         Clearing re-enables `reserve`; committed pools are zero
    ///         at that point by the same argument, so no accounting
    ///         discontinuity either way. Sponsor/app committed pools
    ///         (shared with other policies) are never skipped.
    function setReservationsNever(bytes32 policyId, bool never) external {
        PolicyRegistration memory reg = _requireSponsorOrAdmin(policyId);
        if (never && reg.totalLive != 0) {
            revert ReservationsLive(policyId, reg.totalLive);
        }
        _registrations[policyId].reservationsNever = never;
        emit ReservationsNeverSet(policyId, never);
    }

    /// @notice Per-policy reservations-never declaration (see header).
    function reservationsNever(bytes32 policyId) external view returns (bool) {
        return _registrations[policyId].reservationsNever;
    }

    /// @notice Live reservations across ALL users of one policy.
    ///      Gates enabling reservations-never (per-user counts cannot
    ///      be enumerated, so the policy total is tracked explicitly).
    function totalLiveReservations(bytes32 policyId) external view returns (uint256) {
        return _registrations[policyId].totalLive;
    }

    /// @notice Permissionless sentinel warm-up (Sergeant 2b): pre-touch
    ///         every engine-owned spent slot the settlement feed may
    ///         write for (policyId, user, target, selector) in the
    ///         CURRENT epochs, so the stipend-bound `consume` never
    ///         pays a zero->nonzero SSTORE premium. Accounting-neutral
    ///         (stored 0 -> 1 decodes to actual 0 either way) and
    ///         idempotent; anyone may call it (the monitor after an
    ///         epoch rollover, the sponsor at configuration time, a
    ///         bundler pre-warming). Unregistered policy: no-op.
    ///         Zero target/selector skip their scoped slots.
    function warmUp(bytes32 policyId, address user, address target, bytes4 selector) external {
        PolicyRegistration memory reg = _registrations[policyId];
        if (!reg.registered) return;
        _spendBitmap(
            policyId, user, reg, 0, target, selector, _allLevelsBitmap(reg, target, selector), reg.sponsor, true
        );
        emit WarmedUp(policyId, user, reg.sponsor);
    }

    // ============ Emergency freeze ============

    /// @notice Freeze ALL engine-governed sponsorship (admin only).
    function freezeGlobal() external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        frozenGlobal = true;
        emit FrozenGlobal(msg.sender);
    }

    function unfreezeGlobal() external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        frozenGlobal = false;
        emit UnfrozenGlobal(msg.sender);
    }

    /// @notice Freeze one sponsor's engine-governed policies (sponsor or admin).
    function freezeSponsor(address sponsor) external {
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        }
        frozenSponsor[sponsor] = true;
        emit FrozenSponsor(sponsor, msg.sender);
    }

    function unfreezeSponsor(address sponsor) external {
        if (msg.sender != sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        }
        frozenSponsor[sponsor] = false;
        emit UnfrozenSponsor(sponsor, msg.sender);
    }

    /// @notice Freeze one policy (its sponsor or admin).
    function freezePolicy(bytes32 policyId) external {
        _requireSponsorOrAdmin(policyId);
        frozenPolicy[policyId] = true;
        emit FrozenPolicy(policyId, msg.sender);
    }

    function unfreezePolicy(bytes32 policyId) external {
        _requireSponsorOrAdmin(policyId);
        frozenPolicy[policyId] = false;
        emit UnfrozenPolicy(policyId, msg.sender);
    }

    // ============ Rollovers (permissionless, monotone) ============

    /// @notice Advance the stored day epoch to the true current day.
    ///      Same pattern as `GasPassRegistry.rollover()`: monotone,
    ///      permissionless, no-ops when already current.
    function rolloverDay() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 today = block.timestamp / 1 days;
        if (today > currentDay) {
            currentDay = today;
            emit DayRolledOver(today);
        }
    }

    function rolloverWeek() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 week = block.timestamp / 7 days;
        if (week > currentWeek) {
            currentWeek = week;
            emit WeekRolledOver(week);
        }
    }

    function rolloverMonth() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 month = _monthIndex(block.timestamp);
        if (month > currentMonth) {
            currentMonth = month;
            emit MonthRolledOver(month);
        }
    }

    function rolloverAll() external {
        // forge-lint: disable-next-line(block-timestamp)
        uint256 today = block.timestamp / 1 days;
        if (today > currentDay) {
            currentDay = today;
            emit DayRolledOver(today);
        }
        // forge-lint: disable-next-line(block-timestamp)
        uint256 week = block.timestamp / 7 days;
        if (week > currentWeek) {
            currentWeek = week;
            emit WeekRolledOver(week);
        }
        // forge-lint: disable-next-line(block-timestamp)
        uint256 month = _monthIndex(block.timestamp);
        if (month > currentMonth) {
            currentMonth = month;
            emit MonthRolledOver(month);
        }
    }

    /// @notice Calendar-month index (year * 12 + month - 1, UTC) for a
    ///         unix timestamp. Howard Hinnant's civil-from-days
    ///         algorithm; pure, deterministic, no `block.timestamp`
    ///         dependence beyond the input.
    function monthIndex(uint256 timestamp) external pure returns (uint256) {
        return _monthIndex(timestamp);
    }

    function _monthIndex(uint256 timestamp) internal pure returns (uint256) {
        uint256 dayCount = timestamp / 1 days;
        // civil-from-days (Hinnant): days since 1970-01-01 -> (y, m, d).
        uint256 z = dayCount + 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 y = yoe + era * 400;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        uint256 m = mp < 10 ? mp + 3 : mp - 9;
        uint256 year = m <= 2 ? y + 1 : y;
        return year * 12 + (m - 1);
    }

    // ============ Reserver / consumer management ============

    function setReserver(address reserver, bool allowed) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        if (reserver == address(0)) revert ZeroAddress();
        isReserver[reserver] = allowed;
        emit ReserverUpdated(reserver, allowed);
    }

    function setConsumer(address consumer, bool allowed) external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotSponsorOrAdmin(msg.sender, bytes32(0));
        if (consumer == address(0)) revert ZeroAddress();
        isConsumer[consumer] = allowed;
        emit ConsumerUpdated(consumer, allowed);
    }

    // ============ Validation-time check (view) ============

    /// @notice Hierarchical check WITHOUT target/selector context (the
    ///         defender's `checkQuota` shape). Enforces every aggregate
    ///         cap (freeze, max-per-op, sponsor/app/policy/user budgets,
    ///         all windows, concurrency). Per-target/selector caps need
    ///         the scoped variant below.
    function check(bytes32 policyId, address user, uint256 worstCaseCost)
        external
        view
        returns (bool allowed, bytes32 reason)
    {
        return _check(policyId, user, worstCaseCost, address(0), bytes4(0), false);
    }

    /// @notice Hierarchical check WITH target/selector context (used by
    ///         `reserve()` and by off-chain / SDK pre-checks). When
    ///         `scoped` is true the per-target / per-selector caps bind;
    ///         the unscoped `check` never applies them (no target known).
    function checkScoped(bytes32 policyId, address user, uint256 worstCaseCost, address target, bytes4 selector)
        external
        view
        returns (bool allowed, bytes32 reason)
    {
        return _check(policyId, user, worstCaseCost, target, selector, true);
    }

    /// @dev Split into `_checkBudgets` / `_checkWindows` /
    ///      `_checkScopedCaps`: a single function body holding the
    ///      registration struct, all six parameters, and the nested
    ///      mapping reads overflowed solc's stack ("stack too deep",
    ///      LValue.cpp:51). Same checks in the same order, flatter stack.
    function _check(
        bytes32 policyId,
        address user,
        uint256 worstCaseCost,
        address target,
        bytes4 selector,
        bool scoped
    ) internal view returns (bool allowed, bytes32 reason) {
        PolicyRegistration memory reg = _registrations[policyId];
        // Not registered => the engine does not govern this policy.
        if (!reg.registered) return (true, REASON_OK);
        if (frozenGlobal) return (false, REASON_FROZEN_GLOBAL);
        if (frozenSponsor[reg.sponsor]) return (false, REASON_FROZEN_SPONSOR);
        if (frozenPolicy[policyId]) return (false, REASON_FROZEN_POLICY);

        // Max spend per op (engine-level; the policy's own
        // maxSpendPerTx still binds via the paymaster).
        if (_exceeds(policyMaxSpendPerOp[policyId], 0, 0, worstCaseCost)) {
            return (false, REASON_MAX_SPEND_PER_OP);
        }
        // Sergeant 2b: reservations-never policies skip the
        // policy-scoped committed pools (provably zero, see header).
        bool never = reg.reservationsNever;
        (bool ok, bytes32 why) = _checkBudgets(policyId, user, worstCaseCost, reg.sponsor, reg.appId, never);
        if (!ok) return (false, why);
        // Windows (per user, then per sponsor).
        (ok, why) = _checkWindows(policyId, user, worstCaseCost, reg.sponsor, never);
        if (!ok) return (false, why);
        // Concurrency. The policy-level count is zero by construction
        // under reservations-never; the SPONSOR-level count is shared
        // with other policies and always binds.
        if (!never) {
            uint256 maxConc = maxConcurrentReservations[policyId];
            if (maxConc != 0 && liveReservations[policyId][user] >= maxConc) {
                return (false, REASON_CONCURRENT_RESERVATIONS);
            }
        }
        uint256 sponsorMaxConc = sponsorMaxConcurrentReservations[reg.sponsor];
        if (sponsorMaxConc != 0 && sponsorLiveReservations[reg.sponsor] >= sponsorMaxConc) {
            return (false, REASON_SPONSOR_CONCURRENT_RESERVATIONS);
        }
        // Per-target / per-selector caps (scoped checks only).
        if (scoped) {
            (ok, why) = _checkScopedCaps(policyId, target, selector, worstCaseCost, never);
            if (!ok) return (false, why);
        }
        return (true, REASON_OK);
    }

    /// @notice Sponsor / app / policy / user budget levels (§2, 2–5).
    /// @dev Skip-if-unset guards: the registry reads (`getPolicySpent`,
    ///      `getUserSpent`) are external calls and are only made when
    ///      the level's cap is actually configured. An unconfigured
    ///      level costs (almost) nothing on the hot path.
    function _checkBudgets(
        bytes32 policyId,
        address user,
        uint256 worstCaseCost,
        address sponsor,
        bytes32 appId,
        bool never
    )
        internal
        view
        returns (bool allowed, bytes32 reason)
    {
        // Sponsor-global budget: engine-owned spent + committed.
        uint256 cap = sponsorBudgetCap[sponsor];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_sponsorSpentStored[sponsor].stored);
            uint256 committed = _committedSponsor[sponsor];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_SPONSOR_BUDGET);
        }
        // Application budget.
        if (appId != bytes32(0)) {
            cap = appBudgetCap[appId];
            if (cap != 0) {
                uint256 spent = _decodeSpent(_appSpentStored[appId].stored);
                uint256 committed = _committedApp[appId];
                uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
                if (total > cap) return (false, REASON_APP_BUDGET);
            }
        }
        // Per-policy budget: registry authoritative spent + committed.
        cap = policyBudgetCap[policyId];
        if (cap != 0) {
            uint256 spent = _registryPolicySpent(policyId);
            uint256 committed = never ? 0 : _committedPolicy[policyId];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_POLICY_BUDGET);
        }
        // Per-user total cap: registry authoritative spent + committed.
        cap = userCap[policyId][user];
        if (cap != 0) {
            uint256 spent = _registryUserSpent(policyId, user);
            uint256 committed = never ? 0 : _committedUser[policyId][user];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_USER_CAP);
        }
        return (true, REASON_OK);
    }

    /// @notice Per-target / per-selector spend caps (§2, 14–15).
    function _checkScopedCaps(bytes32 policyId, address target, bytes4 selector, uint256 worstCaseCost, bool never)
        internal
        view
        returns (bool allowed, bytes32 reason)
    {
        if (target != address(0)) {
            uint256 cap = targetCap[policyId][target];
            if (cap != 0) {
                uint256 spent = _decodeSpent(_targetSpentStored[policyId][target].stored);
                uint256 committed = never ? 0 : _committedTarget[policyId][target];
                uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
                if (total > cap) return (false, REASON_TARGET_CAP);
            }
        }
        if (selector != bytes4(0)) {
            uint256 cap = selectorCap[policyId][selector];
            if (cap != 0) {
                uint256 spent = _decodeSpent(_selectorSpentStored[policyId][selector].stored);
                uint256 committed = never ? 0 : _committedSelector[policyId][selector];
                uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
                if (total > cap) return (false, REASON_SELECTOR_CAP);
            }
        }
        return (true, REASON_OK);
    }

    /// @notice Daily / weekly / monthly windows, per user then per
    ///         sponsor. Daily USER spend is registry-derived; weekly /
    ///         monthly user buckets and all sponsor buckets are
    ///         engine-owned (stored epochs — see the header note).
    /// @dev Written with one window per guarded block and locals
    ///         reassigned per window: the pre-refactor version (six
    ///         nested `_exceeds` calls in one function) hit solc's
    ///         "stack too deep" (LValue.cpp:51). Same checks, same
    ///         reason codes, flatter stack.
    function _checkWindows(bytes32 policyId, address user, uint256 worstCaseCost, address sponsor, bool never)
        internal
        view
        returns (bool allowed, bytes32 reason)
    {
        (bool ok, bytes32 why) = _checkUserWindows(policyId, user, worstCaseCost, never);
        if (!ok) return (false, why);
        return _checkSponsorWindows(sponsor, worstCaseCost, never);
    }

    function _checkUserWindows(bytes32 policyId, address user, uint256 worstCaseCost, bool never)
        internal
        view
        returns (bool allowed, bytes32 reason)
    {
        uint256 cap = userWindowCaps[policyId][user][WINDOW_DAILY];
        if (cap != 0) {
            uint256 spent = _registryDailySpent(policyId, user);
            uint256 committed = never ? 0 : _committedUserWindow[policyId][user][WINDOW_DAILY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_DAILY_WINDOW);
        }
        cap = userWindowCaps[policyId][user][WINDOW_WEEKLY];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_userWindowSpent[policyId][user][WINDOW_WEEKLY][currentWeek].stored);
            uint256 committed = never ? 0 : _committedUserWindow[policyId][user][WINDOW_WEEKLY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_WEEKLY_WINDOW);
        }
        cap = userWindowCaps[policyId][user][WINDOW_MONTHLY];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_userWindowSpent[policyId][user][WINDOW_MONTHLY][currentMonth].stored);
            uint256 committed = never ? 0 : _committedUserWindow[policyId][user][WINDOW_MONTHLY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_MONTHLY_WINDOW);
        }
        return (true, REASON_OK);
    }

    function _checkSponsorWindows(address sponsor, uint256 worstCaseCost, bool /* never */)
        internal
        view
        returns (bool allowed, bytes32 reason)
    {
        uint256 cap = sponsorWindowCaps[sponsor][WINDOW_DAILY];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_sponsorWindowSpent[sponsor][WINDOW_DAILY][currentDay].stored);
            uint256 committed = _committedSponsorWindow[sponsor][WINDOW_DAILY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_SPONSOR_DAILY_WINDOW);
        }
        cap = sponsorWindowCaps[sponsor][WINDOW_WEEKLY];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_sponsorWindowSpent[sponsor][WINDOW_WEEKLY][currentWeek].stored);
            uint256 committed = _committedSponsorWindow[sponsor][WINDOW_WEEKLY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_SPONSOR_WEEKLY_WINDOW);
        }
        cap = sponsorWindowCaps[sponsor][WINDOW_MONTHLY];
        if (cap != 0) {
            uint256 spent = _decodeSpent(_sponsorWindowSpent[sponsor][WINDOW_MONTHLY][currentMonth].stored);
            uint256 committed = _committedSponsorWindow[sponsor][WINDOW_MONTHLY];
            uint256 total = _addCapped(_addCapped(spent, committed), worstCaseCost);
            if (total > cap) return (false, REASON_SPONSOR_MONTHLY_WINDOW);
        }
        return (true, REASON_OK);
    }

    /// @notice True if `spent + committed + worstCaseCost` exceeds a
    ///         configured cap. `cap == 0` means unset (never exceeds).
    function _exceeds(uint256 cap, uint256 spent, uint256 committed, uint256 worstCaseCost)
        internal
        pure
        returns (bool)
    {
        if (cap == 0) return false;
        return _addCapped(_addCapped(spent, committed), worstCaseCost) > cap;
    }

    // ---- Registry-derived reads (fail-closed on unreadable registry) ----
    // The registry is immutable and trusted (same trust model as the
    // defender's registry reads). A reverting read reverts the check —
    // the defender wraps `check` in try/catch and fails closed, so a
    // revert here can only deny, never admit.

    function _registryPolicySpent(bytes32 policyId) internal view returns (uint256) {
        return registry.getPolicySpent(policyId);
    }

    function _registryUserSpent(bytes32 policyId, address user) internal view returns (uint256) {
        return registry.getUserSpent(policyId, user);
    }

    function _registryDailySpent(bytes32 policyId, address user) internal view returns (uint256) {
        return registry.getDailySpent(policyId, user);
    }

    /// @notice Saturating add (caps at type(uint256).max instead of
    ///         reverting). Spent counters only grow by real settled
    ///         amounts, so saturation is unreachable in practice; it
    ///         exists so a pathological cap (type(uint256).max) can
    ///         never turn a comparison into a revert.
    function _addCapped(uint256 a, uint256 b) internal pure returns (uint256) {
        unchecked {
            uint256 c = a + b;
            return c < a ? type(uint256).max : c;
        }
    }

    // ============ Reservations ============

    /// @notice Commit `amount` (worst-case) against every applicable
    ///         level for (policyId, user) — configured or not (Round 6
    ///         F-R4-1: a cap set after reserve must bind this
    ///         reservation; committing only configured levels left it
    ///         invisible to the new cap). Reserve is not stipend-bound,
    ///         so the extra cold SSTOREs are paid by the reserver, not
    ///         by the validation/settlement hot paths. The reservation id is
    ///         caller-chosen (conventionally the UserOp hash, matching
    ///         `SponsorshipReservation`, so the two ledgers can be
    ///         correlated off-chain). Caller must be an authorized
    ///         reserver, the policy's sponsor, or an admin. The scoped
    ///         check runs first: a reservation that would breach any
    ///         cap (including per-target/selector and concurrency) is
    ///         refused, so committed totals can never exceed the caps
    ///         by construction.
    function reserve(
        bytes32 reservationId,
        bytes32 policyId,
        address user,
        uint256 amount,
        address target,
        bytes4 selector,
        uint256 expiresAt
    ) external returns (bool) {
        PolicyRegistration memory reg = _requireRegistered(policyId);
        if (reg.reservationsNever) revert ReservationsNever(policyId);
        if (!isReserver[msg.sender] && msg.sender != reg.sponsor && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotReserver(msg.sender);
        }
        // Phase 8.5.84 (S1): a zero-amount or zero-user reservation
        // commits nothing yet consumes a live-reservation slot
        // (concurrency griefing by an authorized reserver) and
        // permanently burns the reservation id. Reject both, as
        // SponsorshipReservation.reserve already does.
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (_reservations[reservationId].status != ReservationStatus.None) {
            revert ReservationAlreadyExists(reservationId);
        }
        // forge-lint: disable-next-line(block-timestamp)
        if (expiresAt <= block.timestamp) revert ReservationExpiryInPast(reservationId);
        // Scoped check: amount is the worst case this reservation commits.
        (bool ok, bytes32 reason) = _check(policyId, user, amount, target, selector, true);
        if (!ok) {
            if (reason == REASON_CONCURRENT_RESERVATIONS) {
                revert ConcurrentReservationsExceeded(policyId, user);
            }
            if (reason == REASON_SPONSOR_CONCURRENT_RESERVATIONS) {
                revert SponsorConcurrentReservationsExceeded(reg.sponsor);
            }
            if (reason == REASON_MAX_SPEND_PER_OP) revert AmountExceedsMaxSpendPerOp(amount, policyMaxSpendPerOp[policyId]);
            if (reason == REASON_TARGET_CAP) revert TargetCapExceeded(target, amount, targetCap[policyId][target]);
            if (reason == REASON_SELECTOR_CAP) {
                revert SelectorCapExceeded(selector, amount, selectorCap[policyId][selector]);
            }
            // Any other cap breach refuses the reservation. The exact
            // failing level is carried in the error (and is visible
            // via `checkScoped` off-chain before reserving).
            revert QuotaExceeded(reason);
        }
        uint256 bitmap = _allLevelsBitmap(reg, target, selector);
        _applyCommitted(policyId, user, reg, reg.sponsor, amount, target, selector, bitmap, true);
        _reservations[reservationId] = Reservation({
            policyId: policyId,
            user: user,
            reserver: msg.sender,
            amount: amount,
            target: target,
            selector: selector,
            expiresAt: expiresAt,
            status: ReservationStatus.Active,
            sponsor: reg.sponsor,
            capBitmap: bitmap
        });
        liveReservations[policyId][user] += 1;
        _registrations[policyId].totalLive += 1;
        sponsorLiveReservations[reg.sponsor] += 1;
        emit Reserved(reservationId, policyId, user, amount, target, selector, expiresAt);
        return true;
    }

    /// @notice Release an active reservation without settling it (frees
    ///         the committed amounts). Caller must be the reserver, the
    ///         user, the policy's sponsor, or an admin.
    function release(bytes32 reservationId) external {
        Reservation storage r = _reservations[reservationId];
        if (r.status == ReservationStatus.None) revert ReservationNotFound(reservationId);
        if (r.status != ReservationStatus.Active) revert ReservationNotActive(reservationId);
        PolicyRegistration memory reg = _registrations[r.policyId];
        if (
            msg.sender != r.reserver && msg.sender != r.user && msg.sender != reg.sponsor
                && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)
        ) revert ReservationWrongOwner(reservationId);
        _uncommit(r, reg);
        r.status = ReservationStatus.Released;
        liveReservations[r.policyId][r.user] -= 1;
        _registrations[r.policyId].totalLive -= 1;
        // Reservation-time sponsor (QE-1/QE-5): the live count was
        // incremented against it at reserve time.
        sponsorLiveReservations[r.sponsor] -= 1;
        emit ReservationReleased(reservationId, r.policyId, r.user);
    }

    /// @notice Release an EXPIRED reservation (permissionless — anyone
    ///         may sweep expired reservations, same pattern as
    ///         `SponsorshipReservation.releaseExpired`). A live
    ///         reservation cannot be expired by this call.
    function releaseExpired(bytes32 reservationId) external {
        Reservation storage r = _reservations[reservationId];
        if (r.status == ReservationStatus.None) revert ReservationNotFound(reservationId);
        if (r.status != ReservationStatus.Active) revert ReservationNotActive(reservationId);
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp <= r.expiresAt) revert ReservationNotActive(reservationId);
        PolicyRegistration memory reg = _registrations[r.policyId];
        _uncommit(r, reg);
        r.status = ReservationStatus.Expired;
        liveReservations[r.policyId][r.user] -= 1;
        _registrations[r.policyId].totalLive -= 1;
        // Reservation-time sponsor (QE-1/QE-5).
        sponsorLiveReservations[r.sponsor] -= 1;
        emit ReservationExpired(reservationId, r.policyId, r.user);
    }

    /// @notice Settle a reservation: convert its committed amount to
    ///         spent at the SETTLED amount (<= reserved worst case).
    ///         Caller must be an authorized consumer (the settlement
    ///         feed) or an admin. The FULL committed amount is
    ///         released and only the settled amount is recorded as
    ///         spent (exact accounting — see the header note); the
    ///         unspent headroom was never spent.
    function consumeReservation(bytes32 reservationId, uint256 settledAmount) external {
        Reservation storage r = _reservations[reservationId];
        if (r.status == ReservationStatus.None) revert ReservationNotFound(reservationId);
        if (r.status != ReservationStatus.Active) revert ReservationNotActive(reservationId);
        if (!isConsumer[msg.sender] && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotConsumer(msg.sender);
        }
        // QE-14: the settled amount can never exceed the reserved
        // worst case — a larger value is a consumer bug, and recording
        // it would inflate spent past what was ever committed.
        if (settledAmount > r.amount) revert SettledExceedsReserved(settledAmount, r.amount);
        PolicyRegistration memory reg = _registrations[r.policyId];
        // Convert: committed -= reserved, spent += settled (both for
        // the full hierarchy; the leftover committed stays). Both use
        // the reservation-time snapshot (QE-1).
        _uncommit(r, reg);
        _spendBitmap(r.policyId, r.user, reg, settledAmount, r.target, r.selector, r.capBitmap, r.sponsor, false);
        r.status = ReservationStatus.Consumed;
        liveReservations[r.policyId][r.user] -= 1;
        _registrations[r.policyId].totalLive -= 1;
        // Reservation-time sponsor (QE-1/QE-5).
        sponsorLiveReservations[r.sponsor] -= 1;
        emit ReservationConsumed(reservationId, r.policyId, r.user, settledAmount);
    }

    // ============ Settlement feed ============

    /// @notice Record settled spend (called by the authorized consumer —
    ///         the defender's `recordSpend` — once per executed op).
    ///         BOOKKEEPING ONLY: never reverts for an in-range amount
    ///         (cap checks happen at validation). Auto-releases
    ///         committed reservations for (policy, user) up to `amount`
    ///         (aggregate level only — individual reservation records
    ///         are NOT touched here; their own expiry/release still
    ///         applies, and `consumeReservation` is the exact path).
    ///         Updates ONLY ledgers whose caps are configured, so an
    ///         unconfigured engine costs ~0 extra gas and the realistic
    ///         configuration fits the registry's 150k forward stipend.
    ///         Round 6 residual (deliberate): unreserved spend settled
    ///         here while a level is unconfigured is not recorded at
    ///         that level; reservation-path spend always is (see the
    ///         header note). If a cap was set after reserve but before
    ///         this call, the spend IS recorded and the committed pool
    ///         auto-releases, because the bitmap reads current caps.
    function consume(bytes32 policyId, address user, uint256 amount, address target, bytes4 selector) external {
        if (!isConsumer[msg.sender] && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotConsumer(msg.sender);
        }
        PolicyRegistration memory reg = _registrations[policyId];
        if (!reg.registered) return; // nothing configured: no-op, not an error
        // Round 4 (S1) gas: one cap-bitmap computation shared by the
        // spend and auto-release legs (previously each re-read all
        // twelve cap slots). No external call runs between the two
        // legs, so the snapshot cannot go stale mid-consume and the
        // accounting is byte-for-byte the previous behaviour.
        uint256 bitmap = _currentCapBitmap(policyId, user, reg, target, selector);
        _spendBitmap(policyId, user, reg, amount, target, selector, bitmap, reg.sponsor, false);
        // Auto-release committed amounts up to the settled amount
        // (aggregate counters; see the header semantics note).
        // Sergeant 2b: under reservations-never the policy-scoped
        // committed pools are provably zero, so only the shared
        // sponsor/app pools auto-release (exactly as before for them).
        uint256 releaseBitmap = reg.reservationsNever
            ? bitmap & (CAP_SPONSOR_BUDGET | CAP_APP_BUDGET)
            : bitmap;
        _applyCommitted(policyId, user, reg, reg.sponsor, amount, target, selector, releaseBitmap, false);
        emit Consumed(policyId, user, amount);
    }

    // ============ Reads ============

    /// @notice Committed (reserved, unsettled) amount at the sponsor level.
    function committedSponsor(address sponsor) external view returns (uint256) {
        return _committedSponsor[sponsor];
    }

    function committedApp(bytes32 appId) external view returns (uint256) {
        return _committedApp[appId];
    }

    function committedPolicy(bytes32 policyId) external view returns (uint256) {
        return _committedPolicy[policyId];
    }

    function committedUser(bytes32 policyId, address user) external view returns (uint256) {
        return _committedUser[policyId][user];
    }

    function committedUserWindow(bytes32 policyId, address user, uint8 windowKind) external view returns (uint256) {
        return _committedUserWindow[policyId][user][windowKind];
    }

    function committedSponsorWindow(address sponsor, uint8 windowKind) external view returns (uint256) {
        return _committedSponsorWindow[sponsor][windowKind];
    }

    /// @notice Committed (reserved, unsettled) amount at the per-target
    ///         level. Round 6 (F-R4-3 observability): previously this
    ///         pool was observable only indirectly via `checkScoped`,
    ///         so a stranded cross-target commitment (F-R4-3) could not
    ///         be read directly by monitors/SDK.
    function committedTarget(bytes32 policyId, address target) external view returns (uint256) {
        return _committedTarget[policyId][target];
    }

    /// @notice Committed (reserved, unsettled) amount at the
    ///         per-selector level (Round 6, F-R4-3 observability).
    function committedSelector(bytes32 policyId, bytes4 selector) external view returns (uint256) {
        return _committedSelector[policyId][selector];
    }

    function userWindowSpent(bytes32 policyId, address user, uint8 windowKind, uint256 epoch)
        external
        view
        returns (uint256)
    {
        return _decodeSpent(_userWindowSpent[policyId][user][windowKind][epoch].stored);
    }

    function sponsorWindowSpent(address sponsor, uint8 windowKind, uint256 epoch) external view returns (uint256) {
        return _decodeSpent(_sponsorWindowSpent[sponsor][windowKind][epoch].stored);
    }

    /// @notice Sponsor-global spent (wei). Same ABI as the former
    ///         public mapping; decodes the sentinel encoding.
    function sponsorSpent(address sponsor) external view returns (uint256) {
        return _decodeSpent(_sponsorSpentStored[sponsor].stored);
    }

    /// @notice Application spent (wei), sentinel-decoded.
    function appSpent(bytes32 appId) external view returns (uint256) {
        return _decodeSpent(_appSpentStored[appId].stored);
    }

    /// @notice Per-target spent per policy (wei), sentinel-decoded.
    function targetSpent(bytes32 policyId, address target) external view returns (uint256) {
        return _decodeSpent(_targetSpentStored[policyId][target].stored);
    }

    /// @notice Per-selector spent per policy (wei), sentinel-decoded.
    function selectorSpent(bytes32 policyId, bytes4 selector) external view returns (uint256) {
        return _decodeSpent(_selectorSpentStored[policyId][selector].stored);
    }

    /// @notice Remaining headroom at every level for (policyId, user)
    ///         against a hypothetical worst-case cost of 0 — i.e. the
    ///         currently unspent, uncommitted headroom. `type(uint256).max`
    ///         means "unbounded at this level". For the validation
    ///         decision use `check` (it also applies concurrency and
    ///         freeze); this is a monitoring / SDK read.
    /// @dev Delegates to two internal helpers: the seven return slots
    ///         plus the registration struct plus the window-cap arrays
    ///         overflowed solc's stack in a single function body
    ///         ("stack too deep", LValue.cpp:51). Same values, flatter stack.
    function remaining(bytes32 policyId, address user)
        external
        view
        returns (
            uint256 sponsorRemaining,
            uint256 appRemaining,
            uint256 policyRemaining,
            uint256 userRemaining,
            uint256 dailyRemaining,
            uint256 weeklyRemaining,
            uint256 monthlyRemaining
        )
    {
        PolicyRegistration memory reg = _registrations[policyId];
        if (!reg.registered) {
            return (
                type(uint256).max,
                type(uint256).max,
                type(uint256).max,
                type(uint256).max,
                type(uint256).max,
                type(uint256).max,
                type(uint256).max
            );
        }
        (sponsorRemaining, appRemaining, policyRemaining, userRemaining) =
            _remainingBudgets(policyId, user, reg);
        (dailyRemaining, weeklyRemaining, monthlyRemaining) = _remainingUserWindows(policyId, user);
    }

    function _remainingBudgets(bytes32 policyId, address user, PolicyRegistration memory reg)
        internal
        view
        returns (
            uint256 sponsorRemaining,
            uint256 appRemaining,
            uint256 policyRemaining,
            uint256 userRemaining
        )
    {
        sponsorRemaining = _remainingCap(
            sponsorBudgetCap[reg.sponsor],
            _addCapped(_decodeSpent(_sponsorSpentStored[reg.sponsor].stored), _committedSponsor[reg.sponsor])
        );
        if (reg.appId == bytes32(0)) {
            appRemaining = type(uint256).max;
        } else {
            appRemaining = _remainingCap(
                appBudgetCap[reg.appId], _addCapped(_decodeSpent(_appSpentStored[reg.appId].stored), _committedApp[reg.appId])
            );
        }
        policyRemaining = _remainingCap(
            policyBudgetCap[policyId],
            _addCapped(_registryPolicySpent(policyId), _committedPolicy[policyId])
        );
        userRemaining = _remainingCap(
            userCap[policyId][user],
            _addCapped(_registryUserSpent(policyId, user), _committedUser[policyId][user])
        );
    }

    function _remainingUserWindows(bytes32 policyId, address user)
        internal
        view
        returns (uint256 dailyRemaining, uint256 weeklyRemaining, uint256 monthlyRemaining)
    {
        dailyRemaining = _remainingCap(
            userWindowCaps[policyId][user][WINDOW_DAILY],
            _addCapped(_registryDailySpent(policyId, user), _committedUserWindow[policyId][user][WINDOW_DAILY])
        );
        weeklyRemaining = _remainingCap(
            userWindowCaps[policyId][user][WINDOW_WEEKLY],
            _addCapped(
                _decodeSpent(_userWindowSpent[policyId][user][WINDOW_WEEKLY][currentWeek].stored),
                _committedUserWindow[policyId][user][WINDOW_WEEKLY]
            )
        );
        monthlyRemaining = _remainingCap(
            userWindowCaps[policyId][user][WINDOW_MONTHLY],
            _addCapped(
                _decodeSpent(_userWindowSpent[policyId][user][WINDOW_MONTHLY][currentMonth].stored),
                _committedUserWindow[policyId][user][WINDOW_MONTHLY]
            )
        );
    }

    function _remainingCap(uint256 cap, uint256 used) internal pure returns (uint256) {
        if (cap == 0) return type(uint256).max;
        return used >= cap ? 0 : cap - used;
    }

    function reservation(bytes32 reservationId) external view returns (Reservation memory) {
        return _reservations[reservationId];
    }

    // ============ Internal accounting ============

    /// @notice Sentinel decode (Sergeant 2b): stored 0 = never warmed
    ///         (actual 0), stored n >= 1 = actual n - 1, except stored
    ///         type(uint256).max decodes to max (saturation point: an
    ///         actual of max - 1 also encodes to stored max and reads
    ///         back max — conservative by 1 wei within 1 wei of 2^256,
    ///         unreachable with real settled amounts, and the
    ///         fail-closed direction). The +1 offset keeps warmed
    ///         slots nonzero so settlement writes are
    ///         nonzero->nonzero SSTOREs; accounting is otherwise
    ///         unchanged.
    function _decodeSpent(uint256 stored) internal pure returns (uint256) {
        if (stored == 0) return 0;
        if (stored == type(uint256).max) return type(uint256).max;
        return stored - 1;
    }

    /// @notice Warm one sentinel-encoded spent slot (0 -> 1). No-op
    ///         once warmed or once real spend landed. Accounting-
    ///         neutral by construction (both decode to actual 0).
    function _warm(SpentSlot storage slot) internal {
        if (slot.stored == 0) slot.stored = 1;
    }

    /// @notice Add settled spend to a sentinel-encoded slot, saturating
    ///         at type(uint256).max actual (stored max, decodes max).
    function _addSpent(SpentSlot storage slot, uint256 amount) internal {
        uint256 actual = _addCapped(_decodeSpent(slot.stored), amount);
        slot.stored = actual == type(uint256).max ? type(uint256).max : actual + 1;
    }

    /// @notice Saturating subtraction (never below zero). Used by
    ///         `_uncommit` / `_autoRelease`: the committed counters are
    ///         AGGREGATE pools, and another op's settlement (via
    ///         `consume`'s `_autoRelease`) may already have drawn the
    ///         pool below one reservation's full amount — a checked
    ///         subtraction would panic and brick the reservation
    ///         (Phase 8.5.77, S1 QE-1).
    function _subCapped(uint256 a, uint256 b) internal pure returns (uint256) {
        return a > b ? a - b : 0;
    }

    /// @notice The set of accounting levels currently CONFIGURED for
    ///         (policyId, user). Round 6: used ONLY by the aggregate
    ///         `consume()` feed (stipend-bounded; see header). The
    ///         reservation path uses `_allLevelsBitmap` instead, so a
    ///         cap configured after reserve still binds the reservation
    ///         (F-R4-1).
    function _currentCapBitmap(
        bytes32 policyId,
        address user,
        PolicyRegistration memory reg,
        address target,
        bytes4 selector
    ) internal view returns (uint256 bitmap) {
        if (sponsorBudgetCap[reg.sponsor] != 0) bitmap |= CAP_SPONSOR_BUDGET;
        if (reg.appId != bytes32(0) && appBudgetCap[reg.appId] != 0) bitmap |= CAP_APP_BUDGET;
        if (policyBudgetCap[policyId] != 0) bitmap |= CAP_POLICY_BUDGET;
        if (userCap[policyId][user] != 0) bitmap |= CAP_USER;
        if (userWindowCaps[policyId][user][WINDOW_DAILY] != 0) bitmap |= CAP_USER_DAILY;
        if (userWindowCaps[policyId][user][WINDOW_WEEKLY] != 0) bitmap |= CAP_USER_WEEKLY;
        if (userWindowCaps[policyId][user][WINDOW_MONTHLY] != 0) bitmap |= CAP_USER_MONTHLY;
        if (sponsorWindowCaps[reg.sponsor][WINDOW_DAILY] != 0) bitmap |= CAP_SPONSOR_DAILY;
        if (sponsorWindowCaps[reg.sponsor][WINDOW_WEEKLY] != 0) bitmap |= CAP_SPONSOR_WEEKLY;
        if (sponsorWindowCaps[reg.sponsor][WINDOW_MONTHLY] != 0) bitmap |= CAP_SPONSOR_MONTHLY;
        if (target != address(0) && targetCap[policyId][target] != 0) bitmap |= CAP_TARGET;
        if (selector != bytes4(0) && selectorCap[policyId][selector] != 0) bitmap |= CAP_SELECTOR;
    }

    /// @notice Every accounting level applicable to a reservation,
    ///         configured or not (Round 6, F-R4-1). A level is
    ///         inapplicable only when its key does not exist: no app
    ///         binding (`appId == 0`), or the reservation carries no
    ///         target / selector — those scoped levels cannot commit
    ///         against a key the reservation does not name, so a scoped
    ///         cap set later binds only reservations that named that
    ///         target/selector (documented residual).
    function _allLevelsBitmap(PolicyRegistration memory reg, address target, bytes4 selector)
        internal
        pure
        returns (uint256 bitmap)
    {
        bitmap = CAP_SPONSOR_BUDGET | CAP_POLICY_BUDGET | CAP_USER | CAP_USER_DAILY | CAP_USER_WEEKLY
            | CAP_USER_MONTHLY | CAP_SPONSOR_DAILY | CAP_SPONSOR_WEEKLY | CAP_SPONSOR_MONTHLY;
        if (reg.appId != bytes32(0)) bitmap |= CAP_APP_BUDGET;
        if (target != address(0)) bitmap |= CAP_TARGET;
        if (selector != bytes4(0)) bitmap |= CAP_SELECTOR;
    }

    /// @notice Remove a reservation's FULL committed amount (called by
    ///         `release` / `releaseExpired` / `consumeReservation`).
    /// @dev Reads the reservation-time `capBitmap` (never the current
    ///      caps) and subtracts saturating: the committed counters are
    ///      aggregate pools, so another op's settlement may already
    ///      have drawn the pool below this reservation's amount, and
    ///      a cap change between reserve and release must not panic
    ///      (Phase 8.5.77, S1 QE-1). Sponsor-level counters use the
    ///      reservation-time sponsor (`r.sponsor`); the app binding
    ///      is immutable, so `reg.appId` is still correct.
    function _uncommit(Reservation storage r, PolicyRegistration memory reg) internal {
        _applyCommitted(r.policyId, r.user, reg, r.sponsor, r.amount, r.target, r.selector, r.capBitmap, false);
    }

    // Round 4 (S1): the former `_spend` wrapper was inlined into
    // `consume()` so spend + auto-release share one bitmap snapshot.
    // No-reservation path semantics unchanged: the bitmap reflects
    // CURRENT caps, so a cap toggled between two `consume()` calls
    // records spend only while configured — the reservation path
    // (`consumeReservation` + `_spendBitmap`) is the exact one; see
    // QUOTA_ENGINE_SPEC.md §10 and the S1 QE-1 note.

    /// @notice Add `amount` to every SPENT counter in `bitmap` (called
    ///         by `consumeReservation` with the reservation-time
    ///         snapshot — Round 6: every applicable level, so settled
    ///         spend is recorded even if the cap was unconfigured at
    ///         reserve time, set afterwards, or unset before settlement
    ///         — and by `consume` with the current-cap bitmap).
    ///         `sponsor` is the reservation-time sponsor.
    ///         Policy / user / daily-user spent are registry-derived
    ///         and deliberately NOT written here, so the
    ///         CAP_POLICY_BUDGET / CAP_USER / CAP_USER_DAILY bits are
    ///         intentionally no-ops in this function.
    function _spendBitmap(
        bytes32 policyId,
        address user,
        PolicyRegistration memory reg,
        uint256 amount,
        address target,
        bytes4 selector,
        uint256 bitmap,
        address sponsor,
        bool warmOnly
    ) internal {
        if ((bitmap & CAP_SPONSOR_BUDGET) != 0) _spendOrWarm(_sponsorSpentStored[sponsor], amount, warmOnly);
        if ((bitmap & CAP_APP_BUDGET) != 0) _spendOrWarm(_appSpentStored[reg.appId], amount, warmOnly);
        if ((bitmap & CAP_USER_WEEKLY) != 0) {
            _spendOrWarm(_userWindowSpent[policyId][user][WINDOW_WEEKLY][currentWeek], amount, warmOnly);
        }
        if ((bitmap & CAP_USER_MONTHLY) != 0) {
            _spendOrWarm(_userWindowSpent[policyId][user][WINDOW_MONTHLY][currentMonth], amount, warmOnly);
        }
        if ((bitmap & CAP_SPONSOR_DAILY) != 0) {
            _spendOrWarm(_sponsorWindowSpent[sponsor][WINDOW_DAILY][currentDay], amount, warmOnly);
        }
        if ((bitmap & CAP_SPONSOR_WEEKLY) != 0) {
            _spendOrWarm(_sponsorWindowSpent[sponsor][WINDOW_WEEKLY][currentWeek], amount, warmOnly);
        }
        if ((bitmap & CAP_SPONSOR_MONTHLY) != 0) {
            _spendOrWarm(_sponsorWindowSpent[sponsor][WINDOW_MONTHLY][currentMonth], amount, warmOnly);
        }
        if ((bitmap & CAP_TARGET) != 0) _spendOrWarm(_targetSpentStored[policyId][target], amount, warmOnly);
        if ((bitmap & CAP_SELECTOR) != 0) _spendOrWarm(_selectorSpentStored[policyId][selector], amount, warmOnly);
    }

    function _spendOrWarm(SpentSlot storage slot, uint256 amount, bool warmOnly) internal {
        if (warmOnly) _warm(slot);
        else _addSpent(slot, amount);
    }

    /// @notice Apply `amount` to every committed counter in `bitmap`:
    ///         `add` commits (reserve, checked addition); otherwise
    ///         saturating-subtracts (release/expire/consumeReservation
    ///         full uncommit, and `consume`'s aggregate auto-release of
    ///         min(committed, amount) — the same operation). Sponsor
    ///         pools key on `sponsor` (reservation-time sponsor for
    ///         uncommit, registration sponsor otherwise); the app pool
    ///         keys on the immutable `reg.appId`. One walker for all
    ///         three callers (Sergeant 2b size budget) — semantics are
    ///         exactly the former _commit/_uncommit/_autoReleaseBitmap.
    function _applyCommitted(
        bytes32 policyId,
        address user,
        PolicyRegistration memory reg,
        address sponsor,
        uint256 amount,
        address target,
        bytes4 selector,
        uint256 bitmap,
        bool add
    ) internal {
        if ((bitmap & CAP_SPONSOR_BUDGET) != 0) _applyOne(_committedSponsor, sponsor, amount, add);
        if ((bitmap & CAP_APP_BUDGET) != 0) _applyOne(_committedApp, reg.appId, amount, add);
        if ((bitmap & CAP_POLICY_BUDGET) != 0) _applyOne(_committedPolicy, policyId, amount, add);
        if ((bitmap & CAP_USER) != 0) _applyOne(_committedUser[policyId], user, amount, add);
        if ((bitmap & CAP_USER_DAILY) != 0) _applyOne(_committedUserWindow[policyId][user], WINDOW_DAILY, amount, add);
        if ((bitmap & CAP_USER_WEEKLY) != 0) _applyOne(_committedUserWindow[policyId][user], WINDOW_WEEKLY, amount, add);
        if ((bitmap & CAP_USER_MONTHLY) != 0) {
            _applyOne(_committedUserWindow[policyId][user], WINDOW_MONTHLY, amount, add);
        }
        if ((bitmap & CAP_SPONSOR_DAILY) != 0) _applyOne(_committedSponsorWindow[sponsor], WINDOW_DAILY, amount, add);
        if ((bitmap & CAP_SPONSOR_WEEKLY) != 0) _applyOne(_committedSponsorWindow[sponsor], WINDOW_WEEKLY, amount, add);
        if ((bitmap & CAP_SPONSOR_MONTHLY) != 0) {
            _applyOne(_committedSponsorWindow[sponsor], WINDOW_MONTHLY, amount, add);
        }
        if ((bitmap & CAP_TARGET) != 0) _applyOne(_committedTarget[policyId], target, amount, add);
        if ((bitmap & CAP_SELECTOR) != 0) _applyOne(_committedSelector[policyId], selector, amount, add);
    }

    // Key-typed overloads (Solidity has no generic mapping references);
    // each is one slot derivation + the shared arithmetic below.
    function _applyOne(mapping(address => uint256) storage pool, address key, uint256 amount, bool add) internal {
        pool[key] = _applied(pool[key], amount, add);
    }

    function _applyOne(mapping(bytes32 => uint256) storage pool, bytes32 key, uint256 amount, bool add) internal {
        pool[key] = _applied(pool[key], amount, add);
    }

    function _applyOne(mapping(uint8 => uint256) storage pool, uint8 key, uint256 amount, bool add) internal {
        pool[key] = _applied(pool[key], amount, add);
    }

    function _applyOne(mapping(bytes4 => uint256) storage pool, bytes4 key, uint256 amount, bool add) internal {
        pool[key] = _applied(pool[key], amount, add);
    }

    function _applied(uint256 current, uint256 amount, bool add) internal pure returns (uint256) {
        if (add) return current + amount;
        return current > amount ? current - amount : 0;
    }
}
