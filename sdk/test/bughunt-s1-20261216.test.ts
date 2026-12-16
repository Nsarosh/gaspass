/**
 * bughunt-s1-20261216.test.ts — Sergeant 1 bug-hunt round 2026-12-16.
 *
 * Two false-pass classes, both proven against HEAD 2943606 before the fix:
 *
 * 1. Bundler zero hash: `sendUserOperation` returned the zero bytes32 as
 *    a successful submission hash, and a receipt whose transactionHash
 *    was zero read as landed. Every bytes32 the bundler client parses
 *    is a hash; the zero hash names no op/block/transaction that can
 *    exist, so it is now rejected (ambiguous on the send path, never a
 *    success).
 *
 * 2. Null never silently defaults: config.ts established the rule today
 *    (`chainId: null` must not fall through `??` to Atlantic), but the
 *    same `??`-default pattern survived in the bundler, ERC-7677
 *    handler, EIP-5792 builder, forecast/optimizer, inspector, agent
 *    grant, native doctor, reservation, status wait, and policy
 *    enumeration. Only `undefined` defaults now; null reaches each
 *    validator and throws.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import {
  BundlerClient,
  GasPassInspector,
  GasPassReservationClient,
  buildAgentScopedGrant,
  buildSponsoredSendCallsParams,
  createPaymasterRpcHandler,
  fetchNativeDoctorReads,
  forecastSponsorshipRunway,
  listPolicyIds,
  optimizeSponsorshipPolicy,
  registerAgentIdentity,
  waitForUserOperation,
  type BundlerUserOperation,
} from '../src/index.js';
import {
  MOCK_ENTRY_POINT,
  MOCK_USER_OP_HASH,
  mockReceiptResult,
  startMockBundler,
  type MockBundler,
} from './fixtures/mock-bundler.js';

const EP = MOCK_ENTRY_POINT as Address;
const HASH = MOCK_USER_OP_HASH as Hex;
const ZERO32 = `0x${'00'.repeat(32)}` as Hex;
const ADDR = '0x1111111111111111111111111111111111111111' as Address;
const ADDR2 = '0x2222222222222222222222222222222222222222' as Address;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;

const OP: BundlerUserOperation = {
  sender: ADDR,
  nonce: '0x0',
  callData: '0x',
  callGasLimit: '0x186a0',
  verificationGasLimit: '0x186a0',
  preVerificationGas: '0xc350',
  maxFeePerGas: '0x3b9aca00',
  maxPriorityFeePerGas: '0x3b9aca00',
  paymaster: ADDR2,
  paymasterVerificationGasLimit: '0x493e0',
  paymasterPostOpGasLimit: '0x9eb10',
  paymasterData: '0x',
  signature: '0x',
};

let bundler: MockBundler | undefined;
afterEach(async () => {
  await bundler?.close();
  bundler = undefined;
});

describe('bundler zero hash is never a success (bug-hunt 2026-12-16)', () => {
  it('sendUserOperation answering the zero hash is ambiguous, not success', async () => {
    bundler = await startMockBundler({
      eth_sendUserOperation: () => ({ result: ZERO32 }),
    });
    const client = new BundlerClient(bundler.url);
    const err = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/zero userOpHash hash/);
    expect((err as { ambiguousSubmission?: boolean }).ambiguousSubmission).toBe(true);
  });

  it('receipt with a zero transactionHash is refused, not landed', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationReceipt: () => ({
        result: mockReceiptResult({
          receipt: {
            transactionHash: ZERO32,
            blockNumber: '0x10',
            status: '0x1',
            gasUsed: '0x5208',
          },
        }),
      }),
    });
    const client = new BundlerClient(bundler.url);
    await expect(client.getUserOperationReceipt(HASH)).rejects.toThrow(
      /zero receipt\.transactionHash hash/,
    );
  });

  it('by-hash inclusion evidence with a zero blockHash is refused', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationByHash: () => ({
        result: {
          userOperation: {
            sender: ADDR,
            nonce: '0x0',
            callData: '0x',
            callGasLimit: '0x186a0',
            verificationGasLimit: '0x186a0',
            preVerificationGas: '0xc350',
            maxFeePerGas: '0x3b9aca00',
            maxPriorityFeePerGas: '0x3b9aca00',
            signature: '0x',
          },
          entryPoint: EP,
          blockNumber: '0x10',
          blockHash: ZERO32,
          transactionHash: `0x${'cd'.repeat(32)}`,
        },
      }),
    });
    const client = new BundlerClient(bundler.url);
    await expect(client.getUserOperationByHash(HASH)).rejects.toThrow(/zero blockHash hash/);
  });
});

describe('null never silently defaults (bug-hunt 2026-12-16)', () => {
  it('bundler request timeout and poll options refuse null', async () => {
    expect(
      () => new BundlerClient('http://127.0.0.1:3000', { requestTimeoutMs: null as never }),
    ).toThrow(/requestTimeoutMs/);
    const client = new BundlerClient('http://127.0.0.1:3000');
    await expect(
      client.waitForUserOperationReceipt(HASH, 1_000, 10, { maxPollMs: null as never }),
    ).rejects.toThrow(/maxPollMs/);
    await expect(
      client.waitForUserOperationReceipt(HASH, 1_000, 10, {
        backoffMultiplier: null as never,
      }),
    ).rejects.toThrow(/backoffMultiplier/);
    // Undefined still defaults.
    expect(new BundlerClient('http://127.0.0.1:3000')).toBeInstanceOf(BundlerClient);
  });

  it('ERC-7677 handler config refuses null chain/entrypoint/window/gas', () => {
    const base = { paymasterAddress: ADDR, policyId: POLICY_ID };
    expect(() => createPaymasterRpcHandler({ ...base, chainId: null as never })).toThrow(
      /chainId/,
    );
    expect(
      () => createPaymasterRpcHandler({ ...base, entryPointAddress: null as never }),
    ).toThrow(/entryPointAddress/);
    expect(
      () => createPaymasterRpcHandler({ ...base, validityWindowSeconds: null as never }),
    ).toThrow(/validityWindowSeconds/);
    expect(
      () =>
        createPaymasterRpcHandler({
          ...base,
          paymasterVerificationGasLimit: null as never,
        }),
    ).toThrow(/paymasterVerificationGasLimit/);
    expect(
      () => createPaymasterRpcHandler({ ...base, paymasterPostOpGasLimit: null as never }),
    ).toThrow(/paymasterPostOpGasLimit/);
    expect(typeof createPaymasterRpcHandler(base)).toBe('function');
  });

  it('EIP-5792 builder refuses null chainId instead of re-pointing at Atlantic', () => {
    const base = {
      from: ADDR,
      calls: [{ to: ADDR2, data: '0xa444f5e9' as Hex }],
      paymasterServiceUrl: 'https://example.com/pm',
    };
    expect(() => buildSponsoredSendCallsParams({ ...base, chainId: null as never })).toThrow(
      /chainId/,
    );
    // Undefined still defaults to Atlantic (688689 = 0xa8231).
    expect(buildSponsoredSendCallsParams(base).chainId).toBe('0xa8231');
  });

  it('forecast refuses null samples / alert thresholds', () => {
    const base = { availableWei: 1_000n, nowSeconds: 1_700_000_000n };
    expect(() => forecastSponsorshipRunway({ ...base, samples: null as never })).toThrow(
      /samples must be an array/,
    );
    expect(
      () => forecastSponsorshipRunway({ ...base, alertThresholdsBps: null as never }),
    ).toThrow(/alertThresholdsBps/);
    expect(forecastSponsorshipRunway(base).status).toBe('unknown');
  });

  it('policy optimizer refuses null bps options', () => {
    const base = {
      current: {},
      availableWei: 1_000n,
      nowSeconds: 1_700_000_000n,
    };
    expect(() => optimizeSponsorshipPolicy({ ...base, headroomBps: null as never })).toThrow(
      /headroomBps/,
    );
    expect(
      () => optimizeSponsorshipPolicy({ ...base, bindingRejectionBps: null as never }),
    ).toThrow(/bindingRejectionBps/);
  });

  it('inspector refuses null chainId and null polling values', () => {
    expect(
      () => new GasPassInspector({ registryAddress: ADDR, chainId: null as never }),
    ).toThrow(/chainId/);
    expect(
      () =>
        new GasPassInspector({
          registryAddress: ADDR,
          polling: { intervalMs: null as never },
        }),
    ).toThrow(/polling/);
    expect(
      () =>
        new GasPassInspector({
          registryAddress: ADDR,
          polling: { timeoutMs: null as never },
        }),
    ).toThrow(/polling/);
  });

  it('agent grant refuses null chainId / entryPoint instead of defaulting identity', () => {
    const NOW = 1_798_761_600n;
    const EXPIRY = NOW + 30n * 86_400n;
    const BUDGET = 50_000_000_000_000_000n;
    const grant = (overrides: Record<string, unknown>) =>
      buildAgentScopedGrant({
        identity: registerAgentIdentity({
          agentId: 'research-agent-1',
          agentAddress: '0x3333333333333333333333333333333333333333' as Address,
          sponsorAddress: ADDR,
          operatorAddress: ADDR2,
        }),
        policyId: POLICY_ID,
        scopedAuthorizationAddress: '0x6666666666666666666666666666666666666666' as Address,
        paymasterAddress: '0x5555555555555555555555555555555555555555' as Address,
        target: '0x4444444444444444444444444444444444444444' as Address,
        selector: '0xa444f5e9' as Hex,
        maxCostWei: BUDGET,
        nonce: 1n,
        expiry: EXPIRY,
        nowSeconds: NOW,
        envelope: {
          sponsorAddress: ADDR,
          allowedTargets: ['0x4444444444444444444444444444444444444444' as Address],
          allowedSelectors: ['0xa444f5e9' as Hex],
          maxCumulativeBudgetWei: BUDGET,
          maxSpendPerTxWei: BUDGET,
          dailySpendLimitWei: BUDGET,
          dailyTxLimit: 20n,
          txCountCap: 500n,
          maxExpiry: EXPIRY,
        },
        ...overrides,
      } as never);
    expect(() => grant({ chainId: null })).toThrow(/chainId/);
    expect(() => grant({ entryPointAddress: null })).toThrow(/entryPointAddress/);
    expect(grant({}).domain.chainId).toBe(688689);
  });

  it('native doctor fetch refuses null timeoutMs', async () => {
    await expect(
      fetchNativeDoctorReads({
        client: {} as never,
        sponsor: ADDR,
        sender: ADDR2,
        target: '0x3333333333333333333333333333333333333333' as Address,
        gasLimit: 100_000n,
        maxFeePerGasWei: 1_000_000_000n,
        timeoutMs: null as never,
      }),
    ).rejects.toThrow(/timeoutMs/);
  });

  it('reservation client refuses null defaultTtlSeconds', () => {
    expect(
      () =>
        new GasPassReservationClient({
          publicClient: { readContract: async () => undefined } as never,
          walletClient: { writeContract: async () => HASH } as never,
          reservationAddress: ADDR,
          policyId: POLICY_ID,
          accountAddress: ADDR2,
          defaultTtlSeconds: null as never,
        }),
    ).toThrow(/defaultTtlSeconds/);
  });

  it('status wait refuses null timeout/poll instead of using inspector defaults', async () => {
    const inspector = {
      config: { pollTimeoutMs: 1_000, pollIntervalMs: 10, bundlerUrl: undefined },
      client: {},
    } as never;
    await expect(waitForUserOperation(inspector, HASH, { timeoutMs: null as never })).rejects.toThrow(
      /timeoutMs/,
    );
    await expect(
      waitForUserOperation(inspector, HASH, { pollIntervalMs: null as never }),
    ).rejects.toThrow(/pollIntervalMs|timeoutMs/);
  });

  it('policy enumeration refuses null maxPolicies', async () => {
    await expect(
      listPolicyIds({} as never, ADDR, { maxPolicies: null as never }),
    ).rejects.toThrow(/maxPolicies/);
  });
});
