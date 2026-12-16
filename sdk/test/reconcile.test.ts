/**
 * reconcile.test.ts — offline receipt reconciliation verifier (8.5.88 S4).
 *
 * Fixtures: real ChallengeSponsor boundary/control evidence
 * (evidence/challenge-sponsor/{boundary1-a-run0,control-b-run1,verification}.json),
 * real GasPass op2/op3 I1 identities (SUBMISSION_README.md), synthetic
 * GasPass SpendSettled evidence, and adversarial malformed receipts.
 * No chain access: reconcileReceipt is pure/offline by design.
 */
import { describe, expect, it } from 'vitest';
import {
  isReconciled,
  QUOTA_RESERVED_TOPIC0,
  reconcileReceipt,
  SPEND_SETTLED_TOPIC0,
  type ReconcileInput,
  type ReconcileResult,
} from '../src/reconcile.js';

function check(result: ReconcileResult, id: string) {
  return result.checks.find((c) => c.id === id);
}

// --- Real ChallengeSponsor evidence (exact values, Atlantic 688689) --------
const SPONSOR = '0xfa219f1493d5ee63cebc266327e40f0a299d431b';
const RESERVE = 150_000_000_000_000n; // 0.00015 PROS

const boundary: ReconcileInput = {
  submission: {
    kind: 'directTransaction',
    transactionHash: '0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d',
    sender: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
    nonce: 46n,
    outcome: 'accepted',
    expectedReceiptStatus: 'reverted', // run(0) reverts ZeroInput; reserve is kept
    expectedReserveWei: RESERVE,
  },
  chainReceipt: {
    transactionHash: '0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d',
    status: '0x0',
    blockNumber: 34_405_531n,
    gasUsed: '0x85b9', // 34,233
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
        transactionHash: '0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d',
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

const control: ReconcileInput = {
  submission: {
    kind: 'directTransaction',
    transactionHash: '0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61',
    sender: '0xEf2a814B2e8Ac9343A641f81C66622C826a256eF',
    nonce: 2n,
    outcome: 'accepted',
    expectedReceiptStatus: 'success',
    expectedReserveWei: RESERVE,
  },
  chainReceipt: {
    transactionHash: '0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61',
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
        transactionHash: '0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61',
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

// --- Synthetic GasPass UserOp (SpendSettled identity + quota base debit) ---
const USER_OP_HASH = `0x${'11'.repeat(32)}`;
const BUNDLE_TX = `0x${'22'.repeat(32)}`;
const SENDER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const word = (v: bigint) => v.toString(16).padStart(64, '0');
const spendSettledLog = {
  address: '0x00000000000000000000000000000000000000aa',
  topics: [
    SPEND_SETTLED_TOPIC0,
    `0x${'33'.repeat(32)}`, // policyId
    `0x${'0'.repeat(24)}${SENDER.slice(2).toLowerCase()}`, // user
    USER_OP_HASH,
  ],
  // mode=0, actualGasCost=900, streamPortion=300, basePortion=750, postOpGasReserveCost=150
  data: `0x${word(0n)}${word(900n)}${word(300n)}${word(750n)}${word(150n)}`,
  transactionHash: BUNDLE_TX,
  removed: false,
};

function gasPass(overrides: Partial<ReconcileInput> = {}): ReconcileInput {
  return {
    submission: {
      kind: 'userOperation',
      userOpHash: USER_OP_HASH,
      sender: SENDER,
      nonce: 7n,
      outcome: 'accepted',
      expectedSuccess: true,
      expectedReceiptStatus: 'success',
    },
    bundler: {
      userOpHash: USER_OP_HASH,
      sender: SENDER,
      nonce: 7n,
      success: true,
      actualGasCost: 950n, // EntryPoint-measured (after postOp); differs from settlement actual by design
      actualGasUsed: 500n,
      logs: [{ address: SENDER, topics: [], data: '0x' }],
      receipt: { transactionHash: BUNDLE_TX, status: '0x1', blockNumber: 100n, gasUsed: 600n },
    },
    chainReceipt: {
      transactionHash: BUNDLE_TX,
      userOpHash: USER_OP_HASH,
      status: 'success',
      success: true,
      actualGasCostWei: 950n,
      blockNumber: 100n,
      logs: [spendSettledLog],
    },
    accounting: {
      quotaBeforeWei: 10_000n,
      quotaAfterWei: 9_250n, // basePortion debit; stream absorbed 300
      settlements: [
        {
          userOpHash: USER_OP_HASH,
          mode: 'opSucceeded',
          actualGasCostWei: 900n,
          streamPortionWei: 300n,
          basePortionWei: 750n,
          postOpGasReserveCostWei: 150n,
          settledCostWei: 1_050n,
        },
      ],
    },
    options: {
      requirements: { accounting: true, settlement: true },
      expectedEventNames: ['SpendSettled'],
      quotaDebitSource: 'basePortion',
    },
    ...overrides,
  };
}

describe('real ChallengeSponsor evidence', () => {
  it('boundary A run(0): status 0 + QuotaReserved + reserve debit + sender delta 0 reconciles', () => {
    const r = reconcileReceipt(boundary);
    expect(r.verdict).toBe('reconciled');
    expect(isReconciled(r)).toBe(true);
    expect(r.outcome.receiptStatus).toBe('reverted');
    expect(check(r, 'accounting.quota-delta')?.status).toBe('pass');
    expect(check(r, 'accounting.reserve-log')?.status).toBe('pass');
    expect(check(r, 'accounting.reserve-remaining')?.status).toBe('pass');
    expect(check(r, 'accounting.fee-identity')?.status).toBe('pass');
    expect(check(r, 'accounting.sponsor-fee')?.status).toBe('pass');
    expect(r.failedChecks).toEqual([]);
    expect(r.unknownChecks).toEqual([]);
  });

  it('control B run(1): status 1 + quota 0.01 -> 0.00985 reconciles', () => {
    const r = reconcileReceipt(control);
    expect(r.verdict).toBe('reconciled');
    expect(r.outcome.receiptStatus).toBe('success');
    expect(check(r, 'accounting.quota-delta')?.actual).toBe(RESERVE.toString());
  });

  it('quota delta mismatch is a mismatch, not a rounding tolerance', () => {
    const r = reconcileReceipt({
      ...boundary,
      accounting: { ...boundary.accounting, quotaAfterWei: 19_849_999_999_999_999n },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'accounting.quota-delta')?.status).toBe('fail');
  });

  it('sender paying anything breaks the sponsored invariant', () => {
    const r = reconcileReceipt({
      ...control,
      accounting: { ...control.accounting, senderBalanceAfterWei: 57_999_999_978_999n },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'accounting.sender-delta')?.status).toBe('fail');
  });

  it('wrong-hash chain receipt is a mismatch', () => {
    const r = reconcileReceipt({
      ...control,
      chainReceipt: { ...control.chainReceipt, transactionHash: `0x${'ff'.repeat(32)}` },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'chain-receipt.hash-match')?.status).toBe('fail');
    // A submission identified only by userOpHash must not reconcile
    // against an unrelated transaction's receipt (unbound receipt).
    const unbound = reconcileReceipt({
      ...control,
      submission: {
        ...control.submission,
        transactionHash: undefined,
        userOpHash: `0x${'ab'.repeat(32)}`,
      },
    });
    expect(unbound.verdict).toBe('inconclusive');
    expect(check(unbound, 'chain-receipt.userop-hash-match')?.status).toBe('unknown');
  });

  it('missing logs are inconclusive; empty logs are a mismatch', () => {
    const missing = reconcileReceipt({
      ...control,
      chainReceipt: { ...control.chainReceipt, logs: undefined },
    });
    expect(missing.verdict).toBe('inconclusive');
    expect(check(missing, 'logs.present')?.status).toBe('unknown');
    const empty = reconcileReceipt({
      ...control,
      chainReceipt: { ...control.chainReceipt, logs: [] },
    });
    expect(empty.verdict).toBe('mismatch');
    expect(check(empty, 'logs.present')?.status).toBe('fail');
  });

  it('a removed (reorged) log is a mismatch', () => {
    const log = { ...(control.chainReceipt?.logs?.[0] as object), removed: true };
    const r = reconcileReceipt({ ...control, chainReceipt: { ...control.chainReceipt, logs: [log] } });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'logs.integrity')?.status).toBe('fail');
  });
});

describe('real GasPass op2/op3 I1 identities', () => {
  const gwei = 1_000_000_000n;
  const op = (tx: string, block: bigint, actual: bigint, unspent: bigint, settled: bigint): ReconcileInput => ({
    submission: { kind: 'userOperation', transactionHash: tx, outcome: 'accepted', expectedSuccess: true, expectedReceiptStatus: 'success' },
    chainReceipt: {
      transactionHash: tx,
      status: 'success',
      blockNumber: block,
      events: [{ name: 'UserOperationEvent', success: true, actualGasCostWei: actual }],
    },
    accounting: { i1: { actualGasCostWei: actual, unspentReserveWei: unspent, settledCostWei: settled } },
  });

  it('op2 (unit): 677,057 + 241,184 = 918,241 gwei reconciles', () => {
    const r = reconcileReceipt(
      op('0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084', 34_356_572n, 677_057n * gwei, 241_184n * gwei, 918_241n * gwei),
    );
    expect(r.verdict).toBe('reconciled');
    expect(check(r, 'accounting.i1-identity')?.status).toBe('pass');
  });

  it('op3 (singleton): 644,597 + 256,574 = 901,171 gwei reconciles; 1 wei off fails', () => {
    const good = reconcileReceipt(
      op('0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195', 34_356_647n, 644_597n * gwei, 256_574n * gwei, 901_171n * gwei),
    );
    expect(good.verdict).toBe('reconciled');
    const bad = reconcileReceipt(
      op('0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195', 34_356_647n, 644_597n * gwei, 256_574n * gwei, 901_171n * gwei + 1n),
    );
    expect(bad.verdict).toBe('mismatch');
    expect(check(bad, 'accounting.i1-identity')?.status).toBe('fail');
  });
});

describe('synthetic GasPass UserOp', () => {
  it('bundler + chain + SpendSettled raw log + base-portion quota debit reconciles', () => {
    const r = reconcileReceipt(gasPass());
    expect(r.verdict).toBe('reconciled');
    expect(check(r, 'settlement.identity')?.status).toBe('pass');
    expect(check(r, 'accounting.quota-delta')?.status).toBe('pass');
    expect(check(r, 'bundler-vs-chain.success')?.status).toBe('pass');
  });

  it('inner-call revert inside a successful bundle reconciles when expected', () => {
    const base = gasPass();
    const r = reconcileReceipt({
      ...base,
      submission: { ...base.submission, expectedSuccess: false },
      bundler: { ...(base.bundler as object), success: false },
      chainReceipt: {
        ...base.chainReceipt,
        success: false,
        // SpendSettled mode must say opReverted (1) for an inner
        // revert; mode 0 here would contradict success=false (M2).
        logs: [{ ...spendSettledLog, data: `0x${word(1n)}${word(900n)}${word(300n)}${word(750n)}${word(150n)}` }],
      },
      accounting: {
        ...base.accounting,
        settlements: [{ ...(base.accounting?.settlements?.[0] as object), mode: 'opReverted' } as never],
      },
    });
    expect(r.verdict).toBe('reconciled');
    expect(r.outcome.success).toBe(false);
    expect(r.outcome.receiptStatus).toBe('success');
  });

  it('duplicate settlement records are a mismatch', () => {
    const base = gasPass();
    const s = base.accounting?.settlements?.[0];
    const r = reconcileReceipt({ ...base, accounting: { ...base.accounting, settlements: [s, s] as never } });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'settlement.duplicate')?.status).toBe('fail');
  });

  it('duplicate SpendSettled logs are a mismatch', () => {
    const base = gasPass();
    const r = reconcileReceipt({
      ...base,
      chainReceipt: { ...base.chainReceipt, logs: [spendSettledLog, spendSettledLog] },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'settlement.duplicate')?.status).toBe('fail');
  });

  it('broken settlement identity is a mismatch', () => {
    const base = gasPass();
    const r = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        settlements: [{ userOpHash: USER_OP_HASH, actualGasCostWei: 900n, streamPortionWei: 300n, basePortionWei: 749n, postOpGasReserveCostWei: 150n }],
      },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'settlement.identity')?.status).toBe('fail');
  });
});

describe('adversarial malformed receipts', () => {
  it('success:"false" (truthy string) is a mismatch, never coerced', () => {
    const base = gasPass();
    const r = reconcileReceipt({ ...base, bundler: { ...(base.bundler as object), success: 'false' } });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'bundler.success-boolean')?.status).toBe('fail');
  });

  it('bundler receipt for a different userOpHash is a mismatch', () => {
    const base = gasPass();
    const r = reconcileReceipt({ ...base, bundler: { ...(base.bundler as object), userOpHash: `0x${'99'.repeat(32)}` } });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'bundler.hash-match')?.status).toBe('fail');
  });

  it('negative bundler/chain cost is a mismatch', () => {
    const base = gasPass();
    const r1 = reconcileReceipt({ ...base, bundler: { ...(base.bundler as object), actualGasCost: -1n } });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'bundler.cost-nonnegative')?.status).toBe('fail');
    const r2 = reconcileReceipt({ ...base, chainReceipt: { ...base.chainReceipt, actualGasCostWei: '-5' } });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'chain.cost-nonnegative')?.status).toBe('fail');
  });

  it('garbage receipt status is a mismatch (chain and bundler)', () => {
    const base = gasPass();
    const r1 = reconcileReceipt({ ...base, chainReceipt: { ...base.chainReceipt, status: 'banana' } });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'chain-receipt.status-valid')?.status).toBe('fail');
    const bundler = base.bundler as { receipt: object };
    const r2 = reconcileReceipt({ ...base, bundler: { ...bundler, receipt: { ...bundler.receipt, status: 'garbage' } } });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'bundler.receipt-status-valid')?.status).toBe('fail');
  });

  it('bundler says success / chain says inner revert (and vice versa) is a mismatch', () => {
    const base = gasPass();
    const r1 = reconcileReceipt({ ...base, chainReceipt: { ...base.chainReceipt, success: false } });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'bundler-vs-chain.success')?.status).toBe('fail');
    const r2 = reconcileReceipt({
      ...base,
      submission: { ...base.submission, expectedSuccess: undefined },
      bundler: { ...(base.bundler as object), success: false },
    });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'bundler-vs-chain.success')?.status).toBe('fail');
  });

  it('bundler receipt status vs chain status disagreement is a mismatch', () => {
    const base = gasPass();
    const bundler = base.bundler as { receipt: object };
    const r = reconcileReceipt({ ...base, bundler: { ...bundler, receipt: { ...bundler.receipt, status: '0x0' } } });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'bundler-vs-chain.status')?.status).toBe('fail');
  });

  it('bundler success claim alone (no chain receipt) is inconclusive, never reconciled', () => {
    const base = gasPass();
    const r = reconcileReceipt({ ...base, chainReceipt: null });
    expect(r.verdict).toBe('inconclusive');
    expect(check(r, 'chain-receipt.present')?.status).toBe('unknown');
  });

  it('ambiguous timeout without a receipt is ambiguous; a later receipt resolves it', () => {
    const base = gasPass();
    const unresolved = reconcileReceipt({
      ...base,
      submission: { ...base.submission, outcome: 'timeout' },
      bundler: null,
      chainReceipt: null,
      accounting: null,
    });
    expect(unresolved.verdict).toBe('ambiguous');
    const resolved = reconcileReceipt({ ...base, submission: { ...base.submission, outcome: 'timeout' } });
    expect(resolved.verdict).toBe('reconciled');
    expect(check(resolved, 'submission.ambiguous-resolved')?.status).toBe('pass');
  });

  it('pending without a receipt is inconclusive; rejected with a receipt is a mismatch', () => {
    const base = gasPass();
    const pending = reconcileReceipt({ ...base, submission: { ...base.submission, outcome: 'pending' }, chainReceipt: null });
    expect(pending.verdict).toBe('inconclusive');
    const rejected = reconcileReceipt({ ...base, submission: { ...base.submission, outcome: 'rejected' } });
    expect(rejected.verdict).toBe('mismatch');
    expect(check(rejected, 'submission.outcome-vs-evidence')?.status).toBe('fail');
  });

  it('missing bundler logs / missing accounting (when required) are inconclusive', () => {
    const base = gasPass();
    const noBundlerLogs = reconcileReceipt({ ...base, bundler: { ...(base.bundler as object), logs: undefined } });
    expect(noBundlerLogs.verdict).toBe('inconclusive');
    expect(check(noBundlerLogs, 'bundler.logs-present')?.status).toBe('unknown');
    const noAccounting = reconcileReceipt({ ...base, accounting: null });
    expect(noAccounting.verdict).toBe('inconclusive');
    expect(check(noAccounting, 'accounting.present')?.status).toBe('unknown');
  });

  it('malformed top-level input does not throw and never reconciles', () => {
    const r = reconcileReceipt(null as never);
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'input.shape')?.status).toBe('fail');
  });
});

// Fix-all round 2026-12-16 (Sergeant 1): additive fail-closed checks.
// Every case below reconciled (or threw) before the fix.
describe('fix-all 2026-12-16 cross-source and contradiction checks', () => {
  it('M1: accounting settlement amounts differing from the SpendSettled log are a mismatch', () => {
    const base = gasPass();
    const r = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        // Internally consistent identity, but not the log's amounts.
        settlements: [{ userOpHash: USER_OP_HASH, mode: 0, actualGasCostWei: 999n, streamPortionWei: 0n, basePortionWei: 1_149n, postOpGasReserveCostWei: 150n }],
      },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'settlement.cross-source')?.status).toBe('fail');
  });

  it('M1: decoded QuotaReserved disagreeing with the raw QuotaReserved log is a mismatch', () => {
    const r = reconcileReceipt({
      submission: { kind: 'directTransaction', transactionHash: BUNDLE_TX, sender: SENDER, nonce: 5n, expectedReserveWei: 100n },
      chainReceipt: {
        transactionHash: BUNDLE_TX,
        status: 'success',
        events: [{ name: 'QuotaReserved', sender: SENDER, nonce: 5n, reservedWei: 100n, remainingWei: 900n }],
        logs: [{
          address: SPONSOR,
          topics: [QUOTA_RESERVED_TOPIC0, `0x${'0'.repeat(24)}${SENDER.slice(2).toLowerCase()}`, `0x${word(5n)}`],
          data: `0x${word(777n)}${word(223n)}`,
          transactionHash: BUNDLE_TX,
        }],
      },
      accounting: { quotaBeforeWei: 1_000n, quotaAfterWei: 900n },
    });
    expect(r.verdict).toBe('mismatch');
    expect(check(r, 'accounting.reserve-cross-source')?.status).toBe('fail');
  });

  it('M2: success/status/mode contradictions are mismatches', () => {
    const base = gasPass();
    // Chain success=true inside a reverted transaction.
    const r1 = reconcileReceipt({
      ...base,
      submission: { ...base.submission, expectedSuccess: undefined, expectedReceiptStatus: undefined },
      bundler: null,
      chainReceipt: { ...base.chainReceipt, status: 'reverted', success: true },
    });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'chain.success-status')?.status).toBe('fail');
    // Direct transaction: expectedSuccess=true but receipt reverted.
    const r2 = reconcileReceipt({
      submission: { kind: 'directTransaction', transactionHash: BUNDLE_TX, sender: SENDER, expectedSuccess: true },
      chainReceipt: {
        transactionHash: BUNDLE_TX,
        status: 'reverted',
        events: [{ name: 'QuotaReserved', sender: SENDER, reservedWei: 100n, remainingWei: 900n }],
      },
    });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'chain.success-expected-status')?.status).toBe('fail');
    // Settlement mode opReverted while chain success=true.
    const r3 = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        settlements: [{ ...(base.accounting?.settlements?.[0] as object), mode: 'opReverted' } as never],
      },
    });
    expect(r3.verdict).toBe('mismatch');
    expect(check(r3, 'settlement.mode-success')?.status).toBe('fail');
    // Sighting agreement (structural fix): receipt success=true but
    // the UserOperationEvent says the inner call reverted. First-
    // wins extraction used to drop the event sighting and reconcile.
    const r4 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        events: [{ name: 'UserOperationEvent', userOpHash: USER_OP_HASH, success: false, actualGasCostWei: 950n }],
      },
    });
    expect(r4.verdict).toBe('mismatch');
    expect(check(r4, 'chain.success-event-match')?.status).toBe('fail');
    // Receipt cost vs UserOperationEvent cost disagreement.
    const r5 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        events: [{ name: 'UserOperationEvent', userOpHash: USER_OP_HASH, success: true, actualGasCostWei: 951n }],
      },
    });
    expect(r5.verdict).toBe('mismatch');
    expect(check(r5, 'chain.cost-event-match')?.status).toBe('fail');
    // Two UserOperationEvents in one source, second contradicting
    // the first, are duplicate + contradictory evidence.
    const r6 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        success: undefined,
        actualGasCostWei: undefined,
        events: [
          { name: 'UserOperationEvent', userOpHash: USER_OP_HASH, success: true, actualGasCostWei: 950n },
          { name: 'UserOperationEvent', userOpHash: USER_OP_HASH, success: false, actualGasCostWei: 950n },
        ],
      },
    });
    expect(r6.verdict).toBe('mismatch');
    expect(check(r6, 'logs.event-duplicate')?.status).toBe('fail');
    expect(check(r6, 'chain.success-event-match')?.status).toBe('fail');
    // Agreeing sightings still reconcile (fixture verdict unchanged).
    const r7 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        events: [{ name: 'UserOperationEvent', userOpHash: USER_OP_HASH, success: true, actualGasCostWei: 950n }],
      },
    });
    expect(r7.verdict).toBe('reconciled');
  });

  it('M3: rejected/pending never reconcile, even with the chain-receipt requirement waived', () => {
    const rejected = reconcileReceipt({
      submission: { userOpHash: USER_OP_HASH, outcome: 'rejected' },
      options: { requirements: { chainReceipt: false } },
    });
    expect(rejected.verdict).toBe('mismatch');
    expect(check(rejected, 'submission.outcome-vs-evidence')?.status).toBe('fail');
    const pending = reconcileReceipt({
      submission: { userOpHash: USER_OP_HASH, outcome: 'pending' },
      options: { requirements: { chainReceipt: false } },
    });
    expect(pending.verdict).toBe('inconclusive');
    expect(check(pending, 'submission.pending-resolved')?.status).toBe('unknown');
  });

  it('M4: event/settlement transactionHash and settlement user must bind to the submission', () => {
    const foreignTx = `0x${'44'.repeat(32)}`;
    const base = gasPass();
    const r1 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        logs: undefined,
        events: [{ name: 'SpendSettled', userOpHash: USER_OP_HASH, user: SENDER, transactionHash: foreignTx, mode: 0, actualGasCostWei: 900n, streamPortionWei: 300n, basePortionWei: 750n, postOpGasReserveCostWei: 150n }],
      },
    });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'logs.event-transaction-hash-match')?.status).toBe('fail');
    const r2 = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        settlements: [{ ...(base.accounting?.settlements?.[0] as object), transactionHash: foreignTx } as never],
      },
    });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'settlement.transaction-hash-match')?.status).toBe('fail');
    const r3 = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        settlements: [{ ...(base.accounting?.settlements?.[0] as object), user: SPONSOR } as never],
      },
    });
    expect(r3.verdict).toBe('mismatch');
    expect(check(r3, 'settlement.user-match')?.status).toBe('fail');
  });

  it('L1: an empty-shell SpendSettled (no amounts) is inconclusive, never reconciled', () => {
    const base = gasPass();
    const r = reconcileReceipt({
      ...base,
      bundler: null,
      accounting: null,
      options: { requirements: { accounting: false, settlement: true } },
      chainReceipt: {
        transactionHash: BUNDLE_TX,
        status: 'success',
        success: true,
        events: [{ name: 'SpendSettled', userOpHash: USER_OP_HASH }],
      },
    });
    expect(r.verdict).toBe('inconclusive');
    expect(check(r, 'settlement.identity')?.status).toBe('unknown');
  });

  it('L2: garbage bundler log entries and garbage inner blockNumber are mismatches', () => {
    const base = gasPass();
    const r1 = reconcileReceipt({ ...base, bundler: { ...(base.bundler as object), logs: [123, 'garbage', null] } });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'bundler.logs-present')?.status).toBe('fail');
    const bundler = base.bundler as { receipt: object };
    const r2 = reconcileReceipt({
      ...base,
      bundler: { ...bundler, receipt: { ...bundler.receipt, blockNumber: 'garbage' } },
    });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'bundler.receipt-block-number')?.status).toBe('fail');
  });

  it('L3: removed:"true", garbage topic padding, >uint256 amounts, and fee conflict are mismatches', () => {
    const base = gasPass();
    const r1 = reconcileReceipt({
      ...base,
      chainReceipt: { ...base.chainReceipt, logs: [{ ...spendSettledLog, removed: 'true' }] },
    });
    expect(r1.verdict).toBe('mismatch');
    expect(check(r1, 'logs.integrity')?.status).toBe('fail');
    const r2 = reconcileReceipt({
      ...base,
      chainReceipt: {
        ...base.chainReceipt,
        logs: [{
          ...spendSettledLog,
          topics: [SPEND_SETTLED_TOPIC0, `0x${'33'.repeat(32)}`, `0x${'ff'.repeat(12)}${SENDER.slice(2).toLowerCase()}`, USER_OP_HASH],
        }],
      },
    });
    expect(r2.verdict).toBe('mismatch');
    expect(check(r2, 'logs.event-field-format')?.status).toBe('fail');
    const huge = 1n << 300n;
    const r3 = reconcileReceipt({
      ...base,
      accounting: {
        ...base.accounting,
        settlements: [{ userOpHash: USER_OP_HASH, mode: 0, actualGasCostWei: huge, streamPortionWei: 0n, basePortionWei: huge + 150n, postOpGasReserveCostWei: 150n }],
      },
    });
    expect(r3.verdict).toBe('mismatch');
    expect(check(r3, 'settlement.cost-nonnegative')?.status).toBe('fail');
    const r4 = reconcileReceipt({
      ...base,
      chainReceipt: { ...base.chainReceipt, feeWei: 500n },
      accounting: { ...base.accounting, feeWei: 999n },
    });
    expect(r4.verdict).toBe('mismatch');
    expect(check(r4, 'accounting.fee-conflict')?.status).toBe('fail');
  });
});
