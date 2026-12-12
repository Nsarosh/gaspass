#!/usr/bin/env node
/** analytics-qa.mjs — Analytics route validation harness (analytics-top1 S3).
 *
 * Serves app/dist, drives headless Chrome over CDP (no Playwright dep,
 * same pattern as a11y-audit.mjs) and asserts the Analytics page's
 * displayed numbers against source-of-truth values, in demo and in
 * live-with-dead-RPC states, at desktop and mobile widths.
 *
 *   npm --prefix app run build
 *   node app/scripts/analytics-qa.mjs [--shots <dir>]
 *
 * Exit 0 = all assertions pass; 1 = assertion failures (printed);
 * 2 = could not run (no Chrome / no dist).
 *
 * Source of truth (app/src/data/liveEvidence.ts, recomputed by hand):
 *   realised 677,057+644,597+534,051+680,425 = 2,536,130 gwei (69.4%)
 *   unspent  241,184+256,574+378,071+243,420 = 1,119,249 gwei (30.6%)
 *   settled  918,241+901,171+912,122+923,845 = 3,655,379 gwei
 *   heatmap window 34,357,247-34,330,630+1   = 26,618 blocks, 14
 *   buckets, 3 txs (op1 reverted + op2 + op3) all in final bucket.
 * Demo series (demoAdapter): 14d spend 145.2 PHRS, 607 tx, 18 rejected
 * (2.9%), avg 10.3714; 7d spend 85.9, 348 tx, 9 rejected (2.5%),
 * avg 12.2714. If demo data changes, update these pins deliberately.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const distDir = join(appDir, 'dist');
const shotsIdx = process.argv.indexOf('--shots');
const shotsDir = shotsIdx >= 0 ? process.argv[shotsIdx + 1] : null;
if (!existsSync(join(distDir, 'index.html'))) {
  console.error('analytics-qa: app/dist missing — run `npm --prefix app run build` first.');
  process.exit(2);
}
const chromePath = [
  process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  join(process.env.HOME ?? '', '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'),
  join(process.env.HOME ?? '', '.cache/ms-playwright/chromium-1148/chrome-linux/chrome'),
].filter(Boolean).find((p) => existsSync(p));
if (!chromePath) { console.error('analytics-qa: no Chrome/Chromium found. Set CHROME_PATH.'); process.exit(2); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try {
    const file = join(distDir, path === '/' ? 'index.html' : path);
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const debugPort = 21000 + Math.floor(Math.random() * 2000);
const chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu',
  `--remote-debugging-port=${debugPort}`, '--remote-debugging-address=127.0.0.1', 'about:blank'],
  { stdio: 'ignore' });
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
if (!wsUrl) { console.error('analytics-qa: CDP endpoint never came up.'); process.exit(2); }
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
const consoleMsgs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    consoleMsgs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleMsgs.push(`exception: ${msg.params.exceptionDetails?.text ?? 'unknown'}`);
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    consoleMsgs.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
  }
});
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await cdp('Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.text ?? 'evaluate failed');
  return result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');

let pass = 0; const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`  ok   ${name}`); }
  else { failures.push(`${name} ${detail}`); console.log(`  FAIL ${name} ${detail}`); }
};
const shot = async (name) => {
  if (!shotsDir) return;
  mkdirSync(shotsDir, { recursive: true });
  const h = await evaluate('Math.min(document.documentElement.scrollHeight, 9000)');
  const w = await evaluate('document.documentElement.clientWidth');
  const { data } = await cdp('Page.captureScreenshot',
    { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
  writeFileSync(join(shotsDir, name), Buffer.from(data, 'base64'));
  console.log(`  shot ${name} (${w}x${h})`);
};
async function load({ source, rpc = null, width, height, mobile = false, waitMs = 1600, waitFor = null }) {
  await cdp('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile });
  const preset = `try{localStorage.setItem('gaspass-data-source','${source}');`
    + `localStorage.setItem('gaspass-theme','dark');`
    + (rpc ? `localStorage.setItem('gaspass-rpc-url','${rpc}');` : `localStorage.removeItem('gaspass-rpc-url');`)
    + '}catch(e){}';
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: preset });
  consoleMsgs.length = 0;
  await cdp('Page.navigate', { url: `${base}/?qa=${Date.now()}#/analytics` });
  await sleep(waitMs);
  if (waitFor) { for (let i = 0; i < 60; i += 1) { if (await evaluate(`document.body.innerText.includes(${JSON.stringify(waitFor)})`)) break; await sleep(500); } }
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return evaluate('document.body.innerText');
}
const EVIDENCE_PINS = ['2,536,130', '69.4%', '1,119,249', '30.6%', '3,655,379',
  '26,618', '34,330,630', '34,357,247', '1,170,000'];

/* ---- demo, desktop ---- */
console.log('demo desktop 1440x900');
let text = await load({ source: 'demo', width: 1440, height: 900, waitFor: '2,536,130' });
for (const pin of [...EVIDENCE_PINS, '145.2 PHRS', '607', '2.9% of all attempts', '10.3714 PHRS'])
  check(`demo shows ${pin}`, text.includes(pin));
let probe = await evaluate(`(() => ({
  h1: document.querySelector('h1')?.textContent.trim(),
  tableRows: document.querySelectorAll('table.data tbody tr').length,
  barTitles: [...document.querySelectorAll('svg title')].map(t => t.textContent),
  heatCells: [...document.querySelectorAll('[role="img"][aria-label^="Event heatmap"] > div')].map(d => d.textContent.trim()),
  heatLabel: document.querySelector('[role="img"][aria-label^="Event heatmap"]')?.getAttribute('aria-label'),
  navButtons: [...document.querySelectorAll('#primary-nav button')].map(b => b.textContent.trim()),
  overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  pressed: [...document.querySelectorAll('.segmented button')].map(b => [b.textContent.trim(), b.getAttribute('aria-pressed')]),
}))()`);
check('h1 Analytics', probe.h1 === 'Analytics', probe.h1);
check('daily table 14 rows', probe.tableRows === 14, String(probe.tableRows));
check('14 spend-bar titles w/ tx+rejected',
  probe.barTitles.filter((t) => /PHRS · \d+ tx · \d+ rejected/.test(t)).length === 14,
  JSON.stringify(probe.barTitles.slice(0, 3)));
check('cost chart titles carry exact gwei (incl. op1 n/a)',
  probe.barTitles.some((t) => t.includes('op1 Worst-case reserved: 1,170,000 gwei'))
  && probe.barTitles.some((t) => t.includes('n/a — no settlement'))
  && probe.barTitles.some((t) => t.includes('op2 Realised cost: 677,057 gwei')));
check('heatmap 14 cells, only final = 3',
  probe.heatCells.length === 14 && probe.heatCells.slice(0, 13).every((c) => c === '')
  && probe.heatCells[13] === '3', JSON.stringify(probe.heatCells));
check('heatmap aria-label 3 events / 14 buckets',
  probe.heatLabel === 'Event heatmap: 3 event(s) across 14 buckets', probe.heatLabel);
check('primary nav has Analytics + Overview buttons',
  probe.navButtons.some((t) => t.includes('Analytics')) && probe.navButtons.some((t) => t.includes('Overview')),
  JSON.stringify(probe.navButtons));
check('no horizontal overflow (desktop)', !probe.overflowX);
check('range control: 14 days pressed', JSON.stringify(probe.pressed).includes('["14 days","true"]'),
  JSON.stringify(probe.pressed));
await shot('before-demo-desktop-full.png');

/* keyboard: range toggle reachable + operable, focus visible */
await evaluate(`[...document.querySelectorAll('.segmented button')].find(b => b.textContent.trim() === '7 days').focus()`);
await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await sleep(400);
text = await evaluate('document.body.innerText');
probe = await evaluate(`({ rows: document.querySelectorAll('table.data tbody tr').length,
  focusOutline: (() => { const el = document.activeElement; const s = getComputedStyle(el);
    return { tag: el.tagName, text: el.textContent.trim(), outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow }; })() })`);
console.log(`  info 7-day rejected context: ${JSON.stringify(text.slice(text.indexOf('Rejected'), text.indexOf('Rejected') + 80))}`);
for (const pin of ['85.9 PHRS', '348', '2.5% of all attempts', '12.2714 PHRS'])
  check(`7-day shows ${pin}`, text.includes(pin));
check('7-day table 7 rows', probe.rows === 7, String(probe.rows));
console.log(`  info focus after Enter: ${JSON.stringify(probe.focusOutline)}`);
await shot('before-demo-desktop-7days-full.png');
check('no console errors (demo)', consoleMsgs.length === 0, consoleMsgs.join(' | '));

/* ---- demo, mobile ---- */
console.log('demo mobile 390x844');
text = await load({ source: 'demo', width: 390, height: 844, mobile: true, waitFor: '2,536,130' });
probe = await evaluate(`({ overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth })`);
check('mobile shows exact realised', text.includes('2,536,130'));
check('no horizontal overflow (mobile)', !probe.overflowX, JSON.stringify(probe));
await shot('before-demo-mobile-full.png');

/* ---- live, dead RPC: empty history + unavailable, evidence intact ---- */
console.log('live dead-RPC desktop 1440x900');
text = await load({ source: 'live', rpc: 'https://127.0.0.1:9', width: 1440, height: 900, waitMs: 2000, waitFor: 'No utilization history available' });
check('empty-history state shown', text.includes('No utilization history available'));
check('no-indexer reason shown', text.includes('No UserOperation indexer is configured'));
check('no invented demo KPI in live', !text.includes('145.2 PHRS') && !text.includes('Spend (14 days)'));
for (const pin of EVIDENCE_PINS) check(`live evidence still shows ${pin}`, text.includes(pin));
check('UNKNOWN/unavailable posture visible', /UNKNOWN|NOT CONNECTED|unavailable/i.test(text));
console.log(`  info console (live dead RPC): ${consoleMsgs.length ? consoleMsgs.join(' | ') : '(none)'}`);
await shot('before-live-deadrpc-desktop-full.png');

console.log(`\nanalytics-qa: ${pass} passed, ${failures.length} failed`);
if (failures.length) console.log(`failures:\n - ${failures.join('\n - ')}`);
cleanup();
process.exit(failures.length ? 1 : 0);
