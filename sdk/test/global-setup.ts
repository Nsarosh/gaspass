import { startAnvil, stopAnvil } from '../examples/local-deploy.js';

/**
 * One anvil instance for the whole vitest run (started once, killed
 * after all test files). Each test file deploys its own fresh contracts
 * into it via `deployLocalSystem()`.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const proc = await startAnvil();
  return async () => {
    stopAnvil(proc);
  };
}
