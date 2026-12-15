/** Tests for check-doc-consistency.mjs — node --test scripts/check-doc-consistency.test.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkDocs, SPONSOR } from './check-doc-consistency.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sdkVersion = JSON.parse(
  readFileSync(join(root, 'sdk', 'package.json'), 'utf8'),
).version;
const good = {
  readme: [
    '> **60-second judge box (start here).**',
    `npm \`gaspass-sdk\` v${sdkVersion}; organizer reply received 2026-12-12;`,
    `sponsor ${SPONSOR} deployed, 205 PROS locked 2026-12-13, locked 204.997850804 PROS, lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8.`,
    '*HISTORICAL dashboard capture above, not current state (captured 2026-12-12):*',
  ].join('\n'),
  limitations: [
    `gaspass-sdk v${sdkVersion}; organizer reply received 2026-12-12;`,
    `sponsor ${SPONSOR}, 205 PROS locked, 204.997850804 after proof, lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8.`,
  ].join('\n'),
  sdkVersion,
};

test('consistent docs pass', () => {
  assert.deepEqual(checkDocs(good), []);
});

test('real repo docs pass', () => {
  assert.deepEqual(
    checkDocs({
      readme: readFileSync(join(root, 'README.md'), 'utf8'),
      limitations: readFileSync(join(root, 'docs', 'LIMITATIONS.md'), 'utf8'),
      sdkVersion,
    }),
    [],
  );
});

test('stale sdk version on a current line fails', () => {
  const bad = { ...good, readme: good.readme + '\n[`gaspass-sdk`](x) v0.1.28' };
  assert.ok(checkDocs(bad).some((p) => p.includes('v0.1.28')));
});

test('historical sdk version mention is allowed', () => {
  const ok = {
    ...good,
    readme: good.readme + '\ndemo v8 recording counts, npm `gaspass-sdk` v0.1.29;',
  };
  assert.deepEqual(checkDocs(ok), []);
});

test('stale organizer phrase fails', () => {
  const bad = { ...good, limitations: good.limitations + '\nfunding pending, locked balance 0' };
  assert.ok(checkDocs(bad).some((p) => p.includes('funding pending')));
});

test('unlabelled screenshot caption fails', () => {
  const bad = {
    ...good,
    readme: good.readme.replace(
      '*HISTORICAL dashboard capture above, not current state (captured 2026-12-12):*',
      '*Dashboard capture above:*',
    ),
  };
  assert.ok(checkDocs(bad).some((p) => p.includes('HISTORICAL/DEMO')));
});

test('stale pre-funding phrase on a current line fails', () => {
  const bad = { ...good, limitations: good.limitations + '\nlocked balance 0, funding pending' };
  assert.ok(checkDocs(bad).some((p) => p.includes('locked balance 0')));
});

test('historical pre-funding mention is allowed', () => {
  const ok = {
    ...good,
    readme: good.readme + '\ndemo v9 recording-time: locked balance 0, funding pending (historical);',
  };
  assert.deepEqual(checkDocs(ok), []);
});

test('funded figures inside larger numbers do not pass', () => {
  const bad = {
    ...good,
    limitations: good.limitations
      .replace('205 PROS', '1205 PROS')
      .replace('204.997850804', '1204.9978508049')
      .replace('0xf074', 'a0xf074'),
  };
  const problems = checkDocs(bad);
  assert.ok(problems.some((p) => p.includes('funded state')));
  assert.ok(problems.some((p) => p.includes('lock tx')));
});

test('stale sdk version in install-pin form fails', () => {
  const bad = { ...good, readme: good.readme + '\nnpm install gaspass-sdk@0.1.28' };
  assert.ok(checkDocs(bad).some((p) => p.includes('v0.1.28')));
});

test('second unlabelled screenshot caption fails', () => {
  const bad = { ...good, readme: good.readme + '\n*Dashboard capture above:*' };
  assert.ok(checkDocs(bad).some((p) => p.includes('HISTORICAL/DEMO')));
});
