/**
 * liveFreshness.test.ts — boundary tests for the live-mode age /
 * stale / auto-recheck model (Round 5 S2).
 *   node src/liveFreshness.test.ts
 */
import {
  AGING_AFTER_MS,
  CONNECTION_RECHECK_MS,
  DISCONNECTED_RECHECK_MS,
  STALE_AFTER_MS,
  classifyFreshness,
  formatAge,
  shouldRecheckConnection,
} from './liveFreshness.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}

const now = new Date('2026-12-12T00:10:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);

check('just checked is fresh', classifyFreshness(ago(0), now).freshness === 'fresh');
check('one ms before aging is fresh',
  classifyFreshness(ago(AGING_AFTER_MS - 1), now).freshness === 'fresh');
check('at aging boundary is aging',
  classifyFreshness(ago(AGING_AFTER_MS), now).freshness === 'aging');
check('one ms before stale is aging',
  classifyFreshness(ago(STALE_AFTER_MS - 1), now).freshness === 'aging');
check('at stale boundary is stale',
  classifyFreshness(ago(STALE_AFTER_MS), now).freshness === 'stale');
check('ten minutes old is stale',
  classifyFreshness(ago(600_000), now).freshness === 'stale');
check('never checked is unknown, not fresh',
  classifyFreshness(null, now).freshness === 'unknown' &&
  classifyFreshness(undefined, now).ageMs === null);
check('future-dated check (clock skew) is unknown, not fresh',
  classifyFreshness(new Date(now.getTime() + 60_000), now).freshness === 'unknown');
check('invalid date is unknown',
  classifyFreshness(new Date('nope'), now).freshness === 'unknown');

check('formatAge seconds', formatAge(12_000) === '12s ago');
check('formatAge minutes padded', formatAge(185_000) === '3m 05s ago');
check('formatAge hours padded', formatAge(3_720_000) === '1h 02m ago');
check('formatAge null', formatAge(null) === null);
check('formatAge negative', formatAge(-5) === null);

const base = {
  source: 'live' as const, online: true, visible: true,
  inFlight: false, ageMs: CONNECTION_RECHECK_MS,
};
check('recheck due at cadence', shouldRecheckConnection(base));
check('no recheck before cadence',
  !shouldRecheckConnection({ ...base, ageMs: CONNECTION_RECHECK_MS - 1 }));
check('recheck when never checked',
  shouldRecheckConnection({ ...base, ageMs: null }));
check('demo never auto-rechecks',
  !shouldRecheckConnection({ ...base, source: 'demo', ageMs: null }));
check('offline never auto-rechecks',
  !shouldRecheckConnection({ ...base, online: false, ageMs: null }));
check('hidden tab never auto-rechecks',
  !shouldRecheckConnection({ ...base, visible: false, ageMs: null }));
check('in-flight check is not duplicated',
  !shouldRecheckConnection({ ...base, inFlight: true, ageMs: null }));

// Disconnected/error recovery cadence: a transient slow first check
// must not leave the not-connected banner up for the full 60 s.
check('disconnected rechecks at fast cadence',
  shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS, lastStatus: 'disconnected',
  }));
check('disconnected does not recheck before fast cadence',
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS - 1, lastStatus: 'disconnected',
  }));
check('error status also uses fast cadence',
  shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS, lastStatus: 'error',
  }));
check('connected keeps the 60 s cadence (no extra load when healthy)',
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS, lastStatus: 'connected',
  }));
check('unknown status keeps the 60 s cadence',
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS, lastStatus: null,
  }));
check('fast cadence still respects offline/hidden/in-flight',
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS,
    lastStatus: 'disconnected', online: false,
  }) &&
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS,
    lastStatus: 'disconnected', visible: false,
  }) &&
  !shouldRecheckConnection({
    ...base, ageMs: DISCONNECTED_RECHECK_MS,
    lastStatus: 'disconnected', inFlight: true,
  }));

console.log(`liveFreshness: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} live-freshness test(s) failed`);
