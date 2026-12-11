#!/usr/bin/env node
/**
 * Bundle budget gate (CI + local, after `npm --prefix app run build`).
 *
 * The dashboard is route-lazy-loaded, so the bytes every visitor pays
 * up front are the index chunk + the shared vendor chunk + the CSS.
 * This gate prints their exact raw/gzip sizes and fails if any budget
 * is exceeded — bundle growth toward a slow first paint must be a
 * reviewed decision, not a silent drift. Budgets carry ~8% headroom
 * over the 2026-12-12 measured build (index 343,598 B / gzip 106,739 B;
 * vendor 305,870 B / gzip 98,088 B; initial gzip 213,716 B — gzip via
 * node:zlib default level, as this script measures); raise them only
 * with the reason
 * recorded here.
 *
 * Usage: node scripts/check-bundle-budget.mjs [distDir]
 * Exit: 0 = within budget, 1 = over budget or dist missing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const distDir = process.argv[2] ?? join(process.cwd(), 'app', 'dist');
const assetsDir = join(distDir, 'assets');

const BUDGETS = [
  { label: 'index chunk', pattern: /^index-.*\.js$/, gzipMax: 115_000 },
  { label: 'vendor chunk', pattern: /^vendor-.*\.js$/, gzipMax: 105_000 },
  { label: 'stylesheet', pattern: /^index-.*\.css$/, gzipMax: 12_000 },
];
const INITIAL_GZIP_MAX = 230_000;

let files;
try {
  files = readdirSync(assetsDir);
} catch {
  console.error(
    `Bundle budget gate: FAIL — ${assetsDir} not found. Run \`npm --prefix app run build\` first.`,
  );
  process.exit(1);
}

let failures = 0;
let initialGzip = 0;
for (const budget of BUDGETS) {
  const matches = files.filter((f) => budget.pattern.test(f));
  if (matches.length !== 1) {
    console.error(
      `Bundle budget gate: FAIL — expected exactly one ${budget.label} (${budget.pattern}), found ${matches.length}.`,
    );
    failures += 1;
    continue;
  }
  const path = join(assetsDir, matches[0]);
  const raw = statSync(path).size;
  const gzip = gzipSync(readFileSync(path)).length;
  initialGzip += gzip;
  const ok = gzip <= budget.gzipMax;
  if (!ok) failures += 1;
  console.log(
    `${budget.label}: ${matches[0]} raw=${raw} B gzip=${gzip} B budget_gzip=${budget.gzipMax} B ${ok ? 'OK' : 'OVER'}`,
  );
}
const initialOk = initialGzip <= INITIAL_GZIP_MAX;
if (!initialOk) failures += 1;
console.log(
  `initial load (index+vendor+css): gzip=${initialGzip} B budget_gzip=${INITIAL_GZIP_MAX} B ${initialOk ? 'OK' : 'OVER'}`,
);

if (failures > 0) {
  console.error('Bundle budget gate: FAIL — see OVER lines above.');
  process.exit(1);
}
console.log('Bundle budget gate: PASS');
