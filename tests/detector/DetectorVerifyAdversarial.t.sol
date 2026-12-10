// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RecoveryPlan} from "../../scripts/RecoveryPlan.sol";
import {DetectorVerify} from "../../scripts/DetectorVerify.sol";

/// @title AdversarialHarness - external wrappers so expectRevert can catch
///         library reverts (same pattern as S1's DetectorHarness).
contract AdversarialHarness {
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

    function lowEndCandidate(int256 s0, uint256 haltBound) external pure returns (uint256) {
        return DetectorVerify.lowEndCandidate(s0, haltBound);
    }

    function midWindowCandidate(int256 s0, uint256 haltBound, uint256 delta)
        external
        pure
        returns (uint256 topUp)
    {
        return DetectorVerify.midWindowCandidate(s0, haltBound, delta);
    }
}

/// @title DetectorVerifyAdversarialTest - Phase 8.5.25, Sergeant 2
/// @notice Forge-side cross-checks for Finding 7 (Python floor division vs
///         Solidity truncating division in the mid-window plan, and
///         RecoveryPlan's unsigned division when delta > haltBound).
///         STATUS — NOT RUN (see ADVERSARIAL_RESULTS.md §0).
contract DetectorVerifyAdversarialTest is Test {
    uint256 internal constant DELTA = 0.001 ether;
    uint256 internal constant HALT = 0.06 ether;

    AdversarialHarness internal harness;

    function setUp() public {
        harness = new AdversarialHarness();
    }

    // -- Finding 7, Solidity side: H - delta = -1 wei (odd, negative).
    //    Solidity int division truncates toward zero: landing 0.
    //    Python floor division gives -1. The two paths disagree by 1 wei.
    //    H / delta are scaled to HALT (0.06 ether) so the admissible
    //    landing band is non-empty: verifyTopUp's margin gate rejects any
    //    landing unless H + delta > 2 * MARGIN (0.001 ether), and the
    //    original toy values (H = 100, delta = 101) made the band empty,
    //    so verifyTopUp could never pass (8.5.61 coordinator fix).
    function testMidDeltaGtHaltOddSolidityTruncates() public view {
        uint256 topUp = harness.midWindowCandidate(int256(1 ether), HALT, HALT + 1);
        // landing = (HALT - (HALT + 1)) / 2 = 0 (trunc), so topUp = s0 - 0.
        assertEq(topUp, uint256(1 ether), "Solidity mid candidate must use trunc landing 0");
        int256 landing = harness.verifyTopUp(int256(1 ether), topUp, HALT, HALT + 1);
        assertEq(landing, 0, "Solidity mid landing must be 0, not -1");
    }

    // -- Finding 7, control: H - delta = -2 wei (even, negative).
    //    Floor and trunc agree (-1); no divergence.
    //    (Scaled to HALT for the same margin-gate reason as the odd test.)
    function testMidDeltaGtHaltEvenAgrees() public view {
        uint256 topUp = harness.midWindowCandidate(int256(1 ether), HALT, HALT + 2);
        assertEq(topUp, uint256(1 ether) + 1, "even case: landing -1, topUp s0+1");
        int256 landing = harness.verifyTopUp(int256(1 ether), topUp, HALT, HALT + 2);
        assertEq(landing, -1);
    }

    // -- Finding 7, RecoveryPlan side: planMidWindow uses UNSIGNED
    //    (haltBound - delta) / 2, which REVERTS (panic 0x11) when
    //    delta > haltBound — while the Python detector reports a mid plan
    //    VERIFIED for the same inputs. A "verified" plan RecoveryPlan
    //    cannot produce.
    function testRecoveryPlanMidRevertsWhenDeltaGtHalt() public {
        vm.expectRevert();
        harness.planMidWindow(int256(1 ether), 100, 101);
    }

    // -- Finding 7, H = 0 with odd delta: (0 - (10**15+1)) / 2.
    //    Solidity trunc: -500000000000000. Python floor: -500000000000001.
    function testMidZeroHaltOddDelta() public view {
        uint256 delta = 10 ** 15 + 1;
        uint256 topUp = harness.midWindowCandidate(int256(1 ether), 0, delta);
        int256 landing = harness.verifyTopUp(int256(1 ether), topUp, 0, delta);
        assertEq(landing, -500000000000000, "Solidity trunc landing");
    }

    // -- Finding 7, sweep: every (H, delta) with H < delta and (H - delta)
    //    odd must land on the TRUNC value, pinning the exact divergence set.
    //    Values are shifted up by HALT (the original values + HALT, so the
    //    10 (H, delta) pairs and their odd/even differences are unchanged)
    //    so every pair satisfies H + delta > 2 * MARGIN and the landing
    //    sits inside the margin-shrunk band; the original toy values
    //    (H in {0, 1, 100}) made the band empty and verifyTopUp reverted
    //    margin-edge before the trunc assertion could run (8.5.61
    //    coordinator fix).
    function testMidDivergenceSweep() public view {
        uint256[4] memory hs = [HALT, HALT + 1, HALT + 100, HALT + uint256(10 ** 15)];
        uint256[4] memory ds = [HALT + 1, HALT + 2, HALT + 101, HALT + uint256(10 ** 15 + 1)];
        for (uint256 i = 0; i < 4; i++) {
            for (uint256 j = 0; j < 4; j++) {
                uint256 h = hs[i];
                uint256 d = ds[j];
                if (d <= h) continue;
                int256 diff = int256(h) - int256(d); // negative
                int256 trunc = diff / 2; // Solidity trunc-toward-zero
                uint256 topUp = harness.midWindowCandidate(int256(1 ether), h, d);
                int256 landing = harness.verifyTopUp(int256(1 ether), topUp, h, d);
                assertEq(landing, trunc, "landing must equal trunc((H-delta)/2)");
                // NOTE: Python floor division gives trunc-1 exactly when
                // diff is odd — that 1-wei gap is Finding 7, pinned from
                // the Python side in test_adversarial.py::test_f7_*.
            }
        }
    }

    // -- RecoveryPlan low-end margin refusal (control): H below eps+margin.
    function testRecoveryPlanLowRevertsMarginWhenHaltBelowEpsilon() public {
        vm.expectRevert();
        harness.planLowEnd(int256(70 * 10 ** 15), 4 * 10 ** 14, DELTA);
    }

    // -- Margin edge, low side: landing exactly at -delta + MARGIN is
    //    ACCEPTED (strict gate) — both Python and Solidity must agree.
    function testVerifyAcceptsLandingExactlyAtLowMarginEdge() public view {
        int256 s0 = int256(0.1 ether);
        int256 landing = -int256(DELTA) + int256(0.0005 ether);
        uint256 t = uint256(s0 - landing);
        int256 got = harness.verifyTopUp(s0, t, HALT, DELTA);
        assertEq(got, landing);
    }

    // -- Stacking headroom with a negative landing (H = 0 mid case).
    function testStackingHeadroomNegativeLanding() public view {
        assertEq(DetectorVerify.stackingHeadroom(-int256(5 * 10 ** 14), DELTA), 5 * 10 ** 14);
        assertEq(RecoveryPlan.stackingHeadroom(-int256(5 * 10 ** 14), DELTA), 5 * 10 ** 14);
    }
}
