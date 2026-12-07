/**
 * errors.test.ts — revert decoding against REAL encoded reverts.
 *
 * Each case encodes a genuine contract error with viem's
 * `encodeErrorResult` (using the generated error ABIs copied verbatim
 * from the Foundry build output) and asserts `decodeSponsorshipError`
 * maps it to the right typed error, code, and decoded details. No
 * hand-written revert strings, no mocks of the decoder.
 */
import { describe, expect, it } from 'vitest';
import { BaseError, encodeErrorResult, type Hex } from 'viem';
import {
  gasPassPaymasterErrorsAbi,
  gasPassRegistryErrorsAbi,
} from '../src/abis.generated.js';
import {
  BundlerError,
  GasBoundExceededError,
  GasPassError,
  GasPassErrorCode,
  PaymasterDepositTooLowError,
  PaymasterGasFloorError,
  PolicyInactiveError,
  QuotaExceededError,
  ReplayDetectedError,
  StreamCancelledError,
  TargetNotAllowedError,
  UserNotAuthorizedError,
  decodeSponsorshipError,
} from '../src/errors.js';

const POLICY_ID = `0x${'11'.repeat(32)}` as Hex;
const USER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
const TARGET = '0x00000000000000000000000000000000000000aa' as const;
const STREAM_ID = `0x${'22'.repeat(32)}` as Hex;

describe('decodeSponsorshipError — real encoded reverts', () => {
  it('GasBoundExceeded(uint256,uint256) → GasBoundExceededError with both bounds', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'GasBoundExceeded',
      args: [600_000n, 500_000n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(GasBoundExceededError);
    expect(err.code).toBe(GasPassErrorCode.GAS_BOUND_EXCEEDED);
    expect(err.revertName).toBe('GasBoundExceeded');
    expect(err.details).toEqual({ totalGasLimit: 600_000n, maxGasPerTx: 500_000n });
    expect(err.message).toContain('600000');
    expect(err.message).toContain('500000');
  });

  it('UserNotAuthorized(bytes32,address) → UserNotAuthorizedError', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'UserNotAuthorized',
      args: [POLICY_ID, USER],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(UserNotAuthorizedError);
    expect(err.code).toBe(GasPassErrorCode.USER_NOT_AUTHORIZED);
    expect(err.details).toEqual({ policyId: POLICY_ID, user: USER });
  });

  it('TargetNotAllowed(address) → TargetNotAllowedError', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'TargetNotAllowed',
      args: [TARGET],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(TargetNotAllowedError);
    expect(err.code).toBe(GasPassErrorCode.TARGET_NOT_ALLOWED);
  });

  it('InsufficientDailySpend → QuotaExceededError with DAILY_SPEND_EXCEEDED', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'InsufficientDailySpend',
      args: [100n, 40n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(QuotaExceededError);
    expect(err.code).toBe(GasPassErrorCode.DAILY_SPEND_EXCEEDED);
  });

  it('StreamDebitFailed(bytes32,uint256) → StreamCancelledError (R-1)', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'StreamDebitFailed',
      args: [STREAM_ID, 123n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(StreamCancelledError);
    expect(err.code).toBe(GasPassErrorCode.STREAM_CANCELLED);
    expect(err.details).toEqual({ streamId: STREAM_ID, amount: 123n });
  });

  it('PolicyNotFound(bytes32) → PolicyInactiveError with POLICY_NOT_FOUND', () => {
    const data = encodeErrorResult({
      abi: gasPassRegistryErrorsAbi,
      errorName: 'PolicyNotFound',
      args: [POLICY_ID],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PolicyInactiveError);
    expect(err.code).toBe(GasPassErrorCode.POLICY_NOT_FOUND);
  });

  it('FailedOpWithRevert wrapping a GasBoundExceeded decodes the INNER revert', () => {
    const inner = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'GasBoundExceeded',
      args: [600_000n, 500_000n],
    });
    const data = encodeErrorResult({
      abi: [
        {
          type: 'error',
          name: 'FailedOpWithRevert',
          inputs: [
            { name: 'opIndex', type: 'uint256' },
            { name: 'reason', type: 'string' },
            { name: 'revertData', type: 'bytes' },
          ],
        },
      ] as const,
      errorName: 'FailedOpWithRevert',
      args: [0n, 'AA33 reverted', inner],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(GasBoundExceededError);
    expect(err.code).toBe(GasPassErrorCode.GAS_BOUND_EXCEEDED);
  });

  it('FailedOp with an AA31 reason → PaymasterDepositTooLowError', () => {
    const data = encodeErrorResult({
      abi: [
        {
          type: 'error',
          name: 'FailedOp',
          inputs: [
            { name: 'opIndex', type: 'uint256' },
            { name: 'reason', type: 'string' },
          ],
        },
      ] as const,
      errorName: 'FailedOp',
      args: [0n, 'AA31 paymaster deposit too low'],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PaymasterDepositTooLowError);
    expect(err.code).toBe(GasPassErrorCode.PAYMASTER_DEPOSIT_TOO_LOW);
  });

  it('a bare "AA25 ..." reason string → ReplayDetectedError', () => {
    const err = decodeSponsorshipError(new Error('AA25 invalid account nonce'));
    expect(err).toBeInstanceOf(ReplayDetectedError);
    expect(err.code).toBe(GasPassErrorCode.REPLAY_DETECTED);
  });

  it('an unmapped revert becomes UNKNOWN_ERROR, never a throw', () => {
    const data = encodeErrorResult({
      abi: [
        { type: 'error', name: 'SomethingElse', inputs: [{ name: 'x', type: 'uint256' }] },
      ] as const,
      errorName: 'SomethingElse',
      args: [1n],
    });
    // 'SomethingElse' is in no contract ABI the SDK knows, so viem
    // cannot decode it either — the SDK reports UNKNOWN_ERROR rather
    // than throwing or inventing a mapping.
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(GasPassError);
    expect(err.code).toBe(GasPassErrorCode.UNKNOWN_ERROR);
    expect(err.revertName).toBeUndefined();
  });

  it('a plain Error with no revert data becomes a BundlerError', () => {
    const err = decodeSponsorshipError(new Error('fetch failed'));
    expect(err).toBeInstanceOf(BundlerError);
    expect(err.code).toBe(GasPassErrorCode.BUNDLER_ERROR);
  });

  it('a GasPassError passes through unchanged (same instance)', () => {
    const original = new TargetNotAllowedError('nope');
    expect(decodeSponsorshipError(original)).toBe(original);
  });
});

describe('decodeSponsorshipError — Finding 1 gas floors (Phase 7.2, defect 1.2)', () => {
  it('PmVerificationGasTooLow(uint256 declared, uint256 floor) → PaymasterGasFloorError, never UNKNOWN_ERROR', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmVerificationGasTooLow',
      args: [150_000n, 300_000n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PaymasterGasFloorError);
    expect(err.code).toBe(GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW);
    expect(err.revertName).toBe('PmVerificationGasTooLow');
    expect(err.details).toEqual({ declared: 150_000n, floor: 300_000n });
    expect(err.message).toContain('150000');
    expect(err.message).toContain('300000');
  });

  it('PmPostOpGasTooLow(uint256 declared, uint256 floor) → PaymasterGasFloorError, never UNKNOWN_ERROR', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmPostOpGasTooLow',
      args: [200_000n, 500_000n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PaymasterGasFloorError);
    expect(err.code).toBe(GasPassErrorCode.PM_POST_OP_GAS_TOO_LOW);
    expect(err.revertName).toBe('PmPostOpGasTooLow');
    expect(err.details).toEqual({ declared: 200_000n, floor: 500_000n });
    expect(err.message).toContain('200000');
    expect(err.message).toContain('500000');
  });

  it('boundary values (declared == floor) still decode with typed details', () => {
    const data = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmVerificationGasTooLow',
      args: [300_000n, 300_000n],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PaymasterGasFloorError);
    expect(err.code).toBe(GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW);
    expect(err.details).toEqual({ declared: 300_000n, floor: 300_000n });
  });

  it('FailedOpWithRevert wrapping a PmPostOpGasTooLow decodes the INNER revert', () => {
    const inner = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmPostOpGasTooLow',
      args: [200_000n, 500_000n],
    });
    const data = encodeErrorResult({
      abi: [
        {
          type: 'error',
          name: 'FailedOpWithRevert',
          inputs: [
            { name: 'opIndex', type: 'uint256' },
            { name: 'reason', type: 'string' },
            { name: 'revertData', type: 'bytes' },
          ],
        },
      ] as const,
      errorName: 'FailedOpWithRevert',
      args: [0n, 'AA33 reverted', inner],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PaymasterGasFloorError);
    expect(err.code).toBe(GasPassErrorCode.PM_POST_OP_GAS_TOO_LOW);
    expect(err.details).toEqual({ declared: 200_000n, floor: 500_000n });
  });

  it('truncated PmPostOpGasTooLow data never throws — degrades to UNKNOWN_ERROR, not a crash', () => {
    const full = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmPostOpGasTooLow',
      args: [200_000n, 500_000n],
    });
    // Selector only, args cut off: undecodable by viem.
    const truncated = full.slice(0, 10) as Hex;
    let err: GasPassError | undefined;
    expect(() => {
      err = decodeSponsorshipError(truncated);
    }).not.toThrow();
    expect(err).toBeInstanceOf(GasPassError);
    expect(err?.code).toBe(GasPassErrorCode.UNKNOWN_ERROR);
  });

  it('trailing garbage after a PmVerificationGasTooLow payload still decodes the intact args', () => {
    const full = encodeErrorResult({
      abi: gasPassPaymasterErrorsAbi,
      errorName: 'PmVerificationGasTooLow',
      args: [150_000n, 300_000n],
    });
    const garbage = `${full}deadbeef` as Hex;
    let err: GasPassError | undefined;
    expect(() => {
      err = decodeSponsorshipError(garbage);
    }).not.toThrow();
    // viem's decoder reads the selector + the two 32-byte words and
    // ignores trailing bytes, so the intact args still decode to the
    // typed error (the garbage cannot change the decoded values).
    expect(err).toBeInstanceOf(PaymasterGasFloorError);
    expect(err?.code).toBe(GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW);
    expect(err?.details).toEqual({ declared: 150_000n, floor: 300_000n });
  });
});

describe('decodeSponsorshipError — InvalidStatusTransition argument indexing (Phase 7.2, defect 1.3)', () => {
  it('decodes all three values: policyId a[0], from a[1], action a[2]', () => {
    const data = encodeErrorResult({
      abi: gasPassRegistryErrorsAbi,
      errorName: 'InvalidStatusTransition',
      args: [POLICY_ID, 3, 'activate revoked policy'],
    });
    const err = decodeSponsorshipError(data);
    expect(err).toBeInstanceOf(PolicyInactiveError);
    expect(err.code).toBe(GasPassErrorCode.POLICY_INACTIVE);
    expect(err.revertName).toBe('InvalidStatusTransition');
    expect(err.details).toEqual({
      policyId: POLICY_ID,
      from: 3,
      action: 'activate revoked policy',
    });
    expect(err.message).toContain('REVOKED');
    expect(err.message).toContain('activate revoked policy');
  });

  it('decodes every PolicyStatus value (DRAFT 0 / ACTIVE 1 / PAUSED 2 / REVOKED 3)', () => {
    const cases: Array<[number, string, string]> = [
      [0, 'DRAFT', 'pause non-active policy'],
      [1, 'ACTIVE', 'activate already-active policy'],
      [2, 'PAUSED', 'revoke already-revoked policy'],
      [3, 'REVOKED', 'authorize under revoked policy'],
    ];
    for (const [from, name, action] of cases) {
      const data = encodeErrorResult({
        abi: gasPassRegistryErrorsAbi,
        errorName: 'InvalidStatusTransition',
        args: [POLICY_ID, from, action],
      });
      const err = decodeSponsorshipError(data);
      expect(err.details).toEqual({ policyId: POLICY_ID, from, action });
      expect(err.message).toContain(name);
      expect(err.message).toContain(action);
    }
  });

  it('truncated InvalidStatusTransition data never throws — degrades to UNKNOWN_ERROR', () => {
    const full = encodeErrorResult({
      abi: gasPassRegistryErrorsAbi,
      errorName: 'InvalidStatusTransition',
      args: [POLICY_ID, 3, 'activate revoked policy'],
    });
    const truncated = full.slice(0, 10) as Hex;
    let err: GasPassError | undefined;
    expect(() => {
      err = decodeSponsorshipError(truncated);
    }).not.toThrow();
    expect(err).toBeInstanceOf(GasPassError);
    expect(err?.code).toBe(GasPassErrorCode.UNKNOWN_ERROR);
  });

  it('short args from a viem-decoded error never throw the factory (fail-safe, still typed)', () => {
    // Simulates viem handing the factory a short args array: the old
    // code read a[3] (undefined) as "action"; the fix must not throw
    // even when the args are incomplete.
    const decoded = new BaseError('short args');
    (decoded as unknown as Record<string, unknown>).errorName = 'InvalidStatusTransition';
    (decoded as unknown as Record<string, unknown>).args = [POLICY_ID];
    let err: GasPassError | undefined;
    expect(() => {
      err = decodeSponsorshipError(decoded);
    }).not.toThrow();
    expect(err).toBeInstanceOf(PolicyInactiveError);
    expect(err?.code).toBe(GasPassErrorCode.POLICY_INACTIVE);
    expect(err?.revertName).toBe('InvalidStatusTransition');
    expect(err?.details).toEqual({ policyId: POLICY_ID, from: undefined, action: undefined });
  });
});
