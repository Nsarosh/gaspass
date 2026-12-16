/**
 * explain.ts — quota explainability layer (Phase 8.5.89 Session 4, S1).
 *
 * One structured explanation shape for every accept / reject / limited
 * outcome the SDK can observe, instead of a bare code:
 *
 * - {@link explainChallengeSponsorDecision} — ChallengeSponsor
 *   `checkPayment` Decision codes. Only 0 Approved, 8 GasLimitTooHigh
 *   and 9 InsufficientBudget are verified from repo evidence
 *   (evidence/challenge-sponsor/, Session 2: read-only boundaries at
 *   block 34,405,378 plus the two on-chain reserve transactions).
 *   Every other code is reported as inconclusive/unknown — this module
 *   never invents semantics for a code the evidence does not document.
 * - {@link explainGasPassRejection} — GasPass policy/quota rejections:
 *   a typed {@link GasPassError}, a plain `{ code, details }` record, or
 *   any unknown failure (decoded via `decodeSponsorshipError` first).
 *   Numeric revert arguments (worst-case cost vs available quota, gas
 *   bound, gas floors, ...) are turned into current/limit/shortfall.
 * - {@link explainSimulation} — unifies `simulatePolicy` output
 *   (sdk/src/simulate.ts) into the same shape; the simulation result
 *   itself is unchanged (backward compatible, no new required fields).
 *
 * Honesty rules, enforced throughout:
 * - A value that was not supplied, or was malformed (negative, NaN,
 *   Infinity, a float, a string where wei belong, > uint256), is
 *   `null` = unknown — never rendered as a fabricated 0. A genuine
 *   zero quota stays 0 and is explained as zero.
 * - When a reported code and the caller-supplied arithmetic context
 *   contradict each other, the outcome is `inconclusive` and both
 *   sides are preserved; the module does not pick a winner.
 * - Provenance (source, capture time, block, age, staleness) is
 *   carried through verbatim; unknown freshness is `stale: null`,
 *   never silently "fresh".
 * - Raw codes/reasons are always preserved in `raw`.
 *
 * These functions never throw and never do I/O: malformed input yields
 * an inconclusive explanation with warnings, so an explanation surface
 * can render something truthful for every failure, including its own
 * bad input. Pure local computation — no signing, no broadcast, no
 * spending, no network.
 */
import {
  GasPassError,
  GasPassErrorCode,
  ValidationError,
  decodeSponsorshipError,
  sanitizeErrorText,
} from './errors.js';
import type { SimulationCheck, SimulationResult } from './simulate.js';
import { UNLIMITED } from './types.js';
import { MAX_UINT256 } from './validation.js';

/** Accept / reject / limited / cannot-tell, across all three sources. */
export type QuotaOutcome = 'accepted' | 'rejected' | 'limited' | 'inconclusive';

/**
 * How much the explanation can claim:
 * - `cross-checked`: a reported code and independent arithmetic agree.
 * - `derived`: computed locally from a supplied snapshot (simulation).
 * - `reported`: a known code with no arithmetic context to check it.
 * - `inconclusive`: unknown code, malformed input, or a contradiction.
 */
export type ExplanationConfidence = 'cross-checked' | 'derived' | 'reported' | 'inconclusive';

export type BoundaryStatus = 'pass' | 'fail' | 'unknown';

/** Window/reset timing for a time-boxed boundary, when it can be derived. */
export interface ExplanationWindow {
  kind: 'daily' | 'window' | 'expiry';
  /** Unix seconds when the window next resets; null when not derivable. */
  resetsAt: bigint | null;
  /** Seconds from the evaluation time to `resetsAt`; null when unknown/past. */
  secondsUntilReset: bigint | null;
  /** How the reset was derived, including any caveat (e.g. rollover). */
  basis: string;
}

/** Concrete next action. Numeric fields are null when not derivable. */
export interface ExplanationRemediation {
  /** Short imperative, e.g. "Lower the gas limit". */
  action: string;
  /** Full sentence with the exact numbers, when known. */
  detail: string;
  /** Largest gasLimit that would fit, when derivable. */
  maxGasLimit: bigint | null;
  /** Largest maxFeePerGas (wei/gas) that would fit, when derivable. */
  maxFeePerGasWei: bigint | null;
  /** Extra quota/budget (wei) that would have covered the reserve. */
  additionalQuotaWei: bigint | null;
  /** Unix seconds to wait until (window reset), when known. */
  waitUntil: bigint | null;
}

/** One evaluated boundary/rule inside an explanation. */
export interface BoundaryExplanation {
  /** Stable rule id, e.g. 'quota', 'gas-limit', 'daily-spend', or a GasPass error code. */
  rule: string;
  /** The boundary in words. */
  label: string;
  status: BoundaryStatus;
  /** Value the call presents; null when unknown/not numeric. */
  current: bigint | null;
  /** Bound it is tested against; null when unlimited/unknown. */
  limit: bigint | null;
  /** Headroom after this call (limit - current); negative on failure. */
  remainingAfter: bigint | null;
  /** Amount by which current exceeds limit (fail only); null otherwise. */
  shortfall: bigint | null;
  /** Same magnitude as `shortfall`, phrased as excess over the bound. */
  excess: bigint | null;
  unit: 'gas' | 'wei' | 'count' | 'seconds' | 'none';
  message: string;
  window: ExplanationWindow | null;
  remediation: ExplanationRemediation | null;
}

/** Reserve arithmetic, when gas limit and fee are both known. */
export interface ReserveExplanation {
  gasLimit: bigint | null;
  maxFeePerGasWei: bigint | null;
  /** gasLimit x maxFeePerGas; null when either factor is unknown. */
  reserveWei: bigint | null;
  formula: string;
}

/** Quota position around the call. Nulls are unknown, never zero. */
export interface QuotaPosition {
  remainingBeforeWei: bigint | null;
  remainingAfterWei: bigint | null;
  /** True only when an unlimited remaining read was actually supplied. */
  unlimited: boolean | null;
  shortfallWei: bigint | null;
}

/** The raw code/reason, preserved verbatim for audit. */
export interface RawOutcome {
  decisionCode: number | null;
  /** String form of the code exactly as supplied (even when malformed). */
  decisionCodeRaw: string | null;
  decisionName: string | null;
  errorCode: string | null;
  revertName: string | null;
  reason: string | null;
}

/** Where the explained state came from. Unknown freshness is null. */
export interface ExplanationProvenance {
  source: string;
  capturedAt: bigint | null;
  blockNumber: bigint | null;
  ageSeconds: bigint | null;
  /** True/false only when capture time and evaluation time are known. */
  stale: boolean | null;
  note: string | null;
}

/** The unified structured explanation. */
export interface QuotaExplanation {
  outcome: QuotaOutcome;
  headline: string;
  summary: string;
  /** First failing (or first unknown) rule; null on a clean accept. */
  triggeredRule: string | null;
  /** Binding constraint even on accept (tightest evaluated boundary). */
  bindingRule: string | null;
  boundaries: BoundaryExplanation[];
  reserve: ReserveExplanation | null;
  quota: QuotaPosition;
  /** Primary remediation (from the triggered boundary), when any. */
  remediation: ExplanationRemediation | null;
  raw: RawOutcome;
  provenance: ExplanationProvenance;
  confidence: ExplanationConfidence;
  warnings: string[];
}

/** Caller-supplied provenance for an explanation. */
export interface ExplainProvenanceInput {
  source?: string | undefined;
  capturedAt?: bigint | undefined;
  blockNumber?: bigint | undefined;
  /** Evaluation time, unix seconds. Defaults to now when capturedAt is set. */
  nowSeconds?: bigint | undefined;
  /** Age beyond this (seconds) is stale. Default 60, matching simulate.ts. */
  staleAfterSeconds?: bigint | undefined;
}

/** Window context used to derive reset timing for daily/window rules. */
export interface ExplainWindowInput {
  /** Evaluation time, unix seconds (defaults to provenance time / now). */
  nowSeconds?: bigint | undefined;
  /** Policy window length in seconds (GasPass `windowSeconds`); 0/omitted = no window cap. */
  windowSeconds?: bigint | undefined;
  /** Explicit next daily reset (unix seconds), overriding derivation. */
  dailyResetsAt?: bigint | undefined;
  /** Explicit next window reset (unix seconds), overriding derivation. */
  windowResetsAt?: bigint | undefined;
}

// ---------------------------------------------------------------------------
// Sanitising helpers — malformed numbers become unknown (null) + warning,
// never a fabricated zero and never a throw.
// ---------------------------------------------------------------------------

interface Cleaned {
  value: bigint | null;
  malformed: boolean;
}

/**
 * Hostile-input reads (bug-hunt round 2): these builders promise
 * never to throw, but a throwing getter on input/error/provenance/
 * window/details, or a hostile toString, broke that promise.
 * safeGet treats an unreadable field as absent (unknown), never as
 * a fabricated value.
 */
function safeGet(obj: unknown, key: string): unknown {
  try {
    return obj !== null && (typeof obj === 'object' || typeof obj === 'function')
      ? (obj as Record<string, unknown>)[key]
      : undefined;
  } catch {
    return undefined;
  }
}
function safeText(value: unknown, max = 256): string {
  // Sanitize + bound caller text that lands in summaries/warnings/
  // provenance (log-forging + credential echo guard).
  return typeof value === 'string' ? sanitizeErrorText(value).slice(0, max) : '';
}

function cleanBigint(value: unknown, name: string, warnings: string[], positive = false): Cleaned {
  if (value === undefined || value === null) return { value: null, malformed: false };
  if (typeof value !== 'bigint') {
    warnings.push(
      `${name} was ${typeof value === 'number' && !Number.isFinite(value) ? String(value) : `a ${typeof value}`}, not a bigint — treated as unknown, not as zero.`,
    );
    return { value: null, malformed: true };
  }
  if (value < 0n) {
    // Digit-count only: a negative bigint with millions of digits
    // must not amplify into the warning text.
    const digits = value.toString();
    warnings.push(`${name} was negative (${digits.length <= 80 ? digits : `${digits.length} digits`}) — treated as unknown, not as zero.`);
    return { value: null, malformed: true };
  }
  if (positive && value === 0n) {
    warnings.push(`${name} was 0, which is not a valid bound — treated as unknown.`);
    return { value: null, malformed: true };
  }
  if (value > MAX_UINT256) {
    warnings.push(`${name} exceeds uint256 — treated as unknown.`);
    return { value: null, malformed: true };
  }
  return { value, malformed: false };
}

function cleanBoolean(value: unknown, name: string, warnings: string[]): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') {
    warnings.push(`${name} was a ${typeof value}, not a boolean — treated as unknown.`);
    return null;
  }
  return value;
}

const DAY_SECONDS = 86_400n;
const MAX_CLOCK_SKEW_SECONDS = 300n;

function buildProvenance(
  input: ExplainProvenanceInput | undefined,
  defaultSource: string,
  warnings: string[],
): { provenance: ExplanationProvenance; nowSeconds: bigint | null } {
  const captured = cleanBigint(safeGet(input, 'capturedAt'), 'capturedAt', warnings);
  const block = cleanBigint(safeGet(input, 'blockNumber'), 'blockNumber', warnings);
  const nowIn = cleanBigint(safeGet(input, 'nowSeconds'), 'nowSeconds', warnings);
  const staleAfter = cleanBigint(safeGet(input, 'staleAfterSeconds'), 'staleAfterSeconds', warnings).value ?? 60n;
  // Provenance source is interpolated into warnings/summaries and
  // rendered into logs (bug-hunt round 2): sanitize + bound it so a
  // newline/credential-bearing source cannot forge log lines.
  const rawSource = safeGet(input, 'source');
  const source =
    typeof rawSource === 'string' && safeText(rawSource).length > 0
      ? safeText(rawSource)
      : defaultSource;
  if (captured.value === null) {
    return {
      provenance: {
        source,
        capturedAt: null,
        blockNumber: block.value,
        ageSeconds: null,
        stale: null,
        note: 'Capture time not supplied — freshness unknown, not assumed fresh.',
      },
      nowSeconds: nowIn.value,
    };
  }
  const now = nowIn.value ?? BigInt(Math.floor(Date.now() / 1000));
  if (captured.value > now + MAX_CLOCK_SKEW_SECONDS) {
    warnings.push(
      `capturedAt (${captured.value.toString()}) is in the future relative to the evaluation time (${now.toString()}) beyond the ${MAX_CLOCK_SKEW_SECONDS.toString()}s clock-skew allowance — freshness unknown.`,
    );
    return {
      provenance: {
        source,
        capturedAt: captured.value,
        blockNumber: block.value,
        ageSeconds: null,
        stale: null,
        note: 'Snapshot timestamp is in the future — freshness unknown.',
      },
      nowSeconds: now,
    };
  }
  const age = captured.value >= now ? 0n : now - captured.value;
  const stale = age > staleAfter;
  if (stale) {
    warnings.push(
      `Snapshot is stale: captured ${age.toString()}s ago (freshness bound ${staleAfter.toString()}s, source ${source}). State may have changed since.`,
    );
  }
  return {
    provenance: {
      source,
      capturedAt: captured.value,
      blockNumber: block.value,
      ageSeconds: age,
      stale,
      note: stale ? 'Stale snapshot — re-read state before acting on this explanation.' : null,
    },
    nowSeconds: now,
  };
}

function dailyWindow(now: bigint | null, explicit: bigint | null, warnings: string[]): ExplanationWindow {
  const basis =
    'Daily buckets are indexed by UTC day (timestamp / 86400); the registry stored day epoch advances via the permissionless rollover, so this is the earliest the daily allowance can reset, not a guarantee it has.';
  const resetsAt = explicit ?? (now === null ? null : (now / DAY_SECONDS + 1n) * DAY_SECONDS);
  return finishWindow('daily', resetsAt, now, basis, warnings);
}

function epochWindow(
  now: bigint | null,
  windowSeconds: bigint | null,
  explicit: bigint | null,
  warnings: string[],
): ExplanationWindow {
  const basis =
    'Window buckets are indexed by timestamp / windowSeconds; the stored window epoch advances via the permissionless rolloverWindow, so this is the earliest the window allowance can reset.';
  let resetsAt = explicit;
  if (resetsAt === null && now !== null && windowSeconds !== null && windowSeconds > 0n) {
    resetsAt = (now / windowSeconds + 1n) * windowSeconds;
  }
  if (resetsAt === null) {
    return {
      kind: 'window',
      resetsAt: null,
      secondsUntilReset: null,
      basis: 'Window length / evaluation time not supplied — reset time unknown, not guessed.',
    };
  }
  return finishWindow('window', resetsAt, now, basis, warnings);
}

function finishWindow(
  kind: ExplanationWindow['kind'],
  resetsAt: bigint | null,
  now: bigint | null,
  basis: string,
  warnings: string[],
): ExplanationWindow {
  if (resetsAt === null || now === null) {
    return { kind, resetsAt, secondsUntilReset: null, basis };
  }
  if (resetsAt <= now) {
    warnings.push(
      `Supplied ${kind} reset time (${resetsAt.toString()}) is not in the future relative to the evaluation time (${now.toString()}) — time-until-reset unknown.`,
    );
    return { kind, resetsAt, secondsUntilReset: null, basis };
  }
  return { kind, resetsAt, secondsUntilReset: resetsAt - now, basis };
}

function remediation(
  action: string,
  detail: string,
  extra: Partial<Omit<ExplanationRemediation, 'action' | 'detail'>> = {},
): ExplanationRemediation {
  return {
    action,
    detail,
    maxGasLimit: extra.maxGasLimit ?? null,
    maxFeePerGasWei: extra.maxFeePerGasWei ?? null,
    additionalQuotaWei: extra.additionalQuotaWei ?? null,
    waitUntil: extra.waitUntil ?? null,
  };
}

function boundary(partial: Partial<BoundaryExplanation> & Pick<BoundaryExplanation, 'rule' | 'label' | 'status' | 'message'>): BoundaryExplanation {
  const remainingAfter = partial.remainingAfter ?? null;
  // Shortfall/excess are fail-only magnitudes: a passing (or unknown)
  // boundary never carries one, even if a hand-built remainingAfter
  // is negative — that contradiction is surfaced by the caller.
  const over =
    partial.status === 'fail' && remainingAfter !== null && remainingAfter < 0n
      ? -remainingAfter
      : null;
  return {
    current: null,
    limit: null,
    unit: 'none',
    window: null,
    remediation: null,
    ...partial,
    remainingAfter,
    shortfall: partial.shortfall ?? over,
    excess: partial.excess ?? over,
  };
}

const EMPTY_QUOTA: QuotaPosition = {
  remainingBeforeWei: null,
  remainingAfterWei: null,
  unlimited: null,
  shortfallWei: null,
};

function reserveOf(
  gasLimit: bigint | null,
  maxFeePerGasWei: bigint | null,
  warnings: string[],
): ReserveExplanation | null {
  if (gasLimit === null && maxFeePerGasWei === null) return null;
  let reserveWei: bigint | null = null;
  if (gasLimit !== null && maxFeePerGasWei !== null) {
    const product = gasLimit * maxFeePerGasWei;
    if (product > MAX_UINT256) {
      warnings.push(
        `Reserve (gasLimit x maxFeePerGas = ${product.toString()} wei) exceeds uint256 — no on-chain quota could cover it; reserve treated as unknown for comparison.`,
      );
    } else {
      reserveWei = product;
    }
  }
  return {
    gasLimit,
    maxFeePerGasWei,
    reserveWei,
    formula: 'reserve = gasLimit x maxFeePerGas (deducted upfront on approval, kept even if the target reverts)',
  };
}

// ---------------------------------------------------------------------------
// ChallengeSponsor checkPayment Decision codes
// ---------------------------------------------------------------------------

/**
 * The only ChallengeSponsor Decision codes verified from repo evidence
 * (evidence/challenge-sponsor/RESULTS.md + STEP0_GATE.md, Session 2).
 * Codes 1-7 and 10+ may exist in the sponsor's enum, but their
 * semantics are NOT documented in this repo and are never guessed.
 */
export const CHALLENGE_SPONSOR_DECISIONS = Object.freeze({
  0: 'Approved',
  8: 'GasLimitTooHigh',
  9: 'InsufficientBudget',
} as const);

export type KnownChallengeSponsorDecision = keyof typeof CHALLENGE_SPONSOR_DECISIONS;

/** Type guard: true only for the ChallengeSponsor decision codes verified from repo evidence (0, 8 and 9). */
export function isKnownChallengeSponsorDecision(code: unknown): code is KnownChallengeSponsorDecision {
  return code === 0 || code === 8 || code === 9;
}

export interface ExplainChallengeSponsorInput {
  /** Decision code as returned by checkPayment (number or bigint). */
  decisionCode: number | bigint;
  /** Call gas limit, when known — enables arithmetic cross-checks. */
  gasLimit?: bigint | undefined;
  /** Call maxFeePerGas (wei/gas), when known. */
  maxFeePerGasWei?: bigint | undefined;
  /** Sponsor per-tx gas bound (maxGasLimitPerTx; 300,000 in the evidence). */
  maxGasLimitPerTx?: bigint | undefined;
  /** Remaining quota before the call (wei); UNLIMITED = unlimited. */
  quotaRemainingWei?: bigint | undefined;
  /** Whether the wallet holds a grant, when known. */
  authorized?: boolean | undefined;
  provenance?: ExplainProvenanceInput | undefined;
}

/**
 * Explain a ChallengeSponsor `checkPayment` Decision. With arithmetic
 * context supplied, the code is cross-checked against
 * `reserve = gasLimit x maxFeePerGas`, the gas bound (checked first,
 * Decision 8 before 9), and the remaining quota (exact edge
 * reserve == quota approves). A contradiction yields `inconclusive`.
 */
export function explainChallengeSponsorDecision(input: ExplainChallengeSponsorInput): QuotaExplanation {
  const warnings: string[] = [];
  const rawCode: unknown = safeGet(input, 'decisionCode');
  const decisionCodeRaw =
    rawCode === undefined || rawCode === null
      ? null
      : typeof rawCode === 'number' || typeof rawCode === 'bigint' || typeof rawCode === 'boolean'
        ? String(rawCode).slice(0, 32)
        : typeof rawCode === 'string'
          ? safeText(rawCode, 32)
          : `(unreadable ${typeof rawCode})`;

  let code: number | null = null;
  if (typeof rawCode === 'bigint' && rawCode >= 0n && rawCode <= 255n) code = Number(rawCode);
  else if (typeof rawCode === 'number' && Number.isInteger(rawCode) && rawCode >= 0 && rawCode <= 255) code = rawCode;
  else warnings.push(`Decision code ${decisionCodeRaw ?? '(missing)'} is not an integer in 0..255 — outcome unknown.`);

  const gasLimit = cleanBigint(safeGet(input, 'gasLimit'), 'gasLimit', warnings, true).value;
  const fee = cleanBigint(safeGet(input, 'maxFeePerGasWei'), 'maxFeePerGasWei', warnings).value;
  const bound = cleanBigint(safeGet(input, 'maxGasLimitPerTx'), 'maxGasLimitPerTx', warnings, true).value;
  const quotaIn = cleanBigint(safeGet(input, 'quotaRemainingWei'), 'quotaRemainingWei', warnings).value;
  const authorized = cleanBoolean(safeGet(input, 'authorized'), 'authorized', warnings);
  const { provenance } = buildProvenance(safeGet(input, 'provenance') as ExplainProvenanceInput | undefined, 'challenge-sponsor-checkPayment', warnings);
  const reserve = reserveOf(gasLimit, fee, warnings);
  const reserveWei = reserve?.reserveWei ?? null;
  const unlimited = quotaIn === null ? null : quotaIn === UNLIMITED;
  const quotaBefore = unlimited ? null : quotaIn;
  const quotaAfter =
    unlimited || quotaBefore === null || reserveWei === null ? null : quotaBefore - reserveWei;
  const quota: QuotaPosition = {
    remainingBeforeWei: quotaBefore,
    remainingAfterWei: quotaAfter,
    unlimited,
    shortfallWei: quotaAfter !== null && quotaAfter < 0n ? -quotaAfter : null,
  };
  const raw: RawOutcome = {
    decisionCode: code,
    decisionCodeRaw,
    decisionName: code !== null && isKnownChallengeSponsorDecision(code) ? CHALLENGE_SPONSOR_DECISIONS[code] : null,
    errorCode: null,
    revertName: null,
    reason: null,
  };

  const boundaries: BoundaryExplanation[] = [];
  // Gas bound first (Decision 8 before 9, per the recorded semantics).
  const gasKnown = gasLimit !== null && bound !== null;
  const gasFails = gasKnown && gasLimit > bound;
  if (gasLimit !== null || bound !== null || code === 8) {
    boundaries.push(
      boundary({
        rule: 'gas-limit',
        label: 'gasLimit <= maxGasLimitPerTx',
        status: !gasKnown ? 'unknown' : gasFails ? 'fail' : 'pass',
        current: gasLimit,
        limit: bound,
        remainingAfter: gasKnown ? bound - gasLimit : null,
        unit: 'gas',
        message: !gasKnown
          ? 'Gas bound not cross-checked: gasLimit and/or maxGasLimitPerTx not supplied (or malformed).'
          : gasFails
            ? `gasLimit ${gasLimit.toString()} exceeds maxGasLimitPerTx ${bound.toString()} by ${(gasLimit - bound).toString()} gas.`
            : `gasLimit ${gasLimit.toString()} is within maxGasLimitPerTx ${bound.toString()} (bound is inclusive).`,
        remediation: gasFails
          ? remediation('Lower the gas limit', `Lower gasLimit to at most ${bound.toString()}.`, { maxGasLimit: bound })
          : null,
      }),
    );
  }
  const quotaKnown = reserveWei !== null && (unlimited === true || quotaBefore !== null);
  const quotaFails = quotaKnown && unlimited !== true && quotaAfter !== null && quotaAfter < 0n;
  if (reserveWei !== null || quotaIn !== null || code === 9 || code === 0) {
    const maxAffordableGas =
      quotaBefore !== null && fee !== null && fee > 0n ? quotaBefore / fee : null;
    const maxAffordableFee =
      quotaBefore !== null && gasLimit !== null && gasLimit > 0n ? quotaBefore / gasLimit : null;
    boundaries.push(
      boundary({
        rule: 'quota',
        label: 'reserve <= remaining quota',
        status: !quotaKnown ? 'unknown' : quotaFails ? 'fail' : 'pass',
        current: reserveWei,
        limit: quotaBefore,
        remainingAfter: quotaAfter,
        unit: 'wei',
        message: !quotaKnown
          ? 'Quota not cross-checked: reserve and/or remaining quota not supplied (or malformed).'
          : unlimited
            ? `Reserve ${reserveWei.toString()} wei against an unlimited quota.`
            : quotaFails
              ? `Reserve ${reserveWei.toString()} wei exceeds the remaining quota ${quotaBefore!.toString()} wei by ${(-quotaAfter!).toString()} wei.`
              : quotaAfter === 0n
                ? `Reserve exactly equals the remaining quota (exact edge — approved, nothing left after).`
                : `Reserve ${reserveWei.toString()} wei fits the remaining quota ${quotaBefore!.toString()} wei, leaving ${quotaAfter!.toString()} wei.`,
        remediation: quotaFails
          ? remediation(
              'Reduce the reserve or obtain more quota',
              [
                maxAffordableGas !== null ? `lower gasLimit to at most ${maxAffordableGas.toString()} at this fee` : null,
                maxAffordableFee !== null ? `lower maxFeePerGas to at most ${maxAffordableFee.toString()} wei/gas at this gasLimit` : null,
                `ask the sponsor for at least ${(-quotaAfter!).toString()} wei more quota`,
              ]
                .filter(Boolean)
                .join(', or ') + '.',
              {
                maxGasLimit: maxAffordableGas,
                maxFeePerGasWei: maxAffordableFee,
                additionalQuotaWei: -quotaAfter!,
              },
            )
          : null,
      }),
    );
  }
  if (authorized !== null) {
    boundaries.push(
      boundary({
        rule: 'authorized',
        label: 'wallet authorized (grant held)',
        status: authorized ? 'pass' : 'fail',
        message: authorized
          ? 'Wallet holds a grant/authorization.'
          : 'Wallet holds no grant/authorization — in the recorded evidence the zero-quota wallet was also not granted.',
        remediation: authorized
          ? null
          : remediation('Obtain a grant', 'The sponsor must grant this wallet quota/authorization first.'),
      }),
    );
  }

  const finish = (
    outcome: QuotaOutcome,
    headline: string,
    summary: string,
    triggeredRule: string | null,
    confidence: ExplanationConfidence,
  ): QuotaExplanation => ({
    outcome,
    headline,
    summary,
    triggeredRule,
    bindingRule: triggeredRule ?? boundaries.find((b) => b.rule === 'quota')?.rule ?? boundaries[0]?.rule ?? null,
    boundaries,
    reserve,
    quota,
    remediation: boundaries.find((b) => b.rule === triggeredRule)?.remediation ?? null,
    raw,
    provenance,
    confidence,
    warnings,
  });

  if (code === null || !isKnownChallengeSponsorDecision(code)) {
    return finish(
      'inconclusive',
      code === null ? 'Decision code unreadable — outcome unknown' : `Decision ${code} — undocumented code, outcome unknown`,
      code === null
        ? 'The supplied decision code is missing or malformed, so no outcome can be claimed. The raw value is preserved.'
        : `Decision ${code} is not one of the codes verified from repo evidence (0 Approved, 8 GasLimitTooHigh, 9 InsufficientBudget). Its semantics are not documented here, so the outcome is inconclusive — not assumed to be an approval or a rejection.`,
      null,
      'inconclusive',
    );
  }

  if (code === 0) {
    if (gasFails || quotaFails || authorized === false) {
      warnings.push(
        'Contradiction: checkPayment reported Approved (0), but the supplied context fails a boundary. The context may be stale or for a different wallet/call — neither side is trusted over the other.',
      );
      return finish('inconclusive', 'Approved reported, but supplied context contradicts it', warnings[warnings.length - 1]!, gasFails ? 'gas-limit' : quotaFails ? 'quota' : 'authorized', 'inconclusive');
    }
    const checked = gasKnown || quotaKnown;
    return finish(
      'accepted',
      'Approved (Decision 0)',
      reserveWei !== null
        ? `Reserve ${reserveWei.toString()} wei${quotaAfter !== null ? ` leaves ${quotaAfter.toString()} wei of quota` : unlimited ? ' against an unlimited quota' : ''}. The reserve is deducted upfront and kept even if the target call reverts.`
        : 'checkPayment approved the call. No arithmetic context was supplied, so the reserve/quota position is unknown, not zero.',
      null,
      checked ? 'cross-checked' : 'reported',
    );
  }
  if (code === 8) {
    if (gasKnown && !gasFails) {
      warnings.push(
        'Contradiction: checkPayment reported GasLimitTooHigh (8), but the supplied gasLimit is within the supplied bound. The context may be stale or mismatched — outcome inconclusive.',
      );
      return finish('inconclusive', 'GasLimitTooHigh reported, but supplied context contradicts it', warnings[warnings.length - 1]!, 'gas-limit', 'inconclusive');
    }
    if (quotaFails) warnings.push('The quota boundary also fails on the supplied context, but the gas bound is checked first (Decision 8 before 9).');
    return finish(
      'rejected',
      'Rejected — gas limit too high (Decision 8)',
      gasKnown
        ? `gasLimit ${gasLimit!.toString()} exceeds maxGasLimitPerTx ${bound!.toString()} by ${(gasLimit! - bound!).toString()} gas. No quota is reserved on a decline.`
        : 'checkPayment rejected the call at the per-tx gas bound. The exact gasLimit/bound were not supplied, so the excess is unknown, not zero.',
      'gas-limit',
      gasKnown ? 'cross-checked' : 'reported',
    );
  }
  // code === 9
  if (quotaKnown && !quotaFails) {
    warnings.push(
      'Contradiction: checkPayment reported InsufficientBudget (9), but the supplied reserve fits the supplied quota. The context may be stale or mismatched — outcome inconclusive.',
    );
    return finish('inconclusive', 'InsufficientBudget reported, but supplied context contradicts it', warnings[warnings.length - 1]!, 'quota', 'inconclusive');
  }
  if (gasFails) {
    warnings.push(
      'The supplied gasLimit also exceeds the supplied gas bound, which is checked before quota (Decision 8 before 9) — the context may not match the checked call.',
    );
  }
  if (authorized === false) {
    warnings.push('The wallet also holds no grant (as in the recorded zero-quota case); the reported decision is still the quota boundary.');
  }
  return finish(
    'rejected',
    'Rejected — insufficient budget (Decision 9)',
    quotaKnown && quotaAfter !== null
      ? `Reserve ${reserveWei!.toString()} wei exceeds the remaining quota ${quotaBefore!.toString()} wei by ${(-quotaAfter).toString()} wei. No quota is reserved on a decline.`
      : 'checkPayment rejected the call because the reserve exceeds the remaining quota. The exact reserve/quota were not supplied, so the shortfall is unknown, not zero.',
    'quota',
    quotaKnown ? 'cross-checked' : 'reported',
  );
}

// ---------------------------------------------------------------------------
// GasPass policy/quota rejections
// ---------------------------------------------------------------------------

interface RejectionRule {
  rule: string;
  label: string;
  unit: BoundaryExplanation['unit'];
  /** Detail-key pairs [currentKey, limitKey] in preference order. */
  pairs?: readonly (readonly [string, string])[];
  /** 'max': current must be <= limit. 'min': current must be >= limit (floors). */
  direction?: 'max' | 'min';
  windowKind?: 'daily' | 'window';
  action: string;
  detail: string;
  /** Outcome override for codes that are not plain rejections. */
  outcome?: QuotaOutcome;
}

const COST_PAIRS = [
  ['worstCaseCost', 'available'],
  ['amount', 'available'],
  ['amount', 'freeBudget'],
  ['amount', 'freeDailySpend'],
] as const;

/**
 * Every GasPassErrorCode, mapped to its boundary and remediation.
 * Exhaustive by construction (Record over the code union): adding an
 * SDK error code without an explanation is a compile error.
 */
const REJECTION_RULES: Record<GasPassErrorCode, RejectionRule> = {
  VALIDATION_ERROR: { rule: 'client-validation', label: 'client-side input validation', unit: 'none', action: 'Fix the input', detail: 'The SDK refused to build the UserOp before anything was sent. Correct the malformed input named in the reason; no quota was consumed.' },
  CONFIGURATION_ERROR: { rule: 'client-configuration', label: 'SDK configuration', unit: 'none', action: 'Fix the SDK configuration', detail: 'The SDK was misconfigured (addresses, bundler URL, chain). Nothing was sent on-chain; correct the configuration and retry.' },
  POLICY_INACTIVE: { rule: 'policy-status', label: 'policy ACTIVE and allowlisted on the paymaster', unit: 'none', action: 'Activate / allowlist the policy', detail: 'Only an ACTIVE, unexpired policy that the paymaster owner has allowlisted can sponsor. The sponsor/paymaster owner must activate and allowlist it (a REVOKED policy can never be re-activated).' },
  POLICY_NOT_FOUND: { rule: 'policy-status', label: 'policy exists', unit: 'none', action: 'Use an existing policy', detail: 'No policy exists under this policy ID. Check the policyId in paymasterData.' },
  POLICY_EXPIRED: { rule: 'policy-expiry', label: 'policy not expired', unit: 'seconds', action: 'Create a policy with a later expiry', detail: 'The policy expiry has passed (valid through the expiry second, dead from expiry + 1). The sponsor must create/activate a policy with a later expiry.' },
  NOT_SPONSOR_OR_ADMIN: { rule: 'authorized', label: 'caller is sponsor or admin', unit: 'none', action: 'Call from the sponsor/admin account', detail: 'Only the policy sponsor or a registry admin can perform this action.' },
  AUTHORIZATION_EXPIRY_IN_PAST: { rule: 'authorized', label: 'authorization expiry in the future', unit: 'seconds', action: 'Use a future expiry (or 0)', detail: 'Grant with expiry 0 (never expires) or a future timestamp.' },
  ACTIVATION_ERROR: { rule: 'activation', label: 'one-time sponsor activation', unit: 'none', action: 'Resolve the activation step named in the reason', detail: 'Activation failed closed; nothing after the failing step ran. Fix that step and re-run activation.' },
  PAYMASTER_PAUSED: { rule: 'paused', label: 'paymaster not paused', unit: 'none', action: 'Wait for the paymaster to unpause', detail: 'All sponsorship is halted while the paymaster is paused by its owner/guardian.' },
  CIRCUIT_BREAKER_TRIPPED: { rule: 'paused', label: 'defender not halted', unit: 'none', action: 'Wait for the circuit breaker to clear', detail: 'The SelfDefendingController halted sponsorship (fail-closed). Nothing is sponsored until it clears.' },
  USER_NOT_AUTHORIZED: { rule: 'authorized', label: 'wallet authorized', unit: 'none', action: 'Obtain authorization', detail: 'The sponsor must authorize this wallet under the policy (or renew an expired/revoked authorization).' },
  ENTITLEMENT_INVALID: { rule: 'entitlement', label: 'valid entitlement held', unit: 'none', action: 'Obtain / renew the entitlement', detail: 'The wallet must currently hold a valid, unexpired entitlement token. Possession is necessary, never sufficient — authorization is checked separately.' },
  TARGET_NOT_ALLOWED: { rule: 'target-allowlist', label: 'target allowlisted', unit: 'none', action: 'Use an allowlisted target', detail: 'Call an allowlisted target, or ask the sponsor to allowlist this one. Protected system contracts can never be allowlisted.' },
  SELECTOR_NOT_ALLOWED: { rule: 'selector-allowlist', label: 'selector allowlisted', unit: 'none', action: 'Use an allowlisted function', detail: 'Call an allowlisted selector, or ask the sponsor to allowlist this one.' },
  INVALID_EXECUTION_SHAPE: { rule: 'execution-shape', label: 'parseable execute/executeBatch callData', unit: 'none', action: 'Fix the callData shape', detail: 'Use SimpleAccount-style execute/executeBatch with non-empty inner calldata and matching batch array lengths.' },
  INVALID_PAYMASTER_DATA: { rule: 'paymaster-data', label: 'well-formed paymasterAndData bound to this paymaster/policy', unit: 'none', action: 'Rebuild paymasterAndData', detail: 'Rebuild the 116-byte paymasterAndData for this paymaster and policy; do not reuse data bound to another paymaster.' },
  GAS_BOUND_EXCEEDED: { rule: 'gas-limit', label: 'declared gas <= maxGasPerTx', unit: 'gas', pairs: [['totalGasLimit', 'maxGasPerTx'], ['callGasLimit', 'cap'], ['verificationGasLimit', 'cap'], ['preVerificationGas', 'cap']], action: 'Lower the declared gas limits', detail: 'On Pharos the sponsor is charged by gas_limit, so declared limits are a spending cap. Lower the component(s) named in the reason to fit the bound.' },
  PM_VERIFICATION_GAS_TOO_LOW: { rule: 'pm-verification-gas-floor', label: 'paymaster verification gas >= floor', unit: 'gas', pairs: [['declared', 'floor']], direction: 'min', action: 'Raise paymaster verification gas to the floor', detail: 'Declare at least the enforced floor so validation can complete inside the declared limit.' },
  PM_POST_OP_GAS_TOO_LOW: { rule: 'pm-postop-gas-floor', label: 'postOp gas >= floor', unit: 'gas', pairs: [['declared', 'floor']], direction: 'min', action: 'Raise postOp gas to the floor', detail: 'Declare at least the enforced floor so settlement can complete inside the declared limit.' },
  MAX_SPEND_PER_TX_EXCEEDED: { rule: 'max-spend-per-tx', label: 'worst-case cost <= maxSpendPerTx', unit: 'wei', pairs: [['worstCaseCost', 'maxSpendPerTx'], ['amount', 'maxSpendPerTx']], action: 'Lower gas limit or fee', detail: 'Lower the declared gas limits or maxFeePerGas so the worst-case cost fits maxSpendPerTx, or ask the sponsor to raise the cap.' },
  QUOTA_EXCEEDED: { rule: 'quota', label: 'worst-case cost <= remaining quota', unit: 'wei', pairs: COST_PAIRS, action: 'Reduce the reserve or obtain more quota', detail: 'Lower the declared gas limits or maxFeePerGas so the worst-case cost fits the remaining quota, or ask the sponsor for more quota.' },
  DAILY_SPEND_EXCEEDED: { rule: 'daily-spend', label: 'worst-case cost <= remaining daily spend', unit: 'wei', pairs: COST_PAIRS, windowKind: 'daily', action: 'Wait for the daily reset or reduce the reserve', detail: 'Lower the declared gas limits or maxFeePerGas to fit today\'s remaining daily spend, or wait for the daily window to reset.' },
  SPONSOR_BUDGET_EXHAUSTED: { rule: 'sponsor-budget', label: 'worst-case cost <= remaining sponsor budget', unit: 'wei', pairs: COST_PAIRS, action: 'Wait for a budget top-up or reduce the reserve', detail: 'The sponsor must top up the policy budget, or the worst-case cost must be lowered to fit what remains.' },
  RATE_LIMITED: { rule: 'window-tx-count', label: 'tx count within window cap', unit: 'count', windowKind: 'window', action: 'Wait for the window to reset', detail: 'Wait for the rate-limit window to reset, or ask the sponsor to raise the cap.' },
  STREAM_CANCELLED: { rule: 'stream', label: 'linked stream not cancelled', unit: 'wei', pairs: [['amount', 'amount']], action: 'Use base quota or a live stream', detail: 'A cancelled stream contributes 0 quota and never falls back to the base ledger at settlement (R-1). Re-validate against base quota or a new stream.' },
  STREAM_ERROR: { rule: 'stream', label: 'stream wiring usable', unit: 'none', action: 'Fix the stream wiring', detail: 'The stream controller must be configured, valid, and authorize the paymaster as spender (fail-closed).' },
  RESERVATION_ALREADY_EXISTS: { rule: 'reservation', label: 'no prior reservation for this userOpHash', unit: 'none', action: 'Use a fresh UserOp', detail: 'A userOpHash can hold a reservation at most once, ever (replay protection). Build a fresh UserOp with a new nonce.' },
  RESERVATION_NOT_FOUND: { rule: 'reservation', label: 'reservation exists', unit: 'none', action: 'Reserve first', detail: 'Create the reservation for this userOpHash before settling/releasing it.' },
  RESERVATION_INVALID_STATUS: { rule: 'reservation', label: 'reservation status allows the transition', unit: 'none', action: 'Follow the reservation lifecycle', detail: 'markValidated needs Pending; release/markFailed/settle need Pending or Reserved.' },
  RESERVATION_INVALID_AMOUNT: { rule: 'reservation', label: 'reservation amount > 0', unit: 'wei', action: 'Reserve a positive amount', detail: 'The reservation amount must be greater than zero.' },
  RESERVATION_EXPIRY_INVALID: { rule: 'reservation', label: 'reservation expiry in future within TTL', unit: 'seconds', pairs: [['expiresAt', 'expiresAt']], action: 'Use a valid expiry', detail: 'Expiry must be in the future and within MAX_RESERVATION_TTL (3600 s).' },
  RESERVATION_NOT_EXPIRED: { rule: 'reservation', label: 'reservation expired before releaseExpired', unit: 'seconds', action: 'Wait until expiry', detail: 'releaseExpired only works after the reservation expiry has passed.' },
  RESERVATION_EXCEEDS_MAX_SPEND: { rule: 'max-spend-per-tx', label: 'reservation amount <= maxSpendPerTx', unit: 'wei', pairs: [['amount', 'maxSpendPerTx']], action: 'Reserve at most maxSpendPerTx', detail: 'Lower the reservation amount to fit maxSpendPerTx.' },
  RESERVATION_INSUFFICIENT_QUOTA: { rule: 'quota', label: 'reservation amount <= free quota', unit: 'wei', pairs: [['amount', 'available']], action: 'Reserve less or free quota', detail: 'Free quota is available minus already-committed reservations. Release stale reservations or reserve a smaller amount.' },
  RESERVATION_STREAM_CANCELLED: { rule: 'stream', label: 'reservation stream live and configured', unit: 'none', action: 'Use a live linked stream (or none)', detail: 'A reservation can never draw on a cancelled, missing, or unconfigured stream.' },
  RESERVATION_NOT_CONFIGURED: { rule: 'reservation', label: 'reservation contract configured', unit: 'none', action: 'Configure the reservation contract', detail: 'The paymaster owner must configure a reservation contract before mandatory-reservation policies can sponsor (fail-closed).' },
  RESERVATION_CALLER_NOT_AUTHORIZED: { rule: 'authorized', label: 'caller is an authorized reserver / the paymaster', unit: 'none', action: 'Grant the reserver role', detail: 'The owner must grant the reserver role (setReserver); settle() is paymaster-only.' },
  RESERVATION_REQUIRED: { rule: 'reservation', label: 'valid mandatory pre-reservation exists', unit: 'none', action: 'Pre-reserve the worst-case cost', detail: 'Reserve the worst-case cost against the exact userOpHash before submitting; the reservation must be live, correctly bound, and cover the worst case.' },
  RESERVATION_ERROR: { rule: 'reservation', label: 'reservation layer usable', unit: 'none', action: 'Resolve the reservation issue named in the reason', detail: 'See the raw reason: stream mismatch, live-reservation cap, or an unreadable reservation layer (fail-closed).' },
  PAYMASTER_DEPOSIT_TOO_LOW: { rule: 'sponsor-budget', label: 'paymaster EntryPoint deposit covers prefund (AA31)', unit: 'wei', action: 'Top up the paymaster deposit', detail: 'The paymaster owner must top up the EntryPoint deposit — the physical backstop behind the registry budget.' },
  PAYMASTER_VALIDATION_EXPIRED: { rule: 'policy-expiry', label: 'validation window current (AA32)', unit: 'seconds', action: 'Rebuild with a fresh validity window', detail: 'Rebuild the UserOp so validUntil/validAfter cover submission time (capped by policy/authorization expiries).' },
  SIGNATURE_ERROR: { rule: 'signature', label: 'account signature valid (AA34)', unit: 'none', action: 'Re-sign the UserOp', detail: 'Sign the exact UserOp hash with the account owner key.' },
  REPLAY_DETECTED: { rule: 'nonce', label: 'account nonce unused (AA25)', unit: 'count', action: 'Use the next nonce', detail: 'This UserOp was already executed or its nonce is stale. Build a fresh UserOp with the current nonce.' },
  ACCOUNT_FUNDING: { rule: 'account-funding', label: 'account prefund paid (AA21)', unit: 'wei', action: 'Fund the smart account', detail: 'The account itself must fund validation; the paymaster only covers execution gas.' },
  BUNDLER_ERROR: { rule: 'bundler', label: 'bundler accepted the UserOp', unit: 'none', action: 'Check for a receipt before retrying', detail: 'If submission may have been accepted, check for a UserOp receipt before re-submitting — never assume it failed.' },
  USEROP_RECEIPT_TIMEOUT: { rule: 'bundler', label: 'UserOp receipt observed', unit: 'none', outcome: 'inconclusive', action: 'Keep waiting / look up the hash', detail: 'No receipt arrived within the wait window. The outcome is UNKNOWN — the UserOp may still be included. Never assume it failed or re-submit blindly.' },
  USEROP_REVERTED: { rule: 'execution', label: 'inner call executed', unit: 'none', action: 'Fix the reverting call', detail: 'The UserOp was included but the call reverted; the sponsor was charged for gas up to the revert. Fix the call and submit a fresh UserOp.' },
  WALLET_PROVIDER_ERROR: { rule: 'wallet-provider', label: 'EIP-5792 wallet request', unit: 'none', outcome: 'inconclusive', action: 'Check the wallet', detail: 'The wallet provider rejected or malformed the EIP-5792 request (provider code in details: 4001 user-rejected, 5700 unsupported capability). No sponsorship verdict exists; nothing was proven sponsored or unsponsored. Do not fall back to an unsponsored send silently.' },
  WALLET_CALLS_TIMEOUT: { rule: 'wallet-status', label: 'wallet batch confirmation', unit: 'seconds', outcome: 'inconclusive', action: 'Keep polling the same batch id', detail: 'wallet_getCallsStatus stayed pending past the wait budget. That is not a failure verdict and not a success: keep polling the same id and never re-send the batch, which could double-execute.' },
  UNKNOWN_ERROR: { rule: 'unknown', label: 'decoded rejection reason', unit: 'none', outcome: 'inconclusive', action: 'Obtain the raw revert data', detail: 'The failure could not be decoded into a typed reason, so the real boundary is unknown. Capture the raw revert/bundler error and decode it before acting.' },
};

export interface ExplainGasPassRejectionInput {
  /** Typed SDK error, plain record, or any unknown failure value. */
  error: unknown;
  /** Remaining quota before the call (wei), when known independently. */
  quotaRemainingWei?: bigint | undefined;
  gasLimit?: bigint | undefined;
  maxFeePerGasWei?: bigint | undefined;
  window?: ExplainWindowInput | undefined;
  provenance?: ExplainProvenanceInput | undefined;
}

function detailsRecord(details: unknown): Record<string, unknown> | null {
  return details !== null && typeof details === 'object' && !Array.isArray(details)
    ? (details as Record<string, unknown>)
    : null;
}

/**
 * Explain a GasPass rejection. Known codes map to their boundary,
 * remediation, and — when the revert carried numeric arguments — exact
 * current/limit/shortfall. `UNKNOWN_ERROR` and receipt timeouts are
 * inconclusive, never dressed up as rejections with invented causes.
 */
export function explainGasPassRejection(input: ExplainGasPassRejectionInput): QuotaExplanation {
  const warnings: string[] = [];
  const rawError: unknown = safeGet(input, 'error');

  let code: string | null = null;
  let revertName: string | null = null;
  let reason: string | null = null;
  let details: unknown;
  let ambiguous = false;

  if (rawError instanceof GasPassError) {
    code = typeof safeGet(rawError, 'code') === 'string' ? (safeGet(rawError, 'code') as string) : null;
    revertName = typeof safeGet(rawError, 'revertName') === 'string' ? (safeGet(rawError, 'revertName') as string) : null;
    reason = typeof safeGet(rawError, 'message') === 'string' ? (safeGet(rawError, 'message') as string) : null;
    details = safeGet(rawError, 'details');
    ambiguous = safeGet(rawError, 'ambiguousSubmission') === true;
  } else if (
    rawError !== null &&
    typeof rawError === 'object' &&
    !(rawError instanceof Error) &&
    typeof safeGet(rawError, 'code') === 'string'
  ) {
    code = safeGet(rawError, 'code') as string;
    revertName = typeof safeGet(rawError, 'revertName') === 'string' ? (safeGet(rawError, 'revertName') as string) : null;
    reason = typeof safeGet(rawError, 'message') === 'string' ? (safeGet(rawError, 'message') as string) : null;
    details = safeGet(rawError, 'details');
  } else if (rawError !== undefined && rawError !== null) {
    let decoded: GasPassError;
    try {
      decoded = decodeSponsorshipError(rawError);
    } catch {
      decoded = new GasPassError(
        GasPassErrorCode.UNKNOWN_ERROR,
        'Unknown failure (undecodable error value)',
      );
    }
    code = decoded.code;
    revertName = decoded.revertName ?? null;
    reason = decoded.message;
    details = decoded.details;
    ambiguous = decoded.ambiguousSubmission;
  } else {
    warnings.push('No error value was supplied — outcome unknown.');
  }
  // Plain records are untrusted (deep hunt 2026-12-15): their
  // message/code/revertName were echoed verbatim into summary, raw
  // and formatted output, credentials included. Sanitize + bound;
  // identifiers keep only identifier shape.
  if (reason !== null) reason = sanitizeErrorText(reason);
  if (code !== null) code = sanitizeErrorText(code).slice(0, 80);
  if (revertName !== null) {
    revertName = /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(revertName) ? revertName : null;
  }

  const { provenance, nowSeconds } = buildProvenance(safeGet(input, 'provenance') as ExplainProvenanceInput | undefined, 'gaspass-rejection', warnings);
  const gasLimit = cleanBigint(safeGet(input, 'gasLimit'), 'gasLimit', warnings, true).value;
  const fee = cleanBigint(safeGet(input, 'maxFeePerGasWei'), 'maxFeePerGasWei', warnings).value;
  const quotaIn = cleanBigint(safeGet(input, 'quotaRemainingWei'), 'quotaRemainingWei', warnings).value;
  const reserve = reserveOf(gasLimit, fee, warnings);
  const reserveWei = reserve?.reserveWei ?? null;
  const unlimited = quotaIn === null ? null : quotaIn === UNLIMITED;
  const quotaBefore = unlimited ? null : quotaIn;

  const win = safeGet(input, 'window');
  const winNow = cleanBigint(safeGet(win, 'nowSeconds'), 'window.nowSeconds', warnings).value ?? nowSeconds;
  const windowSeconds = cleanBigint(safeGet(win, 'windowSeconds'), 'window.windowSeconds', warnings).value;
  const dailyResetsAt = cleanBigint(safeGet(win, 'dailyResetsAt'), 'window.dailyResetsAt', warnings).value;
  const windowResetsAt = cleanBigint(safeGet(win, 'windowResetsAt'), 'window.windowResetsAt', warnings).value;

  const raw: RawOutcome = {
    decisionCode: null,
    decisionCodeRaw: null,
    decisionName: null,
    errorCode: code,
    revertName,
    reason,
  };
  const quotaAfterWei =
    quotaBefore !== null && reserveWei !== null ? quotaBefore - reserveWei : null;
  const baseQuota: QuotaPosition = {
    remainingBeforeWei: quotaBefore,
    remainingAfterWei: quotaAfterWei,
    unlimited,
    shortfallWei: quotaAfterWei !== null && quotaAfterWei < 0n ? -quotaAfterWei : null,
  };

  const known =
    code !== null && Object.hasOwn(REJECTION_RULES, code)
      ? REJECTION_RULES[code as GasPassErrorCode]
      : null;
  if (known === null) {
    if (code !== null) warnings.push(`Error code ${code} is not a known GasPassErrorCode — semantics not guessed.`);
    return {
      outcome: 'inconclusive',
      headline: code === null ? 'No rejection supplied — outcome unknown' : `Unknown rejection code ${code} — outcome inconclusive`,
      summary:
        'The failure could not be mapped to a documented GasPass boundary, so no cause or remediation is claimed. The raw code/reason are preserved.',
      triggeredRule: null,
      bindingRule: null,
      boundaries: [
        boundary({
          rule: 'unknown',
          label: 'decoded rejection reason',
          status: 'unknown',
          message: reason ?? 'No reason supplied.',
          remediation: remediation('Obtain the raw revert data', 'Capture the raw revert/bundler error and decode it (decodeSponsorshipError) before acting.'),
        }),
      ],
      reserve,
      quota: baseQuota,
      remediation: remediation('Obtain the raw revert data', 'Capture the raw revert/bundler error and decode it (decodeSponsorshipError) before acting.'),
      raw,
      provenance,
      confidence: 'inconclusive',
      warnings,
    };
  }

  // Numeric current/limit from revert details, when present and sane.
  const rec = detailsRecord(details);
  let current: bigint | null = null;
  let limit: bigint | null = null;
  if (rec !== null && known.pairs) {
    for (const [curKey, limKey] of known.pairs) {
      if (curKey === limKey) {
        // Amount-only record (e.g. StreamDebitFailed amount): preserve
        // the current value; the limit stays unknown, never invented.
        const only = cleanBigint(safeGet(rec, curKey), `details.${curKey}`, warnings).value;
        if (only !== null && current === null) current = only;
        continue;
      }
      const cur = cleanBigint(safeGet(rec, curKey), `details.${curKey}`, warnings).value;
      const lim = cleanBigint(safeGet(rec, limKey), `details.${limKey}`, warnings).value;
      if (cur !== null && lim !== null) {
        current = cur;
        limit = lim;
        break;
      }
      if (cur !== null && current === null) current = cur;
      if (lim !== null && limit === null) limit = lim;
    }
  }
  const direction = known.direction ?? 'max';
  const remainingAfter =
    current !== null && limit !== null
      ? direction === 'max'
        ? limit - current
        : current - limit
      : null;
  const numericBreach =
    remainingAfter !== null ? remainingAfter < 0n : null;
  if (numericBreach === false) {
    warnings.push(
      'The numeric revert arguments do not by themselves show a breach of this boundary (another sub-check may have decided, or the arguments are stale) — the typed code remains authoritative for the outcome.',
    );
  }
  const shortfall = remainingAfter !== null && remainingAfter < 0n ? -remainingAfter : null;

  const window =
    known.windowKind === 'daily'
      ? dailyWindow(winNow, dailyResetsAt, warnings)
      : known.windowKind === 'window'
        ? epochWindow(winNow, windowSeconds, windowResetsAt, warnings)
        : null;

  const maxAffordableGas =
    known.unit === 'wei' && limit !== null && fee !== null && fee > 0n ? limit / fee : null;
  const maxAffordableFee =
    known.unit === 'wei' && limit !== null && gasLimit !== null && gasLimit > 0n
      ? limit / gasLimit
      : null;
  const fix = remediation(known.action, known.detail, {
    maxGasLimit: known.rule === 'gas-limit' ? limit : maxAffordableGas,
    maxFeePerGasWei: maxAffordableFee,
    // Only a quota-rule shortfall is additional quota (bug-hunt
    // 2026-12-16 10:30): a max-spend/daily/budget shortfall was
    // reported as quota to obtain, which fixes nothing.
    additionalQuotaWei: known.rule === 'quota' && known.unit === 'wei' ? shortfall : null,
    // A reset time that is not in the future is not a wait target.
    waitUntil:
      window !== null && window.secondsUntilReset !== null ? window.resetsAt : null,
  });

  const numericMessage =
    current !== null && limit !== null
      ? direction === 'max'
        ? `Current ${current.toString()} ${known.unit} against limit ${limit.toString()} ${known.unit}${shortfall !== null ? ` — over by ${shortfall.toString()} ${known.unit}` : ''}.`
        : `Declared ${current.toString()} ${known.unit} against floor ${limit.toString()} ${known.unit}${shortfall !== null ? ` — short by ${shortfall.toString()} ${known.unit}` : ''}.`
      : 'Exact current/limit were not carried by this rejection — shown as unknown, not zero.';

  const outcome: QuotaOutcome =
    ambiguous && code === GasPassErrorCode.BUNDLER_ERROR
      ? 'inconclusive'
      : (known.outcome ?? 'rejected');
  if (ambiguous && outcome === 'inconclusive') {
    warnings.push('Submission may already have been accepted by the bundler (ambiguousSubmission) — outcome unknown until a receipt is checked.');
  }

  const quota: QuotaPosition = {
    ...baseQuota,
    remainingBeforeWei: baseQuota.remainingBeforeWei ?? (known.rule === 'quota' ? limit : null),
    shortfallWei:
      (known.rule === 'quota' && known.unit === 'wei' ? shortfall : null) ??
      baseQuota.shortfallWei,
  };

  return {
    outcome,
    headline:
      outcome === 'inconclusive'
        ? `${code} — outcome unknown`
        : `Rejected — ${known.label} (${code})`,
    summary: `${reason ?? known.label} ${numericMessage}`,
    triggeredRule: known.rule,
    bindingRule: known.rule,
    boundaries: [
      boundary({
        rule: known.rule,
        label: known.label,
        status: outcome === 'inconclusive' ? 'unknown' : 'fail',
        current,
        limit,
        remainingAfter,
        unit: known.unit,
        message: numericMessage,
        window,
        remediation: fix,
      }),
    ],
    reserve,
    quota,
    remediation: fix,
    raw,
    provenance,
    confidence:
      outcome === 'inconclusive' ? 'inconclusive' : numericBreach ? 'cross-checked' : 'reported',
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Simulation unification
// ---------------------------------------------------------------------------

export interface ExplainSimulationOptions {
  window?: ExplainWindowInput | undefined;
}

const SIM_RULE_WINDOW: Partial<Record<SimulationCheck['id'], 'daily' | 'window'>> = {
  'daily-spend': 'daily',
  'daily-tx-count': 'daily',
  'window-tx-count': 'window',
};

/**
 * Unify a `simulatePolicy` result into the structured explanation
 * shape. The simulation verdict, checks, provenance/staleness, and
 * decision parity code are preserved; window/reset timing is attached
 * to daily/window boundaries when the caller supplies window context.
 * A malformed result yields an inconclusive explanation, never a throw.
 */
export function explainSimulation(
  result: SimulationResult,
  options?: ExplainSimulationOptions,
): QuotaExplanation {
  const warnings: string[] = [];
  const r = result as Partial<SimulationResult> | null;
  const verdict = safeGet(r, 'verdict');
  const rawChecks = safeGet(r, 'checks');
  if (
    r === null ||
    typeof r !== 'object' ||
    (verdict !== 'accept' && verdict !== 'reject' && verdict !== 'limited') ||
    !Array.isArray(rawChecks) ||
    rawChecks.length > 256
  ) {
    return {
      outcome: 'inconclusive',
      headline: 'Malformed simulation result — outcome unknown',
      summary: 'The supplied value is not a SimulationResult (missing/invalid verdict or checks), so no outcome is claimed.',
      triggeredRule: null,
      bindingRule: null,
      boundaries: [],
      reserve: null,
      quota: { ...EMPTY_QUOTA },
      remediation: remediation('Re-run the simulation', 'Call simulatePolicy with a well-formed snapshot and explain its result.'),
      raw: { decisionCode: null, decisionCodeRaw: null, decisionName: null, errorCode: null, revertName: null, reason: null },
      provenance: { source: 'simulation', capturedAt: null, blockNumber: null, ageSeconds: null, stale: null, note: 'Provenance unavailable — malformed result.' },
      confidence: 'inconclusive',
      warnings: ['Malformed simulation result supplied to explainSimulation.'],
    };
  }

  const prov = safeGet(r, 'provenance');
  const capturedAt = cleanBigint(safeGet(prov, 'capturedAt'), 'provenance.capturedAt', warnings).value;
  const ageSeconds = cleanBigint(safeGet(prov, 'ageSeconds'), 'provenance.ageSeconds', warnings).value;
  const staleRaw = safeGet(prov, 'stale');
  const stale = typeof staleRaw === 'boolean' ? staleRaw : null;
  if (stale === null) warnings.push('Simulation provenance staleness missing — freshness unknown, not assumed fresh.');
  const provSource = safeGet(prov, 'source');
  const provenance: ExplanationProvenance = {
    // Sanitized/bounded like buildProvenance (log-forging guard).
    source: typeof provSource === 'string' && safeText(provSource).length > 0 ? safeText(provSource) : 'simulation',
    capturedAt,
    blockNumber: cleanBigint(safeGet(prov, 'blockNumber'), 'provenance.blockNumber', warnings).value,
    ageSeconds,
    stale,
    note: stale ? 'Stale snapshot — verdict already downgraded by simulatePolicy; re-read state before acting.' : null,
  };
  const rawWarnings = safeGet(r, 'warnings');
  if (Array.isArray(rawWarnings)) {
    for (const w of rawWarnings.slice(0, 64)) {
      if (typeof w === 'string') warnings.push(safeText(w, 1024));
    }
  }

  const optWin = safeGet(options, 'window');
  const evalNow =
    cleanBigint(safeGet(optWin, 'nowSeconds'), 'window.nowSeconds', warnings).value ??
    (capturedAt !== null && ageSeconds !== null ? capturedAt + ageSeconds : null);
  const windowSeconds = cleanBigint(safeGet(optWin, 'windowSeconds'), 'window.windowSeconds', warnings).value;
  const dailyResetsAt = cleanBigint(safeGet(optWin, 'dailyResetsAt'), 'window.dailyResetsAt', warnings).value;
  const windowResetsAt = cleanBigint(safeGet(optWin, 'windowResetsAt'), 'window.windowResetsAt', warnings).value;

  const boundaries: BoundaryExplanation[] = [];
  let malformedChecks = 0;
  let quotaLimitExplicitNull = false;
  for (const check of rawChecks as unknown[]) {
    const c = check as Partial<SimulationCheck> | null;
    const checkId = safeGet(c, 'id');
    const checkStatus = safeGet(c, 'status');
    if (
      c === null ||
      typeof c !== 'object' ||
      typeof checkId !== 'string' ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(checkId) ||
      (checkStatus !== 'pass' && checkStatus !== 'fail' && checkStatus !== 'unknown')
    ) {
      warnings.push('A malformed simulation check was skipped — its boundary is unknown, not passed.');
      malformedChecks += 1;
      continue;
    }
    if (checkId === 'quota' && safeGet(c, 'limit') === null) quotaLimitExplicitNull = true;
    const windowKind = SIM_RULE_WINDOW[checkId as SimulationCheck['id']];
    const window =
      windowKind === 'daily'
        ? dailyWindow(evalNow, dailyResetsAt, warnings)
        : windowKind === 'window'
          ? epochWindow(evalNow, windowSeconds, windowResetsAt, warnings)
          : null;
    boundaries.push(
      boundary({
        rule: checkId,
        label: typeof safeGet(c, 'boundary') === 'string' ? safeText(safeGet(c, 'boundary'), 256) : checkId,
        status: checkStatus as SimulationCheck['status'],
        current: cleanBigint(safeGet(c, 'current'), `check.${checkId}.current`, warnings).value,
        limit: cleanBigint(safeGet(c, 'limit'), `check.${checkId}.limit`, warnings).value,
        remainingAfter: (() => {
          // remaining may legitimately be negative (shortfall) — keep sign.
          const v: unknown = safeGet(c, 'remaining');
          if (v === null || v === undefined) return null;
          if (typeof v !== 'bigint') {
            warnings.push(`check.${checkId}.remaining was a ${typeof v}, not a bigint — treated as unknown.`);
            return null;
          }
          // Bound magnitude: remaining is a difference of uint256s.
          return v >= -MAX_UINT256 && v <= MAX_UINT256 ? v : null;
        })(),
        unit: (['gas', 'wei', 'count'].includes(safeGet(c, 'unit') as string) ? safeGet(c, 'unit') : 'none') as BoundaryExplanation['unit'],
        message: typeof safeGet(c, 'message') === 'string' ? safeText(safeGet(c, 'message'), 1024) : '',
        window,
        remediation:
          typeof safeGet(c, 'remediation') === 'string' && (safeGet(c, 'remediation') as string).length > 0
            ? remediation(
                checkStatus === 'unknown' ? 'Supply the missing snapshot field' : 'Fix this boundary',
                safeText(safeGet(c, 'remediation'), 1024),
                {
                  waitUntil:
                    window !== null && window.secondsUntilReset !== null
                      ? window.resetsAt
                      : null,
                },
              )
            : null,
      }),
    );
  }

  const gasLimit = cleanBigint(safeGet(r, 'gasLimit'), 'gasLimit', warnings, true).value;
  const fee = cleanBigint(safeGet(r, 'maxFeePerGas'), 'maxFeePerGas', warnings).value;
  const reserve = reserveOf(gasLimit, fee, warnings);
  const reportedReserve = cleanBigint(safeGet(r, 'reserveWei'), 'reserveWei', warnings).value;
  if (reserve !== null && reportedReserve !== null && reserve.reserveWei !== reportedReserve) {
    warnings.push(
      `Simulation reserveWei (${reportedReserve.toString()}) does not equal gasLimit x maxFeePerGas (${reserve.reserveWei?.toString() ?? 'unknown'}) — result may be hand-built; arithmetic shown is recomputed.`,
    );
  }

  const quotaCheck = boundaries.find((b) => b.rule === 'quota');
  const quotaAfterRaw: unknown = safeGet(r, 'quotaRemainingAfterWei');
  const quotaAfter = typeof quotaAfterRaw === 'bigint' && quotaAfterRaw >= -MAX_UINT256 && quotaAfterRaw <= MAX_UINT256 ? quotaAfterRaw : null;
  // Unlimited is claimed only for the explicit shape simulatePolicy
  // emits (passing quota check with limit === null). A missing or
  // malformed limit cleans to null too, but that is unknown — it
  // must never be upgraded to "unlimited".
  const unlimited =
    quotaCheck === undefined || quotaCheck.status === 'unknown'
      ? null
      : quotaLimitExplicitNull && quotaCheck.status === 'pass'
        ? true
        : quotaCheck.limit !== null
          ? false
          : null;
  const quota: QuotaPosition = {
    remainingBeforeWei: quotaCheck?.limit ?? null,
    remainingAfterWei: quotaAfter,
    unlimited,
    shortfallWei: quotaAfter !== null && quotaAfter < 0n ? -quotaAfter : null,
  };

  const firstFail = boundaries.find((b) => b.status === 'fail');
  const firstUnknown = boundaries.find((b) => b.status === 'unknown');
  const triggered = firstFail ?? firstUnknown ?? null;
  // simulatePolicy derives its verdict from these checks (accept =
  // no fail/unknown, fresh, non-zero fee; reject = a failing check;
  // limited = no fail but unknown/stale/zero-fee). A hand-built or
  // corrupted result whose verdict contradicts its own checks is
  // inconclusive — the module does not pick a winner.
  let contradiction: string | null = null;
  if (
    verdict === 'accept' &&
    (firstFail !== undefined ||
      firstUnknown !== undefined ||
      malformedChecks > 0 ||
      boundaries.length === 0 ||
      stale !== false ||
      fee === null ||
      fee === 0n)
  ) {
    contradiction =
      'Simulation verdict is accept, but its checks/provenance do not support an accept (failing, unknown, malformed, missing, stale-or-unknown-freshness, or missing/zero fee) — outcome inconclusive.';
  } else if (verdict === 'reject' && firstFail === undefined) {
    contradiction =
      'Simulation verdict is reject, but no check fails — outcome inconclusive.';
  } else if (verdict === 'limited' && firstFail !== undefined) {
    contradiction =
      'Simulation verdict is limited, but a check fails (that is a reject in simulatePolicy) — outcome inconclusive.';
  }
  if (contradiction !== null) warnings.push(contradiction);
  const outcome: QuotaOutcome =
    contradiction !== null
      ? 'inconclusive'
      : verdict === 'accept'
        ? 'accepted'
        : verdict === 'reject'
          ? 'rejected'
          : 'limited';
  const rawSummary = safeGet(safeGet(r, 'explanation'), 'summary');
  const summary =
    typeof rawSummary === 'string'
      ? safeText(rawSummary, 1024)
      : `Simulation verdict: ${verdict}. No transaction was sent.`;

  return {
    outcome,
    headline:
      outcome === 'accepted'
        ? 'Simulation: would be accepted — no transaction sent'
        : outcome === 'rejected'
          ? `Simulation: would be rejected at "${triggered?.label ?? 'unknown boundary'}" — no transaction sent`
          : outcome === 'inconclusive'
            ? 'Simulation verdict contradicts its checks — outcome unknown, no transaction sent'
            : 'Simulation: limited — not a proven accept, no transaction sent',
    summary,
    triggeredRule: triggered?.rule ?? null,
    bindingRule: triggered?.rule ?? quotaCheck?.rule ?? boundaries[0]?.rule ?? null,
    boundaries,
    reserve,
    quota,
    remediation: triggered?.remediation ?? null,
    raw: {
      decisionCode: typeof safeGet(r, 'decisionCode') === 'number' ? (safeGet(r, 'decisionCode') as number) : null,
      decisionCodeRaw:
        typeof safeGet(r, 'decisionCode') === 'number' ? String(safeGet(r, 'decisionCode')) : null,
      decisionName:
        typeof safeGet(r, 'decisionName') === 'string' &&
        ['Approved', 'GasLimitTooHigh', 'InsufficientBudget'].includes(safeGet(r, 'decisionName') as string)
          ? (safeGet(r, 'decisionName') as string)
          : null,
      errorCode: null,
      revertName: null,
      reason: null,
    },
    provenance,
    confidence: contradiction !== null ? 'inconclusive' : 'derived',
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Plain-text rendering (CLI / evaluator logs)
// ---------------------------------------------------------------------------

function fmtValue(value: bigint | null, unit: string): string {
  return value === null ? 'unknown' : `${value.toString()}${unit === 'none' ? '' : ` ${unit}`}`;
}

/**
 * Render an explanation as plain text with exact integer values.
 * Unknowns render as "unknown" — never as 0.
 */
export function formatQuotaExplanation(explanation: QuotaExplanation): string {
  // Tamper guard (bug-hunt integration 2026-12-16), same discipline
  // as the other format* renderers: the explain* builders never
  // throw, but rendering a foreign/tampered explanation object as
  // fact (invented outcome/confidence, missing quota/raw/provenance)
  // is refused instead of printed or crashing with a TypeError.
  if (
    explanation === null || typeof explanation !== 'object' ||
    !['accepted', 'rejected', 'limited', 'inconclusive'].includes(explanation.outcome) ||
    !['cross-checked', 'derived', 'reported', 'inconclusive'].includes(explanation.confidence) ||
    typeof explanation.headline !== 'string' ||
    typeof explanation.summary !== 'string' ||
    !Array.isArray(explanation.boundaries) ||
    !Array.isArray(explanation.warnings) ||
    explanation.quota === null || typeof explanation.quota !== 'object' ||
    explanation.raw === null || typeof explanation.raw !== 'object' ||
    explanation.provenance === null || typeof explanation.provenance !== 'object'
  ) {
    throw new ValidationError('formatQuotaExplanation expects a well-formed explanation; refusing to render it.');
  }
  // Deep tamper guard (A-Z S1): the shallow guard above let a
  // hand-built object render an 'accepted' outcome beside a failing
  // boundary, negative shortfalls, non-bigint amounts (rendered via
  // toString), and newline-bearing labels/messages that forge extra
  // log lines. Validate every rendered field and the outcome /
  // confidence / boundary consistency the builders guarantee.
  const e = explanation;
  const bad = (): never => {
    throw new ValidationError('formatQuotaExplanation expects a well-formed explanation; refusing to render it.');
  };
  // Length/magnitude bounds (bug-hunt round 2): unbounded text,
  // boundary/warning counts and bigint magnitudes amplified the
  // rendered log output.
  const cleanText = (v: unknown): boolean =>
    typeof v === 'string' && v.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(v);
  const optBigint = (v: unknown, nonNegative = false): boolean =>
    v === null ||
    (typeof v === 'bigint' && v <= MAX_UINT256 && v >= -MAX_UINT256 &&
      (!nonNegative || v >= 0n));
  const optText = (v: unknown): boolean => v === null || cleanText(v);
  if (
    !cleanText(e.headline) || !cleanText(e.summary) ||
    !optText(e.triggeredRule) || !optText(e.bindingRule) ||
    e.boundaries.length > 256 || e.warnings.length > 256 ||
    !e.warnings.every(cleanText) ||
    // Outcome/boundary consistency: rejected needs a failing
    // boundary; accepted needs every boundary passing; triggered
    // rule must name a boundary that exists.
    // Code-only reported outcomes carry unknown-status boundaries
    // (no arithmetic context), so rejected requires a failing
    // boundary OR a named triggered rule, and accepted requires
    // only the absence of a failing boundary (checked below).
    (e.outcome === 'rejected' && e.triggeredRule === null &&
      !e.boundaries.some((b) => b?.status === 'fail')) ||
    (e.triggeredRule !== null &&
      !e.boundaries.some((b) => b !== null && typeof b === 'object' && b.rule === e.triggeredRule)) ||
    (e.outcome === 'inconclusive') !== (e.confidence === 'inconclusive') ||
    (e.outcome !== 'inconclusive' && e.boundaries.length === 0)
  ) bad();
  const checkRemediation = (r: unknown): boolean => {
    if (r === null) return true;
    if (typeof r !== 'object') return false;
    const rem = r as Record<string, unknown>;
    return (
      cleanText(rem.action) && cleanText(rem.detail) &&
      optBigint(rem.maxGasLimit, true) && optBigint(rem.maxFeePerGasWei, true) &&
      optBigint(rem.additionalQuotaWei, true) && optBigint(rem.waitUntil, true)
    );
  };
  for (const b of e.boundaries) {
    if (
      b === null || typeof b !== 'object' ||
      !cleanText(b.rule) || !cleanText(b.label) || !cleanText(b.message) ||
      !['pass', 'fail', 'unknown'].includes(b.status) ||
      !['gas', 'wei', 'count', 'seconds', 'none'].includes(b.unit) ||
      !optBigint(b.current, true) || !optBigint(b.limit, true) ||
      !optBigint(b.remainingAfter) ||
      !optBigint(b.shortfall, true) || !optBigint(b.excess, true) ||
      !checkRemediation(b.remediation) ||
      !(
        b.window === null ||
        (typeof b.window === 'object' &&
          ['daily', 'window', 'expiry'].includes(b.window.kind) &&
          optBigint(b.window.resetsAt, true) &&
          optBigint(b.window.secondsUntilReset, true) &&
          cleanText(b.window.basis))
      )
    ) bad();
  }
  if (
    (e.outcome === 'accepted' || e.outcome === 'limited') &&
    e.boundaries.some((b) => b.status === 'fail')
  ) bad();
  if (
    !optBigint(e.quota.remainingBeforeWei, true) ||
    !optBigint(e.quota.remainingAfterWei) ||
    !optBigint(e.quota.shortfallWei, true) ||
    !(e.quota.unlimited === null || typeof e.quota.unlimited === 'boolean') ||
    !(
      e.reserve === null ||
      (typeof e.reserve === 'object' &&
        optBigint(e.reserve.gasLimit, true) &&
        optBigint(e.reserve.maxFeePerGasWei, true) &&
        optBigint(e.reserve.reserveWei, true) &&
        cleanText(e.reserve.formula))
    ) ||
    !checkRemediation(e.remediation) ||
    !(e.raw.decisionCode === null ||
      (typeof e.raw.decisionCode === 'number' && Number.isInteger(e.raw.decisionCode))) ||
    !optText(e.raw.decisionCodeRaw) || !optText(e.raw.decisionName) ||
    !optText(e.raw.errorCode) || !optText(e.raw.revertName) || !optText(e.raw.reason) ||
    !cleanText(e.provenance.source) ||
    !optBigint(e.provenance.capturedAt, true) ||
    !optBigint(e.provenance.blockNumber, true) ||
    !optBigint(e.provenance.ageSeconds, true) ||
    !(e.provenance.stale === null || typeof e.provenance.stale === 'boolean') ||
    !optText(e.provenance.note)
  ) bad();
  const lines: string[] = [
    `${e.headline}`,
    `Outcome: ${e.outcome} (confidence: ${e.confidence})`,
    e.summary,
  ];
  if (e.reserve !== null) {
    lines.push(
      `Reserve: ${fmtValue(e.reserve.reserveWei, 'wei')} = gasLimit ${fmtValue(e.reserve.gasLimit, 'gas')} x maxFeePerGas ${fmtValue(e.reserve.maxFeePerGasWei, 'wei/gas')}`,
    );
  }
  lines.push(
    `Quota: before ${e.quota.unlimited ? 'unlimited' : fmtValue(e.quota.remainingBeforeWei, 'wei')}, after ${fmtValue(e.quota.remainingAfterWei, 'wei')}${e.quota.shortfallWei !== null ? `, shortfall ${e.quota.shortfallWei.toString()} wei` : ''}`,
  );
  for (const b of e.boundaries) {
    lines.push(
      `- [${b.status.toUpperCase()}] ${b.label}: current ${fmtValue(b.current, b.unit)}, limit ${fmtValue(b.limit, b.unit)}, remaining ${fmtValue(b.remainingAfter, b.unit)}${b.shortfall !== null ? `, shortfall ${b.shortfall.toString()} ${b.unit}` : ''} — ${b.message}`,
    );
    if (b.window !== null) {
      lines.push(
        `  Window (${b.window.kind}): resets at ${fmtValue(b.window.resetsAt, 'unix')}${b.window.secondsUntilReset !== null ? ` (in ${b.window.secondsUntilReset.toString()}s)` : ''}. ${b.window.basis}`,
      );
    }
    if (b.remediation !== null) lines.push(`  Fix: ${b.remediation.detail}`);
  }
  if (e.remediation !== null) lines.push(`Next action: ${e.remediation.action} — ${e.remediation.detail}`);
  const rawParts = [
    e.raw.decisionCodeRaw !== null ? `decision=${e.raw.decisionCodeRaw}${e.raw.decisionName ? ` (${e.raw.decisionName})` : ''}` : null,
    e.raw.errorCode !== null ? `errorCode=${e.raw.errorCode}` : null,
    e.raw.revertName !== null ? `revert=${e.raw.revertName}` : null,
  ].filter(Boolean);
  if (rawParts.length > 0) lines.push(`Raw: ${rawParts.join(', ')}`);
  lines.push(
    `Provenance: source=${e.provenance.source}, capturedAt=${fmtValue(e.provenance.capturedAt, 'unix')}, block=${fmtValue(e.provenance.blockNumber, '')}, age=${fmtValue(e.provenance.ageSeconds, 's')}, stale=${e.provenance.stale === null ? 'unknown' : String(e.provenance.stale)}`,
  );
  for (const w of e.warnings) lines.push(`Warning: ${w}`);
  return lines.join('\n');
}
