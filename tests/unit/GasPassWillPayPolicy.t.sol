// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {console2} from "forge-std/console2.sol";
import {GasPassWillPayPolicy} from "../../contracts/native/GasPassWillPayPolicy.sol";
import {IGasPassWillPayPolicy} from "../../contracts/native/IGasPassWillPayPolicy.sol";

/// @title GasPassWillPayPolicy tests (Phase 8.5.97, Sergeant 3).
/// @dev Boundary parity anchors are the values observed live against
///      ChallengeSponsor (README "Quota boundaries"): exact edge
///      100,000 gas x 200 gwei = 0.02 ether approves and leaves zero;
///      +1 wei fee rejects Decision 9 with shortfall exactly
///      100,000 wei; gasLimit 300,000 passes, 300,001 is Decision 8;
///      zero quota is Decision 9; reserve is kept on revert.
contract GasPassWillPayPolicyTest is Test {
    GasPassWillPayPolicy internal policy;

    address internal sponsor = makeAddr("sponsor");
    address internal operator = makeAddr("operator");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal target = makeAddr("target");
    address internal stranger = makeAddr("stranger");

    bytes4 internal constant SEL = bytes4(0x12345678);
    bytes4 internal constant SEL2 = bytes4(0xabcdef01);

    uint256 internal constant EDGE_GAS = 100_000;
    uint256 internal constant EDGE_FEE = 200 gwei;
    uint256 internal constant EDGE_RESERVE = 0.02 ether; // 100k * 200gwei

    function setUp() public {
        policy = new GasPassWillPayPolicy(sponsor, 1 ether, 0);
        vm.startPrank(sponsor);
        policy.setOperator(operator, true);
        policy.setGuardian(guardian, true);
        policy.grantUserBudget(alice, EDGE_RESERVE);
        vm.stopPrank();
    }

    function _check(address user, uint256 gasLimit, uint256 fee)
        internal
        view
        returns (IGasPassWillPayPolicy.Decision memory)
    {
        return policy.checkPayment(user, target, SEL, gasLimit, fee);
    }

    function _consume(address user, uint256 gasLimit, uint256 fee)
        internal
        returns (uint256 id, uint256 reserve)
    {
        vm.prank(operator);
        return policy.consumeReserve(user, target, SEL, gasLimit, fee);
    }

    // ----------------------------------------------------------------
    // Boundary parity (observed ChallengeSponsor semantics).
    // ----------------------------------------------------------------

    function test_exactEdge_approves_andConsumeLeavesZero() public {
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, EDGE_FEE);
        assertEq(d.code, 0);
        assertEq(d.reserve, EDGE_RESERVE);
        assertEq(d.shortfall, 0);
        assertEq(d.userRemaining, EDGE_RESERVE);

        (uint256 id, uint256 reserve) = _consume(alice, EDGE_GAS, EDGE_FEE);
        assertEq(id, 1);
        assertEq(reserve, EDGE_RESERVE);
        assertEq(policy.remainingBudget(alice), 0);
        assertEq(policy.globalRemainingBudget(), 1 ether - EDGE_RESERVE);
    }

    function test_overEdge_plusOneWeiFee_rejects9_shortfallExact() public view {
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, EDGE_FEE + 1);
        assertEq(d.code, 9);
        assertEq(d.reserve, EDGE_RESERVE + 100_000);
        assertEq(d.shortfall, 100_000); // 100,000 gas x 1 wei
    }

    function test_overEdge_consumeRevertsWithCode9() public {
        vm.prank(operator);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassWillPayPolicy.PaymentNotApproved.selector, uint8(9), uint256(100_000))
        );
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, EDGE_FEE + 1);
        // Nothing deducted on a rejected consume.
        assertEq(policy.remainingBudget(alice), EDGE_RESERVE);
    }

    function test_gasLimit_300k_passes() public {
        vm.prank(sponsor);
        policy.grantUserBudget(alice, 1 ether);
        IGasPassWillPayPolicy.Decision memory d = _check(alice, 300_000, 1 gwei);
        assertEq(d.code, 0);
        assertEq(d.reserve, 300_000 * 1 gwei);
    }

    function test_gasLimit_300001_rejects8() public view {
        IGasPassWillPayPolicy.Decision memory d = _check(alice, 300_001, 1 gwei);
        assertEq(d.code, 8);
    }

    function test_gasLimitTooHigh_winsOverInsufficientBudget() public view {
        // Bob has zero budget; gas bound is reported first (documented order).
        IGasPassWillPayPolicy.Decision memory d = _check(bob, 300_001, EDGE_FEE);
        assertEq(d.code, 8);
    }

    function test_zeroQuota_rejects9_shortfallIsFullReserve() public view {
        IGasPassWillPayPolicy.Decision memory d = _check(bob, EDGE_GAS, EDGE_FEE);
        assertEq(d.code, 9);
        assertEq(d.userRemaining, 0);
        assertEq(d.shortfall, EDGE_RESERVE);
    }

    function test_reserveKeptOnRevert_noRefund() public {
        (uint256 id,) = _consume(alice, EDGE_GAS, EDGE_FEE);
        vm.prank(operator);
        policy.settleReservation(id, false); // target reverted
        assertEq(policy.remainingBudget(alice), 0);
        assertEq(policy.consumedOnRevertTotal(), EDGE_RESERVE);
        assertEq(policy.consumedOnSuccessTotal(), 0);
        (,, bool settled, bool succeeded) = policy.reservation(id);
        assertTrue(settled);
        assertFalse(succeeded);
    }

    function test_reserveConsumedOnSuccess_sameDeduction() public {
        (uint256 id,) = _consume(alice, EDGE_GAS, EDGE_FEE);
        vm.prank(operator);
        policy.settleReservation(id, true);
        assertEq(policy.remainingBudget(alice), 0);
        assertEq(policy.consumedOnSuccessTotal(), EDGE_RESERVE);
        assertEq(policy.consumedOnRevertTotal(), 0);
    }

    // ----------------------------------------------------------------
    // Isolation, global cap, per-tx cap, selector cap, allowlist.
    // ----------------------------------------------------------------

    function test_perUserIsolation() public {
        vm.prank(sponsor);
        policy.grantUserBudget(bob, 0.01 ether);
        _consume(alice, EDGE_GAS, EDGE_FEE);
        assertEq(policy.remainingBudget(alice), 0);
        assertEq(policy.remainingBudget(bob), 0.01 ether);
        // Alice exhausted does not block bob; bob exhausted does not
        // resurrect alice.
        assertEq(_check(bob, 50_000, EDGE_FEE).code, 0); // 0.01 ether exact
        assertEq(_check(alice, 50_000, EDGE_FEE).code, 9);
    }

    function test_globalCap_bindsWhenUserBudgetLarger() public {
        GasPassWillPayPolicy p = new GasPassWillPayPolicy(sponsor, EDGE_RESERVE, 0);
        vm.startPrank(sponsor);
        p.setOperator(operator, true);
        p.grantUserBudget(alice, 10 ether); // over-grant vs global
        vm.stopPrank();
        IGasPassWillPayPolicy.Decision memory d = p.checkPayment(alice, target, SEL, EDGE_GAS, EDGE_FEE + 1);
        assertEq(d.code, 9);
        assertEq(d.shortfall, 100_000); // shortfall measured vs global
        assertEq(d.globalRemaining, EDGE_RESERVE);
        // Exact edge against the global budget still approves.
        assertEq(p.checkPayment(alice, target, SEL, EDGE_GAS, EDGE_FEE).code, 0);
    }

    function test_perTxCap_exactPasses_overRejects4() public {
        vm.prank(sponsor);
        policy.setPerTxReserveCap(EDGE_RESERVE);
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 0);
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, EDGE_FEE + 1);
        assertEq(d.code, 4);
        assertEq(d.shortfall, 100_000);
        assertEq(d.effectiveCap, EDGE_RESERVE);
    }

    function test_selectorCap_exactPasses_overRejects3_otherSelectorUnaffected() public {
        vm.startPrank(sponsor);
        policy.grantUserBudget(alice, 1 ether);
        policy.setSelectorCap(SEL, EDGE_RESERVE);
        vm.stopPrank();
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 0);
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, EDGE_FEE + 1);
        assertEq(d.code, 3);
        assertEq(d.shortfall, 100_000);
        // A different selector has no cap.
        assertEq(policy.checkPayment(alice, target, SEL2, EDGE_GAS, EDGE_FEE + 1).code, 0);
    }

    function test_selectorCapZero_blocksSelectorEntirely() public {
        vm.prank(sponsor);
        policy.setSelectorCap(SEL, 0);
        IGasPassWillPayPolicy.Decision memory d = _check(alice, 21_000, 1 gwei);
        assertEq(d.code, 3);
        assertEq(d.shortfall, 21_000 * 1 gwei);
        // Clearing restores approval.
        vm.prank(sponsor);
        policy.clearSelectorCap(SEL);
        assertEq(_check(alice, 21_000, 1 gwei).code, 0);
    }

    function test_targetAllowlist_denyByDefaultWhenEnabled() public {
        vm.startPrank(sponsor);
        policy.setTargetAllowlistEnabled(true);
        vm.stopPrank();
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 2);
        vm.prank(sponsor);
        policy.setTargetAllowed(target, true);
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 0);
        // Disabling the allowlist restores open targets.
        vm.startPrank(sponsor);
        policy.setTargetAllowed(target, false);
        policy.setTargetAllowlistEnabled(false);
        vm.stopPrank();
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 0);
    }

    function test_effectiveCap_isTightestOfCaps() public {
        vm.startPrank(sponsor);
        policy.setPerTxReserveCap(0.05 ether);
        policy.setSelectorCap(SEL, 0.03 ether);
        vm.stopPrank();
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).effectiveCap, 0.03 ether);
        assertEq(policy.checkPayment(alice, target, SEL2, EDGE_GAS, EDGE_FEE).effectiveCap, 0.05 ether);
    }

    // ----------------------------------------------------------------
    // Freeze.
    // ----------------------------------------------------------------

    function test_globalFreeze_blocksCheckAndConsume_settleStillWorks() public {
        (uint256 id,) = _consume(alice, 50_000, EDGE_FEE); // half the budget
        vm.prank(guardian);
        policy.setFrozen(true);
        assertEq(_check(alice, 50_000, EDGE_FEE).code, 1);
        vm.prank(operator);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassWillPayPolicy.PaymentNotApproved.selector, uint8(1), uint256(0))
        );
        policy.consumeReserve(alice, target, SEL, 50_000, EDGE_FEE);
        // Settlement of an already-consumed reservation still records.
        vm.prank(operator);
        policy.settleReservation(id, true);
        // Unfreeze restores.
        vm.prank(sponsor);
        policy.setFrozen(false);
        assertEq(_check(alice, 50_000, EDGE_FEE).code, 0);
    }

    function test_userFreeze_blocksOnlyThatUser() public {
        vm.startPrank(sponsor);
        policy.grantUserBudget(bob, EDGE_RESERVE);
        policy.setUserFrozen(alice, true);
        vm.stopPrank();
        assertEq(_check(alice, EDGE_GAS, EDGE_FEE).code, 1);
        assertEq(_check(bob, EDGE_GAS, EDGE_FEE).code, 0);
    }

    // ----------------------------------------------------------------
    // Roles / adversarial access control.
    // ----------------------------------------------------------------

    function test_unauthorized_grantFreezeConfig_revert() public {
        vm.startPrank(stranger);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.grantUserBudget(stranger, 1 ether);
        vm.expectRevert(GasPassWillPayPolicy.NotGuardianOrOwner.selector);
        policy.setFrozen(true);
        vm.expectRevert(GasPassWillPayPolicy.NotGuardianOrOwner.selector);
        policy.setUserFrozen(alice, true);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setPerTxReserveCap(1);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setSelectorCap(SEL, type(uint256).max);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setTargetAllowed(target, true);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.addGlobalBudget(1 ether);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setOperator(stranger, true);
        vm.stopPrank();
    }

    function test_unauthorized_consumeAndSettle_revert() public {
        vm.prank(stranger);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, EDGE_FEE);
        (uint256 id,) = _consume(alice, EDGE_GAS, EDGE_FEE);
        vm.prank(stranger);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        policy.settleReservation(id, true);
        // Even the owner cannot consume/settle without the operator role.
        vm.prank(sponsor);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        policy.settleReservation(id, true);
    }

    function test_operatorRemoval_revokesConsume() public {
        vm.prank(sponsor);
        policy.setOperator(operator, false);
        vm.prank(operator);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, EDGE_FEE);
    }

    function test_guardian_cannotMoveBudgets() public {
        vm.startPrank(guardian);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.grantUserBudget(guardian, 1 ether);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, EDGE_FEE);
        vm.stopPrank();
    }

    function test_ownership_twoStep_oldOwnerLosesRights() public {
        vm.prank(stranger);
        vm.expectRevert(GasPassWillPayPolicy.NotPendingOwner.selector);
        policy.acceptOwnership();
        vm.prank(sponsor);
        policy.transferOwnership(bob);
        // Pending owner has no rights until accepting; old owner keeps his.
        vm.prank(bob);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.grantUserBudget(bob, 1 ether);
        vm.prank(bob);
        policy.acceptOwnership();
        assertEq(policy.owner(), bob);
        vm.prank(sponsor);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.grantUserBudget(sponsor, 1 ether);
    }

    function test_zeroAddressAndZeroAmount_guards() public {
        vm.expectRevert(GasPassWillPayPolicy.ZeroAddress.selector);
        new GasPassWillPayPolicy(address(0), 0, 0);
        vm.startPrank(sponsor);
        vm.expectRevert(GasPassWillPayPolicy.ZeroAddress.selector);
        policy.grantUserBudget(address(0), 1 ether);
        vm.expectRevert(GasPassWillPayPolicy.ZeroAmount.selector);
        policy.grantUserBudget(alice, 0);
        vm.expectRevert(GasPassWillPayPolicy.ZeroAmount.selector);
        policy.addGlobalBudget(0);
        vm.expectRevert(GasPassWillPayPolicy.ZeroAddress.selector);
        policy.transferOwnership(address(0));
        vm.stopPrank();
    }

    // ----------------------------------------------------------------
    // Invalid requests, overflow / saturating behaviour.
    // ----------------------------------------------------------------

    function test_invalidRequest_zeroGasZeroFeeZeroAddresses() public view {
        assertEq(_check(alice, 0, EDGE_FEE).code, 6);
        assertEq(_check(alice, EDGE_GAS, 0).code, 6);
        assertEq(policy.checkPayment(address(0), target, SEL, EDGE_GAS, EDGE_FEE).code, 6);
        assertEq(policy.checkPayment(alice, address(0), SEL, EDGE_GAS, EDGE_FEE).code, 6);
    }

    function test_overflow_reserveSaturates_rejects9_neverWraps() public {
        uint256 hugeFee = type(uint256).max / EDGE_GAS + 1;
        assertEq(policy.previewReserve(EDGE_GAS, hugeFee), type(uint256).max);
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, hugeFee);
        assertEq(d.code, 9);
        assertEq(d.reserve, type(uint256).max);
        assertEq(d.shortfall, type(uint256).max - EDGE_RESERVE);
        // Consume path also refuses; budget untouched.
        vm.prank(operator);
        vm.expectRevert();
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, hugeFee);
        assertEq(policy.remainingBudget(alice), EDGE_RESERVE);
    }

    function test_previewReserve_exactAndZero() public view {
        assertEq(policy.previewReserve(EDGE_GAS, EDGE_FEE), EDGE_RESERVE);
        assertEq(policy.previewReserve(0, EDGE_FEE), 0);
        assertEq(policy.previewReserve(EDGE_GAS, 0), 0);
        assertEq(policy.previewReserve(300_000, 200 gwei), 0.06 ether);
    }

    function test_doubleSettleAndUnknownReservation_revert() public {
        (uint256 id,) = _consume(alice, EDGE_GAS, EDGE_FEE);
        vm.startPrank(operator);
        policy.settleReservation(id, true);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassWillPayPolicy.ReservationAlreadySettled.selector, id)
        );
        policy.settleReservation(id, false);
        vm.expectRevert(abi.encodeWithSelector(GasPassWillPayPolicy.UnknownReservation.selector, uint256(999)));
        policy.settleReservation(999, true);
        vm.expectRevert(abi.encodeWithSelector(GasPassWillPayPolicy.UnknownReservation.selector, uint256(0)));
        policy.settleReservation(0, true);
        vm.stopPrank();
        // Double-settle attempt did not double-count.
        assertEq(policy.consumedOnSuccessTotal(), EDGE_RESERVE);
        assertEq(policy.consumedOnRevertTotal(), 0);
    }

    function test_revokeUserBudget_zeroesRemaining_keepsHistory() public {
        _consume(alice, 50_000, EDGE_FEE);
        vm.prank(sponsor);
        policy.revokeUserBudget(alice);
        assertEq(policy.remainingBudget(alice), 0);
        (uint256 remaining, uint256 granted, uint256 consumed) = policy.userLedger(alice);
        assertEq(remaining, 0);
        assertEq(granted, EDGE_RESERVE);
        assertEq(consumed, EDGE_RESERVE / 2);
        assertEq(_check(alice, 50_000, EDGE_FEE).code, 9);
    }

    function test_repeatedConsume_drainsExactly_thenRejects() public {
        vm.prank(sponsor);
        policy.grantUserBudget(alice, EDGE_RESERVE); // now 0.04 total
        _consume(alice, EDGE_GAS, EDGE_FEE);
        _consume(alice, EDGE_GAS, EDGE_FEE);
        assertEq(policy.remainingBudget(alice), 0);
        assertEq(_check(alice, 1, 1).code, 9); // even 1 wei reserve
        assertEq(_check(alice, 1, 1).shortfall, 1);
    }

    function test_checkPayment_isView_noStateChange() public view {
        uint256 before = policy.remainingBudget(alice);
        _check(alice, EDGE_GAS, EDGE_FEE);
        _check(alice, EDGE_GAS, EDGE_FEE + 1);
        assertEq(policy.remainingBudget(alice), before);
        assertEq(policy.nextReservationId(), 1);
    }

    function test_limitsGetter() public {
        vm.prank(sponsor);
        policy.setPerTxReserveCap(0.05 ether);
        (uint256 maxGas, uint256 cap, uint256 globalRemaining, bool frozen_, bool allowlist) = policy.limits();
        assertEq(maxGas, 300_000);
        assertEq(cap, 0.05 ether);
        assertEq(globalRemaining, 1 ether);
        assertFalse(frozen_);
        assertFalse(allowlist);
    }

    // ----------------------------------------------------------------
    // Fuzz + gas measurement.
    // ----------------------------------------------------------------

    /// @dev Any in-bound request whose reserve fits both budgets (no caps
    ///      configured) approves, and consuming deducts exactly reserve.
    function testFuzz_approvedConsume_deductsExactReserve(uint256 gasLimit, uint256 fee) public {
        gasLimit = bound(gasLimit, 1, 300_000);
        fee = bound(fee, 1, 200 gwei);
        uint256 reserve = gasLimit * fee; // <= 0.06 ether, no overflow
        vm.prank(sponsor);
        policy.grantUserBudget(alice, reserve);
        uint256 userBefore = policy.remainingBudget(alice);
        uint256 globalBefore = policy.globalRemainingBudget();
        assertEq(_check(alice, gasLimit, fee).code, 0);
        (, uint256 consumed) = _consume(alice, gasLimit, fee);
        assertEq(consumed, reserve);
        assertEq(policy.remainingBudget(alice), userBefore - reserve);
        assertEq(policy.globalRemainingBudget(), globalBefore - reserve);
    }

    /// @dev One wei of fee over any exact-edge budget always rejects 9
    ///      with shortfall == gasLimit (wei), for any in-bound gasLimit.
    function testFuzz_overEdge_shortfallEqualsGasLimit(uint256 gasLimit) public {
        gasLimit = bound(gasLimit, 1, 300_000);
        GasPassWillPayPolicy p = new GasPassWillPayPolicy(sponsor, 10 ether, 0);
        vm.prank(sponsor);
        p.grantUserBudget(alice, gasLimit * EDGE_FEE);
        IGasPassWillPayPolicy.Decision memory d =
            p.checkPayment(alice, target, SEL, gasLimit, EDGE_FEE + 1);
        assertEq(d.code, 9);
        assertEq(d.shortfall, gasLimit);
        assertEq(p.checkPayment(alice, target, SEL, gasLimit, EDGE_FEE).code, 0);
    }

    function test_gas_checkPaymentAndConsume() public {
        // Cold measurement (first touch: cold account + cold slots).
        uint256 g0 = gasleft();
        IGasPassWillPayPolicy.Decision memory d = _check(alice, EDGE_GAS, EDGE_FEE);
        uint256 checkGasCold = g0 - gasleft();
        assertEq(d.code, 0);
        console2.log("checkPayment gas (cold):", checkGasCold);
        assertLt(checkGasCold, 30_000);

        // Warm measurement (same slots/account already touched).
        g0 = gasleft();
        d = _check(alice, EDGE_GAS, EDGE_FEE);
        uint256 checkGasWarm = g0 - gasleft();
        assertEq(d.code, 0);
        console2.log("checkPayment gas (warm):", checkGasWarm);
        assertLt(checkGasWarm, checkGasCold);

        vm.prank(operator);
        g0 = gasleft();
        policy.consumeReserve(alice, target, SEL, EDGE_GAS, EDGE_FEE);
        uint256 consumeGas = g0 - gasleft();
        console2.log("consumeReserve gas:", consumeGas);
        assertLt(consumeGas, 170_000);
    }
}
