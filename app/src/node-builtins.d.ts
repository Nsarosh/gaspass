/**
 * Minimal ambient types for the ONE node builtin the test suite uses
 * (aiIntelligence.test.ts reads component source for static UI/a11y
 * contract checks). The app intentionally has no @types/node — the
 * dashboard itself never imports node builtins; tests run under node
 * directly. Keep this surface minimal; do not grow it into a shim.
 */
declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: string): string;
}
