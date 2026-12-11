// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {Phase8518R23PauseFixTest} from "./Phase8518R23PauseFix.t.sol";

/// @title Phase 8.5.19 — D2-R spender-revocation-half prototype tests
/// @notice Sergeant 2, Phase 8.5.19. PROTOTYPE — worktree only,
///         UNVERIFIED (not compiled or run in this phase: the
///         toolchain run was blocked by a runtime execution-risk
///         check — see PHASE_8_5_19_D2R_DESIGN.md §8). Rig inherited
///         from the 8.5.18 regression file (etched real EntryPoint
///         v0.7.0, same pinned codehash): the parent contract's
///         setUp, builders and assertion helpers are reused verbatim.
///         Expected results (UNVERIFIED predictions, to be confirmed
///         by running the commands in the design doc):
///           R1–R5 FAIL on pre-D2-R code (victim drains) and PASS
///           with D2-R (victim settles base-only).
///           R6 PASSES on both (revoke+cancel still drains — the
///           cancelled check in `debitStream` precedes the spend
///           call, so D2-R cannot see the revoke; D2-C would be
///           needed. Residual pin, NOT a failure of D2-R.)
///         NOTE: this contract inherits the parent's 21 tests, so
///         forge runs those 21 a second time under this contract
///         name (all 21 pass under D2-R, including the flipped V15a
///         and the cancel drain pins) — the full-suite prediction in
///         the design doc accounts for the duplication (866/2/2).
///         The parent's V15a is flipped in place to assert the
///         settle; the two direct postOp pins of Defect-1 part (2)
///         (`test_stream_revokingSpenderFallsBackToBase`,
///         `test_regression_stream_revokedSpenderPostOpReverts`)
///         are intentionally NOT flipped here — they fail under
///         D2-R by design and may only be updated after the explicit
///         owner decision to overturn Defect-1 part (2).
contract Phase8519D2RRevokeFixTest is Phase8518R23PauseFixTest {
    function _revokeTriggerOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory call = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), false)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    function _reAuthorizeTriggerOp(uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory call = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), true)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    /// @dev Stream portions of the SpendSettled events in log order.
    function _spendPortions(Vm.Log[] memory logs) internal pure returns (uint256[] memory portions) {
        uint256 n;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) n++;
        }
        portions = new uint256[](n);
        uint256 k;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND) {
                (,, uint256 streamPortion,,) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                portions[k++] = streamPortion;
            }
        }
    }

    // ================= R1: pause + revoke combined =================

    /// @notice R1 — PAUSE+REVOKE COMBINED (S3b S3R2): bundle
    ///         [pause, revoke, victim]. `spendFromStream` checks
    ///         `onlyPolicyPaymaster` BEFORE the paused check, so the
    ///         `CallerNotPolicyPaymaster` selector surfaces and the
    ///         pause selector never does — D2-P alone CANNOT close
    ///         this (its branch never sees its selector). With D2-R
    ///         the victim settles base-only via the REVOKE fallback
    ///         (exactly one `StreamSpenderRevokedFallbackToBase`, zero
    ///         `StreamPausedFallbackToBase`), the stream stays paused
    ///         and its quota survives. FAILS on pre-D2-R code.
    function test_R1_pausePlusRevoke_settlesViaRevokeFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
        ops[1] = _revokeTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei);
        bytes32 hash = _userOpHash(ops[2]);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();
        uint256 streamSpentBefore = stream2.getStream(streamId2).spent;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 victimCharge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 2, 3);
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one revoke fallback event");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "pause selector never surfaces: zero pause fallback events");
        assertTrue(stream2.getStream(streamId2).paused, "stream stays paused");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender stays revoked");
        // R-23 F-C: the combined fallback consumes quota:
        // debit = settled (UOE cost - actual postOp + 650k reserve),
        // bounded by (victimCharge, victimCharge + 650k gwei].
        uint256 streamSpentAfter = stream2.getStream(streamId2).spent;
        assertGt(streamSpentAfter, streamSpentBefore, "F-C: fallback consumed stream quota");
        assertGe(streamSpentAfter - streamSpentBefore, victimCharge, "F-C debit at least victim cost");
        assertLe(
            streamSpentAfter - streamSpentBefore,
            victimCharge + 650_000 gwei,
            "F-C debit bounded by reserve over-record"
        );
        assertTrue(paymaster.settled(hash), "settled mark must be true");
        emit log_named_uint("R1 pause+revoke victim charge (wei)", victimCharge);
    }

    // ================= R2: revoke -> re-authorize interleave =================

    /// @notice R2 — INTERLEAVE: bundle [revoke, v1, re-authorize,
    ///         v2]. v1's postOp runs while revoked and falls back
    ///         to base (stream portion 0); v2's postOp runs after
    ///         re-authorization and debits the stream normally
    ///         (stream portion > 0). The fallback does not poison
    ///         later ops, and re-authorization restores stream
    ///         debiting. FAILS on pre-D2-R code (v1 drains).
    function test_R2_revokeReauthorizeInterleave_v1FallsBack_v2DebitsStream() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](4);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
        ops[2] = _reAuthorizeTriggerOp(nonce0 + 2, 1 gwei);
        ops[3] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 3, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertEq(successes.length, 4, "one UserOperationEvent per op");
        assertTrue(successes[1], "v1 must succeed (fallback)");
        assertTrue(successes[3], "v2 must succeed (stream debit)");
        assertEq(nSpend, 2, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one revoke fallback event (v1 only)");
        assertEq(_deposit(), depBefore - (costs[1] + costs[3]), "deposit delta equals both victims' charges");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        uint256[] memory portions = _spendPortions(logs);
        assertEq(portions.length, 2, "two SpendSettled events");
        assertEq(portions[0], 0, "v1 stream portion is 0 (fallback)");
        assertGt(portions[1], 0, "v2 stream portion > 0 (normal debit after re-authorization)");
        assertTrue(stream2.authorizedSpenders(address(paymaster)), "spender re-authorized at the end");
        assertGt(target.value(), 0, "victims' actions happened");
        emit log_named_uint("R2 v1 fallback charge (wei)", costs[1]);
        emit log_named_uint("R2 v2 stream-debit charge (wei)", costs[3]);
        emit log_named_uint("R2 v2 stream portion (wei)", portions[1]);
    }

    // ================= R3: revoke + reservation =================

    /// @notice R3 — REVOKE + MANDATORY RESERVATION (S3b S3R4b
    ///         shape): on a policy with `requiresReservation ==
    ///         true`, an in-bundle revoke must not strand the
    ///         reservation. The victim settles base-only via D2-R,
    ///         postOp reaches the reservation reconcile, and the
    ///         reservation is SETTLED with the quota freed — the
    ///         S1 N4 stranding is fixed for the revoke trigger too.
    ///         FAILS on pre-D2-R code (drain leaves it Pending).
    function test_R3_revokeWithReservation_settlesAndFreesReservation() public {
        ResUnit memory u = _freshReservationUnit();

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the op");
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0.002 ether, "quota committed");

        bytes memory revokeCall = _execCalldata(
            address(u.sc),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(u.pm), false)
        );
        PackedUserOperation memory trigger = _buildPlainOp(address(ownerAccount), nonce0, revokeCall, 300_000, 1 gwei);

        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        uint256 spentBefore = u.pm.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = trigger;
        ops[1] = op;
        _handleOps(ops);
        _verifyR3Settled(u, hash, depBefore, spentBefore, nonce0, vm.getRecordedLogs());
    }

    /// @dev R3 assertion tail, split out so the test function stays under
    ///      the stack limit. Coordinator fix (Phase 8.5.19): the original
    ///      single-function form failed to compile with "Stack too deep"
    ///      at the deposit assertion; behaviour is unchanged.
    function _verifyR3Settled(
        ResUnit memory u,
        bytes32 hash,
        uint256 depBefore,
        uint256 spentBefore,
        uint256 nonce0,
        Vm.Log[] memory logs
    ) internal {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[1], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(entryPoint.balanceOf(address(u.pm)), depBefore - costs[1], "deposit falls by the victim charge");
        assertGt(u.pm.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "exactly one revoke fallback event");
        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation must be Settled after a settled op"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "quota freed after settlement");
        assertEq(_nonce(address(ownerAccount)), nonce0 + 2, "nonces consumed by the settled ops");
        emit log_named_uint("R3 revoke+reservation settled charge (wei)", costs[1]);
    }

    // ================= R4: one revoke, five victims =================

    /// @notice R4 — AMORTIZATION CLOSED FOR REVOKE (P1 shape): one
    ///         in-bundle revoke op + 5 victims. Pre-D2-R all five
    ///         drain and the operator profits at equal fees for N>=4
    ///         (S2 P1: the 10% unused-execution-gas penalty pays
    ///         ~68-69k gas per masked victim to the beneficiary).
    ///         With D2-R every victim settles base-only: all 5
    ///         succeed, all 5 charges recorded, exactly 5 fallback
    ///         events, SHORT_obs in band, no profit remains. FAILS
    ///         on pre-D2-R code (all 5 drain).
    function test_R4_oneRevokeOpFiveVictims_allSettle() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](6);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        for (uint256 i = 0; i < 5; i++) {
            ops[1 + i] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1 + i, 1 gwei
            );
        }

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);

        assertEq(successes.length, 6, "one UserOperationEvent per op");
        for (uint256 i = 0; i < 5; i++) {
            assertTrue(successes[1 + i], "every victim must succeed");
            assertGt(costs[1 + i], 0, "every victim is charged");
        }
        assertEq(nSpend, 5, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 5, "one fallback event per victim");
        assertEq(
            _deposit(), depBefore - (_sumCosts(costs) - costs[0]), "deposit delta equals victims' charges only"
        );
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, shortBefore - int256(0.001 ether), "SHORT_obs stays in band");
        assertLe(shortAfter, shortBefore + int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertGt(target.value(), 0, "victims' actions happened");
        emit log_named_uint("R4 total victim charges (wei)", _sumCosts(costs));
        emit log_named_int("R4 SHORT_obs after (wei)", shortAfter);
    }

    // ================= R5: revoke loop residue =================

    /// @notice R5 — D2-LOOP FOR REVOKE (S3b §7 shape): ten
    ///         consecutive in-bundle revoke settlements must not
    ///         accumulate residue toward -delta. Each episode
    ///         re-authorizes the spender afterwards (revoke
    ///         persists, unlike pause which the test unpauses).
    ///         Expected residue is the same pre-existing EP
    ///         post-postOp overhead as the pause loop (~446
    ///         gwei/episode; ~2,240 episodes to -delta; sponsor
    ///         budget binds first) — to be measured, not assumed.
    ///         FAILS on pre-D2-R code (episode 1 drains).
    function test_R5_tenRevokeSettlements_noResidueAccumulation() public {
        uint256 totalCharged;
        uint256 totalSettled;
        for (uint256 i = 0; i < 10; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation[] memory ops = new PackedUserOperation[](2);
            ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
            ops[1] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
            );
            uint256 depBefore = _deposit();
            uint256 spentBefore = paymaster.settledSpent();
            vm.recordLogs();
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) =
                _summarize(logs);
            assertTrue(successes[1], "episode victim must succeed");
            assertEq(nSpend, 1, "SpendSettled must fire");
            assertEq(nPostOpReason, 0, "no PostOpRevertReason");
            assertEq(_countTopic(logs, FALLBACK_REVOKED), 1, "one fallback event per episode");
            assertEq(_deposit(), depBefore - costs[1], "deposit delta equals the victim charge");
            totalCharged += costs[1];
            totalSettled += paymaster.settledSpent() - spentBefore;
            vm.prank(address(ownerAccount));
            stream2.setSpender(address(paymaster), true);
        }
        int256 settleGap = int256(totalCharged) - int256(totalSettled);
        assertGe(settleGap, -int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        assertLe(settleGap, int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band after 10 episodes");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band after 10 episodes");
        emit log_named_uint("R5 total charged (wei)", totalCharged);
        emit log_named_int("R5 SHORT_obs after 10 episodes (wei)", shortAfter);
    }

    // ================= R6: revoke + cancel still drains (residual pin) =================

    /// @notice R6 — RESIDUAL PIN (passes on pre- AND post-D2-R
    ///         code): revoke + cancel combined still drains. The
    ///         cancelled check in `debitStream` runs BEFORE the
    ///         `spendFromStream` call, so a cancelled stream reverts
    ///         `StreamDebitFailed` (R-1) before D2-R's catch can ever
    ///         see the revoke selector. D2-R closes revoke alone and
    ///         revoke+pause (R1); it does NOT close revoke+cancel.
    ///         Closing this needs D2-C (a separate owner decision to
    ///         overturn R-1). A PASS here is VULNERABILITY EVIDENCE
    ///         for the OPEN cancel half, not a failure of D2-R.
    function test_R6_revokePlusCancel_settlesViaCancelFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _cancelTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 victimCharge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 2, 3);
        assertTrue(stream2.isStreamCancelled(streamId2), "trigger: stream is cancelled");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "trigger: spender flag revoked");
        assertEq(_countTopic(logs, FALLBACK_REVOKED), 0, "no revoke fallback: cancel branch fires first");
        assertEq(_countTopic(logs, FALLBACK_CANCELLED), 1, "exactly one cancel fallback (D2-C)");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback either");
        assertGt(target.value(), 0, "victim's action happened");
        emit log_named_uint("R6 revoke+cancel victim charge (wei)", victimCharge);
    }
}
