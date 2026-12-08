// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {GasPassNFT} from "../../contracts/GasPassNFT.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {IEntryPointV07} from "../../contracts/IEntryPointV07.sol";
import {BrickDetector} from "../../scripts/DetectBrickedPaymaster.s.sol";

/// @title Phase8511BrickDetector — F-S1-1 (option (a)) monitor proof
/// @notice Phase 8.5.11, Sergeant 1. Proves the off-chain brick
///         detector in `scripts/DetectBrickedPaymaster.s.sol`
///         against a REAL EntryPoint v0.7.0 (etched fixture, codehash
///         pinned — same harness as `U7RealEntryPointTest`) and the
///         real paymaster, funded through the mediated path only.
///
///         The detector must:
///           (i)   flag a unit bricked by a direct deposit above δ;
///           (ii)  NOT flag a healthy unit (no false positive);
///           (iii) NOT flag an in-band gap <= δ (no false positive).
///         Boundary tests pin the band edges exactly (SHORT_obs ==
///         -δ is healthy; -δ - 1 wei is bricked; SHORT_obs ==
///         H_halt is healthy; H_halt + 1 wei is a shortfall halt),
///         so a broken detector — wrong δ, `<=` instead of `<`, or
///         a hard-coded band that drifted from the shipped check —
///         FAILS these tests. A mutation check (flipping `<` to
///         `<=` in `BrickDetector.classify`) was run during
///         development and the boundary tests failed, as required;
///         the mutation was reverted. See the 8.5.11 report.
///
///         The brick itself is cross-checked, not just the detector's
///         opinion: after a >δ direct deposit, `rebaselineDeposit()`
///         (paused, owner) reverts `UnaccountedSurplus` — the exact
///         F-S1-1 permanence property proven in 8.5.8
///         (`test_oe1_directDepositTripsLowerSideNotUpper`).
contract Phase8511BrickDetectorTest is Test {
    address internal constant ENTRYPOINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    bytes32 internal constant ENTRYPOINT_CODEHASH =
        0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58;

    IEntryPointV07 internal entryPoint;
    GasPassRegistry internal registry;
    SelfDefendingController internal defender;
    GasStreamController internal stream;
    GasPassNFT internal nft;
    GasPassPaymaster internal paymaster;
    address internal guardian = makeAddr("guardian");

    uint256 internal constant DELTA = 0.001 ether;
    uint256 internal constant HALT_BOUND = 0.06 ether;

    function setUp() public {
        vm.warp(1_700_000_000);
        bytes memory epCode = vm.parseBytes(vm.readFile("tests/fixtures/entrypoint-v07-runtime.hex"));
        assertEq(keccak256(epCode), ENTRYPOINT_CODEHASH, "fixture must be the pinned EntryPoint code");
        vm.etch(ENTRYPOINT, epCode);
        entryPoint = IEntryPointV07(ENTRYPOINT);

        registry = new GasPassRegistry();
        defender = new SelfDefendingController(address(registry), registry.previewNextPolicyId());
        stream = new GasStreamController(address(this), address(registry));
        nft = new GasPassNFT("https://example.invalid/gaspass/{id}.json", address(this));
        paymaster = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defender), address(stream), address(this), guardian, 900
        );
        registry.setEntitlementToken(address(nft));

        vm.deal(address(paymaster), 100 ether);
        paymaster.depositToEntryPoint(10 ether);
    }

    /// @notice (ii) Healthy unit: mediated funding only, SHORT_obs == 0.
    ///         The detector must report Healthy — no false positive.
    function test_detector_healthyUnitNotFlagged() public view {
        BrickDetector.Report memory r = BrickDetector.detect(address(paymaster));
        assertEq(uint256(r.status), uint256(BrickDetector.Status.Healthy), "fresh unit must be Healthy");
        assertEq(r.shortObserved, 0, "SHORT_obs is 0 in a clean mediated-only flow");
        assertEq(r.expectedDeposit, int256(10 ether), "E_p is the mediated funding");
        assertEq(r.liveDeposit, 10 ether, "D_live is the mediated funding");
        assertEq(r.delta, DELTA, "detector reads delta from the paymaster");
        assertEq(r.haltBound, HALT_BOUND, "detector reads H_halt from the paymaster");
    }

    /// @notice (i) Bricked unit: a 0.002 ether permissionless direct
    ///         deposit (> δ) is detected as BrickedSurplus, and the
    ///         brick is real — rebaseline reverts UnaccountedSurplus.
    function test_detector_brickedAboveDeltaDetected() public {
        vm.deal(address(this), 0.002 ether);
        entryPoint.depositTo{value: 0.002 ether}(address(paymaster));
        assertEq(paymaster.getDeposit(), 10.002 ether, "direct deposit lands in D_live only");

        BrickDetector.Report memory r = BrickDetector.detect(address(paymaster));
        assertEq(uint256(r.status), uint256(BrickDetector.Status.BrickedSurplus), "0.002 ether direct deposit must brick");
        assertEq(r.shortObserved, -int256(0.002 ether), "SHORT_obs is the unattributed surplus, negated");
        assertEq(r.expectedDeposit, int256(10 ether), "E_p unmoved by a direct deposit");

        // Cross-check: the brick is real, not detector opinion.
        paymaster.pause();
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.UnaccountedSurplus.selector, int256(-0.002 ether), DELTA
            )
        );
        paymaster.rebaselineDeposit();
        paymaster.unpause();
    }

    /// @notice (iii) In-band gap: a 0.0005 ether direct deposit
    ///         (<= δ) is NOT flagged — validation tolerates it, so
    ///         the detector must too.
    function test_detector_inBandGapNotFlagged() public {
        vm.deal(address(this), 0.0005 ether);
        entryPoint.depositTo{value: 0.0005 ether}(address(paymaster));

        BrickDetector.Report memory r = BrickDetector.detect(address(paymaster));
        assertEq(uint256(r.status), uint256(BrickDetector.Status.Healthy), "in-band surplus must stay Healthy");
        assertEq(r.shortObserved, -int256(0.0005 ether), "SHORT_obs records the small surplus");
    }

    /// @notice Band edge, lower side: a direct deposit of EXACTLY δ
    ///         leaves SHORT_obs == -δ, which is inside the band
    ///         (the on-chain check reverts only on strict `< -δ`).
    ///         A detector using `<=` here is broken and must fail.
    function test_detector_boundaryExactlyDeltaIsHealthy() public {
        vm.deal(address(this), DELTA);
        entryPoint.depositTo{value: DELTA}(address(paymaster));

        BrickDetector.Report memory r = BrickDetector.detect(address(paymaster));
        assertEq(r.shortObserved, -int256(DELTA), "SHORT_obs == -delta at the edge");
        assertEq(uint256(r.status), uint256(BrickDetector.Status.Healthy), "SHORT_obs == -delta is healthy");
    }

    /// @notice Band edge, lower side + 1 wei: δ + 1 wei of direct
    ///         deposit bricks. Together with the test above this
    ///         pins the boundary to a single wei.
    function test_detector_boundaryDeltaPlusOneWeiIsBricked() public {
        vm.deal(address(this), DELTA + 1);
        entryPoint.depositTo{value: DELTA + 1}(address(paymaster));

        BrickDetector.Report memory r = BrickDetector.detect(address(paymaster));
        assertEq(r.shortObserved, -int256(DELTA) - 1, "SHORT_obs == -delta - 1 wei");
        assertEq(uint256(r.status), uint256(BrickDetector.Status.BrickedSurplus), "delta + 1 wei must brick");
    }

    /// @notice Band edges, upper side (pure classification — a live
    ///         shortfall needs unaccounted outflow, which no
    ///         ledger-tracked flow produces; the pure form is the
    ///         same code path the detector uses). SHORT_obs == H_halt
    ///         is healthy; H_halt + 1 wei is a shortfall halt, and
    ///         it is classified distinctly from the F-S1-1 brick.
    function test_detector_shortfallSideBoundaries() public pure {
        assertEq(
            uint256(BrickDetector.classify(int256(HALT_BOUND), DELTA, HALT_BOUND)),
            uint256(BrickDetector.Status.Healthy),
            "SHORT_obs == H_halt is healthy"
        );
        assertEq(
            uint256(BrickDetector.classify(int256(HALT_BOUND) + 1, DELTA, HALT_BOUND)),
            uint256(BrickDetector.Status.HaltedShortfall),
            "H_halt + 1 wei is a shortfall halt"
        );
        assertEq(
            uint256(BrickDetector.classify(-int256(DELTA) - 1, DELTA, HALT_BOUND)),
            uint256(BrickDetector.Status.BrickedSurplus),
            "pure classify agrees on the lower edge"
        );
        assertEq(
            uint256(BrickDetector.classify(-int256(DELTA), DELTA, HALT_BOUND)),
            uint256(BrickDetector.Status.Healthy),
            "pure classify agrees SHORT_obs == -delta is healthy"
        );
    }
}
