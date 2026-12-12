import { createHash } from 'node:crypto';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Hosted demo (GitHub Pages project site, Phase 8.5.99).
 *
 * Base path: env-driven via VITE_BASE_PATH, default '/' so local dev,
 * local preview and the existing CI app build are unchanged. The Pages
 * workflow sets VITE_BASE_PATH=/gaspass/ (project site
 * https://nsarosh.github.io/gaspass/). Malformed values fail closed to
 * '/' instead of producing a build with broken asset URLs.
 *
 * Routing fallback: the app already uses hash routing
 * (src/App.tsx routeFromHash, '#/policies' etc.), so deep links and
 * refreshes never request a subpath from the server and cannot 404 on
 * GitHub Pages. As belt-and-suspenders for non-hash paths (e.g. a
 * mistyped /gaspass/policies), the build also emits 404.html as a copy
 * of index.html; Pages serves it for unknown paths, assets resolve via
 * the absolute base path, and the app boots at Overview. No router
 * change was needed.
 *
 * Stale-cache mitigation: GitHub Pages serves index.html with a
 * short HTTP cache lifetime, so a returning visitor can briefly get
 * the previous build's shell (e.g. the old DEMO-default build) after
 * a deploy. Each build therefore stamps a build id into index.html
 * and emits version.json with the same id; an inline check fetches
 * version.json uncached and, on mismatch, reloads at most once per
 * build (sessionStorage-guarded, so it can never loop). Builds made
 * before this check existed cannot self-update — the mitigation
 * applies from the first build that carries it onward. Asset files
 * are content-hashed by Vite and need no such check.
 */
function normalizeBase(raw: string | undefined): string {
  const v = raw?.trim();
  if (!v || v === '/') return '/';
  if (/[\s\\]/.test(v) || v.includes('://') || v.includes('..')) return '/';
  const withLead = v.startsWith('/') ? v : `/${v}`;
  return withLead.endsWith('/') ? withLead : `${withLead}/`;
}

/** Emit dist/404.html as a copy of dist/index.html (Pages SPA fallback). */
function pagesSpaFallback(): Plugin {
  return {
    name: 'gaspass-pages-spa-fallback',
    apply: 'build',
    // Must run after vite:build-html emits index.html into the bundle.
    enforce: 'post',
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (index?.type === 'asset') {
        this.emitFile({ type: 'asset', fileName: '404.html', source: index.source });
      }
    },
  };
}

/** Build id for the stale-shell check: the commit SHA in CI/Pages,
 *  a timestamp locally. Only equality matters, never ordering. */
const BUILD_ID = (
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.GITHUB_SHA ?? `local-${Date.now().toString(36)}`
).slice(0, 40);

/** Stamp the build id into index.html, emit version.json, and inject
 *  the uncached version check described in the header. */
function buildVersionCheck(base: string, defaultDataSource: string): Plugin {
  const checkScript = [
    '(function(){try{',
    'var m=document.querySelector(\'meta[name="gaspass-build"]\');',
    'if(!m||!window.fetch)return;',
    'var cur=m.getAttribute("content");',
    `fetch(${JSON.stringify(`${base}version.json`)}+"?ts="+Date.now(),{cache:"no-store"})`,
    '.then(function(r){return r.ok?r.json():null;})',
    '.then(function(v){',
    'if(v&&v.build&&v.build!==cur){',
    'var k="gaspass-build-reloaded";',
    'if(sessionStorage.getItem(k)!==v.build){',
    'sessionStorage.setItem(k,v.build);location.reload();}}}',
    ').catch(function(){});',
    '}catch(e){}})();',
  ].join('');
  return {
    name: 'gaspass-build-version-check',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        // The data-source-default meta must precede the inline
        // bootstrap script in index.html (it reads the meta while
        // <head> is still parsing, to decide on RPC preconnect —
        // live sessions only; demo attempts no RPC connection).
        // injectTo:'head' would append it after that script.
        html: html.replace(
          /<head>/i,
          `<head>\n    <meta name="gaspass-data-source-default" content="${defaultDataSource}" />`,
        ),
        tags: [
          { tag: 'meta', attrs: { name: 'gaspass-build', content: BUILD_ID }, injectTo: 'head' },
          { tag: 'script', children: checkScript, injectTo: 'head' },
        ],
      };
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ build: BUILD_ID })}\n`,
      });
    },
  };
}

/**
 * Content-Security-Policy for the hosted demo (docs/THREAT_MODEL.md
 * T-13). GitHub Pages cannot set response headers, so the policy ships
 * as a <meta> tag injected into the built shell only (`apply:
 * 'build'` — local `vite` dev, whose HMR/react-refresh preamble is an
 * inline script, is deliberately unaffected).
 *
 * script-src carries a sha256 hash for every inline script actually
 * present in the final HTML (the theme bootstrap in index.html and
 * the build-version check above), computed here at build time from
 * the exact bytes served — no 'unsafe-inline', no hand-maintained
 * hashes to rot when a script changes. `enforce: 'post'` makes this
 * run after the other transformIndexHtml hooks so their injected
 * scripts are hashed too. scripts/check-csp.mjs independently
 * verifies the shipped policy in CI (app job + Pages workflow).
 *
 * connect-src is narrow by design: same origin (version.json) plus
 * the public Atlantic RPC origin, plus localhost for a local node.
 * Consequence, disclosed in docs/THREAT_MODEL.md T-13: a Settings RPC
 * override pointing at any other https origin is blocked by the
 * browser in production builds (the app then reports NOT CONNECTED /
 * UNKNOWN, never fake-live). Widening connect-src to `https:` would
 * restore arbitrary overrides but would also let injected code
 * exfiltrate to any https origin — the narrow policy wins for the
 * hosted read-only demo; dev builds have no CSP and keep the full
 * override behaviour.
 *
 * style-src keeps 'unsafe-inline' for style ATTRIBUTES only
 * (style-src-attr): React inline styles are pervasive in the
 * components; style elements stay same-origin (style-src-elem).
 * Meta-CSP limits (documented, not hidden): frame-ancestors,
 * report-uri/report-to and sandbox are ignored in <meta> delivery,
 * so clickjacking defence still rests on the app having no
 * wallet/signing surface. form-action 'none' is safe: the one form
 * (Copilot) preventDefault()s and never navigates.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'gaspass-csp',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      const hashes: string[] = [];
      const inlineScript = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
      let match: RegExpExecArray | null;
      while ((match = inlineScript.exec(html)) !== null) {
        if (match[1].trim() === '') continue;
        const digest = createHash('sha256').update(match[1], 'utf8').digest('base64');
        hashes.push(`'sha256-${digest}'`);
      }
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${hashes.join(' ')}`.trim(),
        "style-src 'self' 'unsafe-inline'",
        "style-src-elem 'self'",
        "style-src-attr 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self' https://atlantic.dplabs-internal.com http://localhost:* http://127.0.0.1:*",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "manifest-src 'self'",
      ].join('; ');
      // CSP meta must precede the scripts it governs to apply to them;
      // insert as the first element in <head>.
      return html.replace(
        /<head>/i,
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}


/**
 * Preload the two Geist Sans weights the shell paints with first
 * (400 body, 600 headings/nav) so text does not swap late on slow
 * links. Filenames are content-hashed, so the tags are injected
 * from the finished bundle (generateBundle), never hand-written.
 * Only woff2 (every evergreen browser); the woff fallbacks in the
 * Fontsource CSS stay unpreloaded. crossorigin is required for
 * font preloads even same-origin, or the browser fetches twice.
 */
function fontPreload(base: string): Plugin {
  return {
    name: 'gaspass-font-preload',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const wanted = Object.keys(bundle).filter((name) =>
        /geist-sans-latin-(400|600)-normal-[^/]*\.woff2$/.test(name),
      );
      const index = bundle['index.html'];
      if (index?.type !== 'asset' || wanted.length === 0) return;
      const tags = wanted
        .sort()
        .map(
          (name) =>
            `<link rel="preload" href="${base}${name}" as="font" type="font/woff2" crossorigin />`,
        )
        .join('\n    ');
      index.source = String(index.source).replace(
        /(<link rel="canonical"[^>]*>)/,
        `$1\n    ${tags}`,
      );
      const notFound = bundle['404.html'];
      if (notFound?.type === 'asset') notFound.source = index.source;
    },
  };
}

export default defineConfig(({ mode }) => {
  // loadEnv merges .env* files with shell env (shell wins), so the Pages
  // workflow's VITE_BASE_PATH is picked up here. It is deliberately NOT
  // set in .env.production: CI/local production builds keep base '/'.
  const env = loadEnv(mode, '.', 'VITE_');
  const base = normalizeBase(env.VITE_BASE_PATH);
  return {
    base,
    plugins: [
      react(),
      pagesSpaFallback(),
      buildVersionCheck(base, env.VITE_DATA_SOURCE?.trim().toLowerCase() === 'live' ? 'live' : 'demo'),
      contentSecurityPolicy(),
      fontPreload(base),
    ],
    server: {
      port: 5173,
      host: '127.0.0.1',
    },
    build: {
      // K3 (8.5.80): route-level lazy loading + a shared vendor chunk, so the
      // app no longer ships as one 964 kB chunk.
      // Round 5 S2: vendor is React ONLY. viem used to ride in vendor,
      // so every visitor (demo, Proof, Developer — screens that never
      // call the chain) paid for it before first paint. The eager path
      // now uses src/hex.ts (exact formatEther/EIP-55, differentially
      // tested against viem); viem itself is only imported by lazy
      // chunks (live adapter, detector feed, Policies, simulator,
      // Transaction Explorer) and Rollup emits it as a shared lazy
      // chunk that loads with the first of those, never up front.
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Function form: the array form only captured react itself
          // (12 kB) and left react-dom/scheduler in the index chunk.
          // viem is deliberately NOT manual-chunked: naming it made
          // Rollup park the shared __vitePreload helper in the viem
          // chunk, which put a static import (and a modulepreload)
          // of all of viem back into the index chunk. Left natural,
          // viem forms a shared LAZY chunk with the live adapter.
          manualChunks(id) {
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor';
            // Generated ABIs (~85 kB) are only read by the live
            // adapter; without this they merge into the shared viem
            // chunk and Policies/simulator visitors pay for them too.
            if (id.includes('abis.generated')) return 'abis';
            return undefined;
          },
        },
      },
    },
  };
});
