import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countAppTests } from './check-app-test-count.mjs';

test('sums both summary shapes', () => {
  const log = [
    '21 passed, 0 failed',
    'liveEvidence.test.ts: all 151 checks passed — identity holds',
    '7 passed, 0 failed',
  ].join('\n');
  assert.deepEqual(countAppTests(log), {
    passed: 179,
    failed: 0,
    summaries: 3,
  });
});

test('mutation: a deleted case lowers the total (gate would FAIL)', () => {
  const before = countAppTests('100 passed, 0 failed\nall 40 checks passed');
  const after = countAppTests('99 passed, 0 failed\nall 40 checks passed');
  assert.equal(before.passed - after.passed, 1);
});

test('failures are counted, not hidden', () => {
  assert.deepEqual(countAppTests('10 passed, 2 failed'), {
    passed: 10,
    failed: 2,
    summaries: 1,
  });
});
