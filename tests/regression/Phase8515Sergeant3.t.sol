// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title Phase8515Sergeant3 — D-13 / N-CFG-3 re-derivation (base, a6f0741)
/// @notice Phase 8.5.15, Sergeant 3. SCOPE: D-13 + N-CFG-3 + ledger recount
///         + size watch ONLY. No CH-49/CH-50/CH-51 fix is attempted here.
///
///         Test 1 reproduces the CH-50 sliver at the STATE level on the
///         base tree: bind-nonzero (while DRAFT) -> update-to-zero while
///         DRAFT -> activate. If it passes, a bound + ACTIVE policy with
///         `maxSpendPerTx == 0` exists over a live 10-ether deposit, so
///         P-FLOAT-1 (`maxSpendPerTx != 0` for bound policies) is FALSE
///         as a code property on this tree, and D-13's derivation — which
///         is correct only under P-FLOAT-1 (check 8 is skipped when the
///         cap is zero, GasPassPaymasterLib.sol:1133) — cannot stand as
///         PROVEN. The per-op spend in that state (0.307 ether/op) was
///         measured by Closer 13 S2 and re-run exact by the coordinator;
///         this test proves the state reachability those measurements
///         rest on, independently, on the base tree.
///
///         Expected: PASS on base a6f0741 (the hole is open).
///         After Sergeant 2's CH-50 fix lands, this test MUST FAIL
///         (the update or the activation must revert) — that failure is
///         the evidence that P-FLOAT-1 is restored. Do NOT "fix" this
///         test to pass on the fixed tree; its failure IS the signal.
///         CONFIRMED 2026-12-08 on S2 branch f608452: the sliver test
///         FAILS with `CapRemovedWhileFunded(<policyId>)` at the DRAFT
///         update step (leg (a) closes the funded path). The control
///         test still passes. See PHASE_8_5_15_S3_DRAFT_LEDGER.md §8.
contract Phase8515Sergeant3Test is GasPassHarness {
    uint256 internal constant FEE_CEILING = 1 gwei;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
    }

    /// @notice CH-50 sliver, state level: a bound + ACTIVE zero-cap
    ///         policy is reachable on the base tree.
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

        // 3. Update to zero cap WHILE STILL DRAFT. FG-7 is exempt for
        //    DRAFT (GasPassRegistry.sol:640: `stored.status != DRAFT`),
        //    and the DRAFT loosening exemption waives the PAUSED gate.
        //    The binding gate in setPolicyAllowed never re-runs.
        SponsorshipPolicy memory zeroed = registry.getPolicy(id);
        zeroed.maxSpendPerTx = 0;
        registry.updatePolicy(id, zeroed); // MUST succeed on base = hole open
        assertEq(registry.getPolicy(id).maxSpendPerTx, 0, "cap zeroed while DRAFT");
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.DRAFT), "still DRAFT");

        // 4. Activate. activatePolicy checks expiry + the defender-params
        //    latch only — it never checks maxSpendPerTx, and
        //    SponsorshipPolicy.validate() never rejects a zero cap.
        registry.activatePolicy(id); // MUST succeed on base = hole open
        assertEq(uint8(registry.getPolicy(id).status), uint8(PolicyStatus.ACTIVE), "ACTIVE");

        // 5. End state: bound + ACTIVE + zero-cap over a live deposit.
        //    P-FLOAT-1 is therefore FALSE as a code property on this tree.
        assertEq(paymaster.boundPolicyId(), id, "still bound");
        assertTrue(paymaster.allowedPolicies(id), "still allowlisted");
        assertEq(registry.getPolicy(id).maxSpendPerTx, 0, "zero-cap bound+ACTIVE");
        assertEq(paymaster.getDeposit(), 10 ether, "live deposit intact");

        // 6. D-13's bound reads X_rev <= H_halt + maxSpendPerTx = H_halt
        //    + 0 in this state. Check 8 (the only per-op cap enforcement
        //    at validation) is skipped for a zero cap
        //    (GasPassPaymasterLib.sol:1133), so no code path bounds the
        //    execution tail here — the D-13 bound is vacuous in this
        //    state. Recorded as an assertion on the code path's own
        //    condition: the cap the bound depends on is zero.
        assertEq(registry.getPolicy(id).maxSpendPerTx, 0, "D-13 tail bound vacuous");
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
