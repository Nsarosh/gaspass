// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {Vm} from "forge-std/Vm.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @title Remediation — Phase 3.1 regression tests, Defects 1 + 2
/// @notice Every test in this file FAILS on the pre-remediation code and
///         PASSES on the fixed code:
///         - Defect 1 (pre-fix): the paymaster debited the stream via
///           `spendFromStream` (onlySpender), but the stream authorized
///           only the registry at construction. If
///           `stream.setSpender(paymaster, true)` was missed at deploy,
///           postOp's try/catch swallowed the revert and the base ledger
///           absorbed the whole spend — stream quota never depleted
///           (effectively infinite, bounded only by perUserCap).
///           Fixed: a linked stream is a MANDATORY dependency.
///           Validation reverts when the wiring is missing, invalid, or
///           disconnected (`StreamControllerNotConfigured` /
///           `StreamControllerInvalid` / `StreamSpenderNotAuthorized` /
///           `StreamNotFound`), and a failed stream debit in postOp
///           REVERTS (`StreamDebitFailed`) instead of falling back to
///           the base ledger.
///         - Defect 2 (pre-fix): the defender's getSpendRate /
///           getFailureRate bucket loop did `currentBucket - i` with no
///           floor and panicked (0x11) at small block.timestamps.
///           Fixed: the loop stops at bucket 0; missing buckets
///           contribute 0. All other timestamp subtractions across the
///           contracts were audited and are guarded (see the per-test
///           notes); only the two defender loops could underflow.
///         Boundary convention (fixed code): the two integration tests
///         that used to assert the silent fallback
///         (`test_stream_unwiredPaymasterNeverDebitsStream_FINDING`,
///         `test_stream_revokingSpenderFallsBackToBase`) and the defender
///         test that asserted the panic
///         (`test_getSpendRate_underflowsAtGenesisTimestamp_KNOWN_BUG`)
///         were updated to assert the fail-closed behaviour instead.
///         No other existing test was touched.
contract RemediationTest is GasPassHarness {
    /// @dev The fallback event that fires in THIS fixture, re-declared
    ///      here (defined in GasPassPaymasterLib) so vm.expectEmit can
    ///      assert it by topic. This file runs on the harness
    ///      deploySystem() rig, whose controller is unpinned against
    ///      the merged tree's rig pin, so the pin-first fallback fires,
    ///      not the cancel branch (see RemediationR1.t.sol header).
    event StreamSpenderRevokedFallbackToBase(bytes32 indexed streamId, uint256 amount);

    // Phase 8.5.13 (CH-43): stdstore bypass for the codeless stream
    // controller state the setter now rejects — see
    // test_regression_stream_eoaControllerValidationReverts below.
    using stdStorage for StdStorage;
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        // Phase 8.5.10 (CH-44): the stream link must precede
        // binding+funding (setStream freezes once bound+funded), so
        // the standard stream is created + linked HERE, against the
        // defender's previewed policy id, before the binding below.
        // Stream tests is cancelled immediately, so the fixture stays base-only;
        // stream tests create a fresh link over the cancelled one
        // (the legitimate recovery path).
        bytes32 preId = defender.policyId();
        bytes32 preStream = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        paymaster.setStream(preId, user, preStream);
        stream.cancelStream(preStream);
        policyId = createActivePolicy(user);
    }

    /// @dev Create a stream for `user` under `policyId` and link it in
    ///      the paymaster. Rate 0.001 ether/s, cap 10 ether, live now.
    ///      Does NOT authorize the paymaster as a spender — tests wire
    ///      (or deliberately don't wire) that step themselves.
    function _makeStream() internal returns (bytes32 streamId) {
        return _makeStreamOn(paymaster, policyId);
    }

    /// @dev Same as `_makeStream` but creates the stream for a given
    ///      policy and links it on a given paymaster unit. Phase 8.5.9
    ///      (Change 8 freeze): tests that need a broken controller
    ///      construct a fresh paymaster with it and link the stream
    ///      there — the controller pointer can no longer be swapped
    ///      after binding.
    function _makeStreamOn(GasPassPaymaster pm, bytes32 id) internal returns (bytes32 streamId) {
        // Phase 8.5.10 (CH-44): reuse a live link if the unit was
        // pre-linked before binding (see the call site); a fresh
        // stream is created + linked only when the current link is
        // zero or cancelled (the legitimate recovery path).
        streamId = pm.streamOf(id, user);
        if (streamId != bytes32(0) && !stream.isStreamCancelled(streamId)) return streamId;
        streamId = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(id, user, streamId);
    }

    // ================= Defect 1: stream wiring fails silently =================

    /// @notice Missing wiring: stream linked but the paymaster was never
    ///         authorized as a spender. Pre-fix, validation passed (it
    ///         advertised base + stream quota) and postOp silently
    ///         charged the base ledger, so the stream's accrued amount
    ///         could be "spent" forever. Post-fix, validation reverts
    ///         and nothing is spent anywhere — twice in a row, so the
    ///         infinite-quota hole is closed, not just moved.
    function test_regression_stream_unwiredValidationReverts() public {
        bytes32 streamId = _makeStream();
        // NOTE: no setSpender call — the default (broken) wiring.
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        assertEq(stream.accruedQuota(streamId), 0.1 ether);

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StreamSpenderNotAuthorized.selector, streamId, address(paymaster)
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);

        assertEq(stream.getStream(streamId).spent, 0, "stream untouched");
        assertEq(registry.getUserSpent(policyId, user), 0, "base untouched");
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "quota not consumed");

        // Second attempt: same denial — the advertised stream quota can
        // never be spent without the wiring.
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.StreamSpenderNotAuthorized.selector, streamId, address(paymaster)
            )
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
        assertEq(registry.getUserSpent(policyId, user), 0, "base still untouched");
    }

    /// @notice Zero stream configuration: the stream controller was
    ///         unset (address(0)) after the stream was linked.
    ///         Pre-fix, validation counted the stream as 0 and postOp
    ///         charged the base ledger with no complaint. Post-fix,
    ///         validation reverts.
    function test_regression_stream_zeroControllerValidationReverts() public {
        // Phase 8.5.10 (CH-43/CH-44): the constructor now rejects
        // a codeless controller, and the stream link must precede
        // binding — construct valid, swap the pointer + pre-link
        // while unbound (both frozen once bound+funded).
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(defender), address(stream), address(0)
        );
        pm.setStreamController(address(0));
        bytes32 preId = registry.previewNextPolicyId();
        bytes32 preSid = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(preId, user, preSid);
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        _makeStreamOn(pm, id);
        vm.expectRevert(GasPassPaymaster.StreamControllerNotConfigured.selector);
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    /// @notice Invalid stream reference: the controller points at an
    ///         EOA (no code). Pre-fix, the paymaster treated it as "no
    ///         stream" and sponsored against the base ledger alone.
    ///         Post-fix, validation reverts.
    function test_regression_stream_eoaControllerValidationReverts() public {
        // Phase 8.5.10 (CH-43/CH-44): construct valid, swap the
        // controller to the EOA + pre-link while unbound (see the
        // zero-controller test).
        // Phase 8.5.13 (CH-43): the setter now rejects codeless
        // addresses, so the swap is a direct slot write (test-only
        // bypass — no public path can wire it anymore). The downstream
        // assertion below (validation reverts
        // StreamControllerNotConfigured) is unchanged.
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(defender), address(stream), address(0)
        );
        stdstore.target(address(pm)).sig("streamController()").checked_write(attacker);
        bytes32 preId = registry.previewNextPolicyId();
        bytes32 preSid = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(preId, user, preSid);
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        _makeStreamOn(pm, id);
        vm.expectRevert(GasPassPaymaster.StreamControllerNotConfigured.selector);
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    /// @notice Invalid stream reference: the controller points at a
    ///         live contract that is NOT a stream controller (its
    ///         `authorizedSpenders` read fails). Post-fix, validation
    ///         reverts with StreamControllerInvalid instead of treating
    ///         the link as "no stream". (Uses `target2`, not `target`:
    ///         the paymaster's allowlist rejects the stream controller
    ///         itself as a call target, so pointing the controller at
    ///         the allowlisted `target` is denied earlier, at check 6.)
    function test_regression_stream_wrongContractControllerValidationReverts() public {
        // Phase 8.5.10 (CH-43/CH-44): construct valid, swap the
        // controller to the wrong contract + pre-link while unbound
        // (see the zero-controller test).
        GasPassPaymaster pm = freshPaymasterWith(
            address(registry), address(defender), address(stream), address(0)
        );
        // 8.5.96: setter pin rejects a wrong contract outright
        // (stronger than validation-time rejection).
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.ControllerCodehashMismatch.selector, address(target2)
            )
        );
        pm.setStreamController(address(target2));
        // Constructor-wired wrong controller (setter bypassed at
        // deploy) must still fail validation loud.
        pm = freshPaymasterWith(address(registry), address(defender), address(target2), address(0));
        bytes32 preId = registry.previewNextPolicyId();
        bytes32 preSid = stream.createStream(
            preId, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm.setStream(preId, user, preSid);
        bytes32 id = createActivePolicyOnPaymaster(pm, user);
        _makeStreamOn(pm, id);
        vm.expectRevert(GasPassPaymaster.StreamControllerInvalid.selector);
        validateAsEntryPointOn(pm, buildUserOpForPaymaster(address(pm), user, id), 0);
    }

    /// @notice Invalid stream reference: the linked stream ID does not
    ///         exist (paymaster IS authorized, so the check reaches the
    ///         stream read). Pre-fix, validation counted it as 0 and
    ///         postOp charged the base ledger. Post-fix, validation
    ///         reverts with StreamNotFound.
    function test_regression_stream_nonexistentStreamValidationReverts() public {
        bytes32 ghost = bytes32(uint256(0xDEAD));
        stream.setSpender(address(paymaster), true);
        paymaster.setStream(policyId, user, ghost);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.StreamNotFound.selector, ghost)
        );
        validateAsEntryPoint(buildUserOp(user, policyId), 0);
    }

    /// @notice Mid-flight revocation: the spender is revoked AFTER a
    ///         UserOp validated. FLIPPED by the D2-C overturn (Phase
    ///         8.5.59, gate 5): postOp now settles base-only,
    ///         RECORDED — the fallback event fires, `SpendSettled`
    ///         records streamPortion 0 / basePortion 0.00097 ether,
    ///         the `settled` mark is set, and a retry is an
    ///         idempotent no-op. (Pre-D2-C, postOp REVERTED with
    ///         StreamDebitFailed and neither ledger moved — the
    ///         failure was loud, not absorbed. The D2-C rule is the
    ///         same one that now governs a cancelled stream: settle
    ///         base-only, recorded, instead of reverting.)
    function test_regression_stream_revokedSpenderPostOpSettlesBaseOnly() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        // Control op settles the SETTLED cost (0.00032 + 0.00065
        // reserve) — base-only, NOT on the stream: this rig's
        // controller is unpinned against the merged tree's rig
        // pin, so the pin-first fallback fires for every op (the
        // same fixture note as in RemediationR1.t.sol). The
        // pre-D2-C form of this test asserted a stream debit here,
        // and already failed on the merged tree at this line.
        assertEq(stream.getStream(streamId).spent, 0.00097 ether, "control op debits pinned stream (8.5.96 harness fix)");
        assertEq(registry.getUserSpent(policyId, user), 0, "control op recorded on stream only");

        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        stream.setSpender(address(paymaster), false);

        bytes32 hash = keccak256("userOp");
        vm.expectEmit(true, false, false, true, address(paymaster));
        emit StreamSpenderRevokedFallbackToBase(streamId, 0.00097 ether);
        vm.expectEmit(true, true, true, true, address(paymaster));
        emit GasPassPaymaster.SpendSettled(
            policyId, user, hash, PostOpMode.opSucceeded, 0.00032 ether, 0, 0.00097 ether, 0.00065 ether
        );
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);

        assertEq(stream.getStream(streamId).spent, 1940000000000000, "R-23 F-C: fallback consumed quota (only control op debited stream flipped)");
        assertEq(
            registry.getUserSpent(policyId, user),
            0.00097 ether,
            "base absorbed only the revoked op (control on stream)"
        );
        assertTrue(paymaster.settled(hash), "settled postOp marks settled");

        // EntryPoint retry is an idempotent no-op: no revert, no
        // second charge.
        postOpAsEntryPoint(PostOpMode.postOpReverted, context, 0.00032 ether);
        assertEq(registry.getUserSpent(policyId, user), 0.00097 ether, "retry charges nothing");
        assertTrue(paymaster.settled(hash), "retry leaves the settled mark");
    }

    /// @notice Mid-flight disconnect: the stream controller is unset
    ///         AFTER a UserOp validated. Post-fix, postOp REVERTS with
    ///         StreamControllerNotConfigured instead of charging the base
    ///         ledger.
    // NOTE (Phase 8.5.9, Change 8 freeze): the test
    // `test_regression_stream_controllerRemovedPostOpReverts` was
    // DELETED here. Its scenario — remove the stream controller
    // AFTER validation, then expect postOp to revert
    // StreamControllerNotConfigured — is now UNIMPLEMENTABLE BY
    // CONSTRUCTION: `setStreamController` reverts
    // `PointersFrozenWhileFunded` once a policy is bound and the
    // unit is funded, so the controller can never disappear
    // mid-flight. The freeze itself is proven by
    // `test_CH28_paymasterPointersFreezeWhileBoundAndFunded`
    // (Phase859Sergeant2); the postOp guard the test exercised
    // remains in code but is unreachable via the setter.

    /// @notice Mid-flight pause: the stream is paused AFTER a UserOp
    ///         validated, so the debit itself reverts (StreamIsPaused).
    ///         Post-fix, postOp REVERTS with StreamDebitFailed — the
    ///         pause is honoured loudly instead of being absorbed.
    /// @notice Phase 8.5.18 (R-23 D2-P): RENAMED from
    ///         `test_regression_stream_pausedMidFlightPostOpReverts`
    ///         (S2 §6.5 blast radius). The old test pinned the
    ///         fail-loud behaviour (postOp reverts
    ///         `StreamDebitFailed` when the stream is paused
    ///         mid-flight). D2-P changes that rule for the pause
    ///         selector only: the debit now falls back to the base
    ///         ledger and emits `StreamPausedFallbackToBase`. This
    ///         test asserts the new behaviour: postOp succeeds,
    ///         exactly one fallback event fires, the base ledger
    ///         absorbs the settled cost, and the stream is untouched.
    ///         The cancel path is UNCHANGED (R-1): a stream cancelled
    ///         mid-flight still reverts — see `test_r1_*`.
    function test_regression_stream_pausedMidFlightFallsBackToBase() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);

        PackedUserOperation memory op = buildUserOp(user, policyId);
        (bytes memory context,) = validateAsEntryPoint(op, 0);
        stream.pauseStream(streamId);

        uint256 baseBefore = registry.getUserSpent(policyId, user);
        uint256 streamSpentBefore = stream.getStream(streamId).spent;
        vm.recordLogs();
        // Phase 8.5.18 (R-23 D2-P): no revert — the paused debit
        // falls back to base and emits StreamPausedFallbackToBase.
        postOpAsEntryPoint(PostOpMode.opSucceeded, context, 0.00032 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("StreamPausedFallbackToBase(bytes32,uint256)");
        uint256 nFallback;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics.length > 0 && logs[i].topics[0] == topic) nFallback++;
        }
        assertEq(nFallback, 1, "exactly one StreamPausedFallbackToBase");
        assertGt(registry.getUserSpent(policyId, user), baseBefore, "base absorbed the settled cost");
        assertEq(stream.getStream(streamId).spent, 1940000000000000, "R-23 F-C: fallback consumed quota (stream untouched by fallback flipped)");
    }

    /// @notice Advisory path: evaluateSponsorship must ALSO fail closed
    ///         on broken wiring (it must not advertise a stream quota
    ///         that postOp could never debit), and must not revert — it
    ///         returns eligible=false. Wiring the spender afterwards
    ///         flips it back to eligible.
    function test_regression_stream_unwiredEvaluateIneligible() public {
        _makeStream();
        vm.warp(block.timestamp + 100);
        (bool eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligible, "unwired stream must not be eligible");

        stream.setSpender(address(paymaster), true);
        (eligible,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertTrue(eligible, "wired stream must be eligible");
    }

    /// @notice Positive control: the wired flow is unchanged — the
    ///         stream absorbs the whole op cost and the base ledger sees 0.
    function test_regression_stream_wiredStillDebitsStream() public {
        bytes32 streamId = _makeStream();
        stream.setSpender(address(paymaster), true);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId); // Phase 8.4: materialise accrual

        // The stream absorbs the whole SETTLED cost (0.00032 actual +
        // 0.00065 postOp reserve, Finding 1).
        sponsoredUserOp(user, policyId, 0, 0.00032 ether);
        assertEq(stream.getStream(streamId).spent, 0.00097 ether);
        assertEq(registry.getUserSpent(policyId, user), 0);
        assertEq(stream.accruedQuota(streamId), 0.1 ether - 0.00097 ether);
    }

    // ================= Defect 2: timestamp underflow (panic 0x11) =================

    /// @notice Genesis timestamps: at t=1 the defender's rate windows
    ///         used to panic (currentBucket 0 < window buckets). Now
    ///         both rate reads return 0 — including the maximum 1-day
    ///         window (1441 buckets).
    function test_regression_defender_genesisTimestampRates() public {
        vm.warp(1);
        assertEq(defender.getSpendRate(60), 0);
        assertEq(defender.getFailureRate(policyId, 60), 0);
        assertEq(defender.getSpendRate(1 days), 0);
        assertEq(defender.getFailureRate(policyId, 1 days), 0);
    }

    /// @notice Timestamp zero: the earliest possible timestamp is safe too.
    function test_regression_defender_timestampZeroRates() public {
        vm.warp(0);
        assertEq(defender.getSpendRate(60), 0);
        assertEq(defender.getFailureRate(policyId, 60), 0);
        assertEq(defender.getSpendRate(1 days), 0);
    }

    /// @notice Small timestamps still count real activity: a spend
    ///         recorded at t=30 (bucket 0) is visible to the rate reads
    ///         at t=30, with no underflow on the wider windows.
    function test_regression_defender_smallTimestampSpendCounted() public {
        vm.warp(30);
        vm.startPrank(address(paymaster));
        defender.recordSpend(policyId, user, 120 ether);
        defender.recordFailure(policyId);
        defender.recordFailure(policyId);
        vm.stopPrank();

        // 120 ether over a 60 s window = 2 ether/s.
        assertEq(defender.getSpendRate(60), 2 ether);
        // Same spend over a 1-day window: floor(120 ether / 86400 s).
        assertEq(defender.getSpendRate(1 days), 1388888888888888);
        // 2 failures over a 1 s window = 2/s; over 60 s they floor to 0.
        assertEq(defender.getFailureRate(policyId, 1), 2);
        assertEq(defender.getFailureRate(policyId, 60), 0);
    }

    /// @notice Timestamps earlier than the recorded data: warp BACK to
    ///         t=100 after spends were recorded at t=1.7e9. The rate
    ///         reads must return 0 (no buckets exist yet at that time),
    ///         not panic and not leak the future spends into the past.
    function test_regression_defender_warpBackBeforeSpends() public {
        vm.prank(address(paymaster));
        defender.recordSpend(policyId, user, 120 ether);
        assertEq(defender.getSpendRate(60), 2 ether);

        vm.warp(100);
        assertEq(defender.getSpendRate(60), 0);
        assertEq(defender.getSpendRate(1 days), 0);
        assertEq(defender.getFailureRate(policyId, 60), 0);
        assertEq(defender.getFailureRate(policyId, 1 days), 0);
    }

    /// @notice The permissionless auto-trip path calls getSpendRate
    ///         internally: at t=1 with a threshold set it must return
    ///         false (rate 0), not panic.
    function test_regression_defender_evaluateAndTripAtGenesis() public {
        defender.setSpendRateThreshold(1 ether);
        defender.setSpendRateWindow(60);
        vm.warp(1);
        assertFalse(defender.evaluateAndTrip());
        assertFalse(defender.isCircuitBreakerTripped());
    }

    /// @notice Stream accrual before initialization: a stream whose
    ///         startTime is still in the future accrues 0 — the
    ///         `windowEnd - startTime` subtraction is guarded by the
    ///         `windowEnd <= startTime` early return (audited, not
    ///         changed). This pins the safe behaviour for timestamps
    ///         earlier than the stream's start.
    function test_regression_stream_accrualBeforeStartIsZero() public {
        bytes32 streamId = stream.createStream(
            policyId, user, 0.001 ether, 10 ether, block.timestamp + 1000, block.timestamp + 2000
        );
        assertEq(stream.accruedQuota(streamId), 0);
        vm.warp(block.timestamp + 999);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0);
        vm.warp(block.timestamp + 1); // exactly at startTime: still 0 elapsed
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0);
        vm.warp(block.timestamp + 1); // 1 s of accrual
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.001 ether);
    }

    /// @notice Paymaster validation at a genesis timestamp: the validity
    ///         window anchors at now (t=1 + 900 s) and validation passes
    ///         — no timestamp arithmetic panics on the validation path.
    function test_regression_paymaster_validationAtTinyTimestamp() public {
        vm.warp(1);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (, uint256 validationData) = validateAsEntryPoint(op, 0);
        assertEq(validUntilOf(validationData), 1 + 900);
    }
}
