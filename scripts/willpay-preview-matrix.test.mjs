/** Tests for willpay-preview-matrix.mjs — node --test scripts/willpay-preview-matrix.test.mjs */
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeCheckPayment, evidenceProblems } from './willpay-preview-matrix.mjs';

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
