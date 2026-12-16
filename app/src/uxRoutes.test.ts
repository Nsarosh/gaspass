/**
 * uxRoutes.test.ts — UIUX S2 routes/IA/layout regressions.
 *   node src/uxRoutes.test.ts
 *
 * Pins the IA decisions from the S2 route audit:
 *  - judge critical path first (Judge path: Overview -> Proof ->
 *    Developer Hub, numbered), then question groups (Monitor/
 *    Policies/Security/Insights/System), same 17 routes/hashes,
 *    unique icon per route, collapsible groups
 *  - every route has a curated onward path (no dead ends), and the
 *    onward targets are real routes, never the route itself
 *  - judge checklist pinned (navy) in the sidebar on every route
 *  - ONE topbar band: breadcrumb + search + status pill popover
 *    (four axes verbatim) + refresh + theme + overflow; no permanent
 *    network/wallet/bell, no breadcrumb row, no env-bar band
 *  - mobile bottom bar <=760px; 240px sidebar / 56px topbar tokens
 */
import { readFileSync } from 'node:fs';
import { parseTabParam, tabHash } from './tabDeepLink.ts';
import { parseRouteHash, ROUTE_IDS } from './routeHash.ts';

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
check('nav lists 16 routes', navIds.length === 16);
check('nav ids unique', new Set(navIds).size === navIds.length);
check(
  'judge path first, then question groups (Judge/Monitor/Policies/Security/Insights/System)',
  JSON.stringify(navIds) === JSON.stringify([
    'overview', 'proof', 'developer',
    'sponsorship', 'transactions',
    'policies', 'entitlements', 'reservations', 'streams',
    'security', 'trust',
    'analytics', 'accounting', 'intelligence', 'optimizer',
    'settings',
  ]),
);
check('six group sections marked', (navBlock.match(/section: '/g) ?? []).length === 6);
const navIcons = [...navBlock.matchAll(/icon: '([\w-]+)'/g)].map((m) => m[1]);
check('unique icon per route', navIcons.length === 16 && new Set(navIcons).size === 16);
check('no System section on entitlements', !/entitlements'[^}]*section: 'System'/.test(navBlock));
check('Judge path section exists with numbered steps 1-2-3', navBlock.includes("section: 'Judge path'") && navBlock.includes('step: 1') && navBlock.includes('step: 2') && navBlock.includes('step: 3') && layout.includes('nav-step') && layout.includes('judge path step ${item.step} of 3'));
check('settings is the System section', /settings'[^}]*section: 'System'/.test(navBlock));
check(
  'judge order: overview -> proof -> developer are the first three',
  navIds[0] === 'overview' && navIds[1] === 'proof' && navIds[2] === 'developer',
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
check('onward-path ids unique per route (no duplicate React key/card, bug-hunt 2026-12-16)',
  [...nextBlock.matchAll(/^ {2}(\w+): \[([\s\S]*?)\n {2}\]/gm)].every((m) => {
    const ids = [...m[2].matchAll(/\{ id: '(\w+)', why:/g)].map((x) => x[1]);
    return new Set(ids).size === ids.length;
  }));

/* ---- judge path + one-band topbar ---- */
check('sidebar judge checklist entry pinned', layout.includes('sidebar-judge') && layout.includes('nav-judge') && layout.includes('Judge checklist · 2 min'));
check('breadcrumb lives in topbar, no breadcrumb row', layout.includes('topnav-crumbs') && !layout.includes('className="crumbs"'));
check('four axes preserved in status popover (not deleted)',
  app.includes('<StatusStrip') && app.includes('variant="popover"') &&
  layout.includes('statusDetail') && layout.includes('id="status-popover"'));
check('no permanent network/wallet/bell chrome',
  !layout.includes('net-pill') && !layout.includes('wallet-pill') && !layout.includes("name=\"bell\""));
check('honest chrome content preserved in overflow/status',
  layout.includes('No wallet · read-only') && layout.includes('No notification feed') &&
  layout.includes('only network the dashboard reads'));
check('status pill honesty: LIVE only when connected, else UNKNOWN/DEMO',
  layout.includes("connection?.status === 'connected'") && layout.includes("'UNKNOWN'") &&
  layout.includes('not a health verdict'));
check('mobile bottom bar: Overview/Proof/Developer/Transactions/More (judge path order)',
  layout.includes('bottom-nav') && layout.includes('BOTTOM_NAV') &&
  layout.includes('More — open full navigation') &&
  css.includes('@media(max-width:760px)') && css.includes('.bottom-nav{display:flex'));

/* ---- layout CSS ---- */
check('tablet icon rail band present', css.includes('@media(min-width:761px) and (max-width:1100px)'));
check('next-steps styles present', css.includes('.next-steps-grid'));
check('next-steps hidden in print', /@media print\{\.next-steps/.test(css));
check('shell tokens: 240px sidebar, 64px rail, 56px topbar, 34px nav row',
  css.includes('--sidebar-w: 240px') && css.includes('--sidebar-w-collapsed: 64px') &&
  css.includes('--topnav-h: 56px') && css.includes('--nav-item-h: 34px'));
check('shell layer is token-based (no hex in S1 shell layer)',
  !/#[0-9a-fA-F]{3,8}\b/.test(css.slice(css.indexOf('Taostats-quality shell (S1)'))));

/* ---- tab deep links (A-Z audit S2: Attack Replay orphan) ---- */
const SEC = ['overview', 'reference', 'events', 'replay'] as const;
check('security replay deep link parses', parseTabParam('#/security?tab=replay', SEC, 'overview') === 'replay');
check('unknown/absent tab falls back', parseTabParam('#/security?tab=nope', SEC, 'overview') === 'overview' && parseTabParam('#/security', SEC, 'overview') === 'overview');
check('substring tab value does not match (playgroundXYZ)', parseTabParam('#/developer?tab=playgroundXYZ', ['quickstart', 'playground'] as const, 'quickstart') === 'quickstart');
check('tabHash round-trips', tabHash('security', 'replay') === '#/security?tab=replay' && parseTabParam(tabHash('developer', 'api'), ['quickstart', 'api'] as const, 'quickstart') === 'api');
const security = read('./screens/SecurityCenter.tsx');
const devhub = read('./screens/DeveloperHub.tsx');
const replay = read('./screens/AttackReplay.tsx');
check('Security Center wires tab deep link + hashchange + replaceState',
  security.includes('parseTabParam(window.location.hash, SECURITY_TABS') &&
  security.includes("tabHash('security', next)") && security.includes('onChange={selectTab}'));
check('Developer Hub wires every-tab deep link (no substring match)',
  devhub.includes('parseTabParam(window.location.hash, DEVELOPER_TABS') &&
  devhub.includes("tabHash('developer', next)") && !devhub.includes("includes('tab=playground')"));
check('Attack Replay buttons carry per-scenario accessible names',
  replay.includes('aria-label={`Previous step: ${scenario.title}`}') &&
  replay.includes('aria-label={`Next step: ${scenario.title}`}') &&
  replay.includes(': ${scenario.title}`'));

/* ---- route hash parsing (bughunt S1: navigation) ---- */
check('every nav route parses from its canonical hash',
  ROUTE_IDS.every((id) => parseRouteHash(`#/${id}`) === id) && ROUTE_IDS.length === 16);
check('empty/root hash is overview', parseRouteHash('') === 'overview' && parseRouteHash('#') === 'overview' && parseRouteHash('#/') === 'overview');
check('trailing slash / doubled slashes / capitalisation still resolve',
  parseRouteHash('#/proof/') === 'proof' && parseRouteHash('#//proof') === 'proof' &&
  parseRouteHash('#/Proof') === 'proof' && parseRouteHash('#proof') === 'proof');
check('deep-link query does not break routing',
  parseRouteHash('#/proof?tab=userops') === 'proof' && parseRouteHash('#/overview?guide=faq&q=bundler') === 'overview');
check('unknown route is an honest 404, never overview',
  parseRouteHash('#/nope') === 'notfound' && parseRouteHash('#/proofs') === 'notfound' &&
  parseRouteHash('#main-content') === 'notfound');
check('tab param tolerates capitalisation / trailing slash',
  parseTabParam('#/proof?tab=UserOps/', ['deployment', 'userops'] as const, 'deployment') === 'userops');
check('shell routes through parseRouteHash', app.includes('parseRouteHash(window.location.hash)'));
check('same-screen navigation scrolls to top instead of looking dead',
  app.includes('if (r === route)') && app.includes("window.scrollTo({ top: 0 })"));

/* ---- guide / checklist / hash-lookup navigation (bughunt S1) ---- */
const judgeGuide = read('./components/JudgeGuide.tsx');
check('guide deep link opens collapsed details before scrolling',
  judgeGuide.includes('HTMLDetailsElement') && judgeGuide.includes('ancestor.open = true'));
const overview = read('./screens/Overview.tsx');
const onboarding = read('./onboarding.ts');
check('judge checklist request is queued, not event-only',
  onboarding.includes('GUIDE_SHOW_STORAGE_KEY') && onboarding.includes('requestJudgeChecklist') &&
  overview.includes('GUIDE_SHOW_STORAGE_KEY') && layout.includes('requestJudgeChecklist') &&
  app.includes('requestJudgeChecklist'));
check('judge checklist request scrolls to the checklist',
  overview.includes("jumpTo('judge-checklist')"));
const explorer = read('./screens/TransactionExplorer.tsx');
check('hash search while already on Transaction Explorer is consumed',
  layout.includes('requestTxLookupPrefill(hex)') &&
  explorer.includes('TX_HASH_PREFILL_EVENT') && explorer.includes('consumeTxLookupPrefill()'));
check('bottom bar sits outside the inert main-wrap so More can close its drawer',
  layout.indexOf('</main>') >= 0 &&
  layout.indexOf('<nav className="bottom-nav"') > layout.indexOf('</main>') &&
  layout.slice(layout.indexOf('</main>'), layout.indexOf('<nav className="bottom-nav"')).includes('</div>') &&
  layout.includes('onClick={() => { onNavigate(item.id); onCloseMobile(); }}'));

console.log(`uxRoutes: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(failures.join('\n'));
