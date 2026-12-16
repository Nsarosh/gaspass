#!/usr/bin/env node
/**
 * check-counts-manifest.test.mjs — mutation self-test for the
 * counts-manifest gate (scripts/check-counts-manifest.mjs).
 *
 * A gate that cannot fail proves nothing, so each test below takes
 * the real manifest, mutates exactly one field, and requires the
 * gate to FAIL naming that field; the unmutated manifest must PASS.
 * Mutations run on in-memory / temp copies only — the committed
 * manifest and every source file are never touched.
 *
 * These mutation cases are a separate check set from the Judge
 * Verify-All panel and its +1 gwei tamper claim (exactly 3 checks
 * flip there); nothing here recomputes or changes that claim.
 *
 * Run: node --test scripts/check-counts-manifest.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkCountsManifest, countTestFiles,
} from './check-counts-manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/counts-manifest.json'), 'utf8'),
);
const run = (mutated) => checkCountsManifest({ root, manifest: mutated });
const mutated = (patch) => ({ ...manifest, ...patch });

test('unmutated manifest passes every check', () => {
  const { problems, checks } = run(manifest);
  assert.deepEqual(problems, []);
  assert.ok(checks >= 40, `expected at least 40 checks, got ${checks}`);
});

test('countTestFiles counts *.test.ts on disk, recursively, nothing else', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gaspass-count-test-files-'));
  try {
    mkdirSync(join(dir, 'test', 'nested'), { recursive: true });
    writeFileSync(join(dir, 'test', 'a.test.ts'), '');
    writeFileSync(join(dir, 'test', 'nested', 'b.test.ts'), '');
    writeFileSync(join(dir, 'test', 'helper.ts'), '');
    writeFileSync(join(dir, 'test', 'nested', 'c.test.tsx'), '');
    assert.equal(countTestFiles(dir, 'test'), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mutation: sdkTestFiles off by one fails against the disk count', () => {
  // Regression: sdkTestFiles used to be checked only against the
  // README string, so manifest + README could agree on a file count
  // the tree does not have. The disk count must now name itself.
  const { problems } = run(mutated({
    sdkTestFiles: manifest.sdkTestFiles + 1,
  }));
  assert.ok(
    problems.some((p) => p.startsWith('sdkTestFiles:') &&
      p.includes('on disk under sdk/test/')),
    `gate must fail naming the sdk/test disk count, got: ${problems.join(' | ')}`,
  );
});

test('mutation: appSuites off by one fails against disk and test chain', () => {
  const { problems } = run(mutated({
    appSuites: manifest.appSuites + 1,
  }));
  assert.ok(
    problems.some((p) => p.startsWith('appSuites:') &&
      p.includes('on disk under app/src/')),
    `gate must fail naming the app/src disk count, got: ${problems.join(' | ')}`,
  );
  assert.ok(
    problems.some((p) => p.startsWith('appSuites:') &&
      p.includes('app/package.json test chain')),
    `gate must fail naming the app test chain, got: ${problems.join(' | ')}`,
  );
});

test('mutation: locked balance off by 1 wei fails naming lockedWei', () => {
  const { problems } = run(mutated({
    lockedWei: String(BigInt(manifest.lockedWei) + 1n),
  }));
  assert.ok(problems.length > 0, 'gate must fail on a 1-wei locked drift');
  assert.ok(
    problems.every((p) => p.startsWith('lockedWei:')),
    `every mismatch must name lockedWei, got: ${problems.join(' | ')}`,
  );
});

test('mutation: sender delta 1 wei instead of 0 fails naming senderDeltaWei', () => {
  const { problems } = run(mutated({ senderDeltaWei: '1' }));
  assert.equal(problems.length, 1);
  assert.ok(problems[0].startsWith('senderDeltaWei:'));
});

test('mutation: claims 98/99 instead of 99/99 fails naming claimsChecksPass', () => {
  const { problems } = run(mutated({
    claimsChecksPass: manifest.claimsChecksPass - 1,
  }));
  assert.ok(problems.length > 0, 'gate must fail on a claims-count drift');
  assert.ok(
    problems.every((p) => p.startsWith('claimsChecksPass:')),
    `every mismatch must name claimsChecksPass, got: ${problems.join(' | ')}`,
  );
});

test('mutation: previous npm version fails naming npmVersion', () => {
  const [major, minor, patch] = manifest.npmVersion.split('.').map(Number);
  const previous = `${major}.${minor}.${patch - 1}`;
  const { problems } = run(mutated({ npmVersion: previous }));
  assert.ok(problems.length > 0, 'gate must fail on a stale npm version');
  assert.ok(
    problems.every((p) => p.startsWith('npmVersion:')),
    `every mismatch must name npmVersion, got: ${problems.join(' | ')}`,
  );
});

test('mutation: extended total without the M/F split fails', () => {
  // F alone is 20 attempts / 18 landed; claiming that as the
  // extended total must fail against the M + F arithmetic.
  const { problems } = run(mutated({
    extendedAttempts: manifest.extendedFAttempts,
    extendedLanded: manifest.extendedFLanded,
  }));
  assert.ok(problems.length > 0, 'gate must fail when the extended scope is misstated');
  assert.ok(problems[0].startsWith('extendedAttempts/extendedLanded:'));
});

test('CLI: mutated temp copy exits 1, restored manifest exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gaspass-counts-manifest-'));
  try {
    const copyPath = join(dir, 'counts-manifest.json');
    const cli = join(root, 'scripts/check-counts-manifest.mjs');
    writeFileSync(copyPath, JSON.stringify(mutated({
      lockedWei: String(BigInt(manifest.lockedWei) + 1n),
    })));
    const bad = spawnSync(process.execPath, [cli, '--manifest', copyPath],
      { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /counts-manifest FAIL/);
    assert.match(bad.stderr, /lockedWei:/);
    // Restore: the same temp copy with the real values passes.
    writeFileSync(copyPath, JSON.stringify(manifest));
    const good = spawnSync(process.execPath, [cli, '--manifest', copyPath],
      { encoding: 'utf8' });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /counts-manifest PASS/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: unknown flag refuses with exit 2 instead of passing on the default manifest', () => {
  const cli = join(root, 'scripts/check-counts-manifest.mjs');
  const bad = spawnSync(process.execPath, [cli, '--manfest', '/tmp/nope.json'],
    { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /Usage:/);
});

test('CLI: running through a symlink still runs the gate (realpath main guard)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gaspass-counts-symlink-'));
  try {
    const link = join(dir, 'gate-link.mjs');
    symlinkSync(join(root, 'scripts/check-counts-manifest.mjs'), link);
    const good = spawnSync(process.execPath, [link], { encoding: 'utf8' });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /counts-manifest PASS/);
    const bad = spawnSync(process.execPath, [link, '--bogus'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
