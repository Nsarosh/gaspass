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
///         (Phase8513Sergeant1CH48.t.sol): burns `burnGas` on the
///         defender postOp selectors (`recordSpend` /
///         `recordAttempt` / `recordFailure`), forwards everything
///         else verbatim. `burnEnabled` is OFF during setup and
///         turned ON only for the measured postOp call.
contract GasBurningPostOpDefenderC1 {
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

/// @title Phase 8.5.18 — C1 measurement: burning-defender worst-case postOp + D2-P fallback
/// @notice S2 condition C1: the D2-P guarantee is conditional on the
///         burning-defender worst-case postOp PLUS the fallback gas
///         staying under the 650k floor. S2 estimated ~639k (NOT a
///         measurement); S3b's N-S3-9 warns the true worst case
///         could be ~684k (CH-48 worst case 649,123 + ~35k fallback
///         delta) and exceed the floor. This file measures it
///         directly on the CH-48 rig: worst-case unit (entitlement +
///         stream split + reservation + 2-call batch) with a BURNING
///         defender, stream PAUSED between validation and postOp
///         (first-spend victim, D2-P fallback path), postOp measured
///         in both modes. If either mode exceeds 650k, C1 FAILS and
///         D2-P must be reverted (fall back to D1+D3 per S2 §10).
contract Phase8518C1MeasurementTest is GasPassHarness {
    uint256 internal constant WORST = 1_170_000 gwei;
    uint256 internal constant BURN_GAS = 200_000;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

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

    function _measurePostOpOn(GasPassPaymaster pm, bytes memory ctx, uint256 actual, PostOpMode mode)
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
        emit log_named_uint("C1 validate worst-case (M2)", vGas);
        ctx = c;
    }

    function _freshUnitDefender() internal returns (SelfDefendingController udef) {
        udef = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    // ---- C1a: burning defender + paused stream, opSucceeded ----

    function test_C1a_burningDefender_pausedStreamFallback_opSucceeded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderC1 burnDef = new GasBurningPostOpDefenderC1(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1a-burn-def-paused"));
        // Pause BETWEEN validation and postOp: the D2-P path.
        stream.pauseStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opSucceeded);
        emit log_named_uint("C1a postOp BURNING defender + PAUSED fallback (opSucceeded)", pGas);
        emit log_named_uint("C1a floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1 FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (paused stream takes nothing; base absorbs all flipped)");
    }

    // ---- C1b: burning defender + paused stream, opReverted (CH-48 worst-case mode) ----

    function test_C1b_burningDefender_pausedStreamFallback_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefenderC1 burnDef = new GasBurningPostOpDefenderC1(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1b-burn-def-paused"));
        stream.pauseStream(sid);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("C1b postOp BURNING defender + PAUSED fallback (opReverted)", pGas);
        emit log_named_uint("C1b floor headroom (650k - measured)", 650_000 - pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "C1 FAIL: burning-defender + fallback postOp exceeds 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (paused stream takes nothing; base absorbs all flipped)");
    }

    // ---- C1c: honest (non-burning) defender + paused stream, control ----

    function test_C1c_honestDefender_pausedStreamFallback_opReverted() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("c1c-honest-def-paused"));
        stream.pauseStream(sid);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("C1c postOp HONEST defender + PAUSED fallback (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "honest-defender + fallback postOp must fit the 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 10000000000000000, "R-23 F-C: fallback consumed quota (paused stream takes nothing; base absorbs all flipped)");
    }

    // ---- C2: M2 validation re-measurement with D1's added reads ----

    function test_C2_validateM2AfterD1() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(reservation));
        // Full worst-case op (entitlement + stream split +
        // reservation + 2-call batch) through M2, same fixture
        // as the CH-48 honest worst case.
        (bytes memory ctx, uint256 vGas) = _worstCaseCtx(pm2, id, sid, keccak256("c2-m2"));
        ctx;
        emit log_named_uint("C2 validate worst-case M2 with D1", vGas);
        assertLt(vGas, 300_000, "M2 validation must fit the 300k floor");
    }
}
