// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title Phase8515Sergeant3 — D-13 / N-CFG-3 re-derivation (base, a6f0741)
/// @notice Phase 8.5.15, Sergeant 3. SCOPE: D-13 + N-CFG-3 + ledger recount
///         + size watch ONLY. No CH-49/CH-50/CH-51 fix is attempted here.
///
///         Test 1 reproduces the CH-50 sliver at the STATE level. In its
///         ORIGINAL form it proved the sliver reachable on the base tree:
///         bind-nonzero (while DRAFT) -> update-to-zero while DRAFT ->
///         activate. It PASSED 2/2 on base a6f0741 (see
///         PHASE_8_5_15_S3_REPORT.md §1/§8), proving P-FLOAT-1
///         (`maxSpendPerTx != 0` for bound policies) FALSE as a code
///         property on that tree, so D-13's derivation could not stand
///         as PROVEN. On Sergeant 2's fixed branch f608452 the original
///         form FAILED with `CapRemovedWhileFunded` at the DRAFT update
///         step — the predicted promotion signal, confirming leg (a)
///         closes the funded path.
///
///         COORDINATOR CONVERSION (merged tree): the original form is a
///         falsification test — it can only pass while the hole is open,
///         so it can never be green on a fixed tree. It is converted
///         here to assert the CLOSURE: the DRAFT update must now revert
///         `CapRemovedWhileFunded`, the cap stays nonzero, and the
///         policy stays DRAFT. The base-run evidence is preserved in
///         the S3 report (§1/§8) and the phase fix report; this test
///         now guards that the sliver stays closed. It does NOT claim
///         D-13 is promoted (D-13 stays C — the degraded δ/2 bound
///         rests on the unproven residue term e, P13-03; see the S3
///         report §8.2). Sergeant 2's
///         `test_8515_CH50_prefundedDraftCapZeroingReverts` covers the
///         same sequence independently.
contract Phase8515Sergeant3Test is GasPassHarness {
    uint256 internal constant FEE_CEILING = 1 gwei;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

    /// @notice CH-50 sliver, state level: on the FIXED tree the
    ///         DRAFT cap-zeroing over a live deposit must revert
    ///         (Sergeant 2 leg (a)). Original form passed on base
    ///         a6f0741, proving the sliver reachable; this converted
    ///         form guards that it stays closed.
    function test_8515_D13_CH50_sliverReachableOnBase() public {
        assertEq(paymaster.getDeposit(), 10 ether, "unit pre-funded while unbound");

        // 1. Create a legitimate nonzero-cap policy (DRAFT).
        SponsorshipPolicy memory p = defaultPolicy();
        assertGt(p.maxSpendPerTx, 0, "fixture cap nonzero");
        bytes32 id = registry.createPolicy(p);
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.DRAFT), "DRAFT");

        // 2. Bind it while DRAFT, nonzero — the FG-1 leg at binding passes.
        paymaster.setFeeCeiling(FEE_CEILING);
        paymaster.setPolicyAllowed(id, true);
        assertEq(paymaster.boundPolicyId(), id, "bound nonzero");
        assertTrue(paymaster.allowedPolicies(id), "allowlisted");

        // 3. Update to zero cap WHILE STILL DRAFT over the live deposit.
        //    On base this succeeded (hole open). On the fixed tree leg
        //    (a) removes the FG-7 DRAFT exemption for the maxSpendPerTx
        //    leg, so it must revert CapRemovedWhileFunded.
        SponsorshipPolicy memory zeroed = registry.getPolicy(id);
        zeroed.maxSpendPerTx = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, id)
        );
        registry.updatePolicy(id, zeroed);

        // 4. Closure: the cap stays nonzero, the policy stays DRAFT,
        //    the sliver end state (bound + ACTIVE + zero-cap over a
        //    live deposit) is not reachable through this transition.
        assertGt(registry.getPolicy(id).maxSpendPerTx, 0, "cap stays nonzero");
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.DRAFT), "still DRAFT");
        assertEq(paymaster.boundPolicyId(), id, "still bound");
        assertTrue(paymaster.allowedPolicies(id), "still allowlisted");
        assertEq(paymaster.getDeposit(), 10 ether, "live deposit intact");
    }

    /// @notice Negative control: the same zeroing on a NON-DRAFT policy
    ///         is still blocked by FG-7 while funded (pins that the
    ///         exemption is DRAFT-specific, not a general absence).
    ///         Loosening on ACTIVE requires PAUSED first, so pause, then
    ///         the update must revert CapRemovedWhileFunded.
    function test_8515_D13_FG7_stillBlocksNonDraftZeroing() public {
        SponsorshipPolicy memory p = defaultPolicy();
        bytes32 id = registry.createPolicy(p);
        registry.activatePolicy(id);
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.ACTIVE), "ACTIVE");
        registry.pausePolicy(id);

        SponsorshipPolicy memory zeroed = registry.getPolicy(id);
        zeroed.maxSpendPerTx = 0;
        vm.expectRevert(
            abi.encodeWithSelector(GasPassRegistry.CapRemovedWhileFunded.selector, id)
        );
        registry.updatePolicy(id, zeroed);
    }
}
