// ESLint flat config for the GasPass dashboard (src + vite config).
//
// typescript-eslint *recommended* plus the classic React Hooks rules
// (rules-of-hooks + exhaustive-deps, both errors): `tsc --strict`
// (with noUnusedLocals/noUnusedParameters) already gates types in
// CI, so the linter covers what types cannot see — hook order /
// dependency bugs, unsafe `any` flow, stray console output in
// shipped UI code.
//
// The React Compiler rule set in eslint-plugin-react-hooks v7
// (purity, set-state-in-effect, refs, immutability, …) is
// deliberately NOT enabled: the app does not run the React Compiler,
// and those rules flag this codebase's intentional patterns
// (refresh-tick clock reads, sessionStorage prefill in an effect,
// latest-ref data hooks) — 18 findings on first run, all reviewed
// as intentional. Enabling them is a compiler-adoption decision,
// not a lint gate; revisit if/when the compiler is adopted.
//
// The generated ABI module is excluded: it is regenerated from
// contract artifacts and gated by scripts/check-abi-drift.mjs
// instead. Test files are linted too (they are hand-rolled node
// suites, so a typo'd assertion helper would otherwise pass
// silently), with console allowed there.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['dist/**', 'src/abis.generated.ts'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Shipped UI code: no console output (diagnostics belong in the
    // labelled demo/evidence surfaces, not the browser console).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.ts'],
    rules: { 'no-console': 'error' },
  },
);
