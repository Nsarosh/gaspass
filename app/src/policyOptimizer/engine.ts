/**
 * policyOptimizer/engine.ts — Smart Sponsorship Policy Optimizer (FEATURE 1).
 *
 * Pure, off-chain recommendation engine. It reads ONLY values the dashboard
 * already loads through the adapter seam (policy, budget, quota, utilization
 * series) and returns recommendations + projections + risk indicators.
 *
 * It NEVER changes a policy: there is no write path here, no wallet, no
 * contract call. The screen presents the output as a draft the sponsor may
 * Apply (demo-only, local draft) or Reject. Applying is a UI action only.
 *
 * Measured vs estimate — the distinction is load-bearing and is carried on
 * every output value (`basis`):
 * - MEASURED: a value read from the adapter (current policy caps, budget
 *   totals, quota, utilization aggregates over the observed days).
 * - ESTIMATE: anything derived by projecting the observed run-rate forward
 *   (30-day spend, runway, and every recommended cap — each recommendation
 *   is a run-rate derivation, never a measurement).
 * - In live mode the utilization series has no source (no indexer), so the
 *   series is null and every run-rate recommendation / projection is
 *   returned as unavailable — never invented. Current-policy and budget
 *   risks that need only live reads are still computed.
 *
 * Safety properties (pinned by engine.test.ts, incl. fuzz):
 * - Recommendations only ever TIGHTEN (recommended <= current, or a cap
 *   where current is unlimited/0). The engine never loosens a cap.
 * - The recommended sponsor budget never drops below spent + reserved
 *   quota (the queried user's remaining quota is worst-case exposure
 *   already committed to them).
 * - Spend-cap recommendations (maxSpendPerTx, dailySpendLimit,
 *   perUserCap) are capped at the finite sponsor budget: a cap above
 *   the total budget could never bind, so recommending one would be
 *   misleading even though the on-chain budget check would still
 *   enforce the real limit. The cap is noted in the recommendation's
 *   `why` whenever it applies.
 * - maxGasPerTx is never changed by this engine: no gas price is measured
 *   anywhere in the dashboard, so no spend-derived gas bound would be
 *   honest. The gas floors (VALIDATION_GAS_FLOOR 300k / POST_OP_GAS_FLOOR
 *   650k, Finding 2) are enforced on-chain at validation; the optimizer
 *   does not second-guess them.
 * - All arithmetic is exact BigInt. No floats touch money. PHRS labels
 *   round half-up to 4 decimals, the same rule as src/format.ts.
 *
 * No new contract: the optimizer is advisory only, so no on-chain code
 * is needed and none is added. Gas overhead: none.
 */

import type { Budget, Policy, Quota, UtilizationPoint } from '../adapter';

export type Basis = 'measured' | 'estimate';
export type RiskLevel = 'high' | 'medium' | 'low' | 'info';

/** One recommended (or explicitly unchanged) policy field. */
export interface Recommendation {
  /** Policy field name, e.g. 'maxSpendPerTx'. */
  field: string;
  label: string;
  /** Current on-chain value; null when the field is unlimited/0. */
  currentRaw: bigint | null;
  /** Recommended value; null when no change is recommended. */
  recommendedRaw: bigint | null;
  currentLabel: string;
  recommendedLabel: string;
  change: 'tighten' | 'unchanged';
  /** 'measured' for the current value; recommendations are always 'estimate'. */
  basis: Basis;
  /** Plain-language reason, citing the measured inputs it rests on. */
  why: string;
}

export interface Risk {
  level: RiskLevel;
  title: string;
  detail: string;
  basis: Basis;
}

export interface Projections {
  days: number;
  totalSpendWei: bigint;
  totalTx: number;
  totalRejected: number;
  meanDailySpendWei: bigint;
  /** Mean settled cost per included tx; null when no tx was observed. */
  meanCostPerTxWei: bigint | null;
  maxDailySpendWei: bigint;
  maxDailyTx: number;
  /** ESTIMATE: mean daily spend x 30. */
  projected30dSpendWei: bigint;
  /** ESTIMATE: mean daily tx x 30, rounded up. */
  projected30dTx: number;
  /** ESTIMATE: whole days of `available` budget left at the mean run-rate; null when unlimited / no spend. */
  runwayDays: number | null;
  /** MEASURED: spent / total in basis points; null when the budget is unlimited. */
  budgetUtilizationBp: number | null;
  /** ESTIMATE: (spent + projected 30d) / total in basis points; null when unlimited. */
  projectedBudgetUtilizationBp: number | null;
  /** MEASURED: rejected / (tx + rejected) in basis points. */
  rejectionRateBp: number;
}

export interface OptimizerInput {
  policy: Policy;
  budget: Budget;
  quota: Quota;
  /** Null in live mode (no indexer) — run-rate output is then unavailable. */
  series: UtilizationPoint[] | null;
  /** 'demo' | 'live' — labels the provenance of the series in the output. */
  seriesSource: 'demo' | 'live';
  seriesUnavailableReason?: string;
}

export interface OptimizerAnalysis {
  recommendations: Recommendation[];
  risks: Risk[];
  /** Null when no utilization series is available. */
  projections: Projections | null;
  seriesDays: number;
  seriesAvailable: boolean;
  /** Human-readable provenance note for the series / projections. */
  seriesNote: string;
  hasTightening: boolean;
}

/* ---- tuning constants (documented, not magic) ----------------------- */
/** Projection horizon in days. */
export const PROJECTION_DAYS = 30;
/** Per-tx cap: 2.00x the measured mean settled cost per tx. */
export const PER_TX_SAFETY_BP = 200;
/** Daily caps: 1.25x the busiest observed day. */
export const DAILY_HEADROOM_BP = 125;
/** Per-user cap: 2.00x what this user has cumulatively spent. */
export const PER_USER_MULT_BP = 200;
/** Budget right-size: 1.10x (measured spend + 30-day projection). */
export const BUDGET_HEADROOM_BP = 110;
/** PHRS recommendations are ceiled to 0.01 PHRS for readability. */
export const ROUND_WEI = 10n ** 16n;
/** Assumed gas price (1 gwei) used ONLY for the maxGasPerTx consistency
 *  note. It is an assumption, never a measurement, and is labelled as
 *  such wherever it appears. */
export const ASSUMED_GAS_PRICE_WEI = 1_000_000_000n;

const UNLIMITED = 2n ** 256n - 1n;

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** value * bp / 100, rounded up (conservative for a cap). */
function mulBpCeil(value: bigint, bp: number): bigint {
  return ceilDiv(value * BigInt(bp), 100n);
}

function ceilToStep(value: bigint, step: bigint): bigint {
  return ceilDiv(value, step) * step;
}

/**
 * Cap a recommended spend cap at the finite sponsor budget (when the
 * budget is finite). A per-tx / daily / per-user cap above the total
 * budget could never bind — the on-chain budget check would stop spend
 * first — so recommending one would mislead the sponsor. Returns the
 * (possibly capped) value and whether the cap applied, so the caller
 * can say so in the recommendation's `why`.
 */
function capAtBudget(value: bigint, budget: Budget): { value: bigint; capped: boolean } {
  if (!budget.unlimited && budget.total > 0n && value > budget.total) {
    return { value: budget.total, capped: true };
  }
  return { value, capped: false };
}

function clampNote(budget: Budget): string {
  return (
    ` Capped at the sponsor budget (${formatWeiExact(budget.total)}): ` +
    `a cap above the total budget could never bind — the on-chain budget check would stop spend first.`
  );
}

/**
 * wei -> "1.2345 PHRS", half-up to 4 decimals in exact BigInt arithmetic
 * (same rule as src/format.ts `formatWei`; duplicated here so this module
 * stays dependency-free and runnable under plain `node` for tests).
 */
export function formatWeiExact(value: bigint): string {
  if (value === UNLIMITED) return 'Unlimited';
  // Sign- and dust-safe (R2-S1, same rule as src/format.ts formatWei):
  // the previous form rendered -1.5 PHRS as "-1.-4999 PHRS" (negative
  // BigInt remainder fed into the fraction) and any nonzero dust below
  // 0.00005 PHRS as "0 PHRS", hiding both sign and existence.
  const step = 10n ** 14n;
  const magnitude = value < 0n ? -value : value;
  const roundedMagnitude = ((magnitude + step / 2n) / step) * step;
  if (roundedMagnitude === 0n && value !== 0n) {
    return value > 0n ? '<0.0001 PHRS' : '>-0.0001 PHRS';
  }
  const whole = roundedMagnitude / 10n ** 18n;
  const frac = roundedMagnitude % 10n ** 18n;
  const sign = value < 0n ? '-' : '';
  if (frac === 0n) return `${sign}${whole.toString()} PHRS`;
  const frac4 = (frac / 10n ** 14n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${sign}${whole.toString()}.${frac4} PHRS`;
}

/** A utilization point is usable only with non-negative bigint spend and
 *  non-negative safe-integer counts (R2-S1). Adapter/indexer data is
 *  untrusted: a negative spend or NaN count previously flowed into
 *  projections (negative runway, NaN totals, negative rejection rate)
 *  presented as measured fact. Invalid series => unavailable, never
 *  silently repaired or averaged in. */
function isValidSeries(series: UtilizationPoint[]): boolean {
  return series.every(
    (pt) =>
      pt !== null &&
      typeof pt === 'object' &&
      typeof pt.spentWei === 'bigint' &&
      pt.spentWei >= 0n &&
      Number.isSafeInteger(pt.txCount) &&
      pt.txCount >= 0 &&
      Number.isSafeInteger(pt.rejectedCount) &&
      pt.rejectedCount >= 0,
  );
}

function formatCap(value: bigint, unit: 'phrs' | 'gas' | 'count'): string {
  if (value === 0n) return 'Unlimited';
  if (unit === 'phrs') return formatWeiExact(value);
  if (unit === 'gas') return `${value.toString()} gas`;
  return value.toString();
}

function isUnlimitedCap(value: bigint): boolean {
  return value === 0n;
}

export function analyzePolicy(input: OptimizerInput): OptimizerAnalysis {
  const { policy, budget, quota } = input;
  const seriesInvalid =
    input.series !== null && input.series.length > 0 && !isValidSeries(input.series);
  const series = seriesInvalid ? null : input.series;
  const recommendations: Recommendation[] = [];
  const risks: Risk[] = [];

  const pushRec = (
    field: string,
    label: string,
    currentRaw: bigint,
    recommendedRaw: bigint | null,
    unit: 'phrs' | 'gas' | 'count',
    why: string,
  ): void => {
    const tighten =
      recommendedRaw !== null &&
      recommendedRaw > 0n &&
      (isUnlimitedCap(currentRaw) || recommendedRaw < currentRaw);
    recommendations.push({
      field,
      label,
      currentRaw: isUnlimitedCap(currentRaw) ? null : currentRaw,
      recommendedRaw: tighten ? recommendedRaw : null,
      currentLabel: formatCap(currentRaw, unit),
      recommendedLabel:
        tighten && recommendedRaw !== null
          ? formatCap(recommendedRaw, unit)
          : 'No change — current is already tighter',
      change: tighten ? 'tighten' : 'unchanged',
      basis: 'estimate',
      why,
    });
  };

  /* ---- measured aggregates (only when a series exists) -------------- */
  let projections: Projections | null = null;
  if (series !== null && series.length > 0) {
    const days = series.length;
    const totalSpend = series.reduce((a, p) => a + p.spentWei, 0n);
    const totalTx = series.reduce((a, p) => a + p.txCount, 0);
    const totalRejected = series.reduce((a, p) => a + p.rejectedCount, 0);
    const maxDailySpend = series.reduce((a, p) => (p.spentWei > a ? p.spentWei : a), 0n);
    const maxDailyTx = series.reduce((a, p) => Math.max(a, p.txCount), 0);
    const meanDailySpend = totalSpend / BigInt(days);
    const meanCostPerTx = totalTx > 0 ? totalSpend / BigInt(totalTx) : null;
    const projected30dSpend = meanDailySpend * BigInt(PROJECTION_DAYS);
    const projected30dTx = Math.ceil((totalTx / days) * PROJECTION_DAYS);
    const runwayDays =
      budget.unlimited || budget.available === UNLIMITED || meanDailySpend === 0n
        ? null
        : Number(budget.available / meanDailySpend);
    const budgetUtilizationBp = budget.unlimited || budget.total === 0n
      ? null
      : Number((budget.spent * 10000n) / budget.total);
    const projectedBudgetUtilizationBp =
      budgetUtilizationBp === null
        ? null
        : Number(((budget.spent + projected30dSpend) * 10000n) / budget.total);
    const rejectionRateBp =
      totalTx + totalRejected === 0 ? 0 : Math.round((totalRejected * 10000) / (totalTx + totalRejected));
    projections = {
      days,
      totalSpendWei: totalSpend,
      totalTx,
      totalRejected,
      meanDailySpendWei: meanDailySpend,
      meanCostPerTxWei: meanCostPerTx,
      maxDailySpendWei: maxDailySpend,
      maxDailyTx,
      projected30dSpendWei: projected30dSpend,
      projected30dTx,
      runwayDays,
      budgetUtilizationBp,
      projectedBudgetUtilizationBp,
      rejectionRateBp,
    };

    /* ---- run-rate recommendations (all ESTIMATE) -------------------- */
    if (meanCostPerTx !== null && meanCostPerTx > 0n) {
      const raw = ceilToStep(mulBpCeil(meanCostPerTx, PER_TX_SAFETY_BP), ROUND_WEI);
      const { value: candidate, capped } = capAtBudget(raw, budget);
      pushRec(
        'maxSpendPerTx',
        'Max spend per transaction',
        policy.maxSpendPerTx,
        candidate,
        'phrs',
        `Measured mean settled cost is ${formatWeiExact(meanCostPerTx)} per tx over ${days} days; ` +
          `2.00x headroom still covers every observed tx on average while cutting the worst-case ` +
          `per-tx exposure. Never loosened: recommended only when below the current cap.` +
          (capped ? clampNote(budget) : ''),
      );
    }
    if (maxDailySpend > 0n) {
      const raw = ceilToStep(mulBpCeil(maxDailySpend, DAILY_HEADROOM_BP), ROUND_WEI);
      const { value: candidate, capped } = capAtBudget(raw, budget);
      pushRec(
        'dailySpendLimit',
        'Daily spend limit',
        policy.dailySpendLimit,
        candidate,
        'phrs',
        `Busiest observed day spent ${formatWeiExact(maxDailySpend)} (measured, ${days} days); ` +
          `1.25x headroom absorbs a busier-than-observed day without raising the cap above today.` +
          (capped ? clampNote(budget) : ''),
      );
    }
    if (maxDailyTx > 0) {
      const candidate = ceilDiv(BigInt(maxDailyTx) * BigInt(DAILY_HEADROOM_BP), 100n);
      pushRec(
        'dailyTxLimit',
        'Daily transaction limit',
        policy.dailyTxLimit,
        candidate,
        'count',
        `Busiest observed day had ${maxDailyTx} transactions (measured, ${days} days); ` +
          `1.25x headroom (${candidate.toString()} tx/day) absorbs a busier day.`,
      );
    }
    if (quota.userSpent > 0n) {
      const raw = ceilToStep(mulBpCeil(quota.userSpent, PER_USER_MULT_BP), ROUND_WEI);
      const { value: candidate, capped } = capAtBudget(raw, budget);
      pushRec(
        'perUserCap',
        'Per-user cap',
        policy.perUserCap,
        candidate,
        'phrs',
        `This user has cumulatively spent ${formatWeiExact(quota.userSpent)} (measured); ` +
          `2.00x that spend caps this user's total exposure while leaving room to double their use.` +
          (capped ? clampNote(budget) : ''),
      );
    }
    if (meanDailySpend > 0n) {
      const need = budget.spent + budget.reservedForQueriedUser;
      const candidate = ceilToStep(
        mulBpCeil(budget.spent + projected30dSpend, BUDGET_HEADROOM_BP) > need
          ? mulBpCeil(budget.spent + projected30dSpend, BUDGET_HEADROOM_BP)
          : need,
        ROUND_WEI,
      );
      pushRec(
        'sponsorBudget',
        'Sponsor budget',
        policy.sponsorBudget,
        candidate,
        'phrs',
        `Measured spend ${formatWeiExact(budget.spent)} plus the 30-day run-rate projection ` +
          `(${formatWeiExact(projected30dSpend)}, estimate) with 10% headroom. The recommendation ` +
          `never drops below spent + reserved quota (${formatWeiExact(need)}), so the queried ` +
          `user's committed quota stays funded. Right-sizing only — a rising run-rate would ` +
          `need the budget raised again.`,
      );
    }
  }

  /* ---- maxGasPerTx: never changed by this engine -------------------- */
  recommendations.push({
    field: 'maxGasPerTx',
    label: 'Max gas per transaction',
    currentRaw: policy.maxGasPerTx,
    recommendedRaw: null,
    currentLabel: formatCap(policy.maxGasPerTx, 'gas'),
    recommendedLabel: 'No change — not derived from spend data',
    change: 'unchanged',
    basis: 'measured',
    why:
      'No gas price is measured anywhere in the dashboard, so no spend-derived gas bound ' +
      'would be honest. The on-chain floors (validation 300,000 / postOp 650,000 gas, ' +
      'Finding 2) already reject under-declared UserOps at validation; the optimizer does ' +
      'not second-guess them.',
  });

  /* ---- risks -------------------------------------------------------- */
  if (projections !== null) {
    if (projections.budgetUtilizationBp !== null) {
      const pct = (projections.budgetUtilizationBp / 100).toFixed(2);
      if (projections.budgetUtilizationBp >= 9000) {
        risks.push({
          level: 'high',
          title: 'Budget nearly exhausted',
          detail: `${pct}% of the sponsor budget is spent (measured). At the current run-rate the remaining budget lasts ${projections.runwayDays ?? '—'} days (estimate).`,
          basis: 'measured',
        });
      } else if (projections.budgetUtilizationBp >= 7000) {
        risks.push({
          level: 'medium',
          title: 'Budget over 70% spent',
          detail: `${pct}% of the sponsor budget is spent (measured). Remaining runway is about ${projections.runwayDays ?? '—'} days at the current run-rate (estimate).`,
          basis: 'measured',
        });
      }
    }
    if (projections.runwayDays !== null && projections.runwayDays < 30) {
      risks.push({
        level: projections.runwayDays < 7 ? 'high' : 'medium',
        title: `Budget runway under 30 days (${projections.runwayDays} days)`,
        detail: `At the measured mean daily spend of ${formatWeiExact(projections.meanDailySpendWei)}, the available budget covers about ${projections.runwayDays} days (estimate — assumes the run-rate holds).`,
        basis: 'estimate',
      });
    }
    if (projections.rejectionRateBp >= 1000) {
      risks.push({
        level: 'medium',
        title: `High rejection rate (${(projections.rejectionRateBp / 100).toFixed(1)}%)`,
        detail: `${projections.totalRejected} of ${projections.totalTx + projections.totalRejected} attempts were rejected over ${projections.days} days (measured). Tightening caps further would raise this rate — check the rejection reasons before applying.`,
        basis: 'measured',
      });
    }
    if (projections.days < 7) {
      risks.push({
        level: 'info',
        title: `Short utilization history (${projections.days} day${projections.days === 1 ? '' : 's'})`,
        detail: `Projections and run-rate recommendations rest on only ${projections.days} day${projections.days === 1 ? '' : 's'} of measured data — a 30-day projection from such a short sample is less reliable. Treat the estimates as provisional until more history accumulates.`,
        basis: 'estimate',
      });
    }
  } else {
    risks.push({
      level: 'info',
      title: 'No utilization history — run-rate output unavailable',
      detail: seriesInvalid
        ? 'The utilization series contained invalid points (negative spend or non-integer/negative counts) and was rejected whole: projections from corrupt data would be fabrication, so run-rate output is withheld.'
        : (input.seriesUnavailableReason ??
        'No utilization series is available for this policy, so 30-day projections and run-rate recommendations are withheld rather than estimated from nothing.'),
      basis: 'measured',
    });
  }

  if (!budget.unlimited && budget.available === 0n && budget.total > 0n) {
    risks.push({
      level: 'high',
      title: 'No budget available',
      detail: 'Available budget (total − spent − reserved, measured) is 0. No further sponsored spend is possible under this policy until the budget is raised.',
      basis: 'measured',
    });
  }
  if (policy.dailySpendLimit > 0n && quota.dailySpent > 0n) {
    const usedBp = Number((quota.dailySpent * 10000n) / policy.dailySpendLimit);
    if (usedBp >= 8000) {
      risks.push({
        level: 'medium',
        title: `Daily spend ${(usedBp / 100).toFixed(0)}% used`,
        detail: `The queried user has spent ${formatWeiExact(quota.dailySpent)} of a ${formatWeiExact(policy.dailySpendLimit)} daily limit today (measured).`,
        basis: 'measured',
      });
    }
  }
  if (policy.dailyTxLimit > 0n && quota.dailyTxCount > 0n) {
    const usedBp = Number((quota.dailyTxCount * 10000n) / policy.dailyTxLimit);
    if (usedBp >= 8000) {
      risks.push({
        level: 'medium',
        title: `Daily tx count ${(usedBp / 100).toFixed(0)}% used`,
        detail: `The queried user has made ${quota.dailyTxCount.toString()} of ${policy.dailyTxLimit.toString()} allowed transactions today (measured).`,
        basis: 'measured',
      });
    }
  }
  if (policy.perUserCap > 0n && quota.combinedRemaining < policy.perUserCap / 10n) {
    risks.push({
      level: 'medium',
      title: 'User quota nearly exhausted',
      detail: `Combined remaining quota (${formatWeiExact(quota.combinedRemaining)}) is under 10% of the per-user cap (measured).`,
      basis: 'measured',
    });
  }
  if (quota.streamCancelled) {
    risks.push({
      level: 'high',
      title: 'Linked stream is cancelled',
      detail: 'The stream is cancelled (terminal, R-1): accrued quota is forfeited and reads 0. Recommendations use base quota only; a cancelled stream contributes nothing.',
      basis: 'measured',
    });
  }
  // Policy lifecycle risks use the status on the policy struct itself.
  if (policy.status === 'PAUSED' || policy.status === 'REVOKED') {
    risks.push({
      level: 'high',
      title: `Policy is ${policy.status}`,
      detail: 'A paused or revoked policy sponsors nothing. Recommendations are moot until the policy is active again.',
      basis: 'measured',
    });
  }
  if (risks.length === 0) {
    risks.push({
      level: 'low',
      title: 'No material risk detected',
      detail: 'Budget, runway, daily limits and quota are all within the thresholds checked by this optimizer (measured inputs; run-rate thresholds are estimates where noted).',
      basis: 'measured',
    });
  }

  const seriesNote = seriesInvalid
    ? 'Projections unavailable: the utilization series contained invalid points (negative spend or non-integer/negative counts) and was rejected whole rather than averaged in.'
    : series !== null
      ? input.seriesSource === 'demo'
        ? `Projections are ESTIMATES computed from DEMO sample data (${series.length} days) — not live chain measurements.`
        : `Projections are ESTIMATES computed from the measured ${series.length}-day utilization series.`
      : (input.seriesUnavailableReason ??
        'Projections unavailable: no utilization history (live mode has no indexer).');

  return {
    recommendations,
    risks,
    projections,
    seriesDays: series?.length ?? 0,
    seriesAvailable: series !== null && series.length > 0,
    seriesNote,
    hasTightening: recommendations.some((r) => r.change === 'tighten'),
  };
}
