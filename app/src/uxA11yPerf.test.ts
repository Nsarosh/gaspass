/**
 * uxA11yPerf.test.ts — uiux-s3 WCAG 2.2 AA + performance regressions.
 *   node src/uxA11yPerf.test.ts
 *
 * Audit evidence: docs/UI_UX_S3_A11Y_PERF.md (axe dark/light/demo +
 * live-UNKNOWN, DOM probe at 320/390/640/1440px, before/after
 * screenshots in docs/screenshots/uiux-overhaul/).
 * These checks pin the defects that audit found:
 *  - placeholder text in UA grey (~4.0:1, under AA) in both themes
 *  - disclosure summaries under the 24px AA target floor (desktop)
 *    and under 44px on mobile; mobile table/tooltip/standalone
 *    link targets at 28-40px
 *  - topnav controls whose accessible name depended on a label that
 *    CSS hides at narrow widths (refresh / network / wallet)
 *  - popovers claiming aria-haspopup (menu pattern) while containing
 *    non-menu controls; search options as <button role=option>
 *  - mobile drawer trapping Tab but leaving the background browsable
 *    by assistive tech (no inert)
 *  - aria-label on generic elements (kv-grid, code <pre>, chart <g>,
 *    copilot answers) where it is prohibited/ignored
 *  - toast auto-dismiss vanishing under keyboard focus; nested live
 *    regions; tooltip not Escape-dismissible (1.4.13)
 *  - live UNKNOWN banner overflowing 320px on the raw RPC URL;
 *    topnav title truncated by a competing flex spacer at 320px
 *  - .woff font fallbacks shipped but never downloaded (162 kB);
 *    RPC preconnect must never fire in demo (no RPC connection)
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./index.css');
const layout = read('./components/Layout.tsx');
const ui = read('./components/ui.tsx');
const main = read('./main.tsx');
const indexHtml = read('../index.html');
const viteConfig = read('../vite.config.ts');
const audit = read('../scripts/a11y-audit.mjs');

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

// Supplied-brief S2 regressions (source pins, same style as below):
// scrollable-table landmarks must be unique and must not leak a tab
// stop; the Inspector hero must not show the previous verdict while
// re-reading.
const appShell = read('./App.tsx');
const inspector = read('./components/SponsorInspector.tsx');
check('table-region scan: unique landmark labels, no tab-stop leak',
  appShell.includes('Scrollable table: ${heading} (${i + 1})')
  && appShell.includes('gaspassLabel')
  && appShell.includes("el.removeAttribute('tabindex')"));
check('inspector hero shows Reading, not the previous verdict, while loading',
  inspector.includes("{loading ? 'Reading…' : verdict ? verdict.overall : 'UNKNOWN'}")
  && inspector.includes('sameAddress')
  && inspector.includes('copyText(lines.join'));

/* ---- placeholder contrast: token ratios, both themes ---- */
function tokens(theme: 'dark' | 'light'): Record<string, string> {
  const block = css.match(
    new RegExp(`html\\[data-theme='${theme}'\\] \\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
  if (!block) throw new Error(`no ${theme} token block`);
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    out[m[1]] = m[2].toLowerCase();
  }
  return out;
}
function luminance(hex: string): number {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
check('placeholder uses the AA muted token at full opacity',
  css.includes('.input::placeholder, .global-search input::placeholder, .faq-input::placeholder') &&
  css.includes('color: var(--text-muted);\n  opacity: 1;'));
for (const theme of ['dark', 'light'] as const) {
  const t = tokens(theme);
  // Input background is --bg; search input sits on --surface.
  check(`${theme} placeholder (--text-muted) on --bg >= 4.5:1`,
    ratio(t['--text-muted'], t['--bg']) >= 4.5);
  check(`${theme} placeholder (--text-muted) on --surface >= 4.5:1`,
    ratio(t['--text-muted'], t['--surface']) >= 4.5);
  // Focus indicator (non-text, 1.4.11): solid --focus vs surfaces.
  check(`${theme} focus colour on --bg >= 3:1`,
    ratio(t['--focus'], t['--bg']) >= 3);
  check(`${theme} focus colour on --surface >= 3:1`,
    ratio(t['--focus'], t['--surface']) >= 3);
  check(`${theme} input border on --surface >= 3:1`,
    ratio(t['--border-input'], t['--surface']) >= 3);
}

/* ---- target sizes ---- */
check('summaries meet the 24px AA floor on desktop',
  css.includes('summary { min-height: 24px; padding-block: 2px; }'));
check('mobile summaries and standalone targets reach 44px',
  css.includes('summary { min-height: 44px; }') &&
  css.includes('td a, .menu-note a { min-height: 44px; display: inline-flex; align-items: center; }') &&
  css.includes('.tooltip { width: 44px; height: 44px;') &&
  css.includes('.sort-btn { min-height: 44px; }') &&
  css.includes('.toast-close { min-width: 44px; min-height: 44px; }'));
check('skip link is a 44px target',
  css.includes('.skip-link { min-height: 44px; padding: 12px 16px; }'));
check('focus clears the sticky topnav (2.4.11) and main has no page outline',
  css.includes('html { scroll-padding-top: calc(var(--topnav-h) + 12px); }') &&
  css.includes('#main-content:focus, #main-content:focus-visible { outline: none; }'));
check('forced-colors input focus uses an outline, not box-shadow',
  css.includes('.input:focus, .global-search input:focus, .faq-input:focus') &&
  css.includes('outline: 2px solid Highlight; outline-offset: 1px;'));
check('live error banner wraps the raw RPC URL at 320px',
  css.includes('.banner, .error-card, .inline-error { overflow-wrap: anywhere; }'));
check('topbar breadcrumb truncates instead of forcing overflow',
  css.includes('.topnav-crumbs .crumb-current{color:var(--text);font-weight:600;overflow:hidden;text-overflow:ellipsis}'));

/* ---- names, patterns, landmarks ---- */
check('refresh keeps its name when the label hides',
  layout.includes('aria-label="Refresh all panels"'));
check('status pill name states environment + network, visible word included',
  layout.includes("statusWord") &&
  layout.includes('DEMO · Pharos Atlantic — status: sample data') &&
  layout.includes('UNKNOWN · Pharos Atlantic — status:') &&
  layout.includes('not a health verdict'));
check('read-only/no-wallet notice preserved in overflow',
  layout.includes('No wallet · read-only') &&
  layout.includes('Connect wallet') &&
  layout.includes('Disabled — connecting a wallet would imply write access'));
check('popovers are disclosures, not menus (no aria-haspopup)',
  !layout.includes('aria-haspopup="true"') &&
  layout.includes('aria-haspopup="dialog"') &&
  // aria-controls only while open: a closed popover is unmounted, so
  // a static IDREF dangles (keyboard-audit 2026-12-13).
  layout.includes("aria-controls={menu === 'status' ? 'status-popover' : undefined}") &&
  layout.includes("aria-controls={menu === 'overflow' ? 'overflow-popover' : undefined}"));
check('search options are option rows, not buttons',
  !layout.includes('role="option"\n                    aria-selected={searchActive === i}\n                    tabIndex={-1}') &&
  layout.includes('role="presentation">Screens</div>') &&
  css.includes('.search-results [role="option"]'));
check('sidebar is not a redundant complementary landmark',
  !layout.includes('<aside\n') && layout.includes('<nav className="nav" aria-label="Sections">'));
check('mobile drawer inerts the background, breakpoint-scoped',
  layout.includes('inert={drawerModal}') &&
  layout.includes("window.matchMedia('(max-width: 760px)')"));
check('drawer close returns focus unless route focus already landed',
  layout.includes('prevMobileOpenRef') &&
  layout.includes('asideRef.current?.contains(active)'));
for (const [file, label] of [
  ['./screens/PolicyOptimizer.tsx', 'Optimizer headline figures'],
  ['./screens/ProofVerification.tsx', 'Evidence headline'],
  ['./screens/SecurityCenter.tsx', 'Monitor snapshot figures'],
  ['./screens/Settings.tsx', 'Environment summary'],
  ['./screens/SponsorIntelligence.tsx', 'Budget and quota figures'],
] as const) {
  check(`kv-grid label has a role (${label})`,
    read(file).includes(`role="group" aria-label="${label}"`));
}
check('code block group carries its label',
  ui.includes('<pre role="group" aria-label={label ?? \'Code sample\'}>'));
for (const file of ['./components/charts.tsx', './components/overviewCharts.tsx', './components/visualizations.tsx']) {
  check(`no aria-label on chart <g> children (${file})`,
    !/<g [^>]*aria-label/.test(read(file)));
}

/* ---- toast + tooltip behaviour ---- */
check('toast live semantics are per-toast, errors assertive',
  !ui.includes('<div className="toasts" aria-live="polite">') &&
  ui.includes("role={t.kind === 'error' ? 'alert' : 'status'}"));
check('toast auto-dismiss pauses on hover/focus',
  ui.includes('onMouseEnter={() => pause(t.id)}') &&
  ui.includes('onFocus={() => pause(t.id)}'));
check('tooltip is Escape-dismissible (1.4.13)',
  ui.includes("if (e.key === 'Escape') setDismissed(true);"));

/* ---- performance ---- */
check('fonts ship woff2 only, swap display, four weights',
  (css.match(/@font-face \{/g) ?? []).length >= 4 &&
  css.includes("geist-sans-latin-400-normal.woff2') format('woff2')") &&
  !css.includes("format('woff')") &&
  !main.includes('@fontsource/geist-sans/400.css'));
check('RPC preconnect is live-only and demo attempts no connection',
  indexHtml.includes("effectiveSource === 'live'") &&
  indexHtml.includes('gaspass-data-source-default') &&
  viteConfig.includes("env.VITE_DATA_SOURCE?.trim().toLowerCase() === 'live' ? 'live' : 'demo'"));
check('preconnect meta is stamped before the bootstrap script runs',
  viteConfig.includes('html.replace(') &&
  viteConfig.includes('gaspass-data-source-default" content="${defaultDataSource}"'));

/* ---- dated static proof snapshot (no JS / no RPC baseline) ---- */
check('static snapshot is dated and labelled not-live, present-day UNKNOWN',
  indexHtml.includes('Static proof snapshot, recorded baseline, not live') &&
  indexHtml.includes('Snapshot dated <strong>2026-12-16</strong>') &&
  indexHtml.includes('recorded baseline, not live state') &&
  indexHtml.includes('UNKNOWN</strong> without a fresh chain read'));
check('static snapshot pins sponsor, 205 PROS lock and post-proof balance',
  indexHtml.includes('0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3') &&
  indexHtml.includes('205 PROS locked') &&
  indexHtml.includes('204.997850804 PROS') &&
  indexHtml.includes('0.002149196 PROS') &&
  indexHtml.includes('budgets 0/0 fail-closed'));
check('static snapshot pins boundary/control txs with status and 0 wei delta',
  indexHtml.includes('0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992') &&
  indexHtml.includes('0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af') &&
  indexHtml.includes('receipt status 0') &&
  indexHtml.includes('receipt status 1'));
check('static snapshot sits inside #root so React replaces it on load',
  indexHtml.indexOf('id="root"') >= 0 &&
  indexHtml.indexOf('static proof snapshot') >= 0 &&
  indexHtml.indexOf('</section>') >= 0 &&
  indexHtml.indexOf('<noscript>') >= 0 &&
  indexHtml.indexOf('id="root"') < indexHtml.indexOf('static proof snapshot') &&
  indexHtml.indexOf('</section>') < indexHtml.indexOf('<noscript>'));
check('noscript explains the snapshot instead of a blank shell',
  indexHtml.includes('dated static proof snapshot above is the verified baseline') &&
  indexHtml.includes('How it works — in three steps') &&
  indexHtml.includes('The sponsor sets the cap in advance') &&
  indexHtml.includes('reserves the worst') &&
  indexHtml.includes('settles only the gas actually used') &&
  indexHtml.includes('What ships') &&
  indexHtml.includes('gaspass-sdk</code> v0.1.35') &&
  indexHtml.includes('Limitations — frequently asked, answered plainly') &&
  indexHtml.includes('exactly <strong>21') &&
  indexHtml.includes('single operator key') &&
  indexHtml.includes('no external audit yet') &&
  indexHtml.includes('no public ERC-4337 bundler on Atlantic') &&
  indexHtml.includes('https://github.com/Nsarosh/gaspass') &&
  indexHtml.includes('https://www.npmjs.com/package/gaspass-sdk') &&
  indexHtml.includes('https://github.com/Nsarosh/gaspass/releases/tag/demo-v15') &&
  indexHtml.includes('docs/LIMITATIONS.md'));

/* ---- audit coverage locks ---- */
check('a11y audit covers the 320px reflow width',
  audit.includes("name: 'mobile320', width: 320"));
check('a11y audit runs the explicit WCAG 2.2 AA tag set',
  audit.includes("'wcag22aa'") && audit.includes("resultTypes: ['violations', 'incomplete']"));
check('a11y audit reports incomplete as undecided, not passes',
  audit.includes('axe incomplete node(s) (undecided, not passes)'));
check('screenshot filenames carry the theme',
  audit.includes('${route}-${viewport.name}-${theme}'));

/* ---- top1-s3 QA regressions (2026-12-13) ---- */
const app = read('./App.tsx');
check('no dead htmlhtml selector', !css.includes('htmlhtml'));
check('mobile topnav gives the title room (no shortcuts/theme buttons exist to hide)',
  css.includes('@media(max-width:760px){.topnav{gap:6px;padding:0 10px}}') &&
  !css.includes("[aria-label='Keyboard shortcuts']"));
check('hero metric value cannot wrap its unit onto a second line',
  css.includes('.metric-card.hero-figure .metric-value{font-size:clamp(32px,3.4vw,46px);white-space:nowrap}'));
check('nav item metrics leave room for long labels (13px, 34px row)',
  css.includes('.nav-item{min-height:var(--nav-item-h);margin:1px 0;padding:6px 10px;gap:10px;border-radius:999px;font-size:13px') &&
  css.includes('--nav-item-h: 34px'));
check('loading skeleton carries the route h1 (no heading-less first paint)',
  app.includes('className="sr-only">{ROUTE_TITLES[route].title}</h1>'));

/* ---- bughunt-s3 console/mobile/keyboard regressions (2026-12-14) ---- */
const scrollLock = read('./scrollLock.ts');
const shortcutsDialog = read('./components/ShortcutsDialog.tsx');
check('status/overflow popovers become a viewport sheet below 1100px (were off-screen left)',
  css.includes('@media (max-width: 1100px)') &&
  css.includes('.menu-pop.status-pop, .menu-pop.overflow-pop') &&
  css.includes('position: fixed; top: calc(var(--topnav-h) + 8px)'));
check('mobile 44px touch targets re-asserted after later density rules',
  css.lastIndexOf('.btn.icon { min-width: 44px; min-height: 44px; }') > css.lastIndexOf('.btn.icon{min-width:36px') &&
  css.includes('.status-pill { min-height: 44px; }') &&
  css.includes('.nav-section { min-height: 44px; }'));
check('mobile toasts clear the bottom nav',
  css.includes('.toasts { bottom: calc(76px + env(safe-area-inset-bottom)); }'));
check('scroll lock is reference-counted and restores prior overflow',
  scrollLock.includes('lockCount') &&
  scrollLock.includes("document.body.style.overflow = 'hidden'") &&
  scrollLock.includes('previousOverflow'));
check('drawer, shortcuts dialog and confirm dialog lock background scroll',
  layout.includes('lockBodyScroll()') &&
  shortcutsDialog.includes('lockBodyScroll()') &&
  ui.includes('lockBodyScroll()'));
check('mobile search Escape hands focus to the toggle, not the hiding field',
  layout.includes('mobileSearchBtnRef.current?.focus()') &&
  layout.includes("aria-label={mobileSearchOpen ? 'Close global search' : 'Open global search'}"));

/* ---- S2 responsive/a11y regressions (2026-12-16) ---- */
check('demo banner icon meets 3:1 non-text contrast (brand, not sky warning)',
  !css.includes('.banner.demo .banner-icon { color: var(--warning); }') &&
  css.includes('.banner.demo .banner-icon { color: var(--brand); }'));
check('banner Why summary is a real target (24px desktop, 44px mobile)',
  css.includes('.banner .banner-more-inline summary{display:inline-flex;align-items:center;min-height:24px') &&
  css.includes('@media(max-width:760px){.banner .banner-more-inline summary{min-height:44px}}'));
check('search aria-controls never points at the empty-state box',
  layout.includes("aria-controls={searchOpen && flatResults.length ? 'global-search-results' : undefined}") &&
  (layout.match(/id="global-search-results"/g) ?? []).length === 1);

/* ---- S1 app bug hunt (2026-12-16): stale/UNKNOWN lifecycle honesty ---- */
const txExplorer = read('./screens/TransactionExplorer.tsx');
const reservations = read('./screens/Reservations.tsx');
check('inspector sub-line, failures and copy follow the loading verdict rule',
  inspector.includes('Re-reading over RPC — the previous verdict is not current.')
  && inspector.includes('Previous read — reserve ')
  && inspector.includes('{!loading && result && result.failures.length > 0 ? (')
  && inspector.includes('disabled={stale || loading}'));
check('transaction lifecycle renders UNKNOWN as unknown, not not-reached',
  txExplorer.includes("s.state === 'unknown' ? '? Unknown'"));
check('no-rejection copy is status-aware (reverted is not success)',
  txExplorer.includes("record.status === 'included'")
  && txExplorer.includes('its inner call reverted; the sponsor was charged'));
check('reservation lifecycle never claims inclusion for Failed/Released',
  reservations.includes("state: settled ? 'done' : released ? 'unknown' : 'not-reached'")
  && reservations.includes('validation/preflight failed first')
  && !reservations.includes('failed after inclusion'));

/* ---- bug-hunt round 2 (2026-12-16): audit-script honesty ---- */
const kbAudit = read('../scripts/keyboard-audit.mjs');
check('audit scripts do not audit the removed ai route (404 duplicate)',
  !audit.includes("'ai',") && !kbAudit.includes("'ai',"));
check('a11y-audit asserts the h1 (missing heading fails, not vacuous)',
  audit.includes('totalMissingH1') && audit.includes('!report.h1'));
check('keyboard-audit h1 filter parentheses (aria-hidden sr-only not counted)',
  kbAudit.includes("&& (h.offsetParent !== null || h.classList.contains('sr-only'))"));

check('explorer links carry visible short-hash in aria-label (label-in-name)',
  ['Accounting', 'Reservations', 'SecurityCenter', 'Streams'].every((n) =>
    read(`./screens/${n}.tsx`).includes('aria-label={`${shortAddress(')));

console.log(`uxA11yPerf: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} uxA11yPerf check(s) failed`);
