// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {DepositInfo, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Mock defender whose every call reverts (bug / bad upgrade).
contract MockRevertingDefender {
    fallback() external {
        revert("defender boom");
    }
}

/// @notice Mock defender with per-function revert flags, so each
///         validation defender read can be failed independently while
///         the others answer normally.
contract MockSelectiveDefender {
    bool public quotaReverts;
    bool public capsRevert;
    bool public rateReverts;

    function setQuotaReverts(bool v) external {
        quotaReverts = v;
    }

    function setCapsRevert(bool v) external {
        capsRevert = v;
    }

    function setRateReverts(bool v) external {
        rateReverts = v;
    }

    function isPaused() external pure returns (bool) {
        return false;
    }

    function isCircuitBreakerTripped() external pure returns (bool) {
        return false;
    }

    function checkQuota(bytes32, address, uint256) external view returns (bool) {
        if (quotaReverts) revert("quota boom");
        return true;
    }

    function checkGlobalCaps(uint256) external view returns (bool) {
        if (capsRevert) revert("caps boom");
        return true;
    }

    function checkRateLimit(bytes32, address) external view returns (bool) {
        if (rateReverts) revert("rate boom");
        return true;
    }
}

/// @notice Mock reservation layer implementing `hasValidReservation`
///         and `reservedForExcluding` but NOT `reservationExpiry`
///         (a foreign / pre-fix reservation contract, 8.5-LOW-7).
contract MockPartialReservation {
    function reservedForExcluding(bytes32, address, bytes32) external pure returns (uint256) {
        return 0;
    }

    function hasValidReservation(bytes32, address, bytes32, uint256) external pure returns (bool) {
        return true;
    }
}

/// @title Phase 8.5 Sergeant 3 regression tests (Mediums, Lows, Informationals)
/// @notice One suite per fix area, all against the harness + real
///         EntryPoint mock. Tests that assert NEW behaviour (a revert
///         / error that did not exist before the fix) fail on the
///         pre-fix code by construction: the old code either admitted
///         the op, reverted with a different error, or had no such
///         function to call.
contract Phase85Sergeant3Test is GasPassHarness {
    // Phase 8.5.13 (CH-43): stdstore bypass for the codeless-defender
    // state the setter now rejects — see
    // test_med2_codelessDefenderCheck1FailsClosed below.
    using stdStorage for StdStorage;
    bytes32 internal policyId;

    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant SETTLED = COST + 650_000 gwei; // 0.00097 ether
    uint256 internal constant WORST = 1_170_000 gwei; // default op worst-case
    uint256 internal constant RATE = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // `_makeStream` is cancelled immediately, so the fixture stays base-only;
        // stream tests create a fresh link over the cancelled one
        // (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    function _makeStream() internal returns (bytes32 streamId) {
        // Phase 8.5.10 (CH-44): reuse a live link created by an
        // earlier call in this test (linking a second live stream is
        // frozen once bound+funded); a fresh stream is created +
        // linked only when the current link is zero or cancelled
        // (the legitimate recovery path — setUp's pre-link is
        // cancelled, so the first call always creates fresh).
        streamId = paymaster.streamOf(policyId, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            policyId, user, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(policyId, user, streamId);
        stream.setSpender(address(paymaster), true);
    }

    function _mandatoryPolicy() internal returns (GasPassPaymaster pm2, bytes32 id) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = true;
        // Phase 8.5.8 (U-7, 1:1): setUp already bound policyId to
        // the harness paymaster — the mandatory policy under test
        // lives on a FRESH per-policy unit.
        // Phase 8.5.9 (Change 8 freeze): the partial reservation
        // layer is wired on the fresh unit BEFORE the policy is
        // bound (the setter is frozen once bound).
        pm2 = freshPaymasterWith(
            address(registry),
            address(freshDefender()),
            address(stream),
            address(new MockPartialReservation())
        );
        id = createActivePolicyOnPaymasterWith(pm2, user, p);
    }

    // ================= 8.5-MED-1: stake minimums =================

    function test_med1_addStakeBelowMinimumValueReverts() public {
        vm.deal(address(this), 10 ether);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StakeBelowMinimum.selector, 0.05 ether, 0.1 ether
            )
        );
        paymaster.addStake{value: 0.05 ether}(3600);
    }

    function test_med1_addStakeBelowMinimumDelayReverts() public {
        vm.deal(address(this), 10 ether);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnstakeDelayBelowMinimum.selector, uint32(3599), uint32(3600)
            )
        );
        paymaster.addStake{value: 1 ether}(3599);
    }

    function test_med1_addStakeAtFloorSucceedsAndIsVisible() public {
        vm.deal(address(this), 10 ether);
        paymaster.addStake{value: 0.1 ether}(3600);
        // getDepositInfo is the deployment verification read (R7).
        DepositInfo memory info = paymaster.getDepositInfo();
        assertEq(info.stake, 0.1 ether, "stake recorded");
        assertEq(info.unstakeDelaySec, 3600, "delay recorded");
        assertTrue(info.staked, "staked");
    }

    // ================= 8.5-MED-2: defender fail-closed =================

    function test_med2_revertingDefenderCheck1FailsClosed() public {
        // Phase 8.5.9 (Change 8 freeze): the defender pointer can no
        // longer be swapped after binding — the broken defender is
        // constructed into a FRESH paymaster instead, then a policy
        // is bound on it. The fail-closed property under test is
        // unchanged (validation reverts DefenderHalted).
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(new MockRevertingDefender()), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    function test_med2_codelessDefenderCheck1FailsClosed() public {
        // An EOA / not-yet-deployed defender: try/catch alone would
        // NOT catch this (extcodesize check outside the try region),
        // so the code-length guard must produce DefenderHalted.
        // (Phase 8.5.9 freeze migration: broken defender constructed
        // into a fresh paymaster — see the reverting-defender test.)
        // Phase 8.5.10 (CH-43): the constructor now rejects a
        // codeless defender — construct valid, then swap the pointer
        // while unbound (the freeze engages only once bound+funded).
        // Phase 8.5.13 (CH-43): the setter now rejects codeless
        // addresses too, so the swap is a direct slot write (test-only
        // bypass — no public path can wire it anymore). The downstream
        // assertion below (validation reverts DefenderHalted) is
        // unchanged.
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(freshDefender()), address(stream), address(0)
        );
        stdstore.target(address(pm)).sig("defender()").checked_write(address(0xE0A));
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(GasPassPaymaster.DefenderHalted.selector);
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    function test_med2_revertingDefenderQuotaCheckFailsClosed() public {
        MockSelectiveDefender mock = new MockSelectiveDefender();
        mock.setQuotaReverts(true);
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(mock), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.DefenderQuotaCheckFailed.selector, id, user
            )
        );
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    function test_med2_revertingDefenderGlobalCapsFailsClosed() public {
        MockSelectiveDefender mock = new MockSelectiveDefender();
        mock.setCapsRevert(true);
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(mock), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.GlobalCapExceeded.selector, WORST)
        );
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    function test_med2_revertingDefenderRateLimitFailsClosed() public {
        MockSelectiveDefender mock = new MockSelectiveDefender();
        mock.setRateReverts(true);
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(mock), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.RateLimited.selector, id, user)
        );
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    function test_med2_healthyDefenderStillValidates() public {
        // Control: a well-behaved defender answering normally must
        // NOT change the outcome — validation succeeds.
        MockSelectiveDefender mock = new MockSelectiveDefender();
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(mock), address(stream), address(0)
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        (bytes memory ctx,) =
            validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
        assertGt(ctx.length, 0, "context returned");
    }

    // ================= 8.5-MED-3: registry rotation =================
    // Phase 8.5.9 (Sergeant 2, change 17): the stream's registry
    // pointer is CONSTRUCTOR-FIXED — `setRegistry` is deleted, the
    // registry is no longer auto-authorised, and the spend-side gate
    // is `onlyPolicyPaymaster`. These two tests replace the old
    // rotation tests (which rotated the pointer): they now prove the
    // registry cannot debit at all, and the policy paymaster can.

    function test_med3_registryCannotSpendAndPaymasterCan() public {
        bytes32 streamId = _makeStream();
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId);

        // The registry is NOT auto-authorised any more...
        assertFalse(stream.authorizedSpenders(address(registry)), "registry not authorized");
        assertEq(stream.registry(), address(registry), "registry pointer is the deploy-time one");

        // ...and cannot debit directly: the spend-side gate requires
        // the stream policy's paymaster.
        vm.prank(address(registry));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, address(registry), policyId
            )
        );
        stream.spendFromStream(streamId, 0.001 ether);
        assertEq(stream.getStream(streamId).spent, 0, "registry debited nothing");

        // The policy's paymaster CAN debit once its switch is set.
        stream.setSpender(address(paymaster), true);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 0.001 ether);
        assertEq(stream.getStream(streamId).spent, 0.001 ether, "policy paymaster spent");
    }

    function test_med3_registryPointerIsConstructorFixed() public {
        assertEq(stream.registry(), address(registry), "pointer is the deploy-time registry");
        assertFalse(stream.authorizedSpenders(address(registry)), "registry not auto-authorized");
        // A second registry exists but the stream does not follow it:
        // there is no setter to re-point at it (change 17).
        GasPassRegistry decoy = new GasPassRegistry();
        assertTrue(address(decoy) != address(registry), "decoy is a different registry");
        assertEq(stream.registry(), address(registry), "pointer still the deploy-time one");
    }

    // ================= 8.5-LOW-4: live-reservation cap + releaseAll =================

    function test_low4_liveReservationCapBlocksEleventh() public {
        // Phase 8.5.10 (CH-44): base-only reserves name stream 0,
        // and the reservation ownership check reads the raw link —
        // clear setUp's (cancelled) pre-link first.
        paymaster.clearStream(policyId, user);
        for (uint256 i = 0; i < 10; i++) {
            reservation.reserve(
                keccak256(abi.encode("cap", i)), policyId, user, WORST, bytes32(0), block.timestamp + 600
            );
        }
        assertEq(reservation.liveReservationCount(policyId, user), 10, "10 live");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.TooManyLiveReservations.selector, policyId, user, 10
            )
        );
        reservation.reserve(
            keccak256("cap-11"), policyId, user, WORST, bytes32(0), block.timestamp + 600
        );
    }

    function test_low4_releaseAllFreesEveryLockInOneTx() public {
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = 3 * WORST;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit; the final
        // validation runs through THAT unit.
        (GasPassPaymaster pm2, bytes32 tightId) =
            createActivePolicyFromOnFreshPaymaster(tight, user);
        bytes32[] memory hashes = new bytes32[](3);
        for (uint256 i = 0; i < 3; i++) {
            hashes[i] = keccak256(abi.encode("grief", i));
            reservation.reserve(hashes[i], tightId, user, WORST, bytes32(0), block.timestamp + 600);
        }
        assertEq(reservation.reservedFor(tightId, user), 3 * WORST, "fully locked");
        assertEq(reservation.liveReservationCount(tightId, user), 3, "3 live");

        // One transaction from the victim frees all three locks.
        vm.prank(user);
        reservation.releaseAll(hashes);
        assertEq(reservation.reservedFor(tightId, user), 0, "all freed");
        assertEq(reservation.liveReservationCount(tightId, user), 0, "0 live");

        // And the victim's op validates again afterwards (through
        // the fresh unit the policy lives on).
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(
            pm2, buildUserOpForPaymaster(address(pm2), user, tightId), 0, keccak256("after")
        );
        assertGt(ctx.length, 0, "validates after releaseAll");
    }

    function test_low4_releaseAllRejectsForeignAndUnknownHashes() public {
        // Phase 8.5.10 (CH-44): base-only reserves name stream 0,
        // and the reservation ownership check reads the raw link —
        // clear setUp's (cancelled) pre-link first.
        paymaster.clearStream(policyId, user);
        reservation.reserve(keccak256("victim"), policyId, user, WORST, bytes32(0), block.timestamp + 600);
        bytes32[] memory attackerHashes = new bytes32[](1);
        attackerHashes[0] = keccak256("victim");
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, attacker)
        );
        reservation.releaseAll(attackerHashes);

        bytes32[] memory unknownHashes = new bytes32[](1);
        unknownHashes[0] = keccak256("no-such-reservation");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                keccak256("no-such-reservation"),
                SponsorshipReservation.ReservationStatus.None
            )
        );
        reservation.releaseAll(unknownHashes);
    }

    // ================= 8.5-LOW-5: stream ownership =================

    function test_low5_foreignLiveStreamReverts() public {
        bytes32 linked = _makeStream();
        bytes32 foreign = stream.createStream(
            policyId, user2, RATE, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationStreamMismatch.selector, foreign, linked
            )
        );
        reservation.reserve(keccak256("low5"), policyId, user, WORST, foreign, block.timestamp + 600);
    }

    function test_low5_baseOnlyReserveWhileStreamLinkedReverts() public {
        bytes32 linked = _makeStream();
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.ReservationStreamMismatch.selector, bytes32(0), linked
            )
        );
        reservation.reserve(keccak256("low5b"), policyId, user, WORST, bytes32(0), block.timestamp + 600);
    }

    // ================= 8.5-LOW-6: budget / daily at reserve =================

    function test_low6_reserveAboveBudgetReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = WORST;
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture — no
        // validation runs through a paymaster, so the policy is bound
        // to a dummy paymaster address instead of the harness unit.
        p.paymaster = address(uint160(uint256(keccak256("phase85-low6-dummy-pm"))));
        bytes32 id = createActivePolicyFrom(p, user);
        reservation.reserve(keccak256("b1"), id, user, WORST, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedByPolicy(id), WORST, "budget committed");
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector, WORST, 0
            )
        );
        reservation.reserve(keccak256("b2"), id, user, WORST, bytes32(0), block.timestamp + 600);
    }

    function test_low6_crossUserBudgetAggregateEnforced() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = WORST;
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture (dummy
        // paymaster — see `test_low6_reserveAboveBudgetReverts`).
        p.paymaster = address(uint160(uint256(keccak256("phase85-low6-dummy-pm"))));
        bytes32 id = createActivePolicyFrom(p, user);
        registry.authorizeUser(id, user2, 0);
        reservation.reserve(keccak256("x1"), id, user, WORST, bytes32(0), block.timestamp + 600);
        // User 2's reservation alone fits the budget — but the budget
        // is already fully committed to user 1.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientBudgetForReservation.selector, WORST, 0
            )
        );
        reservation.reserve(keccak256("x2"), id, user2, WORST, bytes32(0), block.timestamp + 600);
    }

    function test_low6_reserveAboveDailyReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST;
        // Phase 8.5.8 (U-7, 1:1): reservation-only fixture (dummy
        // paymaster — see `test_low6_reserveAboveBudgetReverts`).
        p.paymaster = address(uint160(uint256(keccak256("phase85-low6-dummy-pm"))));
        bytes32 id = createActivePolicyFrom(p, user);
        reservation.reserve(keccak256("d1"), id, user, WORST, bytes32(0), block.timestamp + 600);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientDailySpendForReservation.selector, WORST, 0
            )
        );
        reservation.reserve(keccak256("d2"), id, user, WORST, bytes32(0), block.timestamp + 600);
    }

    // ================= 8.5-LOW-7: reservation-expiry fail-closed =================

    function test_low7_mandatoryPolicyPartialReservationLayerReverts() public {
        // The partial reservation layer is wired in
        // `_mandatoryPolicy` before the policy is bound (Change 8
        // freeze: the setter is frozen once bound).
        (GasPassPaymaster pm2, bytes32 id) = _mandatoryPolicy();
        bytes32 h = keccak256("low7");
        // R-23 F-B: the partial (pre-F-B) reservation layer lacks
        // reservedByPolicyExcluding, so validation fails closed at
        // the bundle-proof cap check before the expiry read.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GlobalCapExceeded.selector, 1170000000000000
            )
        );
        validateAsEntryPointOnWithHash(pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, h);
    }

    function test_low7_nonMandatoryPolicyPartialLayerStillValidates() public {
        // R-23 F-B flip: with a defender configured, validation
        // reads reservedByPolicyExcluding for EVERY op (bundle-proof
        // cap), so a pre-F-B partial reservation layer fails closed
        // even for non-mandatory policies. Migration: redeploy the
        // reservation layer with the paymaster unit.
        // (Phase 8.5.9 freeze migration: the partial layer is wired
        // on a FRESH paymaster before its policy is bound.)
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry),
            address(freshDefender()),
            address(stream),
            address(new MockPartialReservation())
        );
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.GlobalCapExceeded.selector, 1170000000000000
            )
        );
        validateAsEntryPointOnWithHash(
            pm, buildUserOpForPaymaster(address(pm), user, id), 0, keccak256("low7-control")
        );
    }

    // ================= 8.5-LOW-10: stream spend consumes daily ledger =================

    function test_low10_streamPortionConsumesDailyLedger() public {
        bytes32 streamId = _makeStream();
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId);

        (bytes memory ctx,) = validateAsEntryPointWithHash(
            buildUserOp(user, policyId), 0, keccak256("low10")
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, ctx, COST);

        // The whole settled cost came from the stream (accrued 0.1
        // ether >> SETTLED), so the base ledger recorded 0 — but the
        // DAILY ledger must record the full settled cost.
        assertEq(stream.getStream(streamId).spent, SETTLED, "stream absorbed all");
        assertEq(registry.getUserSpent(policyId, user), 0, "base recorded 0");
        assertEq(registry.getDailySpent(policyId, user), SETTLED, "daily recorded full settled cost");
        assertEq(registry.getUserTxCount(policyId, user), 1, "tx counted exactly once");
    }

    function test_low10_secondStreamOpBlockedByDailyLimit() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailySpendLimit = WORST;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit; the stream
        // is bound and spent through THAT unit.
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded).
        (GasPassPaymaster pm2, bytes32 id, bytes32 streamId) =
            createActivePolicyFromOnFreshPaymasterWithStream(p, user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId);

        (bytes memory ctx,) = validateAsEntryPointOnWithHash(
            pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, keccak256("low10-first")
        );
        postOpAsEntryPointOn(pm2, PostOpMode.opSucceeded, ctx, COST);
        assertEq(registry.getDailySpent(id, user), SETTLED, "first op consumed daily ledger");

        // Remaining daily = WORST - SETTLED = 0.0002 ether < WORST,
        // even though ~0.099 ether of stream quota is still accrued:
        // on the old code the stream accrual was added to the daily
        // remaining here and this op validated.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.InsufficientDailySpend.selector, WORST, WORST - SETTLED
            )
        );
        validateAsEntryPointOnWithHash(
            pm2, buildUserOpForPaymaster(address(pm2), user, id), 0, keccak256("low10-second")
        );
    }
}
