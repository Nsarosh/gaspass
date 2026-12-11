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
import type { Address, Hex } from 'viem';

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

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class BundlerClient {
  private readonly url: string;
  private id = 0;

  constructor(url: string) {
    this.url = url;
  }

  private async request<T>(method: string, params: unknown[]): Promise<T> {
    const id = ++this.id;
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
    } catch (cause) {
      throw new BundlerError(
        `Could not reach the bundler at ${this.url} (${method}). Check that your self-hosted bundler (Rundler/Alto) is running and the URL is correct — there is no public bundler for Pharos Atlantic.`,
        { cause },
      );
    }
    if (!res.ok) {
      throw new BundlerError(`Bundler at ${this.url} answered HTTP ${res.status} for ${method}.`, {
        details: { status: res.status },
      });
    }
    let body: unknown;
    try {
      body = (await res.json()) as unknown;
    } catch (cause) {
      throw new BundlerError(`Bundler at ${this.url} returned non-JSON for ${method}.`, { cause });
    }
    const rpc = body as { result?: T; error?: unknown };
    if (rpc.error !== undefined) {
      // A bundler rejection may embed the paymaster's revert (as `data`
      // or inside the message). Decode it into a typed error first.
      throw decodeBundlerError(rpc.error, method);
    }
    if (rpc.result === undefined) {
      throw new BundlerError(`Bundler at ${this.url} returned no result for ${method}.`);
    }
    return rpc.result;
  }

  /** EntryPoints this bundler serves — used to fail fast on a wrong bundler. */
  async supportedEntryPoints(): Promise<Address[]> {
    return this.request<Address[]>('eth_supportedEntryPoints', []);
  }

  /** Ask the bundler to estimate gas for an (unsigned or dummy-signed) UserOp. */
  async estimateUserOperationGas(
    userOp: BundlerUserOperation,
    entryPoint: Address,
  ): Promise<EstimatedGas> {
    const raw = await this.request<Record<string, Hex>>('eth_estimateUserOperationGas', [
      userOp,
      entryPoint,
    ]);
    const need = [
      'preVerificationGas',
      'verificationGasLimit',
      'callGasLimit',
      'paymasterVerificationGasLimit',
      'paymasterPostOpGasLimit',
    ] as const;
    const values: Record<string, bigint> = {};
    for (const k of need) {
      const v = raw[k];
      if (typeof v !== 'string') {
        throw new BundlerError(`Bundler estimation response is missing ${k}.`, { details: raw });
      }
      values[k] = BigInt(v);
    }
    return {
      preVerificationGas: values.preVerificationGas as bigint,
      verificationGasLimit: values.verificationGasLimit as bigint,
      callGasLimit: values.callGasLimit as bigint,
      paymasterVerificationGasLimit: values.paymasterVerificationGasLimit as bigint,
      paymasterPostOpGasLimit: values.paymasterPostOpGasLimit as bigint,
    };
  }

  /** Submit a signed UserOp; returns its hash. */
  async sendUserOperation(userOp: BundlerUserOperation, entryPoint: Address): Promise<Hex> {
    return this.request<Hex>('eth_sendUserOperation', [userOp, entryPoint]);
  }

  /** `null` until the UserOp is included. */
  async getUserOperationReceipt(userOpHash: Hex): Promise<UserOperationReceipt | null> {
    const raw = await this.request<Record<string, unknown> | null>('eth_getUserOperationReceipt', [
      userOpHash,
    ]);
    if (raw === null) return null;
    try {
      return {
        userOpHash: raw.userOpHash as Hex,
        entryPoint: raw.entryPoint as Address,
        sender: raw.sender as Address,
        nonce: BigInt(raw.nonce as string),
        actualGasCost: BigInt(raw.actualGasCost as string),
        actualGasUsed: BigInt(raw.actualGasUsed as string),
        success: raw.success as boolean,
        logs: (raw.logs as unknown[]) ?? [],
        receipt: {
          transactionHash: (raw.receipt as Record<string, unknown>).transactionHash as Hex,
          blockNumber: BigInt((raw.receipt as Record<string, unknown>).blockNumber as string),
          status: (raw.receipt as Record<string, unknown>).status === '0x1' ? 'success' : 'reverted',
          gasUsed: BigInt((raw.receipt as Record<string, unknown>).gasUsed as string),
        },
      };
    } catch (cause) {
      throw new BundlerError('Bundler returned a malformed UserOp receipt.', {
        details: raw,
        cause,
      });
    }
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
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const receipt = await this.getUserOperationReceipt(userOpHash);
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
          { details: { userOpHash, timeoutMs } },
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
