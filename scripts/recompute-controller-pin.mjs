#!/usr/bin/env node
/**
 * recompute-controller-pin.mjs — production GasStreamController
 * codehash-pin recompute (Gap 2, 2026-12-12). DRY-RUN ONLY.
 *
 * Why this exists: the S3F1 pin constants in GasPassPaymaster.sol /
 * GasPassPaymasterLib.sol are PER-DEPLOYMENT and PER-EXACT-BUILD.
 * GasStreamController embeds its immutable `registry` address in its
 * runtime code, so a controller deployed against a different registry
 * (or built with different compiler settings) has a different
 * extcodehash, and the paymaster setter / debit path will reject /
 * fall back. The pinned value in the tree is a REHEARSAL pin; before
 * any production stream enablement the owner must recompute the pin
 * from the exact production deployment and update both constants in
 * one reviewed change. This script computes that value offline from
 * the build artifact; it sends no transaction and contacts no RPC.
 *
 * Usage:
 *   forge build   # exact production build first
 *   node scripts/recompute-controller-pin.mjs --registry 0x<registry>
 *   node scripts/recompute-controller-pin.mjs --registry 0x<registry> \
 *        --expected 0x<extcodehash-from-chain>
 *
 * Method: take deployedBytecode from the forge artifact, substitute
 * the registry address at every immutableReference offset (the only
 * immutable in GasStreamController), keccak256 the result. That is
 * exactly what EXTCODEHASH returns for a deployment of this artifact
 * against that registry — verified against a local Anvil deployment
 * in docs/R23_STREAMS_HARDENING.md. Requires `cast` (Foundry) on PATH
 * for keccak256; no npm dependencies.
 *
 * Exit codes: 0 = computed (and matches --expected / in-tree pins if
 * given/present), 1 = mismatch or usage error. A mismatch against the
 * in-tree rehearsal pin is EXPECTED for any registry other than the
 * rehearsal rig's — it is reported, not hidden.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
// Unknown args refuse (bughunt-s1): a typo'd --expcted silently
// skipped the expected-pin comparison the operator asked for.
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--registry' || args[i] === '--expected') { i++; continue; }
  console.error(`unknown argument ${args[i]} (only --registry/--expected)`);
  process.exit(1);
}
const registry = arg('--registry');
const expected = arg('--expected');
if (!registry || !/^0x[0-9a-fA-F]{40}$/.test(registry)) {
  console.error('usage: node scripts/recompute-controller-pin.mjs --registry 0x<40 hex> [--expected 0x<64 hex>]');
  process.exit(1);
}
if (expected !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(expected)) {
  console.error('--expected must be a bytes32 hex value');
  process.exit(1);
}

const artifactPath = join(root, 'out/GasStreamController.sol/GasStreamController.json');
if (!existsSync(artifactPath)) {
  console.error(`artifact not found: ${artifactPath}\nrun the exact production build first: forge build`);
  process.exit(1);
}
const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
const deployed = artifact.deployedBytecode;
if (!deployed || typeof deployed.object !== 'string' || !deployed.object.startsWith('0x')) {
  console.error('artifact has no deployedBytecode.object — rebuild with forge build');
  process.exit(1);
}
const immutables = deployed.immutableReferences ?? {};
const groups = Object.values(immutables);
if (groups.length !== 1) {
  console.error(
    `expected exactly 1 immutable (registry), artifact has ${groups.length}; ` +
      'the controller changed — update this script and the pin procedure before use',
  );
  process.exit(1);
}

const code = Buffer.from(deployed.object.slice(2), 'hex');
const registryWord = Buffer.concat([
  Buffer.alloc(12),
  Buffer.from(registry.slice(2), 'hex'),
]);
for (const ref of groups[0]) {
  if (ref.length !== 32) {
    console.error(`immutable reference length ${ref.length} != 32 — refusing to guess`);
    process.exit(1);
  }
  registryWord.copy(code, ref.start);
}

let pin;
try {
  pin = execFileSync('cast', ['keccak', `0x${code.toString('hex')}`], {
    encoding: 'utf8',
  }).trim();
} catch {
  console.error('`cast` (Foundry) not on PATH — needed for keccak256');
  process.exit(1);
}

console.log(`registry:            ${registry.toLowerCase()}`);
console.log(`runtime code bytes:  ${code.length}`);
console.log(`immutable offsets:   ${groups[0].map((r) => r.start).join(', ')}`);
console.log(`recomputed pin:      ${pin}`);

// Compare against the in-tree constants (both must agree with each
// other; either may legitimately differ from the recomputed value
// for a non-rehearsal registry).
let failed = false;
for (const [file, name] of [
  ['contracts/GasPassPaymaster.sol', 'S3F1_PINNED_STREAM_CONTROLLER_CODEHASH'],
  ['contracts/GasPassPaymasterLib.sol', 'S3F1_PINNED_CONTROLLER_CODEHASH'],
]) {
  const src = readFileSync(join(root, file), 'utf8');
  const m = new RegExp(`${name}\\s*=\\s*(0x[0-9a-fA-F]{64})`).exec(src);
  if (!m) {
    console.error(`could not find ${name} in ${file}`);
    failed = true;
    continue;
  }
  const match = m[1].toLowerCase() === pin.toLowerCase();
  console.log(`in-tree ${name}: ${m[1].toLowerCase()} (${match ? 'MATCH' : 'differs — rehearsal pin, expected for a different registry/build'})`);
}
if (expected !== undefined) {
  const match = expected.toLowerCase() === pin.toLowerCase();
  console.log(`--expected:          ${expected.toLowerCase()} (${match ? 'MATCH' : 'MISMATCH'})`);
  if (!match) failed = true;
}
console.log(
  'DRY-RUN ONLY: no transaction sent, no pin changed. Updating the ' +
    'constants is an owner-reviewed change followed by redeploy + ' +
    're-enumeration (docs/R23_STREAMS_HARDENING.md).',
);
process.exit(failed ? 1 : 0);
