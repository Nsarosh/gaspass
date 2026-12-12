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
import { isHex, size, toHex, type Address, type Hex } from 'viem';
import { PHAROS_ATLANTIC_CHAIN_ID } from './config.js';
import { GasPassError, GasPassErrorCode, ValidationError } from './errors.js';
import { buildPaymasterServiceCapability } from './paymasterRpc.js';
import { assertBytes32, assertExecuteCall, assertNonZeroAddress } from './validation.js';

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
    throw new ValidationError(`chainId must be a positive integer, got: ${String(chainId)}.`);
  }
  return chainId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
  const clone = (v: unknown, path: string): unknown => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) {
        throw new ValidationError(`${path} must be a finite JSON number, got: ${String(v)}.`);
      }
      return v;
    }
    if (Array.isArray(v) || isRecord(v)) {
      if (seen.has(v)) {
        throw new ValidationError(`${path} is circular; EIP-5792 capabilities must be plain JSON.`);
      }
      seen.add(v);
      try {
        return Array.isArray(v)
          ? v.map((item, i) => clone(item, `${path}[${i}]`))
          : Object.fromEntries(
              Object.entries(v).map(([k, item]) => [k, clone(item, `${path}.${k}`)]),
            );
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
  const from = assertNonZeroAddress(options.from, 'from');
  const chainId = assertChainId(options.chainId ?? PHAROS_ATLANTIC_CHAIN_ID);

  if (!Array.isArray(options.calls) || options.calls.length === 0) {
    throw new ValidationError('calls must be a non-empty array of { to, data, value? }.');
  }
  if (options.maxCalls !== undefined) {
    if (!Number.isSafeInteger(options.maxCalls) || options.maxCalls <= 0) {
      throw new ValidationError(`maxCalls must be a positive integer, got: ${String(options.maxCalls)}.`);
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
    // Reuses the execute() validation: non-zero target, >=4-byte
    // calldata, non-negative bigint value. A batch call the paymaster
    // would reject must fail here, before the wallet prompts the user.
    const checked = assertExecuteCall(call);
    if (call.capabilities !== undefined && !isRecord(call.capabilities)) {
      throw new ValidationError(`calls[${index}].capabilities must be an object when present.`);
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
  const code =
    isRecord(err) && typeof err.code === 'number' ? err.code : undefined;
  const message = err instanceof Error ? err.message : String(err);
  return new GasPassError(
    GasPassErrorCode.WALLET_PROVIDER_ERROR,
    `${method} failed${code !== undefined ? ` (provider code ${code})` : ''}: ${message}`,
    { details: { method, providerCode: code }, cause: err },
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
    result = await checkedProvider.request({ method: 'wallet_sendCalls', params: [params] });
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
      { details: { method: 'wallet_sendCalls', result } },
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
      `wallet_sendCalls returned batch id "${id}" instead of the caller-supplied id "${params.id}"; the batch may already be submitted under the returned id — record it and poll that id, do not re-send.`,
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
export async function getSponsoredCallsStatus(
  provider: Eip1193Provider,
  id: string,
): Promise<SponsoredCallsStatus> {
  const checkedProvider = assertProvider(provider);
  assertBatchId(id);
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
      { details: { method: 'wallet_getCallsStatus', id, result } },
    );
  }
  if (result.id !== undefined && result.id !== id) {
    // A status naming a different batch must never be classified for
    // this one: a stray "success" for another batch would tell the
    // app its sponsored calls landed when they may not have.
    throw new GasPassError(
      GasPassErrorCode.WALLET_PROVIDER_ERROR,
      `wallet_getCallsStatus answered for batch "${String(result.id)}" instead of the requested "${id}"; treating this batch's outcome as unknown, not as the other batch's status.`,
      { details: { method: 'wallet_getCallsStatus', id, returnedId: result.id } },
    );
  }
  const transactionHashes: Hex[] = [];
  if (result.receipts !== undefined) {
    if (!Array.isArray(result.receipts)) {
      throw new GasPassError(
        GasPassErrorCode.WALLET_PROVIDER_ERROR,
        'wallet_getCallsStatus receipts must be an array when present.',
        { details: { method: 'wallet_getCallsStatus', id } },
      );
    }
    for (const receipt of result.receipts) {
      if (
        isRecord(receipt) &&
        typeof receipt.transactionHash === 'string' &&
        isHex(receipt.transactionHash) &&
        size(receipt.transactionHash) === 32
      ) {
        // One hash per transaction: a wallet repeating a receipt must
        // not make the app count one execution as several.
        if (!transactionHashes.includes(receipt.transactionHash)) {
          transactionHashes.push(receipt.transactionHash);
        }
      }
    }
  }
  let chainId: number | undefined;
  if (typeof result.chainId === 'string' && /^0x[0-9a-fA-F]+$/.test(result.chainId)) {
    const parsed = Number(BigInt(result.chainId));
    if (Number.isSafeInteger(parsed)) chainId = parsed;
  }
  return {
    id: typeof result.id === 'string' && result.id.length > 0 ? result.id : id,
    statusCode: result.status,
    state: classifyStatusCode(result.status),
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
  const timeoutMs = options.timeoutMs ?? 120_000;
  const pollMs = options.pollMs ?? 2_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new ValidationError(`timeoutMs must be a positive integer, got: ${String(timeoutMs)}.`);
  }
  if (!Number.isSafeInteger(pollMs) || pollMs <= 0) {
    throw new ValidationError(`pollMs must be a positive integer, got: ${String(pollMs)}.`);
  }
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const nowMs = options.nowMs ?? (() => Date.now());
  const deadline = nowMs() + timeoutMs;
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
    const remainingBeforePoll = Math.max(0, deadline - nowMs());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let status: SponsoredCallsStatus;
    try {
      status = await Promise.race([
        getSponsoredCallsStatus(provider, id),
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
    const remaining = deadline - nowMs();
    if (remaining <= 0) throw timeoutError();
    await sleep(Math.min(pollMs, remaining));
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
      try {
        return BigInt(key) === BigInt(chainId);
      } catch {
        return false;
      }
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
    if (verdicts.size > 1) {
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
  const atomic = isRecord(chainEntry.atomic) ? chainEntry.atomic : undefined;
  const atomicStatus =
    atomic !== undefined && typeof atomic.status === 'string' ? atomic.status : undefined;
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
    const code = isRecord(err) && typeof err.code === 'number' ? err.code : undefined;
    return {
      support: 'unknown',
      reason: `wallet_getCapabilities failed${code !== undefined ? ` (provider code ${code})` : ''}: ${err instanceof Error ? err.message : String(err)}. Sponsorship support is unconfirmed.`,
    };
  }
  return assessPaymasterServiceSupport(capabilities, chainId);
}
