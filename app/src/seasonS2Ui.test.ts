/**
 * seasonS2Ui.test.ts — Season S2 UI/a11y/perf regressions.
 *   node src/seasonS2Ui.test.ts
 *
 * Pins the defects this pass found in the shipped app:
 *  - a dangling CSS selector list swallowed @keyframes premium2-enter
 *    (esbuild "Unexpected @keyframes" warning on every build; the
 *    .main settle animation never existed in the shipped CSS)
 *  - the Overview lookup input missed the 16px iOS zoom floor
 *    (.mono but not .input), so focusing it zoomed mobile Safari
 *  - chart tables could widen their card on mobile instead of
 *    scrolling inside it (and were not keyboard-scrollable regions)
 *  - the event heatmap claimed "all observed activity" in the last
 *    active bucket even when earlier buckets were active, and put
 *    focusable labelled cells inside a role="img" (presentational
 *    children — the labels were unreachable)
 *  - OutcomeTicks' accessible name omitted which op failed; the
 *    per-op detail lived only in hover title attributes
 *  - aria-label on <p>/<dl> (prohibited, ignored by AT) on Overview
 *  - offline + RPC-error banners stacked two role="alert"s stating
 *    UNKNOWN and stale at once
 *  - the scrollable-table scan read layout on every DOM mutation
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./index.css');
const app = read('./App.tsx');
const overview = read('./screens/Overview.tsx');
const dataviz = read('./components/dataviz.tsx');
const visualizations = read('./components/visualizations.tsx');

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

/* ---- CSS validity: no dangling selector before @keyframes ---- */
check('focus selector list is closed before the motion block',
  css.includes('.nav-item:focus-visible,.btn:focus-visible,.tab:focus-visible{\n  outline:var(--focus-width) solid var(--focus);outline-offset:var(--focus-offset)}'));
check('no selector list dangles into @keyframes premium2-enter',
  !css.includes('.tab:focus-visible,\n\n/* ---- motion:'));
check('premium2-enter keyframes and .main settle survive',
  css.includes('@keyframes premium2-enter{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}') &&
  css.includes('.main>*{animation:premium2-enter var(--motion-slow) var(--ease-out)}'));

/* ---- mobile input zoom floor + chart-table scroll ---- */
check('Overview lookup input reaches the 16px iOS floor on mobile',
  css.includes('@media(max-width:760px){.tq-overview .tq-search-input{font-size:16px}}'));
check('chart tables scroll inside their card',
  css.includes('.chart-table{overflow-x:auto;overscroll-behavior:contain}'));
check('chart tables join the keyboard-scrollable region scan',
  app.includes("'.table-wrap, .table-scroll, .chart-table'"));

/* ---- heatmap: honest summary, reachable cell labels ---- */
check('heatmap summary names every active bucket, not just the last',
  visualizations.includes('observed activity in buckets ${activeBuckets.join') &&
  visualizations.includes('all observed activity in bucket ${activeBuckets[0]}'));
check('heatmap is a group, not an img with focusable children',
  visualizations.includes('className="heatmap-grid"') &&
  visualizations.includes('role="group"') &&
  !visualizations.includes('all observed activity in bucket ${lastActive + 1}'));
check('filled heatmap cells are focusable labelled imgs; empty cells decorative',
  visualizations.includes("{ tabIndex: 0, role: 'img' as const, 'aria-label': c.title }") &&
  visualizations.includes("{ 'aria-hidden': true }"));
check('heatmap cells keep a visible focus ring + forced-colors border',
  css.includes('.heatmap-cell:focus-visible{outline:2px solid var(--focus);outline-offset:1px}') &&
  css.includes('@media(forced-colors:active){.heatmap-cell{border:1px solid CanvasText!important}'));

/* ---- OutcomeTicks: per-op outcome in the accessible name ---- */
check('OutcomeTicks name states each item outcome + detail (not title-only)',
  dataviz.includes("i.ok === true ? 'succeeded' : i.ok === false ? 'failed' : 'not applicable'") &&
  dataviz.includes('aria-hidden="true"'));

/* ---- no prohibited aria-label on generic elements (Overview) ---- */
check('tq-network paragraph carries no prohibited aria-label',
  overview.includes('<p className="tq-network">') &&
  !overview.includes('aria-label="Network and RPC status"'));
check('budget trio dl carries no prohibited aria-label',
  !overview.includes('aria-label="Sponsor budget: total, spent, reserved"'));
check('loading ledgers region is a status, so its label is allowed',
  overview.includes('role="status" aria-busy="true" aria-label="Loading key ledgers"'));

/* ---- RPC UNKNOWN vs offline: one alert, root cause wins ---- */
check('RPC banner is suppressed while the browser is offline',
  app.includes("dataSource === 'live' &&\n      online &&\n      !connection.loading &&"));
check('offline banner still states stale-until-online honestly',
  app.includes('You are offline.') && app.includes('must be treated as stale'));

/* ---- perf: table scan coalesced per frame ---- */
check('scrollable-table scan is rAF-coalesced, not per-mutation',
  app.includes('const observer = new MutationObserver(scheduleScan);') &&
  app.includes('window.requestAnimationFrame') &&
  app.includes('window.cancelAnimationFrame(frame)'));

console.log(`seasonS2Ui: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
if (failed > 0) throw new Error(failures.join('\n'));
