/**
 * Tests for judge-repro.sh step verdicts —
 * node --test scripts/judge-repro.test.mjs
 *
 * Regression: step() used to record ANY exit 3 as SKIP, so an
 * unexpected exit 3 from any step produced a PASS WITH SKIP verdict
 * (exit 0) for a check that had actually failed. The only documented
 * skip is step 7's doc-claims gate when python3 is not on PATH
 * (QUICKSTART promises the judge path needs no Python); that path
 * sets SKIP_REASON and returns 3, and step() honours exit 3 as SKIP
 * only with that reason set by the step itself.
 *
 * The harness below extracts the real globals + step() from
 * judge-repro.sh and drives them with fake steps, so the verdict
 * logic under test is the shipped code, not a copy.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'judge-repro.sh'), 'utf8');

test('judge-repro.sh parses (bash -n)', () => {
  const res = spawnSync('bash', ['-n', join(root, 'judge-repro.sh')],
    { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
});

test('only one documented skip: a single return 3, gated on SKIP_REASON', () => {
  assert.equal((source.match(/return 3/g) ?? []).length, 1,
    'exactly one step may return the skip code');
  assert.match(source,
    /SKIP_REASON='doc-claims gate did not run: python3 not on PATH'\s*\n\s*return 3/,
    'the skip return must set the documented reason first');
  assert.match(source, /\[ "\$code" -eq 3 \] && \[ -n "\$SKIP_REASON" \]/,
    'step() must require the documented reason, not exit 3 alone');
});

test('unexpected exit 3 is FAIL; documented skip is SKIP; exit 0 is PASS', () => {
  const start = source.indexOf('FAILURES=0');
  const end = source.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, 'globals + step() block found');
  const harness = [
    'set -uo pipefail',
    'STEP_NAMES=()',
    'STEP_RESULTS=()',
    source.slice(start, end + 3),
    'unexpected() { return 3; }',
    "documented() { SKIP_REASON='doc-claims gate did not run: python3 not on PATH'; return 3; }",
    'passing() { return 0; }',
    "step 'unexpected exit 3' unexpected",
    "step 'documented skip' documented",
    "step 'passing' passing",
    'echo "FAILURES=${FAILURES} SKIPS=${SKIPS}"',
    'printf "RESULT: %s\\n" "${STEP_RESULTS[@]}"',
  ].join('\n');
  const res = spawnSync('bash', ['-c', harness], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /FAILURES=1 SKIPS=1/);
  assert.match(res.stdout, /RESULT: FAIL \(exit 3\)/);
  assert.match(res.stdout,
    /RESULT: SKIP \(doc-claims gate did not run: python3 not on PATH\)/);
  assert.match(res.stdout, /RESULT: PASS/);
  assert.doesNotMatch(res.stdout, /--- SKIP: unexpected exit 3/);
});
