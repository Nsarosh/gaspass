/**
 * adapter.ts — THE single seam for all contract interaction.
 *
 * Every screen in this dashboard reads through `GasPassAdapter` and
 * NOTHING else. No component, panel, or helper may import viem, call an
 * RPC endpoint, or touch a contract ABI directly. When a real Pharos
 * integration is added later (after verification), it is added as a new
 * `GasPassAdapter` implementation — the screens do not change.
 *
 * Two implementations exist today:
 * - `DemoAdapter` (adapters/demoAdapter.ts): fixed, clearly labeled DEMO
 *   data. Never touches the network. Used by default.
 * - `LiveAdapter` (adapters/liveAdapter.ts): read-only viem calls
 *   against the generated ABIs (src/abis.generated.ts) and the configured
 *   contract addresses. Refuses to run while addresses are unconfigured.
 *
 * Data-integrity rules enforced at this seam:
 * - The adapter always reports its `source` ('live' | 'demo'); the UI
 *   renders it on every screen.
 * - `getConnection()` / `getVerification()` are called on every refresh
 *   and their result is shown next to the data — a screen never shows
 *   numbers without a connection + verification status.
 * - Failures are returned as `AdapterError` (never thrown past the seam
 *   as an untyped error, never swallowed): panels render the error
 *   explicitly. A failed read is NEVER rendered as a blank or as zero.
 * - Reads only. There is no write path in this interface. The dashboard
 *   never presents a preflight/advisory rejection as an on-chain
 *   rejection — preflight and on-chain rejections are distinct statuses
 *   in `TransactionRecord` and are rendered differently.
 * - History lists (transactions, security events, policy history,
 *   utilization series) have NO on-chain source without an indexer:
 *   the live adapter returns them as unavailable with a reason, and
 *   the UI renders an explicit empty state — never invented rows.
 */
import type { Address, Hex } from 'viem';
import type { DataSource } from './config';
import type {
  DetectorAlert,
  I1Accounting,
  StreamStatusSummary,
} from './sponsorIntelligence';

export const UNLIMITED = 2n ** 256n - 1n;
export const POLICY_STATUS_NAMES = ['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'] as const;
export type PolicyStatus = (typeof POLICY_STATUS_NAMES)[number];

/** Error codes for adapter failures. Rendered verbatim by the UI. */
export type AdapterErrorCode =
  | 'UNCONFIGURED' // live mode, but a required contract address is missing
  | 'RPC_UNREACHABLE' // the RPC endpoint did not answer (network / timeout)
  | 'CHAIN_MISMATCH' // connected chain id != configured chain id
  | 'NO_CODE' // a configured address has no contract code (not deployed / wrong address)
  | 'READ_FAILED' // the contract call reverted or returned unusable data
  | 'NOT_FOUND' // policy / stream id does not exist on-chain
  | 'INVALID_INPUT'; // malformed policy id / address supplied by the user

export class AdapterError extends Error {
  readonly code: AdapterErrorCode;
  constructor(code: AdapterErrorCode, message: string) {
    super(message);
    this.name = 'AdapterError';
    this.code = code;
  }
}

/** Liveness of the RPC connection, as last checked. */
export interface ConnectionState {
  status: 'connected' | 'disconnected' | 'error';
  /** Chain id the RPC actually reported (undefined when not connected). */
  chainId?: number;
  blockNumber?: bigint;
  rpcUrl: string;
  lastError?: string;
  checkedAt: Date;
}

/**
 * Verification status: has the dashboard confirmed that what it is
 * reading is the real GasPass deployment? `verified` is true only when
 * every configured contract address carries code AND the connected
 * chain id matches the configured one. Demo mode is never "verified" —
 * it is DEMO data by definition.
 */
export interface VerificationState {
  verified: boolean;
  /** Human-readable per-check lines, rendered on every screen. */
  checks: string[];
}

/** Sponsor budget for one policy (registry views). */
export interface Budget {
  policyId: Hex;
  /** Global PHRS (wei) budget for the whole policy (0 = unlimited). */
  total: bigint;
  /** Cumulative PHRS (wei) spent under this policy, all users. */
  spent: bigint;
  /**
   * Reserved: worst-case exposure already committed to the queried user
   * (their remaining quota: base remaining + stream accrued). This is a
   * dashboard-side derivation, not a contract value — the registry has
   * no global "reserved" counter. Labeled as such in the UI.
   */
  reservedForQueriedUser: bigint;
  /** total − spent − reservedForQueriedUser (conservative: the queried
   *   user's remaining quota is worst-case exposure already committed
   *   to them, so it is not spendable by anyone else). PER-USER view
   *   only — other users' reservations are NOT subtracted here, so
   *   this is the budget available TO THE QUERIED USER, not the
   *   policy-wide free budget (8.5-INFO-4: the UI used to label it
   *   "Available budget", overstating it). UNLIMITED when total is
   *   0/unlimited; 0 when the reserved quota is itself unlimited. */
  available: bigint;
  unlimited: boolean;
  /** Cumulative PHRS spent across ALL policies (registry getTotalSpent). */
  totalSpentAllPolicies: bigint;
}

export interface Policy {
  policyId: Hex;
  sponsor: Address;
  paymaster: Address;
  entitlementTokenId: bigint;
  maxGasPerTx: bigint;
  maxCallGasLimit: bigint;
  maxVerificationGasLimit: bigint;
  maxPreVerificationGas: bigint;
  maxSpendPerTx: bigint;
  perUserCap: bigint;
  sponsorBudget: bigint;
  txCountCap: bigint;
  dailyTxLimit: bigint;
  dailySpendLimit: bigint;
  windowSeconds: bigint;
  maxTxPerWindow: bigint;
  allowedTargets: readonly Address[];
  allowedSelectors: readonly Hex[];
  expiry: bigint;
  status: PolicyStatus;
}

export interface PolicyInspection {
  policy: Policy;
  exists: boolean;
  /** exists AND status ACTIVE AND not expired. */
  active: boolean;
  /** expiry != 0 && now > expiry (valid through the expiry second itself). */
  expired: boolean;
  effectiveMaxCallGasLimit: bigint;
  effectiveMaxVerificationGasLimit: bigint;
  effectiveMaxPreVerificationGas: bigint;
  evaluatedAt: bigint;
}

export interface Authorization {
  granted: boolean;
  /** 0 = never expires. */
  expiry: bigint;
  expired: boolean;
}

export interface Quota {
  policyId: Hex;
  user: Address;
  baseRemaining: bigint;
  baseUnlimited: boolean;
  /** Stream linked by the paymaster for (policy, user); null when none. */
  streamId: Hex | null;
  /** Stream accrued quota available (wei). 0 when no stream / cancelled / paused / unwired (paused contributes 0 spendable quota, R-23 D1). */
  streamAccrued: bigint;
  streamCancelled: boolean;
  streamPaused: boolean;
  /** Base + stream accrued; UNLIMITED when the base cap is unlimited. */
  combinedRemaining: bigint;
  sponsorBudgetRemaining: bigint;
  sponsorBudgetUnlimited: boolean;
  dailySpendRemaining: bigint;
  dailyTxRemaining: bigint;
  windowTxRemaining: bigint;
  userSpent: bigint;
  policySpent: bigint;
  userTxCount: bigint;
  dailySpent: bigint;
  dailyTxCount: bigint;
  windowTxCount: bigint;
}

export interface Stream {
  policyId: Hex;
  user: Address;
  accrualRatePerSecond: bigint;
  cap: bigint;
  startTime: bigint;
  endTime: bigint;
  spent: bigint;
  paused: boolean;
  cancelled: boolean;
  pausedAt: bigint;
  totalPaused: bigint;
}

export interface StreamInspection {
  stream: Stream;
  /** `accruedQuota` view; 0 when cancelled. */
  available: bigint;
  cancelled: boolean;
  paused: boolean;
  /** Lifecycle label derived from the struct + now. */
  lifecycle: 'NOT_STARTED' | 'ACCRUING' | 'ENDED' | 'PAUSED' | 'CANCELLED';
}

export interface Entitlement {
  policyId: Hex;
  user: Address;
  required: boolean;
  tokenId: bigint;
  tokenAddress: Address | null;
  balance: bigint;
  tokenExpiry: bigint;
  /** tokenExpiry != 0 && now > tokenExpiry. */
  tokenExpired: boolean;
  authorized: boolean;
  authorizationExpiry: bigint;
  authorizationExpired: boolean;
  /** Registry `checkEntitlement` — authoritative. False for expired entitlements. */
  valid: boolean;
}

export interface PaymasterInfo {
  mechanismId: string;
  isLive: boolean;
  paused: boolean;
  /** PHRS (wei) the paymaster holds in the EntryPoint. */
  deposit: bigint;
  registryAddress: Address | null;
  streamControllerAddress: Address | null;
}

/**
 * One UserOperation, as shown in the Transaction Explorer.
 *
 * `status` keeps preflight and on-chain rejections strictly apart:
 * - `rejected-preflight`: refused by `validatePaymasterUserOp` (or by
 *   the bundler) — never included, the sponsor was never charged.
 * - `rejected-onchain`: included but the call reverted (`opReverted`) —
 *   the sponsor WAS charged for gas up to the revert.
 * - `included`: executed successfully; `totalCostWei` is the sponsor cost.
 * - `reverted`: alias kept for backwards-compatible demo rows; treated
 *   as `rejected-onchain` by the UI.
 */
export type TransactionStatus =
  | 'included'
  | 'rejected-preflight'
  | 'rejected-onchain'
  | 'reverted';

export interface TransactionRecord {
  userOpHash: Hex;
  sender: Address;
  paymaster: Address;
  policyId: Hex;
  status: TransactionStatus;
  /**
   * Gas used in validation. NULL when the value is not observable from
   * the available source: on-chain logs expose only the UserOp's
   * declared limits (via the bundler receipt) and the EntryPoint
   * totals — never the validation/postOp split. Demo rows carry
   * illustrative DEMO values. 0 when rejected preflight (never
   * validated on-chain).
   */
  validationGas: bigint | null;
  /** Gas used in postOp settlement. NULL when not observable (see above). */
  postOpGas: bigint | null;
  /** Explains the source (or absence) of the gas numbers on this row. */
  gasNote?: string;
  /** postOp mode from the paymaster's SpendSettled event (null when no settlement found). */
  settlementMode?: 'opSucceeded' | 'opReverted' | 'postOpReverted';
  /**
   * Tri-state (8.5.84, S3): true = SpendSettled found; false = lookup
   * completed and none exists; undefined = not recorded for this row
   * OR the settlement lookup itself failed (unknown — never render
   * undefined as "no settlement").
   */
  settlementFound?: boolean;
  /** Conservative postOp gas reserve (wei) charged with this settlement (Finding 1). Present only when a SpendSettled event was found. */
  postOpGasReserveCost?: bigint;
  /** Total PHRS (wei) charged to the sponsor (0 when rejected preflight). Reserve-inclusive (settlement actualGasCost + postOpGasReserveCost) when a SpendSettled event was found; otherwise the UserOperationEvent total. */
  totalCostWei: bigint;
  /** Canonical SDK rejection code (see src/rejections.ts), if rejected. */
  rejectionCode?: string;
  rejectionReason?: string;
  timestamp: bigint;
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

/** A security-relevant event (rejection, pause, circuit-breaker trip, ...). */
export interface SecurityEvent {
  id: string;
  timestamp: bigint;
  kind:
    | 'rejection'
    | 'circuit-breaker'
    | 'pause'
    | 'authorization'
    | 'stream'
    | 'activation'
    | 'info';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  /** Canonical rejection code when the event is a rejection. */
  rejectionCode?: string;
}

/** One lifecycle event in a policy's history (created / activated / ...). */
export interface PolicyHistoryEvent {
  id: string;
  timestamp: bigint;
  kind: 'created' | 'activated' | 'paused' | 'revoked' | 'updated' | 'expired';
  detail: string;
}

/** One daily utilization point for the Analytics chart. */
export interface UtilizationPoint {
  /** ISO date (YYYY-MM-DD). */
  date: string;
  spentWei: bigint;
  txCount: number;
  rejectedCount: number;
}

/**
 * Sponsorship reservation lifecycle (Feature 2,
 * `contracts/SponsorshipReservation.sol`).
 *
 * Statuses mirror the contract exactly:
 * - `Pending`: reserved, not yet known-validated (created by reserve()).
 * - `Reserved`: the reserver confirmed validation succeeded.
 * - `Settled`: postOp reconciled — settled + released == reserved
 *   (or reserved + shortfall == settled when the actual cost exceeded
 *   the reservation).
 * - `Released`: freed without settling (manual release or expiry sweep).
 * - `Failed`: will never settle (validation/preflight failed).
 *
 * Amounts are PHRS (wei). `reservedAmount` is the worst-case cost
 * committed at reserve time; `settledAmount` is the ACTUAL settled
 * cost (actualGasCost + postOpGasReserveCost, Finding 1);
 * `releasedAmount` is the reserved-minus-settled difference freed at
 * settlement; `shortfall` is set only when the settled cost exceeded
 * the reservation. `streamCancelled` is the R-1 flag: a reservation
 * whose stream was cancelled can never settle against that stream —
 * it stays Reserved until expiry, then is released.
 */
export type ReservationStatus = 'Pending' | 'Reserved' | 'Settled' | 'Released' | 'Failed';

export interface ReservationRecord {
  userOpHash: Hex;
  policyId: Hex;
  user: Address;
  status: ReservationStatus;
  reservedAmount: bigint;
  settledAmount: bigint;
  releasedAmount: bigint;
  /** Settled minus reserved, when positive (0 otherwise). */
  shortfall: bigint;
  streamId: Hex | null;
  streamCancelled: boolean;
  createdAt: bigint;
  expiresAt: bigint;
  /** True when the reservation expired while still Pending/Reserved and has not been swept yet. */
  expiredUnswept: boolean;
  /** Race / replay / failure signals, for the monitor's indicators. */
  raceDetected: boolean;
  duplicateAttempt: boolean;
  settlementFailed: boolean;
  /** Plain-language explanation of a failure (or why the reservation ended as it did). */
  failureExplanation?: string;
  /** True when this UserOp was validated without a pre-reservation (the residual race applies). */
  validatedWithoutReservation?: boolean;
}

/* ------------------------------------------------------------------ */
/* Feature 3 — Sponsorship Trust & Reputation (TrustRegistry).        */
/*                                                                      */
/* There is NO numeric reputation score anywhere in this seam: a      */
/* trust decision is a rule outcome plus the rules, observed events   */
/* and evidence that produced it. Evidence is labelled verified /     */
/* incomplete / unverified; a target with no recorded evidence        */
/* reports `unverified`, never a fabricated "verified".               */
/* ------------------------------------------------------------------ */

/** Evidence status for a recorded outcome / violation (or a decision). */
export type EvidenceStatus = 'verified' | 'incomplete' | 'unverified';

/** Rule-based trust decision. `denied` (denylisted) is distinct from
 * `not-trusted` (unknown target or threshold breach). */
export type TrustDecision = 'trusted' | 'not-trusted' | 'denied';

/** Sponsor-configured trust rules for one policy (TrustRegistry). */
export interface TrustRuleSet {
  /** Max sponsored spend (wei) per target per hour; 0 = trigger disabled. */
  maxSpendVelocityPerHour: bigint;
  /** Max quota-exhaustion violations per target per day; 0 = disabled. */
  maxQuotaExhaustionsPerDay: bigint;
  /** Max failed sponsored outcomes per target per hour; 0 = disabled. */
  maxFailuresPerHour: bigint;
  /** True only when the sponsor explicitly allows unknown targets. */
  allowUnknownTargets: boolean;
  /** False when no rules have ever been configured for the policy. */
  configured: boolean;
}

/** One target application/contract with its explainable trust decision. */
export interface TrustTarget {
  target: Address;
  /** Display name (demo data only; live mode reports the address). */
  name: string;
  allowlisted: boolean;
  denylisted: boolean;
  decision: TrustDecision;
  /** Named rules that produced the decision (e.g. 'allowlist',
   * 'denylist', 'velocity', 'quota-exhaustion', 'failure-burst',
   * 'fail-closed-unknown'). */
  rulesCited: string[];
  /** Threshold triggers that fired, if any (subset of rulesCited). */
  triggers: string[];
  /** Status of the most recent recorded evidence; 'unverified' when
   * nothing has ever been recorded for this target. */
  evidenceStatus: EvidenceStatus;
  /** Human-readable evidence note (what was observed, and how). */
  evidenceDetail: string;
  outcomesRecorded: bigint;
  verifiedOutcomes: bigint;
  violations: bigint;
  /** Observed spend (wei) in the current hour bucket. */
  spendThisHour: bigint;
  /** Failed outcomes in the current hour bucket. */
  failuresThisHour: bigint;
  /** Quota-exhaustion violations in the current day bucket. */
  quotaExhaustionsToday: bigint;
}

/** An abnormal-usage / trust alert (threshold breach or violation). */
export interface TrustAlert {
  id: string;
  timestamp: bigint;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  target: Address;
  /** Trigger that raised the alert (e.g. 'velocity'). */
  trigger: string;
}

/** Everything the Trust & Reputation screen needs for one policy. */
export interface TrustOverview {
  policyId: Hex;
  rules: TrustRuleSet;
  targets: TrustTarget[];
  alerts: TrustAlert[];
}

/**
 * Sponsor Intelligence (Feature 4, Phase 8.5.78) — the aggregated
 * read-only view of one policy + one user for a sponsor. Every field
 * is derived from on-chain reads via the existing adapter methods
 * (budget, quota, stream, paymaster, defender) plus the pure
 * derivations in `sponsorIntelligence.ts`; the history sections reuse
 * the existing list methods, so their unavailableReason semantics
 * (no indexer → explicit empty state) carry over unchanged.
 *
 * Two sections have NO live source and are unavailable in live mode
 * (see `sponsorIntelligence.ts`): `fallbackEvents` (D2 fallback
 * episodes are inferred by the detector from SpendSettled
 * settlements — no dedicated on-chain event exists) and
 * `detectorAlerts` (the adapter does not scan logs; Sponsor Intelligence
 * Intelligence call the browser-local detector feed directly).
 * The demo adapter returns labelled DEMO rows for both.
 */
export interface SponsorIntelligence {
  policyId: Hex;
  user: Address;
  /** Sponsor budget for this policy (from getBudget). */
  budget: Budget;
  /** spent / total as a percentage (null when unlimited). */
  utilizationPct: number | null;
  /** The queried user's quota (from getQuota). */
  quota: Quota;
  /** Stream status for the queried user (disabled when streams are OFF). */
  stream: StreamStatusSummary;
  /** I1 accounting: expectedDeposit vs EntryPoint deposit. */
  i1: I1Accounting;
  /** Defender status (null when no defender is configured). */
  defender: DefenderStatus | null;
  /** Sponsorship history (reuses listTransactions). */
  history: PagedList<TransactionRecord>;
  /** Rejected attempts — the rejected subset of `history`. */
  rejectedAttempts: PagedList<TransactionRecord>;
  /** Security events (reuses listSecurityEvents). */
  securityEvents: PagedList<SecurityEvent>;
  /** Quota-violation events — the quota/budget-code subset of `securityEvents`. */
  quotaViolations: PagedList<SecurityEvent>;
  /** Detector-inferred D2 episodes — unavailable via the adapter in live mode (observed fallback-kind feed events are screen-level, Sponsor Intelligence). */
  fallbackEvents: PagedList<SecurityEvent>;
  /** Detector/monitor alerts — unavailable via the adapter in live mode (observed warning/critical feed events are screen-level, Sponsor Intelligence). */
  detectorAlerts: PagedList<DetectorAlert>;
}

/**
 * A history list result. `unavailableReason` is set when the data has
 * NO source (live mode without an indexer): the UI renders the reason
 * as an explicit empty state instead of inventing rows.
 */
export interface PagedList<T> {
  items: T[];
  unavailableReason?: string;
  /** Set when `items` is real but bounded (e.g. a labelled recent-block
   *  window instead of full history): the UI must show this next to the
   *  rows so a partial window is never read as complete history. */
  coverageNote?: string;
}

/**
 * GasPassAdapter — the ONLY way screens obtain chain data.
 *
 * Implementations must:
 * - never fabricate live data (demo implementations label everything DEMO),
 * - throw AdapterError (never return partial/zero-filled data on failure),
 * - treat expiry as "valid through the expiry second" (expires at expiry+1),
 * - read `isStreamCancelled` alongside `accruedQuota` (a cancelled stream
 *   and a live-but-drained stream both read 0 accrued — only the explicit
 *   cancelled flag tells them apart; R-1).
 */
export interface GasPassAdapter {
  readonly source: DataSource;
  /** Effective RPC URL (live only; null in demo) so auxiliary live
   *  reads (detector feed) use the same endpoint the operator set,
   *  never silently fall back to the build default. */
  readonly rpcUrl: string | null;
  getConnection(): Promise<ConnectionState>;
  getVerification(): Promise<VerificationState>;
  getBudget(policyId: Hex, user: Address): Promise<Budget>;
  getPolicy(policyId: Hex): Promise<PolicyInspection>;
  getQuota(policyId: Hex, user: Address): Promise<Quota>;
  getStream(streamId: Hex): Promise<StreamInspection>;
  getEntitlement(policyId: Hex, user: Address): Promise<Entitlement>;
  getPaymasterInfo(): Promise<PaymasterInfo>;
  listTransactions(policyId: Hex): Promise<PagedList<TransactionRecord>>;
  listSecurityEvents(policyId: Hex): Promise<PagedList<SecurityEvent>>;
  listPolicyHistory(policyId: Hex): Promise<PagedList<PolicyHistoryEvent>>;
  getUtilizationSeries(policyId: Hex): Promise<PagedList<UtilizationPoint>>;
  /**
   * Sergeant 2 addition — defender / security reads (the Security Center
   * needs them; the original seam exposed no defender surface).
   * Returns null when no defender is configured on the paymaster.
   */
  getDefenderStatus(): Promise<DefenderStatus | null>;
  /** Defender `getSpendRate` (wei per second over the trailing window; integer-truncated). */
  getSpendRate(windowSeconds: bigint): Promise<bigint>;
  /** Defender `getFailureRate` (failures per second for one policy; integer-truncated). */
  getFailureRate(policyId: Hex, windowSeconds: bigint): Promise<bigint>;
  /**
   * Feature 3 — trust & reputation (TrustRegistry). The live adapter
   * throws UNCONFIGURED until a TrustRegistry address is configured
   * (no deployment exists); the demo adapter returns labelled DEMO data.
   */
  getTrustOverview(policyId: Hex): Promise<TrustOverview>;
  /** Explainable trust decision for one target under one policy. */
  getTrustDecision(policyId: Hex, target: Address): Promise<TrustTarget>;
  /**
   * Sergeant 2 addition — point lookup of one UserOperation by hash
   * (Transaction Explorer lifecycle view). Implemented via the
   * EntryPoint `UserOperationEvent` + paymaster `SpendSettled` logs —
   * a bounded point lookup, NOT a history scan, so it stays within the
   * seam's no-indexer rule. Returns null when no event is found.
   */
  getTransactionByHash(userOpHash: Hex): Promise<TransactionRecord | null>;
  /**
   * Feature 2 addition — reservation list for one policy
   * (Reservation Monitor). Demo mode returns invented rows labelled
   * DEMO; live mode discovers the reservation contract from the
   * configured paymaster (`reservation()`), scans a bounded recent
   * window of `ReservationCreated` logs for the policy, and reads each
   * record back via `getReservation` — `coverageNote` labels the
   * window, so it is never presented as full history. When the
   * paymaster has no reservation contract wired, live mode returns
   * unavailable with that reason, never invented rows.
   */
  listReservations(policyId: Hex): Promise<PagedList<ReservationRecord>>;
  /**
   * Feature 4 addition — aggregated sponsor intelligence for one
   * policy + one user (Sponsor Intelligence screen). Live mode reads
   * budget, quota, stream, paymaster deposit, expectedDeposit and
   * defender on-chain; the history sections reuse the existing list
   * methods (unavailable without an indexer); D2 fallback events and
   * detector alerts are unavailable through the adapter (it does not
   * scan logs; the bounded browser-local feed is screen-level on
   * Sponsor Intelligence). Demo mode
   * returns labelled DEMO data for every section.
   */
  getSponsorIntelligence(policyId: Hex, user: Address): Promise<SponsorIntelligence>;
}
