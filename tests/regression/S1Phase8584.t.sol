// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./Phase8518R23PauseFix.t.sol";
import {SponsorshipPolicyLib} from "../../contracts/SponsorshipPolicy.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";

/// @notice Phase 8.5.84 S1 regression tests: policy-loosening
///         zero-semantics, stream user binding, QuotaEngine reservation input validation.
contract S1Phase8584Test is Phase8518R23PauseFixTest {
    using SponsorshipPolicyLib for SponsorshipPolicy;

    function test_componentCapZeroingIsLoosening() public view {
        SponsorshipPolicy memory oldP = _defaultPolicy(false);
        oldP.maxCallGasLimit = 100_000;
        oldP.maxVerificationGasLimit = 100_000;
        oldP.maxPreVerificationGas = 100_000;
        SponsorshipPolicy memory newP = _defaultPolicy(false);
        newP.maxCallGasLimit = 0; // effective cap becomes maxGasPerTx (500k)
        newP.maxVerificationGasLimit = 100_000;
        newP.maxPreVerificationGas = 100_000;
        assertTrue(oldP.isLoosening(newP), "zeroing a component cap widens it to maxGasPerTx");

        newP.maxCallGasLimit = 100_000;
        newP.maxVerificationGasLimit = 0;
        assertTrue(oldP.isLoosening(newP), "zeroing verification cap widens it");

        newP.maxVerificationGasLimit = 100_000;
        newP.maxPreVerificationGas = 0;
        assertTrue(oldP.isLoosening(newP), "zeroing preVerification cap widens it");
    }

    function test_componentCapZeroToExplicitSameEffectiveIsNotLoosening() public view {
        SponsorshipPolicy memory oldP = _defaultPolicy(false);
        oldP.maxCallGasLimit = 0; // effective 500k
        SponsorshipPolicy memory newP = _defaultPolicy(false);
        newP.maxCallGasLimit = 500_000;
        assertFalse(oldP.isLoosening(newP), "explicit cap equal to effective cap is not loosening");
        newP.maxCallGasLimit = 100_000;
        assertFalse(oldP.isLoosening(newP), "explicit lower cap is tightening");
    }

    function test_allowlistDuplicateExpansionIsLoosening() public view {
        SponsorshipPolicy memory oldP = _defaultPolicy(false);
        SponsorshipPolicy memory newP = _defaultPolicy(false);
        address[] memory targets = new address[](3);
        targets[0] = address(target);
        targets[1] = address(target);
        targets[2] = address(target);
        newP.allowedTargets = targets;
        assertTrue(oldP.isLoosening(newP), "duplicate expansion grows validation loop");

        newP = _defaultPolicy(false);
        bytes4[] memory selectors = new bytes4[](3);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.foo.selector;
        selectors[2] = MockTarget.bar.selector;
        newP.allowedSelectors = selectors;
        assertTrue(oldP.isLoosening(newP), "selector duplicate expansion grows validation loop");
    }

    function test_quotaEngineReserveRejectsZeroAmountAndZeroUser() public {
        QuotaEngine engine = new QuotaEngine(address(registry));
        engine.registerPolicy(policyId, bytes32("app"));
        engine.setReserver(address(this), true);
        vm.expectRevert(QuotaEngine.ZeroAmount.selector);
        engine.reserve(bytes32("r0"), policyId, address(ownerAccount), 0, address(0), bytes4(0), block.timestamp + 1 hours);
        vm.expectRevert(QuotaEngine.ZeroAddress.selector);
        engine.reserve(bytes32("r1"), policyId, address(0), 1, address(0), bytes4(0), block.timestamp + 1 hours);
        vm.expectRevert(QuotaEngine.ZeroAddress.selector);
        engine.setReserver(address(0), true);
        vm.expectRevert(QuotaEngine.ZeroAddress.selector);
        engine.setConsumer(address(0), true);
    }

    function test_streamForAnotherUser_validationReverts() public {
        bytes32 idB = registry.previewNextPolicyId();
        SelfDefendingController defB = new SelfDefendingController(address(registry), idB);
        GasStreamController scB = new GasStreamController(address(ownerAccount), address(registry));
        GasPassPaymaster pmB = new GasPassPaymaster(
            ENTRYPOINT, address(registry), address(defB), address(scB), address(this), guardian, 900
        );
        vm.deal(address(pmB), 100 ether);
        pmB.depositToEntryPoint(10 ether);
        // Stream belongs to `account`, but is linked under ownerAccount.
        vm.prank(address(ownerAccount));
        bytes32 sid = scB.createStream(
            idB, address(account), 0.001 ether, 10 ether, block.timestamp, block.timestamp + 1 days
        );
        vm.prank(address(ownerAccount));
        scB.setSpender(address(pmB), true);
        pmB.setStream(idB, address(ownerAccount), sid);
        vm.warp(block.timestamp + 100);
        scB.checkpointStream(sid);
        SponsorshipPolicy memory pB = _defaultPolicy(false);
        pB.paymaster = address(pmB);
        assertEq(registry.createPolicy(pB), idB);
        registry.authorizeUser(idB, address(ownerAccount), 0);
        registry.activatePolicy(idB);
        pmB.setPolicyAllowed(idB, true);

        PackedUserOperation memory op = _buildVictimOpFor(
            address(pmB), address(ownerAccount), idB, uint48(block.timestamp + 900), _nonce(address(ownerAccount)), 1 gwei
        );
        bytes32 hash = _userOpHash(op);
        vm.prank(ENTRYPOINT);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.StreamUserMismatch.selector, sid, address(account), address(ownerAccount)
            )
        );
        pmB.validatePaymasterUserOp(op, hash, 0.0005 ether);
    }
}
