// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title MandatoryReservation — Phase 8.4 (P0) tests
/// @notice Proves the Phase 8.3 residue is closed at CONTRACT level:
///         a policy with `requiresReservation == true` rejects every
///         UserOp without a valid pre-reservation for its exact
///         userOpHash — including SDK opt-outs (`reserve: false`,
///         `reservation.enabled: false`), a zero / disconnected /
///         codeless reservation layer, and direct UserOp submissions
///         that skip the SDK entirely. Every test below FAILS on the
///         Phase 8.3 code (no `requiresReservation` field, no
///         `_requireReservationIfMandatory` check) and PASSES on the
///         Phase 8.4 code. Policies with `requiresReservation == false`
///         keep the opt-in behaviour (compatibility test 12).
/// @dev All validation goes through `validateAsEntryPointOnWithHash`
///      (the EntryPoint prank, through the fresh per-policy unit
///      that hosts the policy — Phase 8.5.8, U-7 §7 / B-1:1), i.e.
///      the same function the real EntryPoint calls at inclusion —
///      a direct-submission bypass is therefore tested, not just an
///      SDK path. `maxCost` is 0 on these direct validations (no
///      prefund was ever debited; the funding check then reads the
///      pre-debit gap — see PolicyAllowlist._validate).
contract MandatoryReservationTest is GasPassHarness {
    // Phase 8.5.13 (CH-43): stdstore bypass for codeless-pointer
    // states the setters now reject — see the codeless-reservation
    // test below.
    using stdStorage for StdStorage;
    bytes32 internal mandatoryId;
    bytes32 internal plainId;
    // Phase 8.5.8 (U-7, 1:1): the two policies live on two FRESH
    // per-policy units (setUp can no longer bind both to the harness
    // paymaster); every validation below goes through the unit that
    // hosts its policy, via `validateAsEntryPointOnWithHash`.
    GasPassPaymaster internal mandatoryPm;
    GasPassPaymaster internal plainPm;
    bytes32 internal constant HASH_A = keccak256("mandatory-a");
    bytes32 internal constant HASH_B = keccak256("mandatory-b");

    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case: 1,170,000 gas * 1 gwei
    uint256 internal constant COST = 0.00032 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        (mandatoryPm, mandatoryId) = createActivePolicyFromOnFreshPaymaster(p, user);
        (plainPm, plainId) = createActivePolicyOnFreshPaymaster(user2);
    }

    function _reserve(bytes32 hash, bytes32 policyId, address who, uint256 amount, uint256 expiresAt) internal {
        reservation.reserve(hash, policyId, who, amount, bytes32(0), expiresAt);
    }

    function _reserveA(uint256 amount) internal {
        _reserve(HASH_A, mandatoryId, user, amount, block.timestamp + 600);
    }

    function _expectReservationRequired(bytes32 policyId, bytes32 hash) internal {
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.ReservationRequired.selector, policyId, hash)
        );
    }

    // ---- (1) direct UserOp submission, no reservation (bypass 6) ----

    /// @notice The headline bypass: a UserOp built and submitted
    ///         directly (no SDK, no reservation) under a mandatory
    ///         policy is rejected at the contract.
    function test_mandatory_directUserOpWithoutReservation_reverts() public {
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    // ---- (2) zero reservation address (bypass 1) ----

    function test_mandatory_zeroReservationAddress_reverts() public {
        // Phase 8.5.9 (Change 8 freeze): the reservation pointer can
        // no longer be disconnected after binding — the mandatory
        // unit is constructed with NO reservation at all.
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(freshDefender()), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymasterWith(pm, user, p);
        vm.expectRevert(GasPassPaymaster.ReservationNotConfigured.selector);
        validateAsEntryPointOnWithHash(pm, buildUserOpForPaymaster(address(pm), user, id), 0, HASH_A);
    }

    // ---- (3) disconnected / misconfigured layer (bypass 4) ----

    function test_mandatory_codelessReservationAddress_reverts() public {
        // Phase 8.5.9 freeze migration: same fresh-unit
        // construction, with a codeless (ghost) reservation address.
        // Phase 8.5.13 (CH-43): the setter now rejects codeless
        // addresses, so the codeless-reservation state is reached by
        // writing the slot directly (test-only bypass — no public path
        // can wire it anymore). The downstream assertion below
        // (validation reverts ReservationNotConfigured) is unchanged.
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        address ghost = makeAddr("ghost-reservation");
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(freshDefender()), address(stream), address(0)
        );
        stdstore.target(address(pm)).sig("reservation()").checked_write(ghost);
        bytes32 id = createActivePolicyOnPaymasterWith(pm, user, p);
        vm.expectRevert(GasPassPaymaster.ReservationNotConfigured.selector);
        validateAsEntryPointOnWithHash(pm, buildUserOpForPaymaster(address(pm), user, id), 0, HASH_A);
    }

    // ---- (4) wrong policy / wrong user binding (bypass 5/7) ----

    function test_mandatory_reservationForWrongPolicy_reverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        // Phase 8.5.8 (U-7, 1:1): the other policy lives on its own
        // fresh unit (the harness paymaster already hosts plainId's
        // unit chain — see setUp); only its id is used below.
        (, bytes32 otherId) = createActivePolicyFromOnFreshPaymaster(p, user);
        _reserve(HASH_A, otherId, user, WORST, block.timestamp + 600);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    function test_mandatory_reservationForWrongUser_reverts() public {
        // S1-02 fix: reserve() now requires the named user to be
        // authorized under the policy, so authorize user2 first —
        // the assertion below (a reservation bound to the WRONG user
        // does not satisfy `user`'s mandatory check) is unchanged.
        registry.authorizeUser(mandatoryId, user2, 0);
        _reserve(HASH_A, mandatoryId, user2, WORST, block.timestamp + 600);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    // ---- (5) under-reserved: a token reservation must not satisfy the check ----

    function test_mandatory_underReserved_reverts() public {
        _reserveA(WORST - 1);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    function test_mandatory_oneWeiReservation_reverts() public {
        _reserveA(1);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    // ---- (6) expired reservation (bypass 7) ----

    function test_mandatory_expiredReservation_reverts() public {
        _reserveA(WORST);
        // Warp past the reservation's hour-bucket expiry and advance
        // the registry's STORED hour epoch past expiresEpoch (the
        // validation path judges expiry by stored epoch, never by
        // block.timestamp — Phase 8.3 R6).
        uint256 expiresEpoch = (block.timestamp + 600) / 1 hours;
        vm.warp((expiresEpoch + 1) * 1 hours + 1);
        registry.rolloverHour();
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        // The expired reservation is still committed until swept
        // (fail-closed aggregate): it over-states committed quota,
        // never understates it.
        assertEq(uint256(reservation.getReservation(HASH_A).status), uint256(SponsorshipReservation.ReservationStatus.Pending));
        assertEq(reservation.reservedFor(mandatoryId, user), WORST, "expired reservation still committed");
    }

    // ---- (7) released / failed reservations (bypass 7) ----

    function test_mandatory_releasedReservation_reverts() public {
        _reserveA(WORST);
        reservation.release(HASH_A);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    function test_mandatory_failedReservation_reverts() public {
        _reserveA(WORST);
        reservation.markFailed(HASH_A, "validation failed");
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    // ---- (8) settled reservation cannot be replayed (bypass 7) ----

    function test_mandatory_settledReservationCannotReplay() public {
        _reserveA(WORST);
        (bytes memory context,) =
            validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        postOpAsEntryPointOn(mandatoryPm, PostOpMode.opSucceeded, context, COST);
        assertEq(uint256(reservation.getReservation(HASH_A).status), uint256(SponsorshipReservation.ReservationStatus.Settled));
        // Same hash again: the reservation is terminal, so the second
        // validation fails closed instead of double-spending quota.
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        // And the hash can never be re-reserved (hash-once-ever).
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, HASH_A)
        );
        _reserveA(WORST);
    }

    // ---- (9) valid reservation passes and settles (positive control) ----

    function test_mandatory_validReservation_passesAndSettles() public {
        _reserveA(WORST);
        (bytes memory context,) =
            validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        postOpAsEntryPointOn(mandatoryPm, PostOpMode.opSucceeded, context, COST);
        assertGt(registry.getUserSpent(mandatoryId, user), 0, "spend recorded");
        assertEq(uint256(reservation.getReservation(HASH_A).status), uint256(SponsorshipReservation.ReservationStatus.Settled));
        assertEq(reservation.reservedFor(mandatoryId, user), 0, "aggregate freed after settle");
    }

    // ---- (10) compatibility: explicitly non-reservation policies unchanged ----

    function test_nonMandatory_noReservation_passes() public {
        // plainId has requiresReservation == false and the reservation
        // layer IS wired — an unreserved op still validates exactly
        // as in Phase 8.3 (opt-in race, bounded by (N-1) x maxSpendPerTx).
        (bytes memory context,) =
            validateAsEntryPointOnWithHash(plainPm, buildUserOpForPaymaster(address(plainPm), user2, plainId), 0, HASH_A);
        postOpAsEntryPointOn(plainPm, PostOpMode.opSucceeded, context, COST);
        assertGt(registry.getUserSpent(plainId, user2), 0, "spend recorded");
    }

    // ---- (11) concurrent ops under one mandatory policy (bypass 8) ----

    function test_mandatory_concurrent_reservedPassesUnreservedFails() public {
        _reserve(HASH_A, mandatoryId, user, WORST, block.timestamp + 600);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        _expectReservationRequired(mandatoryId, HASH_B);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_B);
    }

    function test_mandatory_concurrent_bothReservedPass() public {
        _reserve(HASH_A, mandatoryId, user, WORST, block.timestamp + 600);
        _reserve(HASH_B, mandatoryId, user, WORST, block.timestamp + 600);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_B);
    }

    // ---- (12) turning the requirement OFF is loosening (needs PAUSED) ----

    function test_disablingRequiresReservation_needsPause() public {
        SponsorshipPolicy memory updated = registry.getPolicy(mandatoryId);
        updated.requiresReservation = false;
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.PolicyMustBePausedForLoosening.selector, mandatoryId
            )
        );
        registry.updatePolicy(mandatoryId, updated);
        // Pause, then the same update is allowed; re-activate and the
        // policy now sponsors unreserved ops.
        registry.pausePolicy(mandatoryId);
        registry.updatePolicy(mandatoryId, updated);
        registry.activatePolicy(mandatoryId);
        assertFalse(registry.getPolicy(mandatoryId).requiresReservation);
        validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
    }

    function test_enablingRequiresReservation_isTighteningImmediate() public {
        // Enabling on a live (ACTIVE) plain policy takes effect at the
        // next validation with no pause required.
        SponsorshipPolicy memory updated = registry.getPolicy(plainId);
        updated.requiresReservation = true;
        registry.updatePolicy(plainId, updated);
        _expectReservationRequired(plainId, HASH_A);
        validateAsEntryPointOnWithHash(plainPm, buildUserOpForPaymaster(address(plainPm), user2, plainId), 0, HASH_A);
    }

    // ---- (13) hasValidReservation unit checks ----

    /// @notice Unauthorized relayer: an address that is neither an
    ///         authorized reserver nor the user cannot reserve quota
    ///         for anyone (the relayer role is owner-granted, and a
    ///         compromised/unauthorized relayer can at worst lock a
    ///         user's OWN quota until expiry — it cannot spend it).
    function test_reserve_unauthorizedRelayer_reverts() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.reserve(HASH_A, mandatoryId, user, WORST, bytes32(0), block.timestamp + 600);
    }

    function test_hasValidReservation_unit() public {
        assertFalse(reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST));
        _reserveA(WORST);
        assertTrue(reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST));
        assertTrue(reservation.hasValidReservation(mandatoryId, user, HASH_A, 1));
        assertFalse(reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST + 1));
        assertFalse(reservation.hasValidReservation(mandatoryId, user2, HASH_A, WORST));
        assertFalse(reservation.hasValidReservation(plainId, user, HASH_A, WORST));
        reservation.release(HASH_A);
        assertFalse(reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST));
    }

    // ---- (14) F-EPOCH-1 — stored-epoch staleness vs. the validUntil clamp ----
    //
    // The audit's literal test ("expire a reservation, delay rollover,
    // assert hasValidReservation returns false") CANNOT pass without
    // reading block.timestamp on the validation path — a banned opcode
    // (ERC-7562) and a structural, unflippable safe-mode regression
    // for mandatory policies. The fix instead closes the ADMISSION
    // consequence with stored state only: the paymaster clamps
    // validationData.validUntil to the reservation's stored expiresAt,
    // so the EntryPoint rejects the op (AA32) even while the
    // epoch-based view still reads true. These tests prove that
    // enforcement, and document the view-level residue honestly
    // (hasValidReservation == true with a stale epoch is EXPECTED
    // here — it is not the admission decision).

    /// @notice F-EPOCH-1 headline: a wall-clock-expired reservation
    ///         whose stored hour epoch has NOT advanced (no rollover)
    ///         still reads valid in `hasValidReservation` — but the
    ///         op it would admit carries a `validUntil` already in
    ///         the past (clamped to the stored `expiresAt`), so the
    ///         EntryPoint rejects it at simulation/inclusion (AA32).
    ///         Admission is closed; the view-level staleness is not
    ///         exploitable. Fails on pre-fix code (validUntil would
    ///         be the far-future caller anchor, and the op would be
    ///         includable on the stale epoch alone).
    function test_epoch_stale_expiredReservation_rejectedByValidUntil() public {
        uint256 expiresAt = block.timestamp + 600;
        _reserve(HASH_A, mandatoryId, user, WORST, expiresAt);
        // Warp 1s past expiry — same hour bucket, and NO rolloverHour:
        // the stored epoch is stale by construction.
        vm.warp(expiresAt + 1);
        assertTrue(
            reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST),
            "stale epoch: view still reads true (documented R6 residue)"
        );
        // Validation itself does NOT revert on the stale epoch — the
        // enforcement is the clamped validUntil, not a revert here.
        (, uint256 validationData) =
            validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        uint256 validUntil = validationData >> 160;
        assertEq(validUntil, expiresAt, "validUntil clamped to the stored reservation expiry");
        assertLt(validUntil, block.timestamp, "clamped validUntil is already past: EntryPoint must AA32");
    }

    /// @notice F-EPOCH-1 positive control: a LIVE reservation under
    ///         a stale epoch still validates, with validUntil clamped
    ///         to its (future) expiresAt. The clamp tightens the
    ///         window to the reservation's life; it does not break
    ///         live reservations.
    function test_epoch_stale_liveReservation_stillValidates() public {
        uint256 expiresAt = block.timestamp + 600;
        _reserve(HASH_A, mandatoryId, user, WORST, expiresAt);
        vm.warp(block.timestamp + 300); // still live, epoch stale
        assertTrue(reservation.hasValidReservation(mandatoryId, user, HASH_A, WORST));
        (, uint256 validationData) =
            validateAsEntryPointOnWithHash(mandatoryPm, buildUserOpForPaymaster(address(mandatoryPm), user, mandatoryId), 0, HASH_A);
        uint256 validUntil = validationData >> 160;
        assertEq(validUntil, expiresAt, "validUntil clamped to the reservation expiry");
        assertGt(validUntil, block.timestamp, "live reservation: validUntil still in the future");
    }

    /// @notice F-EPOCH-1 scope guard: a NON-mandatory policy is NOT
    ///         clamped to an expired reservation — the op does not
    ///         need a reservation to be admitted, so its validUntil
    ///         stays the caller anchor. No regression for the default
    ///         (opt-in reservation) flow.
    function test_epoch_stale_expiredReservation_nonMandatory_stillValidates() public {
        // NOTE: plainId authorizes user2 (setUp), not user.
        uint256 expiresAt = block.timestamp + 600;
        _reserve(HASH_A, plainId, user2, WORST, expiresAt);
        vm.warp(expiresAt + 1); // expired, epoch stale (no rollover)
        (, uint256 validationData) =
            validateAsEntryPointOnWithHash(plainPm, buildUserOpForPaymaster(address(plainPm), user2, plainId), 0, HASH_A);
        uint256 validUntil = validationData >> 160;
        assertEq(validUntil, block.timestamp + 900, "non-mandatory: validUntil stays the caller anchor");
        assertGt(validUntil, block.timestamp, "non-mandatory op still valid");
    }

    /// @notice `reservationExpiry` view: live reservation -> its
    ///         expiresAt; unknown hash -> 0; terminal (released)
    ///         reservation -> 0 (never clamps an op).
    function test_reservationExpiry_view() public {
        assertEq(reservation.reservationExpiry(HASH_A), 0, "unknown hash -> 0");
        uint256 expiresAt = block.timestamp + 600;
        _reserveA(WORST);
        assertEq(reservation.reservationExpiry(HASH_A), expiresAt, "live reservation -> expiresAt");
        reservation.release(HASH_A);
        assertEq(reservation.reservationExpiry(HASH_A), 0, "released reservation -> 0");
    }
}
