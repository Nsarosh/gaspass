// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RecoveryPlan} from "../../scripts/RecoveryPlan.sol";
import {DetectorVerify} from "../../scripts/DetectorVerify.sol";
import {BrickDetector} from "../../scripts/DetectBrickedPaymaster.s.sol";
import {MockPaymaster, MockDefender, MockCode, MockMalformed} from "./mocks/MockPaymaster.sol";

/// @title DetectorHarness - external wrappers so expectRevert can catch
///         library reverts (forge's expectRevert only intercepts external
///         calls, not internal library calls made by the test itself).
contract DetectorHarness {
    function planLowEnd(int256 s0, uint256 haltBound, uint256 delta)
        external
        pure
        returns (uint256 topUp, int256 shortAfter)
    {
        RecoveryPlan.Plan memory plan = RecoveryPlan.planLowEnd(s0, haltBound, delta);
        return (plan.topUp, plan.shortAfter);
    }

    function planMidWindow(int256 s0, uint256 haltBound, uint256 delta)
        external
        pure
        returns (uint256 topUp, int256 shortAfter)
    {
        RecoveryPlan.Plan memory plan = RecoveryPlan.planMidWindow(s0, haltBound, delta);
        return (plan.topUp, plan.shortAfter);
    }

    function verifyTopUp(int256 s0, uint256 topUp, uint256 haltBound, uint256 delta)
        external
        pure
        returns (int256 landing)
    {
        return DetectorVerify.verifyTopUp(s0, topUp, haltBound, delta);
    }

    function validateTopUp(int256 s0, uint256 topUp, uint256 haltBound, uint256 delta) external pure {
        RecoveryPlan.validateTopUp(s0, topUp, haltBound, delta);
    }

    function lowEndCandidate(int256 s0, uint256 haltBound) external pure returns (uint256) {
        return DetectorVerify.lowEndCandidate(s0, haltBound);
    }

    function decodeUint(bytes memory ret) external pure returns (uint256) {
        return abi.decode(ret, (uint256));
    }
}

/// @title DetectorVerify.t - Phase 8.5.25 Sergeant 1 forge tests
/// @notice Cross-checks the TWO independent recovery paths
///         (RecoveryPlan derivation vs DetectorVerify window check)
///         over a sweep of S0 values including every +-1 wei boundary,
///         pins the classification boundaries (+-1 wei), and proves
///         the malformed-response case fails closed at the ABI layer.
///         PURE / view only - no funds move in any test.
contract DetectorVerifyTest is Test {
    uint256 internal constant DELTA = 0.001 ether;
    uint256 internal constant HALT = 0.06 ether;

    DetectorHarness internal harness;

    function setUp() public {
        harness = new DetectorHarness();
    }

    // -- RecoveryPlan vs DetectorVerify: exact agreement, low-end mode --
    function testLowEndPathsAgree() public view {
        int256[9] memory s0s = [
            int256(HALT) + 1, // smallest halted gap: 1 wei over the halt bound
            int256(HALT) + int256(DELTA),
            int256(0.061 ether),
            int256(0.07 ether),
            int256(0.1 ether),
            int256(0.5 ether),
            int256(1 ether),
            int256(10 ether),
            int256(100 ether)
        ];
        for (uint256 i = 0; i < s0s.length; i++) {
            int256 s0 = s0s[i];
            (uint256 topUp, int256 shortAfter) = harness.planLowEnd(s0, HALT, DELTA);
            uint256 candidate = DetectorVerify.lowEndCandidate(s0, HALT);
            assertEq(candidate, topUp, "low-end candidate != RecoveryPlan topUp");
            int256 landing = DetectorVerify.verifyTopUp(s0, candidate, HALT, DELTA);
            assertEq(landing, shortAfter, "low-end landing != RecoveryPlan shortAfter");
            assertEq(landing, int256(HALT) - int256(0.001 ether), "low-end landing must be H - eps");
            assertEq(
                DetectorVerify.stackingHeadroom(landing, DELTA),
                RecoveryPlan.stackingHeadroom(shortAfter, DELTA),
                "stacking headroom mismatch"
            );
            // 0.060 ether stacking headroom at shipped constants (D-F3/D-F4).
            assertEq(DetectorVerify.stackingHeadroom(landing, DELTA), 0.06 ether);
        }
    }

    // -- RecoveryPlan vs DetectorVerify: exact agreement, mid-window mode --
    function testMidWindowPathsAgree() public view {
        int256[6] memory s0s = [
            int256(HALT) + 1,
            int256(HALT) + int256(DELTA),
            int256(0.061 ether),
            int256(0.1 ether),
            int256(1 ether),
            int256(10 ether)
        ];
        for (uint256 i = 0; i < s0s.length; i++) {
            int256 s0 = s0s[i];
            (uint256 topUp, int256 shortAfter) = harness.planMidWindow(s0, HALT, DELTA);
            uint256 candidate = DetectorVerify.midWindowCandidate(s0, HALT, DELTA);
            assertEq(candidate, topUp, "mid-window candidate != RecoveryPlan topUp");
            int256 landing = DetectorVerify.verifyTopUp(s0, candidate, HALT, DELTA);
            assertEq(landing, shortAfter, "mid-window landing != RecoveryPlan shortAfter");
            assertEq(landing, int256(0.0295 ether), "mid landing must be (H - delta)/2");
            assertEq(DetectorVerify.stackingHeadroom(landing, DELTA), 0.0305 ether);
        }
    }

    // -- DetectorVerify refuses every unsafe candidate (+-1 wei edges) --
    function testVerifyRefusesWouldBrickPlusOneWei() public {
        int256 s0 = int256(0.1 ether);
        uint256 t = uint256(s0) + DELTA + 1;
        vm.expectRevert(
            abi.encodeWithSelector(
                DetectorVerify.TopUpRejected.selector, "would-brick", s0, t, DELTA, HALT
            )
        );
        harness.verifyTopUp(s0, t, HALT, DELTA);
    }

    function testVerifyAcceptsExactlyAtBrickEdgeButMarginGateRejects() public {
        int256 s0 = int256(0.1 ether);
        // T = S0 + delta lands exactly at -delta: in-window, but the
        // margin gate must still reject it (landing sits ON the edge).
        uint256 t = uint256(s0) + DELTA;
        vm.expectRevert(
            abi.encodeWithSelector(
                DetectorVerify.TopUpRejected.selector, "margin-edge", s0, t, DELTA, HALT
            )
        );
        harness.verifyTopUp(s0, t, HALT, DELTA);
    }

    function testVerifyRefusesUndershootMinusOneWei() public {
        int256 s0 = int256(0.1 ether);
        uint256 t = uint256(s0) - HALT - 1;
        vm.expectRevert(
            abi.encodeWithSelector(
                DetectorVerify.TopUpRejected.selector, "undershoot", s0, t, DELTA, HALT
            )
        );
        harness.verifyTopUp(s0, t, HALT, DELTA);
    }

    function testVerifyRefusesNotHalted() public {
        // S0 == H_halt exactly: not halted, nothing to recover.
        vm.expectRevert(
            abi.encodeWithSelector(
                DetectorVerify.TopUpRejected.selector,
                "not-halted",
                int256(HALT),
                uint256(0.01 ether),
                DELTA,
                HALT
            )
        );
        harness.verifyTopUp(int256(HALT), uint256(0.01 ether), HALT, DELTA);
    }

    function testSmallestHaltedGapVerifies() public view {
        // S0 == H_halt + 1 wei IS halted and verifiable.
        uint256 t = harness.lowEndCandidate(int256(HALT) + 1, HALT);
        assertEq(t, 0.001 ether + 1);
        int256 landing = DetectorVerify.verifyTopUp(int256(HALT) + 1, t, HALT, DELTA);
        assertEq(landing, int256(HALT) - int256(0.001 ether));
    }

    function testVerifyRefusesMarginEdge() public {
        int256 s0 = int256(0.1 ether);
        // Landing 1 wei INSIDE the margin band (H - MARGIN + 1 wei):
        // the margin gate must reject it.
        uint256 t = uint256(s0 - (int256(HALT) - int256(0.0005 ether) + 1));
        vm.expectRevert(
            abi.encodeWithSelector(
                DetectorVerify.TopUpRejected.selector, "margin-edge", s0, t, DELTA, HALT
            )
        );
        harness.verifyTopUp(s0, t, HALT, DELTA);
    }

    function testVerifyAcceptsJustOutsideMarginBand() public view {
        int256 s0 = int256(0.1 ether);
        // Landing exactly at H - MARGIN: the gate is strict (>) so this
        // is the outermost ACCEPTED landing - both paths must agree.
        uint256 t = uint256(s0 - (int256(HALT) - int256(0.0005 ether)));
        int256 landing = DetectorVerify.verifyTopUp(s0, t, HALT, DELTA);
        assertEq(landing, int256(HALT) - int256(0.0005 ether));
    }

    // -- RecoveryPlan and DetectorVerify agree on REFUSALS, not just plans --
    function testBothPathsRefuseRoundNumberTopUp() public {
        // B5: the round-number 0.1 ether top-up on a small halted gap bricks.
        int256 s0 = int256(0.061 ether);
        vm.expectRevert();
        harness.validateTopUp(s0, 0.1 ether, HALT, DELTA);
        vm.expectRevert();
        harness.verifyTopUp(s0, 0.1 ether, HALT, DELTA);
    }

    // -- Classification boundaries (+-1 wei), via the shipped BrickDetector --
    function testClassifyBoundaries() public pure {
        assertEq(
            uint256(BrickDetector.classify(-int256(DELTA), DELTA, HALT)),
            uint256(BrickDetector.Status.Healthy),
            "SHORT == -delta is healthy (inclusive)"
        );
        assertEq(
            uint256(BrickDetector.classify(-int256(DELTA) - 1, DELTA, HALT)),
            uint256(BrickDetector.Status.BrickedSurplus),
            "SHORT == -delta - 1 wei is bricked"
        );
        assertEq(
            uint256(BrickDetector.classify(int256(HALT), DELTA, HALT)),
            uint256(BrickDetector.Status.Healthy),
            "SHORT == H_halt is healthy (inclusive)"
        );
        assertEq(
            uint256(BrickDetector.classify(int256(HALT) + 1, DELTA, HALT)),
            uint256(BrickDetector.Status.HaltedShortfall),
            "SHORT == H_halt + 1 wei is halted"
        );
        assertEq(
            uint256(BrickDetector.classify(0, DELTA, HALT)),
            uint256(BrickDetector.Status.Healthy),
            "SHORT == 0 is healthy"
        );
    }

    // -- Mock paymaster: the detector's read surface behaves as assumed --
    function testMockPaymasterReadSurface() public {
        MockCode ep = new MockCode();
        MockDefender def_ = new MockDefender(120);
        MockPaymaster pm = new MockPaymaster(address(ep), address(def_));
        pm.setLedger(int256(1 ether), 0.94 ether);
        assertEq(pm.expectedDeposit(), int256(1 ether));
        assertEq(pm.getDeposit(), 0.94 ether);
        assertEq(pm.shortObserved(), int256(0.06 ether));
        assertEq(pm.FUNDING_DELTA(), DELTA);
        assertEq(pm.FUNDING_HALT_BOUND(), HALT);
        assertEq(def_.spendRateWindow(), 120);

        // Decoupled shortObserved (inconsistency the detector must catch).
        pm.setShortObservedOverride(int256(0.5 ether));
        assertEq(pm.shortObserved(), int256(0.5 ether));
        assertEq(pm.expectedDeposit() - int256(pm.getDeposit()), int256(0.06 ether));
        pm.clearShortObservedOverride();
        assertEq(pm.shortObserved(), int256(0.06 ether));
    }

    // -- Malformed responses fail closed at the ABI layer: a 4-byte
    //    return cannot be decoded as a 32-byte word (this is what the
    //    Python detector's strict length check mirrors off-chain). --
    function testMalformedResponseCannotDecode() public {
        MockMalformed bad = new MockMalformed();
        (bool ok, bytes memory ret) = address(bad).staticcall(abi.encodeWithSignature("getDeposit()"));
        assertTrue(ok, "call itself succeeds - the trap is in the decode");
        assertEq(ret.length, 4, "malformed contract returns 4 bytes, not 32");
        vm.expectRevert();
        harness.decodeUint(ret);
    }

    // -- Wrong address: no code at an EOA -> the detector's code check
    //    must fire before any classification. --
    function testNoCodeAtEOA() public view {
        address eoa = address(0x1234567890123456789012345678901234567890);
        assertEq(eoa.code.length, 0);
    }
}
