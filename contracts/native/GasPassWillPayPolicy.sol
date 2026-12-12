// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IGasPassWillPayPolicy} from "./IGasPassWillPayPolicy.sol";

/// @title GasPassWillPayPolicy
/// @notice Thin, original native-sponsorship policy adapter (Phase
///         8.5.97): applies GasPass quota concepts — per-user budget,
///         per-selector caps, target allowlist, per-transaction reserve
///         cap, sponsor-wide global cap, freeze — to the Pharos native
///         sponsored-transaction path (type 0x53), complementing the
///         ERC-4337 paymaster core. Isolated: it touches no existing
///         production contract and is imported by none of them.
///
/// @dev DESIGN / HONESTY BOUNDARIES (read first):
///      1. This contract holds NO funds and pays NO gas. It is a policy
///         gate + accounting ledger. On the native path the actual
///         payer is the protocol / ChallengeSponsor-style sponsor
///         account; this adapter is what a sponsor (or its relayer /
///         preflight tooling) consults and records against before
///         submitting a type-0x53 transaction. Wiring to a live native
///         payer is documented in docs/NATIVE_WILLPAY_ADAPTER.md and is
///         NOT executed here: deployment is not performed, and live
///         native funding is organizer-gated, so no live native
///         sponsorship is claimed.
///      2. "willPay" is GasPass terminology, not a Pharos primitive
///         (docs/PHAROS_COMPATIBILITY.md §3). Decision codes 0/8/9 match
///         behaviour observed live against ChallengeSponsor; codes
///         1..6 are GasPass-local extensions (see interface header).
///      3. Reserve semantics mirror the observed native path: the full
///         reserve (gasLimit * maxFeePerGas) is consumed upfront and
///         kept even if the target call reverts. Hence consume-then-
///         settle with no refund path — a refund function would model
///         behaviour the native path does not have.
///      4. Fail-closed defaults: a user with no granted budget has zero
///         remaining and is rejected (code 9); the target allowlist,
///         when enabled, denies unlisted targets; freeze blocks all.
///      5. No external calls, no ETH handling, no callbacks: the only
///         state transitions are owner/operator/guardian-gated ledger
///         updates, so there is no reentrancy surface.
///      6. All amounts are wei; gas is in gas units; fees are wei/gas.
///
///      Check order in checkPayment (first match wins, documented so
///      callers can explain outcomes deterministically):
///        6 invalid request (zero user/target/gasLimit/maxFeePerGas)
///        1 frozen (global or per-user)
///        8 gasLimit above the native bound (parity)
///        2 target not allowlisted (only when allowlist enabled)
///        3 selector cap exceeded
///        4 per-transaction reserve cap exceeded
///        9 insufficient budget, user or global (parity)
///        0 approved (parity)
contract GasPassWillPayPolicy is IGasPassWillPayPolicy {
    // ------------------------------------------------------------------
    // Decision codes. 0/8/9: observed ChallengeSponsor parity.
    // 1..6: GasPass-local extensions, never claimed as upstream codes.
    // ------------------------------------------------------------------
    uint8 public constant DECISION_APPROVED = 0;
    uint8 public constant DECISION_FROZEN = 1; // local
    uint8 public constant DECISION_TARGET_NOT_ALLOWED = 2; // local
    uint8 public constant DECISION_SELECTOR_CAP_EXCEEDED = 3; // local
    uint8 public constant DECISION_PER_TX_CAP_EXCEEDED = 4; // local
    // 5 reserved (unused) so local codes never collide with a future
    // documented upstream assignment without a deliberate renumber.
    uint8 public constant DECISION_INVALID_REQUEST = 6; // local
    uint8 public constant DECISION_GAS_LIMIT_TOO_HIGH = 8; // parity
    uint8 public constant DECISION_INSUFFICIENT_BUDGET = 9; // parity

    /// @notice Native sponsored-transaction gas bound observed live:
    ///         gasLimit 300,000 passes, 300,001 returns Decision 8.
    uint256 public constant MAX_NATIVE_GAS_LIMIT = 300_000;

    // ------------------------------------------------------------------
    // Roles. Owner = sponsor/admin. Operators record consumption and
    // settlement (e.g. the sponsor's relayer). Guardians can only
    // FREEZE — a kill-switch role that cannot move budgets and cannot
    // lift a freeze (mirrors GasPassPaymaster F-GUARD-1 /
    // SelfDefendingController: guardian trips, owner resets; a
    // compromised guardian must not undo an owner-placed freeze).
    // ------------------------------------------------------------------
    // Packing: owner + both policy bools share one storage slot, so the
    // check path pays one cold SLOAD for all three.
    address public owner;
    bool public frozen;
    bool public targetAllowlistEnabled;
    address public pendingOwner;
    mapping(address => bool) public isOperator;
    mapping(address => bool) public isGuardian;

    // ------------------------------------------------------------------
    // Policy configuration + ledger.
    // ------------------------------------------------------------------
    mapping(address => bool) public userFrozen;

    /// @notice Sponsor-wide remaining budget (wei). The binding cap is
    ///         min(user remaining, global remaining): granting users
    ///         more than the global budget never over-commits the
    ///         sponsor, because every consume checks both.
    uint256 public globalRemaining;
    uint256 public globalGrantedTotal;
    uint256 public globalConsumedTotal;

    /// @notice Per-transaction reserve cap (wei). 0 = no per-tx cap
    ///         beyond the gas bound and budgets.
    uint256 public perTxReserveCap;

    /// @notice targetAllowlistEnabled (declared with owner above for
    ///         slot packing): when true, only allowlisted targets may be
    ///         sponsored (deny-by-default); when false, any target passes
    ///         this check (selector caps and budgets still apply).
    mapping(address => bool) public targetAllowed;

    /// @notice Per-selector per-transaction reserve cap (wei).
    ///         selectorCapSet distinguishes "no cap" from "cap of 0"
    ///         (a zero cap deliberately blocks the selector entirely).
    mapping(bytes4 => uint256) public selectorCap;
    mapping(bytes4 => bool) public selectorCapSet;

    struct UserLedger {
        uint256 remaining;
        uint256 grantedTotal;
        uint256 consumedTotal;
    }

    mapping(address => UserLedger) private _users;

    struct Reservation {
        address user;
        uint256 reserve;
        bool settled;
        bool executionSucceeded;
    }

    mapping(uint256 => Reservation) private _reservations;
    uint256 public nextReservationId; // first id issued is 1; 0 = none

    /// @notice Accounting split proving reserve-kept-on-revert: both
    ///         totals only ever increase; settlement never refunds.
    uint256 public consumedOnSuccessTotal;
    uint256 public consumedOnRevertTotal;

    // ------------------------------------------------------------------
    // Events / errors.
    // ------------------------------------------------------------------
    event OwnershipTransferStarted(address indexed owner, address indexed pendingOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OperatorSet(address indexed operator, bool enabled);
    event GuardianSet(address indexed guardian, bool enabled);
    event FrozenSet(bool frozen, address indexed by);
    event UserFrozenSet(address indexed user, bool frozen, address indexed by);
    event GlobalBudgetAdded(uint256 amount, uint256 globalRemaining);
    event UserBudgetGranted(address indexed user, uint256 amount, uint256 userRemaining);
    event UserBudgetRevoked(address indexed user, uint256 revokedAmount);
    event PerTxReserveCapSet(uint256 cap);
    event TargetAllowlistEnabledSet(bool enabled);
    event TargetAllowedSet(address indexed target, bool allowed);
    event SelectorCapSet(bytes4 indexed selector, uint256 cap);
    event SelectorCapCleared(bytes4 indexed selector);
    event ReserveConsumed(
        uint256 indexed reservationId,
        address indexed user,
        address indexed target,
        bytes4 selector,
        uint256 gasLimit,
        uint256 maxFeePerGas,
        uint256 reserve
    );
    event ReservationSettled(
        uint256 indexed reservationId, address indexed user, uint256 reserve, bool executionSucceeded
    );

    error NotOwner();
    error NotPendingOwner();
    error NotOperator();
    error NotGuardianOrOwner();
    error ZeroAddress();
    error ZeroAmount();
    error PaymentNotApproved(uint8 code, uint256 shortfall);
    error UnknownReservation(uint256 reservationId);
    error ReservationAlreadySettled(uint256 reservationId);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyOperator() {
        if (!isOperator[msg.sender]) revert NotOperator();
        _;
    }

    /// @param sponsor Initial owner (the sponsor administering policy).
    /// @param initialGlobalBudget Sponsor-wide budget in wei (may be 0;
    ///        top up later with addGlobalBudget).
    /// @param initialPerTxReserveCap Per-tx reserve cap in wei
    ///        (0 = no per-tx cap beyond gas bound and budgets).
    constructor(address sponsor, uint256 initialGlobalBudget, uint256 initialPerTxReserveCap) {
        if (sponsor == address(0)) revert ZeroAddress();
        owner = sponsor;
        globalRemaining = initialGlobalBudget;
        globalGrantedTotal = initialGlobalBudget;
        perTxReserveCap = initialPerTxReserveCap;
        nextReservationId = 1;
        emit OwnershipTransferred(address(0), sponsor);
    }

    // ------------------------------------------------------------------
    // Role administration (owner only; two-step ownership transfer so a
    // typo cannot brick the policy).
    // ------------------------------------------------------------------
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        address previous = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTransferred(previous, msg.sender);
    }

    function setOperator(address operator, bool enabled) external onlyOwner {
        if (operator == address(0)) revert ZeroAddress();
        isOperator[operator] = enabled;
        emit OperatorSet(operator, enabled);
    }

    function setGuardian(address guardian, bool enabled) external onlyOwner {
        if (guardian == address(0)) revert ZeroAddress();
        isGuardian[guardian] = enabled;
        emit GuardianSet(guardian, enabled);
    }

    // ------------------------------------------------------------------
    // Freeze: guardian or owner may freeze; only the owner may
    // unfreeze. Freeze blocks new consumption; already-consumed
    // reservations can still settle (accounting only).
    // ------------------------------------------------------------------
    function setFrozen(bool frozen_) external {
        if (!frozen_ && msg.sender != owner) revert NotOwner();
        if (msg.sender != owner && !isGuardian[msg.sender]) revert NotGuardianOrOwner();
        frozen = frozen_;
        emit FrozenSet(frozen_, msg.sender);
    }

    function setUserFrozen(address user, bool frozen_) external {
        if (!frozen_ && msg.sender != owner) revert NotOwner();
        if (msg.sender != owner && !isGuardian[msg.sender]) revert NotGuardianOrOwner();
        if (user == address(0)) revert ZeroAddress();
        userFrozen[user] = frozen_;
        emit UserFrozenSet(user, frozen_, msg.sender);
    }

    // ------------------------------------------------------------------
    // Budgets (owner only). Grants increase remaining; revocation zeroes
    // a user's remaining without touching consumed history. There is no
    // way to decrease the global remaining except consumption — the
    // sponsor-wide cap is a commitment, not a dial (freeze instead).
    // ------------------------------------------------------------------
    function addGlobalBudget(uint256 amount) external onlyOwner {
        if (amount == 0) revert ZeroAmount();
        globalRemaining += amount;
        globalGrantedTotal += amount;
        emit GlobalBudgetAdded(amount, globalRemaining);
    }

    function grantUserBudget(address user, uint256 amount) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        UserLedger storage ledger = _users[user];
        ledger.remaining += amount;
        ledger.grantedTotal += amount;
        emit UserBudgetGranted(user, amount, ledger.remaining);
    }

    function revokeUserBudget(address user) external onlyOwner {
        if (user == address(0)) revert ZeroAddress();
        UserLedger storage ledger = _users[user];
        uint256 revoked = ledger.remaining;
        ledger.remaining = 0;
        emit UserBudgetRevoked(user, revoked);
    }

    // ------------------------------------------------------------------
    // Caps / allowlist (owner only).
    // ------------------------------------------------------------------
    function setPerTxReserveCap(uint256 cap) external onlyOwner {
        perTxReserveCap = cap;
        emit PerTxReserveCapSet(cap);
    }

    function setTargetAllowlistEnabled(bool enabled) external onlyOwner {
        targetAllowlistEnabled = enabled;
        emit TargetAllowlistEnabledSet(enabled);
    }

    function setTargetAllowed(address target, bool allowed) external onlyOwner {
        if (target == address(0)) revert ZeroAddress();
        targetAllowed[target] = allowed;
        emit TargetAllowedSet(target, allowed);
    }

    /// @notice Set a per-selector reserve cap. A cap of 0 blocks the
    ///         selector entirely (any positive reserve exceeds it).
    function setSelectorCap(bytes4 selector, uint256 cap) external onlyOwner {
        selectorCap[selector] = cap;
        selectorCapSet[selector] = true;
        emit SelectorCapSet(selector, cap);
    }

    function clearSelectorCap(bytes4 selector) external onlyOwner {
        delete selectorCap[selector];
        selectorCapSet[selector] = false;
        emit SelectorCapCleared(selector);
    }

    // ------------------------------------------------------------------
    // Getters (explanation-friendly).
    // ------------------------------------------------------------------
    function remainingBudget(address user) external view override returns (uint256) {
        return _users[user].remaining;
    }

    function globalRemainingBudget() external view override returns (uint256) {
        return globalRemaining;
    }

    function userLedger(address user)
        external
        view
        returns (uint256 remaining, uint256 grantedTotal, uint256 consumedTotal)
    {
        UserLedger storage ledger = _users[user];
        return (ledger.remaining, ledger.grantedTotal, ledger.consumedTotal);
    }

    function reservation(uint256 reservationId)
        external
        view
        returns (address user, uint256 reserve, bool settled, bool executionSucceeded)
    {
        Reservation storage r = _reservations[reservationId];
        return (r.user, r.reserve, r.settled, r.executionSucceeded);
    }

    /// @notice Saturating reserve preview: gasLimit * maxFeePerGas,
    ///         clamped to type(uint256).max instead of overflowing.
    function previewReserve(uint256 gasLimit, uint256 maxFeePerGas) public pure returns (uint256) {
        if (gasLimit == 0 || maxFeePerGas == 0) return 0;
        if (maxFeePerGas > type(uint256).max / gasLimit) return type(uint256).max;
        return gasLimit * maxFeePerGas;
    }

    /// @notice All standing limits in one call, for preflight tooling.
    function limits()
        external
        view
        returns (
            uint256 maxGasLimit,
            uint256 perTxCap,
            uint256 globalRemaining_,
            bool frozen_,
            bool allowlistEnabled
        )
    {
        return (MAX_NATIVE_GAS_LIMIT, perTxReserveCap, globalRemaining, frozen, targetAllowlistEnabled);
    }

    // ------------------------------------------------------------------
    // Core check + consume + settle.
    // ------------------------------------------------------------------
    function checkPayment(
        address user,
        address target,
        bytes4 selector,
        uint256 gasLimit,
        uint256 maxFeePerGas
    ) public view override returns (Decision memory decision) {
        uint256 reserve = previewReserve(gasLimit, maxFeePerGas);
        uint256 userRemaining = _users[user].remaining;
        // Round 4 (S1) gas: cache each storage slot once. checkPayment
        // makes no external calls, so the cached values cannot go
        // stale and every returned field / decision code is identical.
        uint256 perTxCap = perTxReserveCap;
        bool selCapSet = selectorCapSet[selector];
        uint256 selCap = selCapSet ? selectorCap[selector] : 0;
        uint256 globalRem = globalRemaining;

        uint256 effectiveCap = type(uint256).max;
        if (perTxCap != 0 && perTxCap < effectiveCap) {
            effectiveCap = perTxCap;
        }
        if (selCapSet && selCap < effectiveCap) {
            effectiveCap = selCap;
        }

        decision = Decision({
            code: DECISION_APPROVED,
            reserve: reserve,
            shortfall: 0,
            userRemaining: userRemaining,
            globalRemaining: globalRem,
            effectiveCap: effectiveCap
        });

        if (user == address(0) || target == address(0) || gasLimit == 0 || maxFeePerGas == 0) {
            decision.code = DECISION_INVALID_REQUEST;
            return decision;
        }
        if (frozen || userFrozen[user]) {
            decision.code = DECISION_FROZEN;
            return decision;
        }
        if (gasLimit > MAX_NATIVE_GAS_LIMIT) {
            decision.code = DECISION_GAS_LIMIT_TOO_HIGH;
            return decision;
        }
        if (targetAllowlistEnabled && !targetAllowed[target]) {
            decision.code = DECISION_TARGET_NOT_ALLOWED;
            return decision;
        }
        if (selCapSet && reserve > selCap) {
            decision.code = DECISION_SELECTOR_CAP_EXCEEDED;
            decision.shortfall = reserve - selCap;
            return decision;
        }
        if (perTxCap != 0 && reserve > perTxCap) {
            decision.code = DECISION_PER_TX_CAP_EXCEEDED;
            decision.shortfall = reserve - perTxCap;
            return decision;
        }
        // Budget parity: exact edge (reserve == remaining) approves and
        // leaves zero; one wei over rejects with the exact shortfall.
        // The binding budget is the tighter of user and global.
        uint256 binding = userRemaining < globalRem ? userRemaining : globalRem;
        if (reserve > binding) {
            decision.code = DECISION_INSUFFICIENT_BUDGET;
            decision.shortfall = reserve - binding;
            return decision;
        }
        return decision;
    }

    function consumeReserve(
        address user,
        address target,
        bytes4 selector,
        uint256 gasLimit,
        uint256 maxFeePerGas
    ) external override onlyOperator returns (uint256 reservationId, uint256 reserve) {
        Decision memory decision = checkPayment(user, target, selector, gasLimit, maxFeePerGas);
        if (decision.code != DECISION_APPROVED) {
            revert PaymentNotApproved(decision.code, decision.shortfall);
        }
        reserve = decision.reserve;

        UserLedger storage ledger = _users[user];
        ledger.remaining -= reserve;
        ledger.consumedTotal += reserve;
        globalRemaining -= reserve;
        globalConsumedTotal += reserve;

        reservationId = nextReservationId++;
        _reservations[reservationId] =
            Reservation({user: user, reserve: reserve, settled: false, executionSucceeded: false});

        emit ReserveConsumed(reservationId, user, target, selector, gasLimit, maxFeePerGas, reserve);
    }

    function settleReservation(uint256 reservationId, bool executionSucceeded)
        external
        override
        onlyOperator
    {
        Reservation storage r = _reservations[reservationId];
        if (r.user == address(0)) revert UnknownReservation(reservationId);
        if (r.settled) revert ReservationAlreadySettled(reservationId);
        r.settled = true;
        r.executionSucceeded = executionSucceeded;
        // No refund either way — the native reserve is kept on revert.
        if (executionSucceeded) {
            consumedOnSuccessTotal += r.reserve;
        } else {
            consumedOnRevertTotal += r.reserve;
        }
        emit ReservationSettled(reservationId, r.user, r.reserve, executionSucceeded);
    }
}
