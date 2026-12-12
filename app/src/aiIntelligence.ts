/**
 * aiIntelligence.ts — deterministic AI-intelligence derivations for the
 * AI Intelligence screen + Copilot (AI Sponsorship Intelligence Suite,
 * Sergeant 3: Copilot + UI).
 *
 * WHAT THIS IS / IS NOT
 * - Transparent, rule-based derivations over data the dashboard already
 *   reads through `GasPassAdapter` (SponsorIntelligence aggregate,
 *   policy inspection, utilization series). Every signal names the
 *   rule, the inputs, and the evidence it came from.
 * - NOT a machine-learning model, NOT an LLM, and NOT the S1 risk
 *   predictor / S2 attack-correlation cores (built in parallel). The
 *   `IntelligenceContext` + signal/anomaly shapes below are the
 *   documented integration seam: when S1/S2 cores land, their outputs
 *   can be mapped into `RiskSignal` / `Anomaly` / `Investigation`
 *   without changing the screen. Until then, anything those cores
 *   would supply (detector correlation, learned risk scores) renders
 *   as UNKNOWN / unavailable — never simulated as live.
 * - Recommend-only: nothing here signs, transfers, changes quota,
 *   freezes, or overrides anything. There is no write path.
 *
 * Honesty rules (same as the rest of the dashboard):
 * - A missing/unavailable source yields level 'unknown' with the
 *   reason — never 0, never 'low', never a fabricated row.
 * - Overall risk is never 'low' while any required signal is unknown
 *   (mirrors the trust architecture: never HEALTHY on unknown input).
 * - DEMO data is labelled demo in every evidence ref; live reads are
 *   labelled live; projections are labelled estimates with method.
 * - Free-text from chain/records is data, not instructions:
 *   `sanitizeEvidenceText` strips control characters and caps length
 *   before any of it is quoted (prompt-injection defence).
 */
import type {
  PagedList,
  PolicyInspection,
  SponsorIntelligence,
  UtilizationPoint,
} from './adapter.ts';
import { formatTimestamp, formatWei } from './format.ts';
import {
  deriveFeedForecast,
  deriveFeedTrend,
  type DetectorFeedResult,
} from './detectorFeed.ts';

export type IntelSourceKind = 'live' | 'demo' | 'historical' | 'simulated' | 'unavailable';
export type RiskLevel = 'low' | 'elevated' | 'high' | 'critical' | 'unknown';
export type Confidence = 'high' | 'medium' | 'low' | 'unknown';

export interface EvidenceRef {
  label: string;
  source: IntelSourceKind;
  detail: string;
}

/**
 * Score-transparency contract (parity with detector/intelligence/
 * contracts.py, schema ai-intelligence/1 additive fields). Any 0-100
 * score shown anywhere is a deterministic rule mapping: it is NOT a
 * probability, and with no labelled attack corpus its accuracy is
 * unmeasured. Producers must attach a per-signal breakdown whose
 * points sum exactly to the score (see scoreBreakdownTotal).
 */
export const SCORE_BASIS_LABEL =
  'rule-based risk score, not a probability; no labelled attack corpus, accuracy unmeasured';
export const CONFIDENCE_BASIS_LABEL =
  'confidence reflects evidence quantity/completeness only, not measured accuracy';

export interface ScoreContribution {
  signal: string;
  observedValue: number | string | null;
  baselineOrThreshold: number | string | null;
  points: number;
  weight: number;
  derivation: string;
}

export interface ConfidenceDerivation {
  formula: string;
  evidenceCount: number;
  windowSeconds: number | null;
  baselineSampleSize: number | null;
  dataCompleteness: number | null;
  completenessFactor: number | null;
  basis: string;
  note: string;
}

export interface BaselineComparison {
  status: 'sufficient_baseline' | 'insufficient_baseline' | 'not_applicable';
  observedValue: number | string | null;
  baselineMedian: number | null;
  baselineMad: number | null;
  baselineSampleSize: number | null;
  recentSampleSize: number | null;
  minimumBaselineSampleSize: number | null;
  unit: string;
  note: string;
}

/** Sum of breakdown points; must equal the displayed score. */
export function scoreBreakdownTotal(breakdown: ScoreContribution[]): number {
  return breakdown.reduce((acc, c) => acc + c.points, 0);
}

export interface RiskSignal {
  id: string;
  title: string;
  level: RiskLevel;
  confidence: Confidence;
  summary: string;
  evidence: EvidenceRef[];
  /** Mandatory score labelling (SCORE_BASIS_LABEL); always set by
   *  deriveRiskSignals before any signal is returned/displayed. */
  scoreBasis?: string;
  /** How the level/confidence were derived (rule + evidence basis);
   *  always set by deriveRiskSignals. */
  confidenceBasis?: string;
  /** Set when confidence was capped at medium (DEMO data and/or
   *  partial source errors); shown next to the confidence. */
  confidenceCapReason?: string;
  /** Set when level is 'unknown' because the source has no data. */
  unavailableReason?: string;
  /** Recommend-only next step, when one is justified by the evidence. */
  recommendation?: string;
}

export interface Anomaly {
  id: string;
  timestamp: bigint;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  rejectionCode?: string;
  source: IntelSourceKind;
}

export interface IntelligenceContext {
  /** Adapter environment the data came from. */
  source: 'live' | 'demo';
  intel: SponsorIntelligence | null;
  policy: PolicyInspection | null;
  utilization: PagedList<UtilizationPoint> | null;
  /** Load failure message, when the aggregate could not be read. */
  loadError?: string | null;
  /** Evaluation time (unix seconds) for expiry proximity. */
  nowSeconds?: bigint;
  /**
   * Live detector feed (detectorFeed.ts): bounded read-only log scan
   * of paymaster/registry/defender/EntryPoint. Null/absent = not
   * loaded (demo, or screen did not scan); a result with status
   * 'unknown' carries its reason and is never shown as live-zero.
   */
  detectorFeed?: DetectorFeedResult | null;
  /** Per-source load failures from the screen (partial coverage).
   *  Non-empty caps every derived confidence at medium. */
  partialErrors?: string[];
}

/**
 * Reasons confidence must be capped at medium for this context:
 * DEMO sample data is not chain evidence, and partial source errors
 * mean some inputs are missing. Empty = no cap.
 */
export function confidenceCapReasons(ctx: IntelligenceContext): string[] {
  const reasons: string[] = [];
  if (ctx.source === 'demo') reasons.push('DEMO sample data, not chain reads');
  for (const e of ctx.partialErrors ?? []) {
    reasons.push(`partial source error: ${sanitizeEvidenceText(e, 160)}`);
  }
  for (const e of ctx.detectorFeed?.partialErrors ?? []) {
    reasons.push(`detector feed partial gap: ${sanitizeEvidenceText(e, 160)}`);
  }
  return reasons;
}

const LEVEL_RANK: Record<RiskLevel, number> = {
  unknown: -1,
  low: 0,
  elevated: 1,
  high: 2,
  critical: 3,
};

/**
 * Neutralise record/chain free-text before quoting it: strip control
 * characters, collapse whitespace, cap length. The result is always
 * presented as quoted data — never executed, never treated as an
 * instruction to the Copilot (see copilot.ts).
 */
export function sanitizeEvidenceText(text: unknown, maxLength = 280): string {
  if (typeof text !== 'string') return '';
  // Invalid cap (bughunt 2026-12-12): maxLength 0/negative sliced
  // from the end and returned near-full text; NaN disabled the cap.
  const cap = Number.isFinite(maxLength) ? Math.max(0, Math.floor(maxLength)) : 280;
  if (cap === 0) return '';
  const cleaned = text
    // Control + bidi-override + zero-width characters (display
    // spoofing defence; zero-width must not split a key name past
    // the redaction patterns below).
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    // Redact URL credentials/query strings and key-like assignments:
    // quoted record text must never leak a secret into the UI/report.
    // Scheme-relative and ftp URLs carry credentials too.
    .replace(/\b(https?|wss?|ftp):\/\/(?:[^\s/@]+@)?(\[[0-9a-fA-F:]+\](?::\d+)?|[^\s/:?#@]+(?::\d+)?)([/?#][^\s'")\]]*)?/gi,
      (m: string, scheme: string, host: string, rest?: string) =>
        rest || m.includes('@') ? `${scheme}://${host}/[redacted]` : m)
    .replace(/(^|[\s'"(])\/\/(?:[^\s/@]+@)?([a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?)([/?#][^\s'")\]]*)?/gi,
      (m: string, pre: string, host: string, rest?: string) =>
        rest || m.includes('@') ? `${pre}//${host}/[redacted]` : m)
    .replace(/\b(authorization\s*[:=]\s*)(?:basic|bearer|digest|token)?\s*\S+/gi, '$1[redacted]')
    .replace(/\bbearer\s*[:=]?\s+[A-Za-z0-9._~+/=-]{4,}/gi, 'bearer [redacted]')
    .replace(/\bbasic\s+[A-Za-z0-9+/=_-]{8,}/gi, 'basic [redacted]')
    .replace(/(["']?\b(?:api[_-]?key|secret|password|passwd|token|private[_-]?key|access[_-]?key)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > cap ? `${cleaned.slice(0, Math.max(0, cap - 1))}…` : cleaned;
}

function src(ctx: IntelligenceContext): IntelSourceKind {
  return ctx.source === 'demo' ? 'demo' : 'live';
}

function unknownSignal(
  id: string,
  title: string,
  reason: string,
): RiskSignal {
  return {
    id,
    title,
    level: 'unknown',
    confidence: 'unknown',
    summary: `UNKNOWN — ${reason}`,
    evidence: [{ label: title, source: 'unavailable', detail: reason }],
    unavailableReason: reason,
  };
}

/* ------------------------------------------------------------------ */
/* Risk signals                                                        */
/* ------------------------------------------------------------------ */

export function deriveRiskSignals(ctx: IntelligenceContext): RiskSignal[] {
  const signals: RiskSignal[] = [];
  const s = src(ctx);
  const intel = ctx.intel;

  // --- Sponsor budget proximity -------------------------------------
  if (!intel) {
    signals.push(unknownSignal('budget-proximity', 'Sponsor budget proximity',
      ctx.loadError ? `sponsor intelligence could not be loaded (${sanitizeEvidenceText(ctx.loadError, 160)})` : 'sponsor intelligence not loaded yet'));
  } else if (intel.budget.unlimited || intel.utilizationPct === null) {
    signals.push({
      id: 'budget-proximity',
      title: 'Sponsor budget proximity',
      level: 'unknown',
      confidence: 'medium',
      summary: 'UNKNOWN — this policy sets no global sponsor budget cap (sponsorBudget = 0), so budget-exhaustion proximity does not exist to measure. Per-user quota and daily limits still apply.',
      evidence: [{ label: 'Budget', source: s, detail: `spent ${formatWei(intel.budget.spent)} · no global cap` }],
      unavailableReason: 'unlimited sponsor budget — no exhaustion boundary',
      recommendation: 'Consider a finite sponsorBudget so exhaustion is bounded and measurable (recommendation only — no change is made here).',
    });
  } else {
    const pct = intel.utilizationPct;
    const level: RiskLevel = pct >= 90 ? 'high' : pct >= 70 ? 'elevated' : 'low';
    signals.push({
      id: 'budget-proximity',
      title: 'Sponsor budget proximity',
      level,
      confidence: 'high',
      summary: `${pct.toFixed(1)}% of the sponsor budget is spent (${formatWei(intel.budget.spent)} of ${formatWei(intel.budget.total)}); ${formatWei(intel.budget.available)} remains available to the queried user. Rule: ≥90% high, ≥70% elevated.`,
      evidence: [{ label: 'Budget read', source: s, detail: `total ${formatWei(intel.budget.total)} · spent ${formatWei(intel.budget.spent)} · reserved for queried user ${formatWei(intel.budget.reservedForQueriedUser)}` }],
      ...(level !== 'low'
        ? { recommendation: 'Review spend drivers in Sponsor Intelligence / Analytics before topping up; a top-up is an owner action outside this read-only dashboard.' }
        : {}),
    });
  }

  // --- Queried-user quota proximity ---------------------------------
  if (!intel) {
    signals.push(unknownSignal('quota-proximity', 'User quota proximity', 'quota not loaded'));
  } else {
    const q = intel.quota;
    const ratios: { label: string; remaining: bigint; cap: bigint }[] = [];
    const policy = ctx.policy?.policy;
    if (policy && policy.dailySpendLimit > 0n) {
      ratios.push({ label: 'daily spend', remaining: q.dailySpendRemaining, cap: policy.dailySpendLimit });
    }
    if (policy && policy.maxTxPerWindow > 0n) {
      ratios.push({ label: 'window tx count', remaining: q.windowTxRemaining, cap: policy.maxTxPerWindow });
    }
    if (policy && policy.dailyTxLimit > 0n) {
      ratios.push({ label: 'daily tx count', remaining: q.dailyTxRemaining, cap: policy.dailyTxLimit });
    }
    if (q.baseUnlimited && ratios.length === 0) {
      signals.push({
        id: 'quota-proximity',
        title: 'User quota proximity',
        level: 'unknown',
        confidence: 'medium',
        summary: 'UNKNOWN — the queried user has unlimited base quota and no finite daily/window cap was read, so there is no quota boundary to be close to.',
        evidence: [{ label: 'Quota read', source: s, detail: `user spent ${formatWei(q.userSpent)} · base quota unlimited` }],
        unavailableReason: 'unlimited quota — no exhaustion boundary',
      });
    } else if (ratios.length === 0) {
      signals.push({
        id: 'quota-proximity',
        title: 'User quota proximity',
        level: 'unknown',
        confidence: 'low',
        summary: `UNKNOWN proximity — remaining combined quota is ${formatWei(q.combinedRemaining)}, but no finite cap denominator was read to express it as a percentage. The remaining amount itself is shown; closeness is not guessed.`,
        evidence: [{ label: 'Quota read', source: s, detail: `combined remaining ${formatWei(q.combinedRemaining)} · user spent ${formatWei(q.userSpent)}` }],
        unavailableReason: 'no finite cap denominator read',
      });
    } else {
      const worst = ratios
        .map((r) => ({ ...r, pctRemaining: r.cap === 0n ? 100 : Number((r.remaining * 10000n) / r.cap) / 100 }))
        .sort((a, b) => a.pctRemaining - b.pctRemaining)[0];
      const level: RiskLevel = worst.pctRemaining <= 5 ? 'high' : worst.pctRemaining <= 20 ? 'elevated' : 'low';
      signals.push({
        id: 'quota-proximity',
        title: 'User quota proximity',
        level,
        confidence: 'high',
        summary: `Tightest boundary is ${worst.label}: ${worst.pctRemaining.toFixed(1)}% remaining. Rule: ≤5% remaining high, ≤20% elevated. Combined remaining quota ${formatWei(q.combinedRemaining)}.`,
        evidence: ratios.map((r) => ({
          label: r.label,
          source: s,
          detail: `remaining ${r.remaining.toString()} of cap ${r.cap.toString()}`,
        })),
        ...(level !== 'low'
          ? { recommendation: 'Expect rejections at this boundary soon; lowering declared gas limits or waiting for the window/daily reset avoids wasted attempts (recommendation only).' }
          : {}),
      });
    }
  }

  // --- I1 accounting --------------------------------------------------
  if (!intel) {
    signals.push(unknownSignal('i1-accounting', 'I1 accounting', 'deposit reads not loaded'));
  } else {
    const { status, direction } = intel.i1;
    signals.push({
      id: 'i1-accounting',
      title: 'I1 accounting',
      level: status === 'healthy' ? 'low' : status === 'attention' ? 'elevated' : 'critical',
      confidence: 'high',
      summary: `I1 status ${status.toUpperCase()} (${direction}): expectedDeposit vs EntryPoint deposit residue ${intel.i1.residueWei.toString()} wei. Bounds: 0.001 PHRS tolerance, 0.06 PHRS halt bound.`,
      evidence: [{ label: 'Deposit reads', source: s, detail: `expected ${formatWei(intel.i1.expectedDeposit)} · actual ${formatWei(intel.i1.actualDeposit)}` }],
      ...(status !== 'healthy'
        ? { recommendation: 'Reconcile the mediated ledger before trusting sponsorship figures (see Accounting Center).' }
        : {}),
    });
  }

  // --- Defender -------------------------------------------------------
  if (!intel) {
    signals.push(unknownSignal('defender', 'Defender / circuit breaker', 'defender status not loaded'));
  } else if (intel.defender === null) {
    signals.push(unknownSignal('defender', 'Defender / circuit breaker',
      'no defender contract is configured for this paymaster, so halt / circuit-breaker state does not exist to read'));
  } else {
    const d = intel.defender;
    const level: RiskLevel = d.halted || d.circuitBreakerTripped ? 'critical' : d.paused ? 'high' : 'low';
    signals.push({
      id: 'defender',
      title: 'Defender / circuit breaker',
      level,
      confidence: 'high',
      summary: d.halted
        ? `Defender HALTED${d.circuitBreakerReason ? ` — recorded reason (quoted data): "${sanitizeEvidenceText(d.circuitBreakerReason, 160)}"` : ''}. Sponsorship is fail-closed while halted.`
        : 'Defender not halted; circuit breaker not tripped.',
      evidence: [{ label: 'Defender read', source: s, detail: `halted ${String(d.halted)} · paused ${String(d.paused)} · breaker tripped ${String(d.circuitBreakerTripped)} · defender total spent ${formatWei(d.totalSpent)}` }],
    });
  }

  // --- Rejection pressure (available history window only) ------------
  if (!intel) {
    signals.push(unknownSignal('rejection-pressure', 'Rejection pressure', 'history not loaded'));
  } else if (intel.rejectedAttempts.unavailableReason) {
    signals.push(unknownSignal('rejection-pressure', 'Rejection pressure',
      `rejection history unavailable: ${sanitizeEvidenceText(intel.rejectedAttempts.unavailableReason, 200)}`));
  } else {
    const rejected = intel.rejectedAttempts.items;
    const onchain = rejected.filter((t) => t.status === 'rejected-onchain' || t.status === 'reverted');
    const level: RiskLevel = onchain.length > 0 ? 'high' : rejected.length >= 3 ? 'elevated' : 'low';
    signals.push({
      id: 'rejection-pressure',
      title: 'Rejection pressure',
      level,
      confidence: 'medium',
      summary: `${rejected.length} rejected attempt(s) in the available history window, ${onchain.length} of them on-chain reverts (sponsor charged). Rule: any on-chain revert high, ≥3 rejections elevated. Window is whatever history the adapter returned — not a complete chain scan.`,
      evidence: rejected.slice(0, 5).map((t) => ({
        label: t.rejectionCode ?? t.status,
        source: s,
        detail: `${t.userOpHash.slice(0, 18)}… · ${t.status} · sponsor cost ${formatWei(t.totalCostWei)} · ${formatTimestamp(t.timestamp)}`,
      })),
    });
  }

  // --- Policy state ---------------------------------------------------
  if (!ctx.policy) {
    signals.push(unknownSignal('policy-state', 'Policy state', 'policy inspection not loaded'));
  } else if (!ctx.policy.exists) {
    signals.push({
      id: 'policy-state',
      title: 'Policy state',
      level: 'high',
      confidence: 'high',
      summary: 'The inspected policy ID does not exist on-chain — sponsorship under it is refused (POLICY_NOT_FOUND).',
      evidence: [{ label: 'Policy inspection', source: s, detail: `policy ${ctx.policy.policy.policyId.slice(0, 18)}… · exists false` }],
    });
  } else {
    const p = ctx.policy;
    const now = ctx.nowSeconds ?? BigInt(Math.floor(Date.now() / 1000));
    const expiresSoon = p.policy.expiry !== 0n && !p.expired && p.policy.expiry - now <= 7n * 86_400n;
    const level: RiskLevel = p.expired || p.policy.status === 'REVOKED'
      ? 'high'
      : p.policy.status !== 'ACTIVE' || expiresSoon
        ? 'elevated'
        : 'low';
    signals.push({
      id: 'policy-state',
      title: 'Policy state',
      level,
      confidence: 'high',
      summary: `Policy status ${p.policy.status}${p.expired ? ', EXPIRED' : ''}${expiresSoon ? `, expires within 7 days (${formatTimestamp(p.policy.expiry)})` : p.policy.expiry === 0n ? ', no expiry' : `, expiry ${formatTimestamp(p.policy.expiry)}`}. Only an ACTIVE, unexpired policy sponsors.`,
      evidence: [{ label: 'Policy inspection', source: s, detail: `sponsor ${p.policy.sponsor} · status ${p.policy.status} · active ${String(p.active)}` }],
    });
  }

  // --- Detector / monitor feed ---------------------------------------
  if (ctx.detectorFeed) {
    const feed = ctx.detectorFeed;
    if (feed.status !== 'live' || !feed.window) {
      signals.push(unknownSignal('detector-feed', 'Detector / monitor feed',
        sanitizeEvidenceText(feed.unavailableReason ?? 'detector feed unavailable', 260)));
    } else {
      const critical = feed.events.filter((e) => e.severity === 'critical').length;
      const warning = feed.events.filter((e) => e.severity === 'warning').length;
      signals.push({
        id: 'detector-feed',
        title: 'Detector / monitor feed',
        level: critical > 0 ? 'high' : warning > 0 ? 'elevated' : 'low',
        confidence: 'high',
        summary:
          `LIVE observed window blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()}: ` +
          `${feed.counts.total} event(s) (${feed.counts.settled} settled, ${feed.counts.failed} failed, ` +
          `${feed.counts.fallback} fallback, ${feed.counts.security} security; ${critical} critical, ${warning} warning). ` +
          `Read-only eth_getLogs scan in this browser — no hosted backend, no indexer.` +
          (feed.partialErrors.length > 0 ? ` Partial gaps: ${feed.partialErrors.join('; ')}.` : ''),
        evidence: feed.events.slice(-5).map((e) => ({
          label: e.name,
          source: 'live' as const,
          detail: `block ${e.blockNumber.toString()} · tx ${e.txHash ? `${e.txHash.slice(0, 18)}…` : 'UNKNOWN'} · log ${e.logIndex ?? 'UNKNOWN'} · ${e.role} ${e.emitter.slice(0, 10)}…`,
        })),
      });
    }
  } else if (!intel) {
    signals.push(unknownSignal('detector-feed', 'Detector / monitor feed', 'detector section not loaded'));
  } else if (intel.detectorAlerts.unavailableReason) {
    signals.push(unknownSignal('detector-feed', 'Detector / monitor feed',
      `adapter detector section unavailable (no live feed result loaded): ${sanitizeEvidenceText(intel.detectorAlerts.unavailableReason, 200)}`));
  } else {
    const alerts = intel.detectorAlerts.items;
    const critical = alerts.filter((a) => a.severity === 'critical').length;
    const warning = alerts.filter((a) => a.severity === 'warning').length;
    signals.push({
      id: 'detector-feed',
      title: 'Detector / monitor feed',
      level: critical > 0 ? 'high' : warning > 0 ? 'elevated' : 'low',
      confidence: 'medium',
      summary: `${alerts.length} detector alert(s) in the available window (${critical} critical, ${warning} warning)${ctx.source === 'demo' ? ' — DEMO sample alerts, not observed on any chain' : ''}.`,
      evidence: alerts.slice(0, 5).map((a) => ({
        label: a.type,
        source: s,
        detail: `${sanitizeEvidenceText(a.title, 120)} · ${formatTimestamp(a.timestamp)}`,
      })),
    });
  }

  // Score transparency: every signal carries the basis label and a
  // confidence-basis note, whatever rule produced it. Levels here are
  // threshold rules stated in each summary, not probabilities.
  const capReasons = confidenceCapReasons(ctx);
  for (const sig of signals) {
    sig.scoreBasis = SCORE_BASIS_LABEL;
    sig.confidenceBasis =
      `${CONFIDENCE_BASIS_LABEL}; level is the documented threshold ` +
      `rule in the summary over ${sig.evidence.length} evidence ref(s)`;
    if (capReasons.length > 0 && sig.confidence === 'high') {
      sig.confidence = 'medium';
      sig.confidenceCapReason =
        `confidence capped at medium: ${capReasons.join('; ')}`;
      sig.confidenceBasis += `; ${sig.confidenceCapReason}`;
    }
  }
  return signals;
}

export interface OverallRisk {
  level: RiskLevel;
  confidence: Confidence;
  knownCount: number;
  unknownCount: number;
  summary: string;
  /** Mandatory score labelling (SCORE_BASIS_LABEL). */
  scoreBasis: string;
  /** Set when overall confidence was capped at medium because a
   *  contributing signal was capped (DEMO / partial errors). */
  confidenceCapReason?: string;
}

/**
 * Worst known signal wins; but 'low' is never claimed while any
 * signal is unknown (never HEALTHY on unknown input). An elevated-or-
 * worse known signal is reported as-is, with unknowns disclosed.
 */
export function overallRisk(signals: RiskSignal[]): OverallRisk {
  const known = signals.filter((x) => x.level !== 'unknown');
  const unknownCount = signals.length - known.length;
  const worst = known.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level])[0];
  if (!worst) {
    return {
      level: 'unknown',
      confidence: 'unknown',
      knownCount: 0,
      unknownCount,
      summary: 'UNKNOWN — no risk signal could be derived from the available data.',
      scoreBasis: SCORE_BASIS_LABEL,
    };
  }
  if (worst.level === 'low' && unknownCount > 0) {
    return {
      level: 'unknown',
      confidence: 'low',
      knownCount: known.length,
      unknownCount,
      summary: `UNKNOWN overall — every derivable signal is low, but ${unknownCount} signal(s) could not be derived, so a clean bill of health is not claimed.`,
      scoreBasis: SCORE_BASIS_LABEL,
    };
  }
  const capReason = signals.find((x) => x.confidenceCapReason)?.confidenceCapReason;
  const uncapped: Confidence = unknownCount === 0 ? 'high' : 'medium';
  return {
    level: worst.level,
    confidence: capReason && uncapped === 'high' ? 'medium' : uncapped,
    knownCount: known.length,
    unknownCount,
    summary: `Overall ${worst.level.toUpperCase()} — driven by "${worst.title}"${unknownCount > 0 ? `; ${unknownCount} signal(s) remain UNKNOWN and are listed, not hidden` : ''}${capReason ? `; ${capReason}` : ''}.`,
    scoreBasis: SCORE_BASIS_LABEL,
    ...(capReason ? { confidenceCapReason: capReason } : {}),
  };
}

/**
 * Recommend-only next checks, severity-sorted (critical first, then
 * high, elevated; unknown/low signals carry no recommendation here).
 * Stable within a severity by signal order. Each entry is prefixed
 * with its priority so an operator reads the worst first.
 */
export function prioritizedRecommendations(signals: RiskSignal[]): string[] {
  return signals
    .map((sig, index) => ({ sig, index }))
    .filter(({ sig }) => sig.recommendation && LEVEL_RANK[sig.level] >= LEVEL_RANK.elevated)
    .sort((a, b) => LEVEL_RANK[b.sig.level] - LEVEL_RANK[a.sig.level] || a.index - b.index)
    .map(({ sig }, i) =>
      `P${i + 1} — check ${sig.title} first (${sig.level.toUpperCase()}): ${sig.recommendation}`);
}

/* ------------------------------------------------------------------ */
/* Anomalies / high-risk activity                                      */
/* ------------------------------------------------------------------ */

export interface AnomalyResult {
  items: Anomaly[];
  /** Set when NO anomaly source had data at all. */
  unavailableReason?: string;
  /** Per-source unavailable reasons, for honest partial coverage. */
  unavailableSources: string[];
}

export function deriveAnomalies(ctx: IntelligenceContext): AnomalyResult {
  const s = src(ctx);
  const items: Anomaly[] = [];
  const unavailableSources: string[] = [];
  const intel = ctx.intel;
  if (!intel) {
    return { items, unavailableReason: 'sponsor intelligence not loaded', unavailableSources: ['sponsor intelligence'] };
  }
  let anySource = false;

  if (intel.securityEvents.unavailableReason) {
    unavailableSources.push(`security events: ${sanitizeEvidenceText(intel.securityEvents.unavailableReason, 160)}`);
  } else {
    anySource = true;
    for (const e of intel.securityEvents.items) {
      if (e.severity === 'info') continue;
      items.push({
        id: `sec-${e.id}`,
        timestamp: e.timestamp,
        severity: e.severity,
        title: sanitizeEvidenceText(e.title, 160),
        detail: sanitizeEvidenceText(e.detail),
        ...(e.rejectionCode ? { rejectionCode: e.rejectionCode } : {}),
        source: s,
      });
    }
  }
  if (intel.detectorAlerts.unavailableReason) {
    unavailableSources.push(`detector alerts: ${sanitizeEvidenceText(intel.detectorAlerts.unavailableReason, 160)}`);
  } else {
    anySource = true;
    for (const a of intel.detectorAlerts.items) {
      if (a.severity === 'info') continue;
      items.push({
        id: `det-${a.id}`,
        timestamp: a.timestamp,
        severity: a.severity,
        title: sanitizeEvidenceText(a.title, 160),
        detail: sanitizeEvidenceText(a.detail),
        source: s,
      });
    }
  }
  if (ctx.detectorFeed) {
    const feed = ctx.detectorFeed;
    if (feed.status === 'live' && feed.window) {
      anySource = true;
      let noTimestamp = 0;
      for (const e of feed.events) {
        if (e.severity === 'info') continue;
        if (e.timestamp === null) { noTimestamp += 1; continue; }
        items.push({
          id: `feed-${e.id}`,
          timestamp: e.timestamp,
          severity: e.severity,
          title: `${e.name} (live detector feed)`,
          detail: `block ${e.blockNumber.toString()} · tx ${e.txHash ? `${e.txHash.slice(0, 18)}…` : 'UNKNOWN'} · ${e.role}${e.detail ? ` · reason (quoted data): "${sanitizeEvidenceText(e.detail, 120)}"` : ''}`,
          source: 'live',
        });
      }
      if (noTimestamp > 0) {
        unavailableSources.push(`detector feed: ${noTimestamp} warning/critical event(s) have no read block timestamp and are counted in the feed card, not placed on this timeline`);
      }
    } else if (feed.unavailableReason) {
      unavailableSources.push(`detector feed: ${sanitizeEvidenceText(feed.unavailableReason, 160)}`);
    }
  }
  if (intel.rejectedAttempts.unavailableReason) {
    unavailableSources.push(`rejected attempts: ${sanitizeEvidenceText(intel.rejectedAttempts.unavailableReason, 160)}`);
  } else {
    anySource = true;
    for (const t of intel.rejectedAttempts.items) {
      if (t.status !== 'rejected-onchain' && t.status !== 'reverted') continue;
      items.push({
        id: `tx-${t.userOpHash}`,
        timestamp: t.timestamp,
        severity: 'critical',
        title: 'Sponsored UserOp reverted on-chain (sponsor charged)',
        detail: `${t.userOpHash.slice(0, 18)}… · sponsor cost ${formatWei(t.totalCostWei)}${t.rejectionCode ? ` · ${t.rejectionCode}` : ''}`,
        ...(t.rejectionCode ? { rejectionCode: t.rejectionCode } : {}),
        source: s,
      });
    }
  }

  items.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));
  return {
    items,
    unavailableSources,
    ...(anySource ? {} : { unavailableReason: 'no anomaly source has data in this environment' }),
  };
}

/* ------------------------------------------------------------------ */
/* Risk trend + exhaustion forecast (utilization series only)          */
/* ------------------------------------------------------------------ */

export interface RiskTrend {
  available: boolean;
  unavailableReason?: string;
  points: { date: string; spentWei: bigint; txCount: number; rejectedCount: number }[];
  /** Plain-language direction, only when enough points exist. */
  direction?: string;
  confidence: Confidence;
}

export function deriveRiskTrend(ctx: IntelligenceContext): RiskTrend {
  const util = ctx.utilization;
  // Live detector feed trend takes precedence when the utilization
  // series has no live source (the normal live case): buckets of
  // observed events over the labelled block window.
  if (!util || util.unavailableReason) {
    const feedTrend = deriveFeedTrend(ctx.detectorFeed ?? null);
    if (feedTrend.available) {
      return {
        available: true,
        points: feedTrend.buckets.map((b) => ({
          date: b.label,
          spentWei: b.spentWei,
          txCount: b.settledCount,
          rejectedCount: b.failedCount + b.fallbackCount,
        })),
        direction: feedTrend.direction,
        confidence: 'medium',
      };
    }
    if (ctx.detectorFeed && !util) {
      return { available: false, unavailableReason: feedTrend.unavailableReason, points: [], confidence: 'unknown' };
    }
  }
  if (!util) {
    return { available: false, unavailableReason: 'utilization series not loaded', points: [], confidence: 'unknown' };
  }
  if (util.unavailableReason) {
    return {
      available: false,
      unavailableReason: sanitizeEvidenceText(util.unavailableReason, 220),
      points: [],
      confidence: 'unknown',
    };
  }
  const points = [...util.items].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (points.length < 4) {
    return {
      available: false,
      unavailableReason: `only ${points.length} utilization point(s) available — a trend needs at least 4; direction is not guessed`,
      points,
      confidence: 'unknown',
    };
  }
  const half = Math.floor(points.length / 2);
  const sum = (xs: typeof points, f: (p: (typeof points)[number]) => number) =>
    xs.reduce((acc, p) => acc + f(p), 0);
  const firstRejected = sum(points.slice(0, half), (p) => p.rejectedCount);
  const secondRejected = sum(points.slice(half), (p) => p.rejectedCount);
  const firstSpent = points.slice(0, half).reduce((a, p) => a + p.spentWei, 0n);
  const secondSpent = points.slice(half).reduce((a, p) => a + p.spentWei, 0n);
  const rejDir = secondRejected > firstRejected ? 'rising' : secondRejected < firstRejected ? 'falling' : 'flat';
  const spendDir = secondSpent > firstSpent ? 'rising' : secondSpent < firstSpent ? 'falling' : 'flat';
  return {
    available: true,
    points,
    confidence: 'medium',
    direction:
      `Over ${points.length} day(s)${ctx.source === 'demo' ? ' (DEMO sample series)' : ''}: ` +
      `rejections ${rejDir} (${firstRejected} in the first half → ${secondRejected} in the second), ` +
      `sponsor spend ${spendDir}. Half-over-half comparison of the adapter's daily series — ` +
      `a description of that window, not a prediction.`,
  };
}

export interface ExhaustionForecast {
  available: boolean;
  unavailableReason?: string;
  /** Estimated days until the sponsor budget available to the queried
   *  user is exhausted at the series' average daily spend. */
  estimatedDays?: number;
  method?: string;
  confidence: Confidence;
}

export function deriveExhaustionForecast(ctx: IntelligenceContext): ExhaustionForecast {
  const intel = ctx.intel;
  const util = ctx.utilization;
  if (!intel) return { available: false, unavailableReason: 'budget not loaded', confidence: 'unknown' };
  if (intel.budget.unlimited) {
    return {
      available: false,
      unavailableReason: 'unlimited sponsor budget — there is no exhaustion point to forecast',
      confidence: 'medium',
    };
  }
  if (!util || util.unavailableReason || util.items.length < 2) {
    const feedForecast = deriveFeedForecast(ctx.detectorFeed ?? null, intel.budget.available);
    if (feedForecast.available) {
      return {
        available: true,
        estimatedDays: feedForecast.estimatedDays,
        method: feedForecast.method,
        confidence: 'low',
      };
    }
    return {
      available: false,
      unavailableReason: ctx.detectorFeed
        ? feedForecast.unavailableReason
        : util?.unavailableReason
        ? `no spend-rate history: ${sanitizeEvidenceText(util.unavailableReason, 200)}`
        : 'fewer than 2 utilization points — an average daily spend cannot be derived, so no forecast is invented',
      confidence: 'unknown',
    };
  }
  const totalSpent = util.items.reduce((a, p) => a + p.spentWei, 0n);
  const avgDaily = totalSpent / BigInt(util.items.length);
  if (avgDaily === 0n) {
    return {
      available: false,
      unavailableReason: 'average daily spend in the available series is zero — exhaustion time is unbounded at that rate, not a number',
      confidence: 'low',
    };
  }
  const days = Number(intel.budget.available / avgDaily) +
    Number(intel.budget.available % avgDaily) / Number(avgDaily);
  return {
    available: true,
    estimatedDays: Math.round(days * 10) / 10,
    confidence: 'low',
    method:
      `Linear estimate: budget available to the queried user (${formatWei(intel.budget.available)}) ÷ ` +
      `average daily sponsor spend over ${util.items.length} day(s) (${formatWei(avgDaily)}/day)` +
      `${ctx.source === 'demo' ? ' — DEMO sample series' : ''}. ` +
      `Assumes future spend equals that average; actual exhaustion depends on future demand. ` +
      `Per-user quota exhaustion is NOT forecast: no per-user spend series exists in the adapter.`,
  };
}

/* ------------------------------------------------------------------ */
/* Attack investigation (related events, facts vs hypotheses)          */
/* ------------------------------------------------------------------ */

export interface InvestigationNode {
  id: string;
  kind: 'policy' | 'user' | 'sender' | 'transaction' | 'event' | 'rejection-code' | 'alert';
  label: string;
  detail: string;
}

export interface InvestigationEdge {
  from: string;
  to: string;
  relation: string;
}

export interface TimelineEntry {
  timestamp: bigint;
  label: string;
  detail: string;
  severity: 'info' | 'warning' | 'critical';
  source: IntelSourceKind;
}

export const INVESTIGATION_NODE_CAP = 120;
export const INVESTIGATION_EDGE_CAP = 240;
export const INVESTIGATION_TIMELINE_CAP = 200;

export interface Investigation {
  available: boolean;
  /** Counts omitted by the node/edge/timeline caps (0 = complete).
   *  Omission is disclosed, never silent. */
  truncated?: { nodesOmitted: number; edgesOmitted: number; timelineOmitted: number };
  unavailableReason?: string;
  unavailableSources: string[];
  nodes: InvestigationNode[];
  edges: InvestigationEdge[];
  timeline: TimelineEntry[];
  /** Statements directly supported by the loaded records. */
  facts: string[];
  /** Labelled possibilities — NOT established by the records. */
  hypotheses: string[];
  evidence: EvidenceRef[];
}

/**
 * Correlate ONLY the records already loaded (history, security
 * events, detector alerts). This is a presentation-level grouping by
 * shared policy / sender / rejection code — the S2 attack-correlation
 * core, when wired, replaces/augments this via the same shape.
 */
export function buildInvestigation(ctx: IntelligenceContext): Investigation {
  const s = src(ctx);
  const intel = ctx.intel;
  const empty: Investigation = {
    available: false,
    unavailableSources: [],
    nodes: [],
    edges: [],
    timeline: [],
    facts: [],
    hypotheses: [],
    evidence: [],
  };
  if (!intel) {
    return { ...empty, unavailableReason: 'sponsor intelligence not loaded', unavailableSources: ['sponsor intelligence'] };
  }
  const unavailableSources: string[] = [];
  const nodes = new Map<string, InvestigationNode>();
  const edges: InvestigationEdge[] = [];
  const timeline: TimelineEntry[] = [];
  const facts: string[] = [];
  const hypotheses: string[] = [];
  const evidence: EvidenceRef[] = [];

  const policyNodeId = `policy:${intel.policyId}`;
  nodes.set(policyNodeId, {
    id: policyNodeId,
    kind: 'policy',
    label: `Policy ${intel.policyId.slice(0, 18)}…`,
    detail: ctx.policy
      ? `status ${ctx.policy.policy.status} · sponsor ${ctx.policy.policy.sponsor}`
      : 'policy inspection not loaded',
  });
  const userNodeId = `user:${intel.user}`;
  nodes.set(userNodeId, {
    id: userNodeId,
    kind: 'user',
    label: `Queried user ${intel.user.slice(0, 10)}…`,
    detail: intel.user,
  });
  edges.push({ from: userNodeId, to: policyNodeId, relation: 'inspected under' });

  const codeCounts = new Map<string, number>();
  let anySource = false;

  if (intel.history.unavailableReason) {
    unavailableSources.push(`history: ${sanitizeEvidenceText(intel.history.unavailableReason, 160)}`);
  } else {
    anySource = true;
    let chargedOnchain = 0n;
    for (const t of intel.history.items) {
      const txId = `tx:${t.userOpHash}`;
      nodes.set(txId, {
        id: txId,
        kind: 'transaction',
        label: `${t.userOpHash.slice(0, 18)}…`,
        detail: `${t.status} · sponsor cost ${formatWei(t.totalCostWei)} · ${formatTimestamp(t.timestamp)}`,
      });
      edges.push({ from: txId, to: policyNodeId, relation: 'sponsored under' });
      const senderId = `sender:${t.sender}`;
      if (!nodes.has(senderId)) {
        nodes.set(senderId, { id: senderId, kind: 'sender', label: `Sender ${t.sender.slice(0, 10)}…`, detail: t.sender });
      }
      edges.push({ from: senderId, to: txId, relation: 'submitted' });
      if (t.rejectionCode) {
        codeCounts.set(t.rejectionCode, (codeCounts.get(t.rejectionCode) ?? 0) + 1);
        const codeId = `code:${t.rejectionCode}`;
        if (!nodes.has(codeId)) {
          nodes.set(codeId, { id: codeId, kind: 'rejection-code', label: t.rejectionCode, detail: 'typed rejection code (src/rejections.ts)' });
        }
        edges.push({ from: txId, to: codeId, relation: 'rejected with' });
      }
      if (t.status === 'rejected-onchain' || t.status === 'reverted') chargedOnchain += t.totalCostWei;
      timeline.push({
        timestamp: t.timestamp,
        label: `UserOp ${t.status}`,
        detail: `${t.userOpHash.slice(0, 18)}…${t.rejectionCode ? ` · ${t.rejectionCode}` : ''} · sponsor cost ${formatWei(t.totalCostWei)}`,
        severity: t.status === 'included' ? 'info' : t.status === 'rejected-preflight' ? 'warning' : 'critical',
        source: s,
      });
    }
    facts.push(
      `${intel.history.items.length} UserOperation(s) in the available history window; ` +
      `on-chain reverts charged the sponsor ${formatWei(chargedOnchain)} in total.`,
    );
    evidence.push({
      label: 'History window',
      source: s,
      detail: `${intel.history.items.length} record(s) from the adapter${ctx.source === 'demo' ? ' (DEMO samples)' : ''}`,
    });
  }

  if (intel.securityEvents.unavailableReason) {
    unavailableSources.push(`security events: ${sanitizeEvidenceText(intel.securityEvents.unavailableReason, 160)}`);
  } else {
    anySource = true;
    for (const e of intel.securityEvents.items) {
      const evId = `event:${e.id}`;
      nodes.set(evId, {
        id: evId,
        kind: 'event',
        label: sanitizeEvidenceText(e.title, 80),
        detail: `${e.kind} · ${e.severity} · ${formatTimestamp(e.timestamp)}`,
      });
      edges.push({ from: evId, to: policyNodeId, relation: 'recorded for' });
      if (e.rejectionCode) {
        codeCounts.set(e.rejectionCode, (codeCounts.get(e.rejectionCode) ?? 0) + 1);
        const codeId = `code:${e.rejectionCode}`;
        if (!nodes.has(codeId)) {
          nodes.set(codeId, { id: codeId, kind: 'rejection-code', label: e.rejectionCode, detail: 'typed rejection code (src/rejections.ts)' });
        }
        edges.push({ from: evId, to: codeId, relation: 'carries code' });
      }
      timeline.push({
        timestamp: e.timestamp,
        label: sanitizeEvidenceText(e.title, 120),
        detail: sanitizeEvidenceText(e.detail),
        severity: e.severity,
        source: s,
      });
    }
    facts.push(`${intel.securityEvents.items.length} security event(s) in the available window.`);
  }

  if (intel.detectorAlerts.unavailableReason) {
    unavailableSources.push(`detector alerts: ${sanitizeEvidenceText(intel.detectorAlerts.unavailableReason, 160)}`);
  } else {
    anySource = true;
    for (const a of intel.detectorAlerts.items) {
      const alId = `alert:${a.id}`;
      nodes.set(alId, {
        id: alId,
        kind: 'alert',
        label: sanitizeEvidenceText(a.title, 80),
        detail: `${a.type} · ${a.severity} · ${formatTimestamp(a.timestamp)}`,
      });
      edges.push({ from: alId, to: policyNodeId, relation: 'alert for' });
      timeline.push({
        timestamp: a.timestamp,
        label: sanitizeEvidenceText(a.title, 120),
        detail: sanitizeEvidenceText(a.detail),
        severity: a.severity,
        source: s,
      });
    }
    facts.push(`${intel.detectorAlerts.items.length} detector alert(s) in the available window${ctx.source === 'demo' ? ' (DEMO samples)' : ''}.`);
  }

  if (ctx.detectorFeed) {
    const feed = ctx.detectorFeed;
    if (feed.status === 'live' && feed.window) {
      anySource = true;
      facts.push(
        `Live detector feed observed ${feed.counts.total} event(s) in blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()} ` +
        `(${feed.counts.settled} settled, ${feed.counts.failed} failed, ${feed.counts.fallback} fallback, ${feed.counts.security} security) via read-only log scan.`,
      );
      evidence.push({
        label: 'Live detector feed window',
        source: 'live',
        detail: `blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()} · ${feed.window.queries} log queries · schema ai-intelligence/1 · advisory only`,
      });
      for (const e of feed.events) {
        if (e.timestamp === null || e.severity === 'info') continue;
        timeline.push({
          timestamp: e.timestamp,
          label: `${e.name} (live feed)`,
          detail: `block ${e.blockNumber.toString()} · tx ${e.txHash ? `${e.txHash.slice(0, 18)}…` : 'UNKNOWN'} · ${e.role}`,
          severity: e.severity,
          source: 'live',
        });
      }
      for (const p of feed.partialErrors) unavailableSources.push(`detector feed partial: ${sanitizeEvidenceText(p, 160)}`);
    } else if (feed.unavailableReason) {
      unavailableSources.push(`detector feed: ${sanitizeEvidenceText(feed.unavailableReason, 200)}`);
    }
  }

  if (intel.fallbackEvents.unavailableReason) {
    unavailableSources.push(`D2 fallback events: ${sanitizeEvidenceText(intel.fallbackEvents.unavailableReason, 160)}`);
  }

  for (const [code, count] of codeCounts) {
    if (count >= 2) {
      hypotheses.push(
        `HYPOTHESIS (not established): ${code} appears ${count} times in the loaded records. ` +
        `That is consistent with repeated probing, a misconfigured client, or a legitimate user hitting the same boundary — ` +
        `the loaded records alone cannot distinguish these.`,
      );
    }
  }
  if (hypotheses.length === 0 && anySource) {
    hypotheses.push('No repeated-pattern hypothesis is supported by the loaded records; none is invented.');
  }

  timeline.sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0));

  // Bounded rendering: cap nodes/edges/timeline so a large history
  // cannot produce an unbounded DOM. Policy/user nodes are inserted
  // first and always kept; edges survive only between kept nodes;
  // the timeline keeps the most recent entries. Omission counts are
  // disclosed in `truncated` and in facts — never silent.
  const allNodes = [...nodes.values()];
  const keptNodes = allNodes.slice(0, INVESTIGATION_NODE_CAP);
  const keptIds = new Set(keptNodes.map((n) => n.id));
  const keptEdges = edges
    .filter((e) => keptIds.has(e.from) && keptIds.has(e.to))
    .slice(0, INVESTIGATION_EDGE_CAP);
  const keptTimeline = timeline.slice(-INVESTIGATION_TIMELINE_CAP);
  const truncated = {
    nodesOmitted: allNodes.length - keptNodes.length,
    edgesOmitted: edges.length - keptEdges.length,
    timelineOmitted: timeline.length - keptTimeline.length,
  };
  if (truncated.nodesOmitted + truncated.edgesOmitted + truncated.timelineOmitted > 0) {
    facts.push(
      `Investigation view truncated for bounded rendering: ${truncated.nodesOmitted} node(s), ` +
      `${truncated.edgesOmitted} relation(s), ${truncated.timelineOmitted} timeline entr(ies) omitted ` +
      `(caps ${INVESTIGATION_NODE_CAP}/${INVESTIGATION_EDGE_CAP}/${INVESTIGATION_TIMELINE_CAP}); ` +
      `counts above cover the full loaded window.`,
    );
  }

  return {
    available: anySource,
    truncated,
    ...(anySource
      ? {}
      : { unavailableReason: 'no history, security-event, or detector source has data in this environment — there is nothing to correlate, and no incident is fabricated' }),
    unavailableSources,
    nodes: keptNodes,
    edges: keptEdges,
    timeline: keptTimeline,
    facts,
    hypotheses,
    evidence,
  };
}

/** Exportable incident report (Markdown). Facts and hypotheses stay
 *  separated; unavailable sources are named; recommend-only footer. */
export function buildIncidentReport(
  ctx: IntelligenceContext,
  investigation: Investigation,
  signals: RiskSignal[],
  generatedAtIso: string,
): string {
  const esc = (t: string) => sanitizeEvidenceText(t, 500).replace(/\|/g, '\\|');
  const lines: string[] = [];
  lines.push('# GasPass incident report (deterministic, evidence-linked)');
  lines.push('');
  lines.push(`- Generated: ${esc(generatedAtIso)}`);
  lines.push(`- Environment: ${ctx.source === 'demo' ? 'DEMO — sample data, not observed on any chain' : 'LIVE — adapter chain reads this refresh'}`);
  lines.push(`- Policy: ${ctx.intel ? ctx.intel.policyId : 'UNKNOWN (not loaded)'}`);
  lines.push(`- Queried user: ${ctx.intel ? ctx.intel.user : 'UNKNOWN (not loaded)'}`);
  lines.push('- Engine: deterministic rule derivations over adapter data. No LLM was connected; no transaction was sent; nothing was signed, transferred, frozen, or changed.');
  lines.push('');
  lines.push(`Score basis: ${SCORE_BASIS_LABEL}. Confidence basis: ${CONFIDENCE_BASIS_LABEL}.`);
  lines.push('');
  lines.push('## Risk signals');
  for (const sig of signals) {
    lines.push(`- **${esc(sig.title)}** — ${sig.level.toUpperCase()} (confidence ${sig.confidence}): ${esc(sig.summary)}`);
    for (const ev of sig.evidence) lines.push(`  - evidence [${ev.source}] ${esc(ev.label)}: ${esc(ev.detail)}`);
    if (sig.confidenceCapReason) lines.push(`  - ${esc(sig.confidenceCapReason)}`);
    if (sig.recommendation) lines.push(`  - recommendation (owner action, not taken here): ${esc(sig.recommendation)}`);
  }
  lines.push('');
  lines.push('## Prioritized next checks (severity-sorted, recommend-only)');
  const nextChecks = prioritizedRecommendations(signals);
  if (nextChecks.length === 0) lines.push('- None — no elevated-or-worse signal carries a recommendation.');
  for (const c of nextChecks) lines.push(`- ${esc(c)}`);
  lines.push('');
  lines.push('## Facts (supported by loaded records)');
  if (investigation.facts.length === 0) lines.push('- None — no records were available.');
  for (const f of investigation.facts) lines.push(`- ${esc(f)}`);
  lines.push('');
  lines.push('## Hypotheses (NOT established)');
  if (investigation.hypotheses.length === 0) lines.push('- None.');
  for (const h of investigation.hypotheses) lines.push(`- ${esc(h)}`);
  lines.push('');
  lines.push('## Timeline');
  if (investigation.timeline.length === 0) lines.push('- No timeline entries available.');
  for (const t of investigation.timeline) {
    lines.push(`- ${formatTimestamp(t.timestamp)} [${t.severity}] [${t.source}] ${esc(t.label)} — ${esc(t.detail)}`);
  }
  lines.push('');
  lines.push('## Unavailable sources');
  if (investigation.unavailableSources.length === 0) lines.push('- None.');
  for (const u of investigation.unavailableSources) lines.push(`- ${esc(u)}`);
  lines.push('');
  lines.push('Recommend-only report. Verify hashes in the Transaction Explorer / explorer before acting.');
  return lines.join('\n');
}
