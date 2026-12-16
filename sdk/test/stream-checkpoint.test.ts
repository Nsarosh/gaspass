/**
 * stream-checkpoint.test.ts — F-STREAM-1 (fix pass) SDK tests, on local anvil.
 *
 * Proves the checkpoint-accrual production caller end to end at the SDK
 * layer, against the REAL contracts deployed by `deployLocalSystem`:
 *  - `GasPass.execute()` checkpoints the stream linked to
 *    (policyId, accountAddress) BEFORE building the op, so a
 *    stream-linked op validates AND settles with stream quota through
 *    the SDK flow — with NO hand-placed checkpoint anywhere in the
 *    test (the SDK call is the only checkpoint in the file);
 *  - the negative control proves the caller is what makes the quota
 *    visible: the same stream, submitted WITHOUT the SDK (direct
 *    `handleOps`, no checkpoint), settles base-only;
 *  - `GasPass.checkpointStream()` is a no-op when no stream is linked
 *    and materialises accrual once a stream is linked.
 *
 * Boundaries, stated plainly (not hidden):
 * - Stream-load-bearing VALIDATION (base quota alone below the op's
 *   worst-case cost, stream covering the gap) is still blocked by the
 *   defender's base-only re-check (F-8.4-1, open, needs a design
 *   decision — NOT this fix). This test therefore proves admission +
 *   settlement with stream quota where the base ledger also admits
 *   the op: the discriminating assertion is the SETTLEMENT SPLIT
 *   (stream absorbs the settled cost when checkpointed, base absorbs
 *   it when not). The defender is not weakened to make this pass.
 * - `postOp` materialisation (candidate (c)) was NOT implemented: a
 *   checkpoint at settlement cannot help validation, so it cannot
 *   close F-STREAM-1 on its own.
 *
 * No testnet, no real bundler, no private keys beyond anvil's public
 * well-known test keys. The fake bundler is the same minimal
 * in-process server as in mandatory-reservation.test.ts (its
 * sendUserOperation submits through the real EntryPoint handleOps).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  encodeFunctionData,
  parseAbi,
  parseEther,
  parseEventLogs,
  toFunctionSelector,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import {
  GasPass,
  GasPassReservationClient,
  ReservationStatus,
  ValidationError,
  packUserOperation,
} from '../src/index.js';
import type { BundlerUserOperation } from '../src/bundler.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  deploySecondPaymasterUnit,
  submitUserOpDirect,
  type LocalDeployment,
  type SecondPaymasterUnit,
} from '../examples/local-deploy.js';
import { gasPassRegistryAbi } from '../src/abis.generated.js';
import { gasPassPaymasterAbi, gasStreamControllerAbi } from '../src/inspection-abis.generated.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
  'function value() view returns (uint256)',
]);

let d: LocalDeployment;
let u2: SecondPaymasterUnit;
let user: GasPass;
let reservationClient: GasPassReservationClient;
let streamId: Hex;

async function targetValue(): Promise<bigint> {
  return (await d.publicClient.readContract({
    address: d.targetAddress,
    abi: targetAbi,
    functionName: 'value',
  })) as bigint;
}

async function streamSpent(): Promise<bigint> {
  const s = (await d.publicClient.readContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'getStream',
    args: [streamId],
  })) as { spent: bigint };
  return s.spent;
}

async function streamAccrued(): Promise<bigint> {
  return (await d.publicClient.readContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'accruedQuota',
    args: [streamId],
  })) as bigint;
}

async function baseSpent(): Promise<bigint> {
  return (await d.publicClient.readContract({
    address: d.registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'getUserSpent',
    args: [d.policyId, d.accountAddress],
  })) as bigint;
}

// Phase 8.5.10 (CH-44) stream-link helpers: the paymaster is
// bound+funded, so a stream link can only change via the recovery
// directions — re-link OVER a cancelled link (linkStream), or unlink a
// cancelled link. `createStream` mints a fresh 1 ETH/s, 10 ETH stream
// for (policyId, accountAddress); `cancelStream` cancels it (deployer
// is the controller owner); `linkStream` links it (re-link over a
// cancelled link is allowed; a first link or a re-link over a LIVE
// link would revert `PointersFrozenWhileFunded`).
async function createStream(): Promise<Hex> {
  const now = (await d.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
  const createHash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'createStream',
    args: [d.policyId, d.accountAddress, parseEther('1'), parseEther('10'), now, now + 86_400n],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  const createReceipt = await d.publicClient.waitForTransactionReceipt({ hash: createHash });
  const created = parseEventLogs({
    abi: gasStreamControllerAbi,
    eventName: 'StreamCreated',
    logs: createReceipt.logs,
  });
  const id = created[0]?.args.streamId as Hex | undefined;
  if (id === undefined) throw new Error('StreamCreated event not found');
  return id;
}

async function cancelStream(id: Hex): Promise<void> {
  const hash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'cancelStream',
    args: [id],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash });
}

async function linkStream(id: Hex): Promise<void> {
  const hash = await d.deployerClient.writeContract({
    address: d.paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setStream',
    args: [d.policyId, d.accountAddress, id],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash });
}

function baseInitConfig(
  bundlerUrl: string,
  policyId: Hex = d.policyId,
  paymasterAddress: Address = d.paymasterAddress,
) {
  return {
    walletClient: d.userClient,
    policyId,
    accountAddress: d.accountAddress,
    sponsorshipProvider: {
      bundlerUrl,
      registryAddress: d.registryAddress,
      paymasterAddress,
      entryPointAddress: d.entryPointAddress,
      rpcUrl: d.rpcUrl,
      chainId: d.chainId,
    },
    publicClient: d.publicClient,
    initCode: d.initCode,
    gasLimits: d.gasLimits,
    paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
    paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
  };
}

// ---------------------------------------------------------------------------
// Minimal fake bundler (same shape as mandatory-reservation.test.ts).
// ---------------------------------------------------------------------------

interface StoredOp {
  txHash: Hex;
  blockNumber: bigint;
  gasUsed: bigint;
  success: boolean;
  nonce: Hex;
}

let fakeBundler: Server | undefined;
let fakeBundlerUrl = '';
const storedReceipts = new Map<string, StoredOp>();

async function readJsonBody(req: IncomingMessage): Promise<{ method: string; params: unknown[]; id: unknown }> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
    method: string;
    params: unknown[];
    id: unknown;
  };
}

function startFakeBundler(): Promise<string> {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const { method, params, id } = await readJsonBody(req);
    const reply = (result: unknown): void => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    };
    const fail = (message: string): void => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } }));
    };
    try {
      if (method === 'eth_chainId') {
        reply(`0x${d.chainId.toString(16)}`);
      } else if (method === 'eth_supportedEntryPoints') {
        reply([d.entryPointAddress]);
      } else if (method === 'eth_estimateUserOperationGas') {
        reply({
          preVerificationGas: toHex(100_000n),
          verificationGasLimit: toHex(500_000n),
          callGasLimit: toHex(200_000n),
          paymasterVerificationGasLimit: toHex(300_000n),
          paymasterPostOpGasLimit: toHex(500_000n),
        });
      } else if (method === 'eth_sendUserOperation') {
        const [userOp] = params as [BundlerUserOperation, Address];
        const txHash = await submitUserOpDirect(d, packUserOperation(userOp));
        const receipt = await d.publicClient.getTransactionReceipt({ hash: txHash });
        const hash = getUserOperationHash({
          chainId: d.chainId,
          entryPointAddress: d.entryPointAddress,
          entryPointVersion: '0.7',
          userOperation: {
            sender: userOp.sender,
            nonce: BigInt(userOp.nonce),
            ...(userOp.factory !== undefined
              ? { factory: userOp.factory, factoryData: userOp.factoryData ?? '0x' }
              : {}),
            callData: userOp.callData,
            callGasLimit: BigInt(userOp.callGasLimit),
            verificationGasLimit: BigInt(userOp.verificationGasLimit),
            preVerificationGas: BigInt(userOp.preVerificationGas),
            maxFeePerGas: BigInt(userOp.maxFeePerGas),
            maxPriorityFeePerGas: BigInt(userOp.maxPriorityFeePerGas),
            paymaster: userOp.paymaster,
            paymasterVerificationGasLimit: BigInt(userOp.paymasterVerificationGasLimit),
            paymasterPostOpGasLimit: BigInt(userOp.paymasterPostOpGasLimit),
            paymasterData: userOp.paymasterData,
            signature: userOp.signature,
          },
        });
        storedReceipts.set(hash.toLowerCase(), {
          txHash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
          success: receipt.status === 'success',
          nonce: userOp.nonce,
        });
        reply(hash);
      } else if (method === 'eth_getUserOperationReceipt') {
        const [userOpHash] = params as [Hex];
        const stored = storedReceipts.get(userOpHash.toLowerCase());
        if (stored === undefined) {
          reply(null);
        } else {
          reply({
            userOpHash,
            entryPoint: d.entryPointAddress,
            sender: d.accountAddress,
            nonce: stored.nonce,
            actualGasCost: toHex(stored.gasUsed * 1_000_000_000n),
            actualGasUsed: toHex(stored.gasUsed),
            success: stored.success,
            logs: [],
            receipt: {
              transactionHash: stored.txHash,
              blockNumber: toHex(stored.blockNumber),
              status: stored.success ? '0x1' : '0x0',
              gasUsed: toHex(stored.gasUsed),
            },
          });
        }
      } else {
        fail(`fake bundler: unsupported method ${method}`);
      }
    } catch (err) {
      fail(`fake bundler: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  return new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      fakeBundler = server;
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

beforeAll(async () => {
  // Phase 8.5.10 (CH-44): the default policy's stream is pre-linked
  // (cancelled) before binding, so the `setStream` below can re-link a
  // live stream over the cancelled link while the unit is bound+funded.
  // Phase 8.5.59 (gate 6): `pinController: true` — the S3F1 debit-path
  // pin refuses the stream debit when the deployed controller's codehash
  // differs from the forge-rig pin baked into the artifacts (it always
  // does on anvil: the pin is per-deployment, following the registry
  // address). The pin-aware setup recomputes the pin for this deployment
  // (C1/A1) and splices it into the paymaster + library bytecodes, so
  // the stream actually absorbs the settled cost below.
  d = await deployLocalSystem(LOCAL_RPC_URL, { prelinkCancelledStream: true, pinController: true });
  fakeBundlerUrl = await startFakeBundler();

  // Phase 8.5.9 (1:1 binding): the no-stream plain policy used by
  // the checkpoint no-op test needs its own paymaster unit — the
  // first paymaster is already bound to the default policy.
  u2 = await deploySecondPaymasterUnit(d);

  user = await GasPass.init(baseInitConfig(fakeBundlerUrl) as never);
  reservationClient = new GasPassReservationClient({
    publicClient: d.publicClient,
    walletClient: d.userClient,
    reservationAddress: d.reservationAddress,
    policyId: d.policyId,
    accountAddress: d.accountAddress,
    paymasterAddress: d.paymasterAddress,
    chain: d.publicClient.chain,
    // Standalone writes default to Atlantic; anvil opts in explicitly (improve2 S1).
    expectedChainId: 31337,
  });

  // A stream accruing 1 ETH/s, cap 10 ETH, starting now: even one
  // second of elapsed test time accrues far more than one op's
  // settled cost (~0.0016 ETH worst-case), so the settlement split
  // is unambiguous once a checkpoint lands.
  const now = (await d.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
  const createHash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'createStream',
    args: [d.policyId, d.accountAddress, parseEther('1'), parseEther('10'), now, now + 86_400n],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  const createReceipt = await d.publicClient.waitForTransactionReceipt({ hash: createHash });
  const created = parseEventLogs({
    abi: gasStreamControllerAbi,
    eventName: 'StreamCreated',
    logs: createReceipt.logs,
  });
  streamId = created[0]?.args.streamId as Hex;
  if (streamId === undefined) throw new Error('StreamCreated event not found');

  // Link the stream to (policy, account) and authorize the paymaster
  // as a spender — both owner-only, both done by the deployer.
  const linkHash = await d.deployerClient.writeContract({
    address: d.paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setStream',
    args: [d.policyId, d.accountAddress, streamId],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: linkHash });
  const spenderHash = await d.deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'setSpender',
    args: [d.paymasterAddress, true],
    account: d.deployerClient.account!,
    chain: d.publicClient.chain,
  });
  await d.publicClient.waitForTransactionReceipt({ hash: spenderHash });
}, 180_000);

afterAll(async () => {
  fakeBundler?.close();
});

describe('F-STREAM-1: SDK stream checkpoint caller', () => {
  it('checkpointStream() is a no-op with no stream linked, then materialises accrual once linked', async () => {
    // A second policy with NO stream linked: checkpointStream()
    // reports nothing to checkpoint.
    const fooSelector = toFunctionSelector('foo()');
    const barSelector = toFunctionSelector('bar(uint256)');
    const policy = {
      policyId: `0x${'00'.repeat(32)}` as Hex,
      sponsor: d.sponsorAddress,
      paymaster: u2.paymasterAddress,
      entitlementTokenId: 0n,
      // Phase 8.5.8 (N5): the generated registry ABI carries the
      // per-policy `entitlementToken` field; address(0) = use the
      // registry-global token.
      entitlementToken: zeroAddress,
      maxGasPerTx: 1_000_000n,
      maxCallGasLimit: 300_000n,
      maxVerificationGasLimit: 500_000n,
      maxPreVerificationGas: 100_000n,
      maxSpendPerTx: parseEther('1'),
      perUserCap: parseEther('10'),
      sponsorBudget: parseEther('100'),
      txCountCap: 0n,
      dailyTxLimit: 0n,
      dailySpendLimit: 0n,
      windowSeconds: 0n,
      maxTxPerWindow: 0n,
      allowedTargets: [d.targetAddress],
      allowedSelectors: [fooSelector, barSelector],
      expiry: 0n,
      status: 0,
      requiresReservation: false,
    };
    const createHash = await d.deployerClient.writeContract({
      address: d.registryAddress,
      abi: gasPassRegistryAbi,
      functionName: 'createPolicy',
      args: [policy],
      account: d.deployerClient.account!,
      chain: d.publicClient.chain,
    });
    const createReceipt = await d.publicClient.waitForTransactionReceipt({ hash: createHash });
    const created = parseEventLogs({
      abi: gasPassRegistryAbi,
      eventName: 'PolicyCreated',
      logs: createReceipt.logs,
    });
    const plainPolicyId = created[0]?.args.policyId as Hex;
    if (plainPolicyId === undefined) throw new Error('plain PolicyCreated event not found');
    if (plainPolicyId !== u2.previewPolicyId) {
      throw new Error(
        `plain policy ${plainPolicyId} != previewed ${u2.previewPolicyId}; the second unit defender is bound to the previewed ID, abort.`,
      );
    }
    const plain = await GasPass.init(
      baseInitConfig(fakeBundlerUrl, plainPolicyId, u2.paymasterAddress) as never,
    );
    const none = await plain.checkpointStream();
    expect(none.checkpointed).toBe(false);
    expect(none.streamId).toBeNull();

    // The linked client: one call materialises accrual (> 0 afterwards).
    expect(await streamAccrued()).toBe(0n);
    const done = await user.checkpointStream();
    expect(done.checkpointed).toBe(true);
    expect(done.streamId).toBe(streamId);
    expect(done.hash).toBeDefined();
    expect(await streamAccrued()).toBeGreaterThan(0n);
  });

  it('negative control: the same stream, submitted WITHOUT the SDK, settles base-only (0 stream quota)', async () => {
    // A second, never-checkpointed stream for the control, so the
    // positive test's checkpoint cannot leak into it. Same rate/cap.
    const controlStreamId = await createStream();

    // Phase 8.5.10 (CH-44): the main stream is LIVE-linked, so it
    // cannot be swapped out directly while the unit is bound+funded.
    // Cancel the MAIN stream first (its link becomes "cancelled"),
    // then link the control stream over the cancelled link — the
    // legitimate recovery direction. The control op then runs against
    // the never-checkpointed control stream.
    await cancelStream(streamId);
    await linkStream(controlStreamId);

    // No checkpoint anywhere: build + submit directly (no SDK
    // execute(), no reservation — the default policy is
    // non-mandatory, so no reservation is required).
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const signed = await user.buildUserOp({ to: d.targetAddress, data: fooCalldata });
    const baseBefore = await baseSpent();
    const valueBefore = await targetValue();
    await submitUserOpDirect(d, packUserOperation(signed.userOp));
    expect(await targetValue()).toBe(valueBefore + 1n);
    const controlSpent = (
      (await d.publicClient.readContract({
        address: d.streamControllerAddress,
        abi: gasStreamControllerAbi,
        functionName: 'getStream',
        args: [controlStreamId],
      })) as { spent: bigint }
    ).spent;
    expect(controlSpent).toBe(0n);
    expect(await baseSpent()).toBeGreaterThan(baseBefore);

    // Restore a live stream for the positive test below. The main
    // stream is cancelled and cannot come back, so cancel the control
    // stream and link a FRESH stream over the cancelled control link.
    // `streamId` now names the fresh stream (the helpers + test (3)
    // read it), which accrues from here until execute() checkpoints it.
    await cancelStream(controlStreamId);
    const freshStreamId = await createStream();
    await linkStream(freshStreamId);
    streamId = freshStreamId;
  });

  it('execute() validates AND settles a stream-linked op with stream quota (no hand-placed checkpoint)', async () => {
    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const valueBefore = await targetValue();
    const streamSpentBefore = await streamSpent();
    const baseBefore = await baseSpent();

    // THE call under test: execute() checkpoints the linked stream
    // itself before building/reserving/submitting. No checkpoint is
    // placed by hand anywhere in this file for this op. (The op hash
    // is read from the RESULT: the checkpoint mines a block, so the
    // chain-time-anchored validUntil — and therefore the hash — can
    // differ from a hash built before execute() ran.)
    const result = await user.execute({ to: d.targetAddress, data: fooCalldata });
    expect(result.receipt.success).toBe(true);
    expect(await targetValue()).toBe(valueBefore + 1n);

    // Settlement split: the stream absorbed the settled cost (the
    // checkpoint made the accrual visible); the base ledger moved
    // by nothing for this op.
    const streamSpentAfter = await streamSpent();
    expect(streamSpentAfter).toBeGreaterThan(streamSpentBefore);
    expect(await baseSpent()).toBe(baseBefore);
    // The pre-reservation (default path) settled against the same op.
    const settled = await reservationClient.getReservation(result.userOpHash);
    expect(settled?.status).toBe(ReservationStatus.Settled);
  });

  it('execute() validates the call before any checkpoint/reservation transaction (bug-hunt 2026-12-16)', async () => {
    // A malformed call must throw locally: no checkpoint tx, no
    // reservation tx, nothing mined. Block number is the witness.
    const blockBefore = await d.publicClient.getBlockNumber();
    await expect(
      user.execute({ to: zeroAddress, data: '0x' }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await d.publicClient.getBlockNumber()).toBe(blockBefore);
  });
});
