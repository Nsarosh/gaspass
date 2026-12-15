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
 *   deployments/native-sponsor.json   locked balance (PROS + wei)
 *   sdk/API_REFERENCE.md              generated export counts
 *   scripts/verify-claims.mjs         pinned headline strings
 *   judge-repro.sh                    claims pin + step count
 *   .github/workflows/ci.yml          Foundry MIN_PASSED
 *   README.md                         headline counts as published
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
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const commas = (n) => Number(n).toLocaleString('en-US');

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
  const demo = claim('demo-v13-current')?.demo;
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
  contains('foundryPassed', '.github/workflows/ci.yml',
    `MIN_PASSED = ${m.foundryPassed}`);
  contains('sdkTests', 'README.md',
    `SDK **${commas(m.sdkTests)}/${commas(m.sdkTests)}**`);
  contains('sdkTestFiles', 'README.md',
    `(${m.sdkTestFiles} files,`);
  contains('appTests', 'README.md',
    `app **${commas(m.appTests)}/${commas(m.appTests)} (${m.appSuites} suites)**`);
  contains('foundryPassed', 'README.md',
    `Foundry **${commas(m.foundryPassed)}**`);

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
  eq('nativeSponsored', fProof.summary.totalNativeSponsored,
    'evidence/native-proof-extended-f/results.json', '"totalNativeSponsored"');
  eq('nativeSponsored', recon?.fProof?.totalNativeSponsored,
    'evidence/claims.json', '"totalNativeSponsored"');
  checks++;
  const sponsoredFromParts =
    mProof.summary.historicalSponsored +
    mProof.summary.newSponsored +
    fProof.summary.newSponsored;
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
  eq('lockedWei', fProof.summary.lockedAfterWei,
    'evidence/native-proof-extended-f/results.json', '"lockedAfterWei"');
  eq('lockedPros', deployment.lockedBalancePros,
    'deployments/native-sponsor.json', '"lockedBalancePros"');
  eq('lockedPros', fProof.summary.lockedAfterPros,
    'evidence/native-proof-extended-f/results.json', '"lockedAfterPros"');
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
  process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/check-counts-manifest.mjs [--manifest <path>]');
    process.exit(0);
  }
  const manifestArg = args.indexOf('--manifest');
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
    `counts-manifest PASS (${checks} checks: SDK ${manifest.sdkTests}/${manifest.sdkTests}, ` +
      `app ${commas(manifest.appTests)}/${commas(manifest.appTests)}, ` +
      `claims ${manifest.claimsChecksPass}/${manifest.claimsChecksTotal}, ` +
      `Foundry ${commas(manifest.foundryPassed)}, exports ${manifest.exports}, ` +
      `npm ${manifest.npmPackage}@${manifest.npmVersion}, ` +
      `native ${manifest.nativeSponsored} sponsored / sender delta ${manifest.senderDeltaWei} wei / ` +
      `locked ${manifest.lockedPros} PROS, extended ${manifest.extendedAttempts} attempts/` +
      `${manifest.extendedLanded} landed (M ${manifest.extendedMAttempts}/${manifest.extendedMLanded} + ` +
      `F ${manifest.extendedFAttempts}/${manifest.extendedFLanded}), ` +
      `Verify-All ${manifest.verifyAllPass} PASS/${manifest.verifyAllFail} FAIL/${manifest.verifyAllNa} N/A, ` +
      `judge-repro ${manifest.judgeReproSteps} steps, bundle ${manifest.bundleFiles} files)`,
  );
}
