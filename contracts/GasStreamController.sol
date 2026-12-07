// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title GasStreamController
/// @notice Time-based quota streaming for GasPass (ARCHITECTURE.md §3.3).
/// @dev A stream accrues quota linearly at `accrualRatePerSecond` from
///      `startTime` until `endTime`, capped at `cap`. Accrual rounds DOWN
///      (floor), uses checked arithmetic (Solidity 0.8 default), and the
///      hard cap is enforced identically in the view path (`accruedQuota`)
///      and the spend path (`spendFromStream`) — Invariant IV.
///
///      Pause freezes accrual: time spent paused does not accrue, and
///      spending is blocked while paused. Cancel is terminal: remaining
///      accrued quota is forfeited. `spent` is monotonic — there is no
///      refund or top-up path that decreases it (Invariant VIII).
///
///      Only the registry (set by the owner) may call `spendFromStream`;
///      the registry is invoked from the paymaster's `postOp`. The
///      controller holds no funds and never authorizes sponsorship.
contract GasStreamController is Ownable, ReentrancyGuard {
    // ------------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------------

    /// @notice A single time-based quota stream.
    /// @param policyId            Policy this stream belongs to.
    /// @param user                User whose quota accrues in this stream.
    /// @param accrualRatePerSecond Quota units (wei of PHRS) accrued per second.
    /// @param cap                 Hard maximum accrued quota (Invariant IV).
    /// @param startTime           Accrual starts at this timestamp.
    /// @param endTime             Accrual stops at this timestamp.
    /// @param spent               Cumulative quota spent (monotonic, never decreases).
    /// @param paused              True while the stream is paused (accrual frozen).
    /// @param cancelled           True once cancelled (terminal).
    /// @param pausedAt            Timestamp the current pause began (0 if not paused).
    /// @param totalPaused         Accumulated paused seconds inside
    ///                            [startTime, endTime] from completed pauses.
    struct Stream {
        bytes32 policyId;
        address user;
        uint256 accrualRatePerSecond;
        uint256 cap;
        uint256 startTime;
        uint256 endTime;
        uint256 spent;
        bool paused;
        bool cancelled;
        uint256 pausedAt;
        uint256 totalPaused;
    }

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

    /// @notice Registry allowed to report spends (paymaster postOp path).
    address public registry;

    /// @notice Addresses allowed to call `spendFromStream`, besides the
    ///         registry. The paymaster reports stream spend DIRECTLY in
    ///         `postOp` (see below) and must be authorized here by the
    ///         owner; the registry is authorized automatically.
    /// @dev WHY: ARCHITECTURE.md §3.3 says `spendFromStream` is called
    ///      by "the registry (invoked from paymaster postOp)". Sergeant
    ///      1's `GasPassRegistry.recordSpend` has NO stream hook — it
    ///      records spend only in its own ledgers. So the wiring that
    ///      actually composes is: paymaster postOp calls
    ///      `registry.recordSpend` (base quota + tx counts) AND calls
    ///      `spendFromStream` here (stream quota) directly. The paymaster
    ///      splits each spend between the two ledgers (stream first,
    ///      base for the remainder) so the combined available quota is
    ///      exact — see `GasPassPaymaster.postOp`.
    mapping(address => bool) public authorizedSpenders;

    /// @notice Monotonic stream counter (used to derive unique stream IDs).
    uint256 public streamCounter;

    /// @notice streamId => Stream.
    mapping(bytes32 => Stream) private _streams;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event StreamCreated(
        bytes32 indexed streamId,
        bytes32 indexed policyId,
        address indexed user,
        uint256 accrualRatePerSecond,
        uint256 cap,
        uint256 startTime,
        uint256 endTime
    );
    event StreamSpent(bytes32 indexed streamId, uint256 amount, uint256 spentTotal, uint256 availableAfter);
    event StreamPaused(bytes32 indexed streamId);
    event StreamUnpaused(bytes32 indexed streamId, uint256 pausedSeconds);
    event StreamCancelled(bytes32 indexed streamId, uint256 forfeited);
    event RegistryUpdated(address indexed oldRegistry, address indexed newRegistry);
    event SpenderUpdated(address indexed spender, bool allowed);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    error ZeroCap();
    error ZeroRate();
    error InvalidTimeWindow();
    error StreamNotFound();
    error StreamIsPaused();
    error StreamIsCancelled();
    error StreamAlreadyPaused();
    error StreamNotPaused();
    error InsufficientAccruedQuota(uint256 available, uint256 requested);
    error CallerNotRegistry();

    // ------------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------------

    modifier onlySpender() {
        if (msg.sender != registry && !authorizedSpenders[msg.sender]) revert CallerNotRegistry();
        _;
    }

    // ------------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------------

    /// @param initialOwner Admin (sponsor/admin) that creates, pauses and
    ///        cancels streams and sets the registry address.
    /// @param registry_    Registry allowed to call `spendFromStream`.
    ///        May be address(0) and set later via `setRegistry`.
    constructor(address initialOwner, address registry_) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
        // address(0) is intentionally allowed: the registry can be wired
        // later via setRegistry (which enforces non-zero). The guard below
        // makes that explicit and satisfies the zero-address check.
        if (registry_ != address(0)) {
            registry = registry_;
            authorizedSpenders[registry_] = true;
            emit SpenderUpdated(registry_, true);
        }
    }

    // ------------------------------------------------------------------------
    // Admin
    // ------------------------------------------------------------------------

    /// @notice Point the controller at the (possibly redeployed) registry.
    /// @dev The new registry is authorized as a spender automatically;
    ///      the old registry keeps its authorization until the owner
    ///      revokes it via `setSpender` (fail-closed direction is to
    ///      revoke explicitly, not silently).
    function setRegistry(address registry_) external onlyOwner {
        if (registry_ == address(0)) revert ZeroAddress();
        address oldRegistry = registry;
        registry = registry_;
        // forge-lint: disable-next-line(missing-events-access-control) — SpenderUpdated is emitted immediately below this write; the linter does not associate the event with the mapping.
        authorizedSpenders[registry_] = true;
        emit SpenderUpdated(registry_, true);
        emit RegistryUpdated(oldRegistry, registry_);
    }

    /// @notice Authorize or revoke an address (e.g. the paymaster) to
    ///         report spends via `spendFromStream`.
    function setSpender(address spender, bool allowed) external onlyOwner {
        if (spender == address(0)) revert ZeroAddress();
        // forge-lint: disable-next-line(missing-events-access-control) — SpenderUpdated is emitted immediately below this write; the linter does not associate the event with the mapping.
        authorizedSpenders[spender] = allowed;
        emit SpenderUpdated(spender, allowed);
    }

    // ------------------------------------------------------------------------
    // Stream lifecycle
    // ------------------------------------------------------------------------

    /// @notice Create a stream. Callable only by the owner (sponsor/admin).
    /// @dev Reverts on zero cap/rate, zero user, or endTime <= startTime.
    ///      A stream cannot outlive its policy: the policy expiry is the
    ///      outer bound and is enforced by the registry/paymaster, not here.
    function createStream(
        bytes32 policyId,
        address user,
        uint256 accrualRatePerSecond,
        uint256 cap,
        uint256 startTime,
        uint256 endTime
    ) external onlyOwner returns (bytes32 streamId) {
        if (user == address(0)) revert ZeroAddress();
        if (cap == 0) revert ZeroCap();
        if (accrualRatePerSecond == 0) revert ZeroRate();
        if (endTime <= startTime) revert InvalidTimeWindow();

        unchecked {
            streamCounter += 1;
        }
        streamId = keccak256(abi.encodePacked(policyId, user, streamCounter));

        _streams[streamId] = Stream({
            policyId: policyId,
            user: user,
            accrualRatePerSecond: accrualRatePerSecond,
            cap: cap,
            startTime: startTime,
            endTime: endTime,
            spent: 0,
            paused: false,
            cancelled: false,
            pausedAt: 0,
            totalPaused: 0
        });

        emit StreamCreated(streamId, policyId, user, accrualRatePerSecond, cap, startTime, endTime);
    }

    /// @notice Pause a stream: accrual freezes and spending is blocked.
    /// @dev Reversible via `unpauseStream`.
    function pauseStream(bytes32 streamId) external onlyOwner {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) revert StreamIsCancelled();
        if (stream.paused) revert StreamAlreadyPaused();

        stream.paused = true;
        stream.pausedAt = block.timestamp;

        emit StreamPaused(streamId);
    }

    /// @notice Resume a paused stream. Accrual restarts from now; the
    ///        paused interval never accrues.
    function unpauseStream(bytes32 streamId) external onlyOwner {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) revert StreamIsCancelled();
        if (!stream.paused) revert StreamNotPaused();

        uint256 pausedSeconds = _pausedOverlap(
            stream.pausedAt,
            block.timestamp,
            stream.startTime,
            stream.endTime
        );
        stream.totalPaused += pausedSeconds;
        stream.paused = false;
        stream.pausedAt = 0;

        emit StreamUnpaused(streamId, pausedSeconds);
    }

    /// @notice Cancel a stream. Terminal: it can never resume and its
    ///        remaining accrued quota is forfeited (not paid out, not
    ///        transferred).
    /// @dev CANCELLATION SEMANTICS (R-1 remediation — see also
    ///      `GasPassPaymaster.postOp` and ARCHITECTURE.md §2.5):
    ///      - Cancellation takes effect at the NEXT validation. A UserOp
    ///        validated AFTER cancellation never counts the stream's
    ///        quota (`accruedQuota` reads 0), so it is authorized on the
    ///        base ledger only and settles base-only.
    ///      - A UserOp validated BEFORE cancellation, but included after
    ///        it, does NOT fall back to the base ledger: the paymaster
    ///        reverts settlement (`StreamDebitFailed`) instead, because
    ///        validation admitted the op against stream quota that no
    ///        longer exists. The EntryPoint retries `postOp` once; the
    ///        retry reverts again (cancellation is terminal), so the
    ///        spend is recorded in NEITHER ledger — loud, never silent.
    ///      - Cancellation creates NO spending authority anywhere: it
    ///        only removes quota. It cannot increase the base ledger's
    ///        cap, extend a validity window, or authorize a new stream.
    ///      - Cancelling does NOT unlink the stream from the paymaster
    ///        (`streamOf` is untouched). Unlinking is a separate owner
    ///        action (`clearStream`) and takes effect at the next
    ///        validation; an in-flight op still settles against the
    ///        stream it was validated against.
    function cancelStream(bytes32 streamId) external onlyOwner {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) revert StreamIsCancelled();

        uint256 forfeited = accruedQuota(streamId);
        stream.cancelled = true;

        emit StreamCancelled(streamId, forfeited);
    }

    // ------------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------------

    /// @notice Full stream record.
    function getStream(bytes32 streamId) external view returns (Stream memory) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        return stream;
    }

    /// @notice Quota currently available to spend.
    /// @dev `min(cap, rate * elapsed) - spent`, where `elapsed` excludes
    ///      paused time and is clamped to [startTime, endTime]. Rounding is
    ///      DOWN: `rate * elapsed` is integer math, so a fractional unit is
    ///      never credited. A cancelled stream reports 0 (forfeited).
    ///      This is the SAME cap logic as `spendFromStream` (Invariant IV).
    function accruedQuota(bytes32 streamId) public view returns (uint256 available) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) return 0;

        uint256 accrued = _accruedTotal(stream);
        if (accrued <= stream.spent) return 0;
        unchecked {
            return accrued - stream.spent;
        }
    }

    /// @notice Whether a stream is cancelled (terminal; its accrued quota
    ///         is forfeited).
    /// @dev The paymaster's R-1 check: `accruedQuota` returns 0 for a
    ///      cancelled stream AND for a live stream that has accrued
    ///      nothing, so quota alone cannot tell the two apart. This read
    ///      is what lets `postOp` distinguish "stream legitimately
    ///      drained by concurrent spending" (settle normally, base takes
    ///      the remainder — the accepted validation-vs-inclusion race)
    ///      from "stream cancelled after validation" (revert, never fall
    ///      back to base). Reverts `StreamNotFound` for an unknown id.
    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        return stream.cancelled;
    }

    /// @notice End time of a stream (Phase 8.3, R4): the paymaster
    ///         clamps `validationData.validUntil` to this value, bounding
    ///         the window over which stream accrual can drift after
    ///         validation. TIMESTAMP-free (stored value only).
    ///         Reverts `StreamNotFound` for an unknown id.
    function streamEndTime(bytes32 streamId) external view returns (uint256 endTime) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        return stream.endTime;
    }

    // ------------------------------------------------------------------------
    // Spend (registry only — paymaster postOp path)
    // ------------------------------------------------------------------------

    /// @notice Deduct `amount` from a stream's accrued quota.
    /// @dev Callable by the registry or any owner-authorized spender
    ///      (in practice: the paymaster, reporting from `postOp`).
    ///      Reverts if the stream is paused or cancelled, or if
    ///      `amount > available`. `spent` only increases (Invariant VIII).
    function spendFromStream(bytes32 streamId, uint256 amount)
        external
        nonReentrant
        onlySpender
    {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) revert StreamIsCancelled();
        if (stream.paused) revert StreamIsPaused();

        uint256 available = accruedQuota(streamId);
        if (amount > available) revert InsufficientAccruedQuota(available, amount);

        stream.spent += amount;

        emit StreamSpent(streamId, amount, stream.spent, available - amount);
    }

    // ------------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------------

    /// @notice Total accrued quota (before subtracting `spent`), capped.
    /// @dev Checked arithmetic: `rate * elapsed` reverts on overflow
    ///      rather than wrapping (Solidity 0.8 default).
    function _accruedTotal(Stream memory stream) internal view returns (uint256) {
        // time-based accrual IS this contract's purpose; block.timestamp is the mandated clock (ARCHITECTURE.md §3.3; assumption A5).
        // forge-lint: disable-next-line(block-timestamp)
        uint256 windowEnd = block.timestamp < stream.endTime ? block.timestamp : stream.endTime;
        // windowEnd derives from block.timestamp (see above).
        // forge-lint: disable-next-line(block-timestamp)
        if (windowEnd <= stream.startTime) return 0;

        uint256 rawElapsed = windowEnd - stream.startTime;
        uint256 paused = stream.totalPaused;

        if (stream.paused) {
            // Add the in-progress pause, clamped to the accrual window.
            paused += _pausedOverlap(stream.pausedAt, windowEnd, stream.startTime, stream.endTime);
        }

        // elapsed derives from block.timestamp (see above).
        // forge-lint: disable-next-line(block-timestamp)
        uint256 elapsed = rawElapsed > paused ? rawElapsed - paused : 0;

        // Checked multiplication (reverts on overflow); floor rounding.
        uint256 accrued = stream.accrualRatePerSecond * elapsed;
        // accrued derives from block.timestamp (see above).
        // forge-lint: disable-next-line(block-timestamp)
        return accrued > stream.cap ? stream.cap : accrued;
    }

    /// @notice Seconds of [pauseStart, pauseEnd] that fall inside
    ///         [windowStart, windowEnd]. Zero if the intervals do not overlap.
    function _pausedOverlap(uint256 pauseStart, uint256 pauseEnd, uint256 windowStart, uint256 windowEnd)
        internal
        pure
        returns (uint256)
    {
        uint256 start = pauseStart > windowStart ? pauseStart : windowStart;
        uint256 end = pauseEnd < windowEnd ? pauseEnd : windowEnd;
        return end > start ? end - start : 0;
    }
}
