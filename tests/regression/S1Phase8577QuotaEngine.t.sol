// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness} from "../helpers/GasPassHarness.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title S1 Phase 8.5.77 — QuotaEngine cap-toggle accounting repro.
/// @dev Reproduces S1 finding QE-1: `_commit` / `_uncommit` gate on the
///      CURRENT cap value, so toggling a cap between `reserve()` and
///      `release()` / `consumeReservation()` desyncs the committed
///      counters. Direction A reverts (reservation can never be released);
///      direction B leaks headroom permanently (fail-closed).
///      These tests FAIL on the pre-fix engine and must PASS after the fix.
contract S1Phase8577QuotaEngineTest is GasPassHarness {
    QuotaEngine internal engine;
    bytes32 internal policyId;

    function setUp() public {
        deploySystem();
        policyId = createActivePolicy(user);
        engine = new QuotaEngine(address(registry));
        engine.setConsumer(address(registry), true);
        engine.setConsumer(address(this), true);
        engine.setReserver(address(this), true);
        vm.prank(sponsor);
        engine.registerPolicy(policyId, keccak256("app-A"));
    }

    /// @notice QE-1A: reserve with NO sponsor cap (Round 6: committed
    ///         at every level anyway — F-R4-1),
    ///         then set a sponsor cap, then release. Pre-fix: `_uncommit`
    ///         does `committedSponsor -= amount` on a zero counter and
    ///         reverts with an arithmetic panic, so the reservation is
    ///         stuck Active forever (liveReservations never decrements,
    ///         releaseExpired and consumeReservation revert the same way).
    function test_QE1A_releaseAfterCapSet_revertsPreFix() public {
        bytes32 rid = bytes32(uint256(0xA11CE));
        assertTrue(engine.reserve(rid, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        assertEq(engine.committedSponsor(sponsor), 1 ether, "Round 6: commits even with no cap configured");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        // Post-fix this release MUST succeed and leave counters at 0.
        engine.release(rid);
        assertEq(engine.committedSponsor(sponsor), 0, "release must not invent committed spend");
        assertEq(engine.liveReservations(policyId, user), 0, "live count must return to 0");
    }

    /// @notice QE-1A variant via consumeReservation (same _uncommit path).
    function test_QE1A_consumeReservationAfterCapSet_revertsPreFix() public {
        bytes32 rid = bytes32(uint256(0xB00B5));
        assertTrue(engine.reserve(rid, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        engine.consumeReservation(rid, 0.5 ether);
        assertEq(engine.committedSponsor(sponsor), 0, "consumeReservation must not invent committed spend");
        assertEq(engine.liveReservations(policyId, user), 0, "live count must return to 0");
    }

    /// @notice QE-1B (FIXED by the cap-bitmap snapshot): reserve WITH a
    ///         sponsor cap, then UNSET the cap, then release. Pre-fix the
    ///         committed counter could no longer be cleaned (the
    ///         _uncommit guard saw cap == 0 and skipped), leaking the
    ///         headroom permanently. Post-fix the reservation-time
    ///         bitmap drives the release, so the commitment is cleaned
    ///         and the check passes again.
    function test_QE1B_releaseAfterCapUnset_cleansCommitment() public {
        bytes32 rid = bytes32(uint256(0x1EAF));
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether);
        assertTrue(engine.reserve(rid, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        assertEq(engine.committedSponsor(sponsor), 1 ether, "cap set at reserve: committed");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 0);
        engine.release(rid);
        assertEq(engine.committedSponsor(sponsor), 0, "QE-1 fix: release cleans the snapshot commitment");
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 1 ether);
        (bool ok,) = engine.check(policyId, user, 0.1 ether);
        assertTrue(ok, "QE-1 fix: headroom restored after release");
    }

    /// @notice QE-1C (FIXED): aggregate `_autoRelease` interference —
    ///         NO cap toggle needed. Two live reservations commit 2
    ///         ether at the sponsor level; an unrelated settlement of
    ///         0.6 ether auto-releases the shared pool to 1.4 ether;
    ///         releasing both reservations must then succeed (saturating
    ///         subtraction) instead of panicking on the second release
    ///         (pre-fix: 0.4 - 1 ether underflow).
    function test_QE1C_autoReleaseInterference_releasesCleanly() public {
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, 10 ether);
        bytes32 ridA = bytes32(uint256(0xA11CE));
        bytes32 ridB = bytes32(uint256(0xB00B5));
        assertTrue(engine.reserve(ridA, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        assertTrue(engine.reserve(ridB, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        assertEq(engine.committedSponsor(sponsor), 2 ether, "two reservations commit 2 ether");
        engine.consume(policyId, user, 0.6 ether, address(0), bytes4(0));
        assertEq(engine.committedSponsor(sponsor), 1.4 ether, "settlement auto-releases the shared pool");
        assertEq(engine.sponsorSpent(sponsor), 0.6 ether, "settlement recorded as spent");
        engine.release(ridA);
        assertEq(engine.committedSponsor(sponsor), 0.4 ether, "first release draws the pool down");
        engine.release(ridB);
        assertEq(engine.committedSponsor(sponsor), 0, "second release saturates at zero, no panic");
        assertEq(engine.liveReservations(policyId, user), 0, "live count returns to 0");
    }

    /// @notice QE-14: `consumeReservation` with a settled amount above
    ///         the reserved worst case reverts (fail-closed) instead of
    ///         inflating spent past what was ever committed.
    function test_QE14_consumeReservationAboveReserved_reverts() public {
        bytes32 rid = bytes32(uint256(0xE14));
        assertTrue(engine.reserve(rid, policyId, user, 1 ether, address(0), bytes4(0), block.timestamp + 1 days));
        vm.expectRevert(
            abi.encodeWithSelector(QuotaEngine.SettledExceedsReserved.selector, 1.5 ether, 1 ether)
        );
        engine.consumeReservation(rid, 1.5 ether);
        // The reservation is still live after the reverted settle.
        assertEq(uint256(engine.reservation(rid).status), 1, "reservation stays Active");
    }

    /// @notice QE-5 (FIXED by `resyncPolicySponsor`): registry sponsor
    ///         handover leaves engine governance with the OLD sponsor
    ///         until an admin resyncs it; after the resync the NEW
    ///         sponsor can configure engine caps and the old sponsor
    ///         cannot.
    function test_QE5_sponsorHandover_resync() public {
        address newSponsor = address(0x5EED);
        // Pause (loosening requires PAUSED), swap the sponsor via an
        // admin updatePolicy, reactivate.
        vm.prank(sponsor);
        registry.pausePolicy(policyId);
        SponsorshipPolicy memory updated = registry.getPolicy(policyId);
        updated.sponsor = newSponsor;
        // The test contract deployed the registry, so it holds
        // DEFAULT_ADMIN_ROLE (the admin-only sponsor change).
        registry.updatePolicy(policyId, updated);
        assertEq(registry.getPolicy(policyId).sponsor, newSponsor, "registry handover done");
        // Pre-resync the engine still binds the old sponsor: the new
        // sponsor cannot configure engine caps.
        (address regSponsor,, bool registered) = engine.registration(policyId);
        assertTrue(registered);
        assertEq(regSponsor, sponsor, "pre-resync: engine still binds the original sponsor");
        vm.prank(newSponsor);
        vm.expectRevert();
        engine.setPolicyCaps(policyId, 5 ether, 0.5 ether);
        // Admin resync moves governance to the new sponsor.
        engine.resyncPolicySponsor(policyId);
        (regSponsor,,) = engine.registration(policyId);
        assertEq(regSponsor, newSponsor, "post-resync: engine binds the new sponsor");
        vm.prank(newSponsor);
        engine.setPolicyCaps(policyId, 5 ether, 0.5 ether);
        assertEq(engine.policyBudgetCap(policyId), 5 ether, "new sponsor can configure caps");
        vm.prank(sponsor);
        vm.expectRevert();
        engine.setPolicyCaps(policyId, 6 ether, 0.5 ether);
    }
}
