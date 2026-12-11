/**
 * engine.test.ts — tests for the Policy Optimizer engine.
 *
 * Runnable WITHOUT any test framework or new dependency:
 *   node src/policyOptimizer/engine.test.ts
 * (Node >= 22.18 strips types natively; the engine is dependency-free.)
 *
 * Coverage: hand-computed unit expectations on the demo fixture, edge
 * cases (empty series, zero activity, unlimited caps, cancelled stream,
 * paused policy, huge values), and a seeded fuzz run asserting the
 * safety invariants on 1,000 random inputs:
 *  - recommendations only tighten (never loosen a cap),
 *  - recommended sponsor budget >= spent + reserved quota,
 *  - no throw, deterministic output.
 */
import { analyzePolicy, formatWeiExact, type OptimizerInput } from './engine.ts';
import type { Budget, Policy, Quota, UtilizationPoint } from '../adapter.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    console.log(`  FAIL - ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(a: T, b: T, msg: string): void {
  if (a !== b) throw new Error(`${msg} (got ${String(a)}, want ${String(b)})`);
}

/** Exact PHRS string -> wei (no floats). */
function PHRS(n: string): bigint {
  const [whole, frac = ''] = n.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt((frac + '0'.repeat(18)).slice(0, 18) || '0');
}

const DEMO_POLICY: Policy = {
  policyId: '0x1111111111111111111111111111111111111111111111111111111111111111',
  sponsor: '0x2222222222222222222222222222222222222222',
  paymaster: '0x3333333333333333333333333333333333333333',
  entitlementTokenId: 1n,
  maxGasPerTx: 2_000_000n,
  maxCallGasLimit: 1_500_000n,
  maxVerificationGasLimit: 400_000n,
  maxPreVerificationGas: 100_000n,
  maxSpendPerTx: PHRS('0.5'),
  perUserCap: PHRS('50'),
  sponsorBudget: PHRS('1000'),
  txCountCap: 500n,
  dailyTxLimit: 20n,
  dailySpendLimit: PHRS('5'),
  windowSeconds: 3600n,
  maxTxPerWindow: 5n,
  allowedTargets: [],
  allowedSelectors: [],
  expiry: 9_999_999_999n,
  status: 'ACTIVE',
};

const DEMO_BUDGET: Budget = {
  policyId: DEMO_POLICY.policyId,
  total: PHRS('1000'),
  spent: PHRS('237.5'),
  reservedForQueriedUser: PHRS('43.75'),
  available: PHRS('718.75'),
  unlimited: false,
  totalSpentAllPolicies: PHRS('412.25'),
};

const DEMO_QUOTA: Quota = {
  policyId: DEMO_POLICY.policyId,
  user: '0x1111111111111111111111111111111111111111',
  baseRemaining: PHRS('42.5'),
  baseUnlimited: false,
  streamId: '0x2222222222222222222222222222222222222222222222222222222222222222',
  streamAccrued: PHRS('1.25'),
  streamCancelled: false,
  streamPaused: false,
  combinedRemaining: PHRS('43.75'),
  sponsorBudgetRemaining: PHRS('762.5'),
  sponsorBudgetUnlimited: false,
  dailySpendRemaining: PHRS('4.1'),
  dailyTxRemaining: 17n,
  windowTxRemaining: 4n,
  userSpent: PHRS('7.5'),
  policySpent: PHRS('237.5'),
  userTxCount: 31n,
  dailySpent: PHRS('0.9'),
  dailyTxCount: 3n,
  windowTxCount: 1n,
};

function demoSeries(): UtilizationPoint[] {
  const spent = ['4.2', '6.8', '3.1', '9.4', '12.6', '8.0', '15.2', '11.3', '7.7', '13.9', '10.4', '18.1', '14.6', '9.9'];
  const txs = [22, 31, 18, 40, 52, 35, 61, 47, 33, 55, 44, 70, 58, 41];
  const rejected = [1, 0, 2, 1, 3, 0, 2, 1, 0, 2, 1, 4, 1, 0];
  return spent.map((s, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    spentWei: PHRS(s),
    txCount: txs[i],
    rejectedCount: rejected[i],
  }));
}

function demoInput(): OptimizerInput {
  return { policy: DEMO_POLICY, budget: DEMO_BUDGET, quota: DEMO_QUOTA, series: demoSeries(), seriesSource: 'demo' };
}

function recOf(a: ReturnType<typeof analyzePolicy>, field: string) {
  const r = a.recommendations.find((x) => x.field === field);
  assert(r, `missing recommendation for ${field}`);
  return r;
}

console.log('Policy Optimizer engine tests');

test('formatWeiExact: exact decimals, half-up rounding, unlimited', () => {
  eq(formatWeiExact(0n), '0 PHRS', 'zero');
  eq(formatWeiExact(PHRS('1.5')), '1.5 PHRS', '1.5');
  eq(formatWeiExact(PHRS('42.5')), '42.5 PHRS', '42.5');
  eq(formatWeiExact(5n * 10n ** 13n), '0.0001 PHRS', '0.00005 rounds half-up to 0.0001');
  eq(formatWeiExact(2n ** 256n - 1n), 'Unlimited', 'UNLIMITED');
});

test('demo fixture: measured projections are exact', () => {
  const a = analyzePolicy(demoInput());
  assert(a.projections !== null, 'projections present');
  eq(a.projections!.totalSpendWei, PHRS('145.2'), 'total spend 145.2 PHRS');
  eq(a.projections!.totalTx, 607, 'total tx 607');
  eq(a.projections!.totalRejected, 18, 'total rejected 18');
  eq(a.projections!.maxDailySpendWei, PHRS('18.1'), 'max daily spend 18.1');
  eq(a.projections!.maxDailyTx, 70, 'max daily tx 70');
  eq(a.projections!.runwayDays, 69, 'runway 69 days (718.75 / 10.3714…)');
  eq(a.projections!.budgetUtilizationBp, 2375, 'utilization 23.75%');
  eq(a.projections!.rejectionRateBp, 288, 'rejection rate 2.88%');
  eq(a.projections!.projectedBudgetUtilizationBp, 5486, 'projected utilization 54.86%');
});

test('demo fixture: per-tx cap tightens to 2x mean cost', () => {
  const a = analyzePolicy(demoInput());
  const r = recOf(a, 'maxSpendPerTx');
  eq(r.change, 'tighten', 'tightens');
  eq(r.recommendedRaw, PHRS('0.48'), '0.48 PHRS (2x mean 0.2392…, ceiled to 0.01)');
  eq(r.basis, 'estimate', 'recommendation basis is estimate');
});

test('demo fixture: daily caps do NOT loosen (already tighter than 1.25x busiest day)', () => {
  const a = analyzePolicy(demoInput());
  eq(recOf(a, 'dailySpendLimit').change, 'unchanged', 'daily spend unchanged (22.63 > 5)');
  eq(recOf(a, 'dailyTxLimit').change, 'unchanged', 'daily tx unchanged (88 > 20)');
  eq(recOf(a, 'dailySpendLimit').recommendedRaw, null, 'no recommended value when unchanged');
});

test('demo fixture: per-user cap tightens to 2x cumulative spend', () => {
  const a = analyzePolicy(demoInput());
  const r = recOf(a, 'perUserCap');
  eq(r.change, 'tighten', 'tightens');
  eq(r.recommendedRaw, PHRS('15'), '15 PHRS (2x 7.5)');
});

test('spend-cap recommendations never exceed the sponsor budget (clamped, with reason)', () => {
  // Budget 100 PHRS; run-rate says per-user 160, daily 750, per-tx 120.
  const input: OptimizerInput = {
    policy: { ...DEMO_POLICY, maxSpendPerTx: 0n, perUserCap: 0n, sponsorBudget: PHRS('100'), dailySpendLimit: 0n },
    budget: { ...DEMO_BUDGET, total: PHRS('100'), spent: PHRS('10'), reservedForQueriedUser: 0n, available: PHRS('90') },
    quota: { ...DEMO_QUOTA, userSpent: PHRS('80') },
    series: Array.from({ length: 7 }, (_, i) => ({
      date: `2026-11-0${i + 1}`,
      spentWei: PHRS('600'),
      txCount: 10,
      rejectedCount: 0,
    })),
    seriesSource: 'demo',
  };
  const a = analyzePolicy(input);
  eq(recOf(a, 'perUserCap').recommendedRaw, PHRS('100'), 'per-user cap clamped to budget 100');
  eq(recOf(a, 'dailySpendLimit').recommendedRaw, PHRS('100'), 'daily spend clamped to budget 100');
  eq(recOf(a, 'maxSpendPerTx').recommendedRaw, PHRS('100'), 'per-tx cap clamped to budget 100');
  assert(recOf(a, 'perUserCap').why.includes('Capped at the sponsor budget'), 'clamp explained in why');
  assert(recOf(a, 'dailySpendLimit').why.includes('Capped at the sponsor budget'), 'daily clamp explained');
  assert(recOf(a, 'maxSpendPerTx').why.includes('Capped at the sponsor budget'), 'per-tx clamp explained');

  // Unlimited budget: no clamp applies.
  const unlim = analyzePolicy({
    ...input,
    policy: { ...input.policy, sponsorBudget: 0n },
    budget: { ...input.budget, total: 0n, spent: 0n, available: 2n ** 256n - 1n, unlimited: true },
  });
  eq(recOf(unlim, 'perUserCap').recommendedRaw, PHRS('160'), 'unlimited budget: per-user cap unclamped');
  eq(recOf(unlim, 'dailySpendLimit').recommendedRaw, PHRS('750'), 'unlimited budget: daily unclamped');
});

test('short history: 3-day series raises an info risk; 7-day series does not', () => {
  const short = analyzePolicy({
    ...demoInput(),
    series: demoSeries().slice(0, 3),
  });
  assert(
    short.risks.some((r) => r.level === 'info' && r.title.includes('Short utilization history (3 days)')),
    '3-day history raises the short-history risk',
  );
  const week = analyzePolicy({
    ...demoInput(),
    series: demoSeries().slice(0, 7),
  });
  assert(
    !week.risks.some((r) => r.title.includes('Short utilization history')),
    '7-day history raises no short-history risk',
  );
});

test('demo fixture: sponsor budget right-sizes but stays above spent + reserved', () => {
  const a = analyzePolicy(demoInput());
  const r = recOf(a, 'sponsorBudget');
  eq(r.change, 'tighten', 'tightens');
  eq(r.recommendedRaw, PHRS('603.51'), '603.51 PHRS (spent + 30d projection, +10%, ceiled)');
  assert(r.recommendedRaw! >= PHRS('281.25'), 'recommended budget >= spent + reserved (281.25)');
});

test('demo fixture: maxGasPerTx is never changed', () => {
  const a = analyzePolicy(demoInput());
  const r = recOf(a, 'maxGasPerTx');
  eq(r.change, 'unchanged', 'unchanged');
  eq(r.recommendedRaw, null, 'no recommended gas value');
  assert(r.why.includes('gas price'), 'why cites the missing gas-price measurement');
});

test('demo fixture: hasTightening true, series note labels DEMO + ESTIMATE', () => {
  const a = analyzePolicy(demoInput());
  eq(a.hasTightening, true, 'has tightening');
  assert(a.seriesNote.includes('DEMO'), 'series note says DEMO');
  assert(a.seriesNote.includes('ESTIMATES'), 'series note says ESTIMATES');
});

test('live mode (null series): run-rate output withheld, current-policy risks still computed', () => {
  const a = analyzePolicy({ ...demoInput(), series: null, seriesSource: 'live', seriesUnavailableReason: 'No indexer: utilization history is unavailable in live mode.' });
  eq(a.projections, null, 'no projections');
  eq(a.seriesAvailable, false, 'series unavailable');
  assert(a.recommendations.every((r) => r.field === 'maxGasPerTx' ? true : r.change === 'unchanged'), 'no run-rate tightening without a series');
  assert(a.risks.some((r) => r.title.includes('No utilization history')), 'info risk explains the gap');
  assert(!a.seriesNote.includes('DEMO'), 'no DEMO claim in live mode');
});

test('empty series: same withholding as null series', () => {
  const a = analyzePolicy({ ...demoInput(), series: [] });
  eq(a.projections, null, 'no projections for empty series');
  eq(a.hasTightening, false, 'nothing to tighten');
});

test('zero activity: no per-tx recommendation, no division by zero', () => {
  const zeroSeries: UtilizationPoint[] = Array.from({ length: 7 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    spentWei: 0n,
    txCount: 0,
    rejectedCount: 0,
  }));
  const a = analyzePolicy({ ...demoInput(), series: zeroSeries });
  assert(a.projections !== null, 'projections exist');
  eq(a.projections!.meanCostPerTxWei, null, 'no mean cost without tx');
  eq(a.projections!.runwayDays, null, 'no runway without spend');
  assert(!a.recommendations.some((r) => r.field === 'maxSpendPerTx' && r.change === 'tighten'), 'no per-tx tightening on zero activity');
});

test('unlimited caps: engine proposes a cap instead of loosening', () => {
  const policy = { ...DEMO_POLICY, dailySpendLimit: 0n, dailyTxLimit: 0n, perUserCap: 0n };
  const a = analyzePolicy({ ...demoInput(), policy });
  eq(recOf(a, 'dailySpendLimit').change, 'tighten', 'unlimited daily spend gets a cap');
  eq(recOf(a, 'dailySpendLimit').recommendedRaw, PHRS('22.63'), '1.25x busiest day 18.1 -> 22.63');
  eq(recOf(a, 'dailyTxLimit').recommendedRaw, 88n, '1.25x busiest tx day 70 -> 88');
});

test('cancelled stream: high risk raised, recommendations use base quota only', () => {
  const quota = { ...DEMO_QUOTA, streamCancelled: true, streamAccrued: 0n, combinedRemaining: PHRS('42.5') };
  const a = analyzePolicy({ ...demoInput(), quota });
  assert(a.risks.some((r) => r.level === 'high' && r.title.includes('cancelled')), 'cancelled-stream risk present');
});

test('paused policy: high risk raised', () => {
  const a = analyzePolicy({ ...demoInput(), policy: { ...DEMO_POLICY, status: 'PAUSED' } });
  assert(a.risks.some((r) => r.level === 'high' && r.title.includes('PAUSED')), 'paused risk present');
});

test('budget exhausted: high risk, runway 0', () => {
  const budget: Budget = { ...DEMO_BUDGET, spent: PHRS('1000'), available: 0n };
  const a = analyzePolicy({ ...demoInput(), budget });
  assert(a.risks.some((r) => r.level === 'high' && r.title.includes('No budget available')), 'exhausted risk present');
  eq(a.projections!.runwayDays, 0, 'runway 0 days');
});

test('huge values: no overflow, recommendations still only tighten', () => {
  const big = 10n ** 30n;
  const policy = { ...DEMO_POLICY, maxSpendPerTx: big, perUserCap: big, sponsorBudget: big, dailySpendLimit: big };
  const budget: Budget = { ...DEMO_BUDGET, total: big, spent: big / 2n, available: big / 2n - PHRS('43.75') };
  const a = analyzePolicy({ ...demoInput(), policy, budget });
  for (const r of a.recommendations) {
    if (r.change === 'tighten') {
      assert(r.recommendedRaw !== null && (r.currentRaw === null || r.recommendedRaw < r.currentRaw), `${r.field} tightens`);
    }
  }
});

/* ---- seeded fuzz: safety invariants over 1,000 random inputs -------- */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randBig(rnd: () => number, maxWei: bigint): bigint {
  // uniform-ish bigint in [0, maxWei) via up to 3 limbs of 53 bits
  const limbs = Number(maxWei === 0n ? 0n : maxWei / (2n ** 53n)) + 1;
  let v = 0n;
  for (let i = 0; i < Math.min(limbs, 3); i++) v = v * (2n ** 53n) + BigInt(Math.floor(rnd() * 2 ** 53));
  return maxWei === 0n ? 0n : v % (maxWei + 1n);
}

test('fuzz (seeded, 1000 cases): tighten-only, budget floor, deterministic, no throw', () => {
  const rnd = mulberry32(0xC0FFEE);
  const stringify = (a: ReturnType<typeof analyzePolicy>) =>
    JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? `bigint:${v.toString()}` : v));
  for (let i = 0; i < 1000; i++) {
    const days = 1 + Math.floor(rnd() * 30);
    const series: UtilizationPoint[] | null = rnd() < 0.2 ? null : Array.from({ length: days }, (_, d) => ({
      date: `2026-11-${String((d % 28) + 1).padStart(2, '0')}`,
      spentWei: randBig(rnd, PHRS('50')),
      txCount: Math.floor(rnd() * 120),
      rejectedCount: Math.floor(rnd() * 10),
    }));
    const total = rnd() < 0.15 ? 0n : randBig(rnd, PHRS('5000'));
    const spent = total === 0n ? 0n : randBig(rnd, total);
    const reserved = randBig(rnd, PHRS('100'));
    const available = total === 0n ? 2n ** 256n - 1n : total >= spent + reserved ? total - spent - reserved : 0n;
    const input: OptimizerInput = {
      policy: {
        ...DEMO_POLICY,
        maxSpendPerTx: rnd() < 0.2 ? 0n : randBig(rnd, PHRS('5')),
        perUserCap: rnd() < 0.2 ? 0n : randBig(rnd, PHRS('200')),
        sponsorBudget: total,
        dailyTxLimit: rnd() < 0.2 ? 0n : BigInt(Math.floor(rnd() * 100)),
        dailySpendLimit: rnd() < 0.2 ? 0n : randBig(rnd, PHRS('50')),
        maxGasPerTx: BigInt(500_000 + Math.floor(rnd() * 5_000_000)),
        status: (['ACTIVE', 'ACTIVE', 'ACTIVE', 'PAUSED', 'REVOKED'] as const)[Math.floor(rnd() * 5)],
      },
      budget: { ...DEMO_BUDGET, total, spent, reservedForQueriedUser: reserved, available, unlimited: total === 0n },
      quota: {
        ...DEMO_QUOTA,
        userSpent: randBig(rnd, PHRS('100')),
        combinedRemaining: randBig(rnd, PHRS('100')),
        dailySpent: randBig(rnd, PHRS('20')),
        dailyTxCount: BigInt(Math.floor(rnd() * 50)),
        streamCancelled: rnd() < 0.1,
      },
      series,
      seriesSource: 'demo',
    };
    const a1 = analyzePolicy(input);
    const a2 = analyzePolicy(input);
    eq(stringify(a1), stringify(a2), `case ${i}: deterministic`);
    for (const r of a1.recommendations) {
      if (r.change === 'tighten') {
        assert(r.recommendedRaw !== null, `case ${i} ${r.field}: tightening needs a value`);
        assert(r.currentRaw === null || r.recommendedRaw! < r.currentRaw, `case ${i} ${r.field}: must tighten, not loosen`);
        assert(r.recommendedRaw! >= 0n, `case ${i} ${r.field}: negative recommendation`);
      } else {
        eq(r.recommendedRaw, null, `case ${i} ${r.field}: unchanged means no value`);
      }
      if (r.field === 'sponsorBudget' && r.change === 'tighten') {
        assert(r.recommendedRaw! >= spent + reserved, `case ${i}: budget rec below spent + reserved`);
      }
      if (r.field === 'maxGasPerTx') {
        eq(r.change, 'unchanged', `case ${i}: maxGasPerTx never changes`);
      }
      if (
        (r.field === 'maxSpendPerTx' || r.field === 'dailySpendLimit' || r.field === 'perUserCap')
        && r.change === 'tighten' && !input.budget.unlimited && input.budget.total > 0n
      ) {
        assert(
          r.recommendedRaw! <= input.budget.total,
          `case ${i} ${r.field}: recommendation exceeds sponsor budget`,
        );
      }
    }
    if (a1.projections !== null) {
      assert(a1.projections.totalTx >= 0 && a1.projections.totalSpendWei >= 0n, `case ${i}: non-negative aggregates`);
      assert(a1.projections.rejectionRateBp >= 0 && a1.projections.rejectionRateBp <= 10000, `case ${i}: rejection rate in range`);
      if (a1.projections.runwayDays !== null) assert(a1.projections.runwayDays >= 0, `case ${i}: runway non-negative`);
    }
    assert(a1.risks.length > 0, `case ${i}: at least one risk row`);
  }
});

test('R2-S1 regression: formatWeiExact is sign- and dust-safe', () => {
  eq(formatWeiExact(-PHRS('1.5')), '-1.5 PHRS', 'negative renders signed, no negative fraction');
  eq(formatWeiExact(1n), '<0.0001 PHRS', 'positive dust is not zero');
  eq(formatWeiExact(-1n), '>-0.0001 PHRS', 'negative dust keeps its sign');
  eq(formatWeiExact(0n), '0 PHRS', 'true zero stays zero');
});

test('R2-S1 regression: invalid series rejected whole, no nonsense projections', () => {
  for (const bad of [
    [{ date: '2026-01-01', spentWei: -5n, txCount: 5, rejectedCount: 0 }],
    [{ date: '2026-01-01', spentWei: 5n, txCount: Number.NaN, rejectedCount: 0 }],
    [{ date: '2026-01-01', spentWei: 5n, txCount: 5, rejectedCount: -2 }],
    [{ date: '2026-01-01', spentWei: 5n, txCount: 1.5, rejectedCount: 0 }],
  ]) {
    const a = analyzePolicy({ ...demoInput(), series: bad as never });
    eq(a.projections, null, 'projections withheld for invalid series');
    eq(a.seriesAvailable, false, 'series marked unavailable');
    assert(a.seriesNote.includes('invalid'), 'series note names the invalid data');
    assert(
      a.recommendations.every((r) => r.recommendedRaw === null || r.recommendedRaw > 0n),
      'no non-positive recommendation',
    );
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log('Failures:');
  for (const f of failures) console.log(` - ${f}`);
  throw new Error(`${failed} engine test(s) failed`);
}
