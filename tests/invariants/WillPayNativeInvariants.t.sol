// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassWillPayPolicy} from "../../contracts/native/GasPassWillPayPolicy.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor} from "../../contracts/native/ISponsor.sol";

/// @title WillPay + NativeSponsor invariant tests (10H Round 4, S1).
/// @dev Neither native contract had a stateful invariant suite before
///      this round (only unit + two stateless fuzz tests each). The
///      test contract is its own handler; the fuzzer drives grant /
///      revoke / consume / settle / freeze sequences against BOTH
///      contracts and the invariants compare every ledger against a
///      ghost model. Ghost updates run only on observed success, so a
///      rejected consume (frozen / over budget / replay) never moves
///      the ghost — matching the contracts' no-state-change-on-reject
///      contract, which these invariants would catch if violated
///      (a deduction on a rejected consume desyncs remaining).
///
///      Accounting identities under test:
///        WillPay user:   remaining + consumed + revoked == granted
///        WillPay global: remaining + consumed == granted
///        WillPay settle: success + revert + unsettled == consumed
///        Native sender:  remaining + consumed + revoked == granted
///        Native settle:  success + revert <= consumed, and a consumed
///                        (sender, nonce) can NEVER approve again.
contract WillPayNativeInvariantsTest is Test {
    GasPassWillPayPolicy internal willPay;
    GasPassNativeSponsor internal nativeSponsor;

    address internal owner = makeAddr("r4-owner");
    address internal operator = makeAddr("r4-operator");
    address internal alice = makeAddr("r4-alice");
    address internal bob = makeAddr("r4-bob");
    address internal target = makeAddr("r4-target");

    uint256 internal constant CHAIN_ID = 688689;
    bytes4 internal constant SEL = bytes4(0x12345678);

    // ---- WillPay ghost ----
    mapping(address => uint256) internal ghostWpRevoked;
    uint256 internal ghostWpUnsettled; // consumed, not yet settled
    uint256 internal ghostWpConsumes; // successful consumeReserve count
    uint256[] internal wpOpenIds;
    mapping(uint256 => uint256) internal wpReserveOf;

    // ---- Native ghost ----
    mapping(address => uint256) internal ghostNatRevoked;
    mapping(address => uint64) internal natNextNonce;
    mapping(address => uint64) internal natLastConsumedNonce;
    mapping(address => bool) internal natHasConsumed;
    bool internal ghostReplayApproved; // must stay false forever

    function setUp() public {
        willPay = new GasPassWillPayPolicy(owner, 2 ether, 0);
        nativeSponsor = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        willPay.setOperator(operator, true);
        nativeSponsor.setOperator(operator, true);
        willPay.grantUserBudget(alice, 1 ether);
        willPay.grantUserBudget(bob, 1 ether);
        nativeSponsor.grantSenderBudget(alice, 1 ether);
        nativeSponsor.grantSenderBudget(bob, 1 ether);
        vm.stopPrank();

        bytes4[] memory selectors = new bytes4[](8);
        selectors[0] = this.handler_wpGrant.selector;
        selectors[1] = this.handler_wpConsume.selector;
        selectors[2] = this.handler_wpSettle.selector;
        selectors[3] = this.handler_wpRevokeOrFreeze.selector;
        selectors[4] = this.handler_natGrant.selector;
        selectors[5] = this.handler_natWillPay.selector;
        selectors[6] = this.handler_natSettleOrReplay.selector;
        selectors[7] = this.handler_natRevokeOrFreeze.selector;
        targetContract(address(this));
        targetSelector(FuzzSelector({addr: address(this), selectors: selectors}));
    }

    function _who(uint8 which) internal view returns (address) {
        return which % 2 == 0 ? alice : bob;
    }

    // ============ WillPay handlers ============

    function handler_wpGrant(uint8 which, uint256 amount) public {
        amount = bound(amount, 1, 1 ether);
        vm.prank(owner);
        if (which % 3 == 0) {
            willPay.addGlobalBudget(amount);
        } else {
            willPay.grantUserBudget(_who(which), amount);
        }
    }

    function handler_wpConsume(uint8 which, uint256 gasLimit, uint256 fee) public {
        gasLimit = bound(gasLimit, 1, 300_001); // include the reject-8 edge
        fee = bound(fee, 1, 10 gwei);
        vm.prank(operator);
        try willPay.consumeReserve(_who(which), target, SEL, gasLimit, fee) returns (uint256 id, uint256 reserve) {
            ghostWpUnsettled += reserve;
            ghostWpConsumes += 1;
            wpOpenIds.push(id);
            wpReserveOf[id] = reserve;
        } catch {
            // Rejected consume: ghost untouched. If the contract had
            // deducted anyway, invariant_wpUserIdentity desyncs.
        }
    }

    function handler_wpSettle(uint256 idx, bool succeeded) public {
        if (wpOpenIds.length == 0) return;
        uint256 i = idx % wpOpenIds.length;
        uint256 id = wpOpenIds[i];
        wpOpenIds[i] = wpOpenIds[wpOpenIds.length - 1];
        wpOpenIds.pop();
        vm.prank(operator);
        willPay.settleReservation(id, succeeded);
        ghostWpUnsettled -= wpReserveOf[id];
        delete wpReserveOf[id];
    }

    function handler_wpRevokeOrFreeze(uint8 which, bool flag) public {
        vm.startPrank(owner);
        if (which % 3 == 0) {
            willPay.setFrozen(flag);
        } else if (which % 3 == 1) {
            willPay.setUserFrozen(_who(which), flag);
        } else {
            address who = _who(which);
            ghostWpRevoked[who] += willPay.remainingBudget(who);
            willPay.revokeUserBudget(who);
        }
        vm.stopPrank();
    }

    // ============ Native handlers ============

    function handler_natGrant(uint8 which, uint256 amount) public {
        amount = bound(amount, 1, 1 ether);
        vm.prank(owner);
        nativeSponsor.grantSenderBudget(_who(which), amount);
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

    function handler_natWillPay(uint8 which, uint256 gasLimit, uint256 fee) public {
        address who = _who(which);
        gasLimit = bound(gasLimit, 1, 300_001);
        fee = bound(fee, 1, 10 gwei);
        uint64 nonce = natNextNonce[who]++;
        vm.prank(who);
        bool approved = nativeSponsor.willPay(_ctx(who, nonce, uint64(gasLimit), fee));
        if (approved) {
            natLastConsumedNonce[who] = nonce;
            natHasConsumed[who] = true;
        }
    }

    function handler_natSettleOrReplay(uint8 which, bool succeeded) public {
        address who = _who(which);
        if (!natHasConsumed[who]) return;
        uint64 nonce = natLastConsumedNonce[who];
        (, bool consumed, bool settled,) = nativeSponsor.consumption(who, nonce);
        if (consumed && !settled && which % 2 == 0) {
            vm.prank(operator);
            nativeSponsor.settle(who, nonce, succeeded);
        } else {
            // Replay attempt on a consumed nonce: must never approve,
            // even with a trivially affordable reserve. Top the sender
            // up first so budget cannot be the reason it rejects.
            vm.prank(owner);
            nativeSponsor.grantSenderBudget(who, 1 ether);
            vm.prank(who);
            bool approved = nativeSponsor.willPay(_ctx(who, nonce, 21_000, 1 gwei));
            if (approved) ghostReplayApproved = true;
        }
    }

    function handler_natRevokeOrFreeze(uint8 which, bool flag) public {
        vm.startPrank(owner);
        if (which % 3 == 0) {
            nativeSponsor.setFrozen(flag);
        } else if (which % 3 == 1) {
            nativeSponsor.setSenderFrozen(_who(which), flag);
        } else {
            address who = _who(which);
            ghostNatRevoked[who] += nativeSponsor.remainingBudget(who);
            nativeSponsor.revokeSenderBudget(who);
        }
        vm.stopPrank();
    }

    // ============ Invariants ============

    function invariant_wpUserAndGlobalIdentity() public view {
        address[2] memory users = [alice, bob];
        for (uint256 i = 0; i < 2; i++) {
            (uint256 remaining, uint256 granted, uint256 consumed) = willPay.userLedger(users[i]);
            assertEq(remaining + consumed + ghostWpRevoked[users[i]], granted, "wp user identity");
        }
        assertEq(
            willPay.globalRemainingBudget() + willPay.globalConsumedTotal(),
            willPay.globalGrantedTotal(),
            "wp global identity"
        );
    }

    function invariant_wpSettleAccountingAndIds() public view {
        assertEq(
            willPay.consumedOnSuccessTotal() + willPay.consumedOnRevertTotal() + ghostWpUnsettled,
            willPay.globalConsumedTotal(),
            "wp settle split"
        );
        // Ids are issued sequentially from 1 with no gaps and no reuse,
        // including across rejected consumes.
        assertEq(willPay.nextReservationId(), ghostWpConsumes + 1, "wp id sequence");
    }

    function invariant_natSenderIdentity() public view {
        address[2] memory users = [alice, bob];
        for (uint256 i = 0; i < 2; i++) {
            (uint256 remaining, uint256 granted, uint256 consumed, uint256 onSuccess, uint256 onRevert) =
                nativeSponsor.senderLedger(users[i]);
            assertEq(remaining + consumed + ghostNatRevoked[users[i]], granted, "nat sender identity");
            assertLe(onSuccess + onRevert, consumed, "nat settle split exceeds consumed");
        }
    }

    function invariant_natReplayNeverApproves() public view {
        assertFalse(ghostReplayApproved, "consumed nonce approved again");
    }
}
