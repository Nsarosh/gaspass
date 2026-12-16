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
import { ValidationError } from './errors.js';
import { MAX_UINT256, assertNonNegativeBigint, describeUnknownKey } from './validation.js';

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
  | 'unknown'
  /** Proposed cap equals the current cap; no transaction is needed. */
  | 'no-change';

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

const KNOWN_KEYS = [
  'level',
  'currentCapWei',
  'proposedCapWei',
  'spentWei',
  'committedWei',
  'liveReservations',
  'unreservedSpendVerified',
] as const;

function assertUint256(value: bigint, name: string): bigint {
  if (value > MAX_UINT256) {
    throw new ValidationError(
      `${name} exceeds uint256; no on-chain cap or counter can hold it, so the figure cannot describe this level.`,
    );
  }
  return value;
}

/** Assess a proposed QuotaEngine cap change offline before sending it: whether the new cap is safe, already exhausted, binds live reservations, or cannot be judged from the figures given. */
export function assessQuotaCapChange(input: QuotaCapChangeInput): QuotaCapChangeAssessment {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('assessQuotaCapChange input must be an object.');
  }
  // Unknown keys are refused, not ignored: a typo'd
  // `unreservedSpendVerifiedd: true` previously read as "unverified"
  // and a typo'd figure key surfaced as a confusing type error on a
  // different field. The operator must see the mistake before a cap
  // transaction, not infer it from the verdict.
  for (const key of Object.keys(input)) {
    if (!(KNOWN_KEYS as readonly string[]).includes(key)) {
      throw new ValidationError(
        `assessQuotaCapChange input has unknown option ${describeUnknownKey(key)} (allowed: ${KNOWN_KEYS.join(', ')}); refusing to silently ignore it — check for a typo.`,
      );
    }
  }
  if (
    typeof input.level !== 'string' || input.level.trim().length === 0 ||
    input.level.length > 128 || /[\u0000-\u001f\u007f]/.test(input.level)
  ) {
    throw new ValidationError('level must be a non-empty string of at most 128 characters with no control characters, naming the cap level (it labels every warning).');
  }
  if (
    input.unreservedSpendVerified !== undefined &&
    typeof input.unreservedSpendVerified !== 'boolean'
  ) {
    throw new ValidationError(
      `unreservedSpendVerified must be a boolean when present, got: ${typeof input.unreservedSpendVerified}. It is an operator attestation, never a truthy string.`,
    );
  }
  const current = assertUint256(
    assertNonNegativeBigint(input.currentCapWei, 'currentCapWei'),
    'currentCapWei',
  );
  const proposed = assertUint256(
    assertNonNegativeBigint(input.proposedCapWei, 'proposedCapWei'),
    'proposedCapWei',
  );
  const spent =
    input.spentWei === null
      ? null
      : assertUint256(assertNonNegativeBigint(input.spentWei, 'spentWei'), 'spentWei');
  const committed =
    input.committedWei === null
      ? null
      : assertUint256(assertNonNegativeBigint(input.committedWei, 'committedWei'), 'committedWei');
  const live =
    input.liveReservations === null
      ? null
      : assertUint256(
          assertNonNegativeBigint(input.liveReservations, 'liveReservations'),
          'liveReservations',
        );
  const verified = input.unreservedSpendVerified === true;
  const level = input.level;

  const warnings: string[] = [];
  const requiredActions: string[] = [];
  const used = spent !== null && committed !== null ? spent + committed : null;
  const headroom = proposed !== 0n && used !== null ? proposed - used : null;

  // Contradictory figures describe different scopes or different
  // blocks, never a safe cap: every live reservation commits a
  // positive amount at every applicable level (reserve() rejects
  // zero amounts), so live > 0 with committed == 0, or committed > 0
  // with live == 0, cannot both be this level's current state.
  // Previously live > 0 / committed == 0 fell through to `safe` —
  // the guard blessed a cap from figures that cannot coexist.
  const inconsistent =
    live !== null && committed !== null && (live > 0n) !== (committed > 0n);
  const inconsistencyWarning = `${level}: liveReservations (${live}) and committedWei (${committed}) contradict each other — every live reservation commits a positive amount at this level, so one figure is from a different scope or a different block. Re-read spent/committed/live at the same block for this exact level.`;

  // Re-setting the cap already configured changes nothing on-chain.
  // It was previously reported as binds-live-reservations /
  // exhausted-on-set (or, for 0 -> 0, as a loosening unset), sending
  // the operator to send a pointless transaction for a state that
  // already holds.
  if (proposed === current) {
    warnings.push(
      current === 0n
        ? `${level}: proposed cap equals the current cap (0 — unconfigured); sending this transaction changes nothing and the level stays unbound.`
        : `${level}: proposed cap equals the current cap (${current} wei); sending this transaction changes nothing — the cap already binds exactly as assessed.`,
    );
    if (inconsistent) warnings.push(inconsistencyWarning);
    requiredActions.push('Do not send a cap transaction; re-assess only if a different cap is intended.');
    return {
      level,
      verdict: 'no-change',
      safeToSet: false,
      headroomAfterWei: headroom,
      usedWei: used,
      warnings,
      requiredActions,
    };
  }

  // Unsetting / raising is a loosening: always flag it, never call it safe.
  if (proposed === 0n || (current !== 0n && proposed > current)) {
    warnings.push(
      proposed === 0n
        ? `${level}: setting the cap to 0 UNSETS the level — it stops binding entirely (committed/spent keep accruing and a later cap will see them).`
        : `${level}: raising the cap from ${current} to ${proposed} wei is a loosening.`,
    );
    if (inconsistent) warnings.push(inconsistencyWarning);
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

  if (used === null || live === null || inconsistent) {
    warnings.push(
      inconsistent
        ? inconsistencyWarning
        : `${level}: spent/committed/live-reservation figures are incomplete — the guard cannot tell whether the proposed cap binds live reservations or is already exhausted. Unknown is never treated as zero.`,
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
  // Tamper guard (bug-hunt integration 2026-12-16), same discipline
  // as the other format* renderers: refuse an invented verdict and
  // any safeToSet flag that contradicts the verdict (safeToSet is
  // true only for 'safe').
  if (
    a === null || typeof a !== 'object' ||
    typeof a.level !== 'string' || a.level.length === 0 || a.level.length > 128 ||
    !['safe', 'exhausted-on-set', 'binds-live-reservations', 'verify-unreserved-spend', 'loosening', 'unknown', 'no-change'].includes(a.verdict) ||
    a.safeToSet !== (a.verdict === 'safe') ||
    !(a.headroomAfterWei === null ||
      (typeof a.headroomAfterWei === 'bigint' &&
        a.headroomAfterWei >= -MAX_UINT256 && a.headroomAfterWei <= MAX_UINT256)) ||
    !(a.usedWei === null ||
      (typeof a.usedWei === 'bigint' && a.usedWei >= 0n && a.usedWei <= 2n * MAX_UINT256)) ||
    !Array.isArray(a.warnings) || a.warnings.length > 16 ||
    !Array.isArray(a.requiredActions) || a.requiredActions.length > 16 ||
    // Verdict/headroom consistency (bug-hunt round 2), mirroring
    // assessQuotaCapChange: exhausted-on-set means headroom < 0;
    // binds/verify mean headroom >= 0 was computed; loosening has
    // no headroom; safe/unknown/no-change never carry the
    // contradictions below. Warnings/actions are bounded clean text.
    (a.verdict === 'exhausted-on-set' &&
      (a.headroomAfterWei === null || a.headroomAfterWei >= 0n)) ||
    ((a.verdict === 'binds-live-reservations' ||
      a.verdict === 'verify-unreserved-spend') &&
      (a.headroomAfterWei === null || a.headroomAfterWei < 0n)) ||
    (a.verdict === 'loosening' && a.headroomAfterWei !== null) ||
    (a.verdict === 'safe' && a.requiredActions.length !== 0) ||
    (a.verdict !== 'safe' && a.requiredActions.length === 0) ||
    !a.requiredActions.every(
      (w) => typeof w === 'string' && w.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(w),
    ) ||
    // Rendered-field guard (A-Z S1): level/warnings rendered
    // verbatim into a one-line summary — newline/comma forging —
    // and 'safe' beside a negative headroom is a contradiction
    // (safe means proposed covers spent + committed).
    /[\u0000-\u001f\u007f]/.test(a.level) ||
    !a.warnings.every(
      (w) => typeof w === 'string' && w.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(w),
    ) ||
    (a.verdict === 'safe' && a.headroomAfterWei !== null && a.headroomAfterWei < 0n)
  ) {
    throw new ValidationError('formatQuotaCapChange expects a well-formed assessment; refusing to render it.');
  }
  const headroom =
    a.headroomAfterWei === null ? 'headroom unknown/unbounded' : `headroom after set: ${a.headroomAfterWei} wei`;
  return `${a.level}: ${a.verdict} (${headroom})${a.warnings.length ? ` — ${a.warnings.join(' ')}` : ''}`;
}
