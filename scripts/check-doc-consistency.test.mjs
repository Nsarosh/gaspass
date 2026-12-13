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
    `sponsor ${SPONSOR} deployed, funded 205 PROS, locked 204.999772581 PROS, live-proven.`,
    '*HISTORICAL dashboard capture above, not current state (captured 2026-12-12):*',
  ].join('\n'),
  limitations: [
    `gaspass-sdk v${sdkVersion}; organizer reply received 2026-12-12;`,
    `sponsor ${SPONSOR}, locked 204.999772581 PROS, funded 205 PROS, live-proven.`,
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
