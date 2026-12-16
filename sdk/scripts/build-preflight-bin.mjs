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
import { chmodSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const sdkRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(sdkRoot, 'examples', 'preflight-cli.ts');
const binPath = join(sdkRoot, 'bin', 'preflight.js');

export function renderPreflightBin() {
  const source = readFileSync(sourcePath, 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: {
      // ESNext, not NodeNext: transpileModule has no package.json
      // context, so NodeNext would emit CommonJS require() calls.
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: 'preflight-cli.ts',
  });
  // Diagnostics were ignored (bughunt-s1): a syntax-broken example
  // transpiled to a broken shipped bin while prepack stayed green.
  const errors = (diagnostics ?? []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    throw new Error(
      'preflight-cli.ts does not transpile cleanly: ' +
        errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('; '),
    );
  }
  const rewritten = outputText.replace(
    "from '../src/index.js'",
    "from '../dist/index.js'",
  );
  if (rewritten === outputText) {
    throw new Error(
      "preflight-cli.ts no longer imports '../src/index.js'; update the bin rewrite",
    );
  }
  // Fresh-clone DX: a static import of '../dist/index.js' (or of
  // 'viem' before `npm ci`) crashes with a raw ERR_MODULE_NOT_FOUND
  // stack trace that never mentions the one-time install/build. The
  // shipped bin therefore loads those two modules dynamically and
  // turns a missing-module failure into the exact commands to run.
  // Any other load error rethrows unchanged.
  const guard = (specifier) =>
    `.catch((error) => {\n` +
    `    if (error && error.code === 'ERR_MODULE_NOT_FOUND') {\n` +
    `        console.error('gaspass-sdk: cannot load ' + ${JSON.stringify(specifier)} + ' — dependencies or the SDK build are missing.');\n` +
    `        console.error('In a clone, run once:  npm --prefix sdk ci && npm --prefix sdk run build');\n` +
    `        console.error('Or use the published package:  npx gaspass-sdk --help');\n` +
    `        process.exit(1);\n` +
    `    }\n` +
    `    throw error;\n` +
    `})`;
  let bin = rewritten;
  for (const specifier of ['viem', '../dist/index.js']) {
    const pattern = new RegExp(
      `^import \\{([^}]*)\\} from '${specifier.replace(/[./]/g, '\\$&')}';$`,
      'm',
    );
    if (!pattern.test(bin)) {
      throw new Error(
        `transpiled bin no longer has a single-line import of '${specifier}'; update the bin rewrite`,
      );
    }
    bin = bin.replace(
      pattern,
      (_m, names) => `const {${names}} = await import('${specifier}')${guard(specifier)};`,
    );
  }
  if (!bin.startsWith('#!/usr/bin/env node')) {
    throw new Error('transpiled bin lost its node shebang');
  }
  return bin;
}

const invokedAsScript =
  process.argv[1] !== undefined &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (invokedAsScript) {
  // Unknown flags refuse (bughunt-s1): `--chek` previously fell into
  // the write branch and regenerated the bin instead of checking it.
  const flags = process.argv.slice(2);
  if (flags.some((f) => f !== '--check') || flags.length > 1) {
    console.error('usage: node scripts/build-preflight-bin.mjs [--check]');
    process.exitCode = 2;
  } else {
  const rendered = renderPreflightBin();
  if (flags.includes('--check')) {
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
}
