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
  hasPublishedRepoCountClaim, publishedSuiteClaims, recountChains,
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

test('mutation: nativeDeclines at the decline-batch scope (6) fails', () => {
  // 6 is the decline-batch scope; the headline total is 8 with
  // round-3 D4/D7. The field was unbound before, so 6 passed.
  const { problems } = run(mutated({ nativeDeclines: 6 }));
  assert.ok(problems.length > 0, 'gate must fail on a decline-total drift');
  assert.ok(
    problems.every((p) => p.startsWith('nativeDeclines:')),
    `every mismatch must name nativeDeclines, got: ${problems.join(' | ')}`,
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

test('mutation: publishedSdkTests credited above the repo count fails', () => {
  // Published npm v0.1.35 suite (1,030), repo suite 1,091; the
  // false-pass this field bans is crediting the published package
  // with more tests than the repo has.
  const { problems } = run(mutated({
    publishedSdkTests: manifest.sdkTests + 1,
  }));
  assert.ok(problems.length > 0, 'gate must fail when published exceeds repo count');
  assert.ok(
    problems.every((p) => p.startsWith('publishedSdkTests:')),
    `every mismatch must name publishedSdkTests, got: ${problems.join(' | ')}`,
  );
});

test('mutation: publishedSdkTests off by one the other way fails', () => {
  const { problems } = run(mutated({
    publishedSdkTests: manifest.publishedSdkTests - 1,
  }));
  assert.ok(problems.length > 0, 'gate must fail on a published-suite drift');
  assert.ok(
    problems.every((p) => p.startsWith('publishedSdkTests:')),
    `every mismatch must name publishedSdkTests, got: ${problems.join(' | ')}`,
  );
});

test('mutation: detector/monitor counts off by one fail naming the field', () => {
  for (const field of ['detectorTests', 'monitorTests']) {
    const { problems } = run(mutated({ [field]: manifest[field] - 1 }));
    assert.ok(problems.length > 0, `gate must fail on a ${field} drift`);
    assert.ok(
      problems.every((p) => p.startsWith(`${field}:`)),
      `every mismatch must name ${field}, got: ${problems.join(' | ')}`,
    );
  }
});

test('published-suite scanner: honest contrast forms yield only the published count', () => {
  const honest = [
    'SDK **986/986** (published npm v0.1.32 suite 981/981; +5 repo-only test since)',
    'published suite 981/981; repo suite 986/986 (+5 repo-only regression test)',
    'published npm `gaspass-sdk@0.1.32` suite 981/981, +5 repo-only test since (repo 986/986)',
    'published 981/981 suite (repo 986/986, +5 repo-only test since)',
    'published suite 981 tests; repo 986 (+5 repo-only test since)',
  ].join('\n');
  assert.deepEqual(
    publishedSuiteClaims(honest).map((c) => c.count),
    [981, 981, 981, 981, 981],
  );
  assert.equal(hasPublishedRepoCountClaim(honest, 986), false);
  // Reversed form (A-Z S3 2026-12-16): "N/N published suite" is a
  // published-suite claim too — a stale "999/999 published suite"
  // passed FAQ/PREFLIGHT_CLI while only the forward forms scanned.
  assert.deepEqual(
    publishedSuiteClaims('v0.1.35 (1,030/1,030 published suite, repo suite 1,091/1,091, +61 repo-only)')
      .map((c) => c.count),
    [1030],
  );
  assert.deepEqual(
    publishedSuiteClaims('published 2026-12-16, 999/999 published suite; repo 1,030/1,030')
      .map((c) => c.count),
    [999],
  );
  // No suite count claimed for the published package: not a claim.
  assert.deepEqual(
    publishedSuiteClaims('+ published SDK + live dashboard + 1,954 Foundry / 986 SDK (repo)'),
    [],
  );
});

test('published-suite scanner: the banned false-pass phrasing is caught', () => {
  const falsePass =
    'published npm v0.1.35 suite is 986/986, the same suite ' +
    '(previous v0.1.31 suite was 866)';
  assert.deepEqual(
    publishedSuiteClaims(falsePass).map((c) => c.count),
    [986],
  );
  assert.equal(hasPublishedRepoCountClaim(falsePass, 986), true);
});

test('recount chains: real chains sum to the manifest counts', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const chains = recountChains(readme);
  const sdk = chains.find((c) => c.kind === 'sdk');
  const app = chains.find((c) => c.kind === 'app');
  assert.equal(sdk.sum, manifest.sdkTests);
  assert.equal(sdk.claimed, manifest.sdkTests);
  assert.equal(app.sum, manifest.appTests);
  assert.equal(app.claimed, manifest.appTests);
  for (const rel of ['EVIDENCE_PACK_INDEX.md', 'SUBMISSION_README.md']) {
    const chain = recountChains(readFileSync(join(root, rel), 'utf8'))
      .find((c) => c.kind === 'sdk');
    assert.equal(chain.sum, manifest.sdkTests, rel);
    assert.equal(chain.claimed, manifest.sdkTests, rel);
  }
});

test('mutation: dropping a recount step breaks the chain sum', () => {
  // The live defect this gate now bans: the README SDK chain
  // dropped its +8 reconcile step and summed to 1,075 beside a
  // (= 1,083) claim; the app chain dropped its +4 round-2 step
  // and summed to 1,907 beside 1,911; EVIDENCE_PACK_INDEX /
  // SUBMISSION_README also dropped the +6 improvement step.
  // Removing any one step from the real text must make the
  // extracted sum disagree with the claimed total, which is
  // exactly what checkCountsManifest fails on.
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const noReconcile = readme.replace(
    ' + 8 reconcile fail-closed regression tests (fix-all round)', '');
  assert.notEqual(noReconcile, readme);
  const sdk = recountChains(noReconcile).find((c) => c.kind === 'sdk');
  assert.equal(sdk.sum, sdk.claimed - 8);
  const noRound2 = readme.replace(
    ' + 4 bug-hunt round-2 a11y/audit-script checks', '');
  assert.notEqual(noRound2, readme);
  const app = recountChains(noRound2).find((c) => c.kind === 'app');
  assert.equal(app.sum, app.claimed - 4);
  const evidence = readFileSync(
    join(root, 'EVIDENCE_PACK_INDEX.md'), 'utf8');
  const noImprovement = evidence.replace(
    ' + 6 improvement-session DX regression tests', '');
  assert.notEqual(noImprovement, evidence);
  const evSdk = recountChains(noImprovement).find((c) => c.kind === 'sdk');
  assert.equal(evSdk.sum, evSdk.claimed - 6);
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
