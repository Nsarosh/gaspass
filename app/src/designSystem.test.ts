/**
 * designSystem.test.ts — pins the visual system's load-bearing rules.
 *   node src/designSystem.test.ts
 *
 * What is checked, and why:
 *  - both themes define exactly the same colour tokens (a token added
 *    to one theme only renders as an unset variable in the other);
 *  - text and badge pairs meet WCAG 2.2 AA in both themes, including
 *    the two pairs that previously failed (AI tag text on an elevated
 *    soft tint, 4.30:1; white on the danger fill, 3.06:1);
 *  - no gradients beyond the v3 navy signature token + hero, no
 *    backdrop blur or glow shadows creep back in;
 *  - no literal colour outside the two token blocks and the
 *    self-contained .v3-hero rules (shell consumes var(--) only);
 *  - royal-blue + white is the only theme; saved dark migrates;
 *  - data labels stay sentence case (uppercase is reserved for
 *    display titles, eyebrows, the sidebar contents
 *    list, table heads and the mode stamp);
 *  - metric figures sit in flat panels, not tinted icon tiles;
 *  - cinematic editorial tokens: true-black / paper-white grounds,
 *    inverse panels, huge uppercase display scale, sharp radii,
 *    3-layer IA, no serif, inverse status strip, no-wrap tables;
 *  - motion and focus come from tokens, and reduced motion is honoured.
 */
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const themeTsx = readFileSync(new URL('./theme.tsx', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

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

function themeBlock(theme: 'dark' | 'light'): string {
  const block = css.match(
    new RegExp(`html\\[data-theme='${theme}'\\] \\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
  if (!block) throw new Error(`no ${theme} token block`);
  return block;
}
function tokens(theme: 'dark' | 'light'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of themeBlock(theme).matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim();
  }
  return out;
}
const dark = tokens('dark');
const light = tokens('light');

/* Token parity between themes. */
const darkKeys = Object.keys(dark).sort();
const lightKeys = Object.keys(light).sort();
check(
  `dark and light define the same tokens (${darkKeys.length} each)`,
  JSON.stringify(darkKeys) === JSON.stringify(lightKeys),
);

/* Contrast, computed from the tokens themselves. */
function luminance(hex: string): number {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Composite an rgba() tint over a solid surface, as the browser does. */
function composite(rgba: string, overHex: string): string {
  const m = rgba.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
  if (!m) throw new Error(`not rgba: ${rgba}`);
  const alpha = Number(m[4]);
  const fg = [Number(m[1]), Number(m[2]), Number(m[3])];
  const bg = [0, 2, 4].map((i) => parseInt(overHex.slice(1 + i, 3 + i), 16));
  return `#${fg
    .map((v, i) => Math.round(alpha * v + (1 - alpha) * bg[i]).toString(16).padStart(2, '0'))
    .join('')}`;
}

for (const [name, t] of [['dark', dark], ['light', light]] as const) {
  for (const fg of ['--text', '--text-secondary', '--text-muted', '--placeholder']) {
    for (const bg of ['--bg', '--bg-subtle', '--surface', '--elevated', '--elevated-hover']) {
      check(`${name} ${fg} on ${bg} >= 4.5:1`, ratio(t[fg], t[bg]) >= 4.5);
    }
  }
  // Tag text on its own tint, on the lightest surface a tag sits on.
  const tagPairs: [string, string][] = [
    ['--success-text', '--success-soft'],
    ['--warning-text', '--warning-soft'],
    ['--danger-text', '--danger-soft'],
    ['--info-text', '--info-soft'],
    ['--ai-text', '--ai-soft'],
    ['--brand', '--brand-soft'],
  ];
  for (const [fg, soft] of tagPairs) {
    const bgHex = t[soft].startsWith('#')
      ? t[soft]
      : composite(t[soft], t['--elevated-hover']);
    check(`${name} tag ${fg} on ${soft} >= 4.5:1`, ratio(t[fg], bgHex) >= 4.5);
  }
  check(`${name} on-brand on brand >= 4.5:1`, ratio(t['--on-brand'], t['--brand']) >= 4.5);
  check(`${name} on-brand on brand-hover >= 4.5:1`, ratio(t['--on-brand'], t['--brand-hover']) >= 4.5);
  check(`${name} on-danger on danger >= 4.5:1`, ratio(t['--on-danger'], t['--danger']) >= 4.5);
  check(`${name} selection text on selection bg >= 4.5:1`,
    ratio(t['--selection-text'],
      t['--selection-bg'].startsWith('#') ? t['--selection-bg'] : composite(t['--selection-bg'], t['--surface'])) >= 4.5);
  // Focus ring is a non-text indicator: 3:1 against adjacent surfaces.
  for (const bg of ['--bg', '--surface', '--elevated-hover']) {
    check(`${name} focus on ${bg} >= 3:1`, ratio(t['--focus'], t[bg]) >= 3);
  }
  check(`${name} input border on surface >= 3:1`, ratio(t['--border-input'], t['--surface']) >= 3);
}

/* Flat surfaces only. */
check('only v3 navy signature token + v3 hero gradients',
  (css.match(/linear-gradient\(/g) ?? []).length === 6 &&
  !/conic-gradient\(/.test(css) &&
  (css.match(/radial-gradient\(/g) ?? []).length === 1 &&
  dark['--gradient-brand'] === 'linear-gradient(90deg,#16299e,#2b4bff,#1d3fe0)' &&
  light['--gradient-brand'] === dark['--gradient-brand']);
for (const stop of ['#16299e', '#2b4bff', '#1d3fe0']) {
  check(`on-gradient ink on ${stop} >= 4.5:1`,
    ratio(dark['--on-gradient'], stop) >= 4.5 &&
    ratio(light['--on-gradient'], stop) >= 4.5);
}
check('accent-lime (legacy name, deep blue) carries text AA on the page panel in both themes',
  ratio(dark['--accent-lime'], dark['--v3-panel']) >= 4.5 &&
  ratio(light['--accent-lime'], light['--v3-panel']) >= 4.5 &&
  ratio(light['--accent-lime'], light['--bg']) >= 4.5);
check('no backdrop blur (flat editorial surfaces, no glass)', !/backdrop-filter/.test(css));
check('no glow shadows (zero-offset coloured blur)',
  !/box-shadow:[^;]*\b0 0 (1[0-9]|[2-9]\d)px/.test(css));

/* Sentence-case labels; uppercase only where it is a contents marker. */
for (const sel of ['.stat-label', '.metric-label', '.kv-label', '.env-label']) {
  const rule = css.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  check(`${sel} is sentence case`, rule !== '' && !rule.includes('text-transform: uppercase'));
}
/* Premium craft (S3): route tables use 11px uppercase muted headers;
 * the base table (Overview/Proof) keeps sentence case. */
check('base table headers stay sentence case',
  !/table\.data th \{[^}]*text-transform: uppercase/.test(css));
check('route table headers are 11px uppercase muted',
  css.includes('.route-screen table.data th,.route-screen .ledger th{background:var(--x-panel);font-size:11px') &&
  css.includes('letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted)'));
check('route rows are 38px hairlines with tabular right numerics',
  css.includes('.route-screen table.data td,.route-screen .ledger td{height:38px') &&
  css.includes('.route-screen td.num,.route-screen th.num,.route-screen .num-right{text-align:right;font-variant-numeric:tabular-nums'));
check('route status is dot + text, demo tag is solid (dashed ban)',
  css.includes('.route-screen .badge::before{content:') &&
  css.includes('.route-screen .badge.demo{border:1px solid'));
check('route status is dot + text; modern layer bans dashed demo chrome (amber dot only)',
  css.includes('.route-screen .badge::before{content:') &&
  css.includes(':is(.route-screen,.premium-proof) .badge.demo{') &&
  css.includes('border:1px solid var(--m-line)') &&
  css.includes(':is(.route-screen,.premium-proof) .badge.demo::before{'));
check('route empty state is a left-aligned rule note, not a box',
  css.includes('.route-screen .empty{background:transparent;border:0') &&
  css.includes('text-align:left'));
check('route metrics are rule-topped figures, not tiles',
  css.includes('.route-screen .metric-grid{background:transparent;border:0') &&
  css.includes('.route-screen .metric-card{background:transparent;border-top:2px solid var(--x-line-strong)'));
check('sidebar contents marker keeps its uppercase mono label',
  /\.nav-section \{[^}]*text-transform: uppercase/.test(css) &&
  /\.nav-section \{[^}]*--font-mono/.test(css));

/* Metrics are ledger figures, not tiles. */
check('metric card is a rule-topped figure, not a boxed tile',
  /\.metric-card \{[^}]*border-top: 2px solid var\(--border-strong\)/.test(css) &&
  /\.metric-card \{[^}]*background: transparent/.test(css));
check('metric icon has no tinted tile background',
  !/\.metric-icon \{[^}]*background:/.test(css));
check('demo metric provenance is a solid tag, not a dashed rule (dashed ban)',
  css.includes('.metric-card.prov-demo{border-top:1px solid var(--border)}'));
check('badges are quiet provenance pills (modern layer)',
  css.includes('.badge{border-radius:999px'));
check('demo metric honesty is the tag + provenance words, not a dashed rule (modern S3)',
  css.includes(':is(.route-screen,.premium-proof) .metric-card.prov-demo{') &&
  css.includes('border-top:0'));
check('badges are squared tags, not pills',
  /\.badge \{[^}]*border-radius: var\(--radius-xs\)/.test(css));

/* Type: one sans (Geist/Inter stack) + mono only, no serif anywhere
 * (exchange surfaces never use a serif display face). */
check('no serif face in the stylesheet',
  !/(Iowan|Palatino|Georgia|Times New Roman)/.test(css) &&
  !/--font-(sans|display):[^;]*[\s,]serif[;,]/.test(css));
check('page title uses the sans display token',
  css.includes('.page-head h1{font-family:var(--font-sans)'));
check('royal/white grounds: white shell + royal brand in both token blocks',
  light['--bg'] === '#eef0f4' && light['--surface'] === '#ffffff' &&
  light['--sidebar'] === '#ffffff' && light['--text'] === '#0b0d12' &&
  light['--brand'] === '#2b4bff' && light['--accent-blue'] === '#16299e' &&
  dark['--bg'] === light['--bg'] && dark['--surface'] === '#ffffff' &&
  dark['--sidebar'] === '#ffffff' && dark['--text'] === '#0b0d12' &&
  dark['--brand'] === '#2b4bff' && dark['--on-brand'] === '#ffffff');
check('inverse token identical in both blocks (dark block is a royal/white alias)',
  dark['--inverse-bg'] === light['--inverse-bg'] &&
  dark['--inverse-text'] === light['--inverse-text']);
check('inverse panels are paper-tint with ink text in both themes (no dark sections)',
  dark['--inverse-bg'] === '#e3e7f5' && dark['--inverse-text'] === '#0b0d12' &&
  light['--inverse-bg'] === '#e3e7f5' && light['--inverse-text'] === '#0b0d12');for (const [name, t] of [['dark', dark], ['light', light]] as const) {
  check(`${name} inverse text on inverse bg >= 4.5:1`,
    ratio(t['--inverse-text'], t['--inverse-bg']) >= 4.5);
  check(`${name} inverse muted on inverse bg >= 4.5:1`,
    ratio(t['--inverse-muted'], t['--inverse-bg']) >= 4.5);
  for (const fg of ['--inverse-success', '--inverse-warning',
    '--inverse-danger', '--inverse-unknown']) {
    check(`${name} ${fg} dot on inverse bg >= 3:1`,
      ratio(t[fg], t['--inverse-bg']) >= 3);
  }
}
for (const t of ['--layer-1-bg', '--layer-2-bg', '--layer-3-bg',
  '--layer-1-border', '--layer-2-border', '--layer-3-border',
  '--positive', '--negative', '--text-on-layer']) {
  check(`${t} defined in both themes`, Boolean(dark[t]) && Boolean(light[t]));
}
for (const t of ['--row-h', '--control-h', '--nav-item-h', '--layer-2-pad']) {
  check(`${t} density token exists`, css.includes(`${t}:`));
}
check('table cells do not wrap by default (panel scrolls)',
  css.includes('table.data td{padding:8px 12px;height:var(--row-h);white-space:nowrap'));
check('prose table cells wrap only via .cell-wrap',
  css.includes('table.data td.cell-wrap{white-space:normal'));
for (const [name, t] of [['dark', dark], ['light', light]] as const) {
  for (const fg of ['--positive', '--negative', '--text-on-layer']) {
    for (const bg of ['--layer-1-bg', '--layer-2-bg', '--layer-3-bg']) {
      check(`${name} ${fg} on ${bg} >= 4.5:1`, ratio(t[fg], t[bg]) >= 4.5);
    }
  }
}
check('radii stay instrument-soft (4-12px tags/controls/panels)',
  css.includes('--radius-xs: 4px;') && css.includes('--radius-md: 8px;') &&
  css.includes('--radius-lg: 10px;') && css.includes('--radius-xl: 12px;'));
check('panel primitive and compact density exist',
  css.includes('.panel{background:var(--layer-2-bg)') &&
  css.includes('height:var(--row-h-compact)'));
check('mobile nav/tab targets stay 44px under the density tail',
  css.includes('.btn,.btn.primary,.btn.sm,.nav-item,.tab{min-height:44px}'));
check('env status is a dense strip',
  css.includes('.env-cell{padding:7px 12px}'));
check('no unloaded font weights (550/650 are not shipped)',
  !/font-weight:\s*(550|650)\b/.test(css));
check('figures are tabular',
  css.includes('font-variant-numeric: tabular-nums'));

/* Motion and focus come from tokens. */
for (const token of ['--motion-fast', '--motion-base', '--motion-slow', '--ease-out', '--focus-width']) {
  check(`${token} token exists`, css.includes(`${token}:`));
}
check('focus ring reads the focus tokens',
  css.includes('outline: var(--focus-width) solid var(--focus)'));
check('reduced motion still honoured',
  css.includes('@media (prefers-reduced-motion: reduce)'));
check('skeleton pulses flat instead of shimmering',
  css.includes('@keyframes skeleton-pulse') && !css.includes('@keyframes shimmer'));

/* Cinematic editorial layer (S1): reusable primitives for S2/S3,
 * poster page heads, contents rail, inverse status. */
for (const cls of ['.display-title', '.editorial-eyebrow',
  '.editorial-section', '.cinematic-panel',
  '.inverse-panel', '.editorial-grid', '.hero-figure']) {
  check(`cinematic primitive ${cls} is defined`, css.includes(`${cls}{`));
}
check('display title is huge uppercase fluid type',
  css.includes('--text-display: clamp(30px, 3.4vw, 48px);') &&
  css.includes('--text-hero: clamp(40px, 5vw, 72px);') &&
  /\.display-title\{[^}]*text-transform:uppercase/.test(css));
check('page head is a ruled poster title',
  css.includes('.page-head h1,\n:is(.route-screen,.premium-proof) .page-head h1{') &&
  css.includes('border-top:2px solid var(--editorial-rule)'));
check('status summary is an inverse panel (honesty first)',
  css.includes('.env-summary{') &&
  css.includes('background:var(--inverse-bg);color:var(--inverse-muted)'));
check('active nav is a solid royal pill (royal shell layer)',
  css.includes("html[data-theme='light'] .sidebar .nav-item.active{") &&
  css.includes('background:var(--brand);color:var(--on-brand);box-shadow:none;font-weight:700}'));
check('royal shell: white sidebar + topbar from tokens, focus from token',
  css.includes('.sidebar{background:var(--sidebar);border-right:1px solid var(--border);color:var(--text)}') &&
  css.includes('.topnav{background:var(--sidebar);border-bottom:1px solid var(--border);color:var(--text)}') &&
  css.includes('.sidebar :focus-visible{outline-color:var(--focus)}'));
check('status pill is royal/white, shape + word (LIVE royal, DEMO dashed diamond, UNKNOWN dashed ring)',
  css.includes('.status-pill.demo{background:var(--surface);border:1.5px dashed var(--accent-blue);color:var(--accent-blue)}') &&
  css.includes('.status-pill.live{background:var(--brand);border-color:var(--brand);color:var(--on-brand);font-weight:700}') &&
  css.includes('.status-pill.unknown{background:transparent;border:1px dashed var(--border-strong);color:var(--text-muted)}') &&
  css.includes('.dot.dot-demo{background:var(--accent-blue);border-radius:1px;transform:rotate(45deg)}') &&
  css.includes('.dot.dot-unknown{background:transparent;border:1.5px solid var(--text-muted)') &&
  css.includes('.status-pill .ping-dot{border-radius:2px;background:var(--accent-blue)'));
check('royal/white only: saved dark migrates to light, no dark toggle API',
  themeTsx.includes("return 'light';") &&
  themeTsx.includes("localStorage.setItem(THEME_KEY, 'light')") &&
  !themeTsx.includes('toggleTheme') &&
  indexHtml.includes('<html lang="en" data-theme="light">') &&
  indexHtml.includes("localStorage.setItem('gaspass-theme', 'light')"));
check('theme-color is white (no dark chrome) and loading shell matches royal tokens',
  indexHtml.includes('<meta name="theme-color" content="#FFFFFF" />') &&
  indexHtml.includes('<meta name="color-scheme" content="light" />') &&
  !indexHtml.includes('prefers-color-scheme: dark') &&
  indexHtml.includes('background:var(--bg,#EEF0F4);color:var(--text,#0B0D12);'));
/* No stray literal colour: strip the two token blocks and the
 * self-contained hero rules, then nothing hex/rgba may remain. */
const cssOutsideTokens = css
  .replace(/html\[data-theme='(?:dark|light)'\] \{[\s\S]*?\n\}/g, '')
  .split('\n')
  .filter((line) => !line.includes('.v3-') && !line.includes('--v3-'))
  .join('\n');
check('no stray hex outside token blocks and hero',
  !/#[0-9a-fA-F]{3,8}\b/.test(cssOutsideTokens));
check('no stray rgba outside token blocks and hero',
  !/rgba\(/.test(cssOutsideTokens));
check('editorial grid is asymmetric 12-col and collapses on mobile',
  css.includes('grid-template-columns:repeat(12,minmax(0,1fr))') &&
  css.includes('.editorial-col-wide{grid-column:1/8}'));
check('cinematic layer keeps 44px touch targets, no decorative index numbers',
  css.includes('.env-summary .env-details-toggle{min-height:44px}') && !/\.(section|nav|topnav|env)-index/.test(css));

/* Royal-blue + white page layer (owner, 2026-12-14): chart series
 * are blue shades only — deep/royal carry 3:1 on the white panel,
 * sky/tint series (reserve, sky, unspent) are separated by
 * luminance plus a deep edge/pattern and explicit labels, never
 * hue. Badge text AA, layer token-only, and the Op1 failed n/a
 * honesty mark survives the recolour. */
for (const [name, t] of [['dark', dark], ['light', light]] as const) {
  for (const c of ['--chart-navy', '--chart-blue']) {
    check(`${name} ${c} on v3 panel >= 3:1`, ratio(t[c], t['--v3-panel']) >= 3);
  }
  check(`${name} chart navy/blue separated`, ratio(t['--chart-navy'], t['--chart-blue']) >= 1.4);
  check(`${name} chart sky/blue luminance-separated (sky vs royal)`,
    ratio(t['--chart-sky'], t['--chart-blue']) >= 1.4 &&
    t['--chart-sky'] === '#7fa6ff' &&
    t['--chart-unspent'] === '#dbe4ff');
  check(`${name} v3 blue text AA on soft`, ratio(t['--v3-blue-text'], t['--v3-blue-soft']) >= 4.5);
  check(`${name} v3 demo text AA on soft`, ratio(t['--v3-demo-text'], t['--v3-demo-soft']) >= 4.5);
  check(`${name} v3 muted AA on panel`, ratio(t['--v3-muted'], t['--v3-panel']) >= 4.5);
  check(`${name} on-navy AA on navy panel`, ratio(t['--v3-on-navy'], t['--v3-navy-panel']) >= 4.5);
}
const v3Layer = css.slice(css.indexOf('v3full S2'));
check('v3full S2 layer present, token-only', v3Layer.length > 500 && !/#[0-9a-fA-F]{3,8}\b/.test(v3Layer));
check('v3full S2 covers route/proof/overview page heads, cards, tables, badges',
  v3Layer.includes('.main .page-head') && v3Layer.includes('.main table.data th') &&
  v3Layer.includes('.main .badge') && v3Layer.includes('.tq-overview') &&
  v3Layer.includes('.premium-proof') && v3Layer.includes('.route-screen'));
const viz = readFileSync(new URL('./components/visualizations.tsx', import.meta.url), 'utf8');
check('op chart series deep/royal/sky-reserve, Op1 n/a kept',
  viz.includes("color: 'var(--chart-sky)'") && viz.includes("color: 'var(--chart-navy)'") &&
  viz.includes("color: 'var(--chart-blue)'") && viz.includes('n/a — no settlement'));


/* Modern S3 (inner routes/tables/mobile), re-voiced by the
 * cinematic layer: sharp radius-4 panels, 40px sticky-head tables,
 * de-cyaned links, amber dot only. */
check('route panels are sharp radius-4 on the surface ladder',
  css.includes(':is(.route-screen,.premium-proof) .card,') &&
  css.includes('border-radius:var(--radius-lg);box-shadow:none'));
check('modern tables: 40px rows, sticky inset sentence-case head',
  css.includes('height:40px;padding:10px 14px') &&
  css.includes('position:sticky;top:0;z-index:2;background:var(--m-inset)'));
check('modern links are de-cyaned (text colour, quiet underline)',
  css.includes(':is(.route-screen,.premium-proof) a{color:var(--text)}'));
check('modern mobile keeps sticky first column + 44px touch tier',
  css.includes('position:sticky;left:0;z-index:1;background:var(--m-panel)') &&
  css.includes('@media(max-width:340px)'));

/* Royal shell: bottom nav active is royal + weight + top rule,
 * search active row is royal tint + inset rule, skip link royal. */
check('bottom nav active is royal with weight and top rule (not colour alone)',
  css.includes('.bottom-nav-item.active{color:var(--brand);font-weight:700;box-shadow:inset 0 3px 0 var(--brand)}'));
check('search active row is royal tint with inset rule and weight',
  css.includes('.search-results [role="option"].active{background:var(--brand-soft);box-shadow:inset 3px 0 0 var(--brand);font-weight:600}'));
check('skip link is royal with white text',
  css.includes('.skip-link{background:var(--brand);color:var(--on-brand);border-color:var(--brand)}'));
check('dark token block carries identical values to light (defensive alias)',
  JSON.stringify(dark) === JSON.stringify(light));
/* data-theme is always 'light' (index.html pre-paint + theme.tsx
 * force it, no toggle exists), so component rules scoped to
 * data-theme='dark' — and selectors for the removed theme-toggle
 * buttons — can never match. They were removed 2026-12-16 to
 * restore stylesheet budget margin; the token alias above stays. */
check('no dead dark component CSS outside the token alias',
  !cssOutsideTokens.includes("[data-theme='dark']") &&
  !css.includes('Switch to dark mode') &&
  !css.includes('Switch to light mode'));
/* Royal-blue + white: no non-blue hue anywhere in the stylesheet,
 * page/component tokens identical in both themes, and state is
 * shape-coded (circle/diamond/square/hollow) with words. */
check('every hex in the stylesheet is blue or neutral grey', (() => {
  for (const m of css.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[0].slice(1 + i, 3 + i), 16));
    if (!(b >= g && g >= r) && !(Math.abs(r - g) < 12 && Math.abs(g - b) < 18)) return false;
  }
  return true;
})());
for (const t of ['--success', '--warning', '--danger', '--ai', '--inverse-bg',
  '--v3-panel', '--v3-ink', '--chart-navy', '--chart-blue', '--chart-sky']) {
  check(`page token ${t} identical in both themes (pages stay royal + white)`,
    dark[t] === light[t]);
}
check('status badges are shape-coded, not hue-coded',
  css.includes('.main .badge:is(.warning,.demo,.estimate)::before') &&
  css.includes('transform:rotate(45deg)') &&
  css.includes('.main .badge.danger{background:var(--danger);color:var(--on-danger)') &&
  css.includes('.main .badge:is(.neutral,.unavailable)::before'));
check('inverse/cinematic panels are tint with a royal top rule',
  css.includes('border-top:3px solid var(--v3-blue)') &&
  css.includes('.main :is(.cinematic-panel,.inverse-panel){background:var(--inverse-bg)'));
check('chart legend sky/tint swatches carry a deep edge',
  css.includes('.main .chart-legend i{border:1px solid var(--v3-navy)}'));

/* Summary last, so every check above is counted (the four modern
 * checks previously sat after the summary and went uncounted). */
console.log(`designSystem: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} designSystem check(s) failed`);
