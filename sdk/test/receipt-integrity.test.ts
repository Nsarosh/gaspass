/**
 * receipt-integrity.test.ts — Round 22.
 *
 * Every SDK write path (activate, reservation writes, stream
 * checkpoint, activation steps + funding transfer) previously treated
 * any receipt whose status was not exactly 'reverted' as success.
 * A garbage/pending/missing status, a receipt for a different
 * transaction, or a receipt targeting another contract therefore
 * counted as a landed transaction. These tests pin the fail-closed
 * replacement: assertMinedReceipt + assertTransactionHash, wired
 * into all five write sites (stream checkpoint exercised end to end
 * here with fake clients; the other sites share the same helper).
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem';
import { checkpointLinkedStream } from '../src/stream.js';
import { assertMinedReceipt, assertTransactionHash } from '../src/validation.js';
import { ValidationError } from '../src/errors.js';

const HASH = `0x${'ab'.repeat(32)}` as Hash;
const OTHER_HASH = `0x${'cd'.repeat(32)}` as Hash;
const TO = '0x1111111111111111111111111111111111111111' as Address;
const OTHER_TO = '0x2222222222222222222222222222222222222222' as Address;

describe('assertMinedReceipt', () => {
  it('accepts a well-formed success receipt (full and minimal shapes)', () => {
    expect(
      assertMinedReceipt(
        { status: 'success', transactionHash: HASH, to: TO, gasUsed: 21_000n, effectiveGasPrice: 1n, blockNumber: 7n },
        { hash: HASH, to: TO, label: 'x' },
      ),
    ).toBe('success');
    // Minimal custom-client receipt: absent optional fields tolerated.
    expect(assertMinedReceipt({ status: 'success' }, { hash: HASH, to: TO, label: 'x' })).toBe('success');
    // Case-insensitive hash/target identity.
    expect(
      assertMinedReceipt(
        { status: 'success', transactionHash: HASH.toUpperCase().replace('0X', '0x'), to: TO },
        { hash: HASH, to: TO, label: 'x' },
      ),
    ).toBe('success');
  });

  it('returns reverted (caller throws its typed error), still identity-checked', () => {
    expect(assertMinedReceipt({ status: 'reverted', transactionHash: HASH, to: TO }, { hash: HASH, to: TO, label: 'x' })).toBe('reverted');
    expect(() =>
      assertMinedReceipt({ status: 'reverted', transactionHash: OTHER_HASH }, { hash: HASH, label: 'x' }),
    ).toThrow(ValidationError);
  });

  it.each([
    ['missing status', { transactionHash: HASH }],
    ['garbage status', { status: 'garbage', transactionHash: HASH }],
    ['pending status', { status: 'pending', transactionHash: HASH }],
    ['raw hex status', { status: '0x1', transactionHash: HASH }],
    ['numeric status', { status: 1, transactionHash: HASH }],
    ['null receipt', null],
    ['array receipt', []],
    ['string receipt', 'success'],
  ])('refuses %s instead of counting it as landed', (_name, receipt) => {
    expect(() => assertMinedReceipt(receipt, { hash: HASH, to: TO, label: 'x' })).toThrow(ValidationError);
  });

  it('refuses a receipt for a different transaction or target', () => {
    expect(() =>
      assertMinedReceipt({ status: 'success', transactionHash: OTHER_HASH, to: TO }, { hash: HASH, to: TO, label: 'x' }),
    ).toThrow(/not the transaction that was sent/);
    expect(() =>
      assertMinedReceipt({ status: 'success', transactionHash: HASH, to: OTHER_TO }, { hash: HASH, to: TO, label: 'x' }),
    ).toThrow(/does not match the expected contract/);
    expect(() =>
      assertMinedReceipt({ status: 'success', transactionHash: HASH, to: null }, { hash: HASH, to: TO, label: 'x' }),
    ).toThrow(/contract-creation/);
    expect(() =>
      assertMinedReceipt({ status: 'success', transactionHash: '0x1234' }, { hash: HASH, label: 'x' }),
    ).toThrow(ValidationError);
  });

  it('refuses non-bigint / negative gas fields (fee arithmetic inputs)', () => {
    for (const receipt of [
      { status: 'success', gasUsed: '21000' },
      { status: 'success', gasUsed: 21_000 },
      { status: 'success', gasUsed: -1n },
      { status: 'success', effectiveGasPrice: -5n },
      { status: 'success', blockNumber: 1.5 },
    ]) {
      expect(() => assertMinedReceipt(receipt, { hash: HASH, label: 'x' })).toThrow(ValidationError);
    }
  });
});

describe('assertTransactionHash', () => {
  it('accepts bytes32, refuses anything else a wallet might return', () => {
    expect(assertTransactionHash(HASH)).toBe(HASH);
    for (const bad of ['0x1234', '', null, undefined, 42, `0x${'zz'.repeat(32)}`]) {
      expect(() => assertTransactionHash(bad)).toThrow(ValidationError);
    }
  });
});

describe('checkpointLinkedStream receipt integrity (end to end, fake clients)', () => {
  const STREAM_ID = `0x${'33'.repeat(32)}` as Hex;
  const POLICY_ID = `0x${'44'.repeat(32)}` as Hex;
  const PAYMASTER = '0x3333333333333333333333333333333333333333' as Address;
  const CONTROLLER = '0x4444444444444444444444444444444444444444' as Address;
  const ACCOUNT = '0x5555555555555555555555555555555555555555' as Address;
  const REGISTRY = '0x7777777777777777777777777777777777777777' as Address;

  function clients(receipt: unknown, hash: unknown = HASH) {
    const publicClient = {
      getChainId: async () => 688689,
      getCode: async () => '0x6000',
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === 'registry'
          ? REGISTRY
          : functionName === 'streamOf'
          ? STREAM_ID
          : functionName === 'getStream'
            ? {
                // Identity read-back (aro-improve S1): the mined
                // checkpoint must read back as this policy/user's
                // stream with a materialised checkpoint.
                policyId: POLICY_ID,
                user: ACCOUNT,
                accrualRatePerSecond: 10n,
                cap: 1_000n,
                startTime: 1_700_000_000n,
                endTime: 1_800_000_000n,
                spent: 0n,
                paused: false,
                cancelled: false,
                pausedAt: 0n,
                totalPaused: 0n,
                accruedCheckpoint: 500n,
                checkpointAt: 1_750_000_000n,
              }
            : CONTROLLER,
      waitForTransactionReceipt: async () => receipt,
    } as unknown as PublicClient;
    const walletClient = {
      account: { address: ACCOUNT },
      chain: undefined,
      getChainId: async () => 688689,
      writeContract: async () => hash,
    } as unknown as WalletClient;
    return { publicClient, walletClient, paymasterAddress: PAYMASTER, policyId: POLICY_ID, accountAddress: ACCOUNT };
  }

  it('checkpoints on a trustworthy success receipt', async () => {
    const out = await checkpointLinkedStream(
      clients({ status: 'success', transactionHash: HASH, to: CONTROLLER, gasUsed: 50_000n }),
    );
    expect(out.checkpointed).toBe(true);
    expect(out.hash).toBe(HASH);
  });

  it('refuses to proceed on a garbage-status receipt (previously counted as checkpointed)', async () => {
    await expect(
      checkpointLinkedStream(clients({ status: 'garbage', transactionHash: HASH, to: CONTROLLER })),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a foreign receipt (different hash / different target)', async () => {
    await expect(
      checkpointLinkedStream(clients({ status: 'success', transactionHash: OTHER_HASH, to: CONTROLLER })),
    ).rejects.toThrow(/not the transaction that was sent/);
    await expect(
      checkpointLinkedStream(clients({ status: 'success', transactionHash: HASH, to: OTHER_TO })),
    ).rejects.toThrow(/does not match the expected contract/);
  });

  it('refuses a malformed hash returned by the wallet write', async () => {
    await expect(
      checkpointLinkedStream(clients({ status: 'success' }, '0xnotahash')),
    ).rejects.toThrow(ValidationError);
  });
});
