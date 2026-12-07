/**
 * validation.ts — input validation for every public SDK method.
 *
 * Rule: validate EVERYTHING client-side before anything is built, signed,
 * or sent. A malformed call must throw a {@link ValidationError} here —
 * never a malformed transaction, UserOp, or bundler request.
 *
 * Validation is deliberately strict about the shapes the on-chain code
 * actually accepts:
 * - `to` must be a checksummed-or-lowercase valid address;
 * - `data` must be `0x`-prefixed hex AND at least 4 bytes long, because
 *   the paymaster reverts `EmptyCallData` on an inner call with no
 *   function selector (contracts/GasPassPaymaster.sol `_extractCalls`);
 * - `value` must be a non-negative bigint (no floats, no negative, no
 *   numeric strings — callers pass wei as bigint, unambiguously);
 * - `policyId` must be exactly 32 bytes (`bytes32`);
 * - `expiry` must be 0 (never expires) or a future unix timestamp.
 */
import { getAddress, isAddress, isHex, size, type Address, type Hex } from 'viem';
import { ValidationError } from './errors.js';

/** Validate an Ethereum address; returns the EIP-55 checksummed form. */
export function assertAddress(value: unknown, name: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) {
    throw new ValidationError(
      `${name} must be a valid Ethereum address, got: ${typeof value === 'string' ? value : typeof value}.`,
      { details: { [name]: value } },
    );
  }
  return getAddress(value);
}

/** Validate a `bytes32` value (policy ID, stream ID, ...). */
export function assertBytes32(value: unknown, name: string): Hex {
  if (typeof value !== 'string' || !isHex(value) || size(value) !== 32) {
    throw new ValidationError(
      `${name} must be a 32-byte hex value (0x + 64 hex characters), got: ${typeof value === 'string' ? value : typeof value}.`,
      { details: { [name]: value } },
    );
  }
  return value;
}

/** Validate `0x`-prefixed hex (calldata, signatures, init code). */
export function assertHex(value: unknown, name: string): Hex {
  if (typeof value !== 'string' || !isHex(value)) {
    throw new ValidationError(`${name} must be 0x-prefixed hex, got: ${typeof value === 'string' ? value : typeof value}.`, {
      details: { [name]: value },
    });
  }
  return value;
}

/** Validate a non-negative bigint amount (wei, gas, ...). No floats, no strings. */
export function assertNonNegativeBigint(value: unknown, name: string): bigint {
  if (typeof value !== 'bigint') {
    throw new ValidationError(
      `${name} must be a bigint (wei as a whole number), got ${typeof value}. Pass e.g. 0n or 1000000000000000000n — never a float or a decimal string.`,
      { details: { [name]: value } },
    );
  }
  if (value < 0n) {
    throw new ValidationError(`${name} must not be negative, got: ${value.toString()}.`, {
      details: { [name]: value.toString() },
    });
  }
  return value;
}

/** Validate a positive bigint (gas limits, ...). */
export function assertPositiveBigint(value: unknown, name: string): bigint {
  const v = assertNonNegativeBigint(value, name);
  if (v === 0n) {
    throw new ValidationError(`${name} must be greater than 0, got 0.`, { details: { [name]: '0' } });
  }
  return v;
}

/** Validate an HTTP(S) URL (bundler URL, RPC URL). */
export function assertHttpUrl(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${name} must be an HTTP(S) URL string, got ${typeof value}.`, {
      details: { [name]: value },
    });
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError(`${name} must be a valid URL, got: ${value}.`, { details: { [name]: value } });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError(`${name} must use http:// or https://, got: ${url.protocol}.`, {
      details: { [name]: value },
    });
  }
  return value;
}

/**
 * Validate an authorization expiry: `0n` (or omitted) means the
 * authorization never expires; any other value must be a unix timestamp
 * in the future. The registry reverts `AuthorizationExpiryInPast` for a
 * past expiry — catch it here instead of on-chain.
 */
export function assertExpiry(value: unknown, name = 'expiry'): bigint {
  const expiry = assertNonNegativeBigint(value, name);
  if (expiry !== 0n) {
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (expiry <= now) {
      throw new ValidationError(
        `${name} must be 0 (never expires) or a future unix timestamp; got ${expiry.toString()} (now is ${now.toString()}).`,
        { details: { [name]: expiry.toString(), now: now.toString() } },
      );
    }
  }
  return expiry;
}

/** The single call `execute()` will sponsor: target, calldata, value. */
export interface ExecuteCall {
  /** Target contract address (must be allowlisted under the policy). */
  to: Address;
  /** Calldata — at least a 4-byte function selector (paymaster rejects empty inner calls). */
  data: Hex;
  /** PHRS value in wei; always present after validation (defaults to 0n). */
  value: bigint;
}

export function assertExecuteCall(call: unknown): ExecuteCall {
  if (call === null || typeof call !== 'object') {
    throw new ValidationError(`execute() expects an object { to, data, value? }, got ${typeof call}.`, {
      details: { call },
    });
  }
  const { to, data, value } = call as Record<string, unknown>;
  const validTo = assertAddress(to, 'to');
  const validData = assertHex(data, 'data');
  if (size(validData) < 4) {
    throw new ValidationError(
      'data must be at least 4 bytes (a function selector). The paymaster reverts EmptyCallData on an inner call with no selector — a value-only sponsored call is not allowed.',
      { details: { data: validData } },
    );
  }
  const validValue = value === undefined ? 0n : assertNonNegativeBigint(value, 'value');
  return { to: validTo, data: validData, value: validValue };
}
