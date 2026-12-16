#!/usr/bin/env node
/**
 * quickstart.ts — GasPass evaluator quickstart (offline, no transaction).
 *
 * Run from the repo root:  npm --prefix sdk run example:quickstart
 * (equivalently, from `sdk/`: `npm run example:quickstart`)
 *
 * What this demonstrates, using only recorded Pharos Atlantic evidence
 * (`evidence/challenge-sponsor/`, chain 688689) and pure local SDK code:
 *
 *   1. Policy simulation / dry-run (`simulatePolicy`, sdk/SIMULATION.md):
 *      the proven exact quota edge is Approved (Decision 0) and the same
 *      call at +1 wei of fee is rejected (Decision 9 InsufficientBudget).
 *      Simulation sends no transaction and consumes no quota.
 *   2. Receipt reconciliation (`reconcileReceipt`, sdk/RECONCILE.md):
 *      the two real ChallengeSponsor transactions — boundary A `run(0)`
 *      (receipt status 0, quota reserve kept) and control B `run(1)`
 *      (status 1) — reconcile wei-exactly against their recorded quota,
 *      sender-balance, and sponsor-vault movements.
 *   3. Tamper check: changing one recorded value by 1 wei flips the
 *      verdict to `mismatch`. There is no tolerance anywhere.
 *
 * No network, no wallet, no signing, no secrets, no spending. The
 * evidence values below are copied from
 * `evidence/challenge-sponsor/RESULTS.md` and the JSON records beside
 * it; reconciliation proves those pieces are mutually consistent — it
 * does not prove a supplied receipt is genuine (fetch receipts from an
 * RPC/explorer you trust; see sdk/RECONCILE.md "Limitations").
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  QUOTA_RESERVED_TOPIC0,
  reconcileReceipt,
  simulatePolicy,
  type ReconcileInput,
  type SimulatePolicyInput,
} from '../src/index.js';

const SPONSOR = '0xfa219f1493d5ee63cebc266327e40f0a299d431b';
const REFERENCE_APP = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983';
const RUN_SELECTOR = '0xa444f5e9'; // ReferenceApp.run(uint256)
const RESERVE = 150_000_000_000_000n; // 150,000 gas x 1 gwei = 0.00015 PROS
const BOUNDARY_TX =
  '0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d';
const CONTROL_TX =
  '0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61';

/** Boundary A `run(0)`: approved, target reverted, reserve kept. */
const boundary: ReconcileInput = {
  submission: {
    kind: 'directTransaction',
    transactionHash: BOUNDARY_TX,
    sender: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
    nonce: 46n,
    outcome: 'accepted',
    expectedReceiptStatus: 'reverted',
    expectedReserveWei: RESERVE,
  },
  chainReceipt: {
    transactionHash: BOUNDARY_TX,
    status: '0x0',
    blockNumber: 34_405_531n,
    gasUsed: 34_233n,
    effectiveGasPriceWei: 1_000_000_000n,
    logs: [
      {
        address: SPONSOR,
        topics: [
          QUOTA_RESERVED_TOPIC0,
          '0x000000000000000000000000bff6ac7d106a8ce6c37f525dca59a8f7f1a19e54',
          '0x000000000000000000000000000000000000000000000000000000000000002e',
        ],
        data: '0x0000000000000000000000000000000000000000000000000000886c98b760000000000000000000000000000000000000000000000000000046857846caa000',
        transactionHash: BOUNDARY_TX,
        removed: false,
      },
    ],
  },
  accounting: {
    quotaBeforeWei: 20_000_000_000_000_000n, // 0.02 PROS
    quotaAfterWei: 19_850_000_000_000_000n, // 0.01985 PROS
    reserveWei: RESERVE,
    senderBalanceBeforeWei: 24_613_113_963_075_105n,
    senderBalanceAfterWei: 24_613_113_963_075_105n,
    expectedSenderDeltaWei: 0n,
    sponsorBalanceBeforeWei: 409_995_752_502_000_000_000n,
    sponsorBalanceAfterWei: 409_995_718_269_000_000_000n,
    feeWei: 34_233_000_000_000n,
  },
  options: {
    requirements: { accounting: true },
    expectedEventNames: ['QuotaReserved'],
    expectedLogTopics: [QUOTA_RESERVED_TOPIC0],
    expectedLogAddresses: [SPONSOR],
  },
};

/** Control B `run(1)`: clean success, same reserve, sender pays 0. */
const control: ReconcileInput = {
  submission: {
    kind: 'directTransaction',
    transactionHash: CONTROL_TX,
    sender: '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF',
    nonce: 2n,
    outcome: 'accepted',
    expectedReceiptStatus: 'success',
    expectedReserveWei: RESERVE,
  },
  chainReceipt: {
    transactionHash: CONTROL_TX,
    status: '0x1',
    blockNumber: 34_405_552n,
    gasUsed: 34_266n,
    effectiveGasPriceWei: 1_000_000_000n,
    logs: [
      {
        address: SPONSOR,
        topics: [
          QUOTA_RESERVED_TOPIC0,
          '0x000000000000000000000000ef2a814b2e8ac9343a641f81c66622c826a256ef',
          '0x0000000000000000000000000000000000000000000000000000000000000002',
        ],
        data: '0x0000000000000000000000000000000000000000000000000000886c98b760000000000000000000000000000000000000000000000000000022fe85d709a000',
        transactionHash: CONTROL_TX,
        removed: false,
      },
    ],
  },
  accounting: {
    quotaBeforeWei: 10_000_000_000_000_000n, // 0.01 PROS
    quotaAfterWei: 9_850_000_000_000_000n, // 0.00985 PROS
    reserveWei: RESERVE,
    senderBalanceBeforeWei: 57_999_999_979_000n,
    senderBalanceAfterWei: 57_999_999_979_000n,
    expectedSenderDeltaWei: 0n,
    sponsorBalanceBeforeWei: 409_995_718_269_000_000_000n,
    sponsorBalanceAfterWei: 409_995_684_003_000_000_000n,
    feeWei: 34_266_000_000_000n,
  },
  options: {
    requirements: { accounting: true },
    expectedEventNames: ['QuotaReserved'],
  },
};

function expectEqual<T>(label: string, actual: T, expected: T): void {
  if (actual !== expected) {
    throw new Error(
      `quickstart check failed: ${label} — expected ${String(expected)}, got ${String(actual)}`,
    );
  }
}

export interface QuickstartSummary {
  exactEdgeVerdict: string;
  exactEdgeDecisionCode: number | null;
  overEdgeVerdict: string;
  overEdgeDecisionCode: number | null;
  boundaryVerdict: string;
  controlVerdict: string;
  tamperedVerdict: string;
  lines: string[];
}

export function runQuickstart(): QuickstartSummary {
  const lines: string[] = [
    'GasPass quickstart — offline simulation + receipt reconciliation',
    'No network, no wallet, no signing, no transaction sent.',
    '',
  ];

  // 1. Simulate the proven quota boundary against the recorded snapshot
  //    (block 34,405,378: wallet A quota 0.02 PROS, maxGasLimit 300,000).
  const snapshot: SimulatePolicyInput['snapshot'] = {
    kind: 'challenge-sponsor',
    maxGasLimit: 300_000n,
    quotaRemainingWei: 20_000_000_000_000_000n, // 0.02 PROS
    capturedAt: 1_800_000_000n,
    source: 'evidence',
    blockNumber: 34_405_378n,
    allowedTargets: [REFERENCE_APP],
    allowedSelectors: [RUN_SELECTOR],
    authorized: true,
    paused: false,
  };
  const base: Omit<SimulatePolicyInput, 'maxFeePerGas'> = {
    wallet: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
    snapshot,
    gasLimit: 100_000n,
    target: REFERENCE_APP,
    selector: RUN_SELECTOR,
    nowSeconds: 1_800_000_000n, // pinned: snapshot is fresh, verdict is not downgraded
  };

  const exactEdge = simulatePolicy({ ...base, maxFeePerGas: 200_000_000_000n });
  expectEqual('exact-edge verdict', exactEdge.verdict, 'accept');
  expectEqual('exact-edge decision', exactEdge.decisionCode, 0);
  expectEqual('exact-edge at boundary', exactEdge.atQuotaBoundary, true);
  lines.push(
    `1. Simulate exact edge  100,000 gas x 200 gwei = 0.02 PROS reserve, quota 0.02 PROS`,
    `   verdict=${exactEdge.verdict} decision=${exactEdge.decisionCode} (${exactEdge.decisionName})` +
      ` quotaAfter=${exactEdge.quotaRemainingAfterWei} wei`,
  );

  const overEdge = simulatePolicy({ ...base, maxFeePerGas: 200_000_000_001n });
  expectEqual('over-edge verdict', overEdge.verdict, 'reject');
  expectEqual('over-edge decision', overEdge.decisionCode, 9);
  lines.push(
    `2. Simulate over edge   same call at +1 wei of fee (reserve exceeds quota by 100,000 wei)`,
    `   verdict=${overEdge.verdict} decision=${overEdge.decisionCode} (${overEdge.decisionName})` +
      ` quotaAfter=${overEdge.quotaRemainingAfterWei} wei`,
    `   remediation: ${overEdge.explanation.remediation}`,
  );

  // 2. Reconcile the two real Atlantic transactions, wei-exactly.
  const boundaryResult = reconcileReceipt(boundary);
  expectEqual('boundary verdict', boundaryResult.verdict, 'reconciled');
  lines.push(
    '',
    `3. Reconcile boundary A run(0)  tx ${BOUNDARY_TX}`,
    `   receipt status 0 (target reverted), quota 0.02 -> 0.01985 PROS, sender delta 0`,
    `   verdict=${boundaryResult.verdict} checks: ${boundaryResult.checks.filter((c) => c.status === 'pass').length} pass,` +
      ` ${boundaryResult.failedChecks.length} fail, ${boundaryResult.unknownChecks.length} unknown`,
  );

  const controlResult = reconcileReceipt(control);
  expectEqual('control verdict', controlResult.verdict, 'reconciled');
  lines.push(
    `4. Reconcile control B run(1)   tx ${CONTROL_TX}`,
    `   receipt status 1, quota 0.01 -> 0.00985 PROS, sender delta 0`,
    `   verdict=${controlResult.verdict} checks: ${controlResult.checks.filter((c) => c.status === 'pass').length} pass,` +
      ` ${controlResult.failedChecks.length} fail, ${controlResult.unknownChecks.length} unknown`,
  );

  // 3. Tamper: one wei of quota-after must break reconciliation.
  const tampered = reconcileReceipt({
    ...boundary,
    accounting: {
      ...boundary.accounting,
      quotaAfterWei: 19_850_000_000_000_001n,
    },
  });
  expectEqual('tampered verdict', tampered.verdict, 'mismatch');
  lines.push(
    '',
    `5. Tamper check: quota-after +1 wei -> verdict=${tampered.verdict}` +
      ` (failed: ${tampered.failedChecks.map((c) => c.id).join(', ')})`,
    '',
    'Quickstart OK: simulation boundary parity + wei-exact receipt reconciliation.',
    'Next: sdk/SIMULATION.md, sdk/RECONCILE.md, docs/QUICKSTART.md.',
  );

  return {
    exactEdgeVerdict: exactEdge.verdict,
    exactEdgeDecisionCode: exactEdge.decisionCode,
    overEdgeVerdict: overEdge.verdict,
    overEdgeDecisionCode: overEdge.decisionCode,
    boundaryVerdict: boundaryResult.verdict,
    controlVerdict: controlResult.verdict,
    tamperedVerdict: tampered.verdict,
    lines,
  };
}

// Resolve symlinks (A-Z S1): invoked through a symlink, argv[1] is
// the link path while import.meta.url is the real path — the
// comparison failed and the example exited 0 having done nothing.
const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  for (const line of runQuickstart().lines) console.log(line);
}
