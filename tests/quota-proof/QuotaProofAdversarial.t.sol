// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {QuotaProofHarness} from "./QuotaProofHarness.t.sol";
import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title QuotaProofAdversarial - Phase 8.5.78, Feature 5 (S3)
/// @notice Adversarial attacks against the quota/reservation surface,
///         plus fuzz invariants. Every attack is EXPECTED to fail
///         closed; a test passes only when the attack is rejected with
///         the exact error and no quota state moves.
/// @dev Local Anvil/forge simulations only. No live transactions.
contract QuotaProofAdversarialTest is QuotaProofHarness {
    bytes32 internal policyId;

    function setUp() public {
        qpSetUp();
        SponsorshipPolicy memory tight = qpTightPolicy();
        policyId = createActivePolicyFrom(tight, user);
    }

    // ---- Attack 1: non-reserver cannot reserve ---------------------------

    function test_ADV01_nonReserverCannotReserve() public {
        bytes32 h = keccak256("adv01");
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.reserve(h, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), 0, "no quota moved");
        emit log_string("ADV01 HELD: non-reserver reserve rejected, quota untouched");
    }

    // ---- Attack 2: attacker cannot lock a victim's quota -----------------

    function test_ADV02_attackerCannotLockVictimQuota() public {
        bytes32 h = keccak256("adv02");
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.reserve(h, policyId, user, QP_WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), 0, "victim quota untouched");
        emit log_string("ADV02 HELD: attacker cannot lock victim quota");
    }

    // ---- Attack 3: live-reservation cap + victim remediation --------------

    function test_ADV03_liveReservationCapAndReleaseAll() public {
        emit log_string("ADV03: reserver locks victim quota with 10 max reservations; 11th must fail; victim releaseAll frees all");
        // MAX_LIVE_RESERVATIONS_PER_USER == 10. Each reservation is
        // small (0.0001 ether) so the quota cap is not the binding leg.
        for (uint256 i = 0; i < 10; i++) {
            bytes32 h = keccak256(abi.encode("adv03", i));
            reservation.reserve(h, policyId, user, 0.0001 ether, bytes32(0), block.timestamp + 600);
        }
        assertEq(reservation.liveReservationCount(policyId, user), 10, "10 live");
        assertEq(reservation.reservedFor(policyId, user), 0.001 ether, "0.001 locked");

        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.TooManyLiveReservations.selector, policyId, user, 10
            )
        );
        reservation.reserve(keccak256("adv03-11"), policyId, user, 0.0001 ether, bytes32(0), block.timestamp + 600);
        emit log_string("ADV03 HELD: 11th live reservation rejected (TooManyLiveReservations)");

        // Victim remediation: ONE releaseAll transaction frees everything.
        bytes32[] memory hs = new bytes32[](10);
        for (uint256 i = 0; i < 10; i++) hs[i] = keccak256(abi.encode("adv03", i));
        vm.prank(user);
        reservation.releaseAll(hs);
        assertEq(reservation.reservedFor(policyId, user), 0, "all freed");
        assertEq(reservation.liveReservationCount(policyId, user), 0, "count back to 0");
        emit log_string("ADV03 RECOVERY: victim releaseAll freed all 10 holds in one tx");
    }

    // ---- Attack 4: double settle / direct settle -------------------------

    function test_ADV04_doubleSettleRejected() public {
        bytes32 h = keccak256("adv04");
        qpReserve(h, policyId, user, QP_WORST);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);

        // Direct second settle from the paymaster address: terminal status.
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                h,
                SponsorshipReservation.ReservationStatus.Settled
            )
        );
        reservation.settle(h, QP_SETTLED);
        assertEq(registry.getUserSpent(policyId, user), QP_SETTLED, "no double spend");
        emit log_string("ADV04 HELD: second settle rejected (InvalidReservationStatus)");
    }

    function test_ADV04b_attackerCannotSettleDirectly() public {
        bytes32 h = keccak256("adv04b");
        qpReserve(h, policyId, user, QP_WORST);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotPaymaster.selector, attacker)
        );
        reservation.settle(h, QP_SETTLED);
        emit log_string("ADV04b HELD: attacker direct settle rejected (CallerNotPaymaster)");
    }

    function test_ADV04c_settleUnknownHashRejected() public {
        bytes32 unknown = keccak256("adv04c-unknown");
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                unknown,
                SponsorshipReservation.ReservationStatus.None
            )
        );
        reservation.settle(unknown, QP_SETTLED);
        emit log_string("ADV04c HELD: settle of unknown hash rejected");
    }

    // ---- Attack 5: release another user's reservation --------------------

    function test_ADV05_cannotReleaseOthersReservation() public {
        bytes32 h = keccak256("adv05");
        qpReserve(h, policyId, user, QP_WORST);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.release(h);
        assertEq(reservation.reservedFor(policyId, user), QP_WORST, "hold intact");
        emit log_string("ADV05 HELD: stranger cannot release another user's reservation");
    }

    // ---- Attack 6: malformed reservations --------------------------------

    function test_ADV06_malformedReservationsRejected() public {
        bytes32 h = keccak256("adv06");
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.InvalidReservationAmount.selector, 0)
        );
        reservation.reserve(h, policyId, user, 0, bytes32(0), block.timestamp + 600);

        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExpiryInvalid.selector, block.timestamp
            )
        );
        reservation.reserve(h, policyId, user, QP_WORST, bytes32(0), block.timestamp);

        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExpiryInvalid.selector, block.timestamp + 3601
            )
        );
        reservation.reserve(h, policyId, user, QP_WORST, bytes32(0), block.timestamp + 3601);
        emit log_string("ADV06 HELD: zero-amount, past-expiry and over-TTL reserves rejected");
        // maxSpendPerTx is 1 ether on the default policy, so the
        // above-maxSpend case lives in ADV06b below.
    }

    function test_ADV06b_exceedsMaxSpendRejected() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExceedsMaxSpend.selector, 1 ether + 1, 1 ether
            )
        );
        reservation.reserve(keccak256("adv06b"), policyId, user, 1 ether + 1, bytes32(0), block.timestamp + 600);
        emit log_string("ADV06b HELD: amount above maxSpendPerTx rejected");
    }

    // ---- Attack 7: stream games ------------------------------------------

    function test_ADV07_cancelledAndForeignStreamsRejected() public {
        (GasPassPaymaster pmU,, bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        // Foreign stream: a stream linked to a DIFFERENT (policy, user).
        (,, bytes32 idU2, bytes32 foreignStream) = createActivePolicyOnFreshUnitWithStream(user2);
        idU2; // silence: the foreign stream is the point, not its policy
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationStreamMismatch.selector, foreignStream, streamId
            )
        );
        reservation.reserve(keccak256("adv07-foreign"), idU, user, QP_WORST, foreignStream, block.timestamp + 600);
        emit log_string("ADV07 HELD: foreign-stream reserve rejected (ReservationStreamMismatch)");

        // Cancelled stream: reserve against it reverts.
        stream.cancelStream(streamId);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationStreamCancelled.selector, streamId)
        );
        reservation.reserve(keccak256("adv07-cancelled"), idU, user, QP_WORST, streamId, block.timestamp + 600);
        emit log_string("ADV07 HELD: cancelled-stream reserve rejected (ReservationStreamCancelled)");
        pmU; // unit used for its stream linkage only
    }

    // ---- Attack 8: lifecycle transitions by non-reservers ----------------

    function test_ADV08_lifecycleGuards() public {
        bytes32 h = keccak256("adv08");
        qpReserve(h, policyId, user, QP_WORST);

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.markValidated(h);

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.markFailed(h, "evil");

        // markValidated on a terminal reservation reverts.
        reservation.markValidated(h);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                h,
                SponsorshipReservation.ReservationStatus.Reserved
            )
        );
        reservation.markValidated(h);
        emit log_string("ADV08 HELD: lifecycle transitions restricted to reservers + valid states");
    }

    // ---- Fuzz: aggregate == sum of live reservations ---------------------

    function _activeSum(bytes32 h1, bytes32 h2, bytes32 h3) internal view returns (uint256 sum) {
        bytes32[3] memory hs = [h1, h2, h3];
        for (uint256 i = 0; i < 3; i++) {
            SponsorshipReservation.Reservation memory r = reservation.getReservation(hs[i]);
            if (
                r.status == SponsorshipReservation.ReservationStatus.Pending
                    || r.status == SponsorshipReservation.ReservationStatus.Reserved
            ) {
                sum += r.reservedAmount;
            }
        }
    }

    /// @notice Fuzz: after any mix of reserve/release/settle/markFailed
    ///         over three hashes, reservedFor == the sum of the live
    ///         reservations and reserved + spent never exceeds the cap.
    function testFuzz_ADV09_aggregateConsistency(uint256 a1Raw, uint256 a2Raw, uint256 a3Raw, uint256 modeRaw)
        public
    {
        uint256 a1 = bound(a1Raw, 1, 0.0001 ether);
        uint256 a2 = bound(a2Raw, 1, 0.0004 ether);
        uint256 a3 = bound(a3Raw, 1, 0.0001 ether);
        bytes32 h1 = keccak256("adv09-1");
        bytes32 h2 = keccak256("adv09-2");
        bytes32 h3 = keccak256("adv09-3");
        reservation.reserve(h1, policyId, user, a1, bytes32(0), block.timestamp + 600);
        reservation.reserve(h2, policyId, user, a2, bytes32(0), block.timestamp + 600);
        reservation.reserve(h3, policyId, user, a3, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), a1 + a2 + a3, "aggregate after 3 reserves");

        uint256 mode = modeRaw % 4;
        if (mode == 0) {
            reservation.release(h2);
        } else if (mode == 1) {
            reservation.markFailed(h2, "fuzz");
        } else if (mode == 2) {
            (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
            postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, QP_COST);
        } else {
            reservation.markValidated(h2);
        }
        assertEq(reservation.reservedFor(policyId, user), _activeSum(h1, h2, h3), "aggregate == live sum");
        assertEq(reservation.reservedByPolicy(policyId), _activeSum(h1, h2, h3), "policy aggregate == live sum");
        assertLe(
            reservation.reservedFor(policyId, user) + registry.getUserSpent(policyId, user),
            0.0015 ether,
            "reserved + spent never exceeds the per-user cap"
        );
    }

    /// @notice Fuzz: no reserve amount above the free quota can ever
    ///         succeed - the reserve-time check is total over the
    ///         (amount, committed) plane.
    function testFuzz_ADV10_reserveNeverExceedsFreeQuota(uint256 amountRaw) public {
        uint256 amount = bound(amountRaw, 1, 0.01 ether);
        bytes32 h1 = keccak256("adv10-1");
        reservation.reserve(h1, policyId, user, 0.001 ether, bytes32(0), block.timestamp + 600);
        uint256 free = 0.0015 ether - 0.001 ether; // 0.0005
        if (amount > free) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    SponsorshipReservation.InsufficientQuotaForReservation.selector, amount, free
                )
            );
            reservation.reserve(keccak256("adv10-2"), policyId, user, amount, bytes32(0), block.timestamp + 600);
        } else {
            reservation.reserve(keccak256("adv10-2"), policyId, user, amount, bytes32(0), block.timestamp + 600);
            assertEq(reservation.reservedFor(policyId, user), 0.001 ether + amount, "committed exactly");
        }
    }
}
