// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @title Phase8511D3D6Adoption — D-3–D-6 adoption pins (Phase 8.5.11, Sergeant 2)
/// @notice Pins the adopted D-3 single-`E_p` definition as an executable
///         invariant. The other three adoptions are already pinned by
///         existing suites (cited in `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`):
///         D-4 by `Phase858TN1` (two units, F-U7-3) and `U7FundingLedger`
///         (second-policy binding reverts); D-6 by `Phase858ConfigGate`
///         (`test_gate_feeCeilingUnset`: fresh `feeCeiling() == 0` and
///         the gate fails closed with "feeCeiling-unset") and TN1
///         `test_TN1_procedureFailClosed` (`ProcedureRequiresFeeCeiling`);
///         D-5 by the absence of any timelock in project code (grep
///         evidence in the adoption record — not unit-testable on-chain).
///
///         D-3 (adopted 2026-12-08 under "Sob pass kor"): ONE definition,
///         `E_p := D0_p + N_p - X_p` (expected deposit only); the "escrow
///         set aside" reading is DELETED. In shipped storage terms the
///         identity is `E_p = fundedTotal - settledSpent - withdrawnTotal
///         + ledgerAdjustment` (paymaster header + `DepositRecorded`
///         comment). These tests assert that identity — as a formula, not
///         just as one value — across funding, withdrawal, and settlement,
///         and that the library's pure form agrees with the paymaster.
///         Any second `E_p` definition (e.g. an escrow-set-aside
///         computation) would make `expectedDeposit()` disagree with the
///         formula and fail these tests.
contract Phase8511D3D6AdoptionTest is GasPassHarness {
    bytes32 internal policyId;

    function setUp() public {
        deploySystem(); // funds 10 ether via depositToEntryPoint (mediated)
        policyId = createActivePolicy(user);
    }

    /// @notice The single-`E_p` identity, as a formula.
    function _assertSingleEp() internal view {
        int256 formula = int256(paymaster.fundedTotal()) + paymaster.ledgerAdjustment()
            - int256(paymaster.settledSpent()) - int256(paymaster.withdrawnTotal());
        assertEq(paymaster.expectedDeposit(), formula, "D-3: E_p is the single mediated-ledger definition");
        int256 libForm = GasPassPaymasterLib.expectedDepositValue(
            paymaster.fundedTotal(),
            paymaster.settledSpent(),
            paymaster.withdrawnTotal(),
            paymaster.ledgerAdjustment()
        );
        assertEq(libForm, formula, "D-3: library pure form agrees with the paymaster");
    }

    /// @notice D-3: the single-`E_p` identity holds at baseline and
    ///         across a mediated funding, a gated withdrawal, and a
    ///         settlement — the three ledger writes. A direct deposit
    ///         is NOT a ledger write and must not move `E_p` (that is
    ///         exactly what SHORT_obs detects; covered by
    ///         `test_u7_directDepositIsUnrecorded`).
    function test_d3_singleEpIdentityAcrossTransitions() public {
        _assertSingleEp();
        assertEq(paymaster.expectedDeposit(), int256(10 ether), "baseline E_p is the funded amount");

        paymaster.depositToEntryPoint(2 ether);
        assertEq(paymaster.fundedTotal(), 12 ether);
        _assertSingleEp();

        paymaster.withdrawFromEntryPoint(1 ether);
        assertEq(paymaster.withdrawnTotal(), 1 ether);
        assertEq(paymaster.expectedDeposit(), int256(11 ether));
        _assertSingleEp();

        sponsoredUserOp(user, policyId, 0, 0.01 ether);
        assertGt(paymaster.settledSpent(), 0, "settlement recorded X_p");
        _assertSingleEp();
        assertEq(paymaster.shortObserved(), 0, "clean settle: no drift between E_p and live D");
    }

    /// @notice D-3: the deleted "escrow set aside" reading has no
    ///         on-chain presence — `E_p` is a balance of the live
    ///         deposit, not a worst-case set-aside. The set-aside
    ///         quantity `WORST C_p + H_p` is NOT `E_p`: after funding
    ///         10 ether, `E_p` is 10 ether while the funding gate's
    ///         holdback `H_p` alone is 1.0603906 ether and the cap
    ///         `C_p` is 8.9396094 ether — `E_p` equals neither and is
    ///         not derived from them.
    function test_d3_epIsNotTheEscrowSetAside() public view {
        assertEq(paymaster.expectedDeposit(), int256(10 ether), "E_p is the expected deposit");
        assertEq(paymaster.FUNDING_FLOAT_TARGET(), 0.0406286 ether, "H is the float target, not E_p");
        assertTrue(paymaster.expectedDeposit() != int256(paymaster.FUNDING_FLOAT_TARGET()), "E_p != H");
    }
}
