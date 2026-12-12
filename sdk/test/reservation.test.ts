/**
 * reservation.test.ts — SDK reservation client (ERC-7562 R8) on local anvil.
 *
 * Deploys the real GasPass system + the real SponsorshipReservation
 * (see examples/local-deploy.ts: the paymaster is wired to the
 * reservation ledger and the user EOA is granted the reserver role),
 * then exercises the client end to end: creation, inspection,
 * lifecycle, expiry, duplicate/replay protection, conflicting
 * reservations, concurrent requests, typed errors, and the default
 * pre-reservation path inside GasPass.execute() via a minimal fake
 * bundler (an in-process HTTP server implementing the four bundler
 * methods the SDK uses; its sendUserOperation submits through the
 * real EntryPoint handleOps, so the on-chain path is real).
 *
 * No testnet, no real bundler, no private keys beyond anvil's public
 * well-known test keys.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseEther,
  size,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import {
  GasPass,
  GasPassReservationClient,
  ReservationAlreadyExistsError,
  ReservationAmountError,
  ReservationExpiryError,
  ReservationInvalidStatusError,
  ReservationNotConfiguredError,
  ReservationStatus,
  computeWorstCaseCost,
  decodePaymasterData,
  packUserOperation,
  readLinkedStreamId,
} from '../src/index.js';
import { GasPassErrorCode } from '../src/errors.js';
import type { BundlerUserOperation } from '../src/bundler.js';
import {
  LOCAL_RPC_URL,
  deployLocalSystem,
  type LocalDeployment,
} from '../examples/local-deploy.js';

const targetAbi = parseAbi([
  'function foo() returns (uint256)',
  'function bar(uint256 x) returns (uint256)',
  'function payMe() payable returns (uint256)',
  'function value() view returns (uint256)',
]);

let d: LocalDeployment;
let client: GasPassReservationClient;
/** Hashes created by the current test, released in afterEach (best-effort). */
const tracked = new Set<Hex>();

const freshHash = (): Hex => keccak256(toHex(randomBytes(32)));

async function increaseTime(seconds: number): Promise<void> {
  const rpc = async (method: string, params: unknown[]): Promise<void> => {
    const res = await fetch(LOCAL_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const body = (await res.json()) as { error?: { message: string } };
    if (body.error) throw new Error(`anvil ${method} failed: ${body.error.message}`);
  };
  await rpc('evm_increaseTime', [seconds]);
  await rpc('evm_mine', []);
}

beforeAll(async () => {
  d = await deployLocalSystem(LOCAL_RPC_URL);
  client = new GasPassReservationClient({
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
}, 180_000);

afterEach(async () => {
  for (const hash of [...tracked]) {
    tracked.delete(hash);
    try {
      await client.release(hash);
    } catch {
      // Already terminal / settled / expired — nothing to free.
    }
  }
});

// ---------------------------------------------------------------------------
// Minimal fake bundler (in-process HTTP server).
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
/** Last UserOp the fake bundler received (captured for format assertions). */
let lastSubmittedUserOp: BundlerUserOperation | undefined;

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
        lastSubmittedUserOp = userOp;
        const userOpHash = getUserOperationHash({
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
        // Real on-chain submission via direct handleOps (local dev only).
        const { submitUserOpDirect } = await import('../examples/local-deploy.js');
        const txHash = await submitUserOpDirect(d, packUserOperation(userOp));
        const receipt = await d.publicClient.getTransactionReceipt({ hash: txHash });
        storedReceipts.set(userOpHash.toLowerCase(), {
          txHash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
          success: receipt.status === 'success',
          nonce: userOp.nonce,
        });
        reply(userOpHash);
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

afterAll(async () => {
  fakeBundler?.close();
});

describe('reservation client: creation + inspection', () => {
  it('reserve creates a Pending reservation and commits quota', async () => {
    const hash = freshHash();
    tracked.add(hash);
    const before = await client.reservedFor();
    const reservation = await client.reserve(hash, 1_000_000n);
    expect(reservation.status).toBe(ReservationStatus.Pending);
    expect(reservation.policyId).toBe(d.policyId);
    expect(reservation.user.toLowerCase()).toBe(d.accountAddress.toLowerCase());
    expect(reservation.reservedAmount).toBe(1_000_000n);
    expect(reservation.expiresAt).toBeGreaterThan(reservation.createdAt);
    // Default TTL is 900 s; the reserve tx mines in the same or the
    // next anvil block, whose timestamp may be 1 s later than the
    // `now` the expiry was computed from — so the difference is 899
    // or 900, never anything else.
    expect(reservation.expiresAt - reservation.createdAt).toBeGreaterThanOrEqual(899n);
    expect(reservation.expiresAt - reservation.createdAt).toBeLessThanOrEqual(900n);
    // R6 (parallel contract work): hour-bucket of the absolute expiry.
    expect(reservation.expiresEpoch).toBe(reservation.expiresAt / 3600n);
    expect(await client.reservedFor()).toBe(before + 1_000_000n);
    expect(await client.hasReservation(hash)).toBe(true);
    expect(await client.isActive(hash)).toBe(true);
    const readBack = await client.getReservation(hash);
    expect(readBack?.reservedAmount).toBe(1_000_000n);
    // The op's own reservation is excluded from the deduction base.
    expect(await client.reservedForExcluding(hash)).toBe(before);
  });

  it('readLinkedStreamId returns bytes32(0) when no stream is linked', async () => {
    const streamId = await readLinkedStreamId(d.publicClient, d.paymasterAddress, d.policyId, d.accountAddress);
    expect(streamId).toBe(`0x${'00'.repeat(32)}`);
  });

  it('getReservation returns null and reads return empty values for an unknown hash', async () => {
    const hash = freshHash();
    expect(await client.getReservation(hash)).toBeNull();
    expect(await client.hasReservation(hash)).toBe(false);
    expect(await client.isActive(hash)).toBe(false);
  });
});

describe('reservation client: duplicate / replay protection', () => {
  it('a duplicate reserve for the same hash throws ReservationAlreadyExistsError (no second tx)', async () => {
    const hash = freshHash();
    tracked.add(hash);
    await client.reserve(hash, 1_000_000n);
    const committed = await client.reservedFor();
    await expect(client.reserve(hash, 1_000_000n)).rejects.toThrow(ReservationAlreadyExistsError);
    expect(await client.reservedFor()).toBe(committed);
  });

  it('concurrent reserves for the same hash: one succeeds, one throws AlreadyExists', async () => {
    const hash = freshHash();
    tracked.add(hash);
    const results = await Promise.allSettled([
      client.reserve(hash, 1_000_000n),
      client.reserve(hash, 1_000_000n),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ReservationAlreadyExistsError);
    expect(await client.reservedFor()).toBe(1_000_000n);
  });
});

describe('reservation client: lifecycle', () => {
  it('markValidated moves Pending -> Reserved; a second call throws InvalidStatus', async () => {
    const hash = freshHash();
    tracked.add(hash);
    await client.reserve(hash, 1_000_000n);
    const validated = await client.markValidated(hash);
    expect(validated.status).toBe(ReservationStatus.Reserved);
    await expect(client.markValidated(hash)).rejects.toThrow(ReservationInvalidStatusError);
  });

  it('release frees the committed quota', async () => {
    const hash = freshHash();
    tracked.add(hash);
    const before = await client.reservedFor();
    await client.reserve(hash, 2_000_000n);
    expect(await client.reservedFor()).toBe(before + 2_000_000n);
    const released = await client.release(hash);
    expect(released.status).toBe(ReservationStatus.Released);
    expect(await client.reservedFor()).toBe(before);
  });

  it('markFailed frees quota and the hash can never be re-reserved (terminal replay protection)', async () => {
    const hash = freshHash();
    tracked.add(hash);
    const before = await client.reservedFor();
    await client.reserve(hash, 1_000_000n);
    const failed = await client.markFailed(hash, 'test abandonment');
    expect(failed.status).toBe(ReservationStatus.Failed);
    expect(await client.reservedFor()).toBe(before);
    await expect(client.reserve(hash, 1_000_000n)).rejects.toThrow(ReservationAlreadyExistsError);
  });
});

describe('reservation client: expiry', () => {
  it('releaseExpired fails before expiry, succeeds after; sweepExpired reports per-hash outcomes', async () => {
    const hash = freshHash();
    tracked.add(hash);
    const before = await client.reservedFor();
    await client.reserve(hash, 1_000_000n, { ttlSeconds: 5 });
    expect(await client.isActive(hash)).toBe(true);
    await expect(client.releaseExpired(hash)).rejects.toThrow(ReservationExpiryError);
    const err = await client.releaseExpired(hash).catch((e: unknown) => e);
    expect((err as { code?: string }).code).toBe(GasPassErrorCode.RESERVATION_NOT_EXPIRED);

    await increaseTime(10);
    expect(await client.isActive(hash)).toBe(false);

    const unknown = freshHash();
    const sweep = await client.sweepExpired([hash, unknown]);
    expect(sweep).toHaveLength(2);
    expect(sweep[0]?.userOpHash).toBe(hash);
    expect(sweep[0]?.swept).toBe(true);
    expect(sweep[1]?.swept).toBe(false);
    expect(sweep[1]?.reason).toBe('not-found');
    expect((await client.getReservation(hash))?.status).toBe(ReservationStatus.Released);
    expect(await client.reservedFor()).toBe(before);
  });

  it('sweepExpired leaves unexpired reservations alone', async () => {
    const hash = freshHash();
    tracked.add(hash);
    await client.reserve(hash, 1_000_000n);
    const sweep = await client.sweepExpired([hash]);
    expect(sweep[0]?.swept).toBe(false);
    expect(sweep[0]?.reason).toBe('not-expired');
    expect(await client.isActive(hash)).toBe(true);
  });
});

describe('reservation client: conflicting reservations', () => {
  it('filling the quota rejects the next reserve with InsufficientQuota (typed)', async () => {
    // Local policy: perUserCap 10 ETH, maxSpendPerTx 1 ETH — ten 1-ETH
    // reservations commit the whole cap; the 11th has no free quota.
    const hashes: Hex[] = [];
    for (let i = 0; i < 10; i++) {
      const hash = freshHash();
      hashes.push(hash);
      await client.reserve(hash, parseEther('1'));
    }
    expect(await client.reservedFor()).toBe(parseEther('10'));
    let caught: unknown;
    try {
      await client.reserve(freshHash(), 1n);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ReservationAmountError);
    expect((caught as ReservationAmountError).code).toBe(GasPassErrorCode.RESERVATION_INSUFFICIENT_QUOTA);
    // Cleanup: free the whole cap again so later tests are unaffected.
    for (const hash of hashes) {
      await client.release(hash);
    }
    expect(await client.reservedFor()).toBe(0n);
  });

  it('a reserve above maxSpendPerTx throws ReservationExceedsMaxSpend (typed)', async () => {
    let caught: unknown;
    try {
      await client.reserve(freshHash(), parseEther('1') + 1n);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ReservationAmountError);
    expect((caught as ReservationAmountError).code).toBe(GasPassErrorCode.RESERVATION_EXCEEDS_MAX_SPEND);
  });
});

describe('reservation client: validation + unconfigured', () => {
  it('amount 0 / TTL out of range throw before any transaction is sent', async () => {
    const hash = freshHash();
    await expect(client.reserve(hash, 0n)).rejects.toThrow();
    await expect(client.reserve(hash, 1_000n, { ttlSeconds: 0 })).rejects.toThrow(ReservationExpiryError);
    await expect(client.reserve(hash, 1_000n, { ttlSeconds: 3601 })).rejects.toThrow(ReservationExpiryError);
    expect(await client.getReservation(hash)).toBeNull();
  });

  it('unconfigured client (address 0) throws NotConfigured on write; reads return empty', async () => {
    const unconfigured = new GasPassReservationClient({
      publicClient: d.publicClient,
      walletClient: d.userClient,
      reservationAddress: zeroAddress,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
    });
    expect(unconfigured.configured).toBe(false);
    await expect(unconfigured.reserve(freshHash(), 1_000n)).rejects.toThrow(ReservationNotConfiguredError);
    expect(await unconfigured.getReservation(freshHash())).toBeNull();
    expect(await unconfigured.hasReservation(freshHash())).toBe(false);
    expect(await unconfigured.reservedFor()).toBe(0n);
  });
});

describe('computeWorstCaseCost', () => {
  it('matches the paymaster / EntryPoint formula exactly', () => {
    // (call + verification + preVerification + pmVerification +
    // pmPostOp) * maxFeePerGas — the EntryPoint required prefund equals
    // the paymaster fullCost, so worstCaseCost is exactly this product.
    expect(
      computeWorstCaseCost({
        callGasLimit: 200_000n,
        verificationGasLimit: 500_000n,
        preVerificationGas: 100_000n,
        paymasterVerificationGasLimit: 300_000n,
        paymasterPostOpGasLimit: 500_000n,
        maxFeePerGas: 2n,
      }),
    ).toBe(3_200_000n);
    expect(
      computeWorstCaseCost({
        callGasLimit: 200_000n,
        verificationGasLimit: 500_000n,
        preVerificationGas: 100_000n,
        paymasterVerificationGasLimit: 300_000n,
        paymasterPostOpGasLimit: 500_000n,
        maxFeePerGas: 1_000_000_000n,
      }),
    ).toBe(1_600_000n * 1_000_000_000n);
  });
});

describe('GasPass.execute() default pre-reservation path (fake bundler)', () => {
  it('reserves before submission and settles after inclusion', async () => {
    fakeBundlerUrl = await startFakeBundler();
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: fakeBundlerUrl,
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    // The client must resolve the reservation contract from the paymaster.
    const resolved = await user.getReservationClient();
    expect(resolved).not.toBeNull();
    expect(resolved?.address.toLowerCase()).toBe(d.reservationAddress.toLowerCase());

    const fooCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'foo' });
    const result = await user.execute({ to: d.targetAddress, data: fooCalldata });
    expect(result.receipt.success).toBe(true);

    // The op the fake bundler received — and that handleOps validated
    // on-chain — carried the 116-byte format (Phase 8.3, R1): the
    // reservation above was therefore computed against the final
    // userOpHash with the final 116-byte paymasterData (the hash the
    // reservation settled under is result.userOpHash itself).
    expect(lastSubmittedUserOp).toBeDefined();
    expect(size((lastSubmittedUserOp as BundlerUserOperation).paymasterData)).toBe(64);
    const decoded = decodePaymasterData((lastSubmittedUserOp as BundlerUserOperation).paymasterData);
    expect(decoded.policyId).toBe(d.policyId);
    const now = (await d.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
    expect(decoded.validUntil).toBeGreaterThan(now);
    expect(decoded.validUntil).toBeLessThanOrEqual(now + 900n);
    expect(size(packUserOperation(lastSubmittedUserOp as BundlerUserOperation).paymasterAndData)).toBe(116);

    // The reservation settled in postOp: Settled, quota freed.
    const reservation = await client.getReservation(result.userOpHash);
    expect(reservation).not.toBeNull();
    expect(reservation?.status).toBe(ReservationStatus.Settled);
    expect(reservation?.reservedAmount).toBeGreaterThan(0n);
    expect(await client.reservedFor()).toBe(0n);
    const value: bigint = await d.publicClient.readContract({
      address: d.targetAddress,
      abi: targetAbi,
      functionName: 'value',
    });
    expect(value).toBe(1n);
  });

  it('a submission failure marks the reservation failed and frees quota', async () => {
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: fakeBundlerUrl,
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    // payMe is NOT allowlisted: the fake bundler's handleOps reverts.
    const payMeCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'payMe' });
    // Build first so the failing op's hash is known (same nonce, same
    // gas limits — execute() rebuilds the identical unsigned op).
    const { userOpHash } = await user.buildUserOp({ to: d.targetAddress, data: payMeCalldata });
    const before = await client.reservedFor();
    await expect(user.execute({ to: d.targetAddress, data: payMeCalldata })).rejects.toThrow();
    expect(await client.reservedFor()).toBe(before);
    // The reservation was marked failed (not left committed, not swept
    // by expiry): the op will never be included, so the quota is free.
    const reservation = await client.getReservation(userOpHash);
    expect(reservation).not.toBeNull();
    expect(reservation?.status).toBe(ReservationStatus.Failed);
  });

  it('execute({ reserve: false }) submits without a reservation', async () => {
    const user = await GasPass.init({
      walletClient: d.userClient,
      policyId: d.policyId,
      accountAddress: d.accountAddress,
      sponsorshipProvider: {
        bundlerUrl: fakeBundlerUrl,
        registryAddress: d.registryAddress,
        paymasterAddress: d.paymasterAddress,
        entryPointAddress: d.entryPointAddress,
        rpcUrl: d.rpcUrl,
        chainId: d.chainId,
      },
      publicClient: d.publicClient,
      initCode: d.initCode,
      gasLimits: d.gasLimits,
      paymasterVerificationGasLimit: d.paymasterVerificationGasLimit,
      paymasterPostOpGasLimit: d.paymasterPostOpGasLimit,
    });
    const barCalldata = encodeFunctionData({ abi: targetAbi, functionName: 'bar', args: [41n] });
    const result = await user.execute({ to: d.targetAddress, data: barCalldata }, { reserve: false });
    expect(result.receipt.success).toBe(true);
    expect(await client.getReservation(result.userOpHash)).toBeNull();
    const value: bigint = await d.publicClient.readContract({
      address: d.targetAddress,
      abi: targetAbi,
      functionName: 'value',
    });
    expect(value).toBe(42n); // 1 (foo) + 41 (bar)
  });
});
