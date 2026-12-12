/**
 * paymaster-rpc-server.test.ts — 10H R8 S2: runnable ERC-7677
 * paymaster RPC server example over real HTTP on an ephemeral
 * loopback port. No chain, no key, no external network. Proves the
 * transport hardening (method/content-type/body cap/rate limit/CORS
 * allowlist/health) around the pure handler.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { toHex, type Address, type Hex } from 'viem';
import { ENTRYPOINT_V07_ADDRESS } from '../src/config.js';
import {
  createPaymasterRpcHttpServer,
  parsePaymasterRpcServerEnv,
  type PaymasterRpcServerOptions,
} from '../examples/paymaster-rpc-server.js';

const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const OTHER = '0x4444444444444444444444444444444444444444' as Address;

let server: Server | undefined;
afterEach(async () => {
  if (server !== undefined) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

async function start(options: Partial<PaymasterRpcServerOptions> = {}): Promise<string> {
  server = createPaymasterRpcHttpServer({
    handler: {
      paymasterAddress: PAYMASTER,
      policyId: POLICY,
      nowSeconds: () => 1_800_000_000n,
    },
    ...options,
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address !== 'object') throw new Error('no address');
  return `http://127.0.0.1:${address.port}`;
}

const stubBody = (sender: Address = ACCOUNT): string =>
  JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    method: 'pm_getPaymasterStubData',
    params: [{ sender, nonce: '0x0', callData: '0xdeadbeef' }, ENTRYPOINT_V07_ADDRESS, toHex(688689), {}],
  });

const post = (base: string, body: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${base}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

describe('parsePaymasterRpcServerEnv', () => {
  it('parses required + optional env into handler config with loopback defaults', () => {
    const config = parsePaymasterRpcServerEnv({
      GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
      GASPASS_POLICY_ID: POLICY,
      GASPASS_SPONSOR_NAME: 'My App',
      GASPASS_ALLOWED_SENDERS: `${ACCOUNT}, ${OTHER}`,
      GASPASS_CORS_ORIGINS: 'https://app.example, http://localhost:3000',
    });
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(8787);
    expect(config.corsOrigins).toEqual(['https://app.example', 'http://localhost:3000']);
    expect(config.handler.paymasterAddress).toBe(PAYMASTER);
    expect(config.handler.policyId).toBe(POLICY);
    expect(config.handler.sponsor).toEqual({ name: 'My App' });
    expect(config.handler.authorize).toBeTypeOf('function');
  });

  it('fails fast naming missing/invalid values; never invents a paymaster or policy', () => {
    expect(() => parsePaymasterRpcServerEnv({})).toThrow(/GASPASS_PAYMASTER_ADDRESS/);
    expect(() => parsePaymasterRpcServerEnv({ GASPASS_PAYMASTER_ADDRESS: PAYMASTER })).toThrow(/GASPASS_POLICY_ID/);
    expect(() =>
      parsePaymasterRpcServerEnv({
        GASPASS_PAYMASTER_ADDRESS: '0x0000000000000000000000000000000000000000',
        GASPASS_POLICY_ID: POLICY,
      }),
    ).toThrow(/zero address/);
    expect(() =>
      parsePaymasterRpcServerEnv({
        GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
        GASPASS_POLICY_ID: POLICY,
        PORT: '99999',
      }),
    ).toThrow(/PORT/);
    expect(() =>
      parsePaymasterRpcServerEnv({
        GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
        GASPASS_POLICY_ID: POLICY,
        GASPASS_CORS_ORIGINS: 'https://app.example/path',
      }),
    ).toThrow(/exact http\(s\) origin/);
    expect(() =>
      parsePaymasterRpcServerEnv({
        GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
        GASPASS_POLICY_ID: POLICY,
        GASPASS_ALLOWED_SENDERS: 'not-an-address',
      }),
    ).toThrow(/GASPASS_ALLOWED_SENDERS/);
  });
});

describe('paymaster RPC HTTP server', () => {
  it('answers pm_getPaymasterStubData over HTTP with isFinal and no-store headers', async () => {
    const base = await start();
    const res = await post(base, stubBody());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = (await res.json()) as { id: number; result: { paymaster: string; isFinal: boolean } };
    expect(body.id).toBe(7);
    expect(body.result.paymaster).toBe(PAYMASTER);
    expect(body.result.isFinal).toBe(true);
  });

  it('healthz reveals only liveness; unknown paths 404; GET /rpc 405', async () => {
    const base = await start();
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    const get = await fetch(`${base}/rpc`);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toMatch(/POST/);
  });

  it('refuses wrong content-type, malformed JSON and batch arrays with JSON-RPC errors', async () => {
    const base = await start();
    const wrongType = await fetch(`${base}/rpc`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect(wrongType.status).toBe(415);
    const malformed = await post(base, '{nope');
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { error: { code: number } }).error.code).toBe(-32700);
    const batch = await post(base, `[${stubBody()}]`);
    expect(batch.status).toBe(400);
  });

  it('caps body size (413) without invoking the handler', async () => {
    const base = await start({ maxBodyBytes: 64 });
    const res = await post(base, stubBody());
    expect(res.status).toBe(413);
  });

  it('rate-limits per IP with 429 + Retry-After, then recovers next window', async () => {
    let now = 1_000_000;
    const base = await start({ rateLimitPerWindow: 2, rateLimitWindowMs: 60_000, nowMs: () => now });
    expect((await post(base, stubBody())).status).toBe(200);
    expect((await post(base, stubBody())).status).toBe(200);
    const limited = await post(base, stubBody());
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    now += 60_000;
    expect((await post(base, stubBody())).status).toBe(200);
  });

  it('CORS only for exact listed origins; preflight grants nothing to others', async () => {
    const base = await start({ corsOrigins: ['https://app.example'] });
    const allowed = await post(base, stubBody(), { origin: 'https://app.example' });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example');
    const denied = await post(base, stubBody(), { origin: 'https://evil.example' });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${base}/rpc`, {
      method: 'OPTIONS',
      headers: { origin: 'https://app.example', 'access-control-request-method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-methods')).toBe('POST');
    const badPreflight = await fetch(`${base}/rpc`, {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(badPreflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('sender allowlist from env gates sponsorship (-32000) for unlisted senders', async () => {
    const config = parsePaymasterRpcServerEnv({
      GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
      GASPASS_POLICY_ID: POLICY,
      GASPASS_ALLOWED_SENDERS: ACCOUNT,
    });
    const base = await start({ handler: { ...config.handler, nowSeconds: () => 1_800_000_000n } });
    const ok = (await (await post(base, stubBody(ACCOUNT))).json()) as { result?: unknown };
    expect(ok.result).toBeDefined();
    const refused = (await (await post(base, stubBody(OTHER))).json()) as { error: { code: number } };
    expect(refused.error.code).toBe(-32000);
  });

  it('R9 S1: slowloris timeouts are bounded; unsafe-integer env values fail fast', async () => {
    await start();
    expect(server!.headersTimeout).toBe(5_000);
    expect(server!.requestTimeout).toBe(10_000);
    expect(server!.keepAliveTimeout).toBe(5_000);
    // A chain id beyond MAX_SAFE_INTEGER would silently round to a
    // different chain; it must be a startup error instead.
    expect(() =>
      parsePaymasterRpcServerEnv({
        GASPASS_PAYMASTER_ADDRESS: PAYMASTER,
        GASPASS_POLICY_ID: POLICY,
        GASPASS_CHAIN_ID: '99999999999999999999',
      }),
    ).toThrow(/GASPASS_CHAIN_ID/);
  });
});
