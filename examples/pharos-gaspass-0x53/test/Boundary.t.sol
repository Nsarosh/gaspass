// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassNativeSponsor} from "../src/GasPassNativeSponsor.sol";
import {ISponsor} from "../src/ISponsor.sol";
import {ReferenceApp} from "../src/ReferenceApp.sol";

/// @notice Minimal cheatcode surface (prank only) so this example needs
///         no forge-std / lib/ checkout: `forge test` in this folder
///         is fully self-contained.
interface Vm {
    function prank(address msgSender) external;
}

/// @title Boundary example: run(0) vs run(1) through the native sponsor.
/// @dev Mirrors the live type-0x53 proof shape (docs/BOUNDARY_PROOF.md
///      section 3): exact-edge sender budget of 150,000 gas x 1 gwei =
///      0.00015 PROS, target allowlist ON. Locally the "protocol" step
///      is emulated in order — willPay (as the sender, the confirmed
///      node-calls-as-sender model) then the target call — which is
///      exactly the ordering whose reserve-kept-on-revert outcome the
///      live proof recorded. This test proves local contract
///      behaviour only; it is not a live-chain claim.
contract BoundaryTest {
    Vm internal constant vm = Vm(0x7109709ECfa91a80626fF3989D68f67F5b1DD12D);

    uint256 internal constant CHAIN_ID = 688689; // Pharos Atlantic
    uint64 internal constant GAS_LIMIT = 150_000;
    uint256 internal constant FEE = 1 gwei;
    uint256 internal constant RESERVE = 150_000_000_000_000; // 0.00015 PROS

    GasPassNativeSponsor internal sponsor;
    ReferenceApp internal app;
    address internal alice = address(0xA11CE);
    address internal bob = address(0xB0B);

    function setUp() public {
        sponsor = new GasPassNativeSponsor(address(this), CHAIN_ID, 0);
        app = new ReferenceApp();
        sponsor.setTargetAllowlistEnabled(true);
        sponsor.setTargetAllowed(address(app), true);
        sponsor.grantSenderBudget(alice, RESERVE);
        sponsor.grantSenderBudget(bob, RESERVE);
    }

    function _ctx(address sender, uint64 nonce, uint256 runValue)
        internal
        view
        returns (ISponsor.PaymentContext memory ctx)
    {
        ISponsor.Call[] memory calls = new ISponsor.Call[](1);
        calls[0] = ISponsor.Call({
            to: address(app),
            value: 0,
            data: abi.encodeWithSelector(ReferenceApp.run.selector, runValue)
        });
        ctx = ISponsor.PaymentContext({
            chainId: CHAIN_ID,
            sender: sender,
            nonce: nonce,
            gasLimit: GAS_LIMIT,
            maxFeePerGas: FEE,
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }

    function _eq(uint256 got, uint256 want, string memory what) internal pure {
        require(got == want, what);
    }

    /// Boundary A: run(0) is approved at the exact budget edge, the
    /// target reverts, and the reserve is kept (budget back to 0).
    function test_run0_approvedThenReverts_reserveKept() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 0, 0);
        (uint8 decision, uint256 reserve, uint256 remaining) = sponsor.checkPayment(ctx);
        _eq(decision, 0, "run(0) preview must approve (Decision 0)");
        _eq(reserve, RESERVE, "reserve must be gasLimit x maxFeePerGas exactly");
        _eq(remaining, RESERVE, "exact edge: budget equals reserve");

        vm.prank(alice);
        require(sponsor.willPay(ctx), "willPay must approve run(0)");

        (bool ok,) = address(app).call(abi.encodeWithSelector(ReferenceApp.run.selector, uint256(0)));
        require(!ok, "run(0) target call must revert");
        _eq(sponsor.remainingBudget(alice), 0, "reserve kept despite target revert");
    }

    /// Control B: run(1) is approved and executes; same reserve kept.
    function test_run1_approvedAndExecutes() public {
        ISponsor.PaymentContext memory ctx = _ctx(bob, 0, 1);
        (uint8 decision,,) = sponsor.checkPayment(ctx);
        _eq(decision, 0, "run(1) preview must approve (Decision 0)");

        vm.prank(bob);
        require(sponsor.willPay(ctx), "willPay must approve run(1)");

        (bool ok,) = address(app).call(abi.encodeWithSelector(ReferenceApp.run.selector, uint256(1)));
        require(ok, "run(1) target call must succeed");
        _eq(app.lastValue(), 1, "run(1) must record its value");
        _eq(sponsor.remainingBudget(bob), 0, "reserve consumed on success too");
    }

    /// The wei edge: +1 wei of fee makes the reserve exceed the exact
    /// budget by exactly gasLimit wei -> Decision 9, nothing consumed.
    function test_overEdge_plusOneWeiFee_decision9() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 1, 1);
        ctx.maxFeePerGas = FEE + 1;
        (uint8 decision, uint256 reserve,) = sponsor.checkPayment(ctx);
        _eq(decision, 9, "+1 wei fee must reject Decision 9");
        _eq(reserve, RESERVE + GAS_LIMIT, "shortfall is exactly gasLimit wei");
        vm.prank(alice);
        require(!sponsor.willPay(ctx), "willPay must refuse the over-edge call");
        _eq(sponsor.remainingBudget(alice), RESERVE, "rejection consumes nothing");
    }

    /// Gas bound precedes budget: 300,001 -> Decision 8.
    function test_gasLimit300001_decision8() public view {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 2, 1);
        ctx.gasLimit = 300_001;
        (uint8 decision,,) = sponsor.checkPayment(ctx);
        _eq(decision, 8, "gasLimit 300,001 must reject Decision 8");
    }

    /// Deny-by-default allowlist: an unlisted target -> Decision 2,
    /// even with budget to cover it. No assumed allowlist pass.
    function test_unlistedTarget_decision2() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 3, 1);
        ctx.calls[0].to = address(0xDEAD);
        (uint8 decision,,) = sponsor.checkPayment(ctx);
        _eq(decision, 2, "unlisted target must reject Decision 2");
        vm.prank(alice);
        require(!sponsor.willPay(ctx), "willPay must refuse unlisted target");
        _eq(sponsor.remainingBudget(alice), RESERVE, "rejection consumes nothing");
    }

    /// Replay: a consumed (sender, nonce) can never consume again.
    function test_replayNonce_decision7() public {
        ISponsor.PaymentContext memory ctx = _ctx(alice, 4, 1);
        vm.prank(alice);
        require(sponsor.willPay(ctx), "first consumption must approve");
        sponsor.grantSenderBudget(alice, RESERVE); // budget is not the blocker
        (uint8 decision,,) = sponsor.checkPayment(ctx);
        _eq(decision, 7, "replayed nonce must reject Decision 7");
    }
}
