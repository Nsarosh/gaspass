// Shared types for the GasPass SDK (Phase 6, Sergeant 2 — inspection surface).
//
// Every type that mirrors an on-chain struct is copied field-for-field from
// the contract source named above it — no invented fields. Derived values
// (activity, effective caps, combined quota) live in the separate
// `*Inspection` wrappers, never inside the mirrored struct types.
//
// Zero-value semantics (contracts/SponsorshipPolicy.sol):
// - spending / count caps: 0 = UNLIMITED
// - expiry: 0 = NO EXPIRY
// - per-component gas caps: 0 = use `maxGasPerTx` (which must itself be > 0)
// - a "remaining" read of type(uint256).max means UNLIMITED (see UNLIMITED).

import type { Address, Hex } from 'viem';
import type { GasPassErrorCode } from './errors.js';
import type { UserOperationReceipt } from './bundler.js';

/** Returned by registry reads for an unlimited cap (type(uint256).max). */
export const UNLIMITED = 2n ** 256n - 1n;

/** True when a "remaining" read means the cap is unlimited. */
export function isUnlimitedValue(value: bigint): boolean {
  return value === UNLIMITED;
}

/**
 * Lifecycle states of a sponsorship policy (contracts/SponsorshipPolicy.sol:
 * `enum PolicyStatus`). EXPIRED is NOT a stored state — it is derived from
 * `block.timestamp > policy.expiry` (see `PolicyInspection.expired`).
 */
export const POLICY_STATUS_NAMES = Object.freeze(['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'] as const);
export type PolicyStatus = (typeof POLICY_STATUS_NAMES)[number];

/**
 * A sponsor's complete statement of what they will pay for.
 * Mirrors `struct SponsorshipPolicy` in contracts/SponsorshipPolicy.sol
 * exactly (field order and meaning preserved).
 */
export interface Policy {
  policyId: Hex;
  sponsor: Address;
  paymaster: Address;
  /** GasPassNFT token ID required (0 = no entitlement required). */
  entitlementTokenId: bigint;
  /** HARD bound: callGasLimit + verificationGasLimit + preVerificationGas <= this. Must be > 0. */
  maxGasPerTx: bigint;
  /** Per-component cap (0 = use maxGasPerTx). */
  maxCallGasLimit: bigint;
  /** Per-component cap (0 = use maxGasPerTx). */
  maxVerificationGasLimit: bigint;
  /** Per-component cap (0 = use maxGasPerTx). */
  maxPreVerificationGas: bigint;
  /** Max PHRS (wei) the sponsor pays per tx (0 = unlimited). */
  maxSpendPerTx: bigint;
  /** Max total PHRS (wei) a single user may consume (0 = unlimited). */
  perUserCap: bigint;
  /** Global PHRS (wei) budget for the whole policy (0 = unlimited). */
  sponsorBudget: bigint;
  /** Max transactions per user under this policy, ever (0 = unlimited). */
  txCountCap: bigint;
  /** Max transactions per user per day (0 = unlimited). */
  dailyTxLimit: bigint;
  /** Max PHRS (wei) per user per day (0 = unlimited). */
  dailySpendLimit: bigint;
  /** Window for the time-window limit, seconds (0 = none). */
  windowSeconds: bigint;
  /** Max transactions per user per window (0 = unlimited). */
  maxTxPerWindow: bigint;
  /** Contracts the sponsored call may target (deny-by-default; empty = nothing allowed). */
  allowedTargets: readonly Address[];
  /** Function selectors allowed on those targets (deny-by-default). */
  allowedSelectors: readonly Hex[];
  /** block.timestamp after which the policy is dead (0 = no expiry). */
  expiry: bigint;
  status: PolicyStatus;
  /**
   * Phase 8.4: when true, the paymaster rejects every UserOp under
   * this policy without a valid pre-reservation for its exact
   * userOpHash. Default false (opt-in reservation behaviour).
   */
  requiresReservation: boolean;
}

/**
 * Policy read plus the derived values the registry computes off the stored
 * struct. `policy` itself is the verbatim struct; everything else here is
 * derived, never stored.
 */
export interface PolicyInspection {
  policy: Policy;
  /** Registry `policyExists` — false when the ID was never created. */
  exists: boolean;
  /** Registry `isPolicyActive`: exists AND status ACTIVE AND not expired. */
  active: boolean;
  /** `expiry != 0 && block.timestamp > expiry` (valid through the expiry second itself). */
  expired: boolean;
  /** Effective per-component cap: the stored value, or maxGasPerTx when the stored value is 0. */
  effectiveMaxCallGasLimit: bigint;
  effectiveMaxVerificationGasLimit: bigint;
  effectiveMaxPreVerificationGas: bigint;
  /** Latest block timestamp the expiry/active derivation was evaluated at. */
  evaluatedAt: bigint;
}

/** One decoded call of a UserOperation, for per-operation scoped
 * authorization reads (`GasPassInspector.getAuthorizationForCalls`).
 * A scoped grant authorizes an operation only when EVERY call matches
 * the grant's signed target AND selector; an empty call list never
 * rides a scoped grant (fail-closed, mirroring the contracts). */
export interface ScopedCall {
  target: Address;
  /** 4-byte function selector (`0x` + 8 hex characters). */
  selector: Hex;
}

/** A user's authorization record under a policy. From the registry's
 * scope-blind `getAuthorization` this is existence only; from
 * `getAuthorizationForCalls` (via the SDK helper of the same name) it
 * additionally binds the operation's actual target/selector pairs —
 * the read sponsorship gating must use for scoped grants. */
export interface Authorization {
  granted: boolean;
  /** 0 = never expires. */
  expiry: bigint;
  /** `expiry != 0 && block.timestamp > expiry`. */
  expired: boolean;
}

/**
 * Per-user quota under a policy.
 *
 * Sources (all registry views unless noted):
 * - base remaining: `getRemainingQuota` (BASE per-user cap only — the
 *   registry does not know about streams).
 * - stream accrued: `GasStreamController.accruedQuota` for the stream the
 *   paymaster links via `streamOf` — 0 when no stream is linked, when the
 *   stream is cancelled (R-1) or paused (R-23 D1: both contribute 0
 *   spendable quota, mirroring the paymaster's `_availableQuota`), or
 *   when no stream controller is configured.
 * - combined remaining: base + stream accrued, saturating at UNLIMITED;
 *   an unlimited base cap stays unlimited (mirrors the paymaster's
 *   `_availableQuota`).
 * - daily spend available for validation is `dailySpendRemaining`
 *   (Phase 8.5, 8.5-LOW-10: the stream portion of a spend now consumes
 *   the daily ledger at settlement via `recordStreamDailySpend`, so
 *   the daily remaining already reflects stream spend and the stream
 *   accrued amount is NOT added again).
 */
export interface Quota {
  policyId: Hex;
  user: Address;
  /** Base per-user remaining quota (wei). UNLIMITED when perUserCap is 0. */
  baseRemaining: bigint;
  baseUnlimited: boolean;
  /** Stream linked by the paymaster for (policy, user); null when none is linked. */
  streamId: Hex | null;
  /** Stream accrued quota available to spend (wei). 0 when no stream, cancelled, paused, or unwired. */
  streamAccrued: bigint;
  /** True when the linked stream exists and is cancelled (R-1: contributes 0 quota). */
  streamCancelled: boolean;
  /** True when the linked stream exists and is paused (accrual frozen, spending blocked). */
  streamPaused: boolean;
  /**
   * True when the linked stream could NOT be read (RPC error, wrong /
   * codeless controller, reverted `accruedQuota`) — Phase 8.5
   * (8.5-LOW-2). Previously the failure was swallowed and the stream
   * was reported as live-but-drained (`streamAccrued = 0`,
   * `streamCancelled = false`); the quota amount is still fail-closed
   * (0), but the `cancelled` flag was affirmatively wrong, so a
   * monitor or UI could report a stream as live when its state was
   * actually unknown. Callers must treat `streamReadFailed == true`
   * as "stream state unknown", never as "live stream".
   */
  streamReadFailed: boolean;
  /** Base + stream accrued (wei); UNLIMITED when the base cap is unlimited. */
  combinedRemaining: bigint;
  /** Remaining sponsor global budget (wei). UNLIMITED when sponsorBudget is 0. */
  sponsorBudgetRemaining: bigint;
  sponsorBudgetUnlimited: boolean;
  /** Remaining per-user daily spend, base ledger only (wei). UNLIMITED when dailySpendLimit is 0. */
  dailySpendRemaining: bigint;
  /** Remaining per-user daily tx count. UNLIMITED when dailyTxLimit is 0. */
  dailyTxRemaining: bigint;
  /** Remaining per-user tx count in the current window. UNLIMITED when no window cap is set. */
  windowTxRemaining: bigint;
  /** Cumulative PHRS (wei) the user has spent under this policy. */
  userSpent: bigint;
  /** Cumulative PHRS (wei) spent under this policy, all users. */
  policySpent: bigint;
  /** Lifetime tx count for the user under this policy. */
  userTxCount: bigint;
  /** PHRS (wei) the user spent under this policy today (UTC day). */
  dailySpent: bigint;
  /** Tx count for the user under this policy today. */
  dailyTxCount: bigint;
  /** Tx count for the user under this policy in the current window. */
  windowTxCount: bigint;
}

/**
 * A time-based quota stream.
 * Mirrors `struct Stream` in contracts/GasStreamController.sol exactly.
 */
export interface Stream {
  policyId: Hex;
  user: Address;
  /** Quota units (wei of PHRS) accrued per second. */
  accrualRatePerSecond: bigint;
  /** Hard maximum accrued quota (Invariant IV). */
  cap: bigint;
  startTime: bigint;
  endTime: bigint;
  /** Cumulative quota spent (monotonic, never decreases). */
  spent: bigint;
  paused: boolean;
  /** Terminal: remaining accrued quota is forfeited. */
  cancelled: boolean;
  /** Timestamp the current pause began (0 if not paused). */
  pausedAt: bigint;
  /** Accumulated paused seconds inside [startTime, endTime] from completed pauses. */
  totalPaused: bigint;
}

/**
 * Stream read plus its live accrued quota.
 *
 * R-1 semantics: `available` is 0 for a cancelled stream AND for a live
 * stream that accrued nothing — only `cancelled` tells the two apart.
 * A cancelled stream contributes 0 quota from the next validation and an
 * op validated before the cancellation reverts at settlement instead of
 * falling back to the base ledger; a live stream drained to 0 by a
 * concurrent op is the accepted validation-vs-inclusion race and settles
 * normally (base takes the remainder).
 */
export interface StreamInspection {
  stream: Stream;
  /** `accruedQuota` view: min(cap, rate x elapsed) - spent, floor-rounded; 0 when cancelled. */
  available: bigint;
  cancelled: boolean;
  paused: boolean;
}

/**
 * Entitlement state for a user under a policy.
 *
 * `valid` is the registry's `checkEntitlement` — the authoritative answer:
 * policy active AND user authorized AND (when a token is required) current
 * NFT balance > 0 AND the token type unexpired at call time. Expiry is
 * enforced at sponsorship time, not only at mint/transfer (Phase 3.1
 * remediation, Defect 4): an expired entitlement is reported invalid for
 * EVERY holder, immediately. The token NEVER independently authorizes
 * sponsorship — possession is necessary, never sufficient.
 */
export interface Entitlement {
  policyId: Hex;
  user: Address;
  /** True when the policy requires an entitlement token (entitlementTokenId != 0). */
  required: boolean;
  /** Required GasPassNFT token ID (0 when none required). */
  tokenId: bigint;
  /** Registry's wired GasPassNFT address; null when unwired (address(0)) — token-gated policies fail closed. */
  tokenAddress: Address | null;
  /** Current ERC-1155 balance of the required token ID (0 when none required or unwired). */
  balance: bigint;
  /** Token-type expiry timestamp (0 = no expiry). */
  tokenExpiry: bigint;
  /** `tokenExpiry != 0 && block.timestamp > tokenExpiry` (valid through the expiry second itself). */
  tokenExpired: boolean;
  /** Registry `isAuthorized` for this user under this policy. */
  authorized: boolean;
  /** Authorization expiry (0 = never expires). */
  authorizationExpiry: bigint;
  /** `authorizationExpiry != 0 && block.timestamp > authorizationExpiry`. */
  authorizationExpired: boolean;
  /** Registry `checkEntitlement` — authoritative. False for expired entitlements. */
  valid: boolean;
  /**
   * True when a token balance/expiry read failed and balance /
   * tokenExpiry fell back to 0 (Phase 8.5.84, S2) — those fields are
   * then UNKNOWN, not genuinely zero. `valid` remains authoritative.
   */
  tokenReadFailed?: boolean;
}

/**
 * Advisory eligibility verdict.
 * Mirrors the return of `ISponsorshipAdapter.evaluateSponsorship`
 * (contracts/ISponsorshipAdapter.sol) exactly: the paymaster's
 * `evaluateSponsorship` returns these three values.
 *
 * ADVISORY ONLY: in a static `eth_call` the paymaster prices worst-case
 * cost at `tx.gasprice` (usually 0), so its cost checks are skipped there.
 * It is never a substitute for `validatePaymasterUserOp`.
 */
export interface SponsorshipResult {
  eligible: boolean;
  /** Hard bound enforced downstream (the policy's maxGasPerTx). */
  maxGasLimitAllowed: bigint;
  /**
   * Opaque data consumed by the paymaster (ERC-4337 adapter: abi.encode(policyId)).
   *
   * ADVISORY-ONLY LEGACY OUTPUT (Phase 8.3): this is the 32-byte
   * `abi.encode(policyId)` value the paymaster's `evaluateSponsorship`
   * returns — it carries NO `validUntil` anchor and is NEVER fed into
   * a UserOp build path. The UserOp's `paymasterData` is the 64-byte
   * `abi.encode(policyId, validUntil)` built by `encodePaymasterData`
   * in userOp.ts (116-byte `paymasterAndData` total). Do not pass
   * this value to `buildUserOp` / `packUserOperation` — it would be
   * rejected by `decodePaymasterData` as a legacy encoding.
   */
  paymasterData: Hex;
}

/** Per-check breakdown behind a `SponsorshipEvaluation`. */
export interface SponsorshipChecklist {
  /** Paymaster `isLive()`: not paused, registry set, defender (if any) not halted, nonzero EntryPoint deposit. */
  paymasterLive: boolean;
  /** Registry `isPolicyActive`. */
  policyActive: boolean;
  /** Registry `isAuthorized`. */
  authorized: boolean;
  /** Registry `checkEntitlement` (true when no token is required). */
  entitlementValid: boolean;
  /** Target in `allowedTargets` AND selector in `allowedSelectors`, and target is not a protected system contract. */
  allowlisted: boolean;
  /** `maxGasLimit <= policy.maxGasPerTx`. */
  withinGasBound: boolean;
  /** Worst-case cost <= `maxSpendPerTx` (when set). */
  withinSpendBound: boolean;
  /** Worst-case cost <= combined remaining quota (base + stream accrued). */
  quotaSufficient: boolean;
  /** Worst-case cost <= remaining sponsor budget. */
  budgetSufficient: boolean;
  /** Rate-limit / tx-count caps pass (defender `checkRateLimit` when configured, else registry remaining-count reads). */
  rateLimitOk: boolean;
  /** Defender (if configured) is not halted. */
  defenderOk: boolean;
  /** Linked stream wiring is usable (no stream, cancelled stream, or fully wired stream). */
  streamWiringOk: boolean;
}

/**
 * Full sponsorship evaluation: the adapter's advisory verdict plus the
 * inspector's own per-check breakdown, priced at the LIVE gas price.
 *
 * `rejection` is null when eligible. It is set from the first failing
 * check in the paymaster's validation order (ARCHITECTURE.md §2.2), so the
 * code matches the revert the paymaster would produce for the same inputs.
 * Note the inspector prices worst-case cost as `maxGasLimit x gasPrice`
 * (the doc's formula); validation uses the superset
 * `max(maxCost, (totalGasLimit + pmVerificationGas + pmPostOpGas) x
 * maxFeePerGas)`, so a UserOp the inspector calls eligible can still be
 * rejected on `MaxSpendPerTxExceeded` at validation when paymaster gas
 * pushes the worst case over the cap.
 */
export interface SponsorshipEvaluation extends SponsorshipResult {
  policyId: Hex;
  user: Address;
  target: Address;
  selector: Hex;
  maxGasLimit: bigint;
  /** Worst-case cost priced by the inspector: maxGasLimit x gasPrice (wei). */
  worstCaseCost: bigint;
  /** Gas price the worst-case cost was priced at (wei per gas). */
  gasPrice: bigint;
  /** First failing check's rejection code (Sergeant 1's canonical `GasPassErrorCode`), or null when eligible. */
  rejection: GasPassErrorCode | null;
  /** Human-readable message for `rejection`, or null when eligible. */
  rejectionMessage: string | null;
  checks: SponsorshipChecklist;
}

/** Arguments for `GasPassInspector.evaluateSponsorship`. */
export interface EvaluateSponsorshipArgs {
  policyId: Hex;
  user: Address;
  target: Address;
  selector: Hex;
  /** Proposed total gas limit (call + verification + preVerification). */
  maxGasLimit: bigint;
  /** Override the live gas price used to price the worst-case cost. */
  gasPrice?: bigint | undefined;
}

/** Paymaster liveness / funding snapshot (all paymaster views). */
export interface PaymasterInfo {
  address: Address;
  /** `mechanismId()` — the live implementation returns "erc4337-paymaster-v0.7". */
  mechanismId: string;
  /** `isLive()`: not paused, registry set, defender (if any) not halted, nonzero EntryPoint deposit. */
  live: boolean;
  /** OpenZeppelin `paused()`. */
  paused: boolean;
  /** EntryPoint deposit backing this paymaster (wei of PHRS) — the physical backstop for `sponsorBudget`. */
  deposit: bigint;
  /** `validityWindow()` seconds for `validationData.validUntil` (60–3600). */
  validityWindow: bigint;
  registry: Address;
  /** Defender address; the zero address when none is configured. */
  defender: Address;
  /** Stream controller address; the zero address when none is configured. */
  streamController: Address;
  entryPoint: Address;
}

/** SelfDefendingController status snapshot (null when no defender is configured). */
export interface DefenderStatus {
  address: Address;
  /** `isHalted()`: global pause OR circuit breaker tripped. */
  halted: boolean;
  /** OpenZeppelin `paused()` (via `isPaused()`). */
  paused: boolean;
  circuitBreakerTripped: boolean;
  /** Reason recorded at the last trip ("" when never tripped). */
  circuitBreakerReason: string;
  /** Timestamp the breaker was tripped (0 when never tripped). */
  circuitBreakerTrippedAt: bigint;
  /** System-wide spend cap across ALL policies (wei); 0 = unlimited/disabled. */
  globalSpendCap: bigint;
  /** Spend-rate trip threshold (wei per second); 0 = disabled. */
  spendRateThreshold: bigint;
  /** Window the spend rate is measured over (seconds). */
  spendRateWindow: bigint;
  /** Max validation attempts per user per policy window; 0 = disabled. */
  maxAttemptsPerWindow: bigint;
  /** Controller-side total spend (fed by paymaster postOp `recordSpend`). */
  totalSpent: bigint;
}

/**
 * SDK configuration. Deployment addresses are config-driven and
 * overridable — the SDK never hardcodes a deployment address. The only
 * address with a default is the canonical EntryPoint v0.7.0, which is a
 * protocol address, not a project deployment (docs/PHAROS_COMPATIBILITY.md).
 */
export interface GasPassConfig {
  /** GasPassRegistry address (required — no default; never hardcode a deployment address). */
  registryAddress: Address;
  /** GasPassPaymaster address. Required for paymaster reads, evaluation, and stream linking. */
  paymasterAddress?: Address | undefined;
  /** GasStreamController address. Required for stream reads. */
  streamControllerAddress?: Address | undefined;
  /** GasPassNFT address (informational — the registry is the source of truth for the wired token). */
  entitlementTokenAddress?: Address | undefined;
  /** SelfDefendingController address. */
  defenderAddress?: Address | undefined;
  /** Canonical EntryPoint v0.7.0. Defaults to the Atlantic canonical address. */
  entryPointAddress?: Address | undefined;
  /** JSON-RPC URL. Defaults to the public Atlantic RPC. */
  rpcUrl?: string | undefined;
  /** Chain ID. Defaults to 688689 (Pharos Atlantic Testnet). */
  chainId?: number | undefined;
  /**
   * Self-hosted bundler JSON-RPC URL (Rundler/Alto). OPTIONAL.
   * There is NO public bundler for Pharos Atlantic (docs/BUNDLER.md) —
   * never point this at a "public Pharos bundler", because none exists.
   * Without it, UserOp status is polled from EntryPoint logs on the RPC.
   */
  bundlerUrl?: string | undefined;
  polling?: PollingConfig | undefined;
}

export interface PollingConfig {
  /** Delay between status polls (ms). Default 5000. */
  intervalMs?: number | undefined;
  /** Give up after this long without inclusion (ms). Default 300000 (5 min). */
  timeoutMs?: number | undefined;
}

/**
 * Per-policy provider binding is Sergeant 1's `SponsorshipProviderConfig`
 * (src/config.ts: bundlerUrl + EntryPoint + registry + paymaster) — the
 * inspection surface does NOT redefine it. To build an inspection config
 * from one, use `inspectionConfigFromProvider` in inspection.ts, which
 * adds the inspection-only addresses (stream controller, defender, NFT).
 */

/** Inclusion state of a sponsored UserOperation. */
export type UserOperationStatus = 'pending' | 'included' | 'timeout';

/** ERC-4337 v0.7 postOp mode, as recorded in the paymaster's SpendSettled event. */
export type PostOpModeName = 'opSucceeded' | 'opReverted' | 'postOpReverted';

/**
 * Status of a sponsored UserOperation, from the bundler receipt when a
 * bundler is configured, otherwise from the EntryPoint's
 * `UserOperationEvent` logs on the RPC.
 *
 * `success` is the INNER call outcome, not inclusion: a UserOp whose call
 * reverted is still `included` (the sponsor was still charged — Invariant
 * VIII — and on Pharos the charge is the full declared gas limit).
 * `streamPortion` / `basePortion` come from the paymaster's `SpendSettled`
 * event. They sum to the SETTLED cost — the settlement's own
 * `actualGasCost` PLUS `postOpGasReserveCost` (Finding 1: the postOp gas
 * reserve the EntryPoint charges the paymaster deposit for, priced at
 * `actualUserOpFeePerGas` and recorded in the quota ledgers) — NOT to
 * this status's `actualGasCost`: the EntryPoint measures the event's
 * cost AFTER `postOp` runs, while the `actualGasCost` passed INTO
 * `postOp` — the value the paymaster settles — is measured BEFORE it.
 * The difference is the `postOp` gas actually consumed (plus trailing
 * EntryPoint overhead) × gas price. On the local anvil run (2026-12-07)
 * the event reported 929,895,893,752,742 wei while the settlement
 * recorded 566,010,136,140,533 wei — the unrecorded ~39% is postOp gas
 * actually consumed, which the reserve (an upper bound, priced at the
 * declared postOp limit) covers in the ledgers. Sponsor budgets must
 * carry a margin for it; the SDK reports both numbers rather than
 * hiding the gap.
 */
export interface SponsoredTransactionStatus {
  status: UserOperationStatus;
  userOpHash: Hex;
  sender: Address | null;
  nonce: bigint | null;
  /** Inner-call outcome (null while pending). */
  success: boolean | null;
  /** Actual gas cost charged by the EntryPoint (wei). On Pharos this is the limit-based charge. */
  actualGasCost: bigint | null;
  actualGasUsed: bigint | null;
  transactionHash: Hex | null;
  blockNumber: bigint | null;
  /** postOp mode from the SpendSettled event (null when no settlement found). */
  settlementMode: PostOpModeName | null;
  /** Portion of actualGasCost settled against the linked stream (wei). */
  streamPortion: bigint | null;
  /** Portion settled against the base ledger (wei). */
  basePortion: bigint | null;
  /** Conservative postOp gas reserve charged with this settlement (wei, null when no settlement found). streamPortion + basePortion == actualGasCost (settlement) + postOpGasReserveCost. */
  postOpGasReserveCost: bigint | null;
  /** True when a SpendSettled event was found for this UserOp hash. */
  settlementFound: boolean;
  /** Full bundler receipt (null when polling via EntryPoint logs). */
  receipt: UserOperationReceipt | null;
}
