/**
 * status-integrity.test.ts — Round 21 settlement/inclusion record
 * integrity. Before this round, `getSpendSettlement` accepted a
 * removed (reorged), foreign-emitter, pending, negative-amount,
 * short-policyId, non-reconciling SpendSettled log and returned it as
 * fact (first of duplicates wins), and `waitForUserOperation`'s log
 * path reported `included` for a log naming a DIFFERENT userOpHash
 * with negative nonce/cost and a null tx hash, fabricating the block
 * number from the scan. Inclusion/settlement evidence must now name
 * this hash, come from the queried contract, be mined, carry uint256
 * fields, reconcile (stream + base == actual + reserve), and be
 * unambiguous; a settlement attaches only when the EntryPoint says
 * the configured paymaster sponsored the op and the settlement user
 * is the op sender.
 */
import { describe, expect, it } from 'vitest';
import type { Hex } from 'viem';
import { getSpendSettlement, waitForUserOperation } from '../src/status.js';
import type { GasPassInspector } from '../src/inspection.js';

const HASH = `0x${'22'.repeat(32)}` as Hex;
const OTHER_HASH = `0x${'33'.repeat(32)}` as Hex;
const POLICY_ID = `0x${'11'.repeat(32)}` as Hex;
const TX = `0x${'55'.repeat(32)}` as Hex;
const USER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
const OTHER_USER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' as const;
const PAYMASTER = '0x00000000000000000000000000000000000000aa' as const;
const ENTRY_POINT = '0x00000000000000000000000000000000000000bb' as const;

function settlementLog(over: Record<string, unknown> = {}, argsOver: Record<string, unknown> = {}) {
  return {
    address: PAYMASTER,
    removed: false,
    blockNumber: 100n,
    transactionHash: TX,
    args: {
      policyId: POLICY_ID,
      user: USER,
      userOpHash: HASH,
      mode: 0,
      actualGasCost: 1_000_000n,
      streamPortion: 250_000n,
      basePortion: 800_000n,
      postOpGasReserveCost: 50_000n,
      ...argsOver,
    },
    ...over,
  };
}

function inclusionLog(over: Record<string, unknown> = {}, argsOver: Record<string, unknown> = {}) {
  return {
    address: ENTRY_POINT,
    removed: false,
    blockNumber: 100n,
    transactionHash: TX,
    args: {
      userOpHash: HASH,
      sender: USER,
      paymaster: PAYMASTER,
      nonce: 7n,
      success: true,
      actualGasCost: 1_050_000n,
      actualGasUsed: 900_000n,
      ...argsOver,
    },
    ...over,
  };
}

/** Inspector whose getLogs answers by queried contract address. */
function inspector(settlementLogs: unknown[], inclusionLogs: unknown[] = []) {
  return {
    config: {
      paymasterAddress: PAYMASTER,
      entryPointAddress: ENTRY_POINT,
      pollTimeoutMs: 1_000,
      pollIntervalMs: 10,
    },
    client: {
      getBlockNumber: async () => 100n,
      getLogs: async (params: { address: string }) =>
        params.address.toLowerCase() === PAYMASTER ? settlementLogs : inclusionLogs,
    },
  } as unknown as GasPassInspector;
}

describe('Round 21 — settlement record integrity', () => {
  it('non-reconciling split is refused, not returned as a settlement', async () => {
    await expect(
      getSpendSettlement(inspector([settlementLog({}, { basePortion: 1n })]), HASH, 0n),
    ).rejects.toThrow(/not a reconciled GasPass settlement/);
  });

  it('removed, foreign-emitter and pending settlement logs are refused', async () => {
    await expect(
      getSpendSettlement(inspector([settlementLog({ removed: true })]), HASH, 0n),
    ).rejects.toThrow(/removed\/reorged/);
    await expect(
      getSpendSettlement(inspector([settlementLog({ address: OTHER_USER })]), HASH, 0n),
    ).rejects.toThrow(/emitted by/);
    await expect(
      getSpendSettlement(
        inspector([settlementLog({ blockNumber: null, transactionHash: null })]),
        HASH,
        0n,
      ),
    ).rejects.toThrow(/blockNumber/);
    await expect(
      getSpendSettlement(inspector([settlementLog({ blockNumber: 5n })]), HASH, 10n, 20n),
    ).rejects.toThrow(/outside scanned range/);
  });

  it('negative / above-uint256 amounts and short policyId are refused', async () => {
    await expect(
      getSpendSettlement(
        inspector([settlementLog({}, { streamPortion: -1n, basePortion: 1_050_001n })]),
        HASH,
        0n,
      ),
    ).rejects.toThrow(/uint256 out of range/);
    await expect(
      getSpendSettlement(
        inspector([settlementLog({}, { actualGasCost: 1n << 256n })]),
        HASH,
        0n,
      ),
    ).rejects.toThrow(/uint256 out of range/);
    await expect(
      getSpendSettlement(inspector([settlementLog({}, { policyId: '0x1234' })]), HASH, 0n),
    ).rejects.toThrow(/expected bytes32/);
  });

  it('distinct duplicate settlements refuse; identical RPC duplicates dedupe', async () => {
    const a = settlementLog();
    const b = settlementLog(
      { transactionHash: `0x${'66'.repeat(32)}` },
      { streamPortion: 0n, basePortion: 1_050_000n },
    );
    await expect(getSpendSettlement(inspector([a, b]), HASH, 0n)).rejects.toThrow(
      /multiple distinct settlements/,
    );
    const s = await getSpendSettlement(inspector([a, settlementLog()]), HASH, 0n);
    expect(s?.basePortion).toBe(800_000n);
    expect(s?.blockNumber).toBe(100n);
  });
});

describe('Round 21 — inclusion record integrity', () => {
  it('mismatched-hash, removed and negative inclusion logs never read as included', async () => {
    const opts = { fromBlock: 0n, timeoutMs: 1_000, pollIntervalMs: 10 };
    await expect(
      waitForUserOperation(inspector([], [inclusionLog({}, { userOpHash: OTHER_HASH })]), HASH, opts),
    ).rejects.toThrow(/does not match the requested hash/);
    await expect(
      waitForUserOperation(inspector([], [inclusionLog({ removed: true })]), HASH, opts),
    ).rejects.toThrow(/removed\/reorged/);
    await expect(
      waitForUserOperation(
        inspector([], [inclusionLog({ transactionHash: null }, { nonce: -1n, actualGasCost: -5n })]),
        HASH,
        opts,
      ),
    ).rejects.toThrow(/transactionHash|uint256 out of range/);
    await expect(
      waitForUserOperation(
        inspector([], [inclusionLog(), inclusionLog({}, { success: false })]),
        HASH,
        opts,
      ),
    ).rejects.toThrow(/multiple distinct inclusions/);
  });

  it('valid inclusion attaches settlement only for the configured paymaster + sender', async () => {
    const opts = { fromBlock: 0n, timeoutMs: 1_000, pollIntervalMs: 10 };
    const ok = await waitForUserOperation(
      inspector([settlementLog()], [inclusionLog()]),
      HASH,
      opts,
    );
    expect(ok.status).toBe('included');
    expect(ok.settlementFound).toBe(true);
    expect(ok.basePortion).toBe(800_000n);
    expect(ok.transactionHash).toBe(TX);

    // EntryPoint says a different paymaster sponsored it: the same-hash
    // GasPass settlement record is foreign evidence, never attached.
    const foreign = await waitForUserOperation(
      inspector([settlementLog()], [inclusionLog({}, { paymaster: OTHER_USER })]),
      HASH,
      opts,
    );
    expect(foreign.status).toBe('included');
    expect(foreign.settlementFound).toBe(false);
    expect(foreign.basePortion).toBeNull();

    // Settlement naming a different user than the sender refuses.
    await expect(
      waitForUserOperation(
        inspector([settlementLog({}, { user: OTHER_USER })], [inclusionLog()]),
        HASH,
        opts,
      ),
    ).rejects.toThrow(/does not match UserOperationEvent sender/);
  });

  it('unknown / null wait options are refused instead of silently defaulted', async () => {
    await expect(
      waitForUserOperation(inspector([], []), HASH, { typoTimeoutMs: 5 } as never),
    ).rejects.toThrow(/unknown option/);
    await expect(waitForUserOperation(inspector([], []), HASH, null as never)).rejects.toThrow(
      /options must be an object/,
    );
    await expect(getSpendSettlement(null as never, HASH)).rejects.toThrow(
      /expects a GasPassInspector/,
    );
  });
});
