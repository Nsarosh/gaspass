/**
 * examples/paymaster-rpc-server.ts — runnable ERC-7677 paymaster RPC
 * server (the sponsor side of EIP-5792 `wallet_sendCalls`).
 *
 * Label: LOCAL SERVER, no chain access. It hosts the pure
 * `createPaymasterRpcHandler` over Node's built-in HTTP server — no
 * framework dependency, no private key, no signing, no transaction.
 * Wallets call `pm_getPaymasterStubData` / `pm_getPaymasterData` on
 * it; authorization remains on-chain in the GasPass policy (see
 * PAYMASTER_RPC.md for the boundary this does and does not create).
 *
 * Run (from sdk/):
 *   GASPASS_PAYMASTER_ADDRESS=0x… GASPASS_POLICY_ID=0x… \
 *     npm run example:paymaster-server
 * Then point apps at it:
 *   sendSponsoredCalls(provider, { …, paymasterServiceUrl: 'http://127.0.0.1:8787/rpc' })
 * (Production must be HTTPS behind a reverse proxy — wallets and
 * browsers will refuse or warn on plain HTTP off localhost. This
 * example deliberately does not terminate TLS or manage certificates.)
 *
 * Hardening included, because a public sponsorship endpoint is an
 * abuse target even though it holds no key:
 * - binds 127.0.0.1 by default (set HOST explicitly to expose it,
 *   normally only behind a proxy);
 * - POST /rpc only, JSON content-type required, body size capped
 *   (default 64 KiB — a UserOperation envelope is far smaller);
 * - per-IP fixed-window rate limit (default 60/min) with 429 +
 *   Retry-After; the authorize hook can add app-level gating. The
 *   window map is capped (new IPs fail closed while it is full) and
 *   swept at most once per window, and header/request timeouts bound
 *   slowloris sockets (Round 9 S1);
 * - optional sender allowlist (GASPASS_ALLOWED_SENDERS) wired into
 *   the handler's authorize hook;
 * - CORS only for exact origins you list (GASPASS_CORS_ORIGINS);
 *   no wildcard, ever — a wildcard would let any site spend your
 *   rate-limit budget and probe your policy from visitors' browsers;
 * - no-store / nosniff headers, generic 500s (internals never leak),
 *   GET /healthz reveals nothing but liveness.
 *
 * What it does NOT do: authenticate callers, check on-chain policy
 * state, or guarantee sponsorship. Anyone can construct GasPass
 * paymasterData without this server; the policy is the gate. Rate
 * limiting here protects the endpoint, not the sponsor budget — caps
 * and quotas on-chain protect the budget.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  createPaymasterRpcHandler,
  type PaymasterRpcConfig,
} from '../src/index.js';

export interface PaymasterRpcServerOptions {
  /** Handler config: paymaster address + exactly one of policyId / resolvePolicyId. */
  handler: PaymasterRpcConfig;
  /** Bind host. Default '127.0.0.1' (loopback only). */
  host?: string;
  /** Bind port. Default 8787; 0 picks an ephemeral port (tests). */
  port?: number;
  /** Exact CORS origins allowed to call /rpc from a browser. Default: none. */
  corsOrigins?: string[];
  /** Max request body bytes. Default 65_536. */
  maxBodyBytes?: number;
  /** Per-IP requests per window. Default 60. */
  rateLimitPerWindow?: number;
  /** Rate-limit window in ms. Default 60_000. */
  rateLimitWindowMs?: number;
  /** Clock override in ms (tests). Default Date.now. */
  nowMs?: () => number;
}

export interface PaymasterRpcServerConfig {
  host: string;
  port: number;
  handler: PaymasterRpcConfig;
  corsOrigins: string[];
}

function fail(message: string): never {
  throw new Error(`paymaster-rpc-server: ${message}`);
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) fail(`PORT must be an integer 0..65535, got: ${raw}`);
  const port = Number(raw);
  if (port > 65_535) fail(`PORT must be an integer 0..65535, got: ${raw}`);
  return port;
}

function parsePositiveInt(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined) return undefined;
  // Round 9 S1: a digit string beyond Number.MAX_SAFE_INTEGER parses
  // to a rounded (or infinite) float — a chain id silently rounded
  // to a different chain must fail fast, not configure the handler.
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) <= 0) {
    fail(`${name} must be a positive integer, got: ${raw}`);
  }
  return Number(raw);
}

/**
 * Parse server configuration from environment variables. Pure and
 * fail-fast: every missing/invalid value is named, and no default
 * paymaster/policy is ever invented — sponsoring under the wrong
 * policy because a variable was unset is the failure this prevents.
 *
 * Required: GASPASS_PAYMASTER_ADDRESS, GASPASS_POLICY_ID.
 * Optional: HOST, PORT, GASPASS_CHAIN_ID, GASPASS_SPONSOR_NAME,
 * GASPASS_VALIDITY_WINDOW_SECONDS, GASPASS_ALLOWED_SENDERS
 * (comma-separated addresses), GASPASS_CORS_ORIGINS
 * (comma-separated exact origins).
 */
export function parsePaymasterRpcServerEnv(
  env: Record<string, string | undefined>,
): PaymasterRpcServerConfig {
  const paymasterRaw = env.GASPASS_PAYMASTER_ADDRESS;
  if (paymasterRaw === undefined || !isAddress(paymasterRaw)) {
    fail('GASPASS_PAYMASTER_ADDRESS is required and must be your GasPassPaymaster address (no default exists).');
  }
  const paymasterAddress = getAddress(paymasterRaw);
  if (paymasterAddress === '0x0000000000000000000000000000000000000000') {
    fail('GASPASS_PAYMASTER_ADDRESS must not be the zero address.');
  }
  const policyRaw = env.GASPASS_POLICY_ID;
  // Exact length, not size() (bughunt-s1): viem size() rounds up, so
  // a 63-hex-char id passed here and failed later inside the handler.
  if (policyRaw === undefined || !isHex(policyRaw) || policyRaw.length !== 66) {
    fail('GASPASS_POLICY_ID is required and must be a 32-byte hex policy id (0x + 64 hex characters).');
  }
  const policyId = policyRaw as Hex;
  if (/^0x0{64}$/.test(policyId)) {
    fail('GASPASS_POLICY_ID must not be the zero policy id.');
  }

  const chainId = parsePositiveInt(env.GASPASS_CHAIN_ID, 'GASPASS_CHAIN_ID') ?? PHAROS_ATLANTIC_CHAIN_ID;
  const validityWindowSeconds = parsePositiveInt(
    env.GASPASS_VALIDITY_WINDOW_SECONDS,
    'GASPASS_VALIDITY_WINDOW_SECONDS',
  );

  let authorize: PaymasterRpcConfig['authorize'];
  if (env.GASPASS_ALLOWED_SENDERS !== undefined && env.GASPASS_ALLOWED_SENDERS.trim() !== '') {
    const allowed = new Set<string>();
    for (const entry of env.GASPASS_ALLOWED_SENDERS.split(',')) {
      const trimmed = entry.trim();
      if (!isAddress(trimmed)) fail(`GASPASS_ALLOWED_SENDERS entry is not an address: ${trimmed}`);
      allowed.add(getAddress(trimmed).toLowerCase());
    }
    // Sponsor-side gate only: refusing here saves a doomed UserOp,
    // but the on-chain policy allowlist remains the authorization.
    authorize = (userOperation) => allowed.has(userOperation.sender.toLowerCase());
  }

  const corsOrigins: string[] = [];
  if (env.GASPASS_CORS_ORIGINS !== undefined && env.GASPASS_CORS_ORIGINS.trim() !== '') {
    for (const entry of env.GASPASS_CORS_ORIGINS.split(',')) {
      const origin = entry.trim();
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        fail(`GASPASS_CORS_ORIGINS entry is not a valid origin: ${origin}`);
      }
      if (url.origin !== origin || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        fail(`GASPASS_CORS_ORIGINS entry must be an exact http(s) origin (scheme://host[:port], no path): ${origin}`);
      }
      corsOrigins.push(origin);
    }
  }

  // Empty HOST (bughunt-s1) must not reach listen(): '' binds the
  // unspecified address, silently dropping the loopback default.
  if (env.HOST !== undefined && env.HOST.trim() === '') {
    fail('HOST must not be empty; omit it for the 127.0.0.1 loopback default.');
  }
  return {
    host: env.HOST ?? '127.0.0.1',
    port: parsePort(env.PORT, 8787),
    corsOrigins,
    handler: {
      paymasterAddress: paymasterAddress as Address,
      policyId,
      chainId,
      ...(validityWindowSeconds !== undefined ? { validityWindowSeconds } : {}),
      ...(env.GASPASS_SPONSOR_NAME !== undefined && env.GASPASS_SPONSOR_NAME !== ''
        ? { sponsor: { name: env.GASPASS_SPONSOR_NAME } }
        : {}),
      ...(authorize !== undefined ? { authorize } : {}),
    },
  };
}

interface RateWindow {
  startedAtMs: number;
  count: number;
}

/**
 * Build (but do not start) the HTTP server. Separated from `main`
 * so tests can bind an ephemeral port and exercise real HTTP.
 */
export function createPaymasterRpcHttpServer(options: PaymasterRpcServerOptions): Server {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    fail('options must be an object { handler, host?, port?, corsOrigins?, ... }.');
  }
  for (const key of Object.keys(options)) {
    if (
      !['handler', 'host', 'port', 'corsOrigins', 'maxBodyBytes',
        'rateLimitPerWindow', 'rateLimitWindowMs', 'nowMs'].includes(key)
    ) {
      fail(`unknown option "${key}"; refusing to silently ignore it — check for a typo.`);
    }
  }
  if (options.host !== undefined && (typeof options.host !== 'string' || options.host.trim() === '')) {
    fail('host must be a non-empty string when given (omit it for loopback).');
  }
  if (
    options.port !== undefined &&
    (!Number.isSafeInteger(options.port) || options.port < 0 || options.port > 65_535)
  ) {
    fail('port must be an integer 0..65535.');
  }
  if (options.corsOrigins !== undefined) {
    if (!Array.isArray(options.corsOrigins)) fail('corsOrigins must be an array of exact origins.');
    for (const origin of options.corsOrigins) {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        fail(`corsOrigins entry is not a valid origin: ${String(origin)}`);
      }
      if (url.origin !== origin || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        fail(`corsOrigins entry must be an exact http(s) origin, never a wildcard: ${String(origin)}`);
      }
    }
  }
  const handle = createPaymasterRpcHandler(options.handler);
  const corsOrigins = new Set(options.corsOrigins ?? []);
  const maxBodyBytes = options.maxBodyBytes ?? 65_536;
  const rateLimit = options.rateLimitPerWindow ?? 60;
  const rateWindowMs = options.rateLimitWindowMs ?? 60_000;
  const nowMs = options.nowMs ?? (() => Date.now());
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes <= 0) fail('maxBodyBytes must be a positive integer.');
  if (!Number.isSafeInteger(rateLimit) || rateLimit <= 0) fail('rateLimitPerWindow must be a positive integer.');
  if (!Number.isSafeInteger(rateWindowMs) || rateWindowMs <= 0) fail('rateLimitWindowMs must be a positive integer.');

  const windows = new Map<string, RateWindow>();
  let lastSweepMs = Number.NEGATIVE_INFINITY;
  const rateLimited = (ip: string): number | undefined => {
    const now = nowMs();
    // Opportunistic sweep so a long-lived server does not accumulate
    // one entry per source IP forever. Round 9 S1: the sweep itself
    // was a CPU-amplification surface — once the map passed 10k
    // unexpired entries, EVERY request rescanned the whole map. Sweep
    // at most once per window, and cap the map: a brand-new IP while
    // the map is full of unexpired windows is rate-limited (fail
    // closed) rather than growing memory without bound under a
    // many-source flood. Known IPs keep their existing window.
    if (windows.size >= 10_000 && now - lastSweepMs >= rateWindowMs) {
      lastSweepMs = now;
      for (const [key, window] of windows) {
        if (now - window.startedAtMs >= rateWindowMs) windows.delete(key);
      }
    }
    if (!windows.has(ip) && windows.size >= 10_000) {
      return Math.max(1, Math.ceil(rateWindowMs / 1000));
    }
    const window = windows.get(ip);
    if (window === undefined || now - window.startedAtMs >= rateWindowMs) {
      windows.set(ip, { startedAtMs: now, count: 1 });
      return undefined;
    }
    window.count += 1;
    if (window.count > rateLimit) {
      return Math.max(1, Math.ceil((window.startedAtMs + rateWindowMs - now) / 1000));
    }
    return undefined;
  };

  const sendJson = (res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void => {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    });
    res.end(payload);
  };
  const rpcError = (status: number, code: number, message: string, extraHeaders: Record<string, string> = {}) =>
    ({ status, body: { jsonrpc: '2.0', id: null, error: { code, message } }, extraHeaders });

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const origin = req.headers.origin;
        const corsHeaders: Record<string, string> =
          origin !== undefined && corsOrigins.has(origin)
            ? { 'access-control-allow-origin': origin, vary: 'Origin' }
            : {};

        if (url.pathname === '/healthz') {
          if (req.method !== 'GET') {
            const e = rpcError(405, -32600, 'Method not allowed: GET /healthz only.');
            sendJson(res, e.status, e.body, { allow: 'GET' });
            return;
          }
          sendJson(res, 200, { ok: true });
          return;
        }
        if (url.pathname !== '/rpc') {
          const e = rpcError(404, -32601, 'Not found: this service exposes POST /rpc and GET /healthz only.');
          sendJson(res, e.status, e.body, corsHeaders);
          return;
        }
        if (req.method === 'OPTIONS') {
          // CORS preflight: answer only for listed origins; others get
          // no allow-origin header and the browser blocks the call.
          res.writeHead(204, {
            ...corsHeaders,
            ...(corsHeaders['access-control-allow-origin'] !== undefined
              ? {
                  'access-control-allow-methods': 'POST',
                  'access-control-allow-headers': 'content-type',
                  'access-control-max-age': '600',
                }
              : {}),
          });
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          const e = rpcError(405, -32600, 'Method not allowed: POST /rpc only.');
          sendJson(res, e.status, e.body, { ...corsHeaders, allow: 'POST, OPTIONS' });
          return;
        }
        const contentType = req.headers['content-type'] ?? '';
        if (!/^application\/json\s*(?:;|$)/i.test(contentType)) {
          const e = rpcError(415, -32600, 'Content-Type must be application/json.');
          sendJson(res, e.status, e.body, corsHeaders);
          return;
        }
        const retryAfter = rateLimited(req.socket.remoteAddress ?? 'unknown');
        if (retryAfter !== undefined) {
          const e = rpcError(429, -32005, 'Rate limit exceeded; retry later.');
          sendJson(res, e.status, e.body, { ...corsHeaders, 'retry-after': String(retryAfter) });
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buffer = chunk as Buffer;
          total += buffer.length;
          if (total > maxBodyBytes) {
            const e = rpcError(413, -32600, `Request body exceeds ${maxBodyBytes} bytes.`);
            sendJson(res, e.status, e.body, corsHeaders);
            req.destroy();
            return;
          }
          chunks.push(buffer);
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          const e = rpcError(400, -32700, 'Parse error: body is not valid JSON.');
          sendJson(res, e.status, e.body, corsHeaders);
          return;
        }
        // Batch arrays are refused: ERC-7677 wallets send one request,
        // and a batch would multiply authorize/rate-limit semantics.
        if (Array.isArray(parsed)) {
          const e = rpcError(400, -32600, 'Batch JSON-RPC requests are not accepted; send one ERC-7677 request per POST.');
          sendJson(res, e.status, e.body, corsHeaders);
          return;
        }
        sendJson(res, 200, await handle(parsed), corsHeaders);
      } catch {
        // Generic on purpose: stack traces and config details are not
        // part of the ERC-7677 surface.
        if (!res.headersSent) {
          const e = rpcError(500, -32603, 'Internal error.');
          sendJson(res, e.status, e.body);
        } else {
          res.end();
        }
      }
    })();
  });
  // Round 9 S1 slowloris bound: Node's defaults let a client trickle
  // headers for 60s and a body for 300s per socket; the rate limit
  // counts requests, not socket-minutes. A UserOperation envelope is
  // small and machine-sent — 10s for the whole request is generous.
  server.headersTimeout = 5_000;
  server.requestTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

/** Start the server from environment config. Returns the listening server. */
export function startPaymasterRpcServerFromEnv(
  env: Record<string, string | undefined> = process.env,
): Promise<{ server: Server; host: string; port: number }> {
  const config = parsePaymasterRpcServerEnv(env);
  const server = createPaymasterRpcHttpServer({
    handler: config.handler,
    host: config.host,
    port: config.port,
    corsOrigins: config.corsOrigins,
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      server.removeListener('error', reject);
      const address = server.address();
      const port = address !== null && typeof address === 'object' ? address.port : config.port;
      resolve({ server, host: config.host, port });
    });
  });
}

async function main(): Promise<void> {
  const { host, port } = await startPaymasterRpcServerFromEnv();
  console.log(`GasPass ERC-7677 paymaster RPC listening on http://${host}:${port}/rpc (health: /healthz)`);
  console.log('No key held, nothing signed: on-chain policy authorizes sponsorship. Put HTTPS + a proxy in front for production.');
}

const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
