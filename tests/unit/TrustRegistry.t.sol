// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TrustRegistry} from "../../contracts/TrustRegistry.sol";

/// @notice Unit + fuzz tests for the Feature 3 TrustRegistry.
/// @dev Covers: admin-only config, denylist-beats-allowlist, fail-closed
///      unknown targets, each threshold trigger (velocity, quota
///      exhaustion, failure burst), evidence labelling, recorder-only
///      recording, and counter monotonicity. No existing test is touched.
contract TrustRegistryTest is Test {
    TrustRegistry internal trust;

    address internal admin = address(this);
    address internal recorder = address(0xBEEF);
    address internal stranger = address(0xDEAD);

    bytes32 internal constant POLICY = keccak256("feature3-policy");
    address internal constant TARGET_A = address(0xAAAA);
    address internal constant TARGET_B = address(0xBBBB);
    address internal constant TARGET_UNKNOWN = address(0xCCCC);

    uint256 internal constant ONE_PHR = 1 ether;

    function setUp() public {
        trust = new TrustRegistry();
        trust.grantRole(trust.TRUST_RECORDER_ROLE(), recorder);
        // Default rules for POLICY: 10 PHRS/hour velocity, 3 quota
        // exhaustions/day, 5 failures/hour, unknown targets NOT allowed.
        trust.setTrustRules(
            POLICY,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 10 * ONE_PHR,
                maxQuotaExhaustionsPerDay: 3,
                maxFailuresPerHour: 5,
                allowUnknownTargets: false,
                configured: false // setTrustRules forces true; input value ignored
            })
        );
        trust.setAllowlisted(POLICY, TARGET_A, true);
        trust.setAllowlisted(POLICY, TARGET_B, true);
    }

    // ---- helpers ----

    function _explain(address target, uint256 cost)
        internal
        view
        returns (TrustRegistry.TrustExplanation memory)
    {
        return trust.explainTrust(POLICY, target, cost);
    }

    function _recordSuccess(address target, uint256 amount, TrustRegistry.EvidenceStatus ev)
        internal
    {
        vm.prank(recorder);
        trust.recordOutcome(POLICY, target, address(0x1111), amount, true, ev);
    }

    function _recordFailure(address target, uint256 amount, TrustRegistry.EvidenceStatus ev)
        internal
    {
        vm.prank(recorder);
        trust.recordOutcome(POLICY, target, address(0x1111), amount, false, ev);
    }

    function _recordExhaustion(address target, TrustRegistry.EvidenceStatus ev) internal {
        vm.prank(recorder);
        trust.recordViolation(
            POLICY, target, address(0x1111), TrustRegistry.ViolationKind.QuotaExhaustion, ev
        );
    }

    // ---- admin-only configuration ----

    function test_adminOnly_setTrustRules() public {
        vm.prank(stranger);
        vm.expectRevert();
        trust.setTrustRules(
            POLICY,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 1,
                maxQuotaExhaustionsPerDay: 1,
                maxFailuresPerHour: 1,
                allowUnknownTargets: true,
                configured: true
            })
        );
    }

    function test_adminOnly_setAllowlisted() public {
        vm.prank(stranger);
        vm.expectRevert();
        trust.setAllowlisted(POLICY, TARGET_A, false);
    }

    function test_adminOnly_setDenylisted() public {
        vm.prank(stranger);
        vm.expectRevert();
        trust.setDenylisted(POLICY, TARGET_A, true);
    }

    function test_adminOnly_grantRecorder() public {
        bytes32 role = trust.TRUST_RECORDER_ROLE();
        vm.prank(stranger);
        vm.expectRevert();
        trust.grantRole(role, stranger);
    }

    function test_setTrustRules_marksConfigured() public {
        TrustRegistry.TrustRules memory rules = trust.getTrustRules(POLICY);
        assertTrue(rules.configured);
        assertEq(rules.maxSpendVelocityPerHour, 10 * ONE_PHR);
        assertEq(rules.maxQuotaExhaustionsPerDay, 3);
        assertEq(rules.maxFailuresPerHour, 5);
        assertFalse(rules.allowUnknownTargets);
    }

    function test_setAllowlisted_zeroTargetReverts() public {
        vm.expectRevert(TrustRegistry.ZeroTarget.selector);
        trust.setAllowlisted(POLICY, address(0), true);
    }

    function test_setDenylisted_zeroTargetReverts() public {
        vm.expectRevert(TrustRegistry.ZeroTarget.selector);
        trust.setDenylisted(POLICY, address(0), true);
    }

    // ---- denylist beats allowlist ----

    function test_denylistBeatsAllowlist() public {
        assertEq(
            uint256(_explain(TARGET_A, 0).decision), uint256(TrustRegistry.TrustDecision.Trusted)
        );
        trust.setDenylisted(POLICY, TARGET_A, true);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Denied));
        assertTrue(exp.allowlisted);
        assertTrue(exp.denylisted);
        // Lifting the denial restores Trusted (allowlist intact).
        trust.setDenylisted(POLICY, TARGET_A, false);
        assertEq(
            uint256(_explain(TARGET_A, 0).decision), uint256(TrustRegistry.TrustDecision.Trusted)
        );
    }

    function test_denylistBeatsAllowUnknown() public {
        trust.setTrustRules(
            POLICY,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 0,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: 0,
                allowUnknownTargets: true,
                configured: true
            })
        );
        trust.setDenylisted(POLICY, TARGET_UNKNOWN, true);
        assertEq(
            uint256(_explain(TARGET_UNKNOWN, 0).decision),
            uint256(TrustRegistry.TrustDecision.Denied)
        );
    }

    function test_denylistWinsEvenWithCleanHistory() public {
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        trust.setDenylisted(POLICY, TARGET_A, true);
        assertEq(
            uint256(_explain(TARGET_A, 0).decision), uint256(TrustRegistry.TrustDecision.Denied)
        );
    }

    // ---- fail-closed unknown targets ----

    function test_unknownTargetFailsClosed() public {
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_UNKNOWN, 0);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
        assertFalse(exp.allowlisted);
        assertFalse(exp.denylisted);
        assertEq(uint256(exp.evidenceStatus), uint256(TrustRegistry.EvidenceStatus.Unverified));
    }

    function test_unknownTargetAllowedOnlyByExplicitRule() public {
        trust.setTrustRules(
            POLICY,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 0,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: 0,
                allowUnknownTargets: true,
                configured: true
            })
        );
        assertEq(
            uint256(_explain(TARGET_UNKNOWN, 0).decision),
            uint256(TrustRegistry.TrustDecision.Trusted)
        );
    }

    function test_unconfiguredPolicyFailsClosedForUnknown() public {
        bytes32 fresh = keccak256("never-configured");
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(fresh, TARGET_A, 0);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
        assertFalse(exp.rulesConfigured);
    }

    function test_unconfiguredPolicyAllowlistedTargetIsTrusted() public {
        // No rules at all: thresholds disabled, unknown disallowed, but
        // an explicitly allowlisted target is trusted (evidence
        // UNVERIFIED — the decision says so rather than pretending).
        bytes32 fresh = keccak256("never-configured-2");
        trust.setAllowlisted(fresh, TARGET_A, true);
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(fresh, TARGET_A, 0);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
        assertEq(uint256(exp.evidenceStatus), uint256(TrustRegistry.EvidenceStatus.Unverified));
    }

    // ---- velocity trigger ----

    function test_velocity_belowCapIsTrusted() public {
        _recordSuccess(TARGET_A, 6 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 3 * ONE_PHR);
        assertFalse(exp.velocityTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
        assertEq(exp.spendThisHour, 6 * ONE_PHR);
    }

    function test_velocity_candidateOpPushingOverCapIsRefused() public {
        _recordSuccess(TARGET_A, 6 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        // 6 + 5 > 10: the candidate op itself would breach the cap.
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 5 * ONE_PHR);
        assertTrue(exp.velocityTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
    }

    function test_velocity_exactlyAtCapIsTrusted() public {
        _recordSuccess(TARGET_A, 6 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        // 6 + 4 == 10: at the cap, not over it.
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 4 * ONE_PHR);
        assertFalse(exp.velocityTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
    }

    function test_velocity_failedOutcomesCountAsSpend() public {
        // Reverted ops still cost gas (Invariant VIII) — they count.
        _recordFailure(TARGET_A, 9 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 2 * ONE_PHR);
        assertTrue(exp.velocityTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
    }

    function test_velocity_disabledWhenThresholdZero() public {
        trust.setTrustRules(
            POLICY,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 0,
                maxQuotaExhaustionsPerDay: 3,
                maxFailuresPerHour: 5,
                allowUnknownTargets: false,
                configured: true
            })
        );
        _recordSuccess(TARGET_A, 1000 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        assertFalse(_explain(TARGET_A, 1000 * ONE_PHR).velocityTriggered);
        assertEq(
            uint256(_explain(TARGET_A, 0).decision), uint256(TrustRegistry.TrustDecision.Trusted)
        );
    }

    // ---- quota-exhaustion trigger ----

    function test_quotaExhaustion_belowCapIsTrusted() public {
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertFalse(exp.quotaExhaustionTriggered);
        assertEq(exp.quotaExhaustionsToday, 2);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
    }

    function test_quotaExhaustion_atCapTrips() public {
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertTrue(exp.quotaExhaustionTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
    }

    function test_quotaExhaustion_otherViolationKindsDoNotCount() public {
        vm.prank(recorder);
        trust.recordViolation(
            POLICY,
            TARGET_A,
            address(0x1111),
            TrustRegistry.ViolationKind.PolicyViolation,
            TrustRegistry.EvidenceStatus.Verified
        );
        vm.prank(recorder);
        trust.recordViolation(
            POLICY,
            TARGET_A,
            address(0x1111),
            TrustRegistry.ViolationKind.Other,
            TrustRegistry.EvidenceStatus.Verified
        );
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertEq(exp.quotaExhaustionsToday, 0);
        assertEq(exp.violationsRecorded, 2);
        assertFalse(exp.quotaExhaustionTriggered);
    }

    // ---- failure-burst trigger ----

    function test_failureBurst_belowCapIsTrusted() public {
        for (uint256 i = 0; i < 4; i++) {
            _recordFailure(TARGET_A, 0, TrustRegistry.EvidenceStatus.Verified);
        }
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertFalse(exp.failureBurstTriggered);
        assertEq(exp.failuresThisHour, 4);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
    }

    function test_failureBurst_atCapTrips() public {
        for (uint256 i = 0; i < 5; i++) {
            _recordFailure(TARGET_A, 0, TrustRegistry.EvidenceStatus.Verified);
        }
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertTrue(exp.failureBurstTriggered);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
    }

    function test_failureBurst_successesDoNotCount() public {
        for (uint256 i = 0; i < 10; i++) {
            _recordSuccess(TARGET_A, 0, TrustRegistry.EvidenceStatus.Verified);
        }
        assertEq(_explain(TARGET_A, 0).failuresThisHour, 0);
        assertFalse(_explain(TARGET_A, 0).failureBurstTriggered);
    }

    // ---- evidence labelling ----

    function test_evidence_unverifiedWhenNothingRecorded() public {
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertEq(uint256(exp.evidenceStatus), uint256(TrustRegistry.EvidenceStatus.Unverified));
        assertEq(exp.outcomesRecorded, 0);
        assertEq(exp.verifiedOutcomes, 0);
    }

    function test_evidence_verifiedOutcomeLabelledVerified() public {
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertEq(uint256(exp.evidenceStatus), uint256(TrustRegistry.EvidenceStatus.Verified));
        assertEq(exp.verifiedOutcomes, 1);
    }

    function test_evidence_incompleteOutcomeLabelledIncomplete() public {
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Incomplete);
        TrustRegistry.TrustExplanation memory exp = _explain(TARGET_A, 0);
        assertEq(uint256(exp.evidenceStatus), uint256(TrustRegistry.EvidenceStatus.Incomplete));
        assertEq(exp.verifiedOutcomes, 0);
        assertEq(exp.outcomesRecorded, 1);
    }

    function test_evidence_latestRecordWins() public {
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Incomplete);
        assertEq(
            uint256(_explain(TARGET_A, 0).evidenceStatus),
            uint256(TrustRegistry.EvidenceStatus.Incomplete)
        );
        assertEq(_explain(TARGET_A, 0).verifiedOutcomes, 1);
    }

    function test_evidence_violationUpdatesEvidenceToo() public {
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Incomplete);
        assertEq(
            uint256(_explain(TARGET_A, 0).evidenceStatus),
            uint256(TrustRegistry.EvidenceStatus.Incomplete)
        );
    }

    // ---- recorder access control ----

    function test_recordOutcome_strangerReverts() public {
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(TrustRegistry.NotTrustRecorder.selector, stranger)
        );
        trust.recordOutcome(
            POLICY, TARGET_A, stranger, 1, true, TrustRegistry.EvidenceStatus.Verified
        );
    }

    function test_recordViolation_strangerReverts() public {
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(TrustRegistry.NotTrustRecorder.selector, stranger)
        );
        trust.recordViolation(
            POLICY,
            TARGET_A,
            stranger,
            TrustRegistry.ViolationKind.Other,
            TrustRegistry.EvidenceStatus.Verified
        );
    }

    function test_recordOutcome_adminMayRecord() public {
        // Admin holds no recorder role but may record (emergency path).
        trust.recordOutcome(
            POLICY, TARGET_A, admin, 1, true, TrustRegistry.EvidenceStatus.Verified
        );
        assertEq(_explain(TARGET_A, 0).outcomesRecorded, 1);
    }

    function test_recordOutcome_zeroTargetReverts() public {
        vm.prank(recorder);
        vm.expectRevert(TrustRegistry.ZeroTarget.selector);
        trust.recordOutcome(
            POLICY, address(0), recorder, 1, true, TrustRegistry.EvidenceStatus.Verified
        );
    }

    function test_recorderRoleCanBeRevoked() public {
        trust.revokeRole(trust.TRUST_RECORDER_ROLE(), recorder);
        vm.prank(recorder);
        vm.expectRevert(
            abi.encodeWithSelector(TrustRegistry.NotTrustRecorder.selector, recorder)
        );
        trust.recordOutcome(
            POLICY, TARGET_A, recorder, 1, true, TrustRegistry.EvidenceStatus.Verified
        );
    }

    // ---- counters & enumeration ----

    function test_countersAreMonotonic() public {
        _recordSuccess(TARGET_A, 1 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        _recordFailure(TARGET_A, 2 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TargetStats memory s = trust.getTargetStats(POLICY, TARGET_A);
        assertEq(s.outcomesRecorded, 2);
        assertEq(s.successCount, 1);
        assertEq(s.verifiedOutcomes, 2);
        assertEq(s.violationsRecorded, 1);
        assertTrue(s.hasEvidence);
    }

    function test_getTargets_listsFirstSeenOrder() public {
        _recordSuccess(TARGET_B, 0, TrustRegistry.EvidenceStatus.Verified);
        address[] memory targets = trust.getTargets(POLICY);
        // TARGET_A and TARGET_B were allowlisted in setUp (A first).
        assertEq(targets.length, 2);
        assertEq(targets[0], TARGET_A);
        assertEq(targets[1], TARGET_B);
    }

    function test_hourBucketResetsAtBoundary() public {
        _recordSuccess(TARGET_A, 9 * ONE_PHR, TrustRegistry.EvidenceStatus.Verified);
        assertTrue(_explain(TARGET_A, 2 * ONE_PHR).velocityTriggered);
        vm.warp(block.timestamp + 3600);
        assertFalse(_explain(TARGET_A, 2 * ONE_PHR).velocityTriggered);
        assertEq(_explain(TARGET_A, 0).spendThisHour, 0);
    }

    function test_dayBucketResetsAtBoundary() public {
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        _recordExhaustion(TARGET_A, TrustRegistry.EvidenceStatus.Verified);
        assertTrue(_explain(TARGET_A, 0).quotaExhaustionTriggered);
        vm.warp(block.timestamp + 1 days);
        assertFalse(_explain(TARGET_A, 0).quotaExhaustionTriggered);
        assertEq(_explain(TARGET_A, 0).quotaExhaustionsToday, 0);
    }

    function test_events_recordOutcomeEmits() public {
        vm.prank(recorder);
        vm.expectEmit(true, true, true, true);
        emit TrustRegistry.OutcomeRecorded(
            POLICY, TARGET_A, address(0x1111), 1 * ONE_PHR, true, TrustRegistry.EvidenceStatus.Verified
        );
        trust.recordOutcome(
            POLICY, TARGET_A, address(0x1111), 1 * ONE_PHR, true, TrustRegistry.EvidenceStatus.Verified
        );
    }

    // ---- fuzz: decision follows the recorded facts ----

    /// @notice Fuzz: velocity trigger is exactly `spend + cost > cap`
    ///         (allowlisted, not denylisted, other triggers disabled).
    function testFuzz_velocityTriggerIsExact(uint256 spent, uint256 cost, uint256 cap) public {
        spent = bound(spent, 0, 100 * ONE_PHR);
        cost = bound(cost, 0, 100 * ONE_PHR);
        cap = bound(cap, 1, 100 * ONE_PHR);
        bytes32 p = keccak256("fuzz-velocity");
        trust.setTrustRules(
            p,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: cap,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: 0,
                allowUnknownTargets: false,
                configured: true
            })
        );
        trust.setAllowlisted(p, TARGET_A, true);
        vm.prank(recorder);
        trust.recordOutcome(p, TARGET_A, address(0x1111), spent, true, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(p, TARGET_A, cost);
        assertEq(exp.velocityTriggered, spent + cost > cap);
        assertEq(
            uint256(exp.decision),
            spent + cost > cap
                ? uint256(TrustRegistry.TrustDecision.NotTrusted)
                : uint256(TrustRegistry.TrustDecision.Trusted)
        );
    }

    /// @notice Fuzz: denylist always wins, whatever the allowlist,
    ///         history, or thresholds say.
    function testFuzz_denylistAlwaysWins(bool allowlisted, uint256 spent) public {
        spent = bound(spent, 0, 100 * ONE_PHR);
        bytes32 p = keccak256("fuzz-deny");
        trust.setAllowlisted(p, TARGET_A, allowlisted);
        trust.setDenylisted(p, TARGET_A, true);
        vm.prank(recorder);
        trust.recordOutcome(p, TARGET_A, address(0x1111), spent, true, TrustRegistry.EvidenceStatus.Verified);
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(p, TARGET_A, 0);
        assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Denied));
    }

    /// @notice Fuzz: an unknown target is never Trusted unless the
    ///         policy explicitly allows unknown targets.
    function testFuzz_unknownFailsClosedUnlessAllowed(bool allowUnknown) public {
        bytes32 p = keccak256("fuzz-unknown");
        trust.setTrustRules(
            p,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 0,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: 0,
                allowUnknownTargets: allowUnknown,
                configured: true
            })
        );
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(p, TARGET_UNKNOWN, 0);
        if (allowUnknown) {
            assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.Trusted));
        } else {
            assertEq(uint256(exp.decision), uint256(TrustRegistry.TrustDecision.NotTrusted));
        }
    }

    /// @notice Fuzz: failure-burst trigger is exactly `failures >= max`.
    function testFuzz_failureBurstTriggerIsExact(uint8 failures, uint8 maxFailures) public {
        maxFailures = uint8(bound(maxFailures, 1, 20));
        failures = uint8(bound(failures, 0, 20));
        bytes32 p = keccak256("fuzz-failures");
        trust.setTrustRules(
            p,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: 0,
                maxQuotaExhaustionsPerDay: 0,
                maxFailuresPerHour: maxFailures,
                allowUnknownTargets: false,
                configured: true
            })
        );
        trust.setAllowlisted(p, TARGET_A, true);
        for (uint256 i = 0; i < failures; i++) {
            vm.prank(recorder);
            trust.recordOutcome(
                p, TARGET_A, address(0x1111), 0, false, TrustRegistry.EvidenceStatus.Verified
            );
        }
        TrustRegistry.TrustExplanation memory exp = trust.explainTrust(p, TARGET_A, 0);
        assertEq(exp.failureBurstTriggered, failures >= maxFailures);
    }
}
