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
function buildVersionCheck(base: string): Plugin {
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
    transformIndexHtml() {
      return [
        { tag: 'meta', attrs: { name: 'gaspass-build', content: BUILD_ID }, injectTo: 'head' },
        { tag: 'script', children: checkScript, injectTo: 'head' },
      ];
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

export default defineConfig(({ mode }) => {
  // loadEnv merges .env* files with shell env (shell wins), so the Pages
  // workflow's VITE_BASE_PATH is picked up here. It is deliberately NOT
  // set in .env.production: CI/local production builds keep base '/'.
  const env = loadEnv(mode, '.', 'VITE_');
  const base = normalizeBase(env.VITE_BASE_PATH);
  return {
    base,
    plugins: [react(), pagesSpaFallback(), buildVersionCheck(base)],
    server: {
      port: 5173,
      host: '127.0.0.1',
    },
    build: {
      // K3 (8.5.80): route-level lazy loading + a shared vendor chunk, so the
      // app no longer ships as one 964 kB chunk. viem stays unsplit.
      chunkSizeWarningLimit: 600,
      rollupOptions: { output: { manualChunks: { vendor: ['react', 'react-dom', 'viem'] } } },
    },
  };
});
