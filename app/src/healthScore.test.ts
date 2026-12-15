/** healthScore.test.ts — node src/healthScore.test.ts
 * Heuristic layer under the authoritative sponsor-risk indicators:
 * formula v1 (7 components, 100), critical cap 39, ONE conservative
 * number (no range: unjudged points count as 0, coverage beside it),
 * RPC/verification UNKNOWN gate, DEMO watermark state. */
import { readFileSync } from 'node:fs'; // typed by src/node-builtins.d.ts
import { computeHealthScore, type HealthScoreInput } from './healthScore.ts';

let passed = 0, failed = 0;
const check = (n: string, c: boolean) => { if (c) passed++; else { failed++; console.log('FAIL', n); } };
const comp = (s: ReturnType<typeof computeHealthScore>, id: string) =>
  s.components.find((c) => c.id === id)!;

const FULL: HealthScoreInput = {
  source: 'live', connectionStatus: 'connected', verified: true,
  riskOverallLevel: 'low', riskDrivers: [],
  budget: { total: 1000n, available: 600n, unlimited: false },
  policy: {
    active: true, maxSpendPerTx: 10n, perUserCap: 50n, dailySpendLimit: 100n,
    dailyTxLimit: 20n, txCountCap: 500n, expiry: 9_999n,
    allowedTargetsCount: 2, allowedSelectorsCount: 3,
  },
  paymaster: { isLive: true, paused: false, deposit: 600n },
  defender: {
    state: 'present', halted: false, circuitBreakerTripped: false,
    globalSpendCap: 5000n, spendRateThreshold: 10n, maxAttemptsPerWindow: 5n,
  },
  reservations: [
    { status: 'Settled', shortfall: 0n, expiredUnswept: false, raceDetected: false, duplicateAttempt: false, settlementFailed: false },
  ],
  history: [{ status: 'included', totalCostWei: 100n }],
  nowSeconds: 1000n,
};

// complete healthy: single number, full coverage, sums to 100 max
const full = computeHealthScore(FULL);
check('full coverage 100, single score, nothing unjudged', full.coveragePct === 100 && full.score !== null && full.unjudgedPoints === 0);
check('full healthy score 100', full.score === 100);
check('state LIVE', full.state === 'LIVE');
check('component maxes sum to 100', full.components.reduce((s, c) => s + c.max, 0) === 100);
check('7 components', full.components.length === 7);
check('limitations disclosed', full.limitations.length >= 8 && full.limitations[0].includes('authoritative'));

// critical indicator caps at 39 even when components sum to 100
const crit = computeHealthScore({ ...FULL, riskOverallLevel: 'critical', riskDrivers: ['deposit-coverage'] });
check('critical indicator caps score at 39', crit.score === 39 && crit.cappedBy.some((c) => c.includes('deposit-coverage')));

// hard flag: zero deposit + active policy caps at 39
const zeroDep = computeHealthScore({ ...FULL, paymaster: { isLive: true, paused: false, deposit: 0n } });
check('zero deposit active policy caps 39', zeroDep.score === 39 && zeroDep.cappedBy.length > 0);

// unlimited budget + unlimited perUserCap caps; budget component low
const unl = computeHealthScore({
  ...FULL,
  budget: { total: 0n, available: 0n, unlimited: true },
  policy: { ...FULL.policy!, perUserCap: 0n },
});
check('unlimited budget component 4 + flag', comp(unl, 'budget-headroom').points === 4 && comp(unl, 'budget-headroom').flags.includes('UNLIMITED BUDGET'));
check('unlimited+unlimited caps 39', (unl.score ?? 100) <= 39 && unl.cappedBy.length > 0);

// RPC down / unverified live => UNKNOWN, no number
for (const patch of [
  { connectionStatus: 'disconnected' as const },
  { connectionStatus: 'error' as const },
  { connectionStatus: null },
  { verified: false },
  { verified: null },
]) {
  const s = computeHealthScore({ ...FULL, ...patch });
  check(`live gate UNKNOWN ${JSON.stringify(patch)}`, s.state === 'UNKNOWN' && s.score === null && s.coveragePct === 0 && s.unjudgedPoints === 100);
}

// partial coverage => still ONE number: judged points only (75 max
// judged, all earned), 25 unjudged count as 0 — never assumed
const partial = computeHealthScore({ ...FULL, reservations: null, history: null });
check('partial: one conservative number = judged points', partial.score === 75);
check('partial: coverage 75', partial.coveragePct === 75);
check('partial: 25 unjudged points counted as 0', partial.unjudgedPoints === 25);
check('partial: unknown components named', comp(partial, 'reservations').points === null && comp(partial, 'settlement').points === null);

// empty history earns nothing (UNKNOWN), preflight rejections never lower settlement
const emptyHist = computeHealthScore({ ...FULL, history: [] });
check('empty history settlement UNKNOWN', comp(emptyHist, 'settlement').points === null);
const preflight = computeHealthScore({
  ...FULL,
  history: [
    { status: 'included', totalCostWei: 100n },
    { status: 'rejected-preflight', totalCostWei: 0n },
    { status: 'rejected-preflight', totalCostWei: 0n },
  ],
});
check('preflight rejections do not lower settlement', comp(preflight, 'settlement').points === 10);
const revert20 = computeHealthScore({
  ...FULL,
  history: [
    { status: 'included', totalCostWei: 80n },
    { status: 'rejected-onchain', totalCostWei: 20n },
  ],
});
check('revert cost exactly 20% => 4', comp(revert20, 'settlement').points === 4);
const revert21 = computeHealthScore({
  ...FULL,
  history: [
    { status: 'included', totalCostWei: 79n },
    { status: 'rejected-onchain', totalCostWei: 21n },
  ],
});
check('revert cost >20% => 0', comp(revert21, 'settlement').points === 0);

// budget bands at boundaries
const band = (available: bigint) =>
  comp(computeHealthScore({ ...FULL, budget: { total: 1000n, available, unlimited: false } }), 'budget-headroom').points;
check('headroom 50% => 20', band(500n) === 20);
check('headroom 25% => 15', band(250n) === 15);
check('headroom 10% => 10', band(100n) === 10);
check('headroom 9.9% => 5', band(99n) === 5);
check('headroom 0 => 0', band(0n) === 0);

// caps: missing caps named, points deducted
const noCaps = computeHealthScore({
  ...FULL,
  policy: { ...FULL.policy!, maxSpendPerTx: 0n, allowedTargetsCount: 0, expiry: 0n },
});
check('missing caps deduct 3+3+2', comp(noCaps, 'caps').points === 12);
check('missing caps named in detail', comp(noCaps, 'caps').detail.includes('maxSpendPerTx'));

// defender absent = 0 + flag; halted keeps points, state HALTED
const absent = computeHealthScore({ ...FULL, defender: { state: 'absent' } });
check('no defender 0 + NO DEFENDER flag', comp(absent, 'defender').points === 0 && comp(absent, 'defender').flags.includes('NO DEFENDER'));
const halted = computeHealthScore({
  ...FULL,
  defender: { state: 'present', halted: true, circuitBreakerTripped: true, globalSpendCap: 5000n, spendRateThreshold: 10n, maxAttemptsPerWindow: 5n },
});
check('halted: state HALTED, defender points kept', halted.state === 'HALTED' && comp(halted, 'defender').points === 15);
const paused = computeHealthScore({ ...FULL, paymaster: { isLive: false, paused: true, deposit: 600n } });
check('paused: state PAUSED', paused.state === 'PAUSED');

// reservations: no settled evidence => settle-rate part UNKNOWN (6 unjudged)
const noSettled = computeHealthScore({
  ...FULL,
  reservations: [
    { status: 'Pending', shortfall: 0n, expiredUnswept: true, raceDetected: true, duplicateAttempt: false, settlementFailed: false },
  ],
});
check('no settled: coverage 94', noSettled.coveragePct === 94);
check('unswept+race flags present', comp(noSettled, 'reservations').flags.some((f) => f.includes('UNSWEPT')) && comp(noSettled, 'reservations').flags.some((f) => f.includes('raceDetected')));

// DEMO: watermark state, verification unjudged, never UNKNOWN-gated
const demo = computeHealthScore({ ...FULL, source: 'demo', connectionStatus: null, verified: false });
check('demo state DEMO, one number, coverage 95', demo.state === 'DEMO' && demo.score !== null && demo.coveragePct === 95 && demo.unjudgedPoints === 5);
check('demo verification UNKNOWN not failed', comp(demo, 'verification').points === null);

// capped + partial coverage: one number, never above 39
const critPartial = computeHealthScore({ ...FULL, reservations: null, history: null, riskOverallLevel: 'critical', riskDrivers: ['failure-rate'] });
check('critical + partial: single number capped at 39', critPartial.score === 39 && critPartial.coveragePct === 75);

// tamper-style: +1 wei available across a band edge moves score by formula only
const t1 = computeHealthScore({ ...FULL, budget: { total: 1000n, available: 499n, unlimited: false } });
const t2 = computeHealthScore({ ...FULL, budget: { total: 1000n, available: 500n, unlimited: false } });
check('tamper +1 wei at band edge: +5 points exactly', (t2.score ?? 0) - (t1.score ?? 0) === 5);

// gauge panel guards: motion must never fabricate a value
const panel = readFileSync(new URL('./components/HealthScorePanel.tsx', import.meta.url), 'utf8');
// Supplied-brief S2: needle/arc/coverage must never render parked
// at 0 beside the final headline (screenshot/print honesty).
check('gauge never parks at 0 before the sweep',
  panel.includes('const pos = shown ?? value ?? 0;')
  && panel.includes('width: `${s.coveragePct}%`')
  && !panel.includes('shown === null && !reduced && !unknown ? 0'));
check('gauge: UNKNOWN renders no needle', panel.includes('{!unknown ? (') && panel.includes('UNKNOWN renders no needle'));
check('gauge: reduced motion respected', panel.includes("(prefers-reduced-motion: reduce)") && panel.includes("reduced\n    ? 'none'"));
check('gauge: meter semantics, needle at the one score', panel.includes("role: 'meter'") && panel.includes("'aria-valuenow': value"));
check('gauge: headline is one number, no range rendering', panel.includes("`${s.score} / 100`") && !panel.includes('range!') && !panel.includes('pale band'));
check('gauge: no-overshoot easing, needle never passes the score/cap', !panel.includes('1.12') && panel.includes('cubic-bezier(0.22, 1, 0.36, 1)'));
check('gauge: unjudged points stated beside the number', panel.includes('unjudged point') && panel.includes('count as 0'));
check('gauge: coverage bar labelled not-the-score', panel.includes('judged inputs, not the score'));
check('gauge: no count-up of the printed number', panel.includes('never counts'));
check('gauge: styling stays in lazy component (no index.css import); component table wraps (bughunt S2)',
  !panel.includes('index.css')
  && panel.includes("minWidth: 640, tableLayout: 'fixed'")
  && panel.includes('<caption className="sr-only">Sponsor Safety Score components')
  && panel.includes("minWidth: 'min(240px, 100%)'"));

console.log(`healthScore: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + ' healthScore test(s) failed');
