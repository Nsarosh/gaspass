/**
 * sponsorIntelligence.ts — pure derivations for the Sponsor Intelligence
 * dashboard (Feature 4, Phase 8.5.78).
 *
 * No viem, no React, no network: every function takes plain values and
 * returns plain values, so it is unit-testable with
 *   node src/sponsorIntelligence.test.ts
 * (Node >= 22.18 strips types natively) and reusable by both adapters.
 *
 * Sources of truth:
 * - Budget math: the adapter's Budget shape (available = total − spent −
 *   reserved-for-queried-user; see `getBudget` in liveAdapter.ts).
 * - I1 accounting: GasPassPaymaster `expectedDeposit()` (int256) vs
 *   `getDeposit()` (uint256). Constants FUNDING_DELTA (0.001 ether) and
 *   FUNDING_HALT_BOUND (0.06 ether) are
 *   contracts/GasPassPaymaster.sol:619/630. The residue E_p − D_live is
 *   `shortObserved` (8.5.5 §7.1): positive = unaccounted outflow (the
 *   ledger over-states the deposit), negative = unattributed surplus
 *   (a direct deposit bypassed the mediated ledger). The live proof
 *   (Phase 8.5.76) measured residues of +807 / +2,517 gwei — about
 *   four orders of magnitude inside the 0.06-ether bound.
 * - Stream summary: the quota's stream linkage (streamId + accrued /
 *   cancelled / paused flags) plus the stream's lifecycle when the
 *   controller was readable. Streams are OFF on the live deployment,
 *   so the live panel honestly reports "disabled" — never an invented
 *   stream.
 * - Quota-violation codes: the Security Center's quota + budget
 *   violation categories (src/rejections.ts): QUOTA_EXCEEDED,
 *   DAILY_SPEND_EXCEEDED, RATE_LIMITED, MAX_SPEND_PER_TX_EXCEEDED,
 *   SPONSOR_BUDGET_EXHAUSTED, PAYMASTER_DEPOSIT_TOO_LOW.
 * - Detector-inferred D2 episodes have no dedicated on-chain event
 *   (inferred from SpendSettled settlements) and remain unavailable.
 *   Detector alerts / observed fallback-kind events come from the
 *   bounded browser-local feed at screen level (Sponsor Intelligence
 *   Intelligence, src/detectorFeed.ts), not through the adapter: the
 *   live adapter returns those two sections as unavailable with the
 *   reason, and screens without the feed render that reason as an
 *   explicit empty state, never invented rows.
 */

/** Paymaster FUNDING_DELTA (contracts/GasPassPaymaster.sol:619). */
export const FUNDING_DELTA_WEI = 1_000_000_000_000_000n; // 0.001 ether
/** Paymaster FUNDING_HALT_BOUND (contracts/GasPassPaymaster.sol:630). */
export const FUNDING_HALT_BOUND_WEI = 60_000_000_000_000_000n; // 0.06 ether

export type I1Status = 'healthy' | 'attention' | 'halt';
export type I1Direction = 'exact' | 'unaccounted-outflow' | 'unattributed-surplus';

export interface I1Accounting {
  /** `expectedDeposit()` — the mediated ledger's expectation (signed). */
  expectedDeposit: bigint;
  /** `getDeposit()` — the EntryPoint deposit (live balance). */
  actualDeposit: bigint;
  /** E_p − D_live = `shortObserved`. Signed; 0 in a clean mediated-only flow. */
  residueWei: bigint;
  absResidueWei: bigint;
  direction: I1Direction;
  status: I1Status;
}

/**
 * I1 accounting status from the two deposit reads.
 *
 * - healthy:   |residue| ≤ FUNDING_DELTA (0.001 ether) — inside the
 *   tolerance the paymaster itself uses for the two-sided check.
 * - attention: |residue| ≤ FUNDING_HALT_BOUND (0.06 ether) — outside
 *   tolerance but inside the halt bound; the ledger is drifting and
 *   deserves investigation (the live proof's +807 / +2,517 gwei
 *   residues land here only if they grew ~400×; at their measured
 *   size they are healthy).
 * - halt:      |residue| > FUNDING_HALT_BOUND — the magnitude at which
 *   the paymaster halts funding; sponsorship is not safe to trust
 *   until the ledger is reconciled.
 */
export function computeI1Status(expectedDeposit: bigint, actualDeposit: bigint): I1Accounting {
  const residueWei = expectedDeposit - actualDeposit;
  const absResidueWei = residueWei < 0n ? -residueWei : residueWei;
  const direction: I1Direction =
    residueWei === 0n ? 'exact' : residueWei > 0n ? 'unaccounted-outflow' : 'unattributed-surplus';
  const status: I1Status =
    absResidueWei <= FUNDING_DELTA_WEI
      ? 'healthy'
      : absResidueWei <= FUNDING_HALT_BOUND_WEI
        ? 'attention'
        : 'halt';
  return { expectedDeposit, actualDeposit, residueWei, absResidueWei, direction, status };
}

export type StreamMode = 'disabled' | 'not-started' | 'accruing' | 'paused' | 'ended' | 'cancelled';

export interface StreamStatusSummary {
  mode: StreamMode;
  /** Null when no stream is linked to the queried user (streams OFF). */
  streamId: string | null;
  /** Accrued quota on the linked stream (0 when none linked). */
  accruedQuota: bigint;
}

/** Minimal quota shape the stream summary needs (structural — no adapter import). */
export interface QuotaStreamLike {
  streamId: string | null;
  streamAccrued: bigint;
  streamCancelled: boolean;
  streamPaused: boolean;
}

export type StreamLifecycle = 'NOT_STARTED' | 'ACCRUING' | 'ENDED' | 'PAUSED' | 'CANCELLED';

/**
 * Stream status for the queried user. The lifecycle (when the
 * controller was readable) wins over the quota flags; without it the
 * flags decide. A linked stream that is neither cancelled nor paused
 * is accruing (or not started yet — that distinction needs the
 * lifecycle, so without it the mode is 'accruing' with a note).
 */
export function summarizeStreamStatus(
  quota: QuotaStreamLike,
  lifecycle: StreamLifecycle | null,
): StreamStatusSummary {
  if (quota.streamId === null) {
    return { mode: 'disabled', streamId: null, accruedQuota: 0n };
  }
  if (lifecycle !== null) {
    const mode: StreamMode =
      lifecycle === 'CANCELLED'
        ? 'cancelled'
        : lifecycle === 'PAUSED'
          ? 'paused'
          : lifecycle === 'ENDED'
            ? 'ended'
            : lifecycle === 'NOT_STARTED'
              ? 'not-started'
              : 'accruing';
    return { mode, streamId: quota.streamId, accruedQuota: quota.streamAccrued };
  }
  const mode: StreamMode = quota.streamCancelled ? 'cancelled' : quota.streamPaused ? 'paused' : 'accruing';
  return { mode, streamId: quota.streamId, accruedQuota: quota.streamAccrued };
}

/** Minimal budget shape the utilization derivation needs. */
export interface BudgetLike {
  total: bigint;
  spent: bigint;
  reservedForQueriedUser: bigint;
  unlimited: boolean;
}

export interface BudgetUtilization {
  /** Total − spent − reserved (null when the policy is unlimited). */
  remaining: bigint | null;
  /** spent / total as a percentage, 0–100+ (null when unlimited or total is 0). */
  utilizationPct: number | null;
}

/** Utilization of the sponsor budget. Never divides by zero; an
 *  unlimited policy has no utilization percentage. */
export function computeBudgetUtilization(budget: BudgetLike): BudgetUtilization {
  if (budget.unlimited || budget.total === 0n) {
    return { remaining: null, utilizationPct: null };
  }
  const spentPlusReserved = budget.spent + budget.reservedForQueriedUser;
  const remaining = budget.total >= spentPlusReserved ? budget.total - spentPlusReserved : 0n;
  const utilizationPct = Number((budget.spent * 10000n) / budget.total) / 100;
  return { remaining, utilizationPct };
}

/**
 * Quota + budget violation rejection codes (src/rejections.ts — the
 * Security Center's 'Quota violations' category plus the budget
 * violations that mean the same thing for a sponsor: the budget is
 * gone or the deposit cannot cover the op). Used to filter security
 * events into the quota-violation section.
 */
export const QUOTA_VIOLATION_CODES: readonly string[] = [
  'QUOTA_EXCEEDED',
  'DAILY_SPEND_EXCEEDED',
  'RATE_LIMITED',
  'MAX_SPEND_PER_TX_EXCEEDED',
  'SPONSOR_BUDGET_EXHAUSTED',
  'PAYMASTER_DEPOSIT_TOO_LOW',
] as const;

export function isQuotaViolationCode(code: string | undefined): boolean {
  return code !== undefined && (QUOTA_VIOLATION_CODES as readonly string[]).includes(code);
}

/** A transaction row is a rejected attempt when it was refused preflight
 *  or reverted on-chain (the sponsor was charged only in the on-chain
 *  case — see the TransactionRecord status docs in adapter.ts). */
export function isRejectedAttempt(status: string): boolean {
  return status === 'rejected-preflight' || status === 'rejected-onchain' || status === 'reverted';
}

/** One detector/monitor alert row from the adapter seam. The live
 *  adapter does not scan logs, so live adapter rows never exist —
 *  only the demo adapter returns rows, labelled DEMO. Live observed
 *  warning/critical events are feed rows on Sponsor Intelligence,
 *  not this type. */
export interface DetectorAlert {
  id: string;
  timestamp: bigint;
  severity: 'info' | 'warning' | 'critical';
  /** Detector alert type, e.g. FALLBACK_STORM, STORM_STARTED, HEALTHY. */
  type: string;
  title: string;
  detail: string;
}
