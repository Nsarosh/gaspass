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
import {
  assertAddress,
  assertBytes32,
  assertHttpUrl,
  MAX_TIMER_TIMEOUT_MS,
  MAX_UINT256,
} from './validation.js';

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
 * Paymaster `SpendSettled` event (GasPassPaymaster.sol). Written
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
// Frozen (deep hunt): mutable exported ABI items let one consumer
// rewrite the event shape every later decode in the process used.
Object.freeze(USER_OPERATION_EVENT);
Object.freeze(SPEND_SETTLED_EVENT);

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
  // Round 21: every bigint read from a log is an EVM uint256 (nonce,
  // costs, portions). A negative or above-uint256 value cannot come
  // from the EntryPoint/paymaster — it is a foreign/tampered RPC
  // record, and presenting it as settled/included would misstate
  // what the sponsor was charged. Refuse, never surface.
  let v: bigint;
  if (typeof value === 'bigint') v = value;
  else if (typeof value === 'number' && Number.isSafeInteger(value)) v = BigInt(value);
  else throw shapeError(`${what} (expected bigint, got ${typeof value})`);
  if (v < 0n || v > MAX_UINT256) {
    throw shapeError(`${what} (uint256 out of range: ${v.toString()})`);
  }
  return v;
}

function reqNumber(value: unknown, what: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'bigint' && value >= 0n && value <= 9007199254740991n) return Number(value);
  throw shapeError(`${what} (expected integer, got ${typeof value})`);
}

function reqAddress(value: unknown, what: string): Address {
  if (typeof value === 'string' && isAddress(value)) return getAddress(value);
  throw shapeError(`${what} (expected address, got ${typeof value === 'number' ? String(value) : typeof value})`);
}

function reqBytes32(value: unknown, what: string): Hex {
  if (typeof value === 'string' && isHex(value) && value.length === 66) return value;
  throw shapeError(`${what} (expected bytes32, got ${typeof value === 'number' ? String(value) : typeof value})`);
}

function reqBoolean(value: unknown, what: string): boolean {
  if (typeof value === 'boolean') return value;
  throw shapeError(`${what} (expected boolean, got ${typeof value})`);
}

/**
 * Round 21: validate the log envelope itself, not just decoded args.
 * A `removed: true` log was reorged out — it is not inclusion or
 * settlement evidence (reconcile.ts already refuses it; status.ts
 * accepted it). A pending log (null block/tx) is not included. A log
 * emitted by a different contract than the one queried is foreign
 * evidence even if its topics decode. Returns the mined block number
 * and tx hash — never fabricated from the scan range.
 */
function reqMinedLog(
  log: unknown,
  what: string,
  expectedAddress: Address,
): { blockNumber: bigint; transactionHash: Hex } {
  const rec = reqRecord(log, what);
  if (rec['removed'] !== undefined && typeof rec['removed'] !== 'boolean') {
    throw shapeError(`${what}.removed (expected boolean, got ${typeof rec['removed']})`);
  }
  if (rec['removed'] === true) {
    throw shapeError(`${what} (log marked removed/reorged; not settled evidence)`);
  }
  if (rec['address'] !== undefined) {
    const emitter = reqAddress(rec['address'], `${what}.address`);
    if (emitter.toLowerCase() !== expectedAddress.toLowerCase()) {
      throw shapeError(`${what}.address (log emitted by ${emitter}, expected ${expectedAddress})`);
    }
  }
  const blockNumber = reqBigint(rec['blockNumber'], `${what}.blockNumber`);
  const transactionHash = reqBytes32(rec['transactionHash'], `${what}.transactionHash`);
  return { blockNumber, transactionHash };
}

function reqLogArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw shapeError(`${what} (expected log array)`);
  return value;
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
  if (
    inspector === null ||
    typeof inspector !== 'object' ||
    inspector.config === undefined ||
    inspector.client === undefined ||
    typeof inspector.client.getLogs !== 'function' ||
    typeof inspector.client.getBlockNumber !== 'function'
  ) {
    throw new ConfigurationError('getSpendSettlement expects a GasPassInspector.');
  }
  const rawPaymaster = inspector.config.paymasterAddress;
  if (rawPaymaster === undefined) return null;
  const paymaster = assertAddress(rawPaymaster, 'paymasterAddress');
  const from = fromBlock ?? reqBigint(await inspector.client.getBlockNumber(), 'currentBlock');
  const logs = reqLogArray(
    await inspector.client.getLogs({
      address: paymaster,
      event: SPEND_SETTLED_EVENT,
      args: { userOpHash: hash },
      fromBlock: from,
      toBlock: toBlock ?? 'latest',
    }),
    'SpendSettled logs',
  );
  if (logs.length === 0) return null;
  // Round 21: parse EVERY matching log. The real paymaster settles a
  // UserOp exactly once (settled guard), so two distinct settlements
  // for one hash are contradictory evidence (reorg/foreign emitter) —
  // silently returning the first hid the contradiction. Byte-identical
  // RPC duplicates dedupe; anything else refuses.
  let found: SpendSettlement | null = null;
  let foundKey = '';
  for (const log of logs) {
    const { blockNumber, transactionHash } = reqMinedLog(log, 'SpendSettled log', paymaster);
    if (blockNumber < from || (toBlock !== undefined && blockNumber > toBlock)) {
      throw shapeError(
        `SpendSettled.blockNumber (${blockNumber.toString()} outside scanned range)`,
      );
    }
    const args = reqRecord((log as Record<string, unknown>)['args'], 'SpendSettled');
    const modeIndex = reqNumber(args['mode'], 'SpendSettled.mode');
    const mode = POST_OP_MODES[modeIndex];
    if (mode === undefined) {
      throw shapeError(`SpendSettled.mode (unknown PostOpMode ${modeIndex})`);
    }
    const settledHash = reqBytes32(args['userOpHash'], 'SpendSettled.userOpHash');
    if (settledHash.toLowerCase() !== hash.toLowerCase()) {
      throw shapeError('SpendSettled.userOpHash (log does not match the requested hash)');
    }
    const settlement: SpendSettlement = {
      policyId: reqBytes32(args['policyId'], 'SpendSettled.policyId'),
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
      blockNumber,
    };
    // Finding 1 invariant, now enforced (Round 21): a split that does
    // not sum to actual + reserve cannot be a GasPass settlement.
    // Surfacing it with settlementFound=true let waitForUserOperation
    // attach unreconciled portions as fact.
    if (
      settlement.streamPortion + settlement.basePortion !==
      settlement.actualGasCost + settlement.postOpGasReserveCost
    ) {
      throw shapeError(
        'SpendSettled split (streamPortion + basePortion != actualGasCost + postOpGasReserveCost; not a reconciled GasPass settlement)',
      );
    }
    const key = [
      settlement.policyId.toLowerCase(),
      settlement.user.toLowerCase(),
      mode,
      settlement.actualGasCost.toString(),
      settlement.streamPortion.toString(),
      settlement.basePortion.toString(),
      settlement.postOpGasReserveCost.toString(),
      blockNumber.toString(),
      transactionHash.toLowerCase(),
    ].join('|');
    if (found === null) {
      found = settlement;
      foundKey = key;
    } else if (key !== foundKey) {
      throw shapeError(
        'SpendSettled (multiple distinct settlements for one userOpHash; contradictory evidence refused)',
      );
    }
  }
  return found;
}

function withSettlement(
  base: SponsoredTransactionStatus,
  settlement: SpendSettlement | null,
): SponsoredTransactionStatus {
  if (settlement === null) return { ...base, settlementFound: false };
  // Round 21: a settlement for a different user than the included
  // op's sender is contradictory evidence, not this op's split.
  if (
    base.sender !== null &&
    settlement.user.toLowerCase() !== base.sender.toLowerCase()
  ) {
    throw shapeError('SpendSettled.user (settlement user does not match UserOperationEvent sender)');
  }
  if (settlement.userOpHash.toLowerCase() !== base.userOpHash.toLowerCase()) {
    throw shapeError('SpendSettled.userOpHash (settlement does not match included op)');
  }
  // Mode/success contradiction (deep hunt): opSucceeded over a
  // reverted op (or opReverted/postOpReverted over a successful
  // one) is foreign evidence, not this op's settlement.
  if (
    base.success !== null &&
    ((settlement.mode === 'opSucceeded') !== base.success)
  ) {
    throw shapeError(
      `SpendSettled.mode (mode ${settlement.mode} contradicts UserOperationEvent success=${base.success})`,
    );
  }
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
  const entryPoint = assertAddress(inspector.config.entryPointAddress, 'entryPointAddress');
  const fromBlock =
    fromBlockOption ?? reqBigint(await inspector.client.getBlockNumber(), 'currentBlock');
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const logs = reqLogArray(
      await inspector.client.getLogs({
        address: entryPoint,
        event: USER_OPERATION_EVENT,
        args: { userOpHash },
        fromBlock,
        toBlock: 'latest',
      }),
      'UserOperationEvent logs',
    );
    if (logs.length > 0) {
      // Round 21: parse every matching log. Inclusion evidence must
      // name THIS hash, come from the EntryPoint, be mined (not
      // pending/removed), and carry uint256 fields. Two distinct
      // inclusions for one hash are contradictory (reorg/foreign
      // emitter); identical RPC duplicates dedupe.
      let included: SponsoredTransactionStatus | null = null;
      let includedKey = '';
      let eventPaymaster: Address | null = null;
      for (const log of logs) {
        const { blockNumber, transactionHash } = reqMinedLog(
          log,
          'UserOperationEvent log',
          entryPoint,
        );
        if (blockNumber < fromBlock) {
          throw shapeError(
            `UserOperationEvent.blockNumber (${blockNumber.toString()} before scanned fromBlock)`,
          );
        }
        const args = reqRecord(
          (log as Record<string, unknown>)['args'],
          'UserOperationEvent',
        );
        const eventHash = reqBytes32(args['userOpHash'], 'UserOperationEvent.userOpHash');
        if (eventHash.toLowerCase() !== userOpHash.toLowerCase()) {
          throw shapeError(
            'UserOperationEvent.userOpHash (log does not match the requested hash)',
          );
        }
        const sender = reqAddress(args['sender'], 'UserOperationEvent.sender');
        const paymaster = reqAddress(args['paymaster'], 'UserOperationEvent.paymaster');
        const nonce = reqBigint(args['nonce'], 'UserOperationEvent.nonce');
        const success = reqBoolean(args['success'], 'UserOperationEvent.success');
        const actualGasCost = reqBigint(
          args['actualGasCost'],
          'UserOperationEvent.actualGasCost',
        );
        const actualGasUsed = reqBigint(
          args['actualGasUsed'],
          'UserOperationEvent.actualGasUsed',
        );
        const key = [
          sender.toLowerCase(),
          paymaster.toLowerCase(),
          nonce.toString(),
          String(success),
          actualGasCost.toString(),
          actualGasUsed.toString(),
          blockNumber.toString(),
          transactionHash.toLowerCase(),
        ].join('|');
        if (included === null) {
          eventPaymaster = paymaster;
          includedKey = key;
          included = {
            status: 'included',
            userOpHash,
            sender,
            nonce,
            success,
            actualGasCost,
            actualGasUsed,
            transactionHash,
            blockNumber,
            settlementMode: null,
            streamPortion: null,
            basePortion: null,
            postOpGasReserveCost: null,
            settlementFound: false,
            receipt: null,
          };
        } else if (key !== includedKey) {
          throw shapeError(
            'UserOperationEvent (multiple distinct inclusions for one userOpHash; contradictory evidence refused)',
          );
        }
      }
      const base = included as SponsoredTransactionStatus;
      // Only attach a GasPass settlement when the EntryPoint says
      // THIS paymaster sponsored the op; otherwise a same-hash
      // settlement record would be foreign evidence.
      const configured = inspector.config.paymasterAddress;
      const settlement =
        configured !== undefined &&
        eventPaymaster !== null &&
        eventPaymaster.toLowerCase() === configured.toLowerCase()
          ? await getSpendSettlement(
              inspector,
              userOpHash,
              base.blockNumber as bigint,
              base.blockNumber as bigint,
            )
          : null;
      return withSettlement(base, settlement);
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
  // Round 21: unknown option keys (a typo'd timeoutMs) were silently
  // absorbed and the wait ran on defaults the caller never chose.
  if (options !== undefined) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw new ConfigurationError('waitForUserOperation options must be an object.');
    }
    for (const key of Object.keys(options)) {
      if (!['bundlerUrl', 'fromBlock', 'timeoutMs', 'pollIntervalMs'].includes(key)) {
        throw new ConfigurationError(`waitForUserOperation: unknown option "${key}".`);
      }
    }
  }
  assertBlockRange(options?.fromBlock, undefined);
  const bundlerUrl =
    options?.bundlerUrl === undefined
      ? inspector.config.bundlerUrl
      : assertHttpUrl(options.bundlerUrl, 'bundlerUrl');
  const timeoutMs = options?.timeoutMs === undefined ? inspector.config.pollTimeoutMs : options.timeoutMs;
  const pollMs = options?.pollIntervalMs === undefined ? inspector.config.pollIntervalMs : options.pollIntervalMs;
  // Integer validation (Phase 8.5.84, S2): NaN passed a `<= 0` check
  // and spun forever on a NaN deadline with a 1 ms busy-poll.
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > MAX_TIMER_TIMEOUT_MS ||
    !Number.isSafeInteger(pollMs) ||
    pollMs <= 0 ||
    pollMs > MAX_TIMER_TIMEOUT_MS
  ) {
    // Upper bound (A-Z S1): pollMs feeds a platform timer, where a
    // delay above 2^31-1 is clamped to 1 ms by Node — the wait would
    // busy-poll instead of sleeping. Same bound as every other SDK
    // timeout option.
    throw new ConfigurationError(
      `timeoutMs and pollIntervalMs must be positive integers (ms) no greater than ${MAX_TIMER_TIMEOUT_MS}.`,
    );
  }
  if (bundlerUrl !== undefined) {
    return waitViaBundler(inspector, userOpHash, bundlerUrl, timeoutMs, pollMs);
  }
  return waitViaLogs(inspector, userOpHash, options?.fromBlock, timeoutMs, pollMs);
}

/** Rejection code used when a UserOp receipt wait times out (Sergeant 1's code). */
export const USEROP_RECEIPT_TIMEOUT_CODE = GasPassErrorCode.USEROP_RECEIPT_TIMEOUT;
