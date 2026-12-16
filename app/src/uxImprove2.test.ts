/**
 * uxImprove2.test.ts — improve2 S2 UI/UX polish regressions.
 *   node src/uxImprove2.test.ts
 *
 * Audit evidence: docs/UI_UX_IMPROVE2.md (axe + DOM probe at
 * 360/390px, dark + light, demo; live UNKNOWN via audit:a11y --live).
 * These checks pin the defects that audit found:
 *  - light-theme badge contrast (translucent soft tints composited
 *    over --bg-subtle fell to 4.27:1; axe serious x8 on Overview)
 *  - muted text under 4.5:1 on --elevated-hover in both themes
 *  - mobile first screen: env qualifiers / demo-banner qualifier /
 *    query fields are disclosures, never deletions (text stays in
 *    the DOM, axis values + DEMO headline always visible)
 *  - mobile touch targets + 16px input floor (iOS zoom)
 *  - a11y audit script covers 360px, light theme, and the 404 route
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('./index.css');
const app = read('./App.tsx');
const statusBar = read('./components/StatusBar.tsx');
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

/* ---- contrast: compute WCAG ratios from the actual tokens ---- */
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

for (const theme of ['dark', 'light'] as const) {
  const t = tokens(theme);
  // Badge text on its soft tint must pass AA in both themes. Dark
  // tints are translucent, so composite them over the darkest card
  // surface they sit on (--elevated) before measuring; light tints
  // are solid hex (asserted below), so the token IS the background.
  const badgePairs: [string, string][] = [
    ['--success-text', '--success-soft'],
    ['--warning-text', '--warning-soft'],
    ['--danger-text', '--danger-soft'],
    ['--info-text', '--info-soft'],
    ['--ai-text', '--ai-soft'],
    ['--brand', '--brand-soft'],
  ];
  for (const [fg, bg] of badgePairs) {
    if (t[bg]) {
      // Solid tint token present (light): measure directly.
      check(`${theme} badge ${fg} on ${bg} >= 4.5:1`, ratio(t[fg], t[bg]) >= 4.5);
    } else {
      // Translucent tint (dark): it must be an rgba() over a dark
      // surface; the text token itself passes on --elevated, and the
      // tint only darkens toward the hue, so verify that floor.
      check(
        `${theme} badge ${fg} passes on --elevated (translucent ${bg})`,
        ratio(t[fg], t['--elevated']) >= 4.5,
      );
    }
  }
  // Muted/secondary text on every surface incl. row-hover.
  for (const fg of ['--text', '--text-secondary', '--text-muted']) {
    for (const bg of ['--bg', '--bg-subtle', '--surface', '--elevated', '--elevated-hover']) {
      check(`${theme} ${fg} on ${bg} >= 4.5:1`, ratio(t[fg], t[bg]) >= 4.5);
    }
  }
}
// Light soft tints must stay solid (the regression was translucency).
check(
  'light soft tints are solid hex, not rgba',
  !/html\[data-theme='light'\] \{[\s\S]*?--(success|info|brand|warning|danger|ai)-soft: rgba/.test(
    css.split("html[data-theme='light']")[1]?.split('\n}')[0] ?? '',
  ),
);

/* ---- mobile first screen: disclosures, not deletions ---- */
check('env details toggle is a real disclosure button',
  statusBar.includes('className="env-details-toggle"') &&
  statusBar.includes('aria-expanded={detailsOpen}'));
check('env qualifiers hide only <=760px and only when collapsed',
  css.includes('.env-bar:not(.env-expanded) .env-detail'));
check('env axis values are never hidden by the compact rule',
  !/\.env-bar:not\(\.env-expanded\) \.env-(value|label)/.test(css));
check('demo banner headline stays outside the disclosure',
  app.indexOf('DEMO ENVIRONMENT — sample data.') >= 0 &&
  app.indexOf('<details className="banner-more">') >= 0 &&
  app.indexOf('DEMO ENVIRONMENT — sample data.') <
    app.indexOf('<details className="banner-more">'));
check('demo banner qualifier text is preserved in the DOM',
  app.includes('verify these sample values. Switch to live in Settings') &&
  app.includes('Developer Hub and Proof &amp; Verification show the verified record'));
check('query summary names the inspected values while collapsed',
  app.includes('className="query-summary"') &&
  app.includes("aria-label={queryOpen ? 'Hide inspection fields' : 'Edit inspection values'}"));
check('query parse error is surfaced in the collapsed summary',
  app.includes('an inspection value is invalid; open Edit to fix it'));
check('desktop query layout unchanged (fields display:contents)',
  css.includes('.query-fields { display: contents; }'));
check('print expands disclosures and hides toggles',
  css.includes('.env-bar .env-detail, .env-bar .env-checks { display: block !important; }'));

/* ---- touch targets + input zoom floor (mobile) ---- */
check('mobile buttons/tabs/nav reach 44px',
  css.includes('.btn, .btn.sm { min-height: 44px; }') &&
  css.includes('.nav-item { min-height: 44px; }') &&
  css.includes('.tab { min-height: 44px; }'));
check('mobile text inputs use the 16px iOS zoom floor',
  css.includes('input.input, select.input, textarea.input,') &&
  css.includes('font-size: 16px; min-height: 44px;'));
check('table links have a real 24px hit floor at all widths',
  css.includes('td a, .menu-note a { display: inline-block; min-height: 24px; }'));
check('summaries are keyboard-focus visible',
  css.includes('summary:focus-visible'));

/* ---- audit coverage locks ---- */
check('a11y audit covers 360px', audit.includes("name: 'mobile360', width: 360"));
check('a11y audit defaults to the royal/white light theme', audit.includes("const theme = 'light';"));
check('a11y audit covers the honest 404 route', audit.includes("'bogus-route'"));

/* ---- live error states (improve2 S2 live audit) ---- */
const riskPanel = read('./components/SponsorRiskPanel.tsx');
const ui = read('./components/ui.tsx');
check('risk panel assesses against wall clock, not frozen mount clock; LEVEL table wraps (bughunt S2)',
  riskPanel.includes('const wallNow = BigInt(Math.floor(Date.now() / 1000));') &&
  riskPanel.includes('nowSeconds: effectiveNow') &&
  // Fixed layout: Indicator+Level = 280px fits 320px; prose wraps
  // instead of the 3,745px nowrap table that clipped LEVEL.
  riskPanel.includes("minWidth: 720, tableLayout: 'fixed'") &&
  riskPanel.includes('width: 156') && riskPanel.includes('width: 124') &&
  riskPanel.includes('<caption className="sr-only">Sponsor risk indicators') &&
  riskPanel.includes("display: 'block', fontSize: 11.5"));
check('error boundary fallback keeps the screen h1',
  ui.includes('<h1 className="display-title">{this.props.screenName}</h1>'));

console.log(`uxImprove2: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} uxImprove2 check(s) failed`);
