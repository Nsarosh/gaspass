#!/usr/bin/env node
/**
 * check-suite-test-count.mjs — exact test-case count gate for the
 * SDK (vitest), detector, and monitor (Python unittest) suites.
 *
 * Same pattern as scripts/check-app-test-count.mjs: CI tees the
 * suite log, this gate parses the summary and fails unless the
 * counts equal scripts/counts-manifest.json exactly — deleting a
 * test case (or a whole file) can no longer leave CI green while
 * the docs keep claiming the old headline count. Any failure or
 * skip also fails: these suites are claimed fully green.
 *
 * Usage:
 *   node scripts/check-suite-test-count.mjs sdk <log-file>
 *   node scripts/check-suite-test-count.mjs detector <log-file>
 *   node scripts/check-suite-test-count.mjs monitor <log-file>
 * Tests: node --test scripts/check-suite-test-count.test.mjs
 */
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const stripAnsi = (log) => log.replace(/\u001b\[[0-9;]*m/g, '');

/**
 * Parse a vitest summary:
 *   Test Files  53 passed (53)
 *        Tests  986 passed (986)
 * Failure/skip segments ("1 failed | 985 passed (986)") are read
 * too, so a red or skipped case cannot hide behind the total.
 * Returns null when either summary line is missing (crashed run,
 * changed format) — the caller treats that as FAIL, never PASS.
 */
export function parseVitestSummary(log) {
  const clean = stripAnsi(log);
  const line = (label) =>
    clean.match(new RegExp(`^\\s*${label}\\s+(.+?)\\((\\d+)\\)\\s*$`, 'm'));
  const files = line('Test Files');
  const tests = line('Tests');
  if (!files || !tests) return null;
  const segment = (text, word) =>
    Number(text.match(new RegExp(`(\\d+) ${word}\\b`))?.[1] ?? 0);
  return {
    filesPassed: segment(files[1], 'passed'),
    filesFailed: segment(files[1], 'failed'),
    filesSkipped: segment(files[1], 'skipped'),
    filesTotal: Number(files[2]),
    passed: segment(tests[1], 'passed'),
    failed: segment(tests[1], 'failed'),
    skipped: segment(tests[1], 'skipped'),
    total: Number(tests[2]),
  };
}

/**
 * Parse a Python unittest summary:
 *   Ran 395 tests in 12.345s
 *
 *   OK
 * "OK (skipped=N)" and "FAILED (...)" are reported, not hidden.
 * Returns null when the "Ran N tests" line is missing.
 */
export function parseUnittestSummary(log) {
  const clean = stripAnsi(log);
  const ran = clean.match(/^Ran (\d+) tests? in /m);
  if (!ran) return null;
  return {
    ran: Number(ran[1]),
    ok: /^OK$/m.test(clean),
    skipped: Number(clean.match(/^OK \(skipped=(\d+)\)/m)?.[1] ?? 0),
    failed: /^FAILED\b/m.test(clean),
  };
}

const KINDS = {
  sdk: {
    manifestField: 'sdkTests',
    check: (log, manifest) => {
      const s = parseVitestSummary(log);
      if (!s) return { ok: false, detail: 'no vitest Test Files/Tests summary found' };
      const ok =
        s.passed === manifest.sdkTests &&
        s.total === manifest.sdkTests &&
        s.failed === 0 &&
        s.skipped === 0 &&
        s.filesPassed === manifest.sdkTestFiles &&
        s.filesTotal === manifest.sdkTestFiles &&
        s.filesFailed === 0 &&
        s.filesSkipped === 0;
      return {
        ok,
        detail:
          `${s.passed} passed / ${s.failed} failed / ${s.skipped} skipped ` +
          `of ${s.total} tests, ${s.filesPassed}/${s.filesTotal} files ` +
          `(manifest: ${manifest.sdkTests} tests, ${manifest.sdkTestFiles} files)`,
      };
    },
  },
  detector: { manifestField: 'detectorTests' },
  monitor: { manifestField: 'monitorTests' },
};
for (const kind of ['detector', 'monitor']) {
  KINDS[kind].check = (log, manifest) => {
    const expected = manifest[KINDS[kind].manifestField];
    const s = parseUnittestSummary(log);
    if (!s) return { ok: false, detail: 'no unittest "Ran N tests" summary found' };
    const ok = s.ran === expected && s.ok && !s.failed && s.skipped === 0;
    return {
      ok,
      detail:
        `Ran ${s.ran} tests, ${s.failed ? 'FAILED' : s.ok ? 'OK' : 'no OK verdict'}` +
        `${s.skipped ? `, ${s.skipped} skipped` : ''} ` +
        `(manifest: ${expected} tests)`,
    };
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [kind, logPath] = process.argv.slice(2);
  if (!KINDS[kind] || !logPath || process.argv.length !== 4) {
    console.error(
      'usage: node scripts/check-suite-test-count.mjs <sdk|detector|monitor> <log-file>',
    );
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/counts-manifest.json'), 'utf8'),
  );
  const { ok, detail } = KINDS[kind].check(readFileSync(logPath, 'utf8'), manifest);
  console.log(`${kind} test count: ${detail} — ${ok ? 'PASS' : 'FAIL'}`);
  process.exit(ok ? 0 : 1);
}
