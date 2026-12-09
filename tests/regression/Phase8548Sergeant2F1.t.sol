// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {ConfigureGasPass} from "../../scripts/ConfigureGasPass.s.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @notice Test-facing wrapper over the ConfigureGasPass script: exposes
///         the internal policy builder so the F1 fix is assertable
///         without the network safety gate or a live RPC (those are
///         exercised by the Anvil replay).
contract ConfigureGasPassHarness is ConfigureGasPass {
    function buildPolicy(address admin, address paymasterAddr)
        external
        view
        returns (SponsorshipPolicy memory)
    {
        return _buildPolicy(admin, paymasterAddr);
    }
}

/// @title Phase8548Sergeant2F1 — fund-before-Configure regression tests (8.5.48, S2)
/// @notice F1: `ConfigureGasPass` created the initial policy with
///         `requiresReservation: false`, so the as-shipped Configure ->
///         Fund order failed at the Fund step with
///         `FundingGateRejected(policyId, "requiresReservation-false")`
///         (demonstrated live in the 8.5.47 ON rehearsal, Step 3
///         dry-run). The fix creates the policy with
///         `requiresReservation: true` (FG-8) so the as-shipped order
///         works; the runbook order swap (Fund before Configure) stays
///         as the documented fallback.
/// @dev The builder test FAILS on as-shipped code (it returns `false`);
///      the funding-success test FAILS on as-shipped code (the fund
///      reverts). The funding-rejection test PASSES on as-shipped code
///      too — it pins the exact failure the fix removes. Verified by
///      running this file against a pristine copy of the base tree
///      (see the S2 report).
contract Phase8548Sergeant2F1Test is GasPassHarness {
    ConfigureGasPassHarness internal configurer;
    bytes32 internal policyId;

    uint256 internal constant FEE_CEILING = 1 gwei;
    uint256 internal constant WINDOW = 3600;

    function setUp() public {
        deploySystem();
        configurer = new ConfigureGasPassHarness();
        // Mirror the runbook's defender configuration: the funding gate
        // only runs once cap + threshold + window are ALL nonzero, so
        // all three must be set for these tests to exercise the gate
        // (a never-configured defender skips the gate entirely).
        paymaster.setFeeCeiling(FEE_CEILING);
        defender.setGlobalSpendCap(10 ether);
        defender.setSpendRateThreshold(1e15);
        defender.setSpendRateWindow(WINDOW);
    }

    /// @notice F1 code fix: the policy `ConfigureGasPass` builds has
    ///         `requiresReservation == true` (FG-8). Fails on as-shipped
    ///         code, which builds it with `false`.
    function test_F1_configureBuildsPolicyWithRequiresReservation() public view {
        SponsorshipPolicy memory p =
            configurer.buildPolicy(address(this), address(paymaster));
        assertTrue(p.requiresReservation, "F1: Configure must set requiresReservation=true");
        assertEq(p.paymaster, address(paymaster), "policy bound to this paymaster");
        assertEq(p.maxSpendPerTx, 1 ether, "default maxSpendPerTx unchanged");
    }

    /// @notice Pins the exact 8.5.47 ON-rehearsal failure: a policy with
    ///         `requiresReservation == false` (what as-shipped Configure
    ///         built) makes `depositToEntryPoint` revert with
    ///         `FundingGateRejected(policyId, "requiresReservation-false")`.
    function test_F1_fundingGateRejectsRequiresReservationFalse() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.requiresReservation = false; // as-shipped ConfigureGasPass
        policyId = createActivePolicyFrom(p, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymaster.FundingGateRejected.selector,
                policyId,
                "requiresReservation-false"
            )
        );
        paymaster.depositToEntryPoint(5 ether);
    }

    /// @notice F1 fixed order: a policy built by the (fixed)
    ///         `ConfigureGasPass` builder funds successfully in the
    ///         as-shipped Configure -> Fund order — no order swap needed.
    ///         Fails on as-shipped code (the fund reverts, see above).
    /// @dev The gate compares the defender's configured cap/threshold
    ///      against the derivation for the post-funding total, so the
    ///      defender is configured with the EXACT derived values first
    ///      (the runbook's derivation step) — arbitrary values revert
    ///      `defender-cap-mismatch`. Derivation at 15 ether total,
    ///      feeCeiling 1 gwei: worstPrime 1.0000906, holdback 1.0603906,
    ///      cap 13.9396094 ether, threshold floor(4*cap/(5*3600))
    ///      = 3097690977777777.
    function test_F1_fundingSucceedsWithRequiresReservationTrue() public {
        SponsorshipPolicy memory p =
            configurer.buildPolicy(address(this), address(paymaster));
        policyId = createActivePolicyFrom(p, user);
        uint256 newTotal = entryPoint.balanceOf(address(paymaster)) + 5 ether;
        (,,, uint256 cap, uint256 threshold,) =
            paymaster.fundingDerivation(policyId, newTotal);
        assertEq(cap, 13.9396094 ether, "derived cap at 15 ether total");
        assertEq(threshold, 3_097_690_977_777_777, "derived threshold at 15 ether total");
        defender.setGlobalSpendCap(cap);
        defender.setSpendRateThreshold(threshold);
        uint256 depositBefore = entryPoint.balanceOf(address(paymaster));
        paymaster.depositToEntryPoint(5 ether);
        assertEq(
            entryPoint.balanceOf(address(paymaster)),
            depositBefore + 5 ether,
            "EntryPoint deposit must grow by the funded amount"
        );
    }
}
