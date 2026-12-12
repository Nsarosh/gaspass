/**
 * paymasterRpc.ts — ERC-7677 paymaster web-service adapter.
 *
 * GasPass sponsorship is normally driven through this SDK, but ERC-4337
 * wallets do not speak SDKs: they speak ERC-7677. An app passes a
 * paymaster service URL to the wallet via the EIP-5792
 * `paymasterService` capability, and the wallet calls
 * `pm_getPaymasterStubData` (before gas estimation) and
 * `pm_getPaymasterData` (final fields) on that URL. This module is
 * that service, as a pure JSON-RPC handler the sponsor can mount on
 * any HTTP framework: `createPaymasterRpcHandler(config)` returns
 * `(request) => Promise<response>`; it opens no socket, holds no key,
 * and signs nothing.
 *
 * Why `isFinal: true` is honest here: ERC-7677 allows skipping the
 * second call "when the paymasterData does not contain a signature".
 * GasPass `paymasterData` is exactly `abi.encode(policyId, validUntil)`
 * — no sponsor signature — so the stub IS the final data, byte for
 * byte. The handler still implements `pm_getPaymasterData` for
 * wallets that call it unconditionally.
 *
 * Authorization boundary (read before hosting): because paymasterData
 * carries no signature, anyone can construct it without this service;
 * sponsorship is authorized on-chain by the policy (allowlisted
 * sender/target/selector, caps, budget), never by possession of
 * paymasterData. This handler therefore does NOT widen who can be
 * sponsored — but it must not narrow it silently either, so it pins
 * chain, EntryPoint and policy, rejects a context asking for a
 * different policy, and offers an `authorize` hook for sponsor-side
 * gating (rate limits, app allowlists) before answering.
 *
 * Clock: `validUntil` is enforced against chain time on-chain. The
 * default clock is wall time; the >=60 s validity window absorbs
 * normal skew, but a sponsor who can read the latest block timestamp
 * should inject it via `nowSeconds` for an exact anchor.
 */
import { getAddress, isAddress, isHex, toHex, type Address, type Hex } from 'viem';
import {
  DEFAULT_VALIDITY_WINDOW_SECONDS,
  ENTRYPOINT_V07_ADDRESS,
  MAX_VALIDITY_WINDOW_SECONDS,
  MIN_VALIDITY_WINDOW_SECONDS,
  PAYMASTER_POST_OP_GAS_FLOOR,
  PAYMASTER_VERIFICATION_GAS_FLOOR,
  PHAROS_ATLANTIC_CHAIN_ID,
} from './config.js';
import { ConfigurationError } from './errors.js';
import { computeValidUntil, encodePaymasterData } from './userOp.js';
import { assertBytes32, assertNonZeroAddress, assertSecureHttpUrl } from './validation.js';

/** The unsigned UserOperation shape ERC-7677 wallets send (v0.7 fields). */
export interface PaymasterRpcUserOperation {
  sender: Address;
  nonce?: Hex;
  callData?: Hex;
  [field: string]: unknown;
}

export interface PaymasterRpcConfig {
  /** GasPassPaymaster address returned to wallets. Required, no default. */
  paymasterAddress: Address;
  /** Policy every answer sponsors. Mutually exclusive with `resolvePolicyId`. */
  policyId?: Hex;
  /** Resolve the policy per request (e.g. from context). Mutually exclusive with `policyId`. */
  resolvePolicyId?: (
    context: Record<string, unknown>,
    userOperation: PaymasterRpcUserOperation,
  ) => Hex | Promise<Hex>;
  /** EntryPoint wallets must name. Default: canonical v0.7. */
  entryPointAddress?: Address;
  /** Chain wallets must name (hex in the request). Default: Pharos Atlantic 688689. */
  chainId?: number;
  /** validUntil window in seconds, 60..3600. Default: 900. */
  validityWindowSeconds?: number;
  /** Paymaster validation gas returned. Default: contract floor 300_000. Never below the floor. */
  paymasterVerificationGasLimit?: bigint;
  /** Paymaster postOp gas returned (ERC-7677: MUST return for v0.7). Default: floor 650_000. */
  paymasterPostOpGasLimit?: bigint;
  /** Sponsor display info; `icon` MUST be a data URI per ERC-7677. */
  sponsor?: { name: string; icon?: string };
  /** Sponsor-side gate; return false to refuse sponsorship for this op. */
  authorize?: (
    userOperation: PaymasterRpcUserOperation,
    context: Record<string, unknown>,
  ) => boolean | Promise<boolean>;
  /** Clock override (unix seconds); inject chain time when available. */
  nowSeconds?: () => bigint;
}

export interface PaymasterRpcResult {
  paymaster: Address;
  paymasterData: Hex;
  paymasterVerificationGasLimit: Hex;
  paymasterPostOpGasLimit: Hex;
  sponsor?: { name: string; icon?: string };
  /** Only on stub responses: true — no second call needed (no signature in paymasterData). */
  isFinal?: boolean;
}

export type PaymasterRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: PaymasterRpcResult }
  | {
      jsonrpc: '2.0';
      id: string | number | null;
      error: { code: number; message: string; data?: unknown };
    };

class RpcRejection extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const invalidParams = (message: string): RpcRejection => new RpcRejection(-32602, message);

function parseUserOperation(value: unknown): PaymasterRpcUserOperation {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidParams('params[0] (userOperation) must be an object.');
  }
  const op = value as Record<string, unknown>;
  if (typeof op.sender !== 'string' || !isAddress(op.sender)) {
    throw invalidParams('userOperation.sender must be a valid address.');
  }
  if (getAddress(op.sender) === '0x0000000000000000000000000000000000000000') {
    throw invalidParams('userOperation.sender must not be the zero address.');
  }
  if (op.callData !== undefined && (typeof op.callData !== 'string' || !isHex(op.callData))) {
    throw invalidParams('userOperation.callData must be hex bytes.');
  }
  if (
    op.nonce !== undefined &&
    (typeof op.nonce !== 'string' || !/^0x[0-9a-fA-F]+$/.test(op.nonce))
  ) {
    throw invalidParams('userOperation.nonce must be a hex quantity.');
  }
  return { ...op, sender: getAddress(op.sender) } as PaymasterRpcUserOperation;
}

/**
 * Build the ERC-7677 handler. Configuration is validated eagerly and
 * throws {@link ConfigurationError}; per-request failures are returned
 * as JSON-RPC errors, never thrown, so the handler can sit directly
 * behind an HTTP route.
 */
export function createPaymasterRpcHandler(
  config: PaymasterRpcConfig,
): (request: unknown) => Promise<PaymasterRpcResponse> {
  const paymaster = assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
  if ((config.policyId === undefined) === (config.resolvePolicyId === undefined)) {
    throw new ConfigurationError(
      'Provide exactly one of policyId (pin one policy) or resolvePolicyId (choose per request).',
    );
  }
  const pinnedPolicyId =
    config.policyId === undefined ? undefined : assertBytes32(config.policyId, 'policyId');
  const entryPoint = assertNonZeroAddress(
    config.entryPointAddress ?? ENTRYPOINT_V07_ADDRESS,
    'entryPointAddress',
  );
  const chainId = config.chainId ?? PHAROS_ATLANTIC_CHAIN_ID;
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new ConfigurationError(`chainId must be a positive integer, got: ${String(chainId)}.`);
  }
  const validityWindowSeconds = config.validityWindowSeconds ?? DEFAULT_VALIDITY_WINDOW_SECONDS;
  if (
    !Number.isInteger(validityWindowSeconds) ||
    validityWindowSeconds < MIN_VALIDITY_WINDOW_SECONDS ||
    validityWindowSeconds > MAX_VALIDITY_WINDOW_SECONDS
  ) {
    throw new ConfigurationError(
      `validityWindowSeconds must be an integer in ${MIN_VALIDITY_WINDOW_SECONDS}..${MAX_VALIDITY_WINDOW_SECONDS}, got: ${String(validityWindowSeconds)}.`,
    );
  }
  const verificationGas = config.paymasterVerificationGasLimit ?? PAYMASTER_VERIFICATION_GAS_FLOOR;
  const postOpGas = config.paymasterPostOpGasLimit ?? PAYMASTER_POST_OP_GAS_FLOOR;
  if (verificationGas < PAYMASTER_VERIFICATION_GAS_FLOOR) {
    throw new ConfigurationError(
      `paymasterVerificationGasLimit ${verificationGas} is below the paymaster's enforced floor ${PAYMASTER_VERIFICATION_GAS_FLOOR}; every sponsored op would revert.`,
    );
  }
  if (postOpGas < PAYMASTER_POST_OP_GAS_FLOOR) {
    throw new ConfigurationError(
      `paymasterPostOpGasLimit ${postOpGas} is below the paymaster's enforced floor ${PAYMASTER_POST_OP_GAS_FLOOR}; every sponsored op would revert.`,
    );
  }
  if (config.sponsor !== undefined) {
    if (typeof config.sponsor.name !== 'string' || config.sponsor.name.length === 0) {
      throw new ConfigurationError('sponsor.name must be a non-empty string.');
    }
    if (config.sponsor.icon !== undefined && !config.sponsor.icon.startsWith('data:')) {
      throw new ConfigurationError(
        'sponsor.icon must be a data URI (ERC-7677 MUST); remote icon URLs are not accepted.',
      );
    }
  }
  const nowSeconds = config.nowSeconds ?? (() => BigInt(Math.floor(Date.now() / 1000)));

  return async (request: unknown): Promise<PaymasterRpcResponse> => {
    const req =
      request !== null && typeof request === 'object' && !Array.isArray(request)
        ? (request as Record<string, unknown>)
        : undefined;
    const id =
      req !== undefined && (typeof req.id === 'string' || typeof req.id === 'number')
        ? req.id
        : null;
    const fail = (code: number, message: string): PaymasterRpcResponse => ({
      jsonrpc: '2.0',
      id,
      error: { code, message },
    });
    try {
      if (req === undefined || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
        return fail(-32600, 'Invalid Request: expected a JSON-RPC 2.0 object with a method.');
      }
      const isStub = req.method === 'pm_getPaymasterStubData';
      if (!isStub && req.method !== 'pm_getPaymasterData') {
        return fail(-32601, `Method not found: ${req.method}. This service implements ERC-7677 pm_getPaymasterStubData and pm_getPaymasterData only.`);
      }
      if (!Array.isArray(req.params) || req.params.length < 3 || req.params.length > 4) {
        throw invalidParams('params must be [userOperation, entryPoint, chainId, context?].');
      }
      const [rawOp, rawEntryPoint, rawChainId, rawContext] = req.params as unknown[];
      const userOperation = parseUserOperation(rawOp);
      if (typeof rawEntryPoint !== 'string' || !isAddress(rawEntryPoint)) {
        throw invalidParams('params[1] (entryPoint) must be a valid address.');
      }
      if (getAddress(rawEntryPoint).toLowerCase() !== entryPoint.toLowerCase()) {
        throw invalidParams(
          `Unsupported EntryPoint ${rawEntryPoint}; this service sponsors through ${entryPoint} (v0.7) only.`,
        );
      }
      if (typeof rawChainId !== 'string' || !/^0x[0-9a-fA-F]+$/.test(rawChainId)) {
        throw invalidParams('params[2] (chainId) must be a hex quantity.');
      }
      if (BigInt(rawChainId) !== BigInt(chainId)) {
        throw invalidParams(
          `Unsupported chainId ${rawChainId}; this service sponsors on chain ${chainId} only.`,
        );
      }
      const context =
        rawContext === undefined
          ? {}
          : rawContext !== null && typeof rawContext === 'object' && !Array.isArray(rawContext)
            ? (rawContext as Record<string, unknown>)
            : (() => {
                throw invalidParams('params[3] (context) must be an object when present.');
              })();

      let policyId: Hex;
      if (pinnedPolicyId !== undefined) {
        // A context naming a different policy is a mismatch, not an
        // instruction: answering with the pinned policy would sponsor
        // something other than what the app asked for, and answering
        // with the requested one would break the sponsor's pin.
        if (
          context.policyId !== undefined &&
          (typeof context.policyId !== 'string' ||
            context.policyId.toLowerCase() !== pinnedPolicyId.toLowerCase())
        ) {
          throw invalidParams(
            'context.policyId does not match the policy this service sponsors; refusing rather than sponsoring a different policy than requested.',
          );
        }
        policyId = pinnedPolicyId;
      } else {
        policyId = assertBytes32(
          await config.resolvePolicyId!(context, userOperation),
          'resolvePolicyId result',
        );
      }

      if (config.authorize !== undefined && !(await config.authorize(userOperation, context))) {
        return fail(-32000, 'Sponsorship refused for this UserOperation by the sponsor policy gate.');
      }

      const validUntil = computeValidUntil(nowSeconds(), validityWindowSeconds);
      const result: PaymasterRpcResult = {
        paymaster,
        paymasterData: encodePaymasterData(policyId, validUntil),
        paymasterVerificationGasLimit: toHex(verificationGas),
        paymasterPostOpGasLimit: toHex(postOpGas),
        ...(config.sponsor !== undefined ? { sponsor: config.sponsor } : {}),
        ...(isStub ? { isFinal: true } : {}),
      };
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      if (err instanceof RpcRejection) return fail(err.code, err.message);
      // Round 9 S1: never echo the exception to the caller. The
      // authorize/resolvePolicyId hooks are sponsor-side code whose
      // errors routinely embed config (DB URLs, upstream endpoints);
      // this handler sits behind a public HTTP route, so the wire
      // answer is generic — exactly what the example server already
      // promised ("internals never leak"). Log server-side instead.
      return fail(-32603, 'Internal error.');
    }
  };
}

/**
 * The EIP-5792 `wallet_sendCalls` capability that points a wallet at
 * a hosted ERC-7677 service (see {@link createPaymasterRpcHandler}).
 * Returns `{ paymasterService: { url, context } }` ready to merge
 * into the call's `capabilities`.
 */
export function buildPaymasterServiceCapability(
  url: string,
  context: Record<string, unknown> = {},
): { paymasterService: { url: string; context: Record<string, unknown> } } {
  return { paymasterService: { url: assertSecureHttpUrl(url, 'paymasterService url'), context } };
}
