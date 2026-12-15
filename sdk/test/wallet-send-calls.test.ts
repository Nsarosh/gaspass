/**
 * wallet-send-calls.test.ts — 10H R8 S2: EIP-5792 wallet_sendCalls
 * helper + integration templates + offline demo. Pure/local: scripted
 * EIP-1193 providers, no socket, no chain, no signing. Proves param
 * shapes, fail-closed capability assessment, status classification
 * and polling semantics — not real-wallet interoperability.
 */
import { describe, expect, it } from 'vitest';
import { toHex, type Address, type Hex } from 'viem';
import { GasPassError, GasPassErrorCode, ValidationError } from '../src/errors.js';
import {
  assessPaymasterServiceSupport,
  buildSponsoredSendCallsParams,
  checkPaymasterServiceSupport,
  getSponsoredCallsStatus,
  MAX_SPONSORED_CALLS_ID_LENGTH,
  sendSponsoredCalls,
  showSponsoredCallsStatus,
  waitForSponsoredCalls,
  type Eip1193Provider,
  type SponsoredSendCallsOptions,
} from '../src/walletSendCalls.js';
import { runWalletSendCallsDemo } from '../examples/wallet-send-calls.js';
import { buildClaimCall, sendGaslessBatch } from '../templates/eip5792-sponsored-batch.js';
import { createPaymasterRpcRoute } from '../templates/paymaster-rpc-route.js';
import { ENTRYPOINT_V07_ADDRESS } from '../src/config.js';

const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const TARGET = '0x3333333333333333333333333333333333333333' as Address;
const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const OTHER_POLICY = `0x${'cd'.repeat(32)}` as Hex;
const URL = 'https://sponsor.example/rpc';

const baseOptions = (): SponsoredSendCallsOptions => ({
  from: ACCOUNT,
  calls: [{ to: TARGET, data: '0xdeadbeef' }],
  paymasterServiceUrl: URL,
  policyId: POLICY,
});

const providerReturning = (result: unknown): Eip1193Provider & { seen: Array<{ method: string; params?: unknown }> } => {
  const seen: Array<{ method: string; params?: unknown }> = [];
  return {
    seen,
    async request(args) {
      seen.push(args);
      return result;
    },
  };
};

describe('buildSponsoredSendCallsParams', () => {
  it('builds exact EIP-5792 v2 params with paymasterService capability and Atlantic default', () => {
    const params = buildSponsoredSendCallsParams({
      ...baseOptions(),
      calls: [
        { to: TARGET, data: '0xdeadbeef', value: 5n },
        { to: TARGET, data: '0xcafebabe' },
      ],
    });
    expect(params.version).toBe('2.0.0');
    expect(params.from).toBe(ACCOUNT);
    expect(params.chainId).toBe(toHex(688689));
    expect(params.atomicRequired).toBe(true);
    expect(params.calls).toEqual([
      { to: TARGET, data: '0xdeadbeef', value: '0x5' },
      { to: TARGET, data: '0xcafebabe', value: '0x0' },
    ]);
    expect(params.capabilities.paymasterService).toEqual({ url: URL, context: { policyId: POLICY } });
    expect(params.id).toBeUndefined();
  });

  it('honours explicit chainId, atomicRequired=false, id, context and extra capabilities', () => {
    const params = buildSponsoredSendCallsParams({
      ...baseOptions(),
      chainId: 31337,
      atomicRequired: false,
      id: 'batch-9',
      paymasterContext: { tier: 'pro' },
      extraCapabilities: { sessionKeys: { supported: true } },
    });
    expect(params.chainId).toBe('0x7a69');
    expect(params.atomicRequired).toBe(false);
    expect(params.id).toBe('batch-9');
    expect(params.capabilities.paymasterService.context).toEqual({ tier: 'pro', policyId: POLICY });
    expect(params.capabilities.sessionKeys).toEqual({ supported: true });
  });

  it('rejects empty calls, zero from/target, selector-less data and negative value before any prompt', () => {
    expect(() => buildSponsoredSendCallsParams({ ...baseOptions(), calls: [] })).toThrow(ValidationError);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), from: '0x0000000000000000000000000000000000000000' as Address }),
    ).toThrow(/zero address/);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), calls: [{ to: TARGET, data: '0x' }] }),
    ).toThrow(/at least 4 bytes/);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), calls: [{ to: TARGET, data: '0xdeadbeef', value: -1n }] }),
    ).toThrow(ValidationError);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), calls: [{ to: TARGET, data: '0xdeadbe' }] }),
    ).toThrow(ValidationError);
  });

  it('rejects policy/context contradiction, capability override, bad URL and maxCalls breach', () => {
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), paymasterContext: { policyId: OTHER_POLICY } }),
    ).toThrow(/contradicts/);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), extraCapabilities: { paymasterService: { url: 'https://evil.example' } } }),
    ).toThrow(/must not redefine paymasterService/);
    expect(() => buildSponsoredSendCallsParams({ ...baseOptions(), paymasterServiceUrl: 'ftp://x' })).toThrow(ValidationError);
    expect(() =>
      buildSponsoredSendCallsParams({
        ...baseOptions(),
        maxCalls: 1,
        calls: [
          { to: TARGET, data: '0xdeadbeef' },
          { to: TARGET, data: '0xcafebabe' },
        ],
      }),
    ).toThrow(/maxCalls/);
  });
});

describe('sendSponsoredCalls', () => {
  it('sends wallet_sendCalls with [params] and returns the {id} batch id', async () => {
    const provider = providerReturning({ id: 'abc' });
    const { id, params } = await sendSponsoredCalls(provider, baseOptions());
    expect(id).toBe('abc');
    expect(provider.seen).toEqual([{ method: 'wallet_sendCalls', params: [params] }]);
  });

  it('accepts a bare string id from older wallets', async () => {
    const { id } = await sendSponsoredCalls(providerReturning('bare-id'), baseOptions());
    expect(id).toBe('bare-id');
  });

  it('missing id is a typed unknown-outcome error, never a guessed id', async () => {
    await expect(sendSponsoredCalls(providerReturning({}), baseOptions())).rejects.toMatchObject({
      code: GasPassErrorCode.WALLET_PROVIDER_ERROR,
    });
    await expect(sendSponsoredCalls(providerReturning({ id: '' }), baseOptions())).rejects.toBeInstanceOf(GasPassError);
  });

  it('provider rejection preserves the numeric code (4001 user-rejected) and never retries', async () => {
    let calls = 0;
    const provider: Eip1193Provider = {
      async request() {
        calls += 1;
        throw Object.assign(new Error('User rejected the request'), { code: 4001 });
      },
    };
    const err = await sendSponsoredCalls(provider, baseOptions()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).code).toBe(GasPassErrorCode.WALLET_PROVIDER_ERROR);
    expect((err as GasPassError).details).toMatchObject({ providerCode: 4001 });
    expect(calls).toBe(1);
  });

  it('rejects a non-provider before building params', async () => {
    await expect(sendSponsoredCalls({} as Eip1193Provider, baseOptions())).rejects.toThrow(ValidationError);
  });
});

describe('getSponsoredCallsStatus / waitForSponsoredCalls', () => {
  it('classifies EIP-5792 categories (1xx/2xx/4xx/5xx/6xx) and extracts only well-formed receipt hashes', async () => {
    const hash = `0x${'42'.repeat(32)}`;
    const cases: Array<[number, string]> = [
      [100, 'pending'],
      [101, 'pending'],
      [200, 'success'],
      [201, 'success'],
      [400, 'failure'],
      [500, 'failure'],
      // 6xx = partial chain failure: some effects may be on-chain.
      // It must never read as plain failure (apps would re-send and
      // duplicate the calls that succeeded).
      [600, 'partial'],
      [601, 'partial'],
      [300, 'unknown'],
      [700, 'unknown'],
      [99, 'unknown'],
    ];
    for (const [code, state] of cases) {
      const status = await getSponsoredCallsStatus(
        providerReturning({
          id: 'b1',
          status: code,
          // 6xx partial cannot be atomic (R15 contradiction guard).
          atomic: state !== 'partial',
          chainId: toHex(688689),
          receipts: [{ transactionHash: hash }, { transactionHash: '0x1234' }, { nope: true }],
        }),
        'b1',
      );
      expect(status.state).toBe(state);
      expect(status.statusCode).toBe(code);
      expect(status.chainId).toBe(688689);
      expect(status.transactionHashes).toEqual([hash]);
    }
  });

  it('malformed status throws instead of classifying as success', async () => {
    await expect(getSponsoredCallsStatus(providerReturning({ status: '200' }), 'b1')).rejects.toMatchObject({
      code: GasPassErrorCode.WALLET_PROVIDER_ERROR,
    });
    await expect(getSponsoredCallsStatus(providerReturning(null), 'b1')).rejects.toBeInstanceOf(GasPassError);
    await expect(getSponsoredCallsStatus(providerReturning({ status: 200, receipts: {} }), 'b1')).rejects.toBeInstanceOf(GasPassError);
  });

  it('wait polls pending -> success and reports every status via onStatus', async () => {
    const codes = [100, 100, 200];
    const provider: Eip1193Provider = {
      async request() {
        return { id: 'b1', status: codes.shift() ?? 200 };
      },
    };
    const seen: string[] = [];
    let now = 0;
    const status = await waitForSponsoredCalls(provider, 'b1', {
      timeoutMs: 10_000,
      pollMs: 100,
      sleep: async (ms) => {
        now += ms;
      },
      nowMs: () => now,
      onStatus: (s) => seen.push(s.state),
    });
    expect(status.state).toBe('success');
    expect(seen).toEqual(['pending', 'pending', 'success']);
  });

  it('wait resolves (not throws) on failure so apps branch on state', async () => {
    const status = await waitForSponsoredCalls(providerReturning({ id: 'b1', status: 500 }), 'b1');
    expect(status.state).toBe('failure');
  });

  it('wait resolves on partial (600) as its own terminal state, not failure', async () => {
    const codes = [100, 600];
    const provider: Eip1193Provider = {
      async request() {
        return { id: 'b1', status: codes.shift() ?? 600 };
      },
    };
    const status = await waitForSponsoredCalls(provider, 'b1', {
      timeoutMs: 10_000,
      pollMs: 1,
      sleep: async () => {},
    });
    expect(status.state).toBe('partial');
    expect(status.statusCode).toBe(600);
  });

  it('wait deadline bounds a hung status request (provider never answers)', async () => {
    const provider: Eip1193Provider = {
      request: () => new Promise<never>(() => {}),
    };
    const started = Date.now();
    const err = await waitForSponsoredCalls(provider, 'b1', {
      timeoutMs: 60,
      pollMs: 10,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).code).toBe(GasPassErrorCode.WALLET_CALLS_TIMEOUT);
    expect((err as Error).message).toMatch(/do not re-send/);
    // Bounded by the budget, not by the hung provider.
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('timeout while pending throws WALLET_CALLS_TIMEOUT naming the id — not a failure verdict', async () => {
    let now = 0;
    const err = await waitForSponsoredCalls(providerReturning({ id: 'b1', status: 100 }), 'b1', {
      timeoutMs: 250,
      pollMs: 100,
      sleep: async (ms) => {
        now += ms;
      },
      nowMs: () => now,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).code).toBe(GasPassErrorCode.WALLET_CALLS_TIMEOUT);
    expect((err as Error).message).toMatch(/do not re-send/);
  });
});

describe('capability assessment', () => {
  it('supported only on explicit paymasterService.supported for the exact chain', () => {
    const caps = { [toHex(688689)]: { atomic: { status: 'ready' }, paymasterService: { supported: true } } };
    const result = assessPaymasterServiceSupport(caps);
    expect(result.support).toBe('supported');
    expect(result.atomicStatus).toBe('ready');
    // Same wallet, different chain: unconfirmed, not supported.
    expect(assessPaymasterServiceSupport(caps, 31337).support).toBe('unknown');
  });

  it('chain entry without paymasterService is unsupported; malformed is unknown', () => {
    expect(assessPaymasterServiceSupport({ [toHex(688689)]: { atomic: { status: 'supported' } } }).support).toBe('unsupported');
    expect(
      assessPaymasterServiceSupport({ [toHex(688689)]: { paymasterService: { supported: false } } }).support,
    ).toBe('unsupported');
    expect(assessPaymasterServiceSupport(null).support).toBe('unknown');
    expect(assessPaymasterServiceSupport({}).support).toBe('unknown');
    expect(assessPaymasterServiceSupport('yes').support).toBe('unknown');
  });

  it('chain-key casing and zero-padding do not hide a supporting wallet', () => {
    // Atlantic 688689 = 0xa8231; wallets variously emit 0xA8231 / 0x0a8231.
    expect(
      assessPaymasterServiceSupport({ '0xA8231': { paymasterService: { supported: true } } }).support,
    ).toBe('supported');
    expect(
      assessPaymasterServiceSupport({ '0x0a8231': { paymasterService: { supported: true } } }).support,
    ).toBe('supported');
  });

  it('a different chain under any casing never counts as support', () => {
    expect(
      assessPaymasterServiceSupport({ '0xA8232': { paymasterService: { supported: true } } }).support,
    ).toBe('unknown');
    expect(
      assessPaymasterServiceSupport({ '688689': { paymasterService: { supported: true } } }).support,
    ).toBe('unknown');
  });

  it('checkPaymasterServiceSupport asks wallet_getCapabilities and maps rejection to unknown', async () => {
    const provider = providerReturning({ [toHex(688689)]: { paymasterService: { supported: true } } });
    expect((await checkPaymasterServiceSupport(provider, ACCOUNT)).support).toBe('supported');
    expect(provider.seen[0]).toEqual({
      method: 'wallet_getCapabilities',
      params: [ACCOUNT, [toHex(688689)]],
    });
    const rejecting: Eip1193Provider = {
      async request() {
        throw Object.assign(new Error('method not found'), { code: 4200 });
      },
    };
    const unknown = await checkPaymasterServiceSupport(rejecting, ACCOUNT);
    expect(unknown.support).toBe('unknown');
    expect(unknown.reason).toMatch(/4200/);
  });
});

describe('integration templates + offline demo', () => {
  it('demo: scripted wallet calls the real ERC-7677 handler and the batch succeeds', async () => {
    const result = await runWalletSendCallsDemo();
    expect(result.support).toBe('supported');
    expect(result.batchId).toBe('demo-batch-1');
    expect(result.paymaster).toBe(PAYMASTER);
    expect(result.policyId.toLowerCase()).toBe(POLICY);
    expect(result.validUntil).toBe(1_800_000_000n + 900n);
    expect(result.finalState).toBe('success');
    expect(result.transactionHashes).toHaveLength(1);
  });

  it('template: unsupported wallet stops before wallet_sendCalls (no silent unsponsored send)', async () => {
    const methods: string[] = [];
    const provider: Eip1193Provider = {
      async request({ method }) {
        methods.push(method);
        return { [toHex(688689)]: { atomic: { status: 'supported' } } };
      },
    };
    const outcome = await sendGaslessBatch(provider, ACCOUNT, [buildClaimCall(TARGET)]);
    expect(outcome.kind).toBe('unsupported-wallet');
    expect(methods).toEqual(['wallet_getCapabilities']);
  });

  it('template route: web-standard POST handler answers ERC-7677 and refuses junk', async () => {
    const POST = createPaymasterRpcRoute({
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      nowSeconds: () => 1_800_000_000n,
    });
    const ok = await POST(
      new Request('https://sponsor.example/api/paymaster', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'pm_getPaymasterStubData',
          params: [{ sender: ACCOUNT }, ENTRYPOINT_V07_ADDRESS, toHex(688689), { policyId: POLICY }],
        }),
      }),
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { result: { paymaster: string; isFinal: boolean } };
    expect(body.result.paymaster).toBe(PAYMASTER);
    expect(body.result.isFinal).toBe(true);

    const batch = await POST(
      new Request('https://sponsor.example/api/paymaster', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '[]',
      }),
    );
    expect(batch.status).toBe(400);
    const wrongType = await POST(
      new Request('https://sponsor.example/api/paymaster', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '{}',
      }),
    );
    expect(wrongType.status).toBe(415);
  });

  it('template route: body cap is enforced while streaming, not after buffering (A-Z S1)', async () => {
    const POST = createPaymasterRpcRoute(
      {
        paymasterAddress: PAYMASTER,
        policyId: POLICY,
        nowSeconds: () => 1_800_000_000n,
      },
      { maxBodyBytes: 64 },
    );
    // An endless body: buffering it whole (the old request.text()
    // path) would never return; the streaming cap must cut it off
    // after the first over-cap chunk and cancel the stream.
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new TextEncoder().encode('x'.repeat(128)));
      },
      cancel() {
        cancelled = true;
      },
    });
    const streamed = await POST(
      new Request('https://sponsor.example/api/paymaster', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: stream,
        // Node's fetch requires duplex for stream bodies.
        duplex: 'half',
      } as RequestInit),
    );
    expect(streamed.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(3);

    // A declared Content-Length over the cap is refused up front.
    const declared = await POST(
      new Request('https://sponsor.example/api/paymaster', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': '9999' },
        body: '{}',
      }),
    );
    expect(declared.status).toBe(413);
  });
});

describe('Round 12: wallet_showCallsStatus + batch-id bound + atomic warning', () => {
  it('showSponsoredCallsStatus asks the wallet to show the batch (read-only recovery path)', async () => {
    const provider = providerReturning(null);
    await expect(showSponsoredCallsStatus(provider, '0xbatch1')).resolves.toBeUndefined();
    expect(provider.seen).toEqual([{ method: 'wallet_showCallsStatus', params: ['0xbatch1'] }]);
  });

  it('showSponsoredCallsStatus surfaces an unknown-id rejection with its provider code', async () => {
    const provider: Eip1193Provider = {
      async request() {
        throw Object.assign(new Error('unknown batch id'), { code: 5730 });
      },
    };
    const err = await showSponsoredCallsStatus(provider, '0xnope').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).code).toBe(GasPassErrorCode.WALLET_PROVIDER_ERROR);
    expect((err as GasPassError).details).toMatchObject({ providerCode: 5730 });
  });

  it('rejects an over-long caller id before any wallet prompt; exactly-at-bound passes', () => {
    const atBound = `0x${'a'.repeat(MAX_SPONSORED_CALLS_ID_LENGTH - 2)}`;
    expect(buildSponsoredSendCallsParams({ ...baseOptions(), id: atBound }).id).toBe(atBound);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), id: `${atBound}a` }),
    ).toThrow(ValidationError);
  });

  it('rejects an over-long id in status queries without contacting the wallet', async () => {
    const provider = providerReturning({ status: 200 });
    const tooLong = 'x'.repeat(MAX_SPONSORED_CALLS_ID_LENGTH + 1);
    await expect(getSponsoredCallsStatus(provider, tooLong)).rejects.toBeInstanceOf(ValidationError);
    await expect(showSponsoredCallsStatus(provider, tooLong)).rejects.toBeInstanceOf(ValidationError);
    expect(provider.seen).toEqual([]);
  });

  it('warns when paymaster support exists but atomic batching is unsupported', () => {
    const verdict = assessPaymasterServiceSupport({
      '0xa8231': {
        paymasterService: { supported: true },
        atomic: { status: 'unsupported' },
      },
    });
    expect(verdict.support).toBe('supported');
    expect(verdict.atomicStatus).toBe('unsupported');
    expect(verdict.reason).toContain('atomicRequired: false');
    const clean = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true }, atomic: { status: 'supported' } },
    });
    expect(clean.reason).not.toContain('atomicRequired: false');
  });
});

describe('Round 13: wallet response identity integrity + JSON capabilities', () => {
  it('status naming a different batch is never classified for this batch', async () => {
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'other-batch', status: 200 }), 'b1'),
    ).rejects.toMatchObject({ code: GasPassErrorCode.WALLET_PROVIDER_ERROR });
    // Omitted id still echoes the requested one (wallet shorthand).
    const status = await getSponsoredCallsStatus(providerReturning({ status: 200 }), 'b1');
    expect(status.id).toBe('b1');
    expect(status.state).toBe('success');
  });

  it('duplicate receipt hashes are reported once, in order', async () => {
    const h1 = `0x${'11'.repeat(32)}`;
    const h2 = `0x${'22'.repeat(32)}`;
    const status = await getSponsoredCallsStatus(
      providerReturning({
        id: 'b1',
        status: 200,
        receipts: [{ transactionHash: h1 }, { transactionHash: h1 }, { transactionHash: h2 }],
      }),
      'b1',
    );
    expect(status.transactionHashes).toEqual([h1, h2]);
  });

  it('wallet returning a different id than the caller pinned is an unknown-outcome error', async () => {
    const err = await sendSponsoredCalls(providerReturning({ id: 'wallet-id' }), {
      ...baseOptions(),
      id: 'persisted-id',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).details).toMatchObject({
      requestedId: 'persisted-id',
      returnedId: 'wallet-id',
    });
    expect((err as Error).message).toMatch(/do not re-send/);
    // Same id back is the normal path.
    const ok = await sendSponsoredCalls(providerReturning({ id: 'persisted-id' }), {
      ...baseOptions(),
      id: 'persisted-id',
    });
    expect(ok.id).toBe('persisted-id');
  });

  it('over-long wallet-returned id is surfaced, not handed back as pollable', async () => {
    const tooLong = 'x'.repeat(MAX_SPONSORED_CALLS_ID_LENGTH + 1);
    const err = await sendSponsoredCalls(providerReturning({ id: tooLong }), baseOptions()).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GasPassError);
    expect((err as GasPassError).details).toMatchObject({ returnedId: tooLong });
  });

  it('non-JSON capability values fail at build time, naming the path', () => {
    expect(() =>
      buildSponsoredSendCallsParams({
        ...baseOptions(),
        extraCapabilities: { sessionKeys: { expiry: 10n } },
      }),
    ).toThrow(/extraCapabilities\.sessionKeys\.expiry must be a JSON value/);
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), paymasterContext: { tier: undefined } }),
    ).toThrow(/paymasterContext\.tier/);
    expect(() =>
      buildSponsoredSendCallsParams({
        ...baseOptions(),
        calls: [{ to: TARGET, data: '0xdeadbeef', capabilities: { limit: Number.NaN } }],
      }),
    ).toThrow(/finite JSON number/);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), extraCapabilities: circular }),
    ).toThrow(/circular/);
  });

  it('built params are a snapshot: later caller mutation does not leak in', () => {
    const context: Record<string, unknown> = { tier: 'pro', nested: { cap: 5 } };
    const extra: Record<string, unknown> = { sessionKeys: { supported: true } };
    const params = buildSponsoredSendCallsParams({
      ...baseOptions(),
      paymasterContext: context,
      extraCapabilities: extra,
    });
    (context.nested as Record<string, unknown>).cap = 999;
    (extra.sessionKeys as Record<string, unknown>).supported = false;
    expect(params.capabilities.paymasterService.context).toEqual({
      tier: 'pro',
      nested: { cap: 5 },
      policyId: POLICY,
    });
    expect(params.capabilities.sessionKeys).toEqual({ supported: true });
  });

  it('conflicting duplicate chain-key spellings are ambiguous (unknown), agreeing ones pass', () => {
    const conflict = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true } },
      '0x0A8231': { paymasterService: { supported: false } },
    });
    expect(conflict.support).toBe('unknown');
    expect(conflict.reason).toMatch(/conflicting/);
    const agree = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true } },
      '0x0A8231': { paymasterService: { supported: true } },
    });
    expect(agree.support).toBe('supported');
  });

  it('atomic "ready" warns an account upgrade may precede an atomic batch', () => {
    const verdict = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true }, atomic: { status: 'ready' } },
    });
    expect(verdict.support).toBe('supported');
    expect(verdict.reason).toMatch(/upgrade/);
  });
});

describe('Round 14: receipt-verdict integrity + plain-JSON strictness', () => {
  const h1 = `0x${'11'.repeat(32)}`;
  const h1Upper = `0x${'11'.repeat(31)}1A`;
  const h1UpperLower = `0x${'11'.repeat(31)}1a`;

  it('success over a reverted receipt (and failure over a landed one) is unknown, not classified', async () => {
    await expect(
      getSponsoredCallsStatus(
        providerReturning({ id: 'b1', status: 200, receipts: [{ transactionHash: h1, status: '0x0' }] }),
        'b1',
      ),
    ).rejects.toMatchObject({ code: GasPassErrorCode.WALLET_PROVIDER_ERROR });
    await expect(
      getSponsoredCallsStatus(
        providerReturning({ id: 'b1', status: 500, receipts: [{ transactionHash: h1, status: '0x1' }] }),
        'b1',
      ),
    ).rejects.toThrow(/contradicts/);
    // Partial (6xx) may legitimately mix landed and reverted receipts.
    const partial = await getSponsoredCallsStatus(
      providerReturning({
        id: 'b1',
        status: 600,
        receipts: [
          { transactionHash: h1, status: '0x1' },
          { transactionHash: `0x${'22'.repeat(32)}`, status: '0x0' },
        ],
      }),
      'b1',
    );
    expect(partial.state).toBe('partial');
    expect(partial.transactionHashes).toHaveLength(2);
    // Garbage receipt status is malformed, never guessed.
    await expect(
      getSponsoredCallsStatus(
        providerReturning({ id: 'b1', status: 200, receipts: [{ transactionHash: h1, status: '0x2' }] }),
        'b1',
      ),
    ).rejects.toThrow(/0x0 or 0x1/);
  });

  it('success with receipts but no usable hash, and malformed identity fields, throw', async () => {
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, receipts: [{ nope: true }] }), 'b1'),
    ).rejects.toThrow(/no valid transaction hash|none of its receipts/);
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, version: '1.0.0' }), 'b1'),
    ).rejects.toThrow(/version/);
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, atomic: 'yes' }), 'b1'),
    ).rejects.toThrow(/atomic must be a boolean/);
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, chainId: '688689' }), 'b1'),
    ).rejects.toThrow(/chainId must be a hex/);
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, chainId: '0x0' }), 'b1'),
    ).rejects.toThrow(/positive safe-integer/);
    // Omitted identity fields remain tolerated shorthand.
    const ok = await getSponsoredCallsStatus(providerReturning({ status: 200 }), 'b1');
    expect(ok.state).toBe('success');
  });

  it('receipt hash dedupe is case-insensitive', async () => {
    const status = await getSponsoredCallsStatus(
      providerReturning({
        id: 'b1',
        status: 200,
        receipts: [{ transactionHash: h1Upper }, { transactionHash: h1UpperLower }],
      }),
      'b1',
    );
    expect(status.transactionHashes).toEqual([h1Upper]);
  });

  it('class instances, sparse arrays, symbol keys and getters are not plain JSON', () => {
    const bad: Array<Record<string, unknown>> = [
      { when: new Date(0) },
      { set: new Map([['a', 1]]) },
      { list: [1, , 3] },
      { [Symbol('k')]: 1 },
      Object.defineProperty({}, 'tier', { enumerable: true, get: () => 'pro' }),
      Object.defineProperty({}, 'tier', { enumerable: false, value: 'pro' }),
    ];
    for (const extraCapabilities of bad) {
      expect(() => buildSponsoredSendCallsParams({ ...baseOptions(), extraCapabilities })).toThrow(
        ValidationError,
      );
    }
    // Null-prototype plain objects are still JSON objects.
    const nullProto: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    nullProto.tier = 'pro';
    expect(
      buildSponsoredSendCallsParams({ ...baseOptions(), extraCapabilities: nullProto }).capabilities.tier,
    ).toBe('pro');
  });

  it('per-call paymasterService is rejected (top-level capability only)', () => {
    expect(() =>
      buildSponsoredSendCallsParams({
        ...baseOptions(),
        calls: [{ to: TARGET, data: '0xdeadbeef', capabilities: { paymasterService: { url: URL } } }],
      }),
    ).toThrow(/must not redefine paymasterService/);
  });

  it('provider mutating the params it was given cannot rewrite the returned snapshot', async () => {
    const provider: Eip1193Provider = {
      async request(args) {
        const wire = (args.params as Array<Record<string, unknown>>)[0] as Record<string, unknown>;
        wire.atomicRequired = false;
        (wire.calls as unknown[]).length = 0;
        return { id: 'b1' };
      },
    };
    const { params } = await sendSponsoredCalls(provider, baseOptions());
    expect(params.atomicRequired).toBe(true);
    expect(params.calls).toHaveLength(1);
  });

  it('duplicate chain spellings disagreeing on atomic status are unknown; unrecognized atomic warns', () => {
    const conflict = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true }, atomic: { status: 'supported' } },
      '0x0A8231': { paymasterService: { supported: true }, atomic: { status: 'unsupported' } },
    });
    expect(conflict.support).toBe('unknown');
    const weird = assessPaymasterServiceSupport({
      '0xa8231': { paymasterService: { supported: true }, atomic: { status: 'maybe' } },
    });
    expect(weird.support).toBe('supported');
    expect(weird.reason).toMatch(/unrecognized atomic status/);
  });

  it('wait validates hooks/clock and bounds a hung injected sleep', async () => {
    const pending = providerReturning({ id: 'b1', status: 100 });
    await expect(
      waitForSponsoredCalls(pending, 'b1', { sleep: 5 as unknown as () => Promise<void> }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(waitForSponsoredCalls(pending, 'b1', { nowMs: () => Number.NaN })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      waitForSponsoredCalls(pending, 'b1', {
        timeoutMs: 30,
        pollMs: 10,
        sleep: () => new Promise<void>(() => undefined),
      }),
    ).rejects.toMatchObject({ code: GasPassErrorCode.WALLET_CALLS_TIMEOUT });
    // daily1214 S1: timeout/poll above 2^31-1 ms overflow the
    // setTimeout races to 1 ms (spurious instant timeout) — refused.
    await expect(
      waitForSponsoredCalls(pending, 'b1', { timeoutMs: 2_147_483_648 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      waitForSponsoredCalls(pending, 'b1', { pollMs: 2_147_483_648 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('R15: unknown option keys are rejected, never silently ignored (typo guard)', async () => {
    expect(() =>
      buildSponsoredSendCallsParams({ ...baseOptions(), atomicRequire: false } as unknown as SponsoredSendCallsOptions),
    ).toThrow(/unknown option "atomicRequire"/);
    expect(() =>
      buildSponsoredSendCallsParams({
        ...baseOptions(),
        calls: [{ to: TARGET, data: '0xdeadbeef', valeu: 5n }],
      } as unknown as SponsoredSendCallsOptions),
    ).toThrow(/unknown option "valeu"/);
    await expect(
      waitForSponsoredCalls(providerReturning({ id: 'b1', status: 200 }), 'b1', {
        timoutMs: 5,
      } as unknown as Parameters<typeof waitForSponsoredCalls>[2]),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('R15: expectedChainId mismatch and atomic+partial contradiction throw', async () => {
    const wrongChain = providerReturning({ id: 'b1', status: 200, chainId: '0x1', receipts: [] });
    await expect(getSponsoredCallsStatus(wrongChain, 'b1', { expectedChainId: 688689 })).rejects.toMatchObject({
      code: GasPassErrorCode.WALLET_PROVIDER_ERROR,
    });
    const rightChain = providerReturning({ id: 'b1', status: 200, chainId: '0xa8231', receipts: [] });
    await expect(getSponsoredCallsStatus(rightChain, 'b1', { expectedChainId: 688689 })).resolves.toMatchObject({
      state: 'success',
      chainId: 688689,
    });
    // Omitted chainId stays tolerated shorthand.
    await expect(
      getSponsoredCallsStatus(providerReturning({ id: 'b1', status: 200, receipts: [] }), 'b1', {
        expectedChainId: 688689,
      }),
    ).resolves.toMatchObject({ state: 'success' });
    await expect(
      waitForSponsoredCalls(wrongChain, 'b1', { expectedChainId: 688689, timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: GasPassErrorCode.WALLET_PROVIDER_ERROR });
    const contradiction = providerReturning({ id: 'b1', status: 600, atomic: true, receipts: [] });
    await expect(getSponsoredCallsStatus(contradiction, 'b1')).rejects.toMatchObject({
      code: GasPassErrorCode.WALLET_PROVIDER_ERROR,
    });
    const honestPartial = providerReturning({ id: 'b1', status: 600, atomic: false, receipts: [] });
    await expect(getSponsoredCallsStatus(honestPartial, 'b1')).resolves.toMatchObject({ state: 'partial' });
  });

  it('R15: malformed atomic capability is unknown, not silently dropped', () => {
    for (const atomic of ['supported', { status: 1 }, null, {}]) {
      const verdict = assessPaymasterServiceSupport({
        '0xa8231': { paymasterService: { supported: true }, atomic },
      });
      expect(verdict.support).toBe('unknown');
      expect(verdict.reason).toMatch(/malformed atomic/);
    }
  });
});
