// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassRegistry} from "../../contracts/GasPassRegistry.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipPolicy, PolicyStatus} from "../../contracts/SponsorshipPolicy.sol";

/// @title ScopedAuthorization unit tests (Phase 8.5.78, Feature 3, Sergeant S1).
/// @dev The sponsor is a real keypair (`makeAddrAndKey`) so the tests can
///      produce genuine EIP-712 signatures with `vm.sign`. The policy is
///      created with that sponsor address. `user` (harness) holds no key;
///      grants authorize the harness `user` address.
contract ScopedAuthorizationTest is GasPassHarness {
    ScopedAuthorization internal auth;
    bytes32 internal policyId;

    address internal grantSponsor;
    uint256 internal grantSponsorPk;
    address internal otherSponsor;
    uint256 internal otherSponsorPk;

    uint256 internal constant MAX_SPEND = 1 ether; // == policy maxSpendPerTx

    function setUp() public {
        deploySystem();
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("grantSponsor");
        (otherSponsor, otherSponsorPk) = makeAddrAndKey("otherSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
    }

    // ---- signing helpers ----

    function _grant(
        address user_,
        address target_,
        bytes4 selector_,
        uint256 maxCost_,
        uint256 nonce_,
        uint256 expiry_
    ) internal view returns (ScopedAuthorization.ScopedSponsorship memory) {
        return ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user_,
            policyId: policyId,
            target: target_,
            selector: selector_,
            maxCost: maxCost_,
            nonce: nonce_,
            expiry: expiry_,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
    }

    function _sign(ScopedAuthorization.ScopedSponsorship memory g, uint256 pk)
        internal
        view
        returns (bytes memory sig)
    {
        bytes32 structHash = auth.structHash(g);
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        sig = abi.encodePacked(r, s, v);
    }

    function _register(ScopedAuthorization.ScopedSponsorship memory g, uint256 pk) internal {
        auth.registerAuthorization(g, _sign(g, pk));
    }

    // ============ Happy path ============

    function test_register_happyPath() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        _register(g, grantSponsorPk);
        (bool granted, uint256 expiry) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted);
        assertEq(expiry, block.timestamp + 1 days);
        (bool active, uint256 maxCost, uint256 exp2) = auth.grantMaxCost(policyId, user);
        assertTrue(active);
        assertEq(maxCost, 0.5 ether);
        assertEq(exp2, block.timestamp + 1 days);
        // Registry ORs the scoped grant: no registry authorizeUser call made.
        assertTrue(registry.isAuthorized(policyId, user));
        (bool rg, uint256 re) = registry.getAuthorization(policyId, user);
        assertTrue(rg);
        assertEq(re, block.timestamp + 1 days);
    }

    function test_register_maxCostZeroMeansNoGrantCap() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0, 1, block.timestamp + 1 days);
        _register(g, grantSponsorPk);
        (bool active, uint256 maxCost,) = auth.grantMaxCost(policyId, user);
        assertTrue(active);
        assertEq(maxCost, 0);
        // No grant-level cap: quota is the policy's own (10 ether).
        assertEq(registry.getRemainingQuota(policyId, user), 10 ether);
    }

    function test_register_anyoneMayRelay() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.prank(attacker); // the SUBMITTER is not authenticated; the signer is
        auth.registerAuthorization(g, sig);
        (bool _g,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(_g);
    }

    // ============ Signature verification ============

    function test_register_revertsWrongSigner() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, otherSponsorPk); // signed by the wrong key
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.InvalidSignature.selector, otherSponsor, grantSponsor
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsMalleatedSignature() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes32 structHash = auth.structHash(g);
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        // Malleate: s -> n - s (high-s). OZ ECDSA.recover MUST revert.
        uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes32 sHigh = bytes32(n - uint256(s));
        bytes memory sigMalleated = abi.encodePacked(r, sHigh, v);
        vm.expectRevert(); // ECDSA: invalid signature 's' value
        auth.registerAuthorization(g, sigMalleated);
    }

    function test_register_revertsCrossChain() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        uint256 chainId0 = block.chainid; // forge default 31337
        vm.chainId(999); // domain separator changes with chainId
        vm.expectRevert();
        auth.registerAuthorization(g, sig);
        vm.chainId(chainId0); // restore the original chain
        // Same signature registers fine back on the original chain.
        auth.registerAuthorization(g, sig);
        (bool _g,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(_g);
    }

    function test_register_revertsCrossDeployment() public {
        ScopedAuthorization auth2 = new ScopedAuthorization(address(registry), address(entryPoint));
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk); // signed for `auth`
        vm.expectRevert(); // verifyingContract differs -> signer mismatch
        auth2.registerAuthorization(g, sig);
    }

    // ============ Nonce / replay ============

    function test_register_revertsNonceReuse() public {
        ScopedAuthorization.ScopedSponsorship memory g1 =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        _register(g1, grantSponsorPk);
        // Same nonce, DIFFERENT grant content: still a replay.
        ScopedAuthorization.ScopedSponsorship memory g2 =
            _grant(user2, address(target), MockTarget.bar.selector, 0.1 ether, 1, block.timestamp + 2 days);
        bytes memory sig2 = _sign(g2, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.registerAuthorization(g2, sig2);
        assertTrue(auth.usedNonces(grantSponsor, 1));
    }

    function test_register_distinctNoncesAreIndependent() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        _register(
            _grant(user2, address(target), MockTarget.foo.selector, 0.5 ether, 2, block.timestamp + 1 days),
            grantSponsorPk
        );
        (bool _g,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(_g);
        (bool _g3,) = auth.isAuthorizedScoped(policyId, user2);
        assertTrue(_g3);
    }

    // ============ Binding ============

    function test_register_revertsWrongEntryPoint() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        g.entryPoint = address(0x1234);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.EntryPointMismatch.selector, address(0x1234), address(entryPoint)
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsWrongPaymaster() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        g.paymaster = address(0x1234);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.PaymasterMismatch.selector, address(0x1234), address(paymaster)
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsSponsorMismatch() public {
        // Signed by otherSponsor AS otherSponsor; the policy's sponsor
        // is grantSponsor -> SponsorMismatch (signer check passes).
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: otherSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
        bytes memory sig = _sign(g, otherSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.SponsorMismatch.selector, otherSponsor, grantSponsor
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsUnknownPolicy() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        g.policyId = bytes32(uint256(0xdead));
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(); // registry.getPolicy reverts PolicyNotFound
        auth.registerAuthorization(g, sig);
    }

    // ============ Scope subset ============

    function test_register_revertsTargetOutsideAllowlist() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target2), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target2), MockTarget.foo.selector
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsSelectorOutsideAllowlist() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.payMe.selector, 0.5 ether, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target), MockTarget.payMe.selector
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsMaxCostExceedsPolicy() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, MAX_SPEND + 1, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.MaxCostExceedsPolicy.selector, MAX_SPEND + 1, MAX_SPEND
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsExpiredGrant() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.ExpiredGrant.selector, block.timestamp)
        );
        auth.registerAuthorization(g, sig);
    }

    function test_register_revertsGrantForEmptyAllowlistPolicy() public {
        // A policy with empty allowlists (deny-by-default) can never
        // receive a grant: any target/selector is outside the policy.
        // A fresh, unbound paymaster address: the harness paymaster
        // is already bound to policyId (1:1 binding), and address(0)
        // is rejected by createPolicy (ZeroPaymaster).
        address otherPm = makeAddr("otherPaymaster");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        pol.paymaster = otherPm;
        pol.allowedTargets = new address[](0);
        pol.allowedSelectors = new bytes4[](0);
        bytes32 pid2 = registry.createPolicy(pol);
        registry.activatePolicy(pid2);
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: pid2,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 9,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: otherPm // must match the policy's paymaster
        });
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target), MockTarget.foo.selector
            )
        );
        auth.registerAuthorization(g, sig);
    }

    // ============ Revocation / replacement ============

    function test_revoke_bySponsor() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        assertTrue(registry.isAuthorized(policyId, user));
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        (bool _g2,) = auth.isAuthorizedScoped(policyId, user);
        assertFalse(_g2);
        assertFalse(registry.isAuthorized(policyId, user));
        (bool active,,) = auth.grantMaxCost(policyId, user);
        assertFalse(active);
    }

    function test_revoke_byAdmin() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        auth.revokeGrant(policyId, user); // test contract is admin
        assertFalse(registry.isAuthorized(policyId, user));
    }

    function test_revoke_revertsForStranger() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NotSponsorOrAdmin.selector, attacker, policyId)
        );
        auth.revokeGrant(policyId, user);
    }

    function test_revoke_revertsWhenNoGrant() public {
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.GrantNotFound.selector, policyId, user)
        );
        auth.revokeGrant(policyId, user);
    }

    function test_replace_withFreshNonce() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        _register(
            _grant(user, address(target), MockTarget.bar.selector, 0.2 ether, 2, block.timestamp + 2 days),
            grantSponsorPk
        );
        ScopedAuthorization.Grant memory stored = auth.getGrant(policyId, user);
        assertEq(stored.maxCost, 0.2 ether);
        assertEq(stored.selector, MockTarget.bar.selector);
        assertEq(stored.nonce, 2);
        assertFalse(stored.revoked);
    }

    /// @notice Phase 8.5.77 (SA-5): the replacement event carries the
    ///         OLD grant's nonce/expiry so indexers can close its audit
    ///         trail (previously only the new values were emitted).
    event GrantReplaced(
        bytes32 indexed policyId,
        address indexed user,
        address indexed sponsor,
        uint256 nonce,
        uint256 expiry,
        uint256 oldNonce,
        uint256 oldExpiry
    );

    function test_replace_emitsOldNonceAndExpiry() public {
        uint256 expiry1 = block.timestamp + 1 days;
        uint256 expiry2 = block.timestamp + 2 days;
        _register(_grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, expiry1), grantSponsorPk);
        vm.expectEmit(true, true, true, true, address(auth));
        emit GrantReplaced(policyId, user, grantSponsor, 2, expiry2, 1, expiry1);
        _register(_grant(user, address(target), MockTarget.bar.selector, 0.2 ether, 2, expiry2), grantSponsorPk);
    }

    // ============ Quota consistency (registry derivation) ============

    function test_grantMaxCost_bindsRemainingQuota() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        assertEq(registry.getRemainingQuota(policyId, user), 0.5 ether);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 0.3 ether);
        assertEq(registry.getRemainingQuota(policyId, user), 0.2 ether);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 0.3 ether);
        assertEq(registry.getRemainingQuota(policyId, user), 0);
    }

    function test_grantMaxCost_neverExceedsPolicyQuota() public {
        // Grant maxCost (1 ether) > policy perUserCap? No: perUserCap is
        // 10 ether. Tighten the POLICY cap instead: a 0.4-ether grant
        // under a 10-ether policy cap is min'd to 0.4; a policy cap of
        // 0.3 ether (via a second policy) would min further. Here the
        // grant is the binding constraint; the policy cap binds when
        // it is smaller (covered by the registry's own tests).
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.4 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        assertEq(registry.getRemainingQuota(policyId, user), 0.4 ether);
    }

    function test_registryAuthorizedUser_unaffectedByGrantCap() public {
        // A user authorized via the REGISTRY (not the grant) keeps the
        // policy remaining — unless a live grant ALSO exists for them.
        registry.authorizeUser(policyId, user2, 0);
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.4 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        assertEq(registry.getRemainingQuota(policyId, user2), 10 ether);
        assertEq(registry.getRemainingQuota(policyId, user), 0.4 ether);
    }

    function test_expiredGrant_stillReportsGrantedWithPastExpiry() public {
        // Stored-state semantics (Phase 8.3 R2/R3): the grant reports
        // granted=true with a past expiry; the paymaster clamps
        // validUntil to it and the EntryPoint rejects inclusion.
        // (Wall-clock enforcement is tested at the integration level
        // via validUntil clamping; `isAuthorized` applies the
        // wall-clock rule for advisory reads.)
        uint256 expiry0 = block.timestamp + 100;
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, expiry0),
            grantSponsorPk
        );
        vm.warp(block.timestamp + 200);
        (bool granted, uint256 expiry) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted, "stored-state grant still reports granted");
        assertEq(expiry, expiry0);
        assertFalse(registry.isAuthorized(policyId, user), "advisory isAuthorized applies wall-clock expiry");
    }

    // ============ Registry wiring ============

    function test_setScopedAuthorization_adminOnly() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(GasPassRegistry.NotAdmin.selector, attacker));
        registry.setScopedAuthorization(address(auth));
    }

    function test_setScopedAuthorization_revertsCodelessAddress() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassRegistry.ScopedAuthorizationNotContract.selector, address(0x1234)
            )
        );
        registry.setScopedAuthorization(address(0x1234));
    }

    function test_unwire_disablesScopedGrants() public {
        _register(
            _grant(user, address(target), MockTarget.foo.selector, 0.5 ether, 1, block.timestamp + 1 days),
            grantSponsorPk
        );
        assertTrue(registry.isAuthorized(policyId, user));
        registry.setScopedAuthorization(address(0));
        assertFalse(registry.isAuthorized(policyId, user));
        assertEq(registry.getRemainingQuota(policyId, user), 10 ether);
    }
}
