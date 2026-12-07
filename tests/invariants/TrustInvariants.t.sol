// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {TrustRegistry} from "../../contracts/TrustRegistry.sol";

/// @notice Handler for the Feature 3 trust invariants: drives the
///         TrustRegistry with a bounded action set over 3 targets and
///         2 policies. All actions are written so a revert is never
///         expected — the handler only performs admin actions as the
///         admin and recording actions as the recorder.
contract TrustHandler is Test {
    TrustRegistry public trust;
    address public recorder = address(0xBEEF);

    bytes32 public constant POLICY_A = keccak256("inv-policy-a");
    bytes32 public constant POLICY_B = keccak256("inv-policy-b");

    address public constant T0 = address(0xAAAA);
    address public constant T1 = address(0xBBBB);
    address public constant T2 = address(0xCCCC);

    constructor() {
        trust = new TrustRegistry();
        trust.grantRole(trust.TRUST_RECORDER_ROLE(), recorder);
    }

    function _policy(uint256 seed) internal pure returns (bytes32) {
        return seed % 2 == 0 ? POLICY_A : POLICY_B;
    }

    function _target(uint256 seed) internal pure returns (address) {
        if (seed % 3 == 0) return T0;
        if (seed % 3 == 1) return T1;
        return T2;
    }

    function setRules(uint256 policySeed, uint256 capSeed, bool allowUnknown) external {
        bytes32 p = _policy(policySeed);
        // Caps in {0 (disabled), 1, 5, 100} PHRS-equivalents / counts.
        uint256 cap = capSeed % 4 == 0 ? 0 : capSeed % 4 == 1 ? 1 ether : capSeed % 4 == 2
            ? 5 ether
            : 100 ether;
        uint256 countCap = capSeed % 4 == 0 ? 0 : capSeed % 4 == 1 ? 1 : capSeed % 4 == 2 ? 3 : 10;
        trust.setTrustRules(
            p,
            TrustRegistry.TrustRules({
                maxSpendVelocityPerHour: cap,
                maxQuotaExhaustionsPerDay: countCap,
                maxFailuresPerHour: countCap,
                allowUnknownTargets: allowUnknown,
                configured: true
            })
        );
    }

    function allowlist(uint256 policySeed, uint256 targetSeed, bool allowed) external {
        trust.setAllowlisted(_policy(policySeed), _target(targetSeed), allowed);
    }

    function denylist(uint256 policySeed, uint256 targetSeed, bool denied) external {
        trust.setDenylisted(_policy(policySeed), _target(targetSeed), denied);
    }

    function recordOutcome(uint256 policySeed, uint256 targetSeed, uint256 amountSeed, bool ok)
        external
    {
        vm.prank(recorder);
        trust.recordOutcome(
            _policy(policySeed),
            _target(targetSeed),
            address(0x1111),
            (amountSeed % 11) * 1 ether, // 0–10 PHRS
            ok,
            TrustRegistry.EvidenceStatus.Verified
        );
    }

    function recordExhaustion(uint256 policySeed, uint256 targetSeed) external {
        vm.prank(recorder);
        trust.recordViolation(
            _policy(policySeed),
            _target(targetSeed),
            address(0x1111),
            TrustRegistry.ViolationKind.QuotaExhaustion,
            TrustRegistry.EvidenceStatus.Verified
        );
    }
}

/// @notice Invariant tests for the Feature 3 TrustRegistry.
/// @dev The decision must ALWAYS follow the recorded facts:
///      denylisted => Denied; unknown => never Trusted unless the
///      policy explicitly allows unknown targets; Trusted => no
///      trigger fired and the target is allowlisted (or unknown
///      targets are allowed); counters never decrease.
contract TrustInvariants is StdInvariant, Test {
    TrustHandler internal handler;
    TrustRegistry internal trust;

    bytes32 internal constant POLICY_A = keccak256("inv-policy-a");
    bytes32 internal constant POLICY_B = keccak256("inv-policy-b");
    address[3] internal TARGETS = [address(0xAAAA), address(0xBBBB), address(0xCCCC)];

    function setUp() public {
        handler = new TrustHandler();
        trust = handler.trust();
        targetContract(address(handler));
    }

    function _policies() internal pure returns (bytes32[2] memory) {
        return [POLICY_A, POLICY_B];
    }

    /// @notice A denylisted target is Denied for every cost, whatever
    ///         the allowlist, rules, or history say.
    function invariant_denylistedIsAlwaysDenied() public view {
        bytes32[2] memory policies = _policies();
        for (uint256 p = 0; p < 2; p++) {
            for (uint256 t = 0; t < 3; t++) {
                if (trust.isDenylisted(policies[p], TARGETS[t])) {
                    assertEq(
                        uint256(trust.explainTrust(policies[p], TARGETS[t], 0).decision),
                        uint256(TrustRegistry.TrustDecision.Denied)
                    );
                    assertEq(
                        uint256(trust.explainTrust(policies[p], TARGETS[t], 100 ether).decision),
                        uint256(TrustRegistry.TrustDecision.Denied)
                    );
                }
            }
        }
    }

    /// @notice An unknown target (not allowlisted) is never Trusted
    ///         unless the policy explicitly allows unknown targets.
    function invariant_unknownNeverTrustedUnlessExplicitlyAllowed() public view {
        bytes32[2] memory policies = _policies();
        for (uint256 p = 0; p < 2; p++) {
            TrustRegistry.TrustRules memory rules = trust.getTrustRules(policies[p]);
            for (uint256 t = 0; t < 3; t++) {
                if (!trust.isAllowlisted(policies[p], TARGETS[t])) {
                    TrustRegistry.TrustDecision d =
                        trust.explainTrust(policies[p], TARGETS[t], 0).decision;
                    if (rules.allowUnknownTargets) {
                        // Trusted or NotTrusted (thresholds), or Denied
                        // (denylisted — the denylist wins even when
                        // unknown targets are allowed).
                        assertTrue(
                            d == TrustRegistry.TrustDecision.Trusted
                                || d == TrustRegistry.TrustDecision.NotTrusted
                                || d == TrustRegistry.TrustDecision.Denied
                        );
                    } else {
                        assertTrue(
                            d == TrustRegistry.TrustDecision.NotTrusted
                                || d == TrustRegistry.TrustDecision.Denied
                        );
                    }
                }
            }
        }
    }

    /// @notice Trusted implies: not denylisted, (allowlisted OR unknown
    ///         targets allowed), and no threshold trigger fired.
    function invariant_trustedImpliesNoTriggerAndListed() public view {
        bytes32[2] memory policies = _policies();
        for (uint256 p = 0; p < 2; p++) {
            TrustRegistry.TrustRules memory rules = trust.getTrustRules(policies[p]);
            for (uint256 t = 0; t < 3; t++) {
                TrustRegistry.TrustExplanation memory exp =
                    trust.explainTrust(policies[p], TARGETS[t], 0);
                if (exp.decision == TrustRegistry.TrustDecision.Trusted) {
                    assertFalse(exp.denylisted);
                    assertTrue(exp.allowlisted || rules.allowUnknownTargets);
                    assertFalse(exp.velocityTriggered);
                    assertFalse(exp.quotaExhaustionTriggered);
                    assertFalse(exp.failureBurstTriggered);
                }
            }
        }
    }

    /// @notice Any fired trigger implies the decision is not Trusted
    ///         (unless the target is denylisted, which reports Denied).
    function invariant_triggeredImpliesNotTrusted() public view {
        bytes32[2] memory policies = _policies();
        for (uint256 p = 0; p < 2; p++) {
            for (uint256 t = 0; t < 3; t++) {
                TrustRegistry.TrustExplanation memory exp =
                    trust.explainTrust(policies[p], TARGETS[t], 0);
                if (
                    exp.velocityTriggered || exp.quotaExhaustionTriggered
                        || exp.failureBurstTriggered
                ) {
                    assertTrue(exp.decision != TrustRegistry.TrustDecision.Trusted);
                }
            }
        }
    }

    /// @notice Evidence is never labelled Verified for a target with
    ///         no verified record of any kind. (Both outcomes AND
    ///         violations carry evidence, so either can set the label —
    ///         the invariant is that a Verified label always traces to
    ///         at least one verified outcome or violation.)
    function invariant_verifiedEvidenceRequiresVerifiedOutcome() public view {
        bytes32[2] memory policies = _policies();
        for (uint256 p = 0; p < 2; p++) {
            for (uint256 t = 0; t < 3; t++) {
                TrustRegistry.TrustExplanation memory exp =
                    trust.explainTrust(policies[p], TARGETS[t], 0);
                if (exp.evidenceStatus == TrustRegistry.EvidenceStatus.Verified) {
                    assertTrue(exp.verifiedOutcomes > 0 || exp.violationsRecorded > 0);
                }
                if (exp.verifiedOutcomes == 0 && exp.outcomesRecorded == 0) {
                    // No outcomes at all: the only honest labels are
                    // Unverified (nothing recorded) — a violation with
                    // Verified evidence can also set it, so only assert
                    // the no-record case via the stats check below.
                    TrustRegistry.TargetStats memory s =
                        trust.getTargetStats(policies[p], TARGETS[t]);
                    if (s.violationsRecorded == 0) {
                        assertEq(
                            uint256(exp.evidenceStatus),
                            uint256(TrustRegistry.EvidenceStatus.Unverified)
                        );
                    }
                }
            }
        }
    }
}
