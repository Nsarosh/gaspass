// Transaction status — poll a UserOp hash for inclusion (Phase 6, Sergeant 2).
//
// Two paths, in order:
// 1. Bundler path (when a bundler URL is configured): Sergeant 1's
//    `BundlerClient.getUserOperationReceipt` (`eth_getUserOperationReceipt`).
//    There is NO public bundler for Pharos Atlantic (docs/BUNDLER.md) —
//    the URL must be a self-hosted Rundler/Alto instance.
// 2. Log path (no bundler configured): poll the EntryPoint's
//    `UserOperationEvent` logs on the public RPC. This is the ground truth
//    for inclusion and needs no bundler at all.
//
// In both paths the stream/base split comes from the paymaster's
// `SpendSettled` event. The split sums to the SETTLED cost
// (`actualGasCost + postOpGasReserveCost`, Finding 1 — the postOp gas
// reserve the EntryPoint charges the paymaster deposit for, priced at
// `actualUserOpFeePerGas` and recorded in the quota ledgers), which is
// SMALLER than the `UserOperationEvent`'s `actualGasCost` (measured
// AFTER `postOp`): the difference is the postOp gas actually consumed
// plus trailing EntryPoint overhead — see types.ts
// `SponsoredTransactionStatus` for the measured numbers.
// The receipt's `actualGasCost` is what the EntryPoint charged — on
// Pharos that is the LIMIT-based charge, not gas used (ARCHITECTURE.md
// §0), for successful AND reverted UserOps alike (Invariant VIII).
//
// `waitForUserOperation` returns a `timeout` status instead of throwing
// when the deadline passes (contrast with `BundlerClient.
// waitForUserOperationReceipt`, which throws). A `success: false`
// result is still `included` — the inner call reverted, but the op was
// included and the sponsor was charged.

import { getAddress, isAddress, isHex, parseAbiItem, type Address, type Hex } from 'viem';
import { BundlerClient, type UserOperationReceipt } from './bundler.js';
import { ConfigurationError, GasPassError, GasPassErrorCode } from './errors.js';
import type { GasPassInspector } from './inspection.js';
import type { PostOpModeName, SponsoredTransactionStatus } from './types.js';
import { assertBytes32, assertHttpUrl } from './validation.js';

/**
 * Canonical ERC-4337 v0.7 `UserOperationEvent` (EntryPoint).
 * The project's local `IEntryPointV07.sol` only covers funding views, so
 * this event fragment is taken from the ERC-4337 v0.7 specification —
 * the canonical EntryPoint on Atlantic is v0.7.0 (verified live,
 * docs/BUNDLER.md §3).
 */
export const USER_OPERATION_EVENT = parseAbiItem(
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
);

/**
 * Paymaster `SpendSettled` event (GasPassPaymaster.sol:384-401). Written
 * as an explicit fragment — same pattern as `USER_OPERATION_EVENT` above —
 * because viem's `getLogs` cannot infer the event args from the
 * generated paymaster ABI (`abi` + `eventName` form). The fragment must
 * match the generated ABI in `inspection-abis.generated.ts` exactly
 * (8 fields since the Finding 1 fix — `postOpGasReserveCost` is the
 * 8th); the vitest suite decodes a real `SpendSettled` log against it,
 * so a drift would fail tests rather than silently mis-decode.
 * Topic0 (verified against the contract / generated ABI):
 * `0xda6661277ee8dabf7c0b77a3d5444906f8a17687226eb50da9c073ecb8ea6216`.
 */
export const SPEND_SETTLED_EVENT = parseAbiItem(
  'event SpendSettled(bytes32 indexed policyId, address indexed user, bytes32 indexed userOpHash, uint8 mode, uint256 actualGasCost, uint256 streamPortion, uint256 basePortion, uint256 postOpGasReserveCost)',
);

export interface WaitForUserOperationOptions {
  /** Bundler URL override (defaults to the inspector's configured bundlerUrl; omit for log polling). */
  bundlerUrl?: string | undefined;
  /** First block to scan for `UserOperationEvent` (log path only). Defaults to the current block at call time. */
  fromBlock?: bigint | undefined;
  /** Give up after this long without inclusion (ms). Defaults to the inspector's pollTimeoutMs. */
  timeoutMs?: number | undefined;
  /** Delay between polls (ms). Defaults to the inspector's pollIntervalMs. */
  pollIntervalMs?: number | undefined;
}

export interface SpendSettlement {
  policyId: Hex;
  user: Address;
  userOpHash: Hex;
  mode: PostOpModeName;
  actualGasCost: bigint;
  streamPortion: bigint;
  basePortion: bigint;
  /** Conservative postOp gas reserve charged with this settlement (wei) — `postOpGasReserve` gas units × the EntryPoint's `actualUserOpFeePerGas`. Invariant (contract): streamPortion + basePortion == actualGasCost + postOpGasReserveCost. */
  postOpGasReserveCost: bigint;
  blockNumber: bigint;
}

const POST_OP_MODES: readonly PostOpModeName[] = ['opSucceeded', 'opReverted', 'postOpReverted'];

// Chunked sleep: setTimeout overflows above 2^31-1 ms (Phase 8.5.84, S2).
const sleep = async (ms: number): Promise<void> => {
  let remaining = ms;
  while (remaining > 0) {
    const chunk = Math.min(remaining, 60_000);
    await new Promise((resolve) => setTimeout(resolve, chunk));
    remaining -= chunk;
  }
};

function pendingStatus(userOpHash: Hex): SponsoredTransactionStatus {
  return {
    status: 'pending',
    userOpHash,
    sender: null,
    nonce: null,
    success: null,
    actualGasCost: null,
    actualGasUsed: null,
    transactionHash: null,
    blockNumber: null,
    settlementMode: null,
    streamPortion: null,
    basePortion: null,
    postOpGasReserveCost: null,
    settlementFound: false,
    receipt: null,
  };
}

// Phase 8.5.84 (S2): typed shape errors + strict address/hex checks,
// mirroring inspection.ts.
function shapeError(what: string): GasPassError {
  return new GasPassError(
    GasPassErrorCode.UNKNOWN_ERROR,
    `GasPass SDK: unexpected ${what} shape from log decode.`,
  );
}

function reqRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw shapeError(what);
  }
  return value as Record<string, unknown>;
}

function reqBigint(value: unknown, what: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  throw shapeError(`${what} (expected bigint, got ${typeof value})`);
}

function reqNumber(value: unknown, what: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'bigint' && value >= 0n && value <= 9007199254740991n) return Number(value);
  throw shapeError(`${what} (expected integer, got ${typeof value})`);
}

function reqAddress(value: unknown, what: string): Address {
  if (typeof value === 'string' && isAddress(value)) return getAddress(value);
  throw shapeError(`${what} (expected address, got ${String(value)})`);
}

function reqHex(value: unknown, what: string): Hex {
  if (typeof value === 'string' && isHex(value) && value.length % 2 === 0) return value;
  throw shapeError(`${what} (expected even-length hex, got ${String(value)})`);
}

function reqBoolean(value: unknown, what: string): boolean {
  if (typeof value === 'boolean') return value;
  throw shapeError(`${what} (expected boolean, got ${typeof value})`);
}

function assertBlockRange(fromBlock: bigint | undefined, toBlock: bigint | undefined): void {
  for (const [name, value] of [
    ['fromBlock', fromBlock],
    ['toBlock', toBlock],
  ] as const) {
    if (value !== undefined && (typeof value !== 'bigint' || value < 0n)) {
      throw new ConfigurationError(`${name} must be a non-negative bigint block number.`);
    }
  }
  if (fromBlock !== undefined && toBlock !== undefined && toBlock < fromBlock) {
    throw new ConfigurationError(`toBlock (${toBlock.toString()}) is before fromBlock (${fromBlock.toString()}).`);
  }
}

/**
 * Find the paymaster's `SpendSettled` event for a UserOp hash.
 * Returns null when no settlement event exists in the scanned range
 * (not settled yet, or settled before `fromBlock`).
 */
export async function getSpendSettlement(
  inspector: GasPassInspector,
  userOpHash: Hex,
  fromBlock?: bigint,
  toBlock?: bigint,
): Promise<SpendSettlement | null> {
  const hash = assertBytes32(userOpHash, 'userOpHash');
  assertBlockRange(fromBlock, toBlock);
  const paymaster = inspector.config.paymasterAddress;
  if (paymaster === undefined) return null;
  const from = fromBlock ?? (await inspector.client.getBlockNumber());
  const logs = await inspector.client.getLogs({
    address: paymaster,
    event: SPEND_SETTLED_EVENT,
    args: { userOpHash: hash },
    fromBlock: from,
    toBlock: toBlock ?? 'latest',
  });
  const log = logs[0];
  if (log === undefined) return null;
  const args = reqRecord(log.args, 'SpendSettled');
  const modeIndex = reqNumber(args['mode'], 'SpendSettled.mode');
  const mode = POST_OP_MODES[modeIndex];
  if (mode === undefined) {
    throw shapeError(`SpendSettled.mode (unknown PostOpMode ${modeIndex})`);
  }
  const settledHash = reqHex(args['userOpHash'], 'SpendSettled.userOpHash');
  if (settledHash.toLowerCase() !== hash.toLowerCase()) {
    throw shapeError('SpendSettled.userOpHash (log does not match the requested hash)');
  }
  return {
    policyId: reqHex(args['policyId'], 'SpendSettled.policyId'),
    user: reqAddress(args['user'], 'SpendSettled.user'),
    userOpHash: settledHash,
    mode,
    actualGasCost: reqBigint(args['actualGasCost'], 'SpendSettled.actualGasCost'),
    streamPortion: reqBigint(args['streamPortion'], 'SpendSettled.streamPortion'),
    basePortion: reqBigint(args['basePortion'], 'SpendSettled.basePortion'),
    postOpGasReserveCost: reqBigint(
      args['postOpGasReserveCost'],
      'SpendSettled.postOpGasReserveCost',
    ),
    blockNumber: log.blockNumber ?? from,
  };
}

function withSettlement(
  base: SponsoredTransactionStatus,
  settlement: SpendSettlement | null,
): SponsoredTransactionStatus {
  if (settlement === null) return { ...base, settlementFound: false };
  return {
    ...base,
    settlementMode: settlement.mode,
    streamPortion: settlement.streamPortion,
    basePortion: settlement.basePortion,
    postOpGasReserveCost: settlement.postOpGasReserveCost,
    settlementFound: true,
  };
}

async function waitViaBundler(
  inspector: GasPassInspector,
  userOpHash: Hex,
  bundlerUrl: string,
  timeoutMs: number,
  pollMs: number,
): Promise<SponsoredTransactionStatus> {
  const bundler = new BundlerClient(bundlerUrl);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // Throws BundlerError when the bundler is unreachable — that is a
    // failure, not a "still pending", so it propagates.
    const receipt: UserOperationReceipt | null = await bundler.getUserOperationReceipt(userOpHash);
    if (receipt !== null) {
      const settlement = await getSpendSettlement(
        inspector,
        userOpHash,
        receipt.receipt.blockNumber,
        receipt.receipt.blockNumber,
      );
      return withSettlement(
        {
          status: 'included',
          userOpHash,
          sender: receipt.sender,
          nonce: receipt.nonce,
          success: receipt.success,
          actualGasCost: receipt.actualGasCost,
          actualGasUsed: receipt.actualGasUsed,
          transactionHash: receipt.receipt.transactionHash,
          blockNumber: receipt.receipt.blockNumber,
          settlementMode: null,
          streamPortion: null,
          basePortion: null,
          postOpGasReserveCost: null,
          settlementFound: false,
          receipt,
        },
        settlement,
      );
    }
    if (Date.now() >= deadline) {
      return { ...pendingStatus(userOpHash), status: 'timeout' };
    }
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
}

async function waitViaLogs(
  inspector: GasPassInspector,
  userOpHash: Hex,
  fromBlockOption: bigint | undefined,
  timeoutMs: number,
  pollMs: number,
): Promise<SponsoredTransactionStatus> {
  const entryPoint = inspector.config.entryPointAddress;
  const fromBlock = fromBlockOption ?? (await inspector.client.getBlockNumber());
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const logs = await inspector.client.getLogs({
      address: entryPoint,
      event: USER_OPERATION_EVENT,
      args: { userOpHash },
      fromBlock,
      toBlock: 'latest',
    });
    const log = logs[0];
    if (log !== undefined) {
      const args = reqRecord(log.args, 'UserOperationEvent');
      const blockNumber = log.blockNumber ?? (await inspector.client.getBlockNumber());
      const settlement = await getSpendSettlement(inspector, userOpHash, blockNumber, blockNumber);
      return withSettlement(
        {
          status: 'included',
          userOpHash,
          sender: reqAddress(args['sender'], 'UserOperationEvent.sender'),
          nonce: reqBigint(args['nonce'], 'UserOperationEvent.nonce'),
          success: reqBoolean(args['success'], 'UserOperationEvent.success'),
          actualGasCost: reqBigint(args['actualGasCost'], 'UserOperationEvent.actualGasCost'),
          actualGasUsed: reqBigint(args['actualGasUsed'], 'UserOperationEvent.actualGasUsed'),
          transactionHash: log.transactionHash,
          blockNumber,
          settlementMode: null,
          streamPortion: null,
          basePortion: null,
          postOpGasReserveCost: null,
          settlementFound: false,
          receipt: null,
        },
        settlement,
      );
    }
    if (Date.now() >= deadline) {
      return { ...pendingStatus(userOpHash), status: 'timeout' };
    }
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
}

/**
 * Poll a UserOp hash for inclusion until it is included or the timeout
 * elapses. Returns a `timeout` status instead of throwing on deadline
 * (use `BundlerClient.waitForUserOperationReceipt` if a throw is wanted).
 *
 * Bundler path when a bundler URL is configured (inspector config or
 * `options.bundlerUrl`); otherwise the EntryPoint `UserOperationEvent`
 * log path on the RPC. The log path scans from `options.fromBlock`
 * (default: the current block at call time) — a UserOp included BEFORE
 * that block is missed; pass an earlier `fromBlock` when polling for an
 * older hash.
 */
export async function waitForUserOperation(
  inspector: GasPassInspector,
  userOpHash: Hex,
  options?: WaitForUserOperationOptions,
): Promise<SponsoredTransactionStatus> {
  assertBytes32(userOpHash, 'userOpHash');
  if (inspector === null || typeof inspector !== 'object' || inspector.config === undefined || inspector.client === undefined) {
    throw new ConfigurationError('waitForUserOperation expects a GasPassInspector.');
  }
  assertBlockRange(options?.fromBlock, undefined);
  const bundlerUrl =
    options?.bundlerUrl === undefined
      ? inspector.config.bundlerUrl
      : assertHttpUrl(options.bundlerUrl, 'bundlerUrl');
  const timeoutMs = options?.timeoutMs ?? inspector.config.pollTimeoutMs;
  const pollMs = options?.pollIntervalMs ?? inspector.config.pollIntervalMs;
  // Integer validation (Phase 8.5.84, S2): NaN passed a `<= 0` check
  // and spun forever on a NaN deadline with a 1 ms busy-poll.
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || !Number.isSafeInteger(pollMs) || pollMs <= 0) {
    throw new ConfigurationError('timeoutMs and pollIntervalMs must be positive integers (ms).');
  }
  if (bundlerUrl !== undefined) {
    return waitViaBundler(inspector, userOpHash, bundlerUrl, timeoutMs, pollMs);
  }
  return waitViaLogs(inspector, userOpHash, options?.fromBlock, timeoutMs, pollMs);
}

/** Rejection code used when a UserOp receipt wait times out (Sergeant 1's code). */
export const USEROP_RECEIPT_TIMEOUT_CODE = GasPassErrorCode.USEROP_RECEIPT_TIMEOUT;
