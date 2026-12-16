#!/usr/bin/env node
/**
 * scoped-grant.ts — per-operation scoped authorization reads for the two
 * live Atlantic units that carry a registered sponsor-signed grant:
 *
 *   - full-stack unit (2026-12-12, defender + reservation, streams OFF):
 *     paymaster 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7,
 *     registry  0x229470a14bb09BBc1f8830D8F1a1E5713fF47878,
 *     policy    0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3
 *     (record: deployments/atlantic-full-stack-unit.json;
 *      evidence: evidence/full-stack-redeploy/GRANT_STEP19_S1.md)
 *   - minimal proof unit (2026-12-11, defender/stream/reservation absent
 *     by design, no sponsored UserOp claimed through it):
 *     paymaster 0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4,
 *     registry  0x45fE53C26ded609f1F8d240270d303e99555096e,
 *     policy    0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f
 *     (record: deployments/atlantic-scoped-proof-unit.json;
 *      evidence: evidence/scoped-authorization-deploy/RESULT.md)
 *
 * Both grants authorize exactly one call shape for the grant user
 * 0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa: target ReferenceApp
 * 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983, selector 0xa444f5e9
 * (run(uint256)). The scope-blind reads (getAuthorization/isAuthorized)
 * cannot tell that apart from any other allowlisted call — the
 * per-operation read `getAuthorizationForCalls` can, and it is the read
 * sponsorship advice must gate on.
 *
 * Run from the repo root:
 *   npm --prefix sdk run example:scoped-grant          # offline (default)
 *   npm --prefix sdk run example:scoped-grant -- --live  # read-only RPC
 *
 * Offline mode injects a recorded-response client (the discrimination
 * outcomes verified live in the evidence above) so the exact SDK call
 * shape, argument encoding, and fail-closed local validation run with
 * no network, wallet, signing, or transaction. It proves the SDK path,
 * not current chain state. `--live` performs the same reads against
 * the public Atlantic RPC (eth_call only; still no wallet/signing/tx)
 * and asserts the same discrimination; if a grant has since expired or
 * been revoked it fails loudly instead of printing a stale claim.
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Address, Hex, PublicClient } from 'viem';
import { GasPassInspector } from '../src/index.js';

export const GRANT_USER = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa' as Address;
export const GRANT_TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as Address;
export const GRANT_SELECTOR = '0xa444f5e9' as Hex; // ReferenceApp.run(uint256)
const OUT_TARGET = '0x000000000000000000000000000000000000dEaD' as Address;
const OUT_SELECTOR = '0xdeadbeef' as Hex;

export interface ScopedUnit {
  name: string;
  registryAddress: Address;
  paymasterAddress: Address;
  policyId: Hex;
  /** Recorded grant expiry (unix seconds) from the deployment record. */
  grantExpiry: bigint;
  record: string;
}

const SCOPED_UNIT_LIST: ScopedUnit[] = [
  {
    name: 'full-stack unit (defender + reservation, streams OFF)',
    registryAddress: '0x229470a14bb09BBc1f8830D8F1a1E5713fF47878',
    paymasterAddress: '0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7',
    policyId: '0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3',
    grantExpiry: 1_799_609_177n,
    record: 'deployments/atlantic-full-stack-unit.json',
  },
  {
    name: 'minimal proof unit (no defender/reservation, no UserOp claimed)',
    registryAddress: '0x45fE53C26ded609f1F8d240270d303e99555096e',
    paymasterAddress: '0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4',
    policyId: '0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f',
    grantExpiry: 1_799_602_199n,
    record: 'deployments/atlantic-scoped-proof-unit.json',
  },
];
export const SCOPED_UNITS: readonly ScopedUnit[] = Object.freeze(
  SCOPED_UNIT_LIST.map((unit) => Object.freeze(unit)),
);

const CASES = [
  {
    label: 'in-scope run(uint256)',
    calls: [{ target: GRANT_TARGET, selector: GRANT_SELECTOR }],
    granted: true,
  },
  {
    label: 'out-of-scope target',
    calls: [{ target: OUT_TARGET, selector: GRANT_SELECTOR }],
    granted: false,
  },
  {
    label: 'out-of-scope selector',
    calls: [{ target: GRANT_TARGET, selector: OUT_SELECTOR }],
    granted: false,
  },
  {
    label: 'mixed batch (one in, one out)',
    calls: [
      { target: GRANT_TARGET, selector: GRANT_SELECTOR },
      { target: GRANT_TARGET, selector: OUT_SELECTOR },
    ],
    granted: false,
  },
] as const;

/**
 * Recorded-response client for offline mode: answers
 * `getAuthorizationForCalls` with the discrimination outcomes verified
 * live (evidence above) and a pinned block timestamp before grant
 * expiry. It validates the argument shape the SDK sends, so a drift in
 * the helper's encoding fails here instead of on-chain.
 */
function recordedClient(unit: ScopedUnit): PublicClient {
  const readContract = async (args: {
    functionName: string;
    args: readonly unknown[];
  }): Promise<unknown> => {
    if (args.functionName !== 'getAuthorizationForCalls') {
      throw new Error(`offline example: unexpected read ${args.functionName}`);
    }
    const [policyId, user, targets, selectors] = args.args as [
      Hex,
      Address,
      Address[],
      Hex[],
    ];
    if (policyId !== unit.policyId || user !== GRANT_USER) {
      throw new Error('offline example: policy/user argument drift');
    }
    if (targets.length === 0 || targets.length !== selectors.length) {
      return [false, 0n]; // contract fail-closed shape
    }
    const inScope = targets.every(
      (t, i) =>
        t.toLowerCase() === GRANT_TARGET.toLowerCase() &&
        selectors[i]?.toLowerCase() === GRANT_SELECTOR,
    );
    return inScope ? [true, unit.grantExpiry] : [false, 0n];
  };
  return {
    readContract,
    getBlock: async () => ({ timestamp: unit.grantExpiry - 86_400n }),
  } as unknown as PublicClient;
}

export interface ScopedGrantSummary {
  mode: 'offline' | 'live';
  lines: string[];
  /** `${unit}:${case}` -> granted, for tests. */
  results: Record<string, boolean>;
}

export async function runScopedGrantExample(
  mode: 'offline' | 'live' = 'offline',
): Promise<ScopedGrantSummary> {
  const lines: string[] = [
    `GasPass scoped-grant example — ${mode} per-operation authorization reads`,
    mode === 'offline'
      ? 'Recorded live-verified responses; no network, wallet, signing, or transaction.'
      : 'Read-only Atlantic RPC (eth_call only); no wallet, signing, or transaction.',
    `Grant user ${GRANT_USER} may call only ${GRANT_TARGET} selector ${GRANT_SELECTOR}.`,
    '',
  ];
  const results: Record<string, boolean> = {};

  for (const unit of SCOPED_UNITS) {
    const inspector = new GasPassInspector(
      {
        registryAddress: unit.registryAddress,
        paymasterAddress: unit.paymasterAddress,
      },
      mode === 'offline' ? recordedClient(unit) : undefined,
    );
    lines.push(`${unit.name}`);
    lines.push(`  paymaster ${unit.paymasterAddress}  registry ${unit.registryAddress}`);
    lines.push(`  policy ${unit.policyId}  (record: ${unit.record})`);
    for (const testCase of CASES) {
      const auth = await inspector.getAuthorizationForCalls(
        unit.policyId,
        GRANT_USER,
        testCase.calls,
      );
      results[`${unit.name}:${testCase.label}`] = auth.granted;
      if (auth.granted !== testCase.granted) {
        throw new Error(
          `scoped-grant check failed: ${unit.name} / ${testCase.label} — ` +
            `expected granted=${testCase.granted}, got ${auth.granted} ` +
            `(expiry ${auth.expiry}, expired ${auth.expired}). ` +
            (mode === 'live'
              ? 'The live grant may have expired or been revoked; re-verify before citing it.'
              : 'SDK argument encoding may have drifted.'),
        );
      }
      lines.push(
        `  ${testCase.label}: granted=${auth.granted}` +
          (auth.granted ? ` expiry=${auth.expiry} expired=${auth.expired}` : ''),
      );
    }
    // Empty call list: rejected locally before any RPC (fail-closed).
    let emptyRejected = false;
    try {
      await inspector.getAuthorizationForCalls(unit.policyId, GRANT_USER, []);
    } catch {
      emptyRejected = true;
    }
    if (!emptyRejected) {
      throw new Error('scoped-grant check failed: empty call list was not rejected');
    }
    results[`${unit.name}:empty call list rejected locally`] = true;
    lines.push('  empty call list: rejected locally before any RPC (fail-closed)');
    lines.push('');
  }

  lines.push(
    'Scoped-grant OK: in-scope granted; out-of-scope target/selector, mixed batch,',
    'and empty call list all denied. Gate sponsorship advice on',
    'getAuthorizationForCalls with the operation\'s actual calls — never on the',
    'scope-blind getAuthorization/isAuthorized existence reads.',
  );
  return { mode, lines, results };
}

// Resolve symlinks (A-Z S1): invoked through a symlink, argv[1] is
// the link path while import.meta.url is the real path — the
// comparison failed and the example exited 0 having done nothing.
const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  const mode = process.argv.includes('--live') ? 'live' : 'offline';
  runScopedGrantExample(mode).then(
    ({ lines }) => {
      for (const line of lines) console.log(line);
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
