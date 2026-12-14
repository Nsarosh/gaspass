#!/usr/bin/env node
/**
 * keyboard-audit.mjs — keyboard-navigation audit of the built
 * dashboard (audit-substitute S3, 2026-12-13).
 *
 * HONEST SCOPE: this is an automated keyboard probe driven over CDP.
 * It is NOT a screen-reader session (no NVDA/JAWS/VoiceOver was run)
 * and NOT an external audit. It verifies the mechanics a keyboard /
 * assistive-tech user depends on:
 *
 *   per route (demo mode, desktop 1440px):
 *   - first Tab stop is the skip link; activating it lands focus on
 *     #main-content
 *   - full Tab traversal: no trap (focus keeps moving / wraps to the
 *     browser chrome instead of cycling a subset), no focus landing
 *     on hidden or unnamed elements, every focused element shows a
 *     visible indicator (outline or box-shadow under :focus-visible)
 *   - no positive tabindex anywhere
 *   - no dangling ARIA IDREFs (aria-controls / aria-labelledby /
 *     aria-describedby / aria-activedescendant pointing at ids that
 *     do not exist in the DOM — a screen reader resolves these, and
 *     a missing target is announced as nothing)
 *   - no duplicate ids
 *   - exactly one h1; document.title names the route
 *   shell interactions:
 *   - route change moves focus to #main-content and retitles
 *   - tablist: ArrowRight/ArrowLeft/Home/End move + select (APG)
 *   - "?" shortcuts dialog: focus enters, Tab is trapped, Escape
 *     closes and focus returns to the opener
 *   - global search combobox: ArrowDown sets aria-activedescendant
 *     to an existing option, Escape closes keeping focus in field
 *   - mobile (390px) drawer: opens with aria-expanded=true, Escape
 *     closes it
 *
 *   npm --prefix app run build
 *   npm --prefix app run audit:keyboard
 *   node app/scripts/keyboard-audit.mjs --light
 *
 * Exit: 0 = all checks pass; 1 = findings; 2 = could not run.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const distDir = join(appDir, 'dist');
// Royal-blue + white is the only theme; --light is accepted for
// compatibility and a saved dark value migrates to light in-app.
const theme = 'light';
const ROUTES = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics',
  'intelligence', 'ai', 'optimizer', 'accounting', 'developer',
  'proof', 'settings', 'bogus-route',
];

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('keyboard-audit: app/dist missing — run `npm --prefix app run build` first.');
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
  console.error(`keyboard-audit: no Chrome/Chromium found (tried ${chromeCandidates.join(', ')}). Set CHROME_PATH.`);
  process.exit(2);
}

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

const debugPort = 21000 + Math.floor(Math.random() * 2000);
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
if (!wsUrl) { console.error('keyboard-audit: Chrome DevTools endpoint never came up.'); process.exit(2); }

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
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text ?? 'evaluate failed');
  return result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
};
/* CDP synthetic Enter needs text '\r' or Chrome does not fire the
   button activation click (verified 2026-12-13: clicks=0 without). */
const press = async (name, { shift = false, text } = {}) => {
  const k = KEYS[name] ?? { key: name, code: name };
  const modifiers = shift ? 8 : 0;
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', modifiers, text: text ?? (name === 'Enter' ? '\r' : undefined), ...k });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...k });
  await sleep(60);
};

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{localStorage.setItem('gaspass-data-source','demo');localStorage.setItem('gaspass-theme','${theme}');}catch(e){}`,
});
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const findings = [];
const fail = (where, what) => findings.push(`${where}: ${what}`);

/* In-page helpers, installed once per navigation via evaluate. */
const HELPERS = `
window.__kb = {
  _ids: new WeakMap(), _next: 1,
  uid(el) { if (!this._ids.has(el)) this._ids.set(el, this._next++); return this._ids.get(el); },
  describe(el) {
    if (!el || el === document.body) return { tag: 'BODY', name: '', hidden: false, indicator: true };
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const labelledby = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ');
    const name = (el.getAttribute('aria-label') || labelledby || el.innerText || el.value ||
      el.getAttribute('placeholder') || el.title || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
    return {
      tag: el.tagName,
      cls: String(el.className).slice(0, 50),
      id: el.id || '',
      name,
      hidden: cs.visibility === 'hidden' || cs.display === 'none' || (rect.width === 0 && rect.height === 0),
      indicator: (cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px') || cs.boxShadow !== 'none',
      tabindex: el.tabIndex,
      uid: this.uid(el),
    };
  },
  dangling() {
    const out = [];
    for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-activedescendant']) {
      for (const el of document.querySelectorAll('[' + attr + ']')) {
        for (const id of el.getAttribute(attr).split(/\\s+/).filter(Boolean)) {
          if (!document.getElementById(id)) {
            out.push(attr + '="' + id + '" on <' + el.tagName.toLowerCase() +
              (el.id ? '#' + el.id : '') + ' class="' + String(el.className).slice(0, 40) + '">');
          }
        }
      }
    }
    return out;
  },
  dupIds() {
    const seen = new Map(); const dups = [];
    for (const el of document.querySelectorAll('[id]')) {
      if (seen.has(el.id)) dups.push(el.id); else seen.set(el.id, 1);
    }
    return [...new Set(dups)];
  },
};`;

for (const route of (process.env.KB_ONLY ? [] : ROUTES)) {
  await cdp('Page.navigate', { url: `${base}/?kb=${route}#/${route}` });
  await sleep(1100);
  await evaluate(HELPERS);
  const where = `#/${route}`;

  const statics = await evaluate(`(() => ({
    h1: [...document.querySelectorAll('h1')].filter((h) => !h.closest('[aria-hidden="true"]') && getComputedStyle(h).display !== 'none' && h.offsetParent !== null || h.classList.contains('sr-only')).length,
    title: document.title,
    positiveTabindex: [...document.querySelectorAll('[tabindex]')]
      .filter((el) => el.tabIndex > 0).map((el) => el.tagName + '.' + String(el.className).slice(0, 40)),
    dangling: window.__kb.dangling(),
    dupIds: window.__kb.dupIds(),
  }))()`);
  if (statics.h1 !== 1) fail(where, `h1 count ${statics.h1}, expected 1`);
  if (!statics.title.includes('GasPass')) fail(where, `document.title ${JSON.stringify(statics.title)} does not name the app/route`);
  for (const p of statics.positiveTabindex) fail(where, `positive tabindex on ${p}`);
  for (const d of statics.dangling) fail(where, `dangling ARIA IDREF ${d}`);
  for (const d of statics.dupIds) fail(where, `duplicate id "${d}"`);

  /* Tab traversal from the top of the document. */
  await evaluate(`document.activeElement?.blur(); window.scrollTo(0, 0);`);
  const stops = [];
  let wrapped = false;
  for (let i = 0; i < 300; i += 1) {
    await press('Tab');
    const stop = await evaluate(`window.__kb.describe(document.activeElement)`);
    if (stop.tag === 'BODY') { wrapped = true; break; }
    const sig = `uid:${stop.uid}`;
    if (stops.length > 0 && stops[stops.length - 1].sig === sig) {
      fail(where, `Tab focus stuck on ${sig}`);
      break;
    }
    if (stops.some((s) => s.sig === sig)) {
      /* Wrapping back to the FIRST stop after a full traversal is the
         natural cycle (headless Chrome has no browser chrome to land
         on; some routes report BODY instead). Revisiting any other
         element mid-traversal is a trap. */
      if (sig !== stops[0].sig) {
        fail(where, `Tab focus cycled back to ${stop.tag}.${stop.cls} "${stop.name}" after ${stops.length} stops (possible trap)`);
      }
      wrapped = true;
      break;
    }
    stops.push({ ...stop, sig });
  }
  if (!wrapped && stops.length >= 300) fail(where, 'Tab traversal exceeded 300 stops without wrapping');
  if (stops.length === 0) fail(where, 'no Tab stops at all');
  const first = stops[0];
  if (first && !/skip/i.test(first.name) && !String(first.cls).includes('skip-link')) {
    fail(where, `first Tab stop is not the skip link: ${first.tag}.${first.cls} "${first.name}"`);
  }
  for (const s of stops) {
    if (s.hidden) fail(where, `Tab landed on hidden element ${s.tag}.${s.cls} "${s.name}"`);
    if (!s.name) fail(where, `Tab landed on unnamed element ${s.tag}.${s.cls}#${s.id}`);
    /* #main-content deliberately suppresses its outline (it is a
       programmatic destination, announced by heading + title); every
       other stop must show an indicator. */
    if (!s.indicator && s.id !== 'main-content') {
      fail(where, `no visible focus indicator on ${s.tag}.${s.cls} "${s.name}"`);
    }
  }
  console.log(`ok?  ${where.padEnd(16)} tabStops=${stops.length} title=${JSON.stringify(statics.title.slice(0, 48))}`);
}

/* ---- shell interactions (desktop) ---- */
await cdp('Page.navigate', { url: `${base}/?kb=skip#/overview` });
await sleep(1100);
await evaluate(HELPERS);

/* Skip link activation. */
await evaluate(`document.activeElement?.blur()`);
await press('Tab');
await press('Enter');
await sleep(200);
const afterSkip = await evaluate(`document.activeElement?.id ?? document.activeElement?.tagName`);
if (afterSkip !== 'main-content') fail('skip-link', `Enter on skip link landed focus on ${afterSkip}, expected main-content`);

/* Route change focus + title. */
await evaluate(`window.location.hash = '#/policies'`);
await sleep(900);
const afterRoute = await evaluate(`({ id: document.activeElement?.id ?? '', title: document.title })`);
if (afterRoute.id !== 'main-content') fail('route-change', `focus after hash navigation is ${afterRoute.id || '(body)'}, expected main-content`);
if (!/Policy/.test(afterRoute.title)) fail('route-change', `title after navigation: ${JSON.stringify(afterRoute.title)}`);

/* Tablist APG keys on Developer Hub. */
await cdp('Page.navigate', { url: `${base}/?kb=dev#/developer` });
await sleep(1100);
await evaluate(HELPERS);
const tabState = () => evaluate(`(() => {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  return {
    count: tabs.length,
    selected: tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'),
    focused: tabs.indexOf(document.activeElement),
    roving: tabs.map((t) => t.tabIndex),
  };
})()`);
await evaluate(`document.querySelector('[role="tab"][aria-selected="true"]')?.focus()`);
let ts = await tabState();
if (ts.count === 0) fail('tablist', 'no tabs found on Developer Hub');
else {
  if (ts.roving.filter((t) => t === 0).length !== 1) fail('tablist', `roving tabindex broken: ${JSON.stringify(ts.roving)}`);
  await press('ArrowRight');
  ts = await tabState();
  if (ts.focused !== 1 || ts.selected !== 1) fail('tablist', `ArrowRight: focused=${ts.focused} selected=${ts.selected}, expected 1/1`);
  await press('End');
  ts = await tabState();
  if (ts.focused !== ts.count - 1 || ts.selected !== ts.count - 1) fail('tablist', `End: focused=${ts.focused} selected=${ts.selected}, expected ${ts.count - 1}`);
  await press('Home');
  ts = await tabState();
  if (ts.focused !== 0 || ts.selected !== 0) fail('tablist', `Home: focused=${ts.focused} selected=${ts.selected}, expected 0/0`);
  await press('ArrowLeft');
  ts = await tabState();
  if (ts.focused !== ts.count - 1) fail('tablist', `ArrowLeft wrap: focused=${ts.focused}, expected ${ts.count - 1}`);
}

/* Shortcuts dialog: "?" opens, Tab trapped, Escape closes + refocus. */
await cdp('Page.navigate', { url: `${base}/?kb=dlg#/overview` });
await sleep(1100);
await evaluate(HELPERS);
await evaluate(`document.querySelector('button[aria-label*="Keyboard shortcuts"], button[title*="Keyboard shortcuts"]')?.focus() ?? document.body.focus()`);
const opener = await evaluate(`window.__kb.describe(document.activeElement)`);
await press('?', { shift: true, text: '?' });
await sleep(300);
const dialogOpen = await evaluate(`!!document.querySelector('[role="dialog"][aria-modal="true"]')`);
if (!dialogOpen) fail('shortcuts-dialog', '"?" did not open the shortcuts dialog');
else {
  const inside = await evaluate(`document.querySelector('[role="dialog"]').contains(document.activeElement)`);
  if (!inside) fail('shortcuts-dialog', 'focus did not move inside the dialog on open');
  for (let i = 0; i < 6; i += 1) {
    await press('Tab');
    const still = await evaluate(`document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false`);
    if (!still) { fail('shortcuts-dialog', `Tab #${i + 1} escaped the modal dialog`); break; }
  }
  await press('Escape');
  await sleep(250);
  const closed = await evaluate(`!document.querySelector('[role="dialog"][aria-modal="true"]')`);
  if (!closed) fail('shortcuts-dialog', 'Escape did not close the dialog');
  const refocused = await evaluate(`window.__kb.describe(document.activeElement)`);
  if (opener.tag !== 'BODY' && refocused.name !== opener.name) {
    fail('shortcuts-dialog', `focus after Escape is "${refocused.name}", expected return to opener "${opener.name}"`);
  }
}

/* Global search combobox. */
await evaluate(`document.querySelector('[role="combobox"]')?.focus()`);
await sleep(250);
await press('ArrowDown');
await sleep(200);
const combo = await evaluate(`(() => {
  const input = document.querySelector('[role="combobox"]');
  const ad = input?.getAttribute('aria-activedescendant');
  return {
    expanded: input?.getAttribute('aria-expanded'),
    activedescendant: ad,
    targetExists: ad ? !!document.getElementById(ad) : false,
    targetIsOption: ad ? document.getElementById(ad)?.getAttribute('role') === 'option' : false,
  };
})()`);
if (combo.expanded !== 'true') fail('combobox', `aria-expanded=${combo.expanded} after focus+ArrowDown`);
if (!combo.activedescendant || !combo.targetExists || !combo.targetIsOption) {
  fail('combobox', `aria-activedescendant=${combo.activedescendant} exists=${combo.targetExists} isOption=${combo.targetIsOption}`);
}
await press('Escape');
await sleep(200);
const comboClosed = await evaluate(`(() => {
  const input = document.querySelector('[role="combobox"]');
  return { expanded: input?.getAttribute('aria-expanded'), focused: document.activeElement === input };
})()`);
if (comboClosed.expanded !== 'false') fail('combobox', 'Escape did not collapse the popup');
if (!comboClosed.focused) fail('combobox', 'Escape dropped focus out of the search field');

/* Mobile drawer (390px). */
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await cdp('Page.navigate', { url: `${base}/?kb=mob#/overview` });
await sleep(1100);
await evaluate(HELPERS);
const drawerBtn = await evaluate(`(() => {
  const btn = document.querySelector('.bottom-nav button[aria-controls="primary-nav"]');
  if (!btn) return null;
  btn.focus();
  const r = btn.getBoundingClientRect();
  return { expanded: btn.getAttribute('aria-expanded'), label: btn.getAttribute('aria-label'),
           focused: document.activeElement === btn, rect: [r.width, r.height], innerWidth };
})()`);
if (!drawerBtn) fail('mobile-drawer', 'no drawer toggle button found at 390px');
else {
  await press('Enter');
  await sleep(350);
  const open = await evaluate(`document.querySelector('.bottom-nav button[aria-controls="primary-nav"]')?.getAttribute('aria-expanded')`);
  if (open !== 'true') fail('mobile-drawer', `aria-expanded=${open} after Enter, expected true (btn=${JSON.stringify(drawerBtn)})`);
  await press('Escape');
  await sleep(350);
  const closedState = await evaluate(`document.querySelector('.bottom-nav button[aria-controls="primary-nav"]')?.getAttribute('aria-expanded')`);
  if (closedState !== 'false') fail('mobile-drawer', `aria-expanded=${closedState} after Escape, expected false`);
}

console.log(`\nkeyboard-audit (demo/${theme}): ${ROUTES.length} routes + shell interactions, ${findings.length} finding(s)`);
for (const f of findings) console.log(`  FAIL ${f}`);
cleanup();
process.exit(findings.length > 0 ? 1 : 0);
