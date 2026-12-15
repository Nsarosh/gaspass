/**
 * Tests for verify-claims.mjs verdict discipline —
 * node --test scripts/verify-claims.test.mjs
 *
 * Regression: a missing claim used to crash the verifier with a
 * TypeError stack trace and no verdict summary (e.g. removing
 * op1-singleton-failed died at `.outcome` on undefined). A missing
 * or malformed claim must instead be a clear FAIL verdict with
 * exit 1, the remaining checks must still run, and an unparseable
 * evidence file must also end in a FAIL summary, not a crash.
 *
 * Each test copies the exact tree verify-claims.mjs reads into a
 * temp directory and runs the copied script there; the committed
 * evidence is never touched.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Everything verify-claims.mjs reads: claims + cross-check evidence,
// judge docs, corpus dirs, claim source paths, app routes.
const COPY_PATHS = [
  'scripts/verify-claims.mjs',
  'evidence', 'deployments', 'app/src/data', 'app/src/routeHash.ts',
  'sdk/package.json', 'TEST_EVIDENCE.md',
  'README.md', 'SUBMISSION_README.md', 'SUBMISSION_PROOF.md',
  'SUBMISSION_CHECKLIST.md', 'FINAL_SUBMISSION_SUMMARY.md',
  'EVIDENCE_PACK_INDEX.md', 'SECURITY.md',
  'docs/QUICKSTART.md', 'docs/EVALUATOR_CHECKLIST.md', 'docs/FAQ.md',
  'docs/LIMITATIONS.md', 'docs/CI.md', 'sdk/README.md',
  'docs/submission/FINAL_FORM_DRAFT.md', 'docs/submission/README.md',
  'docs/submission/FORM_TRACK1_FROZEN.md',
  'docs/submission/FORM_TRACK2_FROZEN.md', 'docs/EVIDENCE_MAP.md',
  'docs/REVIEWER_MANUAL.md', 'docs/VERIFY_EVERY_CLAIM.md',
  'docs/archive/SECURITY_REPORT.md',
  'docs/DEMO_SCRIPT.md', 'docs/DEMO_V6_STORYBOARD.md',
];

function runInTempTree(mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'gaspass-verify-claims-'));
  try {
    for (const rel of COPY_PATHS) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      cpSync(join(root, rel), join(dir, rel), { recursive: true });
    }
    if (mutate) mutate(dir);
    return spawnSync(process.execPath,
      [join(dir, 'scripts/verify-claims.mjs')], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const editClaims = (dir, fn) => {
  const path = join(dir, 'evidence/claims.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  fn(data);
  writeFileSync(path, JSON.stringify(data));
};

test('unmutated copy passes 99/99 with exit 0', () => {
  const res = runInTempTree(null);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /claims: 99 pass, 0 fail \(20 claims\)/);
});

test('missing claim: FAIL verdict + exit 1, remaining checks still run, no crash', () => {
  const res = runInTempTree((dir) => editClaims(dir, (data) => {
    data.claims = data.claims.filter((c) => c.id !== 'op1-singleton-failed');
  }));
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /FAIL op1 failure disclosed, not success/);
  // Checks after the missing claim still ran (not aborted at it):
  assert.match(res.stdout, /PASS I1 aggregate op2-op5/);
  assert.match(res.stdout, /claims: \d+ pass, [1-9]\d* fail \(19 claims\)/);
  assert.doesNotMatch(res.stdout + res.stderr, /TypeError|at file:/);
});

test('malformed claim field: FAIL verdict, no crash', () => {
  const res = runInTempTree((dir) => editClaims(dir, (data) => {
    const recon = data.claims.find(
      (c) => c.id === 'native-live-locked-reconciliation');
    delete recon.wei;
  }));
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /FAIL native locked reconciliation/);
  assert.match(res.stdout, /claims: \d+ pass, [1-9]\d* fail \(20 claims\)/);
  assert.doesNotMatch(res.stdout + res.stderr, /TypeError|at file:/);
});

test('unparseable claims.json: FAIL summary + exit 1, no stack trace', () => {
  const res = runInTempTree((dir) => {
    writeFileSync(join(dir, 'evidence/claims.json'), '{ not json');
  });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /FAIL verify-claims aborted:/);
  assert.match(res.stdout, /claims: 0 pass, 1 fail \(0 claims\)/);
  assert.doesNotMatch(res.stdout + res.stderr, /at file:|Node\.js v/);
});
