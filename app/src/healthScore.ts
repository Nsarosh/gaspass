/**
 * healthScore.ts — Sponsor Safety Score, a HEURISTIC summary layer
 * (formula v1, published in the panel breakdown).
 *
 * Relationship to sponsorRisk.ts (the authoritative layer): the
 * sponsor-risk indicators carry NO numeric reputation score by policy,
 * and that policy is unchanged — this module does not add a score to
 * sponsorRisk, is not imported by it, and never overrides it. The
 * score here is a separate, explicitly-labelled heuristic that
 * summarises existing reads for orientation only; the per-indicator
 * levels above it in the Security Center remain authoritative. If any
 * sponsor-risk indicator is CRITICAL, this score is capped at 39 no
 * matter what the components sum to — a critical indicator is never
 * averaged away.
 *
 * Honesty rules:
 * - Existing reads only; a missing input makes its component (or part)
 *   UNKNOWN. The headline is ONE conservative number (user rule,
 *   2026-12-15: no range): unjudged points count as 0, never as
 *   assumed/full marks, and the coverage percentage beside the number
 *   states how much of the 100 could actually be judged. The
 *   breakdown names every unjudged part, so the single number can
 *   only understate — it is the old range's low (judged) end.
 * - Live + RPC disconnected/error or verification failed => UNKNOWN,
 *   no number at all.
 * - DEMO reads produce a DEMO-watermarked score that is not evidence.
 * - Weights/bands are judgement calls, disclosed in the breakdown;
 *   the breakdown (raw inputs + points) is the real information.
 * - Imported ONLY by the lazy Security Center route (via
 *   HealthScorePanel) so the eager index chunk pays nothing for it.
 */

export const HEALTH_SCORE_FORMULA_VERSION = 1;
/** Any critical indicator / hard flag caps the score here. */
export const HEALTH_SCORE_CRITICAL_CAP = 39;

export type HealthScoreState = 'LIVE' | 'PAUSED' | 'HALTED' | 'UNKNOWN' | 'DEMO';

export interface HealthScoreComponent {
  id: string;
  label: string;
  /** Points earned; null when the component could not be judged. */
  points: number | null;
  max: number;
  /** Raw input(s) + band applied, in words. */
  detail: string;
  flags: string[];
}

export interface HealthScore {
  formulaVersion: number;
  state: HealthScoreState;
  /** The one conservative score; null only when UNKNOWN (no number). */
  score: number | null;
  /** Share of the 100 points that could be judged, 0–100. */
  coveragePct: number;
  /** Points that could not be judged; counted as 0 in the score. */
  unjudgedPoints: number;
  cappedBy: string[];
  components: HealthScoreComponent[];
  limitations: string[];
}

/** Every field optional: omit/null what was not read. 0/false are
 *  observations and are judged as such. Caps use 0 = unlimited. */
export interface HealthScoreInput {
  source: 'live' | 'demo';
  /** RPC connection status; null = not checked yet. */
  connectionStatus: 'connected' | 'disconnected' | 'error' | null;
  /** VerificationState.verified; null = not read. Demo is never verified. */
  verified: boolean | null;
  /** Authoritative sponsor-risk overall level (sponsorRisk.ts). */
  riskOverallLevel: 'low' | 'moderate' | 'elevated' | 'critical' | 'unknown' | null;
  riskDrivers: readonly string[];
  budget: { total: bigint; available: bigint; unlimited: boolean } | null;
  policy: {
    active: boolean;
    maxSpendPerTx: bigint;
    perUserCap: bigint;
    dailySpendLimit: bigint;
    dailyTxLimit: bigint;
    txCountCap: bigint;
    expiry: bigint;
    allowedTargetsCount: number;
    allowedSelectorsCount: number;
  } | null;
  paymaster: { isLive: boolean; paused: boolean; deposit: bigint } | null;
  defender:
    | { state: 'unread' }
    | { state: 'absent' }
    | {
        state: 'present';
        halted: boolean;
        circuitBreakerTripped: boolean;
        globalSpendCap: bigint;
        spendRateThreshold: bigint;
        maxAttemptsPerWindow: bigint;
      };
  reservations:
    | readonly {
        status: string;
        shortfall: bigint;
        expiredUnswept: boolean;
        raceDetected: boolean;
        duplicateAttempt: boolean;
        settlementFailed: boolean;
      }[]
    | null;
  history:
    | readonly { status: string; totalCostWei: bigint }[]
    | null;
  nowSeconds: bigint;
}

const UNLIMITED = 2n ** 256n - 1n;
const finite = (v: bigint) => v > 0n && v < UNLIMITED;
/** a/b >= pct% ? — bigint-exact, no float money math. */
const atLeastPct = (a: bigint, b: bigint, pct: bigint) => a * 100n >= b * pct;

export const HEALTH_SCORE_LIMITATIONS: readonly string[] = [
  'Heuristic summary only — the sponsor-risk indicators above are authoritative; this number never overrides them.',
  'Weights and bands are judgement calls (formula v1), not natural laws; the breakdown is the real information.',
  'Single operator key (no multisig/timelock) and no external audit — neither is captured by this score.',
  'No public ERC-4337 bundler on Atlantic; native proof is 21 sponsored tx, sender delta 0 wei (see evidence badges).',
  'Protections span several units (paymaster, registry, defender, reservation); this scores one policy/unit view.',
  'Budget available is the queried-user view — other users\u2019 reservations are not subtracted.',
  'Validation/postOp gas split is not observable on-chain and is not used here.',
  'Testnet: PROS/PHRS carry no financial value; this is not a measure of financial risk or a safety guarantee.',
];

function unknown(id: string, label: string, max: number, why: string): HealthScoreComponent {
  return { id, label, points: null, max, detail: `UNKNOWN — ${why}`, flags: [] };
}

export function computeHealthScore(input: HealthScoreInput): HealthScore {
  const demo = input.source === 'demo';
  const halted =
    input.defender.state === 'present' &&
    (input.defender.halted || input.defender.circuitBreakerTripped);
  const paused = input.paymaster?.paused === true;

  // Hard gate: live without RPC or verification is UNKNOWN, no number.
  if (!demo && (input.connectionStatus !== 'connected' || input.verified !== true)) {
    const why =
      input.connectionStatus !== 'connected'
        ? `RPC ${input.connectionStatus ?? 'not checked'} — no live reads to score`
        : 'deployment verification has not passed — reads are not trusted as GasPass state';
    return {
      formulaVersion: HEALTH_SCORE_FORMULA_VERSION,
      state: 'UNKNOWN',
      score: null,
      coveragePct: 0,
      unjudgedPoints: 100,
      cappedBy: [],
      components: [unknown('gate', 'Live-read gate', 100, why)],
      limitations: [...HEALTH_SCORE_LIMITATIONS],
    };
  }

  const components: HealthScoreComponent[] = [];
  const cappedBy: string[] = [];

  // 1 — Budget headroom (20)
  if (!input.budget) {
    components.push(unknown('budget-headroom', 'Budget headroom', 20, 'budget not read'));
  } else if (input.budget.unlimited || input.budget.total === 0n) {
    components.push({
      id: 'budget-headroom', label: 'Budget headroom', points: 4, max: 20,
      detail: 'Unlimited budget — maximum sponsor exposure, low points by design',
      flags: ['UNLIMITED BUDGET'],
    });
  } else if (input.budget.available === 0n) {
    components.push({
      id: 'budget-headroom', label: 'Budget headroom', points: 0, max: 20,
      detail: 'Budget exhausted (available 0) — funds safe, service stopped; see state chip',
      flags: ['BUDGET EXHAUSTED'],
    });
  } else {
    const { available, total } = input.budget;
    const points = atLeastPct(available, total, 50n) ? 20
      : atLeastPct(available, total, 25n) ? 15
      : atLeastPct(available, total, 10n) ? 10 : 5;
    components.push({
      id: 'budget-headroom', label: 'Budget headroom', points, max: 20,
      detail: `available/total band (>=50% 20, >=25% 15, >=10% 10, >0% 5); available ${available} wei of ${total} wei (queried-user view)`,
      flags: [],
    });
  }

  // 2 — Caps configured (20)
  if (!input.policy) {
    components.push(unknown('caps', 'Caps configured', 20, 'policy not read'));
  } else {
    const p = input.policy;
    const checks: [string, boolean, number][] = [
      ['maxSpendPerTx finite', finite(p.maxSpendPerTx), 3],
      ['perUserCap finite', finite(p.perUserCap), 3],
      ['dailySpendLimit finite', finite(p.dailySpendLimit), 3],
      ['dailyTxLimit finite', finite(p.dailyTxLimit), 2],
      ['txCountCap finite', finite(p.txCountCap), 2],
      ['expiry set and in future', p.expiry > input.nowSeconds, 2],
      ['allowedTargets non-empty', p.allowedTargetsCount > 0, 3],
      ['allowedSelectors non-empty', p.allowedSelectorsCount > 0, 2],
    ];
    const missing = checks.filter((c) => !c[1]).map((c) => c[0]);
    components.push({
      id: 'caps', label: 'Caps configured',
      points: checks.reduce((s, c) => s + (c[1] ? c[2] : 0), 0), max: 20,
      detail: missing.length ? `Missing/unbounded: ${missing.join(', ')}` : 'All 8 caps finite/set',
      flags: missing.map((m) => `NO CAP: ${m}`),
    });
    if ((input.budget?.unlimited || input.budget?.total === 0n) && !finite(p.perUserCap)) {
      cappedBy.push('unlimited budget + unlimited perUserCap');
    }
  }

  // 3 — Deposit coverage (15): deposit vs min(remaining, 7×daily limit)
  if (!input.paymaster) {
    components.push(unknown('deposit', 'Deposit coverage', 15, 'paymaster not read'));
  } else if (!input.paymaster.isLive) {
    components.push({
      id: 'deposit', label: 'Deposit coverage', points: 0, max: 15,
      detail: 'Paymaster not live — deposit cannot serve sponsorship', flags: ['NOT LIVE'],
    });
  } else {
    const remaining = input.budget && !input.budget.unlimited ? input.budget.available : null;
    const daily7 = input.policy && finite(input.policy.dailySpendLimit)
      ? input.policy.dailySpendLimit * 7n : null;
    const denom = remaining !== null && daily7 !== null
      ? (remaining < daily7 ? remaining : daily7)
      : remaining ?? daily7;
    if (denom === null || denom === 0n) {
      components.push(unknown('deposit', 'Deposit coverage', 15,
        'remaining budget and daily limit both unlimited/unread — refusing to divide by infinity'));
    } else {
      const dep = input.paymaster.deposit;
      const points = dep >= denom ? 15 : dep * 2n >= denom ? 10 : dep * 10n >= denom ? 5 : 0;
      const flags: string[] = [];
      if (dep === 0n && input.policy?.active) {
        flags.push('ZERO DEPOSIT, ACTIVE POLICY');
        cappedBy.push('deposit 0 while policy ACTIVE');
      }
      components.push({
        id: 'deposit', label: 'Deposit coverage', points, max: 15,
        detail: `deposit ${dep} wei vs min(remaining budget, 7×dailySpendLimit) ${denom} wei (>=100% 15, >=50% 10, >=10% 5)`,
        flags,
      });
    }
  }

  // 4 — Defender / circuit breaker (15). Tripped/halted costs no
  // points (the breaker working is protection working); state chip
  // carries HALTED instead.
  if (input.defender.state === 'unread') {
    components.push(unknown('defender', 'Defender / circuit breaker', 15, 'defender not read'));
  } else if (input.defender.state === 'absent') {
    components.push({
      id: 'defender', label: 'Defender / circuit breaker', points: 0, max: 15,
      detail: 'Read completed: no defender configured', flags: ['NO DEFENDER'],
    });
  } else {
    const d = input.defender;
    const points = 4
      + (finite(d.globalSpendCap) ? 4 : 0)
      + (finite(d.spendRateThreshold) ? 4 : 0)
      + (finite(d.maxAttemptsPerWindow) ? 3 : 0);
    components.push({
      id: 'defender', label: 'Defender / circuit breaker', points, max: 15,
      detail: `configured 4 + globalSpendCap ${finite(d.globalSpendCap) ? 'finite 4' : 'unlimited/disabled 0'} + spendRateThreshold ${finite(d.spendRateThreshold) ? 'set 4' : 'disabled 0'} + maxAttemptsPerWindow ${finite(d.maxAttemptsPerWindow) ? 'set 3' : 'disabled 0'}${halted ? '; breaker HALTED/TRIPPED — see state chip, no points deducted' : ''}`,
      flags: halted ? ['HALTED/TRIPPED'] : [],
    });
  }

  // 5 — Reservation integrity (15), partial-UNKNOWN aware: sub-parts
  // that cannot be judged split off as UNKNOWN (counted as 0).
  if (!input.reservations) {
    components.push(unknown('reservations', 'Reservation integrity', 15, 'no reservation source read'));
  } else {
    const rs = input.reservations;
    const settled = rs.filter((r) => r.status === 'Settled').length;
    const failed = rs.filter((r) => r.status === 'Failed' || r.settlementFailed).length;
    let points = 0;
    let knownMax = 0;
    const notes: string[] = [];
    const flags: string[] = [];
    if (settled + failed > 0) {
      knownMax += 6;
      const pctOk = atLeastPct(BigInt(settled), BigInt(settled + failed), 95n);
      const pct80 = atLeastPct(BigInt(settled), BigInt(settled + failed), 80n);
      points += pctOk ? 6 : pct80 ? 4 : 2;
      notes.push(`settled ${settled}/${settled + failed} (>=95% 6, >=80% 4, else 2)`);
    } else {
      notes.push('no settled/failed reservations — settle-rate part UNKNOWN (6 pts unjudged)');
    }
    knownMax += 4 + 3 + 2;
    const shortfall = rs.reduce((s, r) => s + r.shortfall, 0n);
    if (shortfall === 0n) points += 4;
    else if (failed === 0) { points += 1; flags.push('SHORTFALL SETTLED'); }
    else flags.push('SHORTFALL WITH FAILURES');
    notes.push(`total shortfall ${shortfall} wei`);
    const unswept = rs.filter((r) => r.expiredUnswept).length;
    if (unswept === 0) points += 3; else flags.push(`EXPIRED UNSWEPT ×${unswept}`);
    const bad = [
      ...(rs.some((r) => r.raceDetected) ? ['raceDetected'] : []),
      ...(rs.some((r) => r.duplicateAttempt) ? ['duplicateAttempt'] : []),
      ...(rs.some((r) => r.settlementFailed) ? ['settlementFailed'] : []),
    ];
    if (bad.length === 0) points += 2; else flags.push(...bad.map((b) => `SIGNAL: ${b}`));
    components.push({
      id: 'reservations', label: 'Reservation integrity',
      points, max: knownMax, detail: notes.join('; '), flags,
    });
    if (knownMax < 15) {
      components.push(unknown('reservations-unknown', 'Reservation integrity (unjudged part)',
        15 - knownMax, 'no settled/failed evidence'));
    }
  }

  // 6 — Settlement integrity (10): on-chain revert cost share.
  // Preflight rejections cost the sponsor 0 and never lower this.
  if (!input.history || input.history.length === 0) {
    components.push(unknown('settlement', 'Settlement integrity', 10,
      'no transaction history — absence of history earns no points'));
  } else {
    const totalCost = input.history.reduce((s, t) => s + t.totalCostWei, 0n);
    const revertCost = input.history
      .filter((t) => t.status === 'rejected-onchain' || t.status === 'reverted')
      .reduce((s, t) => s + t.totalCostWei, 0n);
    if (totalCost === 0n) {
      components.push(unknown('settlement', 'Settlement integrity', 10,
        'history present but total sponsor cost 0 — ratio undefined'));
    } else {
      const points = revertCost === 0n ? 10
        : atLeastPct(revertCost, totalCost, 20n) && revertCost * 100n > totalCost * 20n ? 0
        : revertCost * 100n > totalCost * 5n ? 4 : 7;
      components.push({
        id: 'settlement', label: 'Settlement integrity', points, max: 10,
        detail: `on-chain revert cost ${revertCost} of ${totalCost} wei total sponsor cost (0% 10, <=5% 7, <=20% 4, >20% 0); preflight rejections cost 0 and do not lower this`,
        flags: [],
      });
    }
  }

  // 7 — Verification & evidence (5). Project-level Verify-All/claims
  // are evidence badges, never per-policy points.
  if (demo) {
    components.push(unknown('verification', 'Verification & evidence', 5,
      'DEMO data is never verified — this part is unjudged, not failed'));
  } else {
    // Gate above already ensured verified + connected for live.
    components.push({
      id: 'verification', label: 'Verification & evidence', points: 5, max: 5,
      detail: 'verified (code present + chain id match) 3 + RPC connected 2',
      flags: [],
    });
  }

  // Authoritative-layer cap: any CRITICAL sponsor-risk indicator.
  if (input.riskOverallLevel === 'critical') {
    cappedBy.push(
      `critical sponsor-risk indicator (${input.riskDrivers.join(', ') || 'see indicators above'}) — indicators are authoritative`,
    );
  }

  const knownMax = components.reduce((s, c) => s + (c.points === null ? 0 : c.max), 0);
  const earned = components.reduce((s, c) => s + (c.points ?? 0), 0);
  const cap = cappedBy.length > 0 ? HEALTH_SCORE_CRITICAL_CAP : 100;
  const coveragePct = knownMax; // max sums to 100 by construction

  return {
    formulaVersion: HEALTH_SCORE_FORMULA_VERSION,
    state: demo ? 'DEMO' : halted ? 'HALTED' : paused ? 'PAUSED' : 'LIVE',
    // One conservative number: judged points only, unjudged = 0,
    // hard-capped at 39 when any critical indicator is present.
    score: Math.min(earned, cap),
    coveragePct,
    unjudgedPoints: 100 - knownMax,
    cappedBy,
    components,
    limitations: [...HEALTH_SCORE_LIMITATIONS],
  };
}
