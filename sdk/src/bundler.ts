/**
 * bundler.ts — minimal JSON-RPC client for a self-hosted ERC-4337 bundler.
 *
 * Methods used (ERC-4337 v0.7 bundler API):
 * - `eth_supportedEntryPoints` — sanity check that the bundler serves our EntryPoint;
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
  UserOpTimeoutError,
  type GasPassError,
} from './errors.js';
import { getAddress, isAddress, type Address, type Hex } from 'viem';
import { MAX_UINT128, assertBytes32, redactUrlForDisplay } from './validation.js';

/** Default per-request bundler timeout (ms). A hung bundler must not hang execute() forever. */
export const DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS = 30_000;

export interface BundlerClientOptions {
  /**
   * Per-request timeout in ms (default 30_000). Applies to every
   * JSON-RPC call, including `eth_sendUserOperation` — a send that
   * times out is reported as an ambiguous submission (the bundler
   * may have accepted the op), never as a definite rejection.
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

interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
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

/** Parse an ERC-4337 hex quantity strictly: `0x` + hex digits, nothing else. */
function parseHexQuantity(value: unknown, what: string): bigint {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) {
    throw new BundlerError(
      `Bundler returned a malformed ${what}: expected a hex quantity (0x...), got ${typeof value === 'string' ? JSON.stringify(value) : typeof value}.`,
      { details: { field: what } },
    );
  }
  return BigInt(value);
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

function parseBundlerAddress(value: unknown, what: string): Address {
  if (typeof value !== 'string' || !isAddress(value)) {
    throw new BundlerError(`Bundler returned a malformed ${what} address.`, {
      details: { field: what },
    });
  }
  return getAddress(value);
}

function parseBundlerBytes32(value: unknown, what: string): Hex {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new BundlerError(`Bundler returned a malformed ${what}: expected bytes32 hex.`, {
      details: { field: what },
    });
  }
  return value as Hex;
}

export class BundlerClient {
  private readonly url: string;
  private readonly requestTimeoutMs: number;
  private id = 0;

  constructor(url: string, options?: BundlerClientOptions) {
    this.url = url;
    const timeout = options?.requestTimeoutMs ?? DEFAULT_BUNDLER_REQUEST_TIMEOUT_MS;
    if (!Number.isInteger(timeout) || timeout <= 0) {
      throw new ConfigurationError(
        `requestTimeoutMs must be a positive integer (ms), got: ${String(timeout)}.`,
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
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch (cause) {
      const timedOut =
        cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
      throw new BundlerError(
        timedOut
          ? `Bundler at ${displayUrl} did not answer ${method} within ${this.requestTimeoutMs} ms.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`
          : `Could not reach the bundler at ${displayUrl} (${method}). Check that your self-hosted bundler (Rundler/Alto) is running and the URL is correct — there is no public bundler for Pharos Atlantic.${ambiguous ? ' The UserOp may already have been accepted — check for its receipt before re-submitting; do not treat this as a rejection.' : ''}`,
        { cause, ambiguousSubmission: ambiguous, details: { method, timedOut } },
      );
    }
    let body: unknown;
    try {
      body = (await res.json()) as unknown;
    } catch (cause) {
      if (!res.ok) {
        throw new BundlerError(`Bundler at ${displayUrl} answered HTTP ${res.status} for ${method}.`, {
          details: { status: res.status, method, retryable: res.status === 429 || res.status >= 500 },
          ambiguousSubmission: ambiguous && res.status >= 500,
        });
      }
      throw new BundlerError(`Bundler at ${displayUrl} returned non-JSON for ${method}.`, {
        cause,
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
        `Bundler at ${displayUrl} answered ${method} with mismatched JSON-RPC id (sent ${id}, got ${String(rpc.id)}); refusing to trust the response.`,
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
        details: { status: res.status, method, retryable: res.status === 429 || res.status >= 500 },
        ambiguousSubmission: ambiguous && res.status >= 500,
      });
    }
    if (rpc.error !== undefined) {
      // A bundler rejection may embed the paymaster's revert (as `data`
      // or inside the message). Decode it into a typed error first.
      // An explicit JSON-RPC error is a DEFINITE rejection even for
      // eth_sendUserOperation (the bundler answered and refused).
      throw decodeBundlerError(rpc.error, method);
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
    return raw.map((ep, i) => parseBundlerAddress(ep, `supportedEntryPoints[${i}]`));
  }

  /** Ask the bundler to estimate gas for an (unsigned or dummy-signed) UserOp. */
  async estimateUserOperationGas(
    userOp: BundlerUserOperation,
    entryPoint: Address,
  ): Promise<EstimatedGas> {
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
    const raw = await this.request<unknown>('eth_sendUserOperation', [userOp, entryPoint]);
    return parseBundlerBytes32(raw, 'userOpHash');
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
    return {
      userOpHash: receiptHash,
      entryPoint: parseBundlerAddress(r.entryPoint, 'receipt.entryPoint'),
      sender: parseBundlerAddress(r.sender, 'receipt.sender'),
      nonce: parseHexQuantity(r.nonce, 'receipt.nonce'),
      actualGasCost: parseHexQuantity(r.actualGasCost, 'receipt.actualGasCost'),
      actualGasUsed: parseHexQuantity(r.actualGasUsed, 'receipt.actualGasUsed'),
      success: r.success,
      logs: r.logs,
      receipt: {
        transactionHash: parseBundlerBytes32(tx.transactionHash, 'receipt.transactionHash'),
        blockNumber: parseHexQuantity(tx.blockNumber, 'receipt.blockNumber'),
        status: tx.status === '0x1' ? 'success' : 'reverted',
        gasUsed: parseHexQuantity(tx.gasUsed, 'receipt.gasUsed'),
      },
    };
  }

  /**
   * Poll until the receipt appears or the timeout elapses.
   * Defaults match the SDK config defaults (`userOpReceiptTimeoutMs`
   * 120_000, `userOpReceiptPollMs` 2_000 in config.ts). Non-positive or
   * non-integer values are rejected up front: previously an omitted
   * timeout (possible from plain JS) produced a NaN deadline and the
   * poll loop could spin forever if no receipt ever appeared.
   */
  async waitForUserOperationReceipt(
    userOpHash: Hex,
    timeoutMs: number = 120_000,
    pollMs: number = 2_000,
  ): Promise<UserOperationReceipt> {
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new ConfigurationError(
        `timeoutMs must be a positive integer (ms), got: ${String(timeoutMs)}.`,
      );
    }
    if (!Number.isInteger(pollMs) || pollMs <= 0) {
      throw new ConfigurationError(
        `pollMs must be a positive integer (ms), got: ${String(pollMs)}.`,
      );
    }
    assertBytes32(userOpHash, 'userOpHash');
    const deadline = Date.now() + timeoutMs;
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
                    lastPollError:
                      lastPollError instanceof Error ? lastPollError.message : String(lastPollError),
                  }
                : {}),
            },
          },
        );
      }
      await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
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
    if (decoded instanceof BundlerError) {
      return new BundlerError(`Bundler ${method} failed: ${error.message}`, {
        details: { rpcCode: error.code, data: error.data },
        cause: error,
      });
    }
    return decoded;
  }
  return decodeSponsorshipError(error);
}
