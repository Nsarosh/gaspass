/**
 * bundler-identity.test.ts — 10H R3 S3: ERC-7769 bundler identity
 * (eth_chainId + eth_supportedEntryPoints) and eth_getUserOperationByHash
 * against the LOCAL mock bundler fixture. No live bundler exists for
 * Pharos Atlantic and none was contacted; these prove client-side
 * parsing and wrong-chain refusal only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import { BundlerClient } from '../src/bundler.js';
import { BundlerError, ConfigurationError } from '../src/errors.js';
import {
  MOCK_ENTRY_POINT,
  MOCK_TX_HASH,
  MOCK_USER_OP_HASH,
  startMockBundler,
  type MockBundler,
} from './fixtures/mock-bundler.js';

const EP = MOCK_ENTRY_POINT as Address;
const HASH = MOCK_USER_OP_HASH as Hex;
const ATLANTIC = 688689;

let bundler: MockBundler | undefined;
afterEach(async () => {
  await bundler?.close();
  bundler = undefined;
});

const flatOp = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  sender: '0x1111111111111111111111111111111111111111',
  nonce: '0x2a',
  callData: '0xdeadbeef',
  callGasLimit: '0x186a0',
  verificationGasLimit: '0x186a0',
  preVerificationGas: '0xc350',
  maxFeePerGas: '0x3b9aca00',
  maxPriorityFeePerGas: '0x3b9aca00',
  paymaster: '0x2222222222222222222222222222222222222222',
  paymasterVerificationGasLimit: '0x493e0',
  paymasterPostOpGasLimit: '0x9eb10',
  paymasterData: `0x${'00'.repeat(64)}`,
  signature: `0x${'11'.repeat(65)}`,
  entryPoint: MOCK_ENTRY_POINT,
  blockNumber: '0x10',
  blockHash: `0x${'ef'.repeat(32)}`,
  transactionHash: MOCK_TX_HASH,
  ...overrides,
});

describe('bundler identity (ERC-7769 eth_chainId)', () => {
  it('chainId parses the hex quantity', async () => {
    bundler = await startMockBundler({
      eth_chainId: () => ({ result: `0x${ATLANTIC.toString(16)}` }),
    });
    await expect(new BundlerClient(bundler.url).chainId()).resolves.toBe(ATLANTIC);
  });

  it('assertIdentity passes on matching chain + EntryPoint', async () => {
    bundler = await startMockBundler({
      eth_chainId: () => ({ result: `0x${ATLANTIC.toString(16)}` }),
      eth_supportedEntryPoints: () => ({ result: [MOCK_ENTRY_POINT] }),
    });
    await expect(
      new BundlerClient(bundler.url).assertIdentity({ chainId: ATLANTIC, entryPoint: EP }),
    ).resolves.toBeUndefined();
  });

  it('assertIdentity refuses a wrong-chain bundler even though it lists the canonical EntryPoint', async () => {
    // The canonical EntryPoint v0.7 address is identical on every chain:
    // a Pacific-mainnet (1672) bundler passes the old EntryPoint-only check.
    bundler = await startMockBundler({
      eth_chainId: () => ({ result: '0x688' }), // 1672
      eth_supportedEntryPoints: () => ({ result: [MOCK_ENTRY_POINT] }),
    });
    await expect(
      new BundlerClient(bundler.url).assertIdentity({ chainId: ATLANTIC, entryPoint: EP }),
    ).rejects.toThrowError(/chain ID 1672.*expects 688689/s);
    await expect(
      new BundlerClient(bundler.url).assertIdentity({ chainId: ATLANTIC, entryPoint: EP }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    // Chain is checked first: supportedEntryPoints was never needed.
    expect(bundler.requests.map((r) => r.method)).not.toContain('eth_supportedEntryPoints');
  });

  it('assertIdentity refuses a right-chain bundler without our EntryPoint', async () => {
    bundler = await startMockBundler({
      eth_chainId: () => ({ result: `0x${ATLANTIC.toString(16)}` }),
      eth_supportedEntryPoints: () => ({
        result: ['0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789'],
      }),
    });
    await expect(
      new BundlerClient(bundler.url).assertIdentity({ chainId: ATLANTIC, entryPoint: EP }),
    ).rejects.toThrowError(/does not list EntryPoint/);
  });

  it('chainId rejects malformed quantities', async () => {
    bundler = await startMockBundler({ eth_chainId: () => ({ result: '688689' }) });
    await expect(new BundlerClient(bundler.url).chainId()).rejects.toBeInstanceOf(BundlerError);
  });
});

describe('eth_getUserOperationByHash (ERC-7769)', () => {
  it('parses an included op (flat ERC-7769 shape) into bigints', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({ result: flatOp() }),
    });
    const found = await new BundlerClient(bundler.url).getUserOperationByHash(HASH);
    expect(found?.userOperation.nonce).toBe(42n);
    expect(found?.userOperation.paymaster).toBe('0x2222222222222222222222222222222222222222');
    expect(found?.blockNumber).toBe(16n);
    expect(found?.transactionHash).toBe(MOCK_TX_HASH);
    expect(bundler.requests[0]?.params).toEqual([HASH]);
  });

  it('parses a pending op with null block fields', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({
        result: flatOp({ blockNumber: null, blockHash: null, transactionHash: null }),
      }),
    });
    const found = await new BundlerClient(bundler.url).getUserOperationByHash(HASH);
    expect(found?.blockNumber).toBeNull();
    expect(found?.transactionHash).toBeNull();
  });

  it('returns null for an unknown hash', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({ result: null }),
    });
    await expect(new BundlerClient(bundler.url).getUserOperationByHash(HASH)).resolves.toBeNull();
  });

  it('rejects a partial paymaster group', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({
        result: flatOp({ paymasterData: undefined }),
      }),
    });
    await expect(new BundlerClient(bundler.url).getUserOperationByHash(HASH)).rejects.toThrowError(
      /partial paymaster group/,
    );
  });

  it('rejects factory without factoryData and odd-length bytes', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({
        result: flatOp({ factory: '0x3333333333333333333333333333333333333333' }),
      }),
    });
    await expect(new BundlerClient(bundler.url).getUserOperationByHash(HASH)).rejects.toThrowError(
      /factory\/factoryData/,
    );
    await bundler.close();
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({ result: flatOp({ callData: '0xabc' }) }),
    });
    await expect(new BundlerClient(bundler.url).getUserOperationByHash(HASH)).rejects.toBeInstanceOf(
      BundlerError,
    );
  });
});
