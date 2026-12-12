// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor} from "../../contracts/native/ISponsor.sol";
import {DeployNativeSponsor} from "../../scripts/DeployNativeSponsor.s.sol";

/// @title Improve2 S1 — native willPay registration-readiness hardening.
/// @dev Failing-first pins for three gaps found 2026-12-12:
///      F1 (Medium) caller binding: once organizers confirm a
///         protocol/registry caller, the sender could STILL call
///         willPay directly and pre-burn (nonce, budget) outside any
///         real sponsored transaction, desyncing the ledger from the
///         protocol-side locked balance. Fix: owner-set
///         `senderCallerAllowed` (default true = current model);
///         disabling it requires a protocolCaller, and clearing the
///         protocolCaller while sender-calling is disabled reverts
///         (no configuration bricks willPay for everyone).
///      F2 (Low/Medium) no deploy/configure/verify script existed for
///         the registration-ready sponsor: registration day would be
///         a hand deploy with wrong-chainId / wrong-owner /
///         unverified-config risk. Fix: scripts/DeployNativeSponsor
///         .s.sol (chain gate 688689|31337, env config, read-back +
///         boundary-preview verification, verify + dry-run modes).
///      F3 (Low) config ergonomics: no ERC-165 surface for interface
///         probing, and per-sender grants were one tx each. Fix:
///         supportsInterface(ISponsor) + atomic batch grants.
contract Improve2S1NativePrepTest is Test {
    GasPassNativeSponsor internal sponsor;
    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal target = makeAddr("target");
    address internal protocol = makeAddr("protocol");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant CHAIN_ID = 688689;
    bytes4 internal constant SEL = bytes4(0xa444f5e9);
    uint256 internal constant EDGE = 0.02 ether; // 100k * 200 gwei

    function setUp() public {
        sponsor = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.prank(owner);
        sponsor.grantSenderBudget(alice, EDGE);
    }

    function _ctx(address sender, uint64 nonce) internal view returns (ISponsor.PaymentContext memory ctx) {
        ISponsor.Call[] memory calls = new ISponsor.Call[](1);
        calls[0] = ISponsor.Call({to: target, value: 0, data: abi.encodeWithSelector(SEL, uint256(1))});
        ctx = ISponsor.PaymentContext({
            chainId: CHAIN_ID,
            sender: sender,
            nonce: nonce,
            gasLimit: 100_000,
            maxFeePerGas: 200 gwei,
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }

    // ---- F1: protocol-only caller mode ----

    function test_F1_default_senderCallerAllowed() public view {
        assertTrue(sponsor.senderCallerAllowed(), "default must keep sender-caller model");
    }

    function test_F1_protocolOnly_senderDirectCallCannotPreBurn() public {
        vm.startPrank(owner);
        sponsor.setProtocolCaller(protocol);
        sponsor.setSenderCallerAllowed(false);
        vm.stopPrank();

        // Sender direct call: rejected, no state change.
        vm.prank(alice);
        assertFalse(sponsor.willPay(_ctx(alice, 0)), "sender must not consume in protocol-only mode");
        assertEq(sponsor.remainingBudget(alice), EDGE, "budget burned by sender direct call");
        (, bool consumed,,) = sponsor.consumption(alice, 0);
        assertFalse(consumed, "nonce burned by sender direct call");

        // Protocol caller still consumes exactly once.
        vm.prank(protocol);
        assertTrue(sponsor.willPay(_ctx(alice, 0)), "protocol caller must consume");
        assertEq(sponsor.remainingBudget(alice), 0);
        vm.prank(protocol);
        assertFalse(sponsor.willPay(_ctx(alice, 0)), "replay must stay rejected");
    }

    function test_F1_cannotDisableSenderCallerWithoutProtocolCaller() public {
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.NoAuthorizedCaller.selector);
        sponsor.setSenderCallerAllowed(false);
    }

    function test_F1_cannotClearProtocolCallerWhileSenderCallerDisabled() public {
        vm.startPrank(owner);
        sponsor.setProtocolCaller(protocol);
        sponsor.setSenderCallerAllowed(false);
        vm.expectRevert(GasPassNativeSponsor.NoAuthorizedCaller.selector);
        sponsor.setProtocolCaller(address(0));
        // Re-enabling sender-calling first makes clearing legal again.
        sponsor.setSenderCallerAllowed(true);
        sponsor.setProtocolCaller(address(0));
        vm.stopPrank();
        vm.prank(alice);
        assertTrue(sponsor.willPay(_ctx(alice, 1)), "sender model restored");
    }

    function test_F1_onlyOwnerSetsSenderCallerAllowed() public {
        vm.prank(stranger);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsor.setSenderCallerAllowed(true);
    }

    // ---- F3: ERC-165 + batch grants ----

    function test_F3_supportsInterface() public view {
        assertTrue(sponsor.supportsInterface(0x01ffc9a7), "ERC-165 itself");
        assertTrue(sponsor.supportsInterface(type(ISponsor).interfaceId), "ISponsor");
        assertFalse(sponsor.supportsInterface(0xffffffff), "invalid id must be false");
        assertFalse(sponsor.supportsInterface(0xdeadbeef), "unknown id must be false");
    }

    function test_F3_batchGrant_atomic() public {
        address[] memory senders = new address[](2);
        senders[0] = alice;
        senders[1] = bob;
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 1 ether;
        amounts[1] = 2 ether;
        vm.prank(owner);
        sponsor.grantSenderBudgets(senders, amounts);
        assertEq(sponsor.remainingBudget(alice), EDGE + 1 ether);
        assertEq(sponsor.remainingBudget(bob), 2 ether);

        // Length mismatch / zero entries revert the whole batch.
        uint256[] memory short = new uint256[](1);
        short[0] = 1 ether;
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.BatchLengthMismatch.selector);
        sponsor.grantSenderBudgets(senders, short);

        amounts[1] = 0;
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.ZeroAmount.selector);
        sponsor.grantSenderBudgets(senders, amounts);
        assertEq(sponsor.remainingBudget(alice), EDGE + 1 ether, "failed batch must be atomic");
    }

    // ---- F2: deploy script ----

    function _cfg(address owner_) internal returns (DeployNativeSponsor.NativeConfig memory) {
        return DeployNativeSponsor.NativeConfig({
            owner: owner_,
            perTxReserveCap: 0.05 ether,
            perTxValueCap: 0,
            maxCalls: 1,
            protocolCaller: protocol,
            senderCallerAllowed: false,
            sponsorRegistry: address(0),
            vaultMaxGasPriceWei: 0,
            guardian: makeAddr("guardian"),
            operator: makeAddr("operator"),
            targetAllowlistEnabled: false,
            payerDataAllowed: false
        });
    }

    function test_F2_script_deployConfigureVerify_localRehearsal() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        // Direct (non-broadcast) call: configure calls originate from
        // the script contract, so it must be the owner. Under
        // startBroadcast the deployer EOA is the configure caller.
        DeployNativeSponsor.NativeConfig memory cfg = _cfg(address(script));
        GasPassNativeSponsor deployed = script.deployAndConfigure(cfg);
        assertEq(deployed.owner(), address(script));
        assertEq(deployed.expectedChainId(), CHAIN_ID, "rehearsal still targets Atlantic contexts");
        assertEq(deployed.protocolCaller(), protocol);
        assertFalse(deployed.senderCallerAllowed());
        assertTrue(script.verifyConfig(address(deployed), cfg), "read-back must pass");
        assertTrue(script.verifyBoundaryPreviews(address(deployed)), "boundary previews must match");
    }

    function test_F2_script_rejectsForeignChain() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(DeployNativeSponsor.UnsupportedChain.selector, 1));
        script.deployAndConfigure(_cfg(address(script)));
    }

    function test_F2_script_rejectsOwnerNotDeployer() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        vm.expectRevert(
            abi.encodeWithSelector(DeployNativeSponsor.OwnerMustBeDeployer.selector, owner, address(script))
        );
        script.deployAndConfigure(_cfg(owner));
    }

    function test_F2_script_rejectsBrickedCallerModel() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        DeployNativeSponsor.NativeConfig memory cfg = _cfg(address(script));
        cfg.protocolCaller = address(0);
        cfg.senderCallerAllowed = false;
        vm.expectRevert(DeployNativeSponsor.BrickedCallerModel.selector);
        script.validateConfig(cfg);
    }

    function test_F2_script_verifyDetectsMismatch() public {
        DeployNativeSponsor script = new DeployNativeSponsor();
        DeployNativeSponsor.NativeConfig memory cfg = _cfg(address(script));
        GasPassNativeSponsor deployed = script.deployAndConfigure(cfg);
        cfg.perTxReserveCap = 1 ether; // stated config no longer matches chain
        vm.expectRevert();
        script.verifyConfig(address(deployed), cfg);
    }
}
