/**
 * phase8584-sergeant2.test.ts — Phase 8.5.84 Sergeant 2 regression
 * tests: SDK/API hardening + adversarial inputs (Phases 5 & 7).
 *
 * Every test here pins a confirmed pre-fix weakness: malformed or
 * adversarial bundler responses reported as success, ambiguous
 * submissions treated as definite rejections, NaN polling spinning
 * forever, validation gaps (odd hex, zero addresses, >uint128 gas),
 * and evaluation/submission mismatch. No chain needed: fetch and
 * clients are stubbed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex, PublicClient, WalletClient } from 'viem';
import { BundlerClient } from '../src/bundler.js';
import { resolveConfig } from '../src/config.js';
import {
  BundlerError,
  ConfigurationError,
  ValidationError,
  decodeSponsorshipError,
} from '../src/errors.js';
import { GasPassInspector } from '../src/inspection.js';
import { GasPassReservationClient } from '../src/reservation.js';
import { getSpendSettlement, waitForUserOperation } from '../src/status.js';
import {
  computeWorstCaseCost,
  decodePaymasterData,
  encodePaymasterAndData,
  encodePaymasterData,
  executeSponsoredCall,
  packUserOperation,
} from '../src/userOp.js';
import { assertExecuteCall, assertHex } from '../src/validation.js';
import {
  POLICY_TEMPLATES,
  buildPolicyFromTemplate,
  parseApplicationRegistration,
  requestSponsorship,
} from '../src/activation.js';
import type { BundlerUserOperation } from '../src/bundler.js';

const HASH = `0x${'11'.repeat(32)}` as Hex;
const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
const ADDR = '0x1111111111111111111111111111111111111111' as Address;
const ADDR2 = '0x2222222222222222222222222222222222222222' as Address;

type Responder = (body: { id: number; method: string }) => {
  ok?: boolean;
  status?: number;
  body: unknown;
};

function stubFetch(responder: Responder): void {
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const req = JSON.parse(init.body) as { id: number; method: string };
    const r = responder(req);
    return {
      ok: r.ok ?? true,
      status: r.status ?? 200,
      json: async () => r.body,
    };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const okResult = (result: unknown): Responder => (req) => ({
  body: { jsonrpc: '2.0', id: req.id, result },
});

function validReceipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userOpHash: HASH,
    entryPoint: ADDR,
    sender: ADDR2,
    nonce: '0x1',
    actualGasCost: '0x10',
    actualGasUsed: '0x10',
    success: true,
    logs: [],
    receipt: {
      transactionHash: `0x${'22'.repeat(32)}`,
      blockNumber: '0x2',
      status: '0x1',
      gasUsed: '0x10',
    },
    ...overrides,
  };
}

describe('bundler response validation (adversarial bundler)', () => {
  const bundler = () => new BundlerClient('http://127.0.0.1:3000');

  it('accepts a well-formed receipt', async () => {
    stubFetch(okResult(validReceipt()));
    const receipt = await bundler().getUserOperationReceipt(HASH);
    expect(receipt?.success).toBe(true);
    expect(receipt?.receipt.status).toBe('success');
  });

  it('rejects success:"false" instead of reporting misleading success', async () => {
    stubFetch(okResult(validReceipt({ success: 'false' })));
    await expect(bundler().getUserOperationReceipt(HASH)).rejects.toBeInstanceOf(BundlerError);
  });

  it('rejects a receipt for a different userOpHash', async () => {
    stubFetch(okResult(validReceipt({ userOpHash: `0x${'33'.repeat(32)}` })));
    await expect(bundler().getUserOperationReceipt(HASH)).rejects.toThrow(/not the requested/);
  });

  it('rejects negative costs, garbage status, malformed addresses', async () => {
    stubFetch(okResult(validReceipt({ actualGasCost: '-100' })));
    await expect(bundler().getUserOperationReceipt(HASH)).rejects.toBeInstanceOf(BundlerError);
    stubFetch(
      okResult(
        validReceipt({
          receipt: { transactionHash: `0x${'22'.repeat(32)}`, blockNumber: '0x2', status: 'garbage', gasUsed: '0x10' },
        }),
      ),
    );
    await expect(bundler().getUserOperationReceipt(HASH)).rejects.toBeInstanceOf(BundlerError);
    stubFetch(okResult(validReceipt({ sender: 'nope' })));
    await expect(bundler().getUserOperationReceipt(HASH)).rejects.toBeInstanceOf(BundlerError);
  });

  it('rejects malformed estimates: empty, decimal, zero call gas, >uint128, null', async () => {
    const base = {
      preVerificationGas: '0x1',
      verificationGasLimit: '0x1',
      callGasLimit: '0x1',
      paymasterVerificationGasLimit: '0x1',
      paymasterPostOpGasLimit: '0x1',
    };
    for (const bad of [
      { ...base, preVerificationGas: '' },
      { ...base, verificationGasLimit: '123' },
      { ...base, callGasLimit: '0x0' },
      { ...base, callGasLimit: `0x${'ff'.repeat(20)}` },
      null,
      'nope',
    ]) {
      stubFetch(okResult(bad));
      await expect(
        bundler().estimateUserOperationGas({} as BundlerUserOperation, ADDR),
      ).rejects.toBeInstanceOf(BundlerError);
    }
  });

  it('rejects malformed envelopes: null body, id mismatch, result+error', async () => {
    stubFetch(() => ({ body: null }));
    await expect(bundler().supportedEntryPoints()).rejects.toBeInstanceOf(BundlerError);
    stubFetch(() => ({ body: { jsonrpc: '2.0', id: 9999, result: [] } }));
    await expect(bundler().supportedEntryPoints()).rejects.toThrow(/mismatched JSON-RPC id/);
    stubFetch((req) => ({
      body: { jsonrpc: '2.0', id: req.id, result: [], error: { code: -1, message: 'x' } },
    }));
    await expect(bundler().supportedEntryPoints()).rejects.toThrow(/both result and error/);
  });

  it('validates supportedEntryPoints and sendUserOperation result shapes', async () => {
    stubFetch(okResult('not-an-array'));
    await expect(bundler().supportedEntryPoints()).rejects.toBeInstanceOf(BundlerError);
    stubFetch(okResult([ADDR, 'garbage']));
    await expect(bundler().supportedEntryPoints()).rejects.toBeInstanceOf(BundlerError);
    stubFetch(okResult(12345));
    await expect(
      bundler().sendUserOperation({} as BundlerUserOperation, ADDR),
    ).rejects.toBeInstanceOf(BundlerError);
  });

  it('preserves the JSON-RPC error body on HTTP 429 (rate limiting)', async () => {
    stubFetch((req) => ({
      ok: false,
      status: 429,
      body: { jsonrpc: '2.0', id: req.id, error: { code: -32005, message: 'rate limited' } },
    }));
    await expect(bundler().supportedEntryPoints()).rejects.toThrow(/rate limited/);
  });

  it('redacts URL credentials from error messages', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('connect ECONNREFUSED');
    });
    // Path-carried keys (/v2/<key>) must not leak either (S2 hunt):
    // display form is scheme//host only.
    const b = new BundlerClient('https://user:secretpass@bundler.example:8443/v2/SECRETKEY?apiKey=x');
    await expect(b.supportedEntryPoints()).rejects.toThrow(/bundler\.example:8443/);
    await expect(b.supportedEntryPoints()).rejects.not.toThrow(/secretpass|SECRETKEY/);
  });
});

describe('ambiguous submission semantics', () => {
  it('transport failure on eth_sendUserOperation is ambiguous', async () => {
    vi.stubGlobal('fetch', async () => {
      const err = new Error('timed out');
      err.name = 'TimeoutError';
      throw err;
    });
    const b = new BundlerClient('http://127.0.0.1:3000');
    const err = await b
      .sendUserOperation({} as BundlerUserOperation, ADDR)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BundlerError);
    expect((err as BundlerError).ambiguousSubmission).toBe(true);
    expect((err as Error).message).toMatch(/may already have been accepted/);
  });

  it('an explicit JSON-RPC rejection is definite, not ambiguous', async () => {
    stubFetch((req) => ({
      body: { jsonrpc: '2.0', id: req.id, error: { code: -32500, message: 'rejected' } },
    }));
    const b = new BundlerClient('http://127.0.0.1:3000');
    const err = await b
      .sendUserOperation({} as BundlerUserOperation, ADDR)
      .catch((e: unknown) => e);
    expect((err as BundlerError).ambiguousSubmission).toBe(false);
  });

  it('executeSponsoredCall does not markFailed on ambiguous submission, does on definite rejection', async () => {
    const wallet = {
      account: { address: ADDR2 },
      signMessage: async () => `0x${'cd'.repeat(65)}`,
    } as unknown as WalletClient;
    const publicClient = {
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === 'getNonce'
          ? 0n
          : { maxGasPerTx: 10_000_000n, maxSpendPerTx: 0n },
      estimateFeesPerGas: async () => ({
        maxFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      }),
      getBlock: async () => ({ timestamp: 1_000n }),
      getChainId: async () => 31337,
    } as unknown as PublicClient;
    const cfg = resolveConfig({
      walletClient: wallet,
      policyId: POLICY_ID,
      accountAddress: ADDR2,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR,
        // Distinct from registry (A-Z S1 same-address guard).
        paymasterAddress: '0x3333333333333333333333333333333333333333' as Address,
        chainId: 31337,
      },
      publicClient,
      gasLimits: { callGasLimit: 200_000n, verificationGasLimit: 500_000n, preVerificationGas: 100_000n },
      paymasterVerificationGasLimit: 300_000n,
      paymasterPostOpGasLimit: 650_000n,
    });
    const call = { to: ADDR, data: '0x12345678' as Hex };

    for (const [ambiguous, expectMarkFailed] of [
      [true, false],
      [false, true],
    ] as const) {
      let markFailedCalls = 0;
      const stubBundler = {
        assertIdentity: async () => {},
        estimateUserOperationGas: async () => {
          throw new Error('must not estimate with explicit limits');
        },
        sendUserOperation: async () => {
          throw new BundlerError('send failed', { ambiguousSubmission: ambiguous });
        },
      } as unknown as BundlerClient;
      await expect(
        executeSponsoredCall(cfg, publicClient, wallet, stubBundler, call, {
          reserve: async () => {},
          markValidated: async () => {},
          markFailed: async () => {
            markFailedCalls += 1;
          },
        }),
      ).rejects.toBeInstanceOf(BundlerError);
      expect(markFailedCalls).toBe(expectMarkFailed ? 1 : 0);
    }
  });
});

describe('receipt wait resilience', () => {
  it('tolerates transient poll errors until the receipt appears', async () => {
    let calls = 0;
    stubFetch((req) => {
      calls += 1;
      if (calls < 3) {
        return { body: { jsonrpc: '2.0', id: req.id, error: { code: -32000, message: 'restarting' } } };
      }
      return { body: { jsonrpc: '2.0', id: req.id, result: validReceipt() } };
    });
    const receipt = await new BundlerClient('http://127.0.0.1:3000').waitForUserOperationReceipt(HASH, 5_000, 10);
    expect(receipt.success).toBe(true);
    expect(calls).toBe(3);
  });

  it('times out with the last poll error attached, not a raw BundlerError', async () => {
    stubFetch((req) => ({
      body: { jsonrpc: '2.0', id: req.id, error: { code: -32000, message: 'bundler down' } },
    }));
    const err = await new BundlerClient('http://127.0.0.1:3000')
      .waitForUserOperationReceipt(HASH, 60, 10)
      .catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe('USEROP_RECEIPT_TIMEOUT');
    expect(JSON.stringify((err as { details?: unknown }).details)).toMatch(/bundler down/);
  });
});

describe('error decoding never throws / does not misclassify', () => {
  it('handles circular and bigint failure values', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(() => decodeSponsorshipError(circular)).not.toThrow();
    expect(() => decodeSponsorshipError({ amount: 1n })).not.toThrow();
  });

  it('does not read AA25 out of a hex string', () => {
    expect(decodeSponsorshipError(new Error('tx 0xdeadAA25beef failed')).code).not.toBe(
      'REPLAY_DETECTED',
    );
    expect(decodeSponsorshipError(new Error('FailedOp AA25 invalid nonce')).code).toBe(
      'REPLAY_DETECTED',
    );
  });
});

describe('input validation hardening', () => {
  it('rejects odd-length hex, zero target, and >uint256 value', () => {
    expect(() => assertHex('0x123', 'data')).toThrow(ValidationError);
    expect(() =>
      assertExecuteCall({ to: '0x0000000000000000000000000000000000000000', data: '0x12345678' }),
    ).toThrow(ValidationError);
    expect(() =>
      assertExecuteCall({ to: ADDR, data: '0x1234567' }),
    ).toThrow(ValidationError);
    expect(() =>
      assertExecuteCall({ to: ADDR, data: '0x12345678', value: 2n ** 256n }),
    ).toThrow(ValidationError);
  });

  it('encode/decode/pack/worst-case reject out-of-range values with typed errors', () => {
    expect(() => encodePaymasterAndData(ADDR, 2n ** 128n, 1n, POLICY_ID, 1n)).toThrow(ConfigurationError);
    expect(() => encodePaymasterAndData(ADDR, -1n, 1n, POLICY_ID, 1n)).toThrow(ValidationError);
    expect(() =>
      decodePaymasterData(`0x${'00'.repeat(32)}${'ff'.repeat(32)}` as Hex),
    ).toThrow(ConfigurationError);
    expect(() =>
      computeWorstCaseCost({
        callGasLimit: -5n,
        verificationGasLimit: 0n,
        preVerificationGas: 0n,
        paymasterVerificationGasLimit: 0n,
        paymasterPostOpGasLimit: 0n,
        maxFeePerGas: 10n,
      }),
    ).toThrow(ValidationError);
    const op: BundlerUserOperation = {
      sender: ADDR2,
      nonce: '0x0',
      factoryData: '0x1234',
      callData: '0x12345678',
      callGasLimit: '0x1',
      verificationGasLimit: '0x1',
      preVerificationGas: '0x1',
      maxFeePerGas: '0x1',
      maxPriorityFeePerGas: '0x1',
      paymaster: ADDR,
      paymasterVerificationGasLimit: '0x1',
      paymasterPostOpGasLimit: '0x1',
      paymasterData: encodePaymasterData(POLICY_ID, 1_900n),
      signature: '0x1234',
    };
    expect(() => packUserOperation(op)).toThrow(/without a factory/);
    const { factoryData: _dropped, ...opWithoutFactoryData } = op;
    expect(() =>
      packUserOperation({ ...opWithoutFactoryData, callGasLimit: `0x${'ff'.repeat(20)}` }),
    ).toThrow(ConfigurationError);
  });

  it('resolveConfig rejects zero addresses, malformed option objects, unsafe chainId; config is frozen', () => {
    const wallet = { signMessage: async () => '0x' } as unknown as WalletClient;
    const base = {
      walletClient: wallet,
      policyId: POLICY_ID,
      accountAddress: ADDR2,
      sponsorshipProvider: {
        bundlerUrl: 'http://127.0.0.1:3000',
        registryAddress: ADDR,
        // Distinct from registry (A-Z S1 same-address guard).
        paymasterAddress: '0x3333333333333333333333333333333333333333' as Address,
      },
    };
    expect(() =>
      resolveConfig({
        ...base,
        sponsorshipProvider: { ...base.sponsorshipProvider, registryAddress: '0x0000000000000000000000000000000000000000' as Address },
      }),
    ).toThrow(ValidationError);
    expect(() => resolveConfig({ ...base, accountAddress: '0x0000000000000000000000000000000000000000' as Address })).toThrow(
      ValidationError,
    );
    expect(() =>
      resolveConfig({ ...base, gasLimits: 'oops' as never }),
    ).toThrow(ConfigurationError);
    expect(() =>
      resolveConfig({ ...base, reservation: 'oops' as never }),
    ).toThrow(ConfigurationError);
    expect(() =>
      resolveConfig({
        ...base,
        sponsorshipProvider: { ...base.sponsorshipProvider, chainId: 2 ** 60 },
      }),
    ).toThrow(ConfigurationError);
    expect(() => resolveConfig({ ...base, signUserOp: 'oops' as never })).toThrow(ConfigurationError);
    const cfg = resolveConfig(base);
    expect(Object.isFrozen(cfg)).toBe(true);
    expect(Object.isFrozen(cfg.reservation)).toBe(true);
    // RPC fallback: default is primary-only; configured fallbacks are
    // validated, deduped against the primary, capped, and frozen.
    expect(cfg.rpcUrls).toEqual([cfg.rpcUrl]);
    const withFallback = resolveConfig({
      ...base,
      sponsorshipProvider: {
        ...base.sponsorshipProvider,
        rpcUrl: 'https://rpc-a.example',
        rpcFallbackUrls: ['https://rpc-b.example', 'https://rpc-a.example', 'https://rpc-b.example'],
      },
    });
    expect(withFallback.rpcUrls).toEqual(['https://rpc-a.example', 'https://rpc-b.example']);
    expect(Object.isFrozen(withFallback.rpcUrls)).toBe(true);
    expect(() =>
      resolveConfig({
        ...base,
        sponsorshipProvider: {
          ...base.sponsorshipProvider,
          rpcFallbackUrls: ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example', 'https://e.example'],
        },
      }),
    ).toThrow(ConfigurationError);
    expect(() =>
      resolveConfig({
        ...base,
        sponsorshipProvider: { ...base.sponsorshipProvider, rpcFallbackUrls: ['not a url'] },
      }),
    ).toThrow();
  });
});

describe('polling validation (NaN must not spin forever)', () => {
  it('inspector rejects NaN/fractional polling', () => {
    expect(
      () => new GasPassInspector({ registryAddress: ADDR, polling: { intervalMs: Number.NaN } }),
    ).toThrow(ConfigurationError);
    expect(
      () => new GasPassInspector({ registryAddress: ADDR, polling: { timeoutMs: 1.5 } }),
    ).toThrow(ConfigurationError);
  });

  it('waitForUserOperation rejects NaN timeout/poll and bad fromBlock', async () => {
    const inspector = new GasPassInspector({ registryAddress: ADDR });
    await expect(
      waitForUserOperation(inspector, HASH, { timeoutMs: Number.NaN, pollIntervalMs: 10 }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    await expect(
      waitForUserOperation(inspector, HASH, { timeoutMs: 100, pollIntervalMs: Number.NaN }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    await expect(waitForUserOperation(inspector, HASH, { fromBlock: -1n })).rejects.toBeInstanceOf(
      ConfigurationError,
    );
    await expect(getSpendSettlement(inspector, HASH, 10n, 5n)).rejects.toBeInstanceOf(
      ConfigurationError,
    );
  });

  it('evaluateSponsorship rejects non-hex selector and negative gas price before any RPC', async () => {
    const inspector = new GasPassInspector({ registryAddress: ADDR, paymasterAddress: ADDR2 });
    await expect(
      inspector.evaluateSponsorship({
        policyId: POLICY_ID,
        user: ADDR,
        target: ADDR2,
        selector: '0xZZZZZZZZ' as Hex,
        maxGasLimit: 100n,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      inspector.evaluateSponsorship({
        policyId: POLICY_ID,
        user: ADDR,
        target: ADDR2,
        selector: '0x12345678',
        maxGasLimit: 100n,
        gasPrice: -5n,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('reservation sweep + parsing', () => {
  it('sweepExpired reports malformed/duplicate hashes per-hash instead of aborting', async () => {
    const client = new GasPassReservationClient({
      publicClient: { readContract: async () => { throw new Error('unused'); } } as unknown as PublicClient,
      walletClient: { writeContract: async () => HASH } as unknown as WalletClient,
      reservationAddress: '0x0000000000000000000000000000000000000000',
      policyId: POLICY_ID,
      accountAddress: ADDR,
    });
    const results = await client.sweepExpired([HASH, 'bogus' as Hex, HASH]);
    expect(results).toHaveLength(3);
    expect(results[0]?.reason).toBe('not-found');
    expect(results[1]?.swept).toBe(false);
    expect(results[1]?.reason).toMatch(/32-byte/);
    expect(results[2]?.reason).toBe('duplicate-in-input');
  });

  it('getReservation rejects malformed records with a typed error', async () => {
    const client = new GasPassReservationClient({
      publicClient: {
        readContract: async () => ({
          policyId: POLICY_ID,
          user: ADDR,
          reservedAmount: -5n,
          settledAmount: 0n,
          releasedAmount: 0n,
          shortfall: 0n,
          createdAt: 0n,
          expiresAt: 0n,
          expiresEpoch: 0n,
          streamId: `0x${'00'.repeat(32)}`,
          status: 1,
        }),
      } as unknown as PublicClient,
      walletClient: { writeContract: async () => HASH } as unknown as WalletClient,
      reservationAddress: ADDR2,
      policyId: POLICY_ID,
      accountAddress: ADDR,
    });
    await expect(client.getReservation(HASH)).rejects.toMatchObject({ code: 'RESERVATION_ERROR' });
  });
});

describe('activation hardening', () => {
  it('policy templates are frozen against caller mutation', () => {
    expect(Object.isFrozen(POLICY_TEMPLATES)).toBe(true);
    expect(Object.isFrozen(POLICY_TEMPLATES.conservative.caps)).toBe(true);
  });

  it('buildPolicyFromTemplate rejects duplicates, zero bindings, past expiry', () => {
    const bindings = {
      sponsor: ADDR,
      paymaster: ADDR2,
      allowedTargets: [ADDR],
      allowedSelectors: ['0x12345678' as Hex],
    };
    expect(() =>
      buildPolicyFromTemplate('conservative', { ...bindings, allowedTargets: [ADDR, ADDR] }),
    ).toThrow(ConfigurationError);
    expect(() =>
      buildPolicyFromTemplate('conservative', {
        ...bindings,
        sponsor: '0x0000000000000000000000000000000000000000' as Address,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      buildPolicyFromTemplate('conservative', { ...bindings, overrides: { expiry: 1n } }),
    ).toThrow(ValidationError);
  });

  it('requestSponsorship refuses to evaluate one call and submit another', async () => {
    const inspector = {} as never;
    const gasPass = { policyId: POLICY_ID, accountAddress: ADDR } as never;
    await expect(
      requestSponsorship({
        inspector,
        gasPass,
        call: { to: ADDR2, data: '0x12345678' },
        target: ADDR,
        selector: '0x12345678',
        maxGasLimit: 100n,
      }),
    ).rejects.toThrow(/does not match call\.to/);
    await expect(
      requestSponsorship({
        inspector,
        gasPass,
        call: { to: ADDR, data: '0x12345678' },
        target: ADDR,
        selector: '0x87654321',
        maxGasLimit: 100n,
      }),
    ).rejects.toThrow(/does not match the call data selector/);
  });

  it('parseApplicationRegistration rejects zero addresses, future registration, bad description', () => {
    const valid = {
      appName: 'app',
      description: '',
      chainId: 688689,
      registryAddress: ADDR,
      paymasterAddress: ADDR2,
      policyId: POLICY_ID,
      sponsor: ADDR,
      accountAddress: ADDR2,
      allowedTargets: [ADDR],
      allowedSelectors: ['0x12345678'],
      registeredAt: new Date().toISOString(),
    };
    expect(parseApplicationRegistration(JSON.stringify(valid)).appName).toBe('app');
    expect(() =>
      parseApplicationRegistration(
        JSON.stringify({ ...valid, registryAddress: '0x0000000000000000000000000000000000000000' }),
      ),
    ).toThrow(ValidationError);
    expect(() =>
      parseApplicationRegistration(
        JSON.stringify({ ...valid, registeredAt: '2999-01-01T00:00:00Z' }),
      ),
    ).toThrow(ConfigurationError);
    expect(() =>
      parseApplicationRegistration(JSON.stringify({ ...valid, description: 123 })),
    ).toThrow(ConfigurationError);
  });
});

describe('property: malformed bundler payloads never produce success or raw errors', () => {
  it('200 seeded mutations of receipt/estimate payloads all fail typed or parse strictly', async () => {
    // Deterministic PRNG (mulberry32) — reproducible fuzz, no flake.
    let state = 0x8584_0002;
    const rand = (): number => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const junk: unknown[] = [null, undefined, 0, -1, 1.5, Number.NaN, '', '0x', '0xZZ', '-0x1', [], {}, true, 'false', `0x${'ff'.repeat(40)}`];
    const receiptKeys = ['userOpHash', 'entryPoint', 'sender', 'nonce', 'actualGasCost', 'actualGasUsed', 'success', 'logs', 'receipt'];
    const estimateKeys = ['preVerificationGas', 'verificationGasLimit', 'callGasLimit', 'paymasterVerificationGasLimit', 'paymasterPostOpGasLimit'];
    const bundler = new BundlerClient('http://127.0.0.1:3000');
    for (let i = 0; i < 200; i++) {
      const useReceipt = rand() < 0.5;
      if (useReceipt) {
        const mutated: Record<string, unknown> = { ...validReceipt() };
        const key = receiptKeys[Math.floor(rand() * receiptKeys.length)] as string;
        mutated[key] = junk[Math.floor(rand() * junk.length)];
        stubFetch(okResult(mutated));
        const outcome = await bundler.getUserOperationReceipt(HASH).then(
          (r) => ({ ok: true as const, r }),
          (e: unknown) => ({ ok: false as const, e }),
        );
        if (outcome.ok) {
          // A mutation that still parses must be strictly well-formed.
          expect(typeof outcome.r?.success).toBe('boolean');
          expect(outcome.r?.userOpHash.toLowerCase()).toBe(HASH.toLowerCase());
          expect(outcome.r?.actualGasCost).toBeGreaterThanOrEqual(0n);
        } else {
          expect(outcome.e).toBeInstanceOf(BundlerError);
        }
      } else {
        const mutated: Record<string, unknown> = {
          preVerificationGas: '0x1',
          verificationGasLimit: '0x1',
          callGasLimit: '0x1',
          paymasterVerificationGasLimit: '0x1',
          paymasterPostOpGasLimit: '0x1',
        };
        const key = estimateKeys[Math.floor(rand() * estimateKeys.length)] as string;
        mutated[key] = junk[Math.floor(rand() * junk.length)];
        stubFetch(okResult(mutated));
        const outcome = await bundler
          .estimateUserOperationGas({} as BundlerUserOperation, ADDR)
          .then(
            (r) => ({ ok: true as const, r }),
            (e: unknown) => ({ ok: false as const, e }),
          );
        if (outcome.ok) {
          expect(outcome.r.callGasLimit).toBeGreaterThan(0n);
          expect(outcome.r.verificationGasLimit).toBeGreaterThan(0n);
        } else {
          expect(outcome.e).toBeInstanceOf(BundlerError);
        }
      }
    }
  });
});
