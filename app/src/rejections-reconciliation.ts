/**
 * rejections-reconciliation.ts — reconciles every rejection code in
 * `rejections.ts` against the contract `error` declarations.
 *
 * Sources: the `ERROR_MAP` in sdk/src/errors.ts (the decoder's mapping)
 * and the `error` declarations in the six contract files, counted
 * 2026-12-07. Nothing here is invented: a code lists exactly the
 * contract error names the SDK decoder maps to it.
 *
 * How to read it:
 * - `REJECTION_CONTRACT_ERRORS[code]` — contract error names that decode
 *   to this code (empty = no contract error produces it; e.g. client-side
 *   and bundler codes).
 * - `RECONCILIATION_NOTES` — the other side of the reconciliation: the
 *   contract errors the SDK does NOT map. They can only revert on admin,
 *   policy-creation, or stream-admin calls, never on the sponsorship
 *   path, so `decodeSponsorshipError` reports them as UNKNOWN_ERROR.
 *   That is by design — but it is recorded here so the gap is visible.
 */
import type { RejectionReason } from './rejections';

/** Contract error name(s) that decode to each rejection code. */
export const REJECTION_CONTRACT_ERRORS: Record<string, string[]> = {
  VALIDATION_ERROR: ['ZeroUser'],
  CONFIGURATION_ERROR: [],
  POLICY_INACTIVE: ['PolicyNotActive', 'InvalidStatusTransition'],
  POLICY_NOT_FOUND: ['PolicyNotFound'],
  POLICY_EXPIRED: ['PolicyExpired'],
  NOT_SPONSOR_OR_ADMIN: ['NotSponsorOrAdmin'],
  AUTHORIZATION_EXPIRY_IN_PAST: ['AuthorizationExpiryInPast'],
  PAYMASTER_PAUSED: ['PaymasterPaused'],
  CIRCUIT_BREAKER_TRIPPED: ['DefenderHalted'],
  USER_NOT_AUTHORIZED: ['UserNotAuthorized'],
  ENTITLEMENT_INVALID: ['EntitlementInvalid'],
  TARGET_NOT_ALLOWED: ['TargetNotAllowed', 'ProtectedTarget'],
  SELECTOR_NOT_ALLOWED: ['SelectorNotAllowed'],
  INVALID_EXECUTION_SHAPE: ['UnknownExecutionShape', 'EmptyCallData', 'BatchLengthMismatch'],
  INVALID_PAYMASTER_DATA: [
    'InvalidPaymasterData',
    'WrongPaymasterInData',
    'WrongPaymasterBound',
    'CallerNotEntryPoint',
    'DirectSponsorshipNotSupported',
  ],
  GAS_BOUND_EXCEEDED: [
    'GasBoundExceeded',
    'CallGasLimitExceeded',
    'VerificationGasLimitExceeded',
    'PreVerificationGasExceeded',
  ],
  PM_VERIFICATION_GAS_TOO_LOW: ['PmVerificationGasTooLow'],
  PM_POST_OP_GAS_TOO_LOW: ['PmPostOpGasTooLow'],
  MAX_SPEND_PER_TX_EXCEEDED: ['MaxSpendPerTxExceeded'],
  QUOTA_EXCEEDED: ['InsufficientQuota', 'DefenderQuotaCheckFailed'],
  DAILY_SPEND_EXCEEDED: ['InsufficientDailySpend'],
  SPONSOR_BUDGET_EXHAUSTED: ['InsufficientBudget', 'GlobalCapExceeded'],
  RATE_LIMITED: ['RateLimited'],
  RESERVATION_REQUIRED: ['ReservationRequired'],
  RESERVATION_NOT_CONFIGURED: ['ReservationNotConfigured'],
  STREAM_CANCELLED: ['StreamDebitFailed'],
  STREAM_ERROR: [
    'StreamControllerNotConfigured',
    'StreamControllerInvalid',
    'StreamNotFound',
    'StreamSpenderNotAuthorized',
  ],
  PAYMASTER_DEPOSIT_TOO_LOW: [],
  PAYMASTER_VALIDATION_EXPIRED: [],
  SIGNATURE_ERROR: [],
  REPLAY_DETECTED: [],
  ACCOUNT_FUNDING: [],
  BUNDLER_ERROR: [],
  USEROP_RECEIPT_TIMEOUT: [],
  USEROP_REVERTED: [],
  UNKNOWN_ERROR: [],
};

/** EntryPoint AAxx reason behind the EntryPoint-sourced codes. */
export const REJECTION_AA_REASONS: Record<string, string> = {
  GAS_BOUND_EXCEEDED: 'AA36',
  PAYMASTER_DEPOSIT_TOO_LOW: 'AA31',
  PAYMASTER_VALIDATION_EXPIRED: 'AA32',
  SIGNATURE_ERROR: 'AA34',
  REPLAY_DETECTED: 'AA25',
  ACCOUNT_FUNDING: 'AA21',
  UNKNOWN_ERROR: 'AA33 (unmapped)',
};

export function contractErrorsFor(code: string): string[] {
  return REJECTION_CONTRACT_ERRORS[code] ?? [];
}

export function aaReasonFor(code: string): string | undefined {
  return REJECTION_AA_REASONS[code];
}

/** Enrich a reason with its contract errors + AA reason (display helper). */
export function withReconciliation(reason: RejectionReason): RejectionReason & {
  contractErrors: string[];
  aaReason?: string;
} {
  return {
    ...reason,
    contractErrors: contractErrorsFor(reason.code),
    aaReason: aaReasonFor(reason.code),
  };
}

export const RECONCILIATION_NOTES: { title: string; detail: string }[] = [
  {
    title: 'Count: 35 reasons + 1 fallback = 36 codes',
    detail:
      'GasPassErrorCode in sdk/src/errors.ts defines 47 keys. 35 are real rejection reasons listed in rejections.ts; UNKNOWN_ERROR is the fallback for a failure the decoder could not map. The Security Center shows all 36 and labels the fallback as such. The other 11 SDK codes are reservation-bookkeeping codes (see the header of rejections.ts); they revert on reserve() / release() / settle() calls, never during sponsorship validation, so they are not rejection reasons.',
  },
  {
    title: 'Mapped: 42 contract error names → 36 codes',
    detail:
      '84 `error` declarations exist across the six contracts in this file\'s scope (101 repo-wide, counting SponsorshipReservation + TrustRegistry — see the reservation/trust note below — and duplicate names in several contracts separately). The SDK ERROR_MAP maps 55 unique names (57 entries: 55 contract errors + the EntryPoint FailedOp / FailedOpWithRevert wrappers); the dashboard lists 42 of those names against its 36 codes. The 13 SDK-mapped names the dashboard does not list are 12 reservation-bookkeeping errors (they revert on reserve() / release() / settle() calls, never during sponsorship validation) plus ZeroAddress, which the SDK maps to VALIDATION_ERROR while the dashboard lists only ZeroUser there (pre-existing gap, not introduced by the reservation mapping). The two EntryPoint wrappers decode to an inner error rather than a standalone rejection reason.',
  },
  {
    title: 'Unmapped: GasPassNFT errors (4)',
    detail:
      'ZeroAddress, TokenExpired, TokenNotTransferable, CallerNotHolderOrAdmin — NFT admin / transfer path only; never a sponsorship rejection.',
  },
  {
    title: 'Unmapped: registry admin errors (7)',
    detail:
      'PolicyIdMustBeZero, PolicyIdMismatch, PolicyMustBePausedForLoosening, NotPolicyPaymaster, NotAdmin, SponsorChangeRequiresAdmin, ZeroEntitlementToken — policy creation / admin path only.',
  },
  {
    title: 'Unmapped: stream-controller admin / lifecycle errors (11)',
    detail:
      'ZeroAddress, ZeroCap, ZeroRate, InvalidTimeWindow, StreamNotFound() [no-arg], StreamIsPaused, StreamIsCancelled, StreamAlreadyPaused, StreamNotPaused, InsufficientAccruedQuota, CallerNotRegistry — stream admin path only. NOTE the name collision: the paymaster StreamNotFound(bytes32) IS mapped to STREAM_ERROR; the stream controller StreamNotFound() (no arguments) is a different error with the same name and is NOT mapped — the decoder uses the paymaster fragment.',
  },
  {
    title: 'Unmapped: defender admin errors (10)',
    detail:
      'RegistryNotSet, NotPolicyPaymaster, NotAuthorizedPaymaster, NotAdmin, NotGuardianOrAdmin, CircuitBreakerAlreadyTripped, CircuitBreakerNotTripped, WindowTooLong, ZeroWindow, ZeroRegistry — defender admin path only. NOTE: the defender\'s PolicyNotFound(bytes32) is NOT in this list — it shares the registry\'s selector (0xf90d6e6b) and IS decoded by the SDK as POLICY_NOT_FOUND.',
  },
  {
    title: 'Unmapped: policy-creation errors (7)',
    detail:
      'InvalidPolicy, ZeroSponsor, ZeroPaymaster, ZeroMaxGasPerTx, ComponentCapExceedsMaxGas, WindowWithoutLimit, ExpiryInPast (SponsorshipPolicyLib) — policy creation validation; the SDK maps only ZeroUser from the creation-adjacent path, as VALIDATION_ERROR.',
  },
  {
    title: 'Unmapped: paymaster misc errors (2)',
    detail: 'ZeroAddress, InvalidValidityWindow — deployment / configuration path only.',
  },
  {
    title: 'Mapped: paymaster Finding 1 gas-floor errors (2) — Phase 7.2',
    detail:
      'PmPostOpGasTooLow, PmVerificationGasTooLow — validation-path errors added by the Finding 1 postOp-accounting fix; decoded by the SDK since Phase 7.2 to dedicated codes PM_POST_OP_GAS_TOO_LOW / PM_VERIFICATION_GAS_TOO_LOW (PaymasterGasFloorError). Previously (Phase 7.1) they surfaced as UNKNOWN_ERROR.',
  },
  {
    title: 'Unmapped: reservation + trust errors (16 declarations — outside the six-file scope)',
    detail:
      'SponsorshipReservation (13): ZeroAddress, CallerNotReserver, CallerNotPaymaster, ReservationAlreadyExists, ReservationNotFound, InvalidReservationStatus, InvalidReservationAmount, ReservationExpiryInvalid, ReservationExceedsMaxSpend, InsufficientQuotaForReservation, ReservationStreamCancelled, ReservationStreamNotConfigured, ReservationStreamNotFound. Paymaster (1): ReservationReadFailed — reservation bookkeeping failures surface via SpendRecordFailed / ReservationSettleFailed events, never as a sponsorship rejection. TrustRegistry (2): ZeroTarget, NotTrustRecorder. None of these 16 is in the SDK decoder; they surface as UNKNOWN_ERROR with the revert name preserved. The reservation file\'s PolicyNotActive IS mapped (same selector as the paymaster\'s), and its ReservationNotConfigured IS mapped (same selector as the paymaster\'s — see the next note).',
  },
  {
    title: 'Mapped (Phase 8.4, F-SDK-RES-1): mandatory-reservation rejections (2)',
    detail:
      'ReservationRequired (paymaster, check 10b — policy requires a mandatory pre-reservation but no valid reservation exists for the UserOp hash: missing, wrong policy/user, terminal status, expired, or under-reserved) and ReservationNotConfigured (paymaster, check 10b — no reservation contract configured under a mandatory policy) ARE mapped: the SDK decoder maps both (errors.ts) and the dashboard lists both as RESERVATION_REQUIRED / RESERVATION_NOT_CONFIGURED (rejections.ts, Policy violations, validation step 10), so a mandatory-reservation rejection no longer renders as a generic UNKNOWN_ERROR in the Transaction Explorer detail. Note the names are shared across contracts: the reservation file\'s own ReservationNotConfigured() has the same selector (0x0ca06d60) as the paymaster\'s, so one decoder entry covers both. ReservationReadFailed (paymaster, check 10b — configured layer unreadable) remains unmapped: no SDK code exists for it, so it still surfaces as UNKNOWN_ERROR with the revert name preserved.',
  },
  {
    title: 'AA33 has no dedicated code',
    detail:
      'EntryPoint AA33 ("paymaster reverted during validation") maps to UNKNOWN_ERROR; the inner revert (if any) is reported by the bundler separately.',
  },
];
