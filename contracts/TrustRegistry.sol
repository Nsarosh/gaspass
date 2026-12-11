// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title TrustRegistry — Sponsorship Trust & Reputation Engine (Feature 3)
/// @notice Sponsor-configurable, rule-based trust for target applications.
///      There is deliberately NO single numeric reputation score anywhere
///      in this contract. Every trust decision is produced by named,
///      threshold-based rules and cites the exact rules, observed events
///      and evidence that produced it (see `explainTrust`).
///
///      DESIGN (ARCHITECTURE.md §6):
///      - Rules are configured per policy by the sponsor/admin:
///        `maxSpendVelocityPerHour` (wei/hour, 0 = disabled),
///        `maxQuotaExhaustionsPerDay` (count/day, 0 = disabled),
///        `maxFailuresPerHour` (count/hour, 0 = disabled), and
///        `allowUnknownTargets` (default false).
///      - Allowlist / denylist are per (policy, target). The DENYLIST
///        ALWAYS WINS over the allowlist: a target on both lists
///        evaluates to `Denied`, never `Trusted`.
///      - FAIL-CLOSED evaluation: an unknown target (not allowlisted) is
///        `NotTrusted` unless the policy's rules explicitly set
///        `allowUnknownTargets`. No rule, no history, no evidence can
///        ever make an unknown target trusted by default.
///      - Abnormal usage is THRESHOLD-based only: spend velocity vs the
///        configured hourly cap (including the candidate op's worst-case
///        cost), repeated quota-exhaustion violations vs the daily cap,
///        and failure bursts vs the hourly cap. There is no black-box
///        score, no weighting, no hidden state.
///      - Evidence is labelled, never invented: each recorded outcome /
///        violation carries an `EvidenceStatus` (UNVERIFIED / INCOMPLETE
///        / VERIFIED) supplied by the recorder. `explainTrust` reports
///        the status of the most recently recorded evidence for the
///        target, or UNVERIFIED when nothing has ever been recorded.
///        A target with no verified evidence can still be Trusted by
///        explicit allowlist + passing thresholds — the decision says so
///        in its evidence field instead of pretending the evidence is
///        verified.
///      - Counters are bucketed by wall-clock hour (`block.timestamp /
///        3600`) and day (`block.timestamp / 1 days`), the same bucketing
///        convention as SelfDefendingController's 1-minute buckets.
///        A bucket boundary resets the count; this is documented, not
///        hidden — a burst split across two hour boundaries is measured
///        per bucket, so sponsors who need cross-boundary detection must
///        also watch the violation log (events) off-chain.
///      - This contract does NOT enforce sponsorship by itself: it is a
///        trust-rules module the paymaster / SDK / dashboard consult.
///        Nothing in GasPassPaymaster.sol was changed for Feature 3, so
///        the Phase 3.1 / R-1 / Finding 1 / Finding 2 remediations are
///        untouched. Wiring `evaluateTrust` into paymaster validation
///        is a separate, explicitly-approved step (see §6.4) — until
///        then the paymaster's allowlist (policy.allowedTargets) remains
///        the only on-chain target gate.
///      - Recording is restricted: `recordOutcome` / `recordViolation`
///        may be called only by an admin or an address holding
///        TRUST_RECORDER_ROLE (intended for the paymaster, granted by an
///        admin). Unprivileged callers cannot fabricate a clean history
///        to launder a target's reputation, and cannot fabricate
///        violations to frame one either.
///      - Spend is counted on every recorded outcome, successful or
///        not: a reverted sponsored UserOp still costs the sponsor gas
///        (Invariant VIII), so excluding failures from velocity would
///        understate real spend.
///
///      LIMITS (see ARCHITECTURE.md §6.5):
///      - Trust is only as good as its recorder: if the recorder feeds
///        false outcomes, the counters and evidence labels are false.
///        The contract guarantees the DECISION follows the recorded
///        facts; it cannot verify the facts themselves.
///      - No cross-policy aggregation: a target denied under one policy
///        is unaffected under another policy unless configured there too.
///      - Hour/day buckets reset at boundaries (see above).
///      - `allowUnknownTargets = true` is a deliberate loosening: it
///        must be set explicitly per policy and is visible in every
///        explanation.
contract TrustRegistry is AccessControl {
    // ---- Roles ----
    // DEFAULT_ADMIN_ROLE: sponsor/admin — configures rules and lists,
    // grants/revokes TRUST_RECORDER_ROLE. Granted to the deployer.
    // TRUST_RECORDER_ROLE: the paymaster (or an ops recorder) — records
    // verified outcomes and violations. Cannot configure anything.
    bytes32 public constant TRUST_RECORDER_ROLE = keccak256("TRUST_RECORDER_ROLE");

    // ---- Errors ----
    error ZeroTarget();
    error NotTrustRecorder(address caller);

    // ---- Enums ----
    /// @notice Evidence status. Ordered worst-first so "worst observed"
    ///         is a min. UNVERIFIED = no evidence supplied / nothing
    ///         recorded yet; INCOMPLETE = partial evidence (e.g. an
    ///         outcome observed off-chain but not confirmed on-chain);
    ///         VERIFIED = confirmed by an on-chain record / direct read.
    enum EvidenceStatus {
        Unverified, // 0
        Incomplete, // 1
        Verified // 2

    }

    /// @notice Trust decision. Denied (denylisted) is distinct from
    ///         NotTrusted (unknown or threshold breach) so callers and
    ///         the dashboard never conflate "explicitly banned" with
    ///         "not enough reason to trust".
    enum TrustDecision {
        Trusted,
        NotTrusted,
        Denied
    }

    /// @notice Kind of a recorded policy violation.
    enum ViolationKind {
        QuotaExhaustion,
        PolicyViolation,
        FailureBurst,
        Other
    }

    // ---- Structs ----
    /// @notice Sponsor-configured trust rules for one policy.
    /// @dev A threshold of 0 DISABLES that trigger (documented, not a
    ///      magic value: 0 can never be exceeded by a count or a spend
    ///      that is >= 0, so the check is skipped explicitly).
    struct TrustRules {
        uint256 maxSpendVelocityPerHour; // wei of sponsored spend per hour; 0 = disabled
        uint256 maxQuotaExhaustionsPerDay; // quota-exhaustion violations per day; 0 = disabled
        uint256 maxFailuresPerHour; // failed sponsored outcomes per hour; 0 = disabled
        bool allowUnknownTargets; // false = unknown targets fail closed
        bool configured; // true once an admin has stored rules for the policy
    }

    /// @notice Full, explainable trust evaluation for one target.
    /// @dev Every field a decision depends on is returned, so the
    ///      dashboard / SDK can render the decision without re-deriving
    ///      it: which lists the target is on, which thresholds fired,
    ///      the observed counters, and the evidence status.
    struct TrustExplanation {
        TrustDecision decision;
        bool allowlisted;
        bool denylisted;
        bool rulesConfigured;
        bool velocityTriggered;
        bool quotaExhaustionTriggered;
        bool failureBurstTriggered;
        EvidenceStatus evidenceStatus; // status of the most recent recorded evidence; Unverified if none
        uint256 outcomesRecorded;
        uint256 verifiedOutcomes;
        uint256 violationsRecorded;
        uint256 spendThisHour; // wei recorded in the current hour bucket
        uint256 failuresThisHour; // failed outcomes in the current hour bucket
        uint256 quotaExhaustionsToday; // quota-exhaustion violations in the current day bucket
    }

    /// @notice Counters for one (policy, target) pair.
    struct TargetStats {
        uint256 outcomesRecorded;
        uint256 successCount;
        uint256 verifiedOutcomes;
        uint256 violationsRecorded;
        EvidenceStatus lastEvidenceStatus;
        bool hasEvidence; // false until the first outcome/violation is recorded
    }

    // ---- Events (every state change) ----
    event TrustRulesConfigured(
        bytes32 indexed policyId,
        uint256 maxSpendVelocityPerHour,
        uint256 maxQuotaExhaustionsPerDay,
        uint256 maxFailuresPerHour,
        bool allowUnknownTargets
    );
    event TargetAllowlistChanged(bytes32 indexed policyId, address indexed target, bool allowlisted);
    event TargetDenylistChanged(bytes32 indexed policyId, address indexed target, bool denylisted);
    event OutcomeRecorded(
        bytes32 indexed policyId,
        address indexed target,
        address indexed user,
        uint256 amountSpent,
        bool succeeded,
        EvidenceStatus evidence
    );
    event ViolationRecorded(
        bytes32 indexed policyId,
        address indexed target,
        address indexed user,
        ViolationKind kind,
        EvidenceStatus evidence
    );

    // ---- State ----
    mapping(bytes32 => TrustRules) private _rules;
    mapping(bytes32 => mapping(address => bool)) private _allowlist;
    mapping(bytes32 => mapping(address => bool)) private _denylist;
    mapping(bytes32 => mapping(address => TargetStats)) private _stats;
    // Bucketed abnormal-usage counters: hour = ts/3600, day = ts/1 days.
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _spendPerHour;
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _failuresPerHour;
    mapping(bytes32 => mapping(address => mapping(uint256 => uint256))) private _exhaustionsPerDay;
    // Per-policy target enumeration (for dashboard/SDK listing).
    mapping(bytes32 => address[]) private _targets;
    mapping(bytes32 => mapping(address => bool)) private _targetKnown;

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // ============ Admin configuration ============

    /// @notice Set (or replace) the trust rules for one policy.
    /// @dev Admin-only. Replacing rules is a sponsor action, logged by
    ///      event; tightening takes effect immediately, loosening is
    ///      visible in the next `explainTrust` call. There is no
    ///      pause-gate here (unlike registry policy updates): trust
    ///      rules only ever ADD a gate in front of sponsorship, they
    ///      cannot widen what the paymaster already allows — except
    ///      `allowUnknownTargets = true`, which is a deliberate
    ///      loosening and is surfaced in every explanation.
    function setTrustRules(bytes32 policyId, TrustRules calldata rules) external {
        _checkRole(DEFAULT_ADMIN_ROLE, msg.sender);
        TrustRules memory stored = rules;
        stored.configured = true;
        _rules[policyId] = stored;
        emit TrustRulesConfigured(
            policyId,
            stored.maxSpendVelocityPerHour,
            stored.maxQuotaExhaustionsPerDay,
            stored.maxFailuresPerHour,
            stored.allowUnknownTargets
        );
    }

    /// @notice Add or remove a target from the policy's allowlist.
    /// @dev Admin-only. Setting allowlisted=true on a denylisted target
    ///      does NOT un-deny it: the denylist always wins at evaluation.
    ///      Use `setDenylisted(..., false)` to lift a denial.
    function setAllowlisted(bytes32 policyId, address target, bool allowlisted) external {
        _checkRole(DEFAULT_ADMIN_ROLE, msg.sender);
        if (target == address(0)) revert ZeroTarget();
        _allowlist[policyId][target] = allowlisted;
        _trackTarget(policyId, target);
        emit TargetAllowlistChanged(policyId, target, allowlisted);
    }

    /// @notice Add or remove a target from the policy's denylist.
    /// @dev Admin-only. Denylist always wins over allowlist at
    ///      evaluation, even if the target is also allowlisted.
    function setDenylisted(bytes32 policyId, address target, bool denylisted) external {
        _checkRole(DEFAULT_ADMIN_ROLE, msg.sender);
        if (target == address(0)) revert ZeroTarget();
        _denylist[policyId][target] = denylisted;
        _trackTarget(policyId, target);
        emit TargetDenylistChanged(policyId, target, denylisted);
    }

    // ============ Recording (recorder role or admin) ============

    /// @notice Record one verified sponsorship outcome for a target.
    /// @dev Recorder-or-admin only. `amountSpent` is the settled
    ///      sponsor cost (wei) for the op, counted toward hourly spend
    ///      velocity whether the op succeeded or reverted (Invariant
    ///      VIII: reverted ops still cost gas). `evidence` labels how
    ///      well this outcome is verified — the recorder must not claim
    ///      VERIFIED for an outcome it has not confirmed.
    function recordOutcome(
        bytes32 policyId,
        address target,
        address user,
        uint256 amountSpent,
        bool succeeded,
        EvidenceStatus evidence
    ) external {
        _requireRecorder();
        if (target == address(0)) revert ZeroTarget();
        TargetStats storage stats = _stats[policyId][target];
        stats.outcomesRecorded += 1;
        if (succeeded) stats.successCount += 1;
        if (evidence == EvidenceStatus.Verified) stats.verifiedOutcomes += 1;
        stats.lastEvidenceStatus = evidence;
        stats.hasEvidence = true;
        _trackTarget(policyId, target);
        // forge-lint: disable-next-line(block-timestamp)
        uint256 hour = block.timestamp / 3600;
        _spendPerHour[policyId][target][hour] += amountSpent;
        if (!succeeded) _failuresPerHour[policyId][target][hour] += 1;
        emit OutcomeRecorded(policyId, target, user, amountSpent, succeeded, evidence);
    }

    /// @notice Record one policy violation for a target.
    /// @dev Recorder-or-admin only. A QuotaExhaustion violation feeds
    ///      the daily quota-exhaustion counter; a FailureBurst violation
    ///      is a recorder's report that a burst was observed (it does
    ///      not itself increment the hourly failure counter — that
    ///      counter comes from failed outcomes, so a burst cannot be
    ///      double-counted by re-reporting it).
    function recordViolation(
        bytes32 policyId,
        address target,
        address user,
        ViolationKind kind,
        EvidenceStatus evidence
    ) external {
        _requireRecorder();
        if (target == address(0)) revert ZeroTarget();
        TargetStats storage stats = _stats[policyId][target];
        stats.violationsRecorded += 1;
        stats.lastEvidenceStatus = evidence;
        stats.hasEvidence = true;
        _trackTarget(policyId, target);
        if (kind == ViolationKind.QuotaExhaustion) {
            // forge-lint: disable-next-line(block-timestamp)
            uint256 day = block.timestamp / 1 days;
            _exhaustionsPerDay[policyId][target][day] += 1;
        }
        emit ViolationRecorded(policyId, target, user, kind, evidence);
    }

    // ============ Evaluation (view-only, fail-closed) ============

    /// @notice Full explainable evaluation for one target.
    /// @dev Decision order (first match wins):
    ///      1. denylisted → Denied (denylist always wins).
    ///      2. not allowlisted AND !allowUnknownTargets → NotTrusted
    ///         (fail-closed unknown).
    ///      3. any enabled threshold breached → NotTrusted, with the
    ///         fired trigger(s) named in the explanation.
    ///      4. otherwise → Trusted.
    ///      Velocity is evaluated as `spendThisHour + worstCaseCost >
    ///      maxSpendVelocityPerHour`: the candidate op's own worst-case
    ///      cost counts, so an op that would itself breach the cap is
    ///      refused before it is sponsored. Quota-exhaustion and
    ///      failure-burst triggers are `count >= max` (the cap is the
    ///      number of tolerated events; reaching it trips the rule).
    function explainTrust(bytes32 policyId, address target, uint256 worstCaseCost)
        public
        view
        returns (TrustExplanation memory exp)
    {
        TrustRules memory rules = _rules[policyId];
        TargetStats memory stats = _stats[policyId][target];
        // forge-lint: disable-next-line(block-timestamp)
        uint256 hour = block.timestamp / 3600;
        // forge-lint: disable-next-line(block-timestamp)
        uint256 day = block.timestamp / 1 days;
        uint256 spendThisHour = _spendPerHour[policyId][target][hour];
        uint256 failuresThisHour = _failuresPerHour[policyId][target][hour];
        uint256 exhaustionsToday = _exhaustionsPerDay[policyId][target][day];

        bool allowlisted = _allowlist[policyId][target];
        bool denylisted = _denylist[policyId][target];

        // Phase 8.5.81 (S1): saturating add — a pathological
        // `worstCaseCost` near uint256.max must read as a velocity
        // breach (NotTrusted), never panic the evaluation view.
        bool velocityTriggered = rules.maxSpendVelocityPerHour != 0
            && _addCapped(spendThisHour, worstCaseCost) > rules.maxSpendVelocityPerHour;
        bool quotaTriggered = rules.maxQuotaExhaustionsPerDay != 0
            && exhaustionsToday >= rules.maxQuotaExhaustionsPerDay;
        bool failureTriggered = rules.maxFailuresPerHour != 0
            && failuresThisHour >= rules.maxFailuresPerHour;

        TrustDecision decision;
        if (denylisted) {
            decision = TrustDecision.Denied;
        } else if (!allowlisted && !rules.allowUnknownTargets) {
            decision = TrustDecision.NotTrusted;
        } else if (velocityTriggered || quotaTriggered || failureTriggered) {
            decision = TrustDecision.NotTrusted;
        } else {
            decision = TrustDecision.Trusted;
        }

        exp = TrustExplanation({
            decision: decision,
            allowlisted: allowlisted,
            denylisted: denylisted,
            rulesConfigured: rules.configured,
            velocityTriggered: velocityTriggered,
            quotaExhaustionTriggered: quotaTriggered,
            failureBurstTriggered: failureTriggered,
            evidenceStatus: stats.hasEvidence ? stats.lastEvidenceStatus : EvidenceStatus.Unverified,
            outcomesRecorded: stats.outcomesRecorded,
            verifiedOutcomes: stats.verifiedOutcomes,
            violationsRecorded: stats.violationsRecorded,
            spendThisHour: spendThisHour,
            failuresThisHour: failuresThisHour,
            quotaExhaustionsToday: exhaustionsToday
        });
    }

    /// @notice Convenience decision-only read (for paymaster / SDK use).
    function evaluateTrust(bytes32 policyId, address target, uint256 worstCaseCost)
        external
        view
        returns (TrustDecision)
    {
        return explainTrust(policyId, target, worstCaseCost).decision;
    }

    // ============ Reads ============

    function getTrustRules(bytes32 policyId) external view returns (TrustRules memory) {
        return _rules[policyId];
    }

    function isAllowlisted(bytes32 policyId, address target) external view returns (bool) {
        return _allowlist[policyId][target];
    }

    function isDenylisted(bytes32 policyId, address target) external view returns (bool) {
        return _denylist[policyId][target];
    }

    function getTargetStats(bytes32 policyId, address target)
        external
        view
        returns (TargetStats memory)
    {
        return _stats[policyId][target];
    }

    /// @notice Every target ever allowlisted, denylisted, or recorded
    ///         under this policy (in first-seen order). Used by the
    ///         dashboard / SDK to list trusted applications.
    function getTargets(bytes32 policyId) external view returns (address[] memory) {
        return _targets[policyId];
    }

    function getSpendThisHour(bytes32 policyId, address target) external view returns (uint256) {
        // forge-lint: disable-next-line(block-timestamp)
        return _spendPerHour[policyId][target][block.timestamp / 3600];
    }

    function getFailuresThisHour(bytes32 policyId, address target) external view returns (uint256) {
        // forge-lint: disable-next-line(block-timestamp)
        return _failuresPerHour[policyId][target][block.timestamp / 3600];
    }

    function getQuotaExhaustionsToday(bytes32 policyId, address target)
        external
        view
        returns (uint256)
    {
        // forge-lint: disable-next-line(block-timestamp)
        return _exhaustionsPerDay[policyId][target][block.timestamp / 1 days];
    }

    // ============ Internal helpers ============

    function _requireRecorder() private view {
        if (
            !hasRole(TRUST_RECORDER_ROLE, msg.sender)
                && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)
        ) {
            revert NotTrustRecorder(msg.sender);
        }
    }

    function _addCapped(uint256 a, uint256 b) private pure returns (uint256) {
        unchecked {
            uint256 c = a + b;
            return c < a ? type(uint256).max : c;
        }
    }

    function _trackTarget(bytes32 policyId, address target) private {
        if (!_targetKnown[policyId][target]) {
            _targetKnown[policyId][target] = true;
            _targets[policyId].push(target);
        }
    }
}
