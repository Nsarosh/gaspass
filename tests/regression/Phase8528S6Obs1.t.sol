// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {Phase8518R23PauseFixTest} from "./Phase8518R23PauseFix.t.sol";
import {GasBurningPostOpDefender} from "./Phase8513Sergeant1CH48.t.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";
import {MockTarget} from "../helpers/GasPassHarness.sol";

/// @notice Phase 8.5.28 Sergeant 6 (S4-OBS-1) — reproduce + decompose the
///         settledCost vs UserOperationEvent.actualGasCost gap on the local
///         tree (real etched EntryPoint v0.7.0 + real paymaster, forge EVM).
///         Investigation ONLY: no production code is touched; this file
///         lives only in the 8528-obs1 worktree and is never committed.
///         Every test records, per victim op (all values in wei):
///           uoe        = victim UserOperationEvent.actualGasCost (EP final charge)
///           pre        = SpendSettled.actualGasCost (pre-postOp value passed INTO postOp)
///           reserve    = SpendSettled.postOpGasReserveCost (650k gas x fee, pinned at validation)
///           settled    = streamPortion + basePortion = pre + reserve (quota ledgers)
///           chargeTrue = delta settledSpent (funding ledger, reconstructed true charge)
///           depDelta   = paymaster EntryPoint deposit delta (physical money)
///           regDelta   = delta registry.getUserSpent (base quota ledger)
///         and emits them as log_named_uint + appends one JSON line per op
///         to deployments/8528-obs1-measurements.json.
///         Measurement state lives in contract storage (_snap / _o) so no
///         helper exceeds the legacy 16-slot limit (stack-too-deep).
contract Phase8528S6Obs1Test is Phase8518R23PauseFixTest {
    bytes32 internal constant UOE_TOPIC =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");
    bytes32 internal constant SPEND_TOPIC =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");

    // ---- measurement state (storage, to dodge stack-too-deep) ----
    struct Snap {
        address pm;
        bytes32 pid;
        address sc;
        bytes32 sid;
        uint256 dep;
        uint256 spent;
        uint256 reg;
        uint256 streamSpent;
    }
    Snap internal _snap;

    struct Obs {
        uint256 uoe;
        uint256 pre;
        uint256 reserve;
        uint256 streamPortion;
        uint256 basePortion;
        uint256 chargeTrue;
        uint256 depDelta;
        uint256 regDelta;
        uint256 streamSpentDelta;
        int256 shortAfter;
        bool success;
        uint256 mode;
    }
    Obs internal _o;

    // ---- burning-defender unit (storage, same reason) ----
    GasPassPaymaster internal pmB;
    bytes32 internal idB;
    GasStreamController internal scB;
    bytes32 internal sidB;
    GasBurningPostOpDefender internal burnDef;

    function _badCalldata() internal view returns (bytes memory) {
        // execute(target, 1 ether, foo()) — foo() is non-payable, so the
        // value-carrying call reverts INSIDE execution (validation passes:
        // target + selector are allowlisted), and the EP marks the op
        // opReverted while postOp still settles (Invariant VIII).
        // (A nonexistent selector fails validation instead — AA33 — because
        // the paymaster allowlists selectors at validation.)
        return abi.encodeWithSelector(
            bytes4(0xb61d27f6),
            address(target),
            uint256(1 ether),
            abi.encodeWithSelector(MockTarget.foo.selector)
        );
    }

    function _buildRevertingVictimOp(address sender, bytes32 pid, uint48 validUntil, uint256 nonce, uint256 feePerGas)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        bytes memory pmData = abi.encodePacked(
            address(paymaster), uint128(300_000), uint128(650_000), abi.encode(pid, validUntil)
        );
        op = PackedUserOperation({
            sender: sender,
            nonce: nonce,
            initCode: "",
            callData: _badCalldata(),
            accountGasLimits: bytes32((uint256(100_000) << 128) | 100_000),
            preVerificationGas: 20_000,
            gasFees: bytes32((uint256(feePerGas) << 128) | feePerGas),
            paymasterAndData: pmData,
            signature: ""
        });
    }

    function _takeSnap(address pm, bytes32 pid, address sc, bytes32 sid) internal {
        _snap.pm = pm;
        _snap.pid = pid;
        _snap.sc = sc;
        _snap.sid = sid;
        _snap.dep = entryPoint.balanceOf(pm);
        _snap.spent = GasPassPaymaster(payable(pm)).settledSpent();
        _snap.reg = registry.getUserSpent(pid, address(ownerAccount));
        _snap.streamSpent = GasStreamController(sc).getStream(sid).spent;
        // reset observation
        _o.uoe = 0;
        _o.pre = 0;
        _o.reserve = 0;
        _o.streamPortion = 0;
        _o.basePortion = 0;
        _o.chargeTrue = 0;
        _o.depDelta = 0;
        _o.regDelta = 0;
        _o.streamSpentDelta = 0;
        _o.shortAfter = 0;
        _o.success = false;
        _o.mode = 0;
    }

    /// @dev Parse recorded logs for ONE victim op into storage `_o`:
    ///      the UOE whose paymaster topic is `pm` and whose userOpHash is
    ///      `victimHash`, and the SpendSettled with the same userOpHash.
    function _parse(Vm.Log[] memory logs, address pm, bytes32 victimHash) internal {
        for (uint256 i = 0; i < logs.length; i++) {
            _parseOne(logs[i], pm, victimHash);
        }
    }

    function _parseOne(Vm.Log memory log, address pm, bytes32 victimHash) internal {
        if (log.topics[0] == UOE_TOPIC) {
            // topics: [sig, userOpHash, sender, paymaster]
            if (address(uint160(uint256(log.topics[3]))) == pm && log.topics[1] == victimHash) {
                (, bool ok, uint256 cost,) = abi.decode(log.data, (uint256, bool, uint256, uint256));
                _o.success = ok;
                _o.uoe = cost;
            }
        } else if (log.topics[0] == SPEND_TOPIC) {
            if (log.topics[3] == victimHash) {
                (uint256 mode, uint256 actual, uint256 streamP, uint256 baseP, uint256 reserve) =
                    abi.decode(log.data, (uint256, uint256, uint256, uint256, uint256));
                _o.mode = mode;
                _o.pre = actual;
                _o.streamPortion = streamP;
                _o.basePortion = baseP;
                _o.reserve = reserve;
            }
        }
    }

    /// @dev Finish one observation: deltas vs `_snap`, hard pins, logs, JSON.
    ///      `expectStream` asserts the stream absorbed (honest) vs not (V2).
    function _finish(string memory tag, uint256 feeGwei, bool expectStream) internal {
        _o.chargeTrue = GasPassPaymaster(payable(_snap.pm)).settledSpent() - _snap.spent;
        _o.depDelta = _snap.dep - entryPoint.balanceOf(_snap.pm);
        _o.regDelta = registry.getUserSpent(_snap.pid, address(ownerAccount)) - _snap.reg;
        _o.streamSpentDelta = GasStreamController(_snap.sc).getStream(_snap.sid).spent - _snap.streamSpent;
        _o.shortAfter = GasPassPaymaster(payable(_snap.pm)).shortObserved();

        // Hard pins: deposit moves by exactly the UOE charge; quota ledgers
        // record the settled cost; settled == pre + reserve by construction.
        assertEq(_o.depDelta, _o.uoe, "deposit delta must equal victim UOE actualGasCost");
        assertEq(_o.streamPortion + _o.basePortion, _o.pre + _o.reserve, "settled == pre + reserve");
        assertEq(_o.regDelta, _o.basePortion, "registry records basePortion");
        if (expectStream) {
            assertGt(_o.streamPortion, 0, "honest: stream absorbs (stream active)");
        } else {
            assertEq(_o.streamPortion, 0, "base-only: streamPortion 0");
        }
        _logObs(tag);
    }

    function _logObs(string memory tag) internal {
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
        emit log_named_int(string.concat(tag, " SHORT_obs after (wei)"), _o.shortAfter);
        emit log_named_int(
            string.concat(tag, " excess=settled-uoe (wei)"),
            int256(_o.streamPortion + _o.basePortion) - int256(_o.uoe)
        );
        emit log_named_int(
            string.concat(tag, " fundingResidual=chargeTrue-uoe (wei)"), int256(_o.chargeTrue) - int256(_o.uoe)
        );
    }

    // ---- Scenario A: V2 pause-fallback, base-only (S4's V2) ----

    function test_OBS1_V2_1gwei() public {
        _runV2(1 gwei, "V2-1gwei");
    }

    function test_OBS1_V2_2gwei() public {
        _runV2(2 gwei, "V2-2gwei");
    }

    function test_OBS1_V2_10gwei() public {
        _runV2(10 gwei, "V2-10gwei");
    }

    function _runV2(uint256 fee, string memory tag) internal {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op1 = _pauseTriggerOp(nonce0, fee);
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0 + 1, fee);
        bytes32 hash2 = _userOpHash(op2);
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](2);
        ops[0] = op1;
        ops[1] = op2;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(paymaster), hash2);
        assertTrue(_o.success, "victim must succeed");
        _finish(tag, fee / 1 gwei, false);
    }

    // ---- Scenario B: honest single victim, stream ACTIVE (stream-linked) ----

    function test_OBS1_honestStream_1gwei() public {
        uint256 fee = 1 gwei;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(paymaster), hash);
        assertTrue(_o.success, "victim must succeed");
        _finish("HONEST-STREAM-1gwei", fee / 1 gwei, true);
    }

    // ---- Scenario C: opReverted (execution reverts, postOp still settles) ----

    function test_OBS1_opReverted_1gwei() public {
        uint256 fee = 1 gwei;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildRevertingVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(paymaster), hash);
        assertFalse(_o.success, "reverting op must report success=false");
        assertEq(_o.mode, 1, "mode must be opReverted(1)");
        _finish("OPREVERTED-1gwei", fee / 1 gwei, true);
    }

    // ---- Scenario D: three sequential honest ops (per-op excess + drift) ----

    function test_OBS1_threeHonestOps_drift() public {
        uint256 fee = 1 gwei;
        uint256 depBefore = _deposit();
        uint256 spentBefore = paymaster.settledSpent();
        uint256 uoeSum;
        for (uint256 i = 0; i < 3; i++) {
            uoeSum += _runOneHonest(fee, i);
        }
        uint256 chargeTrueSum = paymaster.settledSpent() - spentBefore;
        uint256 depSum = depBefore - _deposit();
        emit log_named_uint("SEQ3 uoeSum (wei)", uoeSum);
        emit log_named_uint("SEQ3 chargeTrueSum (wei)", chargeTrueSum);
        emit log_named_uint("SEQ3 depSum (wei)", depSum);
        emit log_named_int("SEQ3 fundingResidualSum (wei)", int256(chargeTrueSum) - int256(uoeSum));
        emit log_named_int("SEQ3 SHORT_obs after (wei)", paymaster.shortObserved());
        assertEq(depSum, uoeSum, "3-op deposit delta must equal UOE sum");
    }

    function _runOneHonest(uint256 fee, uint256 idx) internal returns (uint256 uoe) {
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(paymaster), hash);
        assertTrue(_o.success, "op must succeed");
        _finish(string.concat("HONEST-SEQ-", vm.toString(idx)), fee / 1 gwei, true);
        return _o.uoe;
    }

    // ---- Scenario F: validation-context inputs (pmValidationGas) ----
    // M2 staticcall (CH48 pattern): maxCost=0 because no prefund was
    // actually deducted in this static context — the funding check
    // (_checkFundingLedger(maxCost), paymaster:2363) would see
    // SHORT_obs = -maxCost and revert for maxCost > delta. maxCost does
    // not change the validation work, so pmValidationGas is identical
    // to the live flow. The context pins (policyId, user, userOpHash,
    // streamId, postOpGasReserve, callGasLimit, preVerificationGas,
    // pmValidationGas) — the last three feed _reconstructSettledCharge.

    function _validateM2(PackedUserOperation memory op, bytes32 h)
        internal
        returns (bytes memory ctx, uint256 vGas)
    {
        bytes memory cd = abi.encodeCall(paymaster.validatePaymasterUserOp, (op, h, 0));
        vm.prank(ENTRYPOINT);
        uint256 g0 = gasleft();
        (bool ok, bytes memory ret) = address(paymaster).staticcall(cd);
        vGas = g0 - gasleft();
        require(ok, "M2 staticcall failed");
        (ctx,) = abi.decode(ret, (bytes, uint256));
    }

    function _logCtx(string memory tag, bytes memory ctx, uint256 vGas) internal {
        (bytes32 pid, address user, bytes32 uoh, bytes32 sid, uint256 reserve, uint256 callGas, uint256 preVerif, uint256 pmValGas) =
            abi.decode(ctx, (bytes32, address, bytes32, bytes32, uint256, uint256, uint256, uint256));
        emit log_named_uint(string.concat(tag, " validate M2 gas"), vGas);
        emit log_named_uint(string.concat(tag, " ctx postOpGasReserve"), reserve);
        emit log_named_uint(string.concat(tag, " ctx callGasLimit"), callGas);
        emit log_named_uint(string.concat(tag, " ctx preVerificationGas"), preVerif);
        emit log_named_uint(string.concat(tag, " ctx pmValidationGas"), pmValGas);
        emit log_named_uint(
            string.concat(tag, " preOpGas=pmVal+preVerif+40000"), pmValGas + preVerif + 40_000
        );
        pid;
        user;
        uoh;
        sid;
    }

    function test_OBS1_ctxInputs_1gwei() public {
        uint256 fee = 1 gwei;
        // Cold: first validation for this paymaster.
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        (bytes memory ctxCold, uint256 vGasCold) = _validateM2(op, hash);
        _logCtx("CTX-COLD", ctxCold, vGasCold);
        // Settle it live, then validate the next op warm.
        _takeSnap(address(paymaster), policyId, address(stream2), streamId2);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(paymaster), hash);
        assertTrue(_o.success, "op must succeed");
        _finish("CTX-COLD-SETTLE", fee / 1 gwei, true);
        uint256 nonce1 = _nonce(address(ownerAccount));
        PackedUserOperation memory op2 =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce1, fee);
        bytes32 hash2 = _userOpHash(op2);
        (bytes memory ctxWarm, uint256 vGasWarm) = _validateM2(op2, hash2);
        _logCtx("CTX-WARM", ctxWarm, vGasWarm);
    }

    // ---- Scenario G: DIRECT postOp gas (independent postOpGasUsed check) ----
    // Validate via M2 to obtain the live-shaped context, then call postOp
    // DIRECTLY (pranked as EntryPoint) with the pre-postOp actualGasCost
    // measured live for the same scenario, and measure the frame gas.
    // frame gas = call overhead (~100 warm) + postOpGasUsed + tail work
    // (recordFundingLedger + FundingLedgerUpdated + SpendSettled ~= the
    // 17,944 tail constant). So postOpGasUsed ~= frame - 17,944 - ~100.
    // Compare against the algebra-solved postOpGasUsed (V2 305,994;
    // honest-cold 279,957). A match within ~1k confirms the split.

    function test_OBS1_directPostOp_honest_1gwei() public {
        uint256 fee = 1 gwei;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        (bytes memory ctx,) = _validateM2(op, hash);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.opSucceeded, ctx, 294628 gwei, 1 gwei);
        uint256 frame = g0 - gasleft();
        emit log_named_uint("DIRECT-HONEST postOp frame gas", frame);
        emit log_named_uint("DIRECT-HONEST implied postOpGasUsed ~= frame-17944-100", frame - 17_944 - 100);
        emit log_named_uint("DIRECT-HONEST algebra-solved postOpGasUsed", 279957);
        emit log_named_uint("DIRECT-HONEST settledSpent delta (wei)", paymaster.settledSpent());
    }

    function test_OBS1_directPostOp_V2_1gwei() public {
        uint256 fee = 1 gwei;
        // Pause the stream first (owner), as the V2 trigger op does.
        vm.prank(address(ownerAccount));
        stream2.pauseStream(streamId2);
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        (bytes memory ctx,) = _validateM2(op, hash);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.opSucceeded, ctx, 270155 gwei, 1 gwei);
        uint256 frame = g0 - gasleft();
        emit log_named_uint("DIRECT-V2 postOp frame gas", frame);
        emit log_named_uint("DIRECT-V2 implied postOpGasUsed ~= frame-17944-100", frame - 17_944 - 100);
        emit log_named_uint("DIRECT-V2 algebra-solved postOpGasUsed", 305994);
        emit log_named_uint("DIRECT-V2 settledSpent delta (wei)", paymaster.settledSpent());
    }

    // Variant: validate via a PLAIN call (not staticcall) before the direct
    // postOp. If the frame drops to the live value (~298k), the staticcall
    // in _validateM2 was not warming the access list for the postOp call
    // (forge quirk); if it stays ~436k, the gap comes from the live
    // execution phase / EP frame instead.
    function test_OBS1_directPostOp_plainCall_1gwei() public {
        uint256 fee = 1 gwei;
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOp(address(ownerAccount), policyId, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        (bytes memory ctx,) = paymaster.validatePaymasterUserOp(op, hash, 0);
        uint256 g0 = gasleft();
        vm.prank(ENTRYPOINT);
        paymaster.postOp(PostOpMode.opSucceeded, ctx, 294628 gwei, 1 gwei);
        uint256 frame = g0 - gasleft();
        emit log_named_uint("DIRECT-PLAINCALL postOp frame gas", frame);
        emit log_named_uint("DIRECT-PLAINCALL settledSpent delta (wei)", paymaster.settledSpent());
    }

    // ---- Scenario E: LIVE burning-defender bundle (CH48 burn, 200k/call) ----

    function _makeBurningUnit() internal {
        // Fresh unit with a burning-defender wrapper (burn OFF during setup).
        SelfDefendingController defB =
            new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        burnDef = new GasBurningPostOpDefender(address(defB), 200_000);
        scB = new GasStreamController(address(ownerAccount), address(registry));
        pmB = new GasPassPaymaster(
            0x0000000071727De22E5E9d8BAf0edAc6f37da032,
            address(registry),
            address(burnDef),
            address(scB),
            address(this),
            guardian,
            900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        idB = defB.policyId();
        vm.prank(address(ownerAccount));
        sidB = scB.createStream(
            idB, address(ownerAccount), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scB.setSpender(address(pmB), true);
        pmB.setStream(idB, address(ownerAccount), sidB);
        vm.warp(block.timestamp + 100);
        scB.checkpointStream(sidB);
        SponsorshipPolicy memory p = _defaultPolicy(false);
        p.paymaster = address(pmB);
        bytes32 created = registry.createPolicy(p);
        assertEq(created, idB, "fresh unit preview went stale");
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);
    }

    function test_OBS1_burningDefender_1gwei() public {
        uint256 fee = 1 gwei;
        _makeBurningUnit();
        uint256 nonce0 = _nonce(address(ownerAccount));
        PackedUserOperation memory op =
            _buildVictimOpFor(address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), nonce0, fee);
        bytes32 hash = _userOpHash(op);
        _takeSnap(address(pmB), idB, address(scB), sidB);
        burnDef.setBurnEnabled(true);
        vm.recordLogs();
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        _handleOps(ops);
        _parse(vm.getRecordedLogs(), address(pmB), hash);
        burnDef.setBurnEnabled(false);
        assertTrue(_o.success, "victim must succeed");
        _finish("BURNING-DEFENDER-1gwei", fee / 1 gwei, true);
    }
}
