/**
 * quotaExplainability.ts — dashboard mirror of the SDK quota
 * explainability layer (sdk/src/explain.ts, sdk/EXPLAINABILITY.md;
 * Phase 8.5.89 Session 4, S1).
 *
 * The dashboard does not depend on the SDK package, so — like
 * policySimulation.ts mirrors simulatePolicy — the explanation logic
 * for the surfaces this app renders is mirrored here:
 * - {@link explainSimulationResult}: unify a PolicySimulator dry-run
 *   into outcome / triggered boundary / current vs limit / remaining
 *   quota / reserve / window-reset / remediation / provenance.
 * - {@link explainRejectionCode}: structured explanation for a typed
 *   rejection code (Transaction Explorer, Security Center), using
 *   src/rejections.ts as the title/description source of truth.
 *
 * Honesty rules match the SDK: unknown values are null (rendered as
 * "unknown", never as a fabricated 0 — a genuine zero stays zero),
 * unknown codes are inconclusive with no invented semantics, stale
 * provenance stays labelled stale, and raw codes are preserved.
 * Parity with the SDK is pinned by the Session 2 ChallengeSponsor
 * cases in policySimulation.test.ts.
 */
import type { SimulationResult } from './policySimulation.ts';
import { REJECTION_REASONS } from './rejections.ts';

export type QuotaOutcome = 'accepted' | 'rejected' | 'limited' | 'inconclusive';
export type ExplanationConfidence = 'cross-checked' | 'derived' | 'reported' | 'inconclusive';
export type BoundaryStatus = 'pass' | 'fail' | 'unknown';

export interface ExplanationWindow {
  kind: 'daily' | 'window' | 'expiry';
  resetsAt: bigint | null;
  secondsUntilReset: bigint | null;
  basis: string;
}

export interface ExplanationRemediation {
  action: string;
  detail: string;
  maxGasLimit: bigint | null;
  maxFeePerGasWei: bigint | null;
  additionalQuotaWei: bigint | null;
  waitUntil: bigint | null;
}

export interface BoundaryExplanation {
  rule: string;
  label: string;
  status: BoundaryStatus;
  current: bigint | null;
  limit: bigint | null;
  remainingAfter: bigint | null;
  shortfall: bigint | null;
  excess: bigint | null;
  unit: 'gas' | 'wei' | 'count' | 'seconds' | 'none';
  message: string;
  window: ExplanationWindow | null;
  remediation: ExplanationRemediation | null;
}

export interface QuotaExplanation {
  outcome: QuotaOutcome;
  headline: string;
  summary: string;
  triggeredRule: string | null;
  bindingRule: string | null;
  boundaries: BoundaryExplanation[];
  reserve: {
    gasLimit: bigint | null;
    maxFeePerGasWei: bigint | null;
    reserveWei: bigint | null;
    formula: string;
  } | null;
  quota: {
    remainingBeforeWei: bigint | null;
    remainingAfterWei: bigint | null;
    unlimited: boolean | null;
    shortfallWei: bigint | null;
  };
  remediation: ExplanationRemediation | null;
  raw: {
    decisionCode: number | null;
    decisionName: string | null;
    errorCode: string | null;
    reason: string | null;
  };
  provenance: {
    source: string;
    capturedAt: bigint | null;
    blockNumber: bigint | null;
    ageSeconds: bigint | null;
    stale: boolean | null;
    note: string | null;
  };
  confidence: ExplanationConfidence;
  warnings: string[];
}

export interface ExplainWindowInput {
  nowSeconds?: bigint | undefined;
  windowSeconds?: bigint | undefined;
  dailyResetsAt?: bigint | undefined;
  windowResetsAt?: bigint | undefined;
}

const DAY_SECONDS = 86_400n;

function clean(value: unknown, name: string, warnings: string[]): bigint | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'bigint' || value < 0n) {
    warnings.push(`${name} was malformed — treated as unknown, not as zero.`);
    return null;
  }
  return value;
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

function finishWindow(
  kind: ExplanationWindow['kind'],
  resetsAt: bigint | null,
  now: bigint | null,
  basis: string,
  warnings: string[],
): ExplanationWindow {
  if (resetsAt === null || now === null) return { kind, resetsAt, secondsUntilReset: null, basis };
  if (resetsAt <= now) {
    warnings.push(`Supplied ${kind} reset time is not in the future — time-until-reset unknown.`);
    return { kind, resetsAt, secondsUntilReset: null, basis };
  }
  return { kind, resetsAt, secondsUntilReset: resetsAt - now, basis };
}

function dailyWindow(now: bigint | null, explicit: bigint | null, warnings: string[]): ExplanationWindow {
  const basis =
    'Daily buckets are indexed by UTC day (timestamp / 86400); the registry stored day epoch advances via the permissionless rollover, so this is the earliest the daily allowance can reset, not a guarantee it has.';
  return finishWindow(
    'daily',
    explicit ?? (now === null ? null : (now / DAY_SECONDS + 1n) * DAY_SECONDS),
    now,
    basis,
    warnings,
  );
}

function epochWindow(
  now: bigint | null,
  windowSeconds: bigint | null,
  explicit: bigint | null,
  warnings: string[],
): ExplanationWindow {
  if (explicit === null && (now === null || windowSeconds === null || windowSeconds === 0n)) {
    return {
      kind: 'window',
      resetsAt: null,
      secondsUntilReset: null,
      basis: 'Window length / evaluation time not supplied — reset time unknown, not guessed.',
    };
  }
  const basis =
    'Window buckets are indexed by timestamp / windowSeconds; the stored window epoch advances via the permissionless rolloverWindow, so this is the earliest the window allowance can reset.';
  const resetsAt =
    explicit ?? (now! / windowSeconds! + 1n) * windowSeconds!;
  return finishWindow('window', resetsAt, now, basis, warnings);
}

const SIM_RULE_WINDOW: Record<string, 'daily' | 'window'> = {
  'daily-spend': 'daily',
  'daily-tx-count': 'daily',
  'window-tx-count': 'window',
};

/**
 * Unify a PolicySimulator result into the structured explanation.
 * Verdict, checks, decision parity code, and provenance/staleness are
 * preserved; malformed results yield inconclusive, never a throw.
 */
export function explainSimulationResult(
  result: SimulationResult,
  options?: { window?: ExplainWindowInput | undefined },
): QuotaExplanation {
  const warnings: string[] = [];
  const r = result as Partial<SimulationResult> | null;
  if (
    r === null ||
    typeof r !== 'object' ||
    (r.verdict !== 'accept' && r.verdict !== 'reject' && r.verdict !== 'limited') ||
    !Array.isArray(r.checks)
  ) {
    return {
      outcome: 'inconclusive',
      headline: 'Malformed simulation result — outcome unknown',
      summary: 'The supplied value is not a simulation result, so no outcome is claimed.',
      triggeredRule: null,
      bindingRule: null,
      boundaries: [],
      reserve: null,
      quota: { remainingBeforeWei: null, remainingAfterWei: null, unlimited: null, shortfallWei: null },
      remediation: remediation('Re-run the simulation', 'Simulate with a well-formed snapshot and explain its result.'),
      raw: { decisionCode: null, decisionName: null, errorCode: null, reason: null },
      provenance: { source: 'simulation', capturedAt: null, blockNumber: null, ageSeconds: null, stale: null, note: 'Provenance unavailable — malformed result.' },
      confidence: 'inconclusive',
      warnings: ['Malformed simulation result supplied to explainSimulationResult.'],
    };
  }

  const prov = r.provenance;
  const capturedAt = clean(prov?.capturedAt, 'provenance.capturedAt', warnings);
  const ageSeconds = clean(prov?.ageSeconds, 'provenance.ageSeconds', warnings);
  const stale = typeof prov?.stale === 'boolean' ? prov.stale : null;
  if (stale === null) warnings.push('Simulation provenance staleness missing — freshness unknown.');
  if (Array.isArray(r.warnings)) {
    for (const w of r.warnings) if (typeof w === 'string') warnings.push(w);
  }

  const evalNow =
    clean(options?.window?.nowSeconds, 'window.nowSeconds', warnings) ??
    (capturedAt !== null && ageSeconds !== null ? capturedAt + ageSeconds : null);
  const windowSeconds = clean(options?.window?.windowSeconds, 'window.windowSeconds', warnings);
  const dailyResetsAt = clean(options?.window?.dailyResetsAt, 'window.dailyResetsAt', warnings);
  const windowResetsAt = clean(options?.window?.windowResetsAt, 'window.windowResetsAt', warnings);

  const boundaries: BoundaryExplanation[] = [];
  for (const check of r.checks) {
    const c = check as Partial<SimulationResult['checks'][number]> | null;
    if (
      c === null ||
      typeof c !== 'object' ||
      typeof c.id !== 'string' ||
      (c.status !== 'pass' && c.status !== 'fail' && c.status !== 'unknown')
    ) {
      warnings.push('A malformed simulation check was skipped — its boundary is unknown, not passed.');
      continue;
    }
    const windowKind = SIM_RULE_WINDOW[c.id];
    const window =
      windowKind === 'daily'
        ? dailyWindow(evalNow, dailyResetsAt, warnings)
        : windowKind === 'window'
          ? epochWindow(evalNow, windowSeconds, windowResetsAt, warnings)
          : null;
    const remainingAfter = typeof c.remaining === 'bigint' ? c.remaining : null;
    const over = remainingAfter !== null && remainingAfter < 0n ? -remainingAfter : null;
    boundaries.push({
      rule: c.id,
      label: typeof c.boundary === 'string' ? c.boundary : c.id,
      status: c.status,
      current: clean(c.current ?? undefined, `check.${c.id}.current`, warnings),
      limit: clean(c.limit ?? undefined, `check.${c.id}.limit`, warnings),
      remainingAfter,
      shortfall: over,
      excess: over,
      unit: c.unit === 'gas' || c.unit === 'wei' || c.unit === 'count' ? c.unit : 'none',
      message: typeof c.message === 'string' ? c.message : '',
      window,
      remediation:
        typeof c.remediation === 'string' && c.remediation.length > 0
          ? remediation(
              c.status === 'unknown' ? 'Supply the missing snapshot field' : 'Fix this boundary',
              c.remediation,
              { waitUntil: window?.resetsAt ?? null },
            )
          : null,
    });
  }

  const gasLimit = clean(r.gasLimit, 'gasLimit', warnings);
  const fee = clean(r.maxFeePerGas, 'maxFeePerGas', warnings);
  const reserveWei = gasLimit !== null && fee !== null ? gasLimit * fee : null;
  const quotaCheck = boundaries.find((b) => b.rule === 'quota');
  const quotaAfter = typeof r.quotaRemainingAfterWei === 'bigint' ? r.quotaRemainingAfterWei : null;
  const unlimited =
    quotaCheck === undefined || quotaCheck.status === 'unknown'
      ? null
      : quotaCheck.limit === null && quotaCheck.status === 'pass'
        ? true
        : false;
  const firstFail = boundaries.find((b) => b.status === 'fail');
  const firstUnknown = boundaries.find((b) => b.status === 'unknown');
  const triggered = firstFail ?? firstUnknown ?? null;
  const outcome: QuotaOutcome =
    r.verdict === 'accept' ? 'accepted' : r.verdict === 'reject' ? 'rejected' : 'limited';

  return {
    outcome,
    headline:
      outcome === 'accepted'
        ? 'Simulation: would be accepted — no transaction sent'
        : outcome === 'rejected'
          ? `Simulation: would be rejected at "${triggered?.label ?? 'unknown boundary'}" — no transaction sent`
          : 'Simulation: limited — not a proven accept, no transaction sent',
    summary:
      typeof r.explanation?.summary === 'string'
        ? r.explanation.summary
        : `Simulation verdict: ${r.verdict}. No transaction was sent.`,
    triggeredRule: triggered?.rule ?? null,
    bindingRule: triggered?.rule ?? quotaCheck?.rule ?? boundaries[0]?.rule ?? null,
    boundaries,
    reserve:
      gasLimit === null && fee === null
        ? null
        : {
            gasLimit,
            maxFeePerGasWei: fee,
            reserveWei,
            formula: 'reserve = gasLimit x maxFeePerGas (deducted upfront on approval, kept even if the target reverts)',
          },
    quota: {
      remainingBeforeWei: quotaCheck?.limit ?? null,
      remainingAfterWei: quotaAfter,
      unlimited,
      shortfallWei: quotaAfter !== null && quotaAfter < 0n ? -quotaAfter : null,
    },
    remediation: triggered?.remediation ?? null,
    raw: {
      decisionCode: typeof r.decisionCode === 'number' ? r.decisionCode : null,
      decisionName: typeof r.decisionName === 'string' ? r.decisionName : null,
      errorCode: null,
      reason: null,
    },
    provenance: {
      source: typeof prov?.source === 'string' ? prov.source : 'simulation',
      capturedAt,
      blockNumber: clean(prov?.blockNumber ?? undefined, 'provenance.blockNumber', warnings),
      ageSeconds,
      stale,
      note: stale ? 'Stale snapshot — re-read state before acting.' : null,
    },
    confidence: 'derived',
    warnings,
  };
}

/**
 * Remediation per dashboard rejection code. Keys are exactly the codes
 * in src/rejections.ts (35 reasons + UNKNOWN_ERROR fallback); a code
 * outside that reference is inconclusive, never given invented text.
 */
const REJECTION_REMEDIATION: Record<string, { rule: string; action: string; detail: string; windowKind?: 'daily' | 'window'; outcome?: QuotaOutcome }> = {
  POLICY_INACTIVE: { rule: 'policy-status', action: 'Activate / allowlist the policy', detail: 'Only an ACTIVE, unexpired, paymaster-allowlisted policy sponsors. A REVOKED policy can never be re-activated.' },
  POLICY_NOT_FOUND: { rule: 'policy-status', action: 'Use an existing policy', detail: 'Check the policyId named in paymasterData.' },
  POLICY_EXPIRED: { rule: 'policy-expiry', action: 'Create a policy with a later expiry', detail: 'Valid through the expiry second, dead from expiry + 1.' },
  PAYMASTER_PAUSED: { rule: 'paused', action: 'Wait for the paymaster to unpause', detail: 'All sponsorship is halted while paused.' },
  CIRCUIT_BREAKER_TRIPPED: { rule: 'paused', action: 'Wait for the circuit breaker to clear', detail: 'Fail-closed: nothing is sponsored until it clears.' },
  TARGET_NOT_ALLOWED: { rule: 'target-allowlist', action: 'Use an allowlisted target', detail: 'Or ask the sponsor to allowlist this one; protected contracts never can be.' },
  SELECTOR_NOT_ALLOWED: { rule: 'selector-allowlist', action: 'Use an allowlisted function', detail: 'Target AND selector must both be allowlisted.' },
  INVALID_EXECUTION_SHAPE: { rule: 'execution-shape', action: 'Fix the callData shape', detail: 'SimpleAccount-style execute/executeBatch, non-empty inner calldata, matching batch lengths.' },
  INVALID_PAYMASTER_DATA: { rule: 'paymaster-data', action: 'Rebuild paymasterAndData', detail: 'Rebuild the 116-byte blob for this paymaster and policy.' },
  GAS_BOUND_EXCEEDED: { rule: 'gas-limit', action: 'Lower the declared gas limits', detail: 'Quota is reserved by gas_limit × maxFeePerGas (settlement charges gasUsed × fee), so declared limits are a spending cap.' },
  PM_VERIFICATION_GAS_TOO_LOW: { rule: 'pm-verification-gas-floor', action: 'Raise paymaster verification gas to the floor', detail: 'Declare at least 300,000 so validation can complete inside the declared limit.' },
  PM_POST_OP_GAS_TOO_LOW: { rule: 'pm-postop-gas-floor', action: 'Raise postOp gas to the floor', detail: 'Declare at least 650,000 so settlement can complete inside the declared limit.' },
  RESERVATION_REQUIRED: { rule: 'reservation', action: 'Pre-reserve the worst-case cost', detail: 'Reserve against the exact userOpHash before submitting; it must be live, correctly bound, and cover the worst case.' },
  RESERVATION_NOT_CONFIGURED: { rule: 'reservation', action: 'Configure the reservation contract', detail: 'Mandatory-reservation policies fail closed until the paymaster owner configures one.' },
  QUOTA_EXCEEDED: { rule: 'quota', action: 'Reduce the reserve or obtain more quota', detail: 'Lower declared gas limits or maxFeePerGas so the worst-case cost fits the remaining quota, or ask the sponsor for more quota.' },
  DAILY_SPEND_EXCEEDED: { rule: 'daily-spend', action: 'Wait for the daily reset or reduce the reserve', detail: 'Fit today\'s remaining daily spend, or wait for the daily window to reset.', windowKind: 'daily' },
  RATE_LIMITED: { rule: 'window-tx-count', action: 'Wait for the window to reset', detail: 'Or ask the sponsor to raise the cap.', windowKind: 'window' },
  MAX_SPEND_PER_TX_EXCEEDED: { rule: 'max-spend-per-tx', action: 'Lower gas limit or fee', detail: 'Fit maxSpendPerTx, or ask the sponsor to raise the cap.' },
  STREAM_CANCELLED: { rule: 'stream', action: 'Use base quota or a live stream', detail: 'A cancelled stream contributes 0 quota and never falls back to base at settlement (R-1).' },
  STREAM_ERROR: { rule: 'stream', action: 'Fix the stream wiring', detail: 'Controller configured, valid, and paymaster authorized as spender (fail-closed).' },
  ENTITLEMENT_INVALID: { rule: 'entitlement', action: 'Obtain / renew the entitlement', detail: 'Possession is necessary, never sufficient — authorization is checked separately.' },
  SPONSOR_BUDGET_EXHAUSTED: { rule: 'sponsor-budget', action: 'Wait for a budget top-up or reduce the reserve', detail: 'Quota left does not help past the sponsor budget.' },
  PAYMASTER_DEPOSIT_TOO_LOW: { rule: 'sponsor-budget', action: 'Top up the paymaster deposit', detail: 'The EntryPoint deposit is the physical backstop behind the registry budget (AA31).' },
  USER_NOT_AUTHORIZED: { rule: 'authorized', action: 'Obtain authorization', detail: 'The sponsor must authorize this wallet (or renew an expired/revoked grant).' },
  NOT_SPONSOR_OR_ADMIN: { rule: 'authorized', action: 'Call from the sponsor/admin account', detail: 'Only the policy sponsor or a registry admin can do this.' },
  AUTHORIZATION_EXPIRY_IN_PAST: { rule: 'authorized', action: 'Use a future expiry (or 0)', detail: 'Authorizations are valid through their expiry second.' },
  SIGNATURE_ERROR: { rule: 'signature', action: 'Re-sign the UserOp', detail: 'Sign the exact UserOp hash with the account owner key (AA34).' },
  REPLAY_DETECTED: { rule: 'nonce', action: 'Use the next nonce', detail: 'Already executed or stale nonce (AA25); build a fresh UserOp.' },
  ACCOUNT_FUNDING: { rule: 'account-funding', action: 'Fund the smart account', detail: 'The account funds validation; the paymaster covers execution gas (AA21).' },
  PAYMASTER_VALIDATION_EXPIRED: { rule: 'policy-expiry', action: 'Rebuild with a fresh validity window', detail: 'validUntil/validAfter must cover submission time (AA32).' },
  BUNDLER_ERROR: { rule: 'bundler', action: 'Check for a receipt before retrying', detail: 'Never assume a possibly-accepted submission failed.' },
  USEROP_RECEIPT_TIMEOUT: { rule: 'bundler', action: 'Keep waiting / look up the hash', detail: 'Outcome UNKNOWN — the UserOp may still be included. Never re-submit blindly.', outcome: 'inconclusive' },
  USEROP_REVERTED: { rule: 'execution', action: 'Fix the reverting call', detail: 'Included but reverted; sponsor charged gas up to the revert. Submit a fresh UserOp.' },
  VALIDATION_ERROR: { rule: 'client-validation', action: 'Fix the input', detail: 'Refused client-side before anything was sent; no quota consumed.' },
  CONFIGURATION_ERROR: { rule: 'client-configuration', action: 'Fix the configuration', detail: 'Nothing was sent on-chain.' },
  UNKNOWN_ERROR: { rule: 'unknown', action: 'Obtain the raw revert data', detail: 'Fallback code: the real reason is unknown until the raw failure is decoded.', outcome: 'inconclusive' },
};

export interface ExplainRejectionCodeOptions {
  /** Recorded free-text reason for this specific rejection, when present. */
  reason?: string | undefined;
  /** Provenance label for the record (e.g. 'demo', 'onchain', 'unavailable'). */
  source?: string | undefined;
  window?: ExplainWindowInput | undefined;
}

/**
 * Structured explanation for one typed rejection code. Current/limit
 * numbers are not carried by dashboard records, so they stay unknown
 * (null) — the boundary, remediation, window timing, and raw code are
 * what this surface can truthfully show.
 */
export function explainRejectionCode(
  code: string | undefined,
  options?: ExplainRejectionCodeOptions,
): QuotaExplanation {
  const warnings: string[] = [];
  const reason = typeof options?.reason === 'string' && options.reason.length > 0 ? options.reason : null;
  const provenance: QuotaExplanation['provenance'] = {
    source: typeof options?.source === 'string' && options.source.length > 0 ? options.source : 'unknown',
    capturedAt: null,
    blockNumber: null,
    ageSeconds: null,
    stale: null,
    note: 'Record carries no capture time — freshness unknown, not assumed fresh.',
  };
  const entry = code ? REJECTION_REASONS.find((r) => r.code === code) : undefined;
  const rule = code ? REJECTION_REMEDIATION[code] : undefined;
  if (!code || entry === undefined || rule === undefined) {
    if (code) warnings.push(`Code ${code} is not in the dashboard rejection reference — semantics not guessed.`);
    const fix = remediation('Obtain the raw revert data', 'Decode the raw failure into a typed reason before acting.');
    return {
      outcome: 'inconclusive',
      headline: code ? `Unknown rejection code ${code} — outcome inconclusive` : 'No rejection code recorded — outcome unknown',
      summary: reason ?? 'No documented boundary can be claimed for this record.',
      triggeredRule: null,
      bindingRule: null,
      boundaries: [{
        rule: 'unknown', label: 'decoded rejection reason', status: 'unknown',
        current: null, limit: null, remainingAfter: null, shortfall: null, excess: null,
        unit: 'none', message: reason ?? 'No reason recorded.', window: null, remediation: fix,
      }],
      reserve: null,
      quota: { remainingBeforeWei: null, remainingAfterWei: null, unlimited: null, shortfallWei: null },
      remediation: fix,
      raw: { decisionCode: null, decisionName: null, errorCode: code ?? null, reason },
      provenance,
      confidence: 'inconclusive',
      warnings,
    };
  }

  const now = clean(options?.window?.nowSeconds, 'window.nowSeconds', warnings);
  const windowSeconds = clean(options?.window?.windowSeconds, 'window.windowSeconds', warnings);
  const window =
    rule.windowKind === 'daily'
      ? dailyWindow(now, clean(options?.window?.dailyResetsAt, 'window.dailyResetsAt', warnings), warnings)
      : rule.windowKind === 'window'
        ? epochWindow(now, windowSeconds, clean(options?.window?.windowResetsAt, 'window.windowResetsAt', warnings), warnings)
        : null;
  const outcome = rule.outcome ?? 'rejected';
  const fix = remediation(rule.action, rule.detail, { waitUntil: window?.resetsAt ?? null });
  return {
    outcome,
    headline: outcome === 'inconclusive' ? `${entry.title} (${code}) — outcome unknown` : `Rejected — ${entry.title} (${code})`,
    summary: `${entry.description}${reason ? ` Recorded reason: ${reason}` : ''} Exact current/limit values are not carried by this record — shown as unknown, not zero.`,
    triggeredRule: rule.rule,
    bindingRule: rule.rule,
    boundaries: [{
      rule: rule.rule,
      label: entry.title,
      status: outcome === 'inconclusive' ? 'unknown' : 'fail',
      current: null,
      limit: null,
      remainingAfter: null,
      shortfall: null,
      excess: null,
      unit: 'none',
      message: entry.description,
      window,
      remediation: fix,
    }],
    reserve: null,
    quota: { remainingBeforeWei: null, remainingAfterWei: null, unlimited: null, shortfallWei: null },
    remediation: fix,
    raw: { decisionCode: null, decisionName: null, errorCode: code, reason },
    provenance,
    confidence: outcome === 'inconclusive' ? 'inconclusive' : 'reported',
    warnings,
  };
}
