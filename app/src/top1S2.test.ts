/**
 * top1S2.test.ts — top-1 S2: 17-page consistency, Proof first-class,
 * navigation clarity.
 *   node src/top1S2.test.ts
 *
 * Pins:
 *  - six question nav groups each carry a plain-language question
 *    (group tooltip, no description text in the rail), and every
 *    route resolves to a section (breadcrumb/search previously
 *    placed only the section-leading routes)
 *  - Proof evidence finder names all five honesty states and the
 *    per-tab orientation line exists
 *  - a bytes32 policy id is never labelled Deployed or sent to the
 *    explorer /address/ route; reserve txs list all five ops with
 *    copy + explorer actions
 *  - the shared CSS consistency layer uses tokens only (no palette
 *    literals) so the sibling palette pass merges cleanly
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const layout = read('./components/Layout.tsx');
const proof = read('./screens/ProofVerification.tsx');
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

/* ---- navigation clarity ---- */
for (const section of ['Monitor', 'Policies', 'Security', 'Insights', 'Build & Evidence', 'System']) {
  check(`section guide covers ${section}`, layout.includes(`'${section}':`) || layout.includes(`${section}:`));
}
check('routeSection derives section by scanning NAV_ITEMS', layout.includes('export function routeSection'));
check('topbar breadcrumb uses routeSection', layout.includes('className="topnav-crumbs"') && layout.includes('{routeSection(route)}'));
check('breadcrumb/group/search use routeSection', (layout.match(/routeSection\(route\)/g) ?? []).length >= 3);
check('search results show derived section', layout.includes('routeSection(s.id)'));
check('group question lives in header aria-label (not hover-only title), no desc text in rail',
  layout.includes('aria-label={`${group.section} — ${SECTION_GUIDE[group.section]}`}') && !layout.includes('title={SECTION_GUIDE') && !layout.includes('nav-section-desc'));
check('nav groups collapse with persisted state',
  layout.includes('gaspass-nav-collapsed-groups') && layout.includes('aria-expanded={!groupCollapsed}'));

/* ---- proof evidence finder ---- */
for (const state of ['Verified', 'Implemented, not deployed', 'Historical', 'Limited / accepted bound', 'Unavailable / not proven']) {
  check(`evidence finder names state: ${state}`, proof.includes(`state: '${state}'`));
}
check('finder jumps to tabs via selectTab', proof.includes('onClick={() => selectTab(e.tab)}'));
for (const tab of ['deployment', 'userops', 'verification', 'tests', 'limitations']) {
  check(`tab intro for ${tab}`, new RegExp(`${tab}: '`).test(proof.slice(proof.indexOf('TAB_INTRO'))));
}
check('tab intro rendered', proof.includes('proof-tab-intro'));

/* ---- explorer/copy honesty ---- */
check('bytes32 id not labelled Deployed', proof.includes("Policy ID (bytes32) — not an address"));
check('explorer link gated on 20-byte address', proof.includes('/^0x[0-9a-fA-F]{40}$/.test(row.address)'));
check('reserve table lists every op', proof.includes('Reserve transactions — all five') && proof.includes('op.reserveTx.hash'));
check('reserve hash copyable', proof.includes('label="Copy reserve tx"'));
check('userOp hash copyable', proof.includes('label="Copy UserOp hash"'));
check('full commit copyable', proof.includes('label="Copy commit"'));

/* ---- consistency layer: tokens only, no palette literals ---- */
const layer = css.slice(css.indexOf('top1 S2: cross-page consistency layer'));
check('consistency layer present', layer.length > 500);
check('layer has no hex colour literals', !/#[0-9a-fA-F]{3,8}\b/.test(layer));
check('layer has no rgb/hsl literals', !/\b(?:rgb|hsl)a?\(/.test(layer));
check('card padding token drives table bleed', layer.includes('--card-pad') && layer.includes('calc(-1 * var(--card-pad))'));
check('numeric table columns right-aligned', layer.includes('table.data td.num { text-align: right; }'));
check('unavailable badge dashed (not a settled fact)', layer.includes('.badge.unavailable'));
check('reduced-motion respected', layer.includes('prefers-reduced-motion'));

console.log(`top1S2: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(failures.join('\n'));
