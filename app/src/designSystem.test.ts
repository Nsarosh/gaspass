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
 *  - no gradients, backdrop blur or glow shadows creep back in;
 *  - labels stay sentence case (uppercase is reserved for the sidebar
 *    contents list and the mode stamp);
 *  - metric figures sit under a rule, not in tinted icon tiles;
 *  - motion and focus come from tokens, and reduced motion is honoured.
 */
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');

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
check('no gradients anywhere in the stylesheet', !/(linear|radial|conic)-gradient\(/.test(css));
check('no backdrop blur (glass)', !css.includes('backdrop-filter'));
check('no glow shadows (zero-offset coloured blur)',
  !/box-shadow:[^;]*\b0 0 (1[0-9]|[2-9]\d)px/.test(css));

/* Sentence-case labels; uppercase only where it is a contents marker. */
for (const sel of ['.stat-label', '.metric-label', '.kv-label', '.env-label']) {
  const rule = css.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  check(`${sel} is sentence case`, rule !== '' && !rule.includes('text-transform: uppercase'));
}
check('table headers are sentence case',
  !/table\.data th \{[^}]*text-transform: uppercase/.test(css));
check('sidebar contents marker keeps its uppercase mono label',
  /\.nav-section \{[^}]*text-transform: uppercase/.test(css) &&
  /\.nav-section \{[^}]*--font-mono/.test(css));

/* Metrics are ledger figures, not tiles. */
check('metric card is a rule-topped figure, not a boxed tile',
  /\.metric-card \{[^}]*border-top: 2px solid var\(--border-strong\)/.test(css) &&
  /\.metric-card \{[^}]*background: transparent/.test(css));
check('metric icon has no tinted tile background',
  !/\.metric-icon \{[^}]*background:/.test(css));
check('demo metric keeps its dashed honesty marker',
  css.includes('.metric-card.prov-demo{border-top-style:dashed'));
check('badges are squared tags, not pills',
  /\.badge \{[^}]*border-radius: var\(--radius-xs\)/.test(css));

/* Type: serif display for titles, tabular figures, loaded weights only. */
check('page title uses the display serif',
  /\.page-head h1 \{[^}]*--font-display/.test(css));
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

console.log(`designSystem: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} designSystem check(s) failed`);
