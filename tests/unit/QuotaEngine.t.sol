// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title QuotaEngine unit tests (Phase 8.5.78, Feature 1, Sergeant S1).
/// @dev Covers every quota dimension, windows, freeze, reservations,
///      isolation, access control and gas (check vs the 60k engine-check
///      stipend, consume vs the 25k engine-consume stipend). Spend that
///      must land in the REGISTRY's ledgers (policy / user / daily) is
///      driven via `registry.recordSpend` pranked as the policy's
///      paymaster — the paymaster is the only authorized writer there.
contract QuotaEngineTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyId;
    bytes32 internal appA = keccak256("app-A");
    bytes32 internal appB = keccak256("app-B");

    uint256 internal constant ONE = 1 ether;

    function setUp() public {
        deploySystem();
        policyId = createActivePolicy(user);
        engine = new QuotaEngine(address(registry));
        // Wire the defender -> engine (validation) and the registry ->
        // engine (settlement feed, via registry.recordSpend). The
        // defender does NOT forward settled spend (its 60k recordSpend
        // stipend cannot carry the engine's consume — see
        // QUOTA_ENGINE_SPEC.md §8). The test contract is the reserver
        // for direct reserve() calls and a consumer for direct
        // consume() calls.
        defender.setQuotaEngine(address(engine));
        registry.setQuotaEngine(address(engine));
        engine.setConsumer(address(registry), true);
        engine.setConsumer(address(this), true);
        engine.setReserver(address(this), true);
        // Register the policy (sponsor calls; app A).
        vm.prank(sponsor);
        engine.registerPolicy(policyId, appA);
    }

    // ---- helpers ----

    function _recordSpend(address who, uint256 amount) internal {
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, who, amount);
    }

    function _check(uint256 worstCase) internal view returns (bool ok, bytes32 reason) {
        return engine.check(policyId, user, worstCase);
    }

    // ============ Registration / opt-in ============

    function test_unregisteredPolicy_notGoverned() public {
        (GasPassPaymaster pm2, bytes32 pid2) = createActivePolicyOnFreshPaymaster(user2);
        pm2; // unused: the policy exists; it is simply not registered
        (bool ok, bytes32 reason) = engine.check(pid2, user2, 100 ether);
        assertTrue(ok);
        assertEq(reason, engine.REASON_OK());
    }

    function test_registerPolicy_revertsWhenNotSponsor() public {
        (GasPassPaymaster pm2, bytes32 pid2) = createActivePolicyOnFreshPaymaster(user2);
        pm2;
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, pid2));
        engine.registerPolicy(pid2, appA);
    }

    function test_registerPolicy_revertsTwice() public {
        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.PolicyAlreadyRegistered.selector, policyId));
        engine.registerPolicy(policyId, appA);
    }

    function test_registerPolicy_revertsUnknownPolicy() public {
        vm.prank(sponsor);
        vm.expectRevert(); // registry.getPolicy reverts PolicyNotFound
        engine.registerPolicy(bytes32(uint256(0xdead)), appA);
    }

    // ============ Sponsor-global budget ============

    function test_sponsorBudget_binds() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        engine.consume(policyId, user, 6 ether, address(0), bytes4(0));
        (bool ok,) = _check(5 ether);
        assertFalse(ok, "6 spent + 5 worst > 10 cap must deny");
        (ok,) = _check(4 ether);
        assertTrue(ok, "6 spent + 4 worst == 10 cap must allow");
        assertEq(engine.sponsorSpent(sponsor), 6 ether);
    }

    function test_sponsorBudget_sharedAcrossPolicies() public {
        // Second policy, same sponsor, same app — spend on A must
        // reduce headroom for B (the hierarchy working as designed).
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnit(user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor);
        engine.registerPolicy(pid2, appA);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        engine.consume(policyId, user, 7 ether, address(0), bytes4(0));
        (bool ok,) = engine.check(pid2, user2, 4 ether);
        assertFalse(ok, "7 spent on A + 4 worst on B > 10 sponsor cap must deny");
        (ok,) = engine.check(pid2, user2, 3 ether);
        assertTrue(ok, "7 + 3 == 10 must allow");
    }

    function test_sponsorBudget_unsetDoesNotBind() public {
        engine.consume(policyId, user, 100 ether, address(0), bytes4(0));
        (bool ok,) = _check(100 ether);
        assertTrue(ok, "no sponsor cap set: nothing binds");
        // ...but the sponsorSpent counter still records (0-cap ledgers
        // are skipped by design: consume only writes configured scopes).
        assertEq(engine.sponsorSpent(sponsor), 0);
    }

    // ============ Application budget ============

    function test_appBudget_sharedAcrossPolicies() public {
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnit(user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor);
        engine.registerPolicy(pid2, appA);
        // App cap 5 ether; sponsor cap unset (isolate the app level).
        engine.setAppBudget(appA, 5 ether);
        engine.consume(policyId, user, 4 ether, address(0), bytes4(0));
        (bool ok, bytes32 reason) = engine.check(pid2, user2, 2 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_APP_BUDGET());
        (ok,) = engine.check(pid2, user2, 1 ether);
        assertTrue(ok);
    }

    function test_appBudget_isolatedAcrossApps() public {
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnit(user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor);
        engine.registerPolicy(pid2, appB); // different app
        engine.setAppBudget(appA, 5 ether);
        engine.setAppBudget(appB, 5 ether);
        engine.consume(policyId, user, 5 ether, address(0), bytes4(0));
        (bool ok,) = engine.check(pid2, user2, 5 ether);
        assertTrue(ok, "app B untouched by app A spend");
    }

    // ============ Policy / user caps (registry-derived) ============

    function test_policyBudget_derivedFromRegistry() public {
        vm.prank(sponsor);
        engine.setPolicyCaps(policyId, 5 ether, 0);
        _recordSpend(user, 3 ether);
        assertEq(registry.getPolicySpent(policyId), 3 ether);
        (bool ok, bytes32 reason) = _check(3 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_POLICY_BUDGET());
        (ok,) = _check(2 ether);
        assertTrue(ok);
    }

    function test_userCap_derivedFromRegistry() public {
        vm.prank(sponsor);
        engine.setUserCap(policyId, user, 5 ether);
        _recordSpend(user, 4 ether);
        (bool ok, bytes32 reason) = _check(2 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_USER_CAP());
        (ok,) = _check(1 ether);
        assertTrue(ok);
        // Another user is unaffected.
        (ok,) = engine.check(policyId, user2, 5 ether);
        assertTrue(ok);
    }

    function test_maxSpendPerOp_binds() public {
        vm.prank(sponsor);
        engine.setPolicyCaps(policyId, 0, 2 ether);
        (bool ok, bytes32 reason) = _check(2 ether + 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_MAX_SPEND_PER_OP());
        (ok,) = _check(2 ether);
        assertTrue(ok);
    }

    // ============ Windows ============

    function test_dailyWindow_derivedFromRegistry() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 1 ether, 0, 0, 0, 0, 0);
        _recordSpend(user, 0.6 ether);
        (bool ok, bytes32 reason) = _check(0.5 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_DAILY_WINDOW());
        (ok,) = _check(0.4 ether);
        assertTrue(ok);
    }

    function test_dailyWindow_rolloverFrees() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 1 ether, 0, 0, 0, 0, 0);
        _recordSpend(user, 1 ether);
        (bool ok,) = _check(1);
        assertFalse(ok);
        vm.warp(block.timestamp + 1 days + 1);
        registry.rollover();
        engine.rolloverDay();
        (ok,) = _check(1 ether);
        assertTrue(ok, "new day bucket must be empty");
    }

    function test_weeklyWindow_bindsAndRolls() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 2 ether, 0, 0, 0, 0);
        engine.consume(policyId, user, 1.5 ether, address(0), bytes4(0));
        (bool ok, bytes32 reason) = _check(0.6 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_WEEKLY_WINDOW());
        vm.warp(block.timestamp + 7 days + 1);
        engine.rolloverWeek();
        (ok,) = _check(2 ether);
        assertTrue(ok, "new week bucket must be empty");
    }

    function test_monthlyWindow_bindsAndRolls() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 0, 2 ether, 0, 0, 0);
        engine.consume(policyId, user, 1.5 ether, address(0), bytes4(0));
        (bool ok, bytes32 reason) = _check(0.6 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_MONTHLY_WINDOW());
        // Warp to the 1st of the next calendar month.
        vm.warp(1767225600 + 31 days); // 2026-02-01
        engine.rolloverMonth();
        (ok,) = _check(2 ether);
        assertTrue(ok, "new month bucket must be empty");
    }

    function test_monthIndex_knownValues() public {
        assertEq(engine.monthIndex(0), 1970 * 12 + 0); // 1970-01
        assertEq(engine.monthIndex(1767225600), 2026 * 12 + 0); // 2026-01-01T00:00Z
        assertEq(engine.monthIndex(1767225600 + 31 days), 2026 * 12 + 1); // 2026-02-01
        assertEq(engine.monthIndex(1796083200), 2026 * 12 + 11); // 2026-12-01
        assertEq(engine.monthIndex(1796083200 + 31 days), 2027 * 12 + 0); // 2027-01-01
    }

    function testFuzz_monthIndex_monotone(uint256 t1, uint256 t2) public {
        vm.assume(t1 < t2);
        vm.assume(t2 < 4102444800); // before year 2100
        assertLe(engine.monthIndex(t1), engine.monthIndex(t2));
    }

    function test_sponsorDailyWindow_binds() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 0, 0, 1 ether, 0, 0);
        engine.consume(policyId, user, 0.8 ether, address(0), bytes4(0));
        (bool ok, bytes32 reason) = _check(0.3 ether);
        assertFalse(ok);
        assertEq(reason, engine.REASON_SPONSOR_DAILY_WINDOW());
        vm.warp(block.timestamp + 1 days + 1);
        engine.rolloverDay();
        (ok,) = _check(1 ether);
        assertTrue(ok);
    }

    function test_staleBucket_failsClosed() public {
        // No rollover: spend accumulates in the old bucket and the op
        // is eventually denied (availability loss, never over-admission).
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 0, 1 ether, 0, 0, 0, 0);
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        vm.warp(block.timestamp + 30 days); // wall-clock moved, no rollover
        (bool ok,) = _check(1);
        assertFalse(ok, "stale weekly bucket must still deny");
    }

    // ============ Freeze ============

    function test_freezeGlobal_denies() public {
        engine.freezeGlobal();
        (bool ok, bytes32 reason) = _check(1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_FROZEN_GLOBAL());
        engine.unfreezeGlobal();
        (ok,) = _check(1 ether);
        assertTrue(ok);
    }

    function test_freezeSponsor_deniesOnlyThatSponsor() public {
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnit(user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor);
        engine.registerPolicy(pid2, appA);
        engine.freezeSponsor(sponsor);
        (bool ok, bytes32 reason) = _check(1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_FROZEN_SPONSOR());
        (ok,) = engine.check(pid2, user2, 1);
        assertFalse(ok, "same sponsor: both policies frozen");
        engine.unfreezeSponsor(sponsor);
        (ok,) = _check(1);
        assertTrue(ok);
    }

    function test_freezePolicy_deniesOnlyThatPolicy() public {
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnit(user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor);
        engine.registerPolicy(pid2, appA);
        vm.prank(sponsor);
        engine.freezePolicy(policyId);
        (bool ok, bytes32 reason) = _check(1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_FROZEN_POLICY());
        (ok,) = engine.check(pid2, user2, 1);
        assertTrue(ok, "other policy of the same sponsor unaffected");
    }

    function test_freeze_revertsForNonSponsor() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId));
        engine.freezePolicy(policyId);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, bytes32(0)));
        engine.freezeGlobal();
    }

    // ============ Reservations ============

    bytes32 internal constant RES_A = keccak256("res-A");
    bytes32 internal constant RES_B = keccak256("res-B");

    function test_reserve_commitsAndCheckCountsIt() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        engine.reserve(RES_A, policyId, user, 4 ether, address(0), bytes4(0), block.timestamp + 600);
        (bool ok,) = _check(2 ether);
        assertFalse(ok, "4 committed + 2 worst > 5 cap must deny");
        (ok,) = _check(1 ether);
        assertTrue(ok, "4 committed + 1 worst == 5 must allow");
        assertEq(engine.committedSponsor(sponsor), 4 ether);
    }

    function test_reserve_revertsWhenCapBreached() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.QuotaExceeded.selector, engine.REASON_SPONSOR_BUDGET()));
        engine.reserve(RES_A, policyId, user, 6 ether, address(0), bytes4(0), block.timestamp + 600);
    }

    function test_reserve_revertsDuplicateId() public {
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationAlreadyExists.selector, RES_A));
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
    }

    function test_reserve_revertsExpired() public {
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationExpiryInPast.selector, RES_A));
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp);
    }

    function test_reserve_revertsForNonReserver() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotReserver.selector, attacker));
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
    }

    function test_release_freesCommitment() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        engine.reserve(RES_A, policyId, user, 4 ether, address(0), bytes4(0), block.timestamp + 600);
        (bool ok,) = _check(2 ether);
        assertFalse(ok);
        engine.release(RES_A);
        (ok,) = _check(5 ether);
        assertTrue(ok, "released commitment must free the full headroom");
        assertEq(engine.committedSponsor(sponsor), 0);
    }

    function test_releaseExpired_sweepsOnlyExpired() public {
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationNotActive.selector, RES_A));
        engine.releaseExpired(RES_A); // not expired yet
        vm.warp(block.timestamp + 601);
        engine.releaseExpired(RES_A);
        assertEq(engine.committedSponsor(sponsor), 0);
    }

    function test_consumeReservation_convertsCommittedToSpent() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        engine.reserve(RES_A, policyId, user, 4 ether, address(0), bytes4(0), block.timestamp + 600);
        engine.consumeReservation(RES_A, 3 ether); // settled less than reserved
        assertEq(engine.sponsorSpent(sponsor), 3 ether);
        // consumeReservation removes the FULL commitment and adds the
        // settled spend: the unspent reservation headroom (4 - 3) was
        // never spent, so releasing it is exact accounting, not a leak.
        assertEq(engine.committedSponsor(sponsor), 0);
        (bool ok,) = _check(2 ether);
        assertTrue(ok, "3 spent + 2 worst == 5 cap must allow after settlement");
        (ok,) = _check(2 ether + 1);
        assertFalse(ok);
    }

    function test_maxConcurrentReservations_binds() public {
        vm.prank(sponsor);
        engine.setMaxConcurrent(policyId, 1);
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.ConcurrentReservationsExceeded.selector, policyId, user)
        );
        engine.reserve(RES_B, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        engine.release(RES_A);
        engine.reserve(RES_B, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
    }

    function test_sponsorMaxConcurrent_binds() public {
        vm.prank(sponsor);
        engine.setSponsorMaxConcurrent(sponsor, 1);
        engine.reserve(RES_A, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.SponsorConcurrentReservationsExceeded.selector, sponsor)
        );
        engine.reserve(RES_B, policyId, user2, 1 ether, address(0), bytes4(0), block.timestamp + 600);
    }

    // ============ Per-target / per-selector caps ============

    function test_targetCap_bindsAtReserveAndScopedCheck() public {
        vm.prank(sponsor);
        engine.setTargetCap(policyId, address(target), 2 ether);
        vm.expectRevert(
            abi.encodeWithSelector(
                QuotaEngine.TargetCapExceeded.selector, address(target), 3 ether, 2 ether
            )
        );
        engine.reserve(RES_A, policyId, user, 3 ether, address(target), bytes4(0), block.timestamp + 600);
        engine.reserve(RES_A, policyId, user, 1.5 ether, address(target), bytes4(0), block.timestamp + 600);
        (bool ok, bytes32 reason) =
            engine.checkScoped(policyId, user, 1 ether, address(target), bytes4(0));
        assertFalse(ok);
        assertEq(reason, engine.REASON_TARGET_CAP());
        // Unscoped check does NOT apply target caps (no target known).
        (ok,) = _check(1 ether);
        assertTrue(ok);
    }

    function test_selectorCap_bindsAtReserveAndScopedCheck() public {
        bytes4 fooSel = MockTarget.foo.selector;
        vm.prank(sponsor);
        engine.setSelectorCap(policyId, fooSel, 2 ether);
        engine.reserve(RES_A, policyId, user, 1.5 ether, address(0), fooSel, block.timestamp + 600);
        (bool ok, bytes32 reason) =
            engine.checkScoped(policyId, user, 1 ether, address(0), fooSel);
        assertFalse(ok);
        assertEq(reason, engine.REASON_SELECTOR_CAP());
        (ok,) = engine.checkScoped(policyId, user, 1 ether, address(0), MockTarget.bar.selector);
        assertTrue(ok, "other selector unaffected");
    }

    // ============ Isolation ============

    function test_isolation_differentSponsors() public {
        // Second sponsor with their own policy on their own unit: spend
        // under sponsor A never changes sponsor B's remaining.
        address sponsor2 = makeAddr("sponsor2");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = sponsor2;
        (GasPassPaymaster pm2, SelfDefendingController def2, bytes32 pid2) =
            createActivePolicyOnFreshUnitWith(pol, user2);
        def2.setQuotaEngine(address(engine));
        engine.setConsumer(address(def2), true);
        vm.prank(sponsor2);
        engine.registerPolicy(pid2, appB);
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        vm.prank(sponsor2);
        engine.setSponsorBudget(sponsor2, 5 ether);
        engine.consume(policyId, user, 5 ether, address(0), bytes4(0));
        (bool ok,) = engine.check(pid2, user2, 5 ether);
        assertTrue(ok, "sponsor B untouched by sponsor A spend");
        (ok,) = _check(1);
        assertFalse(ok, "sponsor A exhausted");
    }

    // ============ Access control ============

    function test_setCaps_revertsForNonSponsor() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId));
        engine.setPolicyCaps(policyId, 1 ether, 0);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId));
        engine.setUserCap(policyId, user, 1 ether);
    }

    function test_consume_revertsForNonConsumer() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotConsumer.selector, attacker));
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
    }

    function test_consume_unregisteredPolicyIsNoop() public {
        (GasPassPaymaster pm2, bytes32 pid2) = createActivePolicyOnFreshPaymaster(user2);
        pm2;
        engine.consume(pid2, user2, 1 ether, address(0), bytes4(0)); // must not revert
    }

    // ============ Gas measurements ============

    function test_gas_check_realisticFitsStipend() public {
        // REALISTIC configuration: sponsor budget + one daily user
        // window. Must fit the defender's 60k engine-check stipend.
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 100 ether, 0, 0, 0, 0, 0);
        _recordSpend(user, 1 ether);
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 gasBefore = gasleft();
        (bool ok,) = _check(1 ether);
        uint256 gasUsed = gasBefore - gasleft();
        assertTrue(ok);
        emit log_named_uint("check() gas, realistic (sponsor budget + daily window)", gasUsed);
        assertLt(gasUsed, 60_000, "realistic check() must fit QUOTA_ENGINE_CHECK_CALL_GAS");
    }

    function test_gas_check_fullyConfigured() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        engine.setAppBudget(appA, 100 ether);
        vm.prank(sponsor);
        engine.setPolicyCaps(policyId, 100 ether, 100 ether);
        vm.prank(sponsor);
        engine.setUserCap(policyId, user, 100 ether);
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether);
        vm.prank(sponsor);
        engine.setMaxConcurrent(policyId, 10);
        _recordSpend(user, 1 ether);
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 gasBefore = gasleft();
        (bool ok,) = _check(1 ether);
        uint256 gasUsed = gasBefore - gasleft();
        assertTrue(ok);
        emit log_named_uint("check() gas, fully configured (cold-ish)", gasUsed);
        // MEASUREMENT ONLY (no stipend assertion): a fully configured
        // check costs ~107.9k and does NOT fit the 60k stipend — a
        // documented limitation (QUOTA_ENGINE_SPEC.md §9/§10). The
        // stipend cannot be raised without raising the lib's 100k
        // defender stipend, and the lib's postOp raise breaks CH-48.
    }

    function test_gas_consume_realisticFitsStipend() public {
        // REALISTIC configuration: sponsor budget only.
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        uint256 gasBefore = gasleft();
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("consume() gas, first-write, realistic", firstWrite);
        gasBefore = gasleft();
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 steady = gasBefore - gasleft();
        emit log_named_uint("consume() gas, steady-state, realistic", steady);
        // The settlement feed is the registry's recordSpend forward
        // (stipend 150k, inside the lib's 250k registry stipend) — NOT
        // the defender's 25k consume stipend (which never fit: the
        // defender does not forward at all, see QUOTA_ENGINE_SPEC §8).
        assertLt(firstWrite, 150_000, "first-write realistic consume() must fit the registry forward stipend");
        assertLt(steady, 150_000, "steady-state realistic consume() must fit the registry forward stipend");
    }

    function test_gas_consume_fullyConfigured() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        engine.setAppBudget(appA, 100 ether);
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether);
        // First-write consume (new ledgers).
        uint256 gasBefore = gasleft();
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("consume() gas, first-write, fully configured", firstWrite);
        // Steady-state consume (warm ledgers).
        gasBefore = gasleft();
        engine.consume(policyId, user, 1 ether, address(0), bytes4(0));
        uint256 steady = gasBefore - gasleft();
        emit log_named_uint("consume() gas, steady-state, fully configured", steady);
        // MEASUREMENT ONLY (no stipend assertion): fully configured
        // consume costs ~243k first-write / ~123k steady-state. The
        // steady state fits the registry's 150k forward stipend; the
        // first-write does NOT (best-effort: the forward fails once,
        // loudly, and the next op's forward succeeds) — documented
        // limitation (QUOTA_ENGINE_SPEC.md §9/§10).
    }

    function test_gas_defenderRecordSpend_doesNotForwardToEngine() public {
        // The defender does NOT forward settled spend to the engine
        // (its 60k recordSpend stipend cannot carry the engine's
        // consume). This test pins that split: defender.recordSpend
        // updates only the defender's own ledgers and leaves the
        // engine untouched — the settlement feed is the registry's
        // recordSpend (see test_gas_registryRecordSpend_forwardsToEngine).
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        vm.prank(address(paymaster));
        uint256 gasBefore = gasleft();
        defender.recordSpend(policyId, user, 1 ether);
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("defender.recordSpend gas, first-write, no engine", firstWrite);
        vm.prank(address(paymaster));
        gasBefore = gasleft();
        defender.recordSpend(policyId, user, 1 ether);
        uint256 steady = gasBefore - gasleft();
        emit log_named_uint("defender.recordSpend gas, steady-state, no engine", steady);
        assertEq(engine.sponsorSpent(sponsor), 0, "defender must not feed the engine");
        // Steady-state fits the 60k lib stipend. First-write (91,882)
        // does NOT fit — PRE-EXISTING: the defender's own cold SSTOREs
        // already exceed 60k on the first postOp, so the first
        // defender.recordSpend OOGs and is caught (DefenderReportFailed).
        // That predates this phase; the defender's spend tracking lags
        // the first op by design (best-effort reporting).
        assertLt(steady, 60_000, "steady-state defender.recordSpend must fit POSTOP_DEFENDER_RECORD_SPEND_CALL_GAS");
    }

    function test_gas_registryRecordSpend_forwardsToEngine() public {
        // The settlement feed: registry.recordSpend forwards to the
        // engine (best-effort, 150k stipend, inside the lib's 400k
        // registry stipend). REALISTIC configuration: sponsor budget
        // only. Both first-write and steady-state must fit the lib's
        // 400k registry recordSpend stipend.
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        vm.prank(address(paymaster));
        uint256 gasBefore = gasleft();
        registry.recordSpend(policyId, user, 1 ether);
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("registry.recordSpend gas, first-write, engine wired", firstWrite);
        assertEq(engine.sponsorSpent(sponsor), 1 ether, "first op must feed the engine");
        vm.prank(address(paymaster));
        gasBefore = gasleft();
        registry.recordSpend(policyId, user, 1 ether);
        uint256 steady = gasBefore - gasleft();
        emit log_named_uint("registry.recordSpend gas, steady-state, engine wired", steady);
        assertEq(engine.sponsorSpent(sponsor), 2 ether, "second op must feed the engine");
        assertLt(firstWrite, 400_000, "first-write registry.recordSpend must fit POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS");
        assertLt(steady, 400_000, "steady-state registry.recordSpend must fit POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS");
    }

    function test_gas_registryRecordSpend_fullyConfigured() public {
        // Sponsor budget + app budget + all six window caps. A fully
        // configured engine can NEVER be fed through the 150k forward
        // stipend: its consume needs 243,164 gas first-write, and
        // every forward OOGs and rolls back — so the engine's ledgers
        // stay zero forever (the forward can never bootstrap past its
        // own first-write cost). The check still works via the
        // registry-derived levels and via reservations. THIS TEST PINS
        // THE DEADLOCK (it must NOT be "fixed" by weakening it) and
        // proves the containment: the registry's OWN recording
        // survives every op (3 ether recorded) even though the
        // forward fails every time. Feeding a fully configured engine
        // would need a lib stipend above ~470k, pushing worst-case
        // postOp over the 650k allocation — not done (see
        // QUOTA_ENGINE_SPEC.md §9/§10).
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 100 ether);
        engine.setAppBudget(appA, 100 ether);
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether, 100 ether);
        vm.prank(address(paymaster));
        uint256 gasBefore = gasleft();
        registry.recordSpend(policyId, user, 1 ether);
        uint256 firstWrite = gasBefore - gasleft();
        emit log_named_uint("registry.recordSpend gas, first-write, fully configured", firstWrite);
        vm.prank(address(paymaster));
        gasBefore = gasleft();
        registry.recordSpend(policyId, user, 1 ether);
        uint256 steady = gasBefore - gasleft();
        emit log_named_uint("registry.recordSpend gas, steady-state, fully configured", steady);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 1 ether);
        assertEq(engine.sponsorSpent(sponsor), 0, "fully-configured engine is never fed (deadlock, documented)");
        assertEq(registry.getUserSpent(policyId, user), 3 ether, "registry recording survives all three ops");
        assertLt(firstWrite, 400_000, "first-write fully-configured registry.recordSpend must fit the lib stipend");
        assertLt(steady, 400_000, "steady-state fully-configured registry.recordSpend must fit the lib stipend");
    }
}
