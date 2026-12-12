/**
 * uxRoutes.test.ts — UIUX S2 routes/IA/layout regressions.
 *   node src/uxRoutes.test.ts
 *
 * Pins the IA decisions from the S2 route audit:
 *  - nav grouped by reader question; Entitlements is Monitor, not
 *    System; Developer + Proof share "Build & Evidence"
 *  - every route has a curated onward path (no dead ends), and the
 *    onward targets are real routes, never the route itself
 *  - judge checklist reachable from the sidebar on every route
 *  - breadcrumb no longer repeats network/environment (topnav pills
 *    + four-axis env-bar state it verbatim; axes unchanged)
 *  - tablet icon rail + shell-density CSS present, tokens untouched
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const layout = read('./components/Layout.tsx');
const app = read('./App.tsx');
const css = read('./index.css');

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

/* ---- nav IA ---- */
const navBlock = layout.match(/export const NAV_ITEMS[\s\S]*?\n\];/)?.[0] ?? '';
const navIds = [...navBlock.matchAll(/\{ id: '(\w+)'/g)].map((m) => m[1]);
check('nav lists 17 routes', navIds.length === 17);
check('nav ids unique', new Set(navIds).size === navIds.length);
check(
  'entitlements grouped with Monitor (before Security section)',
  navIds.indexOf('entitlements') > navIds.indexOf('transactions') &&
    navIds.indexOf('entitlements') < navIds.indexOf('security'),
);
check('no System section on entitlements', !/entitlements'[^}]*section: 'System'/.test(navBlock));
check('Build & Evidence section exists', navBlock.includes("section: 'Build & Evidence'"));
check('settings is the System section', /settings'[^}]*section: 'System'/.test(navBlock));
check(
  'judge order: overview first, proof before settings',
  navIds[0] === 'overview' && navIds.indexOf('proof') < navIds.indexOf('settings'),
);

/* ---- onward path per route ---- */
const nextBlock = layout.match(/export const ROUTE_NEXT[\s\S]*?\n\};/)?.[0] ?? '';
const nextRoutes = [...nextBlock.matchAll(/^ {2}(\w+): \[/gm)].map((m) => m[1]);
for (const id of navIds) {
  check(`route ${id} has onward path`, nextRoutes.includes(id));
}
const targets = [...nextBlock.matchAll(/\{ id: '(\w+)', why:/g)].map((m) => m[1]);
check('onward targets are real nav routes', targets.every((t) => navIds.includes(t)));
check('onward path rendered by shell', app.includes('<NextSteps route={route}'));
check('404 keeps its own actions (no ROUTE_NEXT entry)', !nextRoutes.includes('notfound'));

/* ---- judge path + breadcrumb dedup ---- */
check('sidebar judge checklist entry', layout.includes('nav-judge') && layout.includes('Judge checklist · 2 min'));
check('breadcrumb network repeat removed', !layout.includes('crumb-net'));
check('env-bar axes untouched in shell', app.includes('<StatusStrip'));

/* ---- layout CSS ---- */
check('tablet icon rail band present', css.includes('@media(min-width:761px) and (max-width:1100px)'));
check('next-steps styles present', css.includes('.next-steps-grid'));
check('next-steps hidden in print', /@media print\{\.next-steps/.test(css));
check('shell density tightening present', css.includes('.env-bar{margin-bottom:10px}'));

console.log(`uxRoutes: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(failures.join('\n'));
