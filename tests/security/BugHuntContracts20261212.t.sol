// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {SponsorshipReservation} from "../../contracts/SponsorshipReservation.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {QuotaProofSim} from "../../scripts/QuotaProofSim.s.sol";

/// @title Bug hunt 2026-12-12 (Sergeant 1, contracts)
/// @notice Failing-first proofs:
///         B1 paused stream still counted by reservation + defender
///            (paymaster treats paused as inactive, R-23 D1 — the two
///            advisory readers missed it, so a reservation can lock
///            quota against a stream that can never validate, and
///            defender checkQuota admits what validation denies).
///         B2 scoped grant maxCost rejected when policy maxSpendPerTx
///            is 0 (= unlimited per SponsorshipPolicy), so the grant
///            cannot narrow an unlimited policy at all.
///         B3 QuotaProofSim (local-anvil-only, well-known anvil key)
///            had no chain guard, unlike every other local script
///            guarded in the A-Z audit.
contract BugHuntContracts20261212Test is GasPassHarness {
    bytes32 internal constant HASH_A = keccak256("bughunt-a");

    function setUp() public {
        deploySystem();
        deployReservation();
        vm.warp(1_700_000_000);
    }

    // ---- B1a: paused stream contributes 0 to reservation quota ----
    function test_B1_reserve_pausedStreamContributesZero() public {
        SponsorshipPolicy memory tight = defaultPolicy();
        tight.perUserCap = 0.0005 ether; // base remaining
        (, , bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStreamPolicy(tight, user);
        vm.warp(block.timestamp + 100); // accrue 0.1 ether
        stream.checkpointStream(streamId);
        assertEq(stream.accruedQuota(streamId), 0.1 ether);
        stream.pauseStream(streamId);
        assertTrue(stream.isStreamInactive(streamId));
        // 0.001 > base 0.0005: only the paused stream could cover it,
        // and validation treats that accrual as 0 (R-23 D1).
        vm.expectRevert(
            abi.encodeWithSelector(
                SponsorshipReservation.InsufficientQuotaForReservation.selector,
                0.001 ether,
                0.0005 ether
            )
        );
        reservation.reserve(HASH_A, idU, user, 0.001 ether, streamId, block.timestamp + 600);
        // Liveness: a base-covered reserve naming the paused stream
        // still succeeds (mandatory-reservation base-only flow).
        reservation.reserve(HASH_A, idU, user, 0.0005 ether, streamId, block.timestamp + 600);
        assertEq(reservation.reservedFor(idU, user), 0.0005 ether);
    }

    // ---- B1b: defender checkQuota must not count a paused stream ----
    function test_B1_defenderCheckQuota_ignoresPausedStream() public {
        (, SelfDefendingController unitDefender, bytes32 idU, bytes32 streamId) =
            createActivePolicyOnFreshUnitWithStream(user);
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        // base remaining = perUserCap 10 ether; stream adds 0.1.
        assertTrue(unitDefender.checkQuota(idU, user, 10.05 ether), "live stream counts");
        stream.pauseStream(streamId);
        assertFalse(
            unitDefender.checkQuota(idU, user, 10.05 ether),
            "paused stream must contribute 0 (paymaster R-23 D1)"
        );
    }

    // ---- B2: grant maxCost under unlimited (0) policy cap ----
    function test_B2_scopedGrant_maxCostUnderUnlimitedPolicy() public {
        (address grantSponsor, uint256 grantSponsorPk) = makeAddrAndKey("bughuntSponsor");
        SponsorshipPolicy memory pol = defaultPolicy();
        pol.sponsor = grantSponsor;
        pol.maxSpendPerTx = 0; // unlimited per SponsorshipPolicyLib
        bytes32 policyId = registry.createPolicy(pol);
        registry.activatePolicy(policyId);
        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
            user: user,
            policyId: policyId,
            target: address(target),
            selector: MockTarget.foo.selector,
            maxCost: 0.5 ether,
            nonce: 1,
            expiry: 0,
            entryPoint: address(entryPoint),
            paymaster: address(paymaster)
        });
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));
        (bool active, uint256 maxCost,) = auth.grantMaxCost(policyId, user);
        assertTrue(active);
        assertEq(maxCost, 0.5 ether);
    }

    // ---- B3: QuotaProofSim refuses non-anvil chains ----
    function test_B3_quotaProofSim_localOnly() public {
        QuotaProofSim sim = new QuotaProofSim();
        vm.chainId(688689);
        vm.expectRevert(abi.encodeWithSelector(QuotaProofSim.LocalOnlyScript.selector, 688689));
        sim.run();
    }

}
