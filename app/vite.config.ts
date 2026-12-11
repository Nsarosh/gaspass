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

export default defineConfig(({ mode }) => {
  // loadEnv merges .env* files with shell env (shell wins), so the Pages
  // workflow's VITE_BASE_PATH is picked up here. It is deliberately NOT
  // set in .env.production: CI/local production builds keep base '/'.
  const env = loadEnv(mode, '.', 'VITE_');
  return {
    base: normalizeBase(env.VITE_BASE_PATH),
    plugins: [react(), pagesSpaFallback()],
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
