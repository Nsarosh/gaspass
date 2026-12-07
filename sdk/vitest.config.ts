import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // One anvil instance on 127.0.0.1:8545 for the whole run (see
    // test/global-setup.ts); test files run sequentially in a single
    // fork so they never race on the port. Each file deploys its own
    // fresh contracts via deployLocalSystem().
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    globalSetup: ['./test/global-setup.ts'],
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
