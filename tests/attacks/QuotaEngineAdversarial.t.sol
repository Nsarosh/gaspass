// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title QuotaEngine adversarial tests (Phase 8.5.78, Feature 1+3, Sergeant S1).
/// @dev Attacker-as-caller tests: every privileged engine/grant entry
///      point must reject a stranger, and every replay/bypass shape
///      must fail closed. The documented (N-1)x maxSpendPerTx bound for
///      opt-in (unreserved) concurrent ops is demonstrated, not hidden:
///      two unreserved validations both pass; with a reservation the
///      second one FAILS (exact closure on the reservation path).
contract QuotaEngineAdversarialTest is GasPassHarness {
    QuotaEngine internal engine;
    ScopedAuthorization internal auth;
    bytes32 internal policyId;

    address internal grantSponsor;
    uint256 internal grantSponsorPk;

    function setUp() public {
        deploySystem();
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("grantSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);

        engine = new QuotaEngine(address(registry));
        engine.registerPolicy(policyId, bytes32(0));
        engine.setSponsorBudget(grantSponsor, 1 ether);
        engine.setConsumer(address(this), true);

        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
    }

    // ============ Engine access control ============

    function test_attackerCannotConsume() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotConsumer.selector, attacker));
        engine.consume(policyId, user, 0.1 ether, address(0), bytes4(0));
    }

    function test_attackerCannotReserve() public {
        // reserve: caller must be an authorized reserver, the
        // policy's sponsor, or an admin.
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotReserver.selector, attacker));
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
    }

    function test_attackerCannotSetCaps() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId)
        );
        engine.setUserCap(policyId, user, 0.1 ether);
    }

    function test_attackerCannotFreeze() public {
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, policyId)
        );
        engine.freezePolicy(policyId);
    }

    function test_attackerCannotRegisterPolicy() public {
        // A second registry policy, never registered in the engine:
        // only its sponsor (or an admin) may register it.
        SponsorshipPolicy memory pol2 = defaultPolicy();
        pol2.sponsor = grantSponsor;
        pol2.paymaster = makeAddr("otherPaymaster"); // harness paymaster already bound
        bytes32 pid2 = registry.createPolicy(pol2);
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, pid2)
        );
        engine.registerPolicy(pid2, bytes32(0));
    }

    function test_setSponsorBudget_revertsForNonSponsorNonAdmin() public {
        // setSponsorBudget: caller must be the sponsor themself or an
        // admin. An attacker may not raise (or lower) another
        // sponsor's budget. (Setting one's OWN budget is allowed by
        // design — it only ever binds the caller's own policies.)
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.NotSponsorOrAdmin.selector, attacker, bytes32(0))
        );
        engine.setSponsorBudget(grantSponsor, 1 ether);
    }

    // ============ Reservation abuse ============

    function test_releaseByNonReserver_reverts() public {
        vm.prank(grantSponsor);
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
        vm.prank(attacker);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.ReservationWrongOwner.selector, bytes32("r1"))
        );
        engine.release(bytes32("r1"));
    }

    function test_consumeReservationByNonReserver_reverts() public {
        vm.prank(grantSponsor);
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.NotConsumer.selector, attacker));
        engine.consumeReservation(bytes32("r1"), 0.05 ether);
    }

    function test_duplicateReservationId_reverts() public {
        vm.prank(grantSponsor);
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
        vm.prank(grantSponsor);
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.ReservationAlreadyExists.selector, bytes32("r1"))
        );
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
    }

    function test_expiredReservation_releaseExpiredOnly() public {
        vm.prank(grantSponsor);
        engine.reserve(
            bytes32("r1"), policyId, user, 0.1 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
        // A LIVE reservation cannot be swept by releaseExpired.
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.ReservationNotActive.selector, bytes32("r1"))
        );
        engine.releaseExpired(bytes32("r1"));
        // Past expiry, anyone may sweep it (permissionless, same
        // pattern as SponsorshipReservation.releaseExpired).
        vm.warp(block.timestamp + 2 hours);
        vm.prank(attacker);
        engine.releaseExpired(bytes32("r1"));
        assertEq(engine.committedSponsor(grantSponsor), 0);
    }

    // ============ Concurrent-op bound (documented, not hidden) ============

    function test_twoUnreservedValidations_bothPass_boundedByMaxSpendPerOp() public {
        // Opt-in policy (no mandatory reservation): two validations
        // before either settles both pass — `check` is a view of
        // CURRENT state, so it cannot see the other in-flight op.
        // The overspend is bounded by (N-1) x maxSpendPerOp (here
        // 0.6 ether): budget 1 ether, two 0.6-ether settlements land
        // at 1.2 ether — 0.2 over, inside the bound. This is the
        // documented bound, identical in shape to the pre-existing
        // system (see QUOTA_ENGINE_SPEC.md).
        engine.setPolicyCaps(policyId, 0, 0.6 ether);
        (bool ok1,) = engine.check(policyId, user, 0.6 ether);
        (bool ok2,) = engine.check(policyId, user, 0.6 ether);
        assertTrue(ok1 && ok2, "both unreserved validations pass (documented bound)");
        engine.consume(policyId, user, 0.6 ether, address(0), bytes4(0));
        engine.consume(policyId, user, 0.6 ether, address(0), bytes4(0));
        assertEq(engine.sponsorSpent(grantSponsor), 1.2 ether, "settled past the budget");
        assertLe(
            engine.sponsorSpent(grantSponsor) - 1 ether, 0.6 ether, "overspend within (N-1)x maxOp bound"
        );
        // And now the budget binds: a third validation fails.
        (bool ok3, bytes32 reason3) = engine.check(policyId, user, 0.6 ether);
        assertFalse(ok3);
        assertEq(reason3, engine.REASON_SPONSOR_BUDGET());
    }

    function test_reservation_closesConcurrentBypassExactly() public {
        // Op1 RESERVES 0.6 ether of worst case first: the second
        // validation (0.5 ether) now FAILS — 0.6 committed + 0.5 =
        // 1.1 > 1.0 budget. Exact closure on the reservation path
        // (committed counts as spent). NOTE the boundary: reserving
        // exactly 0.5 and checking 0.5 would total exactly the 1.0
        // cap and PASS (<= binds, not <) — the numbers here are
        // deliberately over the boundary.
        engine.setPolicyCaps(policyId, 0, 1 ether);
        vm.prank(grantSponsor);
        engine.reserve(
            bytes32("op1"), policyId, user, 0.6 ether, address(0), bytes4(0), block.timestamp + 1 hours
        );
        (bool ok, bytes32 reason) = engine.check(policyId, user, 0.5 ether);
        assertFalse(ok, "second op fails once the first is reserved");
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
    }

    // ============ Grant replay / binding abuse ============

    function _grantFor(bytes32 pid, address pm, uint256 nonce, uint256 expiry)
        internal
        view
        returns (ScopedAuthorization.ScopedSponsorship memory)
    {
        return ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: pid,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: nonce,
            expiry: expiry,
            entryPoint: address(entryPoint),
            paymaster: pm
        });
    }

    function _sign(ScopedAuthorization.ScopedSponsorship memory g, uint256 pk)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_grantReplay_afterRevocation_nonceStaysConsumed() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grantFor(policyId, address(paymaster), 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        auth.registerAuthorization(g, sig);
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);
        // Re-registering the SAME grant (same nonce) reverts: the
        // nonce was consumed at first registration and stays consumed.
        vm.expectRevert(
            abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 1)
        );
        auth.registerAuthorization(g, sig);
    }

    function test_grantForPolicyA_cannotRegisterAgainstPolicyB() public {
        // Second policy, same sponsor (fresh paymaster: the harness
        // paymaster is already bound to policyId, 1:1).
        SponsorshipPolicy memory pol2 = defaultPolicy();
        pol2.sponsor = grantSponsor;
        pol2.paymaster = makeAddr("otherPaymaster2");
        bytes32 pid2 = registry.createPolicy(pol2);
        registry.activatePolicy(pid2);
        // Signature is over policyId (A); the submitted struct names B.
        ScopedAuthorization.ScopedSponsorship memory gA =
            _grantFor(policyId, address(paymaster), 1, block.timestamp + 1 days);
        bytes memory sigA = _sign(gA, grantSponsorPk);
        ScopedAuthorization.ScopedSponsorship memory gB = gA;
        gB.policyId = pid2;
        vm.expectRevert(); // signer recovery mismatch -> InvalidSignature
        auth.registerAuthorization(gB, sigA);
    }

    function test_grantForOtherPaymaster_rejected() public {
        ScopedAuthorization.ScopedSponsorship memory g =
            _grantFor(policyId, address(0xbeef), 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        vm.expectRevert(
            abi.encodeWithSelector(
                ScopedAuthorization.PaymasterMismatch.selector, address(0xbeef), address(paymaster)
            )
        );
        auth.registerAuthorization(g, sig);
    }

    function test_grantReplayedSignature_cannotAuthorizeDifferentUser() public {
        // A grant for `user` replayed with the `user` field swapped to
        // `user2` changes the struct hash -> signer mismatch.
        ScopedAuthorization.ScopedSponsorship memory g =
            _grantFor(policyId, address(paymaster), 1, block.timestamp + 1 days);
        bytes memory sig = _sign(g, grantSponsorPk);
        ScopedAuthorization.ScopedSponsorship memory g2 = g;
        g2.user = user2;
        vm.expectRevert();
        auth.registerAuthorization(g2, sig);
    }
}
