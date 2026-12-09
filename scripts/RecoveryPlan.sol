// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title RecoveryPlan - deterministic halt-recovery arithmetic (Phase 8.5.23, Sergeant 1)
/// @notice D-C1/D-C4 CORE. PURE functions only - no chain reads, no
///         transactions, no state, no randomness. Same inputs -> same
///         outputs, always. The forge script `RecoverFromHalt.s.sol`
///         and the regression tests call THESE exact functions, so the
///         script cannot disagree with the tests about what a safe
///         top-up is.
///
///         CORRECTED BRICK CONDITION (8.5.22 §3.4, MEASURED B1–B3):
///           SHORT_obs = E_p - D_live;  δ = FUNDING_DELTA = 0.001 ether;
///           H_halt = FUNDING_HALT_BOUND = 0.06 ether.
///           brick  <=>  SHORT_obs < -δ   (evaluated AFTER the top-up lands).
///           After a direct top-up T on a halted unit (post-trip gap S0):
///             SHORT_obs' = S0 - T;  brick  <=>  T > S0 + δ.
///           Safe window: T in [S0 - H_halt, S0 + δ]  (width H_halt + δ
///           = 0.061 ether). The loose reading ("a top-up exceeding δ
///           bricks") is FALSE for a halted unit - V8's own recovery
///           used T = 0.03 ether (30x δ) with no brick.
///
///         MODES (8.5.22 §7.5 reconciliation - the tradeoff is explicit
///         here and in the runbook, never silently picked):
///           LOW  (default, for a PAUSED recovery - the unit stays paused
///             through rebaseline): T = S0 - H_halt + ε, ε = 0.001 ether.
///             Lands SHORT_obs' = H_halt - ε = 0.059 ether: 0.060 ether
///             of stacking headroom on the brick side, i.e. a
///             front-runner must donate MORE THAN 0.060 ether to brick
///             the unit mid-recovery (~60x the naive > δ cost, D-F3/D-F4).
///             The 0.0005-ether figure in 8.5.22 §7.4 is the MINIMUM
///             acceptable cover; this library uses ε = 0.001 so its own
///             post-top-up margin gate (MARGIN = 0.0005) passes BY
///             CONSTRUCTION - a plan targeting exactly the margin edge
///             would trip its own gate.
///           MID  (only when the unit might UNPAUSE before rebaseline,
///             so re-halt headroom matters): T* = S0 - (H_halt - δ)/2,
///             leaving SHORT_obs' = (H_halt - δ)/2 = 0.0295 ether:
///             0.0305 ether of headroom on BOTH sides (brick side and
///             re-halt side). Costs stacking headroom: a front-runner
///             needs only > 0.0305 ether to brick mid-recovery.
///
///         FAIL-CLOSED: every function below REFUSES (reverts TopUpRefused
///         with a machine-readable reason) rather than returning a plan
///         that could brick. The refusal reasons are part of the
///         interface. There is NO manual top-up override anywhere in
///         this design - the amount is always computed from a fresh S0
///         read, never hand-typed (B5: the round-number 0.1 ether
///         top-up bricks).
///
///         F-S1-1 COMPLIANCE: zero contract change; uses only existing
///         functions; adoption stays capped at δ by the existing
///         two-sided check; no unbrick path is created; locked surplus
///         is never represented as recoverable. This library cannot
///         move funds, pause, or rebaseline - it only computes and
///         refuses.
library RecoveryPlan {
    /// @notice Refusal of a top-up plan. `reason` is one of:
    ///         "not-halted"   - S0 <= H_halt: the unit is not halted,
    ///                          there is nothing to recover (a top-up on
    ///                          a healthy unit bricks iff T > S0 + δ,
    ///                          and S0 ≈ 0, so ANY material top-up
    ///                          bricks - refuse outright).
    ///         "would-brick"  - T > S0 + δ: the overshoot exceeds δ.
    ///         "undershoot"   - T < S0 - H_halt: the gap would stay
    ///                          above H_halt (recoverable, but a stale
    ///                          S0 read - re-read, do not guess).
    ///         "margin-edge"  - the planned landing sits within MARGIN
    ///                          of a band edge (own-gate trip).
    error TopUpRefused(string reason, int256 shortObs, uint256 topUp, uint256 delta, uint256 haltBound);

    /// @notice The post-top-up re-read disagrees with the prediction:
    ///         something else moved the gap between the plan and the
    ///         landing (interleaving donation, second operator, retried
    ///         tx that actually landed - D-T1/B4 shape). STOP. Do not
    ///         top up again blindly; re-plan from a fresh read.
    error PostTopUpMismatch(int256 predicted, int256 observed);

    /// @notice The post-top-up re-read is in-band but within MARGIN of
    ///         a band edge: the recovery is standing on the tripwire.
    ///         Abort and escalate (redeploy path) rather than
    ///         rebaselining from the edge.
    error PostTopUpOutOfBand(int256 observed, uint256 delta, uint256 haltBound);

    /// @notice After a successful rebaseline the gap must be exactly 0.
    error RebaselineDidNotZeroGap(int256 shortObserved);

    /// @notice Post-top-up margin from either band edge (8.5.22 §7.4
    ///         rule 3). A re-read within MARGIN of an edge aborts.
    uint256 internal constant MARGIN = 0.0005 ether;

    /// @notice Low-end cover epsilon: the plan lands SHORT_obs' at
    ///         H_halt - ε, i.e. ε inside the halt edge. ε = 0.001 ether
    ///         keeps the landing strictly outside the MARGIN gate.
    uint256 internal constant LOW_END_EPSILON = 0.001 ether;

    enum Mode {
        Low,
        Mid
    }

    struct Plan {
        uint256 topUp;
        int256 shortAfter;
        Mode mode;
    }

    /// @notice Low-end plan (DEFAULT for a paused recovery).
    ///         T = S0 - H_halt + ε; SHORT_obs' = H_halt - ε.
    function planLowEnd(int256 s0, uint256 haltBound, uint256 delta) internal pure returns (Plan memory plan) {
        if (s0 <= int256(haltBound)) {
            revert TopUpRefused("not-halted", s0, 0, delta, haltBound);
        }
        uint256 topUp = uint256(s0) - haltBound + LOW_END_EPSILON;
        int256 shortAfter = int256(haltBound) - int256(LOW_END_EPSILON);
        _checkPlan(s0, topUp, shortAfter, haltBound, delta);
        plan = Plan({topUp: topUp, shortAfter: shortAfter, mode: Mode.Low});
    }

    /// @notice Mid-window plan (ONLY when the unit might unpause before
    ///         rebaseline). T* = S0 - (H_halt - δ)/2;
    ///         SHORT_obs' = (H_halt - δ)/2 = 0.0295 ether at shipped
    ///         constants.
    function planMidWindow(int256 s0, uint256 haltBound, uint256 delta) internal pure returns (Plan memory plan) {
        if (s0 <= int256(haltBound)) {
            revert TopUpRefused("not-halted", s0, 0, delta, haltBound);
        }
        int256 shortAfter = int256((haltBound - delta) / 2);
        uint256 topUp = uint256(s0) - uint256(shortAfter);
        _checkPlan(s0, topUp, shortAfter, haltBound, delta);
        plan = Plan({topUp: topUp, shortAfter: shortAfter, mode: Mode.Mid});
    }

    /// @notice Validate an arbitrary top-up against a fresh S0 read.
    ///         Used by the script for its final pre-deposit gate and by
    ///         tests. Reverts TopUpRefused on any unsafe amount.
    function validateTopUp(int256 s0, uint256 topUp, uint256 haltBound, uint256 delta) internal pure {
        if (s0 <= int256(haltBound)) {
            revert TopUpRefused("not-halted", s0, topUp, delta, haltBound);
        }
        if (topUp > uint256(s0) + delta) {
            revert TopUpRefused("would-brick", s0, topUp, delta, haltBound);
        }
        if (topUp < uint256(s0) - haltBound) {
            revert TopUpRefused("undershoot", s0, topUp, delta, haltBound);
        }
    }

    /// @notice Post-top-up gate (D-C4 step 5): the re-read must match
    ///         the prediction EXACTLY (while paused and halted, no op
    ///         can move the gap - any deviation means something else
    ///         moved it) and must sit strictly more than MARGIN from
    ///         either band edge.
    function checkPostTopUp(int256 predicted, int256 observed, uint256 delta, uint256 haltBound) internal pure {
        if (observed != predicted) revert PostTopUpMismatch(predicted, observed);
        if (observed < -int256(delta) + int256(MARGIN) || observed > int256(haltBound) - int256(MARGIN)) {
            revert PostTopUpOutOfBand(observed, delta, haltBound);
        }
    }

    /// @notice Post-rebaseline gate (D-C4 step 7): SHORT_obs must be
    ///         exactly 0 before unpausing.
    function checkRebased(int256 shortObserved) internal pure {
        if (shortObserved != 0) revert RebaselineDidNotZeroGap(shortObserved);
    }

    /// @notice Stacking headroom (D-F3/D-F4): the additional direct
    ///         deposit that would brick the unit from the post-top-up
    ///         landing. Brick iff extra deposit > shortAfter + δ
    ///         (shortAfter ≥ -δ in-band, so this is ≥ 0).
    ///         Low-end landing: 0.059 + 0.001 = 0.060 ether.
    ///         Mid-window landing: 0.0295 + 0.001 = 0.0305 ether.
    function stackingHeadroom(int256 shortAfter, uint256 delta) internal pure returns (uint256) {
        return uint256(shortAfter + int256(delta));
    }

    /// @notice Conservative D-F2 wait bound: if the defender rate is
    ///         still hot at `nowSec`, the offending spend is inside the
    ///         trailing window NOW and ages out at most `windowSeconds`
    ///         from now. The operator must not re-run before this time.
    function waitUntilForBuckets(uint256 nowSec, uint256 windowSeconds) internal pure returns (uint256) {
        return nowSec + windowSeconds;
    }

    /// @dev Shared plan validation: the window check plus the margin
    ///      check on the landing. Called by both planners.
    function _checkPlan(int256 s0, uint256 topUp, int256 shortAfter, uint256 haltBound, uint256 delta)
        private
        pure
    {
        validateTopUp(s0, topUp, haltBound, delta);
        if (shortAfter < -int256(delta) + int256(MARGIN) || shortAfter > int256(haltBound) - int256(MARGIN)) {
            revert TopUpRefused("margin-edge", s0, topUp, delta, haltBound);
        }
    }
}
