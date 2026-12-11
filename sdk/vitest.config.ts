import { defineConfig } from 'vitest/config';

export default defineConfig({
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
  },
});
