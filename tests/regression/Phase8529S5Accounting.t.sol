// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {Phase8528S6Obs1Test} from "./Phase8528S6Obs1.t.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Minimal interface: defender total-spent read (SelfDefendingController
///         and the GasBurningPostOpDefender wrapper both answer it; the wrapper
///         forwards unknown selectors to the real defender).
interface IDefTotal {
    function getTotalSpent() external view returns (uint256);
}

/// @notice Phase 8.5.29, Sergeant 5 (Task E — Accounting Presentation).
///         Verification harness for the SEPARATE reporting of
///         (a) realised gas cost vs (b) reserved maximum postOp cost,
///         under owner decision 5 (reserve-at-limit accounting ACCEPTED,
///         with separate realised/reserved reporting).
///
///         Spec (see ACCOUNTING_PRESENTATION_REPORT.md §2 for the full
///         definitions, sources and units):
///           realisedCostWei  = UserOperationEvent.actualGasCost (EP final
///                              charge, wei) == deposit delta, == chargeTrue
///                              (funding ledger) within +/-delta.
///           reservedCostWei  = SpendSettled.postOpGasReserveCost
///                              = ctx.postOpGasReserve * fee
///                              (= 650,000 gas * fee at the floor).
///           settledCostWei   = SpendSettled.actualGasCost (pre-postOp)
///                              + postOpGasReserveCost
///                              == streamPortion + basePortion.
///           realisedPostOpShare = UOE - pre (EP postOp share, gas).
///           unspentReserveGas   = 650,000 - realisedPostOpShare (gas).
///           Identity: realised + unspentReserve == settledCost.
///           Identity: pre + reserved == settledCost.
///           Identity: streamPortion + basePortion == settledCost (exactly).
///
///         OUTCOME-AGNOSTIC design: the harness does NOT pre-decide
///         whether a case settles or drains. It observes the bundle logs
///         and branches:
///           - nSpend == 1  -> SETTLED: all identities above must hold
///             EXACTLY (wei-exact, no tolerance) except the funding
///             reconstruction, which must hold within +/-delta
///             (FUNDING_DELTA = 0.001 ether).
///           - nSpend == 0 AND nPostOpReason == 1 -> DRAIN (postOp
///             reverted, R-23 open on the baseline tree): the deposit
///             is still charged the full UOE cost, NOTHING is recorded
///             anywhere (quota 0, funding 0, defender 0), and SHORT_obs
///             rises by exactly the charge. The realised cost is the
///             UOE charge; the reserved/recorded cost is 0; the
///             unrecorded amount is the UOE charge.
///           - anything else (nSpend > 1, nSpend == 0 without a revert
///             reason, ...) -> HARD FAIL (double-settlement guard).
///         The SAME binary therefore runs on the baseline tree (HEAD
///         0cc4246: cancel/revoke drain) and on the D2-C/D2-R candidate
///         tree (cancel/revoke settle base-only), and the per-case
///         OUTCOME is reported, not assumed.
///
///         Cases (all 1 gwei unless noted):
///           ACCT-01 honest stream-linked, stream absorbs all
///           ACCT-02 V2 pause in-bundle (D2-P fallback, base-only)
///           ACCT-03 pause BEFORE handleOps (D1, base-only)
///           ACCT-04 cancel in-bundle (baseline: DRAIN; D2-C: settles)
///           ACCT-05 cancel BEFORE handleOps (base-only settle)
///           ACCT-06 spender-revoke in-bundle (baseline: DRAIN; D2-R: settles)
///           ACCT-07 policy revoked BEFORE handleOps (blocked: NO charge)
///           ACCT-08 opReverted (execution reverts, postOp settles)
///           ACCT-09 burning-defender (200k gas/call burn in postOp)
///           ACCT-10 V2 pause in-bundle at 10 gwei (fee scaling)
///           ACCT-11 partial split (stream accrued 500,000 gwei < settled)
///           ACCT-12 warm sequential honest ops (SEQ-0 cold + SEQ-1 warm)
///
///         Investigation ONLY: no production code is touched; this file
///         lives only in the 8529-accounting worktree and is never committed.
contract Phase8529S5AccountingTest is Phase8528S6Obs1Test {
    bytes32 internal constant POSTOP_REVERT_TOPIC =
        keccak256("PostOpRevertReason(bytes32,address,uint256,bytes)");
    bytes32 internal constant FALLBACK_PAUSED_TOPIC =
        keccak256("StreamPausedFallbackToBase(bytes32,uint256)");
    bytes32 internal constant FALLBACK_CANCELLED_TOPIC =
        keccak256("StreamCancelledFallbackToBase(bytes32,uint256)");
    bytes32 internal constant FALLBACK_REVOKED_TOPIC =
        keccak256("StreamSpenderRevokedFallbackToBase(bytes32,uint256)");

    // ---- extra observation state (storage, to dodge stack-too-deep) ----
    int256 internal _shortBefore;
    address internal _defAddr;
    uint256 internal _defTotalBefore;
    uint256 internal _nSpend;
    uint256 internal _nPostOpReason;
    uint256 internal _nFbPaused;
    uint256 internal _nFbCancelled;
    uint256 internal _nFbRevoked;
    uint256 internal _outcome; // 1 = settled, 0 = drain, 2 = blocked
    uint256 internal _defDelta;

    // Minimal interface: defender total-spent read (SelfDefendingController
    // and the GasBurningPostOpDefender wrapper both answer it; the wrapper
    // forwards unknown selectors to the real defender).
    // (IDefTotal is declared at file level above the contract.)

    function _snapShort(address pm) internal {
        _shortBefore = GasPassPaymaster(payable(pm)).shortObserved();
    }

    function _snapDef(address defAddr) internal {
        _defAddr = defAddr;
        _defTotalBefore = IDefTotal(defAddr).getTotalSpent();
    }

    function _countTopics(Vm.Log[] memory logs, bytes32 victimHash) internal {
        _nSpend = 0;
        _nPostOpReason = 0;
        _nFbPaused = 0;
        _nFbCancelled = 0;
        _nFbRevoked = 0;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == SPEND_TOPIC) {
                if (logs[i].topics[3] == victimHash) _nSpend++;
            } else if (logs[i].topics[0] == POSTOP_REVERT_TOPIC) {
                _nPostOpReason++;
            } else if (logs[i].topics[0] == FALLBACK_PAUSED_TOPIC) {
                _nFbPaused++;
            } else if (logs[i].topics[0] == FALLBACK_CANCELLED_TOPIC) {
                _nFbCancelled++;
            } else if (logs[i].topics[0] == FALLBACK_REVOKED_TOPIC) {
                _nFbRevoked++;
            }
        }
    }

    /// @dev Observe ONE victim op after handleOps. `_takeSnap` must have
    ///      run before handleOps, `_parse` must have run on `logs`, and the
    ///      caller passes the SAME recorded logs (getRecordedLogs is only
    ///      read once, in the runner). `expectedMode`:
    ///      0 = opSucceeded, 1 = opReverted, 255 = don't care (drain path
    ///      has no mode). Emits uniform `<TAG> ...` log lines for the
    ///      off-chain Python verifier.
    function _observe(string memory tag, uint256 fee, bytes32 victimHash, uint256 expectedMode, Vm.Log[] memory logs)
        internal
    {
        _observeWithDefender(tag, fee, victimHash, expectedMode, logs, true);
    }

    function _observeWithDefender(
        string memory tag,
        uint256 fee,
        bytes32 victimHash,
        uint256 expectedMode,
        Vm.Log[] memory logs,
        bool checkDefender
    ) internal {
        // NOTE: _parse was already called by the runner on these same logs,
        // so _o holds the victim UOE + SpendSettled fields.
        _countTopics(logs, victimHash);
        _o.chargeTrue = GasPassPaymaster(payable(_snap.pm)).settledSpent() - _snap.spent;
        _o.depDelta = _snap.dep - entryPoint.balanceOf(_snap.pm);
        _o.regDelta = registry.getUserSpent(_snap.pid, address(ownerAccount)) - _snap.reg;
        _o.streamSpentDelta = GasStreamController(_snap.sc).getStream(_snap.sid).spent - _snap.streamSpent;
        _o.shortAfter = GasPassPaymaster(payable(_snap.pm)).shortObserved();
        _defDelta = IDefTotal(_defAddr).getTotalSpent() - _defTotalBefore;

        if (_nSpend == 1) {
            _outcome = 1;
            _assertSettled(tag, fee, victimHash, expectedMode, checkDefender);
        } else if (_nSpend == 0 && _nPostOpReason == 1) {
            _outcome = 0;
            _assertDrain(tag, fee, victimHash);
        } else {
            emit log_named_uint(string.concat(tag, " UNEXPECTED nSpend"), _nSpend);
            emit log_named_uint(string.concat(tag, " UNEXPECTED nPostOpReason"), _nPostOpReason);
            fail("unexpected settlement outcome: neither settled (nSpend==1) nor drain (nSpend==0, 1 revert reason)");
        }
        _logAcct(tag, fee);
    }

    function _assertSettled(string memory tag, uint256 fee, bytes32 victimHash, uint256 expectedMode, bool checkDefender)
        internal
    {
        assertEq(_o.depDelta, _o.uoe, "settled: deposit delta must equal victim UOE actualGasCost");
        assertEq(_o.streamPortion + _o.basePortion, _o.pre + _o.reserve, "settled: stream+base == pre+reserve");
        assertEq(_o.regDelta, _o.basePortion, "settled: registry records basePortion");
        // R-23 F-C: on a pause/cancel/revoke fallback the stream
        // portion is 0 but debitFallback consumes min(settled,
        // accrued) of quota; rig accrual (0.1 ether) exceeds every
        // settled amount here, so the delta equals basePortion.
        uint256 expectedStreamDelta = _o.streamPortion
            + ((_nFbPaused + _nFbCancelled + _nFbRevoked) > 0 ? _o.basePortion : 0);
        assertEq(
            _o.streamSpentDelta,
            expectedStreamDelta,
            "settled: stream spent delta == streamPortion + F-C fallback debit"
        );
        if (checkDefender) {
            assertEq(_defDelta, _o.streamPortion + _o.basePortion, "settled: defender records settledCost");
        } else {
            // Burning-defender case: recordSpend is called with a 60k gas
            // cap while the wrapper burns 200k gas, so the best-effort
            // defender report is skipped (DefenderReportFailed) and the
            // monitoring copy stays 0. Quota + funding still settle
            // exactly; the defender copy is non-additive by design.
            assertEq(_defDelta, 0, "settled-burning: defender report skipped by gas cap");
        }
        assertTrue(GasPassPaymaster(payable(_snap.pm)).settled(victimHash), "settled: settled mark must be true");
        // Realised + unspent reserve == settledCost (the Task E identity).
        // Units: epPostOpShare is WEI; divide by the fee for GAS.
        assertGe(_o.uoe, _o.pre, "settled: UOE >= pre (EP postOp share non-negative)");
        uint256 epPostOpShare = _o.uoe - _o.pre;
        uint256 epPostOpShareGas = epPostOpShare / fee;
        uint256 reserveGas = _o.reserve / fee;
        assertEq(reserveGas, 650_000, "settled: reserve must be the 650,000-gas floor");
        assertGe(reserveGas, epPostOpShareGas, "settled: reserve >= realised postOp share");
        uint256 unspentReserve = _o.reserve - epPostOpShare;
        assertEq(_o.uoe + unspentReserve, _o.streamPortion + _o.basePortion, "settled: realised + unspent == settled");
        // Funding reconstruction within +/-delta (0.001 ether).
        int256 fundingResidual = int256(_o.chargeTrue) - int256(_o.uoe);
        assertGe(fundingResidual, -int256(0.001 ether), "settled: funding residual >= -delta");
        assertLe(fundingResidual, int256(0.001 ether), "settled: funding residual <= +delta");
        assertGe(_o.shortAfter, -int256(0.001 ether), "settled: SHORT_obs >= -delta");
        assertLe(_o.shortAfter, int256(0.001 ether), "settled: SHORT_obs <= +delta");
        if (expectedMode != 255) {
            assertEq(_o.mode, expectedMode, "settled: unexpected PostOpMode");
        }
        tag;
    }

    function _assertDrain(string memory tag, uint256 fee, bytes32 victimHash) internal {
        assertGt(_o.uoe, 0, "drain: victim must be charged (UOE > 0)");
        assertEq(_o.depDelta, _o.uoe, "drain: deposit delta must equal victim UOE actualGasCost");
        assertEq(_o.chargeTrue, 0, "drain: funding ledger must not move (settledSpent unchanged)");
        assertEq(_o.regDelta, 0, "drain: registry must record nothing");
        assertEq(_o.streamSpentDelta, 0, "drain: stream must record nothing");
        assertEq(_defDelta, 0, "drain: defender must record nothing");
        assertEq(
            _o.shortAfter - _shortBefore, int256(_o.uoe), "drain: SHORT_obs must rise by exactly the charge"
        );
        assertFalse(GasPassPaymaster(payable(_snap.pm)).settled(victimHash), "drain: settled mark must be false");
        // No SpendSettled fields exist on this path: pre/reserve/stream/base are 0 by parse default.
        assertEq(_o.pre, 0, "drain: no pre-postOp value (no SpendSettled)");
        assertEq(_o.reserve, 0, "drain: no reserve recorded (no SpendSettled)");
        assertEq(_o.streamPortion + _o.basePortion, 0, "drain: no quota recorded");
        tag;
        fee;
    }

    function _logAcct(string memory tag, uint256 fee) internal {
        emit log_named_uint(string.concat(tag, " outcome (1=settled,0=drain)"), _outcome);
        emit log_named_uint(string.concat(tag, " feeWeiPerGas"), fee);
        emit log_named_uint(string.concat(tag, " uoe (wei)"), _o.uoe);
        emit log_named_uint(string.concat(tag, " pre-postOp actualGasCost (wei)"), _o.pre);
        emit log_named_uint(string.concat(tag, " reserve (wei)"), _o.reserve);
        emit log_named_uint(string.concat(tag, " settled=stream+base (wei)"), _o.streamPortion + _o.basePortion);
        emit log_named_uint(string.concat(tag, " streamPortion (wei)"), _o.streamPortion);
        emit log_named_uint(string.concat(tag, " basePortion (wei)"), _o.basePortion);
        emit log_named_uint(string.concat(tag, " chargeTrue=dSettledSpent (wei)"), _o.chargeTrue);
        emit log_named_uint(string.concat(tag, " depositDelta (wei)"), _o.depDelta);
        emit log_named_uint(string.concat(tag, " registryDelta (wei)"), _o.regDelta);
        emit log_named_uint(string.concat(tag, " streamSpentDelta (wei)"), _o.streamSpentDelta);
        emit log_named_uint(string.concat(tag, " defenderDelta (wei)"), _defDelta);
        emit log_named_int(string.concat(tag, " SHORT_obs after (wei)"), _o.shortAfter);
        emit log_named_int(string.concat(tag, " SHORT_obs before (wei)"), _shortBefore);
        emit log_named_uint(string.concat(tag, " nSpend"), _nSpend);
        emit log_named_uint(string.concat(tag, " nPostOpReason"), _nPostOpReason);
        emit log_named_uint(string.concat(tag, " nFallbackPaused"), _nFbPaused);
        emit log_named_uint(string.concat(tag, " nFallbackCancelled"), _nFbCancelled);
        emit log_named_uint(string.concat(tag, " nFallbackRevoked"), _nFbRevoked);
        if (_outcome == 1) {
            emit log_named_int(
                string.concat(tag, " excess=settled-uoe (wei)"),
                int256(_o.streamPortion + _o.basePortion) - int256(_o.uoe)
            );
            emit log_named_int(
                string.concat(tag, " fundingResidual=chargeTrue-uoe (wei)"),
                int256(_o.chargeTrue) - int256(_o.uoe)
            );
            emit log_named_uint(
                string.concat(tag, " unspentReserve=reserve-(uoe-pre) (wei)"), _o.reserve - (_o.uoe - _o.pre)
            );
            emit log_named_uint(string.concat(tag, " unrecorded (wei)"), 0);
        } else {
            emit log_named_uint(string.concat(tag, " unrecorded (wei)"), _o.uoe);
            emit log_named_int(
                string.concat(tag, " fundingResidual=chargeTrue-uoe (wei)"),
                int256(_o.chargeTrue) - int256(_o.uoe)
            );
        }
    }

    // ---- shared runners ----

    function _runSingleVictim(string memory tag, uint256 fee, uint256 expectedMode) internal {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _snapShort(address(paymaster));
        _snapDef(address(defender));
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _parse(logs, address(paymaster), hash);
        _observe(tag, fee, hash, expectedMode, logs);
    }

    function _runBundleVictim(
        string memory tag,
        PackedUserOperation memory triggerOp,
        uint256 fee,
        uint256 expectedMode
    ) internal {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, fee);
        bytes32 hash2 = _userOpHash(op2);
        _snapShort(address(paymaster));
        _snapDef(address(defender));
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = triggerOp;
        ops[1] = op2;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _parse(logs, address(paymaster), hash2);
        _observe(tag, fee, hash2, expectedMode, logs);
    }

    // ---- ACCT-01: honest stream-linked ----
    function test_ACCT01_honestStream_1gwei() public {
        _runSingleVictim("ACCT-01-HONEST", 1 gwei, 0);
    }

    // ---- ACCT-02: V2 pause in-bundle ----
    function test_ACCT02_pauseInBundle_1gwei() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        _runBundleVictim("ACCT-02-PAUSE-BUNDLE", _pauseTriggerOp(nonce0, 1 gwei), 1 gwei, 0);
    }

    // ---- ACCT-03: pause BEFORE handleOps ----
    function test_ACCT03_pauseBeforeHandleOps_1gwei() public {
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        assertTrue(stream2.getStream(streamId2).paused, "stream paused before handleOps");
        _runSingleVictim("ACCT-03-PAUSE-BEFORE", 1 gwei, 0);
    }

    // ---- ACCT-04: cancel in-bundle (baseline: DRAIN; D2-C: settles) ----
    function test_ACCT04_cancelInBundle_1gwei() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        _runBundleVictim("ACCT-04-CANCEL-BUNDLE", _cancelTriggerOp(nonce0, 1 gwei), 1 gwei, 255);
    }

    // ---- ACCT-05: cancel BEFORE handleOps (base-only settle) ----
    function test_ACCT05_cancelBeforeHandleOps_1gwei() public {
        vm.prank(address(ownerAccount));
        stream2.cancelStream(streamId2);
        assertTrue(stream2.isStreamCancelled(streamId2), "stream cancelled before handleOps");
        _runSingleVictim("ACCT-05-CANCEL-BEFORE", 1 gwei, 0);
    }

    // ---- ACCT-06: spender-revoke in-bundle (baseline: DRAIN; D2-R: settles) ----
    function test_ACCT06_spenderRevokeInBundle_1gwei() public {
        bytes memory revokeCall = _execCalldata(
            address(stream2),
            abi.encodeWithSelector(GasStreamController.setSpender.selector, address(paymaster), false)
        );
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _buildPlainOp(address(ownerAccount), nonce0, revokeCall, 300_000, 1 gwei);
        _runBundleVictim("ACCT-06-REVOKE-BUNDLE", op1, 1 gwei, 255);
    }

    // ---- ACCT-07: policy revoked BEFORE handleOps (blocked: NO charge) ----
    function test_ACCT07_policyRevokedBeforeHandleOps_1gwei() public {
        registry.revokePolicy(policyId);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, 1 gwei);
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        assertFalse(_tryHandleOps(ops), "handleOps reverts on revoked policy");
        assertEq(_deposit(), depBefore, "blocked: deposit UNCHANGED");
        assertEq(paymaster.settledSpent(), spentBefore, "blocked: funding ledger UNCHANGED");
        assertEq(_nonce(address(ownerAccount)), nonce0, "blocked: nonce NOT consumed");
        emit log_named_uint("ACCT-07-POLICY-REVOKED outcome (1=settled,0=drain)", 2);
        emit log_named_uint("ACCT-07-POLICY-REVOKED feeWeiPerGas", 1 gwei);
        emit log_named_uint("ACCT-07-POLICY-REVOKED uoe (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED pre-postOp actualGasCost (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED reserve (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED settled=stream+base (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED streamPortion (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED basePortion (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED chargeTrue=dSettledSpent (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED depositDelta (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED registryDelta (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED streamSpentDelta (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED defenderDelta (wei)", 0);
        emit log_named_uint("ACCT-07-POLICY-REVOKED unrecorded (wei)", 0);
    }

    // ---- ACCT-08: opReverted ----
    function test_ACCT08_opReverted_1gwei() public {
        uint256 fee = 1 gwei;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildRevertingVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _snapShort(address(paymaster));
        _snapDef(address(defender));
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _parse(logs, address(paymaster), hash);
        assertFalse(_o.success, "reverting op must report success=false");
        _observe("ACCT-08-OPREVERTED", fee, hash, 1, logs);
    }

    // ---- ACCT-09: burning-defender ----
    function test_ACCT09_burningDefender_1gwei() public {
        uint256 fee = 1 gwei;
        _makeBurningUnit();
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOpFor(address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _snapShort(address(pmB));
        _snapDef(address(burnDef));
        _takeSnap(address(pmB), idB, address(scB), sidB);
        burnDef.setBurnEnabled(true);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _parse(logs, address(pmB), hash);
        burnDef.setBurnEnabled(false);
        assertTrue(_o.success, "victim must succeed");
        _observeWithDefender("ACCT-09-BURNING-DEFENDER", fee, hash, 0, logs, false);
    }

    // ---- ACCT-10: V2 pause in-bundle at 10 gwei (fee scaling) ----
    function test_ACCT10_pauseInBundle_10gwei() public {
        uint256 nonce0 = _nonce(address(ownerAccount));
        _runBundleVictim("ACCT-10-PAUSE-BUNDLE-10GWEI", _pauseTriggerOp(nonce0, 10 gwei), 10 gwei, 0);
    }

    // ---- ACCT-11: partial split (stream accrued 500,000 gwei < settled) ----
    GasPassPaymaster internal pmP;
    bytes32 internal idP;
    GasStreamController internal scP;
    bytes32 internal sidP;
    SelfDefendingController internal defP;

    function _makePartialUnit() internal {
        defP = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        scP = new GasStreamController(address(ownerAccount), address(registry));
        pmP = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defP), address(scP), address(this), guardian, 900
        );
        vm.deal(address(pmP), 100 ether);
        pmP.depositToEntryPoint(10 ether);
        idP = defP.policyId();
        vm.prank(address(ownerAccount));
        // Rate 100,000 gwei/s; warp 5 s + checkpoint => accrued 500,000 gwei.
        sidP = scP.createStream(
            idP, address(ownerAccount), 100_000 gwei, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scP.setSpender(address(pmP), true);
        pmP.setStream(idP, address(ownerAccount), sidP);
        vm.warp(block.timestamp + 5);
        scP.checkpointStream(sidP);
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(pmP);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, idP, "partial unit preview went stale");
        registry.authorizeUser(idP, address(ownerAccount), 0);
        registry.activatePolicy(idP);
        pmP.setPolicyAllowed(idP, true);
    }

    function test_ACCT11_partialSplit_1gwei() public {
        uint256 fee = 1 gwei;
        _makePartialUnit();
        uint256 accruedBefore = scP.accruedQuota(sidP);
        emit log_named_uint("ACCT-11-PARTIAL-SPLIT streamAvailableBefore (wei)", accruedBefore);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOpFor(address(pmP), address(ownerAccount), idP, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _snapShort(address(pmP));
        _snapDef(address(defP));
        _takeSnap(address(pmP), idP, address(scP), sidP);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _parse(logs, address(pmP), hash);
        assertTrue(_o.success, "victim must succeed");
        _observe("ACCT-11-PARTIAL-SPLIT", fee, hash, 0, logs);
        // The point of this case: BOTH portions strictly positive.
        assertGt(_o.streamPortion, 0, "partial: streamPortion > 0");
        assertGt(_o.basePortion, 0, "partial: basePortion > 0");
        assertEq(_o.streamPortion, accruedBefore, "partial: stream absorbs exactly its accrued quota");
    }

    // ---- ACCT-12: warm sequential honest ops (cold SEQ-0 + warm SEQ-1) ----
    function test_ACCT12_warmSequential_1gwei() public {
        uint256 fee = 1 gwei;
        for (uint256 i = 0; i < 2; i++) {
            uint256 nonce0 = _nonce(address(ownerAccount));
            PackedUserOperation memory op =
                _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
            bytes32 hash = _userOpHash(op);
            _snapShort(address(paymaster));
            _snapDef(address(defender));
            _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
            vm.recordLogs();
            PackedUserOperation[] memory ops = new PackedUserOperation[](1);
            ops[0] = op;
            _handleOps(ops);
            Vm.Log[] memory logs = vm.getRecordedLogs();
            _parse(logs, address(paymaster), hash);
            assertTrue(_o.success, "op must succeed");
            if (i == 0) {
                _observe("ACCT-12-WARM-SEQ-0", fee, hash, 0, logs);
            } else {
                _observe("ACCT-12-WARM-SEQ-1", fee, hash, 0, logs);
            }
        }
    }
}
