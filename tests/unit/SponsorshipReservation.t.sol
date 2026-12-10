// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title SponsorshipReservation unit tests (Feature 2)
/// @notice Pins the reservation lifecycle: reserve / markValidated /
///         release / releaseExpired / markFailed / settle, replay
///         protection (one reservation per userOpHash, ever), expiry,
///         quota/maxSpend bounds, and the fail-closed cancelled-stream
///         behaviour (R-1). No existing test was touched; the harness
///         gains only an additive deployReservation() helper.
contract SponsorshipReservationTest is GasPassHarness {
    bytes32 internal policyId;
    bytes32 internal constant HASH_A = keccak256("reservation-a");
    bytes32 internal constant HASH_B = keccak256("reservation-b");

    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case: 1,170,000 gas * 1 gwei
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
    }

    function _reserveA(uint256 amount) internal {
        reservation.reserve(HASH_A, policyId, user, amount, bytes32(0), block.timestamp + 600);
    }

    function _assertStatus(bytes32 hash, SponsorshipReservation.ReservationStatus want) internal view {
        SponsorshipReservation.Reservation memory r = reservation.getReservation(hash);
        assertEq(uint256(r.status), uint256(want), "reservation status mismatch");
    }

    // ================= reserve() =================

    function test_reserve_createsPendingAndCommitsAggregate() public {
        _reserveA(WORST);
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(r.policyId, policyId, "policy");
        assertEq(r.user, user, "user");
        assertEq(r.reservedAmount, WORST, "reserved amount");
        assertEq(r.settledAmount, 0, "settled starts 0");
        assertEq(uint256(r.status), uint256(SponsorshipReservation.ReservationStatus.Pending), "Pending");
        assertEq(reservation.reservedFor(policyId, user), WORST, "aggregate committed");
        assertTrue(reservation.isActive(HASH_A), "active");
        assertTrue(reservation.hasReservation(HASH_A), "exists");
    }

    function test_reserve_duplicateHashReverts() public {
        _reserveA(WORST);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, HASH_A)
        );
        _reserveA(WORST);
    }

    function test_reserve_zeroAmountReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.InvalidReservationAmount.selector, 0)
        );
        reservation.reserve(HASH_A, policyId, user, 0, bytes32(0), block.timestamp + 600);
    }

    function test_reserve_expiryInPastReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExpiryInvalid.selector, block.timestamp
            )
        );
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp);
    }

    function test_reserve_ttlTooLongReverts() public {
        uint256 tooFar = block.timestamp + reservation.MAX_RESERVATION_TTL() + 1;
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationExpiryInvalid.selector, tooFar)
        );
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), tooFar);
    }

    function test_reserve_maxTtlAccepted() public {
        reservation.reserve(
            HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + reservation.MAX_RESERVATION_TTL()
        );
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Pending);
    }

    function test_reserve_exceedsQuotaReverts() public {
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture —
        // no validation runs through a paymaster, so the policy
        // is bound to a dummy paymaster address.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.paymaster = address(uint160(uint256(keccak256("sponsorship-reservation-dummy-pm"))));
        tight.perUserCap = 0.001 ether;
        bytes32 tightId = createActivePolicyFrom(tight, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, 0.002 ether, 0.001 ether
            )
        );
        reservation.reserve(HASH_B, tightId, user, 0.002 ether, bytes32(0), block.timestamp + 600);
    }

    function test_reserve_secondReservationCountsFirst() public {
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture —
        // no validation runs through a paymaster, so the policy
        // is bound to a dummy paymaster address.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.paymaster = address(uint160(uint256(keccak256("sponsorship-reservation-dummy-pm"))));
        tight.perUserCap = 0.0015 ether;
        bytes32 tightId = createActivePolicyFrom(tight, user);
        reservation.reserve(HASH_A, tightId, user, 0.001 ether, bytes32(0), block.timestamp + 600);
        // Only 0.0005 ether free now.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector, 0.001 ether, 0.0005 ether
            )
        );
        reservation.reserve(HASH_B, tightId, user, 0.001 ether, bytes32(0), block.timestamp + 600);
    }

    function test_reserve_exceedsMaxSpendReverts() public {
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture —
        // no validation runs through a paymaster, so the policy
        // is bound to a dummy paymaster address.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.paymaster = address(uint160(uint256(keccak256("sponsorship-reservation-dummy-pm"))));
        tight.maxSpendPerTx = 0.0005 ether;
        bytes32 tightId = createActivePolicyFrom(tight, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExceedsMaxSpend.selector, 0.001 ether, 0.0005 ether
            )
        );
        reservation.reserve(HASH_A, tightId, user, 0.001 ether, bytes32(0), block.timestamp + 600);
    }

    function test_reserve_inactivePolicyReverts() public {
        // Phase 8.5.8 (U-7, 1:1): DRAFT fixture on a dummy
        // paymaster (see `test_reserve_exceedsQuotaReverts`).
        SponsorshipPolicy memory draft = defaultPolicy();
        draft.paymaster = address(uint160(uint256(keccak256("sponsorship-reservation-dummy-pm"))));
        bytes32 draftId = registry.createPolicy(draft);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.PolicyNotActive.selector, draftId)
        );
        reservation.reserve(HASH_A, draftId, user, WORST, bytes32(0), block.timestamp + 600);
    }

    function test_reserve_onlyReserverOrSelf() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        // The user themself may self-reserve (no relayer trust needed).
        vm.prank(user);
        reservation.reserve(HASH_A, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Pending);
    }

    function test_reserve_cancelledStreamReverts() public {
        // Phase 8.5.10 (CH-44): the stream must be linked before
        // binding, and this file's fixture must stay link-free (the
        // reservation ownership check reads the raw link) — so the
        // stream test runs on a fresh unit with a pre-linked stream.
        (, , bytes32 idU, bytes32 streamId) = createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.cancelStream(streamId);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationStreamCancelled.selector, streamId)
        );
        reservation.reserve(HASH_A, idU, user, WORST, streamId, block.timestamp + 600);
    }

    /// @notice Phase 8.5 (8.5-LOW-5): a reservation naming a stream
    ///         that is not the paymaster-linked stream for
    ///         (policyId, user) reverts `ReservationStreamMismatch`
    ///         — including an unknown/ghost stream when nothing is
    ///         linked (linked == bytes32(0)). The old expectation was
    ///         `ReservationStreamNotFound`; the stream-ownership
    ///         check now runs first and fails closed with the more
    ///         specific error. The fail-closed property is unchanged:
    ///         no reservation is created for an unlinked stream.
    function test_reserve_unknownStreamReverts() public {
        bytes32 ghost = keccak256("no-such-stream");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationStreamMismatch.selector, ghost, bytes32(0)
            )
        );
        reservation.reserve(HASH_A, policyId, user, WORST, ghost, block.timestamp + 600);
    }

    function test_reserve_withLiveStreamCountsStreamQuota() public {
        // Phase 8.5.10 (CH-44): fresh unit, see above.
        (, , bytes32 idU, bytes32 streamId) = createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        // Base cap is 10 ether, so this also passes on base alone; the
        // stream leg is pinned by the cancelled/unknown tests above and
        // by the settle-time stream check in the race suite.
        reservation.reserve(HASH_A, idU, user, WORST, streamId, block.timestamp + 600);
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(r.streamId, streamId, "stream pinned");
    }

    // ================= markValidated / release / expiry / failed =================

    function test_markValidated_pendingToReserved() public {
        _reserveA(WORST);
        reservation.markValidated(HASH_A);
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Reserved);
    }

    function test_markValidated_invalidTransitionsRevert() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                HASH_A,
                SponsorshipReservation.ReservationStatus.None
            )
        );
        reservation.markValidated(HASH_A);
        _reserveA(WORST);
        reservation.markValidated(HASH_A);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                HASH_A,
                SponsorshipReservation.ReservationStatus.Reserved
            )
        );
        reservation.markValidated(HASH_A);
    }

    function test_markValidated_onlyReserver() public {
        _reserveA(WORST);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.markValidated(HASH_A);
    }

    function test_release_byUserFreesAggregate() public {
        _reserveA(WORST);
        vm.prank(user);
        reservation.release(HASH_A);
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Released);
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed");
        assertFalse(reservation.isActive(HASH_A), "no longer active");
        // Terminal: the hash can never be reserved again (replay protection).
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, HASH_A)
        );
        _reserveA(WORST);
    }

    function test_release_byStrangerReverts() public {
        _reserveA(WORST);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.release(HASH_A);
    }

    function test_releaseExpired_beforeExpiryReverts() public {
        _reserveA(WORST);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExpiryInvalid.selector, block.timestamp + 600
            )
        );
        reservation.releaseExpired(HASH_A);
    }

    function test_releaseExpired_permissionlessAfterExpiry() public {
        _reserveA(WORST);
        vm.warp(block.timestamp + 601);
        // Anyone — even a stranger — may sweep an expired reservation.
        vm.prank(attacker);
        reservation.releaseExpired(HASH_A);
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Released);
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed");
    }

    function test_markFailed_freesAggregateAndBlocksRereserve() public {
        _reserveA(WORST);
        reservation.markFailed(HASH_A, "validation rejected");
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Failed);
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed");
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, HASH_A)
        );
        _reserveA(WORST);
    }

    // ================= settle() =================

    function test_settle_reconcilesRelease() public {
        _reserveA(WORST); // 0.00117 reserved
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, SETTLED); // 0.00097 settled
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(uint256(r.status), uint256(SponsorshipReservation.ReservationStatus.Settled), "Settled");
        assertEq(r.settledAmount, SETTLED, "settled recorded");
        assertEq(r.releasedAmount, WORST - SETTLED, "difference released");
        assertEq(r.shortfall, 0, "no shortfall");
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed in full");
        // settled + released == reserved (reconciliation invariant).
        assertEq(r.settledAmount + r.releasedAmount, r.reservedAmount, "reconcile");
    }

    function test_settle_shortfallRecorded() public {
        _reserveA(0.0005 ether);
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, SETTLED); // 0.00097 > 0.00065 reserved
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(r.shortfall, SETTLED - 0.0005 ether, "shortfall");
        assertEq(r.releasedAmount, 0, "nothing to release");
        assertEq(r.reservedAmount + r.shortfall, r.settledAmount, "reconcile with shortfall");
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed");
    }

    function test_settle_acceptsPendingWithoutMarkValidated() public {
        _reserveA(WORST);
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, SETTLED);
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Settled);
    }

    function test_settle_onlyPaymaster() public {
        _reserveA(WORST);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotPaymaster.selector, attacker)
        );
        reservation.settle(HASH_A, SETTLED);
    }

    function test_settle_twiceReverts() public {
        _reserveA(WORST);
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, SETTLED);
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                HASH_A,
                SponsorshipReservation.ReservationStatus.Settled
            )
        );
        reservation.settle(HASH_A, SETTLED);
    }

    function test_settle_unknownHashReverts() public {
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                HASH_A,
                SponsorshipReservation.ReservationStatus.None
            )
        );
        reservation.settle(HASH_A, SETTLED);
    }

    function test_settle_cancelledStreamSettles() public {
        // Phase 8.5.62 (file 2 adopted, gate 5): a cancelled-stream
        // reservation now SETTLES through the paymaster path (D2-C
        // liveness) — the R-1 settle revert was removed; the hold is
        // released and the settled amount recorded exactly as on the
        // non-cancel path. (Pre-file-2 this test expected the revert.)
        (GasPassPaymaster pmU, , bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100);
        reservation.reserve(HASH_A, idU, user, WORST, streamId, block.timestamp + 600);
        stream.cancelStream(streamId);
        vm.prank(address(pmU));
        reservation.settle(HASH_A, SETTLED);
        // The reservation IS settled and the hold is freed — the
        // cancellation no longer strands it Pending with quota committed.
        _assertStatus(HASH_A, SponsorshipReservation.ReservationStatus.Settled);
        assertEq(reservation.reservedFor(idU, user), 0, "hold freed by settle");
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(r.settledAmount, SETTLED, "settled amount recorded");
        assertEq(r.releasedAmount, WORST - SETTLED, "unused hold returned");
        assertEq(r.shortfall, 0, "no shortfall");
    }

    // ================= views =================

    function test_reservedForExcluding_excludesOwn() public {
        _reserveA(WORST);
        assertEq(
            reservation.reservedForExcluding(policyId, user, HASH_A), 0, "own reservation excluded"
        );
        assertEq(
            reservation.reservedForExcluding(policyId, user, HASH_B),
            WORST,
            "other op sees the full commitment"
        );
    }

    /// @notice Phase 8.3 (R6): own-reservation exclusion is judged by
    ///         the STORED hour epoch, not wall-clock time. While the
    ///         epoch has not advanced past the reservation's expiry
    ///         hour, an absolutely-expired own reservation is STILL
    ///         excluded (bounded fail-open, <= 1 x maxSpendPerTx — the
    ///         design accepts this; the sweep closes it). Once the
    ///         hour rolls over past the expiry hour, the reservation
    ///         counts in full (fail-closed) until `releaseExpired`
    ///         sweeps it out of the aggregate.
    function test_reservedForExcluding_expiredOwnStoredEpoch() public {
        registry.rolloverHour(); // establish the true current hour
        _reserveA(WORST);
        vm.warp(block.timestamp + 601); // own reservation expired (absolute), unreleased
        assertEq(
            reservation.reservedForExcluding(policyId, user, HASH_A),
            0,
            "expired own reservation still excluded while its hour epoch is live (bounded fail-open, R6)"
        );
        // The hour rolls over past the expiry hour: the reservation now
        // counts in full (fail-closed) until swept.
        vm.warp(block.timestamp + 3600);
        registry.rolloverHour();
        assertEq(
            reservation.reservedForExcluding(policyId, user, HASH_A),
            WORST,
            "expired own reservation counts once its hour epoch passed"
        );
        // The sweep frees the aggregate.
        reservation.releaseExpired(HASH_A);
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed after sweep");
    }

    function test_getReservation_unknownReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationNotFound.selector, HASH_A)
        );
        reservation.getReservation(HASH_A);
    }

    // ================= fuzz =================

    function testFuzz_reserveSettleReleaseAggregate(uint256 amountRaw, uint256 settledRaw) public {
        uint256 amount = bound(amountRaw, 0.0001 ether, 0.01 ether);
        uint256 settled = bound(settledRaw, 0, 0.02 ether);
        reservation.reserve(HASH_A, policyId, user, amount, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), amount, "aggregate after reserve");
        vm.prank(address(paymaster));
        reservation.settle(HASH_A, settled);
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_A);
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate freed after settle");
        if (settled <= amount) {
            assertEq(r.settledAmount + r.releasedAmount, amount, "reconcile under");
            assertEq(r.shortfall, 0, "no shortfall under");
        } else {
            assertEq(r.releasedAmount, 0, "no release over");
            assertEq(amount + r.shortfall, settled, "reconcile over");
        }
    }

    function testFuzz_reserveNeverExceedsAvailable(uint256 a1Raw, uint256 a2Raw) public {
        // Tight cap (1 ether) + maxSpendPerTx (1 ether): two reserves
        // whose sum exceeds the cap must fail on the second one.
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture —
        // no validation runs through a paymaster, so the policy
        // is bound to a dummy paymaster address.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.paymaster = address(uint160(uint256(keccak256("sponsorship-reservation-dummy-pm"))));
        tight.perUserCap = 1 ether;
        bytes32 tightId = createActivePolicyFrom(tight, user);
        uint256 a1 = bound(a1Raw, 0.0001 ether, 0.9 ether);
        uint256 a2 = bound(a2Raw, 0.0001 ether, 0.9 ether);
        reservation.reserve(HASH_A, tightId, user, a1, bytes32(0), block.timestamp + 600);
        if (a1 + a2 > 1 ether) {
            vm.expectRevert();
            reservation.reserve(HASH_B, tightId, user, a2, bytes32(0), block.timestamp + 600);
            assertEq(reservation.reservedFor(tightId, user), a1, "aggregate unchanged after revert");
        } else {
            reservation.reserve(HASH_B, tightId, user, a2, bytes32(0), block.timestamp + 600);
            assertEq(reservation.reservedFor(tightId, user), a1 + a2, "aggregate sums");
        }
    }
}
