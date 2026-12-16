/**
 * forecast.ts — sponsorship runway / budget forecast (pure, offline).
 *
 * Best-in-class sponsorship platforms treat gas as a forecastable budget
 * line: Alchemy Gas Manager alerts billing admins at 50/75/90/100% of a
 * sponsorship limit and exposes per-policy usage stats; Pimlico exposes
 * an off-chain quote before an op is sent. GasPass already had the
 * per-op quote (`computeWorstCaseCost`), policy simulation, quota
 * explainability, and a dashboard water-level panel — but no SDK-side
 * answer to the sponsor's operational question: "at the current burn,
 * when does this deposit run out, how many ops are left, which budget
 * alert fires next, and how much must I top up to survive N days?"
 * This module is that answer.
 *
 * Honesty rules (same discipline as simulate.ts / explain.ts):
 * - Pure arithmetic on caller-supplied figures. No RPC, no signing, no
 *   spending, no invented balances. Unknown inputs stay `null` in the
 *   result — never rendered as zero.
 * - The forecast is a LINEAR extrapolation of observed/planned burn.
 *   It is not a guarantee: gas price, op mix, and traffic changes move
 *   the real exhaustion time. `confidence` and `notes` say so.
 * - Rounding is conservative for the sponsor: burn rates and mean cost
 *   round UP (ceil), runway and ops-remaining round DOWN (floor), so
 *   the forecast never overstates how long money lasts.
 * - Reserved wei (committed to in-flight reservations) is subtracted
 *   from available wei before any projection; if reservations exceed
 *   the balance the result is `exhausted` with `overReserved: true`,
 *   not a negative balance.
 */
import { ValidationError } from './errors.js';
import {
  MAX_UINT256,
  assertNoUnknownKeys,
  assertNonNegativeBigint,
  assertPositiveBigint,
  assertUint256Amount,
} from './validation.js';

/** Seconds in one day, as a bigint for runway and window arithmetic. */
export const SECONDS_PER_DAY = 86_400n;
/** Default budget-alert thresholds (bps), mirroring hosted Gas Manager practice. */
export const DEFAULT_ALERT_THRESHOLDS_BPS: readonly number[] = Object.freeze([5_000, 7_500, 9_000, 10_000]);

export interface SponsorshipSpendSample {
  /** Unix seconds when this sponsored op settled. Must be <= nowSeconds. */
  timestampSeconds: bigint;
  /** Actual settled cost of the op, wei. */
  costWei: bigint;
}

export interface ForecastSponsorshipRunwayInput {
  /** Spendable deposit/quota balance right now, wei. */
  availableWei: bigint;
  /** Wei already committed to in-flight reservations (default 0). */
  reservedWei?: bigint;
  /**
   * Original budget the balance is drawn from, wei. Enables utilization
   * and budget-alert computation. Omit if unknown (alerts stay empty,
   * utilization stays null — never guessed).
   */
  initialBudgetWei?: bigint;
  /** Settled spend history, any order. Enables observed-burn forecast. */
  samples?: readonly SponsorshipSpendSample[];
  /** Planned traffic, ops/day. With expectedCostPerOpWei, enables planned burn. */
  plannedOpsPerDay?: bigint;
  /** Expected cost per future op, wei (e.g. from computeWorstCaseCost). */
  expectedCostPerOpWei?: bigint;
  /** Current unix seconds. Required — forecasts are anchored, never wall-clock-guessed. */
  nowSeconds: bigint;
  /** Planning horizon, seconds. Enables requiredTopUpWei. */
  horizonSeconds?: bigint;
  /** Alert thresholds in bps of initialBudgetWei (default 50/75/90/100%). */
  alertThresholdsBps?: readonly number[];
}

export type RunwayStatus = 'exhausted' | 'critical' | 'warning' | 'healthy' | 'unknown';
export type RunwayBurnBasis = 'observed' | 'planned' | 'max(observed,planned)' | 'none';
export type RunwayConfidence = 'high' | 'medium' | 'low' | 'unknown';

export interface RunwayAlert {
  thresholdBps: number;
  crossed: boolean;
  /** Projected unix seconds when this threshold is crossed; null if unknown/already crossed. */
  projectedAtSeconds: bigint | null;
}

export interface SponsorshipRunwayForecast {
  status: RunwayStatus;
  confidence: RunwayConfidence;
  burnBasis: RunwayBurnBasis;
  /** availableWei - reservedWei, floored at 0. */
  effectiveAvailableWei: bigint;
  overReserved: boolean;
  sampleCount: number;
  /** nowSeconds - earliest sample; null with no samples. */
  observedWindowSeconds: bigint | null;
  totalObservedSpendWei: bigint | null;
  meanCostPerOpWei: bigint | null;
  medianCostPerOpWei: bigint | null;
  /** Nearest-rank p95 settled cost; null with no samples. */
  p95CostPerOpWei: bigint | null;
  observedBurnWeiPerDay: bigint | null;
  plannedBurnWeiPerDay: bigint | null;
  /** Burn actually used for projections (max of the two when both known). */
  burnWeiPerDay: bigint | null;
  /** Whole ops the effective balance still covers at the larger of mean/expected cost (never overstated). */
  opsRemaining: bigint | null;
  /** Seconds until effective balance reaches 0 at burnWeiPerDay. */
  runwaySeconds: bigint | null;
  projectedExhaustionAtSeconds: bigint | null;
  /** (initialBudget - effectiveAvailable) / initialBudget in bps, clamped 0..10000. */
  utilizationBps: number | null;
  alerts: RunwayAlert[];
  nextAlert: RunwayAlert | null;
  /** Extra wei needed to survive horizonSeconds at current burn; null without burn/horizon. */
  requiredTopUpWei: bigint | null;
  notes: string[];
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/**
 * Derived wei figures must stay inside uint256 (bug-hunt integration
 * 2026-12-16): every input is individually uint256-valid, but sums
 * and products (total observed spend, burn/day, required top-up)
 * could exceed MAX_UINT256 — a figure no on-chain deposit/cap field
 * can hold, which a caller feeding requiredTopUpWei into a funding
 * call would only discover as an overflow/revert. Refuse instead of
 * reporting an unrepresentable amount.
 */
function assertDerivedUint256(value: bigint, name: string): bigint {
  if (value > MAX_UINT256) {
    throw new ValidationError(
      `${name} exceeds uint256; the inputs describe amounts no on-chain field can hold, so no forecast figure is claimed.`,
    );
  }
  return value;
}

function validateThresholds(raw: readonly number[] | undefined): number[] {
  const list = raw === undefined ? DEFAULT_ALERT_THRESHOLDS_BPS : raw;
  if (!Array.isArray(list) || list.length === 0 || list.length > 64) {
    throw new ValidationError('alertThresholdsBps must be a non-empty array of at most 64 bps values.');
  }
  const seen = new Set<number>();
  for (const t of list) {
    if (!Number.isInteger(t) || t < 1 || t > 10_000) {
      throw new ValidationError('alertThresholdsBps entries must be integers in 1..10000.');
    }
    if (seen.has(t)) throw new ValidationError(`alertThresholdsBps contains duplicate threshold: ${t}.`);
    seen.add(t);
  }
  return [...list].sort((a, b) => a - b);
}

/**
 * Forecast sponsorship runway from a balance plus observed spend history
 * and/or a planned traffic rate. Pure and offline; see module header.
 */
export function forecastSponsorshipRunway(
  input: ForecastSponsorshipRunwayInput,
): SponsorshipRunwayForecast {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('forecastSponsorshipRunway input must be an object.');
  }
  // Round 25: a typo'd `reservdWei` was silently dropped, overstating
  // the effective balance and runway. Unknown keys refuse.
  assertNoUnknownKeys(input, 'forecastSponsorshipRunway input', [
    'availableWei', 'reservedWei', 'initialBudgetWei', 'samples',
    'plannedOpsPerDay', 'expectedCostPerOpWei', 'nowSeconds',
    'horizonSeconds', 'alertThresholdsBps',
  ]);
  const availableWei = assertUint256Amount(input.availableWei, 'availableWei');
  const reservedWei =
    input.reservedWei === undefined ? 0n : assertUint256Amount(input.reservedWei, 'reservedWei');
  const initialBudgetWei =
    input.initialBudgetWei === undefined
      ? null
      : assertUint256Amount(input.initialBudgetWei, 'initialBudgetWei', { positive: true });
  const nowSeconds = assertNonNegativeBigint(input.nowSeconds, 'nowSeconds');
  const horizonSeconds =
    input.horizonSeconds === undefined
      ? null
      : assertPositiveBigint(input.horizonSeconds, 'horizonSeconds');
  const plannedOpsPerDay =
    input.plannedOpsPerDay === undefined
      ? null
      : assertPositiveBigint(input.plannedOpsPerDay, 'plannedOpsPerDay');
  const expectedCostPerOpWei =
    input.expectedCostPerOpWei === undefined
      ? null
      : assertUint256Amount(input.expectedCostPerOpWei, 'expectedCostPerOpWei', { positive: true });
  const thresholds = validateThresholds(input.alertThresholdsBps);

  const notes: string[] = [
    'Linear extrapolation of burn; gas-price, op-mix, or traffic changes move the real exhaustion time.',
    'Burn and mean cost round up, runway and ops-remaining round down (never overstates remaining life).',
  ];

  const overReserved = reservedWei > availableWei;
  const effectiveAvailableWei = overReserved ? 0n : availableWei - reservedWei;
  if (reservedWei > 0n) notes.push('Reserved wei subtracted from available wei before projecting.');
  if (overReserved) notes.push('Reservations exceed the balance: effective balance is 0, not negative.');

  // ---- observed history -------------------------------------------------
  // Only `undefined` defaults: `samples: null` is malformed input,
  // not "no history" (bug-hunt 2026-12-16).
  const samples = input.samples === undefined ? [] : input.samples;
  if (!Array.isArray(samples)) throw new ValidationError('samples must be an array.');
  // Caller-array bound (bug-hunt round 2): samples are validated,
  // summed and sorted; an unbounded array is a memory/CPU amplifier.
  if (samples.length > 100_000) {
    throw new ValidationError(`samples has ${samples.length} entries, above the 100000-sample bound.`);
  }
  let totalObservedSpendWei: bigint | null = null;
  let observedWindowSeconds: bigint | null = null;
  let meanCostPerOpWei: bigint | null = null;
  let medianCostPerOpWei: bigint | null = null;
  let p95CostPerOpWei: bigint | null = null;
  let observedBurnWeiPerDay: bigint | null = null;

  if (samples.length > 0) {
    let earliest = nowSeconds;
    let total = 0n;
    const costs: bigint[] = [];
    for (const [i, s] of samples.entries()) {
      if (s === null || typeof s !== 'object' || Array.isArray(s)) {
        throw new ValidationError(`samples[${i}] must be an object { timestampSeconds, costWei }.`);
      }
      assertNoUnknownKeys(s, `samples[${i}]`, ['timestampSeconds', 'costWei']);
      const ts = assertNonNegativeBigint(s.timestampSeconds, `samples[${i}].timestampSeconds`);
      const cost = assertUint256Amount(s.costWei, `samples[${i}].costWei`);
      if (ts > nowSeconds) {
        throw new ValidationError(
          `samples[${i}].timestampSeconds (${ts}) is after nowSeconds (${nowSeconds}); future spend cannot be observed history.`,
        );
      }
      if (ts < earliest) earliest = ts;
      total += cost;
      costs.push(cost);
    }
    totalObservedSpendWei = assertDerivedUint256(total, 'totalObservedSpendWei');
    observedWindowSeconds = nowSeconds - earliest;
    meanCostPerOpWei = ceilDiv(total, BigInt(samples.length));
    const sorted = [...costs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const mid = Math.floor(sorted.length / 2);
    medianCostPerOpWei =
      sorted.length % 2 === 1 ? sorted[mid]! : ceilDiv(sorted[mid - 1]! + sorted[mid]!, 2n);
    // Nearest-rank p95: index ceil(0.95 * n) - 1, integer arithmetic only.
    const rank = Number(ceilDiv(BigInt(sorted.length) * 95n, 100n));
    p95CostPerOpWei = sorted[Math.max(0, rank - 1)]!;
    if (observedWindowSeconds > 0n) {
      observedBurnWeiPerDay = assertDerivedUint256(
        ceilDiv(total * SECONDS_PER_DAY, observedWindowSeconds),
        'observedBurnWeiPerDay',
      );
    } else {
      notes.push('All samples are at nowSeconds: observed window is zero, so no observed burn rate is claimed.');
    }
  }

  // ---- planned burn ------------------------------------------------------
  const plannedBurnWeiPerDay =
    plannedOpsPerDay !== null && expectedCostPerOpWei !== null
      ? assertDerivedUint256(plannedOpsPerDay * expectedCostPerOpWei, 'plannedBurnWeiPerDay')
      : null;
  if ((plannedOpsPerDay === null) !== (expectedCostPerOpWei === null)) {
    notes.push('Planned burn needs both plannedOpsPerDay and expectedCostPerOpWei; only one was supplied.');
  }

  let burnWeiPerDay: bigint | null = null;
  let burnBasis: RunwayBurnBasis = 'none';
  if (observedBurnWeiPerDay !== null && plannedBurnWeiPerDay !== null) {
    burnWeiPerDay =
      observedBurnWeiPerDay >= plannedBurnWeiPerDay ? observedBurnWeiPerDay : plannedBurnWeiPerDay;
    burnBasis = 'max(observed,planned)';
    notes.push('Both observed and planned burn known: projecting with the larger (conservative).');
  } else if (observedBurnWeiPerDay !== null) {
    burnWeiPerDay = observedBurnWeiPerDay;
    burnBasis = 'observed';
  } else if (plannedBurnWeiPerDay !== null) {
    burnWeiPerDay = plannedBurnWeiPerDay;
    burnBasis = 'planned';
  }

  // ---- projections --------------------------------------------------------
  // Conservative cost basis (A-Z S1): preferring a supplied
  // expectedCostPerOpWei below the observed mean overstated
  // opsRemaining against the sponsor's own settled history. Like
  // burn (max of observed/planned), ops use the larger known cost.
  const costPerOpForOps =
    expectedCostPerOpWei !== null && meanCostPerOpWei !== null
      ? expectedCostPerOpWei >= meanCostPerOpWei
        ? expectedCostPerOpWei
        : meanCostPerOpWei
      : (expectedCostPerOpWei ?? meanCostPerOpWei);
  const opsRemaining =
    costPerOpForOps !== null && costPerOpForOps > 0n
      ? effectiveAvailableWei / costPerOpForOps
      : null;
  if (costPerOpForOps === 0n) {
    // Zero observed mean cost: ops-remaining would be unbounded, so it
    // stays unknown (null) rather than a fabricated huge number.
    notes.push('Mean observed cost is zero: ops remaining is unbounded at that rate, so no ops count is claimed.');
  }

  let runwaySeconds: bigint | null = null;
  let projectedExhaustionAtSeconds: bigint | null = null;
  if (burnWeiPerDay !== null && burnWeiPerDay > 0n) {
    runwaySeconds = (effectiveAvailableWei * SECONDS_PER_DAY) / burnWeiPerDay;
    projectedExhaustionAtSeconds = nowSeconds + runwaySeconds;
  } else if (burnWeiPerDay === 0n) {
    notes.push('Observed burn is zero: runway is unbounded at the observed rate, so no exhaustion time is claimed.');
  }

  const requiredTopUpWei =
    burnWeiPerDay !== null && horizonSeconds !== null
      ? (() => {
          const needed = ceilDiv(burnWeiPerDay * horizonSeconds, SECONDS_PER_DAY);
          return assertDerivedUint256(
            needed > effectiveAvailableWei ? needed - effectiveAvailableWei : 0n,
            'requiredTopUpWei',
          );
        })()
      : null;

  // ---- utilization + alerts ------------------------------------------------
  let utilizationBps: number | null = null;
  const alerts: RunwayAlert[] = [];
  if (initialBudgetWei !== null && effectiveAvailableWei > initialBudgetWei) {
    // Round 25: balance above the stated initial budget means a
    // top-up or mismatched reads (different policy/block). Claiming
    // 0% utilization + healthy from those figures is false; budget
    // utilization and alerts stay unknown until the budget figure
    // is updated to include the top-up.
    notes.push(
      'Effective balance exceeds initialBudgetWei (top-up or mismatched reads): utilization and budget alerts are unknown, not 0%. Update initialBudgetWei to include any top-up.',
    );
  } else if (initialBudgetWei !== null) {
    const consumed =
      effectiveAvailableWei >= initialBudgetWei ? 0n : initialBudgetWei - effectiveAvailableWei;
    utilizationBps = Number((consumed * 10_000n) / initialBudgetWei);
    for (const thresholdBps of thresholds) {
      const crossed = utilizationBps >= thresholdBps;
      let projectedAtSeconds: bigint | null = null;
      if (!crossed && burnWeiPerDay !== null && burnWeiPerDay > 0n) {
        // Balance level at which this threshold is crossed.
        const balanceAtThreshold =
          (initialBudgetWei * BigInt(10_000 - thresholdBps)) / 10_000n;
        if (effectiveAvailableWei >= balanceAtThreshold) {
          projectedAtSeconds =
            nowSeconds +
            ((effectiveAvailableWei - balanceAtThreshold) * SECONDS_PER_DAY) / burnWeiPerDay;
        }
      }
      alerts.push({ thresholdBps, crossed, projectedAtSeconds });
    }
  } else {
    notes.push('initialBudgetWei not supplied: utilization and budget alerts are unknown, not zero.');
  }
  const nextAlert = alerts.find((a) => !a.crossed) ?? null;

  // ---- status + confidence --------------------------------------------------
  let status: RunwayStatus;
  if (effectiveAvailableWei === 0n) status = 'exhausted';
  else if (burnWeiPerDay === 0n && (utilizationBps === null || utilizationBps < 7_500))
    status = 'healthy';
  else if (runwaySeconds === null && utilizationBps === null) status = 'unknown';
  else if (
    (runwaySeconds !== null && runwaySeconds < SECONDS_PER_DAY) ||
    (utilizationBps !== null && utilizationBps >= 9_000)
  )
    status = 'critical';
  else if (
    (runwaySeconds !== null && runwaySeconds < 7n * SECONDS_PER_DAY) ||
    (utilizationBps !== null && utilizationBps >= 7_500)
  )
    status = 'warning';
  else if (runwaySeconds === null && burnWeiPerDay === 0n) status = 'healthy';
  else if (runwaySeconds === null) status = 'unknown';
  else status = 'healthy';

  let confidence: RunwayConfidence;
  if (burnBasis === 'none') confidence = 'unknown';
  else if (
    samples.length >= 30 &&
    observedWindowSeconds !== null &&
    observedWindowSeconds >= 7n * SECONDS_PER_DAY
  )
    confidence = 'high';
  else if (
    samples.length >= 7 &&
    observedWindowSeconds !== null &&
    observedWindowSeconds >= SECONDS_PER_DAY
  )
    confidence = 'medium';
  else confidence = 'low';
  if (confidence === 'low' && burnBasis !== 'none') {
    notes.push('Low confidence: thin history and/or planned-only burn. Re-forecast as settled samples accumulate.');
  }

  return {
    status,
    confidence,
    burnBasis,
    effectiveAvailableWei,
    overReserved,
    sampleCount: samples.length,
    observedWindowSeconds,
    totalObservedSpendWei,
    meanCostPerOpWei,
    medianCostPerOpWei,
    p95CostPerOpWei,
    observedBurnWeiPerDay,
    plannedBurnWeiPerDay,
    burnWeiPerDay,
    opsRemaining,
    runwaySeconds,
    projectedExhaustionAtSeconds,
    utilizationBps,
    alerts,
    nextAlert,
    requiredTopUpWei,
    notes,
  };
}

/** One-line human summary; unknown figures render as "unknown", never 0. */
export function formatRunwayForecast(f: SponsorshipRunwayForecast): string {
  // Round 25: never render a tampered/foreign forecast object as fact
  // (negative runway, >100% utilization, invented status).
  if (f === null || typeof f !== 'object') {
    throw new ValidationError('formatRunwayForecast expects a forecast object.');
  }
  // No raw echo of the rejected enum (bug-hunt round 2): a hostile
  // object's toString could throw or return a credential.
  if (!['exhausted', 'critical', 'warning', 'healthy', 'unknown'].includes(f.status)) {
    throw new ValidationError('forecast.status is not a known runway status.');
  }
  if (!['high', 'medium', 'low', 'unknown'].includes(f.confidence)) {
    throw new ValidationError('forecast.confidence is not a known confidence.');
  }
  if (!['observed', 'planned', 'max(observed,planned)', 'none'].includes(f.burnBasis)) {
    throw new ValidationError('forecast.burnBasis is not a known burn basis.');
  }
  if (f.opsRemaining !== null) {
    assertUint256Amount(f.opsRemaining, 'forecast.opsRemaining');
  }
  // runwaySeconds is a duration, not a wei amount (A-Z round 2):
  // the producer derives it as effectiveAvailableWei (<= uint256)
  // x SECONDS_PER_DAY / burnWeiPerDay (>= 1), so a near-uint256
  // balance at 1 wei/day legitimately yields a runway above
  // uint256 — capping it at uint256 made this formatter reject
  // forecastSponsorshipRunway's own output. The producer's exact
  // derived bound still refuses a tampered larger runway.
  if (
    f.runwaySeconds !== null &&
    (typeof f.runwaySeconds !== 'bigint' ||
      f.runwaySeconds < 0n ||
      f.runwaySeconds > MAX_UINT256 * SECONDS_PER_DAY)
  ) {
    throw new ValidationError(
      'forecast.runwaySeconds must be a non-negative bigint no greater than ' +
        'uint256 max x seconds-per-day, or null.',
    );
  }
  if (
    f.utilizationBps !== null &&
    (!Number.isInteger(f.utilizationBps) || f.utilizationBps < 0 || f.utilizationBps > 10_000)
  ) {
    throw new ValidationError(
      'forecast.utilizationBps must be an integer in 0..10000 or null.',
    );
  }
  // Consistency guard (A-Z S1): a tampered forecast could render
  // status=healthy beside 99% utilization, status=exhausted beside
  // a long runway, or a crossed alert as the "next" alert.
  if (
    (f.status === 'exhausted' && f.runwaySeconds !== null && f.runwaySeconds !== 0n) ||
    (f.status === 'healthy' &&
      ((f.utilizationBps !== null && f.utilizationBps >= 7_500) ||
        (f.runwaySeconds !== null && f.runwaySeconds < 7n * SECONDS_PER_DAY))) ||
    (f.status === 'critical' &&
      f.runwaySeconds !== null && f.runwaySeconds >= SECONDS_PER_DAY &&
      (f.utilizationBps === null || f.utilizationBps < 9_000)) ||
    (f.nextAlert !== null && typeof f.nextAlert === 'object' && f.nextAlert.crossed === true) ||
    !Array.isArray(f.alerts) || f.alerts.length > 64 ||
    f.alerts.some(
      (a) =>
        a === null || typeof a !== 'object' ||
        !Number.isInteger(a.thresholdBps) || a.thresholdBps < 1 || a.thresholdBps > 10_000 ||
        typeof a.crossed !== 'boolean' ||
        (a.projectedAtSeconds !== null &&
          (typeof a.projectedAtSeconds !== 'bigint' || a.projectedAtSeconds < 0n)),
    )
  ) {
    throw new ValidationError('forecast status/alerts contradict its figures; refusing to render it.');
  }
  // nextAlert is the first uncrossed alert (bug-hunt round 2): a
  // tampered forecast could name a later/nonexistent alert as next
  // while an earlier uncrossed threshold was already due.
  const firstUncrossed = f.alerts.find((a) => !a.crossed) ?? null;
  if (
    (firstUncrossed === null) !== (f.nextAlert === null) ||
    (firstUncrossed !== null && f.nextAlert !== null &&
      (firstUncrossed.thresholdBps !== f.nextAlert.thresholdBps ||
        firstUncrossed.projectedAtSeconds !== f.nextAlert.projectedAtSeconds))
  ) {
    throw new ValidationError('forecast.nextAlert contradicts its alerts; refusing to render it.');
  }
  if (f.nextAlert !== null) {
    const a = f.nextAlert;
    if (
      typeof a !== 'object' ||
      !Number.isInteger(a.thresholdBps) ||
      a.thresholdBps < 1 ||
      a.thresholdBps > 10_000 ||
      typeof a.crossed !== 'boolean' ||
      (a.projectedAtSeconds !== null &&
        (typeof a.projectedAtSeconds !== 'bigint' || a.projectedAtSeconds < 0n))
    ) {
      throw new ValidationError('forecast.nextAlert is malformed; refusing to render it.');
    }
  }
  // BigInt-exact centi-days (R2-S1): Number(runwaySeconds) loses
  // precision and switches to exponential notation for huge runways
  // (e.g. a near-uint256 balance at 1 wei/day), rendering a wrong or
  // unreadable day count. Truncation never overstates remaining life.
  const days =
    f.runwaySeconds === null
      ? 'unknown'
      : (() => {
          const centiDays = (f.runwaySeconds * 100n) / SECONDS_PER_DAY;
          return `${centiDays / 100n}.${(centiDays % 100n).toString().padStart(2, '0')} days`;
        })();
  const ops = f.opsRemaining === null ? 'unknown' : f.opsRemaining.toString();
  const util = f.utilizationBps === null ? 'unknown' : `${(f.utilizationBps / 100).toFixed(2)}%`;
  const next =
    f.nextAlert === null
      ? 'none'
      : `${f.nextAlert.thresholdBps / 100}%` +
        (f.nextAlert.projectedAtSeconds === null
          ? ' (time unknown)'
          : ` at ${f.nextAlert.projectedAtSeconds.toString()}`);
  return (
    `runway=${days} status=${f.status} confidence=${f.confidence} basis=${f.burnBasis} ` +
    `opsRemaining=${ops} utilization=${util} nextAlert=${next}`
  );
}
