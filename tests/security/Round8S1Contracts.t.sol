// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SponsorshipPolicy, SponsorshipPolicyLib} from "../../contracts/SponsorshipPolicy.sol";

/// @title Round8S1Contracts — defender foreign-policy (S1-8584-5) +
///        allowlist scope hardening (local, no interface change)
/// @notice Round 8, Sergeant 1. Two deferred items closed on-chain:
///
///         1. S1-8584-5: `SelfDefendingController.checkQuota` /
///            `checkRateLimit` accepted ANY policyId, unlike the write
///            paths (CH-42). A paymaster miswired to another policy's
///            defender validated against that defender's halt state,
///            quota-engine pointer and rate ledger, while postOp
///            reporting reverted `NotBoundPolicy`. The checks now
///            return false for every policyId but the defender's
///            immutable bound id — the same fail-closed shape as an
///            unknown policy, no interface change.
///
///         2. Allowlist scope hardening: `SponsorshipPolicyLib.validate`
///            (registry create + update) accepted zero targets, the
///            zero selector, duplicate entries and unbounded list
///            lengths, even though the SDK already rejects zero /
///            duplicate entries client-side. On-chain validation now
///            mirrors the SDK and caps each list at 64 entries, so the
///            per-call validation loop is bounded by construction
///            (cross-product semantics themselves are unchanged —
///            paired allowlists remain an owner/protocol decision).
contract Round8S1ContractsTest is GasPassHarness {
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
    }

    /// @notice A second, fully active policy that is NOT the harness
    ///         defender's bound policy. Bound to a dummy paymaster
    ///         address (registry fixture only — no validation through
    ///         it), authorized for `user`, generous caps: every
    ///         defender check against it returned true pre-fix.
    function _foreignActivePolicy() internal returns (bytes32 foreignId) {
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(target2);
        foreignId = registry.createPolicy(p);
        registry.authorizeUser(foreignId, user, 0);
        registry.activatePolicy(foreignId);
        assertTrue(foreignId != defender.policyId(), "fixture must be foreign");
    }

    // ─── 1. Defender foreign-policy checks (S1-8584-5) ──────────────────

    function test_r8_defenderCheckQuota_foreignPolicyDenies() public {
        bytes32 foreignId = _foreignActivePolicy();
        assertFalse(
            defender.checkQuota(foreignId, user, 1),
            "foreign policy must not validate against this defender"
        );
        // Bound policy still admits (control: the guard is scoped).
        assertTrue(defender.checkQuota(policyId, user, 1), "bound policy admits");
    }

    function test_r8_defenderCheckRateLimit_foreignPolicyDenies() public {
        bytes32 foreignId = _foreignActivePolicy();
        assertFalse(
            defender.checkRateLimit(foreignId, user),
            "foreign policy must not read this defender's rate ledger"
        );
        assertTrue(defender.checkRateLimit(policyId, user), "bound policy admits");
    }

    function test_r8_defenderChecks_zeroAndUnknownPolicyDeny() public view {
        assertFalse(defender.checkQuota(bytes32(0), user, 1));
        assertFalse(defender.checkRateLimit(bytes32(0), user));
        assertFalse(defender.checkQuota(bytes32(uint256(0xDEAD)), user, 1));
        assertFalse(defender.checkRateLimit(bytes32(uint256(0xDEAD)), user));
    }

    /// @notice End-to-end miswire: a fresh paymaster wired to the
    ///         HARNESS defender (bound to `policyId`) hosting its own
    ///         second policy. Binding succeeds (the allowlist gate does
    ///         not compare defender binding), but validation must fail
    ///         closed instead of sponsoring under the wrong defender.
    function test_r8_miswiredDefender_validationFailsClosed() public {
        // Layered defence, stated honestly: a funded miswired unit
        // already fails closed at the funding-ledger check (the
        // rebaseline prechecks refuse a defender bound to another
        // policy, so the deposit reads as unaccounted surplus) —
        // validation never reaches the defender quota check. The
        // direct-check tests above are the guard's regression proof;
        // this test pins that the composed system sponsors nothing
        // under a miswired defender either way.
        GasPassPaymaster pm2 = new GasPassPaymaster(
            address(entryPoint),
            address(registry),
            address(defender),
            address(stream),
            address(this),
            guardian,
            DEFAULT_VALIDITY_WINDOW
        );
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(pm2);
        bytes32 foreignId = registry.createPolicy(p);
        registry.authorizeUser(foreignId, user, 0);
        registry.activatePolicy(foreignId);
        pm2.setPolicyAllowed(foreignId, true);
        vm.deal(address(pm2), 100 ether);
        pm2.depositToEntryPoint(10 ether);

        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.UnaccountedSurplus.selector, -0.01 ether, 0.001 ether
            )
        );
        validateAsEntryPointOn(pm2, buildUserOpForPaymaster(address(pm2), user, foreignId), 0.01 ether);
    }

    // ─── 2. Allowlist scope hardening ───────────────────────────────────

    function test_r8_allowlist_zeroTargetReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(0);
        p.allowedTargets = targets;
        vm.expectRevert(SponsorshipPolicyLib.ZeroAllowedTarget.selector);
        registry.createPolicy(p);
    }

    function test_r8_allowlist_duplicateTargetReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(target);
        p.allowedTargets = targets;
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipPolicyLib.DuplicateAllowedTarget.selector, address(target)
            )
        );
        registry.createPolicy(p);
    }

    function test_r8_allowlist_zeroSelectorReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = bytes4(0);
        p.allowedSelectors = selectors;
        vm.expectRevert(SponsorshipPolicyLib.ZeroAllowedSelector.selector);
        registry.createPolicy(p);
    }

    function test_r8_allowlist_duplicateSelectorReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = MockTarget.foo.selector;
        selectors[1] = MockTarget.foo.selector;
        p.allowedSelectors = selectors;
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipPolicyLib.DuplicateAllowedSelector.selector, MockTarget.foo.selector
            )
        );
        registry.createPolicy(p);
    }

    function test_r8_allowlist_tooManyTargetsReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        address[] memory targets = new address[](65);
        for (uint256 i = 0; i < targets.length; i++) {
            targets[i] = address(uint160(0xA000 + i));
        }
        p.allowedTargets = targets;
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipPolicyLib.AllowlistTooLarge.selector, 65, 2)
        );
        registry.createPolicy(p);
    }

    function test_r8_allowlist_tooManySelectorsReverts() public {
        SponsorshipPolicy memory p = defaultPolicy();
        bytes4[] memory selectors = new bytes4[](65);
        for (uint256 i = 0; i < selectors.length; i++) {
            selectors[i] = bytes4(uint32(0x10000000 + i));
        }
        p.allowedSelectors = selectors;
        vm.expectRevert(
            abi.encodeWithSelector(SponsorshipPolicyLib.AllowlistTooLarge.selector, 1, 65)
        );
        registry.createPolicy(p);
    }

    /// @notice Boundary control: exactly 64 + 64 distinct nonzero
    ///         entries is accepted (the cap bounds the loop, it does
    ///         not shrink legitimate scope).
    function test_r8_allowlist_atCapAccepted() public {
        SponsorshipPolicy memory p = defaultPolicy();
        p.paymaster = address(target2); // harness paymaster already bound
        address[] memory targets = new address[](64);
        for (uint256 i = 0; i < targets.length; i++) {
            targets[i] = address(uint160(0xB000 + i));
        }
        bytes4[] memory selectors = new bytes4[](64);
        for (uint256 i = 0; i < selectors.length; i++) {
            selectors[i] = bytes4(uint32(0x20000000 + i));
        }
        p.allowedTargets = targets;
        p.allowedSelectors = selectors;
        bytes32 id = registry.createPolicy(p);
        assertTrue(id != bytes32(0), "at-cap allowlist creates");
    }

    /// @notice The update path validates too: a sponsor cannot widen
    ///         scope with duplicates after creation (validate runs
    ///         before the loosening classification).
    function test_r8_allowlist_updateWithDuplicateReverts() public {
        SponsorshipPolicy memory p = registry.getPolicy(policyId);
        p.policyId = bytes32(0);
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(target);
        p.allowedTargets = targets;
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipPolicyLib.DuplicateAllowedTarget.selector, address(target)
            )
        );
        registry.updatePolicy(policyId, p);
    }
}
