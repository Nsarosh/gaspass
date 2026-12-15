import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * Judge-repro offline subset (Phase 8.5.97).
 *
 * The main vitest.config.ts starts a local Anvil in globalSetup and
 * several suites read `forge build` artifacts from out/. The curated
 * files judge-repro.sh runs (simulation / explainability / reconcile /
 * quickstart / preflight CLI) are pure offline tests, so this config
 * omits globalSetup entirely: a fresh clone can run them with only
 * Node >= 20 and the SDK dependencies installed — no Foundry, no
 * submodule, no network after install. It is NOT a replacement for
 * the full suite (`npm --prefix sdk test`, docs/QUICKSTART.md §3).
 */
export default defineConfig({
  // Templates import the published package name (they ship in the
  // npm tarball, which has no src/); in-repo tests resolve it to src.
  resolve: { alias: { 'gaspass-sdk': fileURLToPath(new URL('./src/index.ts', import.meta.url)) } },
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
