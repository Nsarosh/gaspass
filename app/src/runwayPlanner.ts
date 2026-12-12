/**
 * runwayPlanner.ts — sponsor top-up / runway planning (pure, bigint-exact).
 *
 * A sponsor's real question is not "what is the deposit?" but "at my
 * expected volume and cost per op, how long does this last, and how
 * much must I add to cover N days?" This module answers it from two
 * independently-read ceilings that BOTH bind every sponsored op:
 *   1. budget available to the queried user (registry accounting), and
 *   2. the EntryPoint deposit (the physical backstop that actually pays).
 * The binding constraint is the smaller of the two; planning against
 * only one would overstate runway whenever the other is tighter.
 *
 * Honesty rules (same as runway.ts):
 * - If either ceiling is unread (null) the plan is UNKNOWN — a missing
 *   read is never treated as infinite or zero. The one exception is an
 *   explicitly unlimited budget (sponsorBudget = 0): then the deposit
 *   alone binds, and the plan says so.
 * - Cost per op and ops/day are the sponsor's own assumptions, passed
 *   in by the caller. This module never invents them; the UI pre-fills
 *   cost from the recorded settled-op mean and labels it as such.
 * - All money math is bigint wei. Days/ops are floors (whole units
 *   actually covered); the horizon shortfall is exact, never rounded
 *   down, so a stated top-up really covers the horizon.
 */

export type BindingConstraint = 'budget' | 'deposit' | 'equal' | 'deposit-unlimited-budget';

export interface RunwayPlanInput {
  /** Budget available to the queried user (wei); null = unread. */
  availableWei: bigint | null;
  /** True when the policy sets no global budget cap (sponsorBudget = 0). */
  budgetUnlimited: boolean;
  /** EntryPoint deposit (wei); null = unread. */
  depositWei: bigint | null;
  /** Sponsor's assumed volume. Must be a positive integer. */
  opsPerDay: bigint;
  /** Sponsor's assumed realised cost per op (wei). Must be > 0. */
  costPerOpWei: bigint;
  /** Planning horizon in days. Must be a positive integer. */
  horizonDays: bigint;
}

export interface RunwayPlan {
  status: 'known' | 'unknown';
  /** Why the plan is unknown; empty when known. */
  unknownReasons: string[];
  binding: BindingConstraint | null;
  /** min(available, deposit), or deposit alone when budget unlimited. */
  effectiveWei: bigint | null;
  dailyBurnWei: bigint | null;
  /** Whole ops the effective ceiling covers at the assumed cost. */
  opsCovered: bigint | null;
  /** Whole days at the assumed volume (floor). */
  fullDaysCovered: bigint | null;
  horizonCostWei: bigint | null;
  /** Exact extra wei needed to cover the horizon; 0n when covered. */
  topUpWei: bigint | null;
  coversHorizon: boolean | null;
}

const UNKNOWN = (reasons: string[]): RunwayPlan => ({
  status: 'unknown',
  unknownReasons: reasons,
  binding: null,
  effectiveWei: null,
  dailyBurnWei: null,
  opsCovered: null,
  fullDaysCovered: null,
  horizonCostWei: null,
  topUpWei: null,
  coversHorizon: null,
});

export function planRunway(input: RunwayPlanInput): RunwayPlan {
  const reasons: string[] = [];
  if (!input.budgetUnlimited && input.availableWei === null) {
    reasons.push('budget available to the queried user has not been read');
  }
  if (input.depositWei === null) {
    reasons.push('EntryPoint deposit has not been read');
  }
  if (input.availableWei !== null && input.availableWei < 0n) {
    reasons.push('budget read is negative, which cannot be planned against');
  }
  if (input.depositWei !== null && input.depositWei < 0n) {
    reasons.push('deposit read is negative, which cannot be planned against');
  }
  if (input.opsPerDay <= 0n) reasons.push('ops per day must be a positive whole number');
  if (input.costPerOpWei <= 0n) reasons.push('cost per op must be greater than zero');
  if (input.horizonDays <= 0n) reasons.push('horizon must be a positive whole number of days');
  if (reasons.length > 0) return UNKNOWN(reasons);

  const deposit = input.depositWei as bigint;
  let binding: BindingConstraint;
  let effective: bigint;
  if (input.budgetUnlimited) {
    binding = 'deposit-unlimited-budget';
    effective = deposit;
  } else {
    const available = input.availableWei as bigint;
    effective = available < deposit ? available : deposit;
    binding = available < deposit ? 'budget' : deposit < available ? 'deposit' : 'equal';
  }

  const dailyBurn = input.opsPerDay * input.costPerOpWei;
  const horizonCost = dailyBurn * input.horizonDays;
  const topUp = horizonCost > effective ? horizonCost - effective : 0n;
  return {
    status: 'known',
    unknownReasons: [],
    binding,
    effectiveWei: effective,
    dailyBurnWei: dailyBurn,
    opsCovered: effective / input.costPerOpWei,
    fullDaysCovered: effective / dailyBurn,
    horizonCostWei: horizonCost,
    topUpWei: topUp,
    coversHorizon: topUp === 0n,
  };
}

/**
 * Sensitivity rows: the same plan at half / assumed / double cost per
 * op. Half-cost uses ceiling division so the row never understates
 * cost (a 1-wei op halved is still 1 wei, not a free op).
 */
export interface SensitivityRow {
  label: string;
  costPerOpWei: bigint;
  fullDaysCovered: bigint | null;
  topUpWei: bigint | null;
}

export function sensitivityRows(input: RunwayPlanInput): SensitivityRow[] {
  const half = input.costPerOpWei > 0n ? (input.costPerOpWei + 1n) / 2n : input.costPerOpWei;
  const variants: { label: string; costPerOpWei: bigint }[] = [
    { label: 'Half the assumed cost', costPerOpWei: half },
    { label: 'Assumed cost', costPerOpWei: input.costPerOpWei },
    { label: 'Double the assumed cost', costPerOpWei: input.costPerOpWei * 2n },
  ];
  return variants.map((v) => {
    const plan = planRunway({ ...input, costPerOpWei: v.costPerOpWei });
    return {
      label: v.label,
      costPerOpWei: v.costPerOpWei,
      fullDaysCovered: plan.fullDaysCovered,
      topUpWei: plan.topUpWei,
    };
  });
}

/** Parse a positive whole-number field. Returns null on any junk. */
export function parsePositiveInt(raw: string, max: bigint): bigint | null {
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return null;
  const v = BigInt(s);
  if (v <= 0n || v > max) return null;
  return v;
}

/**
 * Parse a gwei amount ("680425", "0.5", "12.125") to exact wei.
 * Up to 9 fractional digits (1 gwei = 10^9 wei, so the 9th fractional
 * digit is 1 wei); more precision is rejected rather than silently
 * truncated. No sign, no exponent, no thousands separators.
 */
export function parseGweiToWei(raw: string): bigint | null {
  const s = raw.trim();
  const m = /^(\d+)(?:\.(\d{1,9}))?$/.exec(s);
  if (!m) return null;
  const whole = BigInt(m[1]) * 1_000_000_000n;
  const frac = m[2] ? BigInt(m[2].padEnd(9, '0')) : 0n;
  const wei = whole + frac;
  return wei > 0n ? wei : null;
}

/** Exact wei -> gwei decimal string (inverse of parseGweiToWei). */
export function weiToGweiString(wei: bigint): string {
  const whole = wei / 1_000_000_000n;
  const frac = wei % 1_000_000_000n;
  if (frac === 0n) return whole.toString();
  return `${whole.toString()}.${frac.toString().padStart(9, '0').replace(/0+$/, '')}`;
}

/** Mean of positive burn samples (floor), or null when none exist. */
export function meanBurnWei(samples: readonly bigint[]): bigint | null {
  const positive = samples.filter((b) => b > 0n);
  if (positive.length === 0) return null;
  return positive.reduce((a, b) => a + b, 0n) / BigInt(positive.length);
}
