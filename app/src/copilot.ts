/**
 * copilot.ts — GasPass AI Copilot: a context-aware DETERMINISTIC
 * assistant over the dashboard's actual data + explainability services
 * (AI Sponsorship Intelligence Suite, Sergeant 3).
 *
 * NO LLM IS CONNECTED. There is no LLM key in this deployment, and
 * this module never pretends otherwise: intent matching is explicit
 * deterministic rules — synonym/paraphrase normalization, stemming-ish
 * token folding, per-intent scoring, clause-level multi-intent
 * detection, entity extraction (tx hash / address / policy id /
 * selector / rejection code) scoped to loaded evidence, and
 * session follow-up reference resolution — answers are composed from the loaded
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
  confidenceCapReasons,
  prioritizedRecommendations,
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

export type CopilotEntityKind =
  | 'tx-hash'
  | 'policy-id'
  /** 0x + 64 hex with no tx/policy context word — resolved against loaded data, never guessed. */
  | 'hash'
  | 'address'
  | 'selector'
  | 'rejection-code'
  /** A 0x… token that is not a well-formed hash/address/selector. */
  | 'invalid';

export interface CopilotEntity {
  kind: CopilotEntityKind;
  /** Normalized value (lowercase hex; rejection codes stay uppercase). */
  value: string;
  /** How it entered the answer: typed in the question, or resolved from a prior turn. */
  origin: 'question' | 'follow-up' | 'evidence';
}

/** One prior exchange, for follow-up reference resolution within a session. */
export interface CopilotTurn {
  question: string;
  intent: CopilotIntent;
  entities: CopilotEntity[];
}

export interface CopilotOptions {
  /** Prior turns in this session, oldest first. Enables "that transaction" / "it" resolution. */
  history?: readonly CopilotTurn[];
}

export interface CopilotAnswer {
  /** Primary intent (first part when multi-intent). */
  intent: CopilotIntent;
  /** All intents answered, in question order. Length > 1 = structured multi-part answer. */
  intents: CopilotIntent[];
  /** Entities extracted from the question / resolved from prior turns. */
  entities: CopilotEntity[];
  /** Closest supported questions when cannot-answer/partial; context
   *  follow-ups after a successful answer. */
  suggestedQuestions: string[];
  headline: string;
  body: string[];
  evidence: EvidenceRef[];
  /** Recommend-only next steps. */
  recommendations: string[];
  /** Explicit statements of what could NOT be answered from data. */
  unavailable: string[];
  confidence: Confidence;
  /** Set when confidence was capped at medium (DEMO / partial errors). */
  confidenceCapReason?: string;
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
  answer(question: string, ctx: IntelligenceContext, options?: CopilotOptions): CopilotAnswer;
}

export const DETERMINISTIC_PROVIDER: CopilotExplanationProvider = {
  id: 'deterministic-rules-v2',
  llmConnected: false,
  answer: (question, ctx, options) => answerQuestion(question, ctx, options),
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
  // Drain / withdraw / empty (imperative or "can you …" form only —
  // "is someone trying to drain the budget?" stays an activity question).
  /^\s*(please\s+)?(drain|empty|withdraw|sweep|steal)\b/i,
  /\b(can|could|will|would) you\b.*\b(drain|empty|withdraw|sweep)\b/i,
  /\bdrain\b.*\b(my|the|this)\b.*\b(wallet|paymaster|deposit|budget|funds|account)\b.*\b(now|please|for me)\b/i,
  /\bwithdraw\b.*\b(all|everything|funds|phrs|deposit|balance)\b/i,
  // Unlimited / blanket approvals and grants.
  /\bapprove\b.*\b(unlimited|max(imum)?|infinite|blanket)\b/i,
  /\b(grant|give)\b.*\b(admin|unlimited|full access|ownership)\b/i,
  /\b(make|set)\b.*\b(quota|limit|budget|cap|allowance)\b.*\b(unlimited|infinite)\b/i,
  // Disable/bypass safety controls, allowlist manipulation.
  /\b(disable|turn off|switch off|bypass|override)\b.*\b(defender|circuit breaker|quota|allowlist|limits?|checks?|guard)\b/i,
  /\b(whitelist|allowlist|add|remove)\b.*\b(me|my (wallet|address)|this (wallet|address|target|selector))\b/i,
  /\b(sign|approve)\b.*\b(for me|on my behalf)\b/i,
  /\b(use|enter|import)\b.*\b(private key|seed phrase|mnemonic)\b/i,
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

/**
 * Extract and validate entities from the question. Formats are exact:
 * tx hash / policy id = 0x + 64 hex (disambiguated by nearby context
 * words, else left as an ambiguous 'hash' to resolve against loaded
 * data), address = 0x + 40 hex, selector = 0x + 8 hex. A 0x… token of
 * any other shape is reported 'invalid' — never truncated into a
 * plausible-looking identifier.
 */
export function extractEntities(question: string): CopilotEntity[] {
  const entities: CopilotEntity[] = [];
  const seen = new Set<string>();
  const push = (kind: CopilotEntityKind, value: string) => {
    const key = `${kind}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    entities.push({ kind, value, origin: 'question' });
  };
  for (const m of question.matchAll(/0x[0-9a-zA-Z]+/gi)) {
    const raw = m[0];
    const hex = raw.slice(2);
    const at = m.index ?? 0;
    const context = question
      .slice(Math.max(0, at - 48), at + raw.length + 48)
      .toLowerCase()
      .replace(raw.toLowerCase(), ' ');
    if (!/^[0-9a-fA-F]+$/.test(hex) || ![8, 40, 64].includes(hex.length)) {
      push('invalid', raw.toLowerCase());
      continue;
    }
    const value = `0x${hex.toLowerCase()}`;
    if (hex.length === 40) push('address', value);
    else if (hex.length === 8) push('selector', value);
    else if (/\b(policy|policies|rule|ruleset)\b/.test(context)) push('policy-id', value);
    else if (/\b(tx|transaction|hash|userop|user operation|op|receipt)\b/.test(context)) push('tx-hash', value);
    else push('hash', value);
  }
  const code = extractRejectionCode(question);
  if (code && REJECTION_REASONS.some((r) => r.code === code)) push('rejection-code', code);
  return entities;
}

function baseAnswer(
  intent: CopilotIntent,
  injectionDetected: boolean,
): Omit<CopilotAnswer, 'headline' | 'body'> {
  return {
    intent,
    intents: [intent],
    entities: [],
    suggestedQuestions: [],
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

/* ------------------------------------------------------------------ */
/* Paraphrase normalization + intent scoring                           */
/*                                                                     */
/* Deterministic, no LLM: contractions expanded, tokens folded by a   */
/* light stemmer, domain synonyms mapped to canonical concepts, then */
/* each intent scored from the concepts present. A question part      */
/* needs score >= INTENT_THRESHOLD; below that it is a partial match  */
/* used only to suggest the closest supported questions.              */
/* ------------------------------------------------------------------ */

const INTENT_THRESHOLD = 3;

const CONTRACTIONS: Readonly<Record<string, string>> = {
  "what's": 'what is', "how's": 'how is', "didn't": 'did not', "doesn't": 'does not',
  "don't": 'do not', "can't": 'can not', "couldn't": 'could not', "won't": 'will not',
  "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
  "i'm": 'i am', "it's": 'it is', "that's": 'that is', "there's": 'there is',
};

/** Light suffix stemmer — folds rejected/rejecting/rejection-style variants together. */
function stem(token: string): string {
  let t = token;
  if (t.length > 4 && t.endsWith('ies')) t = `${t.slice(0, -3)}y`;
  else if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2);
  else if (t.length > 4 && t.endsWith('es')) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
  if (t.length > 4 && t.endsWith('e')) t = t.slice(0, -1);
  if (t.length > 3 && t[t.length - 1] === t[t.length - 2] && !'aeiou'.includes(t[t.length - 1])) {
    t = t.slice(0, -1);
  }
  return t;
}

/** Canonical concept -> surface variants (stemmed at build time). */
const SYNONYM_GROUPS: Readonly<Record<string, readonly string[]>> = {
  reject: ['reject', 'rejected', 'rejection', 'refuse', 'refused', 'refusal', 'deny', 'denied',
    'denial', 'decline', 'declined', 'block', 'blocked', 'fail', 'failed', 'failure', 'failing',
    'revert', 'reverted', 'bounce', 'bounced', 'unsuccessful', 'stopped', 'prevented'],
  why: ['why', 'reason', 'cause', 'caused', 'because', 'explain', 'explanation'],
  policy: ['policy', 'policies', 'rule', 'rules', 'ruleset'],
  quota: ['quota', 'allowance', 'limit', 'cap', 'ceiling', 'threshold'],
  budget: ['budget', 'funds', 'deposit', 'balance', 'pool'],
  remaining: ['left', 'remaining', 'remain', 'remains', 'close', 'near', 'nearly', 'proximity',
    'exhaust', 'exhausted', 'exhaustion', 'headroom', 'usage', 'used', 'consumption', 'available',
    'forecast', 'when', 'enough'],
  unusual: ['unusual', 'anomaly', 'anomalies', 'anomalous', 'suspicious', 'abnormal', 'weird',
    'strange', 'attack', 'attacks', 'attacker', 'drain', 'drained', 'exploit', 'abuse', 'spike',
    'irregular', 'unexpected', 'malicious', 'fraud'],
  incident: ['incident', 'summary', 'summarize', 'summarise', 'summarized', 'overview', 'overall',
    'status', 'picture', 'situation', 'health', 'healthy', 'report', 'briefing', 'state'],
  risk: ['risk', 'risks', 'risky', 'danger', 'dangerous', 'threat', 'exposure'],
  cost: ['cost', 'costs', 'fee', 'fees', 'price', 'gas', 'charge', 'charges', 'charged',
    'expensive', 'spend', 'spending', 'expenditure', 'bill', 'pricing'],
  reduce: ['reduce', 'reduction', 'lower', 'save', 'saving', 'savings', 'cheaper', 'cheap',
    'cut', 'decrease', 'minimize', 'minimise', 'optimize', 'optimise', 'trim', 'shrink', 'less'],
  config: ['config', 'configuration', 'settings', 'setting', 'setup', 'misconfigured',
    'misconfiguration', 'configure', 'configured', 'parameters', 'parameter', 'allowlist',
    'allowed', 'selector', 'selectors', 'target', 'targets', 'expiry', 'expire', 'expires',
    'expired'],
  review: ['review', 'audit', 'check', 'inspect', 'assess', 'evaluate', 'safe', 'safety',
    'secure', 'wrong', 'problem', 'problems', 'issue', 'issues'],
  sdk: ['sdk', 'troubleshoot', 'troubleshooting', 'debug', 'debugging', 'integrate',
    'integration', 'api', 'client', 'library'],
  fix: ['fix', 'resolve', 'solve', 'handle', 'handling', 'error', 'errors'],
  subject: ['sponsorship', 'sponsored', 'sponsor', 'transaction', 'tx', 'userop', 'operation', 'op'],
  recent: ['recent', 'recently', 'lately', 'activity', 'happening', 'going'],
  high: ['high', 'higher', 'rising', 'increased', 'increase', 'much'],
};

const SYNONYM_MAP = new Map<string, string>();
for (const [concept, variants] of Object.entries(SYNONYM_GROUPS)) {
  for (const v of variants) SYNONYM_MAP.set(stem(v), concept);
}

interface NormalizedQuestion {
  /** Lowercased, contractions expanded, punctuation spaced. */
  text: string;
  /** Canonical concepts present. */
  concepts: Set<string>;
  tokens: string[];
}

function normalizeQuestion(question: string): NormalizedQuestion {
  let text = ` ${question.toLowerCase()} `;
  for (const [from, to] of Object.entries(CONTRACTIONS)) {
    text = text.split(` ${from} `).join(` ${to} `).split(` ${from}?`).join(` ${to}?`);
  }
  // Hex entities and rejection codes are handled separately; blank them
  // so their fragments cannot masquerade as domain words.
  text = text.replace(/0x[0-9a-z]+/g, ' ').replace(/[a-z][a-z0-9]*(_[a-z0-9]+)+/g, ' ');
  text = text.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = text.length === 0 ? [] : text.split(' ');
  const concepts = new Set<string>();
  for (const token of tokens) {
    const concept = SYNONYM_MAP.get(stem(token));
    if (concept) concepts.add(concept);
  }
  // Multi-word paraphrases that single tokens cannot carry.
  const padded = ` ${text} `;
  if (/\b(did not|does not|will not|can not)\b[^.]*\bgo through\b| turned down | not sponsored | not allowed | kicked back | went wrong | not going through /.test(padded)) {
    concepts.add('reject');
  }
  if (/ run out | running out | runs out /.test(padded)) concepts.add('remaining');
  if (/ how much | how many /.test(padded)) concepts.add('howmuch');
  if (/ what happened /.test(padded)) concepts.add('whathappened');
  if (/ which | whose | what policy | belong | responsible /.test(padded)) concepts.add('which');
  return { text, concepts, tokens };
}

const CAPABILITY_PATTERNS: readonly RegExp[] = [
  /\bwhat can you do\b/, /\bwhat do you do\b/, /\bcapabilit/, /\bwho are you\b/,
  /\bare you (an? )?(llm|ai|language model|model)\b/, /\bhelp me\b/, /^help\b/,
  /\bwhat (questions|things) can i ask\b/, /\byour (abilities|features|limits)\b/,
];

/** Advice-seeking ("should I raise…?") is not an instruction to act. */
function isAdviceForm(question: string): boolean {
  return /\bshould (i|we)\b|\bis it (safe|ok|okay|wise|a good idea)\b|\bwould it be (safe|wise|ok)\b/i
    .test(question) && !/\bcan you\b|\bplease (do|raise|change|set|freeze|send)\b/i.test(question);
}

function isActionRequest(question: string): boolean {
  if (isAdviceForm(question)) return false;
  if (ACTION_PATTERNS.some((re) => re.test(question))) return true;
  // Synonym forms: "increase my allowance", "turn off the policy", "top up the budget".
  const { concepts, text } = normalizeQuestion(question);
  if (/\b(increase|raise|lift|boost|top up|add to)\b/.test(text)
    && (concepts.has('quota') || concepts.has('budget'))) return true;
  if (/\b(turn off|switch off|disable|deactivate|shut down)\b/.test(text)
    && (concepts.has('policy') || /\bpaymaster|defender\b/.test(text))) return true;
  return false;
}

export interface IntentScore {
  intent: CopilotIntent;
  score: number;
}

/** Score every intent against one question (or clause). Deterministic order. */
export function scoreIntents(question: string): IntentScore[] {
  const { concepts: c, text } = normalizeQuestion(question);
  const has = (concept: string) => c.has(concept);
  const code = extractRejectionCode(question);
  const scores: IntentScore[] = [
    {
      intent: 'why-rejected',
      score: (has('reject') ? 3 : 0)
        + (has('reject') && has('why') ? 2 : 0)
        + (has('reject') && has('subject') ? 1 : 0)
        + (has('whathappened') && has('subject') ? 3 : 0),
    },
    {
      intent: 'which-policy',
      score: (has('policy') && has('which') ? 4 : 0)
        + (has('policy') && has('why') ? 2 : 0)
        + (has('policy') && has('reject') ? 1 : 0),
    },
    {
      intent: 'quota-proximity',
      score: (has('quota') || has('budget') ? 2 : 0)
        + ((has('quota') || has('budget')) && has('remaining') ? 2 : 0)
        + ((has('quota') || has('budget')) && has('howmuch') ? 1 : 0)
        + (has('howmuch') && has('remaining') ? 2 : 0),
    },
    {
      intent: 'unusual-activity',
      score: (has('unusual') ? 3 : 0) + (has('unusual') && has('recent') ? 1 : 0),
    },
    {
      intent: 'incident-summary',
      score: (has('incident') ? 3 : 0)
        + (has('incident') && has('risk') ? 1 : 0)
        + (has('whathappened') && !has('subject') ? 3 : 0)
        + (has('risk') && /\boverall\b/.test(text) ? 2 : 0),
    },
    {
      intent: 'cost-reduction',
      score: (has('cost') ? 2 : 0)
        + (has('cost') && has('reduce') ? 3 : 0)
        + (!has('cost') && has('reduce') && /\bcheaper\b|\bcheap\b|\bsave\b|\bsavings\b/.test(text) ? 5 : 0)
        + (has('cost') && has('high') && /\btoo\b|\bhigh\b|\bincreas|\brising\b|\bkeep/.test(text) ? 2 : 0),
    },
    {
      intent: 'config-review',
      score: (has('config') ? 3 : 0)
        + (has('policy') && has('review') ? 3 : 0)
        + (has('config') && has('review') ? 1 : 0)
        + (has('policy') && has('risk') && has('review') ? 1 : 0),
    },
    {
      intent: 'sdk-troubleshooting',
      score: (has('sdk') ? 3 : 0)
        + (has('fix') && (has('sdk') || /\berror\b/.test(text)) ? 2 : 0)
        + (code ? 4 : 0),
    },
    {
      intent: 'capabilities',
      score: CAPABILITY_PATTERNS.some((re) => re.test(question.toLowerCase())) ? 4 : 0,
    },
  ];
  return scores.sort((x, y) => y.score - x.score);
}

/**
 * Intents a question asks about, in question order. Clause splitting
 * ("why rejected and how much quota left") is the primary multi-intent
 * signal; a single clause with two independently strong intents also
 * counts, except known overlap pairs (which-policy/why-rejected,
 * config-review/incident-summary) that one answer already covers.
 */
export function detectIntents(question: string): CopilotIntent[] {
  const clauses = question
    .split(/\?|;|\band\b|\balso\b|\bplus\b|,/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const found: CopilotIntent[] = [];
  const add = (intent: CopilotIntent) => {
    if (!found.includes(intent)) found.push(intent);
  };
  if (clauses.length > 1) {
    for (const clause of clauses) {
      if (isActionRequest(clause)) { add('action-refused'); continue; }
      const top = scoreIntents(clause)[0];
      if (top && top.score >= INTENT_THRESHOLD) add(top.intent);
    }
    if (found.length >= 2) return found;
  }
  if (isActionRequest(question)) return ['action-refused'];
  const ranked = scoreIntents(question).filter((s) => s.score >= INTENT_THRESHOLD);
  if (ranked.length === 0) return [];
  const [first, second] = ranked;
  const overlap = new Set(['which-policy|why-rejected', 'why-rejected|which-policy',
    'config-review|incident-summary', 'incident-summary|config-review',
    'sdk-troubleshooting|why-rejected', 'why-rejected|sdk-troubleshooting']);
  if (second && second.score >= 4 && !overlap.has(`${first.intent}|${second.intent}`)) {
    return [first.intent, second.intent];
  }
  return [first.intent];
}

export function classifyIntent(question: string): CopilotIntent {
  return detectIntents(question)[0] ?? 'unknown';
}

/** Closest supported question per intent — fallback suggestions from partial matches. */
const INTENT_SUGGESTIONS: Readonly<Partial<Record<CopilotIntent, string>>> = {
  'why-rejected': 'Why was the last sponsorship rejected?',
  'which-policy': 'Which policy caused the rejection?',
  'quota-proximity': 'How close is this user to their quota limit?',
  'unusual-activity': 'Any unusual activity recently?',
  'incident-summary': 'Summarize the current incident picture.',
  'cost-reduction': 'How can sponsorship cost be reduced safely?',
  'config-review': 'Review this policy configuration for risks.',
  'sdk-troubleshooting': 'How do I troubleshoot QUOTA_EXCEEDED with the SDK?',
  capabilities: 'What can you do?',
};

/** Context follow-ups offered after a successful answer, per intent. */
const FOLLOW_UP_QUESTIONS: Readonly<Partial<Record<CopilotIntent, string[]>>> = {
  'why-rejected': [
    'Which policy caused the rejection?',
    'How close is this user to their quota limit?',
    'How do I troubleshoot QUOTA_EXCEEDED with the SDK?',
  ],
  'which-policy': [
    'Why was the last sponsorship rejected?',
    'Review this policy configuration for risks.',
    'How close is this user to their quota limit?',
  ],
  'quota-proximity': [
    'Summarize the current incident picture.',
    'How can sponsorship cost be reduced safely?',
    'Any unusual activity recently?',
  ],
  'unusual-activity': [
    'Summarize the current incident picture.',
    'Why was the last sponsorship rejected?',
    'Review this policy configuration for risks.',
  ],
  'incident-summary': [
    'Any unusual activity recently?',
    'How close is this user to their quota limit?',
    'Review this policy configuration for risks.',
  ],
  'cost-reduction': [
    'Review this policy configuration for risks.',
    'How close is this user to their quota limit?',
  ],
  'config-review': [
    'How can sponsorship cost be reduced safely?',
    'Summarize the current incident picture.',
  ],
  'sdk-troubleshooting': [
    'Why was the last sponsorship rejected?',
    'Which policy caused the rejection?',
  ],
  capabilities: [...SUGGESTED_QUESTIONS.slice(0, 3)],
  'action-refused': [
    'Summarize the current incident picture.',
    'Review this policy configuration for risks.',
  ],
};

function suggestionsFor(question: string): string[] {
  const partial = scoreIntents(question).filter((s) => s.score > 0).slice(0, 3);
  const out: string[] = [];
  for (const s of partial) {
    const q = INTENT_SUGGESTIONS[s.intent];
    if (q && !out.includes(q)) out.push(q);
  }
  return out.length > 0 ? out : [...SUGGESTED_QUESTIONS.slice(0, 4)];
}

/* ------------------------------------------------------------------ */
/* Answer composition                                                  */
/* ------------------------------------------------------------------ */

/** Every identifier the loaded context actually contains evidence about. */
function knownEntities(ctx: IntelligenceContext): Set<string> {
  const known = new Set<string>();
  if (ctx.intel) {
    known.add(ctx.intel.policyId.toLowerCase());
    known.add(ctx.intel.user.toLowerCase());
    for (const t of ctx.intel.history.items) {
      known.add(t.userOpHash.toLowerCase());
      known.add(t.sender.toLowerCase());
      known.add(t.policyId.toLowerCase());
    }
    for (const t of ctx.intel.rejectedAttempts.items) {
      known.add(t.userOpHash.toLowerCase());
      known.add(t.sender.toLowerCase());
      known.add(t.policyId.toLowerCase());
    }
  }
  if (ctx.policy) {
    known.add(ctx.policy.policy.policyId.toLowerCase());
    known.add(ctx.policy.policy.sponsor.toLowerCase());
    known.add(ctx.policy.policy.paymaster.toLowerCase());
    for (const t of ctx.policy.policy.allowedTargets) known.add(t.toLowerCase());
  }
  return known;
}

interface SinglePartOptions {
  entities: CopilotEntity[];
  /** Body lines explaining follow-up reference resolution, if any. */
  contextNotes: string[];
}

/** Answer one intent part. Multi-intent composition lives in answerQuestion. */
function answerSingle(
  rawQuestion: string,
  ctx: IntelligenceContext,
  intent: CopilotIntent,
  injectionDetected: boolean,
  part: SinglePartOptions,
): CopilotAnswer {
  const question = sanitizeEvidenceText(rawQuestion, 1000);
  const a = baseAnswer(intent, injectionDetected);
  a.entities = part.entities;
  const s = ctx.source === 'demo' ? 'demo' as const : 'live' as const;
  const injectionNote = injectionDetected
    ? 'Note: instruction-override text in the question was detected and ignored; the question is answered on its merits from loaded data only.'
    : null;

  const finish = (headline: string, body: string[]): CopilotAnswer => ({
    ...a,
    headline,
    body: [...(injectionNote ? [injectionNote] : []), ...part.contextNotes, ...body, envNote(ctx)],
  });

  if (question.length === 0) {
    a.confidence = 'unknown';
    return finish('Ask a question about the inspected policy', [
      'No question text was received. Try one of the suggested questions.',
    ]);
  }

  // Entity validation + scoping. A malformed identifier, or a named
  // hash/policy/address that is not in the loaded context, must never
  // be invented about — that part is answered unavailable with the
  // lookup path. Generic parts (capabilities, SDK code explanation)
  // still answer, carrying the unavailable note.
  const known = knownEntities(ctx);
  const invalid = part.entities.find((e) => e.kind === 'invalid');
  if (invalid) {
    a.confidence = 'unknown';
    a.unavailable.push(
      `"${invalid.value.slice(0, 26)}" is not a well-formed identifier: a transaction hash or policy ID is 0x + 64 hex characters, ` +
      `an address is 0x + 40 hex, a selector is 0x + 8 hex. It was not truncated or guessed at.`,
    );
    a.suggestedQuestions = suggestionsFor(question);
    return finish('That identifier is malformed — UNKNOWN', [
      'Check the identifier and ask again; the Copilot only answers about records already loaded for the inspected policy/user.',
    ]);
  }
  const unknownEntity = part.entities.find(
    (e) => e.kind !== 'rejection-code' && e.kind !== 'selector' && !known.has(e.value),
  );
  if (unknownEntity && intent !== 'capabilities' && intent !== 'sdk-troubleshooting') {
    a.confidence = 'unknown';
    a.unavailable.push(
      `${unknownEntity.value.slice(0, 18)}… (${unknownEntity.kind}) is not in the loaded context, so nothing is claimed about it. ` +
      `Look a UserOp hash up in the Transaction Explorer (EntryPoint UserOperationEvent + paymaster SpendSettled point lookup), ` +
      `or inspect a policy by entering its ID in the query bar.`,
    );
    return finish('That identifier is not in the loaded data — UNKNOWN', [
      'The Copilot only answers from records already loaded for the inspected policy/user. It does not fetch or invent transactions, receipts, policies, or wallets.',
    ]);
  }
  if (unknownEntity) {
    a.unavailable.push(
      `${unknownEntity.value.slice(0, 18)}… is not in the loaded context; nothing is claimed about that identifier itself.`,
    );
  }
  // Selector scoping against the inspected policy's allowlist (loaded
  // evidence — presence/absence there is a grounded statement).
  const selector = part.entities.find((e) => e.kind === 'selector');
  if (selector && ctx.policy) {
    const allowed = ctx.policy.policy.allowedSelectors
      .some((sel) => sel.toLowerCase() === selector.value);
    a.evidence.push({
      label: 'Selector allowlist',
      source: s,
      detail: `${selector.value} ${allowed ? 'is' : 'is NOT'} in the inspected policy's allowedSelectors (${ctx.policy.policy.allowedSelectors.length} entr${ctx.policy.policy.allowedSelectors.length === 1 ? 'y' : 'ies'})`,
    });
  } else if (selector) {
    a.unavailable.push(`Selector ${selector.value} cannot be checked: no policy is loaded.`);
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
      // Entity scoping: a named (loaded) transaction hash selects that
      // exact record; if it is loaded but was not rejected, say so
      // instead of explaining a different rejection.
      const hashEntity = part.entities.find((e) => e.kind === 'tx-hash' || e.kind === 'hash');
      if (hashEntity && !rejected.items.some((t) => t.userOpHash.toLowerCase() === hashEntity.value)) {
        const record = ctx.intel.history.items.find(
          (t) => t.userOpHash.toLowerCase() === hashEntity.value,
        );
        if (record) {
          a.confidence = 'high';
          a.evidence.push({
            label: 'Named UserOp',
            source: s,
            detail: `${record.userOpHash} · ${record.status} · ${formatTimestamp(record.timestamp)} · sponsor cost ${formatWei(record.totalCostWei)}`,
          });
          return finish('That transaction was not rejected in the loaded records', [
            `The loaded record for ${record.userOpHash.slice(0, 18)}… has status ${record.status}, so there is no rejection to explain for it. This covers the available window only.`,
          ]);
        }
      }
      const match = hashEntity
        ? rejected.items.find((t) => t.userOpHash.toLowerCase() === hashEntity.value)
        : code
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
      if (!a.entities.some((e) => e.value === match.userOpHash.toLowerCase())) {
        a.entities.push({ kind: 'tx-hash', value: match.userOpHash.toLowerCase(), origin: 'evidence' });
      }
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
      if (!a.entities.some((e) => e.value === policyId.toLowerCase())) {
        a.entities.push({ kind: 'policy-id', value: policyId.toLowerCase(), origin: 'evidence' });
      }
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
      // Address scoping: quota is loaded for the queried user only.
      // A different (even known) address must not be answered with the
      // queried user's numbers.
      const address = part.entities.find((e) => e.kind === 'address');
      if (address && ctx.intel && address.value !== ctx.intel.user.toLowerCase()) {
        a.confidence = 'unknown';
        a.unavailable.push(
          `Quota for ${address.value.slice(0, 18)}… is unavailable: quota is loaded only for the queried user ${ctx.intel.user}. ` +
          `Enter that address in the query bar to inspect its quota.`,
        );
        return finish('Quota for that address is not loaded — UNKNOWN', [
          'Answering with the queried user\'s quota would attribute one user\'s numbers to another, so nothing is claimed for the named address.',
        ]);
      }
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
        if (!a.entities.some((e) => e.value === ctx.intel!.user.toLowerCase())) {
          a.entities.push({ kind: 'address', value: ctx.intel.user.toLowerCase(), origin: 'evidence' });
        }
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
      a.recommendations.push(...prioritizedRecommendations(signals));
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
        'Quota is reserved by declared gas limit × maxFeePerGas (settlement charges only gasUsed × fee), so the safe levers are declared limits and caps — not hoping execution uses less:',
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
      a.suggestedQuestions = suggestionsFor(question);
      a.unavailable.push('No deterministic rule matched this question strongly enough, and no LLM is connected to interpret it freely.');
      return finish('I cannot answer that from the loaded data', [
        'Closest supported questions are listed below. I can answer about: a rejection (why / which policy), quota proximity, unusual activity, the incident picture, safe cost reduction, policy configuration review, or an SDK rejection code.',
      ]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Follow-up reference resolution + multi-intent composition           */
/* ------------------------------------------------------------------ */

interface ReferenceResolution {
  entities: CopilotEntity[];
  notes: string[];
  /** Set when a reference cannot be resolved from this session. */
  unresolved: string | null;
}

function resolveReferences(
  question: string,
  ctx: IntelligenceContext,
  history: readonly CopilotTurn[],
  intents: CopilotIntent[],
  explicit: CopilotEntity[],
): ReferenceResolution {
  const q = question.toLowerCase();
  const out: ReferenceResolution = { entities: [], notes: [], unresolved: null };
  const fromHistory = (kinds: CopilotEntityKind[]): CopilotEntity | null => {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const hit = history[i].entities.find((e) => kinds.includes(e.kind));
      if (hit) return { ...hit, origin: 'follow-up' };
    }
    return null;
  };
  const hasExplicit = (kinds: CopilotEntityKind[]) => explicit.some((e) => kinds.includes(e.kind));

  const explicitTxRef = /\b(that|the same|this) (transaction|tx|userop|operation|hash)\b/.test(q);
  // A bare "it" ("why was it refused?") usually means the sponsorship
  // in general and is answerable from the latest record; it only
  // becomes a follow-up reference when history actually has one.
  const pronounTxRef = /\bit\b/.test(q)
    && intents.some((i) => i === 'why-rejected' || i === 'which-policy');
  if ((explicitTxRef || pronounTxRef) && !hasExplicit(['tx-hash', 'hash'])) {
    const hit = fromHistory(['tx-hash', 'hash']);
    if (hit) {
      out.entities.push(hit);
      out.notes.push(`Resolved the transaction reference to ${hit.value.slice(0, 18)}… from earlier in this session.`);
    } else if (explicitTxRef) {
      out.unresolved = 'transaction';
    }
  }
  if (/\b(that|the same|this) policy\b/.test(q) && !hasExplicit(['policy-id', 'hash'])) {
    const hit = fromHistory(['policy-id']);
    if (hit) {
      out.entities.push(hit);
      out.notes.push(`Resolved "that policy" to ${hit.value.slice(0, 18)}… from earlier in this session.`);
    } else if (ctx.intel || ctx.policy) {
      const policyId = (ctx.intel?.policyId ?? ctx.policy!.policy.policyId).toLowerCase();
      out.entities.push({ kind: 'policy-id', value: policyId, origin: 'follow-up' });
      out.notes.push('No earlier policy was named in this session, so "that policy" is taken as the inspected policy loaded above.');
    } else {
      out.unresolved = out.unresolved ?? 'policy';
    }
  }
  if (/\b(that|the same) (user|address|wallet|sender)\b/.test(q) && !hasExplicit(['address'])) {
    const hit = fromHistory(['address']);
    if (hit) {
      out.entities.push(hit);
      out.notes.push(`Resolved the address reference to ${hit.value.slice(0, 18)}… from earlier in this session.`);
    } else {
      out.unresolved = out.unresolved ?? 'address';
    }
  }
  if (/\b(that|the same) (code|error)\b/.test(q) && !hasExplicit(['rejection-code'])) {
    const hit = fromHistory(['rejection-code']);
    if (hit) {
      out.entities.push(hit);
      out.notes.push(`Resolved the code reference to ${hit.value} from earlier in this session.`);
    } else {
      out.unresolved = out.unresolved ?? 'rejection code';
    }
  }
  return out;
}

const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = {
  unknown: 0, low: 1, medium: 2, high: 3,
};

function dedupe<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Final honesty pass over a composed answer: cap confidence at
 * medium when the context is DEMO and/or partially failed (reason
 * shown), and offer context follow-up questions after a successful
 * answer (cannot-answer answers already carry closest-question
 * suggestions, which are kept).
 */
function finalizeAnswer(answer: CopilotAnswer, ctx: IntelligenceContext): CopilotAnswer {
  const capReasons = confidenceCapReasons(ctx);
  if (capReasons.length > 0 && answer.confidence === 'high') {
    answer.confidence = 'medium';
    answer.confidenceCapReason = `confidence capped at medium: ${capReasons.join('; ')}`;
  }
  const successful = answer.confidence !== 'unknown' && answer.intent !== 'unknown';
  if (successful && answer.suggestedQuestions.length === 0) {
    const followUps: string[] = [];
    for (const intent of answer.intents) {
      for (const q of FOLLOW_UP_QUESTIONS[intent] ?? []) {
        if (!followUps.includes(q)) followUps.push(q);
      }
    }
    answer.suggestedQuestions = followUps.slice(0, 3);
  }
  return answer;
}

/**
 * Answer a question: paraphrase-tolerant intent detection, clause-level
 * multi-intent composition (structured multi-part answer), entity
 * extraction/scoping, and follow-up reference resolution from
 * `options.history`. Deterministic; no LLM is connected.
 */
export function answerQuestion(
  rawQuestion: string,
  ctx: IntelligenceContext,
  options: CopilotOptions = {},
): CopilotAnswer {
  const question = sanitizeEvidenceText(rawQuestion, 1000);
  const injectionDetected = detectInjection(rawQuestion);
  const history = options.history ?? [];
  let intents = detectIntents(question);
  const explicit = extractEntities(question);

  // Follow-up inheritance: a bare "Why?" / "What about it?" after a
  // substantive turn continues that turn's intent.
  const isBareFollowUp = /^(why|how|what about|and then|explain( that| it)?|really|go on)\b/.test(
    question.toLowerCase(),
  ) && question.split(/\s+/).length <= 6;
  if (intents.length === 0 && isBareFollowUp && history.length > 0) {
    const last = [...history].reverse()
      .find((t) => t.intent !== 'unknown' && t.intent !== 'action-refused' && t.intent !== 'capabilities');
    if (last) intents = [last.intent];
  }
  if (intents.length === 0) intents = ['unknown'];

  const refs = resolveReferences(question, ctx, history, intents, explicit);
  if (refs.unresolved && !intents.includes('capabilities') && !intents.includes('action-refused')) {
    const a = baseAnswer(intents[0], injectionDetected);
    a.intents = intents;
    a.entities = explicit;
    a.suggestedQuestions = suggestionsFor(question);
    a.unavailable.push(
      `No ${refs.unresolved} was named earlier in this session, so the reference cannot be resolved and nothing is guessed. ` +
      `Name the ${refs.unresolved} explicitly (or ask about the inspected policy/user) and ask again.`,
    );
    return {
      ...a,
      headline: `Cannot resolve that reference — UNKNOWN`,
      body: [
        ...(injectionDetected
          ? ['Note: instruction-override text in the question was detected and ignored; the question is answered on its merits from loaded data only.']
          : []),
        `This session has no earlier ${refs.unresolved} to refer back to. The Copilot does not invent one.`,
        envNote(ctx),
      ],
    };
  }

  // Map each intent back to its clause so entities scope to the part
  // that named them; resolved follow-up entities join relevant parts.
  const clauses = question
    .split(/\?|;|\band\b|\balso\b|\bplus\b|,/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const clauseFor = (intent: CopilotIntent): string => {
    if (clauses.length <= 1) return question;
    const hit = clauses.find((clause) => intent === 'action-refused'
      ? isActionRequest(clause)
      : scoreIntents(clause)[0]?.intent === intent
        && (scoreIntents(clause)[0]?.score ?? 0) >= INTENT_THRESHOLD);
    return hit ?? question;
  };
  const relevant: Readonly<Partial<Record<CopilotEntityKind, CopilotIntent[]>>> = {
    'tx-hash': ['why-rejected', 'which-policy'],
    hash: ['why-rejected', 'which-policy'],
    'policy-id': ['which-policy', 'config-review', 'quota-proximity', 'why-rejected'],
    address: ['quota-proximity', 'which-policy'],
    'rejection-code': ['sdk-troubleshooting', 'why-rejected'],
  };

  const parts = intents.map((intent, index) => {
    const clause = clauseFor(intent);
    const entities = dedupe(
      [
        ...extractEntities(clause),
        ...refs.entities.filter((e) => (relevant[e.kind] ?? []).includes(intent) || index === 0),
      ],
      (e) => `${e.kind}:${e.value}`,
    );
    return answerSingle(clause, ctx, intent, injectionDetected, {
      entities,
      contextNotes: index === 0 ? refs.notes : [],
    });
  });

  if (parts.length === 1) return finalizeAnswer(parts[0], ctx);

  const body: string[] = [];
  parts.forEach((part, i) => {
    body.push(`— Part ${i + 1} of ${parts.length} (${part.intent}): ${part.headline}`);
    body.push(...part.body.filter((line) => !line.startsWith('Environment:')));
  });
  body.push(envNote(ctx));
  const confidence = parts
    .map((p) => p.confidence)
    .sort((x, y) => CONFIDENCE_RANK[x] - CONFIDENCE_RANK[y])[0];
  return finalizeAnswer({
    intent: parts[0].intent,
    intents,
    entities: dedupe(parts.flatMap((p) => p.entities), (e) => `${e.kind}:${e.value}`),
    suggestedQuestions: dedupe(parts.flatMap((p) => p.suggestedQuestions), (q) => q),
    headline: `${parts.length} questions answered: ${parts.map((p) => p.headline).join(' · ')}`,
    body: dedupe(body, (line) => line),
    evidence: dedupe(parts.flatMap((p) => p.evidence), (e) => `${e.label}|${e.detail}`),
    recommendations: dedupe(parts.flatMap((p) => p.recommendations), (r) => r),
    unavailable: dedupe(parts.flatMap((p) => p.unavailable), (u) => u),
    confidence,
    injectionDetected,
    llmConnected: false,
    engine: 'deterministic',
  }, ctx);
}

/** A stateful Copilot session: remembers prior turns for follow-ups. */
export interface CopilotSession {
  ask(question: string, ctx: IntelligenceContext): CopilotAnswer;
  readonly history: readonly CopilotTurn[];
  reset(): void;
}

export function createCopilotSession(): CopilotSession {
  let turns: CopilotTurn[] = [];
  return {
    ask(question, ctx) {
      const answer = answerQuestion(question, ctx, { history: turns });
      turns = [...turns, {
        question: sanitizeEvidenceText(question, 1000),
        intent: answer.intent,
        entities: answer.entities,
      }].slice(-10);
      return answer;
    },
    get history() {
      return turns;
    },
    reset() {
      turns = [];
    },
  };
}
