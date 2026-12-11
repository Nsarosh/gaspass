// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";
import {Phase8518R23PauseFixTest} from "./Phase8518R23PauseFix.t.sol";

/// @title Phase 8.5.31 — Sergeant 2 (R-23 re-audit): fresh adversarial probes
/// @notice Independent probes written from scratch by S2 for this phase.
///         They target cases the existing D2-C / D2-R / S3 batteries do
///         NOT cover:
///           P1  revoke+cancel, victim execution REVERTS (opReverted
///               postOp) — S3A1 covers opSucceeded only.
///           P2  pause+revoke+cancel triple, victim execution REVERTS
///               — S3A2 covers opSucceeded only.
///           P3  revoke only, victim execution REVERTS — S3G6 covers
///               direct pranked postOp opReverted; no bundle-level
///               opReverted revoke test exists.
///           P4  revoke + ZERO accrued quota — T8 row: no spend call,
///               no fallback event, still recorded. No existing test
///               combines revoke with a zero-accrued stream.
///           P5  DIRECT settle() on a cancelled-stream reservation —
///               the exact surface the D2-C removal of the R-1
///               defence-in-depth in SponsorshipReservation.settle
///               exposes: pranked paymaster settles (hold released
///               symmetrically, status Settled); a non-paymaster
///               caller still reverts CallerNotPaymaster, proving the
///               remaining gate — not the removed check — is what
///               guards settle; a second settle reverts.
///         Expected on the combined D2 tree: ALL 5 PASS. A failure of
///         P1/P2/P3 would mean a fallback branch is mode-dependent
///         (opSucceeded-only) — a NEW finding. A failure of P5 would
///         mean the settle-removal is unsafe — a NEW finding.
///         This contract inherits the parent's 21 tests, so forge
///         runs those a second time under this name; the full-suite
///         run in this phase was done WITHOUT this file so the
///         900/32/2 comparison stays clean.
contract Phase8531S2ReauditTest is Phase8518R23PauseFixTest {
    /// @dev Victim op whose EXECUTION reverts: the account's execute()
    ///      calls the target's ALLOWLISTED `foo()` (so paymaster
    ///      validation, which checks target+selector only, passes)
    ///      with 1 wei of value — but `foo()` is non-payable, so the
    ///      inner call reverts, `execute()` requires success and
    ///      reverts, and the UserOperation reports success=false with
    ///      postOp running in opReverted mode. (A bogus selector
    ///      does NOT work here: validation reverts
    ///      `SelectorNotAllowed` and the whole bundle reverts with
    ///      FailedOp/AA33 before execution — that was the first,
    ///      wrong construction of this probe.)
    function _buildRevertingVictimOp(address sender, bytes32 pid, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory inner = abi.encodeWithSelector(MockTarget.foo.selector);
        bytes memory callData = abi.encodeWithSelector(bytes4(0xb61d27f6), address(target), uint256(1), inner);
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), abi.encode(pid, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _revokeTriggerOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory call = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), false)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    /// @dev opReverted-mode settlement assertions: the victim's
    ///      execution reverted (success=false) but postOp MUST still
    ///      record the charge (1 SpendSettled, 0 PostOpRevertReason,
    ///      settledSpent moves, SHORT in band, deposit falls by
    ///      exactly the charge).
    function _assertSettledOpReverted(
        Vm.Log[] memory logs,
        uint256 depBefore,
        uint256 spentBefore,
        uint256 beneficiaryBefore,
        int256 shortBefore,
        uint256 vi,
        uint256 nOps
    ) internal view returns (uint256 victimCharge) {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, nOps, "one UserOperationEvent per op");
        assertFalse(successes[vi], "victim execution must report success=false (it reverted)");
        assertGt(costs[vi], 0, "victim op must be charged");
        victimCharge = costs[vi];
        assertEq(_deposit(), depBefore - victimCharge, "deposit delta must equal victim actualGasCost");
        assertEq(nSpend, 1, "exactly one SpendSettled: the charge IS recorded");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason: postOp must not revert");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent must move on a settled postOp");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs must stay inside [-delta, delta]");
        uint256 beneficiaryDelta = beneficiary.balance - beneficiaryBefore;
        assertEq(beneficiaryDelta, _sumCosts(costs), "beneficiary receives all ops charges");
    }

    // ================= P1: revoke+cancel, opReverted victim =================

    function test_S2P1_revokePlusCancel_opRevertedVictim_settlesViaCancelFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _cancelTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _buildRevertingVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei
        );

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettledOpReverted(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 2, 3);
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one cancel event (cancel branch dominates)");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "revoke branch never reached");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback");
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertEq(stream2.getStream(streamId2).spent, 919111000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        emit log_named_uint("S2P1 revoke+cancel opReverted settled charge (wei)", charge);
    }

    // ================= P2: triple trigger, opReverted victim =================

    function test_S2P2_tripleTrigger_opRevertedVictim_settlesViaCancelFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](4);
        ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
        ops[1] = _revokeTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _cancelTriggerOp(nonce0 + 2, 1 gwei);
        ops[3] = _buildRevertingVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 3, 1 gwei
        );

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettledOpReverted(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 3, 4);
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one cancel event");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "zero revoke events");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "zero pause events");
        assertTrue(stream2.getStream(streamId2).paused, "stream stays paused");
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertEq(stream2.getStream(streamId2).spent, 919113000000000, "R-23 F-C: fallback consumed quota (stream never debited flipped)");
        emit log_named_uint("S2P2 triple-trigger opReverted settled charge (wei)", charge);
    }

    // ================= P3: revoke only, opReverted victim =================

    function test_S2P3_revokeOnly_opRevertedVictim_settlesViaRevokeFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _buildRevertingVictimOp(
            address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettledOpReverted(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one revoke fallback event");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 0, "no cancel event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause event");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertFalse(stream2.isStreamCancelled(streamId2), "stream NOT cancelled: revoke alone");
        assertEq(stream2.getStream(streamId2).spent, 919105000000000, "R-23 F-C: fallback consumed quota (revoked stream never debited flipped)");
        emit log_named_uint("S2P3 revoke-only opReverted settled charge (wei)", charge);
    }

    // ================= P4: revoke + zero accrued quota =================

    function test_S2P4_revoke_zeroAccruedVictim_settlesSilentlyRecorded() public {
        // Cancel the checkpointed link so setStream may rebind
        // (frozen pointers allow rebinding only off a cancelled
        // link), then bind a fresh stream that was NEVER
        // checkpointed: accruedQuota == 0, spender authorized.
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        vm.prank(address(ownerAccount));
        bytes32 sid0 = stream2.createStream(
            policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        assertEq(stream2.accruedQuota(sid0), 0, "fresh uncheckpointed stream has zero accrued quota");
        paymaster.setStream(policyId, address(ownerAccount), sid0);

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // Victim succeeds; charge recorded; NO fallback event of
        // any kind (streamPortion == 0 -> spendFromStream never
        // called -> the revoke is unobservable). This is the T8
        // row: silent but recorded, exactly like S3M4's
        // cancelled-read-lie case.
        uint256 charge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke event: spend never attempted at zero accrued");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 0, "no cancel event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause event");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertEq(stream2.getStream(sid0).spent, 0, "zero-accrued stream never debited");
        emit log_named_uint("S2P4 revoke zero-accrued settled charge (wei)", charge);
    }

    // ================= P6: pause bundle settled charge (measured) =================

    /// @notice S2P6 — MEASUREMENT ONLY: the existing V2 pause test
    ///         does not log the victim charge, so this probe replays
    ///         the same bundle [pause-trigger, victim] and emits it,
    ///         giving the (b) pause scenario an exact gas/op number
    ///         on this tree for the §2 comparison table.
    function test_S2P6_pauseInBundle_settledChargeMeasured() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
        ops[1] =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 1, "exactly one pause fallback event");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 0, "no cancel event");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke event");
        assertTrue(stream2.getStream(streamId2).paused, "stream paused");
        emit log_named_uint("S2P6 pause victim settled charge (wei)", charge);
    }

    // ================= P5: direct settle() on a cancelled stream =================

    function test_S2P5_directSettle_cancelledStreamReservation_settlesAndGateHolds() public {
        ResUnit memory u = _freshReservationUnit();
        bytes32 hash = _userOpHash(
            _buildVictimOpFor(address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), 0, 1 gwei)
        );
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the op");
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0.002 ether, "quota committed");

        // Cancel the stream AFTER reserving (reserve-against-
        // cancelled still reverts, S3A9b — that gate is untouched).
        vm.prank(address(ownerAccount));
        u.sc.cancelStream(u.sid);
        assertTrue(u.sc.isStreamCancelled(u.sid), "stream cancelled");

        // (a) A NON-paymaster caller still cannot settle: the
        // CallerNotPaymaster gate — not the removed check — is
        // what guards settle.
        vm.prank(mallory);
        vm.expectRevert();
        u.res.settle(hash, 0.001 ether);

        // (b) The paymaster caller CAN now settle a cancelled-
        // stream reservation (the D2-C removal): hold released
        // symmetrically, status Settled, no quota created.
        vm.prank(address(u.pm));
        u.res.settle(hash, 0.001 ether);
        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation must be Settled after paymaster settle"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "hold released exactly once");
        assertEq(u.res.getReservation(hash).settledAmount, 0.001 ether, "settled amount recorded");
        assertEq(u.res.getReservation(hash).releasedAmount, 0.001 ether, "unused hold returned to the user");

        // (c) A second settle reverts (status gate): no double
        // release of the same hold.
        vm.prank(address(u.pm));
        vm.expectRevert();
        u.res.settle(hash, 0.001 ether);
    }
}
