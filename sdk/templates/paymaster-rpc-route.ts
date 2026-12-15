/**
 * templates/paymaster-rpc-route.ts — TEMPLATE: host the ERC-7677
 * paymaster service inside a web framework that speaks the standard
 * `Request`/`Response` API (Next.js route handlers, Cloudflare
 * Workers, Hono, Deno, Bun). For a standalone Node server use
 * `examples/paymaster-rpc-server.ts` instead.
 *
 * Next.js (app/api/paymaster/route.ts):
 *   import { createPaymasterRpcRoute } from './paymaster-rpc-route';
 *   export const POST = createPaymasterRpcRoute({
 *     paymasterAddress: process.env.GASPASS_PAYMASTER_ADDRESS as `0x${string}`,
 *     policyId: process.env.GASPASS_POLICY_ID as `0x${string}`,
 *     sponsor: { name: 'My App' },
 *   });
 *
 * Boundary reminders (PAYMASTER_RPC.md): this route holds no key and
 * signs nothing; the on-chain policy authorizes sponsorship. Still
 * put your platform's rate limiting in front of it, and use the
 * `authorize` hook for app-level gating (sender allowlist, tier).
 * Never add wildcard CORS here.
 */
import {
  createPaymasterRpcHandler,
  type PaymasterRpcConfig,
} from 'gaspass-sdk';

export interface PaymasterRpcRouteOptions {
  /** Max request body bytes. Default 65_536. */
  maxBodyBytes?: number;
}

function jsonRpcError(status: number, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

/**
 * Build a `POST` handler for the ERC-7677 service. Configuration is
 * validated eagerly by `createPaymasterRpcHandler` (bad paymaster /
 * policy / gas floors throw at startup, not per request).
 */
export function createPaymasterRpcRoute(
  config: PaymasterRpcConfig,
  options: PaymasterRpcRouteOptions = {},
): (request: Request) => Promise<Response> {
  const handle = createPaymasterRpcHandler(config);
  // Typo guard (bughunt-s1): `{ maxBodyByte: 1024 }` silently kept
  // the 64 KiB default; a null options object crashed untyped.
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('paymaster route options must be an object { maxBodyBytes? }.');
  }
  for (const key of Object.keys(options)) {
    if (key !== 'maxBodyBytes') {
      throw new Error(`unknown paymaster route option "${key}" (allowed: maxBodyBytes); refusing to silently ignore it — check for a typo.`);
    }
  }
  const maxBodyBytes = options.maxBodyBytes ?? 65_536;
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes <= 0) {
    throw new Error('maxBodyBytes must be a positive integer.');
  }
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return jsonRpcError(405, -32600, 'Method not allowed: POST only.');
    }
    const contentType = request.headers.get('content-type') ?? '';
    if (!/^application\/json\s*(?:;|$)/i.test(contentType)) {
      return jsonRpcError(415, -32600, 'Content-Type must be application/json.');
    }
    // Enforce the cap WHILE reading (A-Z S1): `request.text()` first
    // would buffer an unbounded body into memory before the cap was
    // ever checked — a memory-DoS on a public route. A declared
    // Content-Length over the cap is refused without reading at all;
    // an under-declared or chunked body is cut off mid-stream as
    // soon as the running total crosses the cap.
    const declaredLength = Number(request.headers.get('content-length'));
    if (Number.isSafeInteger(declaredLength) && declaredLength > maxBodyBytes) {
      return jsonRpcError(413, -32600, `Request body exceeds ${maxBodyBytes} bytes.`);
    }
    let text = '';
    if (request.body !== null) {
      const reader = request.body.getReader();
      const decoder = new TextDecoder();
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > maxBodyBytes) {
            await reader.cancel().catch(() => undefined);
            return jsonRpcError(413, -32600, `Request body exceeds ${maxBodyBytes} bytes.`);
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } catch {
        // Aborted/errored upload (bughunt-s1): answer a typed 400
        // instead of letting the stream error escape the route.
        return jsonRpcError(400, -32700, 'Parse error: request body could not be read.');
      } finally {
        reader.releaseLock();
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return jsonRpcError(400, -32700, 'Parse error: body is not valid JSON.');
    }
    if (Array.isArray(parsed)) {
      return jsonRpcError(
        400,
        -32600,
        'Batch JSON-RPC requests are not accepted; send one ERC-7677 request per POST.',
      );
    }
    const result = await handle(parsed);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  };
}
