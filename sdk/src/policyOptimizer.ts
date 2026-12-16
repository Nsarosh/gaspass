/**
 * policyOptimizer.ts — Smart Sponsorship Policy Optimizer (pure, offline,
 * RECOMMENDATION-ONLY).
 *
 * Answers the sponsor's tuning question — "given how this policy is
 * actually being used, what should maxSpendPerTx / perUserCap /
 * dailySpendLimit / dailyTxLimit / sponsorBudget be?" — from observed
 * settled spend, using `forecastSponsorshipRunway` (forecast.ts) as the
 * burn/runway engine.
 *
 * Hard safety contract:
 * - This module NEVER modifies a limit. It has no RPC, no signing, no
 *   wallet, no contract call, and no write path of any kind. Every
 *   result carries `appliesAutomatically: false` and
 *   `requiresOwnerApproval: true`; applying a recommendation is an
 *   explicit owner action outside this module.
 * - Unknown stays unknown: a field with no evidence gets
 *   `action: 'unknown'` and `recommended: null` — never a guessed cap
 *   and never rendered as zero.
 * - Tightening is the default direction. A RAISE is only recommended
 *   when there is positive evidence the current cap is binding
 *   (rejection pressure at/above the threshold, or a forecast top-up
 *   needed to survive the horizon for sponsorBudget) — never merely
 *   because usage grew.
 * - A spend cap is never recommended above a known finite sponsor
 *   budget (such a cap could never bind), and sponsorBudget is never
 *   recommended below spent + reserved (committed quota stays funded).
 * - All money arithmetic is exact bigint; headroom multipliers are
 *   integer basis points, rounded UP (ceil) so a recommended cap never
 *   sits below the evidence it was derived from.
 *
 * Current-limit convention (registry): `0n` means UNLIMITED, `undefined`
 * means the caller does not know the current value. The two are kept
 * distinct in the output (`current: null` + `currentUnlimited`).
 */
import { ValidationError } from './errors.js';
import {
  forecastSponsorshipRunway,
  SECONDS_PER_DAY,
  type RunwayConfidence,
  type SponsorshipRunwayForecast,
  type SponsorshipSpendSample,
} from './forecast.js';
import {
  MAX_UINT256,
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertPositiveBigint,
  assertUint256Amount,
} from './validation.js';

/** Default headroom over observed evidence for a recommended cap (1.25x). */
export const DEFAULT_OPTIMIZER_HEADROOM_BPS = 12_500;
/** Default per-user headroom over observed per-user spend (1.50x). */
export const DEFAULT_PER_USER_HEADROOM_BPS = 15_000;
/** Rejection rate (bps of attempts) at/above which a cap counts as binding. */
export const DEFAULT_BINDING_REJECTION_BPS = 1_000;
/** Default planning horizon for the sponsorBudget recommendation. */
export const DEFAULT_OPTIMIZER_HORIZON_DAYS = 30n;

export interface CurrentPolicyLimits {
  /** Wei; 0n = unlimited, undefined = unknown. */
  maxSpendPerTxWei?: bigint;
  perUserCapWei?: bigint;
  dailySpendLimitWei?: bigint;
  /** Count; 0n = unlimited, undefined = unknown. */
  dailyTxLimit?: bigint;
  sponsorBudgetWei?: bigint;
}

export interface OptimizeSponsorshipPolicyInput {
  current: CurrentPolicyLimits;
  /** Spendable deposit/budget balance right now, wei. */
  availableWei: bigint;
  /** Wei committed to in-flight reservations (default 0). */
  reservedWei?: bigint;
  /** Already-spent wei against sponsorBudget; enables the budget floor. */
  spentWei?: bigint;
  /** Settled spend history, any order (same shape as forecast samples). */
  samples?: readonly SponsorshipSpendSample[];
  /** Cumulative settled spend per distinct user, wei (enables perUserCap). */
  perUserSpendWei?: readonly bigint[];
  /** Attempt outcomes over the sample window; enables binding-cap raises. */
  attempts?: { accepted: bigint; rejected: bigint };
  plannedOpsPerDay?: bigint;
  expectedCostPerOpWei?: bigint;
  /** Current unix seconds. Required — never wall-clock-guessed. */
  nowSeconds: bigint;
  /** Planning horizon in days (default 30). */
  horizonDays?: bigint;
  /** Headroom over evidence, bps of 100% (default 12500 = 1.25x, range 10000..40000). */
  headroomBps?: number;
  /** Per-user headroom, bps (default 15000 = 1.50x, range 10000..40000). */
  perUserHeadroomBps?: number;
  /** Rejection bps at/above which caps count as binding (default 1000 = 10%). */
  bindingRejectionBps?: number;
}

export type PolicyField =
  | 'maxSpendPerTx'
  | 'perUserCap'
  | 'dailySpendLimit'
  | 'dailyTxLimit'
  | 'sponsorBudget';

export type RecommendationAction =
  | 'tighten' // recommended < current (or sets a cap where unlimited)
  | 'raise' // recommended > current, only with binding/top-up evidence
  | 'keep' // evidence supports the current value
  | 'unknown'; // not enough evidence — no value recommended

export interface PolicyRecommendation {
  field: PolicyField;
  unit: 'wei' | 'count';
  action: RecommendationAction;
  /** Current value; null when unlimited or unknown (see currentUnlimited). */
  current: bigint | null;
  currentUnlimited: boolean;
  /**
   * Recommended value; null when action is keep, or unknown with no
   * evidence. When the current value is unknown but evidence exists,
   * action is 'unknown' (no direction claimed) yet the evidence-based
   * value is still stated here.
   */
  recommended: bigint | null;
  /** recommended - current when both are finite, else null. */
  delta: bigint | null;
  confidence: RunwayConfidence;
  rationale: string;
}

export interface SponsorshipPolicyOptimization {
  /** Always false: this module has no write path. */
  appliesAutomatically: false;
  /** Always true: a human/owner must approve and apply any change. */
  requiresOwnerApproval: true;
  recommendations: PolicyRecommendation[];
  /** The forecast the recommendations rest on (same honesty rules). */
  forecast: SponsorshipRunwayForecast;
  /** rejected / (accepted + rejected) in bps; null when attempts unknown/empty. */
  rejectionRateBps: number | null;
  /** True when rejection pressure says at least one cap is binding. */
  capsBinding: boolean;
  horizonDays: bigint;
  notes: string[];
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** value * bps / 10000, rounded up. */
function applyBpsCeil(value: bigint, bps: number): bigint {
  return ceilDiv(value * BigInt(bps), 10_000n);
}

function validateBps(value: number | undefined, fallback: number, name: string, min: number, max: number): number {
  const v = value === undefined ? fallback : value;
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new ValidationError(`${name} must be an integer in ${min}..${max}, got: ${v}.`);
  }
  return v;
}

/** Nearest-rank percentile (integer arithmetic), sorted copy, no mutation. */
function percentile(values: readonly bigint[], pct: bigint): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rank = Number(ceilDiv(BigInt(sorted.length) * pct, 100n));
  return sorted[Math.max(0, rank - 1)]!;
}

interface CurrentLimit {
  value: bigint | null; // finite current, else null
  unlimited: boolean;
  known: boolean;
}

function readCurrent(raw: bigint | undefined, name: string): CurrentLimit {
  if (raw === undefined) return { value: null, unlimited: false, known: false };
  const v = assertUint256Amount(raw, name);
  return v === 0n
    ? { value: null, unlimited: true, known: true }
    : { value: v, unlimited: false, known: true };
}

/**
 * Recommend policy limits from observed usage. Pure and offline; see the
 * module header for the recommendation-only safety contract.
 */
export function optimizeSponsorshipPolicy(
  input: OptimizeSponsorshipPolicyInput,
): SponsorshipPolicyOptimization {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('optimizeSponsorshipPolicy input must be an object.');
  }
  // Round 25: a typo'd `reservdWei`/`spentWei` or current-limit key
  // was silently dropped, so recommendations rested on a balance /
  // budget floor the caller never stated. Unknown keys refuse.
  assertNoUnknownKeys(input, 'optimizeSponsorshipPolicy input', [
    'current', 'availableWei', 'reservedWei', 'spentWei', 'samples',
    'perUserSpendWei', 'attempts', 'plannedOpsPerDay',
    'expectedCostPerOpWei', 'nowSeconds', 'horizonDays', 'headroomBps',
    'perUserHeadroomBps', 'bindingRejectionBps',
  ]);
  if (input.current === null || typeof input.current !== 'object' || Array.isArray(input.current)) {
    throw new ValidationError('optimizeSponsorshipPolicy input.current must be an object.');
  }
  assertNoUnknownKeys(input.current, 'optimizeSponsorshipPolicy input.current', [
    'maxSpendPerTxWei', 'perUserCapWei', 'dailySpendLimitWei',
    'dailyTxLimit', 'sponsorBudgetWei',
  ]);
  const availableWei = assertUint256Amount(input.availableWei, 'availableWei');
  const reservedWei =
    input.reservedWei === undefined ? 0n : assertUint256Amount(input.reservedWei, 'reservedWei');
  const spentWei =
    input.spentWei === undefined ? null : assertUint256Amount(input.spentWei, 'spentWei');
  const nowSeconds = assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
  const horizonDays =
    input.horizonDays === undefined
      ? DEFAULT_OPTIMIZER_HORIZON_DAYS
      : assertPositiveBigint(input.horizonDays, 'horizonDays');
  if (horizonDays > 3_650n) {
    throw new ValidationError(`horizonDays must be at most 3650, got: ${horizonDays}.`);
  }
  const headroomBps = validateBps(input.headroomBps, DEFAULT_OPTIMIZER_HEADROOM_BPS, 'headroomBps', 10_000, 40_000);
  const perUserHeadroomBps = validateBps(
    input.perUserHeadroomBps, DEFAULT_PER_USER_HEADROOM_BPS, 'perUserHeadroomBps', 10_000, 40_000,
  );
  const bindingRejectionBps = validateBps(
    input.bindingRejectionBps, DEFAULT_BINDING_REJECTION_BPS, 'bindingRejectionBps', 1, 10_000,
  );

  const current: Record<PolicyField, CurrentLimit> = {
    maxSpendPerTx: readCurrent(input.current.maxSpendPerTxWei, 'current.maxSpendPerTxWei'),
    perUserCap: readCurrent(input.current.perUserCapWei, 'current.perUserCapWei'),
    dailySpendLimit: readCurrent(input.current.dailySpendLimitWei, 'current.dailySpendLimitWei'),
    dailyTxLimit: readCurrent(input.current.dailyTxLimit, 'current.dailyTxLimit'),
    sponsorBudget: readCurrent(input.current.sponsorBudgetWei, 'current.sponsorBudgetWei'),
  };

  // Per-user evidence, validated element-wise; copied, never mutated.
  let perUserSpend: bigint[] | null = null;
  if (input.perUserSpendWei !== undefined) {
    if (!Array.isArray(input.perUserSpendWei) || input.perUserSpendWei.length > 100_000) {
      throw new ValidationError('perUserSpendWei must be an array of at most 100000 bigint wei amounts.');
    }
    perUserSpend = input.perUserSpendWei.map((v, i) =>
      assertUint256Amount(v, `perUserSpendWei[${i}]`),
    );
    if (perUserSpend.length === 0) perUserSpend = null;
  }

  let rejectionRateBps: number | null = null;
  if (input.attempts !== undefined) {
    if (input.attempts === null || typeof input.attempts !== 'object' || Array.isArray(input.attempts)) {
      throw new ValidationError('attempts must be an object { accepted, rejected }.');
    }
    assertNoUnknownKeys(input.attempts, 'attempts', ['accepted', 'rejected']);
    const accepted = assertUint256Amount(input.attempts.accepted, 'attempts.accepted');
    const rejected = assertUint256Amount(input.attempts.rejected, 'attempts.rejected');
    const total = accepted + rejected;
    rejectionRateBps = total === 0n ? null : Number((rejected * 10_000n) / total);
  }
  const capsBinding = rejectionRateBps !== null && rejectionRateBps >= bindingRejectionBps;

  const forecast = forecastSponsorshipRunway({
    availableWei,
    reservedWei,
    ...(current.sponsorBudget.value !== null
      ? { initialBudgetWei: current.sponsorBudget.value }
      : {}),
    ...(input.samples !== undefined ? { samples: input.samples } : {}),
    ...(input.plannedOpsPerDay !== undefined ? { plannedOpsPerDay: input.plannedOpsPerDay } : {}),
    ...(input.expectedCostPerOpWei !== undefined
      ? { expectedCostPerOpWei: input.expectedCostPerOpWei }
      : {}),
    nowSeconds,
    horizonSeconds: horizonDays * SECONDS_PER_DAY,
  });

  const notes: string[] = [
    'Recommendation only: nothing is applied automatically; the owner must approve and apply any change.',
    'Tightening is the default; a raise requires binding-cap evidence (rejection pressure) or a forecast top-up need.',
  ];
  if (rejectionRateBps === null) {
    notes.push('Attempt outcomes not supplied: no cap can be shown binding, so no raise is recommended.');
  } else if (capsBinding) {
    notes.push(
      `Rejection rate ${rejectionRateBps} bps is at/above the ${bindingRejectionBps} bps binding threshold: caps below the evidence level may be raised.`,
    );
  }

  const finiteBudget = current.sponsorBudget.value;
  if (spentWei !== null && finiteBudget !== null && spentWei > finiteBudget) {
    // Possible when a budget cap was lowered after spend (or reads
    // are mismatched); either way it must be stated, not absorbed
    // into a silent raise recommendation.
    notes.push(
      `Spent ${spentWei} wei already exceeds the current finite sponsor budget ${finiteBudget} wei (cap lowered after spend, or mismatched reads): re-read both at the same block before applying any budget change.`,
    );
  }
  const capAtBudget = (value: bigint): { value: bigint; capped: boolean } =>
    finiteBudget !== null && value > finiteBudget
      ? { value: finiteBudget, capped: true }
      : { value, capped: false };

  const recommendations: PolicyRecommendation[] = [];
  const push = (
    field: PolicyField,
    unit: 'wei' | 'count',
    evidenceValue: bigint | null,
    rationale: string,
    opts: { allowRaise?: boolean; confidence?: RunwayConfidence } = {},
  ): void => {
    const cur = current[field];
    // An evidence-backed value must not carry 'unknown' confidence:
    // the forecast basis can be unknown (e.g. per-user distribution
    // only, or samples all at nowSeconds) while this field's own
    // evidence is real. Floor it at 'low'; callers with stronger
    // field-local evidence pass an explicit confidence.
    const rawConfidence = opts.confidence ?? forecast.confidence;
    const confidence: RunwayConfidence =
      rawConfidence === 'unknown' ? 'low' : rawConfidence;
    // Above uint256 (bughunt-s1): headroom over near-uint256
    // evidence recommended a cap no on-chain field can hold.
    if (evidenceValue !== null && evidenceValue > MAX_UINT256) {
      rationale +=
        ' Evidence-based value exceeds uint256, so no settable cap is recommended.';
      evidenceValue = null;
    }
    if (evidenceValue === null || evidenceValue <= 0n) {
      recommendations.push({
        field, unit, action: 'unknown',
        current: cur.value, currentUnlimited: cur.unlimited,
        recommended: null, delta: null, confidence: 'unknown',
        rationale,
      });
      return;
    }
    let action: RecommendationAction;
    let recommended: bigint | null;
    if (cur.unlimited) {
      action = 'tighten'; // setting a finite cap where none exists
      recommended = evidenceValue;
    } else if (!cur.known || cur.value === null) {
      // Current unknown: state the evidence-based value, but the action
      // relative to the (unknown) current cannot be claimed.
      action = 'unknown';
      recommended = evidenceValue;
      rationale += ' Current value unknown, so tighten/raise relative to it is not claimed.';
    } else if (evidenceValue < cur.value) {
      action = 'tighten';
      recommended = evidenceValue;
    } else if (evidenceValue > cur.value && opts.allowRaise) {
      action = 'raise';
      recommended = evidenceValue;
    } else {
      action = 'keep';
      recommended = null;
      if (evidenceValue > cur.value) {
        rationale += ' Evidence level is above the current cap, but without binding-cap evidence no raise is recommended.';
      }
    }
    recommendations.push({
      field, unit, action,
      current: cur.value, currentUnlimited: cur.unlimited,
      recommended,
      delta: recommended !== null && cur.value !== null ? recommended - cur.value : null,
      confidence, rationale,
    });
  };

  // ---- maxSpendPerTx: p95 settled cost x headroom -----------------------
  if (forecast.p95CostPerOpWei !== null && forecast.p95CostPerOpWei > 0n) {
    const raw = applyBpsCeil(forecast.p95CostPerOpWei, headroomBps);
    const { value, capped } = capAtBudget(raw);
    push('maxSpendPerTx', 'wei', value,
      `p95 settled cost ${forecast.p95CostPerOpWei} wei over ${forecast.sampleCount} sample(s) x ${(headroomBps / 100).toFixed(2)}% headroom.` +
        (capped ? ' Capped at the finite sponsor budget: a higher per-tx cap could never bind.' : ''),
      { allowRaise: capsBinding });
  } else {
    push('maxSpendPerTx', 'wei', null,
      'No settled-cost samples: a per-tx cap cannot be derived from evidence, so none is recommended.');
  }

  // ---- perUserCap: p95 per-user cumulative spend x headroom -------------
  if (perUserSpend !== null) {
    const p95User = percentile(perUserSpend, 95n);
    if (p95User > 0n) {
      const raw = applyBpsCeil(p95User, perUserHeadroomBps);
      const { value, capped } = capAtBudget(raw);
      push('perUserCap', 'wei', value,
        `p95 cumulative spend ${p95User} wei across ${perUserSpend.length} user(s) x ${(perUserHeadroomBps / 100).toFixed(2)}% headroom.` +
          (capped ? ' Capped at the finite sponsor budget.' : ''),
        {
          allowRaise: capsBinding,
          confidence: perUserSpend.length >= 30
            ? forecast.confidence === 'unknown'
              ? 'medium'
              : forecast.confidence
            : perUserSpend.length >= 7 ? 'medium' : 'low',
        });
    } else {
      push('perUserCap', 'wei', null,
        'All supplied per-user spends are zero: no per-user cap can be derived from evidence.');
    }
  } else {
    push('perUserCap', 'wei', null,
      'No per-user spend distribution supplied: a per-user cap cannot be derived, so none is recommended.');
  }

  // ---- dailySpendLimit: forecast burn/day x headroom --------------------
  if (forecast.burnWeiPerDay !== null && forecast.burnWeiPerDay > 0n) {
    const raw = applyBpsCeil(forecast.burnWeiPerDay, headroomBps);
    const { value, capped } = capAtBudget(raw);
    push('dailySpendLimit', 'wei', value,
      `Forecast burn ${forecast.burnWeiPerDay} wei/day (basis ${forecast.burnBasis}) x ${(headroomBps / 100).toFixed(2)}% headroom.` +
        (capped ? ' Capped at the finite sponsor budget.' : ''),
      { allowRaise: capsBinding });
  } else {
    push('dailySpendLimit', 'wei', null,
      'No burn rate (no samples and no planned traffic): a daily spend limit cannot be derived.');
  }

  // ---- dailyTxLimit: observed/planned ops per day x headroom ------------
  let opsPerDay: bigint | null = null;
  let opsBasis = '';
  if (
    forecast.sampleCount > 0 &&
    forecast.observedWindowSeconds !== null &&
    forecast.observedWindowSeconds > 0n
  ) {
    opsPerDay = ceilDiv(
      BigInt(forecast.sampleCount) * SECONDS_PER_DAY, forecast.observedWindowSeconds,
    );
    opsBasis = `${forecast.sampleCount} settled op(s) over ${forecast.observedWindowSeconds}s observed window`;
  }
  if (input.plannedOpsPerDay !== undefined) {
    const planned = assertPositiveBigint(input.plannedOpsPerDay, 'plannedOpsPerDay');
    if (opsPerDay === null || planned > opsPerDay) {
      opsPerDay = planned;
      opsBasis = `planned ${planned} ops/day`;
    }
  }
  if (opsPerDay !== null && opsPerDay > 0n) {
    push('dailyTxLimit', 'count', applyBpsCeil(opsPerDay, headroomBps),
      `Ops/day ${opsPerDay} (${opsBasis}) x ${(headroomBps / 100).toFixed(2)}% headroom.`,
      { allowRaise: capsBinding });
  } else {
    push('dailyTxLimit', 'count', null,
      'No observed window and no planned ops/day: a daily tx limit cannot be derived.');
  }

  // ---- sponsorBudget: spent + reserved + horizon burn x headroom --------
  if (forecast.burnWeiPerDay !== null && forecast.burnWeiPerDay > 0n && spentWei !== null) {
    const horizonBurn = forecast.burnWeiPerDay * horizonDays;
    const floor = spentWei + reservedWei;
    const raw = spentWei + applyBpsCeil(horizonBurn, headroomBps);
    const value = raw > floor ? raw : floor;
    const topUpNeeded = forecast.requiredTopUpWei !== null && forecast.requiredTopUpWei > 0n;
    push('sponsorBudget', 'wei', value,
      `Spent ${spentWei} wei + ${horizonDays}-day forecast burn ${horizonBurn} wei x ${(headroomBps / 100).toFixed(2)}% headroom; ` +
        `never below spent + reserved (${floor} wei) so committed quota stays funded.` +
        (topUpNeeded
          ? ` Forecast says ${forecast.requiredTopUpWei} wei top-up is needed to survive the horizon at current burn.`
          : ''),
      { allowRaise: topUpNeeded || capsBinding });
  } else {
    push('sponsorBudget', 'wei', null,
      spentWei === null
        ? 'spentWei not supplied: the budget floor (spent + reserved) is unknown, so no budget is recommended.'
        : 'No burn rate: a horizon budget cannot be derived from evidence.');
  }

  return {
    appliesAutomatically: false,
    requiresOwnerApproval: true,
    recommendations,
    forecast,
    rejectionRateBps,
    capsBinding,
    horizonDays,
    notes,
  };
}

/** One-line-per-field human summary; unknowns render as "unknown", never 0. */
export function formatPolicyOptimization(o: SponsorshipPolicyOptimization): string {
  // Round 25: refuse to render a tampered/foreign optimization
  // (invented action, negative cap, appliesAutomatically flipped).
  if (o === null || typeof o !== 'object' || !Array.isArray(o.recommendations)) {
    throw new ValidationError('formatPolicyOptimization expects an optimization object.');
  }
  if (o.appliesAutomatically !== false || o.requiresOwnerApproval !== true) {
    throw new ValidationError(
      'optimization safety flags are not appliesAutomatically=false / requiresOwnerApproval=true; refusing to render it.',
    );
  }
  // Consistency guard (bug-hunt round 2): empty/duplicate-field
  // lists, action contradicting current/recommended (tighten that
  // raises, keep with a different recommended, unknown-confidence
  // with a value), delta mismatch, wrong unit for the field, and
  // above-uint256 figures all rendered as fact.
  if (o.recommendations.length === 0 || o.recommendations.length > 5) {
    throw new ValidationError('optimization recommendations must name 1..5 fields; refusing to render it.');
  }
  const seenFields = new Set<string>();
  for (const r of o.recommendations) {
    if (
      r === null || typeof r !== 'object' ||
      !['maxSpendPerTx', 'perUserCap', 'dailySpendLimit', 'dailyTxLimit', 'sponsorBudget'].includes(r.field) ||
      seenFields.has(r.field) ||
      !['tighten', 'raise', 'keep', 'unknown'].includes(r.action) ||
      (r.current !== null && (typeof r.current !== 'bigint' || r.current < 0n || r.current > MAX_UINT256)) ||
      (r.recommended !== null && (typeof r.recommended !== 'bigint' || r.recommended <= 0n || r.recommended > MAX_UINT256)) ||
      // Rendered-field guard (A-Z S1): unit/confidence/currentUnlimited
      // were rendered verbatim, so a tampered object could print an
      // invented unit/confidence or 'unlimited' beside a finite cap.
      !['wei', 'count'].includes(r.unit) ||
      (r.field === 'dailyTxLimit') !== (r.unit === 'count') ||
      !['high', 'medium', 'low', 'unknown'].includes(r.confidence) ||
      typeof r.currentUnlimited !== 'boolean' ||
      (r.currentUnlimited && r.current !== null) ||
      // Action/direction consistency, mirroring push(): tighten
      // sets a finite cap below current (or where unlimited), raise
      // exceeds a finite current, keep recommends nothing, unknown
      // claims no direction (value only when current is unknown).
      (r.action === 'tighten' &&
        (r.recommended === null ||
          (!r.currentUnlimited && (r.current === null || r.recommended >= r.current)))) ||
      (r.action === 'raise' &&
        (r.recommended === null || r.current === null || r.currentUnlimited ||
          r.recommended <= r.current)) ||
      (r.action === 'keep' && r.recommended !== null) ||
      (r.action === 'unknown' && r.recommended !== null &&
        (r.current !== null || r.currentUnlimited)) ||
      (r.recommended === null && r.confidence !== 'unknown' && r.action === 'unknown') ||
      // delta is recommended - current when both finite, else null.
      (r.delta !==
        (r.recommended !== null && r.current !== null
          ? r.recommended - r.current
          : null))
    ) {
      throw new ValidationError('optimization contains a malformed recommendation; refusing to render it.');
    }
    seenFields.add(r.field);
  }
  const lines = o.recommendations.map((r) => {
    const cur = r.currentUnlimited ? 'unlimited' : r.current === null ? 'unknown' : r.current.toString();
    const rec = r.recommended === null ? '-' : r.recommended.toString();
    return `${r.field}: ${r.action} current=${cur} recommended=${rec} (${r.unit}, confidence=${r.confidence})`;
  });
  return [...lines, 'recommendation-only: owner approval required, nothing applied'].join('\n');
}
