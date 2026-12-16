/**
 * sponsorRisk.ts — explainable sponsor trust/risk indicators (pure, offline).
 *
 * The question this answers for a sponsor (or a dApp deciding whether to
 * rely on one): "given ONLY the evidence I actually have, which risk
 * indicators are low / moderate / elevated / critical — and which are
 * simply UNKNOWN because nobody read them?"
 *
 * Deliberately NOT a reputation score. There is no numeric score, no
 * grade, and no averaging: a critical indicator can never be diluted by
 * healthy ones, and missing evidence can never be averaged into a
 * reassuring number. Every indicator carries the observed value, the
 * threshold it was judged against, a plain-language explanation, the
 * provenance of the evidence, and the names of any inputs that were
 * missing. The overall level is the worst KNOWN indicator, with one
 * honesty rule on top: if every known indicator is `low` but some
 * indicators are `unknown`, the overall level is `unknown` — "low risk"
 * is a claim that requires complete evidence, not an absence of alarms.
 *
 * Honesty rules (same discipline as forecast.ts / explain.ts):
 * - Pure arithmetic on caller-supplied evidence. No RPC, no signing, no
 *   spending. `null`/`undefined` means "not read" and yields an
 *   `unknown` indicator — never zero, never healthy.
 * - A zero denominator is unknown, not 0%: zero observed attempts says
 *   nothing about the failure rate, and a zero/omitted budget total
 *   (which the registry also uses for "unlimited") says nothing about
 *   utilization. Callers who know a budget is unlimited pass `null`.
 * - Thresholds are exported constants, stated on every indicator, so a
 *   reader can disagree with a threshold without distrusting the data.
 * - Stale evidence is itself an indicator; it also caps confidence.
 */
import { ValidationError, sanitizeErrorText } from './errors.js';
import {
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertPositiveBigint,
  assertUint256Amount,
} from './validation.js';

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

/** Every sponsor-risk indicator ID the assessment can report, in report order. */
export const SPONSOR_RISK_INDICATOR_IDS: readonly SponsorRiskIndicatorId[] = Object.freeze([
  'paymaster-liveness',
  'deposit-coverage',
  'budget-utilization',
  'defender-protection',
  'spend-velocity',
  'failure-rate',
  'settlement-integrity',
  'evidence-freshness',
]);

/**
 * Thresholds, in basis points unless noted. Exported so callers and the
 * dashboard render exactly the boundaries the assessment used.
 */
export const SPONSOR_RISK_THRESHOLDS = Object.freeze({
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
} as const);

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

/** Display cap for ratioBps (100,000%); levels are judged well below it. */
const RATIO_BPS_CAP = 10_000_000;

/**
 * numerator/denominator in bps, bigint-exact, capped for display
 * sanity. `capped` says the true ratio exceeds the cap, so value
 * strings can render "≥" instead of a precise-looking percentage
 * that understates the real ratio.
 */
function ratioBps(numerator: bigint, denominator: bigint): { bps: number; capped: boolean } {
  const bps = (numerator * 10_000n) / denominator;
  return bps > BigInt(RATIO_BPS_CAP)
    ? { bps: RATIO_BPS_CAP, capped: true }
    : { bps: Number(bps), capped: false };
}

function pctRatio(r: { bps: number; capped: boolean }): string {
  return `${r.capped ? '≥' : ''}${pct(r.bps)}`;
}

type Opt = bigint | null | undefined;

function optBigint(value: Opt, name: string): bigint | null {
  // Round 25: evidence amounts/counts describe on-chain uint256
  // values; above-uint256 figures cannot exist and must not feed
  // coverage/utilization ratios.
  return value === null || value === undefined
    ? null
    : assertUint256Amount(value, name);
}

function optBool(value: boolean | null | undefined, name: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${name} must be a boolean or null (not read), got ${typeof value}.`);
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
    throw new ValidationError('assessSponsorRisk input must be an object.');
  }
  // Round 25: a typo'd evidence key (`reservdWei`) was silently
  // dropped, turning a critical coverage read into UNKNOWN and
  // flattering the overall level. Unknown keys refuse.
  assertNoUnknownKeys(input, 'assessSponsorRisk input', ['paymasterLive','paymasterPaused','depositWei','reservedWei','reservedScope','budgetTotalWei','budgetSpentWei','defenderConfigured','defenderTripped','defenderHalted','spendRateWeiPerSecond','spendRateThresholdWeiPerSecond','failedAttempts','totalAttempts','reconciledOps','mismatchedOps','observedAtSeconds','nowSeconds','staleAfterSeconds','provenance']);
  if (input.provenance !== undefined) {
    if (input.provenance === null || typeof input.provenance !== 'object' || Array.isArray(input.provenance)) {
      throw new ValidationError('provenance must be an object { source, detail? }.');
    }
    assertNoUnknownKeys(input.provenance, 'provenance', ['source', 'detail']);
  }
  const T = SPONSOR_RISK_THRESHOLDS;
  // Copy (bughunt-s1): the caller's object was shared into every
  // indicator, so mutating it after assessment rewrote provenance.
  const provenance: SponsorRiskProvenance =
    input.provenance !== undefined
      ? { ...input.provenance }
      : {
          source: 'caller-supplied evidence',
          detail: 'provenance not stated by caller',
        };
  if (typeof provenance.source !== 'string' || provenance.source.trim().length === 0) {
    throw new ValidationError('provenance.source must be a non-empty string.');
  }
  if (provenance.detail !== undefined && typeof provenance.detail !== 'string') {
    throw new ValidationError('provenance.detail must be a string when supplied.');
  }
  // Provenance log-forging guard (bug-hunt round 2): source/detail
  // are interpolated into summary/notes and rendered into logs; a
  // newline-bearing or credential-bearing source forged log lines
  // or leaked. Sanitize + bound both, like error text.
  provenance.source = sanitizeErrorText(provenance.source).slice(0, 256);
  if (provenance.source.length === 0) {
    throw new ValidationError('provenance.source must be a non-empty string.');
  }
  if (provenance.detail !== undefined) {
    provenance.detail = sanitizeErrorText(provenance.detail).slice(0, 1024);
  }
  if (input.reservedScope !== undefined && typeof input.reservedScope !== 'string') {
    throw new ValidationError('reservedScope must be a string when supplied.');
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
  if (input.nowSeconds !== undefined) {
    // Validate even when freshness cannot be judged: a malformed
    // clock is malformed input, not something to silently ignore.
    assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
  }
  if (observedAt !== null) {
    if (input.nowSeconds === undefined) {
      throw new ValidationError(
        'nowSeconds is required when observedAtSeconds is supplied; freshness is never wall-clock-guessed.',
      );
    }
    nowSeconds = assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
    if (observedAt > nowSeconds) {
      throw new ValidationError(
        `observedAtSeconds (${observedAt}) is after nowSeconds (${nowSeconds}); future evidence cannot be assessed.`,
      );
    }
  }
  if (failedAttempts !== null && totalAttempts !== null && failedAttempts > totalAttempts) {
    throw new ValidationError(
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
      const ratio = ratioBps(depositWei, reservedWei);
      const bps = ratio.bps;
      const level: SponsorRiskLevel =
        bps < T.depositCoverageCriticalBps ? 'critical'
        : bps < T.depositCoverageElevatedBps ? 'elevated'
        : bps < T.depositCoverageModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'deposit-coverage', label: 'Deposit coverage', level,
        value: `${pctRatio(ratio)} of reserved exposure (${depositWei} / ${reservedWei} wei)`,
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
      const ratio = ratioBps(budgetSpentWei, budgetTotalWei);
      const bps = ratio.bps;
      const level: SponsorRiskLevel =
        bps >= T.budgetUtilizationCriticalBps ? 'critical'
        : bps >= T.budgetUtilizationElevatedBps ? 'elevated'
        : bps >= T.budgetUtilizationModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'budget-utilization', label: 'Budget utilization', level,
        value: `${pctRatio(ratio)} spent (${budgetSpentWei} / ${budgetTotalWei} wei)`,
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
      const ratio = ratioBps(spendRate, spendThreshold);
      const bps = ratio.bps;
      const level: SponsorRiskLevel =
        bps >= T.spendVelocityCriticalBps ? 'critical'
        : bps >= T.spendVelocityElevatedBps ? 'elevated'
        : bps >= T.spendVelocityModerateBps ? 'moderate' : 'low';
      drafts.push({
        id: 'spend-velocity', label: 'Spend velocity', level,
        value: `${pctRatio(ratio)} of threshold (${spendRate} / ${spendThreshold} wei/s)`,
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
      const ratio = ratioBps(failedAttempts, totalAttempts);
      const bps = ratio.bps;
      const level: SponsorRiskLevel =
        bps >= T.failureRateCriticalBps ? 'critical'
        : bps >= T.failureRateElevatedBps ? 'elevated'
        : bps >= T.failureRateModerateBps ? 'moderate' : 'low';
      const thin = totalAttempts < 10n
        ? ` Thin sample: only ${totalAttempts} attempt(s) in the window, so this rate moves a lot per op.`
        : '';
      drafts.push({
        id: 'failure-rate', label: 'Failure rate', level,
        value: `${pctRatio(ratio)} failed (${failedAttempts} / ${totalAttempts} attempts)`,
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
      const ratio = ratioBps(mismatchedOps, total);
      const bps = ratio.bps;
      const level: SponsorRiskLevel =
        mismatchedOps === 0n ? 'low' : bps >= T.settlementMismatchCriticalBps ? 'critical' : 'elevated';
      drafts.push({
        id: 'settlement-integrity', label: 'Settlement integrity', level,
        value: `${mismatchedOps} mismatched / ${total} settled (${pctRatio(ratio)})`,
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
    throw new ValidationError('formatSponsorRiskAssessment expects a well-formed assessment; refusing to render it.');
  }
  // Entry guard (A-Z S1): driver/unknown entries are indicator ids;
  // a tampered entry carrying commas/newlines forged extra fields
  // or log lines in the one-line rendering, and a known/total
  // completeness that disagrees with the unknown list is foreign.
  const idLike = (v: unknown): boolean =>
    typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v);
  // Consistency guard (bug-hunt round 2): completeness.unknown and
  // coverageBps were unchecked, worstKnownLevel could contradict
  // overallLevel (overall 'low' beside unknown indicators renders
  // healthy where the builder says UNKNOWN), and duplicate /
  // overlapping / unbounded driver lists amplified the one line.
  const unique = (list: string[]): boolean => new Set(list).size === list.length;
  if (
    a.drivers.length > 64 || a.unknownIndicators.length > 64 ||
    !a.drivers.every(idLike) ||
    !a.unknownIndicators.every(idLike) ||
    !unique(a.drivers) || !unique(a.unknownIndicators) ||
    a.drivers.some((d) => a.unknownIndicators.includes(d)) ||
    a.completeness.total !== a.completeness.known + a.unknownIndicators.length ||
    a.completeness.total === 0 ||
    a.completeness.unknown !== a.unknownIndicators.length ||
    a.completeness.coverageBps !==
      Math.floor((a.completeness.known * 10_000) / a.completeness.total) ||
    !['low', 'moderate', 'elevated', 'critical', null].includes(a.worstKnownLevel) ||
    (a.worstKnownLevel === null) !== (a.completeness.known === 0) ||
    (a.overallLevel !== 'unknown' &&
      (a.worstKnownLevel !== a.overallLevel || a.drivers.length === 0)) ||
    // Builder: worst-known low + any unknown indicator => overall
    // UNKNOWN, never low.
    (a.overallLevel === 'low' && a.unknownIndicators.length > 0) ||
    (a.overallLevel === 'unknown' &&
      a.worstKnownLevel !== null &&
      (a.worstKnownLevel !== 'low' || a.unknownIndicators.length === 0))
  ) {
    throw new ValidationError('formatSponsorRiskAssessment expects a well-formed assessment; refusing to render it.');
  }
  const drivers =
    a.overallLevel !== 'unknown' && a.drivers.length > 0 ? a.drivers.join(',') : 'none';
  const unknown = a.unknownIndicators.length > 0 ? a.unknownIndicators.join(',') : 'none';
  return (
    `sponsorRisk=${a.overallLevel.toUpperCase()} confidence=${a.confidence} ` +
    `coverage=${a.completeness.known}/${a.completeness.total} drivers=${drivers} unknown=${unknown}`
  );
}
