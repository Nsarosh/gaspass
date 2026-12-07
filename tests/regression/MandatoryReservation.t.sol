// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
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
/// @dev All validation goes through `validateAsEntryPointWithHash`
///      (the EntryPoint prank), i.e. the same function the real
///      EntryPoint calls at inclusion — a direct-submission bypass is
///      therefore tested, not just an SDK path.
contract MandatoryReservationTest is GasPassHarness {
    bytes32 internal mandatoryId;
    bytes32 internal plainId;
    bytes32 internal constant HASH_A = keccak256("mandatory-a");
    bytes32 internal constant HASH_B = keccak256("mandatory-b");

    uint256 internal constant WORST = 1_120_000 gwei; // default op worst-case: 1,120,000 gas * 1 gwei
    uint256 internal constant COST = 0.00032 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        mandatoryId = createActivePolicyFrom(p, user);
        plainId = createActivePolicy(user2);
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
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    // ---- (2) zero reservation address (bypass 1) ----

    function test_mandatory_zeroReservationAddress_reverts() public {
        paymaster.setReservation(address(0));
        vm.expectRevert(GasPassPaymaster.ReservationNotConfigured.selector);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    // ---- (3) disconnected / misconfigured layer (bypass 4) ----

    function test_mandatory_codelessReservationAddress_reverts() public {
        paymaster.setReservation(makeAddr("ghost-reservation"));
        vm.expectRevert(GasPassPaymaster.ReservationNotConfigured.selector);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    // ---- (4) wrong policy / wrong user binding (bypass 5/7) ----

    function test_mandatory_reservationForWrongPolicy_reverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        bytes32 otherId = createActivePolicyFrom(p, user);
        _reserve(HASH_A, otherId, user, WORST, block.timestamp + 600);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    function test_mandatory_reservationForWrongUser_reverts() public {
        _reserve(HASH_A, mandatoryId, user2, WORST, block.timestamp + 600);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    // ---- (5) under-reserved: a token reservation must not satisfy the check ----

    function test_mandatory_underReserved_reverts() public {
        _reserveA(WORST - 1);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    function test_mandatory_oneWeiReservation_reverts() public {
        _reserveA(1);
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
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
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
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
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    function test_mandatory_failedReservation_reverts() public {
        _reserveA(WORST);
        reservation.markFailed(HASH_A, "validation failed");
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    // ---- (8) settled reservation cannot be replayed (bypass 7) ----

    function test_mandatory_settledReservationCannotReplay() public {
        _reserveA(WORST);
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertEq(uint256(reservation.getReservation(HASH_A).status), uint256(SponsorshipReservation.ReservationStatus.Settled));
        // Same hash again: the reservation is terminal, so the second
        // validation fails closed instead of double-spending quota.
        _expectReservationRequired(mandatoryId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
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
            validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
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
            validateAsEntryPointWithHash(buildUserOp(user2, plainId), WORST, HASH_A);
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertGt(registry.getUserSpent(plainId, user2), 0, "spend recorded");
    }

    // ---- (11) concurrent ops under one mandatory policy (bypass 8) ----

    function test_mandatory_concurrent_reservedPassesUnreservedFails() public {
        _reserve(HASH_A, mandatoryId, user, WORST, block.timestamp + 600);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
        _expectReservationRequired(mandatoryId, HASH_B);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_B);
    }

    function test_mandatory_concurrent_bothReservedPass() public {
        _reserve(HASH_A, mandatoryId, user, WORST, block.timestamp + 600);
        _reserve(HASH_B, mandatoryId, user, WORST, block.timestamp + 600);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_B);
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
        validateAsEntryPointWithHash(buildUserOp(user, mandatoryId), WORST, HASH_A);
    }

    function test_enablingRequiresReservation_isTighteningImmediate() public {
        // Enabling on a live (ACTIVE) plain policy takes effect at the
        // next validation with no pause required.
        SponsorshipPolicy memory updated = registry.getPolicy(plainId);
        updated.requiresReservation = true;
        registry.updatePolicy(plainId, updated);
        _expectReservationRequired(plainId, HASH_A);
        validateAsEntryPointWithHash(buildUserOp(user2, plainId), WORST, HASH_A);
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
}
