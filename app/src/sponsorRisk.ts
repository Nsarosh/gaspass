/**
 * sponsorRisk.ts — dashboard port of the SDK's explainable sponsor
 * trust/risk indicators (sdk/src/sponsorRisk.ts, sdk/SPONSOR_RISK.md).
 *
 * The dashboard does not depend on the gaspass-sdk package (same seam
 * pattern as quotaExplainability.ts vs sdk/src/explain.ts), so the pure
 * assessment logic is mirrored here with identical thresholds and
 * identical test vectors (src/sponsorRisk.test.ts mirrors
 * sdk/test/sponsor-risk.test.ts). If thresholds change, change both.
 *
 * Honesty rules, unchanged from the SDK: NO numeric reputation score;
 * null/omitted evidence = UNKNOWN indicator, never zero/healthy; zero
 * denominators are UNKNOWN; overall `low` requires complete evidence.
 */

/** Risk level of one indicator, or of the whole assessment. */
export type SponsorRiskLevel = 'low' | 'moderate' | 'elevated' | 'critical' | 'unknown';

export type SponsorRiskIndicatorId =
  | 'paymaster-liveness'
  | 'deposit-coverage'
  | 'budget-utilization'
  | 'defender-protection'
  | 'spend-velocity'
  | 'failure-rate'
  | 'settlement-integrity'
  | 'evidence-freshness';

export const SPONSOR_RISK_INDICATOR_IDS: readonly SponsorRiskIndicatorId[] = [
  'paymaster-liveness',
  'deposit-coverage',
  'budget-utilization',
  'defender-protection',
  'spend-velocity',
  'failure-rate',
  'settlement-integrity',
  'evidence-freshness',
];

/**
 * Thresholds, in basis points unless noted. Exported so callers and the
 * dashboard render exactly the boundaries the assessment used.
 */
export const SPONSOR_RISK_THRESHOLDS = {
  /** deposit / reserved exposure: below 100% cannot cover commitments. */
  depositCoverageCriticalBps: 10_000,
  depositCoverageElevatedBps: 15_000,
  depositCoverageModerateBps: 30_000,
  /** spent / budget total. */
  budgetUtilizationModerateBps: 7_000,
  budgetUtilizationElevatedBps: 8_500,
  budgetUtilizationCriticalBps: 9_500,
  /** spend rate / defender threshold. */
  spendVelocityModerateBps: 5_000,
  spendVelocityElevatedBps: 8_000,
  spendVelocityCriticalBps: 10_000,
  /** failed / total attempts in the observed window. */
  failureRateModerateBps: 1_000,
  failureRateElevatedBps: 2_500,
  failureRateCriticalBps: 5_000,
  /** mismatched / settled ops; ANY mismatch is at least elevated. */
  settlementMismatchCriticalBps: 1_000,
  /** Default age after which evidence counts as stale (seconds). */
  defaultStaleAfterSeconds: 3_600n,
} as const;

function assertNonNegativeBigint(value: unknown, name: string): bigint {
  if (typeof value !== 'bigint' || value < 0n) {
    throw new Error(`${name} must be a non-negative bigint, got ${typeof value}.`);
  }
  return value;
}

function assertPositiveBigint(value: unknown, name: string): bigint {
  const v = assertNonNegativeBigint(value, name);
  if (v === 0n) throw new Error(`${name} must be greater than 0, got 0.`);
  return v;
}

const MAX_UINT256 = (1n << 256n) - 1n;

/** Round 25 mirror of SDK assertNoUnknownKeys / assertUint256Amount. */
function assertNoUnknownKeys(value: object, label: string, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(
        `${label} has unknown option "${key}" (allowed: ${allowed.join(', ')}); refusing to silently ignore it — check for a typo.`,
      );
    }
  }
}

/** Where the evidence came from. Rendered verbatim; never upgraded. */
export interface SponsorRiskProvenance {
  /** e.g. 'on-chain reads', 'dated record', 'demo sample reads'. */
  source: string;
  detail?: string;
}

/**
 * Evidence for one sponsor/policy. Every field is optional: omit (or
 * pass null) what was not read. Do NOT pass 0/false for "not read" —
 * 0 and false are observations and are judged as such.
 */
export interface AssessSponsorRiskInput {
  /** Paymaster `isLive` read; null/omitted = not read. */
  paymasterLive?: boolean | null;
  /** Paymaster paused flag; null/omitted = not read. */
  paymasterPaused?: boolean | null;
  /** EntryPoint deposit held by the paymaster, wei. */
  depositWei?: bigint | null;
  /**
   * Wei already committed (in-flight reservations / worst-case exposure
   * the deposit must cover). If this covers only part of the exposure
   * (e.g. one user's remaining quota), say so in `reservedScope` —
   * coverage is then an upper bound and is labelled as one.
   */
  reservedWei?: bigint | null;
  reservedScope?: string;
  /** Policy budget total, wei. Null/omitted when unknown OR unlimited. */
  budgetTotalWei?: bigint | null;
  /** Cumulative spend against that budget, wei. */
  budgetSpentWei?: bigint | null;
  /** False = read completed, no defender configured (known-absent). */
  defenderConfigured?: boolean | null;
  defenderTripped?: boolean | null;
  defenderHalted?: boolean | null;
  /** Observed spend rate, wei/second. */
  spendRateWeiPerSecond?: bigint | null;
  /** Defender spend-rate trip threshold, wei/second; 0 = cap disabled. */
  spendRateThresholdWeiPerSecond?: bigint | null;
  /** Failed sponsored attempts in the observed window. */
  failedAttempts?: bigint | null;
  /** All sponsored attempts in the same window (failed + succeeded). */
  totalAttempts?: bigint | null;
  /** Settled ops whose accounting reconciled (e.g. I1 identity held). */
  reconciledOps?: bigint | null;
  /** Settled ops whose accounting did NOT reconcile. */
  mismatchedOps?: bigint | null;
  /** Unix seconds when the evidence above was observed. */
  observedAtSeconds?: bigint | null;
  /** Unix seconds now. Required iff observedAtSeconds is supplied. */
  nowSeconds?: bigint;
  /** Age beyond which evidence is stale (default 3600s). */
  staleAfterSeconds?: bigint;
  provenance?: SponsorRiskProvenance;
}

export interface SponsorRiskIndicator {
  id: SponsorRiskIndicatorId;
  label: string;
  level: SponsorRiskLevel;
  /** Observed value as a display string; null when unknown. */
  value: string | null;
  /** Ratio behind the judgement, bps; null when not a ratio / unknown. */
  ratioBps: number | null;
  /** The boundary this indicator was judged against, in words. */
  threshold: string;
  /** Why this level — naming the evidence, never just the verdict. */
  explanation: string;
  /** Input names that were missing (empty when fully observed). */
  missingInputs: string[];
  provenance: SponsorRiskProvenance;
  /** Suggested next action; null when level is low. */
  remediation: string | null;
}

export interface SponsorRiskAssessment {
  /**
   * Worst known indicator — except that `low` requires complete
   * evidence: all-low plus any unknown indicator yields `unknown`.
   * There is intentionally no numeric score field.
   */
  overallLevel: SponsorRiskLevel;
  /** Worst level among indicators that could be judged; null if none. */
  worstKnownLevel: Exclude<SponsorRiskLevel, 'unknown'> | null;
  /** Indicators sitting at worstKnownLevel (the drivers). */
  drivers: SponsorRiskIndicatorId[];
  /** Indicators that could not be judged from the supplied evidence. */
  unknownIndicators: SponsorRiskIndicatorId[];
  completeness: { known: number; unknown: number; total: number; coverageBps: number };
  confidence: 'high' | 'medium' | 'low';
  indicators: SponsorRiskIndicator[];
  summary: string;
  notes: string[];
}

const LEVEL_RANK: Record<Exclude<SponsorRiskLevel, 'unknown'>, number> = {
  low: 0,
  moderate: 1,
  elevated: 2,
  critical: 3,
};

function pct(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** numerator/denominator in bps, bigint-exact, capped for display sanity. */
function ratioBps(numerator: bigint, denominator: bigint): number {
  const bps = (numerator * 10_000n) / denominator;
  return bps > 10_000_000n ? 10_000_000 : Number(bps);
}

type Opt = bigint | null | undefined;

function optBigint(value: Opt, name: string): bigint | null {
  if (value === null || value === undefined) return null;
  const v = assertNonNegativeBigint(value, name);
  if (v > MAX_UINT256) throw new Error(`${name} exceeds uint256, got: ${v.toString()}.`);
  return v;
}

function optBool(value: boolean | null | undefined, name: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'boolean') {
    throw new Error(`${name} must be a boolean or null (not read), got ${typeof value}.`);
  }
  return value;
}

interface Draft {
  id: SponsorRiskIndicatorId;
  label: string;
  level: SponsorRiskLevel;
  value: string | null;
  ratioBps: number | null;
  threshold: string;
  explanation: string;
  missingInputs: string[];
  remediation: string | null;
}

function unknownDraft(
  id: SponsorRiskIndicatorId,
  label: string,
  threshold: string,
  missingInputs: string[],
  why: string,
): Draft {
  return {
    id,
    label,
    level: 'unknown',
    value: null,
    ratioBps: null,
    threshold,
    explanation: `UNKNOWN — ${why} Missing: ${missingInputs.join(', ')}. No risk claim is made for this indicator.`,
    missingInputs,
    remediation: `Read ${missingInputs.join(' and ')} and re-assess; do not treat this indicator as healthy meanwhile.`,
  };
}

/**
 * Assess sponsor risk from supplied evidence only. Pure and offline;
 * see module header for the honesty rules and threshold table.
 */
export function assessSponsorRisk(input: AssessSponsorRiskInput): SponsorRiskAssessment {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('assessSponsorRisk input must be an object.');
  }
  // Round 25: a typo'd evidence key (`reservdWei`) was silently
  // dropped, turning a critical coverage read into UNKNOWN and
  // flattering the overall level. Unknown keys refuse.
  assertNoUnknownKeys(input, 'assessSponsorRisk input', ['paymasterLive','paymasterPaused','depositWei','reservedWei','reservedScope','budgetTotalWei','budgetSpentWei','defenderConfigured','defenderTripped','defenderHalted','spendRateWeiPerSecond','spendRateThresholdWeiPerSecond','failedAttempts','totalAttempts','reconciledOps','mismatchedOps','observedAtSeconds','nowSeconds','staleAfterSeconds','provenance']);
  if (input.provenance !== undefined) {
    if (input.provenance === null || typeof input.provenance !== 'object' || Array.isArray(input.provenance)) {
      throw new Error('provenance must be an object { source, detail? }.');
    }
    assertNoUnknownKeys(input.provenance, 'provenance', ['source', 'detail']);
  }
  const T = SPONSOR_RISK_THRESHOLDS;
  const provenance: SponsorRiskProvenance = input.provenance ?? {
    source: 'caller-supplied evidence',
    detail: 'provenance not stated by caller',
  };
  if (typeof provenance.source !== 'string' || provenance.source.length === 0) {
    throw new Error('provenance.source must be a non-empty string.');
  }

  const paymasterLive = optBool(input.paymasterLive, 'paymasterLive');
  const paymasterPaused = optBool(input.paymasterPaused, 'paymasterPaused');
  const depositWei = optBigint(input.depositWei, 'depositWei');
  const reservedWei = optBigint(input.reservedWei, 'reservedWei');
  const budgetTotalWei = optBigint(input.budgetTotalWei, 'budgetTotalWei');
  const budgetSpentWei = optBigint(input.budgetSpentWei, 'budgetSpentWei');
  const defenderConfigured = optBool(input.defenderConfigured, 'defenderConfigured');
  const defenderTripped = optBool(input.defenderTripped, 'defenderTripped');
  const defenderHalted = optBool(input.defenderHalted, 'defenderHalted');
  const spendRate = optBigint(input.spendRateWeiPerSecond, 'spendRateWeiPerSecond');
  const spendThreshold = optBigint(
    input.spendRateThresholdWeiPerSecond,
    'spendRateThresholdWeiPerSecond',
  );
  const failedAttempts = optBigint(input.failedAttempts, 'failedAttempts');
  const totalAttempts = optBigint(input.totalAttempts, 'totalAttempts');
  const reconciledOps = optBigint(input.reconciledOps, 'reconciledOps');
  const mismatchedOps = optBigint(input.mismatchedOps, 'mismatchedOps');
  const observedAt = optBigint(input.observedAtSeconds, 'observedAtSeconds');
  const staleAfter =
    input.staleAfterSeconds === undefined
      ? T.defaultStaleAfterSeconds
      : assertPositiveBigint(input.staleAfterSeconds, 'staleAfterSeconds');
  let nowSeconds: bigint | null = null;
  if (observedAt !== null) {
    if (input.nowSeconds === undefined) {
      throw new Error(
        'nowSeconds is required when observedAtSeconds is supplied; freshness is never wall-clock-guessed.',
      );
    }
    nowSeconds = assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
    if (observedAt > nowSeconds) {
      throw new Error(
        `observedAtSeconds (${observedAt}) is after nowSeconds (${nowSeconds}); future evidence cannot be assessed.`,
      );
    }
  }
  if (failedAttempts !== null && totalAttempts !== null && failedAttempts > totalAttempts) {
    throw new Error(
      `failedAttempts (${failedAttempts}) exceeds totalAttempts (${totalAttempts}); the window counts are inconsistent.`,
    );
  }

  // Round 25 contradictory evidence pairs: these cannot coexist in
  // one consistent read set (isLive() is false when paused or when
  // the defender is halted; an unconfigured defender cannot trip).
  // The affected indicators already judge critical (fail-safe), so
  // do not throw — a dashboard must not crash on a read race — but
  // disclose the contradiction instead of asserting one side as
  // unqualified fact.
  const contradictions: string[] = [];
  if (paymasterLive === true && paymasterPaused === true) {
    contradictions.push('paymasterLive=true with paymasterPaused=true');
  }
  if (paymasterLive === true && defenderHalted === true) {
    contradictions.push('paymasterLive=true with defenderHalted=true');
  }
  if (defenderConfigured === false && (defenderTripped === true || defenderHalted === true)) {
    contradictions.push('defenderConfigured=false with defenderTripped/defenderHalted=true');
  }

  const drafts: Draft[] = [];

  // 1 — paymaster liveness -------------------------------------------------
  {
    const threshold = 'live and not paused = low; paused or not live = critical';
    if (paymasterLive === null && paymasterPaused === null) {
      drafts.push(
        unknownDraft('paymaster-liveness', 'Paymaster liveness', threshold,
          ['paymasterLive', 'paymasterPaused'], 'neither liveness nor paused state was read.'),
      );
    } else if (paymasterPaused === true || paymasterLive === false) {
      drafts.push({
        id: 'paymaster-liveness', label: 'Paymaster liveness', level: 'critical',
        value: paymasterPaused === true ? 'paused' : 'not live', ratioBps: null, threshold,
        explanation: `Paymaster reports ${paymasterPaused === true ? 'paused' : 'not live'}: sponsorship is not currently being served, whatever the other indicators say.`,
        missingInputs: [
          ...(paymasterLive === null ? ['paymasterLive'] : []),
          ...(paymasterPaused === null ? ['paymasterPaused'] : []),
        ],
        remediation: 'Restore liveness (unpause / fund / fix the deployment) before relying on this sponsor.',
      });
    } else if (paymasterLive === true && paymasterPaused === false) {
      drafts.push({
        id: 'paymaster-liveness', label: 'Paymaster liveness', level: 'low',
        value: 'live, not paused', ratioBps: null, threshold,
        explanation: 'Paymaster reports live and not paused in the supplied evidence.',
        missingInputs: [], remediation: null,
      });
    } else {
      const missing = [
        ...(paymasterLive === null ? ['paymasterLive'] : []),
        ...(paymasterPaused === null ? ['paymasterPaused'] : []),
      ];
      drafts.push(
        unknownDraft('paymaster-liveness', 'Paymaster liveness', threshold, missing,
          'only part of the liveness state was read, and the read part shows no fault.'),
      );
    }
  }

  // 2 — deposit coverage -----------------------------------------------------
  {
    const threshold = `deposit/reserved < ${pct(T.depositCoverageCriticalBps)} critical, < ${pct(T.depositCoverageElevatedBps)} elevated, < ${pct(T.depositCoverageModerateBps)} moderate`;
    const scope = input.reservedScope ? ` Reserved scope: ${input.reservedScope} — coverage is an upper bound.` : '';
    if (depositWei === null || reservedWei === null) {
      drafts.push(
        unknownDraft('deposit-coverage', 'Deposit coverage', threshold,
          [...(depositWei === null ? ['depositWei'] : []), ...(reservedWei === null ? ['reservedWei'] : [])],
          'coverage needs both the EntryPoint deposit and the committed exposure.'),
      );
    } else if (reservedWei === 0n) {
      drafts.push({
        id: 'deposit-coverage', label: 'Deposit coverage',
        level: depositWei === 0n ? 'moderate' : 'low',
        value: `deposit ${depositWei} wei, no reserved exposure`, ratioBps: null, threshold,
        explanation: depositWei === 0n
          ? `No reserved exposure, but the deposit is also 0 wei: the next sponsored op has nothing to draw on.${scope}`
          : `Deposit ${depositWei} wei with no reserved exposure outstanding.${scope}`,
        missingInputs: [],
        remediation: depositWei === 0n ? 'Top up the EntryPoint deposit before accepting sponsored ops.' : null,
      });
    } else {
      const bps = ratioBps(depositWei, reservedWei);
      const level: SponsorRiskLevel =
        bps < T.depositCoverageCriticalBps ? 'critical'
        : bps < T.depositCoverageElevatedBps ? 'elevated'
        : bps < T.depositCoverageModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'deposit-coverage', label: 'Deposit coverage', level,
        value: `${pct(bps)} of reserved exposure (${depositWei} / ${reservedWei} wei)`,
        ratioBps: bps, threshold,
        explanation:
          (level === 'critical'
            ? 'Deposit does not cover already-committed exposure: some committed ops cannot settle from this deposit.'
            : level === 'low'
              ? 'Deposit covers committed exposure with at least 3x headroom.'
              : 'Deposit covers committed exposure, but headroom is thin against further reservations.') + scope,
        missingInputs: [],
        remediation: level === 'low' ? null : 'Top up the deposit or reduce outstanding reservations.',
      });
    }
  }

  // 3 — budget utilization ---------------------------------------------------
  {
    const threshold = `spent/total >= ${pct(T.budgetUtilizationCriticalBps)} critical, >= ${pct(T.budgetUtilizationElevatedBps)} elevated, >= ${pct(T.budgetUtilizationModerateBps)} moderate`;
    if (budgetTotalWei === null || budgetSpentWei === null || budgetTotalWei === 0n) {
      const missing = [
        ...(budgetTotalWei === null || budgetTotalWei === 0n ? ['budgetTotalWei (non-zero; null if unlimited)'] : []),
        ...(budgetSpentWei === null ? ['budgetSpentWei'] : []),
      ];
      drafts.push(
        unknownDraft('budget-utilization', 'Budget utilization', threshold, missing,
          budgetTotalWei === 0n
            ? 'a zero budget total is ambiguous (the registry also uses 0 for unlimited), so utilization is not computed from it.'
            : 'utilization needs both the budget total and cumulative spend.'),
      );
    } else {
      const bps = ratioBps(budgetSpentWei, budgetTotalWei);
      const level: SponsorRiskLevel =
        bps >= T.budgetUtilizationCriticalBps ? 'critical'
        : bps >= T.budgetUtilizationElevatedBps ? 'elevated'
        : bps >= T.budgetUtilizationModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'budget-utilization', label: 'Budget utilization', level,
        value: `${pct(bps)} spent (${budgetSpentWei} / ${budgetTotalWei} wei)`,
        ratioBps: bps, threshold,
        explanation:
          level === 'critical'
            ? 'Budget is effectively exhausted; further sponsorship will start rejecting on budget grounds.'
            : level === 'low'
              ? 'Less than 70% of the policy budget is spent.'
              : 'Budget burn is advanced; plan a top-up or a policy change before exhaustion rejects users.',
        missingInputs: [],
        remediation: level === 'low' ? null : 'Top up the sponsor budget or tighten policy caps deliberately — not by surprise exhaustion.',
      });
    }
  }

  // 4 — defender protection --------------------------------------------------
  {
    const threshold = 'tripped/halted = critical; no defender configured = elevated; configured and untripped = low';
    if (defenderTripped === true || defenderHalted === true) {
      drafts.push({
        id: 'defender-protection', label: 'Defender protection', level: 'critical',
        value: defenderHalted === true ? 'halted' : 'circuit breaker tripped',
        ratioBps: null, threshold,
        explanation: 'The defender has halted/tripped: a protective bound was breached. This is evidence of an incident or a mis-set bound, not a healthy state.',
        missingInputs: [], remediation: 'Investigate the trip reason before resetting; do not just clear the breaker.',
      });
    } else if (defenderConfigured === false) {
      drafts.push({
        id: 'defender-protection', label: 'Defender protection', level: 'elevated',
        value: 'no defender configured', ratioBps: null, threshold,
        explanation: 'Read completed and no defender is configured on the paymaster: circuit-breaker / spend-rate protection is known-absent, which is worse than unread.',
        missingInputs: [], remediation: 'Configure the SelfDefendingController, or explicitly accept unprotected sponsorship.',
      });
    } else if (defenderConfigured === true && defenderTripped === false && defenderHalted === false) {
      drafts.push({
        id: 'defender-protection', label: 'Defender protection', level: 'low',
        value: 'configured, not tripped, not halted', ratioBps: null, threshold,
        explanation: 'Defender is configured and reports neither tripped nor halted.',
        missingInputs: [], remediation: null,
      });
    } else {
      const missing = [
        ...(defenderConfigured === null ? ['defenderConfigured'] : []),
        ...(defenderTripped === null ? ['defenderTripped'] : []),
        ...(defenderHalted === null ? ['defenderHalted'] : []),
      ];
      drafts.push(
        unknownDraft('defender-protection', 'Defender protection', threshold, missing,
          'defender state was not fully read, and nothing read so far shows a trip.'),
      );
    }
  }

  // 5 — spend velocity ---------------------------------------------------------
  {
    const threshold = `rate/threshold >= ${pct(T.spendVelocityCriticalBps)} critical, >= ${pct(T.spendVelocityElevatedBps)} elevated, >= ${pct(T.spendVelocityModerateBps)} moderate; threshold 0 = cap disabled (moderate)`;
    if (spendRate === null || spendThreshold === null) {
      drafts.push(
        unknownDraft('spend-velocity', 'Spend velocity', threshold,
          [...(spendRate === null ? ['spendRateWeiPerSecond'] : []),
           ...(spendThreshold === null ? ['spendRateThresholdWeiPerSecond'] : [])],
          'velocity needs both the observed rate and the trip threshold.'),
      );
    } else if (spendThreshold === 0n) {
      drafts.push({
        id: 'spend-velocity', label: 'Spend velocity', level: 'moderate',
        value: `${spendRate} wei/s, cap disabled`, ratioBps: null, threshold,
        explanation: 'Spend-rate cap is disabled (threshold 0): velocity is observed but nothing trips on it, so a drain would not be bounded by this mechanism.',
        missingInputs: [], remediation: 'Set a spend-rate threshold, or record why unbounded velocity is acceptable.',
      });
    } else {
      const bps = ratioBps(spendRate, spendThreshold);
      const level: SponsorRiskLevel =
        bps >= T.spendVelocityCriticalBps ? 'critical'
        : bps >= T.spendVelocityElevatedBps ? 'elevated'
        : bps >= T.spendVelocityModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'spend-velocity', label: 'Spend velocity', level,
        value: `${pct(bps)} of threshold (${spendRate} / ${spendThreshold} wei/s)`,
        ratioBps: bps, threshold,
        explanation:
          level === 'critical'
            ? 'Observed spend rate is at or above the defender trip threshold.'
            : level === 'low'
              ? 'Observed spend rate is under half the trip threshold.'
              : 'Spend velocity is approaching the trip threshold; a burst could halt sponsorship.',
        missingInputs: [],
        remediation: level === 'low' ? null : 'Check whether the velocity is legitimate traffic or abuse before it trips the defender.',
      });
    }
  }

  // 6 — failure rate -----------------------------------------------------------
  {
    const threshold = `failed/total >= ${pct(T.failureRateCriticalBps)} critical, >= ${pct(T.failureRateElevatedBps)} elevated, >= ${pct(T.failureRateModerateBps)} moderate`;
    if (failedAttempts === null || totalAttempts === null || totalAttempts === 0n) {
      const missing = [
        ...(failedAttempts === null ? ['failedAttempts'] : []),
        ...(totalAttempts === null || totalAttempts === 0n ? ['totalAttempts (non-zero window)'] : []),
      ];
      drafts.push(
        unknownDraft('failure-rate', 'Failure rate', threshold, missing,
          totalAttempts === 0n
            ? 'zero attempts were observed in the window — that is no evidence about reliability, not a 0% failure rate.'
            : 'failure rate needs failed and total attempts from the same window.'),
      );
    } else {
      const bps = ratioBps(failedAttempts, totalAttempts);
      const level: SponsorRiskLevel =
        bps >= T.failureRateCriticalBps ? 'critical'
        : bps >= T.failureRateElevatedBps ? 'elevated'
        : bps >= T.failureRateModerateBps ? 'moderate' : 'low';
      const thin = totalAttempts < 10n
        ? ` Thin sample: only ${totalAttempts} attempt(s) in the window, so this rate moves a lot per op.`
        : '';
      drafts.push({
        id: 'failure-rate', label: 'Failure rate', level,
        value: `${pct(bps)} failed (${failedAttempts} / ${totalAttempts} attempts)`,
        ratioBps: bps, threshold,
        explanation:
          (level === 'low'
            ? 'Under 10% of observed attempts failed.'
            : 'A material share of sponsored attempts is failing; users experience this as unreliable sponsorship.') + thin,
        missingInputs: [],
        remediation: level === 'low' ? null : 'Break failures down by rejection code (explainGasPassRejection) before changing limits.',
      });
    }
  }

  // 7 — settlement integrity ---------------------------------------------------
  {
    const threshold = `any mismatch >= elevated; mismatched/settled >= ${pct(T.settlementMismatchCriticalBps)} critical`;
    if (reconciledOps === null || mismatchedOps === null || reconciledOps + mismatchedOps === 0n) {
      const missing = [
        ...(reconciledOps === null ? ['reconciledOps'] : []),
        ...(mismatchedOps === null ? ['mismatchedOps'] : []),
        ...(reconciledOps !== null && mismatchedOps !== null && reconciledOps + mismatchedOps === 0n
          ? ['settled ops (none observed)'] : []),
      ];
      drafts.push(
        unknownDraft('settlement-integrity', 'Settlement integrity', threshold, missing,
          'no settled-op reconciliation evidence was supplied.'),
      );
    } else {
      const total = reconciledOps + mismatchedOps;
      const bps = ratioBps(mismatchedOps, total);
      const level: SponsorRiskLevel =
        mismatchedOps === 0n ? 'low' : bps >= T.settlementMismatchCriticalBps ? 'critical' : 'elevated';
      drafts.push({
        id: 'settlement-integrity', label: 'Settlement integrity', level,
        value: `${mismatchedOps} mismatched / ${total} settled (${pct(bps)})`,
        ratioBps: bps, threshold,
        explanation:
          mismatchedOps === 0n
            ? 'Every settled op in the evidence reconciled.'
            : 'Some settled ops did not reconcile: sponsor accounting and chain receipts disagree, which undermines every other figure.',
        missingInputs: [],
        remediation: mismatchedOps === 0n ? null : 'Reconcile the mismatched ops (reconcileReceipt) and find the accounting gap before trusting balances.',
      });
    }
  }

  // 8 — evidence freshness -------------------------------------------------------
  let freshnessLevel: SponsorRiskLevel = 'unknown';
  {
    const threshold = `age <= ${staleAfter / 2n}s low, <= ${staleAfter}s moderate, <= ${staleAfter * 4n}s elevated, older critical`;
    if (observedAt === null || nowSeconds === null) {
      drafts.push(
        unknownDraft('evidence-freshness', 'Evidence freshness', threshold,
          ['observedAtSeconds', 'nowSeconds'],
          'the evidence carries no observation time, so its age cannot be judged.'),
      );
    } else {
      const age = nowSeconds - observedAt;
      freshnessLevel =
        age <= staleAfter / 2n ? 'low'
        : age <= staleAfter ? 'moderate'
        : age <= staleAfter * 4n ? 'elevated' : 'critical';
      drafts.push({
        id: 'evidence-freshness', label: 'Evidence freshness', level: freshnessLevel,
        value: `observed ${age}s ago (stale after ${staleAfter}s)`,
        ratioBps: null, threshold,
        explanation:
          freshnessLevel === 'low'
            ? 'Evidence is fresh relative to the staleness bound.'
            : 'Evidence is aging/stale: the other indicators describe the past, not necessarily the present sponsor state.',
        missingInputs: [],
        remediation: freshnessLevel === 'low' ? null : 'Re-read the sponsor state before acting on this assessment.',
      });
    }
  }

  const indicators: SponsorRiskIndicator[] = drafts.map((d) => ({ ...d, provenance }));
  const known = indicators.filter((i) => i.level !== 'unknown');
  const unknownIndicators = indicators.filter((i) => i.level === 'unknown').map((i) => i.id);
  const worstKnownLevel =
    known.length === 0
      ? null
      : (known.reduce((a, b) =>
          LEVEL_RANK[a.level as Exclude<SponsorRiskLevel, 'unknown'>] >=
          LEVEL_RANK[b.level as Exclude<SponsorRiskLevel, 'unknown'>] ? a : b,
        ).level as Exclude<SponsorRiskLevel, 'unknown'>);
  const drivers =
    worstKnownLevel === null
      ? []
      : known.filter((i) => i.level === worstKnownLevel).map((i) => i.id);

  let overallLevel: SponsorRiskLevel;
  if (worstKnownLevel === null) overallLevel = 'unknown';
  else if (worstKnownLevel === 'low' && unknownIndicators.length > 0) overallLevel = 'unknown';
  else overallLevel = worstKnownLevel;

  const coverageBps = Math.floor((known.length * 10_000) / indicators.length);
  const confidence: SponsorRiskAssessment['confidence'] =
    coverageBps >= 8_750 && freshnessLevel === 'low'
      ? 'high'
      : coverageBps >= 5_000 && freshnessLevel !== 'critical'
        ? 'medium'
        : 'low';

  const notes = [
    'No numeric reputation score is computed: levels are per-indicator judgements against stated thresholds, and a critical indicator is never averaged away.',
    'UNKNOWN means not read / not observable from the supplied evidence — never zero, never healthy.',
  ];
  if (contradictions.length > 0) {
    notes.push(
      `Contradictory evidence (${contradictions.join('; ')}): reads may come from different blocks — re-read at the same block. Affected indicators are judged critical meanwhile.`,
    );
  }
  if (overallLevel === 'unknown' && worstKnownLevel === 'low') {
    notes.push(
      `Every judged indicator is low, but ${unknownIndicators.length} indicator(s) are unknown (${unknownIndicators.join(', ')}), so overall risk is UNKNOWN, not low.`,
    );
  }
  if (freshnessLevel === 'elevated' || freshnessLevel === 'critical') {
    notes.push('Evidence is stale; treat every level above as a statement about the observation time, not now.');
  }

  const summary =
    overallLevel === 'unknown' && worstKnownLevel === null
      ? `Sponsor risk UNKNOWN — no indicator could be judged from the supplied evidence (${provenance.source}).`
      : overallLevel === 'unknown'
        ? `Sponsor risk UNKNOWN — judged indicators are low, but ${unknownIndicators.join(', ')} could not be judged (${provenance.source}).`
        : `Sponsor risk ${overallLevel.toUpperCase()} — driven by ${drivers.join(', ')}; ${known.length}/${indicators.length} indicators judged, confidence ${confidence} (${provenance.source}).`;

  return {
    overallLevel,
    worstKnownLevel,
    drivers,
    unknownIndicators,
    completeness: {
      known: known.length,
      unknown: unknownIndicators.length,
      total: indicators.length,
      coverageBps,
    },
    confidence,
    indicators,
    summary,
    notes,
  };
}

/** One-line summary; unknown stays "UNKNOWN", never a score. */
export function formatSponsorRiskAssessment(a: SponsorRiskAssessment): string {
  // Round 25: refuse to render a tampered/foreign assessment
  // (invented level, impossible completeness counts).
  if (
    a === null || typeof a !== 'object' ||
    !['low', 'moderate', 'elevated', 'critical', 'unknown'].includes(a.overallLevel) ||
    !['high', 'medium', 'low'].includes(a.confidence) ||
    a.completeness === null || typeof a.completeness !== 'object' ||
    !Number.isInteger(a.completeness.known) || a.completeness.known < 0 ||
    !Number.isInteger(a.completeness.total) || a.completeness.total < a.completeness.known ||
    !Array.isArray(a.drivers) || !Array.isArray(a.unknownIndicators)
  ) {
    throw new Error('formatSponsorRiskAssessment expects a well-formed assessment; refusing to render it.');
  }
  const drivers = a.drivers.length > 0 ? a.drivers.join(',') : 'none';
  const unknown = a.unknownIndicators.length > 0 ? a.unknownIndicators.join(',') : 'none';
  return (
    `sponsorRisk=${a.overallLevel.toUpperCase()} confidence=${a.confidence} ` +
    `coverage=${a.completeness.known}/${a.completeness.total} drivers=${drivers} unknown=${unknown}`
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard builder: adapter reads -> assessment evidence.            */
/*                                                                     */
/* Only reads the Security Center already performs are mapped;        */
/* anything unread/unavailable stays null so its indicator renders    */
/* UNKNOWN. In particular:                                             */
/* - failure rate comes only from a real transaction-history list;    */
/*   when history is unavailable (live, no indexer) it stays UNKNOWN  */
/*   — the defender failure-rate read is failures/second truncated    */
/*   to an integer and is NOT turned into a percentage.               */
/* - settlement integrity is judged from Settled reservation records  */
/*   when a reservation source exists (demo today; live returns       */
/*   unavailable — no reservation contract/indexer), using the exact  */
/*   contract identities. The aggregate I1 deposit residue is shown   */
/*   as corroboration only and is NEVER converted into per-op counts. */
/* - demo reads are labelled demo and get no freshness claim: sample  */
/*   data was not observed at any time.                               */
/* ------------------------------------------------------------------ */

export interface SponsorRiskReads {
  source: 'live' | 'demo';
  paymaster: { isLive: boolean; paused: boolean; deposit: bigint } | null;
  /** Budget for the queried policy+user; null when not read. */
  budget: {
    total: bigint;
    spent: bigint;
    reservedForQueriedUser: bigint;
    unlimited: boolean;
  } | null;
  /** Defender read outcome: 'unread' (loading/error) vs read result. */
  defender:
    | { state: 'unread' }
    | { state: 'absent' }
    | {
        state: 'present';
        halted: boolean;
        circuitBreakerTripped: boolean;
        spendRateThreshold: bigint;
      };
  spendRateWeiPerSecond: bigint | null;
  /** Transaction history statuses; null when unavailable (no indexer). */
  historyStatuses: readonly string[] | null;
  /**
   * Reservation records for the queried policy; null when the source
   * is unavailable/unread (live today). Only Settled records judge
   * settlement integrity — Pending/Reserved/Released/Failed records
   * have not settled and are excluded, never counted as reconciled.
   */
  reservations?:
    | readonly {
        status: string;
        reservedAmount: bigint;
        settledAmount: bigint;
        releasedAmount: bigint;
        shortfall: bigint;
        settlementFailed: boolean;
      }[]
    | null;
  /**
   * Aggregate I1 accounting (expectedDeposit vs EntryPoint deposit).
   * Corroborating evidence for settlement integrity only: a residue
   * is one aggregate number, so it is reported verbatim and never
   * turned into reconciled/mismatched op counts.
   */
  i1?: { status: string; residueWei: bigint } | null;
  /**
   * Defender getFailureRate read (integer-truncated failures/second
   * over `windowSeconds`). Reported as corroboration for the
   * failure-rate indicator; without an attempt denominator it cannot
   * judge the percentage, so it never replaces history evidence.
   * Note the truncation floor: 0 over 3600s means "<3600 failures in
   * the window", not "no failures".
   */
  failureRate?: { perSecond: bigint; windowSeconds: bigint } | null;
  /** When the live reads were checked (unix seconds); null in demo. */
  observedAtSeconds: bigint | null;
  nowSeconds: bigint;
}

export function sponsorRiskFromReads(reads: SponsorRiskReads): SponsorRiskAssessment {
  const demo = reads.source === 'demo';
  const history = reads.historyStatuses;
  const failed =
    history === null
      ? null
      : BigInt(history.filter((s) => s !== 'included').length);
  // Settlement integrity from Settled reservations, exact identities:
  // settled + released == reserved (normal), or reserved + shortfall
  // == settled with nothing released (under-reserved). A Settled
  // record breaking both, or flagged settlementFailed, is mismatched.
  let reconciledOps: bigint | null = null;
  let mismatchedOps: bigint | null = null;
  if (reads.reservations != null) {
    let reconciled = 0n;
    let mismatched = 0n;
    for (const r of reads.reservations) {
      if (r.status !== 'Settled') continue;
      const identityHolds =
        !r.settlementFailed &&
        ((r.shortfall === 0n && r.settledAmount + r.releasedAmount === r.reservedAmount) ||
          (r.shortfall > 0n &&
            r.releasedAmount === 0n &&
            r.reservedAmount + r.shortfall === r.settledAmount));
      if (identityHolds) reconciled += 1n;
      else mismatched += 1n;
    }
    // Zero Settled records is no evidence (0/0 stays UNKNOWN in
    // assessSponsorRisk), not a clean bill of health.
    reconciledOps = reconciled;
    mismatchedOps = mismatched;
  }
  const assessment = assessSponsorRisk({
    paymasterLive: reads.paymaster?.isLive ?? null,
    paymasterPaused: reads.paymaster?.paused ?? null,
    depositWei: reads.paymaster?.deposit ?? null,
    reservedWei: reads.budget?.reservedForQueriedUser ?? null,
    reservedScope: "queried user's remaining quota only (other users' exposure not subtracted)",
    budgetTotalWei: reads.budget === null || reads.budget.unlimited ? null : reads.budget.total,
    budgetSpentWei: reads.budget?.spent ?? null,
    defenderConfigured:
      reads.defender.state === 'unread' ? null : reads.defender.state === 'present',
    defenderTripped:
      reads.defender.state === 'present' ? reads.defender.circuitBreakerTripped : null,
    defenderHalted: reads.defender.state === 'present' ? reads.defender.halted : null,
    spendRateWeiPerSecond: reads.spendRateWeiPerSecond,
    spendRateThresholdWeiPerSecond:
      reads.defender.state === 'present' ? reads.defender.spendRateThreshold : null,
    failedAttempts: failed,
    totalAttempts: history === null ? null : BigInt(history.length),
    reconciledOps,
    mismatchedOps,
    observedAtSeconds: demo ? null : reads.observedAtSeconds,
    nowSeconds: reads.nowSeconds,
    provenance: demo
      ? { source: 'demo sample reads', detail: 'invented sample data — not observed on any chain' }
      : { source: 'on-chain reads', detail: 'adapter reads this refresh (Security Center)' },
  });
  // Corroborating reads that cannot judge an indicator on their own
  // are appended to that indicator's explanation verbatim, so the
  // panel shows every read that was attempted and exactly why it did
  // or did not move the level. Levels/completeness are untouched.
  const enrich = (id: SponsorRiskIndicatorId, extra: string) => {
    const ind = assessment.indicators.find((i) => i.id === id);
    if (ind) ind.explanation = `${ind.explanation} ${extra}`;
  };
  if (reads.i1 != null) {
    enrich(
      'settlement-integrity',
      `Aggregate I1 corroboration (${demo ? 'DEMO' : 'live read'}): expectedDeposit − EntryPoint deposit residue ${reads.i1.residueWei.toString()} wei, status ${reads.i1.status}. ` +
        (reads.reservations == null
          ? 'No per-op reservation source is available, so this aggregate residue does not judge the per-op mismatch rate — it is not converted into op counts.'
          : 'The level above is judged from the Settled reservation identities; this aggregate residue is shown alongside, not merged into the count.'),
    );
  } else if (reads.reservations == null) {
    enrich(
      'settlement-integrity',
      'No reservation source was read for this policy (live: no reservation contract/indexer), and no I1 aggregate was supplied.',
    );
  }
  if (reads.failureRate != null) {
    const { perSecond, windowSeconds } = reads.failureRate;
    enrich(
      'failure-rate',
      `Defender getFailureRate read: ${perSecond.toString()} failures/s (integer-truncated over ${windowSeconds.toString()}s` +
        (perSecond === 0n
          ? ` — truncation floor: this means fewer than ${windowSeconds.toString()} failures in the window, not zero failures`
          : ` — at least ${(perSecond * windowSeconds).toString()} failures in the window`) +
        '). Without an attempt denominator it cannot judge the failure percentage, so it corroborates but never replaces history evidence.',
    );
  }
  return assessment;
}
