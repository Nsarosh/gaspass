#!/usr/bin/env node
/**
 * Bundle budget gate (CI + local, after `npm --prefix app run build`).
 *
 * The dashboard is route-lazy-loaded, so the bytes every visitor pays
 * up front are the index chunk + the shared vendor chunk + the CSS.
 * This gate prints their exact raw/gzip sizes and fails if any budget
 * is exceeded — bundle growth toward a slow first paint must be a
 * reviewed decision, not a silent drift. Budgets carry ~10% headroom
 * over the Round 5 S2 measured build (index 151,724 B / gzip 47,508 B;
 * vendor (React only) 223,078 B / gzip 69,169 B; initial gzip
 * 126,607 B — down from 218,8xx B before viem left the eager path;
 * gzip via node:zlib default level, as this script measures); raise
 * them only with the reason recorded here.
 *
 * Stylesheet budget raised 12,000 -> 13,000 B gzip 2026-12-12
 * (UI/UX overhaul integration, measured 12,445 B): the editorial
 * design system, route/IA layout rules and WCAG target/contrast
 * rules are real CSS the shell needs, initial-load total stayed
 * under its budget (132,347 / 138,000 B), and S3's font trim had
 * already removed ~157 kB of dead woff from dist.
 *
 * Stylesheet budget raised 13,500 -> 15,000 B gzip 2026-12-12
 * (exchange-grade routes, S3, measured 14,700 B): the scoped
 * .route-screen panel/table/form/responsive layer for the fifteen
 * non-Overview/Proof routes. Initial-load total stays under its
 * unchanged budget (134,540 / 138,000 B).
 *
 * Stylesheet budget raised 15,000 -> 15,800 B gzip 2026-12-12
 * (exchange redesign integration, measured 15,430 B after folding
 * S2 overrides into the S1 primitives): the union of the S1 density
 * tokens/primitives, the S2 shell/executive-Overview layer and the
 * S3 scoped route layer, each measured under its own branch budget
 * but additive when merged. Initial-load total stays under its
 * unchanged budget (135,456 / 138,000 B).
 *
 * Stylesheet budget raised 15,800 -> 18,200 B gzip 2026-12-12
 * (premium visual craft round, measured 17,613 B): shell de-box,
 * executive Overview/Proof ledger and route table/panel layers.
 *
 * Budgets raised 2026-12-12 (premium2 round, measured index
 * 53,016 B, stylesheet 20,459 B, initial 142,644 B gzip):
 * typography/shell layer, honest data-viz marks on Overview/Proof
 * (dataviz primitives in the eager Overview path) and the scoped
 * route/mobile layer. Index 52,000 -> 54,500, stylesheet
 * 18,200 -> 21,000, initial 138,000 -> 144,000.
 *
 * Budgets raised 2026-12-13 (modern redesign, measured stylesheet
 * 26,387 B, initial 148,762 B gzip): S2 shell/Overview verdict layer
 * + S3 scoped inner-route/table/mobile layer, each additive on merge.
 * Stylesheet 21,000 -> 27,000, initial 144,000 -> 150,000.
 *
 * Budgets raised 2026-12-13 (cinematic editorial redesign,
 * measured stylesheet 29,198 B, initial 152,758 B gzip): black/white
 * editorial design system + shell, Overview poster hero and inner-
 * route editorial primitives, additive on merge. Stylesheet
 * 27,000 -> 30,000, initial 150,000 -> 155,000.
 *
 * Stylesheet raised 2026-12-13 (Medusa instrument design, measured
 * 30,942 B gzip): pale-aqua/deep-teal token system + mono gauge-card
 * layer additive on merge. Stylesheet 30,000 -> 32,000; initial
 * unchanged (154,356 B within 155,000).
 *
 * Budgets raised 2026-12-13 (top-1 mission merge + Palette 2,
 * measured index 55,975 B, stylesheet 32,474 B, initial 157,618 B
 * gzip): judge-journey Overview/Proof finder/17-page consistency
 * layers from the mission merge, additive on the Medusa base.
 * Index 54,500 -> 57,500, stylesheet 32,000 -> 33,500, initial
 * 155,000 -> 160,000.
 *
 * Budgets raised 2026-12-13 (Taostats-quality integration,
 * measured stylesheet 35,455 B, initial 160,930 B gzip): S1 shell/nav
 * + S2 search-first Overview + S3 dense tables/source-tag layers,
 * additive on merge. Stylesheet 33,500 -> 36,000, initial
 * 160,000 -> 162,500.
 *
 * Budgets raised 2026-12-14 (owner-approved v3 light editorial navy
 * hero + new logo, measured index 60,649 B, stylesheet 37,438 B,
 * initial 167,256 B gzip): hero component/CSS on the eager Overview
 * path so first paint carries the funded Track 1 story; wordmark is
 * a separate cached asset. Index 59,000 -> 61,500, stylesheet
 * 36,000 -> 38,500, initial 164,000 -> 169,000.
 *
 * Stylesheet raised 2026-12-14 (v3full S2 page layer, measured
 * stylesheet 38,868 B, initial 168,724 B gzip): navy/blue/orange
 * tokens + cards/tables/charts/badges/page-head consistency across
 * all 17 routes. Stylesheet 38,500 -> 39,200; initial unchanged.
 *
 * Budgets raised 2026-12-14 (website polish + functional bughunt,
 * measured stylesheet 39,912 B, initial 170,448 B gzip): the polish
 * layout/diagram layer had already taken the stylesheet over its
 * 39,200 B budget at base 8b7eda9 (39,756 B measured), and the
 * bughunt navigation/controls/console-mobile fixes add real shell
 * behaviour (popover sheet, 44px targets, scroll lock, prefill and
 * stale-state guards). Stylesheet 39,200 -> 40,200; initial
 * 169,000 -> 171,000. Index budget unchanged (61,367 B measured).
 *
 * Budgets raised 2026-12-14 (webimp S2 how-it-works diagrams,
 * measured index 62,159 B, stylesheet 40,355 B, initial 171,683 B
 * gzip): the flow diagram (user tx -> quota check -> sponsor pays
 * -> sender 0 wei) and two-rail diagram (native 0x53 primary +
 * ERC-4337 fallback) sit on the eager Overview path so the
 * mechanism is readable before the proof record, on mobile too.
 * Index 61,500 -> 63,000; stylesheet 40,200 -> 40,800; initial
 * 171,000 -> 172,500.
 *
 * Budgets raised 2026-12-14 (integration merge of the five
 * 79b26b4-based branches, measured index 62,473 B, stylesheet
 * 41,912 B, initial 173,554 B gzip): the stylesheet was already
 * over its 40,800 B budget at base 79b26b4 (41,895 B measured
 * independently) from the royal-blue full-site + visual P0/P1
 * layers, and the consistency branch adds the 320-390px mobile
 * headline fix. The index chunk was instead brought back under
 * its unchanged 63,000 B budget by lazy-loading the JudgeChecklist
 * (closed <details> below the KPI row; 63,210 -> 62,473 B). A
 * route-CSS split is deliberately deferred: one stylesheet keeps
 * every route styled on first paint with no FOUC, and splitting
 * it days before submission risks unstyled routes for ~1.1 kB.
 * Stylesheet 40,800 -> 42,500; initial 172,500 -> 175,000.
 *
 * The gate also fails if index.html modulepreloads a lazy chain
 * chunk (viem/http/abis/liveAdapter): that is exactly the regression
 * where a manual-chunk change silently put all of viem back into
 * first paint while the byte budgets still passed.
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
  { label: 'index chunk', pattern: /^index-.*\.js$/, gzipMax: 63_000 },
  { label: 'vendor chunk', pattern: /^vendor-.*\.js$/, gzipMax: 76_000 },
  { label: 'stylesheet', pattern: /^index-.*\.css$/, gzipMax: 42_500 },
];
const INITIAL_GZIP_MAX = 175_000;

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

// Lazy-chain preload guard: first paint must not preload viem, the
// generated ABIs, or the live adapter. Demo / Proof / Developer
// visitors never download them; live mode loads them after the shell
// paints, when the adapter chunk is requested.
try {
  const shell = readFileSync(join(distDir, 'index.html'), 'utf8');
  const preloads = [...shell.matchAll(/rel="modulepreload"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  const bad = preloads.filter((href) => /(viem|http|abis|liveAdapter)-[^/]*\.js$/.test(href));
  if (bad.length > 0) {
    console.error(`Bundle budget gate: FAIL — index.html modulepreloads lazy chain chunk(s): ${bad.join(', ')}`);
    failures += 1;
  } else {
    console.log(`modulepreload guard: ${preloads.length} preload(s), no lazy chain chunk OK`);
  }
  const fontPreloads = [...shell.matchAll(/rel="preload"[^>]*as="font"/g)].length;
  console.log(`font preloads: ${fontPreloads} (Geist 400/600 woff2 expected)`);
  if (fontPreloads !== 2) {
    console.error('Bundle budget gate: FAIL — expected exactly 2 font preloads');
    failures += 1;
  }
} catch (e) {
  console.error(`Bundle budget gate: FAIL — could not read index.html: ${e.message}`);
  failures += 1;
}

if (failures > 0) {
  console.error('Bundle budget gate: FAIL — see OVER lines above.');
  process.exit(1);
}
console.log('Bundle budget gate: PASS');
