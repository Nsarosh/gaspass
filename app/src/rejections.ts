/**
 * rejections.ts — the reference for every typed GasPass rejection reason.
 *
 * Source of truth: sdk/src/errors.ts `GasPassErrorCode` — the canonical
 * codes the SDK throws. This file adds the Security Center grouping,
 * plain-language explanations, and the contract source for each code.
 * It invents NO codes: every entry below maps 1:1 to an SDK code.
 *
 * Count note: the SDK enum carries 47 codes. 35 of them are real
 * rejection reasons listed here; `UNKNOWN_ERROR` is the fallback for an undecoded
 * failure and is listed separately as such — it is not a rejection
 * reason of its own. The Security Center therefore shows "35 rejection
 * reasons + 1 fallback code". The other 11 SDK codes are reservation-
 * bookkeeping codes (RESERVATION_ALREADY_EXISTS, RESERVATION_NOT_FOUND,
 * RESERVATION_INVALID_STATUS, RESERVATION_INVALID_AMOUNT,
 * RESERVATION_EXPIRY_INVALID, RESERVATION_NOT_EXPIRED,
 * RESERVATION_EXCEEDS_MAX_SPEND, RESERVATION_INSUFFICIENT_QUOTA,
 * RESERVATION_STREAM_CANCELLED, RESERVATION_CALLER_NOT_AUTHORIZED,
 * RESERVATION_ERROR): they revert on reserve() / release() / settle()
 * calls, never during sponsorship validation, so they are not rejection
 * reasons and stay unmapped here. The two exceptions are
 * RESERVATION_REQUIRED and RESERVATION_NOT_CONFIGURED: both revert from
 * the paymaster's mandatory-reservation check 10b during validation, so
 * both ARE rejection reasons (Phase 8.4, F-SDK-RES-1).
 */
export type RejectionCategory =
  | 'Policy violations'
  | 'Quota violations'
  | 'Stream failures'
  | 'Entitlement failures'
  | 'Budget violations'
  | 'Authorization failures'
  | 'Execution failures';

export interface RejectionReason {
  code: string;
  category: RejectionCategory;
  title: string;
  description: string;
  /** Where the rejection originates. */
  source: 'GasPassRegistry' | 'GasPassPaymaster' | 'GasStreamController' | 'EntryPoint (ERC-4337)' | 'Bundler' | 'SDK (client-side)';
  /** ARCHITECTURE.md §2.2 validation step, when applicable. */
  validationStep?: number;
  /** True for the fallback code (not a real rejection reason). */
  fallback?: boolean;
}

export const REJECTION_CATEGORIES: RejectionCategory[] = [
  'Policy violations',
  'Quota violations',
  'Stream failures',
  'Entitlement failures',
  'Budget violations',
  'Authorization failures',
  'Execution failures',
];

export const REJECTION_REASONS: RejectionReason[] = [
  // ---- Policy violations ----
  {
    code: 'POLICY_INACTIVE',
    category: 'Policy violations',
    title: 'Policy not active',
    description:
      'The policy is DRAFT, PAUSED, or REVOKED — it does not sponsor transactions right now. Only an ACTIVE, unexpired policy sponsors.',
    source: 'GasPassPaymaster',
    validationStep: 3,
  },
  {
    code: 'POLICY_NOT_FOUND',
    category: 'Policy violations',
    title: 'Policy does not exist',
    description:
      'No policy was ever created under this policy ID. The paymasterData names an unknown policy.',
    source: 'GasPassRegistry',
    validationStep: 3,
  },
  {
    code: 'POLICY_EXPIRED',
    category: 'Policy violations',
    title: 'Policy expired',
    description:
      'The policy wall-clock expiry has passed (block.timestamp > expiry). A policy is valid through its expiry second and dead from expiry + 1.',
    source: 'GasPassRegistry',
    validationStep: 3,
  },
  {
    code: 'PAYMASTER_PAUSED',
    category: 'Policy violations',
    title: 'Paymaster paused',
    description:
      'The paymaster is paused by its owner or guardian. All sponsorship is refused while paused.',
    source: 'GasPassPaymaster',
    validationStep: 1,
  },
  {
    code: 'CIRCUIT_BREAKER_TRIPPED',
    category: 'Policy violations',
    title: 'Circuit breaker tripped',
    description:
      'The SelfDefendingController halted sponsorship (spend rate, failure rate, or manual halt). Fail-closed: nothing is sponsored until it clears.',
    source: 'GasPassPaymaster',
    validationStep: 1,
  },
  {
    code: 'TARGET_NOT_ALLOWED',
    category: 'Policy violations',
    title: 'Target contract not allowlisted',
    description:
      'The UserOp calls a contract that is not in the policy allowedTargets list. Deny-by-default: an empty list allows nothing.',
    source: 'GasPassPaymaster',
    validationStep: 6,
  },
  {
    code: 'SELECTOR_NOT_ALLOWED',
    category: 'Policy violations',
    title: 'Function selector not allowlisted',
    description:
      'The called function selector is not in the policy allowedSelectors list. Target AND selector must both be allowlisted.',
    source: 'GasPassPaymaster',
    validationStep: 6,
  },
  {
    code: 'INVALID_EXECUTION_SHAPE',
    category: 'Policy violations',
    title: 'Unparseable UserOp execution',
    description:
      'The UserOp callData could not be parsed into a known execution shape (empty calldata, batch length mismatch, unknown shape).',
    source: 'GasPassPaymaster',
    validationStep: 6,
  },
  {
    code: 'INVALID_PAYMASTER_DATA',
    category: 'Policy violations',
    title: 'Invalid paymasterData',
    description:
      'The paymasterData blob is malformed, names the wrong paymaster, or does not bind the policy, sender, and expiry it must bind.',
    source: 'GasPassPaymaster',
    validationStep: 11,
  },
  {
    code: 'GAS_BOUND_EXCEEDED',
    category: 'Policy violations',
    title: 'Gas bound exceeded',
    description:
      'callGasLimit + verificationGasLimit + preVerificationGas exceeds the policy maxGasPerTx (or one component exceeds its own cap). Quota is reserved by gas_limit × maxFeePerGas at approval (settlement charges gasUsed × fee), so this bound is the primary sponsor protection.',
    source: 'GasPassPaymaster',
    validationStep: 7,
  },
  {
    code: 'PM_VERIFICATION_GAS_TOO_LOW',
    category: 'Policy violations',
    title: 'Paymaster verification gas below floor',
    description:
      'The declared paymasterVerificationGasLimit is below the enforced floor of 300,000 (Finding 1). Validation could not complete inside the declared limit, so the UserOp is rejected at validation instead of failing at settlement.',
    source: 'GasPassPaymaster',
    validationStep: 7,
  },
  {
    code: 'PM_POST_OP_GAS_TOO_LOW',
    category: 'Policy violations',
    title: 'Paymaster postOp gas below floor',
    description:
      'The declared paymasterPostOpGasLimit is below the enforced floor of 650,000 (Finding 1). postOp could not complete inside the declared limit, so settlement would fail and the spend would go unrecorded — the UserOp is rejected at validation instead.',
    source: 'GasPassPaymaster',
    validationStep: 7,
  },
  {
    code: 'RESERVATION_REQUIRED',
    category: 'Policy violations',
    title: 'Mandatory reservation missing or invalid',
    description:
      'The policy requires a mandatory pre-reservation (paymaster check 10b, Phase 8.4), but no valid reservation exists for this UserOp hash: missing, bound to the wrong policy or user, in a terminal status (settled / released / failed), expired, or committed for less than the worst-case cost. Reserve the worst-case cost against the UserOp hash before submitting.',
    source: 'GasPassPaymaster',
    validationStep: 10,
  },
  {
    code: 'RESERVATION_NOT_CONFIGURED',
    category: 'Policy violations',
    title: 'Reservation layer not configured',
    description:
      'The policy requires a mandatory pre-reservation (paymaster check 10b, Phase 8.4), but no reservation contract is configured on the paymaster (reservation address is 0, or the address holds no code). Fail-closed: the UserOp is rejected instead of sponsoring without the race protection.',
    source: 'GasPassPaymaster',
    validationStep: 10,
  },
  // ---- Quota violations ----
  {
    code: 'QUOTA_EXCEEDED',
    category: 'Quota violations',
    title: 'Per-user quota exceeded',
    description:
      'The user remaining quota (base per-user cap plus stream accrued) does not cover the worst-case cost of this UserOp, priced at its gas limits.',
    source: 'GasPassPaymaster',
    validationStep: 8,
  },
  {
    code: 'DAILY_SPEND_EXCEEDED',
    category: 'Quota violations',
    title: 'Daily spend limit exceeded',
    description:
      'The user remaining daily spend (dailySpendLimit minus what they spent today, plus stream accrued) does not cover the worst-case cost.',
    source: 'GasPassPaymaster',
    validationStep: 8,
  },
  {
    code: 'RATE_LIMITED',
    category: 'Quota violations',
    title: 'Rate limit exceeded',
    description:
      'The sender (or the policy) exceeded the time-window transaction count or gas limit enforced by the SelfDefendingController.',
    source: 'GasPassPaymaster',
    validationStep: 10,
  },
  {
    code: 'MAX_SPEND_PER_TX_EXCEEDED',
    category: 'Quota violations',
    title: 'Per-transaction spend cap exceeded',
    description:
      'The worst-case cost of this UserOp exceeds the policy maxSpendPerTx. A single transaction can never cost the sponsor more than this.',
    source: 'GasPassPaymaster',
    validationStep: 8,
  },
  // ---- Stream failures ----
  {
    code: 'STREAM_CANCELLED',
    category: 'Stream failures',
    title: 'Stream cancelled (R-1)',
    description:
      'The linked stream was cancelled. A cancelled stream contributes 0 quota, and an op validated before the cancellation reverts at settlement (postOp) instead of falling back to the base ledger. Cancellation never creates spending authority.',
    source: 'GasStreamController',
    validationStep: 8,
  },
  {
    code: 'STREAM_ERROR',
    category: 'Stream failures',
    title: 'Stream read or debit failed',
    description:
      'The stream controller is not configured, is invalid, has no such stream, or the paymaster is not an authorized stream spender — so the stream portion of a spend cannot be settled. Fail-closed.',
    source: 'GasStreamController',
    validationStep: 8,
  },
  // ---- Entitlement failures ----
  {
    code: 'ENTITLEMENT_INVALID',
    category: 'Entitlement failures',
    title: 'Entitlement invalid',
    description:
      'The sender does not currently hold a valid entitlement: no NFT balance for the required token ID, the token type is expired, or the registry entitlement token is unwired. Possession is necessary, never sufficient — authorization is checked separately.',
    source: 'GasPassRegistry',
    validationStep: 5,
  },
  // ---- Budget violations ----
  {
    code: 'SPONSOR_BUDGET_EXHAUSTED',
    category: 'Budget violations',
    title: 'Sponsor budget exhausted',
    description:
      'The sponsor remaining global budget for this policy does not cover the worst-case cost of this UserOp. A user with quota left still cannot spend past the sponsor budget.',
    source: 'GasPassPaymaster',
    validationStep: 9,
  },
  {
    code: 'PAYMASTER_DEPOSIT_TOO_LOW',
    category: 'Budget violations',
    title: 'Paymaster EntryPoint deposit too low',
    description:
      'The paymaster deposit in the EntryPoint cannot cover the UserOp prefund (ERC-4337 AA31). This is the physical backstop behind the registry budget: even with budget left, the EntryPoint itself rejects.',
    source: 'EntryPoint (ERC-4337)',
    validationStep: 9,
  },
  // ---- Authorization failures ----
  {
    code: 'USER_NOT_AUTHORIZED',
    category: 'Authorization failures',
    title: 'User not authorized',
    description:
      'The sender has no authorization under this policy, or it was revoked, or its expiry passed. Authorization is checked at validation time, not at entitlement issuance.',
    source: 'GasPassRegistry',
    validationStep: 4,
  },
  {
    code: 'NOT_SPONSOR_OR_ADMIN',
    category: 'Authorization failures',
    title: 'Caller is not sponsor or admin',
    description:
      'An admin action (create/pause/revoke policy, authorize user) was called by an address that is neither the policy sponsor nor a registry admin.',
    source: 'GasPassRegistry',
  },
  {
    code: 'AUTHORIZATION_EXPIRY_IN_PAST',
    category: 'Authorization failures',
    title: 'Authorization expiry in the past',
    description:
      'An authorization was granted with an expiry timestamp already in the past. Authorizations are valid through their expiry second.',
    source: 'GasPassRegistry',
  },
  {
    code: 'SIGNATURE_ERROR',
    category: 'Authorization failures',
    title: 'Signature validation failed',
    description:
      'The account signature failed validation (ERC-4337 AA34), or the paymasterData signature does not cover the policy, sender, and UserOp hash it must bind.',
    source: 'EntryPoint (ERC-4337)',
    validationStep: 11,
  },
  {
    code: 'REPLAY_DETECTED',
    category: 'Authorization failures',
    title: 'Replay detected',
    description:
      'Invalid account nonce — this UserOp was already executed or the nonce is stale (ERC-4337 AA25). paymasterData cannot be replayed across policies or users.',
    source: 'EntryPoint (ERC-4337)',
    validationStep: 11,
  },
  // ---- Execution failures ----
  {
    code: 'ACCOUNT_FUNDING',
    category: 'Execution failures',
    title: 'Account did not pay prefund',
    description:
      'The smart account did not pay its prefund (ERC-4337 AA21). The account itself must fund validation; the paymaster only covers execution gas.',
    source: 'EntryPoint (ERC-4337)',
  },
  {
    code: 'PAYMASTER_VALIDATION_EXPIRED',
    category: 'Execution failures',
    title: 'Paymaster validation window expired',
    description:
      'The paymaster validation window (validUntil / validAfter) expired or is not yet due (ERC-4337 AA32). The window is capped by the policy and authorization expiries.',
    source: 'EntryPoint (ERC-4337)',
    validationStep: 4,
  },
  {
    code: 'BUNDLER_ERROR',
    category: 'Execution failures',
    title: 'Bundler error',
    description:
      'The bundler refused or failed the UserOp (no public bundler exists for Pharos Atlantic — the SDK requires a self-hosted Rundler/Alto instance; see docs/BUNDLER.md).',
    source: 'Bundler',
  },
  {
    code: 'USEROP_RECEIPT_TIMEOUT',
    category: 'Execution failures',
    title: 'UserOperation receipt timeout',
    description:
      'No receipt arrived within the wait window. The outcome is UNKNOWN — the UserOp may still be included later. Never assume it failed.',
    source: 'Bundler',
  },
  {
    code: 'USEROP_REVERTED',
    category: 'Execution failures',
    title: 'UserOperation reverted on-chain',
    description:
      'The UserOp was included but the call reverted (opReverted). The sponsor WAS charged for gas up to the revert — this is an on-chain rejection, not a preflight one.',
    source: 'EntryPoint (ERC-4337)',
  },
  {
    code: 'VALIDATION_ERROR',
    category: 'Execution failures',
    title: 'Client-side validation error',
    description:
      'The SDK refused to build the UserOp before anything was sent: bad address, bad policy ID, malformed calldata, or a value outside the policy bounds.',
    source: 'SDK (client-side)',
  },
  {
    code: 'CONFIGURATION_ERROR',
    category: 'Execution failures',
    title: 'Client-side configuration error',
    description:
      'The SDK or dashboard was misconfigured (missing registry/paymaster address, bad RPC URL, wrong chain). Nothing was sent on-chain.',
    source: 'SDK (client-side)',
  },
  {
    code: 'UNKNOWN_ERROR',
    category: 'Execution failures',
    title: 'Unknown error (fallback)',
    description:
      'Fallback code for a failure the SDK could not decode into a typed reason. It is not itself a rejection reason — it means the real reason is unknown.',
    source: 'SDK (client-side)',
    fallback: true,
  },
];

export const REJECTION_REASON_COUNT = REJECTION_REASONS.filter((r) => !r.fallback).length; // 35
