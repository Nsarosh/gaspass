#!/usr/bin/env node
/**
 * check-contract-sizes.mjs — EIP-170 runtime-size gate (CI + local).
 *
 * Every deployable GasPass contract must fit the 24,576-byte runtime
 * limit with its margin printed, so bytecode growth toward the limit
 * (paymaster margin was 857 B and QuotaEngine 720 B at HEAD 965bdc4)
 * is visible in CI instead of discovered at deploy time. Fails on any
 * contract over the limit or any missing artifact; margins under
 * 1,000 B print a WARN line but do not fail (they are disclosed in
 * docs/submission/FULL_STACK_REDEPLOY_PLAN.md).
 *
 * Prerequisite: `forge build` in the repo root (fresh `out/`).
 * Usage: node scripts/check-contract-sizes.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIMIT = 24_576;
// Unknown args refuse (bughunt-s1): a typo'd --warn-margn=0 silently
// kept the default margin instead of the one the operator asked for.
for (const a of process.argv.slice(2)) {
  if (!a.startsWith('--warn-margin=')) {
    console.error(`size gate: unknown argument ${a} (only --warn-margin=<bytes>)`);
    process.exit(2);
  }
}
const warnArg = process.argv.find((a) => a.startsWith('--warn-margin='));
const WARN_MARGIN = warnArg ? Number(warnArg.split('=')[1]) : 1_000;
if (!Number.isSafeInteger(WARN_MARGIN) || WARN_MARGIN < 0) {
  console.error('size gate: --warn-margin must be a non-negative integer (bytes)');
  process.exit(2);
}

const CONTRACTS = [
  'GasPassPaymasterLib',
  'GasPassRegistry',
  'ScopedAuthorization',
  'SelfDefendingController',
  'GasPassPaymaster',
  'SponsorshipReservation',
  'GasStreamController',
  'GasPassNFT',
  'QuotaEngine',
  'TrustRegistry',
  'GasPassWillPayPolicy',
  'GasPassNativeSponsor',
];

let failures = 0;
for (const name of CONTRACTS) {
  const p = join(root, 'out', `${name}.sol`, `${name}.json`);
  if (!existsSync(p)) {
    console.error(`size gate: missing artifact out/${name}.sol/${name}.json — run \`forge build\` first`);
    failures++;
    continue;
  }
  const artifact = JSON.parse(readFileSync(p, 'utf8'));
  const hex = artifact.deployedBytecode?.object ?? '';
  // Library link placeholders (__$...$__, 40 chars = 20 bytes) count as
  // the 20-byte address they become at deploy time.
  const normalized = hex.replace(/__\$[0-9a-fA-F]{34}\$__/g, '00'.repeat(20));
  // Empty/malformed bytecode must FAIL, not pass (bughunt-s1): a
  // missing deployedBytecode.object gave bytes=-1 and a huge margin.
  if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(normalized)) {
    console.error(`size gate: ${name} artifact has empty/malformed deployedBytecode — run \`forge build\` first`);
    failures++;
    continue;
  }
  const bytes = (normalized.length - 2) / 2;
  const margin = LIMIT - bytes;
  const tag = margin < 0 ? 'FAIL' : margin < WARN_MARGIN ? 'WARN' : 'ok  ';
  console.log(`${tag} ${name}: ${bytes} B runtime, EIP-170 margin ${margin} B`);
  if (margin < 0) failures++;
}

if (failures > 0) {
  console.error(`Contract size gate: FAIL (${failures} problem(s))`);
  process.exit(1);
}
console.log(`Contract size gate: PASS — ${CONTRACTS.length} contracts within EIP-170 (${LIMIT} B), warn margin ${WARN_MARGIN} B.`);
