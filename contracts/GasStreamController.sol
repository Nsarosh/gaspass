// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Minimal registry surface the stream needs (Phase 8.5.9,
///         CH-25/CH-36): the paymaster bound to a policy. The
///         registry is the single source of truth for the binding
///         (F-U7-3, bound once, never cleared).
interface IRegistryPolicyPaymaster {
    function getPolicyPaymaster(bytes32 policyId) external view returns (address paymaster);
}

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
///      Only the paymaster bound to the stream's policy may call
///      `spendFromStream` (Phase 8.5.9, CH-25/CH-36 — see the
///      `onlyPolicyPaymaster` modifier); the paymaster reports stream
///      spend DIRECTLY in `postOp`. The controller holds no funds and
///      never authorizes sponsorship.
///
///      Ownership is two-step (`Ownable2Step`, Phase 8.4 follow-up
///      F-OWN-1): `transferOwnership` only nominates a pending owner.
contract GasStreamController is Ownable2Step, ReentrancyGuard {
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
    /// @param accruedCheckpoint   Total accrued quota (before `spent`) as
    ///                            of `checkpointAt`, materialised by an
    ///                            execution-phase `checkpointStream()` call
    ///                            (Phase 8.4). `accruedQuota` reads ONLY
    ///                            this stored value — never wall-clock
    ///                            time — so validation executes no
    ///                            TIMESTAMP in this contract (ERC-7562).
    /// @param checkpointAt        `block.timestamp` at which
    ///                            `accruedCheckpoint` was materialised.
    ///                            0 = never checkpointed (fail-closed:
    ///                            `accruedQuota` reads 0 until the first
    ///                            checkpoint lands).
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
        uint256 accruedCheckpoint;
        uint256 checkpointAt;
    }

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

    /// @notice Registry: the source of truth for policy→paymaster
    ///         bindings (read by `onlyPolicyPaymaster`). Constructor-
    ///         fixed (Phase 8.5.9, change 17: `setRegistry` DELETED) —
    ///         a redeployed registry means a new unit, never a re-point.
    address public immutable registry;

    /// @notice Owner-granted on/off switch for `spendFromStream`.
    ///         Phase 8.5.9 (CH-25/CH-36): this mapping is a
    ///         KILL-SWITCH, not a capability grant. The paymaster
    ///         reads it at validation (the loud missed-wiring check)
    ///         and `spendFromStream` additionally requires the caller
    ///         to be the paymaster bound to the stream's policy — so
    ///         authorising an arbitrary address can never enable a
    ///         debit, and the registry itself can never debit (it is
    ///         never a policy's paymaster). The paymaster reports
    ///         stream spend DIRECTLY in `postOp` and must hold this
    ///         switch; the registry is NOT authorised automatically
    ///         (the old auto-authorisation is deleted with
    ///         `setRegistry`).
    /// @dev WHY the paymaster reports directly: ARCHITECTURE.md §3.3
    ///      says `spendFromStream` is called by "the registry (invoked
    ///      from paymaster postOp)". Sergeant 1's
    ///      `GasPassRegistry.recordSpend` has NO stream hook — it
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
    /// @notice Emitted when a checkpoint materialises accrued quota.
    /// @dev Permissionless callers included: the event is the audit trail
    ///      for WHO materialised WHEN, since anyone may checkpoint.
    event StreamCheckpointed(bytes32 indexed streamId, uint256 accruedCheckpoint, uint256 checkpointAt);
    event SpenderUpdated(address indexed spender, bool allowed);
    /// @notice R-23 F-C: emitted on every `debitFallback` call.
    ///         `requested` is the settled cost the paymaster settled
    ///         on the base ledger after a pause/cancel/revoke
    ///         fallback; `debited` is the quota actually consumed,
    ///         `min(requested, checkpointedAvailable)` — the excess
    ///         over accrual stays a base-ledger charge bounded by
    ///         the defender cap / policy caps (F-A/F-B), never by
    ///         stream quota that does not exist.
    event StreamFallbackDebited(bytes32 indexed streamId, uint256 requested, uint256 debited, uint256 spentTotal);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    /// @notice Phase 8.5.54 (C5): the registry pointer is `immutable`
    ///         and set once here — a codeless address could never be
    ///         corrected later, and a validated op's postOp debit
    ///         would revert `CallerNotPolicyPaymaster` (falling back
    ///         to base under D2-R).
    error RegistryHasNoCode(address registry);
    error ZeroCap();
    error ZeroRate();
    error InvalidTimeWindow();
    error StreamNotFound();
    error StreamIsPaused();
    error StreamIsCancelled();
    error StreamAlreadyPaused();
    error StreamNotPaused();
    error InsufficientAccruedQuota(uint256 available, uint256 requested);
    /// @notice Phase 8.5.9 (CH-25/CH-36): `spendFromStream` was called
    ///      by an address that is not the paymaster bound to the
    ///      stream's policy (or the owner-granted switch for it is
    ///      off). The registry can never satisfy this check (it is
    ///      never a policy's paymaster), and an address authorised
    ///      via `setSpender` still fails it unless it IS that
    ///      paymaster.
    error CallerNotPolicyPaymaster(address caller, bytes32 policyId);

    // ------------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------------

    modifier onlyPolicyPaymaster(bytes32 streamId) {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        // The binding is read LIVE from the registry (F-U7-3, never
        // cleared), so a paymaster change — impossible via
        // `updatePolicy` since 8.5.9 (CH-26) — would be honoured
        // here without any re-wiring. A registry that is unset or
        // codeless fails closed: nobody can spend.
        if (address(registry) == address(0) || address(registry).code.length == 0) {
            revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
        }
        address policyPaymaster =
            IRegistryPolicyPaymaster(address(registry)).getPolicyPaymaster(stream.policyId);
        if (msg.sender != policyPaymaster || !authorizedSpenders[msg.sender]) {
            revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
        }
        _;
    }

    // ------------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------------

    /// @param initialOwner Admin (sponsor/admin) that creates, pauses and
    ///        cancels streams and sets the registry address.
    /// @param registry_    Registry that binds policies to paymasters
    ///        (read live by `onlyPolicyPaymaster`). Required, nonzero:
    ///        Phase 8.5.9 (change 17) deleted `setRegistry`, so there
    ///        is no "wire later" — a stream deployed without a registry
    ///        could never be spent from.
    constructor(address initialOwner, address registry_) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
        if (registry_ == address(0)) revert ZeroAddress();
        // Phase 8.5.54 (C5): a codeless registry pointer is locked in
        // by `immutable` — a controller deployed with an EOA registry
        // could never debit, and a validated op's postOp would revert
        // `CallerNotPolicyPaymaster` (falling back to base under
        // D2-R). Reject at deploy time. Init code only: costs nothing
        // against the EIP-170 runtime limit.
        if (registry_.code.length == 0) revert RegistryHasNoCode(registry_);
        registry = registry_;
    }

    // ------------------------------------------------------------------------
    // Admin
    // ------------------------------------------------------------------------

    /// @notice Authorize or revoke an address (e.g. the paymaster) to
    ///         report spends via `spendFromStream`.
    /// @dev Phase 8.5.9 (CH-25/CH-36): this is an on/off SWITCH, not
    ///         a capability grant — `spendFromStream` additionally
    ///         requires the caller to be the paymaster bound to the
    ///         stream's policy, so authorising an arbitrary address
    ///         can never enable a debit (it is a harmless no-op), and
    ///         the registry itself can never debit. Revoking the
    ///         policy paymaster's switch blocks future debits (and
    ///         fails validation loud, via the paymaster's
    ///         `authorizedSpenders` read). The paymaster's deployment
    ///         procedure sets this switch for the unit paymaster.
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
            totalPaused: 0,
            accruedCheckpoint: 0,
            checkpointAt: 0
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

    /// @notice Materialise the stream's accrued quota up to now.
    /// @dev CHECKPOINT ACCRUAL (Phase 8.4, ERC-7562 R4 fallback — now
    ///      built). `accruedQuota` reads ONLY the stored checkpoint, so
    ///      validation never executes TIMESTAMP in this contract. The
    ///      live computation `_accruedTotal` runs ONLY here and in
    ///      `cancelStream` — both execution-phase transactions, where
    ///      TIMESTAMP is allowed.
    ///
    ///      PERMISSIONLESS, like `rollover()` (R5) and `releaseExpired`:
    ///      anyone may checkpoint any stream. This is safe because the
    ///      value is recomputed ABSOLUTELY from stored state
    ///      (`rate / startTime / endTime / pauses`) — the caller supplies
    ///      no input that enters the computation, so a checkpoint can
    ///      never exceed the true live accrual `min(cap, rate x elapsed)`
    ///      and can never create quota. It can only make truly-accrued
    ///      quota visible sooner (a liveness gain, never a sponsor loss).
    ///
    ///      MONOTONE-FORWARD ONLY: the checkpoint timestamp never moves
    ///      backwards (a call at `block.timestamp <= checkpointAt`
    ///      no-ops, idempotent — replaying a checkpoint is harmless),
    ///      and the checkpointed amount never decreases (`_accruedTotal`
    ///      is non-decreasing in time: elapsed grows by `dt` while the
    ///      paused overlap grows by at most `dt`). Staleness is
    ///      fail-closed: a stale checkpoint UNDER-admits quota (ops are
    ///      rejected, never over-admitted); the over-admission bound
    ///      from a stale checkpoint is exactly 0. The under-admission
    ///      gap is `<= rate x (now - checkpointAt)`, capped by
    ///      `cap - accruedCheckpoint`, and closes to 0 when a checkpoint
    ///      lands. A never-checkpointed stream reports 0.
    ///
    ///      The SDK / monitor MUST call this (and wait for confirmation)
    ///      before submitting stream-backed UserOps and before displaying
    ///      live accrual — exactly as it already does for `reserve()`.
    ///      Reverts `StreamNotFound` / `StreamIsCancelled`.
    function checkpointStream(bytes32 streamId) external {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) revert StreamIsCancelled();
        // forge-lint: disable-next-line(block-timestamp) — execution-phase
        // checkpoint: TIMESTAMP is allowed here; validation never calls this.
        if (block.timestamp <= stream.checkpointAt) return; // idempotent no-op
        _materializeCheckpoint(streamId, stream);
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

        // Phase 8.4: materialise the checkpoint FIRST so `forfeited`
        // reports the TRUE accrued remainder at cancel time, not a
        // stale-checkpoint value. Execution phase — TIMESTAMP allowed.
        _materializeCheckpoint(streamId, stream);
        uint256 forfeited = accruedQuota(streamId);
        stream.cancelled = true;

        emit StreamCancelled(streamId, forfeited);
    }

    /// @notice Materialise the checkpoint for `stream` at the current
    ///         block timestamp (execution phase only). The value is
    ///         recomputed ABSOLUTELY from `_accruedTotal(now)` — never
    ///         incremented — so a checkpoint can never exceed true live
    ///         accrual and never double-count paused time.
    /// @dev Callers must have checked existence/cancellation first, or
    ///      the `_accruedTotal` read is still safe on a zero stream
    ///      (returns 0) — but the public entry points check anyway.
    function _materializeCheckpoint(bytes32 streamId, Stream storage stream) internal {
        // forge-lint: disable-next-line(block-timestamp) — execution-phase
        // only (checkpointStream / cancelStream); validation never reaches here.
        stream.accruedCheckpoint = _accruedTotal(stream);
        // forge-lint: disable-next-line(block-timestamp) — see above.
        stream.checkpointAt = block.timestamp;
        emit StreamCheckpointed(streamId, stream.accruedCheckpoint, stream.checkpointAt);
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
    /// @dev CHECKPOINTED (Phase 8.4): `min(cap, accruedCheckpoint) -
    ///      spent`, where `accruedCheckpoint` was materialised by an
    ///      execution-phase `checkpointStream()` call. This function
    ///      executes NO TIMESTAMP — it reads stored state only — so the
    ///      paymaster's validation path (which calls it via
    ///      `_streamAvailable` / `_streamWiringStatus`) is TIMESTAMP-free
    ///      in this contract. Rounding is DOWN (the checkpoint itself was
    ///      floor-rounded by `_accruedTotal`); a cancelled stream reports
    ///      0 (forfeited). A never-checkpointed stream reports 0
    ///      (fail-closed: uncheckpointed accrual is invisible until a
    ///      checkpoint lands). This is the SAME cap logic as
    ///      `spendFromStream` (Invariant IV) — validation and settlement
    ///      now use the identical stored value.
    function accruedQuota(bytes32 streamId) public view returns (uint256 available) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (stream.cancelled) return 0;

        uint256 accrued = stream.accruedCheckpoint;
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

    /// @notice Whether a stream is inactive for sponsorship — cancelled
    ///         OR paused. (Phase 8.5.18, R-23 D1: the paymaster treats
    ///         a paused stream exactly like a cancelled one at
    ///         validation — it contributes 0 quota and the op is
    ///         authorized base-only — because `accruedQuota` still
    ///         returns the checkpointed amount for a paused stream
    ///         while `spendFromStream` reverts `StreamIsPaused`, so
    ///         validating against it could only end in a reverted
    ///         postOp and an unrecorded charge. One combined read
    ///         keeps the paymaster's pinned-stream check a single
    ///         call. Reverts `StreamNotFound` for an unknown id,
    ///         like `isStreamCancelled`.)
    function isStreamInactive(bytes32 streamId) external view returns (bool inactive) {
        Stream memory stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        return stream.cancelled || stream.paused;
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
    // Spend (policy paymaster only — paymaster postOp path)
    // ------------------------------------------------------------------------

    /// @notice Deduct `amount` from a stream's accrued quota.
    /// @dev Callable ONLY by the paymaster bound to the stream's policy
    ///      (read live from the registry) whose owner-granted
    ///      `authorizedSpenders` switch is on — in practice: the unit
    ///      paymaster, reporting from `postOp`. The registry can never
    ///      call this (CH-25), and an owner-authorised arbitrary address
    ///      can never call this (CH-36). Reverts if the stream is
    ///      paused or cancelled, or if `amount > available`. `spent`
    ///      only increases (Invariant VIII).
    function spendFromStream(bytes32 streamId, uint256 amount)
        external
        nonReentrant
        onlyPolicyPaymaster(streamId)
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

    /// @notice R-23 F-C: consume stream quota for a settlement that
    ///         fell back to the base ledger (pause / cancel / spender
    ///         revoke between validation and `postOp`).
    /// @dev WHY THIS EXISTS: before F-C every fallback episode
    ///      consumed ZERO stream quota, so pause/revoke quota
    ///      survived for double exposure after unpause/re-authorize
    ///      and cancel episodes repeated against forfeited accrual
    ///      without consuming it — cumulative sponsor loss relative
    ///      to accrual was unbounded (R-23). This debit makes the
    ///      fallback consume exactly the quota validation counted:
    ///      `debited = min(amount, accruedCheckpoint - spent)`,
    ///      floored at 0. It deliberately does NOT materialise a
    ///      fresh checkpoint: uncheckpointed accrual was never
    ///      counted at validation, so debiting against it would
    ///      consume quota the admission decision never relied on;
    ///      the checkpointed figure is the exact admission basis.
    ///      Paused and cancelled state are IGNORED here (that state
    ///      is the reason for the fallback): for a cancelled stream
    ///      `accruedQuota` reads 0 (forfeited), so the available
    ///      figure is recomputed from the checkpoint materialised
    ///      at cancel time instead. The `authorizedSpenders`
    ///      kill-switch is also ignored — a revoked switch is one
    ///      of the fallback triggers, and honouring it here would
    ///      re-open the double exposure. Authorization was already
    ///      proved at validation (a never-authorized stream cannot
    ///      reach `postOp`); the caller must still be the paymaster
    ///      bound to the stream's policy, read live from the
    ///      registry, so no other address can burn a stream's quota.
    ///      `spent` only increases and never exceeds the
    ///      checkpoint (Invariant VIII / IV preserved). Returns the
    ///      amount actually debited; never reverts on paused /
    ///      cancelled / insufficient quota (a shortfall debits what
    ///      exists and reports it), so the paymaster's fallback
    ///      settlement cannot be bricked by this call on the honest
    ///      controller.
    function debitFallback(bytes32 streamId, uint256 amount) external nonReentrant returns (uint256 debited) {
        Stream storage stream = _streams[streamId];
        if (stream.user == address(0)) revert StreamNotFound();
        if (address(registry).code.length == 0) {
            revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
        }
        address policyPaymaster =
            IRegistryPolicyPaymaster(address(registry)).getPolicyPaymaster(stream.policyId);
        if (msg.sender != policyPaymaster) {
            revert CallerNotPolicyPaymaster(msg.sender, stream.policyId);
        }
        uint256 accrued = stream.accruedCheckpoint;
        uint256 available = accrued > stream.spent ? accrued - stream.spent : 0;
        debited = amount < available ? amount : available;
        if (debited > 0) stream.spent += debited;
        emit StreamFallbackDebited(streamId, amount, debited, stream.spent);
    }

    // ------------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------------

    /// @notice Total accrued quota (before subtracting `spent`), capped.
    /// @dev EXECUTION-PHASE ONLY (Phase 8.4): this is the live
    ///      wall-clock computation, and it is called ONLY from
    ///      `checkpointStream` and `cancelStream` (both state-changing
    ///      transactions). It is NEVER called from `accruedQuota` anymore,
    ///      so no validation path executes TIMESTAMP through this
    ///      contract. Checked arithmetic: `rate * elapsed` reverts on
    ///      overflow rather than wrapping (Solidity 0.8 default).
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

        // Saturating multiplication, floor rounding: the result is
        // capped at `cap` below, so an overflowing rate * elapsed
        // (owner-set pathological rate) must saturate to the cap —
        // a checked multiply panicked here, bricking BOTH
        // checkpointStream and cancelStream (both materialise the
        // checkpoint), leaving the stream uncancellable.
        if (elapsed == 0) return 0;
        if (stream.accrualRatePerSecond > stream.cap / elapsed) return stream.cap;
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
