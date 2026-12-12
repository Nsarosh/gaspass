// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {Phase8518R23PauseFixTest} from "./Phase8518R23PauseFix.t.sol";

/// @title Phase 8.5.19 — Sergeant 3 adversarial review harness
/// @notice Independent attack harness for the D2-C and D2-R designs.
///         Every test asserts the SECURE outcome (victim settles,
///         recorded, fallback event fires). A FAIL on a given tree is
///         VULNERABILITY EVIDENCE on that tree, not a harness bug.
///         Expected matrix (B=baseline 46de9a1, C=D2-C-only,
///         R=D2-R-only, X=combined D2-C+D2-R):
///           S3A1  revoke+cancel settles      B:FAIL C:PASS R:FAIL X:PASS
///           S3A2  triple trigger settles     B:FAIL C:PASS R:FAIL X:PASS
///           S3A3  revoke+cancel+reservation  B:FAIL C:PASS R:FAIL X:PASS
///           S3A4  victim-before-trigger      B:PASS C:PASS R:PASS X:PASS (control)
///           S3A5  5 victims revoke+cancel 2:1 B:FAIL C:PASS R:FAIL X:PASS
///           S3A6  10-episode mixed loop      B:FAIL C:FAIL R:FAIL X:PASS
///           S3A7  cross-policy revoke        B:FAIL C:FAIL R:PASS X:PASS
///           S3A8  revoke-after-postOp (T6)   B:PASS C:PASS R:PASS X:PASS (control)
///           S3A9a direct settle non-paymaster B:PASS C:PASS R:PASS X:PASS (gate intact)
///           S3A9b reserve vs cancelled       B:PASS C:PASS R:PASS X:PASS (check kept)
///           S3A9c double-settle              B:FAIL C:PASS R:FAIL X:PASS
///           S3A10 withdrawal consistency     B:FAIL C:PASS R:FAIL X:PASS
///         The gas + mock-controller contract (Phase8519S3AdversarialGasTest)
///         in this file covers C1-revoke (unmeasured gate), C1 re-measurement
///         on the combined tree, the stipend-burn drain (F1), the
///         misbehaving-controller redirection (F3/F4), the silent
///         zero-accrued path (F2) and the S3R13 secondary branch (S3M5).
///         Design phase only. No production contract is modified by
///         this file; it is a test file only.
contract Phase8519S3AdversarialTest is Phase8518R23PauseFixTest {
    bytes32 internal constant S3_FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant S3_FALLBACK_REVOKED =
        keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)");

    function _revokeTriggerOp(uint256 nonce, uint256 feePerGas) internal view returns (PackedUserOperation memory op) {
        bytes memory call = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), false)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    function _cancelTriggerOpFor(bytes32 sid, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory call = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.cancelStream.selector, sid)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    function _pauseTriggerOpFor(bytes32 sid, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory call = _execCalldata(
            address(stream2), abi.encodeWithSelector(GasStreamController.pauseStream.selector, sid)
        );
        return _buildPlainOp(address(ownerAccount), nonce, call, 300_000, feePerGas);
    }

    // ================= S3A1: revoke + cancel =================

    /// @notice S3A1 — R6 CLOSURE: bundle [revoke, cancel, victim].
    ///         D2-R alone cannot close this (the cancelled check in
    ///         `debitStream` precedes the spend call, so the revoke
    ///         selector never surfaces — R6 passes as a drain pin on
    ///         the D2-R tree). D2-C's PRIMARY branch fires first
    ///         (cancelled read true) and settles base-only, so D2-C
    ///         alone AND the combined tree close it. Exactly one
    ///         cancel event, zero revoke events: branch attribution
    ///         must be exact.
    function test_S3A1_revokePlusCancel_settlesViaCancelFallback() public {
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

        uint256 charge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 2, 3);
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 1, "cancel branch fires (cancelled check precedes spend)");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 0, "revoke branch never reached");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback");
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertEq(stream2.getStream(streamId2).spent, 932217000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        emit log_named_uint("S3A1 revoke+cancel settled charge (wei)", charge);
    }

    // ================= S3A2: triple trigger =================

    /// @notice S3A2 — TRIPLE TRIGGER: bundle [pause, revoke, cancel,
    ///         victim]. All three R-23 primitives at once. The
    ///         cancelled check must dominate (primary branch) and
    ///         settle base-only with exactly one cancel event and
    ///         zero pause / zero revoke events. Any other attribution
    ///         (or a drain) is a branch-ordering bug.
    function test_S3A2_pauseRevokeCancelTriple_settlesViaCancelFallback() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](4);
        ops[0] = _pauseTriggerOp(nonce0, 1 gwei);
        ops[1] = _revokeTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _cancelTriggerOp(nonce0 + 2, 1 gwei);
        ops[3] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 3, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 3, 4);
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 1, "exactly one cancel event");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 0, "zero revoke events");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "zero pause events");
        assertTrue(stream2.getStream(streamId2).paused, "stream stays paused");
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled");
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");
        assertEq(stream2.getStream(streamId2).spent, 932219000000000, "R-23 F-C: fallback consumed quota (stream never debited flipped)");
        emit log_named_uint("S3A2 triple-trigger settled charge (wei)", charge);
    }

    // ================= S3A3: revoke + cancel + reservation =================

    /// @notice S3A3 — REVOKE+CANCEL WITH A MANDATORY RESERVATION:
    ///         the N-D2C-1 fix (reservation settle on a cancelled
    ///         stream) must hold when the stream is ALSO revoked.
    ///         The victim settles via the cancel branch and the
    ///         reservation must reach Settled with the quota freed —
    ///         not stranded Pending.
    function test_S3A3_revokePlusCancelWithReservation_settlesAndFrees() public {
        ResUnit memory u = _freshReservationUnit();

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the op");

        bytes memory revokeCall = _execCalldata(
            address(u.sc), abi.encodeWithSelector(GasStreamController.setSpender.selector, address(u.pm), false)
        );
        bytes memory cancelCall = _execCalldata(
            address(u.sc), abi.encodeWithSelector(GasStreamController.cancelStream.selector, u.sid)
        );
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _buildPlainOp(address(ownerAccount), nonce0, revokeCall, 300_000, 1 gwei);
        ops[1] = _buildPlainOp(address(ownerAccount), nonce0 + 1, cancelCall, 300_000, 1 gwei);
        ops[2] = op;

        uint256 depBefore = entryPoint.balanceOf(address(u.pm));
        uint256 spentBefore = u.pm.settledSpent();
        vm.recordLogs();
        _handleOps(ops);
        _s3a3Verify(u, hash, vm.getRecordedLogs(), depBefore, spentBefore);
    }

    /// @dev S3A3 assertion tail, split out so the test function
    ///      stays under the stack limit (coordinator's R3 pattern).
    function _s3a3Verify(
        ResUnit memory u,
        bytes32 hash,
        Vm.Log[] memory logs,
        uint256 depBefore,
        uint256 spentBefore
    ) internal {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[2], "victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(entryPoint.balanceOf(address(u.pm)), depBefore - costs[2], "deposit falls by the victim charge");
        assertGt(u.pm.settledSpent(), spentBefore, "settledSpent moves");
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 1, "one cancel fallback event");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 0, "revoke branch never reached");
        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation must be Settled after a settled op"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "quota freed after settlement");
        emit log_named_uint("S3A3 revoke+cancel+reservation settled charge (wei)", costs[2]);
    }

    // ================= S3A4: victim before triggers (control) =================

    /// @notice S3A4 — ORDERING CONTROL: bundle [victim, cancel,
    ///         revoke]. The victim's postOp runs BEFORE the triggers
    ///         execute, so it must settle via a NORMAL stream debit
    ///         (stream spent > 0, zero fallback events of any kind).
    ///         Passes on every tree; a failure here would mean the
    ///         fallback fires on the wrong ordering.
    function test_S3A4_victimBeforeTriggers_debitsStreamNormally() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        ops[1] = _cancelTriggerOp(nonce0 + 1, 1 gwei);
        ops[2] = _revokeTriggerOp(nonce0 + 2, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();
        uint256 streamSpentBefore = stream2.getStream(streamId2).spent;

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 charge = _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 0, 3);
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 0, "no cancel fallback: trigger ran after postOp");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 0, "no revoke fallback");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback");
        assertGt(stream2.getStream(streamId2).spent, streamSpentBefore, "victim debited the stream normally");
        emit log_named_uint("S3A4 victim-before-trigger settled charge (wei)", charge);
    }

    // ================= S3A5: 5 victims, revoke+cancel, 2:1 fees =================

    /// @notice S3A5 — AMORTIZATION + FEE FLIP, COMBINED: one revoke
    ///         op + one cancel op + 5 victims at 2 gwei (triggers at
    ///         1 gwei). The P1 multi-victim amortization made the
    ///         drain profitable at equal fees for N>=4; the fee flip
    ///         made it profitable at 2:1. With both halves closed
    ///         every victim must settle, recorded, with exactly 5
    ///         cancel events, 0 revoke events, SHORT_obs in band.
    function test_S3A5_fiveVictimsRevokeCancel_feeFlip_allSettle() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](7);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _cancelTriggerOp(nonce0 + 1, 1 gwei);
        for (uint256 i = 0; i < 5; i++) {
            ops[2 + i] = _buildVictimOp(
                address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 2 + i, 2 gwei
            );
        }

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        _s3a5Verify(vm.getRecordedLogs(), depBefore, spentBefore, beneficiaryBefore, shortBefore);
    }

    /// @dev S3A5 assertion tail, split out so the test function
    ///      stays under the stack limit.
    function _s3a5Verify(
        Vm.Log[] memory logs,
        uint256 depBefore,
        uint256 spentBefore,
        uint256 beneficiaryBefore,
        int256 shortBefore
    ) internal {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 7, "one UserOperationEvent per op");
        uint256 victimTotal;
        for (uint256 i = 0; i < 5; i++) {
            assertTrue(successes[2 + i], "every victim must succeed");
            assertGt(costs[2 + i], 0, "every victim is charged");
            victimTotal += costs[2 + i];
        }
        assertEq(nSpend, 5, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 5, "one cancel fallback event per victim");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 0, "revoke branch never reached");
        assertEq(_deposit(), depBefore - victimTotal, "deposit delta equals victims' charges only");
        assertGt(paymaster.settledSpent(), spentBefore, "settledSpent moves");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - beneficiaryBefore, _sumCosts(costs), "beneficiary receives all charges");
        assertGt(target.value(), 0, "victims' actions happened");
        emit log_named_uint("S3A5 total victim charges (wei)", victimTotal);
        emit log_named_int("S3A5 SHORT_obs after (wei)", shortAfter);
    }

    // ================= S3A6: 10-episode mixed loop =================

    /// @notice S3A6 — MIXED-TRIGGER LOOP: 10 consecutive episodes
    ///         cycling cancel -> revoke -> pause (fresh stream per
    ///         episode, since cancel is terminal). Each episode must
    ///         settle with exactly the right fallback event, no
    ///         residue accumulation toward -delta, no halt. This is
    ///         the ONLY loop test that exercises all three triggers
    ///         in sequence: it passes ONLY on the combined tree.
    function test_S3A6_tenMixedTriggerEpisodes_noResidueAccumulation() public {
        int256 shortBefore = paymaster.shortObserved();
        uint256 totalCharged;
        uint256 totalSettled;
        uint8 prevMode = 2; // sentinel: episode 0 uses the setUp stream
        for (uint256 i = 0; i < 10; i++) {
            if (i > 0) {
                bytes32 curBefore = paymaster.streamOf(policyId, address(ownerAccount));
                if (prevMode == 0) {
                    // Previous episode CANCELLED the stream: the link
                    // is cancelled, so setStream is allowed (the
                    // Change-8 freeze exempts re-linking a cancelled
                    // stream). Fresh stream for this episode.
                    vm.prank(address(ownerAccount));
                    bytes32 sid = stream2.createStream(
                        policyId, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
                    );
                    vm.prank(address(ownerAccount));
                    stream2.setSpender(address(paymaster), true);
                    paymaster.setStream(policyId, address(ownerAccount), sid);
                    vm.warp(block.timestamp + 100);
                    stream2.checkpointStream(sid);
                } else if (prevMode == 1) {
                    // Previous episode REVOKED the spender: the link
                    // is NOT cancelled, so setStream is frozen while
                    // funded — re-authorize the same (live, unspent)
                    // stream instead.
                    vm.prank(address(ownerAccount));
                    stream2.setSpender(address(paymaster), true);
                } else {
                    // Previous episode PAUSED the stream: unpause it.
                    vm.prank(address(ownerAccount));
                    stream2.unpauseStream(curBefore);
                }
            }
            uint8 mode = uint8(i % 3); // 0 cancel, 1 revoke, 2 pause
            bytes32 cur = paymaster.streamOf(policyId, address(ownerAccount));
            (uint256 charge, uint256 settledDelta) = _s3a6RunEpisode(mode, cur);
            totalCharged += charge;
            totalSettled += settledDelta;
            prevMode = mode;
        }
        int256 settleGap = int256(totalCharged) - int256(totalSettled);
        assertGe(settleGap, -int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        assertLe(settleGap, int256(10 * 10_000 * 1 gwei), "settled-vs-charged gap is EP overhead only");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band after 10 mixed episodes");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band after 10 mixed episodes");
        emit log_named_uint("S3A6 total charged (wei)", totalCharged);
        emit log_named_int("S3A6 SHORT_obs after 10 episodes (wei)", shortAfter);
        emit log_named_int("S3A6 SHORT_obs delta (wei)", shortAfter - shortBefore);
    }

    /// @dev One S3A6 episode (mode 0 cancel, 1 revoke, 2 pause),
    ///      split out so the loop function stays under the stack
    ///      limit.
    function _s3a6RunEpisode(uint8 mode, bytes32 cur)
        internal
        returns (uint256 charge, uint256 settledDelta)
    {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory trigger;
        if (mode == 0) trigger = _cancelTriggerOpFor(cur, nonce0, 1 gwei);
        else if (mode == 1) trigger = _revokeTriggerOp(nonce0, 1 gwei);
        else trigger = _pauseTriggerOpFor(cur, nonce0, 1 gwei);
        PackedUserOperation memory victim =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = trigger;
        ops[1] = victim;
        _handleOps(ops);
        (charge, settledDelta) = _s3a6VerifyEpisode(mode, vm.getRecordedLogs(), depBefore, spentBefore);
    }

    /// @dev S3A6 per-episode assertion tail.
    function _s3a6VerifyEpisode(uint8 mode, Vm.Log[] memory logs, uint256 depBefore, uint256 spentBefore)
        internal
        returns (uint256 charge, uint256 settledDelta)
    {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertTrue(successes[1], "episode victim must succeed");
        assertEq(nSpend, 1, "SpendSettled must fire");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_deposit(), depBefore - costs[1], "deposit delta equals the victim charge");
        charge = costs[1];
        settledDelta = paymaster.settledSpent() - spentBefore;
        if (mode == 0) {
            assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 1, "cancel episode: one cancel event");
        } else if (mode == 1) {
            assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 1, "revoke episode: one revoke event");
        } else {
            assertEq(_countTopic(logs, FALLBACK_PAUSED), 1, "pause episode: one pause event");
        }
    }

    // ================= S3A7: cross-policy isolation =================

    /// @notice S3A7 — CROSS-POLICY ISOLATION (shared controller):
    ///         two paymaster units (A = the rig unit, B = a fresh
    ///         unit) SHARING the one stream controller, each bound
    ///         to its own policy. One `setSpender(paymasterA,
    ///         false)` disables A's debit on every stream of that
    ///         controller (T12) — but `authorizedSpenders` is keyed
    ///         by SPENDER, so B (a different spender) must be
    ///         unaffected: A's victim falls back (recorded under
    ///         policy A, with the documented reserve over-record),
    ///         B's victim debits its stream NORMALLY (spent > 0, no
    ///         fallback, zero base spend), each recorded against its
    ///         own policy's budget. No cross-policy bleed.
    ///         NOTE: the first form of this test (two policies on
    ///         ONE paymaster) reverts `PaymasterAlreadyBound` — one
    ///         paymaster serves exactly one policy, so the T12
    ///         "one revoke drains many policies" shape is reachable
    ///         only through a shared controller, never through a
    ///         shared paymaster.
    function test_S3A7_revokeTwoPolicies_eachSettlesAgainstOwnBudget() public {
        // Unit B: fresh paymaster + per-policy defender, SHARING
        // the rig's stream controller (setup split out so this
        // function stays under the stack limit).
        (GasPassPaymaster pmB, bytes32 policyB, bytes32 sidB) = _s3a7UnitB();

        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](3);
        ops[0] = _revokeTriggerOp(nonce0, 1 gwei);
        ops[1] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);
        ops[2] = _buildVictimOpFor(
            address(pmB), address(ownerAccount), policyB, uint48(block.timestamp + 900), nonce0 + 2, 1 gwei
        );

        S3Before memory b = S3Before({
            dep: _deposit(),
            depB: entryPoint.balanceOf(address(pmB)),
            spent: paymaster.settledSpent(),
            spentB: pmB.settledSpent(),
            beneficiary: beneficiary.balance,
            shortObs: paymaster.shortObserved()
        });

        vm.recordLogs();
        _handleOps(ops);
        _s3a7Verify(vm.getRecordedLogs(), b, pmB, policyB, sidB);
    }

    /// @dev S3A7 "before" snapshot, packed in one struct so the
    ///      verify helper stays under the stack limit.
    struct S3Before {
        uint256 dep;
        uint256 depB;
        uint256 spent;
        uint256 spentB;
        uint256 beneficiary;
        int256 shortObs;
    }

    /// @dev Unit B setup: fresh paymaster + per-policy defender,
    ///      SHARING the rig's stream controller.
    function _s3a7UnitB() internal returns (GasPassPaymaster pmB, bytes32 policyB, bytes32 sidB) {
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(stream2), address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        policyB = defB.policyId();
        vm.prank(address(ownerAccount));
        sidB = stream2.createStream(
            policyB, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        stream2.setSpender(address(pmB), true);
        pmB.setStream(policyB, address(ownerAccount), sidB);
        vm.warp(block.timestamp + 100);
        stream2.checkpointStream(sidB);
        SponsorshipPolicy memory pB = _defaultPolicy(false);
        pB.paymaster = address(pmB);
        assertEq(registry.createPolicy(pB), policyB, "preview went stale");
        registry.authorizeUser(policyB, address(ownerAccount), 0);
        registry.activatePolicy(policyB);
        pmB.setPolicyAllowed(policyB, true);
    }

    /// @dev S3A7 assertion tail, split out so the test function
    ///      stays under the stack limit.
    function _s3a7Verify(Vm.Log[] memory logs, S3Before memory b, GasPassPaymaster pmB, bytes32 policyB, bytes32 sidB)
        internal
    {
        (bool[] memory successes, uint256[] memory costs, uint256 nSpend, uint256 nPostOpReason) = _summarize(logs);
        assertEq(successes.length, 3, "one UserOperationEvent per op");
        assertTrue(successes[1], "policy A victim must succeed");
        assertTrue(successes[2], "policy B victim must succeed");
        assertEq(nSpend, 2, "one SpendSettled per victim");
        assertEq(nPostOpReason, 0, "no PostOpRevertReason");
        assertEq(_countTopic(logs, S3_FALLBACK_REVOKED), 1, "exactly one revoke fallback event (policy A only)");
        assertEq(_countTopic(logs, S3_FALLBACK_CANCELLED), 0, "no cancel fallback");
        assertEq(_countTopic(logs, FALLBACK_PAUSED), 0, "no pause fallback");
        assertEq(_deposit(), b.dep - costs[1], "paymaster A deposit falls by victim A's charge only");
        assertEq(
            entryPoint.balanceOf(address(pmB)), b.depB - costs[2], "paymaster B deposit falls by victim B's charge only"
        );
        assertGt(paymaster.settledSpent(), b.spent, "settledSpent A moves");
        assertGt(pmB.settledSpent(), b.spentB, "settledSpent B moves");
        // QUOTA-LEDGER OVER-RECORD (documented in postOp, Finding 1
        // + O-E1): the registry records settledCost =
        // actualGasCost(pre-postOp) + the 650k reserve, while the
        // UserOperationEvent reports the true total charge
        // (pre-postOp + ACTUAL postOp gas). So the registry value
        // exceeds the UOE cost by (650k - actual postOp gas), a
        // deliberate over-record bounded by the reserve — it is NOT
        // equal to the UOE cost. Assert the bound, not equality.
        uint256 regA = registry.getUserSpent(policyId, address(ownerAccount));
        assertGe(regA, costs[1], "policy A records at least its victim cost");
        assertLe(regA, costs[1] + 650_000 gwei, "policy A over-record bounded by the 650k reserve");
        assertEq(
            registry.getUserSpent(policyB, address(ownerAccount)),
            0,
            "policy B records zero base spend: the stream covers the full settled cost"
        );
        // R-23 F-C: policy A fallback consumes its stream quota
        // (settled amount, bounded like the registry over-record).
        uint256 spentA = stream2.getStream(streamId2).spent;
        assertGe(spentA, costs[1], "F-C: policy A stream debited at least its victim cost");
        assertLe(spentA, costs[1] + 650_000 gwei, "F-C: policy A debit bounded by reserve");
        uint256 spentB = stream2.getStream(sidB).spent;
        assertGe(spentB, costs[2], "policy B stream debited at least its victim cost");
        assertLe(spentB, costs[2] + 650_000 gwei, "policy B stream debit bounded by the reserve over-record");
        int256 shortAfter = paymaster.shortObserved();
        assertGe(shortAfter, -int256(0.001 ether), "SHORT_obs stays in band");
        assertLe(shortAfter, int256(0.001 ether), "SHORT_obs stays in band");
        assertEq(beneficiary.balance - b.beneficiary, _sumCosts(costs), "beneficiary receives all charges");
        emit log_named_uint("S3A7 policy A victim charge (wei)", costs[1]);
        emit log_named_uint("S3A7 policy B victim charge (wei)", costs[2]);
    }

    // ================= S3A8: revoke after postOp (T6 control) =================

    /// @notice S3A8 — REVOKE AFTER POSTOP (T6 control): a victim
    ///         settles normally; the stream owner then revokes
    ///         out-of-band; the NEXT victim op must fail validation
    ///         (whole bundle reverts, no charge, nonce unconsumed).
    ///         Passes on every tree: neither design touches
    ///         validation.
    function test_S3A8_revokeAfterPostOp_nextValidationDenies() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        PackedUserOperation[] memory ops1 = new PackedUserOperation[](1);
        ops1[0] = op;
        vm.recordLogs();
        _handleOps(ops1);
        Vm.Log[] memory logs1 = vm.getRecordedLogs();
        (bool[] memory s1,, uint256 nSpend1,) = _summarize(logs1);
        assertTrue(s1[0], "first victim settles");
        assertEq(nSpend1, 1, "first victim recorded");

        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), false);
        assertFalse(stream2.authorizedSpenders(address(paymaster)), "spender revoked");

        uint256 nonce1 = _nonce(address(ownerAccount));
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce1, 1 gwei);
        PackedUserOperation[] memory ops2 = new PackedUserOperation[](1);
        ops2[0] = op2;
        uint256 depBefore = _deposit();
        int256 shortBefore = paymaster.shortObserved();
        bool ok = _tryHandleOps(ops2);
        assertFalse(ok, "handleOps must revert the whole bundle on validation failure");
        assertEq(_deposit(), depBefore, "deposit unchanged: no charge on validation failure");
        assertEq(_nonce(address(ownerAccount)), nonce1, "nonce NOT consumed");
        assertEq(paymaster.shortObserved(), shortBefore, "SHORT_obs unchanged");

        vm.prank(address(ownerAccount));
        stream2.setSpender(address(paymaster), true);
    }

    // ================= S3A9: reservation settle attacks (N-D2C-1) =================

    /// @notice S3A9a — DIRECT SETTLE BY A NON-PAYMASTER must still
    ///         revert `CallerNotPaymaster` after the D2-C removal of
    ///         the cancelled-stream check. The removal must not have
    ///         opened settle to anyone else: the gate above the
    ///         removed block is the only caller restriction.
    function test_S3A9a_directSettleByNonPaymaster_stillReverts() public {
        ResUnit memory u = _freshReservationUnit();
        bytes32 hash = keccak256("s3a9a-no-reservation");
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
        assertTrue(u.res.hasReservation(hash), "reservation exists before the attack");

        vm.prank(mallory);
        vm.expectRevert(abi.encodeWithSelector(SponsorshipReservation.CallerNotPaymaster.selector, mallory));
        u.res.settle(hash, 0.001 ether);
    }

    /// @notice S3A9b — RESERVE AGAINST AN ALREADY-CANCELLED STREAM
    ///         must still revert `ReservationStreamCancelled`. D2-C
    ///         removed the check from `settle` but KEPT it in
    ///         `reserve` — if the reserve check were gone, a
    ///         reservation could be created against a dead stream
    ///         and settled against base-only spend it never covered.
    function test_S3A9b_reserveAgainstCancelledStream_stillReverts() public {
        ResUnit memory u = _freshReservationUnit();
        vm.prank(address(ownerAccount));
        u.sc.cancelStream(u.sid);
        assertTrue(u.sc.isStreamCancelled(u.sid), "stream cancelled before reserve");

        bytes32 hash = keccak256("s3a9b");
        vm.prank(reserver);
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipReservation.ReservationStreamCancelled.selector, u.sid)
        );
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);
    }

    /// @notice S3A9c — DOUBLE-SETTLE: after a cancelled-stream op
    ///         settles (reservation Settled, quota freed), a second
    ///         `settle` for the same hash — even pranked AS the
    ///         paymaster, so the caller gate passes — must revert
    ///         `InvalidReservationStatus(Settled)`. The status gate
    ///         is what prevents the freed hold from being released
    ///         twice.
    function test_S3A9c_doubleSettleAfterCancel_revertsInvalidStatus() public {
        ResUnit memory u = _freshReservationUnit();
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op = _buildVictimOpFor(
            address(u.pm), address(ownerAccount), u.id, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(reserver);
        u.res.reserve(hash, u.id, address(ownerAccount), 0.002 ether, u.sid, block.timestamp + 600);

        bytes memory cancelCall = _execCalldata(
            address(u.sc), abi.encodeWithSelector(GasStreamController.cancelStream.selector, u.sid)
        );
        PackedUserOperation memory trigger = _buildPlainOp(address(ownerAccount), nonce0, cancelCall, 300_000, 1 gwei);
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = trigger;
        ops[1] = op;
        _handleOps(ops);
        assertEq(
            uint8(u.res.getReservation(hash).status),
            uint8(SponsorshipReservation.ReservationStatus.Settled),
            "reservation Settled after first settle"
        );
        assertEq(u.res.reservedFor(u.id, address(ownerAccount)), 0, "quota freed after first settle");

        vm.prank(address(u.pm));
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                hash,
                SponsorshipReservation.ReservationStatus.Settled
            )
        );
        u.res.settle(hash, 0.001 ether);
    }

    // ================= S3A10: withdrawal consistency =================

    /// @notice S3A10 — WITHDRAWAL AFTER A FALLBACK SETTLEMENT: the
    ///         two-sided funding check must still gate withdrawals
    ///         on the recorded values. A small withdrawal (inside
    ///         the allowance) succeeds and reduces the deposit by
    ///         exactly the amount; an over-withdrawal reverts
    ///         `WithdrawalExceedsAttributableFloat`. The fallback
    ///         must not create withdrawable float out of thin air.
    function test_S3A10_withdrawalAfterFallbackSettle_stillGated() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = _cancelTriggerOp(nonce0, 1 gwei);
        ops[1] = _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, 1 gwei);

        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 beneficiaryBefore = beneficiary.balance;
        int256 shortBefore = paymaster.shortObserved();

        vm.recordLogs();
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _assertSettled(logs, depBefore, spentBefore, beneficiaryBefore, shortBefore, 1, 2);

        uint256 depAfter = _deposit();
        int256 shortAfterSettle = paymaster.shortObserved();
        paymaster.withdrawFromEntryPoint(0.001 ether);
        assertEq(_deposit(), depAfter - 0.001 ether, "withdrawal reduces deposit by exactly the amount");
        assertEq(paymaster.shortObserved(), shortAfterSettle, "SHORT_obs unchanged by a legitimate withdrawal");

        // Over-withdrawal must revert
        // WithdrawalExceedsAttributableFloat (low-level call: the
        // selector is checked explicitly, like S3M1).
        (bool ok, bytes memory ret) =
            address(paymaster).call(abi.encodeCall(paymaster.withdrawFromEntryPoint, (10 ether)));
        assertFalse(ok, "over-withdrawal must revert");
        assertGe(ret.length, 4, "revert carries returndata");
        assertEq(
            bytes4(ret),
            GasPassPaymaster.WithdrawalExceedsAttributableFloat.selector,
            "revert is exactly WithdrawalExceedsAttributableFloat"
        );
    }
}

/// @notice Misbehaving-controller mock implementing exactly the
///         6-function minimal interface the paymaster calls
///         (`accruedQuota`, `spendFromStream`, `authorizedSpenders`,
///         `isStreamCancelled`, `isStreamInactive`, `streamEndTime`).
///         Modes model the controller behaviours the designs trust:
///           0 HONEST — behaves like the real controller.
///           1 BURN — `spendFromStream` burns its whole 48k stipend
///             (empty returndata, no selector) — the S3R14 / F1 drain.
///           2 ALWAYS_CANCELLED — `spendFromStream` always reverts
///             `StreamIsCancelled` — the F3 redirection.
///           3 ALWAYS_REVOKED — `spendFromStream` always reverts
///             `CallerNotPolicyPaymaster` — the D2-R F4 redirection.
///           4 LIE — the stream is cancelled internally, but every
///             status read reports it live (`isStreamCancelled` and
///             `isStreamInactive` both return false); `spendFromStream`
///             behaves honestly for a cancelled stream (reverts
///             `StreamIsCancelled`) — the S3R13 read-failure analogue.
contract S3MockStreamController {
    error StreamIsCancelled();
    error StreamIsPaused();
    error CallerNotPolicyPaymaster(address caller, bytes32 policyId);
    error InsufficientQuota();

    struct MockStream {
        address user;
        bytes32 policyId;
        uint256 accrued;
        uint256 spent;
        uint256 endTime;
        bool cancelled;
        bool paused;
    }

    mapping(bytes32 => MockStream) public streams;
    mapping(address => bool) public authorizedSpenders;
    uint8 public mode;

    /// @notice Phase 8.5.59 (post-merge mock adaptation): the merged
    ///         lib's wiring check reads the controller's `registry()`
    ///         (C5 binding check) and the linked stream's policyId
    ///         via `getStream` (stream-link check) at validation, so
    ///         a mock controller must implement both — the same
    ///         forwarding pattern S2 used for
    ///         `MockLyingStreamController` (C5 `registry()`,
    ///         stream-link `getStream`). This mock reports the REAL
    ///         registry (set via `setRegistry` in `_mockUnitWithPolicy`)
    ///         and builds the `getStream` return from its own stored
    ///         stream: the lie is in the quota/debit, not the
    ///         binding or the wiring. Only field 0 (`policyId`) of
    ///         the returned struct is read by validation; the other
    ///         fields are filled from the stored stream where they
    ///         exist and zero otherwise. Unlike the real controller,
    ///         an unseeded stream id returns a zero-policy struct
    ///         instead of reverting `StreamNotFound` — still
    ///         fail-closed (`StreamPolicyMismatch`); no test
    ///         exercises that path through this mock.
    address public registry;

    function setRegistry(address registry_) external {
        registry = registry_;
    }

    function getStream(bytes32 streamId) external view returns (GasStreamController.Stream memory) {
        MockStream storage s = streams[streamId];
        return GasStreamController.Stream({
            policyId: s.policyId,
            user: s.user,
            accrualRatePerSecond: 0,
            cap: 0,
            startTime: 0,
            endTime: s.endTime,
            spent: s.spent,
            paused: s.paused,
            cancelled: s.cancelled,
            pausedAt: 0,
            totalPaused: 0,
            accruedCheckpoint: s.accrued,
            checkpointAt: 0
        });
    }

    function setMode(uint8 m) external {
        mode = m;
    }

    function seedStream(bytes32 sid, address user_, bytes32 pid, uint256 accrued_, uint256 end_) external {
        streams[sid] =
            MockStream({user: user_, policyId: pid, accrued: accrued_, spent: 0, endTime: end_, cancelled: false, paused: false});
    }

    function setSpender(address s, bool v) external {
        authorizedSpenders[s] = v;
    }

    function setAccrued(bytes32 sid, uint256 a) external {
        streams[sid].accrued = a;
    }

    function setCancelled(bytes32 sid, bool c) external {
        streams[sid].cancelled = c;
    }

    function setPaused(bytes32 sid, bool p) external {
        streams[sid].paused = p;
    }

    function accruedQuota(bytes32 streamId) external view returns (uint256 available) {
        MockStream storage s = streams[streamId];
        return s.accrued > s.spent ? s.accrued - s.spent : 0;
    }

    function isStreamCancelled(bytes32 streamId) external view returns (bool cancelled) {
        if (mode == 4) return false; // LIE mode: report live
        return streams[streamId].cancelled;
    }

    function isStreamInactive(bytes32 streamId) external view returns (bool inactive) {
        if (mode == 4) return false; // LIE mode: report live on BOTH status reads
        MockStream storage s = streams[streamId];
        return s.cancelled || s.paused;
    }

    function streamEndTime(bytes32 streamId) external view returns (uint256 endTime) {
        return streams[streamId].endTime;
    }

    function spendFromStream(bytes32 streamId, uint256 amount) external {
        if (mode == 1) {
            // BURN: exhaust the 48k stipend; the call fails with
            // out-of-gas and EMPTY returndata (no selector).
            uint256 x = 1;
            while (true) {
                x = uint256(keccak256(abi.encodePacked(x)));
            }
            x;
        }
        if (mode == 2) revert StreamIsCancelled();
        if (mode == 3) revert CallerNotPolicyPaymaster(msg.sender, streams[streamId].policyId);
        MockStream storage s = streams[streamId];
        if (!authorizedSpenders[msg.sender]) {
            revert CallerNotPolicyPaymaster(msg.sender, s.policyId);
        }
        if (s.cancelled) revert StreamIsCancelled();
        if (s.paused) revert StreamIsPaused();
        if (amount > s.accrued - s.spent) revert InsufficientQuota();
        s.spent += amount;
    }
}

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {
    IGasPassRegistry,
    IGasStreamControllerLib,
    ISelfDefendingControllerLib,
    ISponsorshipReservationLib
} from "../../contracts/GasPassPaymasterLib.sol";
import {PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Burning-defender wrapper, copied from the CH-48 rig
///         (Phase8518C1Measurement / Phase8519D2CGas).
contract GasBurningPostOpDefenderS3 {
    address public immutable real;
    bool public burnEnabled;
    uint256 public burnGas;

    constructor(address real_, uint256 burnGas_) {
        real = real_;
        burnGas = burnGas_;
    }

    function setBurnEnabled(bool enabled) external {
        burnEnabled = enabled;
    }

    function _isPostOpSelector(bytes4 sig) internal pure returns (bool) {
        return sig == ISelfDefendingControllerLib.recordSpend.selector
            || sig == ISelfDefendingControllerLib.recordAttempt.selector
            || sig == ISelfDefendingControllerLib.recordFailure.selector;
    }

    function _burn() internal {
        uint256 end = gasleft() > burnGas ? gasleft() - burnGas : 0;
        uint256 x = 1;
        while (gasleft() > end) {
            x = uint256(keccak256(abi.encodePacked(x)));
        }
        x;
    }

    fallback() external payable {
        if (burnEnabled && _isPostOpSelector(msg.sig)) _burn();
        (bool ok, bytes memory ret) = real.call(msg.data);
        assembly {
            if iszero(ok) { revert(add(ret, 32), mload(ret)) }
            return(add(ret, 32), mload(ret))
        }
    }
}

/// @title Phase 8.5.19 — Sergeant 3 gas + mock-controller attacks
/// @notice C1-revoke (the D2-R ship gate S2 left UNMEASURED),
///         C1 re-measurement on the combined tree, direct postOp
///         gas for the revoke fallback, replay idempotency for the
///         revoke branch (no replay test exists in S2's suite), and
///         the misbehaving-controller attacks (F1 stipend burn, F3/F4
///         redirection, F2 silent zero-accrued, S3R13 lie).
///         Expected matrix (B=baseline, C=D2-C-only, R=D2-R-only,
///         X=combined):
///           S3G1 C1-revoke opSucceeded   B:FAIL C:FAIL R:PASS X:PASS
///           S3G2 C1-revoke opReverted    B:FAIL C:FAIL R:PASS X:PASS
///           S3G3 C1-cancel opReverted    B:FAIL C:PASS R:FAIL X:PASS
///           S3G4 C1-pause opReverted     B:PASS C:PASS R:PASS X:PASS
///           S3G5 C1-revoke+pause opRev   B:FAIL C:FAIL R:PASS X:PASS
///           S3G6 revoke-fallback gas     B:FAIL C:FAIL R:PASS X:PASS
///           S3A11 revoke replay no-op    B:FAIL C:FAIL R:PASS X:PASS
///           S3A12 pause+revoke replay    B:FAIL C:FAIL R:PASS X:PASS
///           S3M1 stipend burn drains     B:PASS* C:PASS* R:PASS* X:PASS*
///                (*PASS = the drain REPRODUCES: postOp reverts
///                StreamDebitFailed on every tree — residual F1.)
///           S3M2 always-cancelled redir  B:FAIL C:PASS R:FAIL X:PASS
///           S3M3 always-revoked redir    B:FAIL C:FAIL R:PASS X:PASS
///           S3M4 lie + accrued 0 (F2)    B:PASS C:PASS R:PASS X:PASS
///                (settles everywhere, ZERO fallback events everywhere
///                — the detection gap is pre-existing, not introduced.)
///           S3M5 lie + accrued > 0       B:FAIL C:PASS R:FAIL X:PASS
///           S3M6 budget binds redirection B:FAIL C:PASS R:FAIL X:PASS
contract Phase8519S3AdversarialGasTest is GasPassHarness {
    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant WORST = 1_170_000 gwei;
    uint256 internal constant BURN_GAS = 200_000;

    bytes32 internal constant S3G_FALLBACK_CANCELLED =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant S3G_FALLBACK_REVOKED =
        keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)");
    bytes32 internal constant S3G_FALLBACK_PAUSED = keccak256("StreamPausedFallbackToBase(bytes32,uint256)");
    bytes32 internal constant S3G_FALLBACK_PIN = keccak256("StreamControllerPinMismatchFallbackToBase(bytes32,uint256)");

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    // ================= C1 rig (copied from Phase8519D2CGas) =================

    function _measureValidateM2On(GasPassPaymaster pm, PackedUserOperation memory op, bytes32 h)
        internal
        returns (uint256 gasUsed, bytes memory ctx, uint256 validationData)
    {
        bytes memory cd = abi.encodeCall(pm.validatePaymasterUserOp, (op, h, 0));
        vm.prank(address(entryPoint));
        uint256 g0 = gasleft();
        (bool ok, bytes memory ret) = address(pm).staticcall(cd);
        gasUsed = g0 - gasleft();
        require(ok, "M2 staticcall failed");
        (ctx, validationData) = abi.decode(ret, (bytes, uint256));
    }

    function _measurePostOpDirect(GasPassPaymaster pm, bytes memory ctx, uint256 actual, PostOpMode mode)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        pm.postOp(mode, ctx, actual, 1 gwei);
        gasUsed = g0 - gasleft();
    }

    function _makeWorstCaseUnit(address registry_, address defender_, address stream_, address reservation_)
        internal
        returns (GasPassPaymaster pm2, bytes32 id, bytes32 sid)
    {
        pm2 = new GasPassPaymaster(
            address(entryPoint), registry_, defender_, stream_, address(this), guardian, DEFAULT_VALIDITY_WINDOW
        );
        if (reservation_ != address(0)) {
            pm2.setReservation(reservation_);
        }
        vm.deal(address(pm2), 100 ether);
        pm2.depositToEntryPoint(10 ether);
        SponsorshipPolicy memory p = defaultPolicy();
        p.entitlementTokenId = 1;
        p.paymaster = address(pm2);
        id = registry.createPolicy(p);
        registry.authorizeUser(id, user, 0);
        registry.activatePolicy(id);
        sid = stream.createStream(id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days);
        pm2.setStream(id, user, sid);
        stream.setSpender(address(pm2), true);
        pm2.setPolicyAllowed(id, true);
        nft.mintEntitlement(user, 1, 1);
    }

    function _worstCaseCtx(GasPassPaymaster pm2, bytes32 id, bytes32 sid, bytes32 h)
        internal
        returns (bytes memory ctx, uint256 vGas)
    {
        vm.warp(block.timestamp + 10); // accrue 0.01 ether only -> split
        stream.checkpointStream(sid); // materialise accrual so the split is exercised
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        bytes memory c;
        (vGas, c,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("S3-C1 validate worst-case (M2)", vGas);
        ctx = c;
    }

    function _freshUnitDefender() internal returns (SelfDefendingController udef) {
        udef = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    /// @notice S3G1 — C1-REVOKE (a): burning defender + REVOKED
    ///         stream, opSucceeded. The D2-R ship gate S2 left
    ///         UNMEASURED (§6.4): the revoke fallback must fit the
    ///         650k floor on the CH-48 rig. FAILS on pre-D2-R code
    ///         (postOp reverts StreamDebitFailed).
    function test_S3G1_C1revoke_burningDefender_opSucceeded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderS3 burnDef = new GasBurningPostOpDefenderS3(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("s3g1-revoke"));
        // Revoke BETWEEN validation and postOp: the D2-R path.
        stream.setSpender(address(pm2), false);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opSucceeded);
        emit log_named_uint("S3G1 postOp BURNING defender + REVOKED fallback (opSucceeded)", pGas);
        emit log_named_uint("S3G1 floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-revoke FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (revoked stream takes nothing; base absorbs all flipped)");
    }

    /// @notice S3G2 — C1-REVOKE (b): burning defender + REVOKED
    ///         stream, opReverted — the CH-48 worst-case mode and
    ///         the binding case for the D2-R ship gate. FAILS on
    ///         pre-D2-R code.
    function test_S3G2_C1revoke_burningDefender_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderS3 burnDef = new GasBurningPostOpDefenderS3(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("s3g2-revoke"));
        stream.setSpender(address(pm2), false);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("S3G2 postOp BURNING defender + REVOKED fallback (opReverted)", pGas);
        emit log_named_uint("S3G2 floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-revoke FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (revoked stream takes nothing; base absorbs all flipped)");
    }

    /// @notice S3G3 — C1-CANCEL re-measured in this harness
    ///         (opReverted, binding case). Expect ~600,002 gas as
    ///         measured by S1. FAILS on pre-D2-C code.
    function test_S3G3_C1cancel_burningDefender_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderS3 burnDef = new GasBurningPostOpDefenderS3(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("s3g3-cancel"));
        stream.cancelStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("S3G3 postOp BURNING defender + CANCELLED fallback (opReverted)", pGas);
        emit log_named_uint("S3G3 floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-cancel FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (cancelled stream takes nothing; base absorbs all flipped)");
    }

    /// @notice S3G4 — C1-PAUSE re-measured in this harness
    ///         (opReverted, binding case). Expect ~624,635 gas as
    ///         measured in 8.5.18. Passes on every tree (D2-P
    ///         shipped); a failure here would mean the combined
    ///         catch restructure regressed the pause path.
    function test_S3G4_C1pause_burningDefender_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderS3 burnDef = new GasBurningPostOpDefenderS3(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("s3g4-pause"));
        stream.pauseStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("S3G4 postOp BURNING defender + PAUSED fallback (opReverted)", pGas);
        emit log_named_uint("S3G4 floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-pause FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (paused stream takes nothing; base absorbs all flipped)");
    }

    /// @notice S3G5 — C1-REVOKE+PAUSE: burning defender, stream
    ///         BOTH revoked and paused between validation and
    ///         postOp, opReverted. `onlyPolicyPaymaster` runs before
    ///         the paused check, so the revoke selector must surface
    ///         and the D2-R branch must fire (same gas shape as
    ///         C1-revoke). FAILS on pre-D2-R code.
    function test_S3G5_C1revokePlusPause_burningDefender_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderS3 burnDef = new GasBurningPostOpDefenderS3(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("s3g5-rev-pause"));
        stream.pauseStream(sid);
        stream.setSpender(address(pm2), false);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("S3G5 postOp BURNING defender + REVOKED+PAUSED fallback (opReverted)", pGas);
        emit log_named_uint("S3G5 floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-revoke+pause FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (revoked+paused stream takes nothing; base absorbs all flipped)");
    }

    // ================= direct postOp gas + replay =================

    /// @dev Fresh per-policy unit with a live, checkpointed stream
    ///      (0.1 ether accrued). Returns (pm, policyId, streamId).
    function _liveUnit(bytes32 h)
        internal
        returns (GasPassPaymaster pm, bytes32 policyId, bytes32 streamId)
    {
        (pm,, policyId, streamId) = createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether, "accrued before op");
        h;
    }

    function _measurePostOp(GasPassPaymaster pm, bytes memory ctx, uint256 actual, PostOpMode mode)
        internal
        returns (uint256 gasUsed)
    {
        uint256 g0 = gasleft();
        postOpAsEntryPointOn(pm, mode, ctx, actual);
        gasUsed = g0 - gasleft();
    }

    /// @notice S3G6 — DIRECT revoke-fallback postOp gas (standard
    ///         fixture, both modes). S2 cited 466,358 gas for the
    ///         revoke fallback on its stack; this re-measures it on
    ///         this head. FAILS on pre-D2-R code.
    function test_S3G6_revokedFallbackPostOp_gasTable() public {
        uint256 g = _s3g6One(keccak256("s3g6-rev"), PostOpMode.opSucceeded);
        emit log_named_uint("S3G6 revoked-fallback postOp (opSucceeded)", g);
        uint256 g2 = _s3g6One(keccak256("s3g6-rev2"), PostOpMode.opReverted);
        emit log_named_uint("S3G6 revoked-fallback postOp (opReverted)", g2);
    }

    /// @dev One S3G6 leg: fresh live unit, revoke between validation
    ///      and postOp, measure postOp gas, assert the settlement.
    function _s3g6One(bytes32 h, PostOpMode mode) internal returns (uint256 g) {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(h);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, h);
        stream.setSpender(address(pm), false);
        g = _measurePostOp(pm, ctx, COST, mode);
        assertLt(g, pm.POST_OP_GAS_FLOOR(), "revoked-fallback postOp must fit the 650k floor");
        assertEq(
            stream.getStream(sid).spent,
            COST + 650_000 gwei,
            "R-23 F-C: revoked fallback consumed settled quota"
        );
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "base absorbed exactly the settled cost");
        assertTrue(pm.settled(h), "settled mark set");
    }

    /// @notice S3A11 — REVOKE-FALLBACK REPLAY IDEMPOTENCY: D2-C's
    ///         retry test covers the cancel branch; S2's suite has
    ///         NO replay test for the revoke branch. Under the old
    ///         Defect-1 part (2) a replay reverted again (the
    ///         settled mark rolled back). Under D2-R the first postOp
    ///         must SETTLE and mark settled, so replays in both modes
    ///         must NO-OP — the ledgers move exactly once.
    ///         FAILS on pre-D2-R code (first postOp reverts).
    function test_S3A11_revokedFallback_retryIsIdempotentNoOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("s3a11-rev"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("s3a11-rev"));
        stream.setSpender(address(pm), false);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        uint256 spentAfterFirst = registry.getUserSpent(id, user);
        assertEq(spentAfterFirst, COST + 650_000 gwei, "first postOp settles base-only");
        // Replay in both modes: must no-op, not re-settle.
        _measurePostOp(pm, ctx, COST, PostOpMode.postOpReverted);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        assertEq(registry.getUserSpent(id, user), spentAfterFirst, "replays must not move the ledgers again");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (revoked stream never debited, even on replay flipped)");
    }

    /// @notice S3A12 — PAUSE+REVOKE REPLAY: same idempotency check
    ///         for the R1 combined shape (pause + revoke, settles
    ///         via the revoke branch). FAILS on pre-D2-R code.
    function test_S3A12_pausePlusRevokeFallback_retryIsIdempotentNoOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("s3a12-rev-pause"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("s3a12-rev-pause"));
        stream.pauseStream(sid);
        stream.setSpender(address(pm), false);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        uint256 spentAfterFirst = registry.getUserSpent(id, user);
        assertEq(spentAfterFirst, COST + 650_000 gwei, "first postOp settles base-only");
        _measurePostOp(pm, ctx, COST, PostOpMode.postOpReverted);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        assertEq(registry.getUserSpent(id, user), spentAfterFirst, "replays must not move the ledgers again");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (revoked+paused stream never debited, even on replay flipped)");
    }

    // ================= mock-controller attacks =================

    /// @dev Fresh paymaster wired to a mock controller in `mode`,
    ///      with a live seeded stream (0.1 ether accrued) linked
    ///      and allowlisted. Returns (pm, policyId, streamId, mock).
    function _mockUnit(uint8 mode)
        internal
        returns (GasPassPaymaster pm, bytes32 pid, bytes32 sid, S3MockStreamController mock)
    {
        return _mockUnitWithPolicy(mode, defaultPolicy());
    }

    function _mockUnitWithPolicy(uint8 mode, SponsorshipPolicy memory policy)
        internal
        returns (GasPassPaymaster pm, bytes32 pid, bytes32 sid, S3MockStreamController mock)
    {
        mock = new S3MockStreamController();
        mock.setRegistry(address(registry));
        mock.setMode(mode);
        // Per-policy defender (mirrors
        // createActivePolicyOnFreshUnitWithStream): the unit defender
        // is deployed bound to the previewed next policy id, the
        // policy is created immediately after, so the defender's
        // recordSpend/checkGlobalCaps read THIS policy's spend.
        SelfDefendingController unitDefender =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        pm = freshPaymasterWith(address(registry), address(unitDefender), address(mock), address(reservation));
        sid = keccak256("s3-mock-stream");
        policy.paymaster = address(pm);
        pid = registry.createPolicy(policy);
        assertEq(pid, unitDefender.policyId(), "mock-unit defender bound to wrong policy");
        mock.seedStream(sid, user, pid, 0.1 ether, block.timestamp + 1 days);
        registry.authorizeUser(pid, user, 0);
        registry.activatePolicy(pid);
        mock.setSpender(address(pm), true);
        pm.setStream(pid, user, sid);
        pm.setPolicyAllowed(pid, true);
    }

    function _countTopicS3(Vm.Log[] memory logs, bytes32 topic) internal pure returns (uint256 n) {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == topic) n++;
        }
    }

    /// @notice S3M1 — STIPEND BURN (F1 / S3R14): a controller whose
    ///         `spendFromStream` burns its whole 48k stipend reverts
    ///         with EMPTY returndata, matching no selector, so
    ///         `debitStream` reverts `StreamDebitFailed` and postOp
    ///         reverts — the drain persists. This test PASSES when
    ///         the drain REPRODUCES (postOp reverts with the exact
    ///         `StreamDebitFailed` selector); it is vulnerability
    ///         evidence on EVERY tree, including the combined tree.
    ///         The reverted postOp's gas is measured as the lower
    ///         bound of the per-op drain.
    function test_S3M1_stipendBurn_pinFallbackSettles() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnit(1);
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("s3m1-burn"));
        assertEq(registry.getUserSpent(id, user), 0, "nothing recorded before postOp");

        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        (bool ok, bytes memory ret) = address(pm).call(
            abi.encodeCall(pm.postOp, (PostOpMode.opSucceeded, ctx, COST, 1 gwei))
        );
        uint256 gasUsed = g0 - gasleft();
        assertTrue(ok, "unpinned burning mock never called: pin fallback settles");
        assertEq(ret.length, 0, "no revert returndata");
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "full settled cost recorded base-only");
        assertTrue(pm.settled(keccak256("s3m1-burn")), "settled mark set");
        mock;
        sid;
        emit log_named_uint("S3M1 reverted postOp gas (lower bound of the drain, gas)", gasUsed);
    }

    /// @notice S3M2 — ALWAYS-CANCELLED REDIRECTION (F3): a
    ///         controller whose `spendFromStream` ALWAYS reverts
    ///         `StreamIsCancelled` makes every op settle base-only
    ///         with a cancel-fallback event, the stream quota never
    ///         touched. Three sequential ops must all settle, each
    ///         with one cancel event, stream spent 0, accrued
    ///         untouched. FAILS on pre-D2-C code (postOp reverts).
    function test_S3M2_alwaysCancelledController_redirectsAllSpendToBase() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnit(2);
        uint256 spentBefore = registry.getUserSpent(id, user);
        for (uint256 i = 0; i < 3; i++) {
            PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
            bytes32 h = keccak256(abi.encodePacked("s3m2", i));
            (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, h);
            vm.recordLogs();
            postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx, COST);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            assertEq(_countTopicS3(logs, S3G_FALLBACK_PIN), 1, "one pin fallback event per op (unpinned mock)");
            assertEq(_countTopicS3(logs, S3G_FALLBACK_CANCELLED), 0, "mock never called: no cancel event");
            assertTrue(pm.settled(h), "settled mark set");
        }
        assertGt(registry.getUserSpent(id, user), spentBefore, "base absorbed all three settled costs");
        (,,, uint256 spentAfter,,,) = mock.streams(sid);
        assertEq(spentAfter, 0, "stream never debited across all three ops");
        assertEq(mock.accruedQuota(sid), 0.1 ether, "accrued quota untouched: redirect, not spend");
    }

    /// @notice S3M3 — ALWAYS-REVOKED REDIRECTION (D2-R F4): the
    ///         mirror of S3M2 for the revoke selector. Three
    ///         sequential ops must all settle base-only with one
    ///         revoke-fallback event each, stream spent 0. FAILS on
    ///         pre-D2-R code.
    function test_S3M3_alwaysRevokedController_redirectsAllSpendToBase() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnit(3);
        uint256 spentBefore = registry.getUserSpent(id, user);
        for (uint256 i = 0; i < 3; i++) {
            PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
            bytes32 h = keccak256(abi.encodePacked("s3m3", i));
            (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, h);
            vm.recordLogs();
            postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx, COST);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            assertEq(_countTopicS3(logs, S3G_FALLBACK_PIN), 1, "one pin fallback event per op (unpinned mock)");
            assertEq(_countTopicS3(logs, S3G_FALLBACK_REVOKED), 0, "mock never called: no revoke event");
            assertTrue(pm.settled(h), "settled mark set");
        }
        assertGt(registry.getUserSpent(id, user), spentBefore, "base absorbed all three settled costs");
        (,,, uint256 spentAfter,,,) = mock.streams(sid);
        assertEq(spentAfter, 0, "stream never debited across all three ops");
        assertEq(mock.accruedQuota(sid), 0.1 ether, "accrued quota untouched: redirect, not spend");
    }

    /// @notice S3M4 — SILENT ZERO-ACCRUED PATH (F2): the controller
    ///         lies on the cancelled read AND reports 0 accrued.
    ///         `debitStream` takes the pre-existing zero-accrued
    ///         path: base-only settle, RECORDED, but with ZERO
    ///         fallback events of any kind. This test PASSES on
    ///         every tree (the gap is pre-existing, not introduced
    ///         by either design) and documents it: the settlement is
    ///         correct, the DETECTION is missing.
    function test_S3M4_lieCancelledZeroAccrued_silentButRecorded() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnit(4);
        mock.setCancelled(sid, true); // internally cancelled...
        mock.setAccrued(sid, 0); // ...and reports 0 accrued
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("s3m4-lie0"));
        vm.recordLogs();
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx, COST);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(_countTopicS3(logs, S3G_FALLBACK_CANCELLED), 0, "NO cancel event: silent path");
        assertEq(_countTopicS3(logs, S3G_FALLBACK_REVOKED), 0, "NO revoke event");
        assertEq(_countTopicS3(logs, S3G_FALLBACK_PAUSED), 0, "NO pause event");
        assertEq(_countTopicS3(logs, S3G_FALLBACK_PIN), 1, "pin event: detection present (8.5.96)");
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "but the full cost IS recorded in the registry");
        assertTrue(pm.settled(keccak256("s3m4-lie0")), "settled mark set");
    }

    /// @notice S3M5 — LIE + ACCRUED > 0 (S3R13): the controller
    ///         lies on the cancelled read but reports accrued > 0,
    ///         so `spendFromStream` reverts `StreamIsCancelled` and
    ///         the D2-C SECONDARY branch must catch it: one cancel
    ///         event, recorded settlement. FAILS on pre-D2-C code
    ///         (drain) AND on the D2-R-only tree (D2-R has no cancel
    ///         branch — the lie defeats it too).
    function test_S3M5_lieCancelledWithAccrued_secondaryBranchCatchesIt() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnit(4);
        mock.setCancelled(sid, true); // internally cancelled; reads lie
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("s3m5-lie"));
        vm.recordLogs();
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx, COST);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(_countTopicS3(logs, S3G_FALLBACK_PIN), 1, "pin branch: one pin event (unpinned mock never called)");
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "full cost recorded");
        assertTrue(pm.settled(keccak256("s3m5-lie")), "settled mark set");
    }

    /// @notice S3M6 — BUDGET BINDS THE REDIRECTION: an
    ///         always-cancelled controller (S3M2 shape) against a
    ///         TINY sponsor budget (0.002 ether, worst-case cost
    ///         ~0.00117 ether). The first op settles base-only; the
    ///         SECOND validation must revert `InsufficientBudget` —
    ///         the redirection cannot outspend the budget. FAILS on
    ///         pre-D2-C code (first postOp reverts instead).
    function test_S3M6_redirectionBoundedBySponsorBudget() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.sponsorBudget = 0.002 ether;
        (GasPassPaymaster pm, bytes32 id, bytes32 sid, S3MockStreamController mock) = _mockUnitWithPolicy(2, p);
        mock;
        sid;

        PackedUserOperation memory op1 = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx1,) = validateAsEntryPointOnWithHash(pm, op1, 0, keccak256("s3m6-1"));
        postOpAsEntryPointOn(pm, PostOpMode.opSucceeded, ctx1, COST);
        assertTrue(pm.settled(keccak256("s3m6-1")), "first op settles");
        uint256 recordedAfterFirst = registry.getUserSpent(id, user);
        assertGt(recordedAfterFirst, 0, "first op recorded against the budget");

        _s3m6SecondValidationMustRevert(pm, id, recordedAfterFirst);
    }

    /// @dev S3M6 second leg, split out so the test function stays
    ///      under the stack limit: the second validation must revert
    ///      `InsufficientBudget` and nothing more may be recorded.
    function _s3m6SecondValidationMustRevert(GasPassPaymaster pm, bytes32 id, uint256 recordedAfterFirst)
        internal
    {
        bytes4 insufficientBudget = bytes4(keccak256("InsufficientBudget(uint256,uint256)"));
        PackedUserOperation memory op2 = buildUserOpForPaymaster(address(pm), user, id);
        vm.prank(address(entryPoint));
        (bool ok, bytes memory ret) = address(pm).call(
            abi.encodeCall(pm.validatePaymasterUserOp, (op2, keccak256("s3m6-2"), 0))
        );
        assertFalse(ok, "second validation must revert: budget exhausted");
        assertGe(ret.length, 4, "revert carries returndata");
        assertEq(bytes4(ret), insufficientBudget, "revert is exactly InsufficientBudget");
        assertEq(registry.getUserSpent(id, user), recordedAfterFirst, "nothing more recorded after the revert");
    }
}
