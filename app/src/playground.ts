/** playground.ts — Developer Playground logic (Round 4, Sergeant 2).
 *
 * Pure, offline simulation for the Developer Hub "Playground" tab:
 *  1. an ERC-7677 paymaster RPC simulator that mirrors the real SDK
 *     handler (`sdk/src/paymasterRpc.ts`) branch for branch — same
 *     methods, same JSON-RPC error codes, same gas floors, same
 *     `paymasterData = abi.encode(policyId, validUntil)` bytes;
 *  2. a sponsorship forecast + policy-cap optimizer over numbers the
 *     developer types in, using the same documented multipliers as
 *     the Policy Optimizer engine (`src/policyOptimizer/engine.ts`).
 *
 * HONESTY CONTRACT: nothing here reads a chain, calls a server, or
 * signs anything. Every input is a typed assumption and every output
 * is a simulation of that assumption. The UI labels it as such; this
 * module never returns a value that could be mistaken for a live
 * read (no block numbers, no balances fetched, no "connected" state).
 * All money math is exact BigInt wei — no floats touch PHRS.
 */

/* ---------------- ERC-7677 constants (mirror sdk/src/config.ts) ---- */
export const PG_CHAIN_ID = 688689; // Pharos Atlantic
export const PG_ENTRYPOINT = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';
export const PG_VERIFICATION_GAS_FLOOR = 300_000n;
export const PG_POST_OP_GAS_FLOOR = 650_000n;
export const PG_MIN_VALIDITY_SECONDS = 60;
export const PG_MAX_VALIDITY_SECONDS = 3600;
export const PG_DEFAULT_VALIDITY_SECONDS = 900;
const MAX_VALID_UNTIL = (1n << 48n) - 1n;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const HEX_RE = /^0x(?:[0-9a-fA-F]{2})*$/;
const HEX_QTY_RE = /^0x[0-9a-fA-F]+$/;
export const isPgAddress = (v: unknown): v is string =>
  typeof v === 'string' && ADDRESS_RE.test(v);
export const isPgBytes32 = (v: unknown): v is string =>
  typeof v === 'string' && BYTES32_RE.test(v);
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** abi.encode(policyId, validUntil): 32-byte policyId ++ 32-byte
 *  big-endian validUntil — byte-identical to the SDK's
 *  encodePaymasterData (sdk/src/userOp.ts). Null on invalid input. */
export function encodePaymasterDataSim(policyId: string, validUntil: bigint): string | null {
  if (!isPgBytes32(policyId)) return null;
  if (validUntil < 0n || validUntil > MAX_VALID_UNTIL) return null;
  return policyId.toLowerCase() + validUntil.toString(16).padStart(64, '0');
}

export type PgMethod = 'pm_getPaymasterStubData' | 'pm_getPaymasterData';

export interface PgRequestInput {
  method: PgMethod;
  sender: string;
  entryPoint: string;
  /** Hex quantity, as wallets send it (e.g. "0xa8231" for 688689). */
  chainIdHex: string;
  contextPolicyId?: string;
  nonceHex?: string;
  callDataHex?: string;
}

export function chainIdToHex(chainId: number): string {
  return '0x' + chainId.toString(16);
}

/** The exact JSON-RPC request an ERC-7677 wallet would POST. */
export function buildRpcRequest(input: PgRequestInput): Record<string, unknown> {
  const userOperation: Record<string, unknown> = { sender: input.sender };
  if (input.nonceHex) userOperation.nonce = input.nonceHex;
  if (input.callDataHex) userOperation.callData = input.callDataHex;
  const context: Record<string, unknown> = {};
  if (input.contextPolicyId) context.policyId = input.contextPolicyId;
  return {
    jsonrpc: '2.0',
    id: 1,
    method: input.method,
    params: [userOperation, input.entryPoint, input.chainIdHex, context],
  };
}

export interface PgServiceConfig {
  paymasterAddress: string;
  /** The one policy this simulated service sponsors (pinned). */
  policyId: string;
  validityWindowSeconds: number;
  /** Sponsor-side authorize() gate outcome. */
  authorize: boolean;
  sponsorName?: string;
}

export type PgResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: Record<string, unknown> }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

/** Simulate one ERC-7677 call against a pinned-policy service.
 *  Mirrors createPaymasterRpcHandler: per-request failures are
 *  JSON-RPC errors, never thrown. `nowSeconds` is injected so the
 *  simulation is deterministic and testable; the UI passes wall time
 *  and says so (on-chain, validUntil is judged against chain time). */
export function simulatePaymasterRpc(
  request: unknown,
  config: PgServiceConfig,
  nowSeconds: bigint,
): PgResponse {
  const req =
    request !== null && typeof request === 'object' && !Array.isArray(request)
      ? (request as Record<string, unknown>)
      : undefined;
  const id =
    req !== undefined && (typeof req.id === 'string' || typeof req.id === 'number') ? req.id : null;
  const fail = (code: number, message: string): PgResponse => ({
    jsonrpc: '2.0',
    id,
    error: { code, message },
  });
  const invalid = (message: string) => fail(-32602, message);

  if (req === undefined || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return fail(-32600, 'Invalid Request: expected a JSON-RPC 2.0 object with a method.');
  }
  const isStub = req.method === 'pm_getPaymasterStubData';
  if (!isStub && req.method !== 'pm_getPaymasterData') {
    return fail(
      -32601,
      `Method not found: ${req.method}. This service implements ERC-7677 pm_getPaymasterStubData and pm_getPaymasterData only.`,
    );
  }
  if (!Array.isArray(req.params) || req.params.length < 3 || req.params.length > 4) {
    return invalid('params must be [userOperation, entryPoint, chainId, context?].');
  }
  const [rawOp, rawEntryPoint, rawChainId, rawContext] = req.params as unknown[];
  if (rawOp === null || typeof rawOp !== 'object' || Array.isArray(rawOp)) {
    return invalid('params[0] (userOperation) must be an object.');
  }
  const op = rawOp as Record<string, unknown>;
  if (!isPgAddress(op.sender)) return invalid('userOperation.sender must be a valid address.');
  if ((op.sender as string).toLowerCase() === ZERO_ADDRESS) {
    return invalid('userOperation.sender must not be the zero address.');
  }
  if (op.callData !== undefined && (typeof op.callData !== 'string' || !HEX_RE.test(op.callData))) {
    return invalid('userOperation.callData must be hex bytes.');
  }
  if (op.nonce !== undefined && (typeof op.nonce !== 'string' || !HEX_QTY_RE.test(op.nonce))) {
    return invalid('userOperation.nonce must be a hex quantity.');
  }
  if (!isPgAddress(rawEntryPoint)) return invalid('params[1] (entryPoint) must be a valid address.');
  if ((rawEntryPoint as string).toLowerCase() !== PG_ENTRYPOINT.toLowerCase()) {
    return invalid(
      `Unsupported EntryPoint ${rawEntryPoint}; this service sponsors through ${PG_ENTRYPOINT} (v0.7) only.`,
    );
  }
  if (typeof rawChainId !== 'string' || !HEX_QTY_RE.test(rawChainId)) {
    return invalid('params[2] (chainId) must be a hex quantity.');
  }
  if (BigInt(rawChainId) !== BigInt(PG_CHAIN_ID)) {
    return invalid(`Unsupported chainId ${rawChainId}; this service sponsors on chain ${PG_CHAIN_ID} only.`);
  }
  const context =
    rawContext === undefined
      ? {}
      : rawContext !== null && typeof rawContext === 'object' && !Array.isArray(rawContext)
        ? (rawContext as Record<string, unknown>)
        : null;
  if (context === null) return invalid('params[3] (context) must be an object when present.');

  if (
    !Number.isInteger(config.validityWindowSeconds) ||
    config.validityWindowSeconds < PG_MIN_VALIDITY_SECONDS ||
    config.validityWindowSeconds > PG_MAX_VALIDITY_SECONDS
  ) {
    return fail(
      -32603,
      `Internal error: validityWindowSeconds must be an integer in ${PG_MIN_VALIDITY_SECONDS}..${PG_MAX_VALIDITY_SECONDS}. (In the SDK this throws ConfigurationError when the handler is created, before any request.)`,
    );
  }
  if (!isPgAddress(config.paymasterAddress) || config.paymasterAddress.toLowerCase() === ZERO_ADDRESS) {
    return fail(-32603, 'Internal error: paymasterAddress must be a non-zero address. (SDK: ConfigurationError at handler creation.)');
  }
  if (!isPgBytes32(config.policyId)) {
    return fail(-32603, 'Internal error: policyId must be 32-byte hex. (SDK: ConfigurationError at handler creation.)');
  }
  if (
    context.policyId !== undefined &&
    (typeof context.policyId !== 'string' ||
      context.policyId.toLowerCase() !== config.policyId.toLowerCase())
  ) {
    return invalid(
      'context.policyId does not match the policy this service sponsors; refusing rather than sponsoring a different policy than requested.',
    );
  }
  if (!config.authorize) {
    return fail(-32000, 'Sponsorship refused for this UserOperation by the sponsor policy gate.');
  }
  const validUntil = nowSeconds + BigInt(config.validityWindowSeconds);
  const paymasterData = encodePaymasterDataSim(config.policyId, validUntil);
  if (paymasterData === null) {
    return fail(-32603, 'Internal error: validUntil does not fit uint48.');
  }
  const result: Record<string, unknown> = {
    paymaster: config.paymasterAddress,
    paymasterData,
    paymasterVerificationGasLimit: '0x' + PG_VERIFICATION_GAS_FLOOR.toString(16),
    paymasterPostOpGasLimit: '0x' + PG_POST_OP_GAS_FLOOR.toString(16),
  };
  if (config.sponsorName) result.sponsor = { name: config.sponsorName };
  // isFinal is honest for GasPass: paymasterData carries no signature,
  // so the stub IS the final data, byte for byte (ERC-7677 allows
  // skipping the second call in exactly this case).
  if (isStub) result.isFinal = true;
  return { jsonrpc: '2.0', id, result };
}

/* ---------------- error explanations ------------------------------- */
export interface PgErrorExplanation {
  code: number;
  title: string;
  meaning: string;
  fix: string;
}

export function explainRpcError(code: number, message: string): PgErrorExplanation {
  const m = message.toLowerCase();
  if (code === -32600) return { code, title: 'Invalid Request (-32600)', meaning: 'The body is not a JSON-RPC 2.0 object with a method string. The service never looked at your UserOperation.', fix: 'Send {"jsonrpc":"2.0","id":1,"method":"pm_getPaymasterStubData","params":[…]} with Content-Type application/json.' };
  if (code === -32601) return { code, title: 'Method not found (-32601)', meaning: 'ERC-7677 defines exactly two paymaster methods. Anything else (eth_*, pm_sponsorUserOperation, …) is not this service.', fix: 'Call pm_getPaymasterStubData before gas estimation, then pm_getPaymasterData for final fields — or skip the second call when the stub says isFinal: true.' };
  if (code === -32000) return { code, title: 'Sponsorship refused (-32000)', meaning: 'The sponsor-side authorize() gate said no for this UserOperation. This is a policy decision by the sponsor (rate limit, app allowlist), not a malformed request — and it happens before any paymasterData is issued.', fix: 'Check the sponsor’s eligibility rules for this sender/target. Retrying the identical op will keep failing until the gate’s condition changes.' };
  if (code === -32603) return { code, title: 'Service misconfiguration (-32603)', meaning: 'The service itself is configured wrong (bad paymaster address, policyId, or validity window). In the SDK these throw ConfigurationError when createPaymasterRpcHandler() is called, so a hosted service should never reach this per-request.', fix: 'Fix the handler config: non-zero paymasterAddress, 32-byte policyId, validityWindowSeconds in 60..3600. This is the operator’s bug, not the wallet’s.' };
  if (code === -32602) {
    if (m.includes('chainid')) return { code, title: 'Wrong chain (-32602)', meaning: `params[2] must be the hex chain ID this service sponsors on: ${PG_CHAIN_ID} (${chainIdToHex(PG_CHAIN_ID)}, Pharos Atlantic). A decimal number or another chain is refused rather than sponsored on the wrong network.`, fix: `Pass chainId as a hex quantity: "${chainIdToHex(PG_CHAIN_ID)}".` };
    if (m.includes('entrypoint')) return { code, title: 'Wrong EntryPoint (-32602)', meaning: `GasPass sponsors through the canonical ERC-4337 EntryPoint v0.7 (${PG_ENTRYPOINT}) only. A v0.6 EntryPoint has different UserOp packing and gas fields.`, fix: 'Point the wallet/bundler at EntryPoint v0.7 and pass its address as params[1].' };
    if (m.includes('context.policyid')) return { code, title: 'Policy mismatch (-32602)', meaning: 'Your context asked for a different policy than the one this service is pinned to. Answering with either policy would sponsor something other than what one side intended, so the service refuses.', fix: 'Drop context.policyId (the service pins its policy), or call the service that sponsors the policy you named.' };
    if (m.includes('sender')) return { code, title: 'Bad sender (-32602)', meaning: 'userOperation.sender must be a real, non-zero smart-account address. The zero address can never be sponsored — there is no account to validate.', fix: 'Pass the user’s smart account address (counterfactual addresses are fine; the zero address is not).' };
    if (m.includes('calldata') || m.includes('nonce')) return { code, title: 'Malformed UserOperation field (-32602)', meaning: 'callData must be even-length hex bytes and nonce a hex quantity. The service validates shape only — sponsorship authorization itself happens on-chain in the policy.', fix: 'Hex-encode callData ("0x" + selector + args) and send nonce as e.g. "0x0".' };
    return { code, title: 'Invalid params (-32602)', meaning: 'params must be [userOperation, entryPoint, chainId, context?] in that order — the ERC-7677 positional layout wallets use.', fix: 'Rebuild params in ERC-7677 order; context is the only optional element.' };
  }
  return { code, title: `JSON-RPC error (${code})`, meaning: message, fix: 'See the ERC-7677 specification and sdk/src/paymasterRpc.ts for the exact validation order.' };
}

/** Every error this simulator can produce, for the reference table. */
export const PG_ERROR_CATALOGUE: readonly PgErrorExplanation[] = [
  explainRpcError(-32600, ''),
  explainRpcError(-32601, ''),
  explainRpcError(-32602, 'params must be [userOperation, entryPoint, chainId, context?].'),
  explainRpcError(-32602, 'Unsupported chainId'),
  explainRpcError(-32602, 'Unsupported EntryPoint'),
  explainRpcError(-32602, 'context.policyId does not match'),
  explainRpcError(-32602, 'userOperation.sender must not be the zero address.'),
  explainRpcError(-32000, ''),
  explainRpcError(-32603, ''),
];

/* ---------------- presets ------------------------------------------ */
export interface PgPreset {
  id: string;
  label: string;
  description: string;
  apply: (base: PgRequestInput, config: PgServiceConfig) => { request: PgRequestInput; config: PgServiceConfig; rawMethod?: string };
}

export const PG_PRESETS: readonly PgPreset[] = [
  { id: 'valid-stub', label: 'Valid stub request', description: 'What a wallet sends before gas estimation. Expect isFinal: true.', apply: (r, c) => ({ request: { ...r, method: 'pm_getPaymasterStubData' }, config: { ...c, authorize: true } }) },
  { id: 'valid-final', label: 'Valid final request', description: 'pm_getPaymasterData — identical fields, no isFinal flag.', apply: (r, c) => ({ request: { ...r, method: 'pm_getPaymasterData' }, config: { ...c, authorize: true } }) },
  { id: 'wrong-chain', label: 'Wrong chain', description: 'chainId 1 (Ethereum mainnet) against an Atlantic service.', apply: (r, c) => ({ request: { ...r, chainIdHex: '0x1' }, config: c }) },
  { id: 'wrong-entrypoint', label: 'Wrong EntryPoint', description: 'The v0.6 EntryPoint instead of canonical v0.7.', apply: (r, c) => ({ request: { ...r, entryPoint: '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789' }, config: c }) },
  { id: 'policy-mismatch', label: 'Policy mismatch', description: 'context.policyId names a policy this service does not sponsor.', apply: (r, c) => ({ request: { ...r, contextPolicyId: '0x' + 'ab'.repeat(32) }, config: c }) },
  { id: 'refused', label: 'Sponsor gate refuses', description: 'authorize() returns false (rate limit / app not allowlisted).', apply: (r, c) => ({ request: r, config: { ...c, authorize: false } }) },
  { id: 'zero-sender', label: 'Zero sender', description: 'userOperation.sender is the zero address.', apply: (r, c) => ({ request: { ...r, sender: ZERO_ADDRESS }, config: c }) },
  { id: 'unknown-method', label: 'Unknown method', description: 'A non-ERC-7677 method name.', apply: (r, c) => ({ request: r, config: c, rawMethod: 'pm_sponsorUserOperation' }) },
  { id: 'matching-context', label: 'Matching context.policyId', description: 'context names exactly the pinned policy — accepted; the service still sponsors only its own policy.', apply: (r, c) => ({ request: { ...r, contextPolicyId: c.policyId }, config: c }) },
  { id: 'decimal-chain', label: 'Decimal chainId', description: 'chainId sent as a decimal string (688689) instead of a hex quantity (0xa8231) — a classic wallet-integration bug.', apply: (r, c) => ({ request: { ...r, chainIdHex: String(PG_CHAIN_ID) }, config: c }) },
  { id: 'malformed-calldata', label: 'Malformed callData', description: 'Odd-length / non-hex callData — shape validation refuses before any sponsorship decision.', apply: (r, c) => ({ request: { ...r, callDataHex: '0x123' }, config: c }) },
  { id: 'malformed-nonce', label: 'Malformed nonce', description: 'Nonce sent as a decimal string instead of a hex quantity.', apply: (r, c) => ({ request: { ...r, nonceHex: '7' }, config: c }) },
];

/* ---------------- forecast / optimizer scenario presets ------------ */
/** Typed-assumption scenarios for sections 2+3. Every number is an
 *  assumption the developer can edit; `expectedStatus` is pinned by
 *  playground.test.ts against forecastSim so a preset can never
 *  silently stop demonstrating what its label claims. */
export interface PgForecastPreset {
  id: string;
  label: string;
  description: string;
  expectedStatus: ForecastResult['status'];
  fields: {
    deposit: string; opsPerDay: string; costPerOp: string;
    growthPct: string; horizon: string; users: string; spent: string;
    curPerTx: string; curDaily: string; curPerUser: string; curBudget: string;
  };
}

export const PG_FORECAST_PRESETS: readonly PgForecastPreset[] = [
  {
    id: 'live-unit-scale', label: 'Live-unit scale',
    description: 'Deposit and mean cost at the verified Atlantic unit scale (2 PHRS, ~0.0011 PHRS/op), steady 25 ops/day.',
    expectedStatus: 'healthy',
    fields: { deposit: '2', opsPerDay: '25', costPerOp: '0.0011', growthPct: '0', horizon: '30', users: '40', spent: '0.25', curPerTx: '', curDaily: '0.5', curPerUser: '', curBudget: '2' },
  },
  {
    id: 'launch-spike', label: 'Launch spike',
    description: 'Same deposit, 200 ops/day growing 5%/day — growth, not today\'s burn, exhausts the deposit inside the horizon.',
    expectedStatus: 'critical',
    fields: { deposit: '2', opsPerDay: '200', costPerOp: '0.0011', growthPct: '5', horizon: '30', users: '300', spent: '0.25', curPerTx: '0.01', curDaily: '', curPerUser: '', curBudget: '2' },
  },
  {
    id: 'deposit-at-risk', label: 'Deposit at risk',
    description: 'Nearly-spent budget: 0.2 PHRS left at 300 ops/day — exhaustion in days, optimizer caps bite immediately.',
    expectedStatus: 'critical',
    fields: { deposit: '0.2', opsPerDay: '300', costPerOp: '0.0011', growthPct: '0', horizon: '30', users: '80', spent: '1.8', curPerTx: '', curDaily: '', curPerUser: '', curBudget: '2' },
  },
  {
    id: 'quiet-dapp', label: 'Quiet dApp',
    description: 'Low volume (15 ops/day) on a 3 PHRS deposit — long runway; watch the optimizer still recommend caps.',
    expectedStatus: 'healthy',
    fields: { deposit: '3', opsPerDay: '15', costPerOp: '0.0009', growthPct: '0', horizon: '90', users: '12', spent: '0.05', curPerTx: '', curDaily: '', curPerUser: '', curBudget: '' },
  },
  {
    id: 'no-burn', label: 'No burn (zero ops)',
    description: 'Zero ops/day: the honest no-burn state — no exhaustion day is invented.',
    expectedStatus: 'no-burn',
    fields: { deposit: '2', opsPerDay: '0', costPerOp: '0.0011', growthPct: '0', horizon: '30', users: '40', spent: '0', curPerTx: '', curDaily: '', curPerUser: '', curBudget: '' },
  },
];

/** Parse an optional cap field: blank = unlimited (0 on-chain),
 *  a valid decimal = that cap, anything else = invalid. Invalid must
 *  NEVER collapse to unlimited — that would mislabel a typo as the
 *  most permissive possible policy (Round 7 S3 bug fix). */
export type PgCapParse =
  | { kind: 'unlimited' }
  | { kind: 'capped'; wei: bigint }
  | { kind: 'invalid' };
export function parseCapField(raw: string): PgCapParse {
  if (raw.trim() === '') return { kind: 'unlimited' };
  const wei = parsePhrsToWei(raw);
  return wei === null ? { kind: 'invalid' } : { kind: 'capped', wei };
}

/* ---------------- copyable code snippets --------------------------- */
/** POSIX shell single-quote: wrap in '…' and escape embedded quotes
 *  as '\'' — a typed URL/body containing a quote, space or ';' must
 *  stay ONE argument in the copyable snippet, never become extra
 *  shell commands when the developer pastes it (bughunt S2). */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildCurlSnippet(url: string, request: Record<string, unknown>): string {
  return [
    `curl -s ${shellQuote(url)} \\`,
    `  -H 'content-type: application/json' \\`,
    `  -d ${shellQuote(JSON.stringify(request))}`,
  ].join('\n');
}

export function buildFetchSnippet(url: string, request: Record<string, unknown>): string {
  return [
    `const res = await fetch(${JSON.stringify(url)}, {`,
    `  method: 'POST',`,
    `  headers: { 'content-type': 'application/json' },`,
    `  body: JSON.stringify(${JSON.stringify(request, null, 2).replace(/\n/g, '\n  ')}),`,
    `});`,
    `const { result, error } = await res.json();`,
    `if (error) throw new Error(\`paymaster RPC \${error.code}: \${error.message}\`);`,
    `// result.paymaster / paymasterData / gas limits go into the UserOp.`,
    `// result.isFinal === true → no pm_getPaymasterData call needed.`,
  ].join('\n');
}

export function buildCapabilitySnippet(url: string, policyId: string): string {
  return [
    `import { buildPaymasterServiceCapability } from 'gaspass-sdk';`,
    ``,
    `// EIP-5792 wallet_sendCalls: point the wallet at your hosted`,
    `// ERC-7677 service; the wallet calls it for stub + final data.`,
    `const capabilities = buildPaymasterServiceCapability(`,
    `  ${JSON.stringify(url)},`,
    `  { policyId: ${JSON.stringify(policyId)} },`,
    `);`,
    `await wallet.sendCalls({ calls, capabilities });`,
  ].join('\n');
}

export function buildHandlerSnippet(paymasterAddress: string, policyId: string, validityWindowSeconds: number): string {
  return [
    `import { createPaymasterRpcHandler } from 'gaspass-sdk';`,
    ``,
    `// Host this behind any HTTP route (Express, Hono, a serverless fn).`,
    `// It opens no socket, holds no key, and signs nothing: GasPass`,
    `// paymasterData is abi.encode(policyId, validUntil), and the`,
    `// on-chain policy is the authorization boundary.`,
    `const handler = createPaymasterRpcHandler({`,
    `  paymasterAddress: ${JSON.stringify(paymasterAddress)},`,
    `  policyId: ${JSON.stringify(policyId)},`,
    `  validityWindowSeconds: ${validityWindowSeconds}, // 60..3600`,
    `  // authorize: async (userOperation, context) => rateLimitOk(userOperation.sender),`,
    `});`,
    ``,
    `app.post('/paymaster', async (req, res) => {`,
    `  res.json(await handler(req.body)); // JSON-RPC errors, never throws`,
    `});`,
  ].join('\n');
}

/* ---------------- PHRS parsing / formatting (exact) ---------------- */
const WEI_PER_PHRS = 10n ** 18n;

/** Parse a decimal PHRS string to wei exactly. Null when malformed,
 *  negative, or more than 18 decimal places (never silently rounds). */
export function parsePhrsToWei(raw: string): bigint | null {
  const s = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  if (frac.length > 18) return null;
  return BigInt(whole) * WEI_PER_PHRS + BigInt(frac.padEnd(18, '0') || '0');
}

/* ---------------- forecast/optimizer numeric fields ----------------
 * The forecast/optimizer sims clamp defensively (horizon 1..365,
 * growth -90%..+100%/day, negative ops -> 0). The UI previously fed
 * raw Number(...) into them, so typing horizon=1000 rendered
 * "Spend over 1000 days" over a 365-day computation, ops=-5 rendered
 * a no-burn plan labelled "-5 ops/day", and an empty horizon silently
 * became 30. parsePlaygroundNumbers validates the typed fields
 * against the SAME bounds the sims apply and returns per-field
 * errors instead — labels and computation can no longer disagree. */
export interface PlaygroundNumberFields {
  opsPerDay: string;
  growthPct: string;
  horizon: string;
  users: string;
}
export interface PlaygroundNumbers {
  opsPerDay: number;
  growthBpsPerDay: number;
  horizonDays: number;
  users: number;
}
export function parsePlaygroundNumbers(
  fields: PlaygroundNumberFields,
): { ok: true; values: PlaygroundNumbers } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const whole = (raw: string, label: string, min: number, max: number): number => {
    const s = raw.trim();
    if (!/^\d+$/.test(s)) {
      errors.push(`${label} must be a whole number between ${min} and ${max}.`);
      return min;
    }
    const v = Number(s);
    if (!Number.isSafeInteger(v) || v < min || v > max) {
      errors.push(`${label} must be a whole number between ${min} and ${max}.`);
      return min;
    }
    return v;
  };
  const opsPerDay = whole(fields.opsPerDay, 'Sponsored ops / day', 0, 10_000_000);
  const horizonDays = whole(fields.horizon, 'Horizon (days)', 1, 365);
  const users = whole(fields.users, 'Users', 1, 1_000_000);
  let growthBpsPerDay = 0;
  const growthRaw = fields.growthPct.trim();
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(growthRaw)) {
    errors.push('Growth (%/day) must be a number between -90 and 100 (max 2 decimal places).');
  } else {
    const pct = Number(growthRaw);
    if (pct < -90 || pct > 100) {
      errors.push('Growth (%/day) must be between -90 and 100 — outside that range the simulation would silently clamp it.');
    } else {
      growthBpsPerDay = Math.round(pct * 100);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, values: { opsPerDay, growthBpsPerDay, horizonDays, users } };
}

/** Format wei as PHRS with `dp` decimals, half-up, trailing zeros trimmed. */
export function formatPhrs(wei: bigint, dp = 4): string {
  // Clamp dp (bughunt 2026-12-12): dp > 18 made the scale exponent
  // negative and threw a raw RangeError into the render path.
  dp = Number.isFinite(dp) ? Math.max(0, Math.min(18, Math.floor(dp))) : 4;
  const neg = wei < 0n;
  const abs = neg ? -wei : wei;
  const scale = 10n ** BigInt(18 - dp);
  const rounded = (abs + scale / 2n) / scale;
  const whole = rounded / 10n ** BigInt(dp);
  const frac = (rounded % 10n ** BigInt(dp)).toString().padStart(dp, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole.toString()}${frac ? '.' + frac : ''}`;
}

const ceilTo = (v: bigint, unit: bigint) => (v <= 0n ? v : ((v + unit - 1n) / unit) * unit);
const CENTI_PHRS = 10n ** 16n; // recommendations ceil to 0.01 PHRS (engine ROUND_WEI)

/* ---------------- forecast simulation ------------------------------ */
export interface ForecastInput {
  depositWei: bigint;
  opsPerDay: number;
  meanCostPerOpWei: bigint;
  /** Daily growth of ops/day, basis points (500 = +5%/day). */
  growthBpsPerDay: number;
  horizonDays: number;
}

export interface ForecastResult {
  status: 'exhausted' | 'critical' | 'warning' | 'healthy' | 'no-burn';
  dailyBurnWei: bigint;
  horizonSpendWei: bigint;
  /** Whole ops the deposit covers at today's mean cost; null if cost is 0. */
  opsSupported: bigint | null;
  /** First day cumulative spend exceeds the deposit (1-based); 0 = already
   *  empty; null = survives the search window. */
  exhaustionDay: number | null;
  alerts: { pct: number; day: number | null }[];
  /** Cumulative spend at each day of the horizon (for the chart). */
  series: { day: number; cumulativeWei: bigint }[];
  assumptions: string[];
}

const MAX_SEARCH_DAYS = 3650;

export function forecastSim(input: ForecastInput): ForecastResult {
  const horizon = Math.max(1, Math.min(365, Math.floor(input.horizonDays) || 1));
  const ops = Math.max(0, Math.floor(input.opsPerDay) || 0);
  const growthBps = Math.max(-9000, Math.min(10000, Math.floor(input.growthBpsPerDay) || 0));
  const meanCostWei = input.meanCostPerOpWei > 0n ? input.meanCostPerOpWei : 0n;
  const dailyBurnWei = BigInt(ops) * meanCostWei;
  const assumptions = [
    `Assumes ${ops} sponsored op(s)/day at a mean settled cost of ${formatPhrs(meanCostWei, 6)} PHRS/op${growthBps !== 0 ? `, growing ${growthBps / 100}%/day` : ', flat'}.`,
    'Pharos charges by declared gas limit, so ops declaring larger limits burn the deposit faster than this mean-cost line.',
    'Simulation of typed assumptions only — no chain read, no indexer data, not a guarantee.',
  ];
  if (input.depositWei <= 0n) {
    return {
      status: 'exhausted', dailyBurnWei, horizonSpendWei: 0n,
      opsSupported: meanCostWei > 0n ? 0n : null,
      exhaustionDay: 0,
      alerts: [50, 75, 90, 100].map((pct) => ({ pct, day: 0 })),
      series: [{ day: 0, cumulativeWei: 0n }],
      assumptions,
    };
  }
  if (dailyBurnWei <= 0n) {
    return {
      status: 'no-burn', dailyBurnWei, horizonSpendWei: 0n,
      opsSupported: null, exhaustionDay: null,
      alerts: [50, 75, 90, 100].map((pct) => ({ pct, day: null })),
      series: [{ day: 0, cumulativeWei: 0n }, { day: horizon, cumulativeWei: 0n }],
      assumptions,
    };
  }
  const series: { day: number; cumulativeWei: bigint }[] = [{ day: 0, cumulativeWei: 0n }];
  const alertDays = new Map<number, number | null>([50, 75, 90, 100].map((p) => [p, null]));
  let cumulative = 0n;
  let burn = dailyBurnWei;
  let exhaustionDay: number | null = null;
  let horizonSpendWei = 0n;
  for (let day = 1; day <= MAX_SEARCH_DAYS; day++) {
    cumulative += burn;
    if (day <= horizon) {
      series.push({ day, cumulativeWei: cumulative });
      horizonSpendWei = cumulative;
    }
    for (const pct of [50, 75, 90, 100]) {
      if (alertDays.get(pct) === null && cumulative * 100n >= input.depositWei * BigInt(pct)) {
        alertDays.set(pct, day);
      }
    }
    if (exhaustionDay === null && cumulative > input.depositWei) exhaustionDay = day;
    // Keep simulating to the horizon even after exhaustion so the
    // horizon spend / chart show the full shortfall, not a truncated line.
    if (day >= horizon && exhaustionDay !== null) break;
    if (growthBps !== 0) {
      burn = (burn * BigInt(10000 + growthBps)) / 10000n;
      if (burn === 0n && day >= horizon) break;
    }
    if (day >= MAX_SEARCH_DAYS) break;
    // Flat burn: fast-forward once past the horizon instead of looping
    // for years — exhaustion is exact division, alerts already found
    // or equally derivable.
    if (growthBps === 0 && day >= horizon) {
      const remaining = input.depositWei - cumulative;
      exhaustionDay = day + Number(remaining / burn) + 1;
      for (const pct of [50, 75, 90, 100]) {
        if (alertDays.get(pct) === null) {
          const target = (input.depositWei * BigInt(pct) + 99n) / 100n;
          alertDays.set(pct, Number((target + burn - 1n) / burn));
        }
      }
      break;
    }
  }
  const status: ForecastResult['status'] =
    exhaustionDay !== null && exhaustionDay <= horizon ? 'critical'
    : exhaustionDay !== null && exhaustionDay <= horizon * 2 ? 'warning'
    : 'healthy';
  return {
    status,
    dailyBurnWei,
    horizonSpendWei,
    opsSupported: meanCostWei > 0n ? input.depositWei / meanCostWei : null,
    exhaustionDay,
    alerts: [50, 75, 90, 100].map((pct) => ({ pct, day: alertDays.get(pct) ?? null })),
    series,
    assumptions,
  };
}

/* ---------------- optimizer simulation ----------------------------- */
/** Multipliers mirror src/policyOptimizer/engine.ts (documented there):
 *  per-tx 2.00x mean cost, daily 1.25x busiest day, budget 1.10x
 *  (spent + horizon projection). Per-user: 2.00x the fair share of
 *  horizon spend — an assumption, labelled as such in the output. */
export interface OptimizerSimInput {
  meanCostPerOpWei: bigint;
  opsPerDay: number;
  users: number;
  horizonDays: number;
  spentWei: bigint;
  /** Current caps; null = unlimited (0 on-chain). */
  current: {
    maxSpendPerTxWei: bigint | null;
    dailySpendLimitWei: bigint | null;
    perUserCapWei: bigint | null;
    sponsorBudgetWei: bigint | null;
  };
}

export interface OptimizerRow {
  field: string;
  currentWei: bigint | null;
  recommendedWei: bigint;
  action: 'tighten' | 'set-cap' | 'keep-current';
  why: string;
}

export interface OptimizerSimResult {
  rows: OptimizerRow[];
  warnings: string[];
  horizonSpendWei: bigint;
}

export function optimizerSim(input: OptimizerSimInput): OptimizerSimResult {
  const ops = Math.max(0, Math.floor(input.opsPerDay) || 0);
  const users = Math.max(1, Math.floor(input.users) || 1);
  const horizon = Math.max(1, Math.min(365, Math.floor(input.horizonDays) || 1));
  // Negative money inputs are clamped to zero (bughunt 2026-12-12):
  // recommendations must never be negative caps.
  const meanCostWei = input.meanCostPerOpWei > 0n ? input.meanCostPerOpWei : 0n;
  const spentWei = input.spentWei > 0n ? input.spentWei : 0n;
  const dailyBurn = BigInt(ops) * meanCostWei;
  const horizonSpendWei = dailyBurn * BigInt(horizon);
  const warnings: string[] = [];

  const ideal: { field: string; current: bigint | null; ideal: bigint; why: string }[] = [
    {
      field: 'maxSpendPerTx',
      current: input.current.maxSpendPerTxWei,
      ideal: ceilTo(meanCostWei * 2n, CENTI_PHRS),
      why: '2.00× the mean settled cost per op, ceiled to 0.01 PHRS — headroom for a pricier op, a hard bound against a drained budget in one call.',
    },
    {
      field: 'dailySpendLimit',
      current: input.current.dailySpendLimitWei,
      ideal: ceilTo((dailyBurn * 125n) / 100n, CENTI_PHRS),
      why: '1.25× the simulated daily burn — a busy day fits, a runaway day is throttled instead of emptying the deposit.',
    },
    {
      field: 'perUserCap',
      current: input.current.perUserCapWei,
      ideal: ceilTo((horizonSpendWei * 2n) / BigInt(users), CENTI_PHRS),
      why: `2.00× one user's fair share of ${horizon}-day spend across ${users} user(s) (assumption — real usage is never perfectly even).`,
    },
    {
      field: 'sponsorBudget',
      current: input.current.sponsorBudgetWei,
      ideal: ceilTo(((spentWei + horizonSpendWei) * 110n) / 100n, CENTI_PHRS),
      why: '1.10× (already spent + simulated horizon spend) — funds the horizon with 10% headroom, no more idle capital than that.',
    },
  ];

  const rows: OptimizerRow[] = ideal.map(({ field, current, ideal: want, why }) => {
    if (current === null) {
      warnings.push(`${field} is currently UNLIMITED (0 on-chain) — one bug or one abusive user is bounded only by the deposit.`);
      return { field, currentWei: null, recommendedWei: want, action: 'set-cap', why };
    }
    // Tighten-only, like the real engine: never recommend loosening.
    if (want >= current) {
      return {
        field, currentWei: current, recommendedWei: current, action: 'keep-current',
        why: `${why} The simulated ideal (${formatPhrs(want)} PHRS) is not below your current cap, and this optimizer never loosens — keep current.`,
      };
    }
    return { field, currentWei: current, recommendedWei: want, action: 'tighten', why };
  });

  const perTx = input.current.maxSpendPerTxWei;
  if (perTx !== null && perTx < meanCostWei && meanCostWei > 0n) {
    warnings.push('maxSpendPerTx is below the mean cost per op — a typical op would be rejected at validation. Raise the cap or lower declared gas limits.');
  }
  const daily = input.current.dailySpendLimitWei;
  if (daily !== null && daily < dailyBurn && dailyBurn > 0n) {
    warnings.push('dailySpendLimit is below the simulated daily burn — sponsorship will throttle part-way through each day.');
  }
  const budget = input.current.sponsorBudgetWei;
  if (budget !== null && budget < spentWei + horizonSpendWei) {
    warnings.push(`sponsorBudget does not cover spent + ${horizon}-day simulated spend — the policy exhausts before the horizon at this run-rate.`);
  }
  if (meanCostWei === 0n || ops === 0) {
    warnings.push('Mean cost or ops/day is zero, so every recommendation collapses toward zero — enter a realistic run-rate before trusting these caps.');
  }
  return { rows, warnings, horizonSpendWei };
}
