// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISponsor, ISponsorRegistry, ISponsorRegistryView} from "./ISponsor.sol";

/// @title GasPassNativeSponsor
/// @notice Registration-ready, ABI-compatible native sponsor (Gap 4,
///         2026-12-12): implements `ISponsor.willPay(PaymentContext)
///         returns (bool)` (selector 0x1e0cf379) plus the
///         ChallengeSponsor-shaped `checkPayment` preview, applying
///         GasPass quota discipline — per-sender budget, per-transaction
///         reserve cap, per-selector caps, deny-by-default target
///         allowlist, multi-call/value/payerData policy, freeze — to the
///         Pharos native sponsored-transaction path (type 0x53).
///         Additive only: the deployed parity-only ledger
///         `GasPassWillPayPolicy` (0x044636D5c9C8c1d8061FACBBa4722183f3242DfA)
///         is untouched and no existing contract imports this one.
///
/// @dev DESIGN / HONESTY BOUNDARIES (read first):
///      1. DEPLOYED 2026-12-12 at
///         0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 with SponsorRegistry
///         cap 10 gwei set and source verified; organizer-funded
///         2026-12-13: 205 PROS locked in SponsorRegistry after
///         source/bytecode review, and the live type-0x53
///         boundary+control proof executed the same evening (sender
///         delta 0 wei on both), leaving 204.999772581 PROS locked
///         (= 205 - 0.000227419 proof fees, wei-exact) with sender
///         budgets back to 0 (fail-closed). The SponsorRegistry
///         lifecycle IS wired (organizer email 2026-12-12; starter
///         kit v0.20.0): owner-only `setVaultMaxGasPrice` /
///         `fundAndLock` / `requestVaultExit` / `claimVaultExit` /
///         `sweepNative` plus payable `receive()`, because the
///         registry keys every lifecycle call by msg.sender = this
///         contract. The vault stays active until judging ends; the
///         remaining PROS then return to the Event Treasury. This
///         NatSpec update is comment-only: the deployed contract and
///         its logic are untouched (a recompile differs only in the
///         source-metadata hash). See
///         `docs/NATIVE_WILLPAY_ADAPTER.md` and
///         `docs/BOUNDARY_PROOF.md` section 3.
///      2. ABI provenance is documented in `ISponsor.sol`: the
///         PaymentContext tuple is evidenced live via ChallengeSponsor
///         `checkPayment`; `willPay(...) returns (bool)` comes from the
///         repo research report (selector re-derived and matching). No
///         primary Pharos `willPay` source is in this repo.
///      3. PER-SENDER-ONLY WRITES on the `willPay` path: approval writes
///         only the sender's ledger slot and the sender's nonce-consumed
///         slot. There is deliberately NO global-budget slot write (the
///         old ledger's global counter would serialize sponsored
///         transactions under parallel execution). The sponsor-wide bound
///         is (a) the sum of per-sender grants the owner issues and
///         (b) the protocol-side locked balance, neither of which needs
///         a hot global slot here. Config reads (caps/allowlist/freeze)
///         are read-only on this path.
///      4. DETERMINISM: the decision depends only on the context and
///         stored policy — no block timestamp/hash/number, no external
///         calls on the `willPay`/`checkPayment` path. The registry
///         views are exposed as separate read-only helpers and are never
///         consulted inside the decision.
///      5. CALLER MODEL (starter kit v0.20.0): the node calls
///         `willPay` as the recovered sender, so by
///         default only `msg.sender == ctx.sender` may consume. The
///         owner may instead set `protocolCaller` if a different
///         caller is ever confirmed. In that case the owner should
///         also set `senderCallerAllowed = false` (protocol-only
///         mode). NOTE: with the confirmed node-calls-as-sender
///         model, sender-calling must stay enabled or no real
///         sponsored transaction can consume:
///         otherwise the sender could call `willPay` directly and
///         pre-burn a (nonce, budget) pair outside any real sponsored
///         transaction, desyncing this ledger from the protocol-side
///         locked balance. Disabling sender-calling without a
///         protocolCaller, or clearing the protocolCaller while
///         sender-calling is disabled, reverts — no configuration
///         bricks `willPay` for every caller. Anyone may preview via
///         `checkPayment`. This stops a stranger draining another
///         sender's ledger budget by replaying their context.
///      6. REPLAY: a consumed (sender, nonce) pair can never consume
///         again, whatever calls/fee the replay carries. Nonces may be
///         consumed out of order (parallel submission), each exactly once.
///      7. RESERVE KEPT ON REVERT: `willPay` deducts the full reserve
///         upfront; there is no refund path. `settle` only records the
///         execution outcome for accounting (operator-only), mirroring
///         the observed native semantics.
///      8. FAIL-CLOSED defaults: no grant = zero budget = Decision 9;
///         allowlist enabled = unlisted target denied; non-empty
///         `payerData` denied until the owner explicitly allows it
///         (its semantics are unverified); call value denied above the
///         configured per-transaction value cap (default 0, matching
///         the evidenced ChallengeSponsor policy of value 0).
///      9. Decision codes 0/8/9 are observed ChallengeSponsor parity.
///         Codes 1/2/3/4/6/7 are GasPass-local extensions, labelled
///         local everywhere; code 5 stays reserved/unused.
///
///      Check order in checkPayment (first match wins):
///        6 invalid request (wrong chain, zero sender, zero gas/fee,
///          priority fee above fee cap, no calls, too many calls,
///          zero target, value above cap, payerData not allowed)
///        1 frozen (global or per-sender)
///        8 gasLimit above the native bound 300,000 (parity)
///        7 nonce already consumed (replay)
///        2 target not allowlisted (only when allowlist enabled)
///        3 selector cap exceeded (any call)
///        4 per-transaction reserve cap exceeded
///        9 insufficient sender budget (parity)
///        0 approved (parity)
contract GasPassNativeSponsor is ISponsor {
    uint8 public constant DECISION_APPROVED = 0;
    uint8 public constant DECISION_FROZEN = 1; // local
    uint8 public constant DECISION_TARGET_NOT_ALLOWED = 2; // local
    uint8 public constant DECISION_SELECTOR_CAP_EXCEEDED = 3; // local
    uint8 public constant DECISION_PER_TX_CAP_EXCEEDED = 4; // local
    // 5 reserved (unused), as in GasPassWillPayPolicy.
    uint8 public constant DECISION_INVALID_REQUEST = 6; // local
    uint8 public constant DECISION_NONCE_ALREADY_CONSUMED = 7; // local
    uint8 public constant DECISION_GAS_LIMIT_TOO_HIGH = 8; // parity
    uint8 public constant DECISION_INSUFFICIENT_BUDGET = 9; // parity

    /// @notice Native bound observed live: 300,000 passes, 300,001 -> 8.
    uint64 public constant MAX_NATIVE_GAS_LIMIT = 300_000;

    /// @notice Chain this sponsor serves (688689 for Pharos Atlantic).
    ///         Immutable so the decision never depends on deployment
    ///         context beyond construction; tests pass their chain id.
    uint256 public immutable expectedChainId;

    // Roles: owner administers policy; guardian only freezes; operator
    // only records settlement outcomes. None of them can consume another
    // sender's budget through willPay (caller model, note 5 above).
    address public owner;
    bool public frozen;
    bool public targetAllowlistEnabled;
    bool public payerDataAllowed;
    address public pendingOwner;
    mapping(address => bool) public isOperator;
    mapping(address => bool) public isGuardian;

    /// @notice Confirmed protocol/registry caller, if the organizers
    ///         state willPay is not called as the sender. Zero (default)
    ///         = sender-only consumption.
    address public protocolCaller;

    /// @notice Whether the sender itself may consume via willPay.
    ///         Default true (node-calls-as-sender model). Set false
    ///         once a protocolCaller is confirmed, so consumption can
    ///         only happen through the protocol path.
    bool public senderCallerAllowed = true;

    /// @notice SponsorRegistry for lifecycle calls and read-only
    ///         status helpers. Never read inside the
    ///         willPay/checkPayment decision (determinism). Repointing
    ///         is blocked while funds are locked / an exit is pending
    ///         in the current registry (see setSponsorRegistry).
    address public sponsorRegistry;

    /// @dev Reentrancy latch for native-value exits (claim/sweep).
    ///      Never touched on the willPay path.
    bool private _nativeExitLocked;

    mapping(address => bool) public senderFrozen;

    /// @notice Per-transaction reserve cap in wei; 0 = none beyond the
    ///         gas bound and the sender budget.
    uint256 public perTxReserveCap;

    /// @notice Per-transaction total call-value cap in wei. Default 0:
    ///         any value-bearing call is invalid until the owner raises
    ///         it (sponsorship covers gas, not value).
    uint256 public perTxValueCap;

    /// @notice Maximum calls per sponsored transaction. Default 1,
    ///         matching the evidenced ChallengeSponsor single-call
    ///         policy; the owner may raise it for multi-call batches.
    uint256 public maxCalls;

    mapping(address => bool) public targetAllowed;
    mapping(bytes4 => uint256) public selectorCap;
    mapping(bytes4 => bool) public selectorCapSet;

    struct SenderLedger {
        uint256 remaining;
        uint256 grantedTotal;
        uint256 consumedTotal;
        uint256 consumedOnSuccessTotal;
        uint256 consumedOnRevertTotal;
    }

    mapping(address => SenderLedger) private _senders;

    struct Consumption {
        uint256 reserve;
        bool consumed;
        bool settled;
        bool executionSucceeded;
    }

    /// @dev Per-sender replay/settlement records: writes touch only the
    ///      consuming sender's slots.
    mapping(address => mapping(uint64 => Consumption)) private _consumptions;

    event OwnershipTransferStarted(address indexed owner, address indexed pendingOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event OperatorSet(address indexed operator, bool enabled);
    event GuardianSet(address indexed guardian, bool enabled);
    event FrozenSet(bool frozen, address indexed by);
    event SenderFrozenSet(address indexed sender, bool frozen, address indexed by);
    event SenderBudgetGranted(address indexed sender, uint256 amount, uint256 senderRemaining);
    event SenderBudgetRevoked(address indexed sender, uint256 revokedAmount);
    event PerTxReserveCapSet(uint256 cap);
    event PerTxValueCapSet(uint256 cap);
    event MaxCallsSet(uint256 maxCalls);
    event PayerDataAllowedSet(bool allowed);
    event TargetAllowlistEnabledSet(bool enabled);
    event TargetAllowedSet(address indexed target, bool allowed);
    event SelectorCapSet(bytes4 indexed selector, uint256 cap);
    event SelectorCapCleared(bytes4 indexed selector);
    event ProtocolCallerSet(address indexed protocolCaller);
    event SenderCallerAllowedSet(bool allowed);
    event SponsorRegistrySet(address indexed sponsorRegistry);
    event VaultMaxGasPriceSet(uint256 maxGasPrice);
    event VaultFunded(uint256 amount);
    event VaultExitRequested(uint256 amount);
    event VaultExitClaimed(uint256 claimedAmount, uint256 sweptAmount);
    event NativeSwept(address indexed to, uint256 amount);
    event WillPayApproved(
        address indexed sender, uint64 indexed nonce, uint256 gasLimit, uint256 maxFeePerGas, uint256 reserve
    );
    event WillPayRejected(address indexed sender, uint64 indexed nonce, uint8 decision, uint256 reserve);
    event ConsumptionSettled(address indexed sender, uint64 indexed nonce, uint256 reserve, bool executionSucceeded);

    error NotOwner();
    error NotPendingOwner();
    error NotOperator();
    error NotGuardianOrOwner();
    error ZeroAddress();
    error ZeroAmount();
    error ZeroChainId();
    error UnknownConsumption(address sender, uint64 nonce);
    error ConsumptionAlreadySettled(address sender, uint64 nonce);
    error RegistryNotSet();
    error RegistryHasLockedFunds();
    error TransferFailed();
    error ReentrantNativeExit();
    error NoAuthorizedCaller();
    error BatchLengthMismatch();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @param sponsor Initial owner (the sponsor administering policy).
    /// @param chainId_ Chain served (688689 on Pharos Atlantic).
    /// @param initialPerTxReserveCap Per-tx reserve cap in wei (0 = none).
    constructor(address sponsor, uint256 chainId_, uint256 initialPerTxReserveCap) {
        if (sponsor == address(0)) revert ZeroAddress();
        if (chainId_ == 0) revert ZeroChainId();
        owner = sponsor;
        expectedChainId = chainId_;
        perTxReserveCap = initialPerTxReserveCap;
        maxCalls = 1;
        emit OwnershipTransferred(address(0), sponsor);
    }

    // ------------------------------------------------------------------
    // Role administration (owner only; two-step ownership transfer).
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

    function setProtocolCaller(address protocolCaller_) external onlyOwner {
        // Zero restores sender-only consumption — but only while
        // sender-calling is allowed, else no caller could consume.
        if (protocolCaller_ == address(0) && !senderCallerAllowed) revert NoAuthorizedCaller();
        protocolCaller = protocolCaller_;
        emit ProtocolCallerSet(protocolCaller_);
    }

    /// @notice Enable/disable direct sender consumption. Disabling
    ///         requires a confirmed protocolCaller (protocol-only
    ///         mode); see caller-model note 5 in the header.
    function setSenderCallerAllowed(bool allowed) external onlyOwner {
        if (!allowed && protocolCaller == address(0)) revert NoAuthorizedCaller();
        senderCallerAllowed = allowed;
        emit SenderCallerAllowedSet(allowed);
    }

    /// @notice ERC-165: advertises ISponsor so a registry/protocol
    ///         probe can identify the interface. Generic surface
    ///         only — not a claim about any Pharos probing behaviour.
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 || interfaceId == type(ISponsor).interfaceId;
    }

    /// @notice Point lifecycle calls at a SponsorRegistry. Repointing
    ///         away from a registry that still holds this sponsor's
    ///         locked balance or a pending exit reverts: the funds
    ///         are keyed to this contract in THAT registry, and
    ///         repointing would orphan them (claim/withdraw would hit
    ///         the new registry). If the current registry's views
    ///         revert (e.g. a fat-fingered EOA before any funding),
    ///         repointing stays possible so the owner can recover.
    function setSponsorRegistry(address sponsorRegistry_) external onlyOwner {
        address current = sponsorRegistry;
        if (current != address(0) && sponsorRegistry_ != current && current.code.length != 0) {
            // Low-level staticcalls: a registry that does not answer
            // its views (wrong address, pre-funding) must not brick
            // repointing; only a verifiably non-zero locked/pending
            // balance blocks it.
            (bool okLocked, bytes memory lockedData) =
                current.staticcall(abi.encodeCall(ISponsorRegistryView.lockedBalanceOf, (address(this))));
            (bool okPending, bytes memory pendingData) =
                current.staticcall(abi.encodeCall(ISponsorRegistryView.withdrawalOf, (address(this))));
            uint256 lockedWei = okLocked && lockedData.length >= 32 ? abi.decode(lockedData, (uint256)) : 0;
            uint256 pendingWei = okPending && pendingData.length >= 64 ? abi.decode(pendingData, (uint256)) : 0;
            if (lockedWei != 0 || pendingWei != 0) revert RegistryHasLockedFunds();
        }
        sponsorRegistry = sponsorRegistry_;
        emit SponsorRegistrySet(sponsorRegistry_);
    }

    // ------------------------------------------------------------------
    // SponsorRegistry lifecycle (owner only). The registry keys every
    // mutating call by msg.sender, so these wrappers make THIS
    // contract the payer of record; the owner EOA calling the
    // registry directly would configure itself instead. Registry
    // reverts bubble unchanged. None of this is read inside
    // willPay/checkPayment (determinism note 4).
    // ------------------------------------------------------------------
    function _registry() internal view returns (ISponsorRegistry) {
        address registry = sponsorRegistry;
        if (registry == address(0)) revert RegistryNotSet();
        return ISponsorRegistry(registry);
    }

    /// @notice Set this sponsor's registry gas-price cap. Call BEFORE
    ///         locking funds: raising the cap also raises the water
    ///         level the locked balance must stay above (~200 PROS at
    ///         10 gwei, ~400 PROS at 20 gwei on Atlantic), and a
    ///         sponsored tx whose maxFeePerGas exceeds the cap is
    ///         rejected before inclusion. Zero passes through (it
    ///         effectively disables sponsorship at the registry;
    ///         `setFrozen` is the local equivalent).
    function setVaultMaxGasPrice(uint256 maxGasPrice) external onlyOwner {
        _registry().setMaxGasPrice(maxGasPrice);
        emit VaultMaxGasPriceSet(maxGasPrice);
    }

    /// @notice Lock `msg.value` in the registry for this sponsor
    ///         (self-funded path; organizers may instead `lockFor`
    ///         this contract directly for Track 1 funding).
    function fundAndLock() external payable onlyOwner {
        if (msg.value == 0) revert ZeroAmount();
        _registry().lockFor{value: msg.value}(address(this));
        emit VaultFunded(msg.value);
    }

    /// @notice Start a FULL exit: withdraws the entire locked balance
    ///         (the registry accepts nothing less). Sponsorship stops
    ///         protocol-side while the exit is pending, so the local
    ///         ledger freezes too — no willPay approval can burn
    ///         sender budget for a tx the registry will reject. The
    ///         owner unfreezes explicitly after claiming/re-funding.
    function requestVaultExit() external onlyOwner {
        ISponsorRegistry registry = _registry();
        uint256 amount = registry.lockedBalanceOf(address(this));
        if (amount == 0) revert ZeroAmount();
        registry.withdraw(amount);
        frozen = true;
        emit FrozenSet(true, msg.sender);
        emit VaultExitRequested(amount);
    }

    /// @notice Claim a matured exit (after the registry delay, 256
    ///         blocks on Atlantic) and sweep the proceeds — plus any
    ///         stray native balance — to the owner. If the owner
    ///         cannot receive native value the whole call reverts and
    ///         the exit stays claimable (transfer ownership first).
    function claimVaultExit() external onlyOwner {
        if (_nativeExitLocked) revert ReentrantNativeExit();
        _nativeExitLocked = true;
        uint256 balanceBefore = address(this).balance;
        _registry().claim(); // pays this contract via receive()
        uint256 claimed = address(this).balance - balanceBefore;
        uint256 swept = address(this).balance;
        if (swept != 0) {
            (bool ok,) = payable(owner).call{value: swept}("");
            if (!ok) revert TransferFailed();
        }
        _nativeExitLocked = false;
        emit VaultExitClaimed(claimed, swept);
    }

    /// @notice Sweep any native balance held by this contract (stray
    ///         transfers, post-claim residue) to `to`.
    function sweepNative(address payable to) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (_nativeExitLocked) revert ReentrantNativeExit();
        uint256 amount = address(this).balance;
        if (amount == 0) revert ZeroAmount();
        _nativeExitLocked = true;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        _nativeExitLocked = false;
        emit NativeSwept(to, amount);
    }

    /// @notice Receives registry claim proceeds (and any plain native
    ///         transfer; sweep with `sweepNative`). Deliberately
    ///         empty: no state write, no event, nothing that can fail
    ///         or serialize sponsored transactions.
    receive() external payable {}

    // ------------------------------------------------------------------
    // Freeze: guardian or owner may freeze; only the owner may
    // unfreeze (guardian only freezes — see role note above; mirrors
    // GasPassPaymaster F-GUARD-1). Blocks new consumption; settlement
    // of already-consumed nonces still records (accounting only).
    // ------------------------------------------------------------------
    function setFrozen(bool frozen_) external {
        if (!frozen_ && msg.sender != owner) revert NotOwner();
        if (msg.sender != owner && !isGuardian[msg.sender]) revert NotGuardianOrOwner();
        frozen = frozen_;
        emit FrozenSet(frozen_, msg.sender);
    }

    function setSenderFrozen(address sender, bool frozen_) external {
        if (!frozen_ && msg.sender != owner) revert NotOwner();
        if (msg.sender != owner && !isGuardian[msg.sender]) revert NotGuardianOrOwner();
        if (sender == address(0)) revert ZeroAddress();
        senderFrozen[sender] = frozen_;
        emit SenderFrozenSet(sender, frozen_, msg.sender);
    }

    // ------------------------------------------------------------------
    // Budgets and policy config (owner only).
    // ------------------------------------------------------------------
    function grantSenderBudget(address sender, uint256 amount) external onlyOwner {
        if (sender == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        SenderLedger storage ledger = _senders[sender];
        ledger.remaining += amount;
        ledger.grantedTotal += amount;
        emit SenderBudgetGranted(sender, amount, ledger.remaining);
    }

    /// @notice Atomic batch grant for registration-day configuration
    ///         (one transaction instead of one per sender). Any zero
    ///         sender/amount reverts the whole batch.
    function grantSenderBudgets(address[] calldata senders, uint256[] calldata amounts) external onlyOwner {
        if (senders.length != amounts.length) revert BatchLengthMismatch();
        for (uint256 i = 0; i < senders.length; i++) {
            address sender = senders[i];
            uint256 amount = amounts[i];
            if (sender == address(0)) revert ZeroAddress();
            if (amount == 0) revert ZeroAmount();
            SenderLedger storage ledger = _senders[sender];
            ledger.remaining += amount;
            ledger.grantedTotal += amount;
            emit SenderBudgetGranted(sender, amount, ledger.remaining);
        }
    }

    function revokeSenderBudget(address sender) external onlyOwner {
        if (sender == address(0)) revert ZeroAddress();
        SenderLedger storage ledger = _senders[sender];
        uint256 revoked = ledger.remaining;
        ledger.remaining = 0;
        emit SenderBudgetRevoked(sender, revoked);
    }

    function setPerTxReserveCap(uint256 cap) external onlyOwner {
        perTxReserveCap = cap;
        emit PerTxReserveCapSet(cap);
    }

    function setPerTxValueCap(uint256 cap) external onlyOwner {
        perTxValueCap = cap;
        emit PerTxValueCapSet(cap);
    }

    function setMaxCalls(uint256 maxCalls_) external onlyOwner {
        if (maxCalls_ == 0) revert ZeroAmount();
        maxCalls = maxCalls_;
        emit MaxCallsSet(maxCalls_);
    }

    function setPayerDataAllowed(bool allowed) external onlyOwner {
        payerDataAllowed = allowed;
        emit PayerDataAllowedSet(allowed);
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

    /// @notice Per-selector reserve cap; a cap of 0 blocks the selector.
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
    // Getters.
    // ------------------------------------------------------------------
    function remainingBudget(address sender) external view returns (uint256) {
        return _senders[sender].remaining;
    }

    function senderLedger(address sender)
        external
        view
        returns (
            uint256 remaining,
            uint256 grantedTotal,
            uint256 consumedTotal,
            uint256 consumedOnSuccessTotal,
            uint256 consumedOnRevertTotal
        )
    {
        SenderLedger storage ledger = _senders[sender];
        return (
            ledger.remaining,
            ledger.grantedTotal,
            ledger.consumedTotal,
            ledger.consumedOnSuccessTotal,
            ledger.consumedOnRevertTotal
        );
    }

    function consumption(address sender, uint64 nonce)
        external
        view
        returns (uint256 reserve, bool consumed, bool settled, bool executionSucceeded)
    {
        Consumption storage c = _consumptions[sender][nonce];
        return (c.reserve, c.consumed, c.settled, c.executionSucceeded);
    }

    /// @notice Saturating reserve preview: gasLimit * maxFeePerGas,
    ///         clamped to type(uint256).max instead of overflowing.
    function previewReserve(uint256 gasLimit, uint256 maxFeePerGas) public pure returns (uint256) {
        if (gasLimit == 0 || maxFeePerGas == 0) return 0;
        if (maxFeePerGas > type(uint256).max / gasLimit) return type(uint256).max;
        return gasLimit * maxFeePerGas;
    }

    /// @notice Read-only registry status for registration checks. Never
    ///         consulted inside the decision (determinism note 4).
    function registryStatus()
        external
        view
        returns (uint256 lockedBalance, uint256 maxGasPrice, uint256 withdrawDelayBlocks)
    {
        if (sponsorRegistry == address(0)) revert RegistryNotSet();
        ISponsorRegistryView registry = ISponsorRegistryView(sponsorRegistry);
        return (
            registry.lockedBalanceOf(address(this)),
            registry.maxGasPriceOf(address(this)),
            registry.getWithdrawDelayBlocks()
        );
    }

    /// @notice Full registry vault status incl. pending-exit state:
    ///         a non-zero `pendingExitWei` means this payer is exiting
    ///         and sponsors nothing new until claimed.
    function vaultStatus()
        external
        view
        returns (
            uint256 lockedWei,
            uint256 maxGasPriceWei,
            uint256 pendingExitWei,
            uint256 exitReadyBlock,
            uint256 withdrawDelayBlocks
        )
    {
        if (sponsorRegistry == address(0)) revert RegistryNotSet();
        ISponsorRegistryView registry = ISponsorRegistryView(sponsorRegistry);
        (pendingExitWei, exitReadyBlock) = registry.withdrawalOf(address(this));
        return (
            registry.lockedBalanceOf(address(this)),
            registry.maxGasPriceOf(address(this)),
            pendingExitWei,
            exitReadyBlock,
            registry.getWithdrawDelayBlocks()
        );
    }

    // ------------------------------------------------------------------
    // Core preview + willPay + settle.
    // ------------------------------------------------------------------
    function _selectorOf(bytes calldata data) internal pure returns (bytes4) {
        if (data.length < 4) return bytes4(0);
        return bytes4(data[:4]);
    }

    function checkPayment(PaymentContext calldata ctx)
        public
        view
        override
        returns (uint8 decision, uint256 reserveWei, uint256 remainingWei)
    {
        reserveWei = previewReserve(ctx.gasLimit, ctx.maxFeePerGas);
        remainingWei = _senders[ctx.sender].remaining;

        // 6 invalid request.
        if (
            ctx.chainId != expectedChainId || ctx.sender == address(0) || ctx.gasLimit == 0 || ctx.maxFeePerGas == 0
                || ctx.effectivePriorityFeePerGas > ctx.maxFeePerGas || ctx.calls.length == 0
                || ctx.calls.length > maxCalls || (!payerDataAllowed && ctx.payerData.length != 0)
        ) {
            return (DECISION_INVALID_REQUEST, reserveWei, remainingWei);
        }
        uint256 totalValue;
        // Round 4 (S1) gas: cache the calls length and each calldata
        // element; unchecked counter (bounded by maxCalls check
        // above). Decision order and codes are unchanged — the
        // precedence stack is pinned by Round4ContractsDeepening.
        uint256 nCalls = ctx.calls.length;
        for (uint256 i = 0; i < nCalls;) {
            Call calldata call = ctx.calls[i];
            if (call.to == address(0)) {
                return (DECISION_INVALID_REQUEST, reserveWei, remainingWei);
            }
            // Saturating add: any overflow exceeds every finite cap.
            totalValue = type(uint256).max - totalValue < call.value ? type(uint256).max : totalValue + call.value;
            unchecked {
                ++i;
            }
        }
        if (totalValue > perTxValueCap) {
            return (DECISION_INVALID_REQUEST, reserveWei, remainingWei);
        }
        // 1 frozen.
        if (frozen || senderFrozen[ctx.sender]) {
            return (DECISION_FROZEN, reserveWei, remainingWei);
        }
        // 8 gas bound (parity; precedes budget, as observed).
        if (ctx.gasLimit > MAX_NATIVE_GAS_LIMIT) {
            return (DECISION_GAS_LIMIT_TOO_HIGH, reserveWei, remainingWei);
        }
        // 7 replay.
        if (_consumptions[ctx.sender][ctx.nonce].consumed) {
            return (DECISION_NONCE_ALREADY_CONSUMED, reserveWei, remainingWei);
        }
        // 2 target allowlist / 3 selector caps, per call.
        bool allowlistOn = targetAllowlistEnabled;
        for (uint256 i = 0; i < nCalls;) {
            Call calldata call = ctx.calls[i];
            if (allowlistOn && !targetAllowed[call.to]) {
                return (DECISION_TARGET_NOT_ALLOWED, reserveWei, remainingWei);
            }
            bytes4 selector = _selectorOf(call.data);
            if (selectorCapSet[selector] && reserveWei > selectorCap[selector]) {
                return (DECISION_SELECTOR_CAP_EXCEEDED, reserveWei, remainingWei);
            }
            unchecked {
                ++i;
            }
        }
        // 4 per-transaction reserve cap.
        uint256 perTxCap = perTxReserveCap;
        if (perTxCap != 0 && reserveWei > perTxCap) {
            return (DECISION_PER_TX_CAP_EXCEEDED, reserveWei, remainingWei);
        }
        // 9 insufficient budget (parity): exact edge approves, +1 wei
        // of reserve rejects.
        if (reserveWei > remainingWei) {
            return (DECISION_INSUFFICIENT_BUDGET, reserveWei, remainingWei);
        }
        return (DECISION_APPROVED, reserveWei, remainingWei);
    }

    /// @inheritdoc ISponsor
    /// @dev Caller model: the sender itself (unless the owner disabled
    ///      sender-calling for protocol-only mode), or the
    ///      owner-confirmed `protocolCaller`, may consume. Any other caller gets false
    ///      with no state change (and no event carrying a fake decision:
    ///      the rejection is logged with the preview decision if the
    ///      context is otherwise invalid, else the local replay code is
    ///      NOT reused — see WillPayRejected decision semantics below).
    function willPay(PaymentContext calldata ctx) external override returns (bool approved) {
        (uint8 decision, uint256 reserve,) = checkPayment(ctx);
        bool callerAuthorized = (senderCallerAllowed && msg.sender == ctx.sender)
            || (protocolCaller != address(0) && msg.sender == protocolCaller);
        if (!callerAuthorized || decision != DECISION_APPROVED) {
            // For an unauthorized caller with an otherwise-approved
            // context, log decision 6 (invalid request: the request is
            // not valid from this caller). Preview callers still see the
            // pure policy decision from checkPayment.
            uint8 logged = decision == DECISION_APPROVED ? DECISION_INVALID_REQUEST : decision;
            emit WillPayRejected(ctx.sender, ctx.nonce, logged, reserve);
            return false;
        }
        // Per-sender-only writes: sender ledger + sender nonce record.
        SenderLedger storage ledger = _senders[ctx.sender];
        ledger.remaining -= reserve;
        ledger.consumedTotal += reserve;
        _consumptions[ctx.sender][ctx.nonce] =
            Consumption({reserve: reserve, consumed: true, settled: false, executionSucceeded: false});
        emit WillPayApproved(ctx.sender, ctx.nonce, ctx.gasLimit, ctx.maxFeePerGas, reserve);
        return true;
    }

    /// @notice Record execution outcome for a consumed nonce.
    /// @dev Operator-only, once per consumption, never refunds: the
    ///      reserve stays consumed on success and on revert alike.
    function settle(address sender, uint64 nonce, bool executionSucceeded) external {
        if (!isOperator[msg.sender]) revert NotOperator();
        Consumption storage c = _consumptions[sender][nonce];
        if (!c.consumed) revert UnknownConsumption(sender, nonce);
        if (c.settled) revert ConsumptionAlreadySettled(sender, nonce);
        c.settled = true;
        c.executionSucceeded = executionSucceeded;
        if (executionSucceeded) {
            _senders[sender].consumedOnSuccessTotal += c.reserve;
        } else {
            _senders[sender].consumedOnRevertTotal += c.reserve;
        }
        emit ConsumptionSettled(sender, nonce, c.reserve, executionSucceeded);
    }
}
