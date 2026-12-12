// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IGasPassRegistry} from "./GasPassRegistry.sol";

/// @notice Minimal stream-controller surface the reservation ledger needs:
///         cancellation status (R-1) and accrued quota. The full
///         interface lives in `GasStreamController.sol`.
interface IReservationStreamController {
    function accruedQuota(bytes32 streamId) external view returns (uint256 available);
    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled);
    /// @notice Cancelled OR paused (R-23 D1). Bug hunt 2026-12-12:
    ///         the reservation ledger checked cancellation only, so
    ///         it committed quota against a PAUSED stream whose
    ///         checkpointed accrual the paymaster treats as 0 at
    ///         validation — locking quota for an op that can never
    ///         validate until unpause (<= 1 h TTL).
    function isStreamInactive(bytes32 streamId) external view returns (bool inactive);
}

/// @notice Minimal paymaster surface the reservation ledger needs for
///         the stream-ownership check (Phase 8.5, 8.5-LOW-5): the
///         stream the paymaster links for (policyId, user) is the
///         ONLY stream a reservation for that pair may name.
interface IPaymasterStreamLink {
    function streamOf(bytes32 policyId, address user) external view returns (bytes32 streamId);
}

/// @notice The paymaster-facing surface of `SponsorshipReservation`.
/// @dev The paymaster calls: `reservedForExcluding` (validation,
///      read-only), `settle` (postOp, after the stream debit and the
///      registry record), `hasValidReservation` (validation, check
///      10b — mandatory-reservation enforcement), and
///      `reservationExpiry` (validation, F-EPOCH-1 — the paymaster's
///      `validUntil` clamp). Nothing else in the paymaster depends on
///      this contract, so the reservation layer can be disabled by
///      setting the paymaster's reservation address to `address(0)`
///      without touching any other behaviour.
interface ISponsorshipReservation {
    function reservedFor(bytes32 policyId, address user) external view returns (uint256 reserved);
    /// @notice Phase 8.5.8 (U-7, §7.2): total committed reservations
    ///         for a policy (all users). The paymaster's funding
    ///         ledger reads this for the withdrawal gate and the
    ///         validation funding cap — the float must cover ALL
    ///         reservations, not just one user's. Already implemented
    ///         in `SponsorshipReservation`; added to the interface so
    ///         the paymaster can read it.
    function reservedByPolicy(bytes32 policyId) external view returns (uint256 reserved);
    function reservedForExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved);
    /// @notice R-23 F-B: total committed reservations across ALL
    ///         users of a policy, EXCLUDING the caller's own live
    ///         reservation for `userOpHash` — the figure the
    ///         paymaster adds to an op's worst-case cost before the
    ///         defender global-cap check, so a bundle of reserved
    ///         ops cannot overshoot the cap (validation is `view`;
    ///         every op in a bundle otherwise checks against the
    ///         same pre-bundle recorded spend). Same exclusion
    ///         semantics as `reservedForExcluding`.
    function reservedByPolicyExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved);
    function settle(bytes32 userOpHash, uint256 settledAmount) external;
    function hasReservation(bytes32 userOpHash) external view returns (bool exists);
    /// @notice Phase 8.4: true only when a reservation exists for
    ///         `userOpHash` that is Pending/Reserved, bound to exactly
    ///         (`policyId`, `user`), committed for at least `minAmount`,
    ///         and unexpired by the STORED hour epoch
    ///         (`registry.currentHour() <= expiresEpoch`) — no
    ///         `block.timestamp` executes here, so this read is safe on
    ///         the paymaster validation path. A wall-clock-expired
    ///         reservation whose stored epoch has not yet advanced can
    ///         still read true (bounded fail-open, <= 1 x
    ///         `maxSpendPerTx`, same R6 residue as
    ///         `reservedForExcluding`); once the epoch advances it
    ///         reads false until swept. That view-level staleness is
    ///         NOT the admission decision: the paymaster clamps
    ///         `validationData.validUntil` to the reservation's stored
    ///         `expiresAt` (see `reservationExpiry` below), so an
    ///         expired reservation's op is rejected by the EntryPoint
    ///         (AA32) at simulation and inclusion even while this
    ///         view still reads true (F-EPOCH-1).
    function hasValidReservation(bytes32 policyId, address user, bytes32 userOpHash, uint256 minAmount)
        external
        view
        returns (bool valid);
    /// @notice Absolute expiry timestamp (`expiresAt`) of the
    ///         reservation for `userOpHash`, or 0 when no live
    ///         (Pending/Reserved) reservation exists for the hash.
    /// @dev F-EPOCH-1 (fix pass): the paymaster's validation clamps
    ///      `validUntil` to this stored value for mandatory-
    ///      reservation policies, so a wall-clock-expired reservation
    ///      cannot admit an op merely because the stored hour epoch
    ///      has not advanced yet. Stored-state read only — no
    ///      `block.timestamp` executes, so the clamp is safe on the
    ///      validation path (same pattern as the policy / auth /
    ///      token / stream-end clamps in `_packValidationData`).
    function reservationExpiry(bytes32 userOpHash) external view returns (uint256 expiresAt);
}

/// @title SponsorshipReservation — Atomic Sponsorship Reservation ledger
/// @notice A per-UserOp reservation ledger for sponsorship quota.
///         `reserve()` commits worst-case spending BEFORE execution;
///         `settle()` reconciles the reservation against the ACTUAL
///         settled cost (`actualGasCost + postOpGasReserveCost`,
///         Finding 1) and releases the difference; `release()` /
///         `releaseExpired()` / `markFailed()` free a reservation that
///         will never settle.
///
/// @dev WHAT IS AND IS NOT ATOMIC — READ THIS BEFORE INTEGRATING.
///
///      ERC-4337 validation is `view`-only: `validatePaymasterUserOp`
///      CANNOT write state (ERC-7562 forbids validation state writes,
///      and a validated-but-never-included op must not consume quota).
///      Therefore NO reservation can be created atomically inside
///      validation, and NO design can make "validation + inclusion"
///      atomic. This contract does NOT claim otherwise. What it DOES
///      provide, honestly:
///
///      1. EXPLICIT PRE-RESERVATION (off-chain-triggered, on-chain
///         enforced). Before submitting a UserOp, the user's SDK — or
///         the user themself — calls `reserve(userOpHash, ...)` in a
///         separate transaction. That transaction is mined BEFORE the
///         bundler simulates the UserOp, so the paymaster's validation
///         read (`reservedForExcluding`) sees the committed amount and
///         subtracts it from the available quota. Two ops that BOTH
///         pre-reserve cannot both be admitted against the same quota:
///         the second validation fails `InsufficientQuota`. This
///         closes the validation-vs-inclusion race FOR RESERVED OPS.
///      2. RESIDUAL RACE (still open, bounded, documented). An op that
///         SKIPS pre-reservation races exactly like before: validation
///         sees only quota minus OTHER ops' reservations, and two
///         unreserved (or one reserved + one unreserved) ops can both
///         be admitted and both settle, overshooting quota by up to
///         one `maxSpendPerTx` (ARCHITECTURE.md §4, Invariant I).
///         The reservation layer narrows the race to ops that opt out
///         of it; it does not eliminate it. A reservation created
///         AFTER the bundler already simulated the UserOp likewise
///         arrives too late for that validation. The `markValidated`
///         step (called by the reserver after simulation succeeds)
///         records that ordering on-chain, and the Reservation
///         Monitor UI shows which ops were reserved before validation
///         and which were not.
///      3. RECONCILIATION, NOT RE-PRICING. `settle()` is called by
///         the paymaster's `postOp` AFTER the stream debit and the
///         registry record, with the settled cost the paymaster
///         already computed. It never changes what the ledgers were
///         charged: it releases `reserved - settled` back to the
///         available quota (when the op cost less than worst-case)
///         and records a `shortfall` when the settled cost EXCEEDED
///         the reservation (possible only if the reservation was
///         created for less than the validation worst-case — the
///         paymaster still settles the full cost; the shortfall is a
///         monitoring signal, not a second charge). The invariant is
///         `settledAmount + releasedAmount == reservedAmount` when
///         there is no shortfall, and `reserved + shortfall ==
///         settled` when there is one.
///      4. FAIL-CLOSED ON CANCELLED STREAMS (R-1). `reserve()` reverts
///         if the named stream is already cancelled, and `settle()`
///         reverts if it was cancelled between reservation and
///         settlement. A cancelled stream can NEVER silently fall back
///         to base sponsorship through this ledger: the paymaster's
///         own R-1 check (`_debitStream`) reverts first in `postOp`,
///         and this settle-time check is defence in depth for direct
///         callers. A reservation whose stream is cancelled stays
///         Reserved until its expiry, then `releaseExpired()` frees
///         it — cancellation removes quota, it never bricks the base
///         ledger and never creates spending authority.
///      5. REPLAY PROTECTION. A `userOpHash` can hold a reservation
///         AT MOST ONCE, ever: `reserve()` reverts if the hash has
///         any non-`None` status, including terminal ones (Settled /
///         Released / Failed). The EntryPoint's account-nonce rule
///         already prevents a UserOp executing twice; this prevents
///         the reservation itself being replayed or double-counted.
///         `settle()` likewise reverts on a second call (terminal
///         status), and the paymaster's own `settled[userOpHash]`
///         mapping is the second idempotency guard on the retry path.
///      6. EXPIRY IS MANDATORY. Every reservation carries an
///         `expiresAt` (max 1 hour out). An expired reservation still
///         counts in the aggregate until someone calls
///         `releaseExpired()` — the aggregate cannot enumerate
///         expired entries on-chain — so an off-chain monitor (SDK /
///         bundler operator) MUST sweep expired reservations, and the
///         Reservation Monitor flags them. Until released, an expired
///         reservation over-states committed quota (fail-closed
///         direction: availability is understated, never overstated).
///         `releaseExpired()` is permissionless precisely so anyone
///         can do the sweep.
///
///      TRUST MODEL. `reserve()` is callable by owner-authorized
///      reservers (the SDK/bundler relayer) OR by the user themself
///      for their own op, and (S1-02 fix) only for a user actually
///      authorized under the policy — an unauthorized Sybil can no
///      longer lock sponsor budget or hash-squat a mandatory
///      reservation. A reserver can only lock quota the user
///      actually has (`amount <= available - alreadyReserved`, and
///      `amount <= maxSpendPerTx`): reserving someone else's quota
///      beyond their available balance reverts, so a compromised
///      reserver can at worst lock a user's OWN remaining quota until
///      expiry — it cannot spend it, move it, or lock anyone else's.
///      Phase 8.5 (8.5-LOW-4) corrects the bound: the per-reservation
///      `maxSpendPerTx` cap does NOT bound the TOTAL lock — N
///      reservations with distinct hashes could lock the victim's
///      FULL available quota. The live count per (policy, user) is
///      therefore capped at `MAX_LIVE_RESERVATIONS_PER_USER` (10),
///      and a victim frees every lock in ONE transaction via
///      `releaseAll` (plus self-`release` per hash and the
///      permissionless expiry sweep). `settle()` is paymaster-only:
///      no reserver can fake a settlement. The owner can revoke a
///      reserver at any time. `reserve()` also enforces the paymaster's
///      budget/daily checks (8.5-LOW-6) and the linked-stream rule
///      (8.5-LOW-5): a reservation can never commit quota the op
///      could not validate against, nor draw on a stream that is not
///      the paymaster-linked stream for (policyId, user).
///
///      LIVENESS NOTE. This ledger is OPT-IN per UserOp. An op with
///      no reservation validates and settles exactly as before (the
///      paymaster's quota checks still apply); the ledger only adds
///      protection for ops that reserve. If the reservation contract
///      is misconfigured (codeless address), the paymaster treats a
///      settle failure as best-effort (emits
///      `ReservationSettleFailed`, settlement proceeds — the money
///      accounting in the registry/stream ledgers is never held
///      hostage by this secondary bookkeeping layer), while a
///      validation-time read failure REVERTS (fail-closed: quota
///      must never be overstated).
///
///      Ownership is two-step (`Ownable2Step`, Phase 8.4 follow-up
///      F-OWN-1): `transferOwnership` only nominates a pending owner.
contract SponsorshipReservation is Ownable2Step {
    // ------------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------------

    /// @notice Reservation lifecycle. `None` = never reserved (and the
    ///         only state from which `reserve()` is allowed — terminal
    ///         states are permanent, which is the replay protection).
    enum ReservationStatus {
        None,
        Pending, // reserved, not yet known-validated
        Reserved, // reserver confirmed validation succeeded
        Settled, // postOp reconciled: settled + released == reserved (+ shortfall)
        Released, // freed without settling (manual or expired)
        Failed // will never settle (validation/preflight failed)
    }

    /// @notice Why a reservation was released without settling.
    enum ReleaseReason {
        Manual,
        Expired
    }

    /// @notice One reservation, keyed by userOpHash.
    struct Reservation {
        bytes32 policyId;
        address user;
        uint256 reservedAmount;
        uint256 settledAmount;
        uint256 releasedAmount;
        uint256 shortfall;
        uint256 createdAt;
        uint256 expiresAt;
        /// @notice Hour-bucket of `expiresAt` (Phase 8.3, R6):
        ///         `expiresAt / 1 hours`, stored at `reserve()` time
        ///         (execution-phase, TIMESTAMP allowed there). The
        ///         validation-path read `reservedForExcluding` compares
        ///         the registry's STORED hour epoch against this value
        ///         instead of `block.timestamp <= expiresAt`, so it
        ///         executes no TIMESTAMP. Hour granularity (the design
        ///         offers day- or hour-bucket): reservations live at
        ///         most 1 hour, so the stale-exclusion window is ~1h
        ///         past expiry, not ~1 day. While the stored epoch has
        ///         not advanced past `expiresEpoch`, an expired
        ///         reservation is still treated as live and still
        ///         excluded — that overstates available quota by at most
        ///         the expired reservation's amount (<= 1 x
        ///         `maxSpendPerTx`, reservations are capped there by
        ///         `reserve()`), until the monitor sweep
        ///         (`releaseExpired`, absolute `expiresAt`) removes it
        ///         from the aggregate. The reverse error cannot happen:
        ///         the stored epoch passes `expiresEpoch` only after
        ///         wall-clock time passed `expiresAt`, so a live
        ///         reservation is never treated as expired.
        uint256 expiresEpoch;
        bytes32 streamId;
        ReservationStatus status;
    }

    // ------------------------------------------------------------------------
    // Constants
    // ------------------------------------------------------------------------

    /// @notice Maximum reservation lifetime (seconds). A reservation
    ///         is a short-lived pre-execution commitment, not a lock:
    ///         the paymaster's validity window is at most 15 minutes,
    ///         so 1 hour bounds even a heavily queued op while keeping
    ///         a stuck reservation's blast radius small.
    uint256 public constant MAX_RESERVATION_TTL = 3600;

    /// @notice Maximum LIVE (Pending/Reserved) reservations for one
    ///         (policyId, user) pair (Phase 8.5, 8.5-LOW-4). The
    ///         per-reservation `maxSpendPerTx` cap alone does not bound
    ///         a grief: a reserver could otherwise lock a victim's
    ///         FULL available quota with N distinct hashes. 10 live
    ///         reservations is far above legitimate concurrency (the
    ///         SDK reserves one per in-flight op) while bounding the
    ///         lock to 10 x `maxSpendPerTx` and the victim's
    ///         remediation to a single `releaseAll` transaction.
    uint256 public constant MAX_LIVE_RESERVATIONS_PER_USER = 10;

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------

    /// @notice Registry: the source of truth for policies and quota.
    ///         Constructor-fixed (Phase 8.5.9, CH-27: `setRegistry`
    ///         DELETED) — a redeployed registry means a new unit.
    IGasPassRegistry public immutable registry;

    /// @notice Stream controller (may be address(0) = no streams).
    ///         Constructor-fixed (Phase 8.5.9, CH-27:
    ///         `setStreamController` DELETED).
    IReservationStreamController public immutable streamController;

    /// @notice The paymaster allowed to call `settle()` (the stored
    ///         leg of the two-leg settle gate; the other leg is the
    ///         policy's paymaster, read live from the registry).
    ///         Constructor-fixed (Phase 8.5.9, CH-27: `setPaymaster`
    ///         DELETED — re-pointing it transferred `settle`
    ///         authority to an arbitrary address). The gate itself is
    ///         untouched: the stored leg is the deploy-time paymaster.
    address public immutable paymaster;

    /// @notice Off-chain relayers (SDK / bundler monitor) allowed to
    ///         call `reserve()` / `markValidated()` / `markFailed()`.
    mapping(address => bool) public reservers;

    /// @notice userOpHash => Reservation (never deleted: terminal
    ///         states are permanent replay protection).
    mapping(bytes32 => Reservation) private _reservations;

    /// @notice (policyId, user) => total amount currently committed by
    ///         Pending/Reserved reservations. This is the aggregate
    ///         the paymaster subtracts from available quota at
    ///         validation. It moves ONLY on reserve (+amount) and on
    ///         settle/release/markFailed/releaseExpired (-reserved).
    mapping(bytes32 => mapping(address => uint256)) private _reservedByUser;

    /// @notice Phase 8.5 (8.5-LOW-6): policyId => total amount
    ///         currently committed by Pending/Reserved reservations
    ///         across ALL users of the policy. `reserve()` subtracts
    ///         this from the remaining sponsor budget, so several
    ///         users' reservations cannot sum beyond `sponsorBudget`
    ///         (each reservation individually fitting the budget is
    ///         not enough). Moves with `_reservedByUser` on every
    ///         terminal transition.
    mapping(bytes32 => uint256) private _reservedByPolicy;

    /// @notice Phase 8.5 (8.5-LOW-4): (policyId, user) => count of
    ///         LIVE (Pending/Reserved) reservations. Enforces
    ///         `MAX_LIVE_RESERVATIONS_PER_USER` in `reserve()`.
    ///         Moves with `_reservedByUser` on every terminal
    ///         transition.
    mapping(bytes32 => mapping(address => uint256)) private _liveReservationCount;

    // ------------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------------

    event ReserverUpdated(address indexed reserver, bool allowed);
    event ReservationCreated(
        bytes32 indexed userOpHash,
        bytes32 indexed policyId,
        address indexed user,
        uint256 reservedAmount,
        bytes32 streamId,
        uint256 expiresAt
    );
    event ReservationValidated(bytes32 indexed userOpHash);
    event ReservationSettled(
        bytes32 indexed userOpHash,
        uint256 reservedAmount,
        uint256 settledAmount,
        uint256 releasedAmount,
        uint256 shortfall
    );
    event ReservationReleased(bytes32 indexed userOpHash, ReleaseReason reason);
    event ReservationFailed(bytes32 indexed userOpHash, string reason);

    // ------------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------------

    error ZeroAddress();
    error CallerNotReserver(address caller);
    error CallerNotPaymaster(address caller);
    error ReservationAlreadyExists(bytes32 userOpHash);
    error ReservationNotFound(bytes32 userOpHash);
    error InvalidReservationStatus(bytes32 userOpHash, ReservationStatus status);
    error InvalidReservationAmount(uint256 amount);
    error ReservationExpiryInvalid(uint256 expiresAt);
    error ReservationExceedsMaxSpend(uint256 amount, uint256 maxSpendPerTx);
    error InsufficientQuotaForReservation(uint256 amount, uint256 available);
    error ReservationStreamCancelled(bytes32 streamId);
    error ReservationStreamNotConfigured();
    error ReservationStreamNotFound(bytes32 streamId);
    /// @notice Phase 8.5 (8.5-LOW-5): `reserve()` named a stream that
    ///         is not the stream the paymaster links for
    ///         (policyId, user). A reservation may only draw on the
    ///         linked stream (or on no stream, `bytes32(0)` when no
    ///         stream is linked) — naming a fat foreign stream to
    ///         inflate the availability figure is rejected.
    error ReservationStreamMismatch(bytes32 streamId, bytes32 linkedStreamId);
    /// @notice Phase 8.5 (8.5-LOW-6): `reserve()` would commit spend
    ///         the sponsor budget cannot cover (remaining budget
    ///         minus reservations already committed across all users
    ///         of the policy). The reservation could never validate.
    error InsufficientBudgetForReservation(uint256 amount, uint256 freeBudget);
    /// @notice Phase 8.5 (8.5-LOW-6): `reserve()` would commit spend
    ///         the user's remaining daily spend cannot cover
    ///         (remaining daily spend minus this user's already
    ///         committed reservations). The reservation could never
    ///         validate.
    error InsufficientDailySpendForReservation(uint256 amount, uint256 freeDailySpend);
    /// @notice Phase 8.5 (8.5-LOW-4): (policyId, user) already has
    ///         the maximum number of live reservations.
    error TooManyLiveReservations(bytes32 policyId, address user, uint256 limit);
    error ReservationNotConfigured();
    error PolicyNotActive(bytes32 policyId);
    /// @notice S1-02 fix (Day 1 hardening): `reserve()` named a user
    ///         who holds NO authorization under the policy (neither a
    ///         registry grant nor a live scoped grant). Before this
    ///         check any Sybil could self-reserve under a policy it
    ///         was never authorized for, locking sponsor budget in
    ///         the policy aggregate (10 x `maxSpendPerTx`, 1 h TTL,
    ///         repeatable) and hash-squatting a victim's mandatory
    ///         reservation. An unauthorized user's op can never
    ///         validate, so its reservation can never legitimately
    ///         settle — rejecting it loses no legitimate flow.
    error UserNotAuthorizedForReservation(bytes32 policyId, address user);

    // ------------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------------

    /// @notice Reserver role OR the user reserving for themself.
    /// @dev Self-reserve lets a user pre-reserve without trusting a
    ///      relayer; the quota checks below bound what anyone can lock.
    modifier onlyReserverOrSelf(address user) {
        if (!reservers[msg.sender] && msg.sender != user) revert CallerNotReserver(msg.sender);
        _;
    }

    // ------------------------------------------------------------------------
    // Constructor / admin
    // ------------------------------------------------------------------------

    /// @param registry_ GasPassRegistry (required).
    /// @param streamController_ GasStreamController (may be 0 = no streams).
    /// @param paymaster_ GasPassPaymaster allowed to settle (required).
    /// @param owner_ Admin.
    constructor(address registry_, address streamController_, address paymaster_, address owner_) Ownable(owner_) {
        if (registry_ == address(0)) revert ZeroAddress();
        if (paymaster_ == address(0)) revert ZeroAddress();
        if (owner_ == address(0)) revert ZeroAddress();
        registry = IGasPassRegistry(registry_);
        streamController = IReservationStreamController(streamController_);
        paymaster = paymaster_;
    }

    /// @notice Authorize or revoke a reserver (SDK / bundler relayer).
    function setReserver(address reserver, bool allowed) external onlyOwner {
        if (reserver == address(0)) revert ZeroAddress();
        // forge-lint: disable-next-line(missing-events-access-control) — ReserverUpdated is emitted immediately below this write.
        reservers[reserver] = allowed;
        emit ReserverUpdated(reserver, allowed);
    }

    // ------------------------------------------------------------------------
    // Reservation lifecycle
    // ------------------------------------------------------------------------

    /// @notice Commit `amount` of sponsorship quota for one UserOp.
    /// @dev Fail-closed checks, in order: caller, duplicate hash,
    ///      amount, expiry, policy active, maxSpendPerTx, stream
    ///      cancellation, quota availability (base remaining + stream
    ///      accrued, minus reservations already committed for this
    ///      user). The quota check is advisory in one direction only:
    ///      quota can only grow between reserve and validation (stream
    ///      accrual), never shrink except by another op settling —
    ///      and another op's settlement is itself bounded by its own
    ///      reservation or the accepted race. See the header for what
    ///      this does and does not guarantee.
    /// @param userOpHash The EntryPoint userOpHash this reservation is for.
    /// @param policyId Policy the op will be sponsored under.
    /// @param user The op's sender.
    /// @param amount Worst-case cost to commit (normally the
    ///        validation worst-case cost; the SDK should reserve
    ///        exactly that figure so settle() reconciles to ~0 release).
    /// @param streamId Stream the op's quota draws on (bytes32(0) = base only).
    /// @param expiresAt Unix timestamp the reservation lapses (must be
    ///        in the future and within MAX_RESERVATION_TTL).
    function reserve(
        bytes32 userOpHash,
        bytes32 policyId,
        address user,
        uint256 amount,
        bytes32 streamId,
        uint256 expiresAt
    ) external onlyReserverOrSelf(user) {
        if (_reservations[userOpHash].status != ReservationStatus.None) {
            revert ReservationAlreadyExists(userOpHash);
        }
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidReservationAmount(amount);
        // forge-lint: disable-next-line(block-timestamp)
        if (expiresAt <= block.timestamp || expiresAt > block.timestamp + MAX_RESERVATION_TTL) {
            revert ReservationExpiryInvalid(expiresAt);
        }
        if (address(registry).code.length == 0) revert ReservationNotConfigured();

        if (!registry.isPolicyActive(policyId)) revert PolicyNotActive(policyId);
        // S1-02 fix: the named user must actually be authorized
        // under the policy (registry grant OR live scoped grant —
        // `isAuthorized` ORs both and applies wall-clock expiry;
        // `reserve()` is execution-phase, so the timestamp read is
        // allowed here, unlike the validation path). This closes
        // Sybil budget-locking and unauthorized hash-squatting.
        // Residual, documented: an AUTHORIZED user can still
        // hash-squat another user's userOpHash (the hash's sender
        // binding is not recomputable on-chain without the full
        // op); that is bounded by the 1 h TTL, the per-user live
        // cap, and the fact that the squatter must itself be
        // authorized (accountable, revocable) under the policy.
        if (!registry.isAuthorized(policyId, user)) {
            revert UserNotAuthorizedForReservation(policyId, user);
        }
        // Round 4 (S1) gas: light bounds read instead of the full
        // getPolicy struct copy (incl. both allowlist arrays) — only
        // maxSpendPerTx is needed here. getPolicyBounds reverts
        // PolicyNotFound for unknown ids exactly like getPolicy, and
        // isPolicyActive above already returned false for unknown
        // ids, so failure behaviour is unchanged.
        (, uint256 maxSpendPerTx,,) = registry.getPolicyBounds(policyId);
        if (maxSpendPerTx != 0 && amount > maxSpendPerTx) {
            revert ReservationExceedsMaxSpend(amount, maxSpendPerTx);
        }

        // Phase 8.5 (8.5-LOW-5): the named stream must be exactly the
        // stream the paymaster links for (policyId, user) — see
        // `_checkStreamOwnership`.
        _checkStreamOwnership(policyId, user, streamId);

        uint256 available = _availableForReservation(policyId, user, streamId);
        uint256 committed = _reservedByUser[policyId][user];
        uint256 free = available > committed ? available - committed : 0;
        if (amount > free) revert InsufficientQuotaForReservation(amount, free);

        // Phase 8.5 (8.5-LOW-6): mirror the paymaster's budget/daily
        // checks (checks 8–9) at reserve time — see
        // `_checkBudgetAndDaily`.
        _checkBudgetAndDaily(policyId, user, amount, committed);

        // Phase 8.5 (8.5-LOW-4): cap live reservations per
        // (policy, user) — see `_checkLiveCount`.
        _checkLiveCount(policyId, user);

        _reservations[userOpHash] = Reservation({
            policyId: policyId,
            user: user,
            reservedAmount: amount,
            settledAmount: 0,
            releasedAmount: 0,
            shortfall: 0,
            // forge-lint: disable-next-line(block-timestamp)
            createdAt: block.timestamp,
            expiresAt: expiresAt,
            // Phase 8.3 (R6): hour-bucket of the absolute expiry, for
            // the TIMESTAMP-free validation-path exclusion check.
            expiresEpoch: expiresAt / 1 hours,
            streamId: streamId,
            status: ReservationStatus.Pending
        });
        _reservedByUser[policyId][user] += amount;
        _reservedByPolicy[policyId] += amount;
        _liveReservationCount[policyId][user] += 1;

        emit ReservationCreated(userOpHash, policyId, user, amount, streamId, expiresAt);
    }

    /// @notice Record that the reserved UserOp passed validation
    ///         (called by the reserver after bundler simulation
    ///         succeeds). Pending -> Reserved. Pure bookkeeping: it
    ///         does NOT change the committed amount, and an op that
    ///         settles without this step still settles (settle()
    ///         accepts Pending too) — the step exists so the monitor
    ///         can tell "reserved before validation" apart from
    ///         "reserved but never validated".
    function markValidated(bytes32 userOpHash) external {
        if (!reservers[msg.sender]) revert CallerNotReserver(msg.sender);
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending) {
            revert InvalidReservationStatus(userOpHash, r.status);
        }
        r.status = ReservationStatus.Reserved;
        emit ReservationValidated(userOpHash);
    }

    /// @notice Free a Pending/Reserved reservation without settling
    ///         (op abandoned before inclusion). Callable by a reserver
    ///         or by the reservation's own user.
    function release(bytes32 userOpHash) external {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) {
            revert InvalidReservationStatus(userOpHash, r.status);
        }
        if (!reservers[msg.sender] && msg.sender != r.user) revert CallerNotReserver(msg.sender);
        _release(r, userOpHash, ReleaseReason.Manual);
    }

    /// @notice Free SEVERAL Pending/Reserved reservations in ONE
    ///         transaction (Phase 8.5, 8.5-LOW-4). The victim-side
    ///         remediation for a multi-hash quota lock: without this,
    ///         a user whose full quota was locked by N reservations
    ///         needed one `release()` transaction per reservation to
    ///         free it, while the reserver could re-lock with fresh
    ///         hashes. Each hash must be a live (Pending/Reserved)
    ///         reservation belonging to the caller, or the caller
    ///         must be a reserver — any other hash reverts the whole
    ///         call (fail-closed: no partial release). The hashes
    ///         come from the `ReservationCreated` events / monitor;
    ///         the ledger cannot enumerate a user's reservations
    ///         on-chain. An empty list is a no-op.
    function releaseAll(bytes32[] calldata userOpHashes) external {
        for (uint256 i = 0; i < userOpHashes.length; i++) {
            bytes32 userOpHash = userOpHashes[i];
            Reservation storage r = _reservations[userOpHash];
            if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) {
                revert InvalidReservationStatus(userOpHash, r.status);
            }
            if (!reservers[msg.sender] && msg.sender != r.user) revert CallerNotReserver(msg.sender);
            _release(r, userOpHash, ReleaseReason.Manual);
        }
    }

    /// @notice Free an EXPIRED Pending/Reserved reservation.
    ///         Permissionless: anyone (SDK monitor, bundler operator,
    ///         the user) can sweep. Required because the aggregate
    ///         cannot enumerate expired entries on-chain — see header
    ///         point 6. Reverts before expiry: an unexpired
    ///         reservation is freed only via `release()`.
    function releaseExpired(bytes32 userOpHash) external {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) {
            revert InvalidReservationStatus(userOpHash, r.status);
        }
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp <= r.expiresAt) revert ReservationExpiryInvalid(r.expiresAt);
        _release(r, userOpHash, ReleaseReason.Expired);
    }

    /// @notice Mark a Pending/Reserved reservation as failed (the op
    ///         was rejected preflight / dropped by the bundler and
    ///         will never be included). Frees the committed amount.
    ///         Called by the reserver, which observes the failure
    ///         off-chain; there is no on-chain signal for "validation
    ///         failed" (see paymaster header decision 6).
    function markFailed(bytes32 userOpHash, string calldata reason) external {
        if (!reservers[msg.sender]) revert CallerNotReserver(msg.sender);
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) {
            revert InvalidReservationStatus(userOpHash, r.status);
        }
        _reservedByUser[r.policyId][r.user] -= r.reservedAmount;
        _reservedByPolicy[r.policyId] -= r.reservedAmount;
        _liveReservationCount[r.policyId][r.user] -= 1;
        r.status = ReservationStatus.Failed;
        emit ReservationFailed(userOpHash, reason);
    }

    /// @notice Reconcile a reservation against the ACTUAL settled cost.
    /// @dev Paymaster-only, called from `postOp` AFTER the stream
    ///      debit and the registry record. Accepts Pending (never
    ///      marked validated) or Reserved. Reverts on terminal status
    ///      (second settle = replay) and on an unknown hash. A
    ///      cancelled stream does NOT revert here (Phase 8.5.62, file 2
    ///      adopted by DELEGATED JUDGMENT, gate 5 — NOT an owner YES):
    ///      D2-C settles a cancelled-stream op base-only through
    ///      postOp, so reaching settle with a cancelled stream is the
    ///      normal path; the R-1 settle check was removed (see the
    ///      removal comment below) and the hold is released exactly as
    ///      on the non-cancel path. The committed amount leaves the
    ///      aggregate in full; the settled cost is already in the
    ///      quota ledgers, so availability moves by exactly
    ///      `-(settled)` net across the lifecycle (see header point 3).
    /// @param settledAmount The paymaster's settled cost for this op
    ///        (`actualGasCost + postOpGasReserveCost`, Finding 1).
    /// @dev Phase 8.5.8 (U-7, B-1:1): the settler is the
    ///      reservation's POLICY's paymaster, read live from the
    ///      registry — OR the stored `paymaster`. The registry leg
    ///      is the 1:1 leg: under the per-policy topology each policy
    ///      has its own paymaster unit, and a shared reservation
    ///      ledger must accept settles from every unit; the old
    ///      singleton gate (`onlyPaymaster`, stored address only)
    ///      rejected every settle from a non-deploy unit with
    ///      `CallerNotPaymaster` (caught and swallowed by the
    ///      paymaster's `postOp`, so the reservation silently stayed
    ///      live instead of settling). The stored leg is the
    ///      owner-delegation leg: the stored paymaster is the
    ///      deploy-time paymaster and can never be re-pointed
    ///      (Phase 8.5.9, CH-27: `setPaymaster` DELETED — the old
    ///      owner re-point transferred `settle` authority to an
    ///      arbitrary address). The registry binding is never
    ///      cleared, so the registry leg resolves even for a revoked
    ///      policy. Residual (CH-27, narrowed): in a SHARED-
    ///      reservation deployment the stored paymaster can settle
    ///      ANY policy's reservation — the per-policy isolation claim
    ///      rests on the owner not pointing the ledger at a unit
    ///      outside the policy's unit (per the §5 procedure each unit
    ///      deploys its OWN reservation, whose stored paymaster IS its
    ///      unit, so the stored leg adds nothing there). The transfer
    ///      half of CH-27 is CLOSED; only this shared-deployment
    ///      residual remains, by design (the two-leg gate must accept
    ///      settles from every unit that shares the ledger).
    function settle(bytes32 userOpHash, uint256 settledAmount) external {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) {
            revert InvalidReservationStatus(userOpHash, r.status);
        }
        // The status check above runs FIRST, so an unknown hash
        // still reverts `InvalidReservationStatus` (not
        // `CallerNotPaymaster` for the zero policy).
        if (
            msg.sender != registry.getPolicyPaymaster(r.policyId)
                && msg.sender != paymaster
        ) {
            revert CallerNotPaymaster(msg.sender);
        }
        // Phase 8.5.19 (R-23 D2-C, PROTOTYPE — design only, NOT
        // shipped): the R-1 defence-in-depth below was REMOVED.
        // It reverted `ReservationStreamCancelled` whenever the
        // reservation's stream was cancelled, on the premise that
        // "the paymaster's _debitStream already reverted first in
        // postOp, so reaching here with a cancelled stream means a
        // direct caller or a future paymaster change". D2-C inverts
        // that premise: a cancelled-stream op now SETTLES base-only
        // through postOp, so reaching settle with a cancelled
        // stream is the NORMAL path — and the check stranded the
        // reservation Pending with quota committed (the S1 N4
        // liveness loss D2-C exists to fix; proven by
        // test_D2C_V11 before this removal). Removal is safe:
        // (1) the CallerNotPaymaster gate above already restricts
        // callers to the policy paymaster / stored paymaster, so
        // the check never guarded against a direct caller — it
        // only ever fired on the legitimate postOp path; (2)
        // settle() never debits the stream — it only releases the
        // reservation's hold (`reservedAmount`) and records the
        // settled amount, and the hold accounting is symmetric
        // (reserve +amount, settle -reserved), so no quota is
        // created: the stream was never debited (D2-C returns 0),
        // the base was debited exactly `settledAmount`, and the
        // unused hold returns to the user exactly as on the
        // non-cancel path. This reverses a second R-1 defence
        // (in addition to the lib's) and needs the same explicit
        // owner decision as D2-C before it may ship.
        // (Removed block: if (r.streamId != bytes32(0)) {
        //   ... isStreamCancelled read ...
        //   if (cancelled) revert ReservationStreamCancelled(r.streamId);
        // })
        uint256 released = r.reservedAmount > settledAmount ? r.reservedAmount - settledAmount : 0;
        uint256 shortfall = settledAmount > r.reservedAmount ? settledAmount - r.reservedAmount : 0;
        _reservedByUser[r.policyId][r.user] -= r.reservedAmount;
        _reservedByPolicy[r.policyId] -= r.reservedAmount;
        _liveReservationCount[r.policyId][r.user] -= 1;
        r.settledAmount = settledAmount;
        r.releasedAmount = released;
        r.shortfall = shortfall;
        r.status = ReservationStatus.Settled;
        emit ReservationSettled(userOpHash, r.reservedAmount, settledAmount, released, shortfall);
    }

    // ------------------------------------------------------------------------
    // Views (paymaster hot path + monitor)
    // ------------------------------------------------------------------------

    /// @notice Full reservation record (reverts for an unknown hash).
    function getReservation(bytes32 userOpHash) external view returns (Reservation memory) {
        Reservation memory r = _reservations[userOpHash];
        if (r.status == ReservationStatus.None) revert ReservationNotFound(userOpHash);
        return r;
    }

    /// @notice Total amount currently committed by Pending/Reserved
    ///         reservations for (policyId, user).
    function reservedFor(bytes32 policyId, address user) external view returns (uint256 reserved) {
        return _reservedByUser[policyId][user];
    }

    /// @notice Phase 8.5 (8.5-LOW-6): total amount currently
    ///         committed by Pending/Reserved reservations across ALL
    ///         users of a policy (the figure `reserve()` subtracts
    ///         from the remaining sponsor budget).
    function reservedByPolicy(bytes32 policyId) external view returns (uint256 reserved) {
        return _reservedByPolicy[policyId];
    }

    /// @notice Phase 8.5 (8.5-LOW-4): count of LIVE
    ///         (Pending/Reserved) reservations for (policyId, user)
    ///         (the figure capped by
    ///         `MAX_LIVE_RESERVATIONS_PER_USER`).
    function liveReservationCount(bytes32 policyId, address user) external view returns (uint256 count) {
        return _liveReservationCount[policyId][user];
    }

    /// @notice Like `reservedFor`, but excluding the caller's OWN
    ///         active, unexpired reservation for `userOpHash` — the
    ///         figure the paymaster subtracts at validation, so an op
    ///         is not charged for its own reservation. An expired own
    ///         reservation is NOT excluded (fail-closed: it still
    ///         counts until released, and the op should have renewed
    ///         it before submitting).
    /// @dev Phase 8.3 (R6): "unexpired" here is judged by the STORED
    ///      hour epoch (`registry.currentHour() <= own.expiresEpoch`),
    ///      not by `block.timestamp <= own.expiresAt` — so this
    ///      validation-path read executes no TIMESTAMP. The absolute
    ///      `expiresAt` still governs `releaseExpired` (execution
    ///      phase) and the monitor. Staleness direction: while the
    ///      stored epoch lags, an expired own reservation is still
    ///      excluded (bounded fail-open, <= 1 x `maxSpendPerTx`, see
    ///      `expiresEpoch`); once the epoch advances past it, the
    ///      reservation counts in the aggregate (fail-closed) until
    ///      swept. Every OTHER expired reservation is never excluded
    ///      — only the op's OWN reservation gets the exclusion.
    function reservedForExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved)
    {
        reserved = _reservedByUser[policyId][user];
        // Phase 8.5.81 (S1): field reads, not an 11-slot struct copy
        // (validation hot path, 50k stipend).
        Reservation storage own = _reservations[userOpHash];
        if (
            (own.status == ReservationStatus.Pending || own.status == ReservationStatus.Reserved)
                && own.policyId == policyId && own.user == user
                && registry.currentHour() <= own.expiresEpoch
        ) {
            reserved -= own.reservedAmount;
        }
        return reserved;
    }

    /// @notice R-23 F-B: like `reservedByPolicy`, but excluding the
    ///         caller's OWN active, unexpired reservation for
    ///         `userOpHash` (the op's worst-case cost is counted
    ///         separately by the paymaster's defender-cap check, so
    ///         counting its reservation too would double-count it).
    ///         Exclusion semantics mirror `reservedForExcluding`
    ///         exactly: Pending/Reserved, bound to exactly
    ///         (`policyId`, `user`), unexpired by the STORED hour
    ///         epoch — no `block.timestamp` executes here, so this
    ///         read is safe on the validation path. An expired own
    ///         reservation is NOT excluded (fail-closed). The
    ///         `user` match matters: an authorized squatter's
    ///         reservation under the victim's hash (documented
    ///         residual in `reserve`) must keep counting against
    ///         the cap, never be excluded as if it were the
    ///         victim's own commitment.
    function reservedByPolicyExcluding(bytes32 policyId, address user, bytes32 userOpHash)
        external
        view
        returns (uint256 reserved)
    {
        reserved = _reservedByPolicy[policyId];
        Reservation storage own = _reservations[userOpHash];
        if (
            (own.status == ReservationStatus.Pending || own.status == ReservationStatus.Reserved)
                && own.policyId == policyId && own.user == user
                && registry.currentHour() <= own.expiresEpoch
        ) {
            reserved -= own.reservedAmount;
        }
        return reserved;
    }

    /// @notice True when a reservation exists and is still active
    ///         (Pending/Reserved) and unexpired.
    function isActive(bytes32 userOpHash) external view returns (bool) {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) return false;
        // forge-lint: disable-next-line(block-timestamp)
        return block.timestamp <= r.expiresAt;
    }

    /// @notice True when a reservation exists for this hash (any
    ///         status, including terminal ones — terminal states are
    ///         permanent replay protection, so "exists" never goes
    ///         back to false). The paymaster uses this to decide
    ///         whether `postOp` has anything to settle; calling
    ///         `settle()` for an unknown hash would revert.
    function hasReservation(bytes32 userOpHash) external view returns (bool exists) {
        return _reservations[userOpHash].status != ReservationStatus.None;
    }

    /// @notice Absolute expiry timestamp of the reservation for
    ///         `userOpHash`, or 0 when no live (Pending/Reserved)
    ///         reservation exists for the hash. See
    ///         `ISponsorshipReservation.reservationExpiry`.
    function reservationExpiry(bytes32 userOpHash) external view returns (uint256 expiresAt) {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) return 0;
        return r.expiresAt;
    }

    /// @notice Phase 8.4 — mandatory-reservation validity check, for
    ///         the paymaster validation path (see
    ///         `ISponsorshipReservation.hasValidReservation`).
    ///         TIMESTAMP-free: expiry is judged by the registry's
    ///         STORED hour epoch against `expiresEpoch`, never by
    ///         `block.timestamp`. Every failure mode reads false
    ///         (missing hash, terminal status, wrong policy/user,
    ///         amount below `minAmount`, epoch-advanced expiry) — the
    ///         paymaster turns a false into `ReservationRequired`
    ///         (fail-closed); the caller distinguishes the modes
    ///         off-chain via `getReservation` / `reservedFor`.
    ///         F-EPOCH-1 note: this view can still read true for a
    ///         wall-clock-expired reservation while the stored epoch
    ///         lags — that is the view-level R6 residue, and it is
    ///         NOT the admission decision. Admission is closed by
    ///         the paymaster's `validUntil` clamp to
    ///         `reservationExpiry(userOpHash)`: an expired
    ///         reservation's op carries a `validUntil` already in the
    ///         past, and the EntryPoint rejects it (AA32) at
    ///         simulation and inclusion. Adding a `block.timestamp`
    ///         check here was REJECTED: it would put a TIMESTAMP on
    ///         the validation path (a structural ERC-7562 regression
    ///         for mandatory policies, unflippable unlike the legacy
    ///         84-byte path) to close a gap the clamp already closes
    ///         with stored state only.
    function hasValidReservation(bytes32 policyId, address user, bytes32 userOpHash, uint256 minAmount)
        external
        view
        returns (bool valid)
    {
        Reservation storage r = _reservations[userOpHash];
        if (r.status != ReservationStatus.Pending && r.status != ReservationStatus.Reserved) return false;
        if (r.policyId != policyId || r.user != user) return false;
        if (r.reservedAmount < minAmount) return false;
        return registry.currentHour() <= r.expiresEpoch;
    }

    // ------------------------------------------------------------------------
    // Internal helpers
    // ------------------------------------------------------------------------

    /// @notice Phase 8.5 (8.5-LOW-5): the named stream must be exactly
    ///         the stream the paymaster links for (policyId, user). A
    ///         reservation may only draw on the linked stream, or on
    ///         no stream when nothing is linked. The paymaster's
    ///         validation only ever uses the LINKED stream, so a
    ///         reservation naming any other stream could never help
    ///         its op validate; it could only inflate the
    ///         availability figure (naming a fat foreign stream) and
    ///         lock quota the user does not have. A codeless paymaster
    ///         address cannot answer the link question, so the check
    ///         is skipped there (legacy behaviour); a wired paymaster
    ///         that cannot answer it is misconfigured and fails
    ///         closed.
    function _checkStreamOwnership(bytes32 policyId, address user, bytes32 streamId) internal view {
        // Phase 8.5.8 (U-7, B-1:1): the stream link is read from
        // the POLICY's paymaster (registry), not the single stored
        // `paymaster` (the deploy-time unit). Under the per-policy
        // topology a reservation under policy P must be checked
        // against P's unit's link; the stored unit's link answers
        // for a different policy and would spuriously mismatch.
        address policyPaymaster = registry.getPolicyPaymaster(policyId);
        if (policyPaymaster == address(0) || policyPaymaster.code.length == 0) return;
        bytes32 linkedStreamId;
        try IPaymasterStreamLink(policyPaymaster).streamOf(policyId, user) returns (bytes32 s) {
            linkedStreamId = s;
        } catch {
            revert ReservationStreamNotConfigured();
        }
        if (streamId != linkedStreamId) revert ReservationStreamMismatch(streamId, linkedStreamId);
    }

    /// @notice Phase 8.5 (8.5-LOW-6): mirror the paymaster's
    ///         budget/daily checks (checks 8–9) at reserve time, so a
    ///         reservation can never commit quota that can never
    ///         validate. The budget check subtracts reservations
    ///         already committed across ALL users of the policy
    ///         (cross-user over-reservation); the daily check
    ///         subtracts this user's own committed reservations.
    ///         Both are advisory-fail-closed: validation still
    ///         enforces budget/daily at admission, so no overspend is
    ///         possible either way — these checks only stop a
    ///         reservation from locking quota for an op that is
    ///         guaranteed to fail validation. Unlimited (0) caps read
    ///         as type(uint256).max and always pass.
    function _checkBudgetAndDaily(bytes32 policyId, address user, uint256 amount, uint256 committed) internal view {
        uint256 remainingBudget = registry.getRemainingBudget(policyId);
        uint256 reservedByPolicy = _reservedByPolicy[policyId];
        uint256 freeBudget = remainingBudget > reservedByPolicy ? remainingBudget - reservedByPolicy : 0;
        if (amount > freeBudget) revert InsufficientBudgetForReservation(amount, freeBudget);
        // `committed` is the caller's _reservedByUser[policyId][user]
        // read (Round 4: no duplicate SLOAD; no external call between
        // the read and here can change it — registry reads are view).
        uint256 remainingDaily = registry.getRemainingDailySpend(policyId, user);
        uint256 freeDaily = remainingDaily > committed ? remainingDaily - committed : 0;
        if (amount > freeDaily) revert InsufficientDailySpendForReservation(amount, freeDaily);
    }

    /// @notice Phase 8.5 (8.5-LOW-4): cap live reservations per
    ///         (policy, user) — without this, a reserver could lock a
    ///         victim's FULL available quota with N distinct hashes
    ///         (each <= maxSpendPerTx). The victim's remediation is a
    ///         single `releaseAll` transaction, and expiry +
    ///         permissionless sweep still bound every lock to <= 1 h.
    function _checkLiveCount(bytes32 policyId, address user) internal view {
        if (_liveReservationCount[policyId][user] >= MAX_LIVE_RESERVATIONS_PER_USER) {
            revert TooManyLiveReservations(policyId, user, MAX_LIVE_RESERVATIONS_PER_USER);
        }
    }

    /// @notice Combined available quota for a reservation: registry
    ///         base remaining + stream accrued (0 when no stream).
    ///         Saturates at type(uint256).max; an unlimited base cap
    ///         stays unlimited. Reverts (fail-closed) when the named
    ///         stream is cancelled, missing, or unwired — reserving
    ///         against quota that can never be debited is exactly the
    ///         Defect 1 shape this ledger exists to prevent.
    function _availableForReservation(bytes32 policyId, address user, bytes32 streamId)
        internal
        view
        returns (uint256 available)
    {
        uint256 base = registry.getRemainingQuota(policyId, user);
        if (base == type(uint256).max) return type(uint256).max;
        uint256 streamAvailable = 0;
        if (streamId != bytes32(0)) {
            if (address(streamController) == address(0)) revert ReservationStreamNotConfigured();
            if (address(streamController).code.length == 0) revert ReservationStreamNotConfigured();
            bool cancelled;
            try streamController.isStreamCancelled(streamId) returns (bool c) {
                cancelled = c;
            } catch {
                cancelled = false;
            }
            if (cancelled) revert ReservationStreamCancelled(streamId);
            // Bug hunt 2026-12-12 (B1): paused == inactive at
            // validation (R-23 D1), so its checkpointed accrual must
            // contribute 0 here — counting it let a reservation lock
            // quota against accrual that can never validate. The
            // reserve itself must NOT revert (unlike cancellation):
            // a mandatory-reservation op whose stream is paused
            // still needs a base-covered reservation to validate
            // base-only (the R-23 fallback flow reserves exactly
            // that way). A controller without the inactive read
            // (legacy mock) falls through to accruedQuota, as
            // before; the honest controller always answers.
            bool inactive;
            try streamController.isStreamInactive(streamId) returns (bool i) {
                inactive = i;
            } catch {
                inactive = false;
            }
            if (!inactive) {
                try streamController.accruedQuota(streamId) returns (uint256 accrued) {
                    streamAvailable = accrued;
                } catch {
                    revert ReservationStreamNotFound(streamId);
                }
            }
        }
        // Phase 8.5.81 (S1): genuinely saturating — the checked add
        // panicked on overflow before the saturation test could run.
        unchecked {
            uint256 total = base + streamAvailable;
            return total < base ? type(uint256).max : total;
        }
    }

    /// @notice Shared release path (manual + expired): frees the
    ///         committed amount and moves the reservation to Released.
    function _release(Reservation storage r, bytes32 userOpHash, ReleaseReason reason) internal {
        _reservedByUser[r.policyId][r.user] -= r.reservedAmount;
        _reservedByPolicy[r.policyId] -= r.reservedAmount;
        _liveReservationCount[r.policyId][r.user] -= 1;
        r.releasedAmount = r.reservedAmount;
        r.status = ReservationStatus.Released;
        emit ReservationReleased(userOpHash, reason);
    }
}
