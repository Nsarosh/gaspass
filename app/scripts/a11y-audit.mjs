#!/usr/bin/env node
/**
 * a11y-audit.mjs — real axe-core audit of the built dashboard
 * (Round 5 S2). Serves app/dist locally, drives headless Chrome over
 * CDP (Node's built-in WebSocket — no Playwright dependency), injects
 * axe-core, and reports violations + horizontal overflow per route
 * at desktop and mobile widths.
 *
 * Why not in `npm test`: it needs a Chrome/Chromium binary, which
 * the unit suite must not assume. Run it explicitly:
 *
 *   npm --prefix app run build
 *   npm --prefix app run audit:a11y            # demo mode, all routes
 *   CHROME_PATH=/path/to/chrome npm --prefix app run audit:a11y
 *   node app/scripts/a11y-audit.mjs --light    # accepted for
 *                                              # compatibility; royal/
 *                                              # white is the only theme
 *   node app/scripts/a11y-audit.mjs --live     # live mode (RPC may
 *                                              # be unreachable -> the
 *                                              # UNKNOWN states get
 *                                              # audited, which is
 *                                              # also worth doing)
 *   node app/scripts/a11y-audit.mjs --shots <dir>  # + PNG screenshots
 *
 * Exit: 0 = no axe violations and no horizontal overflow;
 *       1 = violations/overflow found; 2 = could not run (no Chrome,
 *       no dist). Findings are printed, never swallowed.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const distDir = join(appDir, 'dist');
const live = process.argv.includes('--live');
// Royal-blue + white is the only theme; --light is accepted for
// compatibility and a saved dark value migrates to light in-app.
const theme = 'light';
const shotsIdx = process.argv.indexOf('--shots');
const shotsDir = shotsIdx >= 0 ? process.argv[shotsIdx + 1] : null;
const routesIdx = process.argv.indexOf('--routes');
const ROUTES = routesIdx >= 0
  ? process.argv[routesIdx + 1].split(',')
  : [
      'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
      'transactions', 'reservations', 'security', 'trust', 'analytics',
      'intelligence', 'optimizer', 'accounting', 'developer',
      'proof', 'settings',
      // Unknown hash: the honest 404 is a route too (improve2 S2).
      'bogus-route',
    ];
// --widths 1440,1280,1024,768,375 overrides the viewport set (owner
// QC matrix); heights scale down with width, <=768 counts as mobile.
const widthsIdx = process.argv.indexOf('--widths');
const VIEWPORTS = widthsIdx >= 0
  ? process.argv[widthsIdx + 1].split(',').map((w) => {
      const width = Number(w);
      return {
        name: `w${width}`,
        width,
        height: width >= 1024 ? 900 : width >= 768 ? 1024 : 812,
        mobile: width <= 768,
      };
    })
  : [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
  // 360px is the narrowest common Android width; 390 alone missed
  // nothing yet, but the margin was unmeasured (improve2 S2).
  { name: 'mobile360', width: 360, height: 740, mobile: true },
  // 320px is the WCAG 1.4.10 reflow width (1280px at 400% zoom);
  // 360 alone left the narrowest reflow case unmeasured (uiux-s3).
  { name: 'mobile320', width: 320, height: 700, mobile: true },
    ];

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('a11y-audit: app/dist missing — run `npm --prefix app run build` first.');
  process.exit(2);
}
const chromeCandidates = [
  process.env.CHROME_PATH,
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  join(process.env.HOME ?? '', '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  join(process.env.HOME ?? '', '.cache/ms-playwright/chromium-1148/chrome-linux/chrome'),
].filter(Boolean);
const chromePath = chromeCandidates.find((p) => existsSync(p));
if (!chromePath) {
  console.error(`a11y-audit: no Chrome/Chromium found (tried ${chromeCandidates.join(', ')}). Set CHROME_PATH.`);
  process.exit(2);
}
const axeSource = readFileSync(join(appDir, 'node_modules/axe-core/axe.min.js'), 'utf8');

/* ---- static server for dist/ ---- */
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff',
};
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = join(distDir, path === '/' ? 'index.html' : path);
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

/* ---- Chrome + CDP ---- */
const debugPort = 19000 + Math.floor(Math.random() * 2000);
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--remote-debugging-port=${debugPort}`,
  '--remote-debugging-address=127.0.0.1',
  'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { chrome.kill('SIGKILL'); server.close(); };
process.on('exit', cleanup);

let wsUrl = null;
for (let i = 0; i < 50 && !wsUrl; i += 1) {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
    wsUrl = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? null;
  } catch { /* not up yet */ }
  if (!wsUrl) await new Promise((r) => setTimeout(r, 200));
}
if (!wsUrl) { console.error('a11y-audit: Chrome DevTools endpoint never came up.'); process.exit(2); }

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await cdp('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.text ?? 'evaluate failed');
  return result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await cdp('Page.enable');
await cdp('Runtime.enable');
// Preset environment before app code runs: demo (deterministic) or
// live (audits whatever state the RPC produces, incl. UNKNOWN).
await cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{localStorage.setItem('gaspass-data-source','${live ? 'live' : 'demo'}');localStorage.setItem('gaspass-theme','${theme}');}catch(e){}`,
});

if (shotsDir) mkdirSync(shotsDir, { recursive: true });
let totalViolations = 0;
let totalOverflow = 0;
let totalMissingH1 = 0;
let totalIncomplete = 0;
const incompleteByRule = new Map();
const summary = [];

for (const viewport of VIEWPORTS) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: viewport.width, height: viewport.height,
    deviceScaleFactor: 1, mobile: viewport.mobile,
  });
  for (const route of ROUTES) {
    await cdp('Page.navigate', { url: `${base}/#/${route}` });
    // Wait for the screen h1 + adapter settle (demo is instant; live
    // gets longer so UNKNOWN/connected states are the audited ones).
    await sleep(live ? 9000 : 1200);
    await evaluate(axeSource);
    const report = await evaluate(`(async () => {
      const axeResult = await axe.run(document, {
        // Explicit WCAG 2.2 AA tag set (incl. target-size 2.5.8),
        // not axe's default rule mix; incomplete results are
        // reported separately — axe could not decide them (e.g.
        // contrast over layered/box-shadow backgrounds), which is
        // not the same as passing and must not be hidden.
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        resultTypes: ['violations', 'incomplete'],
      });
      return {
        h1: document.querySelector('h1')?.textContent?.trim() ?? null,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        widest: [...document.querySelectorAll('body *')]
          .map(el => { const r = el.getBoundingClientRect(); return { tag: el.tagName, cls: String(el.className).slice(0, 60), clipped: (()=>{let n=el.parentElement;while(n){const o=getComputedStyle(n).overflowX;if(o==='auto'||o==='scroll'||o==='hidden')return true;n=n.parentElement}return false})(), chain: (()=>{let a=[],n=el;while(n&&a.length<6){a.push(n.tagName+'.'+String(n.className).slice(0,40));n=n.parentElement}return a.join(' < ')})(), right: Math.round(r.right), width: Math.round(r.width) }; })
          .filter(x => x.right > document.documentElement.clientWidth + 1 && !x.clipped)
          .sort((a, b) => b.right - a.right).slice(0, 12),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        violations: axeResult.violations.map(v => ({
          id: v.id, impact: v.impact, help: v.help,
          nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')),
          count: v.nodes.length,
        })),
        incomplete: axeResult.incomplete.map(v => ({ id: v.id, count: v.nodes.length, nodes: v.nodes.slice(0, 2).map(n => n.target.join(' ')) })),
      };
    })()`);
    totalViolations += report.violations.reduce((s, v) => s + v.count, 0);
    totalIncomplete += (report.incomplete ?? []).reduce((s, v) => s + v.count, 0);
    for (const v of report.incomplete ?? []) {
      const cur = incompleteByRule.get(v.id) ?? { count: 0, example: v.nodes?.[0] ?? '' };
      cur.count += v.count;
      incompleteByRule.set(v.id, cur);
    }
    if (report.overflowX) totalOverflow += 1;
    // Bug-hunt round 2 2026-12-16: the h1 was only printed, never
    // asserted — and axe's page-has-heading-one is best-practice,
    // outside the WCAG tag set above, so a heading-less route
    // passed vacuously. A missing/empty h1 is a failure now.
    if (!report.h1) totalMissingH1 += 1;
    summary.push({ route, viewport: viewport.name, ...report });
    const flag = report.violations.length || report.overflowX || !report.h1 ? 'FAIL' : 'ok  ';
    console.log(
      `${flag} ${viewport.name.padEnd(7)} #/${route.padEnd(13)} h1=${JSON.stringify(report.h1)} ` +
      `violations=${report.violations.reduce((s, v) => s + v.count, 0)} overflowX=${report.overflowX} scroll=${report.scrollWidth}/${report.clientWidth}`,
    );
    if (report.overflowX) console.log(`     overflow widest: ${JSON.stringify(report.widest)}`);
    for (const v of report.violations) {
      console.log(`     [${v.impact}] ${v.id}: ${v.help} (${v.count} node(s), e.g. ${v.nodes.join(' | ')})`);
    }
    if (shotsDir) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(shotsDir, `${route}-${viewport.name}-${theme}${live ? '-live' : '-demo'}.png`),
        Buffer.from(data, 'base64'));
    }
  }
}

if (incompleteByRule.size > 0) {
  console.log('axe incomplete by rule (undecided, NOT passes — needs manual check):');
  for (const [id, v] of [...incompleteByRule.entries()].sort((a, b) => b[1].count - a[1].count)) {
    console.log(`  ${id}: ${v.count} node(s), e.g. ${v.example}`);
  }
}
console.log(
  `\na11y-audit (${live ? 'live' : 'demo'}/${theme}): ${summary.length} route/viewport checks, ` +
  `${totalViolations} axe violation node(s), ${totalOverflow} horizontal-overflow case(s), ` +
  `${totalIncomplete} axe incomplete node(s) (undecided, not passes), ${totalMissingH1} route/viewport case(s) with no h1`,
);
cleanup();
process.exit(totalViolations > 0 || totalOverflow > 0 || totalMissingH1 > 0 ? 1 : 0);
