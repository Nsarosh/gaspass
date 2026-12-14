/**
 * royalPalette.test.ts — royal-blue (#2b4bff) + white guard.
 *   node src/royalPalette.test.ts
 *
 * Owner direction (2026-12-14): the FULL website is royal blue +
 * white — shell/menu/topbar/bottom-nav and every page, not only
 * the hero. This suite pins that as an outcome, not as one
 * particular implementation:
 *
 *  - every colour literal in non-test source (app/src/** plus
 *    app/index.html) is in the royal family (hue 200–248°, royal
 *    #2b4bff = 231°), white, or a near-neutral ink/grey
 *    (saturation <= 4%). Green LIVE, amber DEMO, red danger,
 *    violet AI, orange chart and yellow tag literals are stray
 *    and fail here — recolour the token, never widen the band
 *    or add a per-colour exemption to make this pass;
 *  - grounds are light in every theme block that exists. Dark
 *    may be removed outright, migrated away, or aliased to the
 *    same royal/white values; what may not happen is a saved
 *    `gaspass-theme=dark` (or a dark theme-color meta) rendering
 *    a dark shell again;
 *  - state is shape + word, never colour alone: LIVE / DEMO /
 *    UNKNOWN / HISTORICAL words, UNKNOWN + DEMO dashed shapes,
 *    aria-current on the active nav item, chart n/a labelled in
 *    words. Recolouring state into blue shades must not delete
 *    any of these;
 *  - the royal/white/ink pairs that carry text meet WCAG 2.2 AA
 *    (text >= 4.5:1, focus/input borders >= 3:1), and pale blue
 *    stays decoration-only (pinned below 3:1 on white so nobody
 *    "fixes" it into a text colour by accident).
 *
 * Baseline behaviour: on eacd5ee (full-v3 live, pre-royal) this
 * fails exactly 5 of 46 — 84 stray literals of 324, dark light-
 * theme --inverse-bg, dark theme grounds, saved-dark honoured
 * into a dark shell, dark theme-color meta. On the merged
 * royal shell+pages tree it must pass 46/46 unweakened.
 */
import { readFileSync, readdirSync } from 'node:fs';

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const themeTsx = readFileSync(new URL('./theme.tsx', import.meta.url), 'utf8');
const layoutTsx = readFileSync(
  new URL('./components/Layout.tsx', import.meta.url),
  'utf8',
);
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    failures.push(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ---------- colour maths ---------- */
type Rgb = [number, number, number];
function hexRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}
function hueSat([r, g, b]: Rgb): { hue: number; sat: number } {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let hue = 0;
  if (d > 0) {
    if (max === rn) hue = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) hue = 60 * ((bn - rn) / d + 2);
    else hue = 60 * ((rn - gn) / d + 4);
  }
  if (hue < 0) hue += 360;
  const sat = max === 0 ? 0 : (d / max) * 100;
  return { hue, sat };
}
function isRoyalFamily(rgb: Rgb): boolean {
  const { hue, sat } = hueSat(rgb);
  return sat <= 4 || (hue >= 200 && hue <= 248);
}
function luminance(rgb: Rgb): number {
  const lin = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a: string, b: string): number {
  const [la, lb] = [luminance(hexRgb(a)), luminance(hexRgb(b))];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const isLight = (hex: string): boolean => luminance(hexRgb(hex)) > 0.5;

/* ---------- token blocks (dark block may legitimately be gone) ---------- */
function tokenBlock(selector: RegExp): Record<string, string> | null {
  const block = css.match(selector)?.[1];
  if (!block) return null;
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim();
  }
  return out;
}
const root = tokenBlock(/:root \{([\s\S]*?)\n\}/) ?? {};
const lightBlock = tokenBlock(/html\[data-theme='light'\] \{([\s\S]*?)\n\}/);
const darkBlock = tokenBlock(/html\[data-theme='dark'\] \{([\s\S]*?)\n\}/);
const light: Record<string, string> = { ...root, ...(lightBlock ?? {}) };
const tok = (name: string): string => (light[name] ?? '').toLowerCase();

/* ---------- 1. no stray literal anywhere in non-test source ---------- */
const srcFiles = readdirSync(new URL('./', import.meta.url), { recursive: true })
  .filter(
    (f): f is string =>
      typeof f === 'string' &&
      /\.(css|ts|tsx)$/.test(f) &&
      !f.includes('.test.'),
  )
  .sort();
const sources: { name: string; text: string }[] = srcFiles.map((f) => ({
  name: `src/${f}`,
  text: readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'),
}));
sources.push({ name: 'index.html', text: indexHtml });

let literalTotal = 0;
const stray: string[] = [];
for (const { name, text } of sources) {
  for (const m of text.matchAll(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
    literalTotal += 1;
    if (!isRoyalFamily(hexRgb(m[0]))) stray.push(`${name} ${m[0].toLowerCase()}`);
  }
  for (const m of text.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
    literalTotal += 1;
    const rgb: Rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isRoyalFamily(rgb)) stray.push(`${name} rgb(${rgb.join(',')})`);
  }
  for (const m of text.matchAll(/hsla?\(\s*([\d.]+)(?:deg)?\s*,\s*([\d.]+)%/g)) {
    literalTotal += 1;
    const hue = Number(m[1]) % 360;
    const sat = Number(m[2]);
    if (!(sat <= 4 || (hue >= 200 && hue <= 248))) {
      stray.push(`${name} hsl(${hue},${sat}%)`);
    }
  }
}
check(
  `no stray colour literal (royal hue 200-248 / white / neutral only)`,
  stray.length === 0,
  `${stray.length} stray of ${literalTotal}: ${[...new Set(stray)].slice(0, 12).join(', ')}`,
);

/* ---------- 2-8. royal + white identity tokens ---------- */
check('light --brand is royal #2b4bff', tok('--brand') === '#2b4bff', tok('--brand'));
check('light --focus is royal #2b4bff', tok('--focus') === '#2b4bff', tok('--focus'));
check('light --surface is white', tok('--surface') === '#ffffff', tok('--surface'));
check('light --sidebar (menu/topbar/bottom-nav ground) is white',
  tok('--sidebar') === '#ffffff', tok('--sidebar'));
check('light --on-brand is white', tok('--on-brand') === '#ffffff', tok('--on-brand'));
check('light --bg is a light ground', isLight(tok('--bg')), tok('--bg'));
check('light --elevated is a light ground', isLight(tok('--elevated')), tok('--elevated'));

/* ---------- 9-12. no dark shell can come back ---------- */
check('light --inverse-bg is not a dark panel', isLight(tok('--inverse-bg')),
  tok('--inverse-bg'));
const groundNames = ['--bg', '--bg-subtle', '--sidebar', '--surface', '--elevated'];
const darkGroundsLight =
  darkBlock === null ||
  groundNames.every(
    (n) => darkBlock[n] === undefined || isLight(darkBlock[n].toLowerCase()),
  );
check('no theme block defines dark grounds (dark removed or aliased royal/white)',
  darkGroundsLight,
  darkBlock ? groundNames.map((n) => `${n}=${darkBlock[n]}`).join(' ') : '');
const savedDarkHonoured =
  /saved === 'light' \|\| saved === 'dark'/.test(themeTsx) ||
  /t === 'light' \|\| t === 'dark'/.test(indexHtml);
check('saved gaspass-theme=dark cannot render a dark shell',
  !savedDarkHonoured || darkGroundsLight,
  'stored dark is honoured and the dark block still has dark grounds');
const themeColors = [...indexHtml.matchAll(/name="theme-color"[^>]*content="(#[0-9a-fA-F]{6})"/g)]
  .map((m) => m[1].toLowerCase());
check('no dark theme-color meta (light or royal chrome only)',
  themeColors.length > 0 &&
    themeColors.every((c) => isLight(c) || c === '#2b4bff'),
  themeColors.join(', '));

/* ---------- 13-29. AA contrast on the pairs that carry text ---------- */
check('royal on white >= 4.5:1', ratio('#2b4bff', '#ffffff') >= 4.5,
  ratio('#2b4bff', '#ffffff').toFixed(2));
check('white on royal >= 4.5:1', ratio('#ffffff', '#2b4bff') >= 4.5);
check('royal-hover on white >= 4.5:1',
  ratio(tok('--brand-hover'), '#ffffff') >= 4.5, tok('--brand-hover'));
check('navy (--v3-navy) on white >= 4.5:1',
  ratio(tok('--v3-navy'), '#ffffff') >= 4.5, tok('--v3-navy'));
check('ink --text on --surface >= 4.5:1',
  ratio(tok('--text'), tok('--surface')) >= 4.5);
check('muted --text-muted on --surface >= 4.5:1',
  ratio(tok('--text-muted'), tok('--surface')) >= 4.5);
check('royal --brand on --brand-soft tint >= 4.5:1',
  ratio(tok('--brand'), tok('--brand-soft')) >= 4.5,
  `${tok('--brand')} on ${tok('--brand-soft')}`);
check('white on navy panel >= 4.5:1',
  ratio(tok('--v3-on-navy'), tok('--v3-navy-panel')) >= 4.5);
check('pale blue #7fa6ff on white stays decoration-only (< 3:1, never text)',
  ratio('#7fa6ff', '#ffffff') < 3, ratio('#7fa6ff', '#ffffff').toFixed(2));
for (const tone of ['success', 'warning', 'danger', 'ai', 'info']) {
  check(`${tone} badge text on its soft tint >= 4.5:1`,
    ratio(tok(`--${tone}-text`), tok(`--${tone}-soft`)) >= 4.5,
    `${tok(`--${tone}-text`)} on ${tok(`--${tone}-soft`)}`);
}
check('focus ring on --surface >= 3:1', ratio(tok('--focus'), tok('--surface')) >= 3);
check('focus ring on --bg >= 3:1', ratio(tok('--focus'), tok('--bg')) >= 3);
check('input border on --surface >= 3:1',
  ratio(tok('--border-input'), tok('--surface')) >= 3);

/* ---------- 30-32. focus / forced-colors / print shape rules ---------- */
check(':focus-visible outline uses var(--focus)',
  /:focus-visible\s*\{[^}]*outline:[^}]*var\(--focus\)/.test(css));
check('forced-colors rules present', /@media\s*\(forced-colors:\s*active\)/.test(css));
check('print hides sidebar, topnav and bottom-nav',
  /@media print\{[^}]*\.sidebar,\.topnav,\.bottom-nav\{display:none/.test(css));

/* ---------- 33-43. status is shape + word, never colour alone ---------- */
const allSource = sources.map((s) => s.text).join('\n');
check('LIVE word in shell status', layoutTsx.includes("'LIVE'"));
check('DEMO word in shell status', layoutTsx.includes("'DEMO'"));
check('UNKNOWN word in shell status', layoutTsx.includes("'UNKNOWN'"));
check('UNKNOWN status pill is dashed (shape, not colour)',
  /\.status-pill\.unknown\{[^}]*border:1px dashed/.test(css));
check('DEMO badge is dashed (shape, not colour)',
  /\.badge\.demo\s*\{[^}]*dashed/.test(css));
check('active nav carries aria-current="page" (sidebar + bottom-nav)',
  (layoutTsx.match(/aria-current=\{route === item\.id \? 'page'/g) ?? []).length >= 2);
check('bottom-nav active item is royal with an inset bar (shape + colour)',
  /\.bottom-nav-item\.active\{[^}]*color:var\(--brand\)[^}]*box-shadow:inset/.test(css));
check('HISTORICAL word present (hero/provenance)', allSource.includes('HISTORICAL'));
check('205 PROS locked stated in hero source', allSource.includes('205 PROS locked'));
check('chart n/a is labelled in words (n/a — no settlement)',
  allSource.includes('n/a — no settlement'));

/* ---------- 44-46. remaining light-surface pins ---------- */
check('selection tint is light', isLight(tok('--selection-bg')), tok('--selection-bg'));
check('skeleton ground is light', isLight(tok('--skeleton')), tok('--skeleton'));
check('index.html defaults to light theme before paint',
  /<html lang="en" data-theme="light">/.test(indexHtml));
check('sidebar, topnav and bottom-nav grounds all consume var(--sidebar)',
  /\.sidebar\{background:var\(--sidebar\)/.test(css) &&
    /\.topnav\{background:var\(--sidebar\)/.test(css) &&
    /\.bottom-nav\{background:var\(--sidebar\)/.test(css));

console.log(`royalPalette: ${passed} passed, ${failed} failed ` +
  `(${literalTotal} colour literals scanned, ${stray.length} stray)`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} royalPalette check(s) failed`);
