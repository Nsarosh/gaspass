// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GasPassHarness, MockTarget} from "../helpers/GasPassHarness.sol";
import {GasPassPaymaster} from "../../contracts/GasPassPaymaster.sol";
import {QuotaEngine} from "../../contracts/QuotaEngine.sol";
import {ScopedAuthorization} from "../../contracts/ScopedAuthorization.sol";
import {SelfDefendingController} from "../../contracts/SelfDefendingController.sol";
import {TrustRegistry} from "../../contracts/TrustRegistry.sol";
import {SponsorshipPolicy} from "../../contracts/SponsorshipPolicy.sol";

/// @title S1 Phase 8.5.81 — FINAL A-Z regression tests.
/// @dev Each test pins a defect found in the 8.5.81 contracts+security
///      pass. The overflow tests FAIL (arithmetic panic 0x11) on the
///      pre-fix contracts: several "saturating add" sites used a
///      CHECKED add before the saturation test, so the saturation
///      branch was unreachable and the call panicked instead.
contract S1Phase8581FinalAZTest is GasPassHarness {
    function setUp() public {
        vm.warp(1_700_000_000);
        deploySystem();
    }

    /// @notice Defender `checkQuota`: base remaining near uint256.max
    ///         plus any stream quota panicked pre-fix instead of
    ///         reading as effectively-unlimited.
    function test_defenderCheckQuota_basePlusStreamOverflowSaturates() public {
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.perUserCap = type(uint256).max;
        (
            GasPassPaymaster pm,
            SelfDefendingController unitDefender,
            bytes32 policyId,
            bytes32 streamId
        ) = createActivePolicyOnFreshUnitWithStreamPolicy(policy, user);
        // Spend 1 wei of base quota: remaining = max - 1.
        vm.prank(address(pm));
        registry.recordSpend(policyId, user, 1);
        assertEq(registry.getRemainingQuota(policyId, user), type(uint256).max - 1);
        // Materialise stream quota (>= 2 wei) so base + stream overflows.
        vm.warp(block.timestamp + 100);
        stream.checkpointStream(streamId);
        assertGt(stream.accruedQuota(streamId), 1);
        assertTrue(unitDefender.checkQuota(policyId, user, 1 ether), "overflow must saturate, not panic");
    }

    /// @notice Defender `checkGlobalCaps`: spent + worstCaseCost
    ///         panicked pre-fix for a pathological worst case.
    function test_defenderCheckGlobalCaps_overflowReadsExceeded() public {
        bytes32 policyId = createActivePolicy(user);
        defender.setGlobalSpendCap(1 ether);
        vm.prank(address(paymaster));
        registry.recordSpend(policyId, user, 1);
        assertFalse(defender.checkGlobalCaps(type(uint256).max), "must read exceeded, not panic");
        assertTrue(defender.checkGlobalCaps(0.5 ether));
    }

    /// @notice TrustRegistry velocity: spend + worstCaseCost panicked
    ///         pre-fix instead of reporting a velocity breach.
    function test_trustVelocity_overflowReportsBreach() public {
        TrustRegistry trust = new TrustRegistry();
        bytes32 policyId = keccak256("policy");
        trust.setTrustRules(
            policyId,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 1 ether,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: 0,
                allowUnknownTargets: false,
                configured: false
            })
        );
        trust.setAllowlisted(policyId, address(target), true);
        trust.recordOutcome(
            policyId, address(target), user, 1, true, TrustRegistry.EvidenceStatus.Verified
        );
        TrustRegistry.TrustExplanation memory exp =
            trust.explainTrust(policyId, address(target), type(uint256).max);
        assertTrue(exp.velocityTriggered, "overflow must read as breach, not panic");
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
    }

    /// @notice QuotaEngine `consume` is bookkeeping and must never
    ///         revert: repeated pathological amounts saturate the
    ///         spent counters instead of panicking.
    function test_quotaEngineConsume_saturatesNeverReverts() public {
        bytes32 policyId = createActivePolicy(user);
        QuotaEngine engine = new QuotaEngine(address(registry));
        engine.setConsumer(address(this), true);
        vm.prank(sponsor);
        engine.registerPolicy(policyId, bytes32(0));
        vm.prank(sponsor);
        engine.setSponsorBudget(sponsor, type(uint256).max);
        engine.consume(policyId, user, type(uint256).max, address(0), bytes4(0));
        engine.consume(policyId, user, type(uint256).max, address(0), bytes4(0));
        assertEq(engine.sponsorSpent(sponsor), type(uint256).max, "spent saturates");
    }

    /// @notice Defender `setQuotaEngine` rejects a codeless address
    ///         (mirrors the registry setter); zero still unwires.
    function test_defenderSetQuotaEngine_revertsCodeless() public {
        createActivePolicy(user);
        vm.expectRevert(
            abi.encodeWithSelector(SelfDefendingController.QuotaEngineNotContract.selector, attacker)
        );
        defender.setQuotaEngine(attacker);
        defender.setQuotaEngine(address(0)); // unwire still allowed
    }

    /// @notice Entitlement check honours a scoped-grant-only user
    ///         (pre-fix `_entitlementStatus` required a REGISTRY grant,
    ///         so scoped grants were unusable with entitlement
    ///         policies even though `getAuthorization` admitted them).
    function test_entitlement_scopedGrantOnlyUserPasses() public {
        (address grantSponsor, uint256 grantSponsorPk) = makeAddrAndKey("grantSponsor8581");
        SponsorshipPolicy memory policy = defaultPolicy();
        policy.sponsor = grantSponsor;
        policy.entitlementTokenId = 7;
        bytes32 policyId = registry.createPolicy(policy);
        registry.activatePolicy(policyId);
        paymaster.setPolicyAllowed(policyId, true);
        // NOTE: no registry.authorizeUser for `user`.
        nft.mintEntitlement(user, 7, 1);

        ScopedAuthorization auth = new ScopedAuthorization(address(registry), address(entryPoint));
        registry.setScopedAuthorization(address(auth));
        ScopedAuthorization.ScopedSponsorship memory g = ScopedAuthorization.ScopedSponsorship({
            sponsor: grantSponsor,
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
        bytes32 digest =
            keccak256(abi.encodePacked("\x19\x01", auth.domainSeparator(), auth.structHash(g)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(grantSponsorPk, digest);
        auth.registerAuthorization(g, abi.encodePacked(r, s, v));

        assertTrue(registry.isAuthorized(policyId, user), "scoped grant authorizes");
        (bool valid,) = registry.checkEntitlementWithExpiry(policyId, user);
        assertTrue(valid, "entitlement must honour the scoped grant");
        // A user with neither grant nor token still fails closed.
        (bool valid2,) = registry.checkEntitlementWithExpiry(policyId, user2);
        assertFalse(valid2);
    }

}
