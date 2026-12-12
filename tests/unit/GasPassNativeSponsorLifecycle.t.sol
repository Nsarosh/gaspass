// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor} from "../../contracts/native/ISponsor.sol";
import {DeployNativeSponsor} from "../../scripts/DeployNativeSponsor.s.sol";

/// @notice Faithful mock of the Atlantic SponsorRegistry lifecycle
///         semantics per the organizer starter kit (v0.20.0) /
///         SPONSOR_POLICY_NOTES: every mutating call is keyed by
///         msg.sender (the payer), `withdraw` is full-exit only and
///         stops sponsorship while pending, `claim` pays the payer
///         after `getWithdrawDelayBlocks()` blocks.
contract MockLifecycleRegistry {
    uint256 public constant DELAY = 256;

    mapping(address => uint256) public locked;
    mapping(address => uint256) public cap;
    mapping(address => uint256) public pendingAmount;
    mapping(address => uint256) public pendingReadyBlock;
    bool public failSetMaxGasPrice;

    error RegistryBoom();
    error NotFullExit(uint256 amount, uint256 lockedBalance);
    error ExitAlreadyPending();
    error NoPendingExit();
    error ExitNotReady(uint256 readyBlock);
    error ClaimTransferFailed();

    function setFailSetMaxGasPrice(bool fail) external {
        failSetMaxGasPrice = fail;
    }

    function lock() external payable {
        locked[msg.sender] += msg.value;
    }

    function lockFor(address payer) external payable {
        locked[payer] += msg.value;
    }

    function setMaxGasPrice(uint256 price) external {
        if (failSetMaxGasPrice) revert RegistryBoom();
        cap[msg.sender] = price;
    }

    function withdraw(uint256 amount) external {
        if (pendingAmount[msg.sender] != 0) revert ExitAlreadyPending();
        if (amount != locked[msg.sender] || amount == 0) {
            revert NotFullExit(amount, locked[msg.sender]);
        }
        locked[msg.sender] = 0;
        pendingAmount[msg.sender] = amount;
        pendingReadyBlock[msg.sender] = block.number + DELAY;
    }

    function claim() external {
        uint256 amount = pendingAmount[msg.sender];
        if (amount == 0) revert NoPendingExit();
        if (block.number < pendingReadyBlock[msg.sender]) {
            revert ExitNotReady(pendingReadyBlock[msg.sender]);
        }
        pendingAmount[msg.sender] = 0;
        pendingReadyBlock[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert ClaimTransferFailed();
    }

    function lockedBalanceOf(address payer) external view returns (uint256) {
        return locked[payer];
    }

    function maxGasPriceOf(address payer) external view returns (uint256) {
        return cap[payer];
    }

    function withdrawalOf(address payer) external view returns (uint256, uint256) {
        return (pendingAmount[payer], pendingReadyBlock[payer]);
    }

    function getWithdrawDelayBlocks() external pure returns (uint256) {
        return DELAY;
    }
}

/// @notice Owner contract that tries to reenter during the claim sweep.
contract ReentrantOwner {
    GasPassNativeSponsor public sponsor;
    bool public reentryClaimSucceeded;
    bool public reentrySweepSucceeded;
    uint256 public received;

    function bind(GasPassNativeSponsor sponsor_) external {
        sponsor = sponsor_;
    }

    function claim() external {
        sponsor.claimVaultExit();
    }

    receive() external payable {
        received += msg.value;
        try sponsor.claimVaultExit() {
            reentryClaimSucceeded = true;
        } catch {}
        try sponsor.sweepNative(payable(address(this))) {
            reentrySweepSucceeded = true;
        } catch {}
    }
}

contract RejectingRecipient {
    receive() external payable {
        revert("no");
    }
}

/// @title GasPassNativeSponsor SponsorRegistry lifecycle tests.
/// @dev Organizer (Code Cao, 2026-12-12): the sponsor must wire
///      setMaxGasPrice / withdraw / claim / receive itself, because the
///      registry keys every lifecycle call by msg.sender = the payer
///      contract. Wrappers are owner-only; registry reverts bubble.
contract GasPassNativeSponsorLifecycleTest is Test {
    GasPassNativeSponsor internal sponsorContract;
    MockLifecycleRegistry internal registry;

    address internal owner = makeAddr("owner");
    address internal operator = makeAddr("operator");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");
    address internal stranger = makeAddr("stranger");
    address internal target = makeAddr("target");

    uint256 internal constant CHAIN_ID = 688689;

    function setUp() public {
        registry = new MockLifecycleRegistry();
        sponsorContract = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        sponsorContract.setSponsorRegistry(address(registry));
        sponsorContract.setOperator(operator, true);
        sponsorContract.setGuardian(guardian, true);
        vm.stopPrank();
        vm.deal(owner, 1_000 ether);
        vm.deal(stranger, 10 ether);
    }

    function _fund(uint256 amount) internal {
        vm.prank(owner);
        sponsorContract.fundAndLock{value: amount}();
    }

    // ─── Interface selector pins (starter-kit ISponsorRegistry) ──────

    function test_registrySelectorPins() public pure {
        assertEq(bytes4(keccak256("setMaxGasPrice(uint256)")), bytes4(0xd2fa635e));
        assertEq(bytes4(keccak256("withdraw(uint256)")), bytes4(0x2e1a7d4d));
        assertEq(bytes4(keccak256("claim()")), bytes4(0x4e71d92d));
        assertEq(bytes4(keccak256("lock()")), bytes4(0xf83d08ba));
        assertEq(bytes4(keccak256("lockFor(address)")), bytes4(0xe6b512d4));
    }

    // ─── setVaultMaxGasPrice ─────────────────────────────────────────

    function test_setVaultMaxGasPrice_forwardsAsSponsor() public {
        vm.expectEmit(true, true, true, true, address(sponsorContract));
        emit GasPassNativeSponsor.VaultMaxGasPriceSet(10 gwei);
        vm.prank(owner);
        sponsorContract.setVaultMaxGasPrice(10 gwei);
        // Keyed by the sponsor contract, NOT by the owner EOA.
        assertEq(registry.maxGasPriceOf(address(sponsorContract)), 10 gwei);
        assertEq(registry.maxGasPriceOf(owner), 0);
    }

    function test_setVaultMaxGasPrice_zeroPassesThrough() public {
        vm.startPrank(owner);
        sponsorContract.setVaultMaxGasPrice(20 gwei);
        sponsorContract.setVaultMaxGasPrice(0);
        vm.stopPrank();
        assertEq(registry.maxGasPriceOf(address(sponsorContract)), 0);
    }

    function test_setVaultMaxGasPrice_onlyOwner() public {
        address[3] memory callers = [stranger, operator, guardian];
        for (uint256 i = 0; i < callers.length; i++) {
            vm.prank(callers[i]);
            vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
            sponsorContract.setVaultMaxGasPrice(10 gwei);
        }
        assertEq(registry.maxGasPriceOf(address(sponsorContract)), 0);
    }

    function test_lifecycle_registryNotSetReverts() public {
        GasPassNativeSponsor bare = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        vm.expectRevert(GasPassNativeSponsor.RegistryNotSet.selector);
        bare.setVaultMaxGasPrice(10 gwei);
        vm.expectRevert(GasPassNativeSponsor.RegistryNotSet.selector);
        bare.fundAndLock{value: 1 ether}();
        vm.expectRevert(GasPassNativeSponsor.RegistryNotSet.selector);
        bare.requestVaultExit();
        vm.expectRevert(GasPassNativeSponsor.RegistryNotSet.selector);
        bare.claimVaultExit();
        vm.stopPrank();
    }

    function test_setVaultMaxGasPrice_registryRevertBubbles() public {
        registry.setFailSetMaxGasPrice(true);
        vm.prank(owner);
        vm.expectRevert(MockLifecycleRegistry.RegistryBoom.selector);
        sponsorContract.setVaultMaxGasPrice(10 gwei);
    }

    // ─── fundAndLock ─────────────────────────────────────────────────

    function test_fundAndLock_locksForSponsor() public {
        vm.expectEmit(true, true, true, true, address(sponsorContract));
        emit GasPassNativeSponsor.VaultFunded(400 ether);
        _fund(400 ether);
        assertEq(registry.lockedBalanceOf(address(sponsorContract)), 400 ether);
        assertEq(address(sponsorContract).balance, 0);
        assertEq(address(registry).balance, 400 ether);
    }

    function test_fundAndLock_zeroValueReverts() public {
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.ZeroAmount.selector);
        sponsorContract.fundAndLock{value: 0}();
    }

    function test_fundAndLock_onlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.fundAndLock{value: 1 ether}();
        assertEq(registry.lockedBalanceOf(address(sponsorContract)), 0);
        assertEq(stranger.balance, 10 ether);
    }

    function test_organizerLockForDirectly_reflectedInVaultStatus() public {
        // Track 1 funding path: organizer locks for the sponsor directly.
        vm.prank(stranger);
        registry.lockFor{value: 5 ether}(address(sponsorContract));
        (uint256 lockedWei, uint256 capWei, uint256 pendingWei, uint256 readyBlock, uint256 delay) =
            sponsorContract.vaultStatus();
        assertEq(lockedWei, 5 ether);
        assertEq(capWei, 0);
        assertEq(pendingWei, 0);
        assertEq(readyBlock, 0);
        assertEq(delay, 256);
    }

    // ─── requestVaultExit ────────────────────────────────────────────

    function test_requestVaultExit_fullExitAndFreezes() public {
        _fund(400 ether);
        vm.prank(owner);
        sponsorContract.grantSenderBudget(alice, 1 ether);

        vm.expectEmit(true, true, true, true, address(sponsorContract));
        emit GasPassNativeSponsor.VaultExitRequested(400 ether);
        vm.prank(owner);
        sponsorContract.requestVaultExit();

        assertEq(registry.lockedBalanceOf(address(sponsorContract)), 0);
        (uint256 pending, uint256 ready) = registry.withdrawalOf(address(sponsorContract));
        assertEq(pending, 400 ether);
        assertEq(ready, block.number + 256);
        // Local ledger freezes too: no willPay approval while exiting.
        assertTrue(sponsorContract.frozen());
        (uint8 decision,,) = sponsorContract.checkPayment(_ctx(alice));
        assertEq(decision, sponsorContract.DECISION_FROZEN());
    }

    function test_requestVaultExit_onlyOwner() public {
        _fund(10 ether);
        vm.prank(guardian);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.requestVaultExit();
        assertEq(registry.lockedBalanceOf(address(sponsorContract)), 10 ether);
    }

    function test_requestVaultExit_zeroLockedReverts() public {
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.ZeroAmount.selector);
        sponsorContract.requestVaultExit();
    }

    // ─── claimVaultExit + receive ────────────────────────────────────

    function test_claimVaultExit_afterDelayPaysOwnerAndSweepsStray() public {
        _fund(400 ether);
        vm.prank(owner);
        sponsorContract.requestVaultExit();
        // Stray native balance already sitting in the sponsor.
        vm.deal(address(sponsorContract), 2 ether);
        uint256 ownerBefore = owner.balance;

        vm.roll(block.number + 256);
        vm.expectEmit(true, true, true, true, address(sponsorContract));
        emit GasPassNativeSponsor.VaultExitClaimed(400 ether, 402 ether);
        vm.prank(owner);
        sponsorContract.claimVaultExit();

        assertEq(owner.balance, ownerBefore + 402 ether);
        assertEq(address(sponsorContract).balance, 0);
        (uint256 pending,) = registry.withdrawalOf(address(sponsorContract));
        assertEq(pending, 0);
    }

    function test_claimVaultExit_beforeDelayBubbles() public {
        _fund(10 ether);
        vm.prank(owner);
        sponsorContract.requestVaultExit();
        vm.roll(block.number + 255);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(MockLifecycleRegistry.ExitNotReady.selector, block.number + 1));
        sponsorContract.claimVaultExit();
    }

    function test_claimVaultExit_noPendingBubbles() public {
        vm.prank(owner);
        vm.expectRevert(MockLifecycleRegistry.NoPendingExit.selector);
        sponsorContract.claimVaultExit();
    }

    function test_claimVaultExit_onlyOwner() public {
        _fund(10 ether);
        vm.prank(owner);
        sponsorContract.requestVaultExit();
        vm.roll(block.number + 256);
        vm.prank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.claimVaultExit();
    }

    function test_receive_acceptsPlainTransfer() public {
        vm.prank(stranger);
        (bool ok,) = address(sponsorContract).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(sponsorContract).balance, 1 ether);
    }

    function test_claimVaultExit_reentrantOwnerCannotDoubleClaim() public {
        ReentrantOwner evil = new ReentrantOwner();
        GasPassNativeSponsor s = new GasPassNativeSponsor(address(evil), CHAIN_ID, 0);
        evil.bind(s);
        vm.startPrank(address(evil));
        s.setSponsorRegistry(address(registry));
        vm.stopPrank();
        vm.deal(address(evil), 10 ether);
        // Fund via organizer lockFor so the evil owner need not spend.
        registry.lockFor{value: 10 ether}(address(s));
        vm.prank(address(evil));
        s.requestVaultExit();
        vm.roll(block.number + 256);
        evil.claim();
        assertEq(evil.received(), 10 ether);
        assertFalse(evil.reentryClaimSucceeded());
        assertFalse(evil.reentrySweepSucceeded());
        assertEq(address(s).balance, 0);
    }

    // ─── sweepNative ─────────────────────────────────────────────────

    function test_sweepNative_toRecipient() public {
        vm.deal(address(sponsorContract), 3 ether);
        vm.expectEmit(true, true, true, true, address(sponsorContract));
        emit GasPassNativeSponsor.NativeSwept(alice, 3 ether);
        vm.prank(owner);
        sponsorContract.sweepNative(payable(alice));
        assertEq(alice.balance, 3 ether);
        assertEq(address(sponsorContract).balance, 0);
    }

    function test_sweepNative_guards() public {
        vm.deal(address(sponsorContract), 1 ether);
        vm.prank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsorContract.sweepNative(payable(stranger));
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.ZeroAddress.selector);
        sponsorContract.sweepNative(payable(address(0)));
    }

    function test_sweepNative_zeroBalanceReverts() public {
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.ZeroAmount.selector);
        sponsorContract.sweepNative(payable(alice));
    }

    function test_sweepNative_rejectingRecipientKeepsBalance() public {
        RejectingRecipient rejecter = new RejectingRecipient();
        vm.deal(address(sponsorContract), 1 ether);
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.TransferFailed.selector);
        sponsorContract.sweepNative(payable(address(rejecter)));
        assertEq(address(sponsorContract).balance, 1 ether);
    }

    // ─── setSponsorRegistry repoint guard ────────────────────────────

    function test_setSponsorRegistry_repointBlockedWhileLocked() public {
        _fund(10 ether);
        MockLifecycleRegistry other = new MockLifecycleRegistry();
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.RegistryHasLockedFunds.selector);
        sponsorContract.setSponsorRegistry(address(other));
        assertEq(sponsorContract.sponsorRegistry(), address(registry));
    }

    function test_setSponsorRegistry_repointBlockedWhileExitPending() public {
        _fund(10 ether);
        vm.prank(owner);
        sponsorContract.requestVaultExit();
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.RegistryHasLockedFunds.selector);
        sponsorContract.setSponsorRegistry(address(0));
    }

    function test_setSponsorRegistry_repointAllowedWhenEmpty() public {
        MockLifecycleRegistry other = new MockLifecycleRegistry();
        vm.prank(owner);
        sponsorContract.setSponsorRegistry(address(other));
        assertEq(sponsorContract.sponsorRegistry(), address(other));
        // Same-address re-set is a no-op even with funds locked there.
        vm.prank(owner);
        sponsorContract.fundAndLock{value: 1 ether}();
        vm.prank(owner);
        sponsorContract.setSponsorRegistry(address(other));
        assertEq(sponsorContract.sponsorRegistry(), address(other));
    }

    function test_setSponsorRegistry_repointAllowedFromBrokenRegistry() public {
        // Fat-fingered EOA registry: views fail, owner can still recover
        // before any funds are locked.
        GasPassNativeSponsor s = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        s.setSponsorRegistry(stranger); // EOA, no code
        s.setSponsorRegistry(address(registry));
        vm.stopPrank();
        assertEq(s.sponsorRegistry(), address(registry));
    }

    // ─── willPay unaffected ──────────────────────────────────────────

    function test_willPay_stillApprovesAfterLifecycleConfig() public {
        vm.startPrank(owner);
        sponsorContract.setVaultMaxGasPrice(10 gwei);
        sponsorContract.grantSenderBudget(alice, 1 ether);
        vm.stopPrank();
        _fund(400 ether);
        vm.prank(alice);
        assertTrue(sponsorContract.willPay(_ctx(alice)));
    }

    // ─── Deploy script registry-cap wiring ───────────────────────────

    function test_deployScript_setsRegistryCapAndVerifies() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        DeployNativeSponsor.NativeConfig memory cfg = DeployNativeSponsor.NativeConfig({
            owner: address(script),
            perTxReserveCap: 0,
            perTxValueCap: 0,
            maxCalls: 1,
            protocolCaller: address(0),
            senderCallerAllowed: true,
            sponsorRegistry: address(registry),
            vaultMaxGasPriceWei: 10 gwei,
            guardian: address(0),
            operator: address(0),
            targetAllowlistEnabled: false,
            payerDataAllowed: false
        });
        GasPassNativeSponsor deployed = script.deployAndConfigure(cfg);
        assertEq(registry.maxGasPriceOf(address(deployed)), 10 gwei);
        assertTrue(script.verifyConfig(address(deployed), cfg));
        assertTrue(script.verifyBoundaryPreviews(address(deployed)));
    }

    function test_deployScript_capWithoutRegistryReverts() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        DeployNativeSponsor.NativeConfig memory cfg = DeployNativeSponsor.NativeConfig({
            owner: address(script),
            perTxReserveCap: 0,
            perTxValueCap: 0,
            maxCalls: 1,
            protocolCaller: address(0),
            senderCallerAllowed: true,
            sponsorRegistry: address(0),
            vaultMaxGasPriceWei: 10 gwei,
            guardian: address(0),
            operator: address(0),
            targetAllowlistEnabled: false,
            payerDataAllowed: false
        });
        vm.expectRevert(DeployNativeSponsor.CapWithoutRegistry.selector);
        script.validateConfig(cfg);
    }

    function _ctx(address sender) internal view returns (ISponsor.PaymentContext memory ctx) {
        ISponsor.Call[] memory calls = new ISponsor.Call[](1);
        calls[0] = ISponsor.Call({to: target, value: 0, data: abi.encodeWithSelector(bytes4(0xa444f5e9), uint256(1))});
        ctx = ISponsor.PaymentContext({
            chainId: CHAIN_ID,
            sender: sender,
            nonce: 0,
            gasLimit: 100_000,
            maxFeePerGas: 10 gwei,
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }
}
