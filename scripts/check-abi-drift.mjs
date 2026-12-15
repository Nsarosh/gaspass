#!/usr/bin/env node
/**
 * check-abi-drift.mjs — ABI drift gate (CI + local).
 *
 * The SDK and dashboard ABIs are generated from Foundry artifacts and
 * committed (`sdk/src/*.generated.ts`, `app/src/abis.generated.ts`).
 * Nothing previously stopped a contract change from landing without
 * regenerating them: the generated files would silently describe the
 * old contract while CI stayed green. This gate closes that hole.
 *
 * It re-derives every committed ABI export from the compiled artifacts
 * in `out/` using exactly the transforms the generators apply
 * (full ABI / errors-only / merged paymaster+lib events), parses the
 * committed generated files, and fails (exit 1) on any difference,
 * naming the export and the first differing fragment. It never writes
 * files: fixing drift is the generators' job
 * (`npm --prefix sdk run generate:abis` etc., see the remedy printed
 * on failure).
 *
 * Prerequisite: `forge build` in the repo root (fresh `out/`).
 * Usage: node scripts/check-abi-drift.mjs
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'out');

function loadArtifact(relPath) {
  const p = join(outDir, relPath);
  if (!existsSync(p)) {
    console.error(
      `ABI drift gate: missing artifact ${relPath} — run \`forge build\` ` +
        'in the repo root first (with submodules initialized).',
    );
    process.exit(2);
  }
  const json = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(json.abi)) throw new Error(`No abi array in ${p}`);
  return json.abi;
}

const errorsOnly = (abi) => abi.filter((e) => e.type === 'error');
const eventsOnly = (abi) => abi.filter((e) => e.type === 'event');
const eventSignature = (f) =>
  `${f.name}(${(f.inputs || []).map((i) => i.type).join(',')})`;

/** Same merge rule as sdk/scripts/generate-abis.mjs: paymaster events
 *  first, then lib-only event signatures in lib order. */
function mergeEvents(paymasterAbi, libAbi) {
  const merged = eventsOnly(paymasterAbi);
  const seen = new Set(merged.map(eventSignature));
  for (const fragment of eventsOnly(libAbi)) {
    const sig = eventSignature(fragment);
    if (!seen.has(sig)) {
      seen.add(sig);
      merged.push(fragment);
    }
  }
  return merged;
}

const registry = loadArtifact('GasPassRegistry.sol/GasPassRegistry.json');
const paymaster = loadArtifact('GasPassPaymaster.sol/GasPassPaymaster.json');
const paymasterLib = loadArtifact(
  'GasPassPaymasterLib.sol/GasPassPaymasterLib.json',
);
const stream = loadArtifact('GasStreamController.sol/GasStreamController.json');
const nft = loadArtifact('GasPassNFT.sol/GasPassNFT.json');
const defender = loadArtifact(
  'SelfDefendingController.sol/SelfDefendingController.json',
);
const trust = loadArtifact('TrustRegistry.sol/TrustRegistry.json');
const reservation = loadArtifact(
  'SponsorshipReservation.sol/SponsorshipReservation.json',
);
const entryPoint = loadArtifact('IEntryPointV07.sol/IEntryPointV07.json');

/** Committed file -> { exportName: expected ABI derived from out/ }. */
const EXPECTED = {
  'app/src/abis.generated.ts': {
    gasPassRegistryAbi: registry,
    gasPassPaymasterAbi: paymaster,
    gasStreamControllerAbi: stream,
    gasPassNftAbi: nft,
    selfDefendingControllerAbi: defender,
    trustRegistryAbi: trust,
    sponsorshipReservationAbi: reservation,
    entryPointV07Abi: entryPoint,
  },
  'sdk/src/abis.generated.ts': {
    gasPassRegistryAbi: registry,
    gasPassPaymasterErrorsAbi: errorsOnly(paymaster),
    gasPassRegistryErrorsAbi: errorsOnly(registry),
    gasPassPaymasterEventsAbi: mergeEvents(paymaster, paymasterLib),
  },
  'sdk/src/inspection-abis.generated.ts': {
    gasPassPaymasterAbi: paymaster,
    gasStreamControllerAbi: stream,
    gasPassNftAbi: nft,
    selfDefendingControllerAbi: defender,
    entryPointV07Abi: entryPoint,
  },
  'sdk/src/reservation-abi.generated.ts': {
    gasPassReservationAbi: reservation,
    gasPassReservationErrorsAbi: errorsOnly(reservation),
  },
};

/**
 * Parse `export const NAME = [ ... ] as const;` blocks out of a
 * generated file. The generators emit JSON.stringify(abi, null, 2),
 * so each block is valid JSON once isolated. Bracket matching is
 * string-aware so brackets inside string literals cannot truncate it.
 */
function parseGeneratedExports(relPath) {
  const text = readFileSync(join(root, relPath), 'utf8');
  const exports = new Map();
  const re = /export const (\w+) = \[/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + m[0].length - 1; // index of '['
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '[' || ch === '{') depth++;
      else if (ch === ']' || ch === '}') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) throw new Error(`Unbalanced brackets for ${m[1]} in ${relPath}`);
    exports.set(m[1], JSON.parse(text.slice(start, end + 1)));
  }
  return exports;
}

/** Canonical JSON (sorted keys) so key order never reads as drift. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function fragmentLabel(f) {
  if (!f || typeof f !== 'object') return String(f);
  const inputs = (f.inputs || []).map((i) => i.type).join(',');
  return f.name ? `${f.type} ${f.name}(${inputs})` : `${f.type}`;
}

let checked = 0;
const failures = [];

// Coverage manifest: every deployable contract source must be either
// ABI-covered above or explicitly exempted here with a reason. A new
// contract file fails this gate until classified, so an ABI can never
// silently exist outside the drift check. Exempt != unchecked forever:
// each exemption names why no generated ABI exists today.
const ABI_COVERED_SOURCES = new Set([
  'GasPassRegistry.sol',
  'GasPassPaymaster.sol',
  'GasPassPaymasterLib.sol', // events merged into SDK paymaster events
  'GasStreamController.sol',
  'GasPassNFT.sol',
  'SelfDefendingController.sol',
  'TrustRegistry.sol',
  'SponsorshipReservation.sol',
  'IEntryPointV07.sol',
]);
const ABI_EXEMPT_SOURCES = {
  'ScopedAuthorization.sol':
    'no generated ABI yet (sdk/src/types.ts: no SDK SA helper); registry ABI carries setScopedAuthorization',
  'QuotaEngine.sol': 'advisory-only, no app/SDK generated ABI',
  'SponsorshipPolicy.sol': 'types/errors only, carried via registry ABI',
  'ISponsorshipAdapter.sol': 'interface only, implemented by paymaster',
  'S3F1CodehashPin.sol': 'test/pin harness contracts, never deployed as product surface',
  'native/GasPassWillPayPolicy.sol': 'parity-only adapter, evidence scripts carry its ABI inline',
  'native/IGasPassWillPayPolicy.sol': 'interface only',
  'native/ISponsor.sol': 'interface only (Gap 4 registration-ready willPay shape)',
  'native/GasPassNativeSponsor.sol':
    'deployed + organizer-funded native sponsor (2026-12-12/13, 13 sponsored txs); ' +
    'no generated ABI yet — evidence scripts and app proof data carry its interface inline',
};
for (const dir of ['contracts', 'contracts/native']) {
  for (const file of readdirSync(join(root, dir))) {
    if (!file.endsWith('.sol')) continue;
    const rel = dir === 'contracts' ? file : `native/${file}`;
    if (!ABI_COVERED_SOURCES.has(rel) && !(rel in ABI_EXEMPT_SOURCES)) {
      failures.push(
        `contracts/${rel}: not classified in the ABI coverage manifest — ` +
          'generate an ABI and add it to EXPECTED, or exempt it with a reason in scripts/check-abi-drift.mjs.',
      );
    }
  }
}

for (const [relPath, expectedExports] of Object.entries(EXPECTED)) {
  const actualExports = parseGeneratedExports(relPath);
  for (const name of actualExports.keys()) {
    if (!(name in expectedExports)) {
      failures.push(
        `${relPath}: export ${name} is not covered by this gate — ` +
          'add it to scripts/check-abi-drift.mjs (do not leave an ABI unchecked).',
      );
    }
  }
  for (const [name, expected] of Object.entries(expectedExports)) {
    checked++;
    const actual = actualExports.get(name);
    if (actual === undefined) {
      failures.push(`${relPath}: export ${name} missing from committed file.`);
      continue;
    }
    if (canonical(actual) === canonical(expected)) continue;
    // Name the first differing fragment to make the fix obvious.
    let detail = `committed ${actual.length} fragments, artifacts produce ${expected.length}`;
    const n = Math.max(actual.length, expected.length);
    for (let i = 0; i < n; i++) {
      if (canonical(actual[i]) !== canonical(expected[i])) {
        detail +=
          `; first difference at fragment ${i}: committed ` +
          `${fragmentLabel(actual[i])} vs artifact ${fragmentLabel(expected[i])}`;
        break;
      }
    }
    failures.push(`${relPath}: ${name} drifted (${detail}).`);
  }
}

if (failures.length > 0) {
  console.error(`ABI drift gate: FAIL (${failures.length} problem(s), ${checked} exports checked)`);
  for (const f of failures) console.error(`  - ${f}`);
  console.error(
    'Remedy: run `forge build`, then regenerate and commit the result:\n' +
      '  npm --prefix app run generate:abis\n' +
      '  npm --prefix sdk run generate:abis\n' +
      '  npm --prefix sdk run generate:inspection-abis\n' +
      '  npm --prefix sdk run generate:reservation-abi\n' +
      'Then re-run: node scripts/check-abi-drift.mjs',
  );
  process.exit(1);
}

console.log(
  `ABI drift gate: PASS — ${checked} committed ABI exports match the ` +
    'compiled artifacts in out/ exactly (app 8, sdk 4 + inspection 5 + reservation 2).',
);
