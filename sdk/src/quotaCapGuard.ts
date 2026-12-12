/**
 * quotaCapGuard.ts — operational guard for QuotaEngine cap changes
 * (Round 6, F-R4-1). Pure/offline: no RPC, no signing, no spending.
 *
 * Why this exists. Since Round 6 the QuotaEngine commits EVERY
 * applicable accounting level at `reserve()` time and records settled
 * spend at every level on `consumeReservation()`, whether or not that
 * level's cap was configured yet. Setting or tightening a cap
 * afterwards therefore binds live reservations and
 * reservation-settled spend retroactively (the F-R4-1 fix).
 *
 * One residual remains BY DESIGN, for gas/stipend reasons: the
 * aggregate settlement feed `consume()` (the registry `recordSpend`
 * forward, 150k gas stipend) still records spend only at levels whose
 * cap is configured at settle time — recording every level there
 * would push the realistic configuration over the stipend and expand
 * the documented fully-configured deadlock to every registered
 * policy. So UNRESERVED spend settled while a level was unconfigured
 * is not in that level's spent counter, and a cap set afterwards does
 * not retro-count it.
 *
 * This guard makes that boundary explicit BEFORE an operator sets or
 * tightens a cap: feed it the level's current cap, the proposed cap,
 * and the level's spent / committed / live-reservation figures (all
 * readable on-chain: e.g. `sponsorSpent` + `committedSponsor` +
 * `sponsorLiveReservations`, `targetSpent` + `committedTarget`, …).
 * It reports whether the new cap is immediately exhausted by
 * spent+committed, whether it will bind live reservations, and
 * whether the operator must first verify that no unreserved spend
 * settled while the level was unconfigured (or sweep/release live
 * reservations) if the cap must bind TOTAL spend.
 *
 * Honesty rules (same discipline as forecast.ts / simulate.ts):
 * - Unknown inputs stay unknown: pass `null` for a figure you could
 *   not read and the verdict is `unknown`, never `safe`.
 * - The guard never claims a cap binds spend it cannot see.
 */
import { assertNonNegativeBigint } from './validation.js';

export interface QuotaCapChangeInput {
  /** Human label for the level, e.g. "sponsor budget" (for messages). */
  level: string;
  /** Cap currently configured on-chain, wei. 0n = unconfigured. */
  currentCapWei: bigint;
  /** Cap the operator intends to set, wei. 0n = unset (loosen/remove). */
  proposedCapWei: bigint;
  /**
   * Engine-owned spent counter for this level, wei, or null if unread.
   * NOTE: this counter excludes unreserved spend settled via
   * `consume()` while the level was unconfigured (see header).
   */
  spentWei: bigint | null;
  /** Committed (live-reservation) total for this level, wei, or null. */
  committedWei: bigint | null;
  /** Live reservation count in this level's scope, or null if unread. */
  liveReservations: bigint | null;
  /**
   * Operator attestation: true only if the operator has verified that
   * NO unreserved spend settled at this level while it was
   * unconfigured (so `spentWei` is complete), or accepts that such
   * spend is outside the new cap. Default false (unverified).
   */
  unreservedSpendVerified?: boolean;
}

export type QuotaCapChangeVerdict =
  /** Proposed cap binds spent+committed with headroom; no residual. */
  | 'safe'
  /** Proposed cap is already below spent+committed: new ops deny. */
  | 'exhausted-on-set'
  /** Cap will bind live reservations; sweep first if that is unwanted. */
  | 'binds-live-reservations'
  /** 0 -> nonzero while unreserved-spend completeness is unverified. */
  | 'verify-unreserved-spend'
  /** Proposed cap removes/loosens the level (0 or above current). */
  | 'loosening'
  /** A required figure was null; no safety claim is made. */
  | 'unknown';

export interface QuotaCapChangeAssessment {
  level: string;
  verdict: QuotaCapChangeVerdict;
  /** True only for verdict 'safe'. Never true on unknown inputs. */
  safeToSet: boolean;
  /** proposed - (spent + committed); null when unbounded or unknown. */
  headroomAfterWei: bigint | null;
  /** spent + committed, when both are known; else null. */
  usedWei: bigint | null;
  warnings: string[];
  /** Concrete operator actions, in order. Empty only when safe. */
  requiredActions: string[];
}

export function assessQuotaCapChange(input: QuotaCapChangeInput): QuotaCapChangeAssessment {
  const current = assertNonNegativeBigint(input.currentCapWei, 'currentCapWei');
  const proposed = assertNonNegativeBigint(input.proposedCapWei, 'proposedCapWei');
  const spent = input.spentWei === null ? null : assertNonNegativeBigint(input.spentWei, 'spentWei');
  const committed =
    input.committedWei === null ? null : assertNonNegativeBigint(input.committedWei, 'committedWei');
  const live =
    input.liveReservations === null
      ? null
      : assertNonNegativeBigint(input.liveReservations, 'liveReservations');
  const verified = input.unreservedSpendVerified === true;
  const level = input.level;

  const warnings: string[] = [];
  const requiredActions: string[] = [];
  const used = spent !== null && committed !== null ? spent + committed : null;
  const headroom = proposed !== 0n && used !== null ? proposed - used : null;

  // Unsetting / raising is a loosening: always flag it, never call it safe.
  if (proposed === 0n || (current !== 0n && proposed > current)) {
    warnings.push(
      proposed === 0n
        ? `${level}: setting the cap to 0 UNSETS the level — it stops binding entirely (committed/spent keep accruing and a later cap will see them).`
        : `${level}: raising the cap from ${current} to ${proposed} wei is a loosening.`,
    );
    requiredActions.push('Confirm the loosening is intended and authorised before sending the transaction.');
    return {
      level,
      verdict: 'loosening',
      safeToSet: false,
      headroomAfterWei: null,
      usedWei: used,
      warnings,
      requiredActions,
    };
  }

  if (used === null || live === null) {
    warnings.push(
      `${level}: spent/committed/live-reservation figures are incomplete — the guard cannot tell whether the proposed cap binds live reservations or is already exhausted. Unknown is never treated as zero.`,
    );
    requiredActions.push(
      'Read the level\'s spent and committed counters and live-reservation count on-chain (e.g. sponsorSpent/committedSponsor/sponsorLiveReservations, targetSpent/committedTarget) and re-run the guard.',
    );
    return {
      level,
      verdict: 'unknown',
      safeToSet: false,
      headroomAfterWei: null,
      usedWei: used,
      warnings,
      requiredActions,
    };
  }

  let verdict: QuotaCapChangeVerdict = 'safe';

  if (headroom !== null && headroom < 0n) {
    verdict = 'exhausted-on-set';
    warnings.push(
      `${level}: proposed cap ${proposed} wei is below spent+committed ${used} wei — the level is exhausted the moment the cap is set and every new check at this level denies until reservations settle/release (spent alone may keep it exhausted).`,
    );
    requiredActions.push(
      'Either raise the proposed cap above spent+committed, or sweep/release live reservations and accept that settled spend still counts, before setting it.',
    );
  }

  if (live > 0n && committed !== null && committed > 0n) {
    if (verdict === 'safe') verdict = 'binds-live-reservations';
    warnings.push(
      `${level}: ${live} live reservation(s) commit ${committed} wei at this level. Since Round 6 reservations commit every level, so the new cap binds them retroactively — their settlement records spent against it even if the cap was unconfigured at reserve time.`,
    );
    requiredActions.push(
      'If the cap must NOT bind in-flight reservations, release/expire them before setting it; otherwise no sweep is needed for correctness.',
    );
  }

  // The residual: 0 -> nonzero, spent may be missing unreserved
  // consume()-settled spend from the unconfigured period.
  if (current === 0n && !verified) {
    if (verdict === 'safe') verdict = 'verify-unreserved-spend';
    warnings.push(
      `${level}: this level was unconfigured. Reservation-committed and reservation-settled amounts ARE recorded, but unreserved spend settled through the aggregate consume() feed while unconfigured is NOT in the spent counter (stipend-bounded by design) and the new cap will not retro-count it.`,
    );
    requiredActions.push(
      'Verify from settlement history that no unreserved spend settled at this level while it was unconfigured (or explicitly accept that it sits outside the cap), then re-run with unreservedSpendVerified: true.',
    );
  }

  return {
    level,
    verdict,
    safeToSet: verdict === 'safe',
    headroomAfterWei: headroom,
    usedWei: used,
    warnings,
    requiredActions,
  };
}

/** One-line human summary, for logs / operator checklists. */
export function formatQuotaCapChange(a: QuotaCapChangeAssessment): string {
  const headroom =
    a.headroomAfterWei === null ? 'headroom unknown/unbounded' : `headroom after set: ${a.headroomAfterWei} wei`;
  return `${a.level}: ${a.verdict} (${headroom})${a.warnings.length ? ` — ${a.warnings.join(' ')}` : ''}`;
}
