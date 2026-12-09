// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title DetectorVerify - independent second-path recovery verification
/// @notice Phase 8.5.25, Sergeant 1 (Detector Implementation).
///
///         This is the SECOND, INDEPENDENT computation path for the
///         halt-recovery top-up amount. It is deliberately written as a
///         WINDOW-MEMBERSHIP check on a candidate (s0, topUp), NOT as a
///         re-derivation of RecoveryPlan's planners:
///
///           RecoveryPlan.planLowEnd / planMidWindow DERIVE the top-up
///           from a chosen landing:  T = S0 - landing.
///           DetectorVerify.verifyTopUp VERIFIES a candidate top-up
///           against the safe window:  S0 - H_halt <= T <= S0 + delta,
///           then checks the landing S0 - T against the margin gate.
///
///         The two paths share only the constants (delta / H_halt are
///         read from the paymaster on-chain; epsilon / margin are the
///         RecoveryPlan values, restated here so this file is
///         self-contained and auditable on its own). A bug in one
///         path's arithmetic cannot hide in the other: the forge test
///         suite (tests/detector/DetectorVerify.t.sol) cross-checks
///         them against each other over a sweep of S0 values including
///         every +-1 wei boundary, and requires EXACT agreement.
///
///         PURE functions only - no chain reads, no transactions, no
///         state, no randomness. This library cannot move funds, pause,
///         rebaseline, or reset anything: it only computes and refuses.
///         It is the on-chain mirror of the detector's Python path B
///         (detector/gaspass_detector.py::_recovery_path_b); the Python
///         and Solidity second paths must agree as well (pinned by the
///         same test vectors in tests/test_detector.py and
///         tests/detector/DetectorVerify.t.sol).
library DetectorVerify {
    /// @notice Refusal of a candidate top-up. `reason` is one of:
    ///         "not-halted"   - S0 <= H_halt: nothing to recover.
    ///         "would-brick"  - T > S0 + delta: overshoot exceeds delta.
    ///         "undershoot"   - T < S0 - H_halt: gap stays above H_halt.
    ///         "margin-edge"  - landing within MARGIN of a band edge.
    ///         "negative-topup" - T underflowed (candidate below S0 - H
    ///                           by more than S0; defensive, unreachable
    ///                           via the window check alone).
    error TopUpRejected(string reason, int256 shortObs, uint256 topUp, uint256 delta, uint256 haltBound);

    /// @notice Post-top-up margin from either band edge (8.5.22 §7.4
    ///         rule 3; same value as RecoveryPlan.MARGIN).
    uint256 internal constant MARGIN = 0.0005 ether;

    /// @notice Low-end cover epsilon (same value as
    ///         RecoveryPlan.LOW_END_EPSILON).
    uint256 internal constant LOW_END_EPSILON = 0.001 ether;

    /// @notice Verify a candidate top-up against a fresh S0 read.
    ///         Returns the predicted landing SHORT_obs' = S0 - T.
    ///         Reverts TopUpRejected on ANY unsafe candidate - there is
    ///         no "close enough" path.
    /// @dev The window check is done in SIGNED arithmetic on the
    ///      landing, which is the same membership test stated the
    ///      other way round: T in [S0 - H, S0 + delta]  <=>  landing
    ///      in [-delta, H]. The margin gate then shrinks the landing
    ///      band by MARGIN on both sides.
    function verifyTopUp(int256 s0, uint256 topUp, uint256 haltBound, uint256 delta)
        internal
        pure
        returns (int256 landing)
    {
        if (s0 <= int256(haltBound)) {
            revert TopUpRejected("not-halted", s0, topUp, delta, haltBound);
        }
        // Landing first (signed), window membership on the landing.
        landing = s0 - int256(topUp);
        if (landing < -int256(delta)) {
            revert TopUpRejected("would-brick", s0, topUp, delta, haltBound);
        }
        if (landing > int256(haltBound)) {
            revert TopUpRejected("undershoot", s0, topUp, delta, haltBound);
        }
        if (landing < -int256(delta) + int256(MARGIN) || landing > int256(haltBound) - int256(MARGIN)) {
            revert TopUpRejected("margin-edge", s0, topUp, delta, haltBound);
        }
    }

    /// @notice The low-end candidate, computed from the WINDOW edge
    ///         (not from RecoveryPlan's landing-first formula):
    ///         T_low = (S0 - H_halt) + epsilon - the low edge of the
    ///         top-up window plus epsilon. Same value as
    ///         RecoveryPlan.planLowEnd, reached from the other side.
    function lowEndCandidate(int256 s0, uint256 haltBound) internal pure returns (uint256 topUp) {
        if (s0 <= int256(haltBound)) {
            revert TopUpRejected("not-halted", s0, 0, 0, haltBound);
        }
        topUp = uint256(s0) - haltBound + LOW_END_EPSILON;
    }

    /// @notice The mid-window candidate, computed from the BAND edges
    ///         (not from RecoveryPlan's formula): landing = midpoint of
    ///         [-delta, H_halt] = (H_halt - delta) / 2; T = S0 - landing.
    function midWindowCandidate(int256 s0, uint256 haltBound, uint256 delta)
        internal
        pure
        returns (uint256 topUp)
    {
        if (s0 <= int256(haltBound)) {
            revert TopUpRejected("not-halted", s0, 0, delta, haltBound);
        }
        int256 landing = (int256(haltBound) - int256(delta)) / 2;
        topUp = uint256(s0 - landing);
    }

    /// @notice Stacking headroom (D-F3/D-F4): the additional direct
    ///         deposit that would brick the unit from the post-top-up
    ///         landing. Same definition as RecoveryPlan.stackingHeadroom.
    function stackingHeadroom(int256 landing, uint256 delta) internal pure returns (uint256) {
        return uint256(landing + int256(delta));
    }
}
