/**
 * mock-bundler.ts — reusable LOCAL mock ERC-4337 bundler server fixture
 * (Gap 3, 2026-12-12).
 *
 * A real HTTP JSON-RPC server on 127.0.0.1 with an ephemeral port, so
 * BundlerClient tests exercise the actual fetch/transport path —
 * headers, HTTP status handling, non-JSON bodies, slow responses —
 * instead of a stubbed `fetch`. This is a test fixture only: it is
 * NOT a bundler, it validates nothing on-chain, and passing tests
 * against it prove LOCAL/MOCK transport behaviour only. No live or
 * public bundler claim may be derived from it (there is no public
 * bundler for Pharos Atlantic; see docs/BUNDLER.md).
 *
 * Scripting model: pass a handler per JSON-RPC method. A handler
 * returns one of:
 *   { result }                 -> JSON-RPC success envelope
 *   { error: {code, message, data?} } -> JSON-RPC error envelope
 *   { httpStatus, body }       -> raw HTTP response (malformed tests)
 *   { delayMs, then: <above> } -> respond after a delay (timeout tests)
 * Handlers receive (params, callIndexForMethod) so receipt polling
 * can be scripted as "null, null, receipt".
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type MockBundlerResponse =
  | { result: unknown }
  | {
      error: { code: number; message: string; data?: unknown };
      /** Non-200 status carrying the JSON-RPC error body (e.g. 429). */
      httpStatus?: number;
      headers?: Record<string, string>;
    }
  | { httpStatus: number; body: string; headers?: Record<string, string> }
  | { delayMs: number; then: MockBundlerResponse };

export type MockBundlerHandler = (
  params: unknown[],
  callIndex: number,
) => MockBundlerResponse | Promise<MockBundlerResponse>;

export interface MockBundler {
  url: string;
  /** Every request received, in order: method + params + arrival time (ms epoch). */
  requests: { method: string; params: unknown[]; atMs: number }[];
  close: () => Promise<void>;
}

export async function startMockBundler(
  handlers: Record<string, MockBundlerHandler>,
): Promise<MockBundler> {
  const requests: MockBundler['requests'] = [];
  const counts = new Map<string, number>();

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      void (async () => {
        let parsed: { id?: unknown; method?: unknown; params?: unknown };
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof parsed;
        } catch {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('not json');
          return;
        }
        const method = typeof parsed.method === 'string' ? parsed.method : '';
        const params = Array.isArray(parsed.params) ? parsed.params : [];
        requests.push({ method, params, atMs: Date.now() });
        const callIndex = counts.get(method) ?? 0;
        counts.set(method, callIndex + 1);

        const handler = handlers[method];
        let response: MockBundlerResponse;
        if (handler === undefined) {
          response = { error: { code: -32601, message: `method not found: ${method}` } };
        } else {
          response = await handler(params, callIndex);
        }
        if ('delayMs' in response && 'then' in response) {
          const delayed = response as { delayMs: number; then: MockBundlerResponse };
          await new Promise((r) => setTimeout(r, delayed.delayMs));
          response = delayed.then;
        }
        if (res.destroyed) return; // client timed out and hung up
        if ('httpStatus' in response && 'body' in response) {
          res.writeHead(response.httpStatus, {
            'Content-Type': 'text/plain',
            ...(response.headers ?? {}),
          });
          res.end(response.body);
          return;
        }
        const status =
          'httpStatus' in response && typeof response.httpStatus === 'number'
            ? response.httpStatus
            : 200;
        const extraHeaders =
          'headers' in response && response.headers !== undefined ? response.headers : {};
        res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
        const { httpStatus: _hs, headers: _hd, ...envelope } = response as Record<string, unknown>;
        res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id ?? null, ...envelope }));
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Canonical EntryPoint v0.7 address, for supportedEntryPoints fixtures. */
export const MOCK_ENTRY_POINT = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
export const MOCK_USER_OP_HASH = `0x${'ab'.repeat(32)}`;
export const MOCK_TX_HASH = `0x${'cd'.repeat(32)}`;

/** A well-formed eth_getUserOperationReceipt result for MOCK_USER_OP_HASH. */
export function mockReceiptResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userOpHash: MOCK_USER_OP_HASH,
    entryPoint: MOCK_ENTRY_POINT,
    sender: '0x1111111111111111111111111111111111111111',
    nonce: '0x0',
    actualGasCost: '0x1234',
    actualGasUsed: '0x5208',
    success: true,
    logs: [],
    receipt: {
      transactionHash: MOCK_TX_HASH,
      blockNumber: '0x10',
      status: '0x1',
      gasUsed: '0x5208',
    },
    ...overrides,
  };
}

/** A well-formed eth_estimateUserOperationGas result. */
export function mockEstimateResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    preVerificationGas: '0xc350',
    verificationGasLimit: '0x186a0',
    callGasLimit: '0x186a0',
    paymasterVerificationGasLimit: '0x493e0',
    paymasterPostOpGasLimit: '0x9eb10',
    ...overrides,
  };
}
