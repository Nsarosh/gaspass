/**
 * judgeGuide.test.ts — Round 8 S3: judge narrative, architecture
 * diagram data, and FAQ search honesty + ranking rules.
 *   node src/judgeGuide.test.ts
 */
import {
  ARCH_EDGES,
  ARCH_NODES,
  ARCH_STATUS_LABEL,
  FAQ_CATEGORIES,
  FAQ_ENTRIES,
  JUDGE_NARRATIVE,
  archColumns,
  parseGuideDeepLink,
  searchFaq,
  tokenize,
} from './judgeGuide.ts';
import { parseJudgeGuideRequest } from './onboarding.ts';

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
const topId = (q: string, cat?: Parameters<typeof searchFaq>[1]) =>
  searchFaq(q, cat)[0]?.entry.id;

/* ---- Narrative: 3 acts, each bounded and linked ---- */
check('narrative has exactly 3 acts (problem, bound, proof)',
  JUDGE_NARRATIVE.length === 3 &&
    JUDGE_NARRATIVE[0].step.includes('problem') &&
    JUDGE_NARRATIVE[1].step.includes('bound') &&
    JUDGE_NARRATIVE[2].step.includes('proof'));
check('every act states what it does not claim',
  JUDGE_NARRATIVE.every((a) => a.notClaimed.startsWith('Not claimed:') && a.notClaimed.length > 40));
check('narrative names the uncomfortable limits, not softened',
  JUDGE_NARRATIVE[0].notClaimed.includes('organizer-gated') &&
    JUDGE_NARRATIVE[1].notClaimed.includes('advisory-only') &&
    JUDGE_NARRATIVE[2].notClaimed.includes('direct handleOps') &&
    JUDGE_NARRATIVE[2].notClaimed.includes('no indexer'));
check('narrative links: external are repo https, internal are hash routes',
  JUDGE_NARRATIVE.every((a) =>
    a.external
      ? a.href.startsWith('https://github.com/Nsarosh/gaspass/blob/main/')
      : a.href.startsWith('#/'),
  ));
check('narrative never claims production readiness or a public bundler',
  JUDGE_NARRATIVE.every((a) =>
    !/production-ready|public bundler (is|was) (live|proven)/i.test(`${a.body} ${a.title}`),
  ));

/* ---- Architecture: integrity + honest statuses ---- */
const nodeIds = new Set(ARCH_NODES.map((n) => n.id));
check('architecture node ids are unique', nodeIds.size === ARCH_NODES.length);
check('every edge connects existing nodes and is labelled',
  ARCH_EDGES.every((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.label.length > 2 && e.from !== e.to));
check('every node has role, detail, boundary, and a known status',
  ARCH_NODES.every((n) =>
    n.role.length > 3 && n.detail.length > 60 && n.boundary.length > 40 &&
    ARCH_STATUS_LABEL[n.status].length > 0,
  ));
check('diagram covers agent, SDK, transport, EntryPoint, paymaster, registry, quota, defender, target, detector, dashboard',
  ['agent', 'sdk', 'transport', 'entrypoint', 'paymaster', 'registry', 'quota', 'defender', 'target', 'detector', 'dashboard']
    .every((id) => nodeIds.has(id)));
check('transport node is off-scoped: own shim live-proven, no public bundler',
  (() => {
    const n = ARCH_NODES.find((x) => x.id === 'transport');
    return n?.status === 'off-scoped' &&
      n.detail.includes('self-hosted loopback shim (op6, 2026-12-13)') &&
      n.detail.includes('no public ERC-4337 bundler') &&
      !n.detail.includes('mock bundler only');
  })());
check('quota node is off-scoped (advisory-only), detector+dashboard read-only',
  ARCH_NODES.find((n) => n.id === 'quota')?.status === 'off-scoped' &&
    ARCH_NODES.find((n) => n.id === 'detector')?.status === 'read-only' &&
    ARCH_NODES.find((n) => n.id === 'dashboard')?.status === 'read-only');
check('defender boundary keeps R-23/streams scoping attached',
  (ARCH_NODES.find((n) => n.id === 'defender')?.boundary ?? '').includes('R-23'));
check('columns are contiguous from 0 and contain every node once',
  (() => {
    const cols = archColumns();
    const flat = cols.flat();
    return cols.length === 5 && cols.every((c) => c.length > 0) &&
      flat.length === ARCH_NODES.length &&
      new Set(flat.map((n) => n.id)).size === ARCH_NODES.length;
  })());
check('flow order: agent/SDK before EntryPoint before paymaster before target',
  (() => {
    const col = (id: string) => ARCH_NODES.find((n) => n.id === id)?.column ?? -1;
    return col('agent') < col('entrypoint') && col('sdk') < col('entrypoint') &&
      col('entrypoint') < col('paymaster') && col('paymaster') < col('target');
  })());

/* ---- FAQ content: sourced, categorised, limitations attached ---- */
check('FAQ has at least 14 entries with unique ids',
  FAQ_ENTRIES.length >= 14 && new Set(FAQ_ENTRIES.map((e) => e.id)).size === FAQ_ENTRIES.length);
check('every FAQ entry names a repo source document',
  FAQ_ENTRIES.every((e) => /^(docs|sdk)\//.test(e.source) || e.source.endsWith('.md')));
check('every FAQ category is used and every entry category is known',
  FAQ_CATEGORIES.every((c) => FAQ_ENTRIES.some((e) => e.category === c)) &&
    FAQ_ENTRIES.every((e) => FAQ_CATEGORIES.includes(e.category)));
check('FAQ keeps R-23, advisory-only, MED-1, no-bundler, no-audit limits',
  (() => {
    const all = FAQ_ENTRIES.map((e) => `${e.question} ${e.answer}`).join('\n');
    return all.includes('R-23') && all.includes('advisory-only') &&
      all.includes('MED-1') && /no public bundler/i.test(all) &&
      /[Nn]o independent external audit/.test(all);
  })());
check('FAQ never upgrades limits: no production-ready / live-bundler claim',
  FAQ_ENTRIES.every((e) =>
    !/is production-ready|bundler (is|was) proven live/i.test(e.answer),
  ));
check('native FAQ pins funded proof: 205 locked, after-proof balance, txs, delta 0',
  (() => {
    const native = FAQ_ENTRIES.find((e) => e.id === 'native-willpay');
    return !!native
      && native.answer.includes('205 PROS')
      && native.answer.includes('204.997850804 PROS')
      && native.answer.includes('21 sponsored cumulative')
      && native.answer.includes('0.002149196 PROS')
      && native.answer.includes('budgets 0/0 fail-closed')
      && native.answer.includes('10 gwei')
      && native.answer.includes('0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8')
      && native.answer.includes('0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992')
      && native.answer.includes('0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af')
      && native.answer.includes('sender delta 0 wei')
      && native.answer.includes('UNKNOWN')
      && !/funding (still )?pending|nothing funded|locked balance 0/i.test(native.answer);
  })());
check('narrative + FAQ carry no stale funding-pending native copy',
  !/funding (still )?pending|nothing funded yet/i.test(
    JUDGE_NARRATIVE.map((a) => `${a.body} ${a.notClaimed}`).join('\n')
    + FAQ_ENTRIES.map((e) => e.answer).join('\n')));

/* ---- Search: ranking, synonyms, AND semantics, empty states ---- */
check('empty query returns all entries in authored order, score 0',
  (() => {
    const r = searchFaq('');
    return r.length === FAQ_ENTRIES.length &&
      r.every((x, i) => x.entry.id === FAQ_ENTRIES[i].id && x.score === 0);
  })());
check('whitespace/punctuation-only query behaves as empty',
  searchFaq('  ?! ').length === FAQ_ENTRIES.length);
check('“bundler” ranks the no-bundler answer first',
  topId('bundler') === 'no-bundler');
check('“streams” and “r-23” both rank the R-23 answer first',
  topId('streams') === 'streams-r23' && topId('r-23') === 'streams-r23');
check('synonym: “hacked sponsor” finds the compromised-key answer',
  topId('hacked sponsor') === 'sponsor-key-compromised');
check('synonym: “install” finds quickstart/npm answers',
  ['run-quickstart', 'npm-sdk'].includes(topId('install') ?? ''));
check('multi-token AND: “quota concurrent” matches, “quota banana” does not',
  searchFaq('quota concurrent').length > 0 && searchFaq('quota banana').length === 0);
check('no match returns [] — never a guessed closest answer',
  searchFaq('banana').length === 0 && searchFaq('zzzzqq').length === 0);
check('category filter restricts before ranking',
  searchFaq('', 'Limits').every((r) => r.entry.category === 'Limits') &&
    searchFaq('bundler', 'Why').every((r) => r.entry.category === 'Why'));
check('question match outranks answer-only match',
  (() => {
    const r = searchFaq('verify');
    return r.length > 1 && r[0].score > r[r.length - 1].score;
  })());
check('results are sorted by descending score',
  (() => {
    const r = searchFaq('gas');
    return r.every((x, i) => i === 0 || r[i - 1].score >= x.score);
  })());
check('tokenize folds r-23 and strips punctuation',
  JSON.stringify(tokenize('R-23, streams!')) === JSON.stringify(['r23', 'streams']));

/* ---- Deep links ---- */
check('deep link: faq with query parses',
  JSON.stringify(parseGuideDeepLink('#/overview?guide=faq&q=bundler')) ===
    JSON.stringify({ target: 'faq', query: 'bundler' }));
check('deep link: architecture without query parses',
  JSON.stringify(parseGuideDeepLink('#/overview?guide=architecture')) ===
    JSON.stringify({ target: 'architecture' }));
/* ---- R9 S1: sessionStorage handoff is untrusted input ---- */
check('guide request: valid faq request parses with trimmed query',
  JSON.stringify(parseJudgeGuideRequest('{"target":"faq","query":" bundler "}')) ===
    JSON.stringify({ target: 'faq', query: 'bundler' }));
check('guide request: non-string query degrades to section jump, never throws in searchFaq',
  JSON.stringify(parseJudgeGuideRequest('{"target":"faq","query":{"x":1}}')) ===
    JSON.stringify({ target: 'faq' }) &&
    JSON.stringify(parseJudgeGuideRequest('{"target":"faq","query":42}')) ===
      JSON.stringify({ target: 'faq' }));
check('guide request: malformed/unknown/null entries return null',
  parseJudgeGuideRequest('{not json') === null &&
    parseJudgeGuideRequest('{"target":"banana","query":"x"}') === null &&
    parseJudgeGuideRequest('null') === null &&
    parseJudgeGuideRequest(null) === null);
check('guide request: query is length-capped',
  (parseJudgeGuideRequest(JSON.stringify({ target: 'faq', query: 'a'.repeat(500) }))?.query
    ?.length ?? 0) === 200);

check('deep link: unknown guide / no query string returns null (never guesses)',
  parseGuideDeepLink('#/overview?guide=banana') === null &&
    parseGuideDeepLink('#/overview') === null &&
    parseGuideDeepLink('#/proof?tab=userops') === null);

if (failed > 0) {
  throw new Error(
    `judgeGuide.test.ts: ${failed} check(s) failed, ${passed} passed:\n${failures.join('\n')}`,
  );
}
console.log(
  `judgeGuide.test.ts: all ${passed} checks passed — 3-act narrative with ` +
    'not-claimed boundaries, architecture integrity + honest statuses, ' +
    `${FAQ_ENTRIES.length} sourced FAQ entries, ranked synonym search with ` +
    'AND semantics and honest empty results, guide deep links.',
);
