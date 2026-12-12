/**
 * integrity-s2.test.ts — S2 integrity hunt (2026-12-12).
 *
 * Regression tests for fail-closed gaps in the same classes earlier
 * rounds closed elsewhere (R18 zero policyId, R25 typo-key guard):
 * 1. wallet_sendCalls zero policyId (direct + context) — checked and
 *    already refused downstream in buildPaymasterServiceCapability;
 *    pinned here so the guard cannot regress silently.
 * 2. parseApplicationRegistration accepted a zero policyId, so a
 *    hand-edited registration file could silently rebind an app to
 *    the zero policy while every address field was non-zero-checked.
 * 3. activateSponsorshipOnce / registerApplication accepted a zero
 *    policyId and relied solely on an RPC/inspector existence read —
 *    a lying RPC answering "exists" would bind funding/registration
 *    to the zero policy.
 * 4. simulatePolicy silently dropped unknown option keys: a typo'd
 *    `amountWeii` / `maxValuePerTxWeii` read as amount 0 / no cap,
 *    so the value check PASSED and the verdict could be `accept`
 *    for a call whose real value exceeds the intended cap.
 */
import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import {
  activateSponsorshipOnce,
  parseApplicationRegistration,
  registerApplication,
} from '../src/activation.js';
import { simulatePolicy, type SimulationSnapshot } from '../src/simulate.js';
import { buildSponsoredSendCallsParams } from '../src/walletSendCalls.js';

const ZERO32 = `0x${'00'.repeat(32)}` as Hex;
const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const TARGET = '0x3333333333333333333333333333333333333333' as Address;

describe('S2: zero policyId is refused on every sponsorship-binding path', () => {
  it('buildSponsoredSendCallsParams rejects zero policyId (direct)', () => {
    expect(() =>
      buildSponsoredSendCallsParams({
        from: ACCOUNT,
        calls: [{ to: TARGET, data: '0xdeadbeef' }],
        paymasterServiceUrl: 'https://sponsor.example/rpc',
        policyId: ZERO32,
      }),
    ).toThrow(/policyId must not be zero/);
  });

  it('buildSponsoredSendCallsParams rejects zero policyId (paymasterContext)', () => {
    expect(() =>
      buildSponsoredSendCallsParams({
        from: ACCOUNT,
        calls: [{ to: TARGET, data: '0xdeadbeef' }],
        paymasterServiceUrl: 'https://sponsor.example/rpc',
        paymasterContext: { policyId: ZERO32 },
      }),
    ).toThrow(/policyId must not be zero/);
  });

  it('parseApplicationRegistration rejects a zero policyId', () => {
    const record = {
      appName: 'demo-app',
      description: '',
      chainId: 688689,
      registryAddress: ACCOUNT,
      paymasterAddress: TARGET,
      policyId: ZERO32,
      sponsor: ACCOUNT,
      accountAddress: ACCOUNT,
      allowedTargets: [TARGET],
      allowedSelectors: ['0xdeadbeef'],
      registeredAt: new Date().toISOString(),
    };
    expect(() => parseApplicationRegistration(JSON.stringify(record))).toThrow(
      /policyId must not be zero/,
    );
  });

  it('activateSponsorshipOnce rejects zero policyId before any RPC read', async () => {
    let reads = 0;
    const publicClient = {
      readContract: async () => {
        reads += 1;
        return true; // lying RPC: "zero policy exists"
      },
      waitForTransactionReceipt: async () => {
        throw new Error('unreachable');
      },
    };
    const walletClient = {
      account: { address: ACCOUNT },
      writeContract: async () => {
        throw new Error('unreachable');
      },
    };
    await expect(
      activateSponsorshipOnce({
        registryAddress: ACCOUNT,
        paymasterAddress: TARGET,
        policyId: ZERO32,
        publicClient: publicClient as never,
        walletClient: walletClient as never,
        chain: { id: 688689 } as never,
      }),
    ).rejects.toThrow(/policyId must not be zero/);
    expect(reads).toBe(0);
  });

  it('registerApplication rejects zero policyId before consulting the inspector', async () => {
    let inspected = 0;
    const inspector = {
      inspectPolicy: async () => {
        inspected += 1;
        throw new Error('unreachable');
      },
    };
    await expect(
      registerApplication({
        appName: 'demo-app',
        policyId: ZERO32,
        accountAddress: ACCOUNT,
        inspector: inspector as never,
      }),
    ).rejects.toThrow(/policyId must not be zero/);
    expect(inspected).toBe(0);
  });
});

describe('S2: simulatePolicy refuses unknown option keys (typo guard)', () => {
  const NOW = 1_800_000_000n;
  const snapshot = (): SimulationSnapshot => ({
    kind: 'challenge-sponsor',
    maxGasLimit: 300_000n,
    quotaRemainingWei: 10n ** 18n,
    capturedAt: NOW,
    source: 'evidence',
    allowedTargets: [TARGET],
    allowedSelectors: ['0xdeadbeef'],
    authorized: true,
    paused: false,
  });
  const base = () => ({
    wallet: ACCOUNT,
    snapshot: snapshot(),
    gasLimit: 100_000n,
    maxFeePerGas: 1_000_000_000n,
    target: TARGET,
    selector: '0xdeadbeef' as Hex,
    nowSeconds: NOW,
  });

  it('baseline well-formed input still accepts', () => {
    expect(simulatePolicy(base()).verdict).toBe('accept');
  });

  it('typo amountWeii is refused instead of reading as amount 0', () => {
    expect(() =>
      simulatePolicy({ ...base(), amountWeii: 10n ** 18n, maxValuePerTxWei: 1n } as never),
    ).toThrow(/unknown option "amountWeii"/);
  });

  it('typo maxValuePerTxWeii is refused instead of reading as no cap', () => {
    expect(() =>
      simulatePolicy({ ...base(), amountWei: 10n ** 18n, maxValuePerTxWeii: 1n } as never),
    ).toThrow(/unknown option "maxValuePerTxWeii"/);
  });

  it('typo snapshot key is refused instead of silently unevaluated', () => {
    expect(() =>
      simulatePolicy({
        ...base(),
        snapshot: { ...snapshot(), dailySpendRemainingWeii: 0n },
      } as never),
    ).toThrow(/unknown option "dailySpendRemainingWeii"/);
  });
});
