// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";

/// @title Round 6 (S1) — F-R4-1 fix: QuotaEngine caps are retroactive
///        for the reservation path.
/// @dev Design: `reserve()` commits EVERY applicable level (all except
///      a zero appId/target/selector), configured or not, and
///      `consumeReservation()` records settled spend at every such
///      level. Setting/tightening a cap after reserve therefore binds
///      the live reservation and its settlement. The aggregate
///      `consume()` feed keeps its current-cap bitmap (150k registry
///      forward stipend — writing every level there would expand the
///      documented fully-configured deadlock to the realistic
///      configuration); its residual is pinned below, not hidden.
///      Also covers the F-R4-3 observability getters
///      (`committedTarget` / `committedSelector`).
contract Round6QuotaRetroactiveTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyId;
    bytes32 internal appId = keccak256("r6-app");

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
        registry.authorizeUser(policyId, user2, 0);
        engine = new QuotaEngine(address(registry));
        engine.setConsumer(address(this), true);
        engine.setReserver(address(this), true);
        vm.prank(sponsor);
        engine.registerPolicy(policyId, appId);
    }

    function _reserve(bytes32 id, uint256 amount) internal {
        engine.reserve(id, policyId, user, amount, address(0), bytes4(0), block.timestamp + 600);
    }

    // ---- Core F-R4-1 scenario (was the Round-4 non-retroactive pin) ----

    function test_r6_capSetAfterReserve_bindsLiveReservation() public {
        bytes32 id = keccak256("r6-core");
        _reserve(id, 2 ether); // no cap configured anywhere yet
        assertEq(engine.committedSponsor(sponsor), 2 ether, "unconfigured level now commits");
        assertEq(engine.committedApp(appId), 2 ether);
        assertEq(engine.committedPolicy(policyId), 2 ether);
        assertEq(engine.committedUser(policyId, user), 2 ether);

        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether); // tighten below the live reservation

        // New checks see spent(0) + committed(2) against the 1 ether cap.
        (bool ok, bytes32 reason) = engine.check(policyId, user, 1);
        assertFalse(ok, "live reservation must bind the new cap");
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
        (uint256 sRem,,,,,,) = engine.remaining(policyId, user);
        assertEq(sRem, 0, "remaining must reflect the retroactive commitment");

        // Settlement records spent against the new cap (was invisible).
        engine.consumeReservation(id, 2 ether);
        assertEq(engine.sponsorSpent(sponsor), 2 ether, "settlement visible to the new cap");
        assertEq(engine.committedSponsor(sponsor), 0);
        (ok,) = engine.check(policyId, user, 1);
        assertFalse(ok, "cap stays exhausted by recorded spend");
    }

    function test_r6_settleBeforeCapSet_spentStillRecorded() public {
        bytes32 id = keccak256("r6-settle-first");
        _reserve(id, 2 ether);
        engine.consumeReservation(id, 1.5 ether); // settles while unconfigured
        assertEq(engine.sponsorSpent(sponsor), 1.5 ether, "spent recorded without a cap");
        assertEq(engine.appSpent(appId), 1.5 ether);

        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether);
        (bool ok, bytes32 reason) = engine.check(policyId, user, 1);
        assertFalse(ok, "cap set after settlement sees the recorded spend");
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
    }

    function test_r6_releaseAfterCapSet_cleansEveryLevel() public {
        bytes32 id = keccak256("r6-release");
        engine.reserve(
            id, policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 600
        );
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        engine.setTargetCap(policyId, address(target), 10 ether);
        vm.stopPrank();
        engine.release(id);
        assertEq(engine.committedSponsor(sponsor), 0);
        assertEq(engine.committedApp(appId), 0);
        assertEq(engine.committedPolicy(policyId), 0);
        assertEq(engine.committedUser(policyId, user), 0);
        assertEq(engine.committedTarget(policyId, address(target)), 0);
        assertEq(engine.committedSelector(policyId, MockTarget.foo.selector), 0);
        assertEq(engine.liveReservations(policyId, user), 0);
        (bool ok,) = engine.check(policyId, user, 10 ether);
        assertTrue(ok, "full headroom restored after release");
    }

    // ---- Every level is retroactive, not just sponsor budget ----

    function test_r6_appPolicyUserWindowCapsSetAfterReserve_bind() public {
        bytes32 id = keccak256("r6-levels");
        _reserve(id, 2 ether);

        // App budget (admin-set).
        engine.setAppBudget(appId, 1 ether);
        (bool ok, bytes32 reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_APP_BUDGET());
        engine.setAppBudget(appId, 0);

        // Policy budget + user cap (registry-derived spent + committed).
        vm.startPrank(sponsor);
        engine.setPolicyCaps(policyId, 1 ether, 0);
        vm.stopPrank();
        (ok, reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_POLICY_BUDGET());
        vm.prank(sponsor);
        engine.setPolicyCaps(policyId, 0, 0);
        vm.prank(sponsor);
        engine.setUserCap(policyId, user, 1 ether);
        (ok, reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_USER_CAP());
        vm.prank(sponsor);
        engine.setUserCap(policyId, user, 0);

        // Weekly user window + sponsor daily window.
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 1 ether, 0, 0, 0, 0);
        (ok, reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_WEEKLY_WINDOW());
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 0, 0, 1 ether, 0, 0);
        (ok, reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_SPONSOR_DAILY_WINDOW());
    }

    function test_r6_targetSelectorCapsSetAfterReserve_bindAndGettersRead() public {
        bytes32 id = keccak256("r6-scoped");
        engine.reserve(
            id, policyId, user, 2 ether, address(target), MockTarget.foo.selector, block.timestamp + 600
        );
        // F-R4-3 getters: the pools are directly observable now.
        assertEq(engine.committedTarget(policyId, address(target)), 2 ether);
        assertEq(engine.committedSelector(policyId, MockTarget.foo.selector), 2 ether);
        assertEq(engine.committedTarget(policyId, address(target2)), 0);

        vm.startPrank(sponsor);
        engine.setTargetCap(policyId, address(target), 1 ether);
        engine.setSelectorCap(policyId, MockTarget.foo.selector, 1 ether);
        vm.stopPrank();
        (bool ok, bytes32 reason) =
            engine.checkScoped(policyId, user, 1, address(target), MockTarget.foo.selector);
        assertFalse(ok, "scoped cap set after reserve must bind");
        assertEq(reason, engine.REASON_TARGET_CAP());

        engine.consumeReservation(id, 2 ether);
        assertEq(engine.targetSpent(policyId, address(target)), 2 ether);
        assertEq(engine.selectorSpent(policyId, MockTarget.foo.selector), 2 ether);
        assertEq(engine.committedTarget(policyId, address(target)), 0);
        assertEq(engine.committedSelector(policyId, MockTarget.foo.selector), 0);
    }

    function test_r6_unnamedTargetSelector_notCommitted_residualPin() public {
        // A reservation that names no target/selector cannot commit
        // against a scoped key it does not carry. Aggregate levels
        // still commit; the scoped residual is documented, and the
        // SDK guard warns operators about live reservations.
        bytes32 id = keccak256("r6-unnamed");
        _reserve(id, 2 ether);
        assertEq(engine.committedTarget(policyId, address(target)), 0);
        assertEq(engine.committedSelector(policyId, MockTarget.foo.selector), 0);
        assertEq(engine.committedSponsor(sponsor), 2 ether, "aggregate levels still commit");
    }

    // ---- Aggregate consume() feed: stipend-bounded residual, pinned ----

    function test_r6_consumeAfterCapSet_recordsAndAutoReleases() public {
        bytes32 id = keccak256("r6-consume-after");
        _reserve(id, 2 ether);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        // Registry-feed shape: cap configured at settle time, so the
        // current-cap bitmap records spend and auto-releases committed.
        engine.consume(policyId, user, 2 ether, address(0), bytes4(0));
        assertEq(engine.sponsorSpent(sponsor), 2 ether);
        assertEq(engine.committedSponsor(sponsor), 0, "committed converted, not double-counted");
    }

    function test_r6_consumeBeforeCapSet_unreservedSpendNotRecorded_residualPin() public {
        // PIN (deliberate stipend tradeoff): unreserved spend settled
        // via consume() while the level is unconfigured is NOT
        // recorded there, and a cap set afterwards does not
        // retro-count it. Writing every level in consume() would push
        // the realistic configuration over the registry's 150k forward
        // stipend. The SDK assessQuotaCapChange guard surfaces this.
        engine.consume(policyId, user, 2 ether, address(0), bytes4(0));
        assertEq(engine.sponsorSpent(sponsor), 0, "residual: unreserved pre-cap spend unrecorded");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether);
        (bool ok,) = engine.check(policyId, user, 1 ether);
        assertTrue(ok, "residual pinned: new cap does not retro-count unreserved pre-cap spend");
    }

    function test_r6_consumeBeforeCapSet_committedStrandsUntilRelease_failClosed() public {
        bytes32 id = keccak256("r6-strand");
        _reserve(id, 2 ether);
        engine.consume(policyId, user, 2 ether, address(0), bytes4(0)); // no cap yet: no auto-release
        assertEq(engine.committedSponsor(sponsor), 2 ether, "commitment stranded, fail-closed");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        (bool ok,) = engine.check(policyId, user, 8 ether + 1);
        assertFalse(ok, "stranded commitment denies, never over-admits");
        engine.release(id);
        assertEq(engine.committedSponsor(sponsor), 0, "release unstrands");
    }

    // ---- Aggregate behaviour ----

    function test_r6_multipleReservations_aggregateRetroactive() public {
        _reserve(keccak256("r6-m1"), 1 ether);
        engine.reserve(
            keccak256("r6-m2"), policyId, user2, 1 ether, address(0), bytes4(0), block.timestamp + 600
        );
        assertEq(engine.committedSponsor(sponsor), 2 ether);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 2 ether);
        (bool ok,) = engine.check(policyId, user, 1);
        assertFalse(ok, "aggregate committed exhausts the new cap exactly");
        engine.release(keccak256("r6-m1"));
        (ok,) = engine.check(policyId, user, 1 ether);
        assertTrue(ok, "releasing one frees exactly its commitment");
    }

    function testFuzz_r6_capSetAfterReserve_checkAgreement(uint256 reserved, uint256 cap) public {
        reserved = bound(reserved, 1, 10 ether);
        cap = bound(cap, 1, 10 ether);
        _reserve(keccak256("r6-fuzz"), reserved);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, cap);
        (bool ok,) = engine.check(policyId, user, 1);
        // No spend, no other caps: admitted iff committed + 1 <= cap.
        assertEq(ok, reserved + 1 <= cap, "retroactive check disagrees with committed total");
        (uint256 sRem,,,,,,) = engine.remaining(policyId, user);
        assertEq(sRem, cap > reserved ? cap - reserved : 0, "remaining disagrees");
    }

    function test_r6_capToggleSequence_noLeakNoPanic() public {
        bytes32 id = keccak256("r6-toggle");
        _reserve(id, 1 ether); // unconfigured
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether); // set
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 0); // unset
        engine.consumeReservation(id, 0.5 ether); // settle while unset
        assertEq(engine.sponsorSpent(sponsor), 0.5 ether, "spent recorded across toggles");
        assertEq(engine.committedSponsor(sponsor), 0, "no commitment leak");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 0.5 ether); // reset at exactly spent
        (bool ok,) = engine.check(policyId, user, 1);
        assertFalse(ok, "recorded spend binds the re-set cap");
    }

    // ---- Gas shape: reserve pays, hot paths unchanged ----

    function test_r6_gas_reserveUnconfigured_measured() public {
        uint256 gasBefore = gasleft();
        _reserve(keccak256("r6-gas"), 1 ether);
        uint256 used = gasBefore - gasleft();
        emit log_named_uint("reserve() gas, fully unconfigured first-write (Round 6 always-commit)", used);
        gasBefore = gasleft();
        _reserve(keccak256("r6-gas-2"), 1 ether);
        emit log_named_uint("reserve() gas, fully unconfigured steady-state", gasBefore - gasleft());
        // Reserve is reserver-paid and not stipend-bound; the bound
        // here is a regression tripwire, not a stipend.
        assertLt(used, 600_000, "reserve gas regression");
    }
}
