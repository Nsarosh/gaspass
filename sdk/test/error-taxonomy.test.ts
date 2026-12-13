/**
 * error-taxonomy.test.ts — the typed-error surface is public API.
 *
 * errors.test.ts pins revert *decoding*; this suite pins the
 * taxonomy itself: every exported subclass constructs with its
 * documented stable code, keeps `name`/`message`/`details`/
 * `revertName` intact, is `instanceof GasPassError` and `Error`,
 * and defaults `ambiguousSubmission` to false (only an explicitly
 * ambiguous bundler submission may set it — callers branch on it to
 * decide whether a retry could double-spend). A renamed code or a
 * subclass wired to the wrong code is a breaking API change and
 * must fail here, not in a consumer's error handler.
 *
 * Imports go through the package barrel (`src/index.ts`) so a class
 * dropped from the public exports also fails this suite.
 */
import { describe, expect, it } from 'vitest';
import {
  AccountFundingError,
  ActivationError,
  BundlerError,
  CircuitBreakerTrippedError,
  ConfigurationError,
  EntitlementInvalidError,
  GasBoundExceededError,
  GasPassError,
  GasPassErrorCode,
  InvalidExecutionError,
  InvalidPaymasterDataError,
  MaxSpendPerTxExceededError,
  NotAuthorizedCallerError,
  PaymasterDepositTooLowError,
  PaymasterGasFloorError,
  PaymasterPausedError,
  PaymasterValidationExpiredError,
  PolicyInactiveError,
  QuotaExceededError,
  RateLimitedError,
  ReplayDetectedError,
  ReservationAlreadyExistsError,
  ReservationAmountError,
  ReservationCallerNotAuthorizedError,
  ReservationError,
  ReservationExpiryError,
  ReservationInvalidStatusError,
  ReservationNotConfiguredError,
  ReservationNotFoundError,
  ReservationRequiredError,
  SelectorNotAllowedError,
  SignatureError,
  SponsorBudgetExhaustedError,
  StreamCancelledError,
  StreamError,
  TargetNotAllowedError,
  UserNotAuthorizedError,
  UserOpRevertedError,
  UserOpTimeoutError,
  ValidationError,
} from '../src/index.js';

type Ctor = new (
  message: string,
  options?: { details?: unknown; revertName?: string },
) => GasPassError;

/** Message-only subclasses and the stable code each must carry. */
const MESSAGE_ONLY: ReadonlyArray<readonly [Ctor, string]> = [
  [ValidationError, GasPassErrorCode.VALIDATION_ERROR],
  [ActivationError, GasPassErrorCode.ACTIVATION_ERROR],
  [ConfigurationError, GasPassErrorCode.CONFIGURATION_ERROR],
  [NotAuthorizedCallerError, GasPassErrorCode.NOT_SPONSOR_OR_ADMIN],
  [UserNotAuthorizedError, GasPassErrorCode.USER_NOT_AUTHORIZED],
  [EntitlementInvalidError, GasPassErrorCode.ENTITLEMENT_INVALID],
  [TargetNotAllowedError, GasPassErrorCode.TARGET_NOT_ALLOWED],
  [SelectorNotAllowedError, GasPassErrorCode.SELECTOR_NOT_ALLOWED],
  [InvalidExecutionError, GasPassErrorCode.INVALID_EXECUTION_SHAPE],
  [InvalidPaymasterDataError, GasPassErrorCode.INVALID_PAYMASTER_DATA],
  [GasBoundExceededError, GasPassErrorCode.GAS_BOUND_EXCEEDED],
  [MaxSpendPerTxExceededError, GasPassErrorCode.MAX_SPEND_PER_TX_EXCEEDED],
  [SponsorBudgetExhaustedError, GasPassErrorCode.SPONSOR_BUDGET_EXHAUSTED],
  [RateLimitedError, GasPassErrorCode.RATE_LIMITED],
  [PaymasterPausedError, GasPassErrorCode.PAYMASTER_PAUSED],
  [CircuitBreakerTrippedError, GasPassErrorCode.CIRCUIT_BREAKER_TRIPPED],
  [StreamCancelledError, GasPassErrorCode.STREAM_CANCELLED],
  [StreamError, GasPassErrorCode.STREAM_ERROR],
  [PaymasterDepositTooLowError, GasPassErrorCode.PAYMASTER_DEPOSIT_TOO_LOW],
  [PaymasterValidationExpiredError, GasPassErrorCode.PAYMASTER_VALIDATION_EXPIRED],
  [SignatureError, GasPassErrorCode.SIGNATURE_ERROR],
  [ReplayDetectedError, GasPassErrorCode.REPLAY_DETECTED],
  [AccountFundingError, GasPassErrorCode.ACCOUNT_FUNDING],
  [ReservationAlreadyExistsError, GasPassErrorCode.RESERVATION_ALREADY_EXISTS],
  [ReservationNotFoundError, GasPassErrorCode.RESERVATION_NOT_FOUND],
  [ReservationInvalidStatusError, GasPassErrorCode.RESERVATION_INVALID_STATUS],
  [ReservationNotConfiguredError, GasPassErrorCode.RESERVATION_NOT_CONFIGURED],
  [ReservationCallerNotAuthorizedError, GasPassErrorCode.RESERVATION_CALLER_NOT_AUTHORIZED],
  [ReservationRequiredError, GasPassErrorCode.RESERVATION_REQUIRED],
  [BundlerError, GasPassErrorCode.BUNDLER_ERROR],
  [UserOpTimeoutError, GasPassErrorCode.USEROP_RECEIPT_TIMEOUT],
  [UserOpRevertedError, GasPassErrorCode.USEROP_REVERTED],
];

describe('error taxonomy — every subclass carries its stable code', () => {
  it.each(MESSAGE_ONLY.map(([CtorClass, code]) => [CtorClass.name, CtorClass, code] as const))(
    '%s → %s, instanceof GasPassError/Error, fields intact',
    (_name, CtorClass, code) => {
      const err = new CtorClass('probe message', {
        details: { probe: 1n },
        revertName: 'ProbeRevert',
      });
      expect(err).toBeInstanceOf(GasPassError);
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe(CtorClass.name);
      // Guard against a typo'd GasPassErrorCode key making both
      // sides undefined and the equality below vacuous.
      expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/);
      expect(err.code).toBe(code);
      expect(err.message).toBe('probe message');
      expect(err.details).toEqual({ probe: 1n });
      expect(err.revertName).toBe('ProbeRevert');
      expect(err.ambiguousSubmission).toBe(false);
    },
  );

  it('reservation subclasses are also instanceof ReservationError', () => {
    for (const CtorClass of [
      ReservationAlreadyExistsError,
      ReservationNotFoundError,
      ReservationInvalidStatusError,
      ReservationNotConfiguredError,
      ReservationCallerNotAuthorizedError,
      ReservationRequiredError,
    ]) {
      expect(new CtorClass('x')).toBeInstanceOf(ReservationError);
    }
    expect(new ReservationAmountError('x')).toBeInstanceOf(ReservationError);
    expect(new ReservationExpiryError('x')).toBeInstanceOf(ReservationError);
  });

  it('code-parameterised subclasses default to their documented code and honour overrides', () => {
    expect(new PolicyInactiveError('x').code).toBe(GasPassErrorCode.POLICY_INACTIVE);
    expect(new PolicyInactiveError('x', GasPassErrorCode.POLICY_EXPIRED).code).toBe(
      GasPassErrorCode.POLICY_EXPIRED,
    );
    expect(new QuotaExceededError('x').code).toBe(GasPassErrorCode.QUOTA_EXCEEDED);
    expect(new ReservationError('x').code).toBe(GasPassErrorCode.RESERVATION_ERROR);
    expect(new ReservationAmountError('x').code).toBe(
      GasPassErrorCode.RESERVATION_INVALID_AMOUNT,
    );
    expect(new ReservationExpiryError('x').code).toBe(
      GasPassErrorCode.RESERVATION_EXPIRY_INVALID,
    );
    // PaymasterGasFloorError has no default: the caller names which
    // floor (verification vs postOp) was breached.
    expect(
      new PaymasterGasFloorError('x', GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW)
        .code,
    ).toBe(GasPassErrorCode.PM_VERIFICATION_GAS_TOO_LOW);
  });

  it('GasPassError base carries code/details/revertName/cause; ambiguous only when explicit', () => {
    const cause = new Error('root cause');
    const err = new GasPassError(GasPassErrorCode.BUNDLER_ERROR, 'wrapped', {
      details: { status: 503 },
      revertName: 'FailedOp',
      cause,
      ambiguousSubmission: true,
    });
    expect(err.code).toBe(GasPassErrorCode.BUNDLER_ERROR);
    expect(err.details).toEqual({ status: 503 });
    expect(err.revertName).toBe('FailedOp');
    expect(err.cause).toBe(cause);
    expect(err.ambiguousSubmission).toBe(true);

    const plain = new GasPassError(GasPassErrorCode.VALIDATION_ERROR, 'plain');
    expect(plain.details).toBeUndefined();
    expect(plain.revertName).toBeUndefined();
    expect(plain.ambiguousSubmission).toBe(false);
  });

  it('BundlerError propagates cause and ambiguousSubmission', () => {
    const cause = new Error('socket reset');
    const err = new BundlerError('submit outcome unknown', {
      cause,
      ambiguousSubmission: true,
    });
    expect(err.cause).toBe(cause);
    expect(err.ambiguousSubmission).toBe(true);
    expect(new BundlerError('rejected').ambiguousSubmission).toBe(false);
  });

  it('every GasPassErrorCode value is unique and SCREAMING_SNAKE_CASE', () => {
    const values = Object.values(GasPassErrorCode);
    expect(new Set(values).size).toBe(values.length);
    for (const value of values) {
      expect(value).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});
