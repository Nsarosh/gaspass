// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {GasPassPaymasterLib} from "../../contracts/GasPassPaymasterLib.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title ScopedAuthorization integration tests (Phase 8.5.78, Feature 3, Sergeant S1).
/// @dev Full sponsored UserOp flow through the real harness paymaster.
///      The user is authorized ONLY by an EIP-712 grant — no registry
///      `authorizeUser` call — so every validation in this file proves
///      the grant path end to end. Harness conventions: validate with
///      maxCost 0, settle 0.00032 ether. The paymaster computes the
///      worst-case cost from the op's gas fields as 0.00117 ether
///      (see QuotaEngineIntegration.t.sol for the arithmetic).
contract ScopedAuthorizationIntegrationTest is GasPassHarness {
    ScopedAuthorization internal auth;
    bytes32 internal policyId;

    address internal grantSponsor;
    uint256 internal grantSponsorPk;

    uint256 internal constant WORST_CASE = 0.00117 ether;
    // Gas cost passed to postOp as `actualGasCost`.
    uint256 internal constant SETTLED_ARG = 0.00032 ether;
    // What the ledgers record per op: 0.00032 actual + 0.00065 postOp
    // gas = 0.00097 ether (see QuotaEngineIntegration.t.sol).
    uint256 internal constant SETTLED_RECORDED = 0.00097 ether;

    function setUp() public {
        deploySystem();
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("grantSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        // First policy created: the harness defender is bound to it.
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        // NO registry authorization for `user` — the grant is the only
        // authorization source in this file.
        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
    }

    function _grant(uint256 maxCost, uint256 nonce, uint256 expiry)
        internal
        view
        returns (ScopedAuthorization.ScopedSponsorship memory)
    {
        return ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: maxCost,
            nonce: nonce,
            expiry: expiry,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
    }

    function _register(uint256 maxCost, uint256 nonce, uint256 expiry) internal {
        ScopedAuthorization.ScopedSponsorship memory g = _grant(maxCost, nonce, expiry);
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));
    }

    function test_grantOnlyUser_validatesAndSettles() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        sponsoredUserOp(user, policyId, 0, SETTLED_ARG);
        assertEq(registry.getUserSpent(policyId, user), SETTLED_RECORDED);
        assertEq(registry.getRemainingQuota(policyId, user), 0.5 ether - SETTLED_RECORDED);
    }

    function test_grantCap_bindsSecondOp() public {
        _register(0.0014 ether, 1, block.timestamp + 1 days);
        sponsoredUserOp(user, policyId, 0, SETTLED_ARG);
        // Remaining 0.0014 - 0.00097 = 0.00043 ether < worst case 0.00117 ether.
        PackedUserOperation memory op = buildUserOp(user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(
                GasPassPaymasterLib.InsufficientQuota.selector, WORST_CASE, 0.0014 ether - SETTLED_RECORDED
            )
        );
        validateAsEntryPointWithHash(op, 0, keccak256("op2"));
    }

    function test_grantExpiry_clampsValidUntil() public {
        uint256 expiry = block.timestamp + 100;
        _register(0.5 ether, 1, expiry);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (, uint256 validationData) = validateAsEntryPointWithHash(op, 0, keccak256("clamp"));
        // defaultValidUntil() is now+900; the grant clamps it to +100.
        assertEq(validUntilOf(validationData), expiry);
    }

    function test_revokedGrant_blocksValidation() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(op, 0, keccak256("revoked"));
    }

    function test_noGrant_blocksValidation() public {
        PackedUserOperation memory op = buildUserOp(user, policyId);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(op, 0, keccak256("nogrant"));
    }

    function test_registryAuthorizedUser_unaffectedByGrantWiring() public {
        // user2 is registry-authorized; the scoped pointer being set
        // must not disturb the registry path.
        registry.authorizeUser(policyId, user2, 0);
        _register(0.5 ether, 1, block.timestamp + 1 days); // grant is for `user`
        sponsoredUserOp(user2, policyId, 0, SETTLED_ARG);
        assertEq(registry.getUserSpent(policyId, user2), SETTLED_RECORDED);
    }

    function test_grantForOtherTarget_doesNotAuthorizeThisOp() public {
        // The grant names target2; the op calls `target` (foo). The
        // registry ORs the grant in, so `isAuthorized` is true — but
        // the paymaster's own target/selector allowlist (check 6)
        // still binds the op to the policy allowlists, and the grant
        // scope is enforced at registration. This test documents the
        // layering: a grant for a different target does NOT widen
        // what the op may call; the op's target must be in the
        // policy allowlist either way.
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target2),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
        // target2 IS in the policy allowlist? No — defaultPolicy
        // allowlists only `target`. Registration must reject it.
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.ScopeOutsidePolicy.selector, address(target2), MockTarget.foo.selector
            )
        );
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));
    }

    // ============ Per-operation scope enforcement (2026-12-11 High
    // fix, formerly LIMITATIONS.md #13) ============
    // defaultPolicy allowlists `target` with selectors foo AND bar;
    // the grant below signs ONLY (target, foo). Before the fix every
    // op in this section validated on the grant alone.

    function _opWithCalldata(bytes memory callData) internal view returns (PackedUserOperation memory op) {
        op = buildUserOp(user, policyId);
        op.callData = callData;
    }

    function test_perOp_grantFoo_opBar_rejected() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        PackedUserOperation memory op = _opWithCalldata(
            executeCalldata(address(target), abi.encodeWithSelector(MockTarget.bar.selector, uint256(1)))
        );
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(op, 0, keccak256("bar-op"));
    }

    function test_perOp_grantTarget_opOtherAllowlistedTarget_rejected() public {
        // Policy allowlists BOTH targets; grant signs only `target`.
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        address[] memory targets = new address[](2);
        targets[0] = address(target);
        targets[1] = address(target2);
        pol.allowedTargets = targets;
        // One policy per paymaster unit: use a fresh unit (no registry
        // authorization for `user` — the grant is the only source).
        GasPassPaymaster pm = freshPaymaster();
        pol.paymaster = address(pm);
        bytes32 pid = registry.createPolicy(pol);
        registry.activatePolicy(pid);
        pm.setPolicyAllowed(pid, true);
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: pid,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 7,
            expiry: block.timestamp + 1 days,
            entryPoint: address(entryPoint),
            paymaster: address(pm)
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));

        PackedUserOperation memory op = buildUserOpForPaymaster(address(pm), user, pid);
        op.callData =
            executeCalldata(address(target2), abi.encodeWithSelector(MockTarget.foo.selector));
        vm.expectRevert(abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, pid, user));
        validateAsEntryPointOn(pm, op, 0);

        // The signed scope itself still validates under the same policy.
        PackedUserOperation memory okOp = buildUserOpForPaymaster(address(pm), user, pid);
        validateAsEntryPointOn(pm, okOp, 0);
    }

    function test_perOp_batchAllInScope_validates_mixedBatch_rejected() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        address[] memory dests = new address[](2);
        dests[0] = address(target);
        dests[1] = address(target);
        bytes[] memory funcs = new bytes[](2);
        funcs[0] = abi.encodeWithSelector(MockTarget.foo.selector);
        funcs[1] = abi.encodeWithSelector(MockTarget.foo.selector);
        validateAsEntryPointWithHash(
            _opWithCalldata(executeBatchCalldata(dests, funcs)), 0, keccak256("batch-ok")
        );

        funcs[1] = abi.encodeWithSelector(MockTarget.bar.selector, uint256(1));
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(
            _opWithCalldata(executeBatchCalldata(dests, funcs)), 0, keccak256("batch-mixed")
        );
    }

    function test_perOp_emptyBatch_rejectedForGrantOnlyUser() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        address[] memory dests = new address[](0);
        bytes[] memory funcs = new bytes[](0);
        vm.expectRevert(
            abi.encodeWithSelector(GasPassPaymaster.UserNotAuthorized.selector, policyId, user)
        );
        validateAsEntryPointWithHash(
            _opWithCalldata(executeBatchCalldata(dests, funcs)), 0, keccak256("batch-empty")
        );
    }

    function test_perOp_unknownExecutionShape_rejectedDespiteGrant() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        PackedUserOperation memory op =
            _opWithCalldata(abi.encodeWithSelector(bytes4(0xdeadbeef), uint256(1)));
        vm.expectRevert(GasPassPaymaster.UnknownExecutionShape.selector);
        validateAsEntryPointWithHash(op, 0, keccak256("unknown-shape"));
    }

    function test_perOp_registryGrantPlusScopedGrant_registryScopeApplies() public {
        // OR semantics preserved: an independent registry grant
        // authorizes any policy-allowlisted call even when a narrower
        // scoped grant also exists (its maxCost still mins quota).
        registry.authorizeUser(policyId, user, 0);
        _register(0.5 ether, 1, block.timestamp + 1 days);
        PackedUserOperation memory op = _opWithCalldata(
            executeCalldata(address(target), abi.encodeWithSelector(MockTarget.bar.selector, uint256(1)))
        );
        validateAsEntryPointWithHash(op, 0, keccak256("registry-or"));
    }

    function test_perOp_advisoryMirrorsScope() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        (bool eligibleFoo,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.foo.selector, 100_000, abi.encode(policyId)
        );
        assertTrue(eligibleFoo, "signed scope eligible");
        (bool eligibleBar,,) = paymaster.evaluateSponsorship(
            user, address(target), MockTarget.bar.selector, 100_000, abi.encode(policyId)
        );
        assertFalse(eligibleBar, "out-of-scope selector ineligible");
    }

    function test_perOp_scopedViewFailClosedInputs() public {
        _register(0.5 ether, 1, block.timestamp + 1 days);
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.foo.selector;
        (bool ok,) = auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertTrue(ok);
        selectors[0] = MockTarget.bar.selector;
        (bool wrongSelector,) = auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertFalse(wrongSelector);
        (bool empty,) = auth.isAuthorizedScopedForCalls(
            policyId, user, new address[](0), new bytes4[](0)
        );
        assertFalse(empty);
        (bool mismatch,) = auth.isAuthorizedScopedForCalls(policyId, user, targets, new bytes4[](0));
        assertFalse(mismatch);
        (bool otherUser,) = auth.isAuthorizedScopedForCalls(policyId, user2, targets, selectors);
        assertFalse(otherUser);
    }
}
