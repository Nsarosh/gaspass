/** Tests for willpay-preview-matrix.mjs — node --test scripts/willpay-preview-matrix.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  encodeCheckPayment, evidenceProblems, resolveRpcUrl,
} from './willpay-preview-matrix.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)),
  'willpay-preview-matrix.mjs');

const A = '0x' + '11'.repeat(20);
const T = '0x' + '22'.repeat(20);

test('encodeCheckPayment rejects malformed words instead of shifting calldata', () => {
  assert.throws(() => encodeCheckPayment('0x1234', T, '0xa444f5e9', '150000', '1'), /user/);
  assert.throws(() => encodeCheckPayment(A, T, '0xa444f5e900', '150000', '1'), /selector/);
  assert.throws(() => encodeCheckPayment(A, T, '0xa444f5e9', '-1', '1'), /gasLimit/);
  assert.throws(
    () => encodeCheckPayment(A, T, '0xa444f5e9', '150000', (1n << 256n).toString()),
    /maxFee/,
  );
  assert.equal(encodeCheckPayment(A, T, '0xa444f5e9', '150000', '1').length, 330);
});

test('evidenceProblems refuses empty or duplicated recorded evidence', () => {
  assert.deepEqual(evidenceProblems({ boundaryChecks: [] }),
    ['boundaryChecks must be a non-empty array']);
  const row = { name: 'a', decision: {}, calldata: '0x', returnData: '0x' };
  assert.ok(evidenceProblems({ boundaryChecks: [row, row] }).length > 0);
  assert.deepEqual(evidenceProblems({ boundaryChecks: [row] }), []);
});

test('resolveRpcUrl: only explicit --rpc enables live; malformed argv throws', () => {
  assert.equal(resolveRpcUrl([]), null);
  assert.equal(resolveRpcUrl(['--rpc', 'http://127.0.0.1:8545']),
    'http://127.0.0.1:8545');
  assert.throws(() => resolveRpcUrl(['--rpc']), /usage/);
  assert.throws(() => resolveRpcUrl(['--rpc', '--live']), /usage/);
  assert.throws(() => resolveRpcUrl(['--rpc', 'a', '--rpc', 'b']), /usage/);
  assert.throws(() => resolveRpcUrl(['--live']), /unknown argument/);
});

test('ambient PHAROS_RPC_URL does NOT take the offline default live', () => {
  // Regression: the script used to fall back to process.env
  // .PHAROS_RPC_URL, so the documented offline run (and judge-repro
  // step 6) silently made live eth_calls whenever the shell had the
  // deployment-tooling variable exported. Point it at a dead local
  // port: any network attempt would print LIVE lines and exit 1.
  const res = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { ...process.env, PHAROS_RPC_URL: 'http://127.0.0.1:9/dead' },
  });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /offline mode: recorded evidence re-derived/);
  assert.doesNotMatch(res.stdout, /LIVE eth_call/);
  assert.match(res.stdout, /preview-matrix offline: 6 pass, 0 fail/);
});

test('explicit --rpc still goes live (and fails honestly when unreachable)', () => {
  const res = spawnSync(process.execPath,
    [script, '--rpc', 'http://127.0.0.1:9/dead'], { encoding: 'utf8' });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /LIVE eth_call/);
  assert.match(res.stdout, /preview-matrix live: 0 match, 9 mismatch\/unknown/);
});
