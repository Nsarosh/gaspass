#!/usr/bin/env node
/**
 * check-app-test-count.mjs — exact app test-case count gate.
 *
 * The app suites print per-suite summaries in two shapes:
 *   "N passed, 0 failed"          (most suites)
 *   "all N checks passed — ..."   (evidence/judge-path suites)
 * This gate sums both shapes from a captured `npm --prefix app test`
 * log and fails unless the total equals counts-manifest appTests
 * exactly — deleting a test case (or a whole suite summary) can no
 * longer leave every gate green while docs keep claiming the old
 * count. Any "N failed" with N > 0 also fails.
 *
 * Usage: node scripts/check-app-test-count.mjs <log-file>
 * Tests: node --test scripts/check-app-test-count.test.mjs
 */
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function countAppTests(log) {
  let passed = 0;
  let failed = 0;
  let summaries = 0;
  for (const m of log.matchAll(/(\d+) passed, (\d+) failed/g)) {
    passed += Number(m[1]);
    failed += Number(m[2]);
    summaries += 1;
  }
  for (const m of log.matchAll(/all (\d+) checks passed/g)) {
    passed += Number(m[1]);
    summaries += 1;
  }
  return { passed, failed, summaries };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const logPath = process.argv[2];
  if (!logPath) {
    console.error('usage: node scripts/check-app-test-count.mjs <log-file>');
    process.exit(2);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/counts-manifest.json'), 'utf8'),
  );
  const { passed, failed, summaries } = countAppTests(
    readFileSync(logPath, 'utf8'),
  );
  const ok =
    passed === manifest.appTests &&
    failed === 0 &&
    summaries === manifest.appSuites;
  console.log(
    `app test count: ${passed} passed / ${failed} failed across ` +
      `${summaries} suite summaries (manifest: ${manifest.appTests} ` +
      `tests, ${manifest.appSuites} suites) — ${ok ? 'PASS' : 'FAIL'}`,
  );
  process.exit(ok ? 0 : 1);
}
