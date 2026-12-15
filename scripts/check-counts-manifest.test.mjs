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
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkCountsManifest } from './check-counts-manifest.mjs';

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
