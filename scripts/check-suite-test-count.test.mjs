import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseUnittestSummary, parseVitestSummary,
} from './check-suite-test-count.mjs';

const vitestLog = (tests, files = '53 passed (53)') => [
  ' Test Files  ' + files,
  '      Tests  ' + tests,
  '   Start at  08:30:00',
].join('\n');

test('vitest: exact SDK summary parses (986 tests, 53 files)', () => {
  assert.deepEqual(parseVitestSummary(vitestLog('986 passed (986)')), {
    filesPassed: 53, filesFailed: 0, filesSkipped: 0, filesTotal: 53,
    passed: 986, failed: 0, skipped: 0, total: 986,
  });
});

test('vitest mutation: one deleted case lowers the total (gate would FAIL)', () => {
  const s = parseVitestSummary(vitestLog('981 passed (981)'));
  assert.equal(s.passed, 981);
  assert.notEqual(s.passed, 986);
});

test('vitest: failures and skips are counted, not hidden', () => {
  const s = parseVitestSummary(
    vitestLog('1 failed | 984 passed | 1 skipped (986)', '1 failed | 52 passed (53)'),
  );
  assert.equal(s.failed, 1);
  assert.equal(s.skipped, 1);
  assert.equal(s.filesFailed, 1);
});

test('vitest: missing summary parses as null (crashed run fails closed)', () => {
  assert.equal(parseVitestSummary('Error: suite crashed\n'), null);
});

test('unittest: exact detector/monitor summaries parse', () => {
  assert.deepEqual(
    parseUnittestSummary('....\nRan 395 tests in 9.1s\n\nOK\n'),
    { ran: 395, ok: true, skipped: 0, failed: false },
  );
  assert.deepEqual(
    parseUnittestSummary('....\nRan 72 tests in 1.2s\n\nOK\n'),
    { ran: 72, ok: true, skipped: 0, failed: false },
  );
});

test('unittest mutation: one deleted case lowers Ran (gate would FAIL)', () => {
  const s = parseUnittestSummary('Ran 394 tests in 9.1s\n\nOK\n');
  assert.equal(s.ran, 394);
  assert.notEqual(s.ran, 395);
});

test('unittest: FAILED and skipped are reported, not hidden', () => {
  const failed = parseUnittestSummary(
    'Ran 395 tests in 9.1s\n\nFAILED (failures=1)\n',
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.failed, true);
  const skipped = parseUnittestSummary(
    'Ran 72 tests in 1.2s\n\nOK (skipped=2)\n',
  );
  assert.equal(skipped.skipped, 2);
  assert.equal(skipped.ok, false);
});

test('unittest: missing summary parses as null (fails closed)', () => {
  assert.equal(parseUnittestSummary('Traceback (most recent call last):\n'), null);
});
