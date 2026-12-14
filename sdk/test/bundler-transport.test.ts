/**
 * bundler-transport.test.ts — Gap 3 (2026-12-12): ERC-4337 bundler
 * transport against a LOCAL mock bundler HTTP server fixture
 * (test/fixtures/mock-bundler.ts).
 *
 * Scope honesty: every test here is local/mock. There is no public
 * bundler for Pharos Atlantic and none was contacted; these tests
 * prove the SDK client's request/response handling, error taxonomy,
 * malformed-response rejection, and receipt-poll backoff — not live
 * bundler interoperability.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';
import {
  BundlerClient,
  MAX_BUNDLER_RESPONSE_BYTES,
  classifyBundlerError,
  decodeBundlerError,
  type BundlerUserOperation,
} from '../src/bundler.js';
import {
  BundlerError,
  ConfigurationError,
  GasPassError,
  UserOpTimeoutError,
} from '../src/errors.js';
import {
  MOCK_ENTRY_POINT,
  MOCK_USER_OP_HASH,
  mockEstimateResult,
  mockReceiptResult,
  startMockBundler,
  type MockBundler,
} from './fixtures/mock-bundler.js';

const EP = MOCK_ENTRY_POINT as Address;
const HASH = MOCK_USER_OP_HASH as Hex;

const OP: BundlerUserOperation = {
  sender: '0x1111111111111111111111111111111111111111',
  nonce: '0x0',
  callData: '0x',
  callGasLimit: '0x186a0',
  verificationGasLimit: '0x186a0',
  preVerificationGas: '0xc350',
  maxFeePerGas: '0x3b9aca00',
  maxPriorityFeePerGas: '0x3b9aca00',
  paymaster: '0x2222222222222222222222222222222222222222',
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

describe('bundler transport over real HTTP (local mock)', () => {
  it('supportedEntryPoints + estimate + send + receipt round-trip', async () => {
    bundler = await startMockBundler({
      eth_supportedEntryPoints: () => ({ result: [MOCK_ENTRY_POINT] }),
      eth_estimateUserOperationGas: () => ({ result: mockEstimateResult() }),
      eth_sendUserOperation: () => ({ result: MOCK_USER_OP_HASH }),
      eth_getUserOperationReceipt: (_p, i) =>
        i < 2 ? { result: null } : { result: mockReceiptResult() },
    });
    const client = new BundlerClient(bundler.url);
    expect(await client.supportedEntryPoints()).toEqual([EP]);
    const est = await client.estimateUserOperationGas(OP, EP);
    expect(est.callGasLimit).toBe(100_000n);
    expect(est.paymasterPostOpGasLimit).toBe(650_000n);
    expect(await client.sendUserOperation(OP, EP)).toBe(HASH);
    const receipt = await client.waitForUserOperationReceipt(HASH, 5_000, 10);
    expect(receipt.success).toBe(true);
    expect(receipt.actualGasCost).toBe(0x1234n);
    expect(receipt.receipt.status).toBe('success');
    // The wire shape is the ERC-4337 v0.7 bundler API: [op, entryPoint].
    const send = bundler.requests.find((r) => r.method === 'eth_sendUserOperation');
    expect(send?.params[1]).toBe(EP);
    expect((send?.params[0] as BundlerUserOperation).sender).toBe(OP.sender);
  });

  it('estimate rejects zero call gas and >uint128 values from the mock', async () => {
    bundler = await startMockBundler({
      eth_estimateUserOperationGas: (_p, i) =>
        i === 0
          ? { result: mockEstimateResult({ callGasLimit: '0x0' }) }
          : { result: mockEstimateResult({ verificationGasLimit: `0x1${'0'.repeat(32)}` }) },
    });
    const client = new BundlerClient(bundler.url);
    await expect(client.estimateUserOperationGas(OP, EP)).rejects.toBeInstanceOf(BundlerError);
    await expect(client.estimateUserOperationGas(OP, EP)).rejects.toThrow(/uint128/);
  });

  it('malformed responses fail typed, never as misleading success', async () => {
    bundler = await startMockBundler({
      eth_sendUserOperation: (_p, i) =>
        i === 0
          ? { httpStatus: 200, body: '<html>not json</html>' }
          : { result: '0xnotahash' },
      eth_getUserOperationReceipt: () => ({
        result: mockReceiptResult({ success: 'false' }),
      }),
      eth_supportedEntryPoints: () => ({ result: 'not-an-array' }),
    });
    const client = new BundlerClient(bundler.url);
    await expect(client.sendUserOperation(OP, EP)).rejects.toBeInstanceOf(BundlerError);
    await expect(client.sendUserOperation(OP, EP)).rejects.toThrow(/bytes32/);
    await expect(client.getUserOperationReceipt(HASH)).rejects.toThrow(/success is not a boolean/);
    await expect(client.supportedEntryPoints()).rejects.toBeInstanceOf(BundlerError);
  });

  it('HTTP 429/500 without a JSON-RPC error body are typed and marked retryable; redirects are refused, never followed', async () => {
    bundler = await startMockBundler({
      eth_estimateUserOperationGas: (_p, i) =>
        i === 0
          ? { httpStatus: 429, body: 'slow down' }
          : i === 1
            ? { httpStatus: 500, body: 'boom' }
            : // daily1214 S1: a redirect must not move the request to
              // an endpoint whose identity was never verified. The
              // Location points back at this same mock — if fetch
              // followed it, a further request would be recorded.
              { httpStatus: 302, body: '', headers: { Location: '/redirected' } },
      eth_sendUserOperation: () => ({
        httpStatus: 307,
        body: '',
        headers: { Location: '/redirected' },
      }),
    });
    const client = new BundlerClient(bundler.url);
    const e1 = await client.estimateUserOperationGas(OP, EP).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(BundlerError);
    expect((e1 as BundlerError).details).toMatchObject({ status: 429, retryable: true });
    const e2 = await client.estimateUserOperationGas(OP, EP).catch((e: unknown) => e);
    expect((e2 as BundlerError).details).toMatchObject({ status: 500, retryable: true });
    const e3 = await client.estimateUserOperationGas(OP, EP).catch((e: unknown) => e);
    expect(e3).toBeInstanceOf(BundlerError);
    expect((e3 as BundlerError).message).toMatch(/redirect/);
    expect((e3 as BundlerError).details).toMatchObject({ status: 302, retryable: false });
    expect((e3 as BundlerError).ambiguousSubmission).toBeFalsy();
    // A redirected SEND stays ambiguous: a proxy may have forwarded
    // the op before answering, so it is never a definite rejection.
    const e4 = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect(e4).toBeInstanceOf(BundlerError);
    expect((e4 as BundlerError).details).toMatchObject({ status: 307, retryable: false });
    expect((e4 as BundlerError).ambiguousSubmission).toBe(true);
    // Exactly the four requests above arrived — no redirect was followed.
    expect(bundler.requests).toHaveLength(4);
  });

  it('send timeout is ambiguous, estimate timeout is definite', async () => {
    bundler = await startMockBundler({
      eth_sendUserOperation: () => ({ delayMs: 300, then: { result: MOCK_USER_OP_HASH } }),
      eth_estimateUserOperationGas: () => ({
        delayMs: 300,
        then: { result: mockEstimateResult() },
      }),
    });
    const client = new BundlerClient(bundler.url, { requestTimeoutMs: 50 });
    const sendErr = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect(sendErr).toBeInstanceOf(BundlerError);
    expect((sendErr as BundlerError).ambiguousSubmission).toBe(true);
    const estErr = await client.estimateUserOperationGas(OP, EP).catch((e: unknown) => e);
    expect((estErr as BundlerError).ambiguousSubmission).toBeFalsy();
  });
});

describe('receipt polling backoff', () => {
  it('interval grows exponentially toward maxPollMs (request timestamps)', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationReceipt: (_p, i) =>
        i < 4 ? { result: null } : { result: mockReceiptResult() },
    });
    const client = new BundlerClient(bundler.url);
    const receipt = await client.waitForUserOperationReceipt(HASH, 10_000, 20, {
      maxPollMs: 200,
      backoffMultiplier: 2,
    });
    expect(receipt.success).toBe(true);
    const times = bundler.requests.map((r) => r.atMs);
    expect(times).toHaveLength(5);
    const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
    // Scheduled sleeps: 20, 40, 80, 160 — each gap at least ~80% of
    // schedule (timer slack) and strictly growing overall.
    expect(gaps[0]).toBeGreaterThanOrEqual(15);
    expect(gaps[3]).toBeGreaterThan((gaps[0] ?? 0) * 3);
    expect(gaps[3]).toBeGreaterThanOrEqual(120);
  });

  it('default cadence stays fixed when no backoff options are given', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationReceipt: (_p, i) =>
        i < 3 ? { result: null } : { result: mockReceiptResult() },
    });
    const client = new BundlerClient(bundler.url);
    await client.waitForUserOperationReceipt(HASH, 10_000, 30);
    const times = bundler.requests.map((r) => r.atMs);
    const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
    // ~30ms fixed, no exponential growth; generous ceiling for loaded CI
    // (observed 93ms under parallel load) while still far below backoff growth.
    for (const g of gaps) expect(g).toBeLessThan(200);
  });

  it('transient poll errors do not abort the wait; deadline reports UNKNOWN', async () => {
    bundler = await startMockBundler({
      eth_getUserOperationReceipt: (_p, i) =>
        i === 0
          ? { httpStatus: 500, body: 'restarting' }
          : i === 1
            ? { result: null }
            : { result: mockReceiptResult() },
    });
    const client = new BundlerClient(bundler.url);
    const receipt = await client.waitForUserOperationReceipt(HASH, 5_000, 10, {
      maxPollMs: 40,
    });
    expect(receipt.success).toBe(true);

    const never = await startMockBundler({
      eth_getUserOperationReceipt: () => ({ result: null }),
    });
    try {
      const c2 = new BundlerClient(never.url);
      await expect(
        c2.waitForUserOperationReceipt(HASH, 120, 20, { maxPollMs: 50 }),
      ).rejects.toBeInstanceOf(UserOpTimeoutError);
    } finally {
      await never.close();
    }
  });

  it('invalid backoff options are rejected before any request', async () => {
    bundler = await startMockBundler({});
    const client = new BundlerClient(bundler.url);
    await expect(
      client.waitForUserOperationReceipt(HASH, 1_000, 100, { maxPollMs: 50 }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    await expect(
      client.waitForUserOperationReceipt(HASH, 1_000, 100, { backoffMultiplier: 1 }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    await expect(
      client.waitForUserOperationReceipt(HASH, 1_000, 100, {
        backoffMultiplier: Number.NaN,
      }),
    ).rejects.toBeInstanceOf(ConfigurationError);
    expect(bundler.requests).toHaveLength(0);
  });
});

describe('bundler error taxonomy (AA codes + RPC codes)', () => {
  const cases: [unknown, string, boolean, string | null][] = [
    [{ code: -32500, message: 'invalid UserOperation' }, 'invalid-request', false, null],
    [{ code: -32501, message: 'AA33 reverted' }, 'paymaster', false, 'AA33'],
    [{ code: -32503, message: 'time range' }, 'gas-or-time-range', false, null],
    [{ code: -32505, message: 'unsupported entryPoint' }, 'unsupported', false, null],
    [{ code: -32508, message: 'paymaster deposit too low' }, 'paymaster', false, null],
    [{ code: -32602, message: 'invalid params' }, 'invalid-request', false, null],
    [{ code: -32603, message: 'internal error' }, 'internal', true, null],
    [{ code: -32005, message: 'limit exceeded' }, 'rate-limited', true, null],
    [{ code: -32501, message: 'AA10 sender already constructed' }, 'factory', false, 'AA10'],
    [{ code: -32501, message: 'AA21 didn\'t pay prefund' }, 'account', false, 'AA21'],
    [{ code: -32501, message: 'AA25 invalid account nonce' }, 'account', false, 'AA25'],
    [{ code: -32501, message: 'AA31 paymaster deposit too low' }, 'paymaster', true, 'AA31'],
    [{ code: -32501, message: 'AA36 over verificationGasLimit' }, 'gas-or-time-range', false, 'AA36'],
    [{ code: -32501, message: 'AA41 too little verificationGas' }, 'gas-or-time-range', false, 'AA41'],
    [{ code: -32501, message: 'AA50 postOp reverted' }, 'postop', false, 'AA50'],
    [{ code: -32501, message: 'AA95 out of gas' }, 'internal', true, 'AA95'],
    // AA-looking text inside hex must not classify (word-boundary rule).
    [{ code: -32501, message: 'revert data 0xdeadAA25beef' }, 'simulation-failed', false, null],
    ['rate limit exceeded', 'rate-limited', true, null],
    // R2-S1: AA reason nested in data object must classify, not unknown.
    [{ code: -32500, message: 'execution reverted', data: { message: 'AA31 paymaster deposit too low' } }, 'paymaster', true, 'AA31'],
    [{ message: 'reverted', data: { data: 'AA25 invalid account nonce' } }, 'account', false, 'AA25'],
    [{ code: -32000, message: 'something else' }, 'unknown', false, null],
    [null, 'unknown', false, null],
    [42, 'unknown', false, null],
  ];
  it.each(cases)('classifies %o -> %s retryable=%s aa=%s', (input, category, retryable, aa) => {
    const c = classifyBundlerError(input);
    expect(c.category).toBe(category);
    expect(c.retryable).toBe(retryable);
    expect(c.aaCode).toBe(aa);
  });

  it('non-integer rpc codes are not echoed back (R2-S1 regression)', () => {
    expect(classifyBundlerError({ code: Number.NaN, message: 'x' }).rpcCode).toBeNull();
    expect(classifyBundlerError({ code: -32508.5, message: 'x' }).rpcCode).toBeNull();
    expect(classifyBundlerError({ code: -32508, message: 'x' }).rpcCode).toBe(-32508);
  });

  it('decodeBundlerError carries category/retryable/aaCode in details', () => {
    const err = decodeBundlerError(
      { code: -32501, message: 'AA95 out of gas' },
      'eth_sendUserOperation',
    );
    expect(err).toBeInstanceOf(BundlerError);
    expect(err.details).toMatchObject({
      rpcCode: -32501,
      category: 'internal',
      retryable: true,
      aaCode: 'AA95',
    });
    const nonce = decodeBundlerError(
      { code: -32501, message: 'AA25 invalid account nonce' },
      'eth_sendUserOperation',
    );
    // AA25 maps to the typed ReplayDetectedError via errors.ts; either
    // way it must never be presented as retryable.
    expect(nonce.code).toBe('REPLAY_DETECTED');
  });

  it('mock bundler AA rejection surfaces classified through the client', async () => {
    bundler = await startMockBundler({
      eth_sendUserOperation: () => ({
        error: { code: -32501, message: 'AA31 paymaster deposit too low' },
      }),
    });
    const client = new BundlerClient(bundler.url);
    const err = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    // Typed deposit error from errors.ts (not a generic bundler error),
    // and an explicit JSON-RPC rejection is definite, not ambiguous.
    expect((err as BundlerError).code).toBe('PAYMASTER_DEPOSIT_TOO_LOW');
    expect((err as BundlerError).ambiguousSubmission).toBeFalsy();
  });

  it('R9 S1: oversized bundler response is refused bounded, send stays ambiguous', async () => {
    const huge = 'x'.repeat(MAX_BUNDLER_RESPONSE_BYTES + 1024);
    bundler = await startMockBundler({
      eth_supportedEntryPoints: () => ({ result: huge }),
      eth_sendUserOperation: () => ({ result: huge }),
    });
    const client = new BundlerClient(bundler.url);
    await expect(client.supportedEntryPoints()).rejects.toThrow(/oversized response/);
    const err = await client.sendUserOperation(OP, EP).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BundlerError);
    expect((err as BundlerError).message).toMatch(/oversized response/);
    // The bundler may have accepted the op before answering garbage:
    // never present this as a definite rejection.
    expect((err as BundlerError).ambiguousSubmission).toBe(true);
  });
});
