/**
 * Minimal ambient types for the node builtins used outside the
 * dashboard bundle: the test suite (aiIntelligence.test.ts reads
 * component source for static UI/a11y contract checks) and
 * vite.config.ts (the CSP plugin hashes inline scripts with
 * node:crypto at build time). The app intentionally has no
 * @types/node — the dashboard itself never imports node builtins;
 * tests and the build config run under node directly. Keep this
 * surface minimal; do not grow it into a shim.
 */
declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: string): string;
  export function readdirSync(path: URL, options: { recursive: true }): string[];
}

declare module 'node:crypto' {
  export function createHash(algorithm: string): {
    update(data: string, encoding: string): {
      digest(encoding: string): string;
    };
  };
}
