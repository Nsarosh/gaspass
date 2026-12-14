/**
 * uxRound5.test.ts — Round 5 S2 UI/UX final invariants.
 * Source-level pins for the defects the real axe audit + bundle
 * measurement found; the audit itself is app/scripts/a11y-audit.mjs
 * (needs Chrome, so it is not part of this suite).
 *   node src/uxRound5.test.ts
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./index.css');
const app = read('./App.tsx');
const statusBar = read('./components/StatusBar.tsx');
const charts = read('./components/charts.tsx');
const proof = read('./screens/ProofVerification.tsx');
const layout = read('./components/Layout.tsx');
const vite = read('../vite.config.ts');
const budget = read('../../scripts/check-bundle-budget.mjs');

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}

/* Performance: viem must stay out of the eager path. */
for (const [name, src] of [
  ['format.ts', read('./format.ts')],
  ['query.ts', read('./query.ts')],
  ['charts.tsx', charts],
  ['overviewCharts.tsx', read('./components/overviewCharts.tsx')],
] as const) {
  check(`${name} has no viem value import`,
    !/^import \{[^}]*\} from 'viem';/m.test(src.replace(/import type[^;]*;/g, '')));
}
check('vendor chunk is React-only (function manualChunks)',
  vite.includes("node_modules\\/(react|react-dom|scheduler)\\/"));
check('viem is not manual-chunked (preload-helper trap)',
  !vite.includes("return 'viem'"));
check('font preload plugin present', vite.includes('gaspass-font-preload'));
check('bundle gate guards lazy-chain preloads',
  budget.includes('modulepreload guard'));
check('bundle gate initial budget recorded at 175k (integration merge raise, reason in script)',
  budget.includes('INITIAL_GZIP_MAX = 175_000'));

/* Live-mode states: age, STALE label, offline, auto-recheck. */
check('env-bar shows checked age', statusBar.includes('Checked ${ageLabel}'));
check('env-bar labels STALE readings', statusBar.includes('freshness-stale'));
check('offline banner exists', app.includes('You are offline.'));
check('auto-recheck is connection-axis only',
  app.includes('setConnectionTick') && app.includes('shouldRecheckConnection'));
check('recheck pauses when hidden/offline',
  app.includes("document.visibilityState === 'visible'") &&
  app.includes('navigator.onLine'));

/* Axe fixes. */
check('inline links underlined (link-in-text-block)',
  css.includes('.first-proof a, .judge-guide a'));
check('no aria-label on bare svg children (aria-prohibited-attr)',
  !charts.includes('<g key={p.label} aria-label') &&
  !/aria-label=\{`\$\{s\.label\}/.test(charts));
check('proof tables have no empty header (empty-table-header)',
  !proof.includes('<th scope="col" />'));
check('bell badge is a dot, not visible text (label-content-name-mismatch)',
  layout.includes('ping ping-dot') && !layout.includes('aria-hidden="true">1</span>'));
check('scrollable regions become focusable only while overflowing',
  app.includes('scrollWidth > el.clientWidth + 1') &&
  app.includes('Scrollable table'));
check('sr-only in table cells cannot escape the scroll clip',
  css.includes('th:has(> .sr-only)'));
check('mobile query inputs avoid iOS focus zoom',
  css.includes('.query-bar .input { font-size: 16px; min-height: 44px; }'));

console.log(`uxRound5: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} ux-round5 test(s) failed`);
