#!/usr/bin/env node
/**
 * build-preflight-bin.mjs — regenerate (or check) the shipped
 * `bin/preflight.js` from `examples/preflight-cli.ts`.
 *
 * The published npx bin is a hand-copied transpile of the TypeScript
 * example, with only the import rewritten (`../src/index.js` ->
 * `../dist/index.js`, since the tarball ships dist/, not src/).
 * Nothing previously pinned the two together: the test suite imports
 * the TS example, so a fix applied there but not copied into the bin
 * would ship stale code to every `npx gaspass-sdk` user while tests
 * stayed green. This script makes the bin a generated artifact:
 *
 *   node scripts/build-preflight-bin.mjs           # regenerate bin
 *   node scripts/build-preflight-bin.mjs --check   # fail if bin drifted
 *
 * Transpile-only (no typecheck): typechecking is `npm run
 * typecheck:examples`; this step must stay fast and must not fail on
 * unrelated src/ type errors.
 */
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const sdkRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(sdkRoot, 'examples', 'preflight-cli.ts');
const binPath = join(sdkRoot, 'bin', 'preflight.js');

export function renderPreflightBin() {
  const source = readFileSync(sourcePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      // ESNext, not NodeNext: transpileModule has no package.json
      // context, so NodeNext would emit CommonJS require() calls.
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: 'preflight-cli.ts',
  });
  const rewritten = outputText.replace(
    "from '../src/index.js'",
    "from '../dist/index.js'",
  );
  if (rewritten === outputText) {
    throw new Error(
      "preflight-cli.ts no longer imports '../src/index.js'; update the bin rewrite",
    );
  }
  if (!rewritten.startsWith('#!/usr/bin/env node')) {
    throw new Error('transpiled bin lost its node shebang');
  }
  return rewritten;
}

const invokedAsScript =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];
if (invokedAsScript) {
  const rendered = renderPreflightBin();
  if (process.argv.includes('--check')) {
    const current = readFileSync(binPath, 'utf8');
    if (current !== rendered) {
      console.error(
        'bin/preflight.js has drifted from examples/preflight-cli.ts.\n' +
          'Regenerate it: node scripts/build-preflight-bin.mjs',
      );
      process.exitCode = 1;
    } else {
      console.log('bin/preflight.js matches examples/preflight-cli.ts');
    }
  } else {
    writeFileSync(binPath, rendered);
    chmodSync(binPath, 0o755);
    console.log('wrote bin/preflight.js from examples/preflight-cli.ts');
  }
}
