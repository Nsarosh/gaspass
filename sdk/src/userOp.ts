/**
 * userOp.ts — building, signing, and submitting ERC-4337 v0.7 UserOps.
 *
 * Facts this module is built on (all verified in-repo, not assumed):
 * - The paymaster only accepts SimpleAccount-style account callData:
 *   `execute(address dest, uint256 value, bytes func)` (selector
 *   `0xb61d27f6`) or `executeBatch` (`0x47e1da2a`) — see
 *   contracts/GasPassPaymaster.sol `_extractCalls`. Any other shape
 *   reverts `UnknownExecutionShape`. This module builds `execute(...)`.
 * - `paymasterAndData` layout (v0.7, 84 bytes total):
 *   `[0:20] paymaster address`, `[20:36] pmVerificationGasLimit
 *   (uint128)`, `[36:52] pmPostOpGasLimit (uint128)`, `[52:84]
 *   paymasterData = abi.encode(bytes32 policyId)` — see
 *   `GasPassPaymaster._parseUserOp` (`PAYMASTER_AND_DATA_LENGTH = 84`).
 * - The userOpHash is the ERC-4337 v0.7 EIP-712-style hash, computed by
 *   viem's `getUserOperationHash` against the canonical EntryPoint.
 * - Signing default: the wallet signs the RAW userOpHash (no EIP-191
 *   prefix), which is what a SimpleAccount-style ECDSA account verifies
 *   in `validateUserOp`. Accounts with a different scheme override via
 *   config `signUserOp`.
 * - Pharos charges by gas_limit, not gas used: the SDK uses the bundler's
 *   estimates verbatim and NEVER pads them. A padded limit is sponsor
 *   money spent for nothing (ARCHITECTURE.md §2.3).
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
import { BundlerClient, type BundlerUserOperation } from './bundler.js';
import { ConfigurationError, decodeSponsorshipError, UserOpRevertedError } from './errors.js';
import { assertExecuteCall, type ExecuteCall } from './validation.js';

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
 * Encode `paymasterAndData` for the GasPass paymaster (84 bytes):
 * paymaster ++ pmVerificationGasLimit (uint128) ++ pmPostOpGasLimit
 * (uint128) ++ abi.encode(policyId). Anything else reverts
 * `InvalidPaymasterData` in the paymaster.
 */
export function encodePaymasterAndData(
  paymaster: Address,
  paymasterVerificationGasLimit: bigint,
  paymasterPostOpGasLimit: bigint,
  policyId: Hex,
): Hex {
  return concat([
    paymaster,
    pad(toHex(paymasterVerificationGasLimit), { size: 16 }),
    pad(toHex(paymasterPostOpGasLimit), { size: 16 }),
    policyId,
  ]);
}

/** The `paymasterData` half: `abi.encode(bytes32 policyId)`. */
export function encodePaymasterData(policyId: Hex): Hex {
  return policyId;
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
 * 84-byte layout — never re-encoded by hand.
 *
 * This exists for the local direct-`handleOps` path (see
 * `sdk/examples/`): submitting without a bundler is a stopgap for local
 * development only (docs/BUNDLER.md §5.5), never the delivery path.
 */
export function packUserOperation(op: BundlerUserOperation): PackedUserOperation {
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
      op.paymasterData,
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
 * Build and sign a sponsored UserOp for one call, WITHOUT submitting it.
 *
 * Steps 1–5 of the sponsored-call flow: validate the call, build the
 * SimpleAccount `execute` callData, fetch nonce + fees, fill gas limits
 * (bundler estimate or the configured fixed limits — never padded, the
 * sponsor is charged by gas_limit on Pharos), hash and sign.
 *
 * Used by {@link executeSponsoredCall} (which then submits via the
 * configured bundler) and by local/dev flows that submit via a direct
 * EntryPoint `handleOps` call instead of a bundler — see
 * `sdk/examples/`. There is no public bundler for Pharos Atlantic, so a
 * local round-trip without a bundler proves the on-chain path
 * (validatePaymasterUserOp → execute → postOp), NOT the bundler
 * transport (`eth_sendUserOperation`); the README states this plainly.
 *
 * `bundler` is only needed when gas limits must be estimated (i.e. the
 * config does not set all of `gasLimits` plus the two paymaster gas
 * limits). With fully explicit gas limits, no bundler is needed at all.
 */
export async function buildSignedUserOp(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  walletClient: WalletClient,
  call: unknown,
  bundler?: BundlerClient,
): Promise<SignedUserOperation> {
  const validCall: ExecuteCall = assertExecuteCall(call);

  const walletAccount = walletClient.account;
  if (!walletAccount) {
    throw new ConfigurationError(
      'walletClient has no account set. Pass a WalletClient with an account (the signer for the UserOp and the activate() caller).',
    );
  }
  const signerAddress: Address = walletAccount.address;

  // --- 1. Account callData: SimpleAccount execute(to, value, data). ---
  const callData = encodeFunctionData({
    abi: simpleAccountExecuteAbi,
    functionName: 'execute',
    args: [validCall.to, validCall.value, validCall.data],
  });

  // --- 2. Nonce + fees from the chain (viem, canonical EntryPoint ABI). ---
  let nonce: bigint;
  let maxFeePerGas: bigint;
  let maxPriorityFeePerGas: bigint;
  try {
    const [fetchedNonce, fees] = await Promise.all([
      publicClient.readContract({
        address: cfg.entryPointAddress,
        abi: entryPoint07Abi,
        functionName: 'getNonce',
        args: [cfg.accountAddress, 0n],
      }),
      publicClient.estimateFeesPerGas(),
    ]);
    nonce = fetchedNonce;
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
    paymasterData: encodePaymasterData(cfg.policyId),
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
      // substitute the fallbacks there; the op keeps 0n ("unset") markers
      // so the estimate can still fill them below.
      const estimateRequest: UnsignedUserOperation = {
        ...op,
        paymasterVerificationGasLimit:
          op.paymasterVerificationGasLimit === 0n ? 100_000n : op.paymasterVerificationGasLimit,
        paymasterPostOpGasLimit: op.paymasterPostOpGasLimit === 0n ? 50_000n : op.paymasterPostOpGasLimit,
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
    } catch (err) {
      throw decodeSponsorshipError(err);
    }
  }
  // Final fallbacks if the bundler estimated nothing for the paymaster fields.
  if (op.paymasterVerificationGasLimit === 0n) op.paymasterVerificationGasLimit = 100_000n;
  if (op.paymasterPostOpGasLimit === 0n) op.paymasterPostOpGasLimit = 50_000n;

  // --- 5. Sign the userOpHash (raw, no EIP-191 prefix) and submit. ---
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
  if (!isHex(signature) || signature.length < 10) {
    throw new ConfigurationError('signUserOp returned an invalid signature (expected 0x-prefixed hex).');
  }
  op.signature = signature;

  const bundlerOp = toBundlerUserOp(op);
  return { userOp: bundlerOp, userOpHash };
}

/**
 * Build, sign, and submit a sponsored UserOp for one call, then wait for
 * its receipt. Throws a typed {@link GasPassError} on any failure:
 * validation errors before building, decoded paymaster/EntryPoint reverts
 * from the bundler, or a reverted/receipt-timeout execution.
 */
export async function executeSponsoredCall(
  cfg: ResolvedGasPassConfig,
  publicClient: PublicClient,
  walletClient: WalletClient,
  bundler: BundlerClient,
  call: unknown,
): Promise<ExecuteResult> {
  const { userOp: bundlerOp, userOpHash } = await buildSignedUserOp(
    cfg,
    publicClient,
    walletClient,
    call,
    bundler,
  );

  // --- 6. Sanity: the bundler must serve our EntryPoint. ---
  try {
    const entryPoints = await bundler.supportedEntryPoints();
    if (!entryPoints.some((ep) => ep.toLowerCase() === cfg.entryPointAddress.toLowerCase())) {
      throw new ConfigurationError(
        `The bundler at ${cfg.bundlerUrl} does not list EntryPoint ${cfg.entryPointAddress} in eth_supportedEntryPoints (got: ${entryPoints.join(', ') || 'none'}). Check the bundler's chain config.`,
      );
    }
  } catch (err) {
    if (err instanceof ConfigurationError) throw err;
    throw decodeSponsorshipError(err);
  }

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
      `Bundler returned userOpHash ${submittedHash} but the SDK computed ${userOpHash}. Refusing to wait on a mismatched hash.`,
    );
  }

  // --- 7. Wait for inclusion and report the outcome. ---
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
