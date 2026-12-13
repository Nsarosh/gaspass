// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";

/// @title QuotaEngine maximal-configuration fix (Sergeant 2b).
/// @dev Pins the three mechanisms that close the fully-configured
///      deadlock (consume first-write ~241k > 150k registry forward
///      stipend; check ~106k > 60k defender consult stipend):
///      (1) sentinel warm-up (accounting-neutral +1 offset encoding,
///      warmed at cap-set time / permissionless warmUp),
///      (2) per-policy reservations-never flag (skips provably-zero
///      policy-scoped committed pools; sponsor/app pools always read),
///      (3) validation stipends raised to measured maximal cost.
///      "Maximal" here means EVERY level configured at once: sponsor
///      budget, app budget, policy budget, max-per-op, user cap, all
///      six windows, both concurrency caps, target cap, selector cap.
contract QuotaMaximalConfigTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyId;
    bytes32 internal appId = keccak256("maximal-app");

    function setUp() public {
        deploySystem();
        policyId = createActivePolicy(user);
        engine = new QuotaEngine(address(registry));
        defender.setQuotaEngine(address(engine));
        registry.setQuotaEngine(address(engine));
        engine.setConsumer(address(registry), true);
        engine.setConsumer(address(this), true);
        engine.setReserver(address(this), true);
        vm.prank(sponsor);
        engine.registerPolicy(policyId, appId);
    }

    /// @dev Every cap level configured at once (100 ether caps).
    function _configureMaximal() internal {
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        engine.setPolicyCaps(policyId, 100 ether, 100 ether);
        engine.setUserCap(policyId, user, 100 ether);
        engine.setWindowCaps(policyId, user, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether);
        engine.setMaxConcurrent(policyId, 10);
        engine.setSponsorMaxConcurrent(sponsor, 10);
        engine.setTargetCap(policyId, address(target), 100 ether);
        engine.setSelectorCap(policyId, MockTarget.foo.selector, 100 ether);
        vm.stopPrank();
        engine.setAppBudget(appId, 100 ether); // admin = this contract
    }

    function _recordSpend(uint256 amount) internal {
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, amount);
    }

    // ============ (1) Sentinel warm-up: consume fits, exact accounting ============

    function test_maximal_consumeFirstWrite_fitsForwardStipend_andFed() public {
        _configureMaximal();
        // Direct consume with target/selector (all 9 engine-owned spent
        // slots written): first-write must fit the registry's 150k
        // forward stipend — before the sentinel warm-up it was ~241k
        // and every forward OOG'd (engine never fed).
        uint256 gasBefore = gasleft();
        engine.consume(policyId, user, 1 ether, address(target), MockTarget.foo.selector);
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("maximal consume first-write (sentinel-warmed)", firstWrite);
        assertLt(firstWrite, 210_000, "maximal first-write consume must fit QUOTA_ENGINE_CONSUME_CALL_GAS");
        assertEq(engine.sponsorSpent(sponsor), 1 ether);
        assertEq(engine.appSpent(appId), 1 ether);
        assertEq(engine.targetSpent(policyId, address(target)), 1 ether);
        assertEq(engine.selectorSpent(policyId, MockTarget.foo.selector), 1 ether);
        assertEq(engine.userWindowSpent(policyId, user, 1, engine.currentWeek()), 1 ether);
        assertEq(engine.userWindowSpent(policyId, user, 2, engine.currentMonth()), 1 ether);
        assertEq(engine.sponsorWindowSpent(sponsor, 0, engine.currentDay()), 1 ether);
        assertEq(engine.sponsorWindowSpent(sponsor, 1, engine.currentWeek()), 1 ether);
        assertEq(engine.sponsorWindowSpent(sponsor, 2, engine.currentMonth()), 1 ether);
    }

    function test_maximal_registryForward_feedsEngineFromFirstOp() public {
        _configureMaximal();
        _recordSpend(1 ether);
        assertEq(engine.sponsorSpent(sponsor), 1 ether, "first op must feed a maximal engine");
        assertEq(engine.appSpent(appId), 1 ether);
        _recordSpend(2 ether);
        assertEq(engine.sponsorSpent(sponsor), 3 ether, "settled amounts accumulate exactly");
    }

    function test_sentinelWarmUp_accountingNeutral() public {
        _configureMaximal();
        // Warming (already done by setters; explicit warmUp is a no-op
        // on top) must not move any accounting read by a single wei.
        engine.warmUp(policyId, user, address(target), MockTarget.foo.selector);
        assertEq(engine.sponsorSpent(sponsor), 0);
        assertEq(engine.appSpent(appId), 0);
        assertEq(engine.targetSpent(policyId, address(target)), 0);
        assertEq(engine.selectorSpent(policyId, MockTarget.foo.selector), 0);
        (uint256 sRem, uint256 aRem,,,,,) = engine.remaining(policyId, user);
        assertEq(sRem, 100 ether, "warm-up must not consume sponsor headroom");
        assertEq(aRem, 100 ether, "warm-up must not consume app headroom");
        (bool ok,) = engine.check(policyId, user, 100 ether);
        assertTrue(ok, "full cap still admissible after warm-up");
        // A zero-amount consume is also accounting-neutral.
        engine.consume(policyId, user, 0, address(target), MockTarget.foo.selector);
        assertEq(engine.sponsorSpent(sponsor), 0);
    }

    function test_warmUp_permissionless_andUnregisteredNoop() public {
        _configureMaximal();
        vm.prank(attacker);
        engine.warmUp(policyId, user, address(target), MockTarget.foo.selector); // must not revert
        engine.warmUp(bytes32(uint256(0xdead)), user, address(0), bytes4(0)); // no-op, no revert
        assertEq(engine.sponsorSpent(sponsor), 0);
    }

    function test_maximal_epochRollover_unwarmedBuckets_stillFed() public {
        _configureMaximal();
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        _recordSpend(1 ether);
        assertEq(engine.sponsorSpent(sponsor), 1 ether);
        // Roll every epoch: fresh daily/weekly/monthly buckets are
        // unwarmed zero slots. The first consume of the new epoch must
        // STILL fit the 150k forward stipend in reservations-never
        // mode (no auto-release leg), so the feed never deadlocks on
        // rollover even if nobody called warmUp.
        vm.warp(block.timestamp + 40 days);
        engine.rolloverAll();
        _recordSpend(1 ether);
        assertEq(engine.sponsorSpent(sponsor), 2 ether, "post-rollover op must feed the engine");
        assertEq(engine.sponsorWindowSpent(sponsor, 0, engine.currentDay()), 1 ether);
        // And warmUp re-warms the new buckets permissionlessly.
        engine.warmUp(policyId, user, address(target), MockTarget.foo.selector);
        _recordSpend(1 ether);
        assertEq(engine.sponsorSpent(sponsor), 3 ether);
    }

    // ============ (2) Reservations-never flag ============

    function test_reservationsNever_gatesAndReserveReverts() public {
        _configureMaximal();
        bytes32 rid = keccak256("max-rid-1");
        engine.reserve(rid, policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 1 hours);
        assertEq(engine.totalLiveReservations(policyId), 1);
        // Enabling with a live reservation must revert (committed pools
        // are nonzero; skipping them would over-admit).
        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationsLive.selector, policyId, 1));
        engine.setReservationsNever(policyId, true);
        // Non-sponsor cannot set the flag at all.
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId));
        engine.setReservationsNever(policyId, true);
        engine.release(rid);
        assertEq(engine.totalLiveReservations(policyId), 0);
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        assertTrue(engine.reservationsNever(policyId));
        // Reserve is refused while the flag is set (tightening only).
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationsNever.selector, policyId));
        engine.reserve(
            keccak256("max-rid-2"), policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 1 hours
        );
        // Clearing re-enables reservations with no accounting discontinuity.
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, false);
        engine.reserve(
            keccak256("max-rid-3"), policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 1 hours
        );
        assertEq(engine.totalLiveReservations(policyId), 1);
    }

    function test_totalLiveReservations_tracksExpireAndConsume() public {
        _configureMaximal();
        bytes32 rid1 = keccak256("max-rid-exp");
        bytes32 rid2 = keccak256("max-rid-cons");
        engine.reserve(rid1, policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 1 hours);
        engine.reserve(rid2, policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 1 hours);
        assertEq(engine.totalLiveReservations(policyId), 2);
        vm.warp(block.timestamp + 2 hours);
        engine.releaseExpired(rid1);
        assertEq(engine.totalLiveReservations(policyId), 1);
        engine.consumeReservation(rid2, 0.5 ether);
        assertEq(engine.totalLiveReservations(policyId), 0);
        assertEq(engine.sponsorSpent(sponsor), 0.5 ether, "reservation settlement exact under sentinel encoding");
    }

    function test_reservationsNever_sponsorCommittedStillBinds() public {
        // Policy A (this policy) is reservations-never; policy B shares
        // the sponsor and DOES reserve. B's commitment sits in the
        // shared sponsor pool, which A's check must still count —
        // skipping it would over-admit against the sponsor budget.
        (, bytes32 pidB) = createActivePolicyOnFreshPaymaster(user2);
        vm.prank(sponsor);
        engine.registerPolicy(pidB, appId);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        engine.reserve(keccak256("max-rid-b"), pidB, user2, 8 ether, address(0), bytes4(0), block.timestamp + 1 hours);
        (bool ok, bytes32 reason) = engine.check(policyId, user, 3 ether);
        assertFalse(ok, "8 committed (policy B) + 3 worst > 10 sponsor cap must deny policy A");
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
        (ok,) = engine.check(policyId, user, 2 ether);
        assertTrue(ok, "8 + 2 == 10 must allow");
    }

    function test_reservationsNever_checkStillEnforcesEveryCap() public {
        _configureMaximal();
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        _recordSpend(60 ether);
        (bool ok, bytes32 reason) = engine.check(policyId, user, 41 ether);
        assertFalse(ok, "60 spent + 41 worst > 100 caps must deny in never mode");
        assertTrue(reason != engine.REASON_OK());
        (ok,) = engine.check(policyId, user, 40 ether);
        assertTrue(ok, "60 + 40 == 100 must allow");
        // Scoped caps still bind in never mode.
        engine.consume(policyId, user, 30 ether, address(target), MockTarget.foo.selector);
        (ok, reason) = engine.checkScoped(policyId, user, 11 ether, address(target), MockTarget.foo.selector);
        assertFalse(ok);
        // sponsor spent is now 90, so the sponsor budget binds first;
        // either way the scoped check must deny.
        assertTrue(reason != engine.REASON_OK());
    }

    // ============ (3) Validation stipend: maximal check fits ============

    function test_maximal_checkGas_neverMode() public {
        _configureMaximal();
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        _recordSpend(1 ether);
        uint256 gasBefore = gasleft();
        (bool ok,) = engine.check(policyId, user, 1 ether);
        uint256 gasUsed = gasBefore - gasleft();
        emit log_named_uint("maximal check() gas, reservations-never", gasUsed);
        assertTrue(ok);
        // Mirror of SelfDefendingController.QUOTA_ENGINE_CHECK_CALL_GAS.
        assertLt(gasUsed, 125_000, "maximal never-mode check must fit the defender consult stipend");
    }

    function test_maximal_checkGas_reservationMode() public {
        _configureMaximal();
        _recordSpend(1 ether);
        uint256 gasBefore = gasleft();
        (bool ok,) = engine.check(policyId, user, 1 ether);
        uint256 gasUsed = gasBefore - gasleft();
        emit log_named_uint("maximal check() gas, reservation mode", gasUsed);
        assertTrue(ok);
        assertLt(gasUsed, 125_000, "maximal reservation-mode check must fit the defender consult stipend");
    }

    function test_maximal_defenderCheckQuota_admits_bothModes() public {
        _configureMaximal();
        _recordSpend(1 ether);
        // Reservation mode: defender consult (stipend-bound) must admit
        // a maximal engine — before Sergeant 2b it always denied.
        uint256 gasBefore = gasleft();
        bool admitted = defender.checkQuota(policyId, user, 1 ether);
        uint256 quotaGas = gasBefore - gasleft();
        emit log_named_uint("defender.checkQuota maximal reservation-mode gas", quotaGas);
        // Mirror of GasPassPaymasterLib.VALIDATION_DEFENDER_QUOTA_CALL_GAS.
        assertLt(quotaGas, 155_000, "maximal checkQuota must fit the lib checkQuota stipend");
        assertTrue(admitted, "maximal reservation-mode checkQuota must admit");
        vm.prank(sponsor);
        engine.setReservationsNever(policyId, true);
        assertTrue(defender.checkQuota(policyId, user, 1 ether), "maximal never-mode checkQuota must admit");
        // And still deny when a cap is actually exceeded.
        assertFalse(defender.checkQuota(policyId, user, 101 ether), "over-cap worst case must deny");
    }
}
