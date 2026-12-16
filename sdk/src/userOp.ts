/**
 * userOp.ts — building, signing, and submitting ERC-4337 v0.7 UserOps.
 *
 * Facts this module is built on (all verified in-repo, not assumed):
 * - The paymaster only accepts SimpleAccount-style account callData:
 *   `execute(address dest, uint256 value, bytes func)` (selector
 *   `0xb61d27f6`) or `executeBatch` (`0x47e1da2a`) — see
 *   contracts/GasPassPaymaster.sol `_extractCalls`. Any other shape
 *   reverts `UnknownExecutionShape`. This module builds `execute(...)`.
 * - `paymasterAndData` layout (v0.7, 116 bytes total — Phase 8.3, R1):
 *   `[0:20] paymaster address`, `[20:36] pmVerificationGasLimit
 *   (uint128)`, `[36:52] pmPostOpGasLimit (uint128)`, `[52:116]
 *   paymasterData = abi.encode(bytes32 policyId, uint48 validUntil)`
 *   — see `GasPassPaymaster._parseUserOp`
 *   (`PAYMASTER_AND_DATA_LENGTH = 116`). The 84-byte legacy layout
 *   (`abi.encode(policyId)` only) is NOT emitted by this SDK: legacy
 *   ops anchor `validUntil` at `block.timestamp + validityWindow`
 *   on-chain and are safe-mode-incompatible by design, so the SDK
 *   always supplies the anchor itself. The anchor is
 *   `validUntil = chainNow + validityWindowSeconds` (default 900 s,
 *   config `validityWindowSeconds`, 60..3600), where `chainNow` is
 *   the latest block timestamp — the EntryPoint enforces `validUntil`
 *   against chain time (AA32), so anchoring to chain time (not the
 *   local wall clock) keeps a skewed local clock from producing an
 *   already-expired or over-long anchor. The paymaster clamps the
 *   anchor down to every stored expiry (policy / auth / token /
 *   stream end); the anchor bounds the validation→inclusion window,
 *   it is not itself an expiry.
 * - The userOpHash is the ERC-4337 v0.7 EIP-712-style hash, computed by
 *   viem's `getUserOperationHash` against the canonical EntryPoint.
 * - Signing default: the wallet signs the RAW userOpHash (no EIP-191
 *   prefix), which is what a SimpleAccount-style ECDSA account verifies
 *   in `validateUserOp`. Accounts with a different scheme override via
 *   config `signUserOp`.
 * - Pharos charges by gas_limit, not gas used: the SDK uses the bundler's
 *   estimates verbatim and NEVER pads them. A padded limit is sponsor
 *   money spent for nothing (ARCHITECTURE.md §2.3). The ONE exception is
 *   the paymaster gas floors (P0, Phase 8.2): bundler estimates below
 *   VALIDATION_GAS_FLOOR 300k / POST_OP_GAS_FLOOR 650k are clamped UP to
 *   the floors, because the paymaster rejects anything below them — that
 *   is meeting a mandatory minimum, not padding above the true cost.
 */
import {
  concat,
  encodeFunctionData,
  isHex,
  pad,
  slice,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { getCode } from 'viem/actions';
import { entryPoint07Abi, getUserOperationHash, type PackedUserOperation } from 'viem/account-abstraction';
import type { ResolvedGasPassConfig } from './config.js';
import {
  MAX_VALIDITY_WINDOW_SECONDS,
  MIN_VALIDITY_WINDOW_SECONDS,
  PAYMASTER_POST_OP_GAS_FLOOR,
  PAYMASTER_VERIFICATION_GAS_FLOOR,
} from './config.js';
import { BundlerClient, type BundlerUserOperation } from './bundler.js';
import { gasPassRegistryAbi } from './abis.generated.js';
import {
  ConfigurationError,
  decodeSponsorshipError,
  GasBoundExceededError,
  MaxSpendPerTxExceededError,
  UserOpRevertedError,
} from './errors.js';
import {
  MAX_UINT128,
  MAX_UINT256,
  assertBytes32,
  assertNonZeroBytes32,
  assertExecuteCall,
  assertHex,
  assertNonNegativeBigint,
  assertNonZeroAddress,
  type ExecuteCall,
} from './validation.js';

/**
 * Worst-case sponsorship cost (wei) for a UserOp — the exact figure the
 * paymaster enforces (`_checkGasBoundAndCost`, GasPassPaymaster.sol)
 * and the amount a pre-reservation must commit.
 *
 * `worstCaseCost = max(maxCost, fullCost)` on-chain, where `maxCost`
 * is the EntryPoint's required prefund
 * (`_getRequiredPrefund`, @account-abstraction/contracts EntryPoint.sol:
 * `(verificationGasLimit + callGasLimit + paymasterVerificationGasLimit
 * + paymasterPostOpGasLimit + preVerificationGas) * maxFeePerGas`)
 * and `fullCost` is the paymaster's identical computation — so the two
 * are equal and the worst-case cost is exactly this product. No margin
 * is added: on Pharos the sponsor is charged by gas_limit, and the
 * reservation reconciles (`settle()`) against the actual settled cost.
 */
export function computeWorstCaseCost(op: {
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
  maxFeePerGas: bigint;
}): bigint {
  // Phase 8.5.84 (S2): reject negative/non-bigint inputs instead of
  // returning a negative "worst case" a reservation could commit.
  for (const field of [
    'callGasLimit',
    'verificationGasLimit',
    'preVerificationGas',
    'paymasterVerificationGasLimit',
    'paymasterPostOpGasLimit',
    'maxFeePerGas',
  ] as const) {
    assertNonNegativeBigint(op?.[field], field);
  }
  return (
    (op.callGasLimit +
      op.verificationGasLimit +
      op.preVerificationGas +
      op.paymasterVerificationGasLimit +
      op.paymasterPostOpGasLimit) *
    op.maxFeePerGas
  );
}

/**
 * Pre-reservation hooks for the sponsored-call flow (ERC-7562 R8).
 * The reservation client (reservation.ts) implements these; userOp.ts
 * only defines the interface so the two modules do not import each
 * other. All three are best-effort except `reserve`: a failed reserve
 * aborts the submission (fail-closed — submitting unreserved after a
 * configured reservation failed would silently drop the race
 * protection), while `markValidated` / `markFailed` failures after the
 * op is already submitted must never fail the call (the reservation
 * still settles, or expires and is swept).
 */
export interface PreReservationHooks {
  /** Commit worst-case quota for this UserOp hash, mined before submission. Throws on failure. */
  reserve: (args: { userOpHash: Hex; worstCaseCost: bigint }) => Promise<void>;
  /** Record that the op passed bundler simulation (Pending → Reserved). Best-effort. */
  markValidated: (userOpHash: Hex) => Promise<void>;
  /** Free a reservation that will never settle (op abandoned). Best-effort. */
  markFailed: (userOpHash: Hex, reason: string) => Promise<void>;
}

/** SimpleAccount-style `execute(address,uint256,bytes)` — the only single-call shape the paymaster accepts. */
const simpleAccountExecuteAbi = [
  {
    type: 'function',
    name: 'execute',
    inputs: [
      { name: 'dest', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'func', type: 'bytes' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
] as const;

/** Dummy 65-byte signature used only for gas estimation (replaced before submission). */
const DUMMY_SIGNATURE = ('0x' + '00'.repeat(65)) as Hex;

/** The UserOp fields the bundler needs, before signing. */
export interface UnsignedUserOperation {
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
  paymaster: Address;
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
  paymasterData: Hex;
  signature: Hex;
}

export interface ExecuteResult {
  /** The UserOp hash (also the bundler's lookup key). */
  userOpHash: Hex;
  /** The signed UserOp as submitted. */
  userOp: BundlerUserOperation;
  /** The on-chain receipt for the UserOp. */
  receipt: import('./bundler.js').UserOperationReceipt;
  /** The bundle transaction hash that included the UserOp. */
  transactionHash: Hex;
}

/**
 * Encode `paymasterAndData` for the GasPass paymaster (116 bytes,
 * Phase 8.3, R1): paymaster ++ pmVerificationGasLimit (uint128) ++
 * pmPostOpGasLimit (uint128) ++ abi.encode(policyId, validUntil).
 * Anything else reverts `InvalidPaymasterData` in the paymaster.
 * The 84-byte legacy layout is never produced here.
 */
export function encodePaymasterAndData(
  paymaster: Address,
  paymasterVerificationGasLimit: bigint,
  paymasterPostOpGasLimit: bigint,
  policyId: Hex,
  validUntil: bigint,
): Hex {
  assertNonZeroAddress(paymaster, 'paymaster');
  for (const [name, value] of [
    ['paymasterVerificationGasLimit', paymasterVerificationGasLimit],
    ['paymasterPostOpGasLimit', paymasterPostOpGasLimit],
  ] as const) {
    assertNonNegativeBigint(value, name);
    if (value > MAX_UINT128) {
      throw new ConfigurationError(`${name} exceeds uint128 (the packed paymasterAndData field), got: ${value.toString()}.`);
    }
  }
  return concat([
    paymaster,
    pad(toHex(paymasterVerificationGasLimit), { size: 16 }),
    pad(toHex(paymasterPostOpGasLimit), { size: 16 }),
    encodePaymasterData(policyId, validUntil),
  ]);
}

/** Largest value that fits the contract's `uint48 validUntil` field. */
export const MAX_VALID_UNTIL = (1n << 48n) - 1n;

/**
 * The `validUntil` anchor for a UserOp (Phase 8.3, R1):
 * `chainNow + validityWindowSeconds`. `chainNow` is the latest block
 * timestamp (chain time — the clock the EntryPoint enforces `validUntil`
 * against, AA32). The window is validated here as well as at init()
 * so a direct caller cannot smuggle in a sub-60 s anchor (bundlers
 * reject it as expiring too soon) or an over-long one. Throws
 * {@link ConfigurationError} on an out-of-range window or a
 * `validUntil` that would not fit `uint48`.
 */
export function computeValidUntil(nowSeconds: bigint, validityWindowSeconds: number): bigint {
  assertNonNegativeBigint(nowSeconds, 'nowSeconds');
  if (
    !Number.isInteger(validityWindowSeconds) ||
    validityWindowSeconds < MIN_VALIDITY_WINDOW_SECONDS ||
    validityWindowSeconds > MAX_VALIDITY_WINDOW_SECONDS
  ) {
    throw new ConfigurationError(
      `validityWindowSeconds must be an integer in ${MIN_VALIDITY_WINDOW_SECONDS}..${MAX_VALIDITY_WINDOW_SECONDS} (paymaster deploy bounds, GasPassPaymaster.sol), got: ${typeof validityWindowSeconds === 'number' ? String(validityWindowSeconds) : typeof validityWindowSeconds}.`,
    );
  }
  const validUntil = nowSeconds + BigInt(validityWindowSeconds);
  if (validUntil < 0n || validUntil > MAX_VALID_UNTIL) {
    throw new ConfigurationError(
      `validUntil ${validUntil} does not fit uint48 (contract field in abi.encode(policyId, validUntil)).`,
    );
  }
  return validUntil;
}

/**
 * The `paymasterData` half: `abi.encode(bytes32 policyId, uint48
 * validUntil)` (64 bytes). This is byte-for-byte what the
 * paymaster's `_parseUserOp` decodes (`abi.decode(data[52:], (bytes32,
 * uint48))`): `policyId` occupies bytes [52:84] of
 * `paymasterAndData` and the `validUntil` word occupies [84:116]
 * (the uint48 itself is right-aligned in that word, i.e. bytes
 * [108:116]; the leading 24 bytes are zero padding — exactly as
 * `abi.encode` produces it).
 */
export function encodePaymasterData(policyId: Hex, validUntil: bigint): Hex {
  const validPolicyId = assertNonZeroBytes32(policyId, 'policyId');
  // Non-bigint validUntil (bughunt 2026-12-12): a string slipped past
  // the range comparisons and viem toHex UTF-8-encoded it into the
  // word ('123' -> 0x313233) — a silently different anchor.
  if (typeof validUntil !== 'bigint' || validUntil < 0n) {
    throw new ConfigurationError(
      `validUntil must be a non-negative bigint (unix seconds), got: ${typeof validUntil === 'bigint' ? validUntil.toString() : typeof validUntil}.`,
    );
  }
  // Zero anchor (audit-fix S3): the paymaster rejects validUntil == 0
  // outright (GasPassPaymaster._parseUserOp, Phase 8.5 8.5-CRIT-1 —
  // 0 defeats every downward expiry clamp and the EntryPoint reads it
  // as "no expiry"). Encoding it here only deferred the failure to
  // an on-chain InvalidPaymasterData revert; refuse it at build time
  // like every other out-of-contract anchor.
  if (validUntil === 0n) {
    throw new ConfigurationError(
      'validUntil must not be 0: the paymaster rejects a zero anchor with InvalidPaymasterData (0 would defeat every expiry clamp); pass chainNow + validityWindowSeconds (see computeValidUntil).',
    );
  }
  if (validUntil > MAX_VALID_UNTIL) {
    throw new ConfigurationError(
      `validUntil ${validUntil} does not fit uint48 (contract field in abi.encode(policyId, validUntil)).`,
    );
  }
  return concat([validPolicyId, pad(toHex(validUntil), { size: 32 })]);
}

/**
 * Decode a 64-byte `paymasterData` half into its two fields — the
 * inverse of {@link encodePaymasterData}, mirroring the paymaster's
 * `_parseUserOp` (`abi.decode(data[52:], (bytes32, uint48))`).
 * Throws {@link ConfigurationError} on anything that is not exactly
 * 64 bytes (in particular a legacy 32-byte `abi.encode(policyId)`
 * value is rejected here — it carries no anchor).
 */
export function decodePaymasterData(paymasterData: Hex): { policyId: Hex; validUntil: bigint } {
  if (typeof paymasterData !== 'string' || !isHex(paymasterData) || paymasterData.length !== 2 + 64 * 2) {
    throw new ConfigurationError(
      `paymasterData must be exactly 64 bytes (abi.encode(policyId, validUntil)); got ${typeof paymasterData === 'string' ? `${Math.max(0, paymasterData.length / 2 - 1)} bytes` : typeof paymasterData}. A legacy 32-byte abi.encode(policyId) value carries no validUntil anchor and is not accepted.`,
    );
  }
  const validUntil = BigInt(slice(paymasterData, 32, 64));
  const policyId = slice(paymasterData, 0, 32);
  if (policyId.toLowerCase() === `0x${'00'.repeat(32)}`) {
    throw new ConfigurationError(
      'paymasterData policyId is zero; the registry assigns real policy IDs at creation, so this data cannot sponsor anything.',
    );
  }
  if (validUntil === 0n) {
    // Mirror encodePaymasterData: the paymaster rejects a zero
    // anchor with InvalidPaymasterData, so decoding one as valid
    // let packUserOperation rebuild an op that can never validate
    // (bug-hunt 2026-12-16 10:30).
    throw new ConfigurationError(
      'paymasterData validUntil is 0; the paymaster rejects a zero anchor with InvalidPaymasterData (0 would defeat every expiry clamp).',
    );
  }
  if (validUntil > MAX_VALID_UNTIL) {
    throw new ConfigurationError(
      `paymasterData validUntil ${validUntil.toString()} does not fit uint48 (contract field in abi.encode(policyId, validUntil)).`,
    );
  }
  return {
    policyId,
    validUntil,
  };
}

/**
 * Pack a signed bundler-form UserOp into the ERC-4337 v0.7
 * `PackedUserOperation` struct the EntryPoint's `handleOps` expects.
 *
 * Field packing (v0.7): `accountGasLimits` is
 * `verificationGasLimit (high 128) | callGasLimit (low 128)` and
 * `gasFees` is `maxPriorityFeePerGas (high 128) | maxFeePerGas (low
 * 128)`; `initCode` is `factory ++ factoryData` (or empty for a
 * deployed account); `paymasterAndData` is rebuilt with
 * {@link encodePaymasterAndData}, the single source of truth for the
 * 116-byte layout — never re-encoded by hand. The `validUntil`
 * anchor is decoded back out of `op.paymasterData` (64 bytes), so a
 * packed op always carries the same anchor the bundler-form op was
 * built with.
 *
 * This exists for the local direct-`handleOps` path (see
 * `sdk/examples/`): submitting without a bundler is a stopgap for local
 * development only (docs/BUNDLER.md §5.5), never the delivery path.
 */
export function packUserOperation(op: BundlerUserOperation): PackedUserOperation {
  // Phase 8.5.84 (S2): validate every field before packing. The old
  // code silently dropped factoryData when factory was absent,
  // accepted malformed addresses/signatures, and let >uint128 gas
  // values explode as raw viem errors.
  if (op === null || typeof op !== 'object') {
    throw new ConfigurationError('packUserOperation expects a BundlerUserOperation object.');
  }
  assertNonZeroAddress(op.sender, 'sender');
  assertNonZeroAddress(op.paymaster, 'paymaster');
  assertHex(op.callData, 'callData');
  assertHex(op.signature, 'signature');
  if (op.factory === undefined && op.factoryData !== undefined) {
    throw new ConfigurationError('factoryData was supplied without a factory address; refusing to silently drop it.');
  }
  if (op.factory !== undefined) {
    assertNonZeroAddress(op.factory, 'factory');
    if (op.factoryData !== undefined) assertHex(op.factoryData, 'factoryData');
  }
  const quantity = (value: Hex, name: string, max: bigint): bigint => {
    if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) {
      throw new ConfigurationError(`${name} must be a hex quantity (0x...), got: ${typeof value === 'string' ? value : typeof value}.`);
    }
    const parsed = BigInt(value);
    if (parsed > max) {
      throw new ConfigurationError(`${name} exceeds its packed field width, got: ${parsed.toString()}.`);
    }
    return parsed;
  };
  quantity(op.nonce, 'nonce', MAX_UINT256);
  // Impossible-op bounds (deep hunt): zero gas/fee, priority above
  // max fee, empty callData/signature packed into an op that can
  // never validate, instead of failing at pack time.
  if (typeof op.callData !== 'string' || op.callData.length < 10) {
    throw new ConfigurationError('callData must carry at least a 4-byte selector.');
  }
  if (typeof op.signature !== 'string' || op.signature.length < 4) {
    throw new ConfigurationError('signature must be non-empty hex.');
  }
  // Paymaster gas limits included (bug-hunt 2026-12-16 10:30): a
  // zero paymasterVerification/PostOp limit packs an op whose
  // validation/postOp can never run.
  for (const field of ['callGasLimit', 'verificationGasLimit', 'preVerificationGas', 'maxFeePerGas', 'paymasterVerificationGasLimit', 'paymasterPostOpGasLimit'] as const) {
    if (quantity(op[field], field, MAX_UINT128) === 0n) {
      throw new ConfigurationError(`${field} must be greater than 0.`);
    }
  }
  if (
    quantity(op.maxPriorityFeePerGas, 'maxPriorityFeePerGas', MAX_UINT128) >
    quantity(op.maxFeePerGas, 'maxFeePerGas', MAX_UINT128)
  ) {
    throw new ConfigurationError('maxPriorityFeePerGas must not exceed maxFeePerGas.');
  }
  for (const field of [
    'callGasLimit',
    'verificationGasLimit',
    'preVerificationGas',
    'maxFeePerGas',
    'maxPriorityFeePerGas',
    'paymasterVerificationGasLimit',
    'paymasterPostOpGasLimit',
  ] as const) {
    quantity(op[field], field, MAX_UINT128);
  }
  const { policyId, validUntil } = decodePaymasterData(op.paymasterData);
  return {
    sender: op.sender,
    nonce: BigInt(op.nonce),
    initCode:
      op.factory !== undefined ? concat([op.factory, op.factoryData ?? '0x']) : '0x',
    callData: op.callData,
    accountGasLimits: toHex(
      (BigInt(op.verificationGasLimit) << 128n) | BigInt(op.callGasLimit),
      { size: 32 },
    ),
    preVerificationGas: BigInt(op.preVerificationGas),
    gasFees: toHex(
      (BigInt(op.maxPriorityFeePerGas) << 128n) | BigInt(op.maxFeePerGas),
      { size: 32 },
    ),
    paymasterAndData: encodePaymasterAndData(
      op.paymaster,
      BigInt(op.paymasterVerificationGasLimit),
      BigInt(op.paymasterPostOpGasLimit),
      policyId,
      validUntil,
    ),
    signature: op.signature,
  };
}

function splitInitCode(initCode: Hex): { factory: Address; factoryData: Hex } {
  return {
    factory: slice(initCode, 0, 20) as Address,
    factoryData: slice(initCode, 20),
  };
}

function toBundlerUserOp(op: UnsignedUserOperation): BundlerUserOperation {
  return {
    sender: op.sender,
    nonce: toHex(op.nonce),
    ...(op.factory !== undefined ? { factory: op.factory } : {}),
    ...(op.factoryData !== undefined ? { factoryData: op.factoryData } : {}),
    callData: op.callData,
    callGasLimit: toHex(op.callGasLimit),
    verificationGasLimit: toHex(op.verificationGasLimit),
    preVerificationGas: toHex(op.preVerificationGas),
    maxFeePerGas: toHex(op.maxFeePerGas),
    maxPriorityFeePerGas: toHex(op.maxPriorityFeePerGas),
    paymaster: op.paymaster,
    paymasterVerificationGasLimit: toHex(op.paymasterVerificationGasLimit),
    paymasterPostOpGasLimit: toHex(op.paymasterPostOpGasLimit),
    paymasterData: op.paymasterData,
    signature: op.signature,
  };
}

/** The signed UserOp as the bundler (or a direct `handleOps` caller) submits it. */
export interface SignedUserOperation {
  /** The UserOp hash (also the bundler's lookup key). */
  userOpHash: Hex;
  /** The signed UserOp in bundler JSON form. */
  userOp: BundlerUserOperation;
}

/**
 * Pre-sign policy-cap check (Phase 8.4 follow-up, F-SDK-EST-1).
 *
 * Reads the stored policy from the registry and rejects the op before
 * signing when its FINAL declared limits exceed the policy bounds the
 * paymaster enforces at validation (checks 7–8):
 * - total declared gas (`callGasLimit + verificationGasLimit +
 *   preVerificationGas`) > `maxGasPerTx` → {@link GasBoundExceededError};
 * - worst-case cost (`computeWorstCaseCost`) > `maxSpendPerTx`
 *   (`maxSpendPerTx == 0` means unlimited, mirroring the paymaster's
 *   `_checkSpending`) → {@link MaxSpendPerTxExceededError}.
 * Per-component caps (maxCallGasLimit, ...) are NOT checked here —
 * validation still enforces them; this check covers the two bounds the
 * audit finding names. A policy-read failure throws (fail-closed).
 */
export async function assertWithinPolicyCaps(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  op: UnsignedUserOperation,
): Promise<void> {
  let policy: { maxGasPerTx?: unknown; maxSpendPerTx?: unknown };
  try {
    policy = (await publicClient.readContract({
      address: cfg.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'getPolicy',
      args: [cfg.policyId],
    })) as { maxGasPerTx?: unknown; maxSpendPerTx?: unknown };
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  const maxGasPerTx = typeof policy.maxGasPerTx === 'bigint' ? policy.maxGasPerTx : undefined;
  const maxSpendPerTx = typeof policy.maxSpendPerTx === 'bigint' ? policy.maxSpendPerTx : undefined;
  if (maxGasPerTx === undefined || maxSpendPerTx === undefined) {
    throw new ConfigurationError(
      `Could not read maxGasPerTx / maxSpendPerTx for policy ${cfg.policyId} from the registry at ${cfg.registryAddress} (getPolicy returned no usable caps). Refusing to sign an op against an unverified policy.`,
    );
  }
  const totalGasLimit = op.callGasLimit + op.verificationGasLimit + op.preVerificationGas;
  if (totalGasLimit > maxGasPerTx) {
    throw new GasBoundExceededError(
      `Total declared gas limit ${totalGasLimit.toString()} exceeds the policy's maxGasPerTx ${maxGasPerTx.toString()}. On Pharos the sponsor is charged by gas_limit, so the bound is enforced on declared limits.`,
      { details: { totalGasLimit, maxGasPerTx } },
    );
  }
  const worstCaseCost = computeWorstCaseCost(op);
  if (maxSpendPerTx !== 0n && worstCaseCost > maxSpendPerTx) {
    throw new MaxSpendPerTxExceededError(
      `Worst-case cost ${worstCaseCost.toString()} wei exceeds the policy's maxSpendPerTx ${maxSpendPerTx.toString()} wei.`,
      { details: { worstCaseCost, maxSpendPerTx } },
    );
  }
}

/**
 * Build (but do NOT sign) a sponsored UserOp for one call.
 *
 * Steps 1–4 of the sponsored-call flow: validate the call, build the
 * SimpleAccount `execute` callData, fetch nonce + fees, fill gas limits
 * (bundler estimate or the configured fixed limits — never padded, the
 * sponsor is charged by gas_limit on Pharos). Also computes the
 * `userOpHash`: in ERC-4337 v0.7 the hash excludes the signature, so it
 * is final before signing — which is what lets the caller pre-reserve
 * quota against this hash (R8) before the op is signed and submitted.
 *
 * `bundler` is only needed when gas limits must be estimated (i.e. the
 * config does not set all of `gasLimits` plus the two paymaster gas
 * limits). With fully explicit gas limits, no bundler is needed at all.
 *
 * The op's `paymasterData` is the 116-byte format (Phase 8.3, R1):
 * `abi.encode(policyId, validUntil)` with
 * `validUntil = chainNow + cfg.validityWindowSeconds`, set before the
 * hash is computed and never changed afterwards — so a pre-reservation
 * against the returned `userOpHash` always commits against the final
 * paymasterData.
 */
export async function buildUnsignedUserOp(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  // Kept in the signature for API symmetry with signUserOperation;
  // building the unsigned op needs no signer (see docblock above).
  _walletClient: WalletClient,
  call: unknown,
  bundler?: BundlerClient,
): Promise<{ op: UnsignedUserOperation; userOpHash: Hex }> {
  const validCall: ExecuteCall = assertExecuteCall(call);

  // --- 1. Account callData: SimpleAccount execute(to, value, data). ---
  const callData = encodeFunctionData({
    abi: simpleAccountExecuteAbi,
    functionName: 'execute',
    args: [validCall.to, validCall.value, validCall.data],
  });

  // --- 2. Nonce + fees + chain time from the chain (viem, canonical EntryPoint ABI). ---
  // Chain time (latest block timestamp) is fetched here because the
  // `validUntil` anchor is computed from it (Phase 8.3, R1): the
  // EntryPoint enforces `validUntil` against chain time (AA32), so
  // anchoring to chain time — not the local wall clock — keeps a
  // skewed local clock from producing an already-expired or over-long
  // anchor. The anchor is set once, below, before the userOpHash is
  // computed (step 5) and before any reservation commits against that
  // hash — `paymasterData` is never mutated after this point.
  let nonce: bigint;
  let maxFeePerGas: bigint;
  let maxPriorityFeePerGas: bigint;
  let chainNowSeconds: bigint;
  try {
    const [fetchedNonce, fees, latestBlock] = await Promise.all([
      publicClient.readContract({
        address: cfg.entryPointAddress,
        abi: entryPoint07Abi,
        functionName: 'getNonce',
        args: [cfg.accountAddress, 0n],
      }),
      publicClient.estimateFeesPerGas(),
      publicClient.getBlock({ blockTag: 'latest' }),
    ]);
    nonce = fetchedNonce;
    chainNowSeconds = latestBlock.timestamp;
    // Pharos supports EIP-1559, but viem types the fee fields as
    // possibly undefined (legacy fallback) — fall back to gasPrice.
    if (fees.maxFeePerGas === undefined || fees.maxPriorityFeePerGas === undefined) {
      const gasPrice = await publicClient.getGasPrice();
      maxFeePerGas = gasPrice;
      maxPriorityFeePerGas = 0n;
    } else {
      maxFeePerGas = fees.maxFeePerGas;
      maxPriorityFeePerGas = fees.maxPriorityFeePerGas;
    }
  } catch (err) {
    throw decodeSponsorshipError(err);
  }

  // Fee sanity (Phase 8.5.84, S2): a malformed/hostile RPC fee answer
  // (priority above max, or above the uint128 packed field) must fail
  // typed here, not as a bundler rejection after a reservation.
  if (
    typeof maxFeePerGas !== 'bigint' ||
    typeof maxPriorityFeePerGas !== 'bigint' ||
    maxFeePerGas < 0n ||
    maxPriorityFeePerGas < 0n ||
    maxPriorityFeePerGas > maxFeePerGas ||
    maxFeePerGas > MAX_UINT128
  ) {
    throw new ConfigurationError(
      `RPC returned implausible fees (maxFeePerGas ${String(maxFeePerGas)}, maxPriorityFeePerGas ${String(maxPriorityFeePerGas)}); refusing to build an op against them.`,
    );
  }
  if (typeof nonce !== 'bigint' || nonce < 0n || nonce > MAX_UINT256) {
    throw new ConfigurationError(`EntryPoint returned an implausible nonce (${String(nonce)}).`);
  }

  // --- 3. Assemble the unsigned UserOp (estimation placeholders first). ---
  // If initCode is configured but the account is ALREADY deployed, drop
  // it: re-sending initCode makes the EntryPoint revert the whole
  // UserOp with AA10 ("sender already constructed"), so a client that
  // always sends initCode could only ever submit ONE UserOp per
  // account. One extra eth_call per build when initCode is configured.
  let factoryParts =
    cfg.initCode !== undefined ? splitInitCode(cfg.initCode) : { factory: undefined, factoryData: undefined };
  if (factoryParts.factory !== undefined) {
    try {
      const code = await getCode(publicClient, { address: cfg.accountAddress });
      if (code !== undefined && code !== '0x' && !/^0x(?:[0-9a-fA-F]{2})+$/.test(code)) {
        // Malformed hex is not bytecode (S2 hunt; non-hex added
        // bug-hunt 2026-12-16 10:30 — '0xZZ' has even length): a
        // malformed RPC answer must not read as "already deployed"
        // and silently drop the initCode the account needs to exist.
        throw new ConfigurationError(
          `eth_getCode for account ${cfg.accountAddress} returned malformed hex; refusing to decide initCode from it.`,
        );
      }
      if (code !== undefined && code !== '0x') {
        factoryParts = { factory: undefined, factoryData: undefined };
      }
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }

  const op: UnsignedUserOperation = {
    sender: cfg.accountAddress,
    nonce,
    ...(factoryParts.factory !== undefined ? { factory: factoryParts.factory } : {}),
    ...(factoryParts.factoryData !== undefined ? { factoryData: factoryParts.factoryData } : {}),
    callData,
    // Placeholders replaced by the bundler estimate below (or config).
    callGasLimit: cfg.gasLimits?.callGasLimit ?? 0n,
    verificationGasLimit: cfg.gasLimits?.verificationGasLimit ?? 0n,
    preVerificationGas: cfg.gasLimits?.preVerificationGas ?? 0n,
    maxFeePerGas,
    maxPriorityFeePerGas,
    paymaster: cfg.paymasterAddress,
    // 0n = "fill from the bundler estimate" (or the fallback below).
    paymasterVerificationGasLimit: cfg.paymasterVerificationGasLimit ?? 0n,
    paymasterPostOpGasLimit: cfg.paymasterPostOpGasLimit ?? 0n,
    // 116-byte format (Phase 8.3, R1): abi.encode(policyId,
    // validUntil) with validUntil = chainNow + validityWindowSeconds
    // (default 900 s). Set once here; the gas-estimation step below
    // mutates only the gas limits, never paymasterData — so the
    // userOpHash computed in step 5 is final over the final
    // paymasterData, which is what the pre-reservation (R8) commits
    // against in executeSponsoredCall.
    paymasterData: encodePaymasterData(
      cfg.policyId,
      computeValidUntil(chainNowSeconds, cfg.validityWindowSeconds),
    ),
    signature: DUMMY_SIGNATURE,
  };

  // --- 4. Gas limits: bundler estimate, or the configured fixed limits. ---
  const needsEstimate =
    cfg.gasLimits?.callGasLimit === undefined ||
    cfg.gasLimits.verificationGasLimit === undefined ||
    cfg.gasLimits.preVerificationGas === undefined ||
    op.paymasterVerificationGasLimit === 0n ||
    op.paymasterPostOpGasLimit === 0n;
  if (needsEstimate) {
    if (bundler === undefined) {
      throw new ConfigurationError(
        'Cannot estimate gas limits without a bundler: set explicit gasLimits in the config (callGasLimit, verificationGasLimit, preVerificationGas, plus paymasterVerificationGasLimit / paymasterPostOpGasLimit) or pass a BundlerClient to buildSignedUserOp.',
      );
    }
    try {
      // The estimation request itself needs nonzero paymaster limits, so
      // substitute the FLOORS there (P0, Phase 8.2): the paymaster
      // rejects anything below VALIDATION_GAS_FLOOR 300k /
      // POST_OP_GAS_FLOOR 650k at validation, so an estimation request
      // carrying the old 100k/50k placeholders reverted
      // PmVerificationGasTooLow(100000, 300000) before anything was
      // signed. The op keeps 0n ("unset") markers so the estimate can
      // still fill them below.
      const estimateRequest: UnsignedUserOperation = {
        ...op,
        paymasterVerificationGasLimit:
          op.paymasterVerificationGasLimit === 0n
            ? PAYMASTER_VERIFICATION_GAS_FLOOR
            : op.paymasterVerificationGasLimit,
        paymasterPostOpGasLimit:
          op.paymasterPostOpGasLimit === 0n ? PAYMASTER_POST_OP_GAS_FLOOR : op.paymasterPostOpGasLimit,
      };
      const estimated = await bundler.estimateUserOperationGas(
        toBundlerUserOp(estimateRequest),
        cfg.entryPointAddress,
      );
      // No padding: on Pharos the sponsor pays the full declared limit.
      if (cfg.gasLimits?.callGasLimit === undefined) op.callGasLimit = estimated.callGasLimit;
      if (cfg.gasLimits?.verificationGasLimit === undefined) op.verificationGasLimit = estimated.verificationGasLimit;
      if (cfg.gasLimits?.preVerificationGas === undefined) op.preVerificationGas = estimated.preVerificationGas;
      if (op.paymasterVerificationGasLimit === 0n) {
        op.paymasterVerificationGasLimit = estimated.paymasterVerificationGasLimit;
      }
      if (op.paymasterPostOpGasLimit === 0n) {
        op.paymasterPostOpGasLimit = estimated.paymasterPostOpGasLimit;
      }
      // Clamp the bundler's answer UP to the paymaster floors (P0).
      // This is a legal-minimum correction, not padding: the paymaster
      // REQUIRES >= floor, and the Pharos "never pad" rule prohibits
      // padding ABOVE the true cost, not meeting a mandatory minimum.
      // Clamping up increases the declared limit (and therefore the
      // sponsor's charge-by-limit exposure) by at most
      // floor - estimate; the alternative — submitting below-floor —
      // is a guaranteed revert. Above-floor estimates pass through
      // verbatim. Explicitly configured values were already validated
      // >= floor at init(), so clamping is a no-op for them.
      if (op.paymasterVerificationGasLimit < PAYMASTER_VERIFICATION_GAS_FLOOR) {
        op.paymasterVerificationGasLimit = PAYMASTER_VERIFICATION_GAS_FLOOR;
      }
      if (op.paymasterPostOpGasLimit < PAYMASTER_POST_OP_GAS_FLOOR) {
        op.paymasterPostOpGasLimit = PAYMASTER_POST_OP_GAS_FLOOR;
      }
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }
  // Final fallbacks if the bundler estimated nothing for the paymaster fields.
  // P0: the floors, not the old 100k/50k placeholders.
  if (op.paymasterVerificationGasLimit === 0n) op.paymasterVerificationGasLimit = PAYMASTER_VERIFICATION_GAS_FLOOR;
  if (op.paymasterPostOpGasLimit === 0n) op.paymasterPostOpGasLimit = PAYMASTER_POST_OP_GAS_FLOOR;

  // --- 4b. Pre-sign cap check (Phase 8.4 follow-up, F-SDK-EST-1). ---
  // The paymaster enforces the policy's maxGasPerTx / maxSpendPerTx at
  // validation (checks 7-8) — but until now the SDK copied the
  // bundler's estimates verbatim, signed, reserved, and only learned
  // the op was over-cap when validation rejected it. Check the same
  // two bounds here, against the stored policy, BEFORE the hash is
  // computed (step 5) — so an over-cap op fails before signing and
  // before any pre-reservation commits quota on-chain. This mirrors
  // the advisory `evaluateSponsorship` checks (inspection.ts) and the
  // paymaster's own bounds exactly: total declared gas
  // (call + verification + preVerification) <= maxGasPerTx, and
  // worst-case cost <= maxSpendPerTx (0 = unlimited, per the
  // paymaster's `_checkSpending`). A policy-read failure throws
  // (fail-closed): an op must never be signed against an unverified
  // policy. This is defence-in-depth only — the CONTRACT remains the
  // enforcement point; a direct build + manual submission still fails
  // at validation.
  // Final gas-limit sanity regardless of source (config, estimate, or
  // a hand-built cfg bypassing resolveConfig) — Phase 8.5.84, S2.
  if (op.callGasLimit === 0n || op.verificationGasLimit === 0n) {
    throw new ConfigurationError(
      `Refusing to sign an op with zero ${op.callGasLimit === 0n ? 'callGasLimit' : 'verificationGasLimit'}; it can never execute.`,
    );
  }
  for (const field of [
    'callGasLimit',
    'verificationGasLimit',
    'preVerificationGas',
    'paymasterVerificationGasLimit',
    'paymasterPostOpGasLimit',
  ] as const) {
    if (op[field] < 0n || op[field] > MAX_UINT128) {
      throw new ConfigurationError(`${field} ${op[field].toString()} is outside the uint128 packed field.`);
    }
  }

  await assertWithinPolicyCaps(cfg, publicClient, op);

  // --- 5. Compute the userOpHash (v0.7: the signature is excluded from
  // the hash, so this is final before signing). ---
  let userOpHash: Hex;
  try {
    userOpHash = getUserOperationHash({
      chainId: cfg.chainId,
      entryPointAddress: cfg.entryPointAddress,
      entryPointVersion: '0.7',
      userOperation: {
        sender: op.sender,
        nonce: op.nonce,
        ...(op.factory !== undefined ? { factory: op.factory, factoryData: op.factoryData ?? '0x' } : {}),
        callData: op.callData,
        callGasLimit: op.callGasLimit,
        verificationGasLimit: op.verificationGasLimit,
        preVerificationGas: op.preVerificationGas,
        maxFeePerGas: op.maxFeePerGas,
        maxPriorityFeePerGas: op.maxPriorityFeePerGas,
        paymaster: op.paymaster,
        paymasterVerificationGasLimit: op.paymasterVerificationGasLimit,
        paymasterPostOpGasLimit: op.paymasterPostOpGasLimit,
        paymasterData: op.paymasterData,
        signature: op.signature,
      },
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }

  return { op, userOpHash };
}

/**
 * Sign an unsigned UserOp (built by {@link buildUnsignedUserOp}) with
 * the raw userOpHash (no EIP-191 prefix) and return the signed op.
 */
export async function signUnsignedUserOp(
  cfg: ResolvedGasPassConfig,
  walletClient: WalletClient,
  op: UnsignedUserOperation,
  userOpHash: Hex,
): Promise<SignedUserOperation> {
  const walletAccount = walletClient.account;
  if (!walletAccount) {
    throw new ConfigurationError(
      'walletClient has no account set. Pass a WalletClient with an account (the signer for the UserOp and the activate() caller).',
    );
  }
  const signerAddress: Address = walletAccount.address;
  // Snapshot (deep hunt): signing is async; mutating op during the
  // signer prompt returned a bundler op that no longer matched the
  // signed hash. Everything below uses the snapshot.
  op = { ...op };

  // Bind the signature to THIS op before prompting the signer
  // (bughunt 2026-12-12): the hash was previously validated only
  // AFTER signing and never compared to the op, so any hash — a
  // different op's, a foreign digest — could be signed and returned
  // as this op's signature. Recompute from the op + configured
  // chain/EntryPoint and refuse a mismatch without signer contact.
  const expectedHash = assertBytes32(userOpHash, 'userOpHash');
  let recomputed: Hex;
  try {
    recomputed = getUserOperationHash({
      chainId: cfg.chainId,
      entryPointAddress: cfg.entryPointAddress,
      entryPointVersion: '0.7',
      userOperation: {
        sender: op.sender,
        nonce: op.nonce,
        ...(op.factory !== undefined ? { factory: op.factory, factoryData: op.factoryData ?? '0x' } : {}),
        callData: op.callData,
        callGasLimit: op.callGasLimit,
        verificationGasLimit: op.verificationGasLimit,
        preVerificationGas: op.preVerificationGas,
        maxFeePerGas: op.maxFeePerGas,
        maxPriorityFeePerGas: op.maxPriorityFeePerGas,
        paymaster: op.paymaster,
        paymasterVerificationGasLimit: op.paymasterVerificationGasLimit,
        paymasterPostOpGasLimit: op.paymasterPostOpGasLimit,
        paymasterData: op.paymasterData,
        signature: op.signature,
      },
    });
  } catch (err) {
    throw new ConfigurationError(
      `signUnsignedUserOp could not recompute the userOpHash from the supplied op (${err instanceof Error ? err.message : String(err)}); refusing to sign an unverifiable hash.`,
    );
  }
  if (recomputed.toLowerCase() !== expectedHash.toLowerCase()) {
    throw new ConfigurationError(
      `userOpHash ${expectedHash} does not match the supplied UserOp (recomputed ${recomputed} for chain ${cfg.chainId} / EntryPoint ${cfg.entryPointAddress}); refusing to sign a hash that is not this op's.`,
      { details: { userOpHash: expectedHash, recomputed } },
    );
  }

  let signature: Hex;
  try {
    signature = cfg.signUserOp
      ? await cfg.signUserOp({ userOpHash, account: signerAddress })
      : await walletClient.signMessage({
          account: signerAddress,
          message: { raw: userOpHash },
        });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (typeof signature !== 'string' || !isHex(signature) || signature.length < 10 || signature.length % 2 !== 0) {
    throw new ConfigurationError('signUserOp returned an invalid signature (expected even-length 0x-prefixed hex, at least 4 bytes).');
  }
  op.signature = signature;

  const bundlerOp = toBundlerUserOp(op);
  return { userOp: bundlerOp, userOpHash };
}

/**
 * Build and sign a sponsored UserOp for one call, WITHOUT submitting it.
 *
 * Used by {@link executeSponsoredCall} (which then submits via the
 * configured bundler) and by local/dev flows that submit via a direct
 * EntryPoint `handleOps` call instead of a bundler — see
 * `sdk/examples/`. There is no public bundler for Pharos Atlantic, so a
 * local round-trip without a bundler proves the on-chain path
 * (validatePaymasterUserOp → execute → postOp), NOT the bundler
 * transport (`eth_sendUserOperation`); the README states this plainly.
 */
export async function buildSignedUserOp(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  walletClient: WalletClient,
  call: unknown,
  bundler?: BundlerClient,
): Promise<SignedUserOperation> {
  const { op, userOpHash } = await buildUnsignedUserOp(cfg, publicClient, walletClient, call, bundler);
  return signUnsignedUserOp(cfg, walletClient, op, userOpHash);
}

/**
 * Build, sign, and submit a sponsored UserOp for one call, then wait for
 * its receipt. Throws a typed {@link GasPassError} on any failure:
 * validation errors before building, decoded paymaster/EntryPoint reverts
 * from the bundler, or a reverted/receipt-timeout execution.
 *
 * With `preReservation` (R8, the default path via `GasPass.execute`):
 * the op is built unsigned, its worst-case cost is reserved on-chain
 * against the (signature-independent) userOpHash, and only then is it
 * signed and submitted — so the bundler's send-time simulation sees the
 * committed reservation. After a successful submission the reservation
 * is marked validated (best-effort: the op is already in the mempool,
 * and a Pending reservation still settles). If signing or submission
 * fails, the reservation is marked failed (best-effort) so the quota is
 * freed immediately instead of waiting for expiry + sweep. A receipt
 * timeout does NOT mark the reservation failed — the op may still be
 * included later, and its reservation must stay live to settle.
 */
export async function executeSponsoredCall(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  walletClient: WalletClient,
  bundler: BundlerClient,
  call: unknown,
  preReservation?: PreReservationHooks,
): Promise<ExecuteResult> {
  // Bundler sanity BEFORE building/reserving (Phase 8.5.84, S2): the
  // old order reserved quota on-chain and only then discovered the
  // bundler serves a different EntryPoint, wasting a reservation
  // transaction (and a markFailed) on an op that could never submit.
  try {
    // Chain AND EntryPoint (ERC-7769 eth_chainId + eth_supportedEntryPoints):
    // the canonical EntryPoint address is identical on every chain, so the
    // EntryPoint list alone cannot catch a wrong-chain bundler.
    await bundler.assertIdentity({ chainId: cfg.chainId, entryPoint: cfg.entryPointAddress });
  } catch (err) {
    if (err instanceof ConfigurationError) throw err;
    throw decodeSponsorshipError(err);
  }

  // Build unsigned first: the hash is final before signing (v0.7), so
  // the reservation can commit against it before anything is signed.
  const { op, userOpHash } = await buildUnsignedUserOp(cfg, publicClient, walletClient, call, bundler);

  let reserved = false;
  if (preReservation !== undefined) {
    // Fail-closed: a reservation failure aborts the submission. The
    // op must not silently proceed unreserved after the configured
    // protection failed (that would re-open the race R8 closes).
    await preReservation.reserve({ userOpHash, worstCaseCost: computeWorstCaseCost(op) });
    reserved = true;
  }

  let bundlerOp: BundlerUserOperation;
  try {
    ({ userOp: bundlerOp } = await signUnsignedUserOp(cfg, walletClient, op, userOpHash));

    let submittedHash: Hex;
    try {
      submittedHash = await bundler.sendUserOperation(bundlerOp, cfg.entryPointAddress);
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
    if (submittedHash.toLowerCase() !== userOpHash.toLowerCase()) {
      // The bundler computed a different hash than the SDK — do not trust
      // the receipt poll against the wrong hash.
      throw new ConfigurationError(
        `Bundler returned userOpHash ${submittedHash} but the SDK computed ${userOpHash}. Refusing to wait on a mismatched hash. The op may have been accepted under the returned hash — check before re-submitting.`,
        // The bundler accepted SOMETHING: outcome unknown, so the
        // reservation must not be marked failed (Phase 8.5.84, S2).
        { ambiguousSubmission: true, details: { submittedHash, userOpHash } },
      );
    }
  } catch (err) {
    // Sign / submit failed. Free the reservation ONLY on a definite
    // failure (Phase 8.5.84, S2): an ambiguous submission (transport
    // failure/timeout on eth_sendUserOperation, or a mismatched
    // returned hash) may still be included and settle, so marking it
    // failed would free quota the op is about to spend. Expiry +
    // sweep is the backstop for the ambiguous case.
    const ambiguous =
      err !== null &&
      typeof err === 'object' &&
      (err as { ambiguousSubmission?: unknown }).ambiguousSubmission === true;
    if (reserved && preReservation !== undefined && !ambiguous) {
      try {
        await preReservation.markFailed(userOpHash, 'submission failed before inclusion');
      } catch {
        // Ignore: the reservation expires (<= 1 h) and is swept.
      }
    }
    throw err;
  }

  // Submission succeeded, so send-time simulation passed: record it
  // (Pending -> Reserved). Best-effort — the op is already submitted
  // and a Pending reservation still settles in postOp.
  if (reserved && preReservation !== undefined) {
    try {
      await preReservation.markValidated(userOpHash);
    } catch {
      // Ignore: Pending still settles; the monitor shows it as
      // "reserved but never validated".
    }
  }

  // --- 7. Wait for inclusion and report the outcome. ---
  // NOTE: no markFailed here on timeout — the op may still be included.
  let receipt: import('./bundler.js').UserOperationReceipt;
  try {
    receipt = await bundler.waitForUserOperationReceipt(
      userOpHash,
      cfg.userOpReceiptTimeoutMs,
      cfg.userOpReceiptPollMs,
    );
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  // Receipt identity (bughunt 2026-12-12): the bundler receipt was
  // trusted on hash alone — a receipt naming another sender,
  // EntryPoint or nonce, or a cost above the op's worst case (the
  // prefund bound), contradicts the submitted op and must not be
  // reported as its outcome.
  const worstCaseCost = computeWorstCaseCost(op);
  if (
    typeof receipt.sender !== 'string' ||
    receipt.sender.toLowerCase() !== op.sender.toLowerCase() ||
    typeof receipt.entryPoint !== 'string' ||
    receipt.entryPoint.toLowerCase() !== cfg.entryPointAddress.toLowerCase() ||
    receipt.nonce !== op.nonce ||
    typeof receipt.actualGasCost !== 'bigint' ||
    receipt.actualGasCost > worstCaseCost
  ) {
    throw new ConfigurationError(
      `Bundler receipt for ${userOpHash} contradicts the submitted UserOp (sender ${receipt.sender} vs ${op.sender}, EntryPoint ${receipt.entryPoint} vs ${cfg.entryPointAddress}, nonce ${String(receipt.nonce)} vs ${op.nonce.toString()}, actualGasCost ${String(receipt.actualGasCost)} vs worst case ${worstCaseCost.toString()}); refusing to report it as this op's outcome — reconcile ${userOpHash} on-chain before proceeding.`,
      { details: { userOpHash }, ambiguousSubmission: true },
    );
  }
  if (!receipt.success) {
    throw new UserOpRevertedError(
      `UserOp ${userOpHash} was included in tx ${receipt.receipt.transactionHash} but execution reverted. The sponsor was still charged (postOp settles the actual gas cost, including for reverts — Invariant VIII).`,
      {
        details: {
          userOpHash,
          transactionHash: receipt.receipt.transactionHash,
          actualGasCost: receipt.actualGasCost.toString(),
        },
      },
    );
  }

  return { userOpHash, userOp: bundlerOp, receipt, transactionHash: receipt.receipt.transactionHash };
}
