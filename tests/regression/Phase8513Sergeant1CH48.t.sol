// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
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

/// @notice MERGED-TREE VARIANT (Phase 8.5.56 S1, D8 — written BEFORE the full suite).
///         Source: Phase8513Sergeant1CH48.t.sol from ~/workspace/8531-b
///         (sha256 4ee06232edfa576c145fb88e74058237de9dce8a4aac203c9a73e2deacc45a80).
///         The other 7 tests transfer unchanged. Test (5) is rewritten:
///         on the merged lib (D2 + P-B1, Design E and Architecture A
///         excluded) there is no guard fallback and no combined view,
///         so a burning stream pointer is refused by the P-B1
///         pin-first check (`StreamControllerPinMismatchFallbackToBase`,
///         return 0) instead of falling back via the C2 guard. The
///         CH48 point of the test is unchanged: the fallback path must
///         fit the 650k floor, the stream is never debited, and the
///         base ledger absorbs the full settled cost. The frame stays
///         DERIVED (649,433, headroom 567) until the per-fixture pin
///         harness is built — this variant does NOT measure it directly.


///         (when `burnEnabled`) on the postOp selectors, then forwards
///         everything else verbatim to the real contract. The burn is a
///         `gasleft()`-targeted loop over a live variable so the
///         optimizer cannot remove it (CH-46 pattern). `burnEnabled`
///         is OFF during setup (so binding/funding/activation/
///         validation succeed) and turned ON only for the measured
///         postOp call.
/// @dev Forwarding uses a raw-returndata proxy fallback (assembly
///      `return`/`revert`), so view return values (incl. multi-value
///      `getAuthorization`) reach the caller uncorrupted. NOTE on the
///      `msg.sender` gate: the state-changing postOp calls
///      (`recordSpend`, `settle`, `spendFromStream`, defender
///      `record*`) check `msg.sender == policy.paymaster`, so a
///      forwarded call from the wrapper would revert
///      `NotPolicyPaymaster` — but those selectors are ONLY ever
///      called in postOp, i.e. with the burn ON, where the mock burns
///      and never forwards. The view selectors (no sender gate)
///      forward fine in both modes. An honest-control measurement
///      therefore uses the REAL contracts (P84), never a wrapper.
contract GasBurningPostOpRegistry {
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
        return sig == IGasPassRegistry.recordSpend.selector
            || sig == IGasPassRegistry.recordStreamDailySpend.selector
            || sig == IGasPassRegistry.isPolicyActiveStored.selector
            || sig == IGasPassRegistry.getAuthorization.selector
            || sig == IGasPassRegistry.checkEntitlement.selector;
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

/// @notice Same pattern for the reservation pointer: burns on
///         `hasReservation` / `settle`, forwards everything else.
contract GasBurningPostOpReservation {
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
        return sig == ISponsorshipReservationLib.hasReservation.selector
            || sig == ISponsorshipReservationLib.settle.selector;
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

/// @notice Same pattern for the defender pointer: burns on
///         `recordSpend` / `recordAttempt` / `recordFailure`,
///         forwards everything else (validation reads, param reads).
contract GasBurningPostOpDefender {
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

/// @notice Same pattern for the stream pointer: burns on
///         `isStreamCancelled` / `accruedQuota` / `spendFromStream`,
///         forwards everything else (validation reads, setup calls).
contract GasBurningPostOpStream {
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
        return sig == IGasStreamControllerLib.isStreamCancelled.selector
            || sig == IGasStreamControllerLib.accruedQuota.selector
            || sig == IGasStreamControllerLib.spendFromStream.selector;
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

contract Phase8513Sergeant1CH48Test is GasPassHarness {
    uint256 internal constant WORST = 1_170_000 gwei;
    uint256 internal constant BURN_GAS = 200_000;

    // D8 (8.5.56 S1): pin-mismatch fallback + SpendSettled topic0s, for the
    // merged-tree disposition of the burning-stream test below.
    bytes32 internal constant PIN_MISMATCH_E =
        keccak256("StreamControllerPinMismatchFallbackToBase(bytes32,uint256)");
    bytes32 internal constant SPEND_E =
        keccak256("SpendSettled(bytes32,address,bytes32,uint8,uint256,uint256,uint256,uint256)");

    /// @notice D8 (8.5.56 S1): count pin-mismatch-fallback events and decode the
    ///         SpendSettled portions from recorded postOp logs, so the
    ///         merged-tree disposition asserts the fallback itself (not just the
    ///         absence of a revert). SpendSettled data: (mode,
    ///         actualGasCost, streamPortion, basePortion,
    ///         postOpGasReserveCost); settledCost is actualGasCost +
    ///         postOpGasReserveCost.
    function _summarizeFallback(Vm.Log[] memory logs)
        internal
        pure
        returns (uint256 nPinMismatch, uint256 nSpend, uint256 streamPortion, uint256 basePortion, uint256 settledCost)
    {
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == PIN_MISMATCH_E) {
                nPinMismatch++;
            } else if (logs[i].topics[0] == SPEND_E) {
                nSpend++;
                (, uint256 actual, uint256 sp, uint256 bp, uint256 reserve) =
                    abi.decode(logs[i].data, (uint8, uint256, uint256, uint256, uint256));
                settledCost = actual + reserve;
                streamPortion = sp;
                basePortion = bp;
            }
        }
    }

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    // ---- measurement helpers (copied from GasProfilesPhase84) ----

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

    function _measurePostOpRevert(GasPassPaymaster pm, bytes memory ctx, uint256 actual, PostOpMode mode)
        internal
        returns (uint256 gasUsed, bool reverted)
    {
        uint256 g0 = gasleft();
        vm.prank(address(entryPoint));
        try pm.postOp(mode, ctx, actual, 1 gwei) {
            reverted = false;
        } catch {
            reverted = true;
        }
        gasUsed = g0 - gasleft();
    }

    // ---- worst-case fixture (P84 test 10 shape, injectable pointers) ----

    /// @notice Replicates `createActivePolicyOnFreshUnitWithStreamPolicy`
    ///         (entitlement + stream, per-policy defender) but with the
    ///         four pointers supplied by the caller, so a test can pass
    ///         a burning wrapper for exactly one of them. The policy
    ///         and the stream live on the REAL registry / stream (the
    ///         harness state); only the paymaster's POINTERS are
    ///         wrapped. `defender_` must be a real per-policy defender
    ///         (or a wrapper around one) bound to the previewed id.
    function _makeWorstCaseUnit(
        address registry_,
        address defender_,
        address stream_,
        address reservation_
    ) internal returns (GasPassPaymaster pm2, bytes32 id, bytes32 sid) {
        pm2 = new GasPassPaymaster(
            address(entryPoint),
            registry_,
            defender_,
            stream_,
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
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
        sid = stream.createStream(
            id, user, 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        pm2.setStream(id, user, sid);
        stream.setSpender(address(pm2), true);
        pm2.setPolicyAllowed(id, true);
        nft.mintEntitlement(user, 1, 1);
    }

    /// @notice The P84 worst-case op (entitlement + stream split +
    ///         reservation + 2-call batch), validated through M2.
    ///         Returns the context for the postOp measurement.
    ///         NOTE: the 300k validation-floor assertion is NOT made
    ///         here — the burning-pointer tests run validation through
    ///         a forwarding wrapper, whose fallback overhead inflates
    ///         M2 by ~5k–21k (a test artifact; production has no
    ///         wrapper). The floor is asserted in the honest tests
    ///         (real pointers) instead; here validation only needs to
    ///         SUCCEED (return a context).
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
        emit log_named_uint("CH48 validate worst-case (M2)", vGas);
        ctx = c;
    }

    /// @notice Fresh per-policy defender bound to the previewed next
    ///         policy id (same as the harness helper's first step).
    function _freshUnitDefender() internal returns (SelfDefendingController udef) {
        udef = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
    }

    // ---- (1) honest control: worst-case postOp unchanged by the fix ----

    function test_8513_CH48_honestPostOpUnchanged() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(reservation));
        (bytes memory ctx, uint256 vGasH) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-honest")); assertLt(vGasH, paymaster.VALIDATION_GAS_FLOOR(), "honest worst-case validation must fit the 300k floor");
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("CH48 postOp honest worst-case (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "honest worst-case postOp must fit the 650k floor");
        assertEq(udef.getFailureRate(id, 1), 1, "worst-case reverted op recorded in failure feed");
    }

    // ---- (2) burning REGISTRY: postOp completes, floor binds ----

    function test_8513_CH48_burningRegistryBounded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpRegistry burnReg = new GasBurningPostOpRegistry(address(registry), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(burnReg), address(udef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-burn-reg"));
        // The paymaster's OWN funding ledger (settledSpent) is the
        // authoritative money accounting — it must still advance even
        // though the burning registry refuses its recordSpend. (The
        // REGISTRY's own getUserSpent stays 0 here by design: its
        // recordSpend failed best-effort and emitted
        // SpendRecordFailed; that is the expected degradation, not a
        // settlement failure.)
        uint256 settledBefore = uint256(vm.load(address(pm2), bytes32(SETTLED_SPENT_SLOT)));
        burnReg.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("CH48 postOp BURNING registry (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "burning-registry postOp must fit the 650k floor");
        uint256 settledAfter = uint256(vm.load(address(pm2), bytes32(SETTLED_SPENT_SLOT)));
        assertGt(settledAfter, settledBefore, "funding ledger must still record the spend");
        assertEq(stream.getStream(sid).spent, 0.01 ether, "stream took its full accrued");
    }

    // ---- (3) burning RESERVATION: postOp completes, floor binds ----

    function test_8513_CH48_burningReservationBounded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpReservation burnRes =
            new GasBurningPostOpReservation(address(reservation), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(burnRes));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-burn-res"));
        burnRes.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("CH48 postOp BURNING reservation (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "burning-reservation postOp must fit the 650k floor");
        assertEq(udef.getFailureRate(id, 1), 1, "failure feed still recorded");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
    }

    // ---- (4) burning DEFENDER: postOp completes, floor binds ----

    function test_8513_CH48_burningDefenderBounded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpDefender burnDef = new GasBurningPostOpDefender(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(burnDef), address(stream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-burn-def"));
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("CH48 postOp BURNING defender (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "burning-defender postOp must fit the 650k floor");
        assertGt(registry.getUserSpent(id, user), 0, "spend still recorded in full");
        assertEq(stream.getStream(sid).spent, 0.01 ether, "stream took its full accrued");
    }

    // ---- (5) burning STREAM: postOp falls back via the P-B1 pin,
    //      gas bounded (D8 merged-tree disposition, Phase 8.5.56 S1).
    //      The burning wrapper is NOT the pinned controller, so
    //      `debitStream`'s pin-first check refuses it BEFORE any
    //      controller call: it emits
    //      `StreamControllerPinMismatchFallbackToBase` and returns 0
    //      instead of calling the wrapper at all (the wrapper's burn
    //      never executes). The stream is never debited; the registry
    //      base ledger records the full settled cost. The B-tree form
    //      of this test asserted the Architecture-A guard fallback
    //      (`StreamStipendExhaustionFallbackToBase` via the C2 rule);
    //      the guard and the E combined view are BOTH excluded from
    //      the merged lib, so that assertion cannot transfer — the
    //      pin-mismatch fallback is the merged-tree behaviour for
    //      the same input. The 650k floor still binds the fallback
    //      path (this test's CH48 point).
    function test_8513_CH48_burningStreamFallsBackBounded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpStream burnStream = new GasBurningPostOpStream(address(stream), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(burnStream), address(reservation));
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-burn-stream"));
        burnStream.setBurnEnabled(true);
        vm.recordLogs();
        (uint256 pGas, bool reverted) =
            _measurePostOpRevert(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        emit log_named_uint("CH48 postOp BURNING stream gas-to-fallback (opReverted)", pGas);
        assertFalse(reverted, "burning-stream postOp must fall back via the pin, not revert");
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "burning-stream fallback path must fit the 650k floor");
        (uint256 nPinMismatch, uint256 nSpend, uint256 streamPortion, uint256 basePortion, uint256 settledCost) =
            _summarizeFallback(logs);
        assertEq(nPinMismatch, 1, "exactly one pin-mismatch fallback event");
        assertEq(nSpend, 1, "one SpendSettled on the fallback path");
        assertEq(streamPortion, 0, "stream portion is 0 on a pin-mismatch fallback");
        assertEq(basePortion, settledCost, "base absorbs the full settled cost");
        assertEq(
            registry.getUserSpent(id, user),
            basePortion,
            "registry base ledger records the full settled cost on a pin-mismatch fallback"
        );
        assertEq(stream.getStream(sid).spent, 0, "stream never debited on a pin-mismatch fallback");
    }

    // ---- (6) registry + reservation + defender ALL burning (stream honest):
    //      the maximum COMPLETION aggregate — postOp completes, floor binds ----

    function test_8513_CH48_burningAllNonStreamBounded() public {
        SelfDefendingController udef = _freshUnitDefender();
        GasBurningPostOpRegistry burnReg = new GasBurningPostOpRegistry(address(registry), BURN_GAS);
        GasBurningPostOpReservation burnRes =
            new GasBurningPostOpReservation(address(reservation), BURN_GAS);
        GasBurningPostOpDefender burnDef = new GasBurningPostOpDefender(address(udef), BURN_GAS);
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) = _makeWorstCaseUnit(
            address(burnReg), address(burnDef), address(stream), address(burnRes)
        );
        (bytes memory ctx,) = _worstCaseCtx(pm2, id, sid, keccak256("ch48-burn-all"));
        uint256 settledBefore = uint256(vm.load(address(pm2), bytes32(SETTLED_SPENT_SLOT)));
        burnReg.setBurnEnabled(true);
        burnRes.setBurnEnabled(true);
        burnDef.setBurnEnabled(true);
        uint256 pGas = _measurePostOpOn(pm2, ctx, 0.05 ether, PostOpMode.opReverted);
        emit log_named_uint("CH48 postOp BURNING reg+res+def (opReverted)", pGas);
        assertLt(pGas, paymaster.POST_OP_GAS_FLOOR(), "all-non-stream-burning postOp must fit the 650k floor");
        uint256 settledAfter = uint256(vm.load(address(pm2), bytes32(SETTLED_SPENT_SLOT)));
        assertGt(settledAfter, settledBefore, "funding ledger must still record the spend");
        assertEq(stream.getStream(sid).spent, 0.01 ether, "stream took its full accrued");
    }

    // ---- (7) unstipended call burns the FULL burnGas (fail-on-old-code
    //      proof by construction): the old lib called these functions
    //      with NO {gas:} stipend, so a burning callee consumed its
    //      whole burn (200k per call, 13 calls = 2.6M) and postOp ran
    //      out of gas. The stipend is what binds it. ----

    function test_8513_CH48_unstipendedCallBurnsFull() public {
        GasBurningPostOpRegistry burnReg = new GasBurningPostOpRegistry(address(registry), BURN_GAS);
        burnReg.setBurnEnabled(true);
        // Direct unstipended call to the burning registry's recordSpend
        // (the postOp selector): it must consume (nearly) the full
        // 200,000 burn — proving the callee is unbounded without a
        // stipend. (The call reverts: the burn OOGs inside the
        // forwarded frame once gasleft is exhausted — measured via
        // try/catch so the test survives.)
        bytes memory cd = abi.encodeWithSelector(
            IGasPassRegistry.recordSpend.selector, bytes32(uint256(1)), user, uint256(1)
        );
        uint256 g0 = gasleft();
        (bool ok,) = address(burnReg).call(cd);
        uint256 used = g0 - gasleft();
        emit log_named_uint("CH48 unstipended burning recordSpend gas consumed", used);
        assertTrue(!ok, "unstipended burning call must run out of gas (no stipend to bind it)");
        assertGe(used, BURN_GAS - 5_000, "unstipended burning call must consume ~its full burnGas");
        // Same call WITH the stipend: it consumes at most the stipend
        // (196,000) and no more — the stipend is the bound.
        g0 = gasleft();
        (ok,) = address(burnReg).call{gas: 196_000}(cd);
        used = g0 - gasleft();
        emit log_named_uint("CH48 stipended burning recordSpend gas consumed", used);
        assertTrue(!ok, "stipended burning call must still OOG (burn > stipend)");
        assertLe(used, 196_000 + 5_000, "stipended burning call must consume at most its stipend");
    }

    // ---- (8) validate M2 re-measurement after the fix ----

    function test_8513_CH48_validateM2AfterFix() public {
        SelfDefendingController udef = _freshUnitDefender();
        (GasPassPaymaster pm2, bytes32 id, bytes32 sid) =
            _makeWorstCaseUnit(address(registry), address(udef), address(stream), address(reservation));
        vm.warp(block.timestamp + 10);
        stream.checkpointStream(sid);
        bytes32 h = keccak256("ch48-v-m2");
        reservation.reserve(h, id, user, WORST, sid, block.timestamp + 600);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm2), user, id);
        op.callData = executeBatchCalldata(dests, funcs);
        (uint256 vGas,,) = _measureValidateM2On(pm2, op, h);
        emit log_named_uint("CH48 validate worst-case (M2) after fix", vGas);
        assertLt(vGas, paymaster.VALIDATION_GAS_FLOOR(), "worst-case validation must fit the 300k floor");
    }
}
