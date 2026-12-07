/**
 * validation.test.ts — input validation (no chain needed).
 *
 * Every public SDK method validates client-side first; a malformed call
 * must throw a typed ValidationError here, never a malformed
 * transaction, UserOp, or bundler request.
 */
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  assertAddress,
  assertBytes32,
  assertExecuteCall,
  assertExpiry,
  assertHex,
  assertHttpUrl,
  assertNonNegativeBigint,
  assertPositiveBigint,
} from '../src/validation.js';

const ADDR = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const POLICY_ID = `0x${'ab'.repeat(32)}` as const;
const SELECTOR_DATA = '0xb61d27f6' as const;

describe('assertAddress', () => {
  it('accepts a lowercase address and returns the checksummed form', () => {
    expect(assertAddress(ADDR.toLowerCase(), 'to')).toBe(ADDR);
  });
  it('rejects a short address, a non-hex address, and a non-string', () => {
    expect(() => assertAddress('0x1234', 'to')).toThrow(ValidationError);
    expect(() => assertAddress('not-an-address', 'to')).toThrow(ValidationError);
    expect(() => assertAddress(123, 'to')).toThrow(ValidationError);
    expect(() => assertAddress(undefined, 'to')).toThrow(ValidationError);
  });
});

describe('assertBytes32', () => {
  it('accepts exactly 32 bytes', () => {
    expect(assertBytes32(POLICY_ID, 'policyId')).toBe(POLICY_ID);
  });
  it('rejects 31/33 bytes and non-hex', () => {
    expect(() => assertBytes32(`0x${'ab'.repeat(31)}`, 'policyId')).toThrow(ValidationError);
    expect(() => assertBytes32(`0x${'ab'.repeat(33)}`, 'policyId')).toThrow(ValidationError);
    expect(() => assertBytes32('policy', 'policyId')).toThrow(ValidationError);
  });
});

describe('assertHex', () => {
  it('accepts 0x-prefixed hex and rejects the rest', () => {
    expect(assertHex('0x', 'data')).toBe('0x');
    expect(() => assertHex('1234', 'data')).toThrow(ValidationError);
    expect(() => assertHex(0, 'data')).toThrow(ValidationError);
  });
});

describe('bigint validators', () => {
  it('assertNonNegativeBigint accepts 0n and positives, rejects negatives/floats/strings', () => {
    expect(assertNonNegativeBigint(0n, 'v')).toBe(0n);
    expect(assertNonNegativeBigint(5n, 'v')).toBe(5n);
    expect(() => assertNonNegativeBigint(-1n, 'v')).toThrow(ValidationError);
    expect(() => assertNonNegativeBigint(1.5, 'v')).toThrow(ValidationError);
    expect(() => assertNonNegativeBigint('1', 'v')).toThrow(ValidationError);
  });
  it('assertPositiveBigint additionally rejects 0n', () => {
    expect(assertPositiveBigint(1n, 'v')).toBe(1n);
    expect(() => assertPositiveBigint(0n, 'v')).toThrow(ValidationError);
  });
});

describe('assertHttpUrl', () => {
  it('accepts http/https and rejects other schemes and garbage', () => {
    expect(assertHttpUrl('http://127.0.0.1:3000', 'u')).toBe('http://127.0.0.1:3000');
    expect(assertHttpUrl('https://example.invalid', 'u')).toBe('https://example.invalid');
    expect(() => assertHttpUrl('ftp://example.invalid', 'u')).toThrow(ValidationError);
    expect(() => assertHttpUrl('not a url', 'u')).toThrow(ValidationError);
  });
});

describe('assertExpiry', () => {
  it('accepts 0n (never expires) and a future timestamp', () => {
    expect(assertExpiry(0n, 'expiry')).toBe(0n);
    const future = BigInt(Math.floor(Date.now() / 1000) + 3600);
    expect(assertExpiry(future, 'expiry')).toBe(future);
  });
  it('rejects a past timestamp', () => {
    const past = BigInt(Math.floor(Date.now() / 1000) - 60);
    expect(() => assertExpiry(past, 'expiry')).toThrow(ValidationError);
  });
});

describe('assertExecuteCall', () => {
  it('accepts { to, data } and defaults value to 0n', () => {
    expect(assertExecuteCall({ to: ADDR, data: SELECTOR_DATA })).toEqual({
      to: ADDR,
      data: SELECTOR_DATA,
      value: 0n,
    });
    expect(
      assertExecuteCall({ to: ADDR, data: SELECTOR_DATA, value: 7n }).value,
    ).toBe(7n);
  });
  it('rejects empty/short data (the paymaster reverts EmptyCallData)', () => {
    expect(() => assertExecuteCall({ to: ADDR, data: '0x' })).toThrow(ValidationError);
    expect(() => assertExecuteCall({ to: ADDR, data: '0x123456' })).toThrow(ValidationError);
  });
  it('rejects a bad target, a negative value, and a non-object', () => {
    expect(() => assertExecuteCall({ to: 'nope', data: SELECTOR_DATA })).toThrow(ValidationError);
    expect(() => assertExecuteCall({ to: ADDR, data: SELECTOR_DATA, value: -1n })).toThrow(
      ValidationError,
    );
    expect(() => assertExecuteCall(null)).toThrow(ValidationError);
    expect(() => assertExecuteCall('call')).toThrow(ValidationError);
  });
});
