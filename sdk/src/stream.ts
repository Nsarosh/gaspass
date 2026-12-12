/**
 * stream.ts — the stream-checkpoint caller (F-STREAM-1, fix pass).
 *
 * Phase 8.4 checkpoint accrual (`GasStreamController.checkpointStream`)
 * had NO production caller: the SDK, the dashboard and the paymaster
 * never called it, so stream-linked sponsorship saw 0 stream quota in
 * the default flow (fail-closed, never over-admitting — but the stream
 * feature did not work without a manual checkpoint step that no shipped
 * code performed). This module closes that gap with candidate (a) from
 * `PHASE_8_4_OPEN_BLOCKERS.md` / `PHASE_8_4_STREAM_CHECKPOINT_DESIGN.md`
 * — the design's own stated requirement: the SDK / monitor calls
 * `checkpointStream` (and waits for confirmation) before submitting
 * stream-backed UserOps and before displaying live accrual, exactly as
 * it already does for `reserve()`.
 *
 * Why (a) and not the alternatives:
 * - (b) restore live accrual in `accruedQuota`: NOT done — it would
 *   put TIMESTAMP back on the validation path, contradicting the
 *   design the checkpoint was built to satisfy.
 * - (c) `postOp` materialises the checkpoint at settlement: NOT done
 *   — a checkpoint at settlement cannot help VALIDATION (validation
 *   runs before execution), so an op whose cost exceeds the base
 *   quota would still be rejected before `postOp` ever runs. Only a
 *   pre-submission checkpoint makes stream quota visible to the
 *   validation that admits the op.
 *
 * Safety (the checkpoint design's own guarantees, which this caller
 * relies on and does not weaken):
 * - Permissionless: anyone may call `checkpointStream` — the value is
 *   recomputed ABSOLUTELY from stored state (rate / start / end /
 *   pauses), so the caller supplies no input that enters the
 *   computation. A checkpoint can never exceed true live accrual
 *   `min(cap, rate x elapsed)` and can never create quota.
 * - Monotone-forward-only: the checkpoint timestamp never moves
 *   backwards and the amount never decreases.
 * - Stale-checkpoint over-admission bound is exactly 0; the
 *   under-admission gap (`<= rate x (now - checkpointAt)`) closes to
 *   0 the moment this call lands.
 * - Fail-closed: if the checkpoint transaction fails (reverted, or a
 *   reverted receipt), the caller throws and the UserOp is NOT
 *   submitted. A stream that was cancelled reads as a checkpoint
 *   revert (`StreamIsCancelled`) — the op is refused rather than
 *   submitted against quota that no longer exists; the remedy is for
 *   the sponsor to unlink the stream (`paymaster.clearStream`).
 * - The checkpoint costs gas, paid by the wallet account (NOT
 *   sponsored) — one extra transaction per `execute()` while a stream
 *   is linked, same standing as the pre-reservation transaction.
 *
 * This module only READS the link (`paymaster.streamOf`) and the
 * controller address (`paymaster.streamController()`); the paymaster
 * remains the authority on which stream a (policy, user) is bound to.
 *
 * Chain/contract identity (improve2 S1): before the link is even
 * read, both clients' LIVE chain ids must equal the expected chain
 * (default Pharos Atlantic 688689; other deployments opt in via
 * `expectedChainId`), the paymaster must hold code and report a
 * non-zero registry with code, and a wired controller must hold
 * code and share the paymaster's registry (same GasPass unit).
 * Without this, a wrong-chain endpoint reporting "no stream linked"
 * would silently turn a stream-backed op base-only, and a
 * wrong-unit controller could materialise a foreign stream. After
 * mining, the link and controller wiring are re-read: a re-link
 * mid-flight must not be reported as checkpointing the new stream.
 * See chainIdentity.ts.
 */
import {
  zeroAddress,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import { gasPassPaymasterAbi, gasStreamControllerAbi } from './inspection-abis.generated.js';
import {
  assertContractCode,
  assertExpectedChainId,
  assertSameAddress,
  readIdentityAddress,
  resolveExpectedChainId,
  verifyChainIdentity,
} from './chainIdentity.js';
import { ConfigurationError, decodeSponsorshipError, StreamError } from './errors.js';
import { readLinkedStreamId } from './reservation.js';
import {
  MAX_UINT256,
  assertAddress,
  assertBytes32,
  assertMinedReceipt,
  assertNoUnknownKeys,
  assertNonZeroAddress,
  assertNonZeroBytes32,
  assertTransactionHash,
} from './validation.js';

/** The zero `bytes32` — "no stream linked" (paymaster `streamOf`). */
export const ZERO_STREAM_ID = `0x${'00'.repeat(32)}` as Hex;

export interface CheckpointLinkedStreamConfig {
  publicClient: PublicClient;
  walletClient: WalletClient;
  /** GasPassPaymaster address — the source of truth for the link and the controller. */
  paymasterAddress: Address;
  policyId: Hex;
  /** The UserOp sender (smart account) the stream is linked to. */
  accountAddress: Address;
  /** Chain for `writeContract` (defaults to the wallet client's chain). */
  chain?: Chain;
  /**
   * Chain ID the checkpoint must land on, verified live
   * (`eth_chainId` on both clients) before any read. Default:
   * Pharos Atlantic (688689). A deployment on any other chain
   * MUST set this explicitly — a `chain` object alone does not
   * opt in. The main `GasPass` client passes its configured
   * chainId through automatically.
   */
  expectedChainId?: number | undefined;
}

/** Outcome of one `checkpointLinkedStream` call. */
export interface LinkedStreamCheckpoint {
  /** The stream that was checkpointed, or null when no stream is linked / no controller is wired. */
  streamId: Hex | null;
  /** True when a checkpoint transaction was mined (the stored checkpoint now reflects live accrual). */
  checkpointed: boolean;
  /** The checkpoint transaction hash (only when `checkpointed` is true). */
  hash?: Hash;
  /** The mined checkpoint receipt (only when `checkpointed` is true). */
  receipt?: TransactionReceipt;
}

/** Read the stream-controller address the paymaster is wired to (address(0) = none configured). */
export async function readStreamControllerAddress(
  publicClient: PublicClient,
  paymasterAddress: Address,
): Promise<Address> {
  let raw: unknown;
  try {
    raw = await publicClient.readContract({
      address: assertNonZeroAddress(paymasterAddress, 'paymasterAddress'),
      abi: gasPassPaymasterAbi,
      functionName: 'streamController',
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  return assertAddress(raw, 'paymaster.streamController()');
}

/**
 * Checkpoint the stream linked to (policyId, user) on the paymaster,
 * and wait for confirmation. No-op (returns `{ checkpointed: false,
 * streamId: null }`) when no stream is linked or no stream controller
 * is wired — there is nothing to materialise, and the op proceeds
 * base-only exactly as before. Throws (fail-closed) when the link or
 * the controller cannot be read, when the wallet has no account, or
 * when the checkpoint transaction reverts / is not mined successfully
 * — the caller must not submit a stream-backed op after a failed
 * checkpoint, because validation would see the stale (possibly zero)
 * checkpoint instead of the accrual the op was built against.
 */
export async function checkpointLinkedStream(
  config: CheckpointLinkedStreamConfig,
): Promise<LinkedStreamCheckpoint> {
  if (config === null || typeof config !== 'object') {
    throw new ConfigurationError('checkpointLinkedStream expects a config object.');
  }
  // Unknown keys are a typo, not a feature (aro-improve S1): a
  // misspelled `accountAddress`/`policyId` must refuse, not silently
  // checkpoint (or skip) some other link.
  assertNoUnknownKeys(config, 'checkpointLinkedStream config', [
    'publicClient', 'walletClient', 'paymasterAddress', 'policyId',
    'accountAddress', 'chain', 'expectedChainId',
  ]);
  const { publicClient, walletClient } = config;
  if (
    config.publicClient === null ||
    typeof config.publicClient !== 'object' ||
    typeof config.publicClient.readContract !== 'function' ||
    config.walletClient === null ||
    typeof config.walletClient !== 'object' ||
    typeof config.walletClient.writeContract !== 'function'
  ) {
    throw new ConfigurationError('checkpointLinkedStream expects viem publicClient + walletClient.');
  }
  const paymasterAddress = assertNonZeroAddress(config.paymasterAddress, 'paymasterAddress');
  const policyId = assertNonZeroBytes32(config.policyId, 'policyId');
  const user = assertNonZeroAddress(config.accountAddress, 'accountAddress');
  if (config.expectedChainId !== undefined) {
    assertExpectedChainId(config.expectedChainId, 'checkpointLinkedStream');
    resolveExpectedChainId({
      publicClient, walletClient, chain: config.chain,
      expectedChainId: config.expectedChainId, what: 'checkpointLinkedStream',
    });
  }

  // Chain/contract identity BEFORE the link read (improve2 S1): a
  // wrong-chain "no stream linked" answer must refuse, not no-op.
  const { writeChain } = await verifyChainIdentity({
    publicClient, walletClient, chain: config.chain,
    expectedChainId: config.expectedChainId, what: 'checkpointLinkedStream',
  });
  await assertContractCode(publicClient, paymasterAddress, 'GasPassPaymaster', 'checkpointLinkedStream');
  const registry = await readIdentityAddress(
    publicClient, paymasterAddress, gasPassPaymasterAbi, 'registry', 'paymaster.registry()',
  );
  await assertContractCode(publicClient, registry, 'GasPassRegistry (paymaster.registry())', 'checkpointLinkedStream');

  // The paymaster is the authority on the link: read it fresh, every
  // call — a re-link / unlink between calls must be honoured.
  const streamId = await readLinkedStreamId(publicClient, paymasterAddress, policyId, user);
  if (streamId === ZERO_STREAM_ID) {
    return { streamId: null, checkpointed: false };
  }
  const controllerAddress = await readStreamControllerAddress(publicClient, paymasterAddress);
  if (controllerAddress === zeroAddress) {
    // A stream is linked but no controller is wired: validation sees
    // 0 stream quota for it (fail-closed there), so there is nothing
    // this call could materialise. Not an error — the wiring check
    // at validation owns that failure mode.
    return { streamId, checkpointed: false };
  }

  await assertContractCode(publicClient, controllerAddress, 'GasStreamController', 'checkpointLinkedStream');
  const controllerRegistry = await readIdentityAddress(
    publicClient, controllerAddress, gasStreamControllerAbi, 'registry', 'streamController.registry()',
  );
  assertSameAddress(
    controllerRegistry, registry,
    `Stream controller ${controllerAddress} is bound to registry ${controllerRegistry}, but paymaster ${paymasterAddress} is on registry ${registry}. They are not the same GasPass unit; refusing to checkpoint a foreign unit's stream.`,
    { controllerAddress, paymasterAddress },
  );

  const account = walletClient.account;
  if (!account) {
    throw new ConfigurationError(
      'walletClient has no account set. checkpointStream() sends a transaction, so the WalletClient needs an account (any funded account — checkpointing is permissionless).',
    );
  }

  let hash: Hash;
  try {
    hash = await walletClient.writeContract({
      address: controllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'checkpointStream',
      args: [streamId],
      account,
      // Identity-verified chain object; never wallet-chosen (`null`).
      chain: writeChain,
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  hash = assertTransactionHash(hash, 'checkpointStream transaction hash');
  let receipt: TransactionReceipt;
  try {
    receipt = await publicClient.waitForTransactionReceipt({ hash });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  if (
    assertMinedReceipt(receipt, { hash, to: controllerAddress, label: 'checkpointStream' }) ===
    'reverted'
  ) {
    throw new StreamError(
      `checkpointStream(${streamId}) transaction ${hash} was included but reverted. The stream may have been cancelled between the link read and the checkpoint (cancelled streams cannot be checkpointed); the sponsor should unlink it (paymaster.clearStream) or the op must be submitted base-only. Refusing to submit a stream-backed op against a stale checkpoint.`,
      { details: { hash, streamId } },
    );
  }
  // Identity read-back (aro-improve S1): a mined receipt proves *a*
  // checkpointStream call succeeded on the wired controller, not
  // that the stream it materialised is this (policy, user)'s stream.
  // Stream IDs are only unique per controller, so a paymaster wired
  // to the wrong controller can hold a same-ID stream belonging to
  // someone else — checkpointing it would credit this op with
  // another user's accrual at validation. Verify the record's
  // identity and basic contract invariants before reporting
  // checkpointed; any mismatch/malformation throws fail-closed and
  // the caller must not submit the stream-backed op.
  let rawStream: unknown;
  try {
    rawStream = await publicClient.readContract({
      address: controllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'getStream',
      args: [streamId],
    });
  } catch (err) {
    throw decodeSponsorshipError(err);
  }
  const malformed = (field: string): StreamError =>
    new StreamError(
      `checkpointStream(${streamId}) mined, but the stream record read back is malformed (${field}); refusing to report the checkpoint as materialised for this policy/user.`,
      { details: { hash, streamId, field } },
    );
  if (rawStream === null || typeof rawStream !== 'object' || Array.isArray(rawStream)) {
    throw malformed('record');
  }
  const st = rawStream as Record<string, unknown>;
  const asUint = (v: unknown, field: string): bigint => {
    if (typeof v === 'bigint' && v >= 0n && v <= MAX_UINT256) return v;
    throw malformed(field);
  };
  let streamPolicyId: Hex;
  let streamUser: Address;
  try {
    streamPolicyId = assertBytes32(st.policyId, 'stream.policyId');
    streamUser = assertAddress(st.user, 'stream.user');
  } catch {
    throw malformed('policyId/user');
  }
  if (
    streamPolicyId.toLowerCase() !== policyId.toLowerCase() ||
    streamUser.toLowerCase() !== user.toLowerCase()
  ) {
    throw new StreamError(
      `checkpointStream(${streamId}) mined on controller ${controllerAddress}, but that stream belongs to policy ${streamPolicyId} / user ${streamUser}, not policy ${policyId} / user ${user}. The paymaster may be wired to the wrong stream controller; refusing to submit a stream-backed op against another stream's accrual.`,
      { details: { hash, streamId, streamPolicyId, streamUser } },
    );
  }
  if (typeof st.cancelled !== 'boolean' || typeof st.paused !== 'boolean') {
    throw malformed('cancelled/paused');
  }
  if (st.cancelled) {
    throw new StreamError(
      `Stream ${streamId} read back cancelled after checkpointing; its quota is forfeited. The sponsor should unlink it (paymaster.clearStream) or the op must be submitted base-only.`,
      { details: { hash, streamId } },
    );
  }
  const cap = asUint(st.cap, 'cap');
  const rate = asUint(st.accrualRatePerSecond, 'accrualRatePerSecond');
  const startTime = asUint(st.startTime, 'startTime');
  const endTime = asUint(st.endTime, 'endTime');
  const spent = asUint(st.spent, 'spent');
  const accruedCheckpoint = asUint(st.accruedCheckpoint, 'accruedCheckpoint');
  const checkpointAt = asUint(st.checkpointAt, 'checkpointAt');
  // GasStreamController invariants: createStream rejects zero
  // cap/rate and endTime <= startTime; the checkpoint is clamped to
  // cap and spendFromStream never lets spent exceed it; a mined
  // checkpointStream leaves checkpointAt non-zero (it materialises
  // or no-ops only when a checkpoint at >= this block already
  // exists).
  if (
    cap === 0n ||
    rate === 0n ||
    endTime <= startTime ||
    accruedCheckpoint > cap ||
    spent > accruedCheckpoint ||
    checkpointAt === 0n
  ) {
    throw malformed('cap/rate/window/checkpoint accounting');
  }
  // Link/wiring continuity (improve2 S1): the stream materialised
  // must still be the stream this (policy, user) is linked to, on
  // the same controller, at reporting time.
  const linkedNow = await readLinkedStreamId(publicClient, paymasterAddress, policyId, user);
  if (linkedNow.toLowerCase() !== streamId.toLowerCase()) {
    throw new StreamError(
      `checkpointStream(${streamId}) mined, but (policy, user) is now linked to stream ${linkedNow}; refusing to report the checkpoint as materialising the currently linked stream.`,
      { details: { hash, streamId, linkedNow } },
    );
  }
  const controllerNow = await readStreamControllerAddress(publicClient, paymasterAddress);
  if (controllerNow.toLowerCase() !== controllerAddress.toLowerCase()) {
    throw new StreamError(
      `checkpointStream(${streamId}) mined on controller ${controllerAddress}, but the paymaster is now wired to controller ${controllerNow}; refusing to report the checkpoint against the current wiring.`,
      { details: { hash, streamId, controllerAddress, controllerNow } },
    );
  }
  return { streamId, checkpointed: true, hash, receipt };
}
