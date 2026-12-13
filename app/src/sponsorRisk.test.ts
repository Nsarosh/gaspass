/** sponsorRisk.test.ts — node src/sponsorRisk.test.ts
 * Mirrors sdk/test/sponsor-risk.test.ts vectors (identical thresholds)
 * plus the dashboard builder mapping. */
import {
  assessSponsorRisk,
  formatSponsorRiskAssessment,
  sponsorRiskFromReads,
  type AssessSponsorRiskInput,
} from './sponsorRisk.ts';

let passed = 0, failed = 0;
const check = (n: string, c: boolean) => { if (c) passed++; else { failed++; console.log('FAIL', n); } };
const byId = (a: ReturnType<typeof assessSponsorRisk>, id: string) =>
  a.indicators.find((i) => i.id === id)!;

const HEALTHY: AssessSponsorRiskInput = {
  paymasterLive: true, paymasterPaused: false,
  depositWei: 10_000n, reservedWei: 1_000n,
  budgetTotalWei: 10_000n, budgetSpentWei: 1_000n,
  defenderConfigured: true, defenderTripped: false, defenderHalted: false,
  spendRateWeiPerSecond: 10n, spendRateThresholdWeiPerSecond: 100n,
  failedAttempts: 1n, totalAttempts: 100n,
  reconciledOps: 50n, mismatchedOps: 0n,
  observedAtSeconds: 1_000n, nowSeconds: 1_100n,
  provenance: { source: 'on-chain reads' },
};

// honesty rules (same vectors as SDK)
const empty = assessSponsorRisk({});
check('empty evidence overall UNKNOWN', empty.overallLevel === 'unknown');
check('empty coverage 0/8', empty.completeness.known === 0 && empty.completeness.total === 8);
check('no numeric score field', !('score' in empty));
check('all unknown indicators value null', empty.indicators.every((i) => i.value === null));
check('format keeps UNKNOWN', formatSponsorRiskAssessment(empty).includes('sponsorRisk=UNKNOWN'));

const healthy = assessSponsorRisk(HEALTHY);
check('complete healthy = low/high', healthy.overallLevel === 'low' && healthy.confidence === 'high');

const { reconciledOps: _r, mismatchedOps: _m, ...incomplete } = HEALTHY;
const inc = assessSponsorRisk(incomplete);
check('all-low incomplete = UNKNOWN overall', inc.overallLevel === 'unknown' && inc.worstKnownLevel === 'low');

check('critical never averaged away',
  assessSponsorRisk({ ...HEALTHY, paymasterPaused: true }).overallLevel === 'critical');
check('known absent defender elevated despite unknowns',
  assessSponsorRisk({ defenderConfigured: false }).overallLevel === 'elevated');

const zeros = assessSponsorRisk({
  failedAttempts: 0n, totalAttempts: 0n, budgetTotalWei: 0n, budgetSpentWei: 0n,
  reconciledOps: 0n, mismatchedOps: 0n,
});
check('zero attempts UNKNOWN not 0%', byId(zeros, 'failure-rate').level === 'unknown');
check('zero budget UNKNOWN (unlimited ambiguity)', byId(zeros, 'budget-utilization').level === 'unknown');
check('zero settled UNKNOWN', byId(zeros, 'settlement-integrity').level === 'unknown');

// threshold boundaries (same vectors as SDK)
const cov = (d: bigint, r: bigint) => byId(assessSponsorRisk({ depositWei: d, reservedWei: r }), 'deposit-coverage').level;
check('coverage 999/1000 critical', cov(999n, 1_000n) === 'critical');
check('coverage 1000/1000 elevated', cov(1_000n, 1_000n) === 'elevated');
check('coverage 1500/1000 moderate', cov(1_500n, 1_000n) === 'moderate');
check('coverage 3000/1000 low', cov(3_000n, 1_000n) === 'low');
const util = (s: bigint) => byId(assessSponsorRisk({ budgetTotalWei: 10_000n, budgetSpentWei: s }), 'budget-utilization').level;
check('util 6999 low / 7000 moderate / 8500 elevated / 9500 critical',
  util(6_999n) === 'low' && util(7_000n) === 'moderate' && util(8_500n) === 'elevated' && util(9_500n) === 'critical');
const vel = (r: bigint, c: bigint) => byId(assessSponsorRisk({ spendRateWeiPerSecond: r, spendRateThresholdWeiPerSecond: c }), 'spend-velocity').level;
check('velocity disabled cap moderate', vel(10n, 0n) === 'moderate');
check('velocity at threshold critical', vel(100n, 100n) === 'critical');
const fr = (f: bigint, t: bigint) => byId(assessSponsorRisk({ failedAttempts: f, totalAttempts: t }), 'failure-rate');
check('failure 10% moderate, thin sample noted', fr(10n, 100n).level === 'moderate' && fr(1n, 2n).explanation.includes('Thin sample'));
const si = (r: bigint, m: bigint) => byId(assessSponsorRisk({ reconciledOps: r, mismatchedOps: m }), 'settlement-integrity').level;
check('settlement any mismatch elevated, 10% critical', si(99n, 1n) === 'elevated' && si(90n, 10n) === 'critical');
check('stale evidence critical + low confidence', (() => {
  const a = assessSponsorRisk({ ...HEALTHY, observedAtSeconds: 0n, nowSeconds: 100_000n });
  return byId(a, 'evidence-freshness').level === 'critical' && a.confidence === 'low';
})());
check('validation rejects failed>total', (() => {
  try { assessSponsorRisk({ failedAttempts: 5n, totalAttempts: 4n }); return false; }
  catch { return true; }
})());

// builder mapping
const liveReads = sponsorRiskFromReads({
  source: 'live',
  paymaster: { isLive: true, paused: false, deposit: 10_000n },
  budget: { total: 10_000n, spent: 1_000n, reservedForQueriedUser: 1_000n, unlimited: false },
  defender: { state: 'present', halted: false, circuitBreakerTripped: false, spendRateThreshold: 100n },
  spendRateWeiPerSecond: 10n,
  historyStatuses: null, // live, no indexer
  observedAtSeconds: 1_000n,
  nowSeconds: 1_100n,
});
check('builder live: failure+settlement UNKNOWN (no indexer/source)',
  byId(liveReads, 'failure-rate').level === 'unknown' &&
  byId(liveReads, 'settlement-integrity').level === 'unknown');
check('builder live: overall UNKNOWN despite low judged indicators',
  liveReads.overallLevel === 'unknown' && liveReads.worstKnownLevel === 'low');
check('builder reserved scope labelled upper bound',
  byId(liveReads, 'deposit-coverage').explanation.includes('upper bound'));
check('builder provenance on-chain', liveReads.indicators[0]!.provenance.source === 'on-chain reads');

const demoReads = sponsorRiskFromReads({
  source: 'demo',
  paymaster: { isLive: true, paused: false, deposit: 10_000n },
  budget: null,
  defender: { state: 'unread' },
  spendRateWeiPerSecond: null,
  historyStatuses: ['included', 'included', 'rejected-preflight'],
  observedAtSeconds: 1_000n,
  nowSeconds: 1_100n,
});
check('builder demo: provenance demo, freshness UNKNOWN (no observation claim)',
  demoReads.indicators[0]!.provenance.source === 'demo sample reads' &&
  byId(demoReads, 'evidence-freshness').level === 'unknown');
check('builder demo: failure rate from demo history 1/3 elevated',
  byId(demoReads, 'failure-rate').level === 'elevated');

const absent = sponsorRiskFromReads({
  source: 'live', paymaster: null, budget: null,
  defender: { state: 'absent' }, spendRateWeiPerSecond: null,
  historyStatuses: null, observedAtSeconds: null, nowSeconds: 1_100n,
});
check('builder defender absent = elevated driver',
  absent.overallLevel === 'elevated' && absent.drivers.includes('defender-protection'));

const unlimited = sponsorRiskFromReads({
  source: 'live', paymaster: null,
  budget: { total: 0n, spent: 5n, reservedForQueriedUser: 0n, unlimited: true },
  defender: { state: 'unread' }, spendRateWeiPerSecond: null,
  historyStatuses: null, observedAtSeconds: null, nowSeconds: 1_100n,
});
check('builder unlimited budget utilization UNKNOWN',
  byId(unlimited, 'budget-utilization').level === 'unknown');


// Round 7 S3: live-wiring completeness (reservations / I1 / failure-rate)
const baseReads = {
  source: 'live' as const,
  paymaster: { isLive: true, paused: false, deposit: 10_000n },
  budget: { total: 10_000n, spent: 1_000n, reservedForQueriedUser: 1_000n, unlimited: false },
  defender: { state: 'present' as const, halted: false, circuitBreakerTripped: false, spendRateThreshold: 100n },
  spendRateWeiPerSecond: 10n,
  historyStatuses: ['included', 'included', 'included', 'included'],
  observedAtSeconds: 1_000n,
  nowSeconds: 1_100n,
};
const settledOk = { status: 'Settled', reservedAmount: 112n, settledAmount: 92n, releasedAmount: 20n, shortfall: 0n, settlementFailed: false };
const settledShortfall = { status: 'Settled', reservedAmount: 50n, settledAmount: 92n, releasedAmount: 0n, shortfall: 42n, settlementFailed: false };
const settledBroken = { status: 'Settled', reservedAmount: 112n, settledAmount: 92n, releasedAmount: 19n, shortfall: 0n, settlementFailed: false };
const pending = { status: 'Pending', reservedAmount: 90n, settledAmount: 0n, releasedAmount: 0n, shortfall: 0n, settlementFailed: false };

const withRes = sponsorRiskFromReads({ ...baseReads, reservations: [settledOk, settledShortfall, pending] });
check('R7 settled identities (normal + shortfall) judge settlement low, pending excluded',
  byId(withRes, 'settlement-integrity').level === 'low');
check('R7 complete evidence via reservations = overall low (8/8)',
  withRes.overallLevel === 'low' && withRes.completeness.known === 8);
const broken = sponsorRiskFromReads({ ...baseReads, reservations: [settledOk, settledBroken] });
check('R7 broken settled identity = mismatched (elevated at 1/2 is critical>=10%... 50%)',
  byId(broken, 'settlement-integrity').level === 'critical');
const failedFlag = sponsorRiskFromReads({ ...baseReads, reservations: [{ ...settledOk, settlementFailed: true }] });
check('R7 settlementFailed flag counts mismatched even if identity holds',
  byId(failedFlag, 'settlement-integrity').level === 'critical');
const noSettled = sponsorRiskFromReads({ ...baseReads, reservations: [pending] });
check('R7 zero settled records = UNKNOWN, not healthy',
  byId(noSettled, 'settlement-integrity').level === 'unknown');
const i1Only = sponsorRiskFromReads({ ...baseReads, reservations: null, i1: { status: 'healthy', residueWei: 2517n } });
check('R7 I1 aggregate alone never judges settlement (no fabricated counts)',
  byId(i1Only, 'settlement-integrity').level === 'unknown' &&
  byId(i1Only, 'settlement-integrity').explanation.includes('2517 wei') &&
  byId(i1Only, 'settlement-integrity').explanation.includes('not converted into op counts'));
const frZero = sponsorRiskFromReads({ ...baseReads, historyStatuses: null, failureRate: { perSecond: 0n, windowSeconds: 3600n } });
check('R7 failure-rate 0/s explained as truncation floor, indicator stays UNKNOWN',
  byId(frZero, 'failure-rate').level === 'unknown' &&
  byId(frZero, 'failure-rate').explanation.includes('not zero failures'));
const frHigh = sponsorRiskFromReads({ ...baseReads, historyStatuses: null, failureRate: { perSecond: 2n, windowSeconds: 3600n } });
check('R7 failure-rate 2/s corroborates (>=7200) but still cannot judge %',
  byId(frHigh, 'failure-rate').level === 'unknown' &&
  byId(frHigh, 'failure-rate').explanation.includes('at least 7200 failures'));
const frWithHistory = sponsorRiskFromReads({ ...baseReads, failureRate: { perSecond: 0n, windowSeconds: 3600n } });
check('R7 history still judges failure-rate when both present',
  byId(frWithHistory, 'failure-rate').level === 'low');

// Round 25 decision-input integrity (app mirror of SDK).
const throwsRisk = (fn: () => unknown): boolean => {
  try { fn(); return false; } catch { return true; }
};
check('R25 typo evidence key refuses (reservdWei)',
  throwsRisk(() => assessSponsorRisk({ depositWei: 100n, reservdWei: 10000n } as never)));
check('R25 above-uint256 evidence refuses',
  throwsRisk(() => assessSponsorRisk({ depositWei: 1n << 256n, reservedWei: 1n })));
const contra = assessSponsorRisk({ paymasterLive: true, paymasterPaused: true });
check('R25 contradictory live/paused stays critical + disclosed',
  contra.overallLevel === 'critical' && contra.notes.join(' ').includes('Contradictory evidence'));
check('R25 formatter refuses tampered assessment',
  throwsRisk(() => formatSponsorRiskAssessment({ ...contra, overallLevel: 'safe' } as never)));

console.log(`sponsorRisk: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + ' sponsorRisk test(s) failed');
