/**
 * season-s3-sdk-hardening.test.ts — Sergeant 3 improvement season.
 *
 * Pins four consistency fixes:
 * 1. sanitizeErrorText redacts Cookie/Set-Cookie, bare JWTs, prefixed
 *    secret keys and labelled private keys (previously leaked), while
 *    bare 32-byte hashes stay visible for diagnostics.
 * 2. classifyBundlerError agrees with the SDK's own errors: HTTP
 *    429/5xx (raw status or details), details.category/retryable and
 *    the bounded cause chain classify instead of unknown/non-retryable.
 * 3. Retry-After is parsed (bounded) and carried in error details +
 *    classification instead of being discarded.
 * 4. Topology preset/matrix consistency (scoped-proof reservation)
 *    and no spurious legacy deprecation warning from getEntitlement.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address, Hex, PublicClient } from 'viem';
import {
  BundlerClient,
  classifyBundlerError,
  MAX_RETRY_AFTER_MS,
  parseRetryAfterMs,
} from '../src/bundler.js';
import { BundlerError, sanitizeErrorText } from '../src/errors.js';
import { GasPassInspector } from '../src/inspection.js';
import { waitForUserOperation } from '../src/status.js';
import { MAX_TIMER_TIMEOUT_MS } from '../src/validation.js';
import {
  getTopologyPreset,
  resetLegacyScopeBlindWarnings,
  TOPOLOGY_NAMES,
  TOPOLOGY_PROTECTION_MATRIX,
} from '../src/topology.js';
import { startMockBundler, type MockBundler } from './fixtures/mock-bundler.js';

let bundler: MockBundler | undefined;
afterEach(async () => {
  await bundler?.close();
  bundler = undefined;
  vi.restoreAllMocks();
  resetLegacyScopeBlindWarnings();
});

describe('sanitizeErrorText credential carriers', () => {
  it('redacts cookie / set-cookie values, keeps following prose', () => {
    expect(sanitizeErrorText('Cookie: session=abc123; theme=dark')).not.toContain('abc123');
    expect(sanitizeErrorText('Set-Cookie: id=xyz789; Path=/; HttpOnly')).not.toContain('xyz789');
    expect(sanitizeErrorText('Cookie: a=b; retry later')).toContain('retry later');
  });

  it('redacts bare JWTs and prefixed secret keys', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart';
    expect(sanitizeErrorText(`token ${jwt} rejected`)).not.toContain('eyJ');
    expect(sanitizeErrorText('key sk_live_51H7exampleSecretValue leaked')).not.toContain(
      'sk_live_',
    );
    // Ordinary dotted identifiers are not JWTs.
    expect(sanitizeErrorText('version 1.2.3 on host.example.com')).toContain('1.2.3');
  });

  it('redacts labelled private keys but keeps bare hashes visible', () => {
    const hex64 = `0x${'ab'.repeat(32)}`;
    expect(sanitizeErrorText(`private key ${hex64}`)).not.toContain(hex64);
    expect(sanitizeErrorText(`private-key: ${hex64}`)).not.toContain(hex64);
    expect(sanitizeErrorText(`userOpHash ${hex64} not found`)).toContain(hex64);
  });

  it('redacts colon-no-space labelled secrets (A-Z S1)', () => {
    const hex64 = `0x${'cd'.repeat(32)}`;
    expect(sanitizeErrorText(`private key:${hex64}`)).not.toContain(hex64);
    expect(sanitizeErrorText('mnemonic:alpha bravo charlie delta')).not.toContain('alpha');
    expect(sanitizeErrorText('mnemonic:alpha bravo charlie delta')).not.toContain('delta');
    expect(sanitizeErrorText('seed phrase:alpha bravo charlie')).not.toContain('bravo');
    expect(sanitizeErrorText('bearer:abcdefgh12345678')).not.toContain('abcdefgh12345678');
    expect(sanitizeErrorText('bearer=abcdefgh12345678')).not.toContain('abcdefgh12345678');
  });

  it('polling timeouts above the platform-timer bound are refused (A-Z S1)', async () => {
    const registryAddress = '0x1111111111111111111111111111111111111111' as Address;
    expect(
      () =>
        new GasPassInspector({
          registryAddress,
          polling: { timeoutMs: MAX_TIMER_TIMEOUT_MS + 1 },
        }),
    ).toThrow(/no greater than/);
    expect(
      () =>
        new GasPassInspector({
          registryAddress,
          polling: { intervalMs: MAX_TIMER_TIMEOUT_MS + 1 },
        }),
    ).toThrow(/no greater than/);
    const inspector = {
      config: { pollTimeoutMs: 1_000, pollIntervalMs: 10, bundlerUrl: undefined },
      client: {},
    } as unknown as GasPassInspector;
    const hash = `0x${'ef'.repeat(32)}` as Hex;
    await expect(
      waitForUserOperation(inspector, hash, { timeoutMs: MAX_TIMER_TIMEOUT_MS + 1 }),
    ).rejects.toThrow(/no greater than/);
    await expect(
      waitForUserOperation(inspector, hash, { pollIntervalMs: MAX_TIMER_TIMEOUT_MS + 1 }),
    ).rejects.toThrow(/no greater than/);
  });
});

describe('classifyBundlerError consistency with SDK errors', () => {
  it('classifies bare HTTP status and details-carried status', () => {
    expect(classifyBundlerError({ status: 429, message: 'slow down' })).toMatchObject({
      category: 'rate-limited',
      retryable: true,
    });
    expect(classifyBundlerError({ status: 503, message: 'unavailable' })).toMatchObject({
      category: 'internal',
      retryable: true,
    });
    expect(classifyBundlerError({ status: 400, message: 'bad' })).toMatchObject({
      category: 'unknown',
      retryable: false,
    });
  });

  it("honours the SDK's own details verdict instead of contradicting it", () => {
    const err = new BundlerError('Bundler answered HTTP 429 for eth_estimateUserOperationGas.', {
      details: { status: 429, retryable: true, retryAfterMs: 2000 },
    });
    expect(classifyBundlerError(err)).toMatchObject({
      category: 'rate-limited',
      retryable: true,
      retryAfterMs: 2000,
    });
    const classified = new BundlerError('Bundler eth_sendUserOperation failed: AA95', {
      details: { rpcCode: -32501, category: 'internal', retryable: true, aaCode: 'AA95' },
    });
    expect(classifyBundlerError(classified)).toMatchObject({
      category: 'internal',
      retryable: true,
      aaCode: 'AA95',
      rpcCode: -32501,
    });
  });

  it('walks a bounded cause chain and survives cycles', () => {
    const wrapped = new BundlerError('outer', {
      cause: { code: -32005, message: 'limit exceeded' },
    });
    expect(classifyBundlerError(wrapped)).toMatchObject({
      category: 'rate-limited',
      retryable: true,
      rpcCode: -32005,
    });
    const cyclic: Record<string, unknown> = { message: 'loop' };
    cyclic.cause = cyclic;
    expect(classifyBundlerError(cyclic).category).toBe('unknown');
  });
});

describe('parseRetryAfterMs', () => {
  it('parses delta-seconds and HTTP-date, bounded, garbage -> null', () => {
    expect(parseRetryAfterMs('2')).toBe(2000);
    expect(parseRetryAfterMs('0')).toBe(0);
    expect(parseRetryAfterMs('999999')).toBe(MAX_RETRY_AFTER_MS);
    const now = Date.parse('2026-12-13T00:00:00Z');
    expect(parseRetryAfterMs('Sun, 13 Dec 2026 00:00:30 GMT', now)).toBe(30_000);
    expect(parseRetryAfterMs('Sun, 13 Dec 2026 00:00:30 GMT', now + 60_000)).toBeNull();
    expect(parseRetryAfterMs('soon')).toBeNull();
    expect(parseRetryAfterMs('-5')).toBeNull();
    expect(parseRetryAfterMs('')).toBeNull();
    expect(parseRetryAfterMs(null)).toBeNull();
    expect(parseRetryAfterMs(undefined)).toBeNull();
  });

  it('HTTP 429 + Retry-After reaches details and classification (mock bundler)', async () => {
    bundler = await startMockBundler({
      eth_supportedEntryPoints: () => ({
        httpStatus: 429,
        body: 'slow down',
        headers: { 'retry-after': '3' },
      }),
      eth_chainId: () => ({
        error: { code: -32005, message: 'limit exceeded' },
        httpStatus: 429,
        headers: { 'retry-after': '5' },
      }),
    });
    const client = new BundlerClient(bundler.url);
    const err = await client.supportedEntryPoints().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BundlerError);
    expect((err as BundlerError).details).toMatchObject({ status: 429, retryAfterMs: 3000 });
    expect(classifyBundlerError(err)).toMatchObject({
      category: 'rate-limited',
      retryable: true,
      retryAfterMs: 3000,
    });
    const err2 = await client.chainId().catch((e: unknown) => e);
    expect((err2 as BundlerError).details).toMatchObject({
      status: 429,
      category: 'rate-limited',
      retryAfterMs: 5000,
    });
    expect((err2 as BundlerError).ambiguousSubmission).toBe(false);
  });
});

describe('topology preset/matrix consistency', () => {
  it('reservation/streams defaults never claim a protection the matrix denies', () => {
    for (const name of TOPOLOGY_NAMES) {
      const preset = getTopologyPreset(name);
      const row = TOPOLOGY_PROTECTION_MATRIX.find((r) => r.topology === name);
      expect(row).toBeDefined();
      if (preset.reservationDefault === 'enabled') {
        expect(row?.reservation).not.toBe('no');
      }
      if (preset.reservationDefault === 'off') {
        expect(row?.reservation).toBe('no');
      }
      if (preset.streamsDefault === 'latched-unit-only') {
        expect(['yes', 'verify-wiring']).toContain(row?.streams);
      }
    }
    expect(getTopologyPreset('scoped-proof-unit').reservationDefault).toBe('off');
  });
});

describe('legacy deprecation warning scope', () => {
  it('getEntitlement does not fire the scope-blind warning; direct legacy call still does', async () => {
    const POLICY_ID = `0x${'ab'.repeat(32)}` as Hex;
    const USER = '0x7777777777777777777777777777777777777777' as Address;
    const reads: Record<string, unknown> = {
      getPolicy: {
        policyId: POLICY_ID,
        sponsor: '0x6666666666666666666666666666666666666666',
        paymaster: '0x2222222222222222222222222222222222222222',
        entitlementTokenId: 0n,
        maxGasPerTx: 1_000_000n,
        maxCallGasLimit: 300_000n,
        maxVerificationGasLimit: 500_000n,
        maxPreVerificationGas: 100_000n,
        maxSpendPerTx: 10n ** 18n,
        perUserCap: 10n ** 18n,
        sponsorBudget: 100n * 10n ** 18n,
        txCountCap: 0n,
        dailyTxLimit: 0n,
        dailySpendLimit: 0n,
        windowSeconds: 0n,
        maxTxPerWindow: 0n,
        allowedTargets: [],
        allowedSelectors: [],
        expiry: 0n,
        status: 1,
        requiresReservation: false,
      },
      entitlementToken: '0x9999999999999999999999999999999999999999',
      checkEntitlement: true,
      getAuthorization: [true, 0n],
    };
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => reads[functionName],
      getBlock: async () => ({ timestamp: 1_700_000_000n }),
    } as unknown as PublicClient;
    const inspector = new GasPassInspector(
      {
        registryAddress: '0x1111111111111111111111111111111111111111' as Address,
        paymasterAddress: '0x2222222222222222222222222222222222222222' as Address,
      },
      client,
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resetLegacyScopeBlindWarnings();
    await inspector.getEntitlement(POLICY_ID, USER);
    expect(warn).not.toHaveBeenCalled();
    await inspector.getAuthorization(POLICY_ID, USER);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('getAuthorizationForCalls');
  });
});
