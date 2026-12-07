// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {
    SponsorshipPolicy,
    PolicyStatus,
    SponsorshipPolicyLib
} from "../../contracts/SponsorshipPolicy.sol";

/// @notice Unit + fuzz tests for the policy struct and its pure helpers
///         (ARCHITECTURE.md §3.4, §3.1). No deployment, no state.
contract SponsorshipPolicyTest is Test {
    using SponsorshipPolicyLib for SponsorshipPolicy;

    address internal constant SPONSOR = address(0x5EED);
    address internal constant PAYMASTER = address(0x9A7);
    address internal constant TARGET = address(0x7A9);

    function basePolicy() internal pure returns (SponsorshipPolicy memory p) {
        address[] memory targets = new address[](1);
        targets[0] = TARGET;
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = bytes4(0x12345678);
        p = SponsorshipPolicy({
            policyId: bytes32(uint256(1)),
            sponsor: SPONSOR,
            paymaster: PAYMASTER,
            entitlementTokenId: 0,
            entitlementToken: address(0),
            maxGasPerTx: 500_000,
            maxCallGasLimit: 300_000,
            maxVerificationGasLimit: 150_000,
            maxPreVerificationGas: 50_000,
            maxSpendPerTx: 1 ether,
            perUserCap: 10 ether,
            sponsorBudget: 100 ether,
            txCountCap: 0,
            dailyTxLimit: 0,
            dailySpendLimit: 0,
            windowSeconds: 0,
            maxTxPerWindow: 0,
            allowedTargets: targets,
            allowedSelectors: selectors,
            expiry: 0,
            status: PolicyStatus.ACTIVE,
            requiresReservation: false
        });
    }

    // --- validate() ---

    function test_validate_acceptsBasePolicy() public {
        SponsorshipPolicy memory p = basePolicy();
        p.validate(block.timestamp);
    }

    function test_validate_rejectsZeroSponsor() public {
        SponsorshipPolicy memory p = basePolicy();
        p.sponsor = address(0);
        vm.expectRevert(SponsorshipPolicyLib.ZeroSponsor.selector);
        this.validateExternal(p);
    }

    function test_validate_rejectsZeroPaymaster() public {
        SponsorshipPolicy memory p = basePolicy();
        p.paymaster = address(0);
        vm.expectRevert(SponsorshipPolicyLib.ZeroPaymaster.selector);
        this.validateExternal(p);
    }

    function test_validate_rejectsZeroMaxGasPerTx() public {
        // A policy with no gas bound is unbounded sponsor exposure on
        // Pharos (charge by gas_limit) — must never validate.
        SponsorshipPolicy memory p = basePolicy();
        p.maxGasPerTx = 0;
        vm.expectRevert(SponsorshipPolicyLib.ZeroMaxGasPerTx.selector);
        this.validateExternal(p);
    }

    function test_validate_rejectsComponentCapAboveTotal() public {
        SponsorshipPolicy memory p = basePolicy();
        p.maxCallGasLimit = p.maxGasPerTx + 1;
        vm.expectRevert(SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector);
        this.validateExternal(p);

        p = basePolicy();
        p.maxVerificationGasLimit = p.maxGasPerTx + 1;
        vm.expectRevert(SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector);
        this.validateExternal(p);

        p = basePolicy();
        p.maxPreVerificationGas = p.maxGasPerTx + 1;
        vm.expectRevert(SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector);
        this.validateExternal(p);
    }

    function test_validate_componentCapEqualToTotalIsOk() public {
        SponsorshipPolicy memory p = basePolicy();
        p.maxCallGasLimit = p.maxGasPerTx;
        p.validate(block.timestamp);
    }

    function test_validate_rejectsWindowWithoutLimit() public {
        SponsorshipPolicy memory p = basePolicy();
        p.maxTxPerWindow = 5;
        p.windowSeconds = 0;
        vm.expectRevert(SponsorshipPolicyLib.WindowWithoutLimit.selector);
        this.validateExternal(p);
    }

    function test_validate_rejectsExpiryInPast() public {
        // Warp off t=1: `block.timestamp - 1` would be 0 (= no expiry).
        vm.warp(10_000);
        SponsorshipPolicy memory p = basePolicy();
        p.expiry = block.timestamp; // == now counts as past
        vm.expectRevert(SponsorshipPolicyLib.ExpiryInPast.selector);
        this.validateExternal(p);

        p.expiry = block.timestamp - 1;
        vm.expectRevert(SponsorshipPolicyLib.ExpiryInPast.selector);
        this.validateExternal(p);
    }

    function test_validate_acceptsFutureExpiry() public {
        SponsorshipPolicy memory p = basePolicy();
        p.expiry = block.timestamp + 3600;
        p.validate(block.timestamp);
    }

    // --- isExpired / isActive ---

    function test_isExpired_zeroExpiryNeverExpires() public pure {
        SponsorshipPolicy memory p = basePolicy();
        p.expiry = 0;
        assertFalse(p.isExpired(type(uint256).max));
    }

    function test_isExpired_boundary() public pure {
        SponsorshipPolicy memory p = basePolicy();
        p.expiry = 1000;
        assertFalse(p.isExpired(1000)); // expiry is "timestamp > expiry"
        assertTrue(p.isExpired(1001));
    }

    function test_isActive_requiresActiveAndUnexpired() public {
        SponsorshipPolicy memory p = basePolicy();
        assertTrue(p.isActive(block.timestamp));

        p.status = PolicyStatus.DRAFT;
        assertFalse(p.isActive(block.timestamp));
        p.status = PolicyStatus.PAUSED;
        assertFalse(p.isActive(block.timestamp));
        p.status = PolicyStatus.REVOKED;
        assertFalse(p.isActive(block.timestamp));

        p.status = PolicyStatus.ACTIVE;
        p.expiry = block.timestamp + 10;
        assertTrue(p.isActive(block.timestamp));
        assertFalse(p.isActive(block.timestamp + 11));
    }

    // --- effectiveCap ---

    function test_effectiveCap_zeroIsUnlimited() public pure {
        assertEq(SponsorshipPolicyLib.effectiveCap(0), type(uint256).max);
        assertEq(SponsorshipPolicyLib.effectiveCap(42), 42);
        assertEq(SponsorshipPolicyLib.effectiveCap(type(uint256).max), type(uint256).max);
    }

    // --- isLoosening ---

    function test_isLoosening_identicalIsNotLoosening() public pure {
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_loweringAnyCapIsTightening() public {
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        newP.maxGasPerTx -= 1;
        newP.maxSpendPerTx -= 1;
        newP.perUserCap -= 1;
        newP.sponsorBudget -= 1;
        newP.expiry = 0; // removing expiry on an already-no-expiry policy: no-op
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_raisingGasBoundIsLoosening() public pure {
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        newP.maxGasPerTx += 1;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));

        newP = basePolicy();
        newP.maxCallGasLimit += 1;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_removingCapIsLoosening() public pure {
        // 0 = unlimited = the largest effective cap.
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        newP.maxSpendPerTx = 0;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
        newP = basePolicy();
        newP.perUserCap = 0;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_addingCapIsTightening() public pure {
        SponsorshipPolicy memory oldP = basePolicy();
        oldP.maxSpendPerTx = 0; // unlimited before
        SponsorshipPolicy memory newP = basePolicy();
        newP.maxSpendPerTx = 1 ether; // capped after
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_extendingExpiryIsLoosening() public {
        SponsorshipPolicy memory oldP = basePolicy();
        oldP.expiry = block.timestamp + 100;
        SponsorshipPolicy memory newP = basePolicy();
        newP.expiry = block.timestamp + 200;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));

        newP.expiry = 0; // removing expiry
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));

        newP.expiry = block.timestamp + 50; // shortening
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_changingPaymasterSponsorTokenIsLoosening() public pure {
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        newP.paymaster = address(0xBEEF);
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
        newP = basePolicy();
        newP.sponsor = address(0xBEEF);
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
        newP = basePolicy();
        newP.entitlementTokenId = 7;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_allowlistAddIsLooseningRemoveIsNot() public pure {
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        // Add a target.
        address[] memory targets = new address[](2);
        targets[0] = TARGET;
        targets[1] = address(0xAAAA);
        newP.allowedTargets = targets;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));

        // Remove the only target (pure removal = tightening).
        newP = basePolicy();
        newP.allowedTargets = new address[](0);
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));

        // Add a selector.
        newP = basePolicy();
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = bytes4(0x12345678);
        selectors[1] = bytes4(0xdeadbeef);
        newP.allowedSelectors = selectors;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    function test_isLoosening_shorterWindowWithCapIsLoosening() public {
        SponsorshipPolicy memory oldP = basePolicy();
        oldP.windowSeconds = 3600;
        oldP.maxTxPerWindow = 10;
        SponsorshipPolicy memory newP = basePolicy();
        newP.windowSeconds = 60;
        newP.maxTxPerWindow = 10;
        assertTrue(SponsorshipPolicyLib.isLoosening(oldP, newP));

        // Same count, longer window = tightening.
        newP.windowSeconds = 7200;
        assertFalse(SponsorshipPolicyLib.isLoosening(oldP, newP));
    }

    // --- Fuzz ---

    /// @notice validate() only ever reverts for the documented defects.
    /// @dev Fuzz over the numeric fields; the revert reason (if any) must
    ///      be one of the library's declared errors.
    function testFuzz_validate_revertReasons(uint256 maxGasPerTx, uint256 callCap, uint256 verCap, uint256 preCap)
        public
    {
        SponsorshipPolicy memory p = basePolicy();
        p.maxGasPerTx = maxGasPerTx;
        p.maxCallGasLimit = callCap;
        p.maxVerificationGasLimit = verCap;
        p.maxPreVerificationGas = preCap;
        p.expiry = 0;
        p.windowSeconds = 0;
        p.maxTxPerWindow = 0;
        try this.validateExternal(p) {
            // No revert: all gas invariants must hold.
            assertGt(maxGasPerTx, 0);
            assertLe(callCap, maxGasPerTx);
            assertLe(verCap, maxGasPerTx);
            assertLe(preCap, maxGasPerTx);
        } catch (bytes memory reason) {
            // Revert reason must be a declared library error.
            bytes4 sel = bytes4(reason);
            assertTrue(
                sel == SponsorshipPolicyLib.ZeroMaxGasPerTx.selector
                    || sel == SponsorshipPolicyLib.ComponentCapExceedsMaxGas.selector,
                "unexpected validate() revert"
            );
        }
    }

    function validateExternal(SponsorshipPolicy memory p) external view {
        p.validate(block.timestamp);
    }

    /// @notice isLoosening is monotone in the gas bound: raising
    ///         maxGasPerTx (only) always loosens, lowering it never does.
    function testFuzz_isLoosening_gasBoundMonotone(uint256 oldGas, uint256 newGas) public {
        oldGas = bound(oldGas, 1, type(uint256).max - 1);
        newGas = bound(newGas, 1, type(uint256).max - 1);
        SponsorshipPolicy memory oldP = basePolicy();
        SponsorshipPolicy memory newP = basePolicy();
        oldP.maxGasPerTx = oldGas;
        newP.maxGasPerTx = newGas;
        // Keep component caps <= both bounds so only the total differs.
        oldP.maxCallGasLimit = 0;
        oldP.maxVerificationGasLimit = 0;
        oldP.maxPreVerificationGas = 0;
        newP.maxCallGasLimit = 0;
        newP.maxVerificationGasLimit = 0;
        newP.maxPreVerificationGas = 0;
        bool loosening = SponsorshipPolicyLib.isLoosening(oldP, newP);
        assertEq(loosening, newGas > oldGas);
    }

    /// @notice isActive is false for every non-ACTIVE status, at any time.
    function testFuzz_isActive_status(uint8 statusRaw, uint256 ts) public pure {
        SponsorshipPolicy memory p = basePolicy();
        p.status = PolicyStatus(bound(statusRaw, 0, 3));
        p.expiry = 0;
        if (p.status == PolicyStatus.ACTIVE) {
            assertTrue(p.isActive(ts));
        } else {
            assertFalse(p.isActive(ts));
        }
    }
}
