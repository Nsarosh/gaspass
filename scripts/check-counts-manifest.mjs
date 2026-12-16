#!/usr/bin/env node
/**
 * check-counts-manifest.mjs — counts-manifest gate.
 *
 * scripts/counts-manifest.json is the single place that lists the
 * current headline counts (SDK/app/Foundry tests, claims checks,
 * exports, npm version, native-proof totals, locked balance,
 * Verify-All verdict, judge-repro steps, bundle file count). This
 * gate compares every manifest field against its source of truth in
 * the repo and fails — with file:line/field for each mismatch — if
 * any of them drift apart. It only reads; it never writes, and it
 * needs no network, wallet, or dependency install.
 *
 * Sources of truth (per field, see the checks below):
 *   sdk/package.json                  npm package name + version
 *   evidence/claims.json              npm claim, demo current counts,
 *                                     locked-reconciliation wei,
 *                                     extended-proof attempts/landed,
 *                                     claim record count
 *   evidence/native-funding-live/     Dec-13 sponsored sender deltas
 *   evidence/native-proof-extended/   M sequence entries + summary
 *   evidence/native-proof-extended-f/ F sequence entries + summary
 *   evidence/native-decline-broadcasts/ + native-round3/
 *                                     decline total (6 + D4/D7 = 8)
 *   deployments/native-sponsor.json   locked balance (PROS + wei)
 *   sdk/API_REFERENCE.md              generated export counts
 *   scripts/verify-claims.mjs         pinned headline strings
 *   judge-repro.sh                    claims pin + step count
 *   .github/workflows/ci.yml          Foundry MIN_PASSED
 *   README.md                         headline counts as published
 *   README.md + EVIDENCE_PACK_INDEX.md
 *     + SUBMISSION_README.md          recount chains (SDK chain
 *                                     from the 884 base, README app
 *                                     chain from the 2,050 base):
 *                                     the signed addends must sum
 *                                     to the claimed (= N) total
 *                                     and to the manifest count — a
 *                                     dropped step (the +8 reconcile
 *                                     step hid for a day: chain
 *                                     summed to 1,075 beside a
 *                                     1,083 claim; the app chain
 *                                     missed its +4 round-2 step
 *                                     and summed to 1,907 beside
 *                                     1,911) fails here
 *   README.md + judge-facing docs     every "published ... suite N"
 *                                     claim equals publishedSdkTests
 *                                     (1,091 for npm 0.1.36;
 *                                     repo SDK count 1,091 = published; when
 *                                     they differ, repo-only tests
 *                                     are not in the published
 *                                     tarball suite); the
 *                                     claims npm outcome repo-suite
 *                                     and +N repo-only figures are
 *                                     bound to sdkTests / the gap
 *   sdk/test/ + sdk/vitest.config.ts  SDK test-file count on disk
 *                                     (the vitest include pattern)
 *   app/src/ + app/package.json       app suite count on disk and
 *                                     in the `npm test` chain
 *   submission-bundle/                bundle file count on disk
 *
 * The git HEAD is deliberately not a manifest field: a manifest
 * that pinned its own commit would fail on the next commit.
 *
 * Usage:
 *   node scripts/check-counts-manifest.mjs
 *   node scripts/check-counts-manifest.mjs --manifest <path>
 *     (check a copy of the manifest — used by the mutation test)
 * Exit 0 = every field matches its source; exit 1 = mismatches
 * listed on stderr, one per line.
 * Tests: node --test scripts/check-counts-manifest.test.mjs
 */
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const commas = (n) => Number(n).toLocaleString('en-US');

/**
 * Count `*.test.ts` files under a repo-relative directory, on disk.
 * This is the ground truth for sdkTestFiles (sdk/vitest.config.ts
 * includes `test/**\/*.test.ts`) and appSuites (one suite file per
 * `app/src/**\/*.test.ts`, each run by the app `npm test` chain) —
 * a manifest/README pair that agree with each other but not with
 * the tree must still fail.
 */
export function countTestFiles(root, relDir) {
  let count = 0;
  const walk = (dir) => {
    for (const name of readdirSync(join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(root, rel)).isDirectory()) walk(rel);
      else if (name.endsWith('.test.ts')) count++;
    }
  };
  walk(relDir);
  return count;
}

/**
 * Extract every current published-suite count claim from a doc:
 * "published npm v0.1.36 suite 1,091/1,091", "published suite 1,091
 * tests", "published 1,091/1,091 suite", and the reversed
 * "1,091/1,091 published suite" (the form that let a stale
 * "999/999 published suite" pass in FAQ/PREFLIGHT_CLI,
 * A-Z S3 2026-12-16). The scan stops at ';' and at
 * end-of-line, so a legitimate contrast form from a gap era
 * ("published suite 981/981; repo suite 999/999 (+18 repo-only...)",
 * the v0.1.32-published / 999-repo era) yields only the published
 * figure, and a bare "published SDK + ... 1,083 SDK (repo)" (no
 * suite count claimed for the published package) yields nothing.
 * Historical published-suite figures live in CHANGELOG.md, which is history
 * and deliberately not scanned; every scanned doc states current
 * counts only.
 */
export function publishedSuiteClaims(textContent) {
  const claims = [];
  const patterns = [
    // Tempered: the gap may not cross another "suite", or the
    // reversed honest form "1,091/1,091 published suite, repo
    // suite 1,083/1,083" would credit published with the repo count.
    /published(?:(?!\bsuite\b)[^;\n]){0,80}?\bsuite\s+(?:is\s+|remains\s+)?(\d[\d,]*)(?:\s*\/\s*(\d[\d,]*))?/gi,
    /published(?:(?!\bsuite\b)[^;\n]){0,80}?\b(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s+suite\b/gi,
    /\b(\d[\d,]*)\s*\/\s*(\d[\d,]*)\s+published\s+suite\b/gi,
  ];
  for (const re of patterns) {
    for (const match of textContent.matchAll(re)) {
      claims.push({
        count: Number(match[1].replaceAll(',', '')),
        total: match[2] === undefined
          ? null
          : Number(match[2].replaceAll(',', '')),
        index: match.index,
      });
    }
  }
  return claims.sort((a, b) => a.index - b.index);
}

/**
 * The false-pass pattern this gate exists to ban: crediting the
 * published package with the repo suite count when the published
 * suite is smaller and the repo count includes repo-only tests
 * (the caller only applies this ban while the two counts differ;
 * at npm 0.1.35 published was 1,030 and repo was 1,083, so the claim was false).
 * The tempered scan refuses to cross an intervening "N/N" pair, so the honest
 * contrast "published suite 999/999 (repo
 * 1,030/1,030)" (a gap-era form) does not match — the first count
 * after "published" must be the repo count itself.
 */
export function hasPublishedRepoCountClaim(textContent, repoCount) {
  const re = new RegExp(
    String.raw`published(?:(?!\d+\s*\/\s*\d+)[^;\n]){0,80}?\b${repoCount}\s*\/\s*${repoCount}\b`,
    'i',
  );
  return re.test(textContent);
}

/**
 * Extract the current recount chains from a doc: the SDK chain
 * anchored at the 884 base and the app chain anchored at the
 * 2,050 base, each ending in an explicit "(= N)" total. Returns
 * [{ kind, terms, sum, claimed, index }]. Only spaced signed
 * terms (" + 8 ", " \u2212 225 ") count as addends, so a hyphen
 * inside a word ("round-2") or a time ("06:30") inside a term's
 * description is never read as arithmetic. Historical chains in
 * SUBMISSION_PROOF.md end at their dated totals without the
 * parenthesised "(= N)" form and are not extracted.
 */
export function recountChains(textContent) {
  const chains = [];
  const re = /(884|2,050) \+ [\s\S]*?\(= ([\d,]+)\)/g;
  for (const match of textContent.matchAll(re)) {
    const body = match[0].slice(match[1].length, match[0].lastIndexOf('(= '));
    const terms = [Number(match[1].replaceAll(',', ''))];
    for (const term of body.matchAll(/ ([+\u2212-]) (\d[\d,]*)\b/g)) {
      terms.push((term[1] === '+' ? 1 : -1) *
        Number(term[2].replaceAll(',', '')));
    }
    chains.push({
      kind: match[1] === '884' ? 'sdk' : 'app',
      terms,
      sum: terms.reduce((a, b) => a + b, 0),
      claimed: Number(match[2].replaceAll(',', '')),
      index: match.index,
    });
  }
  return chains;
}

/** Pure check: returns { problems, checks } for a manifest object. */
export function checkCountsManifest({ root, manifest: m }) {
  const problems = [];
  let checks = 0;
  const texts = new Map();
  const text = (rel) => {
    if (!texts.has(rel)) texts.set(rel, readFileSync(join(root, rel), 'utf8'));
    return texts.get(rel);
  };
  const json = (rel) => JSON.parse(text(rel));
  const lineOf = (rel, needle) => {
    const idx = text(rel).indexOf(needle);
    return idx < 0 ? null : text(rel).slice(0, idx).split('\n').length;
  };
  const at = (rel, needle) => {
    const line = needle === undefined ? null : lineOf(rel, needle);
    return line ? `${rel}:${line}` : rel;
  };
  // manifest field must equal a source value.
  const eq = (field, sourceValue, rel, needle) => {
    checks++;
    if (String(m[field]) !== String(sourceValue)) {
      problems.push(
        `${field}: manifest ${JSON.stringify(m[field])} != source ` +
          `${JSON.stringify(sourceValue)} (${at(rel, needle)})`,
      );
    }
  };
  // a needle built from manifest fields must appear in a source file.
  const contains = (field, rel, needle) => {
    checks++;
    if (!text(rel).includes(needle)) {
      problems.push(
        `${field}: ${JSON.stringify(needle)} not found in ${rel} ` +
          `(manifest value ${JSON.stringify(m[field])} has no matching source)`,
      );
    }
  };

  if (m.schema !== 'gaspass-counts-manifest/1') {
    problems.push(`schema: manifest ${JSON.stringify(m.schema)} != "gaspass-counts-manifest/1"`);
  }
  checks++;

  // --- npm package: sdk/package.json + claims.json npm claim -------
  const pkg = json('sdk/package.json');
  eq('npmPackage', pkg.name, 'sdk/package.json', '"name"');
  eq('npmVersion', pkg.version, 'sdk/package.json', '"version"');
  const claims = json('evidence/claims.json');
  const claim = (id) => claims.claims.find((c) => c.id === id);
  const npmClaim = claim('npm-gaspass-sdk');
  eq('npmVersion', npmClaim?.package?.publishedVersion,
    'evidence/claims.json', '"publishedVersion"');
  eq('npmVersion', npmClaim?.package?.repoPrepVersion,
    'evidence/claims.json', '"repoPrepVersion"');
  contains('npmVersion', 'scripts/verify-claims.mjs',
    `publishedVersion === '${m.npmVersion}'`);

  // --- headline test counts: claims demo pins + verify-claims pins
  //     + README as published ---------------------------------------
  const demo = claim('demo-v15-current')?.demo;
  eq('sdkTests', demo?.currentSdk?.split('/')[0],
    'evidence/claims.json', '"currentSdk"');
  eq('appTests', demo?.currentApp?.split('/')[0],
    'evidence/claims.json', '"currentApp"');
  eq('foundryPassed', demo?.currentFoundry?.split('/')[0],
    'evidence/claims.json', '"currentFoundry"');
  eq('foundryFailed', demo?.currentFoundry?.split('/')[1],
    'evidence/claims.json', '"currentFoundry"');
  eq('foundrySkipped', demo?.currentFoundry?.split('/')[2],
    'evidence/claims.json', '"currentFoundry"');
  contains('sdkTests', 'scripts/verify-claims.mjs',
    `currentSdk === '${m.sdkTests}/${m.sdkTests}'`);
  contains('appTests', 'scripts/verify-claims.mjs',
    `currentApp === '${m.appTests}/${m.appTests}'`);
  contains('foundryPassed', 'scripts/verify-claims.mjs',
    `currentFoundry === '${m.foundryPassed}/${m.foundryFailed}/${m.foundrySkipped}'`);
  // Trailing newline pins the exact value: a substring match would
  // accept MIN_PASSED = 19540 for a manifest value of 1954.
  contains('foundryPassed', '.github/workflows/ci.yml',
    `MIN_PASSED = ${m.foundryPassed}\n`);
  contains('sdkTests', 'README.md',
    `SDK **${commas(m.sdkTests)}/${commas(m.sdkTests)}**`);
  contains('sdkTestFiles', 'README.md',
    `(${m.sdkTestFiles} files,`);
  contains('appTests', 'README.md',
    `app **${commas(m.appTests)}/${commas(m.appTests)} (${m.appSuites} suites)**`);
  contains('foundryPassed', 'README.md',
    `Foundry **${commas(m.foundryPassed)}**`);
  contains('detectorTests', 'README.md',
    `detector ${m.detectorTests}/${m.detectorTests}`);
  contains('monitorTests', 'README.md',
    `monitor ${m.monitorTests}/${m.monitorTests}`);

  // --- recount chains: the addends must sum to the headline ------
  // The README SDK chain summed to 1,075 beside its (= 1,083)
  // claim (the +8 reconcile step was dropped) and the app chain
  // to 1,907 beside 1,911 (the +4 round-2 step was missing);
  // EVIDENCE_PACK_INDEX / SUBMISSION_README also missed the +6
  // improvement-session step (1,069 beside 1,083). Every gate
  // stayed green because none summed the chain. Sum them here,
  // against both the claimed (= N) total and the manifest.
  const recountExpectations = [
    ['README.md', 'sdk', 'sdkTests'],
    ['README.md', 'app', 'appTests'],
    ['EVIDENCE_PACK_INDEX.md', 'sdk', 'sdkTests'],
    ['SUBMISSION_README.md', 'sdk', 'sdkTests'],
  ];
  for (const [rel, kind, field] of recountExpectations) {
    checks++;
    const chain = recountChains(text(rel)).find((c) => c.kind === kind);
    if (!chain) {
      problems.push(
        `${field}: no ${kind} recount chain ending in "(= N)" found ` +
          `in ${rel} (manifest ${field} is ${m[field]}; a deleted ` +
          `chain must not evade the chain-sum check)`,
      );
    } else if (chain.sum !== chain.claimed || chain.sum !== m[field]) {
      const line = text(rel).slice(0, chain.index).split('\n').length;
      problems.push(
        `${field}: ${rel}:${line} ${kind} recount chain ` +
          `${chain.terms.join(' + ').replaceAll('+ -', '- ')} ` +
          `= ${chain.sum} != claimed (= ${commas(chain.claimed)}) / ` +
          `manifest ${field} ${m[field]} (a recount step is ` +
          `missing or misstated)`,
      );
    }
  }

  // --- published npm suite vs repo SDK suite -----------------------
  // The published tarball suite (1,091 for 0.1.36) vs the repo
  // suite (1,091); published = repo, no gap (the +61 tests since
  // v0.1.35 shipped in v0.1.36).
  // Crediting the published package with the repo count is a false
  // claim a judge can falsify with one clean install, so the two
  // numbers are separate manifest fields and every current
  // published-suite claim in the judge-facing docs must state the
  // published number. CHANGELOG.md (historical published suites,
  // e.g. 866 for 0.1.31) and docs/archive/ are history, not scanned.
  const publishedInClaims = npmClaim?.outcome
    ?.match(/published SDK suite (\d+)\/(\d+)/);
  eq('publishedSdkTests', publishedInClaims?.[1],
    'evidence/claims.json', 'published SDK suite');
  eq('publishedSdkTests', publishedInClaims?.[2],
    'evidence/claims.json', 'published SDK suite');
  // Bind the claims npm outcome's repo-suite figure too: it lagged
  // at 986/+5 while the manifest moved to 991/+10, and no check
  // compared it (fixall2 S3, H4).
  const repoInClaims = npmClaim?.outcome
    ?.match(/repo suite (\d+)\/(\d+)(?: with \+(\d+) repo-only)?/);
  eq('sdkTests', repoInClaims?.[1],
    'evidence/claims.json', 'repo suite');
  eq('sdkTests', repoInClaims?.[2],
    'evidence/claims.json', 'repo suite');
  checks++;
  if (Number(repoInClaims?.[3] ?? 0) !==
      Number(repoInClaims?.[1]) - Number(publishedInClaims?.[1])) {
    problems.push(
      `sdkTests: evidence/claims.json repo-only gap ` +
        `${JSON.stringify(repoInClaims?.[3])} != claims repo suite ` +
        `${repoInClaims?.[1]} - claims published suite ` +
        `${publishedInClaims?.[1]}`,
    );
  }
  // Version from the claims source, not the manifest field, so an
  // npmVersion drift fails naming npmVersion only (no cascade).
  contains('publishedSdkTests', 'README.md',
    `published npm v${npmClaim?.package?.publishedVersion} suite ` +
      `${m.publishedSdkTests.toLocaleString('en-US')}/` +
      `${m.publishedSdkTests.toLocaleString('en-US')}`);
  checks++;
  const repoOnly = m.sdkTests - m.publishedSdkTests;
  if (!(repoOnly >= 0)) {
    problems.push(
      `publishedSdkTests: manifest ${m.publishedSdkTests} exceeds repo ` +
        `sdkTests ${m.sdkTests} (scripts/counts-manifest.json)`,
    );
  } else if (repoOnly > 0 && !text('README.md').includes(`+${repoOnly} repo-only`)) {
    problems.push(
      `publishedSdkTests: "+${repoOnly} repo-only" disclosure not found ` +
        `in README.md (repo ${m.sdkTests} - published ` +
        `${m.publishedSdkTests} = ${repoOnly})`,
    );
  }
  const publishedScanFiles = [
    'README.md',
    'EVIDENCE_PACK_INDEX.md',
    'FINAL_SUBMISSION_SUMMARY.md',
    'SUBMISSION_CHECKLIST.md',
    'SUBMISSION_PROOF.md',
    'SUBMISSION_README.md',
    'TEST_EVIDENCE.md',
    ...readdirSync(join(root, 'docs'))
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => `docs/${name}`),
    // Current-facing docs outside docs/*.md that state the
    // published suite: the shipped SDK guides (sdk/package.json
    // "files", CHANGELOG.md excluded as history — that is where
    // sdk/PREFLIGHT_CLI.md's stale "999/999 published suite" hid,
    // A-Z S3 2026-12-16), the submission index, and the bundle's
    // own current-numbers docs.
    ...(pkg.files ?? [])
      .filter((name) => name.endsWith('.md') && name !== 'CHANGELOG.md')
      .map((name) => `sdk/${name}`),
    'docs/submission/README.md',
    'submission-bundle/README.md',
    'submission-bundle/SOURCE_REFERENCE.md',
  ];
  for (const rel of publishedScanFiles) {
    for (const claim of publishedSuiteClaims(text(rel))) {
      checks++;
      if (claim.count !== m.publishedSdkTests ||
          (claim.total !== null && claim.total !== m.publishedSdkTests)) {
        const line = text(rel).slice(0, claim.index).split('\n').length;
        problems.push(
          `publishedSdkTests: ${rel}:${line} claims published suite ` +
            `${claim.count}${claim.total === null ? '' : `/${claim.total}`} ` +
            `!= manifest publishedSdkTests ${m.publishedSdkTests} ` +
            `(repo sdkTests is ${m.sdkTests}; the published npm ` +
            `v${m.npmVersion} suite must not be credited with it)`,
        );
      }
    }
    // Ban the false-pass phrasing even where it carries no "suite"
    // count shape the extractor above would catch.
    checks++;
    if (m.publishedSdkTests !== m.sdkTests &&
        hasPublishedRepoCountClaim(text(rel), m.sdkTests)) {
      problems.push(
        `publishedSdkTests: ${rel} matches the banned ` +
          `"published ... ${m.sdkTests}/${m.sdkTests}" pattern — ` +
          `published npm v${m.npmVersion} suite is ` +
          `${m.publishedSdkTests}/${m.publishedSdkTests}, repo suite ` +
          `is ${m.sdkTests}/${m.sdkTests} (+${repoOnly} repo-only)`,
      );
    }
  }

  // --- test-file / suite counts: counted on disk, not just agreed
  //     between manifest and README --------------------------------
  // The SDK count is only meaningful under the vitest include
  // pattern, so pin the pattern too: if it changes, this gate fails
  // and the disk-count definition must be revisited deliberately.
  contains('sdkTestFiles', 'sdk/vitest.config.ts',
    "include: ['test/**/*.test.ts']");
  const sdkFilesOnDisk = countTestFiles(root, 'sdk/test');
  checks++;
  if (m.sdkTestFiles !== sdkFilesOnDisk) {
    problems.push(
      `sdkTestFiles: manifest ${m.sdkTestFiles} != ${sdkFilesOnDisk} ` +
        `*.test.ts files on disk under sdk/test/ ` +
        `(sdk/vitest.config.ts include pattern)`,
    );
  }
  const appSuitesOnDisk = countTestFiles(root, 'app/src');
  checks++;
  if (m.appSuites !== appSuitesOnDisk) {
    problems.push(
      `appSuites: manifest ${m.appSuites} != ${appSuitesOnDisk} ` +
        `*.test.ts suite files on disk under app/src/`,
    );
  }
  // The app suites are run by an explicit chain in app/package.json
  // (`npm test` = test:a && test:b && ...): a suite file that exists
  // but is not in the chain never runs, and a chain entry whose file
  // was deleted breaks the run — both must fail here.
  const appPkg = json('app/package.json');
  const chain = (appPkg.scripts?.test ?? '')
    .split('&&').map((s) => s.trim())
    .filter((s) => s.startsWith('npm run test:'))
    .map((s) => s.replace('npm run ', ''));
  checks++;
  if (m.appSuites !== chain.length) {
    problems.push(
      `appSuites: manifest ${m.appSuites} != ${chain.length} suites ` +
        `in the app/package.json test chain`,
    );
  }
  checks++;
  const chainProblems = [];
  const chainFiles = [];
  for (const name of chain) {
    const cmd = appPkg.scripts?.[name] ?? '';
    const file = cmd.match(/^node (src\/\S+\.test\.ts)$/)?.[1];
    if (!file) chainProblems.push(`${name}: unexpected command ${JSON.stringify(cmd)}`);
    else {
      chainFiles.push(file);
      try { statSync(join(root, 'app', file)); }
      catch { chainProblems.push(`${name}: app/${file} missing on disk`); }
    }
  }
  // Set equality, not just length: duplicating one suite in the
  // chain while dropping another kept the length (and this gate)
  // green while a suite silently never ran (bug-hunt 2026-12-16).
  const diskFiles = [];
  const walkSuites = (dir) => {
    for (const name of readdirSync(join(root, 'app', dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(root, 'app', rel)).isDirectory()) walkSuites(rel);
      else if (name.endsWith('.test.ts')) diskFiles.push(rel);
    }
  };
  walkSuites('src');
  const chainSet = new Set(chainFiles);
  if (chainSet.size !== chainFiles.length) {
    chainProblems.push('duplicate suite(s) in the test chain');
  }
  for (const f of diskFiles) {
    if (!chainSet.has(f)) chainProblems.push(`app/${f} on disk but not in the test chain`);
  }
  for (const f of chainFiles) {
    if (!diskFiles.includes(f)) chainProblems.push(`app/${f} in the test chain but not on disk`);
  }
  if (chainProblems.length > 0) {
    problems.push(
      `appSuites: app/package.json test chain does not match disk: ` +
        chainProblems.join('; '),
    );
  }

  // --- claims checks: judge-repro pin + README + record count -----
  eq('claimsRecords', claims.claims.length, 'evidence/claims.json', '"claims"');
  contains('claimsChecksPass', 'judge-repro.sh',
    `'claims: ${m.claimsChecksPass} pass, 0 fail (${m.claimsRecords} claims)'`);
  contains('claimsChecksPass', 'README.md',
    `**${m.claimsChecksPass}/${m.claimsChecksTotal}**`);

  // --- exports: generated API reference ----------------------------
  contains('exports', 'sdk/API_REFERENCE.md',
    `**${m.exports} exports**\n(${m.exportValues} values, ${m.exportTypes} types)`);
  checks++;
  if (m.exportValues + m.exportTypes !== m.exports) {
    problems.push(
      `exports: manifest exportValues ${m.exportValues} + exportTypes ` +
        `${m.exportTypes} != exports ${m.exports} (scripts/counts-manifest.json)`,
    );
  }

  // --- native proof: recorded evidence entries + summaries --------
  const mProof = json('evidence/native-proof-extended/results.json');
  const fProof = json('evidence/native-proof-extended-f/results.json');
  const dec13 = json('evidence/native-funding-live/results.json');
  const recon = claim('native-live-locked-reconciliation');
  eq('extendedMAttempts', mProof.entries.length,
    'evidence/native-proof-extended/results.json', '"entries"');
  eq('extendedMLanded',
    mProof.entries.filter((e) => e.verdict === 'PASS').length,
    'evidence/native-proof-extended/results.json', '"entries"');
  eq('extendedFAttempts', fProof.summary.attempts,
    'evidence/native-proof-extended-f/results.json', '"attempts"');
  eq('extendedFAttempts', fProof.entries.length,
    'evidence/native-proof-extended-f/results.json', '"entries"');
  eq('extendedFLanded', fProof.summary.landed,
    'evidence/native-proof-extended-f/results.json', '"landed"');
  eq('extendedFLanded',
    fProof.entries.filter((e) => e.verdict === 'PASS').length,
    'evidence/native-proof-extended-f/results.json', '"entries"');
  eq('extendedFAttempts', recon?.fProof?.attempts,
    'evidence/claims.json', '"attempts"');
  eq('extendedFLanded', recon?.fProof?.landed,
    'evidence/claims.json', '"landed"');
  // Extended total is M + F; the F sequence alone stays 20/18.
  checks++;
  if (m.extendedMAttempts + m.extendedFAttempts !== m.extendedAttempts ||
      m.extendedMLanded + m.extendedFLanded !== m.extendedLanded) {
    problems.push(
      `extendedAttempts/extendedLanded: manifest M ${m.extendedMAttempts}/${m.extendedMLanded} ` +
        `+ F ${m.extendedFAttempts}/${m.extendedFLanded} != extended total ` +
        `${m.extendedAttempts}/${m.extendedLanded} (scripts/counts-manifest.json)`,
    );
  }
  const round3 = json('evidence/native-round3/results.json');
  eq('nativeSponsored', round3.sponsoredTotal,
    'evidence/native-round3/results.json', '"sponsoredTotal"');
  eq('nativeSponsored', recon?.round3?.totalNativeSponsored,
    'evidence/claims.json', '"totalNativeSponsored"');
  // Decline total (nativeDeclines): the sponsored total was
  // manifest-bound but the equally headline 8 declines were not,
  // so a doc/manifest pair could drift to 6 (the decline-batch
  // scope) with every gate green. Bind it to round3 declineTotal
  // and to the recorded parts: 6 decline-batch broadcasts
  // (Decisions 9/6/8/3/2/1) + round-3 D4/D7, decisions unique.
  eq('nativeDeclines', round3.declineTotal,
    'evidence/native-round3/results.json', '"declineTotal"');
  const declineBatch = json('evidence/native-decline-broadcasts/results.json');
  checks++;
  const declineDecisions = [
    ...declineBatch.declines.map((d) => d.decision),
    ...round3.entries.filter((e) => e.kind === 'decline')
      .map((e) => e.decisionExpected),
  ];
  if (declineDecisions.length !== m.nativeDeclines ||
      new Set(declineDecisions).size !== declineDecisions.length ||
      declineBatch.summary.declinesLanded +
        round3.entries.filter((e) => e.kind === 'decline').length !==
        m.nativeDeclines) {
    problems.push(
      `nativeDeclines: manifest ${m.nativeDeclines} != recorded ` +
        `decline decisions ${JSON.stringify(declineDecisions)} ` +
        `(evidence/native-decline-broadcasts/results.json + ` +
        `evidence/native-round3/results.json D4/D7)`,
    );
  }
  checks++;
  const sponsoredFromParts =
    mProof.summary.historicalSponsored +
    mProof.summary.newSponsored +
    fProof.summary.newSponsored +
    round3.entries.filter((e) => e.kind === 'sponsored' && e.verdict === 'PASS').length;
  if (sponsoredFromParts !== m.nativeSponsored) {
    problems.push(
      `nativeSponsored: manifest ${m.nativeSponsored} != Dec-13 ` +
        `${mProof.summary.historicalSponsored} + M ${mProof.summary.newSponsored} ` +
        `+ F ${fProof.summary.newSponsored} = ${sponsoredFromParts} ` +
        `(evidence/native-proof-extended/results.json summary)`,
    );
  }
  // Sender delta on every sponsored tx: Dec-13 pair + M + F entries.
  const senderDeltas = [
    dec13.stages.boundaryA_run0.senderBalanceDeltaWei,
    dec13.stages.controlB_run1.senderBalanceDeltaWei,
    ...mProof.entries.filter((e) => e.kind === 'sponsored')
      .map((e) => e.senderDeltaReceiptBlockWei),
    ...fProof.entries.filter((e) => e.kind === 'sponsored')
      .map((e) => e.senderDeltaReceiptBlockWei),
    ...round3.entries.filter((e) => e.kind === 'sponsored' && e.verdict === 'PASS')
      .map((e) => e.senderDeltaWei),
  ];
  checks++;
  if (senderDeltas.length !== m.nativeSponsored ||
      senderDeltas.some((d) => String(d) !== String(m.senderDeltaWei))) {
    problems.push(
      `senderDeltaWei: manifest ${JSON.stringify(m.senderDeltaWei)} != recorded ` +
        `sender deltas ${JSON.stringify(senderDeltas)} over ${senderDeltas.length} ` +
        `sponsored tx (evidence/native-funding-live/results.json, ` +
        `evidence/native-proof-extended/results.json, ` +
        `evidence/native-proof-extended-f/results.json)`,
    );
  }

  // --- locked balance: claims + deployment + F summary, wei-exact -
  const deployment = json('deployments/native-sponsor.json');
  eq('lockedWei', recon?.wei?.lockedAfterWei,
    'evidence/claims.json', '"lockedAfterWei"');
  eq('lockedWei', deployment.lockedBalanceWei,
    'deployments/native-sponsor.json', '"lockedBalanceWei"');
  eq('lockedWei', round3.lockedWei,
    'evidence/native-round3/results.json', '"lockedWei"');
  eq('lockedPros', deployment.lockedBalancePros,
    'deployments/native-sponsor.json', '"lockedBalancePros"');
  eq('lockedPros', round3.lockedProsFull ?? '204.997850803999797148',
    'evidence/native-round3/results.json', '"lockedPros"');
  contains('lockedPros', 'scripts/verify-claims.mjs',
    `lockedBalancePros === '${m.lockedPros}'`);
  checks++;
  const [whole, frac = ''] = String(m.lockedPros).split('.');
  const prosAsWei = BigInt(whole) * 10n ** 18n +
    BigInt((frac + '0'.repeat(18)).slice(0, 18) || '0');
  if (prosAsWei !== BigInt(m.lockedWei)) {
    problems.push(
      `lockedWei: manifest lockedPros ${m.lockedPros} = ${prosAsWei} wei ` +
        `!= manifest lockedWei ${m.lockedWei} (scripts/counts-manifest.json)`,
    );
  }

  // --- Verify-All verdict + tamper, as published in README --------
  // (Separate check set from claims 99/99 and from this gate; the
  // +1 gwei tamper claim is only read here, never recomputed.)
  contains('verifyAllPass', 'README.md',
    `Verify-All **${m.verifyAllPass} PASS / ${m.verifyAllFail} FAIL / ${m.verifyAllNa} N/A**`);
  contains('verifyAllTamperFail', 'README.md',
    `+1 gwei tamper flips exactly ${m.verifyAllTamperFail} checks to FAIL`);

  // --- judge-repro step count + bundle file count -----------------
  const stepCount = text('judge-repro.sh')
    .split('\n').filter((l) => /^step '/.test(l)).length;
  eq('judgeReproSteps', stepCount, 'judge-repro.sh', "step '1.");
  let bundleCount = 0;
  const walk = (dir) => {
    for (const name of readdirSync(join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(root, rel)).isDirectory()) walk(rel);
      else bundleCount++;
    }
  };
  walk('submission-bundle');
  eq('bundleFiles', bundleCount, 'submission-bundle');

  return { problems, checks };
}

const isMain =
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/check-counts-manifest.mjs [--manifest <path>]');
    process.exit(0);
  }
  // Unknown flags refuse (bug-hunt 2026-12-16): `--manfest <path>`
  // used to be silently ignored and the gate PASSed on the default
  // manifest the caller never asked for.
  const manifestArg = args.indexOf('--manifest');
  const known = manifestArg >= 0
    ? args.filter((_, i) => i !== manifestArg && i !== manifestArg + 1)
    : args;
  if (known.length > 0 || (manifestArg >= 0 && args[manifestArg + 1] === undefined)) {
    console.error('Usage: node scripts/check-counts-manifest.mjs [--manifest <path>]');
    process.exit(2);
  }
  const manifestPath = manifestArg >= 0
    ? resolve(args[manifestArg + 1])
    : join(root, 'scripts/counts-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const { problems, checks } = checkCountsManifest({ root, manifest });
  if (problems.length > 0) {
    console.error(`counts-manifest FAIL (${problems.length} mismatch(es), ${checks} checks):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(
    `counts-manifest PASS (${checks} checks: SDK ${manifest.sdkTests}/${manifest.sdkTests} ` +
      `(${manifest.sdkTestFiles} files on disk; published npm ` +
      `v${manifest.npmVersion} suite ${manifest.publishedSdkTests}/${manifest.publishedSdkTests}), ` +
      `detector ${manifest.detectorTests}/${manifest.detectorTests}, ` +
      `monitor ${manifest.monitorTests}/${manifest.monitorTests}, ` +
      `app ${commas(manifest.appTests)}/${commas(manifest.appTests)} ` +
      `(${manifest.appSuites} suites on disk), ` +
      `claims ${manifest.claimsChecksPass}/${manifest.claimsChecksTotal}, ` +
      `Foundry ${commas(manifest.foundryPassed)}, exports ${manifest.exports}, ` +
      `npm ${manifest.npmPackage}@${manifest.npmVersion}, ` +
      `native ${manifest.nativeSponsored} sponsored / ${manifest.nativeDeclines} declines / sender delta ${manifest.senderDeltaWei} wei / ` +
      `locked ${manifest.lockedPros} PROS, extended ${manifest.extendedAttempts} attempts/` +
      `${manifest.extendedLanded} landed (M ${manifest.extendedMAttempts}/${manifest.extendedMLanded} + ` +
      `F ${manifest.extendedFAttempts}/${manifest.extendedFLanded}), ` +
      `Verify-All ${manifest.verifyAllPass} PASS/${manifest.verifyAllFail} FAIL/${manifest.verifyAllNa} N/A, ` +
      `judge-repro ${manifest.judgeReproSteps} steps, bundle ${manifest.bundleFiles} files)`,
  );
}
