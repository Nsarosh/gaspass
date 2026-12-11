// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {
    IGasPassRegistry,
    IGasStreamControllerLib,
    ISelfDefendingControllerLib,
    ISponsorshipReservationLib
} from "../../contracts/GasPassPaymasterLib.sol";
import {PackedUserOperation, PostOpMode} from "../../contracts/IEntryPointV07.sol";

/// @notice Burning-defender wrapper, copied from the CH-48 rig
///         (Phase8513Sergeant1CH48.t.sol / Phase8518C1Measurement):
///         burns `burnGas` on the defender postOp selectors,
///         forwards everything else verbatim. `burnEnabled` is OFF
///         during setup and turned ON only for the measured postOp.
contract GasBurningPostOpDefenderD2C {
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

/// @title Phase 8.5.19 — D2-C gas measurements (Sergeant 1)
/// @notice Direct pranked-postOp gas table (normal / paused-fallback /
///         cancelled-fallback, both modes) + the C1-cancel condition:
///         burning-defender worst-case postOp + cancelled fallback
///         measured directly on the CH-48 rig. S3b's N-S3-9 warned
///         the D2-P guarantee was conditional on this measurement
///         for PAUSE (8.5.18 measured it: 624,635 gas, PASS); the
///         same condition applies to CANCEL — the cancelled branch
///         returns BEFORE the accruedQuota/spend calls, so it should
///         be CHEAPER than the pause fallback, but that is a claim
///         to measure, not assume. The cancelled-fallback tests
///         FAIL on the current code (postOp reverts
///         StreamDebitFailed) and must PASS after D2-C.
contract Phase8519D2CGasTest is GasPassHarness {
    uint256 internal constant COST = 0.00032 ether;
    uint256 internal constant WORST = 1_170_000 gwei;
    uint256 internal constant BURN_GAS = 200_000;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    // ================= direct postOp gas (harness paymaster) =================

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

    /// @notice CONTROL: normal postOp gas (stream live, debits).
    ///         Passes before and after D2-C.
    function test_D2Cgas_normalPostOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("g-normal"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("g-normal"));
        uint256 g = _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        emit log_named_uint("D2Cgas normal postOp (gas)", g);
        assertLt(g, pm.POST_OP_GAS_FLOOR(), "normal postOp must fit the 650k floor");
        assertEq(stream.getStream(sid).spent, COST + 650_000 gwei, "stream debited the settled cost");
        assertEq(registry.getUserSpent(id, user), 0, "base untouched on the normal path");
    }

    /// @notice D2-C gas: postOp after an in-bundle-equivalent cancel
    ///         (stream cancelled between validation and postOp).
    ///         FAILS on current code (reverts StreamDebitFailed).
    ///         After D2-C: settles base-only, event fires, gas < 650k.
    function test_D2Cgas_cancelledFallbackPostOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("g-cancel"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("g-cancel"));
        stream.cancelStream(sid);
        uint256 g = _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        emit log_named_uint("D2Cgas cancelled-fallback postOp (gas)", g);
        assertLt(g, pm.POST_OP_GAS_FLOOR(), "cancelled-fallback postOp must fit the 650k floor");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertEq(stream.accruedQuota(sid), 0, "forfeited quota stays 0");
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "base absorbed exactly the settled cost");
        assertTrue(pm.settled(keccak256("g-cancel")), "settled mark set");
    }

    /// @notice D2-C gas, opReverted mode (the mode the EntryPoint
    ///         uses for a reverted UserOp — still charged, still
    ///         settled). FAILS on current code.
    function test_D2Cgas_cancelledFallbackPostOp_opReverted() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("g-cancel-rev"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("g-cancel-rev"));
        stream.cancelStream(sid);
        uint256 g = _measurePostOp(pm, ctx, COST, PostOpMode.opReverted);
        emit log_named_uint("D2Cgas cancelled-fallback postOp opReverted (gas)", g);
        assertLt(g, pm.POST_OP_GAS_FLOOR(), "cancelled-fallback postOp (opReverted) must fit the 650k floor");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited flipped)");
        assertEq(registry.getUserSpent(id, user), COST + 650_000 gwei, "base absorbed exactly the settled cost");
    }

    /// @notice CONTROL: paused-fallback postOp gas (D2-P, shipped in
    ///         8.5.18). Passes before and after D2-C; the reference
    ///         the cancelled-fallback number is compared against.
    function test_D2Cgas_pausedFallbackPostOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("g-pause"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("g-pause"));
        stream.pauseStream(sid);
        uint256 g = _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        emit log_named_uint("D2Cgas paused-fallback postOp (gas)", g);
        assertLt(g, pm.POST_OP_GAS_FLOOR(), "paused-fallback postOp must fit the 650k floor");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (paused stream takes nothing; base absorbs all flipped)");
    }

    /// @notice R-1 (g) REPLACEMENT: under R-1 a replay of the same
    ///         op's postOp reverted again (the settled mark rolled
    ///         back). Under D2-C the first postOp SETTLES and marks
    ///         settled, so a replay must NO-OP (idempotent) — the
    ///         ledgers move exactly once, in both modes. FAILS on
    ///         current code (first postOp reverts).
    function test_D2Cgas_cancelledFallback_retryIsIdempotentNoOp() public {
        (GasPassPaymaster pm, bytes32 id, bytes32 sid) = _liveUnit(keccak256("g-replay"));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, id);
        (bytes memory ctx,) = validateAsEntryPointOnWithHash(pm, op, 0, keccak256("g-replay"));
        stream.cancelStream(sid);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        uint256 spentAfterFirst = registry.getUserSpent(id, user);
        assertEq(spentAfterFirst, COST + 650_000 gwei, "first postOp settles base-only");
        // Replay in both modes: must no-op, not re-settle.
        _measurePostOp(pm, ctx, COST, PostOpMode.postOpReverted);
        _measurePostOp(pm, ctx, COST, PostOpMode.opSucceeded);
        assertEq(registry.getUserSpent(id, user), spentAfterFirst, "replays must not move the ledgers again");
        assertEq(stream.getStream(sid).spent, 970000000000000, "R-23 F-C: fallback consumed quota (cancelled stream never debited, even on replay flipped)");
    }

    // ================= C1-cancel: burning-defender worst case =================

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
        emit log_named_uint("D2C-C1 validate worst-case (M2)", vGas);
        ctx = c;
    }

    function _freshUnitDefender() internal returns (SelfDefendingController udef) {
        udef = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    /// @notice C1-cancel (a): burning defender + cancelled stream,
    ///         opSucceeded. FAILS on current code (postOp reverts).
    function test_D2C_C1a_burningDefender_cancelledFallback_opSucceeded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderD2C burnDef = new GasBurningPostOpDefenderD2C(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1a-cancel"));
        // Cancel BETWEEN validation and postOp: the D2-C path.
        stream.cancelStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opSucceeded);
        emit log_named_uint("D2C-C1a postOp BURNING defender + CANCELLED fallback (opSucceeded)", pGas);
        emit log_named_uint("D2C-C1a floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-cancel FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (cancelled stream takes nothing; base absorbs all flipped)");
    }

    /// @notice C1-cancel (b): burning defender + cancelled stream,
    ///         opReverted — the CH-48 worst-case mode. FAILS on
    ///         current code (postOp reverts).
    function test_D2C_C1b_burningDefender_cancelledFallback_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderD2C burnDef = new GasBurningPostOpDefenderD2C(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1b-cancel"));
        stream.cancelStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("D2C-C1b postOp BURNING defender + CANCELLED fallback (opReverted)", pGas);
        emit log_named_uint("D2C-C1b floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1-cancel FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (cancelled stream takes nothing; base absorbs all flipped)");
    }

    /// @notice C1-cancel (c): honest defender + cancelled stream,
    ///         control. FAILS on current code (postOp reverts).
    function test_D2C_C1c_honestDefender_cancelledFallback_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1c-cancel"));
        stream.cancelStream(sid);
        uint256 pGas = _measurePostOpDirect(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("D2C-C1c postOp HONEST defender + CANCELLED fallback (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "honest-defender + fallback postOp must fit the 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (cancelled stream takes nothing; base absorbs all flipped)");
    }
}
