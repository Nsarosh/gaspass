// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {PackedUserOperation} from "../../contracts/IEntryPointV07.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title Day 1 hardening fixes S1-02 / S1-03 / S1-04 (adversarial).
/// @dev S1-02: `SponsorshipReservation.reserve()` required no user
///      authorization — Sybil self-reserve locked sponsor budget and
///      hash-squatting blocked a victim's mandatory reservation.
///      S1-03: an expired registry grant shadowed a valid scoped
///      grant (registry short-circuit in `_authorization*`).
///      S1-04: revoking a scoped grant did not stop a still-unused
///      pre-signed grant from reviving authorization on registration.
///      Each fix is pinned here from the attacker's side and from
///      the legitimate-flow side (no legitimate flow may break).
contract Day1S1SecurityFixesTest is GasPassHarness {
    ScopedAuthorization internal auth;
    bytes32 internal policyId;

    address internal grantSponsor;
    uint256 internal grantSponsorPk;

    bytes32 internal constant HASH_A = keccak256("day1-hash-a");
    uint256 internal constant AMOUNT = 0.001 ether;

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("grantSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        // First policy created: the harness defender is bound to it.
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
        // NOTE: `user` starts with NO authorization of either kind.
    }

    // ---- helpers ----

    function _grant(address who, uint256 nonce, uint256 expiry)
        internal
        view
        returns (ScopedAuthorization.ScopedSponsorship memory)
    {
        return ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: who,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: nonce,
            expiry: expiry,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
    }

    function _sign(ScopedAuthorization.ScopedSponsorship memory g) internal view returns (bytes memory) {
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _register(address who, uint256 nonce, uint256 expiry) internal {
        ScopedAuthorization.ScopedSponsorship memory g = _grant(who, nonce, expiry);
        auth.registerAuthorization(g, _sign(g));
    }

    function _reserve(address who, bytes32 hash) internal {
        reservation.reserve(hash, policyId, who, AMOUNT, bytes32(0), block.timestamp + 600);
    }

    // ================= S1-02: reservation authorization =================

    function test_S102_unauthorizedSelfReserve_reverts() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, attacker
            )
        );
        reservation.reserve(HASH_A, policyId, attacker, AMOUNT, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedByPolicy(policyId), 0, "no budget locked");
    }

    function test_S102_unauthorizedViaReserver_reverts() public {
        // Test contract IS an authorized reserver; the named user is not
        // authorized under the policy, so the reserve must still fail.
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, attacker
            )
        );
        _reserve(attacker, HASH_A);
        assertEq(reservation.reservedByPolicy(policyId), 0, "no budget locked");
    }

    function test_S102_sybilFleet_locksNothing() public {
        for (uint256 i = 0; i < 10; i++) {
            address sybil = makeAddr(string(abi.encodePacked("sybil-", i)));
            vm.prank(sybil);
            vm.expectRevert(
                abi.encodeWithSelector(
                    SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, sybil
                )
            );
            reservation.reserve(
                keccak256(abi.encodePacked("sybil-hash-", i)),
                policyId,
                sybil,
                1 ether, // maxSpendPerTx: the old per-reservation lock
                bytes32(0),
                block.timestamp + 3600
            );
        }
        assertEq(reservation.reservedByPolicy(policyId), 0, "sybil fleet locked budget");
    }

    function test_S102_hashSquatByUnauthorized_failsThenVictimReserves() public {
        // Attacker tries to squat the victim's userOpHash first.
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, attacker
            )
        );
        reservation.reserve(HASH_A, policyId, attacker, AMOUNT, bytes32(0), block.timestamp + 600);
        assertFalse(reservation.hasReservation(HASH_A), "squat recorded");
        // The authorized victim can still reserve the same hash.
        registry.authorizeUser(policyId, user, 0);
        _reserve(user, HASH_A);
        assertTrue(reservation.hasReservation(HASH_A), "victim reservation missing");
    }

    function test_S102_registryAuthorizedUser_reserves() public {
        registry.authorizeUser(policyId, user, 0);
        vm.prank(user);
        reservation.reserve(HASH_A, policyId, user, AMOUNT, bytes32(0), block.timestamp + 600);
        assertEq(reservation.reservedFor(policyId, user), AMOUNT);
    }

    function test_S102_scopedOnlyUser_reserves() public {
        _register(user, 1, block.timestamp + 1 days);
        assertTrue(registry.isAuthorized(policyId, user), "scoped grant should authorize");
        _reserve(user, HASH_A);
        assertEq(reservation.reservedFor(policyId, user), AMOUNT);
    }

    function test_S102_expiredAuthorization_reserveReverts() public {
        registry.authorizeUser(policyId, user, block.timestamp + 100);
        vm.warp(block.timestamp + 101);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, user
            )
        );
        _reserve(user, HASH_A);
    }

    function test_S102_revokedAuthorization_reserveReverts() public {
        registry.authorizeUser(policyId, user, 0);
        registry.revokeAuthorization(policyId, user);
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.UserNotAuthorizedForReservation.selector, policyId, user
            )
        );
        _reserve(user, HASH_A);
    }

    // ================= S1-03: expired registry grant vs scoped grant =================

    function test_S103_expiredRegistry_validScoped_authorizes() public {
        uint256 regExpiry = block.timestamp + 100;
        uint256 scopedExpiry = block.timestamp + 1 days;
        registry.authorizeUser(policyId, user, regExpiry);
        _register(user, 1, scopedExpiry);
        vm.warp(regExpiry + 1);
        assertTrue(registry.isAuthorized(policyId, user), "scoped grant shadowed by expired registry grant");
        (bool granted, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertTrue(granted);
        assertEq(expiry, scopedExpiry, "merged expiry must be the scoped expiry");
    }

    function test_S103_expiredRegistry_validScoped_forCallsInScope() public {
        uint256 regExpiry = block.timestamp + 100;
        uint256 scopedExpiry = block.timestamp + 1 days;
        registry.authorizeUser(policyId, user, regExpiry);
        _register(user, 1, scopedExpiry);
        vm.warp(regExpiry + 1);
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.foo.selector;
        (bool granted, uint256 expiry) = registry.getAuthorizationForCalls(policyId, user, targets, selectors);
        assertTrue(granted);
        assertEq(expiry, scopedExpiry);
    }

    function test_S103_expiredRegistry_scopedOutOfScope_doesNotExtend() public {
        uint256 regExpiry = block.timestamp + 100;
        registry.authorizeUser(policyId, user, regExpiry);
        _register(user, 1, block.timestamp + 1 days); // scoped to foo()
        vm.warp(regExpiry + 1);
        address[] memory targets = new address[](1);
        targets[0] = address(target);
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = MockTarget.bar.selector; // out of scoped scope
        (bool granted, uint256 expiry) = registry.getAuthorizationForCalls(policyId, user, targets, selectors);
        // Only the expired registry grant covers bar(): the merged
        // expiry stays in the past, so the paymaster validUntil clamp
        // AA32-rejects the op. The scoped grant must NOT extend it.
        assertTrue(granted);
        assertEq(expiry, regExpiry, "out-of-scope scoped grant extended registry expiry");
    }

    function test_S103_bothValid_laterExpiryWins() public {
        registry.authorizeUser(policyId, user, block.timestamp + 2 days);
        _register(user, 1, block.timestamp + 1 days);
        (, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertEq(expiry, block.timestamp + 2 days, "later registry expiry must win");

        registry.authorizeUser(policyId, user2, block.timestamp + 1 days);
        _register(user2, 2, block.timestamp + 3 days);
        (, uint256 expiry2) = registry.getAuthorization(policyId, user2);
        assertEq(expiry2, block.timestamp + 3 days, "later scoped expiry must win");
    }

    function test_S103_neverExpiringSourceDominates() public {
        // Registry never expires + finite scoped grant.
        registry.authorizeUser(policyId, user, 0);
        _register(user, 1, block.timestamp + 1 days);
        (, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertEq(expiry, 0, "never-expiring registry grant must dominate");
        // Finite registry grant + never-expiring scoped grant.
        registry.authorizeUser(policyId, user2, block.timestamp + 1 days);
        _register(user2, 2, 0);
        (, uint256 expiry2) = registry.getAuthorization(policyId, user2);
        assertEq(expiry2, 0, "never-expiring scoped grant must dominate");
        vm.warp(block.timestamp + 2 days);
        assertTrue(registry.isAuthorized(policyId, user2), "never-expiring scoped grant shadowed");
    }

    function test_S103_registryValid_scopedRevoked_registryExpiryStands() public {
        uint256 regExpiry = block.timestamp + 1 days;
        registry.authorizeUser(policyId, user, regExpiry);
        _register(user, 1, block.timestamp + 7 days);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        (bool granted, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertTrue(granted);
        assertEq(expiry, regExpiry, "revoked scoped grant must not extend expiry");
    }

    function test_S103_expiredRegistry_noScoped_stillUnauthorized() public {
        uint256 regExpiry = block.timestamp + 100;
        registry.authorizeUser(policyId, user, regExpiry);
        vm.warp(regExpiry + 1);
        assertFalse(registry.isAuthorized(policyId, user));
        (bool granted, uint256 expiry) = registry.getAuthorization(policyId, user);
        assertTrue(granted, "stored grant still reported (clamp enforces)");
        assertEq(expiry, regExpiry);
    }

    function test_S103_validation_notClampedToExpiredRegistryExpiry() public {
        uint256 regExpiry = block.timestamp + 100;
        registry.authorizeUser(policyId, user, regExpiry);
        _register(user, 1, block.timestamp + 1 days);
        vm.warp(regExpiry + 1);
        PackedUserOperation memory op = buildUserOp(user, policyId);
        (, uint256 validationData) = validateAsEntryPointWithHash(op, 0, keccak256("s103"));
        // Pre-fix this clamped to regExpiry (already past -> AA32).
        assertEq(validUntilOf(validationData), defaultValidUntil(), "validUntil shadowed by expired registry grant");
        assertGt(validUntilOf(validationData), block.timestamp);
    }

    function test_S103_expiredRegistry_validScoped_reserveSucceeds() public {
        registry.authorizeUser(policyId, user, block.timestamp + 100);
        _register(user, 1, block.timestamp + 1 days);
        vm.warp(block.timestamp + 101);
        _reserve(user, HASH_A); // S1-02 gate + S1-03 merge together
        assertEq(reservation.reservedFor(policyId, user), AMOUNT);
    }

    // ================= S1-04: pre-signed grant revocation =================

    function test_S104_preSignedGrant_cannotReviveAfterRevoke() public {
        _register(user, 1, block.timestamp + 1 days);
        // Sponsor pre-signed a second grant (nonce 2) earlier; the
        // user/relayer still holds it.
        ScopedAuthorization.ScopedSponsorship memory preSigned = _grant(user, 2, block.timestamp + 7 days);
        bytes memory sig = _sign(preSigned);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        assertFalse(registry.isAuthorized(policyId, user));
        // Relayer submission of the pre-signed grant must NOT revive.
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.RegistrationBlockedAfterRevoke.selector, policyId, user, attacker
            )
        );
        auth.registerAuthorization(preSigned, sig);
        // Neither may the user themself.
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.RegistrationBlockedAfterRevoke.selector, policyId, user, user
            )
        );
        auth.registerAuthorization(preSigned, sig);
        assertFalse(registry.isAuthorized(policyId, user), "pre-signed grant revived authorization");
    }

    function test_S104_sponsorSubmissionAfterRevoke_isIntentionalRegrant() public {
        _register(user, 1, block.timestamp + 1 days);
        ScopedAuthorization.ScopedSponsorship memory preSigned = _grant(user, 2, block.timestamp + 7 days);
        bytes memory sig = _sign(preSigned);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        // The sponsor submitting the grant themself is a re-grant.
        vm.prank(grantSponsor);
        auth.registerAuthorization(preSigned, sig);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_adminSubmissionAfterRevoke_allowed() public {
        _register(user, 1, block.timestamp + 1 days);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        _register(user, 2, block.timestamp + 7 days); // test contract is admin
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_preRevoke_blocksPreSignedGrant() public {
        // No grant has ever registered; sponsor pre-revokes the pair.
        ScopedAuthorization.ScopedSponsorship memory preSigned = _grant(user, 1, block.timestamp + 7 days);
        bytes memory sig = _sign(preSigned);
        vm.prank(grantSponsor);
        auth.preRevokeGrant(policyId, user);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.RegistrationBlockedAfterRevoke.selector, policyId, user, user
            )
        );
        auth.registerAuthorization(preSigned, sig);
        assertFalse(registry.isAuthorized(policyId, user));
        // Sponsor submission still re-grants intentionally.
        vm.prank(grantSponsor);
        auth.registerAuthorization(preSigned, sig);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_preRevoke_strangerReverts() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NotSponsorOrAdmin.selector, attacker, policyId)
        );
        auth.preRevokeGrant(policyId, user);
    }

    function test_S104_preRevoke_liveGrantReverts_idempotentAfterRevoke() public {
        _register(user, 1, block.timestamp + 1 days);
        vm.prank(grantSponsor);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.GrantAlreadyRegistered.selector, policyId, user)
        );
        auth.preRevokeGrant(policyId, user);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        // Already revoked: pre-revoke is an idempotent no-op.
        vm.prank(grantSponsor);
        auth.preRevokeGrant(policyId, user);
        assertFalse(registry.isAuthorized(policyId, user));
    }

    function test_S104_cancelNonce_killsPreSignedGrantOutright() public {
        ScopedAuthorization.ScopedSponsorship memory preSigned = _grant(user, 7, block.timestamp + 7 days);
        bytes memory sig = _sign(preSigned);
        vm.prank(grantSponsor);
        auth.cancelNonce(7);
        // Even sponsor submission cannot register a cancelled nonce.
        vm.prank(grantSponsor);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 7)
        );
        auth.registerAuthorization(preSigned, sig);
        assertFalse(registry.isAuthorized(policyId, user));
        // A different nonce still registers normally (relayer allowed:
        // the pair was never revoked).
        _register(user, 8, block.timestamp + 1 days);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_cancelNonceFor_adminOnly() public {
        vm.prank(attacker);
        vm.expectRevert(); // AccessControlUnauthorizedAccount
        auth.cancelNonceFor(grantSponsor, 9);
        auth.cancelNonceFor(grantSponsor, 9); // test contract is admin
        ScopedAuthorization.ScopedSponsorship memory g = _grant(user, 9, block.timestamp + 1 days);
        bytes memory sig = _sign(g);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 9)
        );
        auth.registerAuthorization(g, sig);
    }

    function test_S104_cancelNonce_attackerCancelsOnlyOwnNamespace() public {
        // Attacker cancelling "nonce 1" burns the ATTACKER's nonce
        // space, not the sponsor's: the sponsor's grant still works.
        vm.prank(attacker);
        auth.cancelNonce(1);
        _register(user, 1, block.timestamp + 1 days);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_cancelUsedNonce_reverts() public {
        _register(user, 1, block.timestamp + 1 days);
        vm.prank(grantSponsor);
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.cancelNonce(1);
    }

    function test_S104_firstRegistrationByRelayer_stillAllowed() public {
        ScopedAuthorization.ScopedSponsorship memory g = _grant(user, 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g);
        vm.prank(attacker);
        auth.registerAuthorization(g, sig);
        assertTrue(registry.isAuthorized(policyId, user));
    }

    function test_S104_replaceLiveGrantByRelayer_stillAllowed() public {
        _register(user, 1, block.timestamp + 1 days);
        // Rotation of a LIVE (never revoked) grant by relayer: allowed.
        ScopedAuthorization.ScopedSponsorship memory g2 = _grant(user, 2, block.timestamp + 2 days);
        bytes memory sig2 = _sign(g2);
        vm.prank(attacker);
        auth.registerAuthorization(g2, sig2);
        (bool granted, uint256 expiry) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted);
        assertEq(expiry, block.timestamp + 2 days);
    }
}
