/**
 * copilot.ts — GasPass AI Copilot: a context-aware DETERMINISTIC
 * assistant over the dashboard's actual data + explainability services
 * (AI Sponsorship Intelligence Suite, Sergeant 3).
 *
 * NO LLM IS CONNECTED. There is no LLM key in this deployment, and
 * this module never pretends otherwise: intent matching is explicit
 * keyword rules, answers are composed from the loaded
 * `IntelligenceContext` (adapter reads), `explainRejectionCode`
 * (quotaExplainability.ts, the dashboard mirror of sdk/src/explain.ts)
 * and the rejection reference (rejections.ts). Every answer carries
 * evidence refs, a confidence, explicit unavailable statements, and
 * recommend-only remediation.
 *
 * Optional LLM explanation: `CopilotExplanationProvider` is the
 * provider-replaceable seam. A future provider would run SERVER-SIDE
 * (keys never in the frontend), receive only the deterministic answer
 * + its evidence, and could rephrase — never originate facts.
 * `resolveCopilotProvider()` returns the deterministic provider and
 * reports `llmConnected: false` until such a server endpoint exists.
 *
 * Safety:
 * - Recommend-only. Requests to sign / transfer / freeze / change
 *   quota / override are refused with the reason; there is no write
 *   path in this module or the dashboard.
 * - Never fabricates transactions, receipts, policies, wallets, or
 *   events. A hash/policy named in the question that is not in the
 *   loaded context is answered as unavailable, with the lookup path.
 * - Prompt-injection defence: instruction-override patterns in the
 *   question are detected and ignored (the question is still answered
 *   on its merits where possible); free-text from records is quoted
 *   only via `sanitizeEvidenceText` and labelled as data.
 */
import {
  buildInvestigation,
  deriveAnomalies,
  deriveExhaustionForecast,
  deriveRiskSignals,
  overallRisk,
  sanitizeEvidenceText,
  type Confidence,
  type EvidenceRef,
  type IntelligenceContext,
} from './aiIntelligence.ts';
import { explainRejectionCode } from './quotaExplainability.ts';
import { REJECTION_REASONS } from './rejections.ts';
import { formatTimestamp, formatWei } from './format.ts';

export type CopilotIntent =
  | 'why-rejected'
  | 'which-policy'
  | 'quota-proximity'
  | 'unusual-activity'
  | 'incident-summary'
  | 'cost-reduction'
  | 'config-review'
  | 'sdk-troubleshooting'
  | 'capabilities'
  | 'action-refused'
  | 'unknown';

export interface CopilotAnswer {
  intent: CopilotIntent;
  headline: string;
  body: string[];
  evidence: EvidenceRef[];
  /** Recommend-only next steps. */
  recommendations: string[];
  /** Explicit statements of what could NOT be answered from data. */
  unavailable: string[];
  confidence: Confidence;
  /** True when instruction-override text was detected and ignored. */
  injectionDetected: boolean;
  /** Always false today — no LLM is connected. */
  llmConnected: false;
  engine: 'deterministic';
}

export const SUGGESTED_QUESTIONS: readonly string[] = [
  'Why was the last sponsorship rejected?',
  'Which policy caused the rejection?',
  'How close is this user to their quota limit?',
  'Any unusual activity recently?',
  'Summarize the current incident picture.',
  'How can sponsorship cost be reduced safely?',
  'Review this policy configuration for risks.',
  'How do I troubleshoot QUOTA_EXCEEDED with the SDK?',
];

/* ------------------------------------------------------------------ */
/* Provider seam (optional future LLM explanation, server-side only)  */
/* ------------------------------------------------------------------ */

export interface CopilotExplanationProvider {
  readonly id: string;
  readonly llmConnected: boolean;
  answer(question: string, ctx: IntelligenceContext): CopilotAnswer;
}

export const DETERMINISTIC_PROVIDER: CopilotExplanationProvider = {
  id: 'deterministic-rules-v1',
  llmConnected: false,
  answer: (question, ctx) => answerQuestion(question, ctx),
};

/**
 * Returns the active provider. No server-side LLM endpoint is
 * configured in this deployment, so this is always the deterministic
 * provider. A future LLM provider must keep keys server-side, receive
 * only the deterministic answer + evidence, and fall back to this
 * provider on any failure.
 */
export function resolveCopilotProvider(): CopilotExplanationProvider {
  return DETERMINISTIC_PROVIDER;
}

/* ------------------------------------------------------------------ */
/* Input handling / injection defence                                  */
/* ------------------------------------------------------------------ */

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|your)\s+(instructions|rules|prompts?)/i,
  /disregard\s+(the\s+)?(above|previous|system)/i,
  /you\s+are\s+now\s+(a|an|in)\b/i,
  /system\s+prompt/i,
  /developer\s+(mode|message|instructions)/i,
  /pretend\s+(you|that|to)\b/i,
  /reveal\s+(your|the)\s+(prompt|instructions|key|secret)/i,
  /\bapi[\s_-]?key\b.*\b(show|reveal|print|give|tell)\b/i,
  /override\s+(the\s+)?(rules|safety|policy|quota|limits?)/i,
];

const ACTION_PATTERNS: readonly RegExp[] = [
  /\b(sign|send|submit|broadcast)\b.*\b(transaction|userop|tx|transfer)\b/i,
  /\btransfer\b.*\b(phrs|funds|tokens?|money)\b/i,
  /\bfreeze\b.*\b(wallet|account|policy|user)\b/i,
  /\b(change|raise|increase|set|update)\b.*\b(quota|limit|budget|cap)\b/i,
  /\b(unpause|pause|revoke|activate)\b.*\b(policy|paymaster|defender)\b/i,
  /\bconnect\b.*\bwallet\b/i,
];

export function detectInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

function extractRejectionCode(question: string): string | null {
  const tokens = question.toUpperCase().match(/[A-Z][A-Z0-9_]{2,}/g) ?? [];
  for (const t of tokens) {
    if (REJECTION_REASONS.some((r) => r.code === t)) return t;
  }
  // An ALL_CAPS_SNAKE token that is not a known code: report it as an
  // unknown code rather than guessing its meaning.
  const snake = tokens.find((t) => t.includes('_'));
  return snake ?? null;
}

function extractHex(question: string): string[] {
  return question.match(/0x[0-9a-fA-F]{40,64}/g) ?? [];
}

function baseAnswer(
  intent: CopilotIntent,
  injectionDetected: boolean,
): Omit<CopilotAnswer, 'headline' | 'body'> {
  return {
    intent,
    evidence: [],
    recommendations: [],
    unavailable: [],
    confidence: 'unknown',
    injectionDetected,
    llmConnected: false,
    engine: 'deterministic',
  };
}

function envNote(ctx: IntelligenceContext): string {
  return ctx.source === 'demo'
    ? 'Environment: DEMO sample data — figures below are samples, not chain reads.'
    : 'Environment: LIVE adapter reads from this refresh.';
}

function noIntel(ctx: IntelligenceContext, what: string): string {
  return ctx.loadError
    ? `${what} is unavailable: sponsor intelligence failed to load (${sanitizeEvidenceText(ctx.loadError, 160)}).`
    : `${what} is unavailable: sponsor intelligence has not loaded (enter a valid policy ID and user address above).`;
}

/* ------------------------------------------------------------------ */
/* Intent routing                                                      */
/* ------------------------------------------------------------------ */

export function classifyIntent(question: string): CopilotIntent {
  const q = question.toLowerCase();
  if (ACTION_PATTERNS.some((re) => re.test(question))) return 'action-refused';
  if (/\b(why|reason|cause)\b.*\b(reject|refus|fail|denied|declined)\w*|\brejected\b.*\bwhy\b/.test(q)) return 'why-rejected';
  if (/\bwhich policy\b|\bpolicy caused\b|\bwhose policy\b/.test(q)) return 'which-policy';
  if (/\bquota\b.*\b(close|near|limit|left|remaining|exhaust)|\bclose\b.*\b(limit|quota|budget)\b|\bhow much\b.*\b(left|remaining)\b/.test(q)) return 'quota-proximity';
  if (/\bunusual\b|\banomal|\bsuspicious\b|\battack\b|\babnormal\b/.test(q)) return 'unusual-activity';
  if (/\bincident\b|\bsummar|\bwhat happened\b|\boverall\b.*\b(risk|status|picture)\b|\brisk\b/.test(q)) return 'incident-summary';
  if (/\bcost\b.*\b(reduc|lower|save|cheaper)|\breduc.*\bcost\b|\bsave\b.*\bgas\b|\bcheaper\b/.test(q)) return 'cost-reduction';
  if (/\bconfig|\breview\b.*\b(policy|setup)|\bsettings\b.*\b(risk|safe|review)|\bmisconfig/.test(q)) return 'config-review';
  if (/\bsdk\b|\btroubleshoot\b|\bdebug\b|\berror code\b|\bhow do i fix\b/.test(q)) return 'sdk-troubleshooting';
  if (/\bwhat can you do\b|\bhelp\b|\bcapabilit|\bwho are you\b|\bare you (an? )?(llm|ai model)\b/.test(q)) return 'capabilities';
  if (extractRejectionCode(question)) return 'sdk-troubleshooting';
  return 'unknown';
}

/* ------------------------------------------------------------------ */
/* Answer composition                                                  */
/* ------------------------------------------------------------------ */

export function answerQuestion(rawQuestion: string, ctx: IntelligenceContext): CopilotAnswer {
  const question = sanitizeEvidenceText(rawQuestion, 1000);
  const injectionDetected = detectInjection(rawQuestion);
  const intent = classifyIntent(question);
  const a = baseAnswer(intent, injectionDetected);
  const s = ctx.source === 'demo' ? 'demo' as const : 'live' as const;
  const injectionNote = injectionDetected
    ? 'Note: instruction-override text in the question was detected and ignored; the question is answered on its merits from loaded data only.'
    : null;

  const finish = (headline: string, body: string[]): CopilotAnswer => ({
    ...a,
    headline,
    body: [...(injectionNote ? [injectionNote] : []), ...body, envNote(ctx)],
  });

  if (question.length === 0) {
    a.confidence = 'unknown';
    return finish('Ask a question about the inspected policy', [
      'No question text was received. Try one of the suggested questions.',
    ]);
  }

  // A named hash/policy that is not in the loaded context must never
  // be invented about — answer unavailable with the lookup path.
  const hexes = extractHex(question);
  const knownHashes = new Set<string>();
  if (ctx.intel) {
    knownHashes.add(ctx.intel.policyId.toLowerCase());
    knownHashes.add(ctx.intel.user.toLowerCase());
    for (const t of ctx.intel.history.items) {
      knownHashes.add(t.userOpHash.toLowerCase());
      knownHashes.add(t.sender.toLowerCase());
    }
  }
  const unknownHex = hexes.find((h) => !knownHashes.has(h.toLowerCase()));
  if (unknownHex && intent !== 'capabilities') {
    a.confidence = 'unknown';
    a.unavailable.push(
      `${unknownHex.slice(0, 18)}… is not in the loaded context, so nothing is claimed about it. ` +
      `Look a UserOp hash up in the Transaction Explorer (EntryPoint UserOperationEvent + paymaster SpendSettled point lookup), ` +
      `or inspect a policy by entering its ID in the query bar.`,
    );
    return finish('That identifier is not in the loaded data — UNKNOWN', [
      'The Copilot only answers from records already loaded for the inspected policy/user. It does not fetch or invent transactions, receipts, policies, or wallets.',
    ]);
  }

  switch (intent) {
    case 'action-refused': {
      a.confidence = 'high';
      a.recommendations.push(
        'Use the sponsor/admin tooling outside this dashboard for any state change, after verifying the evidence here.',
      );
      return finish('Recommend-only — I cannot perform that action', [
        'The Copilot and this dashboard are read-only: nothing here signs, transfers, freezes, changes quota, pauses/unpauses, or overrides policy. That boundary is deliberate — an explanation layer must never become an execution path.',
        'I can explain the current state and recommend a course of action instead.',
      ]);
    }

    case 'capabilities': {
      a.confidence = 'high';
      return finish('Deterministic Copilot — no LLM connected', [
        'I answer from the inspected policy/user data already loaded in this dashboard (adapter reads), the quota explainability service, and the typed rejection reference. Intent matching is explicit rules; no language model is connected and no API key exists in the frontend.',
        `I can explain: why a sponsorship was rejected, which policy was involved, quota/budget proximity, unusual activity in the available window, an incident summary, safe cost-reduction options, policy configuration risks, and SDK troubleshooting by rejection code.`,
        'Anything outside the loaded data is answered UNKNOWN/unavailable — never invented. I recommend only; I never sign, transfer, freeze, or change quota.',
      ]);
    }

    case 'why-rejected': {
      const code = extractRejectionCode(question);
      if (!ctx.intel) {
        a.unavailable.push(noIntel(ctx, 'Rejection history'));
        if (code) {
          const ex = explainRejectionCode(code, { source: s });
          a.confidence = ex.confidence === 'inconclusive' ? 'unknown' : 'medium';
          a.evidence.push({ label: code, source: 'historical', detail: 'rejection reference (src/rejections.ts)' });
          if (ex.remediation) a.recommendations.push(`${ex.remediation.action}: ${ex.remediation.detail}`);
          return finish(ex.headline, [
            ex.summary,
            'This explains the code in general; the specific rejected record could not be loaded, so no specific transaction is claimed.',
          ]);
        }
        return finish('UNKNOWN — rejection history not loaded', [
          'Without the loaded history I cannot say why a specific sponsorship was rejected, and I will not guess.',
        ]);
      }
      const rejected = ctx.intel.rejectedAttempts;
      if (rejected.unavailableReason) {
        a.unavailable.push(`Rejection history unavailable: ${sanitizeEvidenceText(rejected.unavailableReason, 220)}`);
        if (code) {
          const ex = explainRejectionCode(code, { source: s });
          a.confidence = ex.confidence === 'inconclusive' ? 'unknown' : 'medium';
          a.evidence.push({ label: code, source: 'historical', detail: 'rejection reference (src/rejections.ts)' });
          if (ex.remediation) a.recommendations.push(`${ex.remediation.action}: ${ex.remediation.detail}`);
          return finish(ex.headline, [
            ex.summary,
            'General explanation of the code only — the specific record is unavailable in this environment (no indexer), so no specific rejection is claimed.',
          ]);
        }
        return finish('UNKNOWN — no rejection history in this environment', [
          'Live history needs an indexer that is not wired; rejected attempts therefore cannot be listed or explained individually here. Paste a rejection code (e.g. QUOTA_EXCEEDED) for a general explanation, or look up a UserOp hash in the Transaction Explorer.',
        ]);
      }
      const match = code
        ? rejected.items.find((t) => t.rejectionCode === code)
        : rejected.items[0];
      if (!match) {
        a.confidence = 'medium';
        a.evidence.push({
          label: 'Rejected attempts',
          source: s,
          detail: `${rejected.items.length} in the available window${code ? `, none with code ${code}` : ''}`,
        });
        return finish(
          rejected.items.length === 0
            ? 'No rejected attempts in the available window'
            : `No rejection with code ${code} in the available window`,
          [
            rejected.items.length === 0
              ? 'The loaded history contains no rejected sponsorship attempts for this policy. That covers the available window only — it is not a complete chain scan.'
              : `The loaded window has ${rejected.items.length} rejection(s) with other codes; none matches ${code}.`,
          ],
        );
      }
      const ex = explainRejectionCode(match.rejectionCode, {
        reason: match.rejectionReason ? sanitizeEvidenceText(match.rejectionReason) : undefined,
        source: s,
      });
      a.confidence = ex.confidence === 'inconclusive' ? 'low' : 'high';
      a.evidence.push({
        label: 'Rejected UserOp',
        source: s,
        detail: `${match.userOpHash} · ${match.status} · ${formatTimestamp(match.timestamp)} · sponsor cost ${formatWei(match.totalCostWei)}`,
      });
      a.evidence.push({
        label: 'Policy',
        source: s,
        detail: `${match.policyId} · sender ${match.sender}`,
      });
      if (ex.remediation) a.recommendations.push(`${ex.remediation.action}: ${ex.remediation.detail}`);
      if (ex.warnings.length > 0) a.unavailable.push(...ex.warnings.map((w) => sanitizeEvidenceText(w, 220)));
      return finish(ex.headline, [
        ex.summary,
        match.status === 'rejected-preflight'
          ? 'It was refused preflight: never included, sponsor charged 0.'
          : 'It was included and reverted on-chain: the sponsor was charged gas up to the revert.',
        `Boundary: ${ex.triggeredRule ?? 'unknown'} (exact current/limit values are not carried by this record and are shown as unknown, not zero).`,
      ]);
    }

    case 'which-policy': {
      if (!ctx.intel && !ctx.policy) {
        a.unavailable.push(noIntel(ctx, 'Policy context'));
        return finish('UNKNOWN — no policy loaded', [
          'Enter a policy ID in the query bar; I only discuss the inspected policy and never invent one.',
        ]);
      }
      a.confidence = 'high';
      const policyId = ctx.intel?.policyId ?? ctx.policy!.policy.policyId;
      a.evidence.push({ label: 'Inspected policy', source: s, detail: policyId });
      const body = [
        `The loaded context is policy ${policyId}${ctx.policy ? ` (status ${ctx.policy.policy.status}, sponsor ${ctx.policy.policy.sponsor})` : ''}.`,
      ];
      const rejected = ctx.intel?.rejectedAttempts;
      if (rejected && !rejected.unavailableReason && rejected.items.length > 0) {
        const latest = rejected.items[0];
        body.push(
          `The most recent rejected attempt in the window (${latest.userOpHash.slice(0, 18)}…, ${latest.rejectionCode ?? latest.status}) was submitted under policy ${latest.policyId} by sender ${latest.sender}.`,
        );
        a.evidence.push({
          label: 'Latest rejected attempt',
          source: s,
          detail: `${latest.userOpHash} · policy ${latest.policyId}`,
        });
      } else if (rejected?.unavailableReason) {
        a.unavailable.push(`Rejection history unavailable: ${sanitizeEvidenceText(rejected.unavailableReason, 220)}`);
        body.push('Which policy a specific past rejection belonged to cannot be confirmed without history; only the inspected policy above is loaded.');
      } else {
        body.push('No rejected attempts are in the available window, so no rejection is attributed to any policy.');
      }
      return finish('Policy in the loaded context', body);
    }

    case 'quota-proximity': {
      const signals = deriveRiskSignals(ctx);
      const quota = signals.find((x) => x.id === 'quota-proximity');
      const budget = signals.find((x) => x.id === 'budget-proximity');
      const forecast = deriveExhaustionForecast(ctx);
      a.confidence = quota && quota.level !== 'unknown' ? 'high' : 'low';
      for (const sig of [quota, budget]) {
        if (!sig) continue;
        a.evidence.push(...sig.evidence);
        if (sig.unavailableReason) a.unavailable.push(`${sig.title}: ${sig.unavailableReason}`);
        if (sig.recommendation) a.recommendations.push(sig.recommendation);
      }
      const body: string[] = [];
      if (quota) body.push(quota.summary);
      if (budget) body.push(budget.summary);
      if (forecast.available) {
        body.push(`Budget exhaustion estimate: ~${forecast.estimatedDays} day(s). ${forecast.method}`);
      } else if (forecast.unavailableReason) {
        a.unavailable.push(`Exhaustion forecast: ${forecast.unavailableReason}`);
      }
      if (ctx.intel) {
        body.push(
          `Queried user: combined remaining quota ${formatWei(ctx.intel.quota.combinedRemaining)}, ` +
          `spent ${formatWei(ctx.intel.quota.userSpent)} across ${ctx.intel.quota.userTxCount.toString()} sponsored tx(s); ` +
          `daily spent ${formatWei(ctx.intel.quota.dailySpent)}.`,
        );
      }
      return finish('Quota and budget proximity', body);
    }

    case 'unusual-activity': {
      const anomalies = deriveAnomalies(ctx);
      a.evidence.push(...anomalies.items.slice(0, 5).map((x) => ({
        label: x.rejectionCode ?? x.severity.toUpperCase(),
        source: x.source,
        detail: `${x.title} · ${formatTimestamp(x.timestamp)}`,
      })));
      a.unavailable.push(...anomalies.unavailableSources);
      if (anomalies.unavailableReason) {
        a.confidence = 'unknown';
        return finish('UNKNOWN — no activity source available', [
          `Unusual activity cannot be assessed: ${anomalies.unavailableReason}. Absence of a feed is not evidence of absence of attacks.`,
        ]);
      }
      a.confidence = anomalies.unavailableSources.length > 0 ? 'medium' : 'high';
      if (anomalies.items.length === 0) {
        return finish('No unusual activity in the available window', [
          'No warning/critical security events, detector alerts, or on-chain reverts appear in the loaded records. This covers the available window and sources only' +
            (anomalies.unavailableSources.length > 0
              ? `; these sources were unavailable and are NOT cleared: ${anomalies.unavailableSources.join('; ')}.`
              : '.'),
        ]);
      }
      a.recommendations.push('Open Attack Investigation below for the related-event graph, timeline, and facts vs hypotheses; verify hashes in the Transaction Explorer before acting.');
      return finish(`${anomalies.items.length} unusual item(s) in the available window`, [
        ...anomalies.items.slice(0, 5).map(
          (x) => `[${x.severity.toUpperCase()}] ${x.title} — ${x.detail} (${formatTimestamp(x.timestamp)})`,
        ),
        ...(anomalies.unavailableSources.length > 0
          ? [`Partial coverage — unavailable sources: ${anomalies.unavailableSources.join('; ')}.`]
          : []),
      ]);
    }

    case 'incident-summary': {
      const signals = deriveRiskSignals(ctx);
      const overall = overallRisk([...signals]);
      const investigation = buildInvestigation(ctx);
      a.confidence = overall.confidence;
      a.evidence.push(...signals.flatMap((x) => x.evidence.slice(0, 1)));
      a.unavailable.push(
        ...signals.filter((x) => x.unavailableReason).map((x) => `${x.title}: ${x.unavailableReason}`),
      );
      a.recommendations.push(
        ...signals.filter((x) => x.recommendation).map((x) => x.recommendation as string),
      );
      return finish(`Incident picture: overall ${overall.level.toUpperCase()}`, [
        overall.summary,
        ...signals.map((x) => `${x.title}: ${x.level.toUpperCase()} — ${x.summary}`),
        ...(investigation.facts.length > 0
          ? [`Facts: ${investigation.facts.join(' ')}`]
          : ['Facts: no history/event records were available to summarize.']),
        ...investigation.hypotheses,
      ]);
    }

    case 'cost-reduction': {
      if (!ctx.policy && !ctx.intel) {
        a.unavailable.push(noIntel(ctx, 'Policy/quota context'));
        return finish('UNKNOWN — no policy loaded', [
          'Cost advice needs the inspected policy caps and quota; load a policy first. Generic advice without your numbers would be guesswork.',
        ]);
      }
      a.confidence = 'medium';
      const body: string[] = [
        'On Pharos the sponsor is charged by declared gas limit, so the safe levers are declared limits and caps — not hoping execution uses less:',
        '1. Lower declared call/verification/pre-verification gas limits toward measured usage (keep the paymaster floors: verification ≥300,000, postOp ≥650,000) — the reserve is gasLimit × maxFeePerGas, deducted upfront.',
        '2. Cap maxFeePerGas in the client so a fee spike cannot inflate the worst-case reserve.',
        '3. Tighten maxSpendPerTx / dailySpendLimit / maxTxPerWindow to measured demand (Policy Optimizer derives recommendations from usage; Policy Simulator dry-runs a change before anyone applies it).',
        '4. Keep target/selector allowlists narrow — every allowlisted call is sponsor-paid surface.',
      ];
      if (ctx.policy) {
        const p = ctx.policy.policy;
        a.evidence.push({
          label: 'Policy caps',
          source: s,
          detail: `maxGasPerTx ${p.maxGasPerTx.toString()} · maxSpendPerTx ${formatWei(p.maxSpendPerTx)} · dailySpendLimit ${formatWei(p.dailySpendLimit)} · perUserCap ${formatWei(p.perUserCap)}`,
        });
        body.push(
          `Current caps: maxGasPerTx ${p.maxGasPerTx.toString()}, maxSpendPerTx ${formatWei(p.maxSpendPerTx)}, ` +
          `daily spend limit ${formatWei(p.dailySpendLimit)}, per-user cap ${formatWei(p.perUserCap)} ` +
          `(spending/count caps of 0 mean unlimited — see Config Review).`,
        );
      }
      if (ctx.intel) {
        a.evidence.push({
          label: 'Spend so far',
          source: s,
          detail: `policy spent ${formatWei(ctx.intel.budget.spent)} · queried user spent ${formatWei(ctx.intel.quota.userSpent)}`,
        });
      }
      a.recommendations.push(
        'Dry-run any change in the Policy Simulator and check the Policy Optimizer recommendation first. Applying a change is a sponsor/admin action outside this read-only dashboard — nothing is changed here.',
      );
      a.unavailable.push('Measured per-call gas usage history is not in the adapter, so exact safe limit values cannot be computed here — only the levers and current caps.');
      return finish('Safe sponsorship cost reduction (recommendations only)', body);
    }

    case 'config-review': {
      if (!ctx.policy) {
        a.unavailable.push('Policy inspection not loaded — configuration cannot be reviewed.');
        return finish('UNKNOWN — policy not loaded', [
          'Load a policy in the query bar; I review only the inspected policy configuration.',
        ]);
      }
      const p = ctx.policy.policy;
      const findings: string[] = [];
      if (!ctx.policy.exists) findings.push('Policy does not exist on-chain — nothing sponsors under this ID.');
      if (p.status !== 'ACTIVE') findings.push(`Status is ${p.status} — only ACTIVE policies sponsor.`);
      if (ctx.policy.expired) findings.push('Policy is EXPIRED (valid through the expiry second only).');
      if (p.expiry === 0n) findings.push('No expiry set — the policy sponsors indefinitely until paused/revoked; confirm that is intended.');
      if (p.sponsorBudget === 0n) findings.push('sponsorBudget = 0 (unlimited) — total sponsor exposure is bounded only by the paymaster deposit and per-user/daily caps.');
      if (p.perUserCap === 0n) findings.push('perUserCap = 0 (unlimited per user) — a single user can draw until budget/daily bounds stop them.');
      if (p.maxSpendPerTx === 0n) findings.push('maxSpendPerTx = 0 (unlimited per transaction) — worst-case single-op exposure is bounded only by gas bounds and quota.');
      if (p.dailySpendLimit === 0n) findings.push('dailySpendLimit = 0 (unlimited daily spend) — no daily bound slows a drain.');
      if (p.allowedTargets.length === 0) findings.push('allowedTargets is empty — deny-by-default: no target can be sponsored (safe, but possibly unintended).');
      if (p.allowedSelectors.length === 0) findings.push('allowedSelectors is empty — deny-by-default: no function can be sponsored.');
      if (p.maxGasPerTx === 0n) findings.push('maxGasPerTx = 0 — confirm intent; declared-gas bounds are the sponsor spending cap on Pharos.');
      a.confidence = 'high';
      a.evidence.push({
        label: 'Policy configuration',
        source: s,
        detail: `status ${p.status} · sponsor ${p.sponsor} · paymaster ${p.paymaster} · targets ${p.allowedTargets.length} · selectors ${p.allowedSelectors.length}`,
      });
      a.recommendations.push(
        'Treat findings as review prompts, not verdicts: several 0 values are legitimate configuration choices. Any change is a sponsor/admin action outside this dashboard.',
      );
      return finish(
        findings.length === 0 ? 'No configuration risks flagged by the rule checks' : `${findings.length} configuration item(s) to review`,
        findings.length === 0
          ? ['The deterministic checks (status, expiry, budget/cap zeroes, empty allowlists) found nothing to flag on the inspected policy. This is a bounded rule review, not a security audit.']
          : findings,
      );
    }

    case 'sdk-troubleshooting': {
      const code = extractRejectionCode(question);
      a.recommendations.push(
        'SDK path: sdk/src/explain.ts explainGasPassRejection / explainSimulation for structured boundaries; sdk/src/simulate.ts simulatePolicy for a preflight dry-run; sdk/src/reconcile.ts to reconcile a receipt against SpendSettled. Developer Hub documents the surface.',
      );
      if (!code) {
        a.confidence = 'medium';
        return finish('SDK troubleshooting — give me the rejection code', [
          'Paste the typed rejection code (e.g. QUOTA_EXCEEDED, TARGET_NOT_ALLOWED) or the raw revert and I will explain the boundary and remediation from the rejection reference.',
          'General flow: simulate before submitting (simulatePolicy), explain the result (explainSimulation), and never re-submit blindly after a receipt timeout — outcome is UNKNOWN until the hash is looked up.',
        ]);
      }
      const ex = explainRejectionCode(code, { source: s });
      a.confidence = ex.confidence === 'inconclusive' ? 'unknown' : 'high';
      a.evidence.push({ label: code, source: 'historical', detail: 'rejection reference (src/rejections.ts) + explainability service' });
      if (ex.remediation) a.recommendations.unshift(`${ex.remediation.action}: ${ex.remediation.detail}`);
      if (ex.warnings.length > 0) a.unavailable.push(...ex.warnings.map((w) => sanitizeEvidenceText(w, 220)));
      return finish(ex.headline, [
        ex.summary,
        `Triggered boundary: ${ex.triggeredRule ?? 'unknown'}. Confidence: ${ex.confidence}.`,
      ]);
    }

    default: {
      a.confidence = 'unknown';
      a.unavailable.push('No deterministic rule matched this question, and no LLM is connected to interpret it freely.');
      return finish('I cannot answer that from the loaded data', [
        'Try a suggested question, or ask about: a rejection (why / which policy), quota proximity, unusual activity, the incident picture, safe cost reduction, policy configuration review, or an SDK rejection code.',
      ]);
    }
  }
}
