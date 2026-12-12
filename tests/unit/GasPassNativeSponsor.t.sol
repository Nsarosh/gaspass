// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor} from "../../contracts/native/ISponsor.sol";

/// @notice Mock SponsorRegistry exposing only the evidenced views.
contract MockSponsorRegistry {
    function lockedBalanceOf(address) external pure returns (uint256) {
        return 410 ether;
    }

    function maxGasPriceOf(address) external pure returns (uint256) {
        return 20 gwei;
    }

    function withdrawalOf(address) external pure returns (uint256, uint256) {
        return (0, 0);
    }

    function getWithdrawDelayBlocks() external pure returns (uint256) {
        return 256;
    }
}

/// @title GasPassNativeSponsor tests (Gap 4, 2026-12-12).
/// @dev Parity anchors are the live ChallengeSponsor observations:
///      exact edge 100,000 x 200 gwei = 0.02 ether approves; +1 wei fee
///      rejects Decision 9; gasLimit 300,000 passes, 300,001 is
///      Decision 8; zero budget is Decision 9; reserve kept on revert.
contract GasPassNativeSponsorTest is Test {
    GasPassNativeSponsor internal sponsorContract;

    address internal owner = makeAddr("owner");
    address internal operator = makeAddr("operator");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal target = makeAddr("target");
    address internal target2 = makeAddr("target2");
    address internal stranger = makeAddr("stranger");
    address internal protocol = makeAddr("protocol");

    uint256 internal constant CHAIN_ID = 688689;
    bytes4 internal constant SEL = bytes4(0xa444f5e9); // ReferenceApp run(uint256)
    uint256 internal constant EDGE_RESERVE = 0.02 ether; // 100k * 200gwei

    function setUp() public {
        sponsorContract = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        sponsorContract.setOperator(operator, true);
        sponsorContract.setGuardian(guardian, true);
        sponsorContract.grantSenderBudget(alice, EDGE_RESERVE);
        vm.stopPrank();
    }

    function _ctx(address sender, uint64 nonce, uint64 gasLimit, uint256 fee)
        internal
        view
        returns (ISponsor.PaymentContext memory ctx)
    {
        ISponsor.Call[] memory calls = new ISponsor.Call[](1);
        calls[0] = ISponsor.Call({to: target, value: 0, data: abi.encodeWithSelector(SEL, uint256(1))});
        ctx = ISponsor.PaymentContext({
            chainId: CHAIN_ID,
            sender: sender,
            nonce: nonce,
            gasLimit: gasLimit,
            maxFeePerGas: fee,
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }

    function _willPay(ISponsor.PaymentContext memory ctx) internal returns (bool) {
        vm.prank(ctx.sender);
        return sponsorContract.willPay(ctx);
    }

    // ----------------------------------------------------------------
    // ABI shape
    // ----------------------------------------------------------------

    function test_willPaySelector_matchesResearchReport() public pure {
        assertEq(ISponsor.willPay.selector, bytes4(0x1e0cf379));
    }

    function test_checkPaymentSelector_matchesEvidencedTuple() public pure {
        // checkPayment((uint256,address,uint64,uint64,uint256,uint256,
        // (address,uint256,bytes)[],bytes)) — the step0-evidence shape.
        assertEq(ISponsor.checkPayment.selector, bytes4(0xba6e0dc6));
    }

    // ----------------------------------------------------------------
    // Decision parity (0 / 8 / 9)
    // ----------------------------------------------------------------

    function test_exactEdge_approves_willPayLeavesZero() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 100_000, 200 gwei);
        (uint8 decision, uint256 reserve, uint256 remaining) = sponsorContract.checkPayment(ctx);
        assertEq(decision, 0);
        assertEq(reserve, EDGE_RESERVE);
        assertEq(remaining, EDGE_RESERVE);

        assertTrue(_willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), 0);
    }

    function test_overEdge_plusOneWeiFee_rejects9_willPayFalse_noConsume() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 100_000, 200 gwei + 1);
        (uint8 decision, uint256 reserve, uint256 remaining) = sponsorContract.checkPayment(ctx);
        assertEq(decision, 9);
        assertEq(reserve, EDGE_RESERVE + 100_000);
        assertEq(remaining, EDGE_RESERVE);

        assertFalse(_willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE);
        (, bool consumed,,) = sponsorContract.consumption(alice, 0);
        assertFalse(consumed);
    }

    function test_gasBound_300kPasses_300001Rejects8_beforeBudget() public {
        (uint8 ok,,) = sponsorContract.checkPayment(_ctx(alice, 0, 300_000, 1 gwei));
        assertEq(ok, 0);
        // 8 precedes 9 even when the budget could never cover it.
        (uint8 tooHigh,,) = sponsorContract.checkPayment(_ctx(bob, 0, 300_001, 1 ether));
        assertEq(tooHigh, 8);
        assertFalse(_willPay(_ctx(alice, 1, 300_001, 1 gwei)));
    }

    function test_zeroBudget_rejects9() public {
        (uint8 decision,, uint256 remaining) = sponsorContract.checkPayment(_ctx(bob, 0, 150_000, 1 gwei));
        assertEq(decision, 9);
        assertEq(remaining, 0);
        assertFalse(_willPay(_ctx(bob, 0, 150_000, 1 gwei)));
    }

    function test_preview_isViewOnly_andRepeatable() public view {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 100_000, 200 gwei);
        (uint8 a,,) = sponsorContract.checkPayment(ctx);
        (uint8 b,,) = sponsorContract.checkPayment(ctx);
        assertEq(a, 0);
        assertEq(b, 0);
    }

    // ----------------------------------------------------------------
    // Reserve kept on revert / settle accounting
    // ----------------------------------------------------------------

    function test_reserveKeptOnRevert_settleFalseNoRefund() public {
        assertTrue(_willPay(_ctx(alice, 7, 150_000, 1 gwei)));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);

        vm.prank(operator);
        sponsorContract.settle(alice, 7, false);
        // No refund: remaining unchanged, revert total carries the reserve.
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);
        (,,, uint256 onSuccess, uint256 onRevert) = sponsorContract.senderLedger(alice);
        assertEq(onSuccess, 0);
        assertEq(onRevert, 0.00015 ether);
    }

    function test_settleSuccess_recordsAndNeverRefunds() public {
        assertTrue(_willPay(_ctx(alice, 3, 150_000, 1 gwei)));
        vm.prank(operator);
        sponsorContract.settle(alice, 3, true);
        (,,, uint256 onSuccess, uint256 onRevert) = sponsorContract.senderLedger(alice);
        assertEq(onSuccess, 0.00015 ether);
        assertEq(onRevert, 0);
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);
    }

    function test_settle_unknownOrDouble_reverts() public {
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(GasPassNativeSponsor.UnknownConsumption.selector, alice, uint64(99)));
        sponsorContract.settle(alice, 99, true);

        assertTrue(_willPay(_ctx(alice, 4, 150_000, 1 gwei)));
        vm.startPrank(operator);
        sponsorContract.settle(alice, 4, true);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassNativeSponsor.ConsumptionAlreadySettled.selector, alice, uint64(4))
        );
        sponsorContract.settle(alice, 4, false);
        vm.stopPrank();
    }

    // ----------------------------------------------------------------
    // Replay + caller model
    // ----------------------------------------------------------------

    function test_replay_sameNonceRejected7_evenWithDifferentFee() public {
        assertTrue(_willPay(_ctx(alice, 5, 150_000, 1 gwei)));
        (uint8 decision,,) = sponsorContract.checkPayment(_ctx(alice, 5, 150_000, 1 gwei));
        assertEq(decision, 7);
        assertFalse(_willPay(_ctx(alice, 5, 100_000, 1 gwei)));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);
    }

    function test_noncesMayConsumeOutOfOrder_eachOnce() public {
        vm.prank(owner);
        sponsorContract.grantSenderBudget(alice, 1 ether);
        assertTrue(_willPay(_ctx(alice, 11, 150_000, 1 gwei)));
        assertTrue(_willPay(_ctx(alice, 10, 150_000, 1 gwei)));
        assertFalse(_willPay(_ctx(alice, 11, 150_000, 1 gwei)));
    }

    function test_strangerCannotConsumeForAlice() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        vm.prank(stranger);
        assertFalse(sponsorContract.willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE);
        // The nonce is not burned by the stranger's attempt.
        assertTrue(_willPay(ctx));
    }

    function test_operatorAndOwnerCannotConsumeForAlice_byDefault() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        vm.prank(operator);
        assertFalse(sponsorContract.willPay(ctx));
        vm.prank(owner);
        assertFalse(sponsorContract.willPay(ctx));
    }

    function test_protocolCaller_whenSetMayConsume_strangerStillCannot() public {
        vm.prank(owner);
        sponsorContract.setProtocolCaller(protocol);
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        vm.prank(stranger);
        assertFalse(sponsorContract.willPay(ctx));
        vm.prank(protocol);
        assertTrue(sponsorContract.willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);
    }

    function test_perSenderIsolation() public {
        vm.prank(owner);
        sponsorContract.grantSenderBudget(bob, 0.01 ether);
        assertTrue(_willPay(_ctx(alice, 0, 150_000, 1 gwei)));
        assertEq(sponsorContract.remainingBudget(bob), 0.01 ether);
        assertTrue(_willPay(_ctx(bob, 0, 150_000, 1 gwei)));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE - 0.00015 ether);
    }

    // ----------------------------------------------------------------
    // Caps, allowlist, multi-call, value, payerData
    // ----------------------------------------------------------------

    function test_perTxReserveCap_exactPasses_overRejects4() public {
        vm.startPrank(owner);
        sponsorContract.setPerTxReserveCap(0.00015 ether);
        vm.stopPrank();
        (uint8 ok,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_000, 1 gwei));
        assertEq(ok, 0);
        (uint8 over,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_001, 1 gwei));
        assertEq(over, 4);
    }

    function test_selectorCap_andZeroCapBlocks() public {
        vm.prank(owner);
        sponsorContract.setSelectorCap(SEL, 0.0001 ether);
        (uint8 over,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_000, 1 gwei));
        assertEq(over, 3);
        vm.prank(owner);
        sponsorContract.setSelectorCap(SEL, 0);
        (uint8 blocked,,) = sponsorContract.checkPayment(_ctx(alice, 0, 1, 1));
        assertEq(blocked, 3);
        vm.prank(owner);
        sponsorContract.clearSelectorCap(SEL);
        (uint8 ok,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_000, 1 gwei));
        assertEq(ok, 0);
    }

    function test_targetAllowlist_denyByDefaultWhenEnabled() public {
        vm.startPrank(owner);
        sponsorContract.setTargetAllowlistEnabled(true);
        vm.stopPrank();
        (uint8 denied,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_000, 1 gwei));
        assertEq(denied, 2);
        vm.prank(owner);
        sponsorContract.setTargetAllowed(target, true);
        (uint8 ok,,) = sponsorContract.checkPayment(_ctx(alice, 0, 150_000, 1 gwei));
        assertEq(ok, 0);
    }

    function test_multiCall_defaultSingleOnly_thenOwnerRaises() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ISponsor.Call[] memory two = new ISponsor.Call[](2);
        two[0] = ctx.calls[0];
        two[1] = ISponsor.Call({to: target2, value: 0, data: abi.encodeWithSelector(SEL, uint256(2))});
        ctx.calls = two;
        (uint8 denied,,) = sponsorContract.checkPayment(ctx);
        assertEq(denied, 6);

        vm.prank(owner);
        sponsorContract.setMaxCalls(2);
        (uint8 ok,,) = sponsorContract.checkPayment(ctx);
        assertEq(ok, 0);
        assertTrue(_willPay(ctx));
    }

    function test_multiCall_secondCallAllowlistAndSelectorEnforced() public {
        vm.startPrank(owner);
        sponsorContract.setMaxCalls(2);
        sponsorContract.setTargetAllowlistEnabled(true);
        sponsorContract.setTargetAllowed(target, true);
        vm.stopPrank();
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ISponsor.Call[] memory two = new ISponsor.Call[](2);
        two[0] = ctx.calls[0];
        two[1] = ISponsor.Call({to: target2, value: 0, data: abi.encodeWithSelector(SEL, uint256(2))});
        ctx.calls = two;
        (uint8 denied,,) = sponsorContract.checkPayment(ctx);
        assertEq(denied, 2);
    }

    function test_valueCap_defaultZero_ownerMayRaise_totalAcrossCalls() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.calls[0].value = 1;
        (uint8 denied,,) = sponsorContract.checkPayment(ctx);
        assertEq(denied, 6);

        vm.startPrank(owner);
        sponsorContract.setMaxCalls(2);
        sponsorContract.setPerTxValueCap(1 ether);
        vm.stopPrank();
        ISponsor.Call[] memory two = new ISponsor.Call[](2);
        two[0] = ISponsor.Call({to: target, value: 0.6 ether, data: ""});
        two[1] = ISponsor.Call({to: target2, value: 0.6 ether, data: ""});
        ctx.calls = two;
        (uint8 overTotal,,) = sponsorContract.checkPayment(ctx);
        assertEq(overTotal, 6);
        two[1].value = 0.4 ether;
        ctx.calls = two;
        (uint8 ok,,) = sponsorContract.checkPayment(ctx);
        assertEq(ok, 0);
    }

    function test_payerData_failClosedUntilOwnerAllows() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.payerData = hex"deadbeef";
        (uint8 denied,,) = sponsorContract.checkPayment(ctx);
        assertEq(denied, 6);
        vm.prank(owner);
        sponsorContract.setPayerDataAllowed(true);
        (uint8 ok,,) = sponsorContract.checkPayment(ctx);
        assertEq(ok, 0);
    }

    function test_emptyDataCall_selectorZeroCapApplies() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.calls[0].data = "";
        vm.prank(owner);
        sponsorContract.setSelectorCap(bytes4(0), 0);
        (uint8 blocked,,) = sponsorContract.checkPayment(ctx);
        assertEq(blocked, 3);
    }

    // ----------------------------------------------------------------
    // Invalid requests + freeze + roles
    // ----------------------------------------------------------------

    function test_invalidRequests_reject6() public view {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.chainId = 1;
        (uint8 wrongChain,,) = sponsorContract.checkPayment(ctx);
        assertEq(wrongChain, 6);

        ctx = _ctx(address(0), 0, 150_000, 1 gwei);
        (uint8 zeroSender,,) = sponsorContract.checkPayment(ctx);
        assertEq(zeroSender, 6);

        ctx = _ctx(alice, 0, 0, 1 gwei);
        (uint8 zeroGas,,) = sponsorContract.checkPayment(ctx);
        assertEq(zeroGas, 6);

        ctx = _ctx(alice, 0, 150_000, 0);
        (uint8 zeroFee,,) = sponsorContract.checkPayment(ctx);
        assertEq(zeroFee, 6);

        ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.effectivePriorityFeePerGas = 1 gwei + 1;
        (uint8 priorityOverFee,,) = sponsorContract.checkPayment(ctx);
        assertEq(priorityOverFee, 6);

        ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.calls = new ISponsor.Call[](0);
        (uint8 noCalls,,) = sponsorContract.checkPayment(ctx);
        assertEq(noCalls, 6);

        ctx = _ctx(alice, 0, 150_000, 1 gwei);
        ctx.calls[0].to = address(0);
        (uint8 zeroTarget,,) = sponsorContract.checkPayment(ctx);
        assertEq(zeroTarget, 6);
    }

    function test_freeze_globalAndPerSender_settleStillRecords() public {
        assertTrue(_willPay(_ctx(alice, 1, 150_000, 1 gwei)));
        vm.prank(guardian);
        sponsorContract.setFrozen(true);
        (uint8 frozenDecision,,) = sponsorContract.checkPayment(_ctx(alice, 2, 150_000, 1 gwei));
        assertEq(frozenDecision, 1);
        assertFalse(_willPay(_ctx(alice, 2, 150_000, 1 gwei)));
        // Settlement of the already-consumed nonce still records.
        vm.prank(operator);
        sponsorContract.settle(alice, 1, false);

        // Guardian freezes, owner unfreezes (A-Z audit S1 F1).
        vm.prank(owner);
        sponsorContract.setFrozen(false);
        vm.prank(owner);
        sponsorContract.setSenderFrozen(alice, true);
        (uint8 senderFrozenDecision,,) = sponsorContract.checkPayment(_ctx(alice, 2, 150_000, 1 gwei));
        assertEq(senderFrozenDecision, 1);
        // Bob is unaffected by Alice's freeze (zero budget -> 9, not 1).
        (uint8 bobDecision,,) = sponsorContract.checkPayment(_ctx(bob, 0, 150_000, 1 gwei));
        assertEq(bobDecision, 9);
    }

    function test_roles_unauthorizedConfigReverts_guardianCannotMoveBudgets() public {
        vm.startPrank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.grantSenderBudget(alice, 1 ether);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.setPerTxReserveCap(1);
        vm.expectRevert(GasPassNativeSponsor.NotGuardianOrOwner.selector);
        sponsorContract.setFrozen(true);
        vm.expectRevert(GasPassNativeSponsor.NotOperator.selector);
        sponsorContract.settle(alice, 0, true);
        vm.stopPrank();

        vm.prank(guardian);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.grantSenderBudget(alice, 1 ether);
    }

    function test_twoStepOwnership() public {
        vm.prank(owner);
        sponsorContract.transferOwnership(bob);
        assertEq(sponsorContract.owner(), owner);
        vm.prank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotPendingOwner.selector);
        sponsorContract.acceptOwnership();
        vm.prank(bob);
        sponsorContract.acceptOwnership();
        assertEq(sponsorContract.owner(), bob);
    }

    function test_revokeBudget_keepsHistory() public {
        assertTrue(_willPay(_ctx(alice, 0, 150_000, 1 gwei)));
        vm.prank(owner);
        sponsorContract.revokeSenderBudget(alice);
        (uint256 remaining, uint256 granted, uint256 consumed,,) = sponsorContract.senderLedger(alice);
        assertEq(remaining, 0);
        assertEq(granted, EDGE_RESERVE);
        assertEq(consumed, 0.00015 ether);
    }

    function test_overflowReserve_saturatesAndRejects9_budgetUntouched() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 300_000, type(uint256).max);
        (uint8 decision, uint256 reserve,) = sponsorContract.checkPayment(ctx);
        assertEq(decision, 9);
        assertEq(reserve, type(uint256).max);
        assertFalse(_willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), EDGE_RESERVE);
    }

    function test_constructorGuards() public {
        vm.expectRevert(GasPassNativeSponsor.ZeroAddress.selector);
        new GasPassNativeSponsor(address(0), CHAIN_ID, 0);
        vm.expectRevert(GasPassNativeSponsor.ZeroChainId.selector);
        new GasPassNativeSponsor(owner, 0, 0);
    }

    // ----------------------------------------------------------------
    // Registry read-only helpers (never in the decision path)
    // ----------------------------------------------------------------

    function test_registryStatus_unsetReverts_setReadsEvidencedViews() public {
        vm.expectRevert(GasPassNativeSponsor.RegistryNotSet.selector);
        sponsorContract.registryStatus();

        MockSponsorRegistry registry = new MockSponsorRegistry();
        vm.prank(owner);
        sponsorContract.setSponsorRegistry(address(registry));
        (uint256 locked, uint256 maxGasPrice, uint256 delay) = sponsorContract.registryStatus();
        assertEq(locked, 410 ether);
        assertEq(maxGasPrice, 20 gwei);
        assertEq(delay, 256);
    }

    // ----------------------------------------------------------------
    // Fuzz: approved consume deducts exactly; preview/willPay agree
    // ----------------------------------------------------------------

    function testFuzz_approvedConsumeDeductsExactly(uint64 gasLimit, uint256 fee, uint64 nonce) public {
        gasLimit = uint64(bound(gasLimit, 1, 300_000));
        fee = bound(fee, 1, 1 ether);
        uint256 reserve = uint256(gasLimit) * fee;
        vm.prank(owner);
        sponsorContract.grantSenderBudget(alice, reserve);
        ISponsor.PaymentContext memory ctx = _ctx(alice, nonce, gasLimit, fee);
        (uint8 decision, uint256 previewReserve,) = sponsorContract.checkPayment(ctx);
        assertEq(decision, 0);
        assertEq(previewReserve, reserve);
        uint256 before = sponsorContract.remainingBudget(alice);
        assertTrue(_willPay(ctx));
        assertEq(sponsorContract.remainingBudget(alice), before - reserve);
        // Replay of the same nonce always fails afterwards.
        assertFalse(_willPay(ctx));
    }

    function testFuzz_overBudgetAlwaysRejects9(uint256 shortfall) public {
        shortfall = bound(shortfall, 1, 1 ether);
        // Reserve = EDGE_RESERVE + shortfall via fee on 100,000 gas is
        // only exact for multiples; instead grant less than the edge.
        vm.prank(owner);
        sponsorContract.revokeSenderBudget(alice);
        if (shortfall < EDGE_RESERVE) {
            vm.prank(owner);
            sponsorContract.grantSenderBudget(alice, EDGE_RESERVE - shortfall);
        }
        (uint8 decision,,) = sponsorContract.checkPayment(_ctx(alice, 0, 100_000, 200 gwei));
        assertEq(decision, 9);
    }
}
