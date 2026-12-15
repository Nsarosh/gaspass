/**
 * native-verify.test.ts — pure native sponsored-tx verification.
 * Boundary/control fixtures mirror recorded evidence
 * (evidence/native-sponsor-live/): sender balance identical
 * before/after on both runs, reserve 150,000 x 1 gwei.
 */
import { describe, expect, it } from 'vitest';
import {
  formatNativeSponsoredTxVerification,
  verifyNativeSponsoredTx,
  type NativeSponsoredTxEvidence,
} from '../src/index.js';

const SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' as const;

const boundary: NativeSponsoredTxEvidence = {
  txType: '0x53',
  txSponsor: SPONSOR,
  expectedSponsor: SPONSOR,
  status: '0x0',
  valueWei: 0n,
  senderBalanceBeforeWei: 1_766_100_602_855_973_930n,
  senderBalanceAfterWei: 1_766_100_602_855_973_930n,
  reserveWei: 150_000_000_000_000n,
  gasLimit: 150_000n,
  maxFeePerGasWei: 1_000_000_000n,
  willPayApproved: true,
};

describe('verifyNativeSponsoredTx', () => {
  it('boundary run(0): status 0 still verifies, delta exactly 0', () => {
    const result = verifyNativeSponsoredTx(boundary);
    expect(result.verdict).toBe('verified');
    expect(result.executionStatus).toBe('0x0');
    expect(result.senderDeltaWei).toBe(0n);
  });

  it('control run(1): unchanged sender balance verifies', () => {
    const result = verifyNativeSponsoredTx({
      ...boundary,
      status: '0x1',
      senderBalanceBeforeWei: 57_999_999_979_000n,
      senderBalanceAfterWei: 57_999_999_979_000n,
    });
    expect(result.verdict).toBe('verified');
  });

  it('value-carrying call: value is sender-funded, gas delta still 0', () => {
    const result = verifyNativeSponsoredTx({
      ...boundary,
      status: '0x1',
      valueWei: 1_000_000_000_000_000n,
      senderBalanceAfterWei: boundary.senderBalanceBeforeWei! - 1_000_000_000_000_000n,
    });
    expect(result.verdict).toBe('verified');
    expect(result.senderDeltaWei).toBe(0n);
  });

  it('sender paid gas is a mismatch with the exact delta', () => {
    const result = verifyNativeSponsoredTx({
      ...boundary,
      senderBalanceAfterWei: boundary.senderBalanceBeforeWei! - 100n,
    });
    expect(result.verdict).toBe('mismatch');
    expect(result.senderDeltaWei).toBe(-100n);
    expect(result.checks.find((c) => c.id === 'sender-delta')?.status).toBe('fail');
  });

  it('missing balances or value is inconclusive, never verified', () => {
    expect(verifyNativeSponsoredTx({ txType: '0x53' }).verdict).toBe('inconclusive');
    const { valueWei: _dropped, ...noValue } = boundary;
    const result = verifyNativeSponsoredTx(noValue);
    expect(result.verdict).toBe('inconclusive');
    expect(result.senderDeltaWei).toBeNull();
  });

  it('wrong tx type or wrong sponsor mismatches by name', () => {
    const wrongType = verifyNativeSponsoredTx({ ...boundary, txType: '0x2' });
    expect(wrongType.verdict).toBe('mismatch');
    expect(wrongType.checks.find((c) => c.id === 'tx-type')?.status).toBe('fail');
    const wrongSponsor = verifyNativeSponsoredTx({
      ...boundary,
      expectedSponsor: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
    });
    expect(wrongSponsor.verdict).toBe('mismatch');
    expect(wrongSponsor.checks.find((c) => c.id === 'sponsor-match')?.status).toBe('fail');
  });

  it('reserve arithmetic is exact: 1 wei off mismatches', () => {
    const result = verifyNativeSponsoredTx({ ...boundary, reserveWei: 150_000_000_000_001n });
    expect(result.verdict).toBe('mismatch');
    expect(result.checks.find((c) => c.id === 'reserve-arithmetic')?.status).toBe('fail');
  });

  it('missing approval evidence is inconclusive; false approval mismatches', () => {
    const { willPayApproved: _dropped, ...noApproval } = boundary;
    expect(verifyNativeSponsoredTx(noApproval).verdict).toBe('inconclusive');
    expect(verifyNativeSponsoredTx({ ...boundary, willPayApproved: false }).verdict).toBe('mismatch');
  });

  it('rejects typo keys and malformed status/amounts', () => {
    expect(() =>
      verifyNativeSponsoredTx({ ...boundary, senderDelta: 0n } as NativeSponsoredTxEvidence),
    ).toThrow(/unknown option/);
    expect(() =>
      verifyNativeSponsoredTx({ ...boundary, status: 'success' as never }),
    ).toThrow(/status/);
    expect(() =>
      verifyNativeSponsoredTx({ ...boundary, reserveWei: 1n << 256n }),
    ).toThrow(/uint256/);
  });

  it('format states verdict, status, delta, and the status-0 rule', () => {
    const text = formatNativeSponsoredTxVerification(verifyNativeSponsoredTx(boundary));
    expect(text).toContain('verified');
    expect(text).toContain('executionStatus=0x0');
    expect(text).toContain('senderDeltaWei=0');
    expect(text).toContain('can still be correctly sponsored');
  });
});
