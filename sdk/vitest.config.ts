import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Templates import the published package name (they ship in the
  // npm tarball, which has no src/); in-repo tests resolve it to src.
  resolve: { alias: { 'gaspass-sdk': fileURLToPath(new URL('./src/index.ts', import.meta.url)) } },
  test: {
    include: ['test/**/*.test.ts'],
    // One anvil instance on 127.0.0.1:8545 for the whole run (see
    // test/global-setup.ts); test files run sequentially (one worker)
    // so they never race on the port. Each file deploys its own
    // fresh contracts via deployLocalSystem(). Vitest 4 removed
    // `poolOptions.forks.singleFork`; `maxWorkers: 1` is its
    // sequential-execution replacement (per-file isolation stays on,
    // which is stricter than the old shared single fork).
    pool: 'forks',
    maxWorkers: 1,
    globalSetup: ['./test/global-setup.ts'],
    testTimeout: 180_000,
    hookTimeout: 180_000,
    // Coverage ratchet (manual-review hardening, measured
    // 2026-12-13: 87.16% statements / 86.14% branches / 86.48%
    // functions / 87.94% lines over src/ excl. generated + barrel).
    // Thresholds sit ~2 points below the measurement so ordinary
    // refactors do not flap the gate, while a real coverage
    // regression — a new untested module, a deleted suite — fails
    // CI. Raise them as coverage grows; never lower them to make a
    // red run green. Generated ABIs are excluded (gated by
    // scripts/check-abi-drift.mjs); the index barrel is pure
    // re-exports and is exercised through test/error-taxonomy.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/*.generated.ts', 'src/index.ts'],
      reporter: ['text'],
      thresholds: {
        statements: 85,
        branches: 84,
        functions: 83,
        lines: 86,
      },
    },
  },
});
