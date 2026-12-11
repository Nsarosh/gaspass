// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title ReservationRace — adversarial validation-to-inclusion race tests (Feature 2)
/// @notice The honest core of Feature 2: ERC-4337 validation is
///         view-only, so "validation + inclusion" can NEVER be atomic.
///         These tests pin BOTH sides of that fact:
///         - WITHOUT reservations, two concurrently validated ops both
///           settle and overshoot the cap by up to one maxSpendPerTx
///           (the accepted race, ARCHITECTURE.md §4 Invariant I).
///         - WITH reservations, the second op's validation FAILS:
///           the first op's committed amount is subtracted from the
///           available quota, so the race is closed FOR RESERVED OPS.
///         Plus: cancel-between-reserve-and-settle (R-1, fail-closed),
///         duplicate/replay, postOp-retry idempotency, the
///         markFailed-vs-settlement race (spend still recorded, loud
///         event), expired-reservation blocking until swept, and the
///         advisory path seeing reservations. No existing test touched.
contract ReservationRaceTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamCancelledFallbackToBase(bytes32 indexed streamId, uint256 amount);

    bytes32 internal policyId;

    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant RESERVE_COST = 650_000 gwei; // 0.00065 ether
    uint256 internal constant SETTLED = COST + RESERVE_COST; // 0.00097 ether
    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        // Tight cap: one op's worst case (0.00117) fits, two do not.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = 0.0015 ether;
        policyId = createActivePolicyFrom(tight, user);
    }

    // ============ the residual race, pinned ============

    /// @notice WITHOUT reservations the pre-Feature-2 behaviour holds:
    ///         both ops validate against the full 0.0015 ether cap and
    ///         both settle, overshooting by 0.00034 ether — bounded by
    ///         one maxSpendPerTx (1 ether). This test PINS the residual
    ///         race reservations do NOT eliminate; they narrow it to
    ///         ops that opt out of pre-reservation.
    function test_race_unreservedOpsBothValidateAndOvershoot() public {
        bytes32 h1 = keccak256("race-1");
        bytes32 h2 = keccak256("race-2");
        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        (bytes memory ctx2,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx2, COST);
        assertEq(registry.getUserSpent(policyId, user), 2 * SETTLED, "both settled");
        assertGt(registry.getUserSpent(policyId, user), 0.0015 ether, "overshoot happened");
        assertLe(
            registry.getUserSpent(policyId, user) - 0.0015 ether,
            1 ether,
            "overshoot bounded by one maxSpendPerTx"
        );
    }

    /// @notice WITH reservations the race is closed for reserved ops:
    ///         B's validation fails because A's committed 0.00117
    ///         leaves only 0.00033 available against B's 0.00117
    ///         worst case. A's own validation succeeds (its own
    ///         reservation is excluded from the deduction).
    function test_race_reservedOpsSecondValidationFails() public {
        bytes32 h1 = keccak256("race-1");
        bytes32 h2 = keccak256("race-2");
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        reservation.markValidated(h1);

        (bytes memory ctx1,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0.00033 ether)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);

        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx1, COST);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "A settled exactly");
        assertEq(reservation.reservedFor(policyId, user), 0, "reservation freed");

        // After A settles, B STILL fails — spent 0.00097 leaves 0.00053
        // against a 0.00117 worst case. The arithmetic, not just the
        // rejection, is pinned.
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0.00053 ether)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
    }

    /// @notice The advisory path sees reservations too: with the whole
    ///         cap committed, evaluateSponsorship reports ineligible;
    ///         after release it reports eligible again.
    function test_race_evaluateSponsorshipSeesReservations() public {
        bytes32 h1 = keccak256("race-1");
        reservation.reserve(h1, policyId, user, 0.0015 ether, bytes32(0), block.timestamp + 600);
        vm.txGasPrice(1 gwei);
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible, "fully reserved: advisory says ineligible");
        reservation.release(h1);
        (bool eligibleAfter,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertTrue(eligibleAfter, "freed: advisory says eligible");
    }

    // ============ cancel between reserve and settle (R-1) ============

    /// @notice Stream cancelled between reservation/validation and
    ///         inclusion: postOp reverts StreamDebitFailed (the R-1
    ///         fail-closed path), the EntryPoint's one retry reverts
    ///         again, NOTHING moves anywhere, the reservation stays
    ///         Reserved (cancellation never silently releases it), and
    ///         the permissionless expiry sweep eventually frees it.
    /// @notice Cancel between reserve and settle (R-1), under the
    ///         D2-C overturn (Phase 8.5.59, gate 5) + file 2 adoption
    ///         (Phase 8.5.62, gate 5): the reserved op settles
    ///         base-only, RECORDED — the fallback event fires,
    ///         `SpendSettled` records streamPortion 0 / basePortion
    ///         SETTLED, the `settled` mark is set, the sponsor budget
    ///         moves by exactly SETTLED, the cancelled stream is never
    ///         debited, and the EntryPoint retry is an idempotent
    ///         no-op. The reservation itself now SETTLES: `settle()`
    ///         succeeds on a cancelled stream (file 2 removed the R-1
    ///         settle revert), so the hold is freed at settle time and
    ///         no expiry sweep is needed. (Pre-file-2 the reservation
    ///         stayed Reserved until the sweep — the V11/FILE2 residual,
    ///         closed by the file-2 adoption.) (Pre-D2-C the postOp was
    ///         expected to revert `StreamDebitFailed` twice.)
    function test_race_cancelBetweenReserveAndSettleSettlesBaseOnly() public {
        // Phase 8.5.10 (CH-44): the stream must be linked before
        // binding, and this file's fixture must stay link-free (the
        // reservation ownership check reads the raw link) — so the
        // stream test runs on a fresh unit with a pre-linked stream.
        (GasPassPaymaster pmU, , bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        bytes32 h1 = keccak256("race-1");
        reservation.reserve(h1, idU, user, WORST, streamId, block.timestamp + 600);
        reservation.markValidated(h1);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(
            pmU, buildUserOpForPaymaster(address(pmU), user, idU), 0, h1
        );

        stream.cancelStream(streamId);

        uint256 budgetBefore = registry.getRemainingBudget(idU);
        vm.expectEmit(true, false, false, true, address(pmU));
        emit StreamCancelledFallbackToBase(streamId, SETTLED);
        vm.expectEmit(true, true, true, true, address(pmU));
        emit GasPassPaymaster.SpendSettled(
            idU, user, h1, PostOpMode.opSucceeded, COST, 0, SETTLED, RESERVE_COST
        );
        postOpAsEntryPointOn(pmU, PostOpMode.opSucceeded, ctx, COST);
        assertEq(registry.getUserSpent(idU, user), SETTLED, "base absorbed the settled cost");
        assertEq(registry.getPolicySpent(idU), SETTLED, "policy spent is the base-only settlement");
        assertEq(
            registry.getRemainingBudget(idU), budgetBefore - SETTLED, "budget moves by exactly SETTLED"
        );
        assertEq(stream.getStream(streamId).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertTrue(pmU.settled(h1), "settled postOp marks settled");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "reservation Settled (file 2: settle succeeds on cancelled stream)"
        );
        assertEq(reservation.reservedFor(idU, user), 0, "hold freed by settle (file 2)");
        assertEq(
            reservation.getReservation(h1).settledAmount, SETTLED, "settled amount recorded"
        );

        // The EntryPoint's one retry is an idempotent no-op after the
        // first settlement: no revert, no second charge.
        postOpAsEntryPointOn(pmU, PostOpMode.postOpReverted, ctx, COST);
        assertEq(registry.getUserSpent(idU, user), SETTLED, "retry charges nothing");
        assertTrue(pmU.settled(h1), "retry leaves the settled mark");

        // No expiry sweep needed: the reservation already settled and
        // freed its hold at postOp (file 2).
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "still Settled after retry"
        );
        assertEq(reservation.reservedFor(idU, user), 0, "aggregate stays 0 after retry");
    }

    // ============ duplicate / replay ============

    /// @notice A userOpHash can hold a reservation at most once, ever:
    ///         duplicate reserve reverts (even for the legitimate
    ///         reserver), and re-reserve after a full settle reverts
    ///         too (terminal replay protection).
    function test_race_duplicateReservationAndReplayRevert() public {
        bytes32 h1 = keccak256("race-1");
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);

        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);

        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h1)
        );
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);

        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Settled),
            "settled"
        );

        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, h1)
        );
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);
    }

    // ============ postOp retry / markFailed race ============

    /// @notice The EntryPoint's postOpReverted retry after a settled
    ///         op is a no-op: no double spend, no double settle, the
    ///         reservation stays Settled with unchanged amounts.
    function test_race_postOpRetryDoesNotDoubleSettle() public {
        bytes32 h1 = keccak256("race-1");
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);
        uint256 spentAfterFirst = registry.getUserSpent(policyId, user);

        postOpAsEntryPoint(PostOpMode.postOpReverted, ctx, COST);

        assertEq(registry.getUserSpent(policyId, user), spentAfterFirst, "no double spend");
        SponsorshipReservation.Reservation memory r = reservation.getReservation(h1);
        assertEq(uint256(r.status), uint256(SponsorshipReservation.ReservationStatus.Settled), "still Settled");
        assertEq(r.settledAmount, SETTLED, "settled amount unchanged");
        assertEq(reservation.reservedFor(policyId, user), 0, "aggregate stays 0");
    }

    /// @notice The reserver marks the op failed (believing it dropped)
    ///         while the op was actually included: postOp MUST still
    ///         record the spend in the authoritative ledgers. Only the
    ///         secondary reservation settle fails, loudly, via
    ///         ReservationSettleFailed — the reservation stays Failed
    ///         and the money is never lost.
    function test_race_markFailedThenPostOpStillRecordsSpend() public {
        bytes32 h1 = keccak256("race-1");
        reservation.reserve(h1, policyId, user, WORST, bytes32(0), block.timestamp + 600);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h1);

        reservation.markFailed(h1, "bundler dropped");
        assertEq(reservation.reservedFor(policyId, user), 0, "freed by markFailed");

        vm.expectEmit(true, false, false, false, address(paymaster));
        emit GasPassPaymaster.ReservationSettleFailed(h1, "");
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);

        assertEq(registry.getUserSpent(policyId, user), SETTLED, "spend recorded despite failed reservation");
        assertTrue(paymaster.settled(h1), "settled mark set");
        assertEq(
            uint256(reservation.getReservation(h1).status),
            uint256(SponsorshipReservation.ReservationStatus.Failed),
            "reservation stays Failed"
        );
    }

    // ============ expired reservation blocks until swept ============

    /// @notice An expired-but-unswept reservation still counts in the
    ///         aggregate (documented limitation: the aggregate cannot
    ///         enumerate expired entries on-chain), so validation keeps
    ///         failing until the permissionless sweep runs. Fail-closed
    ///         direction: availability is understated, never overstated.
    function test_race_expiredReservationBlocksValidationUntilReleased() public {
        bytes32 h1 = keccak256("race-1");
        bytes32 h2 = keccak256("race-2");
        reservation.reserve(h1, policyId, user, 0.0015 ether, bytes32(0), block.timestamp + 600);

        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);

        vm.warp(block.timestamp + 601); // expired, unswept
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);

        reservation.releaseExpired(h1);
        (bytes memory ctx,) = validateAsEntryPointWithHash(buildUserOp(user, policyId), 0, h2);
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);
        assertEq(registry.getUserSpent(policyId, user), SETTLED, "B settled after sweep");
    }

    // ============ fuzz: aggregate == active sum ============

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

    function testFuzz_race_aggregateConsistency(uint256 a1Raw, uint256 a2Raw, uint256 a3Raw, uint256 modeRaw)
        public
    {
        uint256 a1 = bound(a1Raw, 0.0001 ether, 0.0004 ether);
        uint256 a2 = bound(a2Raw, 0.0001 ether, 0.0004 ether);
        uint256 a3 = bound(a3Raw, 0.0001 ether, 0.0004 ether);
        bytes32 h1 = keccak256("fuzz-1");
        bytes32 h2 = keccak256("fuzz-2");
        bytes32 h3 = keccak256("fuzz-3");
        reservation.reserve(h1, policyId, user, a1, bytes32(0), block.timestamp + 600);
        reservation.reserve(h2, policyId, user, a2, bytes32(0), block.timestamp + 600);
        reservation.reserve(h3, policyId, user, a3, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), a1 + a2 + a3, "aggregate sums three");

        uint256 mode = bound(modeRaw, 0, 2);
        if (mode == 0) {
            vm.prank(address(paymaster));
            reservation.settle(h1, a1 / 2);
            reservation.release(h2);
            reservation.markFailed(h3, "fuzz");
            assertEq(reservation.reservedFor(policyId, user), 0, "all freed");
        } else if (mode == 1) {
            vm.prank(address(paymaster));
            reservation.settle(h1, a1);
            assertEq(reservation.reservedFor(policyId, user), a2 + a3, "two remain");
        } else {
            reservation.release(h1);
            assertEq(reservation.reservedFor(policyId, user), a2 + a3, "two remain after release");
        }
        assertEq(
            reservation.reservedFor(policyId, user), _activeSum(h1, h2, h3), "aggregate == active sum"
        );
    }
}
