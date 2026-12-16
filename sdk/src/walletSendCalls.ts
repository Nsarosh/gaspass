/**
 * walletSendCalls.ts — EIP-5792 `wallet_sendCalls` helper for GasPass
 * sponsorship (the app side of ERC-7677).
 *
 * The flow this module implements, end to end:
 *
 *   1. The sponsor hosts `createPaymasterRpcHandler` (paymasterRpc.ts)
 *      at a public URL — see `examples/paymaster-rpc-server.ts`.
 *   2. The app asks the user's ERC-4337 wallet to send one or more
 *      calls with the EIP-5792 `paymasterService` capability pointing
 *      at that URL ({@link sendSponsoredCalls}).
 *   3. The wallet builds a UserOperation, calls
 *      `pm_getPaymasterStubData` / `pm_getPaymasterData` on the URL,
 *      and submits through its own bundler. The user pays zero gas;
 *      the GasPass policy authorizes (or rejects) on-chain.
 *   4. The app polls `wallet_getCallsStatus`
 *      ({@link waitForSponsoredCalls}) instead of guessing from a
 *      transaction hash it does not have yet, or asks the wallet to
 *      show the batch itself (`wallet_showCallsStatus`,
 *      {@link showSponsoredCallsStatus}) after losing local tracking.
 *
 * Boundaries, stated plainly:
 * - This helper talks to an EIP-1193 provider (`window.ethereum`, a
 *   wagmi/viem connector's provider, a test double). It holds no key,
 *   signs nothing itself, and never constructs a UserOperation — the
 *   wallet does. If the wallet does not implement EIP-5792 /
 *   ERC-7677, sponsorship through this path is impossible and the
 *   helper says so ({@link assessPaymasterServiceSupport}) instead of
 *   silently falling back to an unsponsored send. There is NO
 *   unsponsored fallback in this module, by design: a "gasless" button
 *   that quietly charges the user is worse than an honest error.
 * - Sponsorship is authorized on-chain by the GasPass policy
 *   (allowlisted sender/target/selector, caps, budget), never by this
 *   helper or by possession of the paymaster URL. A wallet accepting
 *   the batch does not prove the policy will sponsor it; the batch
 *   can still fail validation, which surfaces as a `failure` status.
 * - Only EIP-5792 version `2.0.0` params are built. Version 1 wallets
 *   use a different envelope; guessing at it would risk sending a
 *   batch the wallet interprets differently than the app intended.
 */
import { isHex, toHex, type Address, type Hex } from 'viem';
import { PHAROS_ATLANTIC_CHAIN_ID } from './config.js';
import { GasPassError, GasPassErrorCode, ValidationError, sanitizeErrorText, sanitizeErrorValue } from './errors.js';
import { buildPaymasterServiceCapability } from './paymasterRpc.js';
import {
  MAX_TIMER_TIMEOUT_MS,
  assertBytes32,
  assertExecuteCall,
  assertNonZeroAddress,
  describeRejectedValue,
  describeUnknownKey,
} from './validation.js';

/** Minimal EIP-1193 provider shape this helper needs. */
export interface Eip1193Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
}

/** One call in a sponsored batch: target, calldata, optional value. */
export interface SponsoredCall {
  /** Target contract (must be allowlisted under the policy). */
  to: Address;
  /** Calldata, at least a 4-byte selector (paymaster rejects empty inner calls). */
  data: Hex;
  /** PHRS value in wei. Default `0n`. Value-only calls are not sponsorable. */
  value?: bigint;
  /** Per-call EIP-5792 capabilities, passed through untouched. */
  capabilities?: Record<string, unknown>;
}

/** Options for a GasPass-sponsored EIP-5792 batch. */
export interface SponsoredSendCallsOptions {
  /** The user's smart-account address the wallet must send from. Required — never inferred. */
  from: Address;
  /** Calls to batch. At least one; every call must be policy-allowlisted. */
  calls: SponsoredCall[];
  /** Hosted ERC-7677 paymaster service URL (see `examples/paymaster-rpc-server.ts`). */
  paymasterServiceUrl: string;
  /** Policy the service must sponsor. Sent as `context.policyId`; a pinned service refuses a mismatch. */
  policyId?: Hex;
  /** Extra ERC-7677 context merged into the capability (must not contradict `policyId`). */
  paymasterContext?: Record<string, unknown>;
  /** Extra top-level capabilities. Must not redefine `paymasterService`. */
  extraCapabilities?: Record<string, unknown>;
  /** Chain ID. Default: Pharos Atlantic Testnet (688689). */
  chainId?: number;
  /** Require atomic (all-or-nothing) batch execution. Default `true` — a partially-applied sponsored batch is rarely what an app wants. */
  atomicRequired?: boolean;
  /** Caller-chosen batch id (EIP-5792 `id`). Omit to let the wallet assign one. */
  id?: string;
  /** Optional client-side batch-size guard. No protocol default: the wallet and the policy enforce their own bounds. */
  maxCalls?: number;
}

/** The exact `wallet_sendCalls` params object (EIP-5792 v2.0.0). */
export interface WalletSendCallsParams {
  version: '2.0.0';
  id?: string;
  from: Address;
  chainId: Hex;
  atomicRequired: boolean;
  calls: Array<{
    to: Address;
    data: Hex;
    value: Hex;
    capabilities?: Record<string, unknown>;
  }>;
  capabilities: Record<string, unknown> & {
    paymasterService: { url: string; context: Record<string, unknown> };
  };
}

function assertProvider(provider: unknown): Eip1193Provider {
  if (
    provider === null ||
    typeof provider !== 'object' ||
    typeof (provider as Eip1193Provider).request !== 'function'
  ) {
    throw new ValidationError(
      'provider must be an EIP-1193 provider with a request({ method, params }) function (e.g. window.ethereum).',
    );
  }
  return provider as Eip1193Provider;
}

function assertChainId(chainId: number): number {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    // No raw echo: String() on a hostile object can throw or return
    // a credential; type/length is enough (bug-hunt round 2).
    throw new ValidationError(
      `chainId must be a positive integer, got: ${typeof chainId === 'number' ? String(chainId) : describeRejectedValue(chainId)}.`,
    );
  }
  return chainId;
}

/**
 * Parse a wallet-supplied hex quantity with a length bound BEFORE
 * BigInt() (bug-hunt round 2): an unbounded hex string (megabytes of
 * digits from a hostile/broken wallet) made BigInt chew quadratic
 * time. Leading zeros are stripped first so a zero-padded quantity
 * still parses; more than 64 significant hex digits exceeds uint256
 * and is rejected as null without ever constructing the bigint.
 */
function parseBoundedHexQuantity(value: string): bigint | null {
  const digits = value.slice(2).replace(/^0+/, '');
  if (digits.length > 64) return null;
  return digits === '' ? 0n : BigInt(`0x${digits}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reject unknown option keys. A typo (`atomicRequire`,
 * `paymasterContextt`, `timoutMs`) was silently ignored, so the app
 * sent/polled with defaults while believing its setting applied —
 * for `atomicRequired` that is the difference between all-or-nothing
 * and partial execution. Fail before any wallet prompt instead.
 */
function assertKnownKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new ValidationError(
        `${label} has unknown option ${describeUnknownKey(key)} (allowed: ${allowed.join(', ')}); refusing to silently ignore it — check for a typo.`,
      );
    }
  }
}

/**
 * Deep-clone a capabilities/context object as strict JSON. EIP-5792
 * capabilities cross to the wallet as JSON, so a bigint, function,
 * `undefined`, non-finite number or cycle would either throw opaquely
 * inside the provider or — worse — be silently dropped by
 * JSON.stringify, sending a different request than the app built and
 * showed the user. Cloning also breaks aliasing: mutating the caller's
 * object after building params must not mutate the params (the exact
 * request snapshot `sendSponsoredCalls` returns).
 */
function cloneJsonRecord(value: Record<string, unknown>, label: string): Record<string, unknown> {
  const seen = new Set<object>();
  // Depth/node/string bounds (bug-hunt round 2): unbounded recursion
  // on a deeply nested capability object overflowed the stack with a
  // raw RangeError, and an unbounded node count amplified memory.
  // Capabilities/context are small JSON; these bounds are generous.
  let nodes = 0;
  const clone = (v: unknown, path: string, depth = 0): unknown => {
    nodes += 1;
    if (nodes > 4096 || depth > 32) {
      throw new ValidationError(`${label} is too deeply nested or too large; EIP-5792 capabilities must be small plain JSON.`);
    }
    if (typeof v === 'string' && v.length > 65_536) {
      throw new ValidationError(`${path} is a string of length ${v.length}, above the 65536-character capability bound.`);
    }
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) {
        throw new ValidationError(`${path} must be a finite JSON number, got: ${typeof v === 'number' ? String(v) : typeof v}.`);
      }
      return v;
    }
    if (Array.isArray(v) || isRecord(v)) {
      if (seen.has(v)) {
        throw new ValidationError(`${path} is circular; EIP-5792 capabilities must be plain JSON.`);
      }
      // A Date/Map/Set/class instance is a record to typeof, but
      // JSON.stringify drops its contents (a Date becomes a string
      // via toJSON, a Map becomes {}) — the wallet would receive a
      // different capability than the app built. Only plain objects
      // (Object.prototype or null prototype) are JSON objects.
      if (!Array.isArray(v)) {
        const proto: unknown = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) {
          throw new ValidationError(
            `${path} must be a plain JSON object, got a class instance (Date/Map/Set/custom); JSON serialization would silently drop or transform its contents.`,
          );
        }
      }
      // Symbol keys, non-enumerable properties and getters are all
      // invisible to / unstable under JSON serialization: symbol and
      // non-enumerable entries would vanish silently, and a getter
      // can return a different value on the read that matters.
      if (Object.getOwnPropertySymbols(v).length > 0) {
        throw new ValidationError(`${path} has symbol-keyed properties; EIP-5792 capabilities must be plain JSON (symbol keys are dropped by JSON).`);
      }
      seen.add(v);
      try {
        if (Array.isArray(v)) {
          // Sparse holes serialize as null and extra named properties
          // on an array are dropped — both silently rewrite the value.
          if (Object.keys(v).length !== v.length) {
            throw new ValidationError(`${path} must be a dense JSON array (no holes, no extra named properties); holes would serialize as null.`);
          }
          return v.map((item, i) => clone(item, `${path}[${i}]`, depth + 1));
        }
        const entries: Array<[string, unknown]> = [];
        for (const key of Object.getOwnPropertyNames(v)) {
          const desc = Object.getOwnPropertyDescriptor(v, key);
          if (desc === undefined || !desc.enumerable) {
            throw new ValidationError(`${path}.${key} is non-enumerable; it would be dropped by JSON serialization.`);
          }
          if (!('value' in desc)) {
            throw new ValidationError(`${path}.${key} is a getter; EIP-5792 capabilities must be plain JSON data, not computed accessors.`);
          }
          entries.push([key, clone(desc.value, `${path}.${key}`, depth + 1)]);
        }
        return Object.fromEntries(entries);
      } finally {
        seen.delete(v);
      }
    }
    throw new ValidationError(
      `${path} must be a JSON value (string, finite number, boolean, null, array or object), got: ${typeof v}. Capabilities are sent to the wallet as JSON; a non-JSON value would be dropped or fail inside the provider.`,
    );
  };
  return clone(value, label) as Record<string, unknown>;
}

/**
 * EIP-5792 batch-id bound: identifiers (app- or wallet-generated)
 * MUST be a unique string of at most 4096 bytes — 8194 characters
 * including a leading `0x`. An over-long id is not a cosmetic issue:
 * a conforming wallet rejects the batch (or the status query) for a
 * reason the app cannot see from its own code, so the bound is
 * enforced here, before any wallet prompt.
 */
export const MAX_SPONSORED_CALLS_ID_LENGTH = 8194;

function assertBatchId(id: unknown, label = 'id'): string {
  if (typeof id !== 'string' || id.length === 0) {
    throw new ValidationError(`${label} must be the non-empty batch id returned by sendSponsoredCalls.`);
  }
  if (id.length > MAX_SPONSORED_CALLS_ID_LENGTH) {
    throw new ValidationError(
      `${label} is ${id.length} characters, above the EIP-5792 maximum of ${MAX_SPONSORED_CALLS_ID_LENGTH} (4096 bytes including a leading 0x); a conforming wallet would reject it.`,
    );
  }
  return id;
}

/**
 * Build (and fully validate) the `wallet_sendCalls` params for a
 * GasPass-sponsored batch, without contacting the wallet. Pure: the
 * same options always produce the same params, so an app can show the
 * exact request to the user or snapshot it in tests before sending.
 */
export function buildSponsoredSendCallsParams(
  options: SponsoredSendCallsOptions,
): WalletSendCallsParams {
  if (!isRecord(options)) {
    throw new ValidationError('sendSponsoredCalls options must be an object.');
  }
  assertKnownKeys(
    options,
    ['from', 'calls', 'paymasterServiceUrl', 'policyId', 'paymasterContext', 'extraCapabilities', 'chainId', 'atomicRequired', 'id', 'maxCalls'],
    'sendSponsoredCalls options',
  );
  const from = assertNonZeroAddress(options.from, 'from');
  // Only `undefined` defaults: `chainId: null` must not silently
  // re-point the batch at Atlantic (bug-hunt 2026-12-16).
  const chainId = assertChainId(options.chainId === undefined ? PHAROS_ATLANTIC_CHAIN_ID : options.chainId);

  if (!Array.isArray(options.calls) || options.calls.length === 0) {
    throw new ValidationError('calls must be a non-empty array of { to, data, value? }.');
  }
  // Hard caller-array bound (bug-hunt round 2): maxCalls is opt-in,
  // so without this an unbounded calls array was validated/cloned
  // entry by entry. 1024 is far above any wallet batch.
  if (options.calls.length > 1024) {
    throw new ValidationError(
      `calls has ${options.calls.length} entries, above the 1024-call batch bound. Split the batch.`,
    );
  }
  if (options.maxCalls !== undefined) {
    if (!Number.isSafeInteger(options.maxCalls) || options.maxCalls <= 0) {
      throw new ValidationError(`maxCalls must be a positive integer, got: ${typeof options.maxCalls === 'number' ? String(options.maxCalls) : typeof options.maxCalls}.`);
    }
    if (options.calls.length > options.maxCalls) {
      throw new ValidationError(
        `calls has ${options.calls.length} entries, above the caller-set maxCalls ${options.maxCalls}. Split the batch; do not raise the guard silently.`,
      );
    }
  }
  const calls = options.calls.map((call, index) => {
    if (!isRecord(call)) {
      throw new ValidationError(`calls[${index}] must be an object { to, data, value? }.`);
    }
    assertKnownKeys(call, ['to', 'data', 'value', 'capabilities'], `calls[${index}]`);
    // Reuses the execute() validation: non-zero target, >=4-byte
    // calldata, non-negative bigint value. A batch call the paymaster
    // would reject must fail here, before the wallet prompts the user.
    // capabilities is a legitimate per-call key here (guarded above
    // and below), so hand assertExecuteCall only the execute subset.
    const checked = assertExecuteCall({ to: call.to, data: call.data, value: call.value });
    if (call.capabilities !== undefined && !isRecord(call.capabilities)) {
      throw new ValidationError(`calls[${index}].capabilities must be an object when present.`);
    }
    if (isRecord(call.capabilities) && call.capabilities.paymasterService !== undefined) {
      // ERC-7677 paymasterService is a top-level capability. A per-call
      // copy would be ignored by a conforming wallet (or, worse, honoured
      // by a non-conforming one for just that call) while the app believes
      // sponsorship is pinned to paymasterServiceUrl for the whole batch.
      throw new ValidationError(
        `calls[${index}].capabilities must not redefine paymasterService; sponsorship is a top-level capability — use paymasterServiceUrl / paymasterContext.`,
      );
    }
    return {
      to: checked.to,
      data: checked.data,
      value: toHex(checked.value),
      ...(call.capabilities !== undefined
        ? { capabilities: cloneJsonRecord(call.capabilities, `calls[${index}].capabilities`) }
        : {}),
    };
  });

  if (options.paymasterContext !== undefined && !isRecord(options.paymasterContext)) {
    throw new ValidationError('paymasterContext must be an object when present.');
  }
  const context: Record<string, unknown> = cloneJsonRecord(options.paymasterContext ?? {}, 'paymasterContext');
  if (options.policyId !== undefined) {
    const policyId = assertBytes32(options.policyId, 'policyId');
    if (
      context.policyId !== undefined &&
      (typeof context.policyId !== 'string' ||
        context.policyId.toLowerCase() !== policyId.toLowerCase())
    ) {
      throw new ValidationError(
        'paymasterContext.policyId contradicts policyId; refusing to ask the service for two different policies.',
      );
    }
    context.policyId = policyId;
  } else if (context.policyId !== undefined) {
    assertBytes32(context.policyId, 'paymasterContext.policyId');
  }

  if (options.extraCapabilities !== undefined && !isRecord(options.extraCapabilities)) {
    throw new ValidationError('extraCapabilities must be an object when present.');
  }
  if (options.extraCapabilities?.paymasterService !== undefined) {
    throw new ValidationError(
      'extraCapabilities must not redefine paymasterService; use paymasterServiceUrl / paymasterContext so the sponsorship target stays explicit.',
    );
  }
  if (options.atomicRequired !== undefined && typeof options.atomicRequired !== 'boolean') {
    throw new ValidationError('atomicRequired must be a boolean when present.');
  }
  if (options.id !== undefined) assertBatchId(options.id);

  return {
    version: '2.0.0',
    ...(options.id !== undefined ? { id: options.id } : {}),
    from,
    chainId: toHex(chainId),
    atomicRequired: options.atomicRequired ?? true,
    calls,
    capabilities: {
      ...cloneJsonRecord(options.extraCapabilities ?? {}, 'extraCapabilities'),
      ...buildPaymasterServiceCapability(options.paymasterServiceUrl, context),
    },
  };
}

/** Wrap a provider rejection, preserving its numeric code (e.g. 4001 user-rejected, 5700 unsupported capability). */
function providerError(method: string, err: unknown): GasPassError {
  // Hostile provider errors (bug-hunt round 2): code/message may be
  // throwing getters, message may carry credentials, and the raw
  // cause carried nested credentials (err.data.apiKey) into logs
  // even though the top-level message was sanitized. Read safely,
  // sanitize the message, and attach only a sanitized cause copy.
  const safeGet = (key: string): unknown => {
    try {
      return isRecord(err) ? err[key] : undefined;
    } catch {
      return undefined;
    }
  };
  const rawCode = safeGet('code');
  const code =
    typeof rawCode === 'number' && Number.isInteger(rawCode) ? rawCode : undefined;
  let rawMessage: string;
  try {
    rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : 'provider error';
  } catch {
    rawMessage = 'provider error (unreadable message)';
  }
  const message = sanitizeErrorText(rawMessage);
  return new GasPassError(
    GasPassErrorCode.WALLET_PROVIDER_ERROR,
    `${method} failed${code !== undefined ? ` (provider code ${code})` : ''}: ${message}`,
    { details: { method, providerCode: code }, cause: sanitizeErrorValue(err) },
  );
}

/**
 * Send a GasPass-sponsored batch through the user's wallet
 * (`wallet_sendCalls` + ERC-7677 `paymasterService` capability).
 * Returns the wallet-assigned batch `id` for status polling and the
 * exact `params` sent. Provider rejections (user declined,
 * unsupported capability, wrong chain) throw a typed
 * {@link GasPassError} with the provider code in `details` — the
 * batch is never retried unsponsored.
 */
export async function sendSponsoredCalls(
  provider: Eip1193Provider,
  options: SponsoredSendCallsOptions,
): Promise<{ id: string; params: WalletSendCallsParams }> {
  const checkedProvider = assertProvider(provider);
  const params = buildSponsoredSendCallsParams(options);
  let result: unknown;
  try {
    // Hand the provider a deep copy: params are plain JSON by
    // construction, and a provider (or wallet shim) that mutates the
    // object it was given must not rewrite the snapshot returned to
    // the caller as "the exact params sent".
    const wireParams = JSON.parse(JSON.stringify(params)) as WalletSendCallsParams;
    result = await checkedProvider.request({ method: 'wallet_sendCalls', params: [wireParams] });
  } catch (err) {
    throw providerError('wallet_sendCalls', err);
  }
  // EIP-5792 v2 returns { id }; some wallets still return the bare id
  // string. Both name the same batch; anything else is not a success
  // we can poll, so it is an error, never a guessed id.
  const id =
    typeof result === 'string'
      ? result
      : isRecord(result) && typeof result.id === 'string'
        ? result.id
        : undefined;
  if (id === undefined || id.length === 0) {
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      'wallet_sendCalls returned no batch id; the outcome is unknown — check the wallet before re-sending, the batch may already be submitted.',
      { details: { method: 'wallet_sendCalls', result: sanitizeErrorValue(result) } },
    );
  }
  if (id.length > MAX_SPONSORED_CALLS_ID_LENGTH) {
    // The batch may already be submitted under this id, but no
    // conforming status query can name it. Surface it (in details)
    // instead of returning an id every later call would reject.
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_sendCalls returned a batch id of ${id.length} characters, above the EIP-5792 maximum of ${MAX_SPONSORED_CALLS_ID_LENGTH}; the batch may already be submitted — check the wallet, do not re-send.`,
      { details: { method: 'wallet_sendCalls', returnedId: id } },
    );
  }
  if (params.id !== undefined && id !== params.id) {
    // The caller pinned the batch id (e.g. persisted it before sending
    // for crash recovery). A wallet answering with a different id
    // breaks that recovery record: polling the persisted id would
    // track nothing, and silently adopting the new id hides the
    // mismatch. The batch may be live under the returned id.
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_sendCalls returned a different batch id than the caller-supplied id "${params.id}" (returned id in details); the batch may already be submitted under the returned id — record it and poll that id, do not re-send.`,
      { details: { method: 'wallet_sendCalls', requestedId: params.id, returnedId: id } },
    );
  }
  return { id, params };
}

/**
 * Classified `wallet_getCallsStatus` state. `unknown` is honest,
 * never coerced to success. `partial` (EIP-5792 6xx) means the batch
 * reverted partially and some call effects may already be on-chain —
 * it is terminal, but it is NOT a plain failure: re-sending the whole
 * batch could duplicate the calls that succeeded.
 */
export type SponsoredCallsState = 'pending' | 'success' | 'failure' | 'partial' | 'unknown';

/** Parsed `wallet_getCallsStatus` result with classified state. */
export interface SponsoredCallsStatus {
  /** Batch id as reported by the wallet (echoed request id when omitted). */
  id: string;
  /** Raw EIP-5792 status code (1xx pending, 2xx success, 4xx/5xx failure, 6xx partial). */
  statusCode: number;
  /** Classified state derived from `statusCode`. */
  state: SponsoredCallsState;
  /** Whether the wallet executed the batch atomically, when reported. */
  atomic?: boolean;
  /** Chain the batch executed on (decimal), when reported and parseable. */
  chainId?: number;
  /** Transaction hashes from receipts, in receipt order (malformed entries skipped, never invented). */
  transactionHashes: Hex[];
  /** The wallet's raw response, untouched, for app-specific fields. */
  raw: Record<string, unknown>;
}

function classifyStatusCode(statusCode: number): SponsoredCallsState {
  // EIP-5792 status codes are categories, not single values: 1xx
  // pending, 2xx confirmed, 4xx offchain failure, 5xx chain failure
  // (reverted completely), 6xx partial chain failure (reverted
  // partially — some effects may be on-chain). Classifying only the
  // exact 100/200 left sibling codes (e.g. 101/201) as `unknown`,
  // and folding 600 into `failure` invited apps to re-send a batch
  // whose successful calls would then execute twice.
  if (statusCode >= 100 && statusCode < 200) return 'pending';
  if (statusCode >= 200 && statusCode < 300) return 'success';
  if (statusCode >= 400 && statusCode < 600) return 'failure';
  if (statusCode >= 600 && statusCode < 700) return 'partial';
  return 'unknown';
}

/**
 * Read one batch status (`wallet_getCallsStatus`). Malformed wallet
 * responses throw rather than classify: an app must never render
 * "success" from a shape it did not understand.
 */
export interface GetSponsoredCallsStatusOptions {
  /**
   * Chain the batch was sent on. When set, a status reporting a
   * different chainId throws instead of classifying: a "success" on
   * another chain must never render as this batch landing on the
   * chain the app sponsored. A status omitting chainId is still
   * tolerated (wallet shorthand) — only a contradicting one throws.
   */
  expectedChainId?: number | undefined;
}

/** Read a sponsored batch status via `wallet_getCallsStatus` and classify it as pending, success, failure, partial or unknown, throwing on malformed or mismatched wallet responses instead of guessing. */
export async function getSponsoredCallsStatus(
  provider: Eip1193Provider,
  id: string,
  options: GetSponsoredCallsStatusOptions = {},
): Promise<SponsoredCallsStatus> {
  const checkedProvider = assertProvider(provider);
  assertBatchId(id);
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new ValidationError('getSponsoredCallsStatus options must be an object when present.');
  }
  assertKnownKeys(options as Record<string, unknown>, ['expectedChainId'], 'getSponsoredCallsStatus options');
  const expectedChainId =
    options.expectedChainId === undefined ? undefined : assertChainId(options.expectedChainId);
  let result: unknown;
  try {
    result = await checkedProvider.request({ method: 'wallet_getCallsStatus', params: [id] });
  } catch (err) {
    throw providerError('wallet_getCallsStatus', err);
  }
  if (!isRecord(result) || typeof result.status !== 'number' || !Number.isInteger(result.status)) {
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      'wallet_getCallsStatus returned a malformed status (expected an object with an integer status code); treating the batch outcome as unknown, not successful.',
      { details: { method: 'wallet_getCallsStatus', id, result: sanitizeErrorValue(result) } },
    );
  }
  if (result.id !== undefined && result.id !== id) {
    // A status naming a different batch must never be classified for
    // this one: a stray "success" for another batch would tell the
    // app its sponsored calls landed when they may not have.
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_getCallsStatus answered for a different batch than the requested "${id}" (returned id in details); treating this batch's outcome as unknown, not as the other batch's status.`,
      { details: { method: 'wallet_getCallsStatus', id, returnedId: sanitizeErrorValue(result.id) } },
    );
  }
  // Present-but-malformed identity fields must not silently vanish:
  // a version this module never built, a non-boolean atomic, or an
  // unparseable chainId means the response shape is not understood,
  // and classifying it anyway risks rendering another envelope's
  // outcome as this batch's. Omitted fields stay tolerated (wallet
  // shorthand), malformed ones throw.
  if (result.version !== undefined && result.version !== '2.0.0') {
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      'wallet_getCallsStatus answered with a version other than "2.0.0" (returned version in details); treating the batch outcome as unknown, not as a v2 status.',
      { details: { method: 'wallet_getCallsStatus', id, version: sanitizeErrorValue(result.version) } },
    );
  }
  if (result.atomic !== undefined && typeof result.atomic !== 'boolean') {
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      'wallet_getCallsStatus atomic must be a boolean when present; treating the batch outcome as unknown.',
      { details: { method: 'wallet_getCallsStatus', id, atomic: sanitizeErrorValue(result.atomic) } },
    );
  }
  let chainId: number | undefined;
  if (result.chainId !== undefined) {
    if (typeof result.chainId !== 'string' || !/^0x[0-9a-fA-F]+$/.test(result.chainId)) {
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        'wallet_getCallsStatus chainId must be a hex quantity when present; treating the batch outcome as unknown.',
        { details: { method: 'wallet_getCallsStatus', id, chainId: sanitizeErrorValue(result.chainId) } },
      );
    }
    const quantity = parseBoundedHexQuantity(result.chainId);
    const parsed = quantity === null ? NaN : Number(quantity);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        'wallet_getCallsStatus chainId is not a positive safe-integer chain; treating the batch outcome as unknown.',
        { details: { method: 'wallet_getCallsStatus', id, chainId: sanitizeErrorValue(result.chainId) } },
      );
    }
    chainId = parsed;
  }
  if (expectedChainId !== undefined && chainId !== undefined && chainId !== expectedChainId) {
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_getCallsStatus answered for chain ${chainId} instead of the expected chain ${expectedChainId}; treating the batch outcome as unknown, not as success on the sponsored chain.`,
      { details: { method: 'wallet_getCallsStatus', id, chainId, expectedChainId } },
    );
  }
  const state = classifyStatusCode(result.status);
  if (state === 'partial' && result.atomic === true) {
    // Atomic execution is all-or-nothing: a partially-reverted batch
    // (6xx) cannot also be atomic. One of the two fields is lying,
    // and which one decides whether re-sending duplicates landed
    // calls — so neither verdict may be acted on.
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_getCallsStatus claimed atomic execution with a partial-revert status (${result.status}); the verdict contradicts itself — reconcile the receipts on-chain before any re-send.`,
      { details: { method: 'wallet_getCallsStatus', id, statusCode: result.status, atomic: true } },
    );
  }
  const transactionHashes: Hex[] = [];
  const seenHashes = new Set<string>();
  if (result.receipts !== undefined) {
    if (!Array.isArray(result.receipts)) {
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        'wallet_getCallsStatus receipts must be an array when present.',
        { details: { method: 'wallet_getCallsStatus', id } },
      );
    }
    if (result.receipts.length > 1024) {
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        `wallet_getCallsStatus returned ${result.receipts.length} receipts, above the 1024-receipt bound; treating the batch outcome as unknown.`,
        { details: { method: 'wallet_getCallsStatus', id } },
      );
    }
    for (const receipt of result.receipts) {
      if (
        isRecord(receipt) &&
        typeof receipt.transactionHash === 'string' &&
        isHex(receipt.transactionHash) &&
        receipt.transactionHash.length === 66
      ) {
        // One hash per transaction: a wallet repeating a receipt must
        // not make the app count one execution as several. Hashes are
        // case-insensitive hex, so a checksummed re-spelling of the
        // same hash is the same transaction.
        const key = receipt.transactionHash.toLowerCase();
        if (!seenHashes.has(key)) {
          seenHashes.add(key);
          transactionHashes.push(receipt.transactionHash);
        }
      }
      // Receipt-level status must not contradict the batch verdict:
      // "success" (2xx) over a reverted receipt (status 0x0), or a
      // plain "failure" (4xx/5xx) over a successful receipt (0x1),
      // is exactly the misclassification that makes an app re-send a
      // batch whose calls already landed (that case is 6xx partial).
      if (isRecord(receipt) && receipt.status !== undefined) {
        const receiptQuantity =
          typeof receipt.status === 'string' && /^0x[0-9a-fA-F]+$/.test(receipt.status)
            ? parseBoundedHexQuantity(receipt.status)
            : null;
        if (receiptQuantity === null || receiptQuantity > 1n) {
          throw new GasPassError(
            GasPassErrorCode.WALLET_PROVIDER_ERROR,
            'wallet_getCallsStatus receipt status must be 0x0 or 0x1 when present; treating the batch outcome as unknown.',
            { details: { method: 'wallet_getCallsStatus', id, receiptStatus: sanitizeErrorValue(receipt.status) } },
          );
        }
        const receiptOk = receiptQuantity === 1n;
        if ((state === 'success' && !receiptOk) || (state === 'failure' && receiptOk)) {
          throw new GasPassError(
            GasPassErrorCode.WALLET_PROVIDER_ERROR,
            `wallet_getCallsStatus verdict "${state}" (status ${result.status}) contradicts a receipt status; treating the batch outcome as unknown — reconcile the receipts on-chain before any re-send, some calls may already have landed.`,
            { details: { method: 'wallet_getCallsStatus', id, statusCode: result.status, receiptStatus: receipt.status } },
          );
        }
      }
    }
    if (state === 'success' && result.receipts.length > 0 && transactionHashes.length === 0) {
      // Success claimed with receipts present but none carrying a
      // usable hash: the app cannot reconcile what landed, so this
      // is not a success it may act on.
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        'wallet_getCallsStatus claimed success but none of its receipts carries a valid transaction hash; treating the batch outcome as unknown — check the wallet before re-sending.',
        { details: { method: 'wallet_getCallsStatus', id, statusCode: result.status } },
      );
    }
  }
  return {
    id: typeof result.id === 'string' && result.id.length > 0 ? result.id : id,
    statusCode: result.status,
    state,
    ...(typeof result.atomic === 'boolean' ? { atomic: result.atomic } : {}),
    ...(chainId !== undefined ? { chainId } : {}),
    transactionHashes,
    raw: result,
  };
}

/**
 * Ask the wallet to show a batch's status in its own UI
 * (`wallet_showCallsStatus`, EIP-5792). This is the recovery path
 * when the app lost its own tracking (reload, crashed tab): the
 * wallet still knows the batch. It returns nothing for a known id
 * and rejects for an unknown one — that rejection is surfaced as a
 * typed {@link GasPassError} with the provider code, never swallowed,
 * because "wallet does not know this batch" is exactly what the user
 * needs to hear before anyone considers re-sending. Showing status
 * is read-only: it cannot submit, retry, or alter the batch.
 */
export async function showSponsoredCallsStatus(
  provider: Eip1193Provider,
  id: string,
): Promise<void> {
  const checkedProvider = assertProvider(provider);
  assertBatchId(id);
  try {
    await checkedProvider.request({ method: 'wallet_showCallsStatus', params: [id] });
  } catch (err) {
    throw providerError('wallet_showCallsStatus', err);
  }
}

/** Polling budget and hooks for `waitForSponsoredCalls`. */
export interface WaitForSponsoredCallsOptions {
  /** Overall wait budget in ms. Default 120_000. */
  timeoutMs?: number;
  /** Poll interval in ms. Default 2_000. */
  pollMs?: number;
  /** Sleep override (tests). Default: real timer. */
  sleep?: (ms: number) => Promise<void>;
  /** Clock override in ms (tests). Default: `Date.now`. */
  nowMs?: () => number;
  /** Called with every observed status, including the terminal one. */
  onStatus?: (status: SponsoredCallsStatus) => void;
  /** Chain the batch was sent on; a status reporting another chain throws (see getSponsoredCallsStatus). */
  expectedChainId?: number | undefined;
}

/**
 * Poll `wallet_getCallsStatus` until the batch reaches a terminal
 * state. Resolves with the terminal status (success, failure OR
 * partial — check `state`; `partial` means some call effects may
 * already be on-chain, so reconcile receipts before any re-send);
 * throws a typed timeout error when the budget runs out while still
 * pending/unknown. The deadline also bounds each in-flight status
 * request: a wallet/provider that never answers cannot hang the
 * caller past `timeoutMs`. A timeout means "not confirmed yet",
 * never "failed": re-poll with the same id instead of re-sending.
 */
export async function waitForSponsoredCalls(
  provider: Eip1193Provider,
  id: string,
  options: WaitForSponsoredCallsOptions = {},
): Promise<SponsoredCallsStatus> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new ValidationError('waitForSponsoredCalls options must be an object when present.');
  }
  assertKnownKeys(
    options as Record<string, unknown>,
    ['timeoutMs', 'pollMs', 'sleep', 'nowMs', 'onStatus', 'expectedChainId'],
    'waitForSponsoredCalls options',
  );
  const timeoutMs = options.timeoutMs ?? 120_000;
  const pollMs = options.pollMs ?? 2_000;
  // Upper bound (daily1214 S1): both values reach setTimeout races
  // below, and a delay above 2^31-1 ms overflows the platform timer
  // to 1 ms in Node — the wait would report a spurious timeout
  // immediately instead of honouring the caller's budget.
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMER_TIMEOUT_MS) {
    throw new ValidationError(
      `timeoutMs must be a positive integer no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof timeoutMs === 'number' ? String(timeoutMs) : typeof timeoutMs}.`,
    );
  }
  if (!Number.isSafeInteger(pollMs) || pollMs <= 0 || pollMs > MAX_TIMER_TIMEOUT_MS) {
    throw new ValidationError(
      `pollMs must be a positive integer no greater than ${MAX_TIMER_TIMEOUT_MS}, got: ${typeof pollMs === 'number' ? String(pollMs) : typeof pollMs}.`,
    );
  }
  if (options.sleep !== undefined && typeof options.sleep !== 'function') {
    throw new ValidationError('sleep must be a function when present.');
  }
  if (options.nowMs !== undefined && typeof options.nowMs !== 'function') {
    throw new ValidationError('nowMs must be a function when present.');
  }
  if (options.onStatus !== undefined && typeof options.onStatus !== 'function') {
    throw new ValidationError('onStatus must be a function when present.');
  }
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const nowMs = options.nowMs ?? (() => Date.now());
  const readClock = (): number => {
    const t = nowMs();
    if (typeof t !== 'number' || !Number.isFinite(t)) {
      throw new ValidationError(`nowMs must return a finite millisecond timestamp, got: ${typeof t === 'number' ? String(t) : typeof t}.`);
    }
    return t;
  };
  const deadline = readClock() + timeoutMs;
  let lastStatus: SponsoredCallsStatus | undefined;
  const timeoutError = (): GasPassError =>
    new GasPassError(
      GasPassErrorCode.WALLET_CALLS_TIMEOUT,
      lastStatus === undefined
        ? `Batch ${id} status was still unconfirmed after ${timeoutMs} ms (the wallet did not answer wallet_getCallsStatus in time). This is not a failure verdict — keep polling the same id; do not re-send the batch.`
        : `Batch ${id} was still ${lastStatus.state} (status ${lastStatus.statusCode}) after ${timeoutMs} ms. This is not a failure verdict — keep polling the same id; do not re-send the batch.`,
      {
        details: {
          id,
          ...(lastStatus === undefined
            ? { state: 'unknown' }
            : { statusCode: lastStatus.statusCode, state: lastStatus.state }),
          timeoutMs,
        },
      },
    );
  for (;;) {
    // Race each status request against the remaining budget. Without
    // this, a hung provider request (wallet UI wedged, extension
    // asleep) blocked the caller forever and `timeoutMs` was only
    // honoured between polls. The abandoned request is a read-only
    // status query, so dropping it has no on-chain effect. The race
    // timer is real time even when `sleep`/`nowMs` are injected: it
    // bounds wall-clock waiting, which is what a caller feels.
    const remainingBeforePoll = Math.max(0, deadline - readClock());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let status: SponsoredCallsStatus;
    try {
      status = await Promise.race([
        getSponsoredCallsStatus(provider, id, { expectedChainId: options.expectedChainId }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(timeoutError()), remainingBeforePoll);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    lastStatus = status;
    options.onStatus?.(status);
    if (status.state === 'success' || status.state === 'failure' || status.state === 'partial') {
      return status;
    }
    const remaining = deadline - readClock();
    if (remaining <= 0) throw timeoutError();
    // Bound the sleep the same way as the status request: an injected
    // sleep that never resolves must not hang the caller past the
    // budget (the default timer sleep is already bounded by the min).
    let sleepTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        sleep(Math.min(pollMs, remaining)),
        new Promise<never>((_resolve, reject) => {
          sleepTimer = setTimeout(() => reject(timeoutError()), remaining);
        }),
      ]);
    } finally {
      if (sleepTimer !== undefined) clearTimeout(sleepTimer);
    }
  }
}

/** Whether a wallet reports ERC-7677 paymaster support for a chain. */
export type PaymasterServiceSupport = 'supported' | 'unsupported' | 'unknown';

/** Fail-closed verdict on wallet ERC-7677 paymaster support. */
export interface PaymasterServiceAssessment {
  support: PaymasterServiceSupport;
  /** Atomic-batch capability as reported (`supported` / `ready` / `unsupported`), when present. */
  atomicStatus?: string;
  /** Human-readable basis for the verdict — shown to users instead of a bare boolean. */
  reason: string;
}

/**
 * Assess a `wallet_getCapabilities` response for GasPass sponsorship
 * on one chain. Pure and fail-closed: only an explicit
 * `paymasterService: { supported: true }` for the exact chain counts
 * as supported. A chain entry without the capability is
 * `unsupported`; a missing/malformed response is `unknown` (the
 * wallet may simply not report capabilities) — neither may be
 * rendered as "gasless available".
 */
export function assessPaymasterServiceSupport(
  capabilities: unknown,
  chainId: number = PHAROS_ATLANTIC_CHAIN_ID,
): PaymasterServiceAssessment {
  assertChainId(chainId);
  if (!isRecord(capabilities)) {
    return {
      support: 'unknown',
      reason: 'Wallet returned no capabilities object; ERC-7677 paymaster support cannot be confirmed.',
    };
  }
  // Chain keys are hex strings, and wallets disagree on casing and
  // zero-padding (`0xa8231` vs `0x0A8231` for Atlantic). Exact-key
  // lookup reported a supporting wallet as `unknown` purely for its
  // casing, which reads to users as "gasless unavailable". Match the
  // numeric chain id instead; a key that does not parse as that exact
  // chain never counts (fail-closed is unchanged).
  const chainEntries = Object.entries(capabilities)
    .filter(([key]) => {
      if (!/^0x[0-9a-fA-F]+$/.test(key)) return false;
      // Length-bound before BigInt (bug-hunt round 2): a hostile
      // capabilities object could carry megabyte hex keys.
      return parseBoundedHexQuantity(key) === BigInt(chainId);
    })
    .map(([, value]) => value);
  if (chainEntries.length > 1) {
    // e.g. both `0xa8231` and `0x0A8231` present. If they disagree on
    // paymaster support, picking the first is arbitrary — and picking
    // the supporting one renders "gasless available" on a coin flip.
    const verdicts = new Set(
      chainEntries.map(
        (entry) =>
          isRecord(entry) &&
          isRecord(entry.paymasterService) &&
          entry.paymasterService.supported === true,
      ),
    );
    // Agreeing on paymaster support but disagreeing on atomic status
    // is still ambiguous: the atomic warning (unsupported/ready) is
    // part of the verdict, and picking the first entry's atomic value
    // could hide "atomic unsupported" behind a duplicate spelling.
    const atomicVerdicts = new Set(
      chainEntries.map((entry) =>
        isRecord(entry) && isRecord(entry.atomic) && typeof entry.atomic.status === 'string'
          ? entry.atomic.status
          : '',
      ),
    );
    if (verdicts.size > 1 || atomicVerdicts.size > 1) {
      return {
        support: 'unknown',
        reason: `Wallet reported conflicting capabilities for chain ${chainId} under multiple key spellings; sponsorship support is ambiguous and cannot be confirmed.`,
      };
    }
  }
  const chainEntry = chainEntries[0];
  if (!isRecord(chainEntry)) {
    return {
      support: 'unknown',
      reason: `Wallet reported no capabilities for chain ${chainId} (${toHex(chainId)}); sponsorship support is unconfirmed, not absent.`,
    };
  }
  if (
    chainEntry.atomic !== undefined &&
    (!isRecord(chainEntry.atomic) || typeof chainEntry.atomic.status !== 'string')
  ) {
    // Present-but-malformed atomic was silently dropped, so the
    // verdict carried no atomic warning at all — the app rendered
    // plain "gasless available" over a shape nobody understood.
    return {
      support: 'unknown',
      reason: `Wallet reported a malformed atomic capability for chain ${chainId} (expected { status: string }); whether the default atomicRequired: true batch is accepted cannot be confirmed.`,
    };
  }
  const atomic = isRecord(chainEntry.atomic) ? chainEntry.atomic : undefined;
  const atomicStatus =
    atomic !== undefined && typeof atomic.status === 'string'
      ? sanitizeErrorText(atomic.status).slice(0, 64)
      : undefined;
  const paymasterService = chainEntry.paymasterService;
  if (isRecord(paymasterService) && paymasterService.supported === true) {
    // Sponsorship support alone does not make the default send path
    // viable: sendSponsoredCalls defaults atomicRequired to true, and
    // a wallet reporting atomic `unsupported` must reject such a
    // batch. Say so in the verdict instead of letting the app render
    // "gasless available" and fail at the wallet prompt.
    const atomicWarning =
      atomicStatus === 'unsupported'
        ? ' However, the wallet reports atomic batching as unsupported, so the default atomicRequired: true batch would be rejected — send a single call or pass atomicRequired: false explicitly (accepting partial-execution risk).'
        : atomicStatus === 'ready'
          ? ' Note: atomic batching is only "ready" — the account may need an upgrade before the default atomicRequired: true batch can execute, so expect an upgrade prompt or send a single call.'
          : atomicStatus !== undefined && atomicStatus !== 'supported'
            ? ` Note: the wallet reports an unrecognized atomic status "${sanitizeErrorText(atomicStatus).slice(0, 32)}" (expected supported/ready/unsupported), so whether the default atomicRequired: true batch is accepted is unconfirmed.`
            : '';
    return {
      support: 'supported',
      ...(atomicStatus !== undefined ? { atomicStatus } : {}),
      reason: `Wallet reports paymasterService support on chain ${chainId}; it can request GasPass sponsorship via ERC-7677.${atomicWarning}`,
    };
  }
  return {
    support: 'unsupported',
    ...(atomicStatus !== undefined ? { atomicStatus } : {}),
    reason: `Wallet capabilities for chain ${chainId} do not include paymasterService support; this wallet cannot request GasPass sponsorship through EIP-5792. Use the SDK UserOp path instead — do not send unsponsored and call it gasless.`,
  };
}

/**
 * Ask the wallet for its capabilities (`wallet_getCapabilities`) and
 * assess GasPass sponsorship support for the chain in one call.
 * Wallets without EIP-5792 reject the method; that rejection is
 * reported as `unknown` with the provider code, not thrown — "cannot
 * confirm" is the honest verdict and the app decides the fallback UX.
 */
export async function checkPaymasterServiceSupport(
  provider: Eip1193Provider,
  from: Address,
  chainId: number = PHAROS_ATLANTIC_CHAIN_ID,
): Promise<PaymasterServiceAssessment> {
  const checkedProvider = assertProvider(provider);
  const account = assertNonZeroAddress(from, 'from');
  assertChainId(chainId);
  let capabilities: unknown;
  try {
    capabilities = await checkedProvider.request({
      method: 'wallet_getCapabilities',
      params: [account, [toHex(chainId)]],
    });
  } catch (err) {
    // Sanitized like providerError (bug-hunt round 2): this reason
    // string is rendered to users/logs and previously echoed the raw
    // provider message — credentials included.
    let code: number | undefined;
    let rawMessage = 'provider error';
    try {
      const rawCode = isRecord(err) ? err.code : undefined;
      code = typeof rawCode === 'number' && Number.isInteger(rawCode) ? rawCode : undefined;
    } catch { code = undefined; }
    try {
      rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : 'provider error';
    } catch { rawMessage = 'provider error (unreadable message)'; }
    return {
      support: 'unknown',
      reason: `wallet_getCapabilities failed${code !== undefined ? ` (provider code ${code})` : ''}: ${sanitizeErrorText(rawMessage)}. Sponsorship support is unconfirmed.`,
    };
  }
  return assessPaymasterServiceSupport(capabilities, chainId);
}
