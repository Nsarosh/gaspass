#!/usr/bin/env node
/**
 * check-csp.mjs — verify the Content-Security-Policy in the built
 * dashboard shell (app/dist/index.html, and dist/404.html which must
 * carry the identical policy).
 *
 * The CSP is injected at build time by the `gaspass-csp` plugin in
 * app/vite.config.ts, which hashes the inline scripts actually present
 * (theme bootstrap + build-version check) into script-src. This check
 * is the independent verification that what shipped is what was
 * intended — it fails CI if:
 *   - the CSP meta is missing, or 404.html diverges from index.html;
 *   - script-src allows 'unsafe-inline' / 'unsafe-eval' / a wildcard /
 *     any external origin (allowlist: 'self' + sha hashes only, and
 *     every hash must match an inline script in the shell);
 *   - any inline <script> in the shell is not covered by a sha256
 *     hash in script-src (it would be blocked in the browser);
 *   - connect-src does not include the Atlantic RPC origin, or allows
 *     a wildcard / plain-http remote origin;
 *   - object-src / base-uri / form-action are not locked down.
 *
 * Usage: node scripts/check-csp.mjs [distDir]   (default app/dist)
 * Run after `npm --prefix app run build`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.length > 3) {
  console.error('usage: node scripts/check-csp.mjs [distDir]');
  process.exit(2);
}
const distDir = process.argv[2] ?? join(root, 'app', 'dist');
const ATLANTIC_RPC_ORIGIN = 'https://atlantic.dplabs-internal.com';

const problems = [];
const fail = (msg) => problems.push(msg);

function readShell(name) {
  const p = join(distDir, name);
  if (!existsSync(p)) {
    fail(`${name} not found in ${distDir} — build the app first`);
    return null;
  }
  return readFileSync(p, 'utf8');
}

function extractCsp(html) {
  const m = html.match(
    /<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i,
  );
  return m ? m[1] : null;
}

function parseDirectives(csp) {
  const directives = new Map();
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    // Directive names are ASCII case-insensitive and browsers honour
    // the FIRST occurrence, ignoring duplicates (bughunt-s1): a
    // last-wins Map let `script-src 'unsafe-inline'; script-src
    // 'self'` pass here while the browser enforced the loose one.
    const name = tokens[0].toLowerCase();
    if (directives.has(name)) {
      fail(`duplicate CSP directive ${name} (browsers honour the first; refusing ambiguity)`);
      continue;
    }
    directives.set(name, tokens.slice(1));
  }
  return directives;
}

/** Inline scripts = <script> without src=, with non-empty body. */
function inlineScriptHashes(html) {
  const hashes = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[1].trim() === '') continue;
    const digest = createHash('sha256').update(m[1], 'utf8').digest('base64');
    hashes.push(`'sha256-${digest}'`);
  }
  return hashes;
}

const indexHtml = readShell('index.html');
const fallbackHtml = readShell('404.html');

if (indexHtml) {
  const csp = extractCsp(indexHtml);
  if (!csp) {
    fail('index.html: no Content-Security-Policy meta found');
  } else {
    const d = parseDirectives(csp);
    const scriptSrc = d.get('script-src') ?? [];
    for (const banned of ["'unsafe-inline'", "'unsafe-eval'", '*', 'data:', 'blob:']) {
      // Keyword sources are case-insensitive in browsers (bughunt-s1).
      if (scriptSrc.some((s) => s.toLowerCase() === banned)) {
        fail(`script-src must not contain ${banned}`);
      }
    }
    if (!scriptSrc.includes("'self'")) fail("script-src must include 'self'");
    // Allowlist, not denylist (audit-fix S3): the banned-token list
    // above let any external origin (https://evil.example) into
    // script-src — a remote script source is exactly what this gate
    // exists to refuse. The build (app/vite.config.ts) emits only
    // 'self' plus sha256 hashes of the inline scripts present, so
    // every other token — origin, scheme, 'nonce-…', keyword — fails.
    // A deliberate widening must change vite.config.ts AND this gate
    // together, like connect-src below.
    for (const src of scriptSrc) {
      if (src === "'self'" || /^'sha(256|384|512)-[A-Za-z0-9+/]+={0,2}'$/.test(src)) continue;
      fail(`script-src source is not 'self' or a sha hash (external origins are refused): ${src}`);
    }
    // Every hash in script-src must cover an inline script actually
    // in the shell — a stray hash is dead weight today and a silent
    // allowlist entry for injected inline code tomorrow.
    const shellHashes = inlineScriptHashes(indexHtml);
    for (const src of scriptSrc) {
      if (src.startsWith("'sha") && !shellHashes.includes(src)) {
        fail(`script-src hash ${src} matches no inline script in the shell (stale allowlist entry)`);
      }
    }
    for (const hash of inlineScriptHashes(indexHtml)) {
      if (!scriptSrc.includes(hash)) {
        fail(`inline script hash ${hash} missing from script-src (browser would block it)`);
      }
    }
    const connectSrc = d.get('connect-src') ?? [];
    if (!connectSrc.includes(ATLANTIC_RPC_ORIGIN)) {
      fail(`connect-src must include the Atlantic RPC origin ${ATLANTIC_RPC_ORIGIN}`);
    }
    for (const src of connectSrc) {
      if (src === '*' || src === 'https:' || src === 'http:') {
        fail(`connect-src must not contain wildcard/scheme-wide source ${src}`);
      }
      if (src.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\*|:\d+)?$/.test(src)) {
        fail(`connect-src plain-http source is not localhost: ${src}`);
      }
    }
    const expect = {
      'default-src': ["'self'"],
      // style-src keeps 'unsafe-inline' ONLY as the attribute fallback;
      // style elements stay same-origin. Pinning all three prevents a
      // silent widening (e.g. style-src-elem 'unsafe-inline' would
      // re-enable injected <style> exfiltration channels).
      'style-src': ["'self'", "'unsafe-inline'"],
      'style-src-elem': ["'self'"],
      'style-src-attr': ["'unsafe-inline'"],
      'img-src': ["'self'", 'data:'],
      'font-src': ["'self'"],
      'manifest-src': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'none'"],
      'frame-src': ["'none'"],
      'worker-src': ["'none'"],
      // Exact connect-src set: same origin + Atlantic RPC + localhost.
      // Any added origin (exfiltration surface) must be a deliberate,
      // reviewed change to app/vite.config.ts AND this gate together.
      'connect-src': [
        "'self'",
        ATLANTIC_RPC_ORIGIN,
        'http://localhost:*',
        'http://127.0.0.1:*',
      ],
    };
    // Unknown directives refuse (bughunt-s1): an added
    // `script-src-elem 'unsafe-inline'` overrides script-src for
    // elements and was previously invisible to this gate.
    for (const name of d.keys()) {
      if (name !== 'script-src' && !(name in expect)) {
        fail(`unexpected CSP directive ${name} — review it in app/vite.config.ts AND this gate together`);
      }
    }
    for (const [name, values] of Object.entries(expect)) {
      const actual = d.get(name) ?? [];
      if (JSON.stringify(actual) !== JSON.stringify(values)) {
        fail(`${name} must be exactly ${values.join(' ')}, got ${actual.join(' ') || '(missing)'}`);
      }
    }
    if (fallbackHtml && extractCsp(fallbackHtml) !== csp) {
      fail('404.html CSP differs from index.html CSP');
    }
    if (problems.length === 0) {
      console.log(`CSP check: PASS\n  ${csp}`);
    }
  }
}

if (problems.length > 0) {
  console.error('CSP check: FAIL');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
