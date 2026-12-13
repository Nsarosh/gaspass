/** runwayPlanner.test.ts — node src/runwayPlanner.test.ts */
import {
  planRunway, sensitivityRows, parsePositiveInt, parseGweiToWei,
  weiToGweiString, meanBurnWei, type RunwayPlanInput,
} from './runwayPlanner.ts';

let passed = 0, failed = 0;
const check = (n: string, c: boolean) => { if (c) passed++; else { failed++; console.log('FAIL', n); } };

const base: RunwayPlanInput = {
  availableWei: 1_000n, budgetUnlimited: false, depositWei: 5_000n,
  opsPerDay: 10n, costPerOpWei: 10n, horizonDays: 30n,
};

// Binding constraint: smaller ceiling wins, and says which.
check('budget binds when smaller', planRunway(base).binding === 'budget');
check('effective = min ceiling', planRunway(base).effectiveWei === 1_000n);
check('deposit binds when smaller',
  planRunway({ ...base, availableWei: 9_000n }).binding === 'deposit');
check('equal ceilings named equal',
  planRunway({ ...base, availableWei: 5_000n }).binding === 'equal');
const unlimited = planRunway({ ...base, availableWei: null, budgetUnlimited: true });
check('unlimited budget: deposit alone binds, known',
  unlimited.status === 'known' && unlimited.binding === 'deposit-unlimited-budget'
  && unlimited.effectiveWei === 5_000n);

// UNKNOWN honesty: unread ceilings are never zero or infinite.
check('unread budget = UNKNOWN', planRunway({ ...base, availableWei: null }).status === 'unknown');
check('unread deposit = UNKNOWN', planRunway({ ...base, depositWei: null }).status === 'unknown');
check('unread deposit still UNKNOWN when budget unlimited',
  planRunway({ ...base, availableWei: null, budgetUnlimited: true, depositWei: null }).status === 'unknown');
check('unknown plan carries no numbers',
  planRunway({ ...base, depositWei: null }).topUpWei === null
  && planRunway({ ...base, depositWei: null }).fullDaysCovered === null);
check('unknown reasons name the missing read',
  planRunway({ ...base, depositWei: null }).unknownReasons.some((r) => /deposit/.test(r)));
check('negative read = UNKNOWN, not planned against',
  planRunway({ ...base, depositWei: -1n }).status === 'unknown');

// Exact arithmetic: floors for coverage, exact shortfall for top-up.
const p = planRunway(base); // effective 1000, burn 100/day, horizon 3000
check('daily burn exact', p.dailyBurnWei === 100n);
check('ops covered floor', p.opsCovered === 100n);
check('full days floor', p.fullDaysCovered === 10n);
check('horizon cost exact', p.horizonCostWei === 3_000n);
check('top-up is exact shortfall', p.topUpWei === 2_000n && p.coversHorizon === false);
check('top-up actually covers horizon',
  planRunway({ ...base, availableWei: 1_000n + (p.topUpWei ?? 0n), depositWei: 99_000n })
    .coversHorizon === true);
const covered = planRunway({ ...base, horizonDays: 10n });
check('exactly-covered horizon needs no top-up',
  covered.topUpWei === 0n && covered.coversHorizon === true);
check('one wei short still needs that wei',
  planRunway({ ...base, availableWei: 999n, horizonDays: 10n }).topUpWei === 1n);
check('zero ceilings = 0 days, full top-up, still known',
  planRunway({ ...base, availableWei: 0n, depositWei: 0n }).fullDaysCovered === 0n
  && planRunway({ ...base, availableWei: 0n, depositWei: 0n }).topUpWei === 3_000n);

// Invalid assumptions are UNKNOWN with reasons, never NaN/Infinity.
for (const bad of [
  { opsPerDay: 0n }, { costPerOpWei: 0n }, { horizonDays: 0n }, { opsPerDay: -5n },
]) {
  check(`invalid assumption ${JSON.stringify(Object.keys(bad))} = UNKNOWN`,
    planRunway({ ...base, ...bad }).status === 'unknown');
}

// Sensitivity: half / assumed / double, monotonic, half never free.
const rows = sensitivityRows(base);
check('three sensitivity rows', rows.length === 3);
check('double cost halves days (floor)',
  rows[2].fullDaysCovered === 5n && rows[1].fullDaysCovered === 10n);
check('half cost doubles days', rows[0].fullDaysCovered === 20n);
check('half of 1 wei is 1 wei, not a free op',
  sensitivityRows({ ...base, costPerOpWei: 1n })[0].costPerOpWei === 1n);
check('sensitivity UNKNOWN propagates',
  sensitivityRows({ ...base, depositWei: null }).every((r) => r.fullDaysCovered === null));

// Parsers: exact, junk-rejecting.
check('parsePositiveInt accepts plain digits', parsePositiveInt(' 42 ', 100n) === 42n);
check('parsePositiveInt rejects zero/decimal/sign/junk/over-max',
  parsePositiveInt('0', 100n) === null && parsePositiveInt('1.5', 100n) === null
  && parsePositiveInt('-3', 100n) === null && parsePositiveInt('1e3', 100n) === null
  && parsePositiveInt('101', 100n) === null && parsePositiveInt('', 100n) === null);
check('parseGweiToWei whole gwei', parseGweiToWei('680425') === 680_425_000_000_000n);
check('parseGweiToWei fractional exact', parseGweiToWei('0.5') === 500_000_000n);
check('parseGweiToWei smallest unit is 1 wei', parseGweiToWei('0.000000001') === 1n);
check('parseGweiToWei rejects excess precision instead of truncating',
  parseGweiToWei('0.0000000001') === null);
check('parseGweiToWei rejects zero/sign/separators/junk',
  parseGweiToWei('0') === null && parseGweiToWei('-1') === null
  && parseGweiToWei('1,000') === null && parseGweiToWei('abc') === null
  && parseGweiToWei('.5') === null && parseGweiToWei('5.') === null);
check('weiToGweiString round-trips',
  parseGweiToWei(weiToGweiString(680_425_000_000_000n)) === 680_425_000_000_000n
  && weiToGweiString(1_500_000_000n) === '1.5' && weiToGweiString(2_000_000_000n) === '2');
check('meanBurnWei floor + empty/null honesty',
  meanBurnWei([10n, 21n]) === 15n && meanBurnWei([]) === null && meanBurnWei([0n]) === null);

console.log(`runwayPlanner: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + ' runwayPlanner test(s) failed');
