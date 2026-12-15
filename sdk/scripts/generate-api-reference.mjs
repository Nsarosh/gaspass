#!/usr/bin/env node
/**
 * Generate sdk/API_REFERENCE.md from the public surface in src/index.ts.
 *
 * The reference is derived, never hand-maintained: every symbol exported
 * from src/index.ts appears exactly once, grouped by its source module,
 * with the declaration kind and the first sentence of its JSDoc summary
 * taken from the declaring file. A symbol whose declaration cannot be
 * found fails generation loudly instead of producing a silent gap.
 *
 * Usage:
 *   node scripts/generate-api-reference.mjs           # write API_REFERENCE.md
 *   node scripts/generate-api-reference.mjs --check   # exit 1 if stale/missing
 *
 * No dependencies, no network. Deterministic output (index.ts order).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sdkRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = join(sdkRoot, 'src', 'index.ts');
const outPath = join(sdkRoot, 'API_REFERENCE.md');
// Unknown flags refuse (bughunt-s1): `--chek` previously fell into
// the write branch and regenerated the reference instead of checking.
const flags = process.argv.slice(2);
if (flags.some((f) => f !== '--check') || flags.length > 1) {
  console.error('usage: node scripts/generate-api-reference.mjs [--check]');
  process.exit(2);
}
const checkOnly = flags.includes('--check');

const indexSrc = readFileSync(indexPath, 'utf8');

// --- Parse export blocks: export [type] { A, B as C } from './mod.js'; ---
const exportRe = /export\s+(type\s+)?\{([^}]*)\}\s+from\s+'\.\/([\w.-]+)\.js';/g;
const modules = []; // [{ module, entries: [{name, local, isType}] }] in index order
const seen = new Map(); // exported name -> module
let match;
while ((match = exportRe.exec(indexSrc)) !== null) {
  const [, typeKw, body, mod] = match;
  const entries = body
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((item) => {
      const alias = item.match(/^([\w$]+)\s+as\s+([\w$]+)$/);
      const local = alias ? alias[1] : item.replace(/^type\s+/, '');
      const name = alias ? alias[2] : local;
      const isType = Boolean(typeKw) || item.startsWith('type ');
      return { name, local, isType };
    });
  for (const e of entries) {
    if (seen.has(e.name)) {
      console.error(`duplicate export "${e.name}" (${seen.get(e.name)} and ${mod})`);
      process.exit(1);
    }
    seen.set(e.name, mod);
  }
  const existing = modules.find((m) => m.module === mod);
  if (existing) existing.entries.push(...entries);
  else modules.push({ module: mod, entries });
}
if (modules.length === 0) {
  console.error('no export blocks parsed from src/index.ts — parser or file changed');
  process.exit(1);
}

// --- Resolve each symbol's declaration kind + JSDoc summary in its module ---
const moduleSrc = new Map();
function sourceOf(mod) {
  if (!moduleSrc.has(mod)) {
    moduleSrc.set(mod, readFileSync(join(sdkRoot, 'src', `${mod}.ts`), 'utf8'));
  }
  return moduleSrc.get(mod);
}

function describe(mod, local) {
  const src = sourceOf(mod);
  const declRe = new RegExp(
    String.raw`export\s+(?:declare\s+)?(?:async\s+)?(?:abstract\s+)?` +
      String.raw`(function|class|const|let|interface|type|enum)\s+${local}\b`,
  );
  const m = declRe.exec(src);
  if (!m) return null;
  const kind = m[1] === 'let' ? 'const' : m[1];
  // JSDoc block immediately preceding the declaration (only whitespace between).
  const before = src.slice(0, m.index);
  // Last JSDoc block before the declaration, and only if nothing but
  // whitespace separates it from the declaration (a file-header comment
  // followed by imports must not be attributed to the first export).
  const blocks = [...before.matchAll(/\/\*\*([\s\S]*?)\*\//g)];
  const last = blocks[blocks.length - 1];
  const jsdoc =
    last && /^\s*$/.test(before.slice(last.index + last[0].length)) ? last : null;
  let summary = '';
  if (jsdoc) {
    const text = jsdoc[1]
      .split('\n')
      .map((line) => line.replace(/^\s*\*\s?/, '').trim())
      .filter((line) => line && !line.startsWith('@'))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    // First sentence (or the whole summary if it has no sentence break).
    const sentence = text.match(/^.*?[.!?](?=\s|$)/);
    summary = (sentence ? sentence[0] : text).replace(/\|/g, '\\|');
    if (summary.length > 240) summary = `${summary.slice(0, 237).trimEnd()}…`;
  }
  return { kind, summary };
}

const missing = [];
let valueCount = 0;
let typeCount = 0;
let undocumented = 0;
const sections = [];
for (const { module: mod, entries } of modules) {
  const rows = [];
  for (const e of entries) {
    const d = describe(mod, e.local);
    if (!d) {
      missing.push(`${e.name} (from src/${mod}.ts)`);
      continue;
    }
    if (e.isType) typeCount += 1;
    else valueCount += 1;
    if (!d.summary) undocumented += 1;
    const aliasNote = e.local !== e.name ? ` (alias of \`${e.local}\`)` : '';
    rows.push(
      `| \`${e.name}\`${aliasNote} | ${e.isType ? 'type' : d.kind} | ${d.summary || '—'} |`,
    );
  }
  sections.push(
    `## \`src/${mod}.ts\`\n\n| Symbol | Kind | Summary |\n|---|---|---|\n${rows.join('\n')}`,
  );
}
if (missing.length > 0) {
  console.error(`declaration not found for: ${missing.join(', ')}`);
  console.error('Fix the export or extend the parser — do not hand-edit the reference.');
  process.exit(1);
}

const total = valueCount + typeCount;
const doc = `# GasPass SDK — API reference

<!-- GENERATED by scripts/generate-api-reference.mjs from src/index.ts.
     Do not edit by hand. Regenerate: npm run docs:api
     Verify freshness:          npm run docs:api:check (CI gate) -->

Every symbol exported from \`src/index.ts\` (the package entry point),
grouped by declaring module, in entry-point order. **${total} exports**
(${valueCount} values, ${typeCount} types). Summaries are the first
sentence of each declaration's JSDoc; \`—\` means the declaration carries
no JSDoc summary yet (${undocumented} of ${total}). For behaviour,
limits, and worked examples see the guides shipped with the package
(\`INTEGRATION_GUIDE.md\`, \`SIMULATION.md\`, \`EXPLAINABILITY.md\`,
\`RECONCILE.md\`, \`PREFLIGHT_CLI.md\`, \`FORECAST.md\`,
\`POLICY_OPTIMIZER.md\`, \`PAYMASTER_RPC.md\`) and \`examples/\` in the
repository. Published-version status lives in \`CHANGELOG.md\` — this
reference describes the repository source it was generated from.

${sections.join('\n\n')}
`;

if (checkOnly) {
  const current = existsSync(outPath) ? readFileSync(outPath, 'utf8') : null;
  if (current !== doc) {
    console.error(
      'API_REFERENCE.md is stale or missing. Run: npm --prefix sdk run docs:api',
    );
    process.exit(1);
  }
  console.log(
    `API reference OK: ${total} exports (${valueCount} values, ${typeCount} types), ` +
      `${undocumented} without JSDoc summary.`,
  );
} else {
  writeFileSync(outPath, doc);
  console.log(
    `Wrote API_REFERENCE.md: ${total} exports (${valueCount} values, ${typeCount} types), ` +
      `${undocumented} without JSDoc summary.`,
  );
}
