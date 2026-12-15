/**
 * aiIntelligence.test.ts — deterministic AI-intelligence derivations
 * (Sergeant 3). Runnable: node src/aiIntelligence.test.ts
 *
 * Coverage: unknown-never-low overall risk, budget/quota proximity
 * rules, I1/defender/rejection/detector signal states, anomaly
 * partial coverage, trend/forecast availability gates + math,
 * investigation facts vs hypotheses, incident-report honesty,
 * evidence-text sanitisation, and static UI accessibility/state
 * checks for the AI Intelligence screen + Copilot panel (the suite
 * has no DOM renderer; these pin the rendered contract in source).
 */
import { readFileSync } from 'node:fs'; // typed by src/node-builtins.d.ts
import {
  INVESTIGATION_EDGE_CAP,
  INVESTIGATION_NODE_CAP,
  INVESTIGATION_TIMELINE_CAP,
  SCORE_BASIS_LABEL,
  confidenceCapReasons,
  prioritizedRecommendations,
  buildIncidentReport,
  buildInvestigation,
  deriveAnomalies,
  deriveExhaustionForecast,
  deriveRiskSignals,
  deriveRiskTrend,
  overallRisk,
  sanitizeEvidenceText,
  scoreBreakdownTotal,
  type IntelligenceContext,
} from './aiIntelligence.ts';
import type { PolicyInspection, SponsorIntelligence } from './adapter.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
function eq(name: string, actual: unknown, expected: unknown): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const PHRS = 10n ** 18n;
const POLICY_ID = '0x' + 'ab'.repeat(32);
const USER = '0x1111111111111111111111111111111111111111';
const TX1 = '0x' + 'cd'.repeat(32);
const TX2 = '0x' + 'ef'.repeat(32);

function makeIntel(overrides: Partial<SponsorIntelligence> = {}): SponsorIntelligence {
  const base: SponsorIntelligence = {
    policyId: POLICY_ID as SponsorIntelligence['policyId'],
    user: USER as SponsorIntelligence['user'],
    budget: {
      policyId: POLICY_ID as SponsorIntelligence['policyId'],
      total: 100n * PHRS,
      spent: 95n * PHRS,
      reservedForQueriedUser: 1n * PHRS,
      available: 4n * PHRS,
      unlimited: false,
      totalSpentAllPolicies: 95n * PHRS,
    },
    utilizationPct: 95,
    quota: {
      policyId: POLICY_ID as SponsorIntelligence['policyId'],
      user: USER as SponsorIntelligence['user'],
      baseRemaining: 2n * PHRS,
      baseUnlimited: false,
      streamId: null,
      streamAccrued: 0n,
      streamCancelled: false,
      streamPaused: false,
      combinedRemaining: 2n * PHRS,
      sponsorBudgetRemaining: 5n * PHRS,
      sponsorBudgetUnlimited: false,
      dailySpendRemaining: PHRS / 20n, // 0.05 of a 5 PHRS daily limit = 1%
      dailyTxRemaining: 40n,
      windowTxRemaining: 9n,
      userSpent: 48n * PHRS,
      policySpent: 95n * PHRS,
      userTxCount: 120n,
      dailySpent: 4n * PHRS,
      dailyTxCount: 10n,
      windowTxCount: 1n,
    },
    stream: { mode: 'disabled', streamId: null, accruedQuota: 0n },
    i1: {
      expectedDeposit: 5n * PHRS,
      actualDeposit: 5n * PHRS,
      residueWei: 0n,
      absResidueWei: 0n,
      direction: 'exact',
      status: 'healthy',
    },
    defender: null,
    history: {
      items: [
        {
          userOpHash: TX1 as never, sender: USER as never, paymaster: USER as never,
          policyId: POLICY_ID as never, status: 'rejected-preflight',
          validationGas: 0n, postOpGas: 0n, totalCostWei: 0n,
          rejectionCode: 'QUOTA_EXCEEDED', rejectionReason: 'Quota exhausted.',
          timestamp: 1_700_000_100n,
        },
        {
          userOpHash: TX2 as never, sender: USER as never, paymaster: USER as never,
          policyId: POLICY_ID as never, status: 'rejected-preflight',
          validationGas: 0n, postOpGas: 0n, totalCostWei: 0n,
          rejectionCode: 'QUOTA_EXCEEDED', rejectionReason: 'Quota exhausted again.',
          timestamp: 1_700_000_200n,
        },
      ],
    },
    rejectedAttempts: { items: [] },
    securityEvents: {
      items: [{
        id: 'e1', timestamp: 1_700_000_150n, kind: 'rejection', severity: 'warning',
        title: 'Quota rejection', detail: 'detail with\ncontrol\u0001chars', rejectionCode: 'QUOTA_EXCEEDED',
      }],
    },
    quotaViolations: { items: [] },
    fallbackEvents: { items: [], unavailableReason: 'adapter section unavailable — D2 episodes inferred, not emitted' },
    detectorAlerts: { items: [], unavailableReason: 'adapter section unavailable — feed is screen-level on Sponsor Intelligence / Risk Signals' },
  };
  base.rejectedAttempts = { items: base.history.items };
  return { ...base, ...overrides };
}

function makePolicy(): PolicyInspection {
  return {
    exists: true, active: true, expired: false, evaluatedAt: 1_700_000_000n,
    effectiveMaxCallGasLimit: 1n, effectiveMaxVerificationGasLimit: 1n, effectiveMaxPreVerificationGas: 1n,
    policy: {
      policyId: POLICY_ID as never, sponsor: USER as never, paymaster: USER as never,
      entitlementTokenId: 1n, maxGasPerTx: 2_000_000n, maxCallGasLimit: 1n,
      maxVerificationGasLimit: 1n, maxPreVerificationGas: 1n,
      maxSpendPerTx: PHRS / 2n, perUserCap: 50n * PHRS, sponsorBudget: 100n * PHRS,
      txCountCap: 0n, dailyTxLimit: 50n, dailySpendLimit: 5n * PHRS,
      windowSeconds: 3600n, maxTxPerWindow: 10n,
      allowedTargets: [USER as never], allowedSelectors: ['0x12345678' as never],
      expiry: 0n, status: 'ACTIVE',
    },
  };
}

const demoCtx: IntelligenceContext = {
  source: 'demo', intel: makeIntel(), policy: makePolicy(),
  utilization: {
    items: [1, 2, 3, 4, 5, 6].map((i) => ({
      date: `2026-12-0${i}`, spentWei: 2n * PHRS, txCount: 10, rejectedCount: i > 3 ? 3 : 0,
    })),
  },
  nowSeconds: 1_700_000_000n,
};
const emptyCtx: IntelligenceContext = {
  source: 'live', intel: null, policy: null, utilization: null, loadError: 'RPC down',
};

// --- sanitize ---
eq('sanitize strips control chars', sanitizeEvidenceText('a\nb\u0001c'), 'a b c');
check('sanitize caps length', sanitizeEvidenceText('x'.repeat(500)).length <= 280);
eq('sanitize non-string', sanitizeEvidenceText(42), '');
check('sanitize strips bidi override', !sanitizeEvidenceText('a\u202eb').includes('\u202e'));
check('sanitize redacts url credentials', sanitizeEvidenceText('https://user:pass@rpc.example/?api_key=abc123').includes('[redacted]') && !sanitizeEvidenceText('https://user:pass@rpc.example/?api_key=abc123').includes('abc123'));
check('sanitize redacts key assignment', !sanitizeEvidenceText('api_key = hunter2').includes('hunter2'));

// --- signals: nothing loaded => all unknown, overall unknown ---
{
  const signals = deriveRiskSignals(emptyCtx);
  check('empty ctx: every signal unknown', signals.every((s) => s.level === 'unknown'));
  check('empty ctx: reasons present', signals.every((s) => (s.unavailableReason ?? '').length > 0));
  eq('empty ctx overall unknown', overallRisk(signals).level, 'unknown');
}

// --- signals: demo fixture ---
{
  const signals = deriveRiskSignals(demoCtx);
  const byId = new Map(signals.map((s) => [s.id, s]));
  eq('budget 95% => high', byId.get('budget-proximity')?.level, 'high');
  eq('quota 1% daily remaining => high', byId.get('quota-proximity')?.level, 'high');
  eq('i1 healthy => low', byId.get('i1-accounting')?.level, 'low');
  eq('defender null => unknown', byId.get('defender')?.level, 'unknown');
  eq('detector unavailable => unknown', byId.get('detector-feed')?.level, 'unknown');
  eq('policy active => low', byId.get('policy-state')?.level, 'low');
  check('evidence labelled demo', signals.every((s) => s.evidence.every((e) => e.source === 'demo' || e.source === 'unavailable')));
  eq('overall = worst known (high)', overallRisk(signals).level, 'high');
  check('overall discloses unknowns', overallRisk(signals).unknownCount >= 2);
}

// --- overall never low with unknowns ---
{
  const calm = makeIntel({
    utilizationPct: 10,
    budget: { ...makeIntel().budget, spent: 10n * PHRS, available: 89n * PHRS },
    quota: { ...makeIntel().quota, dailySpendRemaining: 4n * PHRS },
    history: { items: [] }, rejectedAttempts: { items: [] },
  });
  const signals = deriveRiskSignals({ ...demoCtx, intel: calm });
  check('calm known signals low/elevated-free', signals.filter((s) => s.level !== 'unknown').every((s) => s.level === 'low'));
  eq('overall unknown (defender+detector unknown)', overallRisk(signals).level, 'unknown');
}

// --- live unavailable history ---
{
  const liveIntel = makeIntel({
    history: { items: [], unavailableReason: 'no indexer' },
    rejectedAttempts: { items: [], unavailableReason: 'no indexer' },
    securityEvents: { items: [], unavailableReason: 'no indexer' },
  });
  const ctx: IntelligenceContext = { source: 'live', intel: liveIntel, policy: makePolicy(), utilization: { items: [], unavailableReason: 'no indexer' } };
  const signals = deriveRiskSignals(ctx);
  eq('live rejection-pressure unknown', signals.find((s) => s.id === 'rejection-pressure')?.level, 'unknown');
  const anomalies = deriveAnomalies(ctx);
  check('live anomalies unavailable', anomalies.unavailableReason !== undefined && anomalies.items.length === 0);
  check('live trend unavailable', !deriveRiskTrend(ctx).available);
  check('live forecast unavailable', !deriveExhaustionForecast(ctx).available);
  const inv = buildInvestigation(ctx);
  check('live investigation unavailable, no fabricated incident', !inv.available && inv.facts.length === 0);
}

// --- anomalies / trend / forecast on demo fixture ---
{
  const anomalies = deriveAnomalies(demoCtx);
  eq('demo anomalies: 1 warning event', anomalies.items.length, 1);
  check('anomaly detail sanitized', !anomalies.items[0].detail.includes('\n'));
  check('partial coverage disclosed', anomalies.unavailableSources.some((u) => u.includes('detector')));
  const trend = deriveRiskTrend(demoCtx);
  check('trend available with 6 points', trend.available);
  check('trend direction rising rejections', (trend.direction ?? '').includes('rejections rising'));
  check('trend <4 points unavailable', !deriveRiskTrend({ ...demoCtx, utilization: { items: demoCtx.utilization!.items.slice(0, 3) } }).available);
  const forecast = deriveExhaustionForecast(demoCtx);
  check('forecast available', forecast.available);
  eq('forecast 4 PHRS / 2 PHRS-per-day = 2 days', forecast.estimatedDays, 2);
  check('forecast method + demo label', (forecast.method ?? '').includes('DEMO'));
  const unlimited = deriveExhaustionForecast({
    ...demoCtx,
    intel: makeIntel({ budget: { ...makeIntel().budget, unlimited: true } }),
  });
  check('unlimited budget forecast unavailable', !unlimited.available);
}

// --- investigation facts vs hypotheses + report ---
{
  const inv = buildInvestigation(demoCtx);
  check('investigation available', inv.available);
  check('nodes include policy+tx+code', inv.nodes.some((n) => n.kind === 'policy') && inv.nodes.some((n) => n.kind === 'transaction') && inv.nodes.some((n) => n.kind === 'rejection-code'));
  check('edges present', inv.edges.length >= 4);
  check('timeline chronological', inv.timeline.every((t, i) => i === 0 || inv.timeline[i - 1].timestamp <= t.timestamp));
  check('facts mention window', inv.facts.some((f) => f.includes('available history window')));
  check('repeated code => labelled hypothesis', inv.hypotheses.some((h) => h.includes('HYPOTHESIS') && h.includes('QUOTA_EXCEEDED')));
  const report = buildIncidentReport(demoCtx, inv, deriveRiskSignals(demoCtx), '2026-12-11T00:00:00Z');
  check('report labels DEMO', report.includes('DEMO'));
  check('report separates facts/hypotheses', report.includes('## Facts') && report.includes('## Hypotheses (NOT established)'));
  check('report states no LLM / recommend-only', report.includes('No LLM was connected'));
  check('report lists unavailable sources', report.includes('## Unavailable sources') && report.includes('detector'));
}

// --- static UI contract: loading/empty/error/a11y ---
{
  const screen = readFileSync(new URL('./screens/AiIntelligence.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('./components/CopilotPanel.tsx', import.meta.url), 'utf8');
  check('screen loading skeletons', screen.includes('SkeletonCard'));
  check('screen empty states', screen.includes('EmptyState'));
  check('screen error/partial-failure banner', screen.includes('partialErrors') && screen.includes('role="alert"'));
  check('screen UNKNOWN badges', screen.includes('UNKNOWN'));
  check('screen export report button', screen.includes('Export incident report'));
  check('panel aria-live answers', panel.includes('aria-live="polite"'));
  check('panel labelled input', panel.includes('htmlFor={inputId}'));
  check('panel suggested questions are buttons', panel.includes('SUGGESTED_QUESTIONS') && panel.includes('<button'));
  check('panel loading disables ask', panel.includes('contextLoading'));
  check('panel error state', panel.includes('askError'));
  check('panel states no LLM connected', panel.includes('NO LLM CONNECTED'));
  check('no wallet surface', !/connectWallet|window\.ethereum/i.test(screen + panel));
}

// --- score transparency: basis labelling everywhere a level/score shows ---
{
  const LABEL = 'rule-based risk score, not a probability; no labelled attack corpus, accuracy unmeasured';
  eq('score basis label exact (parity with contracts.py)', SCORE_BASIS_LABEL, LABEL);
  const signals = deriveRiskSignals(demoCtx);
  check('every signal carries score basis', signals.every((x) => x.scoreBasis === LABEL));
  check('every signal carries confidence basis', signals.every((x) => (x.confidenceBasis ?? '').includes('not measured accuracy')));
  eq('overall carries score basis', overallRisk([...signals]).scoreBasis, LABEL);
  eq('unknown overall carries score basis', overallRisk([]).scoreBasis, LABEL);
  const inv = buildInvestigation(demoCtx);
  const report = buildIncidentReport(demoCtx, inv, signals, '2026-12-11T00:00:00Z');
  check('incident report carries score basis', report.includes(`Score basis: ${LABEL}`));
  check('breakdown total helper sums points',
    scoreBreakdownTotal([
      { signal: 'base', observedValue: 3, baselineOrThreshold: 3, points: 40, weight: 1, derivation: 'base' },
      { signal: 'excess', observedValue: 4, baselineOrThreshold: 3, points: 15, weight: 15, derivation: '15 per 1x' },
      { signal: 'clamp_rounding_adjustment', observedValue: 55, baselineOrThreshold: '0-100', points: 0, weight: 1, derivation: 'exact' },
    ]) === 55);
  const screen = readFileSync(new URL('./screens/AiIntelligence.tsx', import.meta.url), 'utf8');
  check('screen displays overall score basis', screen.includes('overall.scoreBasis'));
  check('screen displays section-level score basis', screen.includes('overall.scoreBasis') && screen.includes('applies to every signal'));
  check('screen shows confidence cap reason', screen.includes('sig.confidenceCapReason'));
}

// --- confidence cap: DEMO / partialErrors cap at medium, reason shown ---
{
  const demoSignals = deriveRiskSignals(demoCtx);
  check('demo: no high confidence', demoSignals.every((x) => x.confidence !== 'high'));
  check('demo: cap reason shown', demoSignals.some((x) => (x.confidenceCapReason ?? '').includes('DEMO')));
  const liveSignals = deriveRiskSignals({ ...demoCtx, source: 'live' });
  check('live clean: high confidence kept', liveSignals.some((x) => x.confidence === 'high'));
  check('live clean: no cap reasons', confidenceCapReasons({ ...demoCtx, source: 'live' }).length === 0);
  const partial = deriveRiskSignals({
    ...demoCtx, source: 'live', partialErrors: ['Policy inspection: RPC timeout'],
  });
  check('partialErrors: no high confidence', partial.every((x) => x.confidence !== 'high'));
  check('partialErrors: reason names source', partial.some((x) => (x.confidenceCapReason ?? '').includes('Policy inspection')));
  const overall = overallRisk([...partial]);
  check('overall capped at medium', overall.confidence === 'medium' && (overall.confidenceCapReason ?? '').includes('capped at medium'));
  const report = buildIncidentReport(demoCtx, buildInvestigation(demoCtx), demoSignals, '2026-12-11T00:00:00Z');
  check('report shows cap reason', report.includes('confidence capped at medium'));
}

// --- prioritized recommendations: severity-sorted next checks ---
{
  const signals = deriveRiskSignals(demoCtx);
  const recs = prioritizedRecommendations(signals);
  check('prioritized recs exist', recs.length > 0 && recs[0].startsWith('P1 — check'));
  const ranks = recs.map((r) => (r.includes('(CRITICAL)') ? 3 : r.includes('(HIGH)') ? 2 : 1));
  check('prioritized recs severity-sorted', ranks.every((v, i) => i === 0 || ranks[i - 1] >= v));
  const report = buildIncidentReport(demoCtx, buildInvestigation(demoCtx), signals, '2026-12-11T00:00:00Z');
  check('report has prioritized next checks', report.includes('## Prioritized next checks'));
}

// --- investigation caps: bounded nodes/edges/timeline, omission disclosed ---
{
  const many = makeIntel({
    history: {
      items: Array.from({ length: 200 }, (_, i) => ({
        userOpHash: ('0x' + i.toString(16).padStart(64, '0')) as never,
        sender: USER as never, paymaster: USER as never,
        policyId: POLICY_ID as never, status: 'rejected-preflight' as const,
        validationGas: 0n, postOpGas: 0n, totalCostWei: 0n,
        rejectionCode: 'QUOTA_EXCEEDED', rejectionReason: 'x',
        timestamp: 1_700_000_000n + BigInt(i),
      })),
    },
  });
  const inv = buildInvestigation({ ...demoCtx, intel: many });
  check('nodes capped', inv.nodes.length <= INVESTIGATION_NODE_CAP);
  check('edges capped', inv.edges.length <= INVESTIGATION_EDGE_CAP);
  check('timeline capped', inv.timeline.length <= INVESTIGATION_TIMELINE_CAP);
  check('truncation disclosed', (inv.truncated?.nodesOmitted ?? 0) > 0
    && inv.facts.some((f) => f.includes('truncated')));
  check('policy+user nodes kept', inv.nodes.some((n) => n.kind === 'policy') && inv.nodes.some((n) => n.kind === 'user'));
  const small = buildInvestigation(demoCtx);
  eq('small investigation not truncated', small.truncated?.nodesOmitted, 0);
}

// --- static a11y contract: loading status, latest-only live, 44px targets ---
{
  const screen = readFileSync(new URL('./screens/AiIntelligence.tsx', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('./components/CopilotPanel.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
  check('Risk Signals loading role=status', screen.includes('role="status"') && screen.includes('Loading risk signals'));
  check('copilot live region latest only', panel.includes('aria-live="polite" aria-atomic="true"')
    && !panel.includes('<div aria-live="polite" aria-label="Copilot answers">'));
  check('suggested questions 44px class', panel.includes('copilot-suggested') && css.includes('.btn.copilot-suggested'));
  check('primary buttons 44px', css.includes('.btn.primary { min-height: 44px; }'));
  check('edge lookup via Map', screen.includes('nodeLabelById.get'));
}


// --- S2b integrity: sanitizer must not leak URL credentials ---
{
  const u = sanitizeEvidenceText('rpc https://alice:secretpw@rpc.example.com/v2/KEY123 down');
  check('sanitize redacts userinfo password', !u.includes('secretpw'), u);
  check('sanitize redacts path api key after userinfo', !u.includes('KEY123'), u);
  const w = sanitizeEvidenceText('ws wss://rpc.example.com/v2/KEY456 down');
  check('sanitize redacts wss path api key', !w.includes('KEY456'), w);
  const q = sanitizeEvidenceText('rpc https://rpc.example.com?token=KEY789 down');
  check('sanitize redacts token query value', !q.includes('KEY789'), q);
  const b = sanitizeEvidenceText('authorization: bearer KEY000');
  check('sanitize redacts bearer token', !b.includes('KEY000'), b);
}

// --- bughunt 2026-12-12: sanitizer gaps (JSON secrets, Basic auth,
// scheme-relative/ftp URLs, zero-width split, invalid maxLength) ---
{
  const j = sanitizeEvidenceText('{"apiKey":"sk-live-123","password": "hunter2"}');
  check('sanitize redacts JSON-shaped secrets', !j.includes('sk-live-123') && !j.includes('hunter2'), j);
  const b = sanitizeEvidenceText('Authorization: Basic dXNlcjpwYXNz Bearer: tok-123');
  check('sanitize redacts Basic credentials + Bearer colon form', !b.includes('dXNlcjpwYXNz') && !b.includes('tok-123'), b);
  const s = sanitizeEvidenceText('see //user:pass@rpc.example/v2/KEY123 and ftp://user:pass@host/path');
  check('sanitize redacts scheme-relative + ftp credential URLs', !s.includes('pass@') && !s.includes('KEY123'), s);
  const z = sanitizeEvidenceText('api\u200bKey=secret123');
  check('sanitize zero-width cannot split a key name', !z.includes('secret123'), z);
  eq('sanitize maxLength 0 returns empty, not near-full text', sanitizeEvidenceText('hello secret world', 0), '');
  check('sanitize maxLength NaN still caps', sanitizeEvidenceText('x'.repeat(500), NaN).length <= 280);
}

console.log(`aiIntelligence.test.ts: ${passed} passed, ${failed} failed`);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} ai-intelligence test(s) failed`);
