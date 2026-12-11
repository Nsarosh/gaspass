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
}
