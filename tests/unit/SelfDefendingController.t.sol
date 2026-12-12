// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @notice Unit + fuzz tests for SelfDefendingController
///         (ARCHITECTURE.md §3.5). Covers rate limiting, replay marking,
///         global caps, the latching circuit breaker, role separation,
///         and the spend/failure-rate windows.
contract SelfDefendingControllerTest is GasPassHarness {
    bytes32 internal policyId;
    address internal guardian2 = makeAddr("guardian2");

    function setUp() public {
        deploySystem();
        // Foundry starts block.timestamp at 1; tests run at a realistic
        // mainnet-era timestamp (the rate buckets are wall-clock based).
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
        defender.grantRole(defender.GUARDIAN_ROLE(), guardian);
    }

    /// @notice Round 8 (S1-8584-5): a fresh unit's defender is bound
    ///         to THAT unit's policy; checks for its policy must go
    ///         through it, not the harness defender (bound to the
    ///         first policy — foreign checks now deny by design).
    function _unitDefender(GasPassPaymaster pm) internal view returns (SelfDefendingController) {
        return SelfDefendingController(address(pm.defender()));
    }

    // --- checkRateLimit ---

    function test_checkRateLimit_allowsByDefault() public {
        assertTrue(defender.checkRateLimit(policyId, user));
    }

    function test_checkRateLimit_haltedDenies() public {
        defender.pauseAll();
        assertFalse(defender.checkRateLimit(policyId, user));
        defender.unpauseAll();
        assertTrue(defender.checkRateLimit(policyId, user));

        defender.tripCircuitBreaker("test");
        assertFalse(defender.checkRateLimit(policyId, user));
    }

    function test_checkRateLimit_unknownPolicyDenies() public {
        assertFalse(defender.checkRateLimit(bytes32(uint256(0xDEAD)), user));
    }

    function test_checkRateLimit_lifetimeTxCap() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.txCountCap = 2;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        assertTrue(_unitDefender(pm2).checkRateLimit(id, user));
        vm.startPrank(address(pm2));
        registry.recordSpend(id, user, 0.01 ether);
        registry.recordSpend(id, user, 0.01 ether);
        vm.stopPrank();
        assertFalse(_unitDefender(pm2).checkRateLimit(id, user));
    }

    function test_checkRateLimit_dailyTxCap() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.dailyTxLimit = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.prank(address(pm2));
        registry.recordSpend(id, user, 0.01 ether);
        assertFalse(_unitDefender(pm2).checkRateLimit(id, user));
        // Warp alone does NOT reset the daily cap (Phase 8.3, R5):
        // the stored day epoch has not advanced.
        vm.warp(block.timestamp + 1 days);
        assertFalse(_unitDefender(pm2).checkRateLimit(id, user));
        // Rollover advances the stored day epoch: the new day applies.
        registry.rollover();
        assertTrue(_unitDefender(pm2).checkRateLimit(id, user));
    }

    function test_checkRateLimit_windowTxCap() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.windowSeconds = 3600;
        p.maxTxPerWindow = 1;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        (GasPassPaymaster pm2, bytes32 id) = createActivePolicyFromOnFreshPaymaster(p, user);
        vm.prank(address(pm2));
        registry.recordSpend(id, user, 0.01 ether);
        assertFalse(_unitDefender(pm2).checkRateLimit(id, user));
        // Warp alone does NOT reset the window cap (Phase 8.3, R5).
        vm.warp(block.timestamp + 3600);
        assertFalse(_unitDefender(pm2).checkRateLimit(id, user));
        // Rollover advances the stored window epoch: the new window applies.
        registry.rolloverWindow(id);
        assertTrue(_unitDefender(pm2).checkRateLimit(id, user));
    }

    function test_checkRateLimit_attemptCap() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.windowSeconds = 3600;
        // Phase 8.5.10 (CH-42): `recordAttempt` now requires the
        // policy to be the defender's own bound id — use a fresh unit
        // with its OWN defender (the harness defender is bound to the
        // first policy only).
        (GasPassPaymaster pm2, SelfDefendingController unitDef, bytes32 id) =
            createActivePolicyOnFreshUnitWith(p, user);
        unitDef.setMaxAttemptsPerWindow(2);

        assertTrue(unitDef.checkRateLimit(id, user));
        vm.startPrank(address(pm2));
        unitDef.recordAttempt(id, user);
        unitDef.recordAttempt(id, user);
        vm.stopPrank();
        assertFalse(unitDef.checkRateLimit(id, user));
        // Next window: attempts do NOT reset on warp alone (Phase 8.3,
        // R5) — the stored window epoch has not advanced.
        vm.warp(block.timestamp + 3600);
        assertFalse(unitDef.checkRateLimit(id, user));
        // Rollover advances the stored window epoch: attempts reset.
        registry.rolloverWindow(id);
        assertTrue(unitDef.checkRateLimit(id, user));
    }

    function test_checkRateLimit_attemptCapDisabledByDefault() public {
        assertEq(defender.maxAttemptsPerWindow(), 0);
        vm.startPrank(address(paymaster));
        for (uint256 i = 0; i < 50; i++) {
            defender.recordAttempt(policyId, user);
        }
        vm.stopPrank();
        assertTrue(defender.checkRateLimit(policyId, user)); // counted, not capped
        assertEq(defender.getAttempts(policyId, user), 50);
    }

    function test_recordAttempt_onlyPaymasterOrAdmin() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                SelfDefendingController.NotPolicyPaymaster.selector, attacker, policyId
            )
        );
        defender.recordAttempt(policyId, user);
        // The policy's paymaster may.
        vm.prank(address(paymaster));
        defender.recordAttempt(policyId, user);
        // An admin may (ops / testing).
        defender.recordAttempt(policyId, user);
        assertEq(defender.getAttempts(policyId, user), 2);
    }

    function test_recordAttempt_unknownPolicyReverts() public {
        vm.prank(address(paymaster));
        // Phase 8.5.10 (CH-42): the policy-scoped write gate fires
        // first (`NotBoundPolicy`); `PolicyNotFound` is still reachable
        // when the named id IS the defender's bound id but the registry
        // has no paymaster for it (see Phase8510Sergeant1).
        vm.expectRevert(
            abi.encodeWithSelector(
                SelfDefendingController.NotBoundPolicy.selector, bytes32(uint256(0xDEAD))
            )
        );
        defender.recordAttempt(bytes32(uint256(0xDEAD)), user);
    }

    // --- checkQuota (defence in depth) ---

    function test_checkQuota_mirrorsRegistry() public {
        // perUserCap 10 ether; worst-case 1 ether passes, 11 ether fails.
        assertTrue(defender.checkQuota(policyId, user, 1 ether));
        assertFalse(defender.checkQuota(policyId, user, 11 ether));
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 9.5 ether);
        assertFalse(defender.checkQuota(policyId, user, 1 ether));
        assertTrue(defender.checkQuota(policyId, user, 0.5 ether));
    }

    function test_checkQuota_haltedDenies() public {
        defender.pauseAll();
        assertFalse(defender.checkQuota(policyId, user, 1));
    }

    /// @notice F-8.4-1 (Phase 8.4 follow-up): the defender's quota view
    ///         counts the CHECKPOINTED quota of the stream linked to
    ///         (policy, user) — the same combined base+stream view the
    ///         paymaster's own `_availableQuota` uses. Pre-fix this test
    ///         failed at the `assertTrue(... 0.5 ether)` line: the
    ///         defender re-checked ONLY the (exhausted) base quota, so a
    ///         stream-load-bearing op was denied even though the
    ///         paymaster admitted it.
    function test_checkQuota_countsStreamAccruedQuota() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 1 ether; // base covers exactly 1 ether
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded); custom window so
        // the accrual is already materialised at creation.
        (GasPassPaymaster pm2, bytes32 id, bytes32 streamId) =
            createActivePolicyFromOnFreshPaymasterWithStreamParams(
                p, user, 0.01 ether, 10 ether, block.timestamp - 60, block.timestamp + 30 days
            );
        vm.prank(address(pm2));
        registry.recordSpend(id, user, 1 ether); // base fully spent
        assertFalse(_unitDefender(pm2).checkQuota(id, user, 0.5 ether), "base exhausted, no stream");
        // No checkpoint yet: live accrual is invisible (fail-closed).
        assertFalse(_unitDefender(pm2).checkQuota(id, user, 0.5 ether), "uncheckpointed stream contributes 0");

        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.6 ether, "checkpointed 0.6");
        assertTrue(_unitDefender(pm2).checkQuota(id, user, 0.5 ether), "stream covers the gap");
        assertTrue(_unitDefender(pm2).checkQuota(id, user, 0.6 ether), "stream covers exactly");
        assertFalse(_unitDefender(pm2).checkQuota(id, user, 0.6 ether + 1), "stream cannot cover more");
    }

    /// @notice F-8.4-1, cancelled-stream edge: a cancelled stream
    ///         contributes 0 (`accruedQuota` reads 0 for it), so the
    ///         defender falls back to the base view — it can only deny,
    ///         never admit on a dead stream.
    function test_checkQuota_cancelledStreamContributesZero() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.perUserCap = 1 ether;
        // Phase 8.5.8 (U-7, 1:1): fresh per-policy unit.
        // Phase 8.5.10 (CH-44): stream pre-linked before binding
        // (setStream freezes once bound+funded).
        (GasPassPaymaster pm2, bytes32 id, bytes32 streamId) =
            createActivePolicyFromOnFreshPaymasterWithStreamParams(
                p, user, 0.01 ether, 10 ether, block.timestamp - 60, block.timestamp + 30 days
            );
        vm.prank(address(pm2));
        registry.recordSpend(id, user, 1 ether); // base fully spent
        stream.checkpointStream(streamId);
        assertTrue(_unitDefender(pm2).checkQuota(id, user, 0.5 ether), "live stream covers");

        stream.cancelStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0, "cancelled reads 0");
        assertFalse(_unitDefender(pm2).checkQuota(id, user, 0.5 ether), "cancelled stream contributes 0");
    }

    // --- Replay marking ---

    function test_replay_markUsedAndIsReplayed() public {
        bytes32 h = keccak256("blob");
        assertFalse(defender.isReplayed(h));
        vm.prank(address(this)); // admin
        defender.markUsed(h);
        assertTrue(defender.isReplayed(h));
    }

    function test_replay_onlyAllowlistedPaymasterOrAdmin() public {
        bytes32 h = keccak256("blob");
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                SelfDefendingController.NotAuthorizedPaymaster.selector, attacker
            )
        );
        defender.markUsed(h);

        defender.setPaymasterCaller(address(paymaster), true);
        vm.prank(address(paymaster));
        defender.markUsed(h);
        assertTrue(defender.isReplayed(h));

        defender.setPaymasterCaller(address(paymaster), false);
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                SelfDefendingController.NotAuthorizedPaymaster.selector, address(paymaster)
            )
        );
        defender.markUsed(keccak256("other"));
    }

    // --- Global caps ---

    function test_checkGlobalCaps_unlimitedByDefault() public {
        assertEq(defender.globalSpendCap(), 0);
        assertTrue(defender.checkGlobalCaps(type(uint256).max - 1));
    }

    function test_checkGlobalCaps_enforced() public {
        defender.setGlobalSpendCap(5 ether);
        assertTrue(defender.checkGlobalCaps(5 ether));
        assertFalse(defender.checkGlobalCaps(5 ether + 1));
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 4 ether);
        assertTrue(defender.checkGlobalCaps(1 ether));
        assertFalse(defender.checkGlobalCaps(1 ether + 1));
    }

    function test_checkGlobalCaps_haltedDenies() public {
        defender.setGlobalSpendCap(5 ether);
        defender.pauseAll();
        assertFalse(defender.checkGlobalCaps(1));
    }

    // --- Pause / circuit breaker ---

    function test_pauseAll_guardianOrAdmin_onlyUnpauseAdmin() public {
        // Guardian may pause.
        vm.prank(guardian);
        defender.pauseAll();
        assertTrue(defender.isPaused());
        assertTrue(defender.isHalted());

        // Guardian may NOT unpause.
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.NotAdmin.selector, guardian));
        defender.unpauseAll();

        // Admin may unpause.
        defender.unpauseAll();
        assertFalse(defender.isPaused());
        assertFalse(defender.isHalted());
    }

    function test_pauseAll_strangerCannotPause() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.NotGuardianOrAdmin.selector, attacker)
        );
        defender.pauseAll();
    }

    function test_circuitBreaker_latchingManualReset() public {
        assertFalse(defender.isCircuitBreakerTripped());
        vm.prank(guardian);
        defender.tripCircuitBreaker("spend anomaly");
        assertTrue(defender.isCircuitBreakerTripped());
        assertTrue(defender.isHalted());
        assertEq(defender.getCircuitBreakerReason(), "spend anomaly");
        assertEq(defender.getCircuitBreakerTrippedAt(), block.timestamp);

        // Second trip reverts.
        vm.prank(guardian);
        vm.expectRevert(SelfDefendingController.CircuitBreakerAlreadyTripped.selector);
        defender.tripCircuitBreaker("again");

        // Guardian cannot reset; admin can.
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.NotAdmin.selector, guardian));
        defender.resetCircuitBreaker();
        defender.resetCircuitBreaker();
        assertFalse(defender.isCircuitBreakerTripped());
        assertFalse(defender.isHalted());

        // Reset when not tripped reverts.
        vm.expectRevert(SelfDefendingController.CircuitBreakerNotTripped.selector);
        defender.resetCircuitBreaker();
    }

    function test_circuitBreaker_resetDoesNotUnpause() public {
        vm.prank(guardian);
        defender.pauseAll();
        vm.prank(guardian);
        defender.tripCircuitBreaker("x");
        defender.resetCircuitBreaker();
        assertFalse(defender.isCircuitBreakerTripped());
        assertTrue(defender.isPaused()); // pause is a separate step
        assertTrue(defender.isHalted());
        defender.unpauseAll();
        assertFalse(defender.isHalted());
    }

    function test_evaluateAndTrip_spendRateThreshold() public {
        defender.setSpendRateThreshold(1 ether); // 1 ether/second
        defender.setSpendRateWindow(60);
        // No spend yet: no trip.
        assertFalse(defender.evaluateAndTrip());
        assertFalse(defender.isCircuitBreakerTripped());

        // Record 61 ether of spend in the current minute bucket: rate
        // = 61 ether / 60 s > 1 ether/s.
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 61 ether);
        assertTrue(defender.evaluateAndTrip());
        assertTrue(defender.isCircuitBreakerTripped());
        // Already tripped: no-op.
        assertFalse(defender.evaluateAndTrip());
    }

    function test_evaluateAndTrip_disabledWhenThresholdZero() public {
        assertEq(defender.spendRateThreshold(), 0);
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 1000 ether);
        assertFalse(defender.evaluateAndTrip());
        assertFalse(defender.isCircuitBreakerTripped());
    }

    // --- Monitoring hooks ---

    function test_getSpendRate_andFailureRate() public {
        assertEq(defender.getSpendRate(60), 0);
        assertEq(defender.getFailureRate(policyId, 60), 0);

        vm.startPrank(address(paymaster));
        defender.recordSpend(policyId, user, 120 ether);
        defender.recordFailure(policyId);
        defender.recordFailure(policyId);
        vm.stopPrank();

        // 120 ether over a 60 s window = 2 ether/s.
        assertEq(defender.getSpendRate(60), 2 ether);
        // 2 failures over 60 s = 0/s (integer division floors).
        assertEq(defender.getFailureRate(policyId, 60), 0);
        // Over a 1 s window: 2 failures / 1 s = 2/s.
        assertEq(defender.getFailureRate(policyId, 1), 2);
    }

    function test_getSpendRate_windowBounds() public {
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.ZeroWindow.selector));
        defender.getSpendRate(0);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.WindowTooLong.selector, 1 days + 1)
        );
        defender.getSpendRate(1 days + 1);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.WindowTooLong.selector, 1 days + 1)
        );
        defender.getFailureRate(policyId, 1 days + 1);
    }

    /// @notice FIXED (Phase 3.1, defect 2): getSpendRate/getFailureRate
    ///         used to loop `currentBucket - i` with no floor, so at
    ///         small block.timestamps (current minute bucket < window
    ///         buckets) the subtraction underflowed and the call panicked
    ///         (0x11). The loop now stops at bucket 0; buckets before
    ///         genesis contribute 0. Warp to t=1 and call getSpendRate(60):
    ///         it returns 0 instead of reverting — including for the
    ///         maximum 1-day window (1441 buckets).
    function test_getSpendRate_smallTimestampReturnsZero() public {
        vm.warp(1);
        assertEq(defender.getSpendRate(60), 0);
        assertEq(defender.getFailureRate(policyId, 60), 0);
        assertEq(defender.getSpendRate(1 days), 0);
        assertEq(defender.getFailureRate(policyId, 1 days), 0);
    }

    function test_recordSpend_tracksControllerTotal() public {
        assertEq(defender.getTotalSpent(), 0);
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 3 ether);
        assertEq(defender.getTotalSpent(), 3 ether);
    }

    // --- Admin config ---

    function test_adminConfig_onlyAdmin() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.NotAdmin.selector, attacker));
        defender.setGlobalSpendCap(1 ether);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.NotAdmin.selector, attacker));
        defender.setSpendRateWindow(3600);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(SelfDefendingController.NotAdmin.selector, attacker));
        defender.setPaymasterCaller(address(paymaster), true);
    }

    /// @notice Phase 8.5.9 (change 16): the registry pointer is
    ///         constructor-fixed — `setRegistry` is deleted. The
    ///         defender still reads the ORIGINAL registry: a spend
    ///         recorded there moves the cap check, and a second
    ///         registry cannot be substituted.
    function test_registryIsConstructorFixed() public {
        assertEq(address(defender.registry()), address(registry), "registry is the deploy-time one");
        defender.setGlobalSpendCap(1 ether);
        assertTrue(defender.checkGlobalCaps(1 wei), "cap passes before spend");
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 100 ether);
        assertFalse(defender.checkGlobalCaps(1 wei), "cap read follows the original registry");
    }

    function test_constructor_rejectsZeroRegistry() public {
        vm.expectRevert(SelfDefendingController.ZeroRegistry.selector);
        new SelfDefendingController(address(0), bytes32(uint256(0x1)));
    }

    function test_constructor_rejectsZeroPolicyId() public {
        vm.expectRevert(SelfDefendingController.ZeroPolicyId.selector);
        new SelfDefendingController(address(registry), bytes32(0));
    }

    // --- Fuzz ---

    function testFuzz_globalCapBoundary(uint256 cap, uint256 spent, uint256 cost) public {
        cap = bound(cap, 1, 100 ether);
        spent = bound(spent, 0, cap);
        cost = bound(cost, 0, 100 ether);
        defender.setGlobalSpendCap(cap);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, spent);
        // checkGlobalCaps reads the BOUND policy's registry total, not the controller's.
        bool expected = spent + cost <= cap;
        assertEq(defender.checkGlobalCaps(cost), expected);
    }

    function testFuzz_attemptCapEnforced(uint256 maxAttempts, uint256 attempts) public {
        maxAttempts = bound(maxAttempts, 1, 20);
        attempts = bound(attempts, 0, 25);
        SponsorshipPolicy memory p = defaultPolicy();
        p.windowSeconds = 3600;
        // Phase 8.5.10 (CH-42): fresh unit with its OWN defender —
        // see test_checkRateLimit_attemptCap.
        (GasPassPaymaster pm2, SelfDefendingController unitDef, bytes32 id) =
            createActivePolicyOnFreshUnitWith(p, user);
        unitDef.setMaxAttemptsPerWindow(maxAttempts);
        vm.startPrank(address(pm2));
        for (uint256 i = 0; i < attempts; i++) {
            unitDef.recordAttempt(id, user);
        }
        vm.stopPrank();
        assertEq(unitDef.checkRateLimit(id, user), attempts < maxAttempts);
    }
}
