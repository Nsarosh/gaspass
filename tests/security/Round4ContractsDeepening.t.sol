// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {GasPassWillPayPolicy} from "../../contracts/native/GasPassWillPayPolicy.sol";
import {IGasPassWillPayPolicy} from "../../contracts/native/IGasPassWillPayPolicy.sol";
import {GasPassNativeSponsor} from "../../contracts/native/GasPassNativeSponsor.sol";
import {ISponsor} from "../../contracts/native/ISponsor.sol";

/// @title Round-4 contracts security deepening (10H mission, S1).
/// @dev Adversarial / fuzz / boundary pins for quota, reservation,
///      scoped authorization and the native willPay path, aimed at
///      behaviours the unit suites did not pin: cap changes
///      mid-reservation, committed counters across window rollovers,
///      cross-target auto-release mismatch, releaseAll atomicity,
///      nonce survival across failed registrations, decision-code
///      precedence under stacked violations, and check/consume
///      consistency. Several tests PIN current behaviour that is
///      fail-closed or documented-non-retroactive; each such pin is
///      labelled so a future change must be deliberate.

contract Round4QuotaReservationTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyId;
    bytes32 internal appId = keccak256("r4-app");

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
        policyId = createActivePolicy(user);
        registry.authorizeUser(policyId, user2, 0);
        engine = new QuotaEngine(address(registry));
        engine.setConsumer(address(this), true);
        engine.setReserver(address(this), true);
        vm.prank(sponsor);
        engine.registerPolicy(policyId, appId);
    }

    // ---------- Quota: check monotonicity + remaining() agreement ----------

    function testFuzz_r4_checkMonotoneInCost(uint256 a, uint256 b) public {
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        engine.setPolicyCaps(policyId, 4 ether, 2 ether);
        engine.setUserCap(policyId, user, 3 ether);
        engine.setWindowCaps(policyId, user, 2.5 ether, 0, 0, 0, 0, 0);
        vm.stopPrank();
        a = bound(a, 0, 6 ether);
        b = bound(b, a, 6 ether);
        (bool okB,) = engine.check(policyId, user, b);
        if (okB) {
            (bool okA, bytes32 reasonA) = engine.check(policyId, user, a);
            assertTrue(okA, "smaller cost denied after larger allowed");
            assertEq(reasonA, engine.REASON_OK());
        }
        (bool okScopedB,) = engine.checkScoped(policyId, user, b, address(target), MockTarget.foo.selector);
        if (okScopedB) {
            (bool okScopedA,) = engine.checkScoped(policyId, user, a, address(target), MockTarget.foo.selector);
            assertTrue(okScopedA, "scoped: smaller cost denied after larger allowed");
        }
    }

    function testFuzz_r4_remainingAgreesWithCheck(uint256 cost) public {
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 5 ether);
        engine.setPolicyCaps(policyId, 4 ether, 0);
        engine.setUserCap(policyId, user, 3 ether);
        vm.stopPrank();
        engine.reserve(keccak256("r4-rem"), policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 600);
        (uint256 sRem,, uint256 pRem, uint256 uRem,,,) = engine.remaining(policyId, user);
        assertEq(sRem, 4 ether);
        assertEq(pRem, 3 ether);
        assertEq(uRem, 2 ether);
        cost = bound(cost, 0, 5 ether);
        (bool ok,) = engine.check(policyId, user, cost);
        // No freeze / concurrency / window caps: the binding remaining
        // headroom decides exactly.
        assertEq(ok, cost <= uRem, "check disagrees with remaining()");
    }

    // ---------- Quota: cap set AFTER reserve is not retroactive (pin) ----------

    /// @dev PIN (documented semantics, QUOTA_ENGINE_SPEC bitmap): a
    ///      reservation made while a level is unconfigured commits
    ///      nothing at that level. Tightening the cap afterwards does
    ///      not retroactively commit or spent-record the live
    ///      reservation, so its settlement can exceed the NEW cap.
    ///      The sponsor/admin setting a cap mid-flight must sweep or
    ///      release live reservations first if they want the new cap
    ///      to bind total spend. New checks DO see the new cap.
    function test_r4_capSetAfterReserve_notRetroactive_pin() public {
        bytes32 id = keccak256("r4-retro");
        engine.reserve(id, policyId, user, 2 ether, address(0), bytes4(0), block.timestamp + 600);
        assertEq(engine.committedSponsor(sponsor), 0, "unconfigured level commits nothing");

        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether); // tighten below the live reservation

        (bool ok, bytes32 reason) = engine.check(policyId, user, 1 ether + 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_SPONSOR_BUDGET());
        // But the pre-existing reservation still settles in full and
        // records no sponsor spend (bitmap snapshot had no sponsor bit).
        engine.consumeReservation(id, 2 ether);
        assertEq(engine.sponsorSpent(sponsor), 0, "settlement invisible to the new cap");
        (ok,) = engine.check(policyId, user, 1 ether);
        assertTrue(ok, "new cap still admits a full-cap op after the invisible settle");
    }

    // ---------- Quota: committed window counters survive rollover (pin) ----------

    /// @dev PIN (fail-closed): committed counters are NOT epoch-scoped.
    ///      A reservation made on day D still counts against day D+2's
    ///      daily cap after rollover, until released/expired/settled.
    ///      This can only deny, never admit.
    function test_r4_committedWindowSurvivesRollover_failClosedPin() public {
        vm.prank(sponsor);
        engine.setWindowCaps(policyId, user, 1 ether, 0, 0, 0, 0, 0);
        bytes32 id = keccak256("r4-window");
        engine.reserve(id, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 3 days);

        vm.warp(block.timestamp + 2 days);
        engine.rolloverAll();
        (bool ok, bytes32 reason) = engine.check(policyId, user, 1);
        assertFalse(ok, "stale committed must still bind after rollover");
        assertEq(reason, engine.REASON_DAILY_WINDOW());

        engine.release(id);
        (ok,) = engine.check(policyId, user, 1 ether);
        assertTrue(ok, "release frees the new day's window");
    }

    // ---------- Quota: consume() cross-target auto-release mismatch (pin) ----------

    /// @dev PIN (fail-closed): consume() auto-releases committed at
    ///      the CONSUME call's target/selector, not the reservation's.
    ///      Settling with a different target leaves the original
    ///      target's committed stranded until the reservation itself
    ///      is released — denial only, never extra admission. There
    ///      is also no committedTarget/committedSelector getter, so
    ///      this is observable only through checkScoped (noted in the
    ///      Round-4 report as an observability gap).
    function test_r4_consumeCrossTarget_strandsOriginalCommitted_pin() public {
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        engine.setTargetCap(policyId, address(target), 1 ether);
        engine.setTargetCap(policyId, address(target2), 1 ether);
        vm.stopPrank();

        bytes32 id = keccak256("r4-xtarget");
        engine.reserve(id, policyId, user, 1 ether, address(target), MockTarget.foo.selector, block.timestamp + 600);
        // Settlement feed reports the spend under target2 instead.
        engine.consume(policyId, user, 1 ether, address(target2), MockTarget.foo.selector);
        assertEq(engine.committedSponsor(sponsor), 0, "sponsor pool auto-released");
        assertEq(engine.targetSpent(policyId, address(target2)), 1 ether);

        (bool ok, bytes32 reason) = engine.checkScoped(policyId, user, 1, address(target), MockTarget.foo.selector);
        assertFalse(ok, "original target committed stranded");
        assertEq(reason, engine.REASON_TARGET_CAP());

        engine.release(id);
        (ok,) = engine.checkScoped(policyId, user, 1 ether, address(target), MockTarget.foo.selector);
        assertTrue(ok, "reservation release unstrands the target pool");
    }

    // ---------- Quota: expired-unswept concurrency + exact expiry boundary ----------

    function test_r4_expiredUnswept_blocksConcurrency_untilPermissionlessSweep() public {
        vm.prank(sponsor);
        engine.setMaxConcurrent(policyId, 1);
        bytes32 id = keccak256("r4-conc");
        uint256 expiry = block.timestamp + 600;
        engine.reserve(id, policyId, user, 1 ether, address(0), bytes4(0), expiry);

        vm.warp(expiry); // exactly at expiry: still active, sweep reverts
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.ReservationNotActive.selector, id));
        engine.releaseExpired(id);
        (bool ok, bytes32 reason) = engine.check(policyId, user, 1);
        assertFalse(ok);
        assertEq(reason, engine.REASON_CONCURRENT_RESERVATIONS());

        vm.warp(expiry + 1); // expired but unswept: still blocks check
        (ok, reason) = engine.check(policyId, user, 1);
        assertFalse(ok, "expired-unswept must fail closed");
        assertEq(reason, engine.REASON_CONCURRENT_RESERVATIONS());

        vm.prank(attacker); // anyone may sweep
        engine.releaseExpired(id);
        (ok,) = engine.check(policyId, user, 1);
        assertTrue(ok);
    }

    // ---------- Quota: unregistered asymmetry (pin) ----------

    /// @dev PIN: check() on an unregistered policy is fail-OPEN by
    ///      design (engine governs only opted-in policies), while
    ///      reserve() on the same policy reverts. Integrators must
    ///      register before relying on check().
    function test_r4_unregistered_checkFailOpen_reserveReverts_pin() public {
        bytes32 unknown = keccak256("r4-unknown-policy");
        (bool ok, bytes32 reason) = engine.check(unknown, user, type(uint256).max);
        assertTrue(ok);
        assertEq(reason, engine.REASON_OK());
        vm.expectRevert(abi.encodeWithSelector(QuotaEngine.PolicyNotRegistered.selector, unknown));
        engine.reserve(keccak256("r4-x"), unknown, user, 1, address(0), bytes4(0), block.timestamp + 60);
    }

    // ---------- Quota: cross-counter consistency over a fuzzed sequence ----------

    /// @dev With every level configured for one (policy, user), all
    ///      committed pools must move in lockstep through any
    ///      reserve/release/expire/settle/consume sequence, never
    ///      exceed the cap, and live count must match the ghost.
    function testFuzz_r4_committedPoolsLockstep(uint256 seed) public {
        engine.setAppBudget(appId, 20 ether); // admin-only (test contract)
        vm.startPrank(sponsor);
        engine.setSponsorBudget(sponsor, 20 ether);
        engine.setPolicyCaps(policyId, 20 ether, 0);
        engine.setUserCap(policyId, user, 20 ether);
        engine.setWindowCaps(policyId, user, 20 ether, 20 ether, 20 ether, 20 ether, 20 ether, 20 ether);
        engine.setTargetCap(policyId, address(target), 20 ether);
        engine.setSelectorCap(policyId, MockTarget.foo.selector, 20 ether);
        vm.stopPrank();

        bytes32[] memory ids = new bytes32[](24);
        uint256[] memory amounts = new uint256[](24);
        uint256 live;
        uint256 ghostCommitted;
        uint256 rng = seed == 0 ? 1 : seed;

        for (uint256 step = 0; step < 24; step++) {
            rng = uint256(keccak256(abi.encode(rng, step)));
            uint256 op = rng % 4;
            if (op == 0 || live == 0) {
                uint256 amount = bound(rng >> 8, 1, 2 ether);
                bytes32 id = keccak256(abi.encode("r4-seq", step, seed));
                try engine.reserve(
                    id, policyId, user, amount, address(target), MockTarget.foo.selector, block.timestamp + 3600
                ) {
                    ids[live] = id;
                    amounts[live] = amount;
                    live++;
                    ghostCommitted += amount;
                } catch {}
            } else {
                uint256 i = (rng >> 8) % live;
                bytes32 id = ids[i];
                uint256 amount = amounts[i];
                ids[i] = ids[live - 1];
                amounts[i] = amounts[live - 1];
                live--;
                if (op == 1) {
                    engine.release(id);
                    // Saturating (QE-1): a prior consume() auto-release
                    // may already have drawn the aggregate pool below
                    // this reservation's amount.
                    ghostCommitted = ghostCommitted > amount ? ghostCommitted - amount : 0;
                } else if (op == 2) {
                    engine.consumeReservation(id, amount / 2);
                    ghostCommitted = ghostCommitted > amount ? ghostCommitted - amount : 0;
                } else {
                    // Aggregate consume() auto-releases min(committed, x)
                    // from every pool, then the reservation's own release
                    // saturates. Model both steps exactly.
                    uint256 x = bound(rng >> 16, 0, 2 ether);
                    engine.consume(policyId, user, x, address(target), MockTarget.foo.selector);
                    ghostCommitted = ghostCommitted > x ? ghostCommitted - x : 0;
                    engine.release(id);
                    ghostCommitted = ghostCommitted > amount ? ghostCommitted - amount : 0;
                }
            }
            assertEq(engine.committedSponsor(sponsor), ghostCommitted, "sponsor pool");
            assertEq(engine.committedApp(appId), ghostCommitted, "app pool");
            assertEq(engine.committedPolicy(policyId), ghostCommitted, "policy pool");
            assertEq(engine.committedUser(policyId, user), ghostCommitted, "user pool");
            assertEq(engine.committedUserWindow(policyId, user, 0), ghostCommitted, "daily pool");
            assertEq(engine.committedUserWindow(policyId, user, 1), ghostCommitted, "weekly pool");
            assertEq(engine.committedUserWindow(policyId, user, 2), ghostCommitted, "monthly pool");
            assertEq(engine.committedSponsorWindow(sponsor, 0), ghostCommitted, "sponsor daily pool");
            assertEq(engine.liveReservations(policyId, user), live, "live count");
            assertLe(ghostCommitted, 20 ether, "committed over cap");
        }
    }

    // ---------- Reservation ledger: releaseAll atomicity ----------

    function test_r4_releaseAll_duplicateHash_atomicRevert() public {
        bytes32 h = keccak256("r4-dup");
        reservation.reserve(h, policyId, user, 0.1 ether, bytes32(0), block.timestamp + 600);
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = h;
        hashes[1] = h;
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InvalidReservationStatus.selector,
                h,
                SponsorshipReservation.ReservationStatus.Released
            )
        );
        reservation.releaseAll(hashes);
        // Atomic: the first release rolled back with the second.
        assertEq(reservation.reservedFor(policyId, user), 0.1 ether);
        assertEq(reservation.liveReservationCount(policyId, user), 1);
        assertTrue(reservation.isActive(h));
    }

    function test_r4_releaseAll_foreignHash_atomicRevert() public {
        bytes32 mine = keccak256("r4-mine");
        bytes32 foreign = keccak256("r4-foreign");
        reservation.reserve(mine, policyId, user, 0.1 ether, bytes32(0), block.timestamp + 600);
        reservation.reserve(foreign, policyId, user2, 0.1 ether, bytes32(0), block.timestamp + 600);
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = mine;
        hashes[1] = foreign;
        vm.prank(user); // user may release own, not user2's
        vm.expectRevert(abi.encodeWithSelector(SponsorshipReservation.CallerNotReserver.selector, user));
        reservation.releaseAll(hashes);
        assertEq(reservation.reservedFor(policyId, user), 0.1 ether, "own release rolled back");
        assertEq(reservation.reservedFor(policyId, user2), 0.1 ether);
    }

    /// @dev PIN (audit-read inconsistency, low): markFailed frees the
    ///      aggregate exactly like release but leaves releasedAmount
    ///      at 0, while release records the full amount. Indexers
    ///      must key off status, not releasedAmount alone.
    function test_r4_markFailed_releasedAmountZero_unlikeRelease_pin() public {
        bytes32 h1 = keccak256("r4-fail");
        bytes32 h2 = keccak256("r4-rel");
        reservation.reserve(h1, policyId, user, 0.1 ether, bytes32(0), block.timestamp + 600);
        reservation.reserve(h2, policyId, user, 0.1 ether, bytes32(0), block.timestamp + 600);
        reservation.markFailed(h1, "dropped");
        reservation.release(h2);
        assertEq(reservation.getReservation(h1).releasedAmount, 0);
        assertEq(reservation.getReservation(h2).releasedAmount, 0.1 ether);
        assertEq(reservation.reservedFor(policyId, user), 0);
        assertEq(reservation.liveReservationCount(policyId, user), 0);
    }

    // Ghost state for the aggregate-consistency fuzz (state vars, not
    // locals: the loop body otherwise hits stack-too-deep).
    uint256[2] internal _ghostFor;
    uint256[2] internal _ghostLive;
    bytes32[] internal _hashes;
    uint256[] internal _amounts;
    uint256[] internal _owners;

    function _r4ReserveStep(uint256 rng, uint256 step, uint256 seed) internal {
        uint256 u = (rng >> 8) % 2;
        uint256 amount = bound(rng >> 16, 1, 0.5 ether);
        bytes32 h = keccak256(abi.encode("r4-res", step, seed));
        address who = u == 0 ? user : user2;
        try reservation.reserve(h, policyId, who, amount, bytes32(0), block.timestamp + 600) {
            _hashes.push(h);
            _amounts.push(amount);
            _owners.push(u);
            _ghostFor[u] += amount;
            _ghostLive[u]++;
        } catch {}
    }

    function _r4TransitionStep(uint256 rng, uint256 op) internal {
        uint256 i = (rng >> 8) % _hashes.length;
        bytes32 h = _hashes[i];
        uint256 amount = _amounts[i];
        uint256 u = _owners[i];
        uint256 last = _hashes.length - 1;
        _hashes[i] = _hashes[last];
        _amounts[i] = _amounts[last];
        _owners[i] = _owners[last];
        _hashes.pop();
        _amounts.pop();
        _owners.pop();
        _ghostFor[u] -= amount;
        _ghostLive[u]--;
        if (op == 1) {
            reservation.release(h);
        } else if (op == 2) {
            reservation.markFailed(h, "r4");
        } else {
            // Settle above the reservation (shortfall path):
            // aggregate still frees exactly `amount`.
            vm.prank(address(paymaster));
            reservation.settle(h, amount + 0.01 ether);
            SponsorshipReservation.Reservation memory r = reservation.getReservation(h);
            assertEq(r.shortfall, 0.01 ether);
            assertEq(r.releasedAmount, 0);
        }
    }

    /// @dev Fuzzed multi-user aggregate consistency: reservedByPolicy
    ///      always equals the sum over users, live counts match the
    ///      ghost, and terminal transitions free exactly the reserved
    ///      amount (settle shortfall included).
    function testFuzz_r4_reservationAggregateConsistency(uint256 seed) public {
        uint256 rng = seed == 0 ? 7 : seed;
        for (uint256 step = 0; step < 16; step++) {
            rng = uint256(keccak256(abi.encode(rng, step, "res")));
            uint256 op = rng % 4;
            if (op == 0 || _hashes.length == 0) _r4ReserveStep(rng, step, seed);
            else _r4TransitionStep(rng, op);
            assertEq(reservation.reservedFor(policyId, user), _ghostFor[0], "user aggregate");
            assertEq(reservation.reservedFor(policyId, user2), _ghostFor[1], "user2 aggregate");
            assertEq(reservation.reservedByPolicy(policyId), _ghostFor[0] + _ghostFor[1], "policy aggregate");
            assertEq(reservation.liveReservationCount(policyId, user), _ghostLive[0], "user live");
            assertEq(reservation.liveReservationCount(policyId, user2), _ghostLive[1], "user2 live");
        }
    }
}

contract Round4ScopedAuthTest is GasPassHarness {
    ScopedAuthorization internal auth;
    bytes32 internal policyId;
    address internal grantSponsor;
    uint256 internal grantSponsorPk;

    function setUp() public {
        deploySystem();
        (grantSponsor, grantSponsorPk) = makeAddrAndKey("r4GrantSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
    }

    function _grant(bytes32 pid, address paymaster_, uint256 nonce, uint256 expiry, uint256 maxCost)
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
            maxCost: maxCost,
            nonce: nonce,
            expiry: expiry,
            entryPoint: address(entryPoint),
            paymaster: paymaster_
        });
    }

    function _sign(ScopedAuthorization.ScopedSponsorship memory g) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        return abi.encodePacked(r, s, v);
    }

    /// @dev A failed registration must not burn the nonce — including
    ///      failures AFTER the nonce is marked used internally
    ///      (scope / maxCost checks), because the revert rolls the
    ///      mark back. The sponsor can fix the grant and reuse the
    ///      same nonce; an attacker cannot grief-burn nonces by
    ///      relaying a grant that will fail a late check.
    function test_r4_failedRegistration_doesNotBurnNonce() public {
        uint256 expiry = block.timestamp + 1 days;
        // Late failure: maxCost above policy cap (1 ether).
        ScopedAuthorization.ScopedSponsorship memory bad = _grant(policyId, address(paymaster), 42, expiry, 2 ether);
        bytes memory badSig = _sign(bad);
        vm.expectRevert(abi.encodeWithSelector(ScopedAuthorization.MaxCostExceedsPolicy.selector, 2 ether, 1 ether));
        auth.registerAuthorization(bad, badSig);
        assertFalse(auth.usedNonces(grantSponsor, 42), "nonce burned by failed registration");

        // Corrected grant, same nonce: registers.
        ScopedAuthorization.ScopedSponsorship memory good = _grant(policyId, address(paymaster), 42, expiry, 0.5 ether);
        auth.registerAuthorization(good, _sign(good));
        assertTrue(auth.usedNonces(grantSponsor, 42));
        (bool granted,) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted);
    }

    /// @dev Nonces are sponsor-global, not per-policy: a validly
    ///      signed grant for policy B reusing a nonce consumed under
    ///      policy A reverts, even though every other field is valid.
    function test_r4_nonceReplayAcrossPolicies_reverts() public {
        uint256 expiry = block.timestamp + 1 days;
        ScopedAuthorization.ScopedSponsorship memory g1 = _grant(policyId, address(paymaster), 7, expiry, 0.5 ether);
        auth.registerAuthorization(g1, _sign(g1));

        // Second policy, same sponsor, different paymaster (1:1 binding).
        address otherPaymaster = makeAddr("r4OtherPaymaster");
        SponsorshipPolicy memory pol2 = defaultPolicy();
        pol2.sponsor = grantSponsor;
        pol2.paymaster = otherPaymaster;
        bytes32 policy2 = registry.createPolicy(pol2);
        registry.activatePolicy(policy2);

        ScopedAuthorization.ScopedSponsorship memory g2 = _grant(policy2, otherPaymaster, 7, expiry, 0.5 ether);
        bytes memory sig2 = _sign(g2);
        vm.expectRevert(abi.encodeWithSelector(ScopedAuthorization.NonceAlreadyUsed.selector, grantSponsor, 7));
        auth.registerAuthorization(g2, sig2);

        // Fresh nonce for policy B registers fine.
        ScopedAuthorization.ScopedSponsorship memory g3 = _grant(policy2, otherPaymaster, 8, expiry, 0.5 ether);
        auth.registerAuthorization(g3, _sign(g3));
        (bool granted,) = auth.isAuthorizedScoped(policy2, user);
        assertTrue(granted);
    }

    function test_r4_expiryBoundary_nowReverts_nowPlusOneRegisters() public {
        ScopedAuthorization.ScopedSponsorship memory atNow =
            _grant(policyId, address(paymaster), 1, block.timestamp, 0.5 ether);
        bytes memory atNowSig = _sign(atNow);
        vm.expectRevert(abi.encodeWithSelector(ScopedAuthorization.ExpiredGrant.selector, block.timestamp));
        auth.registerAuthorization(atNow, atNowSig);

        ScopedAuthorization.ScopedSponsorship memory plusOne =
            _grant(policyId, address(paymaster), 1, block.timestamp + 1, 0.5 ether);
        auth.registerAuthorization(plusOne, _sign(plusOne));
        (bool granted, uint256 expiry) = auth.isAuthorizedScoped(policyId, user);
        assertTrue(granted);
        assertEq(expiry, block.timestamp + 1);
    }

    /// @dev Fuzz the per-call scope gate directly: granted iff the
    ///      call list is non-empty and EVERY entry matches the signed
    ///      (target, selector). One mutated entry anywhere denies.
    function testFuzz_r4_forCalls_allOrNothing(uint8 lenRaw, uint8 mutateRaw, bool mutateTarget) public {
        uint256 expiry = block.timestamp + 1 days;
        ScopedAuthorization.ScopedSponsorship memory g = _grant(policyId, address(paymaster), 3, expiry, 0);
        auth.registerAuthorization(g, _sign(g));

        uint256 len = bound(uint256(lenRaw), 0, 6);
        address[] memory targets = new address[](len);
        bytes4[] memory selectors = new bytes4[](len);
        for (uint256 i = 0; i < len; i++) {
            targets[i] = address(target);
            selectors[i] = MockTarget.foo.selector;
        }
        bool mutated = len > 0 && mutateRaw % 2 == 0;
        if (mutated) {
            uint256 i = mutateRaw % len;
            if (mutateTarget) targets[i] = address(target2);
            else selectors[i] = MockTarget.bar.selector;
        }
        (bool granted, uint256 exp) = auth.isAuthorizedScopedForCalls(policyId, user, targets, selectors);
        assertEq(granted, len > 0 && !mutated, "forCalls all-or-nothing");
        assertEq(exp, granted ? expiry : 0);
    }

    /// @dev PIN: preRevokeGrant on an already-revoked pair returns
    ///      silently for ANY caller (idempotent early return before
    ///      the auth check). No state changes and no event, so this
    ///      is benign, but it means "preRevoke succeeded" is not
    ///      evidence the caller was authorized.
    function test_r4_preRevoke_alreadyRevoked_strangerSilentNoop_pin() public {
        uint256 expiry = block.timestamp + 1 days;
        ScopedAuthorization.ScopedSponsorship memory g = _grant(policyId, address(paymaster), 5, expiry, 0);
        auth.registerAuthorization(g, _sign(g));
        vm.prank(grantSponsor);
        auth.revokeGrant(policyId, user);

        vm.prank(attacker);
        auth.preRevokeGrant(policyId, user); // must not revert
        (bool granted,) = auth.isAuthorizedScoped(policyId, user);
        assertFalse(granted, "still revoked");
    }
}

contract Round4WillPayNativeTest is Test {
    GasPassWillPayPolicy internal wp;
    GasPassNativeSponsor internal nat;

    address internal owner = makeAddr("r4w-owner");
    address internal operator = makeAddr("r4w-operator");
    address internal alice = makeAddr("r4w-alice");
    address internal target = makeAddr("r4w-target");
    address internal target2 = makeAddr("r4w-target2");
    address internal stranger = makeAddr("r4w-stranger");

    uint256 internal constant CHAIN_ID = 688689;
    bytes4 internal constant SEL = bytes4(0x12345678);
    bytes4 internal constant SEL2 = bytes4(0xabcdef01);

    function setUp() public {
        wp = new GasPassWillPayPolicy(owner, 10 ether, 0);
        nat = new GasPassNativeSponsor(owner, CHAIN_ID, 0);
        vm.startPrank(owner);
        wp.setOperator(operator, true);
        nat.setOperator(operator, true);
        wp.grantUserBudget(alice, 1 ether);
        nat.grantSenderBudget(alice, 1 ether);
        vm.stopPrank();
    }

    function _ctx(uint64 nonce, uint64 gasLimit, uint256 fee) internal view returns (ISponsor.PaymentContext memory) {
        return _ctxCalls(nonce, gasLimit, fee, 1);
    }

    function _ctxCalls(uint64 nonce, uint64 gasLimit, uint256 fee, uint256 nCalls)
        internal
        view
        returns (ISponsor.PaymentContext memory ctx)
    {
        ISponsor.Call[] memory calls = new ISponsor.Call[](nCalls);
        for (uint256 i = 0; i < nCalls; i++) {
            calls[i] = ISponsor.Call({to: target, value: 0, data: abi.encodeWithSelector(SEL, uint256(1))});
        }
        ctx = ISponsor.PaymentContext({
            chainId: CHAIN_ID,
            sender: alice,
            nonce: nonce,
            gasLimit: gasLimit,
            maxFeePerGas: fee,
            effectivePriorityFeePerGas: 0,
            calls: calls,
            payerData: ""
        });
    }

    // ---------- Decision precedence under stacked violations ----------

    /// @dev WillPay order: invalid(6) > frozen(1) > gas(8) >
    ///      allowlist(2) > selector cap(3) > per-tx cap(4) > budget(9).
    ///      Stack every violation and peel them off one at a time.
    function test_r4_wp_decisionPrecedenceStack() public {
        vm.startPrank(owner);
        wp.setTargetAllowlistEnabled(true); // target not allowed
        wp.setSelectorCap(SEL, 1); // reserve will exceed
        wp.setPerTxReserveCap(1);
        wp.setFrozen(true);
        vm.stopPrank();

        // Invalid beats frozen.
        assertEq(wp.checkPayment(alice, target, SEL, 0, 1 gwei).code, 6);
        // Frozen beats gas bound.
        assertEq(wp.checkPayment(alice, target, SEL, 300_001, 1 gwei).code, 1);
        vm.prank(owner);
        wp.setFrozen(false);
        // Gas bound beats allowlist.
        assertEq(wp.checkPayment(alice, target, SEL, 300_001, 1 gwei).code, 8);
        // Allowlist beats selector cap.
        assertEq(wp.checkPayment(alice, target, SEL, 100_000, 1 gwei).code, 2);
        vm.prank(owner);
        wp.setTargetAllowed(target, true);
        // Selector cap beats per-tx cap.
        IGasPassWillPayPolicy.Decision memory d = wp.checkPayment(alice, target, SEL, 100_000, 1 gwei);
        assertEq(d.code, 3);
        assertEq(d.shortfall, 100_000 * 1 gwei - 1);
        vm.prank(owner);
        wp.clearSelectorCap(SEL);
        // Per-tx cap beats budget.
        assertEq(wp.checkPayment(alice, target, SEL, 100_000, 1 gwei).code, 4);
        vm.prank(owner);
        wp.setPerTxReserveCap(0);
        // Budget is last: reserve above alice's 1 ether.
        assertEq(wp.checkPayment(alice, target, SEL, 300_000, 10_000 gwei).code, 9);
    }

    /// @dev Native order: invalid(6) > frozen(1) > gas(8) > replay(7)
    ///      > per-call allowlist(2)/selector(3) in CALL ORDER >
    ///      per-tx cap(4) > budget(9).
    function test_r4_nat_decisionPrecedenceStack() public {
        // Consume nonce 0 first so replay is in play.
        vm.prank(alice);
        assertTrue(nat.willPay(_ctx(0, 21_000, 1 gwei)));

        vm.startPrank(owner);
        nat.setMaxCalls(4);
        nat.setTargetAllowlistEnabled(true);
        nat.setSelectorCap(SEL, 1);
        nat.setPerTxReserveCap(1);
        nat.setFrozen(true);
        vm.stopPrank();

        (uint8 code,,) = nat.checkPayment(_ctx(0, 300_001, 1 gwei));
        assertEq(code, 1, "frozen beats gas+replay");
        vm.prank(owner);
        nat.setFrozen(false);
        (code,,) = nat.checkPayment(_ctx(0, 300_001, 1 gwei));
        assertEq(code, 8, "gas beats replay");
        (code,,) = nat.checkPayment(_ctx(0, 100_000, 1 gwei));
        assertEq(code, 7, "replay beats allowlist/selector/per-tx");

        // Per-call order: call0 selector violation + call1 allowlist
        // violation => 3; swapped => 2.
        vm.prank(owner);
        nat.setTargetAllowed(target, true); // target ok, target2 not
        ISponsor.PaymentContext memory ctx = _ctxCalls(1, 100_000, 1 gwei, 2);
        ctx.calls[1].to = target2;
        ctx.calls[1].data = abi.encodeWithSelector(SEL2, uint256(1));
        (code,,) = nat.checkPayment(ctx);
        assertEq(code, 3, "first violating call decides (selector)");
        ctx.calls[0].to = target2;
        ctx.calls[0].data = abi.encodeWithSelector(SEL2, uint256(1));
        ctx.calls[1].to = target;
        ctx.calls[1].data = abi.encodeWithSelector(SEL, uint256(1));
        (code,,) = nat.checkPayment(ctx);
        assertEq(code, 2, "first violating call decides (allowlist)");

        // Per-tx beats budget once scope is clean.
        vm.startPrank(owner);
        nat.setTargetAllowed(target2, true);
        nat.clearSelectorCap(SEL);
        vm.stopPrank();
        (code,,) = nat.checkPayment(_ctx(2, 100_000, 1 gwei));
        assertEq(code, 4, "per-tx beats budget");
    }

    // ---------- check/consume consistency (fuzz) ----------

    function testFuzz_r4_wp_checkConsumeConsistency(uint256 gasLimit, uint256 fee, uint256 cap) public {
        gasLimit = bound(gasLimit, 0, 400_000);
        fee = bound(fee, 0, 100 gwei);
        cap = bound(cap, 0, 0.05 ether);
        vm.prank(owner);
        wp.setPerTxReserveCap(cap);

        IGasPassWillPayPolicy.Decision memory d = wp.checkPayment(alice, target, SEL, gasLimit, fee);
        uint256 userBefore = wp.remainingBudget(alice);
        uint256 globalBefore = wp.globalRemainingBudget();
        uint256 nextIdBefore = wp.nextReservationId();

        vm.prank(operator);
        if (d.code == 0) {
            (uint256 id, uint256 reserve) = wp.consumeReserve(alice, target, SEL, gasLimit, fee);
            assertEq(id, nextIdBefore);
            assertEq(reserve, d.reserve);
            assertEq(wp.remainingBudget(alice), userBefore - reserve);
            assertEq(wp.globalRemainingBudget(), globalBefore - reserve);
        } else {
            vm.expectRevert(
                abi.encodeWithSelector(GasPassWillPayPolicy.PaymentNotApproved.selector, d.code, d.shortfall)
            );
            wp.consumeReserve(alice, target, SEL, gasLimit, fee);
            assertEq(wp.remainingBudget(alice), userBefore, "denied consume deducted");
            assertEq(wp.globalRemainingBudget(), globalBefore, "denied consume deducted global");
            assertEq(wp.nextReservationId(), nextIdBefore, "denied consume burned an id");
        }
    }

    function testFuzz_r4_nat_checkWillPayConsistency(uint256 gasLimit, uint256 fee) public {
        gasLimit = bound(gasLimit, 0, 400_000);
        fee = bound(fee, 0, 100 gwei);
        ISponsor.PaymentContext memory ctx = _ctx(9, uint64(gasLimit), fee);
        (uint8 code, uint256 reserve,) = nat.checkPayment(ctx);
        uint256 before = nat.remainingBudget(alice);

        vm.prank(alice);
        bool approved = nat.willPay(ctx);
        assertEq(approved, code == 0, "willPay disagrees with checkPayment");
        if (approved) {
            assertEq(nat.remainingBudget(alice), before - reserve);
        } else {
            assertEq(nat.remainingBudget(alice), before, "denied willPay deducted");
            (, bool consumed,,) = nat.consumption(alice, 9);
            assertFalse(consumed, "denied willPay burned the nonce");
        }
    }

    // ---------- Nonce / id survival across denials ----------

    function test_r4_nat_deniedWillPay_doesNotBurnNonce_topUpThenSucceeds() public {
        // Over budget: denied. Stranger attempt: denied. Neither burns
        // nonce 5; after a top-up the legitimate call succeeds.
        vm.prank(alice);
        assertFalse(nat.willPay(_ctx(5, 300_000, 10_000 gwei)));
        vm.prank(stranger);
        assertFalse(nat.willPay(_ctx(5, 21_000, 1 gwei)));
        assertEq(nat.remainingBudget(alice), 1 ether, "stranger attempt deducted");

        vm.prank(alice);
        assertTrue(nat.willPay(_ctx(5, 21_000, 1 gwei)), "nonce was burned by a denial");
    }

    // ---------- Role footguns / overflow pins ----------

    /// @dev PIN: owner is NOT implicitly an operator on either native
    ///      contract. Deployments must setOperator explicitly or
    ///      consume/settle revert even for the sponsor owner.
    function test_r4_ownerIsNotImplicitOperator_pin() public {
        vm.prank(owner);
        vm.expectRevert(GasPassWillPayPolicy.NotOperator.selector);
        wp.consumeReserve(alice, target, SEL, 21_000, 1 gwei);

        vm.prank(alice);
        assertTrue(nat.willPay(_ctx(0, 21_000, 1 gwei)));
        vm.prank(owner);
        vm.expectRevert(GasPassNativeSponsor.NotOperator.selector);
        nat.settle(alice, 0, true);
    }

    function test_r4_grantOverflow_revertsStateUnchanged() public {
        vm.startPrank(owner);
        wp.grantUserBudget(alice, type(uint256).max - 1 ether);
        assertEq(wp.remainingBudget(alice), type(uint256).max);
        vm.expectRevert(); // checked-add overflow
        wp.grantUserBudget(alice, 1);
        assertEq(wp.remainingBudget(alice), type(uint256).max);
        vm.expectRevert();
        wp.addGlobalBudget(type(uint256).max);
        nat.grantSenderBudget(alice, type(uint256).max - 1 ether);
        vm.expectRevert();
        nat.grantSenderBudget(alice, 1);
        assertEq(nat.remainingBudget(alice), type(uint256).max);
        vm.stopPrank();
        // Even a maxed budget cannot approve a saturating reserve
        // above the gas bound / caps path: gas bound still first.
        assertEq(wp.checkPayment(alice, target, SEL, 300_001, type(uint256).max).code, 8);
    }

    function test_r4_nat_valueSaturationAndPriorityFee() public {
        vm.startPrank(owner);
        nat.setMaxCalls(2);
        nat.setPerTxValueCap(type(uint256).max - 1);
        vm.stopPrank();
        ISponsor.PaymentContext memory ctx = _ctxCalls(0, 21_000, 1 gwei, 2);
        ctx.calls[0].value = type(uint256).max / 2 + 1;
        ctx.calls[1].value = type(uint256).max / 2 + 1; // sum overflows -> saturates to max
        (uint8 code,,) = nat.checkPayment(ctx);
        assertEq(code, 6, "saturating value sum must exceed max-1 cap");

        vm.prank(owner);
        nat.setPerTxValueCap(type(uint256).max);
        (code,,) = nat.checkPayment(ctx);
        assertEq(code, 0, "cap == max admits the saturated sum");

        ctx = _ctx(1, 21_000, 2 gwei);
        ctx.effectivePriorityFeePerGas = 2 gwei + 1;
        (code,,) = nat.checkPayment(ctx);
        assertEq(code, 6, "priority fee above max fee is invalid");
        ctx.effectivePriorityFeePerGas = 2 gwei;
        (code,,) = nat.checkPayment(ctx);
        assertEq(code, 0, "priority fee == max fee is valid");
    }
}
