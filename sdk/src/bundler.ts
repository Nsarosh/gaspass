/**
 * bundler.ts — minimal JSON-RPC client for a self-hosted ERC-4337 bundler.
 *
 * Methods used (ERC-7769 JSON-RPC API for ERC-4337, v0.7 shapes):
 * - `eth_chainId` + `eth_supportedEntryPoints` — bundler identity check
 *   (chain AND EntryPoint; the canonical EntryPoint v0.7 address is the
 *   same on every chain, so the EntryPoint list alone cannot tell an
 *   Atlantic bundler from a wrong-chain one);
 * - `eth_getUserOperationByHash` — look an op up by hash (pending vs
 *   included vs unknown) without waiting for a receipt;
 * - `eth_estimateUserOperationGas` — gas estimation (no padding added: on
 *   Pharos the sponsor is charged by gas_limit, so padding only costs the
 *   sponsor more — see ARCHITECTURE.md §2.3);
 * - `eth_sendUserOperation` — submit the signed UserOp;
 * - `eth_getUserOperationReceipt` — poll for inclusion.
 *
 * No public bundler exists for Pharos Atlantic (docs/BUNDLER.md): the URL
 * here must be a self-hosted Rundler/Alto instance, run against an RPC
 * endpoint with the Debug API enabled. This client never invents a
 * bundler URL and never falls back to direct `handleOps` submission.
 */
import {
  BundlerError,
  ConfigurationError,
  decodeSponsorshipError,
  GasPassErrorCode,
  sanitizeErrorText,
  sanitizeErrorValue,
  UserOpTimeoutError,
  type GasPassError,
} from './errors.js';
import { getAddress, isAddress, type Address, type Hex } from 'viem';
import {
  MAX_TIMER_TIMEOUT_MS,
  MAX_UINT128,
  MAX_UINT256,
  assertBytes32,
  assertHttpUrl,
  assertNoUnknownKeys,
  assertNonZeroAddress,
  redactUrlForDisplay,
} from './validation.js';

/** Default per-request bundler timeout (ms). A hung bundler must not hang execute() forever. */
export const DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Round 9 S1: hard cap on a bundler response body. `res.json()` reads
 * unbounded — a malicious or broken bundler (or a MITM on a plain-http
 * LAN bundler URL) could OOM the SDK process with a fast, huge body
 * well inside the request timeout. 8 MiB mirrors the detector's RPC
 * bound and is far above any ERC-7769 response this client parses
 * (receipts with logs included).
 */
export const MAX_BUNDLER_RESPONSE_BYTES = 8 * 1024 * 1024;

class BundlerResponseTooLarge extends Error {}

/**
 * Read and JSON-parse a bundler response under
 * {@link MAX_BUNDLER_RESPONSE_BYTES}. Real fetch responses are read
 * as a stream and cancelled the moment the cap is crossed, so peak
 * memory stays bounded by the cap, not by the sender. A response
 * double without a readable body (unit-test stubs) falls back to its
 * `json()` — that path exists only where no real socket is involved.
 */
async function readBundlerJson(res: Response): Promise<unknown> {
  const declared = res.headers?.get?.('content-length');
  if (declared !== null && declared !== undefined && /^\d+$/.test(declared.trim())) {
    // Digit-count bound before BigInt (bug-hunt round 2): a hostile
    // header with megabytes of digits must not be converted (or
    // echoed into the error) whole.
    const digits = declared.trim().replace(/^0+/, '');
    if (digits.length > 10 || BigInt(digits || '0') > BigInt(MAX_BUNDLER_RESPONSE_BYTES)) {
      throw new BundlerResponseTooLarge(
        `content-length exceeds ${MAX_BUNDLER_RESPONSE_BYTES} bytes`,
      );
    }
  }
  const body = res.body as ReadableStream<Uint8Array> | null | undefined;
  if (body === null || body === undefined || typeof body.getReader !== 'function') {
    return (await res.json()) as unknown;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BUNDLER_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new BundlerResponseTooLarge(
          `body exceeds ${MAX_BUNDLER_RESPONSE_BYTES} bytes`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged)) as unknown;
}

export interface BundlerClientOptions {
  /**
   * Per-request timeout in ms (default 30_000, max 2_147_483_647 —
   * above that the platform timer overflows to 1 ms). Applies to
   * every JSON-RPC call, including `eth_sendUserOperation` — a send
   * that times out is reported as an ambiguous submission (the
   * bundler may have accepted the op), never as a definite rejection.
   */
  requestTimeoutMs?: number;
}

/** A v0.7 UserOperation in the JSON form bundlers accept. */
export interface BundlerUserOperation {
  sender: Address;
  nonce: Hex;
  factory?: Address;
  factoryData?: Hex;
  callData: Hex;
  callGasLimit: Hex;
  verificationGasLimit: Hex;
  preVerificationGas: Hex;
  maxFeePerGas: Hex;
  maxPriorityFeePerGas: Hex;
  paymaster: Address;
  paymasterVerificationGasLimit: Hex;
  paymasterPostOpGasLimit: Hex;
  paymasterData: Hex;
  signature: Hex;
}

export interface EstimatedGas {
  preVerificationGas: bigint;
  verificationGasLimit: bigint;
  callGasLimit: bigint;
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
}

export interface UserOperationReceipt {
  userOpHash: Hex;
  entryPoint: Address;
  sender: Address;
  nonce: bigint;
  actualGasCost: bigint;
  actualGasUsed: bigint;
  success: boolean;
  logs: unknown[];
  receipt: {
    transactionHash: Hex;
    blockNumber: bigint;
    status: 'success' | 'reverted';
    gasUsed: bigint;
  };
}

/**
 * Unambiguous alias for {@link UserOperationReceipt}.
 *
 * Naming note: viem ALSO exports a type named `UserOperationReceipt`
 * (from `viem/account-abstraction`) with a different shape — the
 * decoded receipt of viem's `getUserOperationReceipt` action. This
 * package deliberately does NOT re-export viem's type, and exports
 * exactly one symbol under the name `UserOperationReceipt`: the bundler
 * JSON-RPC receipt shape above. Use `GasPassUserOperationReceipt` when
 * both types are in scope to avoid confusion.
 */
export type GasPassUserOperationReceipt = UserOperationReceipt;

/**
 * A UserOperation as returned by `eth_getUserOperationByHash`
 * (ERC-7769), strictly parsed: quantities are `bigint`, byte fields
 * are validated hex. `blockNumber`/`blockHash`/`transactionHash` are
 * `null` while the op is only pending in the bundler's mempool.
 */
export interface UserOperationByHash {
  userOperation: {
    sender: Address;
    nonce: bigint;
    factory?: Address;
    factoryData?: Hex;
    callData: Hex;
    callGasLimit: bigint;
    verificationGasLimit: bigint;
    preVerificationGas: bigint;
    maxFeePerGas: bigint;
    maxPriorityFeePerGas: bigint;
    paymaster?: Address;
    paymasterVerificationGasLimit?: bigint;
    paymasterPostOpGasLimit?: bigint;
    paymasterData?: Hex;
    signature: Hex;
  };
  entryPoint: Address;
  blockNumber: bigint | null;
  blockHash: Hex | null;
  transactionHash: Hex | null;
}

/** Expected bundler identity for {@link BundlerClient.assertIdentity}. */
export interface BundlerIdentityExpectation {
  /** EIP-155 chain ID the bundler must report via `eth_chainId`. */
  chainId: number;
  /** EntryPoint the bundler must list in `eth_supportedEntryPoints`. */
  entryPoint: Address;
}

interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

/**
 * Bundler error taxonomy (Gap 3, 2026-12-12). Every JSON-RPC error a
 * bundler can return is classified into exactly one category with a
 * retryability verdict, so callers never have to string-match bundler
 * messages to decide "fix the op" vs "wait and retry" vs "fix config".
 *
 * Sources: ERC-4337 bundler RPC error codes (-32500..-32508), the
 * EntryPoint v0.7 `AAxx` FailedOp reason ranges (AA1x factory, AA2x
 * account, AA3x paymaster, AA4x verification-gas/time-range, AA5x
 * postOp, AA9x internal/out-of-gas), and JSON-RPC 2.0 reserved codes.
 * Classification is LOCAL logic over the bundler's answer — it makes
 * no claim that any live bundler was contacted.
 */
export type BundlerErrorCategory =
  | 'invalid-request' // malformed op/params: fix the request, never retry as-is
  | 'simulation-failed' // validation simulation reverted (see aaCode)
  | 'factory' // AA1x: account factory / initCode
  | 'account' // AA2x: sender account validation (nonce, prefund, signature shape)
  | 'paymaster' // AA3x: paymaster validation / deposit / expiry
  | 'gas-or-time-range' // AA4x + AA36: verification gas or validAfter/validUntil
  | 'postop' // AA5x: postOp reverted (op may still be charged)
  | 'internal' // AA9x / -32603: bundler or EntryPoint internal failure
  | 'unsupported' // entryPoint/aggregator not supported by this bundler: fix config
  | 'rate-limited' // HTTP 429 / -32005 style throttling: retry after backoff
  | 'unknown';

export interface BundlerErrorClassification {
  category: BundlerErrorCategory;
  /** True only when re-sending the SAME op later can plausibly succeed. */
  retryable: boolean;
  /** EntryPoint `AAxx` code when present in the message/data, else null. */
  aaCode: string | null;
  /** JSON-RPC error code when present, else null. */
  rpcCode: number | null;
  /**
   * Server-requested minimum wait before retrying (ms), from a
   * `Retry-After` header / `retryAfterMs` detail when present and
   * sane, else null. A hint for backoff, never a promise the retry
   * will succeed; capped at {@link MAX_RETRY_AFTER_MS} so a hostile
   * or broken endpoint cannot park a caller for hours.
   */
  retryAfterMs: number | null;
}

/** Cap for a server-supplied Retry-After hint (5 minutes). */
export const MAX_RETRY_AFTER_MS = 300_000;

/**
 * Parse a `Retry-After` header value (delta-seconds or HTTP-date)
 * into a bounded wait in ms. Returns null for absent/garbage/past
 * values — an unparseable hint must never become a guessed wait.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (typeof headerValue !== 'string') return null;
  const value = headerValue.trim();
  if (value === '') return null;
  if (/^\d+$/.test(value)) {
    const ms = Number(value) * 1000;
    return Number.isSafeInteger(ms) ? Math.min(ms, MAX_RETRY_AFTER_MS) : null;
  }
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  const ms = at - nowMs;
  return ms > 0 ? Math.min(ms, MAX_RETRY_AFTER_MS) : null;
}

/** Sane retryAfterMs detail value, bounded like the header parse. */
function saneRetryAfterMs(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
    ? Math.min(Math.round(v), MAX_RETRY_AFTER_MS)
    : null;
}

const RPC_CODE_TAXONOMY: Record<number, { category: BundlerErrorCategory; retryable: boolean }> = {
  // ERC-4337 bundler API codes.
  [-32500]: { category: 'invalid-request', retryable: false },
  [-32501]: { category: 'simulation-failed', retryable: false },
  [-32502]: { category: 'simulation-failed', retryable: false }, // banned opcode in validation
  [-32503]: { category: 'gas-or-time-range', retryable: false }, // validAfter/validUntil out of range
  [-32504]: { category: 'account', retryable: false }, // signature validation failed / aggregator
  [-32505]: { category: 'unsupported', retryable: false }, // unsupported EntryPoint
  [-32506]: { category: 'unsupported', retryable: false }, // unsupported aggregator
  [-32507]: { category: 'account', retryable: false }, // signature check failed
  [-32508]: { category: 'paymaster', retryable: false }, // paymaster deposit too low
  // JSON-RPC 2.0 reserved + common server codes.
  [-32700]: { category: 'invalid-request', retryable: false }, // parse error
  [-32600]: { category: 'invalid-request', retryable: false }, // invalid request
  [-32601]: { category: 'unsupported', retryable: false }, // method not found
  [-32602]: { category: 'invalid-request', retryable: false }, // invalid params
  [-32603]: { category: 'internal', retryable: true },
  [-32005]: { category: 'rate-limited', retryable: true }, // limit exceeded (common convention)
};

/** AAxx range → category. AA25 (nonce) is never retryable as-is: the op is stale/replayed. */
function classifyAaCode(aa: string): { category: BundlerErrorCategory; retryable: boolean } {
  const n = Number(aa.slice(2));
  if (n >= 10 && n <= 19) return { category: 'factory', retryable: false };
  if (n >= 20 && n <= 29) return { category: 'account', retryable: false };
  if (n >= 30 && n <= 39) {
    // AA31 deposit-too-low can clear after a top-up; AA36 is a gas bound.
    if (n === 31) return { category: 'paymaster', retryable: true };
    if (n === 36) return { category: 'gas-or-time-range', retryable: false };
    return { category: 'paymaster', retryable: false };
  }
  if (n >= 40 && n <= 49) return { category: 'gas-or-time-range', retryable: false };
  if (n >= 50 && n <= 59) return { category: 'postop', retryable: false };
  if (n >= 90 && n <= 99) return { category: 'internal', retryable: true };
  return { category: 'unknown', retryable: false };
}

const BUNDLER_ERROR_CATEGORIES: ReadonlySet<string> = new Set([
  'invalid-request',
  'simulation-failed',
  'factory',
  'account',
  'paymaster',
  'gas-or-time-range',
  'postop',
  'internal',
  'unsupported',
  'rate-limited',
  'unknown',
]);

/**
 * Classify a bundler JSON-RPC error object (or any thrown value whose
 * message carries an `AAxx` reason). Pure and total: never throws,
 * unknown shapes classify as `unknown`/non-retryable — the safe
 * default, since blindly retrying an unclassified rejection can
 * replay a nonce or double-submit.
 */
export function classifyBundlerError(error: unknown): BundlerErrorClassification {
  let rpcCode: number | null = null;
  let httpStatus: number | null = null;
  let retryAfterMs: number | null = null;
  let detailCategory: BundlerErrorCategory | null = null;
  let detailRetryable: boolean | null = null;
  let text = '';
  // Walk the error, then a bounded cause chain: the SDK's own
  // BundlerError wraps the raw JSON-RPC error as `cause` and carries
  // status/category/retryable in `details`, so classifying an SDK
  // error must give the same verdict as classifying the raw answer
  // (previously an HTTP 429 BundlerError classified unknown /
  // non-retryable, contradicting its own details.retryable=true).
  // Bounded depth + seen-set: total on cyclic/hostile objects.
  const seen = new Set<object>();
  // Throwing getters (bug-hunt integration 2026-12-16): a hostile or
  // broken error object whose `code`/`message`/`data`/`details`/
  // `cause` accessor throws made this "never throws" classifier
  // throw. Every property read goes through safeGet; an unreadable
  // field is treated as absent, never as a reason to crash (and
  // never as a retryable verdict).
  const safeGet = (obj: object, key: string): unknown => {
    try {
      return (obj as Record<string, unknown>)[key];
    } catch {
      return undefined;
    }
  };
  let current: unknown = error;
  for (let depth = 0; depth <= 4; depth++) {
    if (typeof current === 'string') {
      text += ` ${current.slice(0, 4096)}`;
      break;
    }
    if (current === null || typeof current !== 'object' || seen.has(current)) break;
    seen.add(current);
    const o = current;
    // Integer codes only (R2-S1): a NaN/fractional code is not a JSON-RPC
    // code; echoing it back would mislead callers matching on rpcCode.
    // A string `code` is the SDK's GasPassErrorCode, never an RPC code.
    const code = safeGet(o, 'code');
    if (rpcCode === null && typeof code === 'number' && Number.isInteger(code)) {
      rpcCode = code;
    }
    const message = safeGet(o, 'message');
    // Bound classification text (bug-hunt round 2): megabyte
    // messages were concatenated whole and regex-scanned.
    if (typeof message === 'string') text += ` ${message.slice(0, 4096)}`;
    const data = safeGet(o, 'data');
    if (typeof data === 'string') text += ` ${data.slice(0, 4096)}`;
    // Nested data object (R2-S1): bundlers commonly nest the EntryPoint
    // reason as data: { message: 'AA31 ...' } (or data.data). One bounded
    // level only — classification stays total and cannot recurse forever
    // on a cyclic/hostile error object.
    if (data !== null && typeof data === 'object') {
      const dMessage = safeGet(data, 'message');
      if (typeof dMessage === 'string') text += ` ${dMessage.slice(0, 4096)}`;
      const dData = safeGet(data, 'data');
      if (typeof dData === 'string') text += ` ${dData.slice(0, 4096)}`;
      const dCode = safeGet(data, 'code');
      if (rpcCode === null && typeof dCode === 'number' && Number.isInteger(dCode)) {
        rpcCode = dCode;
      }
    }
    const status = safeGet(o, 'status');
    if (
      httpStatus === null &&
      typeof status === 'number' &&
      Number.isInteger(status) &&
      status >= 100 &&
      status <= 599
    ) {
      httpStatus = status;
    }
    const details = safeGet(o, 'details');
    if (details !== null && typeof details === 'object') {
      const dStatus = safeGet(details, 'status');
      if (
        httpStatus === null &&
        typeof dStatus === 'number' &&
        Number.isInteger(dStatus) &&
        dStatus >= 100 &&
        dStatus <= 599
      ) {
        httpStatus = dStatus;
      }
      const dRpcCode = safeGet(details, 'rpcCode');
      if (rpcCode === null && typeof dRpcCode === 'number' && Number.isInteger(dRpcCode)) {
        rpcCode = dRpcCode;
      }
      if (retryAfterMs === null) retryAfterMs = saneRetryAfterMs(safeGet(details, 'retryAfterMs'));
      const dCategory = safeGet(details, 'category');
      if (
        detailCategory === null &&
        typeof dCategory === 'string' &&
        BUNDLER_ERROR_CATEGORIES.has(dCategory)
      ) {
        detailCategory = dCategory as BundlerErrorCategory;
      }
      const dRetryable = safeGet(details, 'retryable');
      if (detailRetryable === null && typeof dRetryable === 'boolean') {
        detailRetryable = dRetryable;
      }
    }
    if (retryAfterMs === null) retryAfterMs = saneRetryAfterMs(safeGet(o, 'retryAfterMs'));
    current = safeGet(o, 'cause');
  }
  // Word-boundary AA match, same rule as errors.ts: never fire inside hex.
  const m = /\bAA(\d{2})\b/.exec(text);
  const aaCode = m ? `AA${m[1]}` : null;
  if (aaCode !== null) {
    const c = classifyAaCode(aaCode);
    return { ...c, aaCode, rpcCode, retryAfterMs };
  }
  const byRpcCode = rpcCode !== null ? RPC_CODE_TAXONOMY[rpcCode] : undefined;
  if (byRpcCode !== undefined) {
    return { ...byRpcCode, aaCode, rpcCode, retryAfterMs };
  }
  // The SDK already classified this failure (details.category /
  // retryable from decodeBundlerError or the HTTP branch): honour
  // that verdict instead of contradicting it with 'unknown'.
  if (detailCategory !== null && detailCategory !== 'unknown') {
    return {
      category: detailCategory,
      retryable: detailRetryable ?? false,
      aaCode,
      rpcCode,
      retryAfterMs,
    };
  }
  // Bare HTTP status (raw or in details): 429 is throttling, 5xx is a
  // server-side failure — both plausibly clear on a later retry of an
  // idempotent/read call. (For eth_sendUserOperation the caller must
  // still heed ambiguousSubmission before any re-submit; retryable
  // here never overrides that.)
  if (httpStatus === 429) {
    return { category: 'rate-limited', retryable: true, aaCode, rpcCode, retryAfterMs };
  }
  if (httpStatus === 408) {
    // Request timeout: a proxy/bundler gave up waiting — for a send
    // the op may already have been accepted (ambiguousSubmission
    // on the thrown error governs re-submit, never this flag).
    return { category: 'internal', retryable: true, aaCode, rpcCode, retryAfterMs };
  }
  if (httpStatus !== null && httpStatus >= 500) {
    return { category: 'internal', retryable: true, aaCode, rpcCode, retryAfterMs };
  }
  if (detailRetryable !== null) {
    return { category: 'unknown', retryable: detailRetryable, aaCode, rpcCode, retryAfterMs };
  }
  // Word boundaries both sides (A-Z S1): the old /rate.?limit/
  // fired inside "separate limit" / "corporate limited",
  // classifying an unrelated rejection as retryable throttling.
  if (/\brate[-\s]?limit(?:ed|ing)?\b|\btoo many requests\b/i.test(text)) {
    return { category: 'rate-limited', retryable: true, aaCode, rpcCode, retryAfterMs };
  }
  return { category: 'unknown', retryable: false, aaCode, rpcCode, retryAfterMs };
}

/** Receipt-poll backoff options for {@link BundlerClient.waitForUserOperationReceipt}. */
export interface ReceiptPollOptions {
  /**
   * Cap for the exponential poll interval (ms). Default: no growth
   * (fixed `pollMs`, the historical behaviour). When set above
   * `pollMs`, the interval multiplies by `backoffMultiplier` after
   * each empty/failed poll until it reaches this cap — a long wait
   * then costs O(log) early polls and a bounded steady rate instead
   * of hammering the bundler at the initial interval for minutes.
   */
  maxPollMs?: number;
  /** Interval growth factor per poll, > 1. Default 1.5 when maxPollMs is set. */
  backoffMultiplier?: number;
}

function isJsonRpcErrorObject(v: unknown): v is JsonRpcErrorObject {
  return (
    v !== null &&
    typeof v === 'object' &&
    typeof (v as Record<string, unknown>).code === 'number' &&
    typeof (v as Record<string, unknown>).message === 'string'
  );
}

// Chunked sleep (Phase 8.5.84, S2): setTimeout overflows above
// 2^31-1 ms and fires immediately, turning a huge poll interval into
// a busy loop that hammers the bundler. Sleep in bounded chunks.
const sleep = async (ms: number): Promise<void> => {
  let remaining = ms;
  while (remaining > 0) {
    const chunk = Math.min(remaining, 60_000);
    await new Promise((r) => setTimeout(r, chunk));
    remaining -= chunk;
  }
};

/**
 * Parse an ERC-4337 hex quantity strictly: `0x` + hex digits,
 * nothing else — with a length bound BEFORE BigInt() (bug-hunt
 * round 2, HIGH): the 8 MiB response cap still allowed a quantity
 * with millions of hex digits, and BigInt conversion of that is
 * super-linear CPU (plus the uint128/uint256 error then echoed the
 * whole decimal expansion). Leading zeros are stripped so a
 * zero-padded quantity still parses; more than 64 significant hex
 * digits exceeds uint256 and is refused without constructing it.
 */
function parseHexQuantity(value: unknown, what: string): bigint {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) {
    throw new BundlerError(
      `Bundler returned a malformed ${what}: expected a hex quantity (0x...), got ${typeof value === 'string' ? `a string of length ${value.length}` : typeof value}.`,
      { details: { field: what } },
    );
  }
  const digits = value.slice(2).replace(/^0+/, '');
  if (digits.length > 64) {
    throw new BundlerError(
      `Bundler returned ${what} with ${digits.length} significant hex digits, above uint256; refusing to convert it.`,
      { details: { field: what, significantHexDigits: digits.length } },
    );
  }
  return digits === '' ? 0n : BigInt(`0x${digits}`);
}

function parseUint128Quantity(value: unknown, what: string): bigint {
  const v = parseHexQuantity(value, what);
  if (v > MAX_UINT128) {
    throw new BundlerError(`Bundler returned ${what} above uint128 (${v.toString()}), which cannot be packed into a v0.7 UserOp.`, {
      details: { field: what, value: v.toString() },
    });
  }
  return v;
}

function parseUint256Quantity(value: unknown, what: string): bigint {
  const v = parseHexQuantity(value, what);
  if (v > MAX_UINT256) {
    throw new BundlerError(
      `Bundler returned ${what} above uint256 (${v.toString()}), which cannot exist on-chain.`,
      { details: { field: what, value: v.toString() } },
    );
  }
  return v;
}

function parseBundlerAddress(value: unknown, what: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) {
    throw new BundlerError(`Bundler returned a malformed ${what} address.`, {
      details: { field: what },
    });
  }
  const address = getAddress(value);
  // Zero sender/paymaster/factory/EntryPoint (bughunt 2026-12-12):
  // shape-valid but never a real party to an included op — a lying
  // bundler naming the zero address is not provenance.
  if (address === '0x0000000000000000000000000000000000000000') {
    throw new BundlerError(`Bundler returned a zero ${what} address.`, {
      details: { field: what },
    });
  }
  return address;
}

function parseBundlerBytes32(value: unknown, what: string): Hex {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new BundlerError(`Bundler returned a malformed ${what}: expected bytes32 hex.`, {
      details: { field: what },
    });
  }
  // Zero hash (bug-hunt 2026-12-16): every bytes32 this client parses
  // is a hash (userOpHash / blockHash / transactionHash), and the zero
  // hash names no op, block, or transaction that can exist. It was
  // accepted verbatim — sendUserOperation reported success under the
  // zero hash and a receipt with a zero transactionHash read as
  // landed. Reject it like the zero sender/EntryPoint above; on the
  // send path this stays an ambiguous submission, never a success.
  if (/^0x0{64}$/.test(value)) {
    throw new BundlerError(`Bundler returned a zero ${what} hash, which names no real op, block, or transaction.`, {
      details: { field: what },
    });
  }
  return value as Hex;
}

function parseBundlerBytes(value: unknown, what: string): Hex {
  if (typeof value !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/.test(value)) {
    throw new BundlerError(`Bundler returned a malformed ${what}: expected even-length hex bytes.`, {
      details: { field: what },
    });
  }
  // Byte-field bound (bug-hunt round 2): callData/factoryData/
  // signature/paymasterData beyond 512 KiB cannot be a real v0.7 op
  // field and only amplifies downstream hashing/encoding.
  if (value.length > 2 + 2 * 512 * 1024) {
    throw new BundlerError(
      `Bundler returned ${what} of ${(value.length - 2) / 2} bytes, above the 512 KiB field bound.`,
      { details: { field: what } },
    );
  }
  return value as Hex;
}

/** JSON-RPC client for a self-hosted ERC-4337 bundler: identity checks, gas estimation, UserOp submission and receipt polling, with malformed bundler responses rejected fail-closed. */
export class BundlerClient {
  private readonly url: string;
  private readonly requestTimeoutMs: number;
  private id = 0;

  constructor(url: string, options?: BundlerClientOptions) {
    // Validate eagerly (bughunt 2026-12-12): a garbage/non-http URL
    // or a typo'd option (`requestTimeoutMss`) previously surfaced
    // only as a confusing transport failure at first use — or never,
    // with the default timeout silently in force.
    this.url = assertHttpUrl(url, 'bundlerUrl');
    if (options !== undefined) {
      if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw new ConfigurationError('BundlerClient options must be an object { requestTimeoutMs? }.');
      }
      assertNoUnknownKeys(options, 'BundlerClient options', ['requestTimeoutMs']);
    }
    const timeout = options?.requestTimeoutMs === undefined ? DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS : options.requestTimeoutMs;
    if (!Number.isInteger(timeout) || timeout <= 0 || timeout > MAX_TIMER_TIMEOUT_MS) {
      // Upper bound (daily1214 S1): the value feeds AbortSignal.timeout
      // directly, and a delay above 2^31-1 ms overflows the platform
      // timer to 1 ms in Node — every request would instantly "time
      // out", and a send would report ambiguous forever. Refuse it
      // here instead of silently inverting the caller's intent.
      throw new ConfigurationError(
        `requestTimeoutMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof timeout === 'number' ? String(timeout) : typeof timeout}.`,
      );
    }
    this.requestTimeoutMs = timeout;
  }

  private async request<T>(method: string, params: unknown[]): Promise<T> {
    const id = ++this.id;
    const displayUrl = redactUrlForDisplay(this.url);
    // A transport failure on eth_sendUserOperation is AMBIGUOUS: the
    // bundler may have accepted the op before the connection died.
    // It must never be treated as a definite rejection (Phase
    // 8.5.84, S2) — in particular the pre-reservation must not be
    // marked failed, and the caller must check for a receipt before
    // re-submitting. Read/estimate calls are idempotent, so their
    // transport failures are definite.
    const ambiguous = method === 'eth_sendUserOperation';
    // HTTP statuses that cannot prove a send was refused (A-Z S1):
    // 5xx (proxy/server failure), 408 (a proxy timed out waiting —
    // the bundler may have accepted the op) and 429 (throttling may
    // be answered by a gateway AFTER forwarding, or by the bundler
    // after mempool admission). Treating 408/429 as definite
    // rejections invited a blind re-submit of an accepted op.
    const ambiguousHttpStatus = (status: number): boolean =>
      ambiguous && (status >= 500 || status === 408 || status === 429);
    // Serialize BEFORE the transport try (deep hunt): a circular /
    // bigint params value throws locally, nothing was sent, so it
    // is a definite failure — previously it was reported as an
    // ambiguous submission, stranding the reservation.
    let requestBody: string;
    try {
      requestBody = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    } catch (cause) {
      throw new BundlerError(
        `Bundler request for ${method} is not JSON-serializable; nothing was sent.`,
        { cause: sanitizeErrorValue(cause), ambiguousSubmission: false, details: { method } },
      );
    }
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(this.requestTimeoutMs),
        // Never follow a redirect (daily1214 S1): the configured URL
        // is the endpoint whose chain/EntryPoint identity the SDK
        // verifies, and fetch's default 'follow' silently re-POSTs
        // the signed UserOperation body to whatever host a 307/308
        // Location names (301/302/303 downgrade to a bodyless GET) —
        // a compromised or MITM'd plain-http LAN bundler could thus
        // hand the op to a different endpoint than the one checked.
        // 'manual' surfaces the 3xx so it can be refused typed below.
        redirect: 'manual',
      });
    } catch (cause) {
      const timedOut =
        cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
      throw new BundlerError(
        timedOut
          ? `Bundler at ${displayUrl} did not answer ${method} within ${this.requestTimeoutMs} ms.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`
          : `Could not reach the bundler at ${displayUrl} (${method}). Check that your self-hosted bundler (Rundler/Alto) is running and the URL is correct — there is no public bundler for Pharos Atlantic.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`,
        { cause: sanitizeErrorValue(cause), ambiguousSubmission: ambiguous, details: { method, timedOut } },
      );
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      // Redirect refused (see fetch options): the answer came from
      // the configured endpoint but points at a different one, whose
      // identity was never verified. The Location target is not
      // echoed (it may carry credentials). For a send this stays
      // ambiguous — a proxy that redirected may still have forwarded
      // the op — so the reservation must not be marked failed.
      await res.body?.cancel().catch(() => undefined);
      throw new BundlerError(
        `Bundler at ${displayUrl} answered ${method} with an HTTP redirect (${res.status}); refusing to follow it to an unverified endpoint — point bundlerUrl at the bundler directly.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`,
        {
          details: { method, status: res.status, retryable: false },
          ambiguousSubmission: ambiguous,
        },
      );
    }
    let body: unknown;
    try {
      body = await readBundlerJson(res);
    } catch (cause) {
      if (cause instanceof BundlerResponseTooLarge) {
        // The bundler answered, but its answer is unusable; for a
        // send that stays ambiguous (it may have accepted the op).
        throw new BundlerError(
          `Bundler at ${displayUrl} returned an oversized response for ${method} (${cause.message}); refusing to buffer it.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting.' : ''}`,
          { details: { method, maxResponseBytes: MAX_BUNDLER_RESPONSE_BYTES }, ambiguousSubmission: ambiguous },
        );
      }
      if (!res.ok) {
        throw new BundlerError(`Bundler at ${displayUrl} answered HTTP ${res.status} for ${method}.`, {
          details: {
          status: res.status,
          method,
          retryable: res.status === 429 || res.status === 408 || res.status >= 500,
          retryAfterMs: parseRetryAfterMs(res.headers?.get?.('retry-after')),
        },
          ambiguousSubmission: ambiguousHttpStatus(res.status),
        });
      }
      throw new BundlerError(`Bundler at ${displayUrl} returned non-JSON for ${method}.`, {
        cause: sanitizeErrorValue(cause),
        ambiguousSubmission: ambiguous,
      });
    }
    // Envelope validation (Phase 8.5.84, S2): a malformed or
    // mismatched response must fail typed here, never as a raw
    // TypeError deep in a caller or — worse — as a misleading success.
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      throw new BundlerError(`Bundler at ${displayUrl} returned a malformed JSON-RPC response for ${method}.`, {
        details: { method },
        ambiguousSubmission: ambiguous,
      });
    }
    const rpc = body as { result?: T; error?: unknown; id?: unknown };
    if (rpc.id !== undefined && rpc.id !== id) {
      throw new BundlerError(
        `Bundler at ${displayUrl} answered ${method} with a mismatched JSON-RPC id (sent ${id}); refusing to trust the response.`,
        { details: { method, sentId: id }, ambiguousSubmission: ambiguous },
      );
    }
    if (rpc.error !== undefined && rpc.result !== undefined) {
      throw new BundlerError(`Bundler at ${displayUrl} returned both result and error for ${method}.`, {
        details: { method },
        ambiguousSubmission: ambiguous,
      });
    }
    if (!res.ok && rpc.error === undefined) {
      throw new BundlerError(`Bundler at ${displayUrl} answered HTTP ${res.status} for ${method}.`, {
        details: {
          status: res.status,
          method,
          retryable: res.status === 429 || res.status === 408 || res.status >= 500,
          retryAfterMs: parseRetryAfterMs(res.headers?.get?.('retry-after')),
        },
        ambiguousSubmission: ambiguousHttpStatus(res.status),
      });
    }
    if (rpc.error !== undefined) {
      // A bundler rejection may embed the paymaster's revert (as `data`
      // or inside the message). Decode it into a typed error first.
      // An explicit JSON-RPC error is a DEFINITE rejection even for
      // eth_sendUserOperation (the bundler answered and refused) —
      // EXCEPT over HTTP 5xx/408 (bughunt 2026-12-12, A-Z S1): a proxy/server
      // failure synthesizing an error body cannot prove the bundler
      // refused the op, so a send stays ambiguous and the caller
      // must not mark the reservation failed / re-submit blindly.
      const decoded = decodeBundlerError(rpc.error, method);
      if (ambiguous && (res.status >= 500 || res.status === 408)) {
        throw new BundlerError(
          `Bundler at ${displayUrl} answered HTTP ${res.status} for ${method} (${sanitizeErrorText(decoded.message)}). The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.`,
          {
            details: {
              method,
              status: res.status,
              retryable: true,
              retryAfterMs: parseRetryAfterMs(res.headers?.get?.('retry-after')),
            },
            cause: decoded,
            ambiguousSubmission: true,
          },
        );
      }
      if (res.status === 429) {
        // Throttling with a JSON-RPC error body: keep the decoded
        // error as cause, but the retry verdict + Retry-After hint
        // must reach the caller instead of being discarded.
        throw new BundlerError(
          `Bundler at ${displayUrl} answered HTTP 429 for ${method} (${sanitizeErrorText(decoded.message)}).${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`,
          {
            details: {
              method,
              status: 429,
              category: 'rate-limited',
              retryable: true,
              retryAfterMs: parseRetryAfterMs(res.headers?.get?.('retry-after')),
            },
            cause: decoded,
            // A 429 on a SEND is ambiguous (A-Z S1, see
            // ambiguousHttpStatus): retryable throttling for reads,
            // never proof the op was refused.
            ambiguousSubmission: ambiguous,
          },
        );
      }
      throw decoded;
    }
    if (rpc.result === undefined) {
      throw new BundlerError(`Bundler at ${displayUrl} returned no result for ${method}.`, {
        details: { method },
        ambiguousSubmission: ambiguous,
      });
    }
    return rpc.result;
  }

  /** EntryPoints this bundler serves — used to fail fast on a wrong bundler. */
  async supportedEntryPoints(): Promise<Address[]> {
    const raw = await this.request<unknown>('eth_supportedEntryPoints', []);
    if (!Array.isArray(raw)) {
      throw new BundlerError('Bundler eth_supportedEntryPoints did not return an array.', {
        details: { method: 'eth_supportedEntryPoints' },
      });
    }
    if (raw.length > 64) {
      throw new BundlerError(
        `Bundler eth_supportedEntryPoints returned ${raw.length} entries, above the 64-entry bound.`,
        { details: { method: 'eth_supportedEntryPoints' } },
      );
    }
    return raw.map((ep, i) => parseBundlerAddress(ep, `supportedEntryPoints[${i}]`));
  }

  /** EIP-155 chain ID this bundler serves (`eth_chainId`, ERC-7769). */
  async chainId(): Promise<number> {
    const raw = await this.request<unknown>('eth_chainId', []);
    const value = parseHexQuantity(raw, 'chainId');
    if (value <= 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new BundlerError(`Bundler eth_chainId returned an implausible chain ID: ${value}.`, {
        details: { method: 'eth_chainId', value: value.toString() },
      });
    }
    return Number(value);
  }

  /**
   * Fail fast unless this bundler serves BOTH the expected chain and
   * the expected EntryPoint. The EntryPoint check alone is not a
   * chain check: the canonical EntryPoint v0.7 lives at the same
   * address on every chain, so a bundler pointed at Pharos Pacific
   * mainnet (1672) or any other network happily lists "our"
   * EntryPoint while every op submitted to it is for the wrong chain
   * (wrong userOpHash domain, wrong paymaster, wasted reservation).
   * Chain is checked first so the error names the real mismatch.
   */
  async assertIdentity(expected: BundlerIdentityExpectation): Promise<void> {
    if (expected === null || typeof expected !== 'object' || Array.isArray(expected)) {
      throw new ConfigurationError('assertIdentity expects { chainId, entryPoint }.');
    }
    assertNoUnknownKeys(expected, 'assertIdentity expectation', ['chainId', 'entryPoint']);
    assertNonZeroAddress(expected.entryPoint, 'assertIdentity entryPoint');
    if (!Number.isSafeInteger(expected.chainId) || expected.chainId <= 0) {
      throw new ConfigurationError(
        `assertIdentity chainId must be a positive integer, got: ${typeof expected.chainId === 'number' ? String(expected.chainId) : typeof expected.chainId}.`,
      );
    }
    const reportedChainId = await this.chainId();
    if (reportedChainId !== expected.chainId) {
      throw new ConfigurationError(
        `Bundler reports chain ID ${reportedChainId} via eth_chainId, but the config expects ${expected.chainId}. Refusing to submit to a wrong-chain bundler (the canonical EntryPoint address is identical on every chain, so eth_supportedEntryPoints cannot catch this).`,
        { details: { reported: reportedChainId, expected: expected.chainId } },
      );
    }
    const entryPoints = await this.supportedEntryPoints();
    if (!entryPoints.some((ep) => ep.toLowerCase() === expected.entryPoint.toLowerCase())) {
      throw new ConfigurationError(
        `The bundler does not list EntryPoint ${expected.entryPoint} in eth_supportedEntryPoints (got: ${entryPoints.join(', ') || 'none'}). Check the bundler's chain config.`,
        { details: { entryPoint: expected.entryPoint, supported: entryPoints } },
      );
    }
  }

  /**
   * Look a UserOp up by hash (`eth_getUserOperationByHash`, ERC-7769).
   * `null` means the bundler does not know the op (never accepted, or
   * already dropped); a result with null block fields is pending in
   * the mempool; non-null block fields mean included. Every field is
   * strictly parsed — a malformed/adversarial bundler answer throws
   * instead of being reported as a real op.
   */
  async getUserOperationByHash(userOpHash: Hex): Promise<UserOperationByHash | null> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    const raw = await this.request<unknown>('eth_getUserOperationByHash', [hash]);
    if (raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BundlerError('Bundler returned a malformed UserOperation (not an object).', {
        details: { userOpHash: hash },
      });
    }
    const r = raw as Record<string, unknown>;
    const op = (r.userOperation ?? r) as Record<string, unknown>;
    if (op === null || typeof op !== 'object' || Array.isArray(op)) {
      throw new BundlerError('Bundler returned a malformed UserOperation (missing userOperation).', {
        details: { userOpHash: hash },
      });
    }
    const hasFactory = op.factory !== undefined && op.factory !== null;
    const hasFactoryData = op.factoryData !== undefined && op.factoryData !== null;
    if (hasFactory !== hasFactoryData) {
      throw new BundlerError(
        'Bundler returned a UserOperation with only one of factory/factoryData (ERC-7769: both or neither).',
        { details: { userOpHash: hash } },
      );
    }
    const paymasterFields = [
      'paymaster',
      'paymasterVerificationGasLimit',
      'paymasterPostOpGasLimit',
      'paymasterData',
    ] as const;
    const presentPaymaster = paymasterFields.filter(
      (f) => op[f] !== undefined && op[f] !== null,
    );
    if (presentPaymaster.length !== 0 && presentPaymaster.length !== paymasterFields.length) {
      throw new BundlerError(
        `Bundler returned a UserOperation with a partial paymaster group (${presentPaymaster.join(', ')}; ERC-7769: all four or none).`,
        { details: { userOpHash: hash } },
      );
    }
    const nullableBytes32 = (v: unknown, what: string): Hex | null =>
      v === null || v === undefined ? null : parseBundlerBytes32(v, what);
    // Partial inclusion evidence (bughunt 2026-12-12): blockNumber,
    // blockHash and transactionHash are all null while pending and
    // all set once included. A mix is contradictory — neither
    // pending nor included may be reported from it.
    const inclusionFields = [r.blockNumber, r.blockHash, r.transactionHash].filter(
      (v) => v !== null && v !== undefined,
    ).length;
    if (inclusionFields !== 0 && inclusionFields !== 3) {
      throw new BundlerError(
        'Bundler returned partial inclusion evidence (only some of blockNumber/blockHash/transactionHash set); refusing to report the op as pending or included.',
        { details: { userOpHash: hash } },
      );
    }
    return {
      userOperation: {
        sender: parseBundlerAddress(op.sender, 'userOperation.sender'),
        nonce: parseUint256Quantity(op.nonce, 'userOperation.nonce'),
        ...(hasFactory
          ? {
              factory: parseBundlerAddress(op.factory, 'userOperation.factory'),
              factoryData: parseBundlerBytes(op.factoryData, 'userOperation.factoryData'),
            }
          : {}),
        callData: parseBundlerBytes(op.callData, 'userOperation.callData'),
        callGasLimit: parseUint128Quantity(op.callGasLimit, 'userOperation.callGasLimit'),
        verificationGasLimit: parseUint128Quantity(
          op.verificationGasLimit,
          'userOperation.verificationGasLimit',
        ),
        preVerificationGas: parseUint128Quantity(
          op.preVerificationGas,
          'userOperation.preVerificationGas',
        ),
        maxFeePerGas: parseUint128Quantity(op.maxFeePerGas, 'userOperation.maxFeePerGas'),
        maxPriorityFeePerGas: parseUint128Quantity(
          op.maxPriorityFeePerGas,
          'userOperation.maxPriorityFeePerGas',
        ),
        ...(presentPaymaster.length === paymasterFields.length
          ? {
              paymaster: parseBundlerAddress(op.paymaster, 'userOperation.paymaster'),
              paymasterVerificationGasLimit: parseUint128Quantity(
                op.paymasterVerificationGasLimit,
                'userOperation.paymasterVerificationGasLimit',
              ),
              paymasterPostOpGasLimit: parseUint128Quantity(
                op.paymasterPostOpGasLimit,
                'userOperation.paymasterPostOpGasLimit',
              ),
              paymasterData: parseBundlerBytes(op.paymasterData, 'userOperation.paymasterData'),
            }
          : {}),
        signature: parseBundlerBytes(op.signature, 'userOperation.signature'),
      },
      entryPoint: parseBundlerAddress(r.entryPoint, 'entryPoint'),
      blockNumber:
        r.blockNumber === null || r.blockNumber === undefined
          ? null
          : parseUint256Quantity(r.blockNumber, 'blockNumber'),
      blockHash: nullableBytes32(r.blockHash, 'blockHash'),
      transactionHash: nullableBytes32(r.transactionHash, 'transactionHash'),
    };
  }

  /** Ask the bundler to estimate gas for an (unsigned or dummy-signed) UserOp. */
  async estimateUserOperationGas(
    userOp: BundlerUserOperation,
    entryPoint: Address,
  ): Promise<EstimatedGas> {
    assertNonZeroAddress(entryPoint, 'entryPoint');
    const raw = await this.request<unknown>('eth_estimateUserOperationGas', [
      userOp,
      entryPoint,
    ]);
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BundlerError('Bundler estimation response is not an object.', {
        details: { method: 'eth_estimateUserOperationGas' },
      });
    }
    const fields = raw as Record<string, unknown>;
    // Strict hex-quantity parsing (Phase 8.5.84, S2): the old
    // BigInt(v) silently accepted '' as 0, decimal strings, and
    // values above uint128 that later exploded as raw viem errors
    // during packing. call/verification gas of 0 can never execute,
    // so it is rejected here instead of signed and reserved against.
    const estimated: EstimatedGas = {
      preVerificationGas: parseUint128Quantity(fields.preVerificationGas, 'preVerificationGas'),
      verificationGasLimit: parseUint128Quantity(fields.verificationGasLimit, 'verificationGasLimit'),
      callGasLimit: parseUint128Quantity(fields.callGasLimit, 'callGasLimit'),
      paymasterVerificationGasLimit: parseUint128Quantity(
        fields.paymasterVerificationGasLimit,
        'paymasterVerificationGasLimit',
      ),
      paymasterPostOpGasLimit: parseUint128Quantity(
        fields.paymasterPostOpGasLimit,
        'paymasterPostOpGasLimit',
      ),
    };
    if (estimated.callGasLimit === 0n || estimated.verificationGasLimit === 0n) {
      throw new BundlerError(
        `Bundler estimated zero ${estimated.callGasLimit === 0n ? 'callGasLimit' : 'verificationGasLimit'}; such an op can never execute, refusing to sign it.`,
        { details: { method: 'eth_estimateUserOperationGas' } },
      );
    }
    return estimated;
  }

  /** Submit a signed UserOp; returns its hash. */
  async sendUserOperation(userOp: BundlerUserOperation, entryPoint: Address): Promise<Hex> {
    assertNonZeroAddress(entryPoint, 'entryPoint');
    const raw = await this.request<unknown>('eth_sendUserOperation', [userOp, entryPoint]);
    try {
      return parseBundlerBytes32(raw, 'userOpHash');
    } catch (err) {
      // Malformed success result (deep hunt): the bundler answered
      // as if it accepted the op but named no hash — outcome is
      // unknown, so the reservation must not be marked failed.
      if (err instanceof BundlerError) {
        throw new BundlerError(
          `${err.message} The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.`,
          { cause: err, ambiguousSubmission: true, details: { method: 'eth_sendUserOperation' } },
        );
      }
      throw err;
    }
  }

  /** `null` until the UserOp is included. */
  async getUserOperationReceipt(userOpHash: Hex): Promise<UserOperationReceipt | null> {
    const hash = assertBytes32(userOpHash, 'userOpHash');
    const raw = await this.request<unknown>('eth_getUserOperationReceipt', [hash]);
    if (raw === null) return null;
    // Strict field validation (Phase 8.5.84, S2): the old code cast
    // every field unchecked, so a malformed/adversarial bundler
    // response with success:"false" (a truthy string), a different
    // userOpHash, negative costs, or status:"garbage" was reported
    // to callers as a genuine included receipt — misleading success
    // is the worst failure mode for a sponsorship SDK.
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BundlerError('Bundler returned a malformed UserOp receipt (not an object).', {
        details: { userOpHash: hash },
      });
    }
    const r = raw as Record<string, unknown>;
    const receiptHash = parseBundlerBytes32(r.userOpHash, 'receipt.userOpHash');
    if (receiptHash.toLowerCase() !== hash.toLowerCase()) {
      throw new BundlerError(
        `Bundler returned a receipt for ${receiptHash}, not the requested ${hash}; refusing to report another op's outcome.`,
        { details: { requested: hash, received: receiptHash } },
      );
    }
    if (typeof r.success !== 'boolean') {
      throw new BundlerError('Bundler returned a malformed UserOp receipt (success is not a boolean).', {
        details: { userOpHash: hash },
      });
    }
    if (!Array.isArray(r.logs)) {
      throw new BundlerError('Bundler returned a malformed UserOp receipt (logs is not an array).', {
        details: { userOpHash: hash },
      });
    }
    if (r.logs.length > 4096) {
      throw new BundlerError(
        `Bundler returned a UserOp receipt with ${r.logs.length} logs, above the 4096-log bound.`,
        { details: { userOpHash: hash } },
      );
    }
    const inner = r.receipt;
    if (inner === null || typeof inner !== 'object' || Array.isArray(inner)) {
      throw new BundlerError('Bundler returned a malformed UserOp receipt (missing inner receipt).', {
        details: { userOpHash: hash },
      });
    }
    const tx = inner as Record<string, unknown>;
    if (tx.status !== '0x0' && tx.status !== '0x1') {
      throw new BundlerError('Bundler returned a malformed UserOp receipt (status is not 0x0/0x1).', {
        details: { userOpHash: hash },
      });
    }
    if (r.success === true && tx.status === '0x0') {
      // A successful UserOp is included by a successful handleOps
      // transaction; success over a reverted bundle tx contradicts
      // itself (S2 hunt). success:false + 0x1 is the normal inner
      // revert and stays valid.
      throw new BundlerError(
        'Bundler returned a contradictory UserOp receipt (success:true but the including transaction reverted); refusing to report the op as landed.',
        { details: { userOpHash: hash } },
      );
    }
    // NOTE: actualGasUsed is deliberately NOT bounded by the bundle
    // transaction's gasUsed. The EntryPoint's UserOperationEvent
    // actualGasUsed includes the op's preVerificationGas — accounted
    // gas that is charged but never executed — so a genuine receipt
    // routinely reports actualGasUsed ABOVE the including
    // transaction's gasUsed (measured locally 2026-12-13 against a
    // real EntryPoint: 870,886 vs 758,594 with 100,000
    // preVerificationGas; sdk/test/bundler-execute-proof.test.ts).
    // An earlier check refused such receipts as contradictory
    // (bughunt 2026-12-12); against a real bundler that made
    // execute() poll a landed op until timeout. The meaningful
    // bound is actualGasCost against the op's worst case, enforced
    // by executeSponsoredCall where the op is known.
    const actualGasUsed = parseUint256Quantity(r.actualGasUsed, 'receipt.actualGasUsed');
    const txGasUsed = parseUint256Quantity(tx.gasUsed, 'receipt.gasUsed');
    return {
      userOpHash: receiptHash,
      entryPoint: parseBundlerAddress(r.entryPoint, 'receipt.entryPoint'),
      sender: parseBundlerAddress(r.sender, 'receipt.sender'),
      nonce: parseUint256Quantity(r.nonce, 'receipt.nonce'),
      actualGasCost: parseUint256Quantity(r.actualGasCost, 'receipt.actualGasCost'),
      actualGasUsed,
      success: r.success,
      logs: r.logs,
      receipt: {
        transactionHash: parseBundlerBytes32(tx.transactionHash, 'receipt.transactionHash'),
        blockNumber: parseUint256Quantity(tx.blockNumber, 'receipt.blockNumber'),
        status: tx.status === '0x1' ? 'success' : 'reverted',
        gasUsed: txGasUsed,
      },
    };
  }

  /**
   * Poll until the receipt appears or the timeout elapses.
   * Defaults match the SDK config defaults (`userOpReceiptTimeoutMs`
   * 120_000, `userOpReceiptPollMs` 2_000 in config.ts). Non-positive,
   * non-integer, or over-cap values are rejected up front: previously
   * an omitted timeout (possible from plain JS) produced a NaN
   * deadline and the poll loop could spin forever if no receipt ever
   * appeared, and an uncapped timeout made the deadline effectively
   * infinite so the outcome-UNKNOWN error never surfaced. The cap
   * mirrors `requestTimeoutMs` and `waitForSponsoredCalls`.
   */
  async waitForUserOperationReceipt(
    userOpHash: Hex,
    timeoutMs: number = 120_000,
    pollMs: number = 2_000,
    options?: ReceiptPollOptions,
  ): Promise<UserOperationReceipt> {
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMER_TIMEOUT_MS) {
      throw new ConfigurationError(
        `timeoutMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof timeoutMs === 'number' ? String(timeoutMs) : typeof timeoutMs}.`,
      );
    }
    if (!Number.isInteger(pollMs) || pollMs <= 0 || pollMs > MAX_TIMER_TIMEOUT_MS) {
      throw new ConfigurationError(
        `pollMs must be a positive integer (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof pollMs === 'number' ? String(pollMs) : typeof pollMs}.`,
      );
    }
    if (options !== undefined) {
      if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw new ConfigurationError('waitForUserOperationReceipt options must be an object { maxPollMs?, backoffMultiplier? }.');
      }
      assertNoUnknownKeys(options, 'waitForUserOperationReceipt options', [
        'maxPollMs',
        'backoffMultiplier',
      ]);
    }
    const maxPollMs = options?.maxPollMs === undefined ? pollMs : options.maxPollMs;
    if (!Number.isInteger(maxPollMs) || maxPollMs < pollMs) {
      throw new ConfigurationError(
        `maxPollMs must be an integer >= pollMs (${pollMs}), got: ${typeof options?.maxPollMs === 'number' ? String(options?.maxPollMs) : typeof options?.maxPollMs}.`,
      );
    }
    const backoffMultiplier = options?.backoffMultiplier === undefined ? 1.5 : options.backoffMultiplier;
    if (
      typeof backoffMultiplier !== 'number' ||
      !Number.isFinite(backoffMultiplier) ||
      backoffMultiplier <= 1
    ) {
      throw new ConfigurationError(
        `backoffMultiplier must be a finite number > 1, got: ${typeof options?.backoffMultiplier === 'number' ? String(options?.backoffMultiplier) : typeof options?.backoffMultiplier}.`,
      );
    }
    assertBytes32(userOpHash, 'userOpHash');
    const deadline = Date.now() + timeoutMs;
    let currentPollMs = pollMs;
    let lastPollError: unknown;
    for (;;) {
      // Transient poll failures (bundler restart, rate limit, one
      // malformed response) must not abort the wait (Phase 8.5.84,
      // S2): the op may already be included, and surfacing a raw
      // BundlerError invites a duplicate re-submission. Keep polling
      // until the deadline; only then report the outcome as UNKNOWN
      // via UserOpTimeoutError, carrying the last poll error.
      let receipt: UserOperationReceipt | null = null;
      try {
        receipt = await this.getUserOperationReceipt(userOpHash);
      } catch (err) {
        lastPollError = err;
      }
      if (receipt !== null) return receipt;
      if (Date.now() >= deadline) {
        // Phase 8.5 (8.5-LOW-1): a receipt timeout is NOT a bundler
        // error — the UserOp may still be included, so the outcome
        // is UNKNOWN. Throwing UserOpTimeoutError (code
        // USEROP_RECEIPT_TIMEOUT) lets callers distinguish "op
        // submitted, outcome unknown, check before re-submitting"
        // from "bundler down / op rejected". `execute()` does NOT
        // mark the reservation failed on this path, and
        // `decodeSponsorshipError` returns a GasPassError unchanged,
        // so this code reaches the caller intact.
        throw new UserOpTimeoutError(
          `No UserOp receipt for ${userOpHash} within ${timeoutMs} ms. The UserOp may still be in the bundler mempool or the bundler may be down — check the bundler and the explorer before re-submitting (a re-submit with the same nonce is a replay).`,
          {
            details: {
              userOpHash,
              timeoutMs,
              ...(lastPollError !== undefined
                ? {
                    lastPollError: sanitizeErrorText(
                      lastPollError instanceof Error
                        ? lastPollError.message
                        : typeof lastPollError === 'string'
                          ? lastPollError
                          : 'poll error',
                    ),
                  }
                : {}),
            },
          },
        );
      }
      await sleep(Math.min(currentPollMs, Math.max(0, deadline - Date.now())));
      // Exponential backoff toward maxPollMs (Gap 3). With the
      // default maxPollMs == pollMs this is a no-op and the fixed
      // historical cadence is preserved exactly.
      currentPollMs = Math.min(maxPollMs, Math.ceil(currentPollMs * backoffMultiplier));
    }
  }
}

/**
 * Turn a bundler JSON-RPC error into the most specific typed error:
 * first try to decode an embedded contract revert, then fall back to a
 * {@link BundlerError} carrying the bundler's message.
 */
export function decodeBundlerError(error: unknown, method: string): GasPassError {
  if (isJsonRpcErrorObject(error)) {
    const embedded = error.data !== undefined ? error.data : error.message;
    const decoded = decodeSponsorshipError(embedded);
    // A plain bundler message decodes to a BundlerError — re-wrap it with
    // the method and RPC code. A decoded contract revert is returned as-is.
    // Gap 3: an unmapped AAxx reason (e.g. AA95) decodes to a generic
    // UNKNOWN_ERROR GasPassError, which used to escape here WITHOUT the
    // taxonomy classification — re-wrap that case too so category /
    // retryable / aaCode always reach the caller. Genuinely typed
    // decodes (AA25 replay, AA31 deposit, contract reverts) keep their
    // specific class and code.
    if (
      decoded instanceof BundlerError ||
      decoded.code === GasPassErrorCode.UNKNOWN_ERROR
    ) {
      const classification = classifyBundlerError(error);
      return new BundlerError(`Bundler ${method} failed: ${sanitizeErrorText(error.message)}`, {
        details: {
          rpcCode: error.code,
          // Deep sanitize (A-Z S1): object-shaped data previously
          // passed through verbatim, nested credentials included.
          data: sanitizeErrorValue(error.data),
          category: classification.category,
          retryable: classification.retryable,
          aaCode: classification.aaCode,
        },
        cause: sanitizeErrorValue(error),
      });
    }
    return decoded;
  }
  return decodeSponsorshipError(error);
}
