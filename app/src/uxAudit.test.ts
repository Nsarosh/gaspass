/**
 * uxAudit.test.ts — 10h R2 S2 full-route UI/UX audit regressions.
 * Source-level invariants for the defects the headless audit found
 * (docs/UI_UX_AUDIT_R2.md); layout itself is verified by the audit
 * script screenshots/DOM checks, not by these assertions.
 *   node src/uxAudit.test.ts
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./index.css');
const layout = read('./components/Layout.tsx');
const app = read('./App.tsx');
const overview = read('./screens/Overview.tsx');
const statusBar = read('./components/StatusBar.tsx');
const ui = read('./components/ui.tsx');
const simulator = read('./components/PolicySimulator.tsx');
const shortcutsDialog = read('./components/ShortcutsDialog.tsx');
const policies = read('./screens/Policies.tsx');
const security = read('./screens/SecurityCenter.tsx');
const settings = read('./screens/Settings.tsx');
const analytics = read('./screens/Analytics.tsx');
const proof = read('./screens/ProofVerification.tsx');
const sponsorIntel = read('./screens/SponsorIntelligence.tsx');
const proofEvidence = read('./data/proofEvidence.ts');
const proofExtras = read('./components/ProofExtras.tsx');
const claimIndex = read('./data/claimIndex.ts');
const developerHub = read('./screens/DeveloperHub.tsx');
const sdkReference = read('./data/sdkReference.ts');
const charts = read('./components/charts.tsx');
const heroV3 = read('./components/HeroV3.tsx');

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

/* Overflow: compact tables must beat table.data's 640px floor, and the
   simulator boundary table scrolls inside a labelled region. */
check('table-compact overrides the 640px table floor',
  /table\.data\.table-compact\{min-width:0\}/.test(css));
check('simulator table is in a labelled scroll region',
  simulator.includes('className="table-scroll mt-7"') &&
  simulator.includes('aria-label="Boundary checks (scrollable table)"'));

/* Shell (Taostats-quality S1): mobile-only search toggle must not
   render on desktop (.btn.icon specificity bug); the permanent
   network/wallet/bell chrome is gone — one status pill (target
   >= 34px, network suffix yields at <=760px) + overflow menu. */
check('mobile search toggle hidden by default at btn specificity',
  css.includes('.btn.mobile-search-btn{display:none}'));
check('status pill target >= 34px tall', css.includes('.status-pill{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:34px'));
check('status pill network suffix yields on mobile',
  css.includes('.status-pill .status-net{display:none}'));
check('no permanent network/wallet/bell chrome in shell',
  !layout.includes('net-pill') && !layout.includes('wallet-pill') &&
  !layout.includes('notifications-popover') && !layout.includes('network-popover') &&
  !layout.includes('account-popover'));

/* Mobile hierarchy: env-bar keeps all four axes in two compact
   columns instead of a ~600px single column. */
check('env-bar is two compact columns at <=620px',
  /@media\(max-width:620px\)\{\s*\.env-bar\{grid-template-columns:repeat\(2/.test(css));
check('micro-label floor is 11px', css.includes('.env-label,.first-proof-grid dt{font-size:11px}'));

/* Heading outline: judge checklist (h2) renders after the h1.
   Premium craft round: the checklist is secondary — collapsed in a
   details block below the KPI row / ranked ops, never dominating
   the first screen (tq-s2 deduplicated the old proof strip). */
check('checklist not rendered by App before the screen h1', !app.includes('<JudgeChecklist'));
check('checklist collapsed below the fold, after the h1 (tq-s2: proof strip deduplicated into KPI/verdict)',
  // Bug-hunt 2026-12-16: this check was vacuous — it ordered
  // '<h1>Overview</h1>', which does not exist in Overview.tsx
  // (indexOf -1 is < every real index, so it always passed). The
  // real h1 is HeroV3's v3-title, rendered first in Overview;
  // assert that structure with every needle required present.
  (heroV3.match(/<h1[\s>]/g) ?? []).length === 1 &&
  heroV3.includes('<h1 className="v3-title">') &&
  overview.indexOf('<HeroV3 />') >= 0 &&
  overview.indexOf('tq-kpis') >= 0 &&
  overview.indexOf('<JudgeChecklist') >= 0 &&
  overview.indexOf('<HeroV3 />') < overview.indexOf('tq-kpis') &&
  overview.indexOf('tq-kpis') < overview.indexOf('<JudgeChecklist') &&
  overview.includes('premium-checklist'));

/* Palette combobox semantics + Escape keeps focus in the field. */
check('search is a combobox with activedescendant',
  layout.includes('role="combobox"') && layout.includes('aria-activedescendant'));
check('search results are listbox options',
  layout.includes('role="listbox"') && layout.includes('role="option"'));
check('palette Escape does not blur to body', !layout.includes('searchRef.current?.blur()'));

/* Drawer: focus moves in, Tab traps, labelled close, no desktop
   Collapse affordance on mobile; collapsed nav stays named. */
check('drawer focuses its close button on open',
  layout.includes('sidebarCloseRef.current?.focus()'));
check('drawer traps Tab while open', layout.includes("e.key !== 'Tab'"));
check('nav items keep an accessible name when collapsed (judge steps named too)',
  layout.includes('judge path step ${item.step} of 3') && layout.includes(': item.label}'));
check('judge button pinned above sidebar foot, visible in drawer',
  layout.includes('sidebar-judge') && css.includes('.sidebar-judge{padding:10px;border-top:1px solid var(--border)}') &&
  css.includes('border:1px solid var(--brand)'));

/* States + stale copy. */
check('skeleton loading is announced',
  ui.includes('role="status">Loading…</span>'));
check('no stale "local UI development" copy',
  !app.includes('local UI development') && !statusBar.includes('local UI development'));
/* Bug-hunt 2026-12-16 copy honesty: Settings must not claim live reads
   before an RPC check succeeds, demo is not "UI development", the
   Developer Hub must not imply a governing timelock, and Layout route
   counts must agree (16 nav + notfound = 17 RouteIds). */
check('settings live/demo copy honest',
  settings.includes('a value is LIVE only after a successful RPC check')
  && !settings.includes('for UI development')
  && !settings.includes('labeled DEMO on every'));
check('developer hub timelock wording honest',
  !developerHub.includes('timelock in production')
  && developerHub.includes('no timelock governs the current deployment'));
check('layout route counts consistent',
  layout.includes('16 nav routes + notfound = 17 RouteIds')
  && !layout.includes('17 routes, unchanged')
  && !layout.includes('other twelve routes'));
check('checkbox targets are 24px',
  css.includes('.judge-guide-check input{width:24px;height:24px}') &&
  simulator.includes('className="checkbox-lg"'));

/* R11: the shortcuts dialog is aria-modal, so Tab must stay inside it
   (it previously escaped into the inert background). */
check('shortcuts dialog traps Tab while open',
  shortcutsDialog.includes("e.key !== 'Tab'") &&
  shortcutsDialog.includes('ref={dialogRef}'));
check('shortcuts dialog keeps modal semantics + labelled title',
  shortcutsDialog.includes('aria-modal="true"') &&
  shortcutsDialog.includes('aria-labelledby="shortcuts-title"'));

/* R12: the search popup is visible in the no-matches state too, so
   aria-expanded must track popup visibility, not result count; and
   Escape must close it even when focus is outside the input. */
check('search aria-expanded tracks popup visibility (incl. no-matches)',
  layout.includes('aria-expanded={searchOpen}') &&
  !layout.includes('aria-expanded={searchOpen && flatResults.length > 0}'));
check('global Escape closes search popup and refocuses the field',
  layout.includes('} else if (searchOpen) {') &&
  layout.includes('searchRef.current?.focus();'));

/* R13: modal traps must pull stray focus back in (overlay click /
   browser-chrome round-trip leaves focus on body, where first/last
   wrapping never fires), and ConfirmDialog's effect must not depend
   on the inline onCancel identity (re-runs stole the trigger focus
   record, so close restored focus to an unmounted button). */
check('confirm dialog pulls stray focus back inside on Tab',
  ui.includes('!dialogRef.current.contains(document.activeElement)'));
check('shortcuts dialog pulls stray focus back inside on Tab',
  shortcutsDialog.includes('!dialogRef.current.contains(document.activeElement)'));
check('confirm dialog effect runs on open/close only (latest onCancel via ref)',
  ui.includes('onCancelRef.current = onCancel') && ui.includes('}, [open]);') &&
  !ui.includes('}, [open, onCancel, confirmDisabled]);'));

/* R14: the mobile drawer gets the same stray-focus pull-back the
   modals got in R13 (its own Tab trap never fires when focus is on
   body/behind the scrim), and search/menu popovers close when focus
   leaves them instead of staying open over the page. */
check('drawer pulls stray focus back inside on Tab',
  layout.includes('!asideRef.current.contains(document.activeElement)'));
check('search popup closes when focus leaves the search container',
  layout.includes('setMobileSearchOpen(false);') &&
  (layout.match(/e\.relatedTarget/g) ?? []).length >= 3);
check('menus close when focus leaves their cluster (status + overflow)',
  layout.includes("prev === 'status' ? 'none' : prev") &&
  layout.includes("prev === 'overflow' ? 'none' : prev"));

/* R15: one overlay at a time + search keyboard guards. Mobile search
   toggle-close reopened the popup and focused the hidden field;
   search/menu/help could stack popovers; ArrowDown on an empty list
   set active=-1; Enter after Escape ran the dismissed result. */
check('mobile search toggle-close closes popup without refocusing hidden field',
  layout.includes('if (mobileSearchOpen) {') &&
  layout.includes('Toggling closed must close the popup too'));
check('search focus and menu triggers are mutually exclusive',
  layout.includes("onFocus={() => { setSearchOpen(true); setMenu('none'); }}") &&
  (layout.match(/setSearchOpen\(false\); setMobileSearchOpen\(false\); \}\}/g) ?? []).length >= 2);
check('help dialog closes menu/search popovers before opening',
  layout.includes('One overlay at a time'));
check('search ArrowDown on empty list never sets active -1',
  layout.includes('flatResults.length === 0 ? 0'));
check('search Enter only runs a result while popup is open',
  layout.includes('if (searchOpen) runSearchIndex('));
check('aria-activedescendant index is clamped to the result list',
  layout.includes('Math.min(searchActive, flatResults.length - 1)'));

/* Improve round 2026-12-16 (S2): palette focus, SR labels, mobile
   table scroll, stale screen name. */
check('palette run restores focus when the action does not navigate',
  layout.includes('wasMobileSearch') &&
  layout.includes('(wasMobileSearch ? mobileSearchBtnRef : searchRef).current?.focus()'));
check('palette shortcuts action records a live return-focus target',
  layout.includes("helpReturnFocusRef.current = window.matchMedia('(max-width: 760px)').matches"));
check('search label does not promise FAQ content search; result sub wraps on mobile',
  layout.includes('aria-label="Global search screens, actions, and transaction hashes"') &&
  !layout.includes('actions, FAQ, and transaction hashes') &&
  css.includes('.search-results .result-sub { color: var(--text-muted); font-size: 12px; margin-left: auto; text-align: right; min-width: 0; }'));
check('scrollable-table scan never overwrites a pre-existing label',
  app.includes("el.dataset.gaspassLabel === '1'") &&
  !app.includes("if (!el.getAttribute('aria-label') || ours)"));
check('policy change-summary table scrolls inside its card on mobile',
  policies.includes('<div className="table-wrap">') &&
  policies.indexOf('data table-compact') >= 0 &&
  policies.indexOf('table-wrap') < policies.indexOf('data table-compact') &&
  // Bug-hunt integration QA 2026-12-16: 390px overview overflowed to
  // 409px (nowrap UNKNOWN pill + table-wrap bleed in .tq-ops).
  css.includes('.tq-src{max-width:100%;white-space:normal;overflow-wrap:anywhere}') &&
  css.includes('.tq-ops .table-wrap{margin:0;padding:0}'));
check('no stale AI Intelligence name in user-visible screen copy',
  ![security, settings, analytics, proof, sponsorIntel].some((s) => s.includes('AI Intelligence')) &&
  security.includes('Sponsor Intelligence'));

/* Bug-hunt round 2026-12-16 (S2): stale proof copy, count
   arithmetic, CLI foregrounding, dead AI-suite remnants. */
check('proof tab intro says 21-transaction native timeline, not stale 13',
  proof.includes('21-transaction native proof timeline') &&
  !proof.includes('13-transaction'));
check('native proof sources include round-3 steps 14-21 everywhere',
  proof.includes('evidence/native-round3/ (steps 14–21)') &&
  proofExtras.includes('evidence/native-round3/ (steps 14–21)') &&
  claimIndex.includes('evidence/native-round3/ (steps 14–21)'));
check('app count decomposition arithmetic reaches the headline total',
  proofEvidence.includes('2,100, then −225 AI Intelligence Suite removal = 1,875') &&
  proofEvidence.includes('16 named scenarios covered by 26 scenario tests'));
check('Developer Hub foregrounds CLI audit/doctor/preflight with pinned install',
  developerHub.includes('CLI — audit, doctor, preflight') &&
  sdkReference.includes('gaspass-sdk audit --sponsor') &&
  sdkReference.includes('gaspass-sdk doctor') &&
  sdkReference.includes('npm install gaspass-sdk@0.1.35 viem'));
check('no dead AI-suite CSS remnants shipped',
  !/copilot/i.test(css) && !css.includes('.badge.ai'));

/* Fix-all round 2 S2: UNKNOWN wording + chart segment sanitize. */
check('status bar never states live chain reads while RPC is UNKNOWN',
  statusBar.includes("'Live selected — RPC UNKNOWN'") &&
  statusBar.includes("envKind === 'live'") &&
  !statusBar.includes("demo ? 'Demo — sample data' : 'Live — chain reads'"));
check('donut/stacked charts sanitize segment values before rendering',
  charts.includes('function sanitizeChartSegments') &&
  charts.includes('const usable = sanitizeChartSegments(segments)') &&
  !charts.includes('segments.map((seg)') &&
  !charts.includes('{segments.map((s)'));

console.log(`uxAudit: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} ux-audit test(s) failed`);
