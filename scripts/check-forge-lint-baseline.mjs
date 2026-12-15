#!/usr/bin/env node
/**
 * Forge-lint baseline gate for contracts/ (manual-review hardening).
 *
 * `forge lint contracts` exits 0 even with warnings, so without this
 * gate the warning count can only grow silently. This script counts
 * warnings per lint category and fails CI when any category grows
 * past its recorded baseline or a new category appears. A decrease
 * passes with a notice to lower the baseline in the same commit.
 *
 * Why a baseline instead of zero: the current 130 warnings are
 * triaged in docs/STATIC_ANALYSIS_REPORT.md (intentional patterns —
 * e.g. divide-before-multiply is the civil-calendar algorithm in
 * QuotaEngine._monthIndex; uninitialized-local is Solidity's
 * zero-default used fail-closed). Fixing them by editing contract
 * sources would change the verified-source hash of deployed
 * contracts for no behavioural gain, so the honest gate is
 * "never worse than the triaged baseline", not a cosmetic zero.
 *
 * Test/script lint noise (416 environment-read-across-mutation
 * warnings from vm.warp patterns) is out of scope: this gate covers
 * shipped contract sources only.
 *
 * Usage: node scripts/check-forge-lint-baseline.mjs [lint-log-file]
 * Without an argument it runs `forge lint contracts` itself.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Triaged baseline, measured 2026-12-13 with forge 1.10.1. */
const BASELINE = {
  'unsafe-typecast': 53,
  'block-timestamp': 19,
  'uninitialized-local': 15,
  'reentrancy-events': 13,
  'require-revert-in-loop': 8,
  'missing-zero-check': 7,
  'missing-events-access-control': 4,
  'return-bomb': 3,
  'divide-before-multiply': 3,
  'reentrancy-no-eth': 2,
  'reentrancy-eth': 2,
  'unused-return': 1,
};

function lintOutput() {
  const file = process.argv[2];
  if (file) return readFileSync(file, 'utf8');
  // forge lint writes diagnostics to stderr and exits 0 for
  // warning-severity findings; count both streams so a future
  // stream change cannot turn this gate into a false pass.
  const run = spawnSync('forge', ['lint', 'contracts'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
  if (!/^(?:warning|error)\[/m.test(output) && run.status !== 0) {
    throw new Error(`forge lint failed (exit ${run.status}) with no diagnostics:\n${output}`);
  }
  return output;
}

if (process.argv.length > 3) {
  console.error('usage: node scripts/check-forge-lint-baseline.mjs [lint-log-file]');
  process.exit(2);
}
const counts = {};
for (const match of lintOutput().matchAll(/^(?:warning|error)\[([a-z-]+)\]/gm)) {
  counts[match[1]] = (counts[match[1]] ?? 0) + 1;
}

// No diagnostics at all is a FAIL, not a pass (bughunt-s1): an empty
// or truncated lint log parsed to zero warnings and every category
// read as "below baseline". A genuine zero-warning run must lower
// the baseline to zero in the same commit, deliberately.
if (Object.keys(counts).length === 0) {
  console.log('FAIL no forge-lint diagnostics parsed — empty/truncated log or output format changed; refusing to pass on no evidence');
  console.log('Forge-lint baseline gate: FAIL');
  process.exit(1);
}
let failed = false;
const categories = [...new Set([...Object.keys(BASELINE), ...Object.keys(counts)])].sort();
for (const category of categories) {
  const baseline = BASELINE[category] ?? 0;
  const actual = counts[category] ?? 0;
  if (actual > baseline) {
    console.log(`FAIL ${category}: ${actual} > baseline ${baseline}`);
    failed = true;
  } else if (actual < baseline) {
    console.log(
      `ok   ${category}: ${actual} < baseline ${baseline} — lower the baseline in this commit`,
    );
  } else {
    console.log(`ok   ${category}: ${actual} (baseline ${baseline})`);
  }
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
const baselineTotal = Object.values(BASELINE).reduce((a, b) => a + b, 0);
console.log(`forge lint contracts: ${total} warnings (baseline ${baselineTotal})`);
if (failed) {
  console.log(
    'Forge-lint baseline gate: FAIL — fix the new warnings or, if intentional, ' +
      'triage them in docs/STATIC_ANALYSIS_REPORT.md and raise the baseline in the same commit.',
  );
  process.exit(1);
}
console.log('Forge-lint baseline gate: PASS');
