// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title ReservationGriefing — Phase 8.4 follow-up (F-RES-GRIEF-1, LOW)
/// @notice Proves the reserver-griefing vector is CLOSED by the
///         mitigations the audit records (no new contract code — the
///         audit proposes no fix beyond the existing self-release +
///         sweep; this file proves those mitigations work end to end):
///         a granted reserver CAN lock a user's free quota (that is
///         the reserver role working as designed), but the lock is
///         bounded (<= 1 x maxSpendPerTx, <= 1 h TTL), is scoped to
///         ONE (policy, user) so it cannot touch another user, and the
///         victim can free it immediately with a self-release —
///         after which the victim's own op validates and settles.
///         The re-grief loop is bounded the same way: a released hash
///         is terminal (hash-once-ever), so re-locking needs a fresh
///         hash, a fresh reserver transaction, and is again bounded
///         and again self-releasable. Expiry + permissionless sweep
///         is the backstop (proven in SponsorshipReservationTest).
/// @dev Every test below FAILS if the mitigations break: if
///      `release()` stopped accepting the reservation's own user,
///      if a lock could exceed maxSpendPerTx / TTL, or if a lock on
///      one user spilled onto another's quota.
contract ReservationGriefingTest is GasPassHarness {
    bytes32 internal tightId;
    bytes32 internal constant HASH_A = keccak256("grief-a");
    bytes32 internal constant HASH_B = keccak256("grief-b");
    bytes32 internal constant HASH_C = keccak256("grief-c");

    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case: 1,170,000 gas * 1 gwei
    uint256 internal constant COST = 0.00032 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        vm.deal(address(this), 100 ether); // refunds the simulated prefund (see below)
        // Tight cap: exactly one worst-case op of free quota, so a
        // single full reservation exhausts the user completely.
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = WORST;
        tightId = createActivePolicyFrom(tight, user);
        registry.authorizeUser(tightId, user2, 0);
    }

    /// @notice The reserver (here: the harness test contract, an
    ///         authorized reserver) locks the user's entire free
    ///         quota for a different UserOp hash.
    function _lockFullQuota(bytes32 hash) internal {
        reservation.reserve(hash, tightId, user, WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(tightId, user), WORST, "lock committed");
    }

    // ---- (1) headline: lock blocks the victim's op; self-release unblocks it ----

    function test_griefing_lockBlocksOp_selfReleaseUnblocks() public {
        _lockFullQuota(HASH_A);

        // The victim's own op (a DIFFERENT hash, so the lock counts
        // against it) is rejected at the quota check while locked.
        // Prefund discipline (U-7 §7.1): simulate the EntryPoint's
        // prefund debit before validating a maxCost op, and refund it
        // after — the charge is NOT rolled back by `expectRevert`
        // (only the reverted call's state is), so the refund is
        // explicit here.
        entryPoint.charge(address(paymaster), WORST);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.InsufficientQuota.selector, WORST, 0)
        );
        validateAsEntryPointWithHash(buildUserOp(user, tightId), WORST, HASH_B);
        entryPoint.depositTo{value: WORST}(address(paymaster));

        // The victim frees the lock THEMSELVES — no reserver, owner,
        // or admin needed. `release()` accepts the reservation's own
        // user (SponsorshipReservation.release).
        vm.prank(user);
        reservation.release(HASH_A);
        assertEq(uint256(reservation.getReservation(HASH_A).status), uint256(SponsorshipReservation.ReservationStatus.Released));
        assertEq(reservation.reservedFor(tightId, user), 0, "aggregate freed by self-release");

        // The same op now validates and settles.
        entryPoint.charge(address(paymaster), WORST);
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user, tightId), WORST, HASH_B);
        entryPoint.depositTo{value: WORST}(address(paymaster));
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertGt(registry.getUserSpent(tightId, user), 0, "spend recorded after self-release");
    }

    // ---- (2) cross-user isolation: a lock on one user never touches another ----

    function test_griefing_otherUserUnaffected() public {
        _lockFullQuota(HASH_A);

        // user2's op under the SAME policy validates while user's
        // quota is fully locked: quota is per-(policy, user).
        // (Prefund discipline as above: charge, validate, refund.)
        entryPoint.charge(address(paymaster), WORST);
        (bytes memory context,) =
            validateAsEntryPointWithHash(buildUserOp(user2, tightId), WORST, HASH_B);
        entryPoint.depositTo{value: WORST}(address(paymaster));
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, COST);
        assertGt(registry.getUserSpent(tightId, user2), 0, "other user settles while victim locked");
        // And the victim's lock is still in place (no spill, no free).
        assertEq(reservation.reservedFor(tightId, user), WORST, "victim lock untouched");
        assertEq(reservation.reservedFor(tightId, user2), 0, "other user has no lock");
    }

    // ---- (3) re-grief loop is bounded: fresh hash, fresh cost, same bounds, same release ----

    function test_griefing_reReserveAfterRelease_needsFreshHash_userReleasesAgain() public {
        _lockFullQuota(HASH_A);
        vm.prank(user);
        reservation.release(HASH_A);

        // The released hash is terminal (hash-once-ever): the reserver
        // cannot re-lock with it.
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationAlreadyExists.selector, HASH_A)
        );
        reservation.reserve(HASH_A, tightId, user, WORST, bytes32(0), block.timestamp + 600);

        // Re-locking needs a FRESH hash — a fresh reserver transaction
        // — and the new lock is bounded exactly as before.
        reservation.reserve(HASH_B, tightId, user, WORST, bytes32(0), block.timestamp + 600);
        SponsorshipReservation.Reservation memory r = reservation.getReservation(HASH_B);
        assertLe(r.reservedAmount, registry.getPolicy(tightId).maxSpendPerTx, "lock <= maxSpendPerTx");
        assertLe(r.expiresAt, block.timestamp + reservation.MAX_RESERVATION_TTL(), "lock <= 1 h TTL");
        assertEq(reservation.reservedFor(tightId, user), WORST, "second lock committed");

        // And the victim can release the second lock the same way.
        vm.prank(user);
        reservation.release(HASH_B);
        assertEq(reservation.reservedFor(tightId, user), 0, "second lock freed by self-release");
    }

    // ---- (4) the lock's bounds are the contract's, not the reserver's choice ----

    function test_griefing_lockCannotExceedBounds() public {
        // Over maxSpendPerTx: rejected at reserve time.
        SponsorshipPolicy memory policy = registry.getPolicy(tightId);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExceedsMaxSpend.selector,
                policy.maxSpendPerTx + 1,
                policy.maxSpendPerTx
            )
        );
        reservation.reserve(HASH_A, tightId, user, policy.maxSpendPerTx + 1, bytes32(0), block.timestamp + 600);

        // Over the 1 h TTL: rejected at reserve time.
        uint256 ttl = reservation.MAX_RESERVATION_TTL();
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationExpiryInvalid.selector,
                block.timestamp + ttl + 1
            )
        );
        reservation.reserve(HASH_B, tightId, user, WORST, bytes32(0), block.timestamp + ttl + 1);

        // A stranger cannot release the victim's lock (only the
        // reserver or the reservation's own user can) — so the
        // griefing power and the release power stay with the parties
        // the design names.
        _lockFullQuota(HASH_C);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.release(HASH_C);
    }
}
