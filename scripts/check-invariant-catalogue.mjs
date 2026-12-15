#!/usr/bin/env node
// Drift gate for docs/INVARIANT_CATALOGUE.md — the catalogue must list
// exactly the invariant_* functions defined in tests/invariants/*.t.sol,
// no more, no fewer. Offline, read-only: no network, wallet, signing,
// or transaction. Exit 1 on any mismatch, naming the drifted entries.
//
// Usage: node scripts/check-invariant-catalogue.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const invDir = join(root, 'tests/invariants');
const cataloguePath = join(root, 'docs/INVARIANT_CATALOGUE.md');

// Source of truth: function definitions, not mentions in comments.
const inTests = new Set();
for (const file of readdirSync(invDir).filter((f) => f.endsWith('.t.sol'))) {
  const text = readFileSync(join(invDir, file), 'utf8');
  for (const m of text.matchAll(/function\s+(invariant_[A-Za-z0-9_]+)\s*\(/g)) {
    inTests.add(m[1]);
  }
}

// Catalogue side: every invariant_* name the page lists.
const catalogue = readFileSync(cataloguePath, 'utf8');
const inCatalogue = new Set(
  [...catalogue.matchAll(/invariant_[A-Za-z0-9_]+/g)].map((m) => m[0]),
);

const missing = [...inTests].filter((n) => !inCatalogue.has(n)).sort();
const extra = [...inCatalogue].filter((n) => !inTests.has(n)).sort();

if (missing.length === 0 && extra.length === 0) {
  console.log(`invariant catalogue: ${inTests.size}/${inTests.size} in sync`);
} else {
  for (const n of missing) console.error(`MISSING from catalogue: ${n}`);
  for (const n of extra) console.error(`EXTRA in catalogue (no such invariant): ${n}`);
  console.error(
    `invariant catalogue: FAIL (${inCatalogue.size} listed, ${inTests.size} defined)`,
  );
  process.exit(1);
}
