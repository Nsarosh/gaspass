/**
 * judgePath.test.ts — Day 2 UX honesty rules for the first-screen
 * proof and the "Verify in 2 minutes" judge path.
 *   node src/judgePath.test.ts
 */
import {
  ENVIRONMENT_DEFINITION,
  ENVIRONMENT_LABEL,
  JUDGE_STEPS,
  LIMITATIONS_SUMMARY,
  deriveEnvironmentKind,
} from './judgePath.ts';
import { LIVE_OPS, accountingTotals, verifyLiveEvidence } from './data/liveEvidence.ts';
import { CONTRACT_SIZES } from './data/proofEvidence.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    failures.push(`FAIL: ${name}`);
  }
}

/* Environment word: LIVE only on an answered connected RPC check. */
check('demo is DEMO even if a status says connected',
  deriveEnvironmentKind({ source: 'demo', connectionStatus: 'connected' }) === 'demo');
check('live + connected is LIVE',
  deriveEnvironmentKind({ source: 'live', connectionStatus: 'connected' }) === 'live');
check('live + pending (null) is UNKNOWN, never LIVE',
  deriveEnvironmentKind({ source: 'live', connectionStatus: null }) === 'unknown');
check('live + loading is UNKNOWN even with a stale connected status',
  deriveEnvironmentKind({ source: 'live', connectionStatus: 'connected', connectionLoading: true }) === 'unknown');
check('live + disconnected is UNKNOWN',
  deriveEnvironmentKind({ source: 'live', connectionStatus: 'disconnected' }) === 'unknown');
check('live + error is UNKNOWN',
  deriveEnvironmentKind({ source: 'live', connectionStatus: 'error' }) === 'unknown');
check('every kind has a label and a definition',
  (Object.keys(ENVIRONMENT_LABEL) as Array<keyof typeof ENVIRONMENT_LABEL>).every(
    (k) => ENVIRONMENT_LABEL[k].length > 0 && ENVIRONMENT_DEFINITION[k].length > 20,
  ));

/* First-screen numbers are computed from the evidence bases. */
check('I1 ledger is exactly five UserOps (op1–op5)', LIVE_OPS.length === 5);
check('judge step 1 names Dec-13 strip outside the ledger',
  JUDGE_STEPS[0].detail.includes('Dec-13 live-proofs strip') &&
  JUDGE_STEPS[0].detail.includes('outside the I1 ledger') &&
  JUDGE_STEPS[0].notProven.includes('I1 totals cover op2–op5 only'));
check('no judge step claims nothing beyond five / no bundler claim',
  JUDGE_STEPS.every((s) => !/nothing beyond|no bundler claim is made/.test(`${s.detail} ${s.notProven}`)));
check('four included, one failed bundle',
  LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success).length === 4);
check('I1 identity holds on the live record (computed)',
  verifyLiveEvidence().length === 0);
const totals = accountingTotals();
check('I1 totals: realised + unspent = settled (wei-exact gwei arithmetic)',
  totals.realisedGwei + totals.unspentGwei === totals.settledGwei);
check('paymaster margin arithmetic: size + margin = EIP-170 limit',
  CONTRACT_SIZES.livePaymaster + CONTRACT_SIZES.livePaymasterMargin ===
    CONTRACT_SIZES.eip170Limit);

/* Judge path: bounded, linked, and every step states its boundary. */
check('judge path has 5 steps', JUDGE_STEPS.length === 5);
check('every step has budget, detail, not-proven boundary, and link',
  JUDGE_STEPS.every(
    (s) => s.budget.length > 0 && s.detail.length > 20 && s.notProven.length > 20 &&
      s.href.length > 0 && s.linkLabel.length > 0,
  ));
check('in-app steps use hash routes; external steps are https repo links',
  JUDGE_STEPS.every((s) =>
    s.external
      ? s.href.startsWith('https://github.com/Nsarosh/gaspass/blob/main/')
      : s.href.startsWith('#/'),
  ));
check('judge path covers proof, transactions, judge-repro, limitations',
  JUDGE_STEPS.some((s) => s.href === '#/proof') &&
    JUDGE_STEPS.some((s) => s.href === '#/transactions') &&
    JUDGE_STEPS.some((s) => s.href.endsWith('/judge-repro.sh')) &&
    JUDGE_STEPS.some((s) => s.href.endsWith('/docs/LIMITATIONS.md')));

/* Limitations: the uncomfortable rows are present, not softened. */
check('limitations include R-23 closed-scoped',
  LIMITATIONS_SUMMARY.some((r) => r.title.includes('R-23') && r.detail.includes('CLOSED on the R-23 closure unit only') && r.detail.includes('OPEN-but-unarmed')) &&
    JUDGE_STEPS.every((s) => !/R-23 remains OPEN/.test(s.notProven)));
check('limitations include streams OFF on dashboard-read units, QuotaEngine advisory-only, and browser-local bounded detector feed (never unwired/no-feed)',
  LIMITATIONS_SUMMARY.some((r) => r.title.includes('Streams OFF')) &&
    LIMITATIONS_SUMMARY.some((r) => r.title.includes('advisory-only')) &&
    LIMITATIONS_SUMMARY.some((r) => /browser-local and bounded/.test(`${r.title} ${r.detail}`) &&
      r.detail.includes('Sponsor Intelligence / Risk Signals') && r.detail.includes('D2') &&
      r.detail.includes('2026-12-11')) &&
    LIMITATIONS_SUMMARY.every((r) => !/unwired|no detector feed/i.test(`${r.title} ${r.detail}`)) &&
    JUDGE_STEPS.every((s) => !/unwired|no detector feed/i.test(`${s.detail} ${s.notProven}`)));
check('no limitation row claims production readiness',
  LIMITATIONS_SUMMARY.every((r) => !/production-ready/i.test(`${r.title} ${r.detail}`)));

if (failed > 0) {
  throw new Error(
    `judgePath.test.ts: ${failed} check(s) failed, ${passed} passed:\n${failures.join('\n')}`,
  );
}
console.log(
  `judgePath.test.ts: all ${passed} checks passed — LIVE only on answered connected RPC, ` +
    '5 I1-ledger UserOps (4 included) + Dec-13 proofs outside it, I1 computed wei-exact, paymaster margin arithmetic, ' +
    '5-step judge path with not-proven boundaries.',
);
