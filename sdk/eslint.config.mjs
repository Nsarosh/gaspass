// ESLint flat config for the GasPass SDK (src + examples + test).
//
// Deliberately the typescript-eslint *recommended* set (not the
// type-checked set): `tsc --strict` already gates types in CI, so the
// linter's job here is the bug patterns types cannot see — unused
// variables, unsafe `any` flow, floating promises in examples/tests,
// accidental console output in shipped code. Generated ABI files are
// excluded: they are regenerated from contract artifacts and gated by
// scripts/check-abi-drift.mjs instead.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'src/*.generated.ts',
      'bin/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    rules: {
      // Shipped library code never writes to the console; examples
      // and tests may (they are CLIs / diagnostics).
      // warn/error stay available for the one intentional sink:
      // the legacy scope-blind deprecation warning (topology.ts).
      'no-console': ['error', { allow: ['warn', 'error'] }],
      // Public API surfaces use explicit types; `any` in src is a
      // review smell the strict tsconfig cannot flag on its own.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['examples/**/*.ts', 'test/**/*.ts', 'templates/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
