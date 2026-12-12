// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";

/// @notice Unit + fuzz tests for GasStreamController (ARCHITECTURE.md
///         §3.3, Invariant IV). Covers accrual math, the hard cap,
///         pause-freeze, cancel-forfeit, spend reverts, and rounding.
contract GasStreamControllerTest is GasPassHarness {
    bytes32 internal streamId;
    // Phase 8.5.9 (change 17): the stream's spend-side gate requires
    // the STREAM POLICY's paymaster, so spends must target a REAL
    // policy. `POLICY` is the harness policy created in setUp (the
    // harness paymaster is its paymaster, and its switch is set on
    // below); it was formerly a fake constant (0x901C7).
    bytes32 internal POLICY;

    uint256 internal constant RATE = 10; // wei per second
    uint256 internal constant CAP = 1000; // wei

    function setUp() public {
        deploySystem();
        POLICY = createActivePolicy(user);
        // The policy paymaster's on/off switch must be set for it to
        // debit (kill-switch semantics, Phase 8.5.9).
        stream.setSpender(address(paymaster), true);
        streamId = stream.createStream(POLICY, user, RATE, CAP, block.timestamp, block.timestamp + 10_000);
    }

    function test_createStream_storesFields() public {
        GasStreamController.Stream memory s = stream.getStream(streamId);
        assertEq(s.policyId, POLICY);
        assertEq(s.user, user);
        assertEq(s.accrualRatePerSecond, RATE);
        assertEq(s.cap, CAP);
        assertEq(s.spent, 0);
        assertFalse(s.paused);
        assertFalse(s.cancelled);
        // Phase 8.4: a fresh stream has never been checkpointed.
        assertEq(s.accruedCheckpoint, 0);
        assertEq(s.checkpointAt, 0);
    }

    function test_createStream_rejectsBadParams() public {
        vm.expectRevert(GasStreamController.ZeroAddress.selector);
        stream.createStream(POLICY, address(0), RATE, CAP, block.timestamp, block.timestamp + 100);
        vm.expectRevert(GasStreamController.ZeroCap.selector);
        stream.createStream(POLICY, user, RATE, 0, block.timestamp, block.timestamp + 100);
        vm.expectRevert(GasStreamController.ZeroRate.selector);
        stream.createStream(POLICY, user, 0, CAP, block.timestamp, block.timestamp + 100);
        vm.expectRevert(GasStreamController.InvalidTimeWindow.selector);
        stream.createStream(POLICY, user, RATE, CAP, block.timestamp, block.timestamp);
        vm.expectRevert(GasStreamController.InvalidTimeWindow.selector);
        stream.createStream(POLICY, user, RATE, CAP, block.timestamp + 100, block.timestamp);
    }

    function test_createStream_onlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert();
        stream.createStream(POLICY, user, RATE, CAP, block.timestamp, block.timestamp + 100);
    }

    function test_createStream_idsUniquePerCounter() public {
        bytes32 a = stream.createStream(POLICY, user, RATE, CAP, block.timestamp, block.timestamp + 100);
        bytes32 b = stream.createStream(POLICY, user, RATE, CAP, block.timestamp, block.timestamp + 100);
        assertTrue(a != b);
    }

    // Phase 8.4: every accrual assertion below checkpoints FIRST.
    // `accruedQuota` reads only the stored checkpoint, so the same
    // accrual math is proven through the new mechanism; no assertion
    // was weakened, only the materialisation step was added.

    function test_accrual_linearBeforeCap() public {
        assertEq(stream.accruedQuota(streamId), 0);
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 100); // 10 wei/s * 10 s
        vm.warp(block.timestamp + 40);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 500);
    }

    function test_accrual_stopsAtCap() public {
        // Cap 1000 at 10/s is reached after 100 s; accrual never exceeds it.
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000);
        vm.warp(block.timestamp + 5000);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000);
    }

    function test_accrual_stopsAtEndTime() public {
        // endTime is start + 10_000; after that, no further accrual.
        vm.warp(block.timestamp + 10_000);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 1000); // capped anyway
        // Use a fresh stream with a high cap to isolate endTime.
        bytes32 id2 =
            stream.createStream(POLICY, user2, 1, 1_000_000, block.timestamp, block.timestamp + 100);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 100);
        vm.warp(block.timestamp + 1000);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 100); // frozen at endTime
    }

    function test_accrual_zeroBeforeStart() public {
        bytes32 id2 = stream.createStream(
            POLICY, user2, RATE, CAP, block.timestamp + 1000, block.timestamp + 2000
        );
        assertEq(stream.accruedQuota(id2), 0);
        vm.warp(block.timestamp + 999);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 0);
        vm.warp(block.timestamp + 1);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 0); // startTime reached, 0 elapsed
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 100);
    }

    function test_spendFromStream_deductsAndMonotonic() public {
        vm.warp(block.timestamp + 50); // 500 accrued
        stream.checkpointStream(streamId);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 200);
        assertEq(stream.accruedQuota(streamId), 300);
        GasStreamController.Stream memory s = stream.getStream(streamId);
        assertEq(s.spent, 200);

        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 300);
        assertEq(stream.accruedQuota(streamId), 0);
        s = stream.getStream(streamId);
        assertEq(s.spent, 500); // spent only increases
    }

    function test_spendFromStream_exactlyCapSucceeds() public {
        // Attack Arena #9 boundary: spend exactly the cap.
        vm.warp(block.timestamp + 100); // accrued == cap == 1000
        stream.checkpointStream(streamId);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 1000);
        assertEq(stream.accruedQuota(streamId), 0);
    }

    function test_spendFromStream_capPlusOneReverts() public {
        vm.warp(block.timestamp + 100); // accrued == cap == 1000
        stream.checkpointStream(streamId);
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.InsufficientAccruedQuota.selector, uint256(1000), uint256(1001)
            )
        );
        stream.spendFromStream(streamId, 1001);
    }

    function test_spendFromStream_revertsWhenNothingAccrued() public {
        vm.prank(address(paymaster));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.InsufficientAccruedQuota.selector, uint256(0), uint256(1)
            )
        );
        stream.spendFromStream(streamId, 1);
    }

    /// @notice Phase 8.5.9 (change 17): ONLY the stream policy's
    ///         paymaster can debit (with its switch set). An arbitrary
    ///         caller — and the registry itself — reverts
    ///         `CallerNotPolicyPaymaster`.
    function test_spendFromStream_onlyPolicyPaymaster() public {
        vm.warp(block.timestamp + 50);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, attacker, POLICY
            )
        );
        stream.spendFromStream(streamId, 10);
        vm.prank(address(registry));
        vm.expectRevert(
            abi.encodeWithSelector(
                GasStreamController.CallerNotPolicyPaymaster.selector, address(registry), POLICY
            )
        );
        stream.spendFromStream(streamId, 10);
    }

    function test_pauseStream_freezesAccrualAndBlocksSpend() public {
        vm.warp(block.timestamp + 50); // 500 accrued
        stream.checkpointStream(streamId);
        stream.pauseStream(streamId);
        vm.warp(block.timestamp + 50); // 50 s paused: must not accrue
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 500);

        vm.prank(address(paymaster));
        vm.expectRevert(GasStreamController.StreamIsPaused.selector);
        stream.spendFromStream(streamId, 10);

        stream.unpauseStream(streamId);
        vm.warp(block.timestamp + 10); // 10 s of live accrual after resume
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 600);
    }

    function test_pauseStream_doublePauseAndUnpauseReverts() public {
        vm.expectRevert(GasStreamController.StreamNotPaused.selector);
        stream.unpauseStream(streamId);

        stream.pauseStream(streamId);
        vm.expectRevert(GasStreamController.StreamAlreadyPaused.selector);
        stream.pauseStream(streamId);

        stream.unpauseStream(streamId);
        vm.expectRevert(GasStreamController.StreamNotPaused.selector);
        stream.unpauseStream(streamId);
    }

    function test_pauseBeforeStart_doesNotAccruePausedTime() public {
        bytes32 id2 = stream.createStream(
            POLICY, user2, RATE, CAP, block.timestamp + 100, block.timestamp + 1000
        );
        stream.pauseStream(id2); // paused before start
        vm.warp(block.timestamp + 200); // 100 s of the window elapsed while paused
        stream.unpauseStream(id2);
        // Only the 100 s after unpause... actually window is [start, start+900];
        // paused interval [pause, unpause] overlaps the window for 100 s.
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 0);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(id2);
        assertEq(stream.accruedQuota(id2), 1000); // capped: 100 s live * 10 = 1000
    }

    function test_cancelStream_forfeitsRemainder() public {
        vm.warp(block.timestamp + 50); // 500 accrued
        stream.checkpointStream(streamId);
        vm.prank(address(paymaster));
        stream.spendFromStream(streamId, 200); // spent 200, 300 left
        stream.cancelStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0); // forfeited

        vm.prank(address(paymaster));
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.spendFromStream(streamId, 1);
    }

    function test_cancelStream_isTerminal() public {
        stream.cancelStream(streamId);
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.pauseStream(streamId);
        vm.expectRevert(GasStreamController.StreamIsCancelled.selector);
        stream.cancelStream(streamId);
    }

    function test_unknownStreamReverts() public {
        bytes32 ghost = bytes32(uint256(0xDEAD));
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.getStream(ghost);
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.accruedQuota(ghost);
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.checkpointStream(ghost);
        vm.prank(address(paymaster));
        vm.expectRevert(GasStreamController.StreamNotFound.selector);
        stream.spendFromStream(ghost, 1);
    }

    /// @notice Phase 8.5.9 (change 17): the registry pointer is
    ///         constructor-fixed — `setRegistry` is deleted, so there
    ///         is no setter to test. This test proves the pointer is
    ///         the deploy-time registry and the registry is NOT
    ///         auto-authorised as a spender.
    function test_registryPointerIsConstructorFixed() public {
        assertEq(stream.registry(), address(registry), "pointer is the deploy-time registry");
        assertFalse(stream.authorizedSpenders(address(registry)), "registry not auto-authorized");
    }

    // --- Fuzz: Invariant IV ---

    function testFuzz_accrualNeverExceedsCap(uint256 rate, uint256 cap, uint256 elapsed) public {
        rate = bound(rate, 1, 1e12);
        cap = bound(cap, 1, 1e18);
        elapsed = bound(elapsed, 0, 365 days);
        uint256 start = block.timestamp;
        bytes32 id = stream.createStream(POLICY, user2, rate, cap, start, start + 365 days);
        vm.warp(start + elapsed);
        stream.checkpointStream(id);
        uint256 available = stream.accruedQuota(id);
        assertLe(available, cap, "Invariant IV violated: accrued > cap");
        // And accrued is exactly min(cap, rate * elapsed) while unspent.
        uint256 expected = rate * elapsed;
        if (expected > cap) expected = cap;
        assertEq(available, expected);
    }

    function testFuzz_spendNeverExceedsAvailable(uint256 rate, uint256 cap, uint256 warpS, uint256 amount)
        public
    {
        rate = bound(rate, 1, 1e9);
        cap = bound(cap, 1, 1e15);
        warpS = bound(warpS, 0, 30 days);
        bytes32 id =
            stream.createStream(POLICY, user2, rate, cap, block.timestamp, block.timestamp + 365 days);
        vm.warp(block.timestamp + warpS);
        stream.checkpointStream(id);
        uint256 available = stream.accruedQuota(id);
        amount = bound(amount, 0, 2 * cap + 1);
        vm.prank(address(paymaster));
        if (amount <= available) {
            stream.spendFromStream(id, amount);
            assertEq(stream.accruedQuota(id), available - amount);
        } else {
            vm.expectRevert(
                abi.encodeWithSelector(
                    GasStreamController.InsufficientAccruedQuota.selector, available, amount
                )
            );
            stream.spendFromStream(id, amount);
        }
    }

    /// @notice Phase 8.4: the overflow now surfaces at CHECKPOINT time
    ///         (execution phase), not at read time — `accruedQuota`
    ///         reads stored state only and can never overflow. The
    ///         property is unchanged: an overflowing accrual credits
    ///         NOTHING and the stored checkpoint is preserved.
    function testFuzz_accrualOverflowSaturates(uint256 rate, uint256 elapsed) public {
        // A-Z audit S1 (F2): rate * elapsed overflowing must SATURATE
        // at the cap (= min(cap, rate*elapsed), exact), never wrap
        // past the cap and never panic — the old checked multiply
        // bricked checkpointStream AND cancelStream.
        // rate >= 2**255 and elapsed >= 2 guarantees rate*elapsed >= 2**256.
        rate = bound(rate, 2 ** 255, type(uint256).max);
        elapsed = bound(elapsed, 2, 1000);
        bytes32 id = stream.createStream(
            POLICY, user2, rate, type(uint256).max, block.timestamp, block.timestamp + 365 days
        );
        vm.warp(block.timestamp + elapsed);
        stream.checkpointStream(id);
        assertEq(stream.accruedQuota(id), type(uint256).max, "overflow saturates at cap");
        stream.cancelStream(id);
        assertTrue(stream.isStreamCancelled(id), "cancel not bricked");
    }

    function testFuzz_pauseNeverAccrues(uint256 pauseAt, uint256 resumeAt, uint256 checkAt) public {
        pauseAt = bound(pauseAt, 0, 100);
        resumeAt = bound(resumeAt, pauseAt, 200);
        checkAt = bound(checkAt, resumeAt, 300);
        uint256 t0 = block.timestamp;
        bytes32 id = stream.createStream(
            POLICY, user2, RATE, 1_000_000, t0, t0 + 1000
        );
        vm.warp(t0 + pauseAt);
        stream.pauseStream(id);
        vm.warp(t0 + resumeAt);
        stream.unpauseStream(id);
        vm.warp(t0 + checkAt);
        stream.checkpointStream(id);
        // Live seconds = checkAt - (resumeAt - pauseAt); accrued = 10/s.
        uint256 liveSeconds = checkAt - (resumeAt - pauseAt);
        assertEq(stream.accruedQuota(id), RATE * liveSeconds);
    }
}
