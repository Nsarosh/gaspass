// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassWillPayPolicy} from "../../contracts/native/GasPassWillPayPolicy.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {GasStreamController} from "../../contracts/GasStreamController.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {DeployDetectorMocks} from "../../scripts/DeployDetectorMocks.s.sol";
import {DeployRealPaymaster} from "../../scripts/DeployRealPaymaster.s.sol";
import {S2WireUnit} from "../../scripts/S2WireUnit.s.sol";
import {S2SubmitUserOp} from "../../scripts/S2SubmitUserOp.s.sol";

/// @title A-Z audit S1 (contracts/security) regression tests.
/// @dev Three findings, each pinned failing-first:
///      F1 guardian is a freeze-only kill switch on the native
///         adapters (mirrors SelfDefendingController.unpauseAll /
///         GasPassPaymaster.unpause: guardian trips, owner resets).
///         Before the fix a guardian could also UNfreeze, undoing an
///         owner freeze — contradicting GasPassNativeSponsor's own
///         "guardian only freezes" role note.
///      F2 GasStreamController._accruedTotal overflow: a stream whose
///         rate * elapsed overflows uint256 bricked checkpointStream
///         AND cancelStream (both materialise the checkpoint), so
///         the owner could not even cancel it. Accrual is capped at
///         `cap` anyway, so the multiplication must saturate.
///      F3 local-only scripts (anvil mocks / I1 realised-side rig)
///         had no chain guard: an accidental --broadcast against
///         Atlantic (688689) would deploy mocks / a real paymaster
///         bound to a mock EntryPoint, wire+fund a unit with
///         5 ether, or submit a sponsored UserOp. They must revert
///         on any chain other than local anvil (31337) BEFORE
///         reading env or broadcasting.
contract AzAuditS1ContractsTest is Test {
    address internal owner = makeAddr("owner");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");

    // ---------------- F1: guardian freeze-only ----------------

    function test_F1_willPay_guardianCanFreezeButNotUnfreeze() public {
        GasPassWillPayPolicy policy = new GasPassWillPayPolicy(owner, 1 ether, 0);
        vm.prank(owner);
        policy.setGuardian(guardian, true);

        vm.prank(guardian);
        policy.setFrozen(true);
        assertTrue(policy.frozen());

        // Guardian cannot undo the freeze (its own or the owner's).
        vm.prank(guardian);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setFrozen(false);
        assertTrue(policy.frozen());

        vm.prank(guardian);
        policy.setUserFrozen(alice, true);
        vm.prank(guardian);
        vm.expectRevert(GasPassWillPayPolicy.NotOwner.selector);
        policy.setUserFrozen(alice, false);
        assertTrue(policy.userFrozen(alice));

        // Owner resets both.
        vm.startPrank(owner);
        policy.setFrozen(false);
        policy.setUserFrozen(alice, false);
        vm.stopPrank();
        assertFalse(policy.frozen());
        assertFalse(policy.userFrozen(alice));
    }

    function test_F1_nativeSponsor_guardianCanFreezeButNotUnfreeze() public {
        GasPassNativeSponsor sponsor = new GasPassNativeSponsor(owner, 688689, 0);
        vm.prank(owner);
        sponsor.setGuardian(guardian, true);

        // Owner freezes; guardian must not be able to lift it.
        vm.prank(owner);
        sponsor.setFrozen(true);
        vm.prank(guardian);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsor.setFrozen(false);
        assertTrue(sponsor.frozen());

        vm.prank(guardian);
        sponsor.setSenderFrozen(alice, true);
        vm.prank(guardian);
        vm.expectRevert(GasPassNativeSponsor.NotOwner.selector);
        sponsor.setSenderFrozen(alice, false);
        assertTrue(sponsor.senderFrozen(alice));

        vm.startPrank(owner);
        sponsor.setFrozen(false);
        sponsor.setSenderFrozen(alice, false);
        vm.stopPrank();
        assertFalse(sponsor.frozen());
        assertFalse(sponsor.senderFrozen(alice));
    }

    // ---------------- F2: stream accrual saturation ----------------

    function test_F2_stream_hugeRate_checkpointSaturatesAndCancelWorks() public {
        GasPassRegistry registry = new GasPassRegistry();
        GasStreamController stream = new GasStreamController(owner, address(registry));
        vm.warp(1_000_000);
        vm.prank(owner);
        bytes32 streamId = stream.createStream(
            bytes32(uint256(1)), alice, type(uint256).max / 2, 10 ether, 1_000_000 - 100, 1_000_000 + 100
        );
        // rate * elapsed (100s) overflows uint256; accrual is capped
        // at `cap`, so checkpoint must saturate, not revert.
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 10 ether);
        // Cancel materialises the checkpoint too — must not brick.
        vm.prank(owner);
        stream.cancelStream(streamId);
        assertTrue(stream.isStreamCancelled(streamId));
        assertEq(stream.accruedQuota(streamId), 0);
    }

    // ---------------- F3: local-only script chain guards ----------------

    function test_F3_localScripts_revertOnAtlantic() public {
        vm.chainId(688689);
        DeployDetectorMocks mocks = new DeployDetectorMocks();
        vm.expectRevert();
        mocks.run();
        DeployRealPaymaster real = new DeployRealPaymaster();
        vm.expectRevert();
        real.run();
        S2WireUnit wire = new S2WireUnit();
        vm.expectRevert();
        wire.run();
        S2SubmitUserOp submit = new S2SubmitUserOp();
        vm.expectRevert();
        submit.run();
    }

    function test_F3_localScripts_revertOnMainnet() public {
        vm.chainId(1);
        DeployDetectorMocks mocks = new DeployDetectorMocks();
        vm.expectRevert();
        mocks.run();
        S2WireUnit wire = new S2WireUnit();
        vm.expectRevert();
        wire.run();
    }
}
